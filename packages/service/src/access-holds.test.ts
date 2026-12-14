// The access-holds pass (T-034f, D-123), over a fresh database as the
// writer role, with the public reader for public output: published records
// an accession holds back are withdrawn as a version by the pass, records
// it withdrew are published again once nothing holds them (on the
// organization's own day), people's own decisions are never undone, a dry
// run changes nothing, and nothing of an accession reaches the change log.
// Every person, record and number here is invented.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type CatalogRecord,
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
  readPublicRecord,
  writeApprovalStep,
  changedAboveSince,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  storeDirectVersion,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import {
  ACCESS_HOLDS_ACTOR,
  HOLD_PUBLISH_REASON,
  HOLD_WITHDRAW_REASON,
  applyAccessHolds,
} from "./access-holds.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

const BASE = "https://archive.example.org/records/";
const SECRET = {
  donor: "Invented Thibodeaux Family",
  materials: "Invented: two albums of bayou photographs",
  restrictions: "Invented: closed until the family says otherwise",
  note: "Invented note: call the eldest daughter first",
};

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
    const roles = [`oculus_t034f_writer_${suffix}`, `oculus_t034f_reader_${suffix}`];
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

interface World {
  org: OrganizationId;
  site: SiteId;
  donor: CatalogRecord;
  fonds: CatalogRecord;
  item: CatalogRecord;
  vase: CatalogRecord;
  donorStaff: UserId;
  root: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const field = (key: string, kind = "text") => ({
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    visibility: "public" as const,
    inherited: false,
  });
  for (const [key, appliesTo] of [
    ["t-object", ["object"]],
    ["t-unit", ["archival_unit"]],
    ["t-agent", ["agent"]],
  ] as const) {
    ok(
      await insertTemplateVersion(s.owner, {
        key,
        organizationId: org,
        label: key,
        appliesTo: [...appliesTo],
        fields: [field("description"), field("rights", "rights")],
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
  const donorStaff = await folks.member(org, `donors-${tag}`);
  await grant(service, root, org, { userId: donorStaff, role: "donor_relations", siteId: site });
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
    title: "Invented photographs fonds",
    templateKey: "t-unit",
    fields: { rights },
  });
  const item = await make({
    kind: "archival_unit",
    level: "item",
    parentId: fonds.id,
    title: "Invented photograph of 1915",
    templateKey: "t-unit",
    fields: { rights },
  });
  const vase = await make({
    kind: "object",
    title: "Invented green vase",
    templateKey: "t-object",
    fields: { description: "A vase.", rights },
  });
  for (const r of [fonds, item, vase]) {
    ok(await service.publish(at, r.id, { expectedVersion: 1 }));
  }
  return { org, site, donor, fonds, item, vase, donorStaff, root };
}

const root = (w: World) => ({ organizationId: w.org, actor: actorOf(w.root), siteId: w.site });
const donors = (w: World) => ({ organizationId: w.org, actor: actorOf(w.donorStaff) });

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

async function stateOf(w: World, id: RecordId): Promise<string> {
  const [row] = await s.owner.rows<{ workflow_state: string }>(sql`
    SELECT workflow_state FROM public.records
    WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`);
  return row?.workflow_state ?? "missing";
}

async function moves(w: World, id: RecordId) {
  return s.owner.rows<{ actor: string; action: string; reason: string | null }>(sql`
    SELECT actor, action, reason FROM public.record_versions
    WHERE organization_id = ${w.org}::uuid AND record_id = ${id}::uuid
      AND action IN ('publish', 'withdraw')
    ORDER BY version`);
}

async function isPublic(w: World, id: RecordId): Promise<boolean> {
  return (await readPublicRecord(s.reader, w.org, w.site, id, { baseUrl: BASE })).ok;
}

const pass = (w: World, apply = true) =>
  applyAccessHolds(s.writer, { apply, organizationId: w.org });

async function organizationDay(org: OrganizationId): Promise<string> {
  const [row] = await s.owner.rows<{ today: string }>(
    sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
  );
  return row?.today ?? "";
}

function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

describe("the access-holds pass (T-034f)", () => {
  it("withdraws published records an unsigned deed holds back, and publishes them again once it's signed", async () => {
    await ready();
    const w = await world();
    const made = ok(await service.createAccession(donors(w), accessionInput(w)));
    // A dry run says what it would do and changes nothing.
    const dry = await pass(w, false);
    expect(dry).toMatchObject({ dryRun: true, withdrawn: 2, published: 0, failed: 0 });
    expect(await stateOf(w, w.fonds.id)).toBe("published");

    const first = await pass(w);
    expect(first).toMatchObject({ dryRun: false, withdrawn: 2, published: 0, failed: 0 });
    expect(await stateOf(w, w.fonds.id)).toBe("withdrawn");
    expect(await stateOf(w, w.item.id)).toBe("withdrawn");
    expect(await stateOf(w, w.vase.id)).toBe("published");
    expect((await moves(w, w.item.id)).at(-1)).toEqual({
      actor: ACCESS_HOLDS_ACTOR,
      action: "withdraw",
      reason: HOLD_WITHDRAW_REASON,
    });
    // Nothing of the accession is in the change log.
    const log = JSON.stringify(await moves(w, w.item.id));
    for (const secret of Object.values(SECRET)) expect(log).not.toContain(secret);
    expect(log).not.toContain("2026.");

    // Run again: nothing more to do, and it stays withdrawn while held.
    expect(await pass(w)).toMatchObject({ withdrawn: 0, published: 0, stillHeld: 2 });

    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        accessionInput(w, { deedStatus: "signed" }),
        { expectedVersion: 1 },
      ),
    );
    expect(await pass(w, false)).toMatchObject({ dryRun: true, published: 2 });
    expect(await stateOf(w, w.item.id)).toBe("withdrawn");
    expect(await pass(w)).toMatchObject({ withdrawn: 0, published: 2, stillHeld: 0 });
    expect(await stateOf(w, w.fonds.id)).toBe("published");
    expect(await stateOf(w, w.item.id)).toBe("published");
    expect((await moves(w, w.item.id)).at(-1)).toEqual({
      actor: ACCESS_HOLDS_ACTOR,
      action: "publish",
      reason: HOLD_PUBLISH_REASON,
    });
    expect(await isPublic(w, w.item.id)).toBe(true);
    // And nothing left to do.
    expect(await pass(w)).toMatchObject({ withdrawn: 0, published: 0, stillHeld: 0 });
  });

  it("ends an access restriction on the organization's own day, not before", async () => {
    await ready();
    const w = await world();
    // Always ahead of UTC (UTC+14): its day is the UTC day or the next.
    ok(
      await service.changeOrganizationTimeZone(
        { organizationId: w.org, actor: actorOf(w.root) },
        "Pacific/Kiritimati",
      ),
    );
    const today = await organizationDay(w.org);
    const restricted = (until: string) =>
      accessionInput(w, {
        deedStatus: "signed",
        records: [{ recordId: w.vase.id, label: "Vase" }],
        accessRestriction: { kind: "closed_until", until },
      });
    const made = ok(await service.createAccession(donors(w), restricted(nextDay(today))));
    expect(await pass(w)).toMatchObject({ withdrawn: 1 });
    expect(await stateOf(w, w.vase.id)).toBe("withdrawn");
    expect(await isPublic(w, w.vase.id)).toBe(false);

    // Ends today, on the organization's day: published again.
    ok(
      await service.updateAccession(donors(w), made.accession.id, restricted(today), {
        expectedVersion: 1,
      }),
    );
    expect(await pass(w)).toMatchObject({ published: 1, withdrawn: 0 });
    expect(await stateOf(w, w.vase.id)).toBe("published");
    expect(await isPublic(w, w.vase.id)).toBe(true);
  });

  it("never undoes a person's own decision", async () => {
    await ready();
    const w = await world();
    const made = ok(await service.createAccession(donors(w), accessionInput(w)));
    // A person withdrew the item themselves before the pass ran.
    const item = ok(await service.readRecord(root(w), w.item.id));
    ok(await service.withdraw(root(w), w.item.id, { expectedVersion: item.version }));
    expect(await pass(w)).toMatchObject({ withdrawn: 1 });
    // A person sends the pass's withdrawn fonds back for review.
    const fonds = ok(await service.readRecord(root(w), w.fonds.id));
    ok(await service.submitForReview(root(w), w.fonds.id, { expectedVersion: fonds.version }));
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        accessionInput(w, { deedStatus: "signed" }),
        { expectedVersion: 1 },
      ),
    );
    expect(await pass(w)).toMatchObject({ published: 0, withdrawn: 0 });
    expect(await stateOf(w, w.item.id)).toBe("withdrawn");
    expect(await stateOf(w, w.fonds.id)).toBe("ready_for_review");
  });

  it("counts a record it can't change as failed, says why in a code, and leaves it withdrawn", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.createAccession(
        donors(w),
        accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] }),
      ),
    );
    expect(await pass(w)).toMatchObject({ withdrawn: 1 });
    // While withdrawn, its stored row is changed outside any version (a
    // repair by hand): the change of state refuses to write from it.
    await s.owner.transaction(async (q) => {
      for (const t of ["zzzz_records_version_step", "zzzz_records_have_version"]) {
        await q.rows(sql`SELECT set_config('oculus_test.trigger', ${t}, true)`);
        await q.execute(sql`DO $$ BEGIN
          EXECUTE format('ALTER TABLE public.records DISABLE TRIGGER %I',
                         current_setting('oculus_test.trigger'));
        END $$`);
      }
      await q.execute(sql`UPDATE public.records SET fields = fields - 'rights'
                          WHERE organization_id = ${w.org}::uuid AND id = ${w.vase.id}::uuid`);
      // Put back as the migrations made them (always on, 0012).
      await q.execute(
        sql`ALTER TABLE public.records ENABLE ALWAYS TRIGGER zzzz_records_version_step`,
      );
      await q.execute(
        sql`ALTER TABLE public.records ENABLE ALWAYS TRIGGER zzzz_records_have_version`,
      );
    });
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        accessionInput(w, {
          deedStatus: "signed",
          records: [{ recordId: w.vase.id, label: "Vase" }],
        }),
        { expectedVersion: 1 },
      ),
    );
    const told: unknown[] = [];
    const result = await applyAccessHolds(s.writer, {
      apply: true,
      organizationId: w.org,
      onError: (e) => told.push(e),
    });
    expect(result).toMatchObject({ published: 0, failed: 1 });
    expect(told).toHaveLength(1);
    expect((told[0] as { code?: unknown }).code).toMatch(/^[a-z_]+$/);
    expect(await stateOf(w, w.vase.id)).toBe("withdrawn");
    expect(await isPublic(w, w.vase.id)).toBe(false);
  });

  it("touches only the organization it is given, and every one without", async () => {
    await ready();
    const a = await world();
    const b = await world();
    ok(await service.createAccession(donors(a), accessionInput(a)));
    ok(await service.createAccession(donors(b), accessionInput(b)));
    expect(await pass(a)).toMatchObject({ withdrawn: 2 });
    expect(await stateOf(b, b.fonds.id)).toBe("published");
    const all = await applyAccessHolds(s.writer, { apply: true });
    expect(all.withdrawn).toBeGreaterThanOrEqual(2);
    expect(await stateOf(b, b.fonds.id)).toBe("withdrawn");
  });

  it("reads every page, so no record waits behind others that never change", async () => {
    await ready();
    const w = await world();
    const made = ok(await service.createAccession(donors(w), accessionInput(w)));
    const paged = await applyAccessHolds(s.writer, {
      apply: true,
      organizationId: w.org,
      pageSize: 1,
    });
    expect(paged).toMatchObject({ withdrawn: 2, failed: 0 });
    expect(await stateOf(w, w.item.id)).toBe("withdrawn");
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        accessionInput(w, { deedStatus: "signed" }),
        { expectedVersion: 1 },
      ),
    );
    const again = await applyAccessHolds(s.writer, {
      apply: true,
      organizationId: w.org,
      pageSize: 1,
    });
    expect(again).toMatchObject({ published: 2, failed: 0 });
  });

  it("leaves a record for a person when a record above it was changed since", async () => {
    await ready();
    const w = await world();
    const made = ok(await service.createAccession(donors(w), accessionInput(w)));
    expect(await pass(w)).toMatchObject({ withdrawn: 2 });
    // A person edits the withdrawn fonds: what the item inherits may change.
    const fonds = ok(await service.readRecord(root(w), w.fonds.id));
    ok(
      await service.updateRecord(
        root(w),
        w.fonds.id,
        { ...fonds.record, fields: { ...fonds.record.fields, description: "Edited by a person." } },
        { expectedVersion: fonds.version },
      ),
    );
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        accessionInput(w, { deedStatus: "signed" }),
        { expectedVersion: 1 },
      ),
    );
    expect(await pass(w)).toMatchObject({ published: 0, blocked: 1 });
    expect(await stateOf(w, w.fonds.id)).toBe("withdrawn");
    expect(await stateOf(w, w.item.id)).toBe("withdrawn");
  });

  it("publishes nothing a person edited after the pass withdrew it", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.createAccession(
        donors(w),
        accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] }),
      ),
    );
    expect(await pass(w)).toMatchObject({ withdrawn: 1 });
    const vase = ok(await service.readRecord(root(w), w.vase.id));
    ok(
      await service.updateRecord(
        root(w),
        w.vase.id,
        { ...vase.record, fields: { ...vase.record.fields, description: "A vase, edited." } },
        { expectedVersion: vase.version },
      ),
    );
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        accessionInput(w, {
          deedStatus: "signed",
          records: [{ recordId: w.vase.id, label: "Vase" }],
        }),
        { expectedVersion: 1 },
      ),
    );
    expect(await pass(w)).toMatchObject({ published: 0, withdrawn: 0, blocked: 0 });
    expect(await stateOf(w, w.vase.id)).toBe("withdrawn");
  });

  it("leaves an organization alone while its time zone is no longer known", async () => {
    await ready();
    const w = await world();
    ok(await service.createAccession(donors(w), accessionInput(w)));
    // A zone PostgreSQL no longer knows (as after an OS time zone update):
    // stored past the trigger, as only an owner could.
    await s.owner.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.organizations DISABLE TRIGGER organizations_check_time_zone`,
      );
      await q.execute(sql`UPDATE public.organizations SET time_zone = 'America/Nowhere_Invented'
                          WHERE id = ${w.org}::uuid`);
      await q.execute(
        sql`ALTER TABLE public.organizations ENABLE ALWAYS TRIGGER organizations_check_time_zone`,
      );
    });
    expect(await pass(w)).toMatchObject({ withdrawn: 0, unknownDay: 1 });
    expect(await stateOf(w, w.fonds.id)).toBe("published");
  });

  it("leaves a record for a person when a file was attached or removed since the pass withdrew it", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.createAccession(
        donors(w),
        accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] }),
      ),
    );
    expect((await pass(w)).withdrawn).toBe(1);
    // A scan attached while it is off the site (the file log's row, as the
    // file store writes it): it writes no version of the record.
    await s.owner.execute(sql`
      INSERT INTO public.stored_file_events
        (organization_id, id, kind, file_id, record_id, sha256, byte_size, actor)
      VALUES (${w.org}::uuid, ${crypto.randomUUID()}::uuid, 'attached', ${crypto.randomUUID()}::uuid,
              ${w.vase.id}::uuid, ${"ab".repeat(32)}, 10, ${actorOf(w.root)})`);
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        {
          ...accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] }),
          deedStatus: "signed",
        },
        { expectedVersion: 1 },
      ),
    );
    const report = await pass(w);
    expect([report.published, report.blocked, report.failed]).toEqual([0, 1, 0]);
    expect(await stateOf(w, w.vase.id)).toBe("withdrawn");
    expect(await isPublic(w, w.vase.id)).toBe(false);
  });

  it("leaves a record for a person after an identifier-only save (S-109; they write a version since S-061)", async () => {
    await ready();
    const w = await world();
    ok(
      await s.owner.transaction((q) =>
        insertIdentifierType(q, {
          organizationId: w.org,
          key: "object_number",
          label: "Object number",
          uniqueness: "all_time",
          public: true,
        }),
      ),
    );
    const input = accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] });
    const made = ok(await service.createAccession(donors(w), input));
    expect((await pass(w)).withdrawn).toBe(1);
    // Only its numbers change while the pass has it withdrawn.
    const vase = ok(await service.readRecord(root(w), w.vase.id));
    const saved = ok(
      await service.saveIdentifiers(
        root(w),
        w.vase.id,
        { current: [{ type: "object_number", value: "INV-1909-7", primary: true }], former: [] },
        { expectedVersion: vase.version },
      ),
    );
    expect(saved.version).toBe(vase.version + 1);
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        { ...input, deedStatus: "signed" },
        { expectedVersion: 1 },
      ),
    );
    // Its newest version is a person's now: not the pass's to publish, so
    // the new number doesn't go public without anyone deciding it.
    expect(await pass(w)).toMatchObject({ published: 0, blocked: 0, stillHeld: 0, failed: 0 });
    expect(await stateOf(w, w.vase.id)).toBe("withdrawn");
    expect(await isPublic(w, w.vase.id)).toBe(false);
  });

  it("withdraws only once no older transaction is open, so an edit above can't look older than it is (S-109)", async () => {
    await ready();
    const w = await world();
    // Only the item is held: the fonds above it stays published and editable.
    const input = accessionInput(w, { records: [{ recordId: w.item.id, label: "Item" }] });
    const made = ok(await service.createAccession(donors(w), input));
    let write: () => void = () => undefined;
    const mayWrite = new Promise<void>((resolve) => {
      write = resolve;
    });
    let began: () => void = () => undefined;
    const hasBegun = new Promise<void>((resolve) => {
      began = resolve;
    });
    // A staff write's transaction (the writer's role, as the service's own):
    // begun, so its versions' time is fixed, before the pass runs; it
    // writes the fonds only afterwards. Its version would be stamped before
    // a withdrawal made meanwhile, though written after it.
    const edit = s.writer.transaction(async (q) => {
      await q.rows(sql`SELECT now()`);
      began();
      await mayWrite;
      await q.execute(sql`
        UPDATE public.records
        SET title = 'Invented letters fonds, retitled meanwhile', version = version + 1,
            updated_at = date_trunc('milliseconds', clock_timestamp()) + interval '1 millisecond'
        WHERE organization_id = ${w.org}::uuid AND id = ${w.fonds.id}::uuid`);
      await storeDirectVersion(q, w.org, w.fonds.id);
    });
    const errors: unknown[] = [];
    try {
      await hasBegun;
      // Not withdrawn while that transaction is open: tried again, then
      // left for the next pass (the public output refuses it meanwhile).
      const waiting = await applyAccessHolds(s.writer, {
        apply: true,
        organizationId: w.org,
        onError: (e) => errors.push(e),
      });
      expect(waiting).toMatchObject({ withdrawn: 0, failed: 1 });
      expect(String(errors[0])).toContain("an older transaction is still open");
      expect(await stateOf(w, w.item.id)).toBe("published");
      expect(await isPublic(w, w.item.id)).toBe(false);
    } finally {
      write();
      await edit;
    }
    // The edit has committed: it is before the withdrawal, in every sense.
    expect(await pass(w)).toMatchObject({ withdrawn: 1, failed: 0 });
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        { ...input, deedStatus: "signed" },
        { expectedVersion: 1 },
      ),
    );
    expect(await pass(w)).toMatchObject({ published: 1, blocked: 0, failed: 0 });

    // And an edit above after the withdrawal blocks, even one stamped in
    // the withdrawal's own millisecond (`>=`): asked of the read itself.
    const held = ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        { ...input, deedStatus: "missing" },
        { expectedVersion: 2 },
      ),
    );
    expect(held.version).toBe(3);
    expect(await pass(w)).toMatchObject({ withdrawn: 1 });
    const [at] = await s.owner.rows<{ version: number }>(sql`
      SELECT version FROM public.records
      WHERE organization_id = ${w.org}::uuid AND id = ${w.item.id}::uuid`);
    expect(
      await changedAboveSince(s.owner, w.org, w.item.id, at?.version ?? 0, ACCESS_HOLDS_ACTOR),
    ).toBe(false);
    // The item's own withdrawal row stands in for "a version above written
    // in the same millisecond": asked about the record below it.
    const fonds = ok(await service.readRecord(root(w), w.fonds.id));
    ok(
      await service.updateRecord(
        root(w),
        w.fonds.id,
        { ...fonds.record, fields: { ...fonds.record.fields, description: "Edited after." } },
        { expectedVersion: fonds.version },
      ),
    );
    expect(
      await changedAboveSince(s.owner, w.org, w.item.id, at?.version ?? 0, ACCESS_HOLDS_ACTOR),
    ).toBe(true);
  });

  it("holds an edit above back until its withdrawal has committed (S-109)", async () => {
    await ready();
    const w = await world();
    ok(
      await service.createAccession(
        donors(w),
        accessionInput(w, { records: [{ recordId: w.item.id, label: "Item" }] }),
      ),
    );
    // A dry run rolls each record back by an error: caught here while the
    // step's transaction is still open, another session tries the fonds.
    const other = openDatabase(s.testDb.url, { max: 1 });
    const seen: boolean[] = [];
    try {
      const report = applyAccessHolds(
        {
          ...s.writer,
          transaction: (work) =>
            s.writer.transaction(async (tx) => {
              const done = await work(tx).catch(async (error: unknown) => {
                // Before the pass's transaction ends: can the fonds be edited?
                const blocked = await other
                  .transaction(async (q) => {
                    await q.execute(sql`SET LOCAL lock_timeout = '200ms'`);
                    await q.rows(sql`
                      SELECT 1 FROM public.records
                      WHERE organization_id = ${w.org}::uuid AND id = ${w.fonds.id}::uuid
                      FOR NO KEY UPDATE`);
                    return false;
                  })
                  // Only a lock wait that ran out counts as held.
                  .catch((refused: unknown) => (refused as { code?: string }).code === "55P03");
                seen.push(blocked);
                throw error;
              });
              return done;
            }),
        },
        { apply: false, organizationId: w.org },
      );
      expect(await report).toMatchObject({ dryRun: true, withdrawn: 1 });
      // The item's withdrawal held the fonds above it locked.
      expect(seen).toContain(true);
    } finally {
      await other.close();
    }
  });

  it("publishes no record that has a change waiting for approval, even once the step is off (S-109, D-140)", async () => {
    await ready();
    const w = await world();
    const input = accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] });
    // The step is on; a change of the published vase is proposed and waits.
    ok(await writeApprovalStep(s.owner, w.org, true, w.root));
    const vase = ok(await service.readRecord(root(w), w.vase.id));
    const change = ok(
      await service.proposeRecordChange(
        root(w),
        w.vase.id,
        { ...vase.record, fields: { ...vase.record.fields, description: "A vase, proposed." } },
        { expectedVersion: vase.version },
      ),
    );
    const made = ok(await service.createAccession(donors(w), input));
    expect((await pass(w)).withdrawn).toBe(1);
    // Since S-086b2b the withdrawal closes that change (it was proposed
    // from a version the record no longer has, and could never be applied).
    expect(ok(await service.readPendingChange(root(w), change.id))).toMatchObject({
      state: "closed",
      decisionReason: "record_changed",
    });
    // A change that does wait for the withdrawn record, at the version it
    // has now (as one proposed for a withdrawn record that a published
    // record depends on waits), written here as the closed one was asked.
    const waiting = randomUUID();
    await s.owner.execute(sql`
      INSERT INTO public.pending_record_changes (organization_id, id, record_id, base_version,
        request, reason, proposed_by)
      SELECT p.organization_id, ${waiting}::uuid, p.record_id, r.version, p.request, p.reason,
        p.proposed_by
      FROM public.pending_record_changes p
      JOIN public.records r ON r.organization_id = p.organization_id AND r.id = p.record_id
      WHERE p.id = ${change.id}::uuid`);
    // The step is turned off and the deed signed: the change still waits.
    ok(await writeApprovalStep(s.owner, w.org, false, w.root));
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        { ...input, deedStatus: "signed" },
        { expectedVersion: 1 },
      ),
    );
    expect(await pass(w)).toMatchObject({ published: 0, blocked: 1, failed: 0 });
    expect(await stateOf(w, w.vase.id)).toBe("withdrawn");
    // Taken back by its proposer: nothing waits, and the pass publishes it.
    ok(await service.withdrawRecordChange(root(w), waiting));
    expect(await pass(w)).toMatchObject({ published: 1, blocked: 0, failed: 0 });
    expect(await stateOf(w, w.vase.id)).toBe("published");
  });

  it("leaves publishing to the reviewer when the approval step is on (blocked, not failed)", async () => {
    await ready();
    const w = await world();
    const input = accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] });
    const made = ok(await service.createAccession(donors(w), input));
    expect((await pass(w)).withdrawn).toBe(1);
    ok(await writeApprovalStep(s.owner, w.org, true, w.root));
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        { ...input, deedStatus: "signed" },
        { expectedVersion: 1 },
      ),
    );
    const errors: unknown[] = [];
    const report = await applyAccessHolds(s.writer, {
      apply: true,
      organizationId: w.org,
      onError: (e) => errors.push(e),
    });
    expect([report.published, report.blocked, report.failed]).toEqual([0, 1, 0]);
    expect(errors).toEqual([]);
    expect(await stateOf(w, w.vase.id)).toBe("withdrawn");
  });

  it("doesn't wait behind a locked record: it counts as failed and the rest go on", async () => {
    await ready();
    const w = await world();
    ok(
      await service.createAccession(
        donors(w),
        accessionInput(w, {
          records: [
            { recordId: w.vase.id, label: "Vase" },
            { recordId: w.fonds.id, label: "Fonds" },
          ],
        }),
      ),
    );
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = s.owner.transaction(async (q) => {
      await q.rows(sql`
        SELECT 1 FROM public.records
        WHERE organization_id = ${w.org}::uuid AND id = ${w.vase.id}::uuid FOR UPDATE`);
      locked();
      await held;
    });
    await isLocked;
    const codes: string[] = [];
    try {
      const started = Date.now();
      const report = await applyAccessHolds(s.writer, {
        apply: true,
        organizationId: w.org,
        lockTimeoutMs: 200,
        onError: (e) => codes.push(String((e as { code?: unknown }).code)),
      });
      expect(Date.now() - started).toBeLessThan(20_000);
      expect(report.failed).toBe(1);
      expect(codes).toEqual(["55P03"]);
      // The fonds and the item below it were still withdrawn.
      expect(report.withdrawn).toBe(2);
    } finally {
      release();
      await holder;
    }
    expect(await stateOf(w, w.vase.id)).toBe("published");
    expect((await pass(w)).withdrawn).toBe(1);
  });

  it("goes on to the other organizations when one's records can't be listed", async () => {
    await ready();
    const first = await world();
    const second = await world();
    for (const w of [first, second]) {
      ok(
        await service.createAccession(
          donors(w),
          accessionInput(w, { records: [{ recordId: w.vase.id, label: "Vase" }] }),
        ),
      );
    }
    // The first transaction after the list of organizations fails (the
    // first organization's day): every other organization is still checked.
    let calls = 0;
    const flaky: Database = {
      rows: (query) => s.writer.rows(query),
      execute: (query) => s.writer.execute(query),
      close: () => s.writer.close(),
      transaction: (work) => {
        calls += 1;
        if (calls === 1) return Promise.reject(Object.assign(new Error("gone"), { code: "57P01" }));
        return s.writer.transaction(work);
      },
    };
    const codes: string[] = [];
    const report = await applyAccessHolds(flaky, {
      apply: true,
      onError: (e) => codes.push(String((e as { code?: unknown }).code)),
    });
    expect(report.organizationsFailed).toBe(1);
    // (An earlier test's record that can't be changed may also be told,
    // when its organization isn't the one skipped.)
    expect(codes.filter((code) => code === "57P01")).toEqual(["57P01"]);
    const states = [await stateOf(first, first.vase.id), await stateOf(second, second.vase.id)];
    // Whichever of the two came first in ID order may be the one skipped;
    // the other was withdrawn, and so is the first by the next pass.
    expect(states.filter((x) => x === "withdrawn").length).toBeGreaterThanOrEqual(1);
    const again = await applyAccessHolds(s.writer, { apply: true });
    expect(again.organizationsFailed).toBe(0);
    expect(await stateOf(first, first.vase.id)).toBe("withdrawn");
    expect(await stateOf(second, second.vase.id)).toBe("withdrawn");
  });
});

// S-232 (D-487, 0493): the other sites a record shows on (D-288) come back
// when the pass publishes again what it withdrew, never after a person's
// withdrawal; and a row always names the home site it was chosen from.
describe("the access-holds pass and showings on other sites (S-232)", () => {
  async function shownOn(w: World, id: RecordId): Promise<string[]> {
    const rows = await s.owner.rows<{ site: string }>(sql`
      SELECT site_id::text AS site FROM public.record_site_showings
      WHERE organization_id = ${w.org}::uuid AND record_id = ${id}::uuid ORDER BY site_id`);
    return rows.map((r) => r.site);
  }
  async function publicOn(w: World, id: RecordId, site: string): Promise<boolean | undefined> {
    const [row] = await s.owner.rows<{ yes: boolean }>(sql`
      SELECT public.record_public_on_site(r, ${site}::uuid) AS yes FROM public.records r
      WHERE r.organization_id = ${w.org}::uuid AND r.id = ${id}::uuid`);
    return row?.yes;
  }
  async function held(w: World, id: RecordId): Promise<number> {
    const [row] = await s.owner.rows<{ n: string }>(sql`
      SELECT count(*)::text AS n FROM public.record_site_showings_held
      WHERE organization_id = ${w.org}::uuid AND record_id = ${id}::uuid`);
    return Number(row?.n ?? "0");
  }
  const restricted = (w: World, until: string) =>
    accessionInput(w, {
      deedStatus: "signed",
      records: [{ recordId: w.vase.id, label: "Vase" }],
      accessRestriction: { kind: "closed_until", until },
    });

  it("shows it again on the sites it showed on once the pass publishes it again", async () => {
    await ready();
    const w = await world();
    const second = await makeSite(service, w.root, w.org, `Invented second site ${String(count)}`);
    ok(await service.showOnSite(root(w), w.vase.id, { siteId: second }));
    expect(await publicOn(w, w.vase.id, second)).toBe(true);
    const today = await organizationDay(w.org);
    const made = ok(
      await service.createAccession(donors(w), restricted(w, nextDay(nextDay(today)))),
    );
    expect(await pass(w)).toMatchObject({ withdrawn: 1 });
    // Withdrawn: off every site, the choice kept aside.
    expect(await shownOn(w, w.vase.id)).toEqual([]);
    expect(await publicOn(w, w.vase.id, second)).toBe(false);
    expect(await held(w, w.vase.id)).toBe(1);
    // A dry run publishes nothing and puts nothing back.
    ok(
      await service.updateAccession(donors(w), made.accession.id, restricted(w, today), {
        expectedVersion: 1,
      }),
    );
    expect(await pass(w, false)).toMatchObject({ published: 1 });
    expect(await shownOn(w, w.vase.id)).toEqual([]);
    expect(await held(w, w.vase.id)).toBe(1);
    expect(await pass(w)).toMatchObject({ published: 1 });
    expect(await stateOf(w, w.vase.id)).toBe("published");
    expect(await shownOn(w, w.vase.id)).toEqual([second]);
    expect(await publicOn(w, w.vase.id, second)).toBe(true);
    expect(await held(w, w.vase.id)).toBe(0);
    const log = await s.owner.rows<{ action: string; actor: string | null }>(sql`
      SELECT action, actor_id::text AS actor FROM public.record_site_showing_events
      WHERE organization_id = ${w.org}::uuid AND record_id = ${w.vase.id}::uuid
      ORDER BY occurred_at, id`);
    expect(log.map((e) => e.action)).toEqual(["shown", "ended", "restored"]);
    expect(log.at(-1)?.actor).toBeNull();
  });

  it("never after a person's withdrawal, and a person's change drops the kept choice", async () => {
    await ready();
    const w = await world();
    const second = await makeSite(service, w.root, w.org, `Invented other site ${String(count)}`);
    ok(await service.showOnSite(root(w), w.vase.id, { siteId: second }));
    const vase = ok(await service.readRecord(root(w), w.vase.id));
    ok(await service.withdraw(root(w), w.vase.id, { expectedVersion: vase.version }));
    expect(await held(w, w.vase.id)).toBe(1);
    // A person publishes it again: home only, the copy dropped.
    ok(await service.publish(root(w), w.vase.id, { expectedVersion: vase.version + 1 }));
    expect(await shownOn(w, w.vase.id)).toEqual([]);
    expect(await publicOn(w, w.vase.id, second)).toBe(false);
    expect(await held(w, w.vase.id)).toBe(0);
  });

  it("leaves the choice with a person when someone changed the record after the pass withdrew it", async () => {
    await ready();
    const w = await world();
    const second = await makeSite(service, w.root, w.org, `Invented third site ${String(count)}`);
    ok(await service.showOnSite(root(w), w.vase.id, { siteId: second }));
    const today = await organizationDay(w.org);
    const made = ok(
      await service.createAccession(donors(w), restricted(w, nextDay(nextDay(today)))),
    );
    expect(await pass(w)).toMatchObject({ withdrawn: 1 });
    // A person sends it back to draft: the kept choice goes with the state.
    const vase = ok(await service.readRecord(root(w), w.vase.id));
    ok(await service.returnToDraft(root(w), w.vase.id, { expectedVersion: vase.version }));
    expect(await held(w, w.vase.id)).toBe(0);
    ok(
      await service.updateAccession(donors(w), made.accession.id, restricted(w, today), {
        expectedVersion: 1,
      }),
    );
    expect(await pass(w)).toMatchObject({ published: 0 });
    expect(await shownOn(w, w.vase.id)).toEqual([]);
  });

  it("a row names its home site, so one a move left behind shows the record nowhere", async () => {
    await ready();
    const w = await world();
    const second = await makeSite(service, w.root, w.org, `Invented fourth site ${String(count)}`);
    const third = await makeSite(service, w.root, w.org, `Invented fifth site ${String(count)}`);
    ok(await service.showOnSite(root(w), w.vase.id, { siteId: second }));
    const [row] = await s.owner.rows<{ home: string }>(sql`
      SELECT home_site_id::text AS home FROM public.record_site_showings
      WHERE organization_id = ${w.org}::uuid AND record_id = ${w.vase.id}::uuid`);
    expect(row?.home).toBe(w.site);
    // A move whose trigger didn't see the row (D-288's review, simulated by
    // the owner with the trigger off): the row stays, the record shows only
    // at its new home.
    await s.owner.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.records DISABLE TRIGGER zzzz_records_site_showings_follow`,
      );
      await q.execute(sql`
        UPDATE public.records SET site_id = ${third}::uuid, version = version + 1
        WHERE organization_id = ${w.org}::uuid AND id = ${w.vase.id}::uuid`);
      await storeDirectVersion(q, w.org, w.vase.id);
    });
    expect(await shownOn(w, w.vase.id)).toEqual([second]);
    expect(await publicOn(w, w.vase.id, second)).toBe(false);
    expect(await publicOn(w, w.vase.id, third)).toBe(true);
    // The writer can't name another home: the check sets it from the record.
    await expect(
      s.writer.execute(sql`
        INSERT INTO public.record_site_showings
          (organization_id, record_id, site_id, home_site_id, shown_by)
        VALUES (${w.org}::uuid, ${w.fonds.id}::uuid, ${second}::uuid, ${third}::uuid,
                ${w.root}::uuid)`),
    ).resolves.toBe(1);
    const [fonds] = await s.owner.rows<{ home: string }>(sql`
      SELECT home_site_id::text AS home FROM public.record_site_showings
      WHERE organization_id = ${w.org}::uuid AND record_id = ${w.fonds.id}::uuid`);
    expect(fonds?.home).toBe(w.site);
  });
});

describe("taking a published record out of a held unit (S-380, D-535)", () => {
  const codes = (result: { ok: boolean; issues?: readonly { code: string }[] }): string[] =>
    result.ok ? [] : (result.issues ?? []).map((i) => i.code);
  const takeOut = async (w: World, who: { organizationId: OrganizationId; actor: string }) => {
    const read = ok(await service.readRecord(root(w), w.item.id));
    const rest = Object.fromEntries(
      Object.entries(read.record).filter(([key]) => key !== "parentId"),
    );
    return service.updateRecord({ ...who, siteId: w.site }, w.item.id, rest, {
      expectedVersion: read.version,
    });
  };

  it("refuses someone without the publish permission, and lets a publisher take it out", async () => {
    await ready();
    const w = await world();
    ok(await service.createAccession(donors(w), accessionInput(w)));
    // Published, and held by the fonds' unsigned deed (the pass hasn't run).
    expect(await stateOf(w, w.item.id)).toBe("published");
    const cataloger = await folks.member(w.org, `s380-cataloger-${String(count)}`);
    await grant(service, w.root, w.org, { userId: cataloger, role: "cataloger", siteId: w.site });
    const refused = await takeOut(w, { organizationId: w.org, actor: actorOf(cataloger) });
    expect(codes(refused)).toEqual(["leaves_held_unit"]);
    // Nothing was written.
    const still = ok(await service.readRecord(root(w), w.item.id)).record as { parentId?: string };
    expect(still.parentId).toBe(w.fonds.id);

    const reviewer = await folks.member(w.org, `s380-reviewer-${String(count)}`);
    await grant(service, w.root, w.org, { userId: reviewer, role: "reviewer", siteId: w.site });
    ok(await takeOut(w, { organizationId: w.org, actor: actorOf(reviewer) }));
    const moved = ok(await service.readRecord(root(w), w.item.id)).record as { parentId?: string };
    expect(moved.parentId).toBeUndefined();
  });

  it("moves as before when the unit isn't held or the record isn't published", async () => {
    await ready();
    const w = await world();
    const cataloger = await folks.member(w.org, `s380-free-${String(count)}`);
    await grant(service, w.root, w.org, { userId: cataloger, role: "cataloger", siteId: w.site });
    const as = { organizationId: w.org, actor: actorOf(cataloger) };
    // No accession: the fonds isn't held.
    ok(await takeOut(w, as));

    const w2 = await world();
    const c2 = await folks.member(w2.org, `s380-draft-${String(count)}`);
    await grant(service, w2.root, w2.org, { userId: c2, role: "cataloger", siteId: w2.site });
    ok(await service.createAccession(donors(w2), accessionInput(w2)));
    // Withdrawn by the pass: not published, so taking it out lifts nothing public.
    expect(await pass(w2)).toMatchObject({ withdrawn: 2 });
    ok(await takeOut(w2, { organizationId: w2.org, actor: actorOf(c2) }));
  });

  it("lets the hold go once the deed is signed", async () => {
    await ready();
    const w = await world();
    const made = ok(await service.createAccession(donors(w), accessionInput(w)));
    ok(
      await service.updateAccession(
        donors(w),
        made.accession.id,
        accessionInput(w, { deedStatus: "signed" }),
        { expectedVersion: 1 },
      ),
    );
    const cataloger = await folks.member(w.org, `s380-signed-${String(count)}`);
    await grant(service, w.root, w.org, { userId: cataloger, role: "cataloger", siteId: w.site });
    ok(await takeOut(w, { organizationId: w.org, actor: actorOf(cataloger) }));
  });
});
