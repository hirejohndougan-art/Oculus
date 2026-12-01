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
  grantPublicReaderRole,
  grantWriterRole,
  insertIdentifierType,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  organizationFileBytes,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { MAX_EAD_IMPORT_UNITS } from "./ead-import.js";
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

  it("refuses a file with more units than one import makes, before planning, and writes nothing", async () => {
    await ready();
    const w = await world();
    const components = `<c level="file"><did><unittitle>F</unittitle></did></c>`.repeat(
      MAX_EAD_IMPORT_UNITS,
    );
    const content = xml(`<dsc>${components}</dsc>`);
    const dry = await service.planEadImport(at(w, w.cataloger), input({ content }));
    expect(codes(dry)).toEqual(["too_many_units"]);
    const done = await service.importEad(at(w, w.cataloger), input({ content }));
    expect(codes(done)).toEqual(["too_many_units"]);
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
});
