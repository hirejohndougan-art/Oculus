// EAD import through the service (T-059c2, D-107, D-141, D-142), over a
// fresh database as the writer role: the dry run writes nothing, the import
// makes every unit as a draft under its parent with its identifiers, all or
// nothing, keeps the original file, refuses the same file again unless as a
// new copy, and needs the right to make units at the working site. Every
// person, place and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DACS_ARCHIVAL_UNIT_PRESET,
  newOrganizationId,
  newRecordId,
  templateFromPreset,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  changeWorkflowState,
  grantPublicReaderRole,
  grantWriterRole,
  insertIdentifierType,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  organizationFileBytes,
  purgeCandidates,
  readStoredRecord,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { openFileStore } from "./file-store.js";
import type { FileScanner } from "./file-scans.js";
import { EAD_NUMBERED_UNIT_MS, EAD_UNIT_MS, MAX_EAD_IMPORT_UNITS } from "./ead-import.js";
import { EAD2002_SAMPLE } from "../../core/src/ead.fixtures.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  reader: Database;
  roles: string[];
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

function as(url: string, role: string): Database {
  const u = new URL(url);
  u.username = role;
  return openDatabase(u.toString(), { max: 4 });
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_t059c_writer_${suffix}`, `oculus_t059c_reader_${suffix}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of roles) {
        await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
      }
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction(async (q) => {
      await grantWriterRole(q, roles[0] ?? "");
      await grantPublicReaderRole(q, roles[1] ?? "");
    });
    return {
      testDb,
      owner,
      writer: as(testDb.url, roles[0] ?? ""),
      reader: as(testDb.url, roles[1] ?? ""),
      roles,
    };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

// Warm the setup before the first test, under the suite's longer hook limit
// (U-008). A failure stays in `setup`, so with no database each test still
// fails on its own when it calls ready().
beforeAll(() => ready().catch(() => undefined));

/**
 * The files folder of the database's one file store binding: every test
 * here with a files store uses it (a second folder would be refused as
 * another store, `marker_missing`).
 */
let filesDir: string | undefined;
function filesFolder(): string {
  filesDir ??= mkdtempSync(join(tmpdir(), "oculus-ead-store-"));
  return filesDir;
}

afterAll(() => {
  if (filesDir !== undefined) rmSync(filesDir, { recursive: true, force: true });
});

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.reader, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of done.roles) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

interface World {
  org: OrganizationId;
  site: SiteId;
  cataloger: UserId;
  reader: UserId;
  root: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Archive ${tag}` }));
  const dacs = ok(templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, org));
  // The file's components lack most of DACS's required values: a template
  // that requires only what every unit has (the title is the record's own).
  ok(
    await insertTemplateVersion(s.owner, {
      ...dacs,
      fields: dacs.fields.map((f) => ({ ...f, required: false })),
    }),
  );
  ok(
    await s.owner.transaction((q) =>
      insertIdentifierType(q, {
        organizationId: org,
        key: "legacy_code",
        label: "Legacy code",
        uniqueness: "all_time",
        public: true,
      }),
    ),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented site ${tag}`);
  const person = async (name: string, role: string) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId: site });
    return userId;
  };
  const cataloger = await person("cataloger", "cataloger");
  const reader = await person("reader", "read_only");
  return { org, site, cataloger, reader, root };
}

const at = (w: World, user: UserId) => ({
  organizationId: w.org,
  actor: actorOf(user),
  siteId: w.site,
});

const FILE = new TextEncoder().encode(EAD2002_SAMPLE);

function input(extra: Record<string, unknown> = {}) {
  return {
    content: FILE,
    fileName: "example-family.xml",
    templateKey: DACS_ARCHIVAL_UNIT_PRESET.key,
    identifierType: "legacy_code",
    ...extra,
  };
}

async function recordCount(org: OrganizationId): Promise<number> {
  const [row] = await s.owner.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.records WHERE organization_id = ${org}::uuid`);
  return row?.n ?? -1;
}

describe("EAD import through the service", () => {
  it("the dry run reports and writes nothing", async () => {
    await ready();
    const w = await world();
    const dry = ok(await service.planEadImport(at(w, w.cataloger), input()));
    expect(dry.report.unitCount).toBe(5);
    expect(dry.report.blocked).toBe(false);
    expect(dry.units.map((u) => u.title)).toContain("Letters to a cousin");
    expect(dry.earlier).toEqual([]);
    expect(await recordCount(w.org)).toBe(0);
  });

  it("makes every unit as a draft under its parent, holding its identifier, and keeps the file", async () => {
    await ready();
    const w = await world();
    const done = ok(await service.importEad(at(w, w.cataloger), input()));
    expect(done.created).toBe(5);
    expect(await recordCount(w.org)).toBe(5);
    const rows = await s.owner.rows<{
      id: string;
      title: string;
      parent_id: string | null;
      state: string;
    }>(sql`
      SELECT r.id::text AS id, r.title, r.parent_id::text AS parent_id,
             r.workflow_state AS state
      FROM public.records r WHERE r.organization_id = ${w.org}::uuid`);
    const top = rows.find((r) => r.id === done.topRecordId);
    expect(top?.parent_id).toBeNull();
    const letters = rows.find((r) => r.title === "Letters to a cousin");
    const correspondence = rows.find((r) => r.title === "Correspondence");
    expect(letters?.parent_id).toBe(correspondence?.id);
    expect(correspondence?.parent_id).toBe(done.topRecordId);
    expect(new Set(rows.map((r) => r.state))).toEqual(new Set(["draft"]));
    const held = await s.owner.rows<{ value: string }>(sql`
      SELECT value FROM public.record_identifiers
      WHERE organization_id = ${w.org}::uuid AND record_id = ${done.topRecordId}::uuid`);
    expect(held.map((h) => h.value)).toEqual(["MS-001"]);
    const [kept] = await s.owner.rows<{ content: Buffer; top: string; name: string }>(sql`
      SELECT content, top_record_id::text AS top, original_name AS name
      FROM public.ead_imports WHERE organization_id = ${w.org}::uuid`);
    expect(Buffer.from(kept?.content ?? []).equals(Buffer.from(FILE))).toBe(true);
    expect(kept?.top).toBe(done.topRecordId);
    expect(kept?.name).toBe("example-family.xml");
  });

  it("refuses the same file again unless imported as a new copy", async () => {
    await ready();
    const w = await world();
    ok(await service.importEad(at(w, w.cataloger), input()));
    const dry = ok(await service.planEadImport(at(w, w.cataloger), input()));
    expect(dry.earlier).toHaveLength(1);
    const again = await service.importEad(at(w, w.cataloger), input());
    expect(codes(again)).toEqual(["already_imported"]);
    expect(await recordCount(w.org)).toBe(5);
    // The legacy codes are unique for all time, so a copy needs another type.
    ok(
      await s.owner.transaction((q) =>
        insertIdentifierType(q, {
          organizationId: w.org,
          key: "copy_code",
          label: "Copy code",
          uniqueness: "none",
          public: true,
        }),
      ),
    );
    const copy = ok(
      await service.importEad(
        at(w, w.cataloger),
        input({ asCopy: true, identifierType: "copy_code" }),
      ),
    );
    expect(copy.created).toBe(5);
    expect(await recordCount(w.org)).toBe(10);
  });

  it("is all or nothing: one unit refused leaves no record and no import", async () => {
    await ready();
    const w = await world();
    // MS-001 is already held, and legacy codes are unique for all time.
    ok(await service.importEad(at(w, w.cataloger), input()));
    const failed = await service.importEad(at(w, w.cataloger), input({ asCopy: true }));
    expect(failed.ok).toBe(false);
    expect(codes(failed)).toContain("not_unique");
    expect(await recordCount(w.org)).toBe(5);
    const [imports] = await s.owner.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.ead_imports WHERE organization_id = ${w.org}::uuid`);
    expect(imports?.n).toBe(1);
  });

  it("refuses a blocked plan, naming each unit's missing fields", async () => {
    await ready();
    const w = await world();
    const strict = ok(templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, w.org));
    ok(await insertTemplateVersion(s.owner, { ...strict, key: "strict-dacs" }));
    const dry = ok(
      await service.planEadImport(at(w, w.cataloger), input({ templateKey: "strict-dacs" })),
    );
    expect(dry.report.blocked).toBe(true);
    const refused = await service.importEad(
      at(w, w.cataloger),
      input({ templateKey: "strict-dacs" }),
    );
    expect(new Set(codes(refused))).toEqual(new Set(["import_blocked"]));
    expect(await recordCount(w.org)).toBe(0);
  });

  it("needs the right to make archival units at the working site", async () => {
    await ready();
    const w = await world();
    for (const result of [
      await service.planEadImport(at(w, w.reader), input()),
      await service.importEad(at(w, w.reader), input()),
    ]) {
      expect(codes(result)).toEqual(["not_permitted"]);
    }
    expect(await recordCount(w.org)).toBe(0);
  });

  it("refuses bad input before reading anything", async () => {
    await ready();
    const w = await world();
    const cases: [unknown, string][] = [
      [{ ...input(), content: "not bytes" }, "no_file"],
      [{ ...input(), content: new Uint8Array(0) }, "no_file"],
      [{ ...input(), fileName: "../../etc/passwd\u0000" }, "invalid_file_name"],
      [{ ...input(), templateKey: "Not A Key" }, "invalid_template_key"],
      [{ ...input(), fillMissing: "yes" }, "invalid_request"],
      [{ ...input(), extra: 1 }, "invalid_request"],
      [{ ...input(), templateKey: "no-such-template" }, "unknown_template"],
      [{ ...input(), content: new TextEncoder().encode("<notead/>") }, "not_ead"],
    ];
    for (const [bad, code] of cases) {
      const result = await service.planEadImport(at(w, w.cataloger), bad);
      expect(codes(result)[0], code).toBe(code);
    }
  });

  it("the public reader can read no import", async () => {
    await ready();
    await expect(s.reader.rows(sql`SELECT 1 FROM public.ead_imports`)).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("keeps the recorded import as it was: no change, no removal, its hash its content's", async () => {
    await ready();
    const w = await world();
    const done = ok(await service.importEad(at(w, w.cataloger), input()));
    await expect(
      s.owner.execute(sql`UPDATE public.ead_imports SET original_name = 'other.xml'
                          WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
    await expect(
      s.owner.execute(sql`DELETE FROM public.ead_imports WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
    await expect(
      s.writer.execute(sql`DELETE FROM public.ead_imports WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.ead_imports (organization_id, id, sha256, byte_size, content,
          original_name, unit_count, top_record_id, as_copy, created_by)
        VALUES (${w.org}::uuid, gen_random_uuid(), ${"0".repeat(64)}, 3, '\x616263'::bytea,
          'x.xml', 1, ${done.topRecordId}::uuid, false, 'system:test')`),
    ).rejects.toMatchObject({ constraint: "ead_imports_sha256_content" });
  });

  it("scans the original first when a scanner is set up, and keeps only clean files (S-074)", async () => {
    await ready();
    const w = await world();
    const calls: number[] = [];
    let answer: Awaited<ReturnType<FileScanner["scan"]>> = { ok: true, verdict: "clean" };
    const scanner: FileScanner = {
      maxBytes: 1024 * 1024,
      timeoutMs: 1000,
      scan: async (source, size) => {
        calls.push(size);
        // The whole file reaches the scanner.
        let read = 0;
        for await (const chunk of source) read += (chunk as Buffer).length;
        expect(read).toBe(size);
        return answer;
      },
    };
    const scanned = createService(s.writer, { scanner });
    // No permission: refused before the scanner is asked.
    expect(codes(await scanned.importEad(at(w, w.reader), input()))).toEqual(["not_permitted"]);
    expect(calls).toEqual([]);
    answer = { ok: true, verdict: "infected", signature: "Eicar-Test-Signature" };
    expect(codes(await scanned.importEad(at(w, w.cataloger), input()))).toEqual(["infected_file"]);
    answer = { ok: false, failure: "unavailable" };
    expect(codes(await scanned.importEad(at(w, w.cataloger), input()))).toEqual(["scan_failed"]);
    expect(await recordCount(w.org)).toBe(0);
    const [none] = await s.owner.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.ead_imports WHERE organization_id = ${w.org}::uuid`);
    expect(none?.n).toBe(0);
    answer = { ok: true, verdict: "clean" };
    ok(await scanned.importEad(at(w, w.cataloger), input()));
    expect(calls).toHaveLength(3);
    const [kept] = await s.owner.rows<{ scan: string; at: boolean }>(sql`
      SELECT scan, scanned_at IS NOT NULL AS at FROM public.ead_imports
      WHERE organization_id = ${w.org}::uuid`);
    expect(kept).toEqual({ scan: "clean", at: true });
    // Larger than the scanner takes: refused, never sent to it.
    const small = createService(s.writer, { scanner: { ...scanner, maxBytes: 10 } });
    expect(
      codes(
        await small.importEad(
          at(w, w.cataloger),
          input({ asCopy: true, identifierType: undefined }),
        ),
      ),
    ).toEqual(["too_large_to_scan"]);
    expect(calls).toHaveLength(3);
  });

  it("keeps the original as not scanned when no scanner is set up", async () => {
    await ready();
    const w = await world();
    ok(await service.importEad(at(w, w.cataloger), input()));
    const [kept] = await s.owner.rows<{ scan: string; at: string | null }>(sql`
      SELECT scan, scanned_at::text AS at FROM public.ead_imports
      WHERE organization_id = ${w.org}::uuid`);
    expect(kept).toEqual({ scan: "not_scanned", at: null });
    await expect(
      s.owner.execute(sql`UPDATE public.ead_imports SET scan = 'clean', scanned_at = now()
                          WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
  });

  it("keeps the original in the files store too, scanned and rescanned like any upload (S-075)", async () => {
    await ready();
    const w = await world();
    const dir = filesFolder();
    {
      const store = await openFileStore({ dir, maxFileBytes: 4 * 1024 * 1024 });
      expect(await createService(s.owner, { files: store }).bindFileStore()).toEqual({ ok: true });
      let verdict: Awaited<ReturnType<FileScanner["scan"]>> = { ok: true, verdict: "clean" };
      // The scans before an import (S-074) answer at once; once `free` is
      // used up the queue's scan waits until released, so "pending" can be
      // seen whenever the queue's worker starts (MT1).
      let free = Number.POSITIVE_INFINITY;
      let release = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const scanner: FileScanner = {
        maxBytes: 1024 * 1024,
        timeoutMs: 1000,
        scan: async (source) => {
          // Reads it all, as clamd would.
          let size = 0;
          for await (const chunk of source) size += (chunk as Buffer).length;
          expect(size).toBe(FILE.byteLength);
          if (free > 0) free -= 1;
          else await gate;
          return verdict;
        },
      };
      const scanned = createService(s.writer, { files: store, scanner });
      // The same folder with no room left for the organization, and one that takes only tiny files.
      const full = createService(s.writer, {
        files: { ...store, maxOrganizationBytes: 10 },
        scanner,
      });
      const tiny = createService(s.writer, {
        files: {
          ...store,
          receive: (organization, chunks, options) =>
            store.receive(organization, chunks, { ...options, maxBytes: 10 }),
        },
        scanner,
      });
      try {
        const sha = createHash("sha256").update(FILE).digest("hex");
        // A store that can't take the file refuses the import (MT1): nothing
        // made, nothing kept, nothing queued, no copy placed.
        expect(codes(await full.importEad(at(w, w.cataloger), input()))).toEqual([
          "quota_exceeded",
        ]);
        expect(codes(await tiny.importEad(at(w, w.cataloger), input()))).toEqual([
          "file_too_large",
        ]);
        expect(await recordCount(w.org)).toBe(0);
        const [none] = await s.owner.rows<{ imports: number; scans: number }>(sql`
          SELECT (SELECT count(*)::int FROM public.ead_imports
                  WHERE organization_id = ${w.org}::uuid) AS imports,
                 (SELECT count(*)::int FROM public.file_scans
                  WHERE organization_id = ${w.org}::uuid) AS scans`);
        expect(none).toEqual({ imports: 0, scans: 0 });
        expect(existsSync(store.pathFor(w.org, sha))).toBe(false);
        free = 1;
        const done = ok(await scanned.importEad(at(w, w.cataloger), input()));
        const [row] = await s.owner.rows<{ in_store: boolean; id: string }>(sql`
          SELECT in_store, id::text AS id FROM public.ead_imports
          WHERE organization_id = ${w.org}::uuid`);
        expect(row?.in_store).toBe(true);
        // The bytes are at their content path, counted, and never purged.
        expect(readFileSync(store.pathFor(w.org, sha)).equals(Buffer.from(FILE))).toBe(true);
        const [kept] = await s.owner.rows<{ kept: boolean; bytes: string }>(sql`
          SELECT public.stored_content_kept(${w.org}::uuid, ${sha}) AS kept,
                 (SELECT sum(byte_size)::text FROM public.stored_contents
                  WHERE organization_id = ${w.org}::uuid) AS bytes`);
        expect(kept).toEqual({ kept: true, bytes: String(FILE.byteLength) });
        // Queued with the import; handed out only once clean.
        const id = row?.id ?? "";
        expect(codes(await scanned.eadImportOriginal(at(w, w.cataloger), id))).toEqual([
          "scan_pending",
        ]);
        release();
        await scanned.scanQueuedFiles();
        expect(ok(await scanned.eadImportOriginal(at(w, w.cataloger), id)).name).toBe(
          "example-family.xml",
        );
        // "Scan every file again" reaches it; found infected now, it is never handed out.
        ok(await scanned.rescanFiles(at(w, w.root)));
        verdict = { ok: true, verdict: "infected", signature: "Eicar-Test-Signature" };
        await scanned.scanQueuedFiles();
        expect(codes(await scanned.eadImportOriginal(at(w, w.cataloger), id))).toEqual([
          "quarantined",
        ]);
        expect(done.created).toBe(5);
      } finally {
        release();
        await scanned.stopFileScans();
        await full.stopFileScans();
        await tiny.stopFileScans();
      }
    }
  });
});

// From T-059c2's Stage 2 review (W15, 2026-11-30).
describe("EAD import: the Stage 2 review's fixes", () => {
  const xml = (inner: string): Uint8Array =>
    new TextEncoder().encode(
      `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>review</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader><archdesc level="collection"><did><unittitle>Invented papers</unittitle></did>${inner}</archdesc></ead>`,
    );

  it("keeps which units the file marked staff-only, and says so in each draft's staff notes", async () => {
    await ready();
    const w = await world();
    // A staff-only series with a file under it, and an open file beside it:
    // their titles sit in the record's title like any other (D-141), so the
    // mark has to stay with the import and in the draft.
    const content = xml(
      `<dsc><c level="series" audience="internal"><did><unittitle>Invented donor file</unittitle></did><c level="file"><did><unittitle>Invented appraisal</unittitle></did></c></c><c level="file"><did><unittitle>Open letters</unittitle></did></c></dsc>`,
    );
    const dry = ok(await service.planEadImport(at(w, w.cataloger), input({ content })));
    expect(dry.report.staffOnlyUnits).toBe(2);
    const done = ok(await service.importEad(at(w, w.cataloger), input({ content })));
    expect(done.created).toBe(4);
    expect(done.staffOnly).toBe(2);
    const [kept] = await s.owner.rows<{ ids: string[] }>(sql`
      SELECT staff_only_record_ids::text[] AS ids
      FROM public.ead_imports WHERE organization_id = ${w.org}::uuid`);
    const rows = await s.owner.rows<{ id: string; title: string; fields: unknown }>(sql`
      SELECT id::text AS id, title, fields FROM public.records
      WHERE organization_id = ${w.org}::uuid`);
    const marked = rows.filter((r) => kept?.ids.includes(r.id)).map((r) => r.title);
    expect(marked.sort()).toEqual(["Invented appraisal", "Invented donor file"]);
    for (const row of rows) {
      const says = JSON.stringify(row.fields).includes("Staff-only in the imported finding aid");
      expect(says, row.title).toBe(marked.includes(row.title));
    }
    const again = ok(await service.planEadImport(at(w, w.cataloger), input({ content })));
    expect(again.earlier.map((e) => e.staffOnlyUnits)).toEqual([2]);
  });

  it("publishes an imported staff-only unit only after a person who may publish confirms reading it (S-096a)", async () => {
    await ready();
    const w = await world();
    const content = xml(
      `<dsc><c level="series" audience="internal"><did><unittitle>Invented donor file</unittitle></did><c level="file"><did><unittitle>Invented appraisal</unittitle></did></c></c><c level="file"><did><unittitle>Open letters</unittitle></did></c></dsc>`,
    );
    ok(await service.importEad(at(w, w.cataloger), input({ content })));
    const unit = async (title: string) => {
      const [row] = await s.owner.rows<{ id: RecordId; version: number; state: string }>(sql`
        SELECT id::text AS id, version, workflow_state AS state FROM public.records
        WHERE organization_id = ${w.org}::uuid AND title = ${title}`);
      if (row === undefined) throw new Error(`no unit ${title}`);
      return row;
    };
    // Every unit gets a rights statement, so only the mark stands in a publish's way.
    const all = await s.owner.rows<{ id: RecordId }>(sql`
      SELECT id::text AS id FROM public.records WHERE organization_id = ${w.org}::uuid`);
    for (const { id } of all) {
      const stored = ok(await readStoredRecord(s.owner, w.org, id));
      ok(
        await service.updateRecord(
          at(w, w.root),
          id,
          {
            ...stored.record,
            fields: {
              ...stored.record.fields,
              rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
            },
          },
          { expectedVersion: stored.version },
        ),
      );
    }
    const confirmations = () =>
      s.owner.rows<{ record: string; by: string }>(sql`
        SELECT record_id::text AS record, confirmed_by AS by FROM public.ead_staff_only_reviews
        WHERE organization_id = ${w.org}::uuid ORDER BY confirmed_at`);
    const [top] = await s.owner.rows<{ id: RecordId; version: number }>(sql`
      SELECT id::text AS id, version FROM public.records
      WHERE organization_id = ${w.org}::uuid AND parent_id IS NULL`);
    if (top === undefined) throw new Error("no top unit");
    const root = at(w, w.root);

    // Unmarked units publish as before, with nothing to confirm.
    ok(await service.publish(root, top.id, { expectedVersion: top.version }));
    const open = await unit("Open letters");
    ok(await service.publish(root, open.id, { expectedVersion: open.version }));

    // A copy of a marked unit wouldn't be marked, so none is made (S-1674).
    const copied = await service.duplicateRecord(root, (await unit("Invented donor file")).id);
    expect(codes(copied)).toEqual(["not_duplicable"]);
    expect(JSON.stringify(copied)).toContain("staff-only");
    ok(await service.duplicateRecord(root, open.id));

    // A marked unit: refused without the confirmation, and it stays a draft.
    const series = await unit("Invented donor file");
    const plain = await service.publish(root, series.id, { expectedVersion: series.version });
    expect(codes(plain)).toEqual(["staff_only_unconfirmed"]);
    expect(
      codes(
        await service.publish(root, series.id, {
          expectedVersion: series.version,
          confirmStaffOnlyRead: false,
        }),
      ),
    ).toEqual(["staff_only_unconfirmed"]);
    expect(
      codes(
        await service.publish(root, series.id, {
          expectedVersion: series.version,
          confirmStaffOnlyRead: "yes",
        } as never),
      ),
    ).toEqual(["invalid_option"]);
    // Someone who may not publish learns nothing of the mark, confirming or not.
    const denied = await service.publish(at(w, w.cataloger), series.id, {
      expectedVersion: series.version,
      confirmStaffOnlyRead: true,
    });
    expect(denied.ok).toBe(false);
    expect(codes(denied)).not.toContain("staff_only_unconfirmed");
    expect(
      codes(
        await service.publish(at(w, w.cataloger), series.id, { expectedVersion: series.version }),
      ),
    ).toEqual(codes(denied));
    // The other workflow actions take no confirmation.
    expect(
      codes(
        await service.submitForReview(root, series.id, {
          expectedVersion: series.version,
          confirmStaffOnlyRead: true,
        }),
      ),
    ).toEqual(["unknown_property"]);
    // Past the service, the database refuses it for any writer.
    await expect(
      s.owner.transaction((q) =>
        changeWorkflowState(q, w.org, series.id, "publish", {
          expectedVersion: series.version,
          actor: actorOf(w.root),
        }),
      ),
    ).rejects.toThrow(/staff-only/);
    // A confirmation whose publish doesn't go through is not kept.
    expect(
      codes(
        await service.publish(root, series.id, {
          expectedVersion: series.version + 5,
          confirmStaffOnlyRead: true,
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect((await unit("Invented donor file")).state).toBe("draft");
    expect(await confirmations()).toEqual([]);

    // Through review too: sent for review, it still needs the confirmation.
    const sent = ok(
      await service.submitForReview(root, series.id, { expectedVersion: series.version }),
    );
    expect(
      codes(await service.publish(root, series.id, { expectedVersion: sent.version })),
    ).toEqual(["staff_only_unconfirmed"]);

    // A unit under an unconfirmed staff-only unit would carry its inherited
    // values in public: refused even with its own confirmation, by the
    // service and, past it, by the database; nothing is kept.
    const below = await unit("Invented appraisal");
    expect(
      codes(
        await service.publish(root, below.id, {
          expectedVersion: below.version,
          confirmStaffOnlyRead: true,
        }),
      ),
    ).toEqual(["staff_only_above_unconfirmed"]);
    expect(await confirmations()).toEqual([]);
    await expect(
      s.owner.transaction(async (q) => {
        await q.execute(sql`INSERT INTO public.ead_staff_only_reviews
          (organization_id, record_id, confirmed_by)
          VALUES (${w.org}::uuid, ${below.id}::uuid, ${actorOf(w.root)})`);
        return changeWorkflowState(q, w.org, below.id, "publish", {
          expectedVersion: below.version,
          actor: actorOf(w.root),
        });
      }),
    ).rejects.toThrow(/under an imported staff-only unit/);
    // Nor is a published unit moved under it (in replica mode too).
    await expect(
      s.owner.transaction(async (q) => {
        await q.execute(sql`SET LOCAL session_replication_role = replica`);
        await q.execute(sql`UPDATE public.records SET parent_id = ${series.id}::uuid
          WHERE organization_id = ${w.org}::uuid AND id = ${open.id}::uuid`);
      }),
    ).rejects.toThrow(/moved under an imported staff-only unit/);
    // A raw change of state as any writer, in replica mode: still refused.
    await expect(
      s.owner.transaction(async (q) => {
        await q.execute(sql`SET LOCAL session_replication_role = replica`);
        await q.execute(sql`UPDATE public.records SET workflow_state = 'published'
          WHERE organization_id = ${w.org}::uuid AND id = ${series.id}::uuid`);
      }),
    ).rejects.toThrow(/staff-only/);
    // A confirmation names a person with an account.
    await expect(
      s.owner.execute(sql`INSERT INTO public.ead_staff_only_reviews
        (organization_id, record_id, confirmed_by)
        VALUES (${w.org}::uuid, ${series.id}::uuid, ${`user:${newRecordId()}`})`),
    ).rejects.toThrow(/person with an account/);

    // Confirmed: published, with who confirmed kept.
    const published = ok(
      await service.publish(root, series.id, {
        expectedVersion: sent.version,
        confirmStaffOnlyRead: true,
      }),
    );
    expect(published.state).toBe("published");
    expect(await confirmations()).toEqual([{ record: series.id, by: actorOf(w.root) }]);
    // The record's own history says so, on the publish's version.
    const [noted] = await s.owner.rows<{ reason: string | null }>(sql`
      SELECT reason FROM public.record_versions
      WHERE organization_id = ${w.org}::uuid AND record_id = ${series.id}::uuid
        AND version = ${published.version}`);
    expect(noted?.reason).toContain("Confirmed: read this unit");
    // The unit under it has its own mark and its own confirmation.
    const under = await unit("Invented appraisal");
    expect(
      codes(await service.publish(root, under.id, { expectedVersion: under.version })),
    ).toEqual(["staff_only_unconfirmed"]);
    // Once confirmed, withdrawing and publishing again asks nothing more.
    const withdrawn = ok(
      await service.withdraw(root, series.id, { expectedVersion: published.version }),
    );
    ok(await service.publish(root, series.id, { expectedVersion: withdrawn.version }));
    expect(await confirmations()).toHaveLength(1);

    // A confirmation is only added, only for a marked record, never changed or removed.
    await expect(
      s.owner.execute(sql`UPDATE public.ead_staff_only_reviews SET confirmed_by = confirmed_by
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toThrow(/never changed or removed/);
    await expect(
      s.owner.execute(sql`DELETE FROM public.ead_staff_only_reviews
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toThrow(/never changed or removed/);
    await expect(s.owner.execute(sql`TRUNCATE public.ead_staff_only_reviews`)).rejects.toThrow(
      /never changed or removed/,
    );
    await expect(
      s.owner.execute(sql`INSERT INTO public.ead_staff_only_reviews
        (organization_id, record_id, confirmed_by)
        VALUES (${w.org}::uuid, ${open.id}::uuid, ${actorOf(w.root)})`),
    ).rejects.toThrow(/marked staff-only/);
    await expect(
      s.owner.execute(sql`INSERT INTO public.ead_staff_only_reviews
        (organization_id, record_id, confirmed_by)
        VALUES (${w.org}::uuid, ${under.id}::uuid, 'system:access-holds')`),
    ).rejects.toThrow();
  });

  it("tells those who may change or publish a unit that it is marked staff-only, or under one, until it is confirmed (S-096b)", async () => {
    await ready();
    const w = await world();
    const content = xml(
      `<dsc><c level="series" audience="internal"><did><unittitle>Invented donor file</unittitle></did><c level="file"><did><unittitle>Invented appraisal</unittitle></did></c></c><c level="file"><did><unittitle>Open letters</unittitle></did></c></dsc>`,
    );
    ok(await service.importEad(at(w, w.cataloger), input({ content })));
    const idOf = async (title: string): Promise<RecordId> => {
      const [row] = await s.owner.rows<{ id: RecordId }>(sql`
        SELECT id::text AS id FROM public.records
        WHERE organization_id = ${w.org}::uuid AND title = ${title}`);
      if (row === undefined) throw new Error(`no unit ${title}`);
      return row.id;
    };
    const markOf = async (who: Parameters<typeof at>[1], title: string) =>
      ok(await service.readRecord(at(w, who), await idOf(title))).staffOnlyImport;
    // The cataloger may edit it: the unit's own mark, and the one above.
    expect(await markOf(w.cataloger, "Invented donor file")).toEqual({ unit: true, above: false });
    expect(await markOf(w.cataloger, "Invented appraisal")).toEqual({ unit: true, above: true });
    expect(await markOf(w.cataloger, "Open letters")).toBeUndefined();
    expect(await markOf(w.root, "Invented donor file")).toEqual({ unit: true, above: false });
    // Someone who can only read it isn't told.
    expect(await markOf(w.reader, "Invented donor file")).toBeUndefined();
    expect(await markOf(w.reader, "Invented appraisal")).toBeUndefined();
    // Confirmed with its publish, the unit's mark is gone, and the unit under it is no longer held by it.
    const all = await s.owner.rows<{ id: RecordId }>(sql`
      SELECT id::text AS id FROM public.records WHERE organization_id = ${w.org}::uuid`);
    for (const { id } of all) {
      const stored = ok(await readStoredRecord(s.owner, w.org, id));
      ok(
        await service.updateRecord(
          at(w, w.root),
          id,
          {
            ...stored.record,
            fields: {
              ...stored.record.fields,
              rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
            },
          },
          { expectedVersion: stored.version },
        ),
      );
    }
    const [top] = await s.owner.rows<{ id: RecordId; version: number }>(sql`
      SELECT id::text AS id, version FROM public.records
      WHERE organization_id = ${w.org}::uuid AND parent_id IS NULL`);
    if (top === undefined) throw new Error("no top unit");
    ok(await service.publish(at(w, w.root), top.id, { expectedVersion: top.version }));
    const series = await idOf("Invented donor file");
    const read = ok(await service.readRecord(at(w, w.root), series));
    ok(
      await service.publish(at(w, w.root), series, {
        expectedVersion: read.version,
        confirmStaffOnlyRead: true,
      }),
    );
    expect(await markOf(w.cataloger, "Invented donor file")).toBeUndefined();
    expect(await markOf(w.cataloger, "Invented appraisal")).toEqual({ unit: true, above: false });
  });

  it("marks unconfirmed staff-only units, and units under one, in the items list and search, only for those who may change or publish them (S-096b2)", async () => {
    await ready();
    const w = await world();
    const content = xml(
      `<dsc><c level="series" audience="internal"><did><unittitle>Invented donor file</unittitle></did><c level="file"><did><unittitle>Invented appraisal</unittitle></did></c></c><c level="file"><did><unittitle>Invented open letters</unittitle></did></c></dsc>`,
    );
    ok(await service.importEad(at(w, w.cataloger), input({ content })));
    interface Marked {
      readonly title: string;
      readonly staffOnlyImport?: { readonly unit: boolean; readonly above: boolean };
    }
    const marksIn = (records: readonly Marked[]) =>
      Object.fromEntries(
        records
          .filter((r) => r.title.startsWith("Invented"))
          .map((r) => [r.title, r.staffOnlyImport ?? null]),
      );
    const expected = {
      "Invented donor file": { unit: true, above: false },
      "Invented appraisal": { unit: true, above: true },
      "Invented open letters": null,
      "Invented papers": null,
    };
    for (const who of [w.cataloger, w.root]) {
      // The list without a query, sorted either way, and with one.
      const listed = ok(await service.listItems(at(w, who), { limit: 100 }));
      expect(marksIn(listed.records)).toEqual(expected);
      const byTitle = ok(await service.listItems(at(w, who), { limit: 100, sort: "title" }));
      expect(marksIn(byTitle.records)).toEqual(expected);
      const searched = ok(await service.listItems(at(w, who), { query: "Invented" }));
      expect(marksIn(searched.records)).toEqual(expected);
      const found = ok(await service.searchRecords(at(w, who), "Invented"));
      expect(marksIn(found.hits)).toEqual(expected);
    }
    // Someone who may only read them sees the same rows and no mark.
    const plain = {
      "Invented donor file": null,
      "Invented appraisal": null,
      "Invented open letters": null,
      "Invented papers": null,
    };
    const listed = ok(await service.listItems(at(w, w.reader), { limit: 100 }));
    expect(marksIn(listed.records)).toEqual(plain);
    const searched = ok(await service.listItems(at(w, w.reader), { query: "Invented" }));
    expect(marksIn(searched.records)).toEqual(plain);
    const found = ok(await service.searchRecords(at(w, w.reader), "Invented"));
    expect(marksIn(found.hits)).toEqual(plain);
    for (const r of [...listed.records, ...searched.records, ...found.hits]) {
      expect(Object.keys(r)).not.toContain("staffOnlyImport");
    }
  });

  it("refuses a file with more units than one request imports, and writes nothing", async () => {
    await ready();
    const w = await world();
    const components = `<c level="file"><did><unittitle>F</unittitle></did></c>`.repeat(
      MAX_EAD_IMPORT_UNITS,
    );
    const content = xml(`<dsc>${components}</dsc>`);
    // S-097b: the dry run reads files up to a background job's cap and says
    // which way this one must go; one request's import still refuses it, and
    // says a background import takes it.
    const dry = ok(await service.planEadImport(at(w, w.cataloger), input({ content })));
    expect(dry.needsJob).toBe(true);
    // S-121, S-122: about how long it holds up others, a little more for a numbered unit.
    const numbered = dry.units.length - MAX_EAD_IMPORT_UNITS;
    expect(dry.lockSeconds).toBe(
      Math.ceil((MAX_EAD_IMPORT_UNITS * EAD_UNIT_MS + numbered * EAD_NUMBERED_UNIT_MS) / 1000),
    );
    const done = await service.importEad(at(w, w.cataloger), input({ content }));
    expect(codes(done)).toEqual(["too_many_units"]);
    expect(JSON.stringify(done)).toContain("in the background");
    expect(await recordCount(w.org)).toBe(0);
    const [row] = await s.owner.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.ead_imports WHERE organization_id = ${w.org}::uuid`);
    expect(row?.n).toBe(0);
  });

  it("imports a file whose own identifier is very long, keeping its start", async () => {
    await ready();
    const w = await world();
    // The row keeps at most 1,000 characters: the dry run passed and the
    // import then failed at its last step with a database refusal.
    const content = new TextEncoder().encode(
      `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>${"a".repeat(1500)}</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader><archdesc level="collection"><did><unittitle>Invented papers</unittitle></did></archdesc></ead>`,
    );
    ok(await service.importEad(at(w, w.cataloger), input({ content })));
    const [kept] = await s.owner.rows<{ file_id: string }>(sql`
      SELECT file_id FROM public.ead_imports WHERE organization_id = ${w.org}::uuid`);
    expect(kept?.file_id).toBe("a".repeat(1000));
  });

  it("tells a person at another site that the file was imported, without its record or who made it", async () => {
    await ready();
    const w = await world();
    const done = ok(await service.importEad(at(w, w.cataloger), input()));
    const mine = ok(await service.planEadImport(at(w, w.cataloger), input()));
    expect(mine.earlier.map((e) => e.topRecordId)).toEqual([done.topRecordId]);
    expect(mine.earlier[0]?.createdBy).toBe(actorOf(w.cataloger));
    const otherSite = await makeSite(service, w.root, w.org, "Invented second site");
    const outsider = await folks.member(w.org, "outsider");
    await grant(service, w.root, w.org, { userId: outsider, role: "cataloger", siteId: otherSite });
    const theirs = ok(
      await service.planEadImport(
        { organizationId: w.org, actor: actorOf(outsider), siteId: otherSite },
        input(),
      ),
    );
    expect(theirs.earlier).toHaveLength(1);
    expect(theirs.earlier[0]?.topRecordId).toBeNull();
    expect(theirs.earlier[0]?.createdBy).toBeNull();
    expect(JSON.stringify(theirs.earlier)).not.toContain(done.topRecordId);
  });
});

// S-097c: the kept originals.
describe("EAD import: the kept originals (S-097c)", () => {
  const single = (title: string): Uint8Array =>
    new TextEncoder().encode(
      `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>s097c</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader><archdesc level="collection"><did><unittitle>${title}</unittitle></did></archdesc></ead>`,
    );

  it("a system manager removes an original: the import stays, the bytes go, once", async () => {
    await ready();
    const w = await world();
    const done = ok(await service.importEad(at(w, w.cataloger), input()));
    const bytesBefore = await s.owner.transaction((q) => organizationFileBytes(q, w.org));
    expect(bytesBefore).toBe(FILE.byteLength);
    // Not for anyone else, not even who imported it.
    for (const user of [w.cataloger, w.reader]) {
      expect(codes(await service.removeEadImportOriginal(at(w, user), done.importId))).toEqual([
        "not_permitted",
      ]);
      expect(codes(await service.listEadImports(at(w, user)))).toEqual(["not_permitted"]);
    }
    const listed = ok(await service.listEadImports(at(w, w.root)));
    expect(listed.map((i) => [i.id, i.originalName, i.byteSize, i.originalRemoved])).toEqual([
      [done.importId, "example-family.xml", FILE.byteLength, false],
    ]);
    const removed = ok(
      await service.removeEadImportOriginal(at(w, w.root), done.importId, {
        reason: "Kept elsewhere.",
      }),
    );
    expect(removed).toMatchObject({
      id: done.importId,
      originalRemoved: true,
      originalRemovedBy: actorOf(w.root),
      originalRemovalReason: "Kept elsewhere.",
      unitCount: 5,
      topRecordId: done.topRecordId,
    });
    expect(removed.originalRemovedAt).not.toBeNull();
    // The units it made are untouched, the bytes are gone and no longer counted.
    expect(await recordCount(w.org)).toBe(5);
    const [row] = await s.owner.rows<{ gone: boolean; sha256: string }>(sql`
      SELECT content IS NULL AS gone, sha256 FROM public.ead_imports
      WHERE organization_id = ${w.org}::uuid`);
    expect(row?.gone).toBe(true);
    expect(await s.owner.transaction((q) => organizationFileBytes(q, w.org))).toBe(0);
    // Its download, and a second removal, say so.
    expect(codes(await service.eadImportOriginal(at(w, w.cataloger), done.importId))).toEqual([
      "original_removed",
    ]);
    expect(codes(await service.removeEadImportOriginal(at(w, w.root), done.importId))).toEqual([
      "original_removed",
    ]);
    // Still "imported before", with the original's removal told.
    const dry = ok(await service.planEadImport(at(w, w.cataloger), input()));
    expect(dry.earlier[0]).toMatchObject({ originalRemoved: true, unitsDeleted: false });
    expect(codes(await service.importEad(at(w, w.cataloger), input()))).toEqual([
      "already_imported",
    ]);
    expect(codes(await service.removeEadImportOriginal(at(w, w.root), newRecordId()))).toEqual([
      "unknown_import",
    ]);
    expect(
      codes(await service.removeEadImportOriginal(at(w, w.root), done.importId, { reason: "" })),
    ).toEqual(["invalid_reason"]);
  });

  it("lets nothing else change a row: the bytes never come back, nothing else moves with the removal", async () => {
    await ready();
    const w = await world();
    const done = ok(await service.importEad(at(w, w.cataloger), input()));
    // The removal must be stamped now and say who.
    await expect(
      s.owner.execute(sql`UPDATE public.ead_imports SET content = NULL
                          WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
    await expect(
      s.owner.execute(sql`UPDATE public.ead_imports
        SET content = NULL, content_removed_at = now() - interval '1 day',
            content_removed_by = 'system:test'
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
    await expect(
      s.owner.execute(sql`UPDATE public.ead_imports
        SET content = NULL, content_removed_at = clock_timestamp(),
            content_removed_by = 'system:test', original_name = 'other.xml'
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
    ok(await service.removeEadImportOriginal(at(w, w.root), done.importId));
    await expect(
      s.owner.execute(sql`UPDATE public.ead_imports
        SET content = ${Buffer.from(FILE)}, content_removed_at = NULL, content_removed_by = NULL
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
    await expect(
      s.owner.execute(sql`UPDATE public.ead_imports SET content_removal_reason = 'Later.'
                          WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
    // A new import is recorded with its original.
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.ead_imports (organization_id, id, sha256, byte_size, content,
          original_name, unit_count, top_record_id, as_copy, created_by,
          content_removed_at, content_removed_by)
        VALUES (${w.org}::uuid, gen_random_uuid(), ${"0".repeat(64)}, 3, NULL,
          'x.xml', 1, ${done.topRecordId}::uuid, false, 'system:test',
          clock_timestamp(), 'system:test')`),
    ).rejects.toMatchObject({ constraint: "ead_imports_new_content" });
  });

  it("says when the units an earlier import made were deleted since", async () => {
    await ready();
    const w = await world();
    const content = single("Invented single papers");
    const done = ok(await service.importEad(at(w, w.cataloger), input({ content })));
    ok(
      await service.deleteRecord(at(w, w.root), done.topRecordId as RecordId, {
        expectedVersion: 1,
      }),
    );
    const dry = ok(await service.planEadImport(at(w, w.cataloger), input({ content })));
    expect(dry.earlier[0]).toMatchObject({ unitsDeleted: true, topRecordId: null });
    const again = await service.importEad(at(w, w.cataloger), input({ content }));
    expect(codes(again)).toEqual(["already_imported"]);
    expect(again.ok ? "" : again.issues[0]?.message).toContain("deleted since");
    // Pages of the list, newest first.
    const copy = ok(await service.importEad(at(w, w.cataloger), input({ content, asCopy: true })));
    const first = ok(await service.listEadImports(at(w, w.root)));
    expect(first.map((i) => i.id)).toEqual([copy.importId, done.importId]);
    const after = ok(await service.listEadImports(at(w, w.root), { before: copy.importId }));
    expect(after.map((i) => i.id)).toEqual([done.importId]);
    expect(codes(await service.listEadImports(at(w, w.root), { before: "x" }))).toEqual([
      "invalid_before",
    ]);
  });
  it("removing an original kept in the files store (S-075) leaves its copy to the purge", async () => {
    await ready();
    const w = await world();
    const store = await openFileStore({ dir: filesFolder(), maxFileBytes: 4 * 1024 * 1024 });
    const withStore = createService(s.writer, { files: store });
    expect(await withStore.bindFileStore()).toEqual({ ok: true });
    // Its own bytes, so no other test's copy of the sample holds the content.
    const content = single("Invented papers kept in the store");
    const sha = createHash("sha256").update(content).digest("hex");
    const done = ok(await withStore.importEad(at(w, w.cataloger), input({ content })));
    const kept = () =>
      s.owner.rows<{ kept: boolean; held: number }>(sql`
        SELECT public.stored_content_kept(${w.org}::uuid, ${sha}) AS kept,
               (SELECT count(*)::int FROM public.stored_contents
                WHERE organization_id = ${w.org}::uuid AND sha256 = ${sha}) AS held`);
    expect(await kept()).toEqual([{ kept: true, held: 1 }]);
    // Counted once, as the store's content (not again from its row).
    expect(await s.owner.transaction((q) => organizationFileBytes(q, w.org))).toBe(
      content.byteLength,
    );
    ok(await withStore.removeEadImportOriginal(at(w, w.root), done.importId));
    // No longer the import's: neither counted nor kept, its removal logged with the copy's time.
    expect(await kept()).toEqual([{ kept: false, held: 0 }]);
    expect(await s.owner.transaction((q) => organizationFileBytes(q, w.org))).toBe(0);
    const events = await s.owner.rows<{ kind: string; mtime: string | null; actor: string }>(sql`
      SELECT kind, copy_mtime_ns::text AS mtime, actor FROM public.ead_import_events
      WHERE organization_id = ${w.org}::uuid AND import_id = ${done.importId}::uuid`);
    expect(events.map((e) => [e.kind, e.actor])).toEqual([["removed", actorOf(w.root)]]);
    expect(events[0]?.mtime).toMatch(/^\d+$/);
    // Once the removal is old enough, the purge takes the copy.
    await s.owner.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.ead_import_events DISABLE TRIGGER ead_import_events_append_only`,
      );
      await q.execute(sql`UPDATE public.ead_import_events
        SET occurred_at = occurred_at - make_interval(days => 8)
        WHERE organization_id = ${w.org}::uuid`);
      await q.execute(
        sql`ALTER TABLE public.ead_import_events ENABLE ALWAYS TRIGGER ead_import_events_append_only`,
      );
    });
    const candidates = await s.owner.transaction((q) => purgeCandidates(q, w.org, null));
    expect(candidates.map((c) => c.sha256)).toContain(sha);
  });
});
