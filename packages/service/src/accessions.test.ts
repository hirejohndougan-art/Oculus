// Accessions and donor contacts through the service (T-018c, D-114), over
// a fresh database as the writer role, with the public reader for public
// output: only Donor relations (and managers) read or change them, another
// organization's answer like missing ones, numbers are unique, edits name
// their version, a record an accession names can't be deleted, and above
// all a deed that isn't signed (or a restriction in force) holds the
// records back from the publish check and the public output at once, while
// nothing of an accession ever reaches public output. Every person, record
// and number here is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type CatalogRecord,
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
  listAccessions,
  recordsNamedWithSource,
  insertTemplateVersion,
  lockAccessionHolds,
  migrate,
  openDatabase,
  isAuditCursor,
  readAuditTrail,
  publishCheckIssues,
  readPublicRecord,
  sql,
  type Database,
  type Queryable,
  type Row,
  type Sql,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

const BASE = "https://archive.example.org/records/";
const SECRET = {
  donor: "Invented Quarrington Family",
  materials: "Invented: three boxes of letters from the Bayou Street house",
  note: "Invented note: the donor's grandson is to be called first",
  restrictions: "Invented: no photographs of the letters to be shown",
  email: "quarrington@example.org",
};
const leaks = (value: unknown) =>
  Object.values(SECRET).filter((x) => JSON.stringify(value).includes(x));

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
    const roles = [`oculus_t018c_writer_${suffix}`, `oculus_t018c_reader_${suffix}`];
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

/** A service over the writer's pool that counts the statements its transactions send. */
function countingService(): { service: RecordService; count: () => number } {
  let n = 0;
  const db: Database = {
    rows: (q) => s.writer.rows(q),
    execute: (q) => s.writer.execute(q),
    close: () => Promise.resolve(),
    transaction: (work) =>
      s.writer.transaction((tx) =>
        work({
          rows: <R extends Row = Row>(q: Sql): Promise<R[]> => {
            n += 1;
            return tx.rows<R>(q);
          },
          execute: (q) => {
            n += 1;
            return tx.execute(q);
          },
        }),
      ),
  };
  return { service: createService(db), count: () => n };
}

interface World {
  org: OrganizationId;
  site: SiteId;
  donor: CatalogRecord;
  fonds: CatalogRecord;
  item: CatalogRecord;
  vase: CatalogRecord;
  donorStaff: UserId;
  cataloger: UserId;
  root: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const field = (key: string, visibility: "public" | "staff", kind = "text") => ({
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    visibility,
    inherited: false,
  });
  for (const [key, appliesTo] of [
    ["t-object", ["object"]],
    ["t-unit", ["archival_unit"]],
    ["t-agent", ["agent"]],
    ["t-asset", ["digital_asset"]],
  ] as const) {
    ok(
      await insertTemplateVersion(s.owner, {
        key,
        organizationId: org,
        label: key,
        appliesTo: [...appliesTo],
        fields: [field("description", "public"), field("rights", "public", "rights")],
      }),
    );
  }
  ok(
    await s.owner.transaction((q) =>
      insertIdentifierType(q, {
        organizationId: org,
        key: "accession_number",
        label: "Accession number",
        uniqueness: "all_time",
        public: false,
      }),
    ),
  );
  const root = folks.root;
  for (const template of ["t-object", "t-unit"]) {
    ok(
      await service.saveDublinCoreMapping(
        { organizationId: org, actor: actorOf(root) },
        template,
        {
          entries: [
            { field: "description", term: "description" },
            { field: "rights", term: "rights" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
  }
  const site = await makeSite(service, root, org, `Invented site ${tag}`);
  const person = async (name: string, role: string) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId: site });
    return userId;
  };
  const donorStaff = await person("donors", "donor_relations");
  const cataloger = await person("cataloger", "cataloger");
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
  const make = async (input: Record<string, unknown>) =>
    ok(await service.createRecord(at, input as never)).record;
  const donor = await make({
    kind: "agent",
    agentType: "family",
    title: SECRET.donor,
    templateKey: "t-agent",
    fields: {},
  });
  const fonds = await make({
    kind: "archival_unit",
    level: "fonds",
    title: "Invented letters fonds",
    templateKey: "t-unit",
    fields: { rights },
  });
  const item = await make({
    kind: "archival_unit",
    level: "item",
    parentId: fonds.id,
    title: "Invented letter of 1909",
    templateKey: "t-unit",
    fields: { rights },
  });
  const vase = await make({
    kind: "object",
    title: "Invented blue vase",
    templateKey: "t-object",
    fields: { description: "A vase.", rights },
  });
  for (const r of [fonds, item, vase]) {
    ok(await service.publish(at, r.id, { expectedVersion: 1 }));
  }
  return { org, site, donor, fonds, item, vase, donorStaff, cataloger, root };
}

const ctx = (w: World, who: UserId) => ({ organizationId: w.org, actor: actorOf(who) });

function accessionInput(w: World, over: Record<string, unknown> = {}) {
  return {
    number: { type: "accession_number", value: `2026.${String(count).padStart(3, "0")}` },
    sourceAgent: { recordId: w.donor.id, label: SECRET.donor },
    receivedOn: "2026-03-14",
    method: "gift",
    materials: SECRET.materials,
    restrictions: SECRET.restrictions,
    note: SECRET.note,
    deedStatus: "missing",
    records: [{ recordId: w.fonds.id, label: "Fonds" }],
    ...over,
  };
}

async function publicOf(w: World, id: RecordId) {
  return readPublicRecord(s.reader, w.org, w.site, id, { baseUrl: BASE });
}

describe("accessions through the service (T-018c)", () => {
  it("are read and changed by Donor relations only, never by a cataloger", async () => {
    await ready();
    const w = await world();
    const refused = await service.createAccession(ctx(w, w.cataloger), accessionInput(w));
    expect(codes(refused)).toEqual(["not_permitted"]);
    const made = ok(await service.createAccession(ctx(w, w.donorStaff), accessionInput(w)));
    expect(made.version).toBe(1);
    expect(made.accession.organizationId).toBe(w.org);
    expect(codes(await service.readAccession(ctx(w, w.cataloger), made.accession.id))).toEqual([
      "not_permitted",
    ]);
    expect(codes(await service.listAccessions(ctx(w, w.cataloger)))).toEqual(["not_permitted"]);
    const read = ok(await service.readAccession(ctx(w, w.donorStaff), made.accession.id));
    expect(read.accession.materials).toBe(SECRET.materials);
    const list = ok(await service.listAccessions(ctx(w, w.donorStaff)));
    expect(list.accessions.map((a) => a.accession.id)).toEqual([made.accession.id]);
  });

  it("keeps who authorised it, when, and the funding (S-634)", async () => {
    await ready();
    const w = await world();
    const facts = {
      authorisedBy: "Invented Collections Committee",
      authorisedOn: "2026-03-02",
      funding: "Invented Friends' fund",
    };
    const made = ok(await service.createAccession(ctx(w, w.donorStaff), accessionInput(w, facts)));
    expect(
      ok(await service.readAccession(ctx(w, w.donorStaff), made.accession.id)).accession,
    ).toMatchObject(facts);
  });

  it("accessions an open intake in one step: the accession, and the intake marked naming it (T-168d)", async () => {
    await ready();
    const w = await world();
    const d = ctx(w, w.donorStaff);
    const intake = ok(
      await service.saveIntake(
        { ...d, siteId: w.site },
        null,
        {
          siteId: w.site,
          number: "E-168D",
          status: "open",
          enteredOn: "2026-03-10",
          reason: "offered_as_gift",
          owner: { recordId: w.donor.id },
          objects: [
            { description: "The blue vase", recordId: w.vase.id },
            { description: "A loose bundle of letters" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const input = (over: Record<string, unknown> = {}) => {
      const all = accessionInput(w, over) as Record<string, unknown>;
      delete all.sourceAgent;
      delete all.records;
      return all;
    };
    // A stale intake version, or a cataloger: refused, nothing made.
    expect(
      codes(await service.accessionIntake(d, intake.intake.id, input(), { intakeVersion: 9 })),
    ).toEqual(["version_conflict"]);
    expect(
      codes(
        await service.accessionIntake(ctx(w, w.cataloger), intake.intake.id, input(), {
          intakeVersion: 1,
        }),
      ),
    ).toEqual(["not_permitted"]);
    const made = ok(
      await service.accessionIntake(d, intake.intake.id, input(), { intakeVersion: 1 }),
    );
    // The source and records come from the intake.
    expect(made.accession.sourceAgent.recordId).toBe(w.donor.id);
    expect(made.accession.records.map((r) => r.recordId)).toEqual([w.vase.id]);
    expect(made.intakeVersion).toBe(2);
    const after = ok(await service.readIntake({ ...d, siteId: w.site }, intake.intake.id));
    expect(after.intake.status).toBe("accessioned");
    expect(after.intake.accessionId).toBe(made.accession.id);
    // Once accessioned, not again; and the link isn't the person's to change.
    expect(
      codes(
        await service.accessionIntake(
          d,
          intake.intake.id,
          input({ number: { type: "accession_number", value: "2026.900" } }),
          {
            intakeVersion: 2,
          },
        ),
      ),
    ).toEqual(["intake_not_open"]);
    const rest = Object.fromEntries(
      Object.entries(after.intake).filter(([k]) => k !== "id" && k !== "organizationId"),
    );
    expect(
      codes(
        await service.saveIntake(
          { ...d, siteId: w.site },
          intake.intake.id,
          { ...rest, accessionId: w.vase.id },
          {
            expectedVersion: 2,
          },
        ),
      ),
    ).toEqual(["not_allowed"]);
    // Saved again as it is, the link stays.
    const kept = ok(
      await service.saveIntake(
        { ...d, siteId: w.site },
        intake.intake.id,
        { ...rest, notes: "Thanked." },
        {
          expectedVersion: 2,
        },
      ),
    );
    expect(kept.intake.accessionId).toBe(made.accession.id);
    // Nor reopened, which would let a second accession be made.
    expect(
      codes(
        await service.saveIntake(
          { ...d, siteId: w.site },
          intake.intake.id,
          { ...rest, status: "open" },
          { expectedVersion: 3 },
        ),
      ),
    ).toEqual(["accessioned"]);
  });

  it("answers another organization's accession like a missing one", async () => {
    await ready();
    const a = await world();
    const b = await world();
    const made = ok(await service.createAccession(ctx(a, a.donorStaff), accessionInput(a)));
    const theirs = await service.readAccession(ctx(b, b.donorStaff), made.accession.id);
    const missing = await service.readAccession(ctx(b, b.donorStaff), newRecordId());
    expect(codes(theirs)).toEqual(["unknown_accession"]);
    expect(JSON.stringify(theirs)).toBe(JSON.stringify(missing));
    // Nor can it name another organization's records.
    const across = await service.createAccession(
      ctx(b, b.donorStaff),
      accessionInput(b, { records: [{ recordId: a.vase.id, label: "Vase" }] }),
    );
    expect(across.ok).toBe(false);
    expect(leaks(across)).toEqual([]);
  });

  it("keeps numbers unique and edits to the version they were made from", async () => {
    await ready();
    const w = await world();
    const first = ok(await service.createAccession(ctx(w, w.donorStaff), accessionInput(w)));
    const again = await service.createAccession(
      ctx(w, w.donorStaff),
      accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] }),
    );
    expect(codes(again)).toEqual(["duplicate_number"]);
    const edit = { ...accessionInput(w), deedStatus: "signed", deedSignedOn: "2026-04-01" };
    const saved = ok(
      await service.updateAccession(ctx(w, w.donorStaff), first.accession.id, edit, {
        expectedVersion: 1,
      }),
    );
    expect(saved.version).toBe(2);
    const stale = await service.updateAccession(ctx(w, w.donorStaff), first.accession.id, edit, {
      expectedVersion: 1,
    });
    expect(codes(stale)).toEqual(["version_conflict"]);
    // The history keeps both versions, with who saved them.
    const [history] = await s.owner.rows<{ n: number; who: string }>(sql`
      SELECT count(*)::int AS n, min(saved_by::text) AS who FROM public.accession_versions
      WHERE organization_id = ${w.org}::uuid AND accession_id = ${first.accession.id}::uuid`);
    expect(history).toEqual({ n: 2, who: w.donorStaff });
  });

  it("shows accession saves, by number only, to whole-organization viewers (S-064)", async () => {
    await ready();
    const w = await world();
    const input = accessionInput(w);
    const first = ok(await service.createAccession(ctx(w, w.donorStaff), input));
    ok(
      await service.updateAccession(
        ctx(w, w.donorStaff),
        first.accession.id,
        { ...input, deedStatus: "signed", deedSignedOn: "2026-04-01" },
        { expectedVersion: 1 },
      ),
    );
    const lines = async (records: "all" | SiteId[], accessions = true) =>
      (
        await readAuditTrail(s.owner, w.org, { records, people: "all", accessions }, { limit: 100 })
      ).entries.filter((e) => e.type === "accession");
    expect(await lines("all")).toEqual([
      expect.objectContaining({
        actor: actorOf(w.donorStaff),
        accessionId: first.accession.id,
        version: 2,
        number: input.number.value,
      }),
      expect.objectContaining({ version: 1, number: input.number.value }),
    ]);
    expect(JSON.stringify(await lines("all"))).not.toContain(w.donor.title);
    // Only with donors.view on every site (D-036): the service gives a
    // cataloger none, a system manager both.
    expect(await lines("all", false)).toEqual([]);
    const cataloger = await service.auditTrail(ctx(w, w.cataloger), {});
    if (!cataloger.ok) throw new Error("no trail");
    expect(cataloger.value.entries.some((e) => e.type === "accession")).toBe(false);
    const root = await service.auditTrail(ctx(w, w.root), {});
    if (!root.ok) throw new Error("no trail");
    expect(root.value.entries.some((e) => e.type === "accession")).toBe(true);
  });

  it("shows deed scans attached and removed, by accession number only, under the same rule (S-095b1)", async () => {
    await ready();
    const w = await world();
    const input = accessionInput(w);
    const made = ok(await service.createAccession(ctx(w, w.donorStaff), input));
    const fileId = randomUUID();
    const hash = "ab".repeat(32);
    // The log as attaching and removing a scan write it (0133); a placing is no line.
    for (const kind of ["placing", "attached", "removed"]) {
      await s.owner.execute(sql`INSERT INTO public.accession_file_events
        (organization_id, id, kind, file_id, accession_id, sha256, byte_size, actor)
        VALUES (${w.org}::uuid, gen_random_uuid(), ${kind}, ${fileId}::uuid,
                ${made.accession.id}::uuid, ${hash}, 2048, ${actorOf(w.donorStaff)})`);
    }
    const scope = (accessions: boolean) => ({
      records: "all" as const,
      people: "all" as const,
      accessions,
    });
    const lines = async (accessions = true, filter: Record<string, unknown> = {}) =>
      (
        await readAuditTrail(s.owner, w.org, scope(accessions), { limit: 100, ...filter })
      ).entries.filter((e) => e.type === "deed_scan");
    const all = await lines();
    expect(all).toEqual([
      expect.objectContaining({
        kind: "removed",
        actor: actorOf(w.donorStaff),
        accessionId: made.accession.id,
        number: input.number.value,
        fileId,
        bytes: 2048,
      }),
      expect.objectContaining({ kind: "attached", number: input.number.value }),
    ]);
    // Never the content's hash, the donor or a file name.
    expect(JSON.stringify(all)).not.toContain(hash);
    expect(JSON.stringify(all)).not.toContain(w.donor.title);
    // Only with donors.view on every site, and never on one record's history.
    expect(await lines(false)).toEqual([]);
    expect(await lines(true, { recordId: w.donor.id })).toEqual([]);
    expect(await lines(true, { actorId: w.cataloger })).toEqual([]);
    expect((await lines(true, { actorId: w.donorStaff })).length).toBe(2);
    const cataloger = await service.auditTrail(ctx(w, w.cataloger), {});
    if (!cataloger.ok) throw new Error("no trail");
    expect(cataloger.value.entries.some((e) => e.type === "deed_scan")).toBe(false);
    const root = await service.auditTrail(ctx(w, w.root), {});
    if (!root.ok) throw new Error("no trail");
    expect(root.value.entries.filter((e) => e.type === "deed_scan").length).toBe(2);
    // Another organization's trail has none of it.
    const other = await world();
    expect(
      (await readAuditTrail(s.owner, other.org, scope(true), { limit: 100 })).entries.some(
        (e) => e.type === "deed_scan",
      ),
    ).toBe(false);
    // The trail pages through these lines by their own cursor.
    const first = await readAuditTrail(s.owner, w.org, scope(true), { limit: 1 });
    expect(first.entries[0]?.type).toBe("deed_scan");
    expect(isAuditCursor(first.next)).toBe(true);
    const second = await readAuditTrail(s.owner, w.org, scope(true), {
      limit: 1,
      after: first.next ?? "",
    });
    expect(second.entries[0]).toEqual(
      expect.objectContaining({ type: "deed_scan", kind: "attached" }),
    );
  });

  it("shows deed changes by accession number only, under the accession saves' rule (S-095b2)", async () => {
    await ready();
    const w = await world();
    const input = accessionInput(w);
    const made = ok(await service.createAccession(ctx(w, w.donorStaff), input));
    const scope = (accessions: boolean) => ({
      records: "all" as const,
      people: "all" as const,
      accessions,
    });
    const lines = async (accessions = true, filter: Record<string, unknown> = {}) =>
      (
        await readAuditTrail(s.owner, w.org, scope(accessions), { limit: 100, ...filter })
      ).entries.filter((e) => e.type === "deed");
    // A new accession with no deed yet is no line of its own.
    expect(await lines()).toEqual([]);
    ok(
      await service.updateAccession(
        ctx(w, w.donorStaff),
        made.accession.id,
        { ...input, deedStatus: "sent" },
        { expectedVersion: 1 },
      ),
    );
    ok(
      await service.updateAccession(
        ctx(w, w.root),
        made.accession.id,
        { ...input, deedStatus: "signed", deedSignedOn: "2026-04-01" },
        { expectedVersion: 2 },
      ),
    );
    // A save that changes nothing about the deed adds no line.
    ok(
      await service.updateAccession(
        ctx(w, w.donorStaff),
        made.accession.id,
        { ...input, deedStatus: "signed", deedSignedOn: "2026-04-01" },
        { expectedVersion: 3 },
      ),
    );
    const all = await lines();
    expect(all).toEqual([
      expect.objectContaining({
        actor: actorOf(w.root),
        accessionId: made.accession.id,
        number: input.number.value,
        version: 3,
        from: "sent",
        to: "signed",
        signedOn: "2026-04-01",
      }),
      expect.objectContaining({
        actor: actorOf(w.donorStaff),
        version: 2,
        from: "missing",
        to: "sent",
        signedOn: null,
      }),
    ]);
    // Never the donor.
    expect(JSON.stringify(all)).not.toContain(w.donor.title);
    expect(JSON.stringify(all)).not.toContain(w.donor.id);
    // Only with donors.view on every site, and never on one record's history.
    expect(await lines(false)).toEqual([]);
    expect(await lines(true, { recordId: w.donor.id })).toEqual([]);
    expect(await lines(true, { actorId: w.cataloger })).toEqual([]);
    expect((await lines(true, { actorId: w.root })).length).toBe(1);
    const cataloger = await service.auditTrail(ctx(w, w.cataloger), {});
    if (!cataloger.ok) throw new Error("no trail");
    expect(cataloger.value.entries.some((e) => e.type === "deed")).toBe(false);
    // A site manager of the only site holds donors.view on every site.
    const manager = await folks.member(w.org, `deed-manager-${randomUUID().slice(0, 8)}`);
    await grant(service, w.root, w.org, { userId: manager, role: "site_manager", siteId: w.site });
    const whole = await service.auditTrail(ctx(w, manager), {});
    if (!whole.ok) throw new Error("no trail");
    expect(whole.value.entries.filter((e) => e.type === "deed").length).toBe(2);
    // Once the organization has a second site, the same manager no longer
    // sees who recorded a deed change (as accession saves, S-064).
    await makeSite(service, w.root, w.org, `Second invented site ${randomUUID().slice(0, 8)}`);
    const oneSite = await service.auditTrail(ctx(w, manager), {});
    if (!oneSite.ok) throw new Error("no trail");
    expect(oneSite.value.entries.some((e) => e.type === "deed")).toBe(false);
    expect(oneSite.value.entries.some((e) => e.type === "accession")).toBe(false);
    const root = await service.auditTrail(ctx(w, w.root), {});
    if (!root.ok) throw new Error("no trail");
    expect(root.value.entries.filter((e) => e.type === "deed").length).toBe(2);
    // Another organization's trail has none of it.
    const other = await world();
    expect(
      (await readAuditTrail(s.owner, other.org, scope(true), { limit: 100 })).entries.some(
        (e) => e.type === "deed",
      ),
    ).toBe(false);
    // The trail pages through these lines by their own cursor.
    const page = await readAuditTrail(s.owner, w.org, scope(true), { limit: 100 });
    const at = page.entries.findIndex((e) => e.type === "deed");
    const upTo = await readAuditTrail(s.owner, w.org, scope(true), { limit: at + 1 });
    expect(upTo.entries.at(-1)?.type).toBe("deed");
    expect(isAuditCursor(upTo.next)).toBe(true);
    expect(upTo.next).toMatch(/_g[0-9a-f-]{36}$/);
    const after = await readAuditTrail(s.owner, w.org, scope(true), {
      limit: 100,
      after: upTo.next ?? "",
    });
    expect(after.entries).toEqual(page.entries.slice(at + 1));
  });

  it("never gives an all-time number to a second accession, even after the first gave it up", async () => {
    await ready();
    const w = await world();
    const first = ok(await service.createAccession(ctx(w, w.donorStaff), accessionInput(w)));
    ok(
      await service.updateAccession(
        ctx(w, w.donorStaff),
        first.accession.id,
        accessionInput(w, { number: { type: "accession_number", value: "2026.900" } }),
        { expectedVersion: 1 },
      ),
    );
    const reuse = await service.createAccession(
      ctx(w, w.donorStaff),
      accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] }),
    );
    expect(codes(reuse)).toEqual(["duplicate_number"]);
    // The accession that had it may take it back.
    ok(
      await service.updateAccession(ctx(w, w.donorStaff), first.accession.id, accessionInput(w), {
        expectedVersion: 2,
      }),
    );
  });

  it("names only records of sites where the person works with donors", async () => {
    await ready();
    const w = await world();
    const other = await makeSite(service, w.root, w.org, `Invented other site ${String(count)}`);
    const elsewhere = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(w.root), siteId: other },
        { kind: "object", title: "Invented elsewhere jar", templateKey: "t-object", fields: {} },
      ),
    ).record;
    const refused = await service.createAccession(
      ctx(w, w.donorStaff),
      accessionInput(w, { records: [{ recordId: elsewhere.id, label: "Jar" }] }),
    );
    expect(codes(refused)).toEqual(["not_permitted"]);
    // A system manager may.
    ok(
      await service.createAccession(
        ctx(w, w.root),
        accessionInput(w, { records: [{ recordId: elsewhere.id, label: "Jar" }] }),
      ),
    );
  });

  it("names nothing whose hold would reach another site's records", async () => {
    await ready();
    const w = await world();
    const other = await makeSite(service, w.root, w.org, `Invented far site ${String(count)}`);
    // A scan on the other site of the vase (this site): holding the vase holds it too.
    const scan = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(w.root), siteId: other },
        {
          kind: "digital_asset",
          title: "Invented scan of the vase",
          mediaType: "image/jpeg",
          represents: w.vase.id,
          templateKey: "t-asset",
          fields: {},
        },
      ),
    );
    expect(scan.record.id).toBeDefined();
    const refused = await service.createAccession(
      ctx(w, w.donorStaff),
      accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] }),
    );
    expect(codes(refused)).toEqual(["not_permitted"]);
  });

  it("waits for a publish check in flight, so the two never pass each other", async () => {
    await ready();
    const w = await world();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // A publish check holding the holds lock shared until it commits; the
    // save starts only once it holds it (under load, the save could
    // otherwise take the lock first).
    const publishing = s.owner.transaction(async (q) => {
      await lockAccessionHolds(q, w.org, "shared");
      locked();
      await held;
    });
    await holding;
    let saved = false;
    const saving = service.createAccession(ctx(w, w.donorStaff), accessionInput(w)).then((r) => {
      saved = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 400));
    expect(saved).toBe(false);
    release();
    await publishing;
    expect((await saving).ok).toBe(true);
  });

  it("refuses an input with an ID, an organization or a key it doesn't take", async () => {
    await ready();
    const w = await world();
    for (const extra of [{ id: newRecordId() }, { organizationId: w.org }, { secret: 1 }]) {
      const r = await service.createAccession(ctx(w, w.donorStaff), {
        ...accessionInput(w),
        ...extra,
      });
      expect(codes(r)).toEqual(["invalid_request"]);
    }
    // A gift can't do without a deed.
    const gift = await service.createAccession(
      ctx(w, w.donorStaff),
      accessionInput(w, { deedStatus: "not_needed" }),
    );
    expect(gift.ok).toBe(false);
    expect(leaks(gift)).toEqual([]);
  });

  it("holds records back while the deed isn't signed, in the publish check and the public output", async () => {
    await ready();
    const w = await world();
    expect((await publicOf(w, w.item.id)).ok).toBe(true);
    const made = ok(await service.createAccession(ctx(w, w.donorStaff), accessionInput(w)));
    // What it now holds back among the published: the fonds and the item below it.
    expect([...made.nowHeld].sort()).toEqual([w.fonds.id, w.item.id].sort());
    const check = await s.owner.transaction((q) => publishCheckIssues(q, w.org, w.item.id));
    expect(check.map((i) => i.code)).toContain("deed_not_signed");
    expect(leaks(check)).toEqual([]);
    const out = await publicOf(w, w.item.id);
    expect(out.ok).toBe(false);
    expect(leaks(out)).toEqual([]);
    // The vase, which the accession didn't bring in, is still public.
    expect((await publicOf(w, w.vase.id)).ok).toBe(true);
    // Signed: public again, and nothing held.
    const signed = ok(
      await service.updateAccession(
        ctx(w, w.donorStaff),
        made.accession.id,
        { ...accessionInput(w), deedStatus: "signed" },
        { expectedVersion: 1 },
      ),
    );
    expect(signed.nowHeld).toEqual([]);
    const back = await publicOf(w, w.item.id);
    expect(back.ok).toBe(true);
    expect(leaks(back)).toEqual([]);
  });

  it("holds records back while an access restriction is in force", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.createAccession(
        ctx(w, w.donorStaff),
        accessionInput(w, {
          deedStatus: "signed",
          records: [{ recordId: w.vase.id, label: "Vase" }],
          accessRestriction: { kind: "closed_until", until: "2099-01-01" },
        }),
      ),
    );
    expect(made.nowHeld).toEqual([w.vase.id]);
    const out = await publicOf(w, w.vase.id);
    expect(out.ok).toBe(false);
    expect(JSON.stringify(out)).not.toContain("2099");
    ok(
      await service.updateAccession(
        ctx(w, w.donorStaff),
        made.accession.id,
        accessionInput(w, {
          deedStatus: "signed",
          records: [{ recordId: w.vase.id, label: "Vase" }],
          accessRestriction: { kind: "closed_until", until: "2001-01-01" },
        }),
        { expectedVersion: 1 },
      ),
    );
    expect((await publicOf(w, w.vase.id)).ok).toBe(true);
  });

  it("won't delete a record an accession names, nor its source", async () => {
    await ready();
    const w = await world();
    ok(
      await service.createAccession(
        ctx(w, w.donorStaff),
        accessionInput(w, {
          deedStatus: "signed",
          records: [{ recordId: w.vase.id, label: "Vase" }],
        }),
      ),
    );
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    ok(await service.withdraw(at, w.vase.id, { expectedVersion: 2 }));
    const gone = await service.deleteRecord(at, w.vase.id, { expectedVersion: 3 });
    expect(codes(gone)).toContain("in_accession");
    const source = await service.deleteRecord(at, w.donor.id, { expectedVersion: 1 });
    expect(codes(source)).toContain("accession_source");
    expect(leaks([gone, source])).toEqual([]);
  });

  it("keeps the public reader away from accessions and contacts", async () => {
    await ready();
    const w = await world();
    ok(await service.createAccession(ctx(w, w.donorStaff), accessionInput(w)));
    for (const table of [
      "accessions",
      "accession_records",
      "accession_versions",
      "donor_contacts",
    ]) {
      await expect(
        s.reader.rows(sql`SELECT count(*) FROM public.${sqlIdent(table)}`),
      ).rejects.toThrow(/permission denied/);
    }
    await expect(
      s.reader.rows(
        sql`SELECT public.accession_holds_of(${w.org}::uuid, ARRAY[${w.fonds.id}]::uuid[])`,
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("the database's own guards (T-018c, migration 0046)", () => {
  it("keeps identity and versions, and the produced-records list, out of the writer's hands", async () => {
    await ready();
    const w = await world();
    const made = ok(await service.createAccession(ctx(w, w.donorStaff), accessionInput(w)));
    const id = made.accession.id;
    // A version that skips, or an identity change: refused.
    await expect(
      s.writer.execute(sql`UPDATE public.accessions SET version = version + 2
        WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`),
    ).rejects.toMatchObject({ code: "OC083" });
    await expect(
      s.writer.execute(sql`UPDATE public.accessions SET version = version + 1,
          created_by = ${w.cataloger}::uuid
        WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`),
    ).rejects.toMatchObject({ code: "OC082" });
    // The produced records follow the definition only; the writer can't write them.
    await expect(
      s.writer.execute(sql`INSERT INTO public.accession_records VALUES
        (${w.org}::uuid, ${id}::uuid, ${w.vase.id}::uuid)`),
    ).rejects.toThrow(/permission denied/);
    await expect(s.writer.execute(sql`DELETE FROM public.accession_versions`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      s.writer.execute(sql`DELETE FROM public.accessions WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toThrow(/permission denied/);
    const rows = await s.owner.rows<{ record_id: string }>(sql`
      SELECT record_id::text FROM public.accession_records WHERE accession_id = ${id}::uuid`);
    expect(rows.map((r) => r.record_id)).toEqual([w.fonds.id]);
  });
});

describe("donor contacts through the service (T-018c)", () => {
  it("are saved, read, changed and deleted by Donor relations only", async () => {
    await ready();
    const w = await world();
    const input = { email: SECRET.email, phone: "409-555-0100" };
    expect(
      codes(
        await service.saveDonorContact(ctx(w, w.cataloger), w.donor.id, input, {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["not_permitted"]);
    const saved = ok(
      await service.saveDonorContact(ctx(w, w.donorStaff), w.donor.id, input, {
        expectedVersion: 0,
      }),
    );
    expect(saved.version).toBe(1);
    expect(
      codes(
        await service.saveDonorContact(ctx(w, w.donorStaff), w.donor.id, input, {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect(codes(await service.readDonorContact(ctx(w, w.cataloger), w.donor.id))).toEqual([
      "not_permitted",
    ]);
    expect(ok(await service.readDonorContact(ctx(w, w.donorStaff), w.donor.id)).contact.email).toBe(
      SECRET.email,
    );
    // Only an agent has contact details.
    expect(
      codes(
        await service.saveDonorContact(ctx(w, w.donorStaff), w.vase.id, input, {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_agent"]);
    ok(await service.deleteDonorContact(ctx(w, w.donorStaff), w.donor.id, { expectedVersion: 1 }));
    expect(codes(await service.readDonorContact(ctx(w, w.donorStaff), w.donor.id))).toEqual([
      "unknown_contact",
    ]);
  });

  it("are deleted only by someone who works with donors on the agent's own site (S-058)", async () => {
    await ready();
    const w = await world();
    const other = await makeSite(service, w.root, w.org, `Invented contact site ${String(count)}`);
    const agent = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(w.root), siteId: other },
        {
          kind: "agent",
          agentType: "person",
          title: "Invented Other-Site Donor",
          templateKey: "t-agent",
          fields: {},
        },
      ),
    ).record;
    const input = { email: "other-site-donor@example.invalid" };
    ok(await service.saveDonorContact(ctx(w, w.root), agent.id, input, { expectedVersion: 0 }));
    // Donor relations on the first site only: saving is refused there, and so is deleting.
    // Since T-073a's review (D-148, D-156) an agent with no connection to the person's
    // sites is refused as one that isn't there (this test expected `not_permitted`, the
    // rule before the register was scoped by site); connected but not theirs to change
    // is still `not_permitted`, tested with the donor's connections below.
    expect(
      codes(
        await service.saveDonorContact(ctx(w, w.donorStaff), agent.id, input, {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["unknown_agent"]);
    expect(
      codes(
        await service.deleteDonorContact(ctx(w, w.donorStaff), agent.id, { expectedVersion: 1 }),
      ),
    ).toEqual(["unknown_contact"]);
    // A wrong version doesn't get past the check either.
    expect(
      codes(
        await service.deleteDonorContact(ctx(w, w.donorStaff), agent.id, { expectedVersion: 9 }),
      ),
    ).toEqual(["unknown_contact"]);
    // The contact is still there.
    expect(ok(await service.readDonorContact(ctx(w, w.root), agent.id)).contact.email).toBe(
      input.email,
    );
    // Someone who works with donors on that site may delete it.
    await grant(service, w.root, w.org, {
      userId: w.donorStaff,
      role: "donor_relations",
      siteId: other,
    });
    ok(await service.deleteDonorContact(ctx(w, w.donorStaff), agent.id, { expectedVersion: 1 }));
    expect(codes(await service.readDonorContact(ctx(w, w.root), agent.id))).toEqual([
      "unknown_contact",
    ]);
    // An ID that isn't one, or names no contact, is answered as a missing contact.
    expect(
      codes(
        await service.deleteDonorContact(ctx(w, w.donorStaff), "not-an-id", {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["unknown_contact"]);
  });
});

/** A fixed table name for the reader test (from this file's own list only). */
function sqlIdent(table: string) {
  switch (table) {
    case "accessions":
      return sql`accessions`;
    case "accession_records":
      return sql`accession_records`;
    case "accession_versions":
      return sql`accession_versions`;
    default:
      return sql`donor_contacts`;
  }
}

describe("the donor register scoped by site (S-059a, D-148; Q-13: A)", () => {
  it("shows, lists and changes only the accessions and contacts connected to the person's sites", async () => {
    await ready();
    const w = await world();
    const site2 = await makeSite(service, w.root, w.org, "Invented second site");
    const managerB = await folks.member(w.org, `manager-b-${String(count)}`);
    await grant(service, w.root, w.org, { userId: managerB, role: "site_manager", siteId: site2 });
    const everywhere = await folks.member(w.org, `donors-all-${String(count)}`);
    await grant(service, w.root, w.org, {
      userId: everywhere,
      role: "donor_relations",
      siteId: null,
    });
    const atB = { organizationId: w.org, actor: actorOf(w.root), siteId: site2 };
    const donorB = ok(
      await service.createRecord(atB, {
        kind: "agent",
        agentType: "person",
        title: "Invented second donor",
        templateKey: "t-agent",
        fields: {},
      }),
    ).record;
    const bowl = ok(
      await service.createRecord(atB, {
        kind: "object",
        title: "Invented green bowl",
        templateKey: "t-object",
        fields: {
          description: "A bowl.",
          rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        },
      }),
    ).record;

    const onA = ok(await service.createAccession(ctx(w, w.root), accessionInput(w)));
    count += 1;
    const onB = ok(
      await service.createAccession(
        ctx(w, w.root),
        accessionInput(w, {
          sourceAgent: { recordId: donorB.id, label: "Invented second donor" },
          records: [{ recordId: bowl.id, label: "Bowl" }],
        }),
      ),
    );
    const idsSeen = async (who: UserId) =>
      ok(await service.listAccessions(ctx(w, who)))
        .accessions.map((a) => a.accession.id)
        .sort();

    // Site A's donor staff and site B's manager each see their own.
    expect(await idsSeen(w.donorStaff)).toEqual([onA.accession.id]);
    expect(await idsSeen(managerB)).toEqual([onB.accession.id]);
    expect(await idsSeen(everywhere)).toEqual([onA.accession.id, onB.accession.id].sort());
    expect(codes(await service.readAccession(ctx(w, w.donorStaff), onB.accession.id))).toEqual([
      "unknown_accession",
    ]);
    expect(codes(await service.readAccession(ctx(w, managerB), onA.accession.id))).toEqual([
      "unknown_accession",
    ]);
    // Changing one of another site's is the same as a missing one.
    expect(
      codes(
        await service.updateAccession(
          ctx(w, w.donorStaff),
          onB.accession.id,
          { ...onB.accession, id: undefined, organizationId: undefined, note: "x" },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["unknown_accession"]);

    // Contacts: the agent's own site, or the source of an accession one sees.
    ok(
      await service.saveDonorContact(
        ctx(w, w.root),
        w.donor.id,
        { email: "a@example.org" },
        {
          expectedVersion: 0,
        },
      ),
    );
    ok(
      await service.saveDonorContact(
        ctx(w, w.root),
        donorB.id,
        { email: "b@example.org" },
        {
          expectedVersion: 0,
        },
      ),
    );
    expect(codes(await service.readDonorContact(ctx(w, managerB), w.donor.id))).toEqual([
      "unknown_contact",
    ]);
    expect(codes(await service.readDonorContact(ctx(w, w.donorStaff), donorB.id))).toEqual([
      "unknown_contact",
    ]);
    ok(await service.readDonorContact(ctx(w, managerB), donorB.id));
    // Donor B gives something to site A: A's donor staff now see B's contact.
    count += 1;
    ok(
      await service.createAccession(
        ctx(w, w.root),
        accessionInput(w, { sourceAgent: { recordId: donorB.id, label: "Invented second donor" } }),
      ),
    );
    ok(await service.readDonorContact(ctx(w, w.donorStaff), donorB.id));
  });
});

describe("the accession list for someone on some sites only (S-083, D-148)", () => {
  /** Site A (the world's) and a second site, each with a donor and accessions; newest last. */
  async function twoSites(onA: number, onB: number, newestOnA: number) {
    const w = await world();
    const site2 = await makeSite(service, w.root, w.org, "Invented second site");
    const managerB = await folks.member(w.org, `manager-b-${String(count)}`);
    await grant(service, w.root, w.org, { userId: managerB, role: "site_manager", siteId: site2 });
    const everywhere = await folks.member(w.org, `donors-all-${String(count)}`);
    await grant(service, w.root, w.org, {
      userId: everywhere,
      role: "donor_relations",
      siteId: null,
    });
    const donorB = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(w.root), siteId: site2 },
        {
          kind: "agent",
          agentType: "person",
          title: "Invented second donor",
          templateKey: "t-agent",
          fields: {},
        },
      ),
    ).record;
    let n = 0;
    const add = async (site: "a" | "b") => {
      n += 1;
      const made = ok(
        await service.createAccession(
          ctx(w, w.root),
          accessionInput(w, {
            number: { type: "accession_number", value: `2026.${String(count)}.${String(n)}` },
            records: [],
            ...(site === "a"
              ? {}
              : { sourceAgent: { recordId: donorB.id, label: "Invented second donor" } }),
          }),
        ),
      );
      return made.accession.id;
    };
    const a: string[] = [];
    const b: string[] = [];
    for (let i = 0; i < onA; i++) a.push(await add("a"));
    for (let i = 0; i < onB; i++) b.push(await add("b"));
    for (let i = 0; i < newestOnA; i++) a.push(await add("a"));
    return { w, site2, managerB, everywhere, a, b };
  }

  /** Every page, as the IDs shown and the `next` given. */
  async function pages(w: World, who: UserId) {
    const out: { ids: string[]; next: string | null }[] = [];
    let before: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page = ok(
        await service.listAccessions(ctx(w, who), before === undefined ? undefined : { before }),
      );
      out.push({ ids: page.accessions.map((x) => x.accession.id), next: page.next });
      if (page.next === null) break;
      before = page.next;
    }
    return out;
  }

  it("pages by what the person sees: no other site's ID as `next`, no empty pages counting the rest", async () => {
    await ready();
    // Site A's 5 lie around 210 of site B's: a page read before the filter
    // gave site A's person 2 rows and a site-B ID as `next`.
    const { w, managerB, everywhere, a, b } = await twoSites(3, 210, 2);
    const newestFirst = (ids: string[]) => [...ids].reverse();

    const mine = await pages(w, w.donorStaff);
    expect(mine).toEqual([{ ids: newestFirst(a), next: null }]);

    const theirs = await pages(w, managerB);
    expect(theirs.map((p) => p.ids.length)).toEqual([200, 10]);
    expect(theirs.flatMap((p) => p.ids)).toEqual(newestFirst(b));
    // `next` is the last accession shown, never one the person can't see.
    expect(theirs[0]?.next).toBe(theirs[0]?.ids.at(-1));

    const all = await pages(w, everywhere);
    expect(all.map((p) => p.ids.length)).toEqual([200, 15]);
    expect(new Set(all.flatMap((p) => p.ids))).toEqual(new Set([...a, ...b]));

    // Another site's accession as `before` answers exactly like an ID that
    // names no accession (and like another organization's).
    const other = await world();
    const foreign = ok(
      await service.createAccession(ctx(other, other.root), accessionInput(other)),
    );
    const missing = await service.listAccessions(ctx(w, w.donorStaff), { before: newRecordId() });
    expect(missing).toEqual({ ok: true, value: { accessions: [], next: null } });
    for (const id of [b[0], b[100], b.at(-1), foreign.accession.id]) {
      expect(await service.listAccessions(ctx(w, w.donorStaff), { before: id })).toEqual(missing);
    }
    // One's own works from anywhere in the list.
    const fromMine = ok(await service.listAccessions(ctx(w, w.donorStaff), { before: a.at(-1) }));
    expect(fromMine.accessions.map((x) => x.accession.id)).toEqual(newestFirst(a).slice(1));
    // Someone with donor access on no site, and one with only part of a
    // catalog, are refused as before.
    expect(codes(await service.listAccessions(ctx(w, w.cataloger)))).toEqual(["not_permitted"]);
  }, 180_000);

  it("lists one donor's accessions, or those whose deed still waits, as far as the person sees (S-1795)", async () => {
    await ready();
    const { w, managerB, everywhere, a, b } = await twoSites(1, 2, 1);
    const list = async (who: UserId, page: unknown) =>
      ok(await service.listAccessions(ctx(w, who), page)).accessions.map((x) => x.accession.id);
    const all = ok(await service.listAccessions(ctx(w, everywhere))).accessions;
    const donorOf = (id: string | undefined) =>
      all.find((x) => x.accession.id === id)?.accession.sourceAgent.recordId;
    expect(await list(everywhere, { donor: donorOf(b[0]) })).toEqual([b[1], b[0]]);
    expect(await list(everywhere, { donor: donorOf(b[0]), before: b[1] })).toEqual([b[0]]);
    expect(await list(managerB, { donor: donorOf(b[0]) })).toEqual([b[1], b[0]]);
    // Another site's donor reads as one who gave nothing.
    expect(await list(w.donorStaff, { donor: donorOf(b[0]) })).toEqual([]);
    expect(await list(w.donorStaff, { donor: donorOf(a[0]) })).toEqual([a[1], a[0]]);

    const oldest = ok(await service.readAccession(ctx(w, w.root), a[0]));
    const deed = async (status: string, version: number) => {
      const {
        id: _,
        organizationId: __,
        ...rest
      } = oldest.accession as unknown as Record<string, unknown>;
      ok(
        await service.updateAccession(
          ctx(w, w.root),
          a[0],
          { ...rest, deedStatus: status },
          { expectedVersion: version },
        ),
      );
    };
    const waiting = async () => (await list(everywhere, { deed: "waiting" })).includes(a[0] ?? "");
    await deed("not_needed", 1);
    expect(await waiting()).toBe(false);
    await deed("sent", 2);
    expect(await waiting()).toBe(true);
    expect(await list(managerB, { deed: "waiting" })).not.toContain(a[0]);
    await deed("signed", 3);
    expect(await waiting()).toBe(false);

    for (const [page, code] of [
      [{ donor: "x" }, "invalid_id"],
      [{ deed: "signed" }, "invalid_deed"],
      [{ site: "x" }, "invalid_request"],
    ] as const) {
      expect(codes(await service.listAccessions(ctx(w, everywhere), page))).toEqual([code]);
    }
  });

  it("chooses the same accessions as reading each one does, below a named record too", async () => {
    await ready();
    const { w, site2, managerB, a, b } = await twoSites(2, 2, 0);
    // An accession naming site A's fonds, with a unit of site B filed below
    // it: connected to both sites.
    const below = await service.createRecord(
      { organizationId: w.org, actor: actorOf(w.root), siteId: site2 },
      {
        kind: "archival_unit",
        level: "item",
        parentId: w.fonds.id,
        title: "Invented letter kept at the second site",
        templateKey: "t-unit",
        fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
      },
    );
    const shared = ok(
      await service.createAccession(
        ctx(w, w.root),
        accessionInput(w, {
          number: { type: "accession_number", value: `2026.${String(count)}.s` },
        }),
      ),
    ).accession.id;
    const everyId = [...a, ...b, shared];
    for (const who of [w.donorStaff, managerB]) {
      const listed = ok(await service.listAccessions(ctx(w, who))).accessions.map(
        (x) => x.accession.id,
      );
      const readable: string[] = [];
      for (const id of everyId) {
        if ((await service.readAccession(ctx(w, who), id)).ok) readable.push(id);
      }
      expect([...listed].sort()).toEqual([...readable].sort());
    }
    const seenByB = ok(await service.listAccessions(ctx(w, managerB))).accessions.map(
      (x) => x.accession.id,
    );
    // If the organization files across sites, the one below connects it.
    expect(seenByB.includes(shared)).toBe(below.ok);

    // The read itself: full pages of a chosen size, and nothing for no site,
    // an ID that isn't one, or a site that isn't one.
    const page = (options: Parameters<typeof listAccessions>[2]) =>
      listAccessions(s.owner, w.org, options).then((rows) =>
        rows.map((r) => (r.definition as { id: string }).id),
      );
    const first = await page({ sites: [w.site], limit: 2 });
    expect(first).toHaveLength(2);
    const rest = await page({ sites: [w.site], limit: 2, before: first[1] ?? "" });
    expect([...first, ...rest].sort()).toEqual([...a, shared].sort());
    expect(await page({ sites: [] })).toEqual([]);
    expect(await page({ sites: ["not-a-site"] })).toEqual([]);
    expect(await page({ before: "not-an-id" })).toEqual([]);
    expect(await page({ sites: [w.site], before: b[0] ?? "" })).toEqual([]);
    expect((await page({})).sort()).toEqual([...everyId].sort());
  }, 60_000);

  it("stops a list that takes too long, as the audit trail does", async () => {
    await ready();
    const { w } = await twoSites(1, 1, 0);
    const quick = createService(s.writer, { searchTimeoutMs: 200 });
    // The list waits behind a lock on the links it reads.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holding = s.owner.transaction(async (q) => {
      await q.execute(sql`LOCK TABLE public.accession_records IN ACCESS EXCLUSIVE MODE`);
      locked();
      await held;
    });
    try {
      await isLocked;
      expect(codes(await quick.listAccessions(ctx(w, w.donorStaff)))).toEqual(["timeout"]);
    } finally {
      release();
      await holding;
    }
    expect(ok(await quick.listAccessions(ctx(w, w.donorStaff))).accessions).toHaveLength(1);
  }, 60_000);
});

describe("the donor register can't be reached by moving records (S-059a's review)", () => {
  it("refuses moving a named record or a donor to a site without donor access on both", async () => {
    await ready();
    const w = await world();
    const site2 = await makeSite(service, w.root, w.org, "Invented second site");
    // Catalogs on both sites; works with donors on the second only.
    const mover = await folks.member(w.org, `mover-${String(count)}`);
    await grant(service, w.root, w.org, { userId: mover, role: "cataloger", siteId: w.site });
    await grant(service, w.root, w.org, { userId: mover, role: "cataloger", siteId: site2 });
    await grant(service, w.root, w.org, { userId: mover, role: "donor_relations", siteId: site2 });
    const atA = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const cup = ok(
      await service.createRecord(atA, {
        kind: "object",
        title: "Invented red cup",
        templateKey: "t-object",
        fields: {
          description: "A cup.",
          rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        },
      }),
    ).record;
    const plain = ok(
      await service.createRecord(atA, {
        kind: "object",
        title: "Invented plain cup",
        templateKey: "t-object",
        fields: {
          description: "A cup.",
          rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        },
      }),
    ).record;
    const giver = ok(
      await service.createRecord(atA, {
        kind: "agent",
        agentType: "person",
        title: "Invented third donor",
        templateKey: "t-agent",
        fields: {},
      }),
    ).record;
    const acc = ok(
      await service.createAccession(
        ctx(w, w.root),
        accessionInput(w, { records: [{ recordId: cup.id, label: "Cup" }] }),
      ),
    );
    ok(
      await service.saveDonorContact(
        ctx(w, w.root),
        giver.id,
        { email: "c@example.org" },
        { expectedVersion: 0 },
      ),
    );
    const asMover = { organizationId: w.org, actor: actorOf(mover), siteId: w.site };
    const move = async (r: { id: RecordId }, who = asMover) => {
      const now = ok(await service.readRecord(who, r.id));
      return service.updateRecord(
        who,
        r.id,
        { ...now.record, siteId: site2 },
        { expectedVersion: now.version },
      );
    };
    // The named record and the donor with contact details stay where they are.
    expect(codes(await move(cup))).toEqual(["in_donor_register"]);
    expect(codes(await move(giver))).toEqual(["in_donor_register"]);
    expect(codes(await service.readAccession(ctx(w, mover), acc.accession.id))).toEqual([
      "unknown_accession",
    ]);
    expect(codes(await service.readDonorContact(ctx(w, mover), giver.id))).toEqual([
      "unknown_contact",
    ]);
    // A record no accession names moves as before.
    ok(await move(plain));
    // With donor access on both sites the move goes through.
    await grant(service, w.root, w.org, { userId: mover, role: "donor_relations", siteId: w.site });
    ok(await move(cup));
  });

  it("finds a donor's connection among any number of accessions", async () => {
    await ready();
    const w = await world();
    const site2 = await makeSite(service, w.root, w.org, "Invented second site");
    const managerB = await folks.member(w.org, `manager-b2-${String(count)}`);
    await grant(service, w.root, w.org, { userId: managerB, role: "site_manager", siteId: site2 });
    const bowl = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(w.root), siteId: site2 },
        {
          kind: "object",
          title: "Invented green bowl",
          templateKey: "t-object",
          fields: {
            description: "A bowl.",
            rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
          },
        },
      ),
    ).record;
    ok(
      await service.saveDonorContact(
        ctx(w, w.root),
        w.donor.id,
        { email: "a@example.org" },
        { expectedVersion: 0 },
      ),
    );
    // Site A's donor gave one thing to site B.
    ok(
      await service.createAccession(
        ctx(w, w.root),
        accessionInput(w, { records: [{ recordId: bowl.id, label: "Bowl" }] }),
      ),
    );
    expect((await recordsNamedWithSource(s.owner, w.org, w.donor.id)).slice().sort()).toEqual(
      [bowl.id, w.donor.id].sort(),
    );
    expect(await recordsNamedWithSource(s.owner, w.org, bowl.id)).toEqual([]);
    ok(await service.readDonorContact(ctx(w, managerB), w.donor.id));
    // Someone who works with donors on site B reads the donor's details through that
    // accession, and is told plainly that they aren't theirs to change or remove
    // (the donor's own site is A): `not_permitted`, not "missing" (T-073a's review).
    const donorsB = await folks.member(w.org, `donors-b2-${String(count)}`);
    await grant(service, w.root, w.org, {
      userId: donorsB,
      role: "donor_relations",
      siteId: site2,
    });
    expect(ok(await service.readDonorContact(ctx(w, donorsB), w.donor.id)).version).toBe(1);
    expect(
      codes(
        await service.saveDonorContact(
          ctx(w, donorsB),
          w.donor.id,
          { email: "b@example.org" },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(await service.deleteDonorContact(ctx(w, donorsB), w.donor.id, { expectedVersion: 1 })),
    ).toEqual(["not_permitted"]);
    expect(ok(await service.readDonorContact(ctx(w, w.root), w.donor.id)).contact.email).toBe(
      "a@example.org",
    );
  });
});
describe("the donor list (T-073c1)", () => {
  it("lists only the donors, and counts only the accessions, connected to the person's sites", async () => {
    await ready();
    const w = await world();
    const site2 = await makeSite(service, w.root, w.org, "Invented list site");
    const managerB = await folks.member(w.org, `list-manager-b-${String(count)}`);
    await grant(service, w.root, w.org, { userId: managerB, role: "site_manager", siteId: site2 });
    const everywhere = await folks.member(w.org, `list-donors-all-${String(count)}`);
    await grant(service, w.root, w.org, {
      userId: everywhere,
      role: "donor_relations",
      siteId: null,
    });
    const atB = { organizationId: w.org, actor: actorOf(w.root), siteId: site2 };
    const agentOnB = async (title: string) =>
      ok(
        await service.createRecord(atB, {
          kind: "agent",
          agentType: "person",
          title,
          templateKey: "t-agent",
          fields: {},
        }),
      ).record;
    const donorB = await agentOnB("Invented list donor B");
    const donorC = await agentOnB("Invented list donor C");

    count += 1;
    ok(
      await service.createAccession(
        ctx(w, w.root),
        accessionInput(w, { receivedOn: "2024-03-01" }),
      ),
    );
    count += 1;
    ok(
      await service.createAccession(
        ctx(w, w.root),
        accessionInput(w, {
          receivedOn: "2025-06-01",
          sourceAgent: { recordId: donorB.id, label: "B (as typed)" },
          records: [],
        }),
      ),
    );
    // Donor C has contact details and no accession.
    ok(
      await service.saveDonorContact(
        ctx(w, w.root),
        donorC.id,
        { phone: "555-0100" },
        { expectedVersion: 0 },
      ),
    );

    const seen = async (who: UserId) =>
      ok(await service.listDonors(ctx(w, who))).donors.map((d) => [
        d.agentId,
        d.accessions,
        d.lastReceivedOn,
        d.hasContact,
      ]);

    expect(codes(await service.listDonors(ctx(w, w.cataloger)))).toEqual(["not_permitted"]);
    expect(await seen(w.donorStaff)).toEqual([[w.donor.id, 1, "2024-03-01", false]]);
    expect(await seen(managerB)).toEqual([
      [donorB.id, 1, "2025-06-01", false],
      [donorC.id, 0, null, true],
    ]);
    const all = ok(await service.listDonors(ctx(w, everywhere)));
    expect(all.complete).toBe(true);
    expect(all.donors.map((d) => d.agentId)).toEqual([donorB.id, w.donor.id, donorC.id]);
    // The label is the agent record's title, not what was typed on the accession.
    expect(all.donors[0]?.label).toBe("Invented list donor B");

    // Donor B gives to site A: site A's staff see B, with only that accession.
    count += 1;
    ok(
      await service.createAccession(
        ctx(w, w.root),
        accessionInput(w, {
          receivedOn: "2023-01-15",
          sourceAgent: { recordId: donorB.id, label: "B" },
        }),
      ),
    );
    expect(await seen(w.donorStaff)).toEqual([
      [w.donor.id, 1, "2024-03-01", false],
      [donorB.id, 1, "2023-01-15", false],
    ]);
    expect((await seen(everywhere)).find((d) => d[0] === donorB.id)).toEqual([
      donorB.id,
      2,
      "2025-06-01",
      false,
    ]);
  });

  it("asks the database as much for a dozen accessions as for one (S-1781)", async () => {
    await ready();
    const w = await world();
    const counting = countingService();
    const asked = async () => {
      const before = counting.count();
      const list = ok(await counting.service.listDonors(ctx(w, w.donorStaff)));
      return [counting.count() - before, list.donors[0]?.accessions];
    };
    const add = async () => {
      count += 1;
      ok(await service.createAccession(ctx(w, w.root), accessionInput(w)));
    };
    await add();
    const [one, first] = await asked();
    expect(first).toBe(1);
    for (let i = 0; i < 11; i += 1) await add();
    expect(await asked()).toEqual([one, 12]);
  });

  it("says what an accession holds back without a question for each record (S-1781)", async () => {
    await ready();
    const w = await world();
    const counting = countingService();
    const save = async (records: readonly CatalogRecord[]) => {
      count += 1;
      const before = counting.count();
      const made = ok(
        await counting.service.createAccession(
          ctx(w, w.donorStaff),
          accessionInput(w, { records: records.map((r) => ({ recordId: r.id, label: "One" })) }),
        ),
      );
      expect([...made.nowHeld].sort()).toEqual(records.map((r) => r.id).sort());
      return counting.count() - before;
    };
    expect(await save([w.vase, w.item])).toBe(await save([w.vase]));
  });
});
