// The Omeka details in staff notes, moved to public fields (S-183, D-281),
// over a fresh database as the writer role: only system managers plan or
// move; the plan writes nothing; the move adds the fields and their Dublin
// Core entries, saves drafts at once and proposes published records for
// review (the public sees nothing new until approved); every other line of a
// note stays staff-only; the rights are left alone (Q-29). Invented records.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type CatalogRecord,
  type FieldDefinition,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
  readPublicRecord,
  sql,
  writeApprovalStep,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { moveOmekaDetails, OMEKA_MOVE_REASON } from "./omeka-details.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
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

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const roles = [`oculus_s183_writer_${newRecordId().slice(0, 8)}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", roles[0] ?? ""));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, roles[0] ?? ""));
    const u = new URL(testDb.url);
    u.username = roles[0] ?? "";
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 4 }), roles };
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

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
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

const field = (
  key: string,
  kind: FieldDefinition["kind"],
  visibility: "public" | "staff",
  repeatable = false,
  term?: string,
): FieldDefinition => ({
  key,
  label: key,
  kind,
  visibility,
  repeatable,
  required: false,
  inherited: false,
  ...(term === undefined
    ? {}
    : {
        standards: [
          { standard: "dcterms", element: term, uri: `http://purl.org/dc/terms/${term}` },
        ],
      }),
});

// The starter template as it was before S-183 (what the live install has).
const OLD_ITEM_FIELDS: FieldDefinition[] = [
  field("description", "long_text", "public", false, "description"),
  field("date", "date", "public", false, "date"),
  field("creator", "text", "public", true, "creator"),
  field("subject", "text", "public", true, "subject"),
  field("rights", "rights", "public", false, "rights"),
  field("location", "text", "staff"),
  field("staff_notes", "long_text", "staff"),
];

const RIGHTS = { uri: "http://rightsstatements.org/vocab/NoC-US/1.0/" };
const PRIVATE_LINE = "Donor asked not to be named; invented note for the test.";
const NOTES = [
  "Copied from Omeka item #979 (invented).",
  "Identifier: DS24C41N0116",
  "Type: Still Image",
  "Format: Photograph",
  "Language: English",
  "Publisher: Invented Historical Society",
  "Spatial Coverage: Dickinson; League City",
  "Temporal Coverage: 1940s",
  "Rights: Free Use",
  "Rights holder: Invented Historical Society",
  "LCSH: http://id.loc.gov/authorities/subjects/sh85110434",
  PRIVATE_LINE,
].join("\n");

interface World {
  org: OrganizationId;
  site: SiteId;
  root: UserId;
  manager: UserId;
  draft: CatalogRecord;
  published: CatalogRecord;
  plain: CatalogRecord;
}

let count = 0;
async function world(review: boolean): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const root = folks.root;
  const me = { organizationId: org, actor: actorOf(root) };
  ok(
    await service.saveTemplate(
      me,
      {
        key: "item",
        label: "Item",
        appliesTo: ["object", "archival_unit", "digital_asset"],
        fields: OLD_ITEM_FIELDS,
      },
      { expectedVersion: 0 },
    ),
  );
  ok(
    await service.saveDublinCoreMapping(
      me,
      "item",
      {
        entries: ["description", "date", "creator", "subject", "rights"].map((f) => ({
          field: f,
          term: f,
        })),
      },
      { expectedVersion: 0 },
    ),
  );
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const at = { ...me, siteId: site };
  const make = async (title: string, fields: Record<string, unknown>) =>
    ok(
      await service.createRecord(at, {
        kind: "object",
        title,
        templateKey: "item",
        fields,
      }),
    ).record;
  const draft = await make("Invented photograph, draft", {
    description: "A photograph.",
    rights: RIGHTS,
    staff_notes: NOTES,
  });
  const published = await make("Invented photograph, published", {
    description: "Another photograph.",
    rights: RIGHTS,
    staff_notes: NOTES,
  });
  ok(await service.publish(at, published.id, { expectedVersion: 1 }));
  const plain = await make("Invented photograph, plain notes", {
    rights: RIGHTS,
    staff_notes: "Needs a better scan.",
  });
  if (review) ok(await writeApprovalStep(s.owner, org, true, root));
  return { org, site, root, manager, draft, published, plain };
}

const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });

/** Plans, then moves every record the plan lists, as shown. */
async function moveAll(me: { organizationId: OrganizationId; actor: string }) {
  const plan = ok(await service.planOmekaDetails(me));
  return moveOmekaDetails(service, me, {
    expectedTemplateVersion: plan.templateVersion,
    records: plan.records.map((r) => ({ recordId: r.recordId, version: r.version })),
  });
}

/** What the public sites get for a record, with the stored mapping. */
async function publicOf(w: World, record: CatalogRecord): Promise<unknown> {
  const out = ok(
    await readPublicRecord(s.owner, w.org, w.site, record.id, {
      baseUrl: "https://archive.example.org/records/",
    }),
  );
  return [out.dublinCore, out.jsonLdText, out.oaiDcXml];
}

describe("planOmekaDetails (S-183)", () => {
  it("is for those who may change definitions only, and writes nothing", async () => {
    await ready();
    const w = await world(false);
    expect(codes(await service.planOmekaDetails(as_(w, w.manager)))).toEqual(["not_permitted"]);
    expect(
      codes(
        await moveOmekaDetails(service, as_(w, w.manager), {
          expectedTemplateVersion: 1,
          records: [],
        }),
      ),
    ).toEqual(["not_permitted"]);
    const plan = ok(await service.planOmekaDetails(as_(w, w.root)));
    expect(plan.templateVersion).toBe(1);
    expect(plan.fieldsToAdd).toEqual([
      "identifier",
      "resource_type",
      "format",
      "language",
      "publisher",
      "spatial",
      "temporal",
      "rights_holder",
      "subject_uri",
    ]);
    expect(plan.mappingStored).toBe(true);
    expect(plan.mappingToAdd).toHaveLength(9);
    expect(plan.records.map((r) => r.recordId).sort()).toEqual([w.draft.id, w.published.id].sort());
    const one = plan.records.find((r) => r.recordId === w.draft.id);
    expect(one?.mentionsOmeka).toBe(true);
    expect(one?.moves.find((m) => m.field === "spatial")?.values).toEqual([
      "Dickinson",
      "League City",
    ]);
    // Nothing written.
    expect(ok(await service.readTemplate(as_(w, w.root), "item")).version).toBe(1);
    const still = ok(await service.readRecord(as_(w, w.root), w.draft.id));
    expect(still.version).toBe(1);
  });

  it("refuses odd options and a notes field that isn't staff-only text", async () => {
    await ready();
    const w = await world(false);
    const me = as_(w, w.root);
    expect(codes(await service.planOmekaDetails(me, { notesField: "description" }))).toEqual([
      "not_staff_notes",
    ]);
    expect(codes(await service.planOmekaDetails(me, { templateKey: "nope" }))).toEqual([
      "unknown_template",
    ]);
    expect(codes(await service.planOmekaDetails(me, { other: 1 }))).toEqual(["unknown_option"]);
    expect(codes(await service.planOmekaDetails(me, [] as never))).toEqual(["invalid_options"]);
    expect(codes(await moveOmekaDetails(service, me, {}))).toEqual(["invalid_version"]);
    expect(
      codes(await moveOmekaDetails(service, me, { expectedTemplateVersion: 2, records: [] })),
    ).toEqual(["version_conflict"]);
    expect(codes(await moveOmekaDetails(service, me, { expectedTemplateVersion: 1 }))).toEqual([
      "invalid_records",
    ]);
    expect(
      codes(
        await moveOmekaDetails(service, me, {
          expectedTemplateVersion: 1,
          records: [{ recordId: "x", version: 1 }],
        }),
      ),
    ).toEqual(["invalid_records"]);
  });
});

describe("moveOmekaDetails (S-183)", () => {
  it("adds the fields, saves the draft, proposes the published record and keeps the rest staff-only", async () => {
    await ready();
    const w = await world(true);
    const me = as_(w, w.root);
    const moved = ok(await moveAll(me));
    expect(moved.fieldsAdded).toHaveLength(9);
    expect(moved.templateVersion).toBe(2);
    expect(moved.mappingAdded).toContainEqual({ field: "rights_holder", term: "rightsHolder" });
    const outcome = Object.fromEntries(moved.records.map((r) => [r.recordId, r.outcome]));
    expect(outcome).toEqual({ [w.draft.id]: "saved", [w.published.id]: "proposed" });

    // The template: public fields with their terms; the old ones as they were.
    const template = ok(await service.readTemplate(me, "item")).template;
    const keys = template.fields.map((f) => f.key);
    expect(keys.slice(0, 5)).toEqual(["description", "date", "creator", "subject", "rights"]);
    expect(keys.slice(-2)).toEqual(["location", "staff_notes"]);
    expect(template.fields.find((f) => f.key === "identifier")?.visibility).toBe("public");
    const mapping = ok(await service.readDublinCoreMapping(me, "item")).mapping as {
      entries: { field: string; term: string }[];
    };
    expect(mapping.entries).toHaveLength(14);

    // The draft: values moved, every other line kept, rights untouched.
    const draft = ok(await service.readRecord(me, w.draft.id)).record;
    expect(draft.fields.identifier).toEqual(["DS24C41N0116"]);
    expect(draft.fields.temporal).toEqual(["1940s"]);
    expect(draft.fields.subject_uri).toEqual([
      { url: "http://id.loc.gov/authorities/subjects/sh85110434" },
    ]);
    expect(draft.fields.rights).toEqual(RIGHTS);
    expect(draft.fields.staff_notes).toBe(
      ["Copied from Omeka item #979 (invented).", "Rights: Free Use", PRIVATE_LINE].join("\n"),
    );
    const history = ok(await service.listVersions(me, w.draft.id));
    expect(history.versions.at(-1)?.reason).toBe(OMEKA_MOVE_REASON);

    // The published record: unchanged until a reviewer approves; the public
    // output has no new value and never the private line.
    const published = ok(await service.readRecord(me, w.published.id));
    expect(published.record.fields.identifier).toBeUndefined();
    expect(published.record.fields.staff_notes).toBe(NOTES);
    const pending = ok(await service.listPendingChanges(me));
    expect(pending.changes.map((c) => c.recordId)).toContain(w.published.id);
    const out = JSON.stringify(await publicOf(w, w.published));
    expect(out).not.toContain("DS24C41N0116");
    expect(out).not.toContain(PRIVATE_LINE);

    // Again: the template has its fields; the draft has nothing left to move.
    const again = ok(await service.planOmekaDetails(me));
    expect(again.fieldsToAdd).toEqual([]);
    expect(again.mappingToAdd).toEqual([]);
    expect(again.records.map((r) => r.recordId)).toEqual([w.published.id]);
    expect(again.records[0]?.waitingForReview).toBe(true);
    const second = ok(await moveAll(me));
    expect(second.fieldsAdded).toEqual([]);
    // Never proposed twice.
    expect(second.records.map((r) => r.outcome)).toEqual(["waiting_for_review"]);
    const stillOne = ok(await service.listPendingChanges(me));
    expect(stillOne.changes.filter((c) => c.recordId === w.published.id)).toHaveLength(1);
  });

  it("saves a published record at once when the organization doesn't review, and the public sees only the named values", async () => {
    await ready();
    const w = await world(false);
    const me = as_(w, w.root);
    const moved = ok(await moveAll(me));
    expect(moved.records.every((r) => r.outcome === "saved")).toBe(true);
    const out = JSON.stringify(await publicOf(w, w.published));
    expect(out).toContain("DS24C41N0116");
    expect(out).toContain("League City");
    expect(out).not.toContain(PRIVATE_LINE);
    expect(out).not.toContain("Copied from Omeka");
    expect(out).not.toContain("Free Use");
  });

  it("moves only what the plan showed: a record changed since is left alone", async () => {
    await ready();
    const w = await world(false);
    const me = as_(w, w.root);
    const plan = ok(await service.planOmekaDetails(me));
    const shown = plan.records.find((r) => r.recordId === w.draft.id);
    const read = ok(await service.readRecord(me, w.draft.id));
    ok(
      await service.updateRecord(
        me,
        w.draft.id,
        {
          ...read.record,
          fields: { ...read.record.fields, staff_notes: `${NOTES}\nIdentifier: ADDED-LATER` },
        },
        { expectedVersion: read.version },
      ),
    );
    const moved = ok(
      await moveOmekaDetails(service, me, {
        expectedTemplateVersion: plan.templateVersion,
        records: [{ recordId: w.draft.id, version: shown?.version ?? 0 }],
      }),
    );
    expect(moved.records).toEqual([
      { recordId: w.draft.id, outcome: "version_conflict", fields: [] },
    ]);
    const after = ok(await service.readRecord(me, w.draft.id)).record;
    expect(after.fields.identifier).toBeUndefined();
  });

  it("never maps a detail field that already holds values; a record's value there stays unpublished", async () => {
    await ready();
    const w = await world(false);
    const me = as_(w, w.root);
    const t = ok(await service.readTemplate(me, "item"));
    ok(
      await service.saveTemplate(
        me,
        { ...t.template, fields: [...t.template.fields, field("format", "text", "public", true)] },
        { expectedVersion: t.version, confirmPublished: true },
      ),
    );
    const pub = ok(await service.readRecord(me, w.published.id));
    ok(
      await service.updateRecord(
        me,
        w.published.id,
        { ...pub.record, fields: { ...pub.record.fields, format: ["Lantern slide"] } },
        { expectedVersion: pub.version },
      ),
    );
    const plan = ok(await service.planOmekaDetails(me));
    expect(plan.unmappedFields).toEqual(["format"]);
    expect(plan.mappingToAdd.map((e) => e.field)).not.toContain("format");
    const moved = ok(await moveAll(me));
    expect(moved.mappingAdded.map((e) => e.field)).not.toContain("format");
    const mapping = ok(await service.readDublinCoreMapping(me, "item")).mapping as {
      entries: { field: string }[];
    };
    expect(mapping.entries.map((e) => e.field)).not.toContain("format");
    const out = JSON.stringify(await publicOf(w, w.published));
    expect(out).not.toContain("Photograph");
    expect(out).not.toContain("Lantern slide");
  });

  it("leaves out a field records still hold values under, and moves the rest (S-1824)", async () => {
    await ready();
    const w = await world(false);
    const me = as_(w, w.root);
    // An older, staff-only "publisher": given a value, then taken off the template.
    const t = ok(await service.readTemplate(me, "item"));
    const older = ok(
      await service.saveTemplate(
        me,
        { ...t.template, fields: [...t.template.fields, field("publisher", "text", "staff")] },
        { expectedVersion: t.version, confirmPublished: true },
      ),
    );
    const plain = ok(await service.readRecord(me, w.plain.id));
    ok(
      await service.updateRecord(
        me,
        w.plain.id,
        { ...plain.record, fields: { ...plain.record.fields, publisher: "Invented donor" } },
        { expectedVersion: plain.version },
      ),
    );
    const options = { expectedVersion: older.version, confirmPublished: true };
    const asked = await service.saveTemplate(me, t.template, options);
    const confirm = asked.ok ? [] : asked.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
    ok(await service.saveTemplate(me, t.template, { ...options, confirm }));
    const plan = ok(await service.planOmekaDetails(me));
    expect(plan.fieldsHeld).toEqual(["publisher"]);
    expect(plan.fieldsToAdd).not.toContain("publisher");
    expect(plan.mappingToAdd.map((e) => e.field)).not.toContain("publisher");
    const moved = ok(await moveAll(me));
    expect(moved.fieldsAdded).toContain("identifier");
    const after = ok(await service.readRecord(me, w.draft.id)).record.fields;
    expect(after.identifier).toEqual(["DS24C41N0116"]);
    expect(after.staff_notes).toContain("Publisher: Invented Historical Society");
    const now = ok(await service.readTemplate(me, "item")).template.fields.map((f) => f.key);
    expect(now).not.toContain("publisher");
  });
});
