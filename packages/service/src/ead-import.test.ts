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
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertIdentifierType,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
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
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { openFileStore } from "./file-store.js";
import type { FileScanner } from "./file-scans.js";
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
    const dir = mkdtempSync(join(tmpdir(), "oculus-ead-store-"));
    try {
      const store = await openFileStore({ dir, maxFileBytes: 4 * 1024 * 1024 });
      expect(await createService(s.owner, { files: store }).bindFileStore()).toEqual({ ok: true });
      let verdict: Awaited<ReturnType<FileScanner["scan"]>> = { ok: true, verdict: "clean" };
      const scanner: FileScanner = {
        maxBytes: 1024 * 1024,
        timeoutMs: 1000,
        scan: async (source) => {
          // Reads it all, as clamd would.
          let size = 0;
          for await (const chunk of source) size += (chunk as Buffer).length;
          expect(size).toBe(FILE.byteLength);
          return verdict;
        },
      };
      const scanned = createService(s.writer, { files: store, scanner });
      try {
        const done = ok(await scanned.importEad(at(w, w.cataloger), input()));
        const sha = createHash("sha256").update(FILE).digest("hex");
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
        await scanned.stopFileScans();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
