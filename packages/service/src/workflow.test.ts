// Workflow states and the publish state (T-034b, T-034c, D-076): the state
// changes only through the service's four actions, each one a version of the
// record with who, when and why; publishing runs the publish check in its
// transaction; a published record stays publishable or the write is refused;
// it must be withdrawn before deletion; the database refuses every other
// change of state for every writer, in replica mode too; and the public
// output shows published records only, never an unpublished one through a
// link, a place or an inherited value.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  WORKFLOW_ACTIONS,
  WORKFLOW_STATES,
  newOrganizationId,
  newRecordId,
  workflowTransition,
  type CatalogRecord,
  type DublinCoreMapping,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  MAX_PENDING_LIST,
  WRITER_PRIVILEGES,
  checkPublicReaderConnection,
  changeWorkflowState,
  checkWriterConnection,
  grantPublicReaderRole,
  grantWriterRole,
  hasPublishedDependent,
  insertIdentifierType,
  pendingRequestTooLarge,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  publicTermCounts,
  publicTermCountsForStaff,
  publicOutputMarker,
  publishCheckIssues,
  readPublicRecord,
  readVersions,
  readWorkflowState,
  sql,
  updateIdentifierType,
  writeApprovalStep,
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
import {
  PENDING_PAGE,
  createService,
  type PublicChangeRequest,
  type RecordService,
  type ServiceResult,
} from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

// Alice and Bob are invented people who manage each test organization's
// one site (T-041: every operation checks the actor's roles).
let ALICE = "";
let BOB = "";
let folks: People | undefined;
let alice: UserId | undefined;
let bob: UserId | undefined;
const NOW = new Date("2026-11-24T12:00:00.000Z");
const INC = "http://rightsstatements.org/vocab/InC/1.0/";
const BASE = "https://archive.example.org/records/";
const IDENTITY = "23000";

// ---------------------------------------------------------------------------
// One migrated database for the file; a writer role made for it.

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  writer2: Database;
  reader: Database;
  staffReader: Database;
  roles: string[];
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let service2: RecordService;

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
  return openDatabase(u.toString(), { max: 3 });
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const suffix = newRecordId().slice(0, 8);
    const roles = ["writer", "reader", "staffreader"].map((r) => `oculus_t034_${r}_${suffix}`);
    const [writerRole = "", readerRole = "", staffReaderRole = ""] = roles;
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
      await grantWriterRole(q, writerRole);
      // The public sites' role (S-019): no table privilege at all.
      await grantPublicReaderRole(q, readerRole);
      // What the public output used to need: SELECT on everything.
      await withRole(q, "GRANT USAGE ON SCHEMA public TO %I", staffReaderRole);
      await withRole(q, "GRANT SELECT ON ALL TABLES IN SCHEMA public TO %I", staffReaderRole);
    });
    return {
      testDb,
      owner,
      writer: as(testDb.url, writerRole),
      writer2: as(testDb.url, writerRole),
      reader: as(testDb.url, readerRole),
      staffReader: as(testDb.url, staffReaderRole),
      roles,
    };
  })();
  s = await setup;
  service = createService(s.writer, { now: () => NOW });
  service2 = createService(s.writer2, { now: () => NOW });
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    const made = await people(s.owner, holding);
    return {
      made,
      alice: await made.member(holding, "Alice"),
      bob: await made.member(holding, "Bob"),
    };
  })();
  const p = await peopleReady;
  folks = p.made;
  alice = p.alice;
  bob = p.bob;
  ALICE = actorOf(alice);
  BOB = actorOf(bob);
}

// Warm the setup before the first test, under the suite's longer hook limit
// (U-008). A failure stays in `setup`, so with no database each test still
// fails on its own when it calls ready().
beforeAll(() => ready().catch(() => undefined));

let peopleReady: Promise<{ made: People; alice: UserId; bob: UserId }> | undefined;

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.writer2, done.reader, done.staffReader, done.owner]) {
    await pool.close();
  }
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

// ---------------------------------------------------------------------------
// Invented sample data.

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

function field(key: string, kind: string, extra: Record<string, unknown> = {}) {
  return {
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    ...extra,
  };
}

const OBJECT_FIELDS = [
  field("rights", "rights"),
  field("note", "text"),
  field("secret", "text", { visibility: "staff" }),
  field("creator", "record_link", { recordKinds: ["agent"] }),
  field("found_at", "place"),
  field("number", "identifier"),
];

async function organization(): Promise<OrganizationId> {
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: "Invented Society" }));
  const templates: [string, string, unknown[]][] = [
    ["pub-object", "object", OBJECT_FIELDS],
    [
      "pub-unit",
      "archival_unit",
      [field("rights", "rights"), field("provenance", "text", { inherited: true })],
    ],
    [
      "pub-object-open",
      "object",
      OBJECT_FIELDS.map((f) => (f.key === "secret" ? { ...f, visibility: "public" } : f)),
    ],
    ["pub-agent", "agent", [field("note", "text")]],
    ["pub-place", "place", [field("note", "text")]],
  ];
  for (const [key, kind, fields] of templates) {
    ok(
      await insertTemplateVersion(s.owner, {
        key,
        organizationId: org,
        label: key,
        appliesTo: [kind],
        fields,
      }),
    );
  }
  ok(
    await s.owner.transaction((q) =>
      insertIdentifierType(q, {
        organizationId: org,
        key: "object_number",
        label: "Object number",
        uniqueness: "all_time",
        public: true,
      }),
    ),
  );
  if (folks === undefined || alice === undefined || bob === undefined) throw new Error("not ready");
  const site = await makeSite(service, folks.root, org);
  for (const userId of [alice, bob]) {
    await folks.member(org, userId === alice ? "Alice" : "Bob");
    await grant(service, folks.root, org, { userId, role: "site_manager", siteId: site });
  }
  siteOf.set(org, site);
  return org;
}

/** Each organization's one site, where Alice and Bob work (D-074). */
const siteOf = new Map<OrganizationId, SiteId>();

function siteFor(org: OrganizationId): SiteId {
  const site = siteOf.get(org);
  if (site === undefined) throw new Error("no site");
  return site;
}

const ctx = (organizationId: OrganizationId, actor = ALICE) => {
  const siteId = siteOf.get(organizationId);
  return { organizationId, actor, ...(siteId === undefined ? {} : { siteId }) };
};

function objectDraft(changes: Record<string, unknown> = {}): Record<string, unknown> {
  // A change to undefined leaves the field out.
  const fields = Object.fromEntries(
    Object.entries({
      rights: { uri: INC },
      note: "Tin and glass.",
      secret: "Kept in the back room.",
      ...changes,
    }).filter(([, v]) => (v as unknown) !== undefined),
  );
  return {
    kind: "object",
    title: "An invented lantern",
    templateKey: "pub-object",
    fields,
  };
}

async function create(
  org: OrganizationId,
  draft: Record<string, unknown>,
): Promise<{ record: CatalogRecord; version: number }> {
  const saved = ok(await service.createRecord(ctx(org), draft));
  return { record: saved.record, version: saved.version };
}

function mapping(org: OrganizationId): DublinCoreMapping {
  return {
    organizationId: org,
    template: "pub-object",
    entries: [
      { field: "rights", term: "rights" },
      { field: "note", term: "description" },
      { field: "creator", term: "creator" },
      { field: "found_at", term: "spatial" },
    ],
  };
}

function unitMapping(org: OrganizationId): DublinCoreMapping {
  return {
    organizationId: org,
    template: "pub-unit",
    entries: [
      { field: "rights", term: "rights" },
      { field: "provenance", term: "provenance" },
    ],
  };
}

async function publicText(
  org: OrganizationId,
  id: RecordId,
  db: Database = s.reader,
  site: SiteId | undefined = siteOf.get(org),
) {
  const out = await readPublicRecord(db, org, site ?? ("" as SiteId), id, {
    baseUrl: BASE,
    mappings: [mapping(org), unitMapping(org)],
  });
  if (!out.ok) return { ok: false as const, issues: out.issues, text: "" };
  const v = out.value;
  return {
    ok: true as const,
    issues: [] as Issue[],
    text: [v.id, JSON.stringify(v.dublinCore), v.jsonLdText, v.oaiDcXml].join("\n"),
  };
}

async function stateOf(org: OrganizationId, id: RecordId) {
  return (await readWorkflowState(s.owner, org, id))?.state;
}

/** The SQLSTATE and constraint `work` fails with. */
async function refusal(work: Promise<unknown>): Promise<{ code: string; constraint?: string }> {
  try {
    await work;
  } catch (error) {
    const e = error as { code?: string; constraint?: string };
    return {
      code: e.code ?? "",
      ...(e.constraint === undefined ? {} : { constraint: e.constraint }),
    };
  }
  throw new Error("The statement was not refused.");
}

// ---------------------------------------------------------------------------

describe("the four actions through the service", () => {
  it("a new record is a draft, and each action is a version with who, when, why and the state", async () => {
    await ready();
    const org = await organization();
    const { record, version } = await create(org, objectDraft());
    expect(await stateOf(org, record.id)).toBe("draft");

    const sent = ok(
      await service.submitForReview(ctx(org), record.id, {
        expectedVersion: version,
        reason: "Ready to check.",
      }),
    );
    expect(sent).toEqual({
      state: "ready_for_review",
      version: 2,
      actor: ALICE,
      recordedAt: expect.any(String) as string,
    });
    const back = ok(await service.returnToDraft(ctx(org, BOB), record.id, { expectedVersion: 2 }));
    expect(back.state).toBe("draft");
    const published = ok(await service.publish(ctx(org), record.id, { expectedVersion: 3 }));
    expect(published.state).toBe("published");
    const withdrawn = ok(
      await service.withdraw(ctx(org, BOB), record.id, {
        expectedVersion: 4,
        reason: "Found a donor restriction.",
      }),
    );
    expect(withdrawn.state).toBe("withdrawn");

    const history = ok(await readVersions(s.owner, org, record.id)).versions;
    expect(
      history.map((v) => [v.version, v.action, v.workflowState, v.actor, v.changedFields]),
    ).toEqual([
      [1, "save", "draft", ALICE, expect.any(Array)],
      [2, "submit_for_review", "ready_for_review", ALICE, ["workflowState"]],
      [3, "return_to_draft", "draft", BOB, ["workflowState"]],
      [4, "publish", "published", ALICE, ["workflowState"]],
      [5, "withdraw", "withdrawn", BOB, ["workflowState"]],
    ]);
    expect(history[1]?.reason).toBe("Ready to check.");
    expect(history[4]?.reason).toBe("Found a donor restriction.");
    // The record itself is unchanged by every change of state.
    for (const v of history) expect(v.record).toEqual(record);
  });

  it("refuses moves D-075 doesn't allow, and saves nothing", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    expect(codes(await service.withdraw(ctx(org), record.id, { expectedVersion: 1 }))).toEqual([
      "action_not_allowed",
    ]);
    expect(codes(await service.returnToDraft(ctx(org), record.id, { expectedVersion: 1 }))).toEqual(
      ["action_not_allowed"],
    );
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    expect(codes(await service.publish(ctx(org), record.id, { expectedVersion: 2 }))).toEqual([
      "action_not_allowed",
    ]);
    expect(
      codes(await service.submitForReview(ctx(org), record.id, { expectedVersion: 2 })),
    ).toEqual(["action_not_allowed"]);
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(2);
    expect(await stateOf(org, record.id)).toBe("published");
  });

  it("needs the version the person was looking at, and reports what changed since", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.submitForReview(ctx(org), record.id, { expectedVersion: 1 }));
    const stale = await service.publish(ctx(org), record.id, { expectedVersion: 1 });
    expect(codes(stale)).toEqual(["version_conflict"]);
    expect(stale.ok ? undefined : stale.conflict).toMatchObject({
      expectedVersion: 1,
      currentVersion: 2,
    });
    for (const bad of [undefined, {}, { expectedVersion: 0 }, { expectedVersion: 1, extra: 1 }]) {
      expect(await service.publish(ctx(org), record.id, bad as never)).toMatchObject({ ok: false });
    }
    expect(await stateOf(org, record.id)).toBe("ready_for_review");
  });

  it("publishing runs the publish check in its transaction, and refuses (saving nothing) when it fails", async () => {
    await ready();
    const org = await organization();
    // No rights value: an object can't be published without one (D-015).
    const { record } = await create(org, objectDraft({ rights: undefined }));
    const refused = await service.publish(ctx(org), record.id, { expectedVersion: 1 });
    expect(refused.ok).toBe(false);
    expect(codes(refused).length).toBeGreaterThan(0);
    expect(await stateOf(org, record.id)).toBe("draft");
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(1);
  });

  it("another organization's record is refused exactly as one that doesn't exist", async () => {
    await ready();
    const org = await organization();
    const other = await organization();
    const { record } = await create(other, objectDraft());
    for (const action of ["publish", "withdraw", "submitForReview", "returnToDraft"] as const) {
      const theirs = await service[action](ctx(org), record.id, { expectedVersion: 1 });
      const missing = await service[action](ctx(org), newRecordId(), { expectedVersion: 1 });
      expect(theirs).toEqual(missing);
      expect(codes(theirs)).toEqual(["unknown_record"]);
    }
    expect(await stateOf(other, record.id)).toBe("draft");
  });
});

describe("a published record stays publishable", () => {
  it("an edit that keeps it publishable is saved and it stays published", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    const saved = ok(
      await service.updateRecord(
        ctx(org),
        record.id,
        { ...record, fields: { ...record.fields, note: "Tin, glass and a wire handle." } },
        { expectedVersion: 2 },
      ),
    );
    expect(saved.version).toBe(3);
    expect(await stateOf(org, record.id)).toBe("published");
    expect((await publicText(org, record.id)).text).toContain("wire handle");
  });

  it("an edit that would fail the publish check is refused, and nothing is saved", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    const without = Object.fromEntries(
      Object.entries(record.fields).filter(([k]) => k !== "rights"),
    );
    const refused = await service.updateRecord(
      ctx(org),
      record.id,
      { ...record, fields: without },
      { expectedVersion: 2 },
    );
    expect(codes(refused)[0]).toBe("published_record_check");
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(2);
    // Withdrawn, the same edit is fine.
    ok(await service.withdraw(ctx(org), record.id, { expectedVersion: 2 }));
    ok(
      await service.updateRecord(
        ctx(org),
        record.id,
        { ...record, fields: without },
        {
          expectedVersion: 3,
        },
      ),
    );
  });

  it("a restore that would fail the publish check is refused with fixed messages", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft({ rights: undefined }));
    const fixed = ok(
      await service.updateRecord(
        ctx(org),
        record.id,
        { ...record, fields: { ...record.fields, rights: { uri: INC } } },
        { expectedVersion: 1 },
      ),
    );
    ok(await service.publish(ctx(org), record.id, { expectedVersion: fixed.version }));
    const refused = await service.restoreVersion(ctx(org), record.id, 1, { expectedVersion: 3 });
    expect(codes(refused)[0]).toBe("published_record_check");
    expect(JSON.stringify(refused)).not.toContain("back room");
    expect(await stateOf(org, record.id)).toBe("published");
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(3);
  });

  it("a restore of a published record keeps its state", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(
      await service.updateRecord(
        ctx(org),
        record.id,
        { ...record, fields: { ...record.fields, note: "Rusted." } },
        { expectedVersion: 1 },
      ),
    );
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 2 }));
    const restored = ok(
      await service.restoreVersion(ctx(org), record.id, 1, {
        expectedVersion: 3,
        confirmMadePublic: ["note"],
      }),
    );
    expect(restored.action).toBe("save");
    expect(restored.workflowState).toBe("published");
    expect((await publicText(org, record.id)).text).toContain("Tin and glass.");
  });

  it("a published record must be withdrawn before it is deleted", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    expect(codes(await service.deleteRecord(ctx(org), record.id, { expectedVersion: 2 }))).toEqual([
      "published",
    ]);
    ok(await service.withdraw(ctx(org), record.id, { expectedVersion: 2 }));
    ok(await service.deleteRecord(ctx(org), record.id, { expectedVersion: 3 }));
    const history = ok(await readVersions(s.owner, org, record.id)).versions;
    expect(history.map((v) => v.action)).toEqual(["save", "publish", "withdraw", "delete"]);
    expect(history.at(-1)?.workflowState).toBe("withdrawn");
  });
});

describe("a number that no longer fits a changed format (S-026, D-091)", () => {
  const numbers = (value: string, former: string[] = []) => ({
    current: [{ type: "object_number", value, primary: true }],
    former: former.map((v) => ({ type: "object_number", value: v })),
  });
  const shown = (value: string) => ({ type: "object_number", value });

  it("fails the publish check, as the public output refuses it, until the number fits", async () => {
    await ready();
    const org = await organization();
    const made = ok(
      await service.createRecord(ctx(org), objectDraft({ number: shown("INV-1") }), {
        identifiers: numbers("INV-1"),
      }),
    );
    const id = made.record.id;
    ok(await service.publish(ctx(org), id, { expectedVersion: 1 }));
    expect((await publicText(org, id)).ok).toBe(true);

    // A manager gives the type a format the stored number doesn't fit.
    ok(
      await s.owner.transaction((q) =>
        updateIdentifierType(q, {
          organizationId: org,
          key: "object_number",
          label: "Object number",
          uniqueness: "all_time",
          public: true,
          pattern: "DPL#{1,9}",
        }),
      ),
    );
    const out = await publicText(org, id);
    expect(out.ok).toBe(false);
    expect(out.issues.map((i) => i.code)).toContain("format_mismatch");

    // The publish check says the same, in fixed text that quotes no number.
    const found = await s.owner.transaction((q) => publishCheckIssues(q, org, id));
    expect(found.map((i) => i.code)).toEqual(["format_mismatch"]);
    expect(found[0]?.path).toEqual(["fields", "number", "value"]);
    expect(JSON.stringify(found)).not.toContain("INV-1");
    expect(JSON.stringify(found)).not.toContain("object_number");

    // An edit that leaves the number as it is is refused (the save's own
    // template check already says why), and nothing is saved.
    const refused = await service.updateRecord(
      ctx(org),
      id,
      { ...made.record, fields: { ...made.record.fields, note: "Rusted." } },
      { expectedVersion: 2 },
    );
    expect(codes(refused)).toContain("format_mismatch");
    expect(ok(await readVersions(s.owner, org, id)).versions).toHaveLength(2);

    // Giving it a number that fits is saved, and the public output is back.
    ok(
      await service.updateRecord(
        ctx(org),
        id,
        { ...made.record, fields: { ...made.record.fields, number: shown("DPL1") } },
        { expectedVersion: 2, identifiers: numbers("DPL1", ["INV-1"]) },
      ),
    );
    expect(await s.owner.transaction((q) => publishCheckIssues(q, org, id))).toEqual([]);
    const back = await publicText(org, id);
    expect(back.ok).toBe(true);
    expect(await stateOf(org, id)).toBe("published");
  }, 60_000);

  it("saving a new format through the service lists the published records it takes off public sites (S-033)", async () => {
    await ready();
    const org = await organization();
    const misfit = ok(
      await service.createRecord(ctx(org), objectDraft({ number: shown("INV-1") }), {
        identifiers: numbers("INV-1"),
      }),
    ).record.id;
    ok(await service.publish(ctx(org), misfit, { expectedVersion: 1 }));
    const fits = ok(
      await service.createRecord(ctx(org), objectDraft({ number: shown("DPL7") }), {
        identifiers: numbers("DPL7"),
      }),
    ).record.id;
    ok(await service.publish(ctx(org), fits, { expectedVersion: 1 }));
    const draftMisfit = ok(
      await service.createRecord(ctx(org), objectDraft({ number: shown("INV-2") }), {
        identifiers: numbers("INV-2"),
      }),
    ).record.id;

    const root = { ...ctx(org), actor: actorOf(folks?.root ?? ("" as UserId)) };
    const [current] = ok(await service.listIdentifierTypes(root)).filter(
      (t) => t.type.key === "object_number",
    );
    if (current === undefined) throw new Error("no type");
    const changed = { ...current.type, pattern: "DPL#{1,9}" };
    const asked = await service.saveIdentifierType(root, changed, { expectedTag: current.tag });
    expect(asked.ok).toBe(false);
    const issues = asked.ok ? [] : asked.issues;
    const dropped = issues
      .filter((i) => i.code === "published_record_dropped")
      .map((i) => i.path[1]);
    // Only the published record whose number doesn't fit; not the draft, not the one that fits.
    expect(dropped).toEqual([misfit]);
    // Then the format change's own confirmation, listing them again.
    const next = await service.saveIdentifierType(root, changed, {
      expectedTag: current.tag,
      confirmPublished: true,
    });
    const nextIssues = next.ok ? [] : next.issues;
    expect(
      nextIssues.filter((i) => i.code === "published_record_dropped").map((i) => i.path[1]),
    ).toEqual([misfit]);
    expect(
      nextIssues.find((i) => i.code === "needs_confirmation" && i.path[1] === "format_changed")
        ?.message,
    ).toMatch(/1 published record would show as not available/);
    // Still public until confirmed.
    expect((await publicText(org, misfit)).ok).toBe(true);
    expect(draftMisfit).not.toBe(misfit);

    const confirm = nextIssues
      .filter((i) => i.code === "needs_confirmation")
      .map((i) => ({ code: String(i.path[1]), key: String(i.path[2]) }));
    // Confirming the changes isn't enough: the records themselves must be confirmed.
    const unlisted = await service.saveIdentifierType(root, changed, {
      expectedTag: current.tag,
      confirm,
      confirmPublished: true,
    });
    expect(codes(unlisted)).toContain("drops_published_records");
    // A list that no longer matches (another misfit published meanwhile) asks again.
    const late = ok(
      await service.createRecord(ctx(org), objectDraft({ number: shown("INV-3") }), {
        identifiers: numbers("INV-3"),
      }),
    ).record.id;
    ok(await service.publish(ctx(org), late, { expectedVersion: 1 }));
    const stale = await service.saveIdentifierType(root, changed, {
      expectedTag: current.tag,
      confirm,
      confirmPublished: true,
      confirmDropped: [misfit],
    });
    expect(codes(stale)).toContain("drops_published_records");
    expect((await publicText(org, misfit)).ok).toBe(true);
    const both = [misfit, late].sort();
    const saved = ok(
      await service.saveIdentifierType(root, changed, {
        expectedTag: current.tag,
        confirm,
        confirmPublished: true,
        confirmDropped: both,
      }),
    );
    expect([...(saved.droppedFromPublic ?? [])].sort()).toEqual(both);
    expect((await publicText(org, misfit)).ok).toBe(false);
    expect((await publicText(org, fits)).ok).toBe(true);
  }, 60_000);

  it("a record that only inherits a misfit number stays public, without it", async () => {
    await ready();
    const org = await organization();
    ok(
      await insertTemplateVersion(s.owner, {
        key: "pub-unit-num",
        organizationId: org,
        label: "pub-unit-num",
        appliesTo: ["archival_unit"],
        fields: [field("rights", "rights"), field("number", "identifier", { inherited: true })],
      }),
    );
    const fonds = ok(
      await service.createRecord(
        ctx(org),
        {
          kind: "archival_unit",
          level: "fonds",
          title: "An invented fonds",
          templateKey: "pub-unit-num",
          fields: { rights: { uri: INC }, number: shown("INV-3") },
        },
        { identifiers: numbers("INV-3") },
      ),
    ).record;
    const series = (
      await create(org, {
        kind: "archival_unit",
        level: "series",
        parentId: fonds.id,
        title: "An invented series",
        templateKey: "pub-unit-num",
        fields: { rights: { uri: INC } },
      })
    ).record;
    ok(await service.publish(ctx(org), fonds.id, { expectedVersion: 1 }));
    ok(await service.publish(ctx(org), series.id, { expectedVersion: 1 }));
    const read = (id: RecordId) =>
      readPublicRecord(s.reader, org, siteFor(org), id, {
        baseUrl: BASE,
        mappings: [
          {
            organizationId: org,
            template: "pub-unit-num",
            entries: [
              { field: "rights", term: "rights" },
              { field: "number", term: "identifier" },
            ],
          },
        ],
      });
    const before = await read(series.id);
    expect(before.ok && JSON.stringify(before.value.dublinCore)).toContain("INV-3");
    ok(
      await s.owner.transaction((q) =>
        updateIdentifierType(q, {
          organizationId: org,
          key: "object_number",
          label: "Object number",
          uniqueness: "all_time",
          public: true,
          pattern: "DPL#{1,9}",
        }),
      ),
    );
    // The fonds, which shows it, is held back; the series leaves it out.
    expect((await read(fonds.id)).ok).toBe(false);
    expect(
      (await s.owner.transaction((q) => publishCheckIssues(q, org, fonds.id))).map((i) => i.code),
    ).toEqual(["format_mismatch"]);
    const after = await read(series.id);
    expect(after.ok).toBe(true);
    expect(after.ok && JSON.stringify(after.value.dublinCore)).not.toContain("INV-3");
    expect(await s.owner.transaction((q) => publishCheckIssues(q, org, series.id))).toEqual([]);
  }, 60_000);

  it("a stranded number in no public field doesn't hold the record back", async () => {
    await ready();
    const org = await organization();
    const made = ok(
      await service.createRecord(ctx(org), objectDraft(), { identifiers: numbers("INV-2") }),
    );
    ok(await service.publish(ctx(org), made.record.id, { expectedVersion: 1 }));
    ok(
      await s.owner.transaction((q) =>
        updateIdentifierType(q, {
          organizationId: org,
          key: "object_number",
          label: "Object number",
          uniqueness: "all_time",
          public: true,
          pattern: "DPL#{1,9}",
        }),
      ),
    );
    expect(await s.owner.transaction((q) => publishCheckIssues(q, org, made.record.id))).toEqual(
      [],
    );
    expect((await publicText(org, made.record.id)).ok).toBe(true);
  }, 60_000);
});

describe("public subject counts come from public output only (T-034d, D-095)", () => {
  const LIGHT = "http://id.loc.gov/authorities/subjects/sh85077022";
  const term = (label: string, uri?: string) =>
    uri === undefined ? { label } : { label, uri, vocabulary: "lcsh" };
  const subjectFields = [
    field("rights", "rights"),
    field("subject", "controlled_term", { repeatable: true }),
    field("hidden", "controlled_term", { visibility: "staff" }),
    field("number", "identifier"),
  ];
  const unitFields = [
    field("rights", "rights"),
    field("subject", "controlled_term", { repeatable: true, inherited: true }),
  ];
  const mappings = (org: OrganizationId, templates = ["pub-subj", "pub-subj-unit"]) =>
    templates.map((template) => ({
      organizationId: org,
      template,
      entries: [
        { field: "rights", term: "rights" },
        { field: "subject", term: "subject" },
      ],
    }));

  async function world() {
    await ready();
    const org = await organization();
    for (const [key, kind, fields] of [
      ["pub-subj", "object", subjectFields],
      ["pub-subj-unit", "archival_unit", unitFields],
    ] as const) {
      ok(
        await insertTemplateVersion(s.owner, {
          key,
          organizationId: org,
          label: key,
          appliesTo: [kind],
          fields,
        }),
      );
    }
    const item = (title: string, fields: Record<string, unknown>) =>
      create(org, {
        kind: "object",
        title,
        templateKey: "pub-subj",
        fields: { rights: { uri: INC }, ...fields },
      });
    const a = await item("An invented lantern", {
      subject: [term("Lighthouses", LIGHT), term("Fishing")],
      hidden: term("Secret staff term"),
    });
    const b = await item("An invented net", {
      // The same heading under another label: one term (its URI), counted once.
      subject: [term("Lighthouses—Texas", LIGHT), term("Fishing")],
    });
    const draft = await item("An invented draft", {
      subject: [term("Fishing"), term("Unpublished term")],
    });
    const gone = await item("An invented withdrawn thing", { subject: [term("Withdrawn term")] });
    const fonds = (
      await create(org, {
        kind: "archival_unit",
        level: "fonds",
        title: "An invented fonds",
        templateKey: "pub-subj-unit",
        fields: { rights: { uri: INC }, subject: [term("Shipwrecks")] },
      })
    ).record;
    const series = (
      await create(org, {
        kind: "archival_unit",
        level: "series",
        parentId: fonds.id,
        title: "An invented series",
        templateKey: "pub-subj-unit",
        fields: { rights: { uri: INC } },
      })
    ).record;
    for (const r of [a.record, b.record, gone.record, fonds, series]) {
      ok(await service.publish(ctx(org), r.id, { expectedVersion: 1 }));
    }
    ok(await service.withdraw(ctx(org), gone.record.id, { expectedVersion: 2 }));
    return { org, draft };
  }

  const counted = (r: Awaited<ReturnType<typeof publicTermCounts>>) =>
    ok(r).counts.map((c) => [c.label, c.records, c.uri ?? null]);

  it("counts each term once per public record that shows it, inherited values included", async () => {
    const { org } = await world();
    const result = await publicTermCounts(s.writer, org, siteFor(org), {
      baseUrl: BASE,
      mappings: mappings(org),
    });
    expect(counted(result)).toEqual([
      ["Fishing", 2, null],
      ["Lighthouses", 2, LIGHT],
      ["Shipwrecks", 2, null],
    ]);
    expect(ok(result).recordsCounted).toBe(4);
    const text = JSON.stringify(result);
    for (const hidden of ["Secret staff term", "Unpublished term", "Withdrawn term"]) {
      expect(text).not.toContain(hidden);
    }
    // Only what the public output shows: no vocabulary key, term key or ID.
    expect(Object.keys(ok(result).counts[1] ?? {}).sort()).toEqual(["label", "records", "uri"]);
    expect(text).not.toContain("lcsh");
    expect(Object.isFrozen(ok(result).counts)).toBe(true);
  }, 60_000);

  it("counts only the fields asked for, and only fields the mapping shows", async () => {
    const { org } = await world();
    const only = (fields: string[]) =>
      publicTermCounts(s.writer, org, siteFor(org), {
        baseUrl: BASE,
        mappings: mappings(org),
        fields,
      });
    expect(counted(await only(["subject"]))).toHaveLength(3);
    expect(counted(await only(["hidden"]))).toEqual([]);
    // A template with no mapping given: its records' output is refused, so they count for nothing.
    const noUnits = await publicTermCounts(s.writer, org, siteFor(org), {
      baseUrl: BASE,
      mappings: mappings(org, ["pub-subj"]),
    });
    expect(counted(noUnits)).toEqual([
      ["Fishing", 2, null],
      ["Lighthouses", 2, LIGHT],
    ]);
    // Records whose output is refused aren't counted, so their number never shows.
    expect(ok(noUnits).recordsCounted).toBe(2);
  }, 60_000);

  it("counts subjects kept as plain text too, each once a record (S-2890)", async () => {
    await ready();
    const org = await organization();
    const key = "pub-plain";
    ok(
      await insertTemplateVersion(s.owner, {
        key,
        organizationId: org,
        label: key,
        appliesTo: ["object"],
        fields: [
          field("rights", "rights"),
          field("subject", "controlled_term", { repeatable: true }),
          field("keywords", "text", { repeatable: true }),
          field("private", "text", { visibility: "staff" }),
          field("about", "text"),
        ],
      }),
    );
    const item = async (title: string, fields: Record<string, unknown>, publish = true) => {
      const { record } = await create(org, {
        kind: "object",
        title,
        templateKey: key,
        fields: { rights: { uri: INC }, ...fields },
      });
      if (publish) ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    };
    await item("An invented depot", {
      subject: [term("Lighthouses", LIGHT), term("Railroads")],
      // Two are under Subject too: this record counts once for each.
      keywords: ["Railroads", "Depots", "Lighthouses"],
      private: "Staff words",
      about: "Words mapped elsewhere",
    });
    await item("An invented siding", { keywords: ["Depots", "Lighthouses"] });
    await item("An invented draft", { keywords: ["Depots", "Never published"] }, false);
    const count = (more: object) =>
      publicTermCounts(s.writer, org, siteFor(org), {
        baseUrl: BASE,
        mappings: [
          {
            organizationId: org,
            template: key,
            entries: [
              { field: "rights", term: "rights" },
              { field: "subject", term: "subject" },
              { field: "keywords", term: "subject" },
              { field: "about", term: "description" },
            ],
          },
        ],
        ...more,
      });
    const subjects = await count({ terms: ["subject"] });
    expect(counted(subjects)).toEqual([
      ["Depots", 2, null],
      // Written the same as the one heading that has an address: it is that one.
      ["Lighthouses", 2, LIGHT],
      ["Railroads", 1, null],
    ]);
    expect(JSON.stringify(subjects)).not.toMatch(/Staff words|mapped elsewhere|Never published/);
    // Asked for no Dublin Core terms, only controlled ones count, as before.
    expect(counted(await count({}))).toEqual([
      ["Lighthouses", 1, LIGHT],
      ["Railroads", 1, null],
    ]);
  }, 60_000);

  it("counts only fields mapped to the Dublin Core terms asked for (S-038)", async () => {
    const { org } = await world();
    const by = async (terms: string[]) =>
      publicTermCounts(s.writer, org, siteFor(org), {
        baseUrl: BASE,
        mappings: mappings(org),
        terms,
      });
    expect(counted(await by(["subject"]))).toHaveLength(3);
    expect(counted(await by(["coverage"]))).toEqual([]);
    expect(codes(await by(["not a term"]))).toEqual(["invalid_terms"]);
  }, 60_000);

  it("tells staff how many public records were left out and why, and nothing else (S-038)", async () => {
    const { org } = await world();
    const staff = ok(
      await publicTermCountsForStaff(s.writer, org, siteFor(org), {
        baseUrl: BASE,
        mappings: mappings(org, ["pub-subj"]),
      }),
    );
    expect(staff.counts.recordsCounted).toBe(2);
    // The fonds and the series: their template has no mapping here.
    expect(staff.recordsLeftOut).toBe(2);
    expect(Object.values(staff.leftOut).every((n) => n === 2)).toBe(true);
    expect(Object.keys(staff.leftOut).length).toBeGreaterThan(0);
    // The public part is what publicTermCounts gives, exactly.
    const plain = ok(
      await publicTermCounts(s.writer, org, siteFor(org), {
        baseUrl: BASE,
        mappings: mappings(org, ["pub-subj"]),
      }),
    );
    expect(staff.counts).toEqual(plain);
  }, 60_000);

  it("the marker moves with every record version, and only then (S-038)", async () => {
    const { org } = await world();
    const before = await publicOutputMarker(s.writer, org);
    expect(await publicOutputMarker(s.writer, org)).toBe(before);
    const made = ok(await service.createRecord(ctx(org), objectDraft()));
    const afterCreate = await publicOutputMarker(s.writer, org);
    expect(afterCreate).not.toBe(before);
    ok(await service.publish(ctx(org), made.record.id, { expectedVersion: 1 }));
    expect(await publicOutputMarker(s.writer, org)).not.toBe(afterCreate);
    // An identifier type's edit moves it, even with its timestamp unchanged (its row version moves).
    const beforeType = await publicOutputMarker(s.writer, org);
    await s.owner.execute(
      sql`UPDATE public.identifier_types SET updated_at = updated_at
          WHERE organization_id = ${org}::uuid`,
    );
    expect(await publicOutputMarker(s.writer, org)).not.toBe(beforeType);
    // Another organization's changes don't move it.
    const other = await organization();
    const mark = await publicOutputMarker(s.writer, org);
    ok(await service.createRecord(ctx(other), objectDraft()));
    expect(await publicOutputMarker(s.writer, org)).toBe(mark);
  }, 60_000);

  it("another organization's site, or a site of none, counts nothing", async () => {
    const { org } = await world();
    const other = await organization();
    const empty = await publicTermCounts(s.writer, other, siteFor(org), {
      baseUrl: BASE,
      mappings: mappings(other),
    });
    expect(ok(empty)).toEqual({ counts: [], recordsCounted: 0 });
    const bad = await publicTermCounts(s.writer, org, "not-a-site" as SiteId, {
      baseUrl: BASE,
      mappings: mappings(org),
    });
    expect(codes(bad)).toEqual(["not_available"]);
    expect(
      codes(
        await publicTermCounts(s.writer, org, siteFor(org), {
          baseUrl: BASE,
          mappings: mappings(org),
          extra: true,
        } as never),
      ),
    ).toEqual(["invalid_options"]);
    expect(
      codes(
        await publicTermCounts(s.writer, org, siteFor(org), {
          baseUrl: BASE,
          mappings: mappings(org),
          fields: ["Not A Key"],
        }),
      ),
    ).toEqual(["invalid_fields"]);
  }, 60_000);

  it("a record the public output holds back counts for nothing; vocabularies aren't told apart", async () => {
    const { org } = await world();
    const held = ok(
      await service.createRecord(
        ctx(org),
        {
          kind: "object",
          title: "An invented held-back thing",
          templateKey: "pub-subj",
          fields: {
            rights: { uri: INC },
            subject: [term("Held back term"), { label: "Fishing", vocabulary: "gnis" }],
            number: { type: "object_number", value: "INV-9" },
          },
        },
        {
          identifiers: {
            current: [{ type: "object_number", value: "INV-9", primary: true }],
            former: [],
          },
        },
      ),
    );
    ok(await service.publish(ctx(org), held.record.id, { expectedVersion: 1 }));
    const count = () =>
      publicTermCounts(s.writer, org, siteFor(org), { baseUrl: BASE, mappings: mappings(org) });
    const before = ok(await count());
    expect(before.recordsCounted).toBe(5);
    // "Fishing" under another vocabulary is the same term to the public: one row.
    expect(before.counts.filter((c) => c.label === "Fishing")).toEqual([
      { label: "Fishing", records: 3 },
    ]);
    expect(JSON.stringify(before)).toContain("Held back term");
    // A new format the number doesn't fit holds the record back (D-091).
    ok(
      await s.owner.transaction((q) =>
        updateIdentifierType(q, {
          organizationId: org,
          key: "object_number",
          label: "Object number",
          uniqueness: "all_time",
          public: true,
          pattern: "DPL#{1,9}",
        }),
      ),
    );
    const after = ok(await count());
    expect(after.recordsCounted).toBe(4);
    expect(JSON.stringify(after)).not.toContain("Held back term");
    expect(after.counts.find((c) => c.label === "Fishing")?.records).toBe(2);
  }, 60_000);

  it("without mappings, counts with each template's stored mapping (T-050b)", async () => {
    const { org } = await world();
    const count = () =>
      publicTermCounts(s.writer, org, siteFor(org), { baseUrl: BASE, fields: ["subject"] });
    // Nothing stored yet: no record's output is made, so nothing counts.
    expect(ok(await count())).toEqual({ counts: [], recordsCounted: 0 });
    const root = { ...ctx(org), actor: actorOf(folks?.root ?? ("" as UserId)) };
    const [objects] = mappings(org, ["pub-subj"]);
    ok(
      await service.saveDublinCoreMapping(root, "pub-subj", objects, {
        expectedVersion: 0,
        confirmPublished: true,
      }),
    );
    const stored = ok(await count());
    expect(stored.recordsCounted).toBe(2);
    expect(stored.counts.map((c) => [c.label, c.records])).toEqual([
      ["Fishing", 2],
      ["Lighthouses", 2],
    ]);
  }, 60_000);

  it("needs the staff connection, and stops when it takes too long", async () => {
    const { org } = await world();
    // The public reader reads no table, so it can't list a site's records at all.
    await expect(
      publicTermCounts(s.reader, org, siteFor(org), { baseUrl: BASE, mappings: mappings(org) }),
    ).rejects.toThrow();
    expect(await checkPublicReaderConnection(s.reader)).toEqual([]);
    const slow = await publicTermCounts(s.writer, org, siteFor(org), {
      baseUrl: BASE,
      mappings: mappings(org),
      timeLimitMs: 1,
    });
    expect(codes(slow)).toEqual(["too_slow"]);
    expect(
      codes(
        await publicTermCounts(s.writer, org, siteFor(org), {
          baseUrl: BASE,
          mappings: mappings(org),
          timeLimitMs: 0,
        }),
      ),
    ).toEqual(["invalid_time_limit"]);
  }, 60_000);
});

describe("a record whose stored template can't be read (T-012b)", () => {
  it("refuses the publish check, and says nothing of the record", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    expect(await s.owner.transaction((q) => publishCheckIssues(q, org, record.id))).toEqual([]);

    // As if a stored template definition were damaged: the registry is made
    // without it, so the record's template is unknown, never guessed. Stored
    // template versions can't be changed, so as a superuser with the table's
    // triggers off, in a transaction that is rolled back.
    const superuser = openDatabase(s.testDb.url, { max: 1 });
    let found: readonly Issue[] = [];
    try {
      await superuser
        .transaction(async (q) => {
          await q.execute(sql`ALTER TABLE public.template_versions DISABLE TRIGGER USER`);
          const changed = await q.execute(sql`
            UPDATE public.template_versions SET definition = definition || '{"fields": 7}'::jsonb
            WHERE organization_id = ${org}::uuid AND key = ${record.templateKey}`);
          expect(changed).toBeGreaterThan(0);
          found = await publishCheckIssues(q, org, record.id);
          throw new Error("roll back");
        })
        .catch((error: unknown) => {
          if (!(error instanceof Error) || error.message !== "roll back") throw error;
        });
    } finally {
      await superuser.close();
    }
    expect(found.map((i) => i.code)).toEqual(["unknown_template"]);
    expect(JSON.stringify(found)).not.toContain(record.title);

    // Rolled back: the template reads again.
    expect(await s.owner.transaction((q) => publishCheckIssues(q, org, record.id))).toEqual([]);
  });
});

describe("an organization whose stored time zone stops being known (T-034e, D-103)", () => {
  it("refuses publishing and public output rather than guess the day", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    expect((await publicText(org, record.id)).ok).toBe(true);

    // As if the operating system's time zone data dropped the stored zone.
    await s.owner.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.organizations DISABLE TRIGGER organizations_check_time_zone`,
      );
      await q.execute(
        sql`UPDATE public.organizations SET time_zone = 'Africa/Atlantis' WHERE id = ${org}::uuid`,
      );
      await q.execute(
        sql`ALTER TABLE public.organizations ENABLE ALWAYS TRIGGER organizations_check_time_zone`,
      );
    });

    const found = await s.owner.transaction((q) => publishCheckIssues(q, org, record.id));
    expect(found.map((i) => i.code)).toEqual(["unreadable_accessions"]);
    const out = await publicText(org, record.id);
    expect(out.ok).toBe(false);

    await s.owner.execute(
      sql`UPDATE public.organizations SET time_zone = 'America/Port-au-Prince' WHERE id = ${org}::uuid`,
    );
    expect(await s.owner.transaction((q) => publishCheckIssues(q, org, record.id))).toEqual([]);
    expect((await publicText(org, record.id)).ok).toBe(true);
  });
});

describe("the publish permission hook (T-041 plugs records.publish in here)", () => {
  it("is asked for publishing, withdrawing and confirming values public on a published record, and nothing else", async () => {
    await ready();
    const org = await organization();
    const asked: PublicChangeRequest[] = [];
    let allow = true;
    const guarded = createService(s.writer, {
      now: () => NOW,
      mayChangePublicOutput: (_tx, request) => {
        asked.push(request);
        return Promise.resolve(
          allow
            ? undefined
            : {
                ok: false as const,
                issues: [
                  {
                    path: [],
                    code: "not_permitted",
                    message: "You don't have permission to do this.",
                  },
                ],
              },
        );
      },
    });
    const { record } = ok(await guarded.createRecord(ctx(org), objectDraft()));
    ok(await guarded.submitForReview(ctx(org), record.id, { expectedVersion: 1 }));
    ok(await guarded.returnToDraft(ctx(org), record.id, { expectedVersion: 2 }));
    expect(asked).toEqual([]);

    allow = false;
    expect(codes(await guarded.publish(ctx(org, BOB), record.id, { expectedVersion: 3 }))).toEqual([
      "not_permitted",
    ]);
    expect(asked).toEqual([
      { organizationId: org, actor: BOB, recordId: record.id, change: "publish" },
    ]);
    expect(await stateOf(org, record.id)).toBe("draft");

    allow = true;
    ok(await guarded.publish(ctx(org), record.id, { expectedVersion: 3 }));
    ok(
      await guarded.updateRecord(
        ctx(org),
        record.id,
        { ...record, fields: { ...record.fields, note: "Edited." } },
        { expectedVersion: 4 },
      ),
    );
    allow = false;
    asked.length = 0;
    // A restore confirming values public on a published record.
    const restore = await guarded.restoreVersion(ctx(org), record.id, 1, {
      expectedVersion: 5,
      confirmMadePublic: ["note"],
    });
    expect(codes(restore)).toEqual(["not_permitted"]);
    expect(asked.map((a) => a.change)).toEqual(["confirm_made_public"]);
    // A plain edit of a published record needs only the edit permission (D-075).
    ok(
      await guarded.updateRecord(
        ctx(org),
        record.id,
        { ...record, fields: { ...record.fields, note: "Edited again." } },
        { expectedVersion: 5 },
      ),
    );
    expect(codes(await guarded.withdraw(ctx(org), record.id, { expectedVersion: 6 }))).toEqual([
      "not_permitted",
    ]);
    expect(await stateOf(org, record.id)).toBe("published");
    // On a record that isn't published, confirming needs no publish permission.
    const draft = ok(await guarded.createRecord(ctx(org), objectDraft()));
    ok(
      await guarded.updateRecord(
        ctx(org),
        draft.record.id,
        { ...draft.record, fields: { ...draft.record.fields, note: "Other." } },
        { expectedVersion: 1 },
      ),
    );
    asked.length = 0;
    ok(
      await guarded.restoreVersion(ctx(org), draft.record.id, 1, {
        expectedVersion: 2,
        confirmMadePublic: ["note"],
      }),
    );
    expect(asked).toEqual([]);
  });

  it("is asked when a published record moves to a template that makes its values public", async () => {
    await ready();
    const org = await organization();
    const asked: string[] = [];
    let allow = false;
    const guarded = createService(s.writer, {
      now: () => NOW,
      mayChangePublicOutput: (_tx, request) => {
        asked.push(request.change);
        return Promise.resolve(
          allow
            ? undefined
            : { ok: false as const, issues: [{ path: [], code: "not_permitted", message: "No." }] },
        );
      },
    });
    const { record } = await create(org, objectDraft());
    allow = true;
    ok(await guarded.publish(ctx(org), record.id, { expectedVersion: 1 }));
    allow = false;
    asked.length = 0;
    const moved = { ...record, templateKey: "pub-object-open" };
    // Without confirming, the move is refused as before (made_public).
    expect(
      codes(await guarded.updateRecord(ctx(org), record.id, moved, { expectedVersion: 2 })),
    ).toEqual(["made_public"]);
    expect(asked).toEqual([]);
    // Confirming on a published record needs the publish permission.
    const options = { expectedVersion: 2, confirmTemplateMove: ["secret"] };
    expect(codes(await guarded.updateRecord(ctx(org), record.id, moved, options))).toEqual([
      "not_permitted",
    ]);
    expect(asked).toEqual(["confirm_made_public"]);
    expect(codes(await publicText(org, record.id)).length).toBe(0);
    expect((await publicText(org, record.id)).text).not.toContain("back room");
    allow = true;
    ok(await guarded.updateRecord(ctx(org), record.id, moved, options));
    expect(await stateOf(org, record.id)).toBe("published");
  });

  it("a hook answering anything but undefined or a refusal is a refusal (fail closed)", async () => {
    await ready();
    const org = await organization();
    const odd = createService(s.writer, {
      mayChangePublicOutput: () => Promise.resolve({ ok: true } as never),
    });
    const { record } = await create(org, objectDraft());
    expect(codes(await odd.publish(ctx(org), record.id, { expectedVersion: 1 }))).toEqual([
      "not_permitted",
    ]);
    expect(await stateOf(org, record.id)).toBe("draft");
  });
});

describe("public output reads what is published from the database (T-034c)", () => {
  it("only a published record has output; unpublished, missing and other organizations' look the same", async () => {
    await ready();
    const org = await organization();
    const other = await organization();
    const { record } = await create(org, objectDraft());
    const theirs = await create(other, objectDraft());
    ok(await service.publish(ctx(other), theirs.record.id, { expectedVersion: 1 }));

    const draft = await publicText(org, record.id);
    const missing = await publicText(org, newRecordId());
    const elsewhere = await publicText(org, theirs.record.id);
    expect(draft).toEqual(missing);
    expect(elsewhere).toEqual(missing);
    expect(codes(draft)).toEqual(["not_available"]);

    ok(await service.submitForReview(ctx(org), record.id, { expectedVersion: 1 }));
    expect(codes(await publicText(org, record.id))).toEqual(["not_available"]);
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 2 }));
    const out = await publicText(org, record.id);
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Tin and glass.");
    expect(out.text).not.toContain("back room");
    ok(await service.withdraw(ctx(org), record.id, { expectedVersion: 3 }));
    expect(await publicText(org, record.id)).toEqual(missing);
  });

  it("a link to an unpublished record shows nothing until that record is published", async () => {
    await ready();
    const org = await organization();
    const maker = await create(org, {
      kind: "agent",
      agentType: "person",
      title: "Invented Private Maker",
      templateKey: "pub-agent",
    });
    const { record } = await create(
      org,
      objectDraft({ creator: { recordId: maker.record.id, label: "Invented Private Maker" } }),
    );
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    const hidden = await publicText(org, record.id);
    expect(hidden.ok).toBe(true);
    expect(hidden.text).not.toContain(maker.record.id);
    expect(hidden.text).not.toContain("Private Maker");

    ok(await service.publish(ctx(org), maker.record.id, { expectedVersion: 1 }));
    const shown = await publicText(org, record.id);
    expect(shown.text).toContain(`${BASE}${maker.record.id}`);

    // Withdrawn again: the link disappears again.
    ok(await service.withdraw(ctx(org), maker.record.id, { expectedVersion: 2 }));
    const again = await publicText(org, record.id);
    expect(again.text).not.toContain(maker.record.id);
    expect(again.text).not.toContain("Private Maker");
  });

  it("a place's record is linked only when published; the place name is the record's own value (D-048)", async () => {
    await ready();
    const org = await organization();
    const town = await create(org, {
      kind: "place",
      title: "Invented Town",
      templateKey: "pub-place",
      coordinates: { lat: 29.46, lng: -95.05 },
    });
    const { record } = await create(
      org,
      objectDraft({ found_at: { label: "Invented Town", recordId: town.record.id } }),
    );
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    expect((await publicText(org, record.id)).text).not.toContain(town.record.id);
    ok(await service.publish(ctx(org), town.record.id, { expectedVersion: 1 }));
    expect((await publicText(org, record.id)).text).toContain(town.record.id);
  });

  it("a value inherited from an unpublished parent goes out on a published child, never the parent's title or ID", async () => {
    await ready();
    const org = await organization();
    const fonds = await create(org, {
      kind: "archival_unit",
      level: "fonds",
      title: "Invented Confidential Fonds",
      templateKey: "pub-unit",
      fields: { rights: { uri: INC }, provenance: "Gift of an invented family." },
    });
    const series = await create(org, {
      kind: "archival_unit",
      level: "series",
      parentId: fonds.record.id,
      title: "Invented series",
      templateKey: "pub-unit",
      fields: { rights: { uri: INC } },
    });
    ok(await service.publish(ctx(org), series.record.id, { expectedVersion: 1 }));
    const out = await publicText(org, series.record.id);
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Gift of an invented family.");
    expect(out.text).not.toContain("Confidential");
    expect(out.text).not.toContain(fonds.record.id);
    // The parent itself stays unavailable.
    expect(codes(await publicText(org, fonds.record.id))).toEqual(["not_available"]);
  });

  it("a template change after publishing is seen at once: a field made staff stops going out", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    expect((await publicText(org, record.id)).text).toContain("Tin and glass.");
    ok(
      await insertTemplateVersion(s.owner, {
        key: "pub-object",
        organizationId: org,
        label: "pub-object",
        appliesTo: ["object"],
        fields: OBJECT_FIELDS.map((f) => (f.key === "note" ? { ...f, visibility: "staff" } : f)),
      }),
    );
    const out = await readPublicRecord(s.reader, org, siteFor(org), record.id, {
      baseUrl: BASE,
      mappings: [mapping(org)],
    });
    // The mapping still names the staff field, so output is refused; nothing private goes out.
    expect(out.ok).toBe(false);
    expect(JSON.stringify(out)).not.toContain("Tin and glass.");
  });

  it("reads with the public reader role, which can read no table, and writes nothing", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    expect((await publicText(org, record.id, s.reader)).ok).toBe(true);
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(2);
    expect(await checkPublicReaderConnection(s.reader)).toEqual([]);
  });
});

describe("public reads by site, with a role that sees only public output (S-019)", () => {
  /** A second site of the organization, with Alice managing it too. */
  async function secondSite(org: OrganizationId): Promise<SiteId> {
    if (folks === undefined || alice === undefined) throw new Error("not ready");
    const site = await makeSite(service, folks.root, org);
    await grant(service, folks.root, org, { userId: alice, role: "site_manager", siteId: site });
    return site;
  }

  it("serves a record only on its home site, answering every other site as a missing record", async () => {
    await ready();
    const org = await organization();
    const other = await secondSite(org);
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    expect((await publicText(org, record.id)).ok).toBe(true);
    const missing = await publicText(org, newRecordId());
    expect(missing.issues.map((i) => i.code)).toEqual(["not_available"]);
    // The attack: the same organization's other public site asks for it.
    expect(await publicText(org, record.id, s.reader, other)).toEqual(missing);
    // Another organization's site, and a site that doesn't exist, the same.
    const elsewhere = await organization();
    expect(await publicText(org, record.id, s.reader, siteOf.get(elsewhere))).toEqual(missing);
    expect(await publicText(elsewhere, record.id, s.reader, siteOf.get(elsewhere))).toEqual(
      missing,
    );
    expect(await publicText(org, record.id, s.reader, newRecordId() as unknown as SiteId)).toEqual(
      missing,
    );
  });

  it("never serves a record that is on no site", async () => {
    await ready();
    const org = await organization();
    if (folks === undefined) throw new Error("not ready");
    const root = { organizationId: org, actor: actorOf(folks.root) };
    const saved = ok(await service.createRecord(root, objectDraft()));
    expect(saved.record.siteId).toBeUndefined();
    ok(await service.publish(root, saved.record.id, { expectedVersion: 1 }));
    expect(await stateOf(org, saved.record.id)).toBe("published");
    expect(codes(await publicText(org, saved.record.id))).toEqual(["not_available"]);
  });

  it("resolves links only to records public on the same site", async () => {
    await ready();
    const org = await organization();
    const other = await secondSite(org);
    const maker = ok(
      await service.createRecord(
        { organizationId: org, actor: ALICE, siteId: other },
        {
          kind: "agent",
          agentType: "person",
          title: "Invented Maker Of The Other Site",
          templateKey: "pub-agent",
        },
      ),
    );
    ok(
      await service.publish({ organizationId: org, actor: ALICE, siteId: other }, maker.record.id, {
        expectedVersion: 1,
      }),
    );
    // Public on the other site (past the site check: only the agent template has no mapping
    // here) and not on this one …
    expect(codes(await publicText(org, maker.record.id, s.reader, other))).toEqual(["no_mapping"]);
    expect(codes(await publicText(org, maker.record.id))).toEqual(["not_available"]);
    // … but a link to it from this site's record shows nothing here.
    if (folks === undefined) throw new Error("not ready");
    const linking = ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(folks.root), siteId: siteFor(org) },
        objectDraft({
          creator: { recordId: maker.record.id, label: "Invented Maker Of The Other Site" },
        }),
      ),
    );
    ok(await service.publish(ctx(org), linking.record.id, { expectedVersion: 1 }));
    const out = await publicText(org, linking.record.id);
    expect(out.ok).toBe(true);
    expect(out.text).not.toContain(maker.record.id);
    expect(out.text).not.toContain("Other Site");
  });

  it("hands over link targets without their values or titles, and the output is unchanged", async () => {
    await ready();
    const org = await organization();
    const maker = await create(org, {
      kind: "agent",
      agentType: "person",
      title: "Invented Linked Maker",
      templateKey: "pub-agent",
      fields: { note: "AGENT-NOTE-NOT-NEEDED" },
    });
    const { record } = await create(
      org,
      objectDraft({ creator: { recordId: maker.record.id, label: "Invented maker label" } }),
    );
    ok(await service.publish(ctx(org), maker.record.id, { expectedVersion: 1 }));
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    const [row] = await s.reader.rows<{ snapshot: unknown }>(sql`
      SELECT public.public_record_snapshot(${org}::uuid, ${siteFor(org)}::uuid,
                                           ${record.id}::uuid) AS snapshot`);
    const raw = JSON.stringify(row?.snapshot);
    expect(raw).toContain(maker.record.id);
    expect(raw).not.toContain("AGENT-NOTE-NOT-NEEDED");
    expect(raw).not.toContain("Invented Linked Maker");
    // The record's own values (staff ones included, for core to sort) are there.
    expect(raw).toContain("Kept in the back room.");
    const out = await publicText(org, record.id);
    expect(out.text).toContain(`${BASE}${maker.record.id}`);
    expect(out.text).toContain("Invented maker label");
    expect(out.text).not.toContain("back room");
  });

  it("checks only the records a read returns, not the organization's others (S-993)", async () => {
    await ready();
    const org = await organization();
    const maker = await create(org, {
      kind: "agent",
      agentType: "person",
      title: "Invented Counted Maker",
      templateKey: "pub-agent",
      fields: {},
    });
    const { record } = await create(
      org,
      objectDraft({ creator: { recordId: maker.record.id, label: "Invented maker label" } }),
    );
    ok(await service.publish(ctx(org), maker.record.id, { expectedVersion: 1 }));
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    for (let i = 0; i < 100; i += 1) await create(org, objectDraft());
    // The planner's choice is what this is about: give it the table as it is.
    await s.owner.execute(sql`ANALYZE public.records`);
    const { calls, shown } = await s.owner.transaction(async (q) => {
      await q.execute(sql`SELECT set_config('track_functions', 'all', true)`);
      const [row] = await q.rows<{ shown: string[] }>(sql`
        SELECT public.public_record_snapshot(${org}::uuid, ${siteFor(org)}::uuid,
                                             ${record.id}::uuid) -> 'public' AS shown`);
      const [counted] = await q.rows<{ calls: number }>(sql`
        SELECT calls::int AS calls FROM pg_stat_xact_user_functions
        WHERE schemaname = 'public' AND funcname = 'record_public_on_site'`);
      return { calls: counted?.calls, shown: row?.shown };
    });
    expect([...(shown ?? [])].sort()).toEqual([maker.record.id, record.id].sort());
    // The record asked for, then it and its maker: never the hundred others.
    expect(calls).toBe(3);
  });

  it("gives the public reader no table: it can't read staff data, accounts or sessions", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    for (const query of [
      sql`SELECT fields FROM public.records`,
      sql`SELECT record FROM public.record_versions`,
      sql`SELECT password_hash FROM public.users`,
      sql`SELECT token_hash FROM public.sessions`,
      sql`SELECT 1 FROM public.second_factors`,
      sql`SELECT definition FROM public.template_versions`,
      sql`SELECT 1 FROM public.identifier_holdings`,
    ]) {
      await expect(s.reader.rows(query)).rejects.toMatchObject({ code: "42501" });
    }
    // The staff values of a published record never reach it through the function either.
    expect((await publicText(org, record.id)).text).not.toContain("back room");
    // A role that can SELECT every table is refused as the public reader.
    const problems = await checkPublicReaderConnection(s.staffReader);
    expect(problems.map((p) => p.code)).toContain("extra_privilege");
    // A SECURITY DEFINER function anyone may call is a way around the
    // allowlist (S-019 review): refused until dropped.
    await s.owner.execute(sql`
      CREATE FUNCTION public.t_s019_definer() RETURNS integer
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS 'SELECT 1'`);
    try {
      const found = await checkPublicReaderConnection(s.reader);
      expect(found.map((p) => p.code)).toEqual(["security_definer_function"]);
      expect(found[0]?.message).toContain("public.t_s019_definer()");
      expect(found[0]?.message).not.toContain("public_record_snapshot");
    } finally {
      await s.owner.execute(sql`DROP FUNCTION public.t_s019_definer()`);
    }
    expect(await checkPublicReaderConnection(s.reader)).toEqual([]);
    // The writer is refused too: it can read and write tables.
    expect((await checkPublicReaderConnection(s.writer)).map((p) => p.code)).toContain(
      "extra_privilege",
    );
  });
});

describe("publishing never puts out what the publisher can't see (S-020)", () => {
  /** A unit of the organization's site, made by Alice (who manages the whole site). */
  async function unit(
    org: OrganizationId,
    title: string,
    parentId?: RecordId,
    provenance?: string,
  ): Promise<CatalogRecord> {
    return (
      await create(org, {
        kind: "archival_unit",
        level: parentId === undefined ? "fonds" : "series",
        ...(parentId === undefined ? {} : { parentId }),
        title,
        templateKey: "pub-unit",
        fields: {
          rights: { uri: INC },
          ...(provenance === undefined ? {} : { provenance }),
        },
      })
    ).record;
  }

  /** Someone holding `role` only below the given units. */
  async function scopedBelow(
    org: OrganizationId,
    role: string,
    name: string,
    ...units: RecordId[]
  ): Promise<string> {
    if (folks === undefined) throw new Error("not ready");
    const person = await folks.member(org, name);
    for (const scope of units) {
      await grant(service, folks.root, org, { userId: person, role, siteId: siteFor(org), scope });
    }
    return actorOf(person);
  }

  /** Carol: a reviewer (who may publish) only below the given units. */
  const reviewerBelow = (org: OrganizationId, ...units: RecordId[]) =>
    scopedBelow(org, "reviewer", "Carol", ...units);

  async function file(org: OrganizationId, parentId: RecordId): Promise<CatalogRecord> {
    return (
      await create(org, {
        kind: "archival_unit",
        level: "file",
        parentId,
        title: "Invented file",
        templateKey: "pub-unit",
        fields: { rights: { uri: INC } },
      })
    ).record;
  }

  /** The series's own provenance dropped by `actor`: the review's repro (S-020, second review). */
  async function dropProvenance(org: OrganizationId, actor: string, series: CatalogRecord) {
    const rest = Object.fromEntries(
      Object.entries(series.fields).filter(([key]) => key !== "provenance"),
    );
    return service.updateRecord(
      ctx(org, actor),
      series.id,
      { ...series, fields: rest },
      { expectedVersion: 1 },
    );
  }

  it("refuses a scoped reviewer dropping a draft series's value so a published file inherits a hidden fonds's (the review's repro)", async () => {
    await ready();
    const org = await organization();
    const fonds = await unit(org, "Invented Fonds", undefined, "FONDS-SECRET");
    const series = await unit(org, "Invented series", fonds.id, "Invented series provenance.");
    const x = await file(org, series.id);
    const dave = await scopedBelow(org, "reviewer", "Dave", series.id);
    // Dave may publish the file: its only source is the series he sees.
    ok(await service.publish(ctx(org, dave), x.id, { expectedVersion: 1 }));
    expect((await publicText(org, x.id)).text).toContain("Invented series provenance.");
    const dropped = await dropProvenance(org, dave, series);
    expect(codes(dropped)).toEqual(["inherits_from_hidden"]);
    expect(JSON.stringify(dropped)).not.toContain(fonds.id);
    const out = await publicText(org, x.id);
    expect(out.text).toContain("Invented series provenance.");
    expect(out.text).not.toContain("FONDS-SECRET");
    // Unrelated edits of the series still pass: a new title, a new value of its own.
    ok(
      await service.updateRecord(
        ctx(org, dave),
        series.id,
        {
          ...series,
          title: "Invented series, renamed",
          fields: { ...series.fields, provenance: "A new series provenance." },
        },
        { expectedVersion: 1 },
      ),
    );
    expect((await publicText(org, x.id)).text).toContain("A new series provenance.");
  });

  it("refuses a scoped cataloger the same edit", async () => {
    await ready();
    const org = await organization();
    const fonds = await unit(org, "Invented Fonds", undefined, "FONDS-SECRET");
    const series = await unit(org, "Invented series", fonds.id, "Invented series provenance.");
    const x = await file(org, series.id);
    ok(await service.publish(ctx(org), x.id, { expectedVersion: 1 }));
    const carl = await scopedBelow(org, "cataloger", "Carl", series.id);
    expect(codes(await dropProvenance(org, carl, series))).toEqual(["inherits_from_hidden"]);
    expect((await publicText(org, x.id)).text).not.toContain("FONDS-SECRET");
    // Alice, who sees the fonds, may.
    ok(await dropProvenance(org, ALICE, series));
    expect((await publicText(org, x.id)).text).toContain("FONDS-SECRET");
  });

  /** A gate a test opens. */
  function gate(): { promise: Promise<void>; open: () => void } {
    let open: () => void = () => undefined;
    const promise = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { promise, open };
  }

  /**
   * A pool as the writer whose first transaction pauses after its first
   * statement inserting a record version (the write), until `resume` opens.
   */
  function pausingWriter(): { db: Database; reached: Promise<void>; resume: () => void } {
    const pool = as(s.testDb.url, s.roles[0] ?? "");
    const reached = gate();
    const resume = gate();
    let paused = false;
    const pauseAfter = async (text: string): Promise<void> => {
      if (paused || !text.includes("INSERT INTO public.record_versions")) return;
      paused = true;
      reached.open();
      await resume.promise;
    };
    const db: Database = {
      rows: (q) => pool.rows(q),
      execute: (q) => pool.execute(q),
      close: () => pool.close(),
      transaction: (work) =>
        pool.transaction((tx) =>
          work({
            rows: async <R extends Row = Row>(q: Sql): Promise<R[]> => {
              const out = await tx.rows<R>(q);
              await pauseAfter(q.text);
              return out;
            },
            execute: async (q) => {
              const n = await tx.execute(q);
              await pauseAfter(q.text);
              return n;
            },
          }),
        ),
    };
    return { db, reached: reached.promise, resume: resume.open };
  }

  const deadlocks = async (): Promise<number> => {
    await s.owner.execute(sql`SELECT pg_stat_clear_snapshot()`);
    const [row] = await s.owner.rows<{ n: string }>(sql`
      SELECT deadlocks::text AS n FROM pg_catalog.pg_stat_database
      WHERE datname = current_database()`);
    return Number(row?.n ?? "0");
  };

  /**
   * Fonds F (public provenance) on a second site, filed over by a system
   * manager, > series S on this site, on a template that stops the value >
   * file X. Bob manages this site only: he sees S and X, never F.
   */
  async function stoppedTree(org: OrganizationId) {
    if (folks === undefined) throw new Error("not ready");
    ok(
      await insertTemplateVersion(s.owner, {
        key: "pub-unit-stop",
        organizationId: org,
        label: "pub-unit-stop",
        appliesTo: ["archival_unit"],
        // provenance is not inherited here, so nothing comes down past it.
        fields: [field("rights", "rights"), field("provenance", "text")],
      }),
    );
    const root = actorOf(folks.root);
    const other = await makeSite(service, folks.root, org);
    const fonds = ok(
      await service.createRecord(
        { organizationId: org, actor: root, siteId: other },
        {
          kind: "archival_unit",
          level: "fonds",
          title: "Invented Fonds",
          templateKey: "pub-unit",
          fields: { rights: { uri: INC }, provenance: "FONDS-SECRET" },
        },
      ),
    ).record;
    const here = { organizationId: org, actor: root, siteId: siteFor(org) };
    const series = ok(
      await service.createRecord(here, {
        kind: "archival_unit",
        level: "series",
        parentId: fonds.id,
        title: "Invented series",
        templateKey: "pub-unit-stop",
        fields: { rights: { uri: INC } },
      }),
    ).record;
    const x = ok(
      await service.createRecord(here, {
        kind: "archival_unit",
        level: "file",
        parentId: series.id,
        title: "Invented file",
        templateKey: "pub-unit",
        fields: { rights: { uri: INC } },
      }),
    ).record;
    const bobId = await folks.member(org, "BobOneSite");
    await grant(service, folks.root, org, {
      userId: bobId,
      role: "site_manager",
      siteId: siteFor(org),
    });
    return { fonds, series, x, bob: actorOf(bobId) };
  }

  it("serializes an edit that lets a hidden value down with a publication of the record below (the final review's race)", async () => {
    await ready();
    const org = await organization();
    const { series, x, bob } = await stoppedTree(org);
    const before = await deadlocks();
    const t1 = pausingWriter();
    try {
      const editing = createService(t1.db, { now: () => NOW }).updateRecord(
        ctx(org, bob),
        series.id,
        { ...series, templateKey: "pub-unit" },
        { expectedVersion: 1 },
      );
      const first = await Promise.race([t1.reached.then(() => undefined), editing]);
      if (first !== undefined) throw new Error(`the edit ended early: ${JSON.stringify(first)}`);
      // T2: Bob publishes the file on another pool while the edit is paused after its write.
      const publishing = service2.publish(ctx(org, bob), x.id, { expectedVersion: 1 });
      const early = await Promise.race([
        publishing.then(() => "settled"),
        new Promise((r) => setTimeout(r, 1500)).then(() => "waiting"),
      ]);
      // It waits for the edit (the edit holds the file FOR SHARE).
      expect(early).toBe("waiting");
      t1.resume();
      ok(await editing);
      // Then it sees the fonds's value, which Bob can't see: refused.
      expect(codes(await publishing)).toEqual(["inherits_from_hidden"]);
    } finally {
      t1.resume();
      await t1.db.close();
    }
    expect(await stateOf(org, x.id)).toBe("draft");
    expect((await publicText(org, x.id)).text).not.toContain("FONDS-SECRET");
    expect(await deadlocks()).toBe(before);
  });

  it("keeps edits and publications of a record and its parents apart without deadlocks", async () => {
    await ready();
    const org = await organization();
    // Alice and Bob manage the whole site (no scoped grants, so no
    // arrangement lock orders them): only the row locks do.
    let fonds = await unit(org, "Invented Fonds", undefined, "Invented fonds provenance.");
    let series = await unit(org, "Invented series", fonds.id);
    const before = await deadlocks();
    for (let round = 0; round < 6; round++) {
      const made = await create(org, {
        kind: "archival_unit",
        level: "file",
        parentId: series.id,
        title: "Invented file",
        templateKey: "pub-unit",
        fields: { rights: { uri: INC } },
      });
      const results = await Promise.all([
        service.updateRecord(
          ctx(org, BOB),
          series.id,
          { ...series, title: `Invented series ${String(round)}` },
          { expectedVersion: round + 1 },
        ),
        service2.publish(ctx(org), made.record.id, { expectedVersion: 1 }),
        service.updateRecord(
          ctx(org),
          fonds.id,
          { ...fonds, title: `Invented Fonds ${String(round)}` },
          { expectedVersion: round + 1 },
        ),
        service2.updateRecord(
          ctx(org, BOB),
          made.record.id,
          { ...made.record, title: "Invented file, renamed" },
          { expectedVersion: 1 },
        ),
      ]);
      const [s1, , f1] = results;
      // The series and fonds edits always go through; the file's publish
      // and edit race on its version, so one may meet a version conflict.
      series = ok(s1).record;
      fonds = ok(f1).record;
      for (const r of results.slice(1)) {
        if (!r.ok) expect(codes(r)).toEqual(["version_conflict"]);
      }
    }
    expect(await deadlocks()).toBe(before);
  }, 60_000);

  it("compares (field, source) pairs: a hidden fonds already giving one field can't start giving another", async () => {
    await ready();
    const org = await organization();
    ok(
      await insertTemplateVersion(s.owner, {
        key: "pub-unit-two",
        organizationId: org,
        label: "pub-unit-two",
        appliesTo: ["archival_unit"],
        fields: [
          field("rights", "rights"),
          field("provenance", "text", { inherited: true }),
          field("history", "text", { inherited: true }),
        ],
      }),
    );
    const make = async (draft: Record<string, unknown>) => (await create(org, draft)).record;
    const fonds = await make({
      kind: "archival_unit",
      level: "fonds",
      title: "Invented Fonds",
      templateKey: "pub-unit-two",
      fields: { rights: { uri: INC }, provenance: "FONDS-SECRET", history: "Invented history." },
    });
    const series = await make({
      kind: "archival_unit",
      level: "series",
      parentId: fonds.id,
      title: "Invented series",
      templateKey: "pub-unit-two",
      fields: { rights: { uri: INC }, provenance: "Invented series provenance." },
    });
    const x = await make({
      kind: "archival_unit",
      level: "file",
      parentId: series.id,
      title: "Invented file",
      templateKey: "pub-unit-two",
      fields: { rights: { uri: INC } },
    });
    // Published by Alice: history from the fonds, provenance from the series.
    ok(await service.publish(ctx(org), x.id, { expectedVersion: 1 }));
    const dave = await scopedBelow(org, "reviewer", "Dave", series.id);
    expect(codes(await dropProvenance(org, dave, series))).toEqual(["inherits_from_hidden"]);
    // A change that keeps every pair passes.
    ok(
      await service.updateRecord(
        ctx(org, dave),
        series.id,
        { ...series, title: "Invented series, renamed" },
        { expectedVersion: 1 },
      ),
    );
  });

  it("refuses a scoped reviewer publishing a unit that inherits public values from a unit above their scope", async () => {
    await ready();
    const org = await organization();
    const fonds = await unit(
      org,
      "Invented Hidden Fonds",
      undefined,
      "Invented hidden provenance.",
    );
    const series = await unit(org, "Invented series", fonds.id);
    const carol = await reviewerBelow(org, series.id);
    const refused = await service.publish(ctx(org, carol), series.id, { expectedVersion: 1 });
    expect(codes(refused)).toEqual(["inherits_from_hidden"]);
    expect(JSON.stringify(refused)).not.toContain(fonds.id);
    expect(JSON.stringify(refused)).not.toContain("Hidden");
    expect(await stateOf(org, series.id)).toBe("draft");
    expect(codes(await publicText(org, series.id))).toEqual(["not_available"]);
    // Someone who can see the fonds may publish it, with the inherited value.
    ok(await service.publish(ctx(org), series.id, { expectedVersion: 1 }));
    expect((await publicText(org, series.id)).text).toContain("Invented hidden provenance.");
  });

  it("lets the scoped reviewer publish when nothing public comes from above their scope", async () => {
    await ready();
    const org = await organization();
    const fonds = await unit(org, "Invented Plain Fonds");
    const series = await unit(org, "Invented series", fonds.id);
    const carol = await reviewerBelow(org, series.id);
    ok(await service.publish(ctx(org, carol), series.id, { expectedVersion: 1 }));
    expect(await stateOf(org, series.id)).toBe("published");
  });

  it("refuses an edit of a published record that makes it inherit from a record the editor can't see", async () => {
    await ready();
    const org = await organization();
    const first = await unit(org, "Invented First Fonds", undefined, "Invented first provenance.");
    const second = await unit(
      org,
      "Invented Second Fonds",
      undefined,
      "Invented second provenance.",
    );
    const seriesA = await unit(org, "Invented series A", first.id);
    const seriesB = await unit(org, "Invented series B", second.id);
    const file = (
      await create(org, {
        kind: "archival_unit",
        level: "file",
        parentId: seriesA.id,
        title: "Invented file",
        templateKey: "pub-unit",
        fields: { rights: { uri: INC } },
      })
    ).record;
    // Published by Alice, who sees everything: it shows the first fonds' provenance.
    ok(await service.publish(ctx(org), file.id, { expectedVersion: 1 }));
    const carol = await reviewerBelow(org, seriesA.id, seriesB.id);
    // An edit that keeps the same sources is fine for Carol.
    ok(
      await service.updateRecord(
        ctx(org, carol),
        file.id,
        { ...file, title: "Invented file, renamed" },
        { expectedVersion: 2 },
      ),
    );
    // Moving it under series B would put out the second fonds' value, which she can't see.
    const moved = await service.updateRecord(
      ctx(org, carol),
      file.id,
      { ...file, title: "Invented file, renamed", parentId: seriesB.id },
      { expectedVersion: 3 },
    );
    expect(codes(moved)).toEqual(["inherits_from_hidden"]);
    const out = await publicText(org, file.id);
    expect(out.text).toContain("Invented first provenance.");
    expect(out.text).not.toContain("second provenance");
    // Alice may move it.
    ok(
      await service.updateRecord(
        ctx(org),
        file.id,
        { ...file, title: "Invented file, renamed", parentId: seriesB.id },
        { expectedVersion: 3 },
      ),
    );
    expect((await publicText(org, file.id)).text).toContain("Invented second provenance.");
  });
});

describe("races", () => {
  it("a publish and an edit from the same version: one wins, the other is a version conflict", async () => {
    await ready();
    const org = await organization();
    for (let round = 0; round < 4; round++) {
      const { record } = await create(org, objectDraft());
      const [published, edited] = await Promise.all([
        service.publish(ctx(org), record.id, { expectedVersion: 1 }),
        service2.updateRecord(
          ctx(org, BOB),
          record.id,
          { ...record, fields: { note: "No rights now." } },
          { expectedVersion: 1 },
        ),
      ]);
      expect([published.ok, edited.ok].filter(Boolean)).toHaveLength(1);
      const loser = published.ok ? edited : published;
      expect(codes(loser)).toEqual(["version_conflict"]);
      const state = await stateOf(org, record.id);
      expect(state).toBe(published.ok ? "published" : "draft");
      // Whichever won, a published record passes the check.
      if (published.ok) expect((await publicText(org, record.id)).ok).toBe(true);
    }
  });

  it("an edit that waits for a publish is re-checked against the published state", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    const without = Object.fromEntries(
      Object.entries(record.fields).filter(([k]) => k !== "rights"),
    );
    const [a, b] = await Promise.all([
      service.updateRecord(
        ctx(org),
        record.id,
        { ...record, fields: without },
        { expectedVersion: 2 },
      ),
      service2.withdraw(ctx(org, BOB), record.id, { expectedVersion: 2 }),
    ]);
    // The edit never lands while the record is published: either the
    // withdrawal ran first (the edit conflicts), or the edit ran first while
    // published and the publish check refused it. The withdrawal always lands.
    expect(b.ok).toBe(true);
    expect(["version_conflict", "published_record_check"]).toContain(codes(a)[0]);
    expect(ok(await readVersions(s.owner, org, record.id)).versions.map((v) => v.action)).toEqual([
      "save",
      "publish",
      "withdraw",
    ]);
  });

  it("a template change making a field staff, racing a publish, is waited for and seen", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    // The template change holds the template's exclusive lock until it commits.
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const changing = s.owner.transaction(async (q) => {
      ok(
        await insertTemplateVersion(q, {
          key: "pub-object",
          organizationId: org,
          label: "pub-object",
          appliesTo: ["object"],
          fields: OBJECT_FIELDS.filter((f) => f.key !== "rights"),
        }),
      );
      await held;
    });
    await new Promise((r) => setTimeout(r, 200));
    const publishing = service.publish(ctx(org), record.id, { expectedVersion: 1 });
    await new Promise((r) => setTimeout(r, 300));
    release();
    await changing;
    const result = await publishing;
    // The publish waited for the new template, under which rights are staff.
    expect(result.ok).toBe(false);
    expect(await stateOf(org, record.id)).toBe("draft");
  });
});

describe("the database refuses every other change of state, for every writer", () => {
  it("core's moves and the database's are the same table", async () => {
    await ready();
    for (const action of WORKFLOW_ACTIONS) {
      for (const from of WORKFLOW_STATES) {
        for (const to of WORKFLOW_STATES) {
          const core = workflowTransition(from, to);
          const coreAllows = core.ok && core.value.action === action;
          const [row] = await s.owner.rows<{ allowed: boolean }>(
            sql`SELECT public.workflow_move_allowed(${action}, ${from}, ${to}) AS allowed`,
          );
          expect([action, from, to, row?.allowed]).toEqual([action, from, to, coreAllows]);
        }
      }
    }
  });

  async function directly(
    org: OrganizationId,
    id: RecordId,
    statements: (q: Queryable) => Promise<void>,
  ) {
    return refusal(s.writer.transaction(statements));
  }

  it("the writer can't change a state without its version, by a save, or along a move that doesn't exist", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    const where = sql`organization_id = ${org}::uuid AND id = ${record.id}::uuid`;
    const bump = (state: string) => sql`
      UPDATE public.records SET workflow_state = ${state}, version = version + 1 WHERE ${where}`;
    const version = (action: string) => sql`
      INSERT INTO public.record_versions (organization_id, record_id, version, record, actor, action)
      SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql', ${action}
      FROM public.records r WHERE ${where}`;

    // No version at all: refused at COMMIT.
    expect(
      await directly(org, record.id, async (q) => {
        await q.execute(bump("published"));
      }),
    ).toEqual({ code: IDENTITY, constraint: "records_have_version" });
    // A save can't change the state.
    expect(
      await directly(org, record.id, async (q) => {
        await q.execute(bump("published"));
        await q.execute(version("save"));
      }),
    ).toEqual({ code: IDENTITY, constraint: "record_versions_workflow_move" });
    // A workflow action along a move that doesn't exist.
    expect(
      await directly(org, record.id, async (q) => {
        await q.execute(bump("withdrawn"));
        await q.execute(version("publish"));
      }),
    ).toEqual({ code: IDENTITY, constraint: "record_versions_workflow_move" });
    // A publish that also changes the record.
    expect(
      await directly(org, record.id, async (q) => {
        await q.execute(sql`
          UPDATE public.records SET workflow_state = 'published', title = 'Changed',
            version = version + 1 WHERE ${where}`);
        await q.execute(version("publish"));
      }),
    ).toEqual({ code: IDENTITY, constraint: "record_versions_workflow_move" });
    // A new record can't start published.
    const id = newRecordId();
    expect(
      await refusal(
        s.writer.transaction(async (q) => {
          await q.execute(sql`
            INSERT INTO public.records (id, organization_id, kind, template_key, title, fields,
              created_at, updated_at, version, workflow_state)
            VALUES (${id}::uuid, ${org}::uuid, 'object', 'pub-object', 'Invented', '{}',
              date_trunc('milliseconds', now()), date_trunc('milliseconds', now()), 1, 'published')`);
          await q.execute(sql`
            INSERT INTO public.record_versions (organization_id, record_id, version, record, actor)
            SELECT organization_id, id, 1, public.record_snapshot(r), 'system:direct_sql'
            FROM public.records r WHERE organization_id = ${org}::uuid AND id = ${id}::uuid`);
        }),
      ),
    ).toEqual({ code: IDENTITY, constraint: "record_versions_workflow_move" });
    // An unknown state is refused by its CHECK.
    expect((await refusal(s.writer.transaction((q) => q.execute(bump("live"))))).code).toBe(
      "23514",
    );
    // A version can't name a state of its own: the database fills it in.
    expect(
      await directly(org, record.id, async (q) => {
        await q.execute(bump("draft"));
        await q.execute(sql`
          INSERT INTO public.record_versions (organization_id, record_id, version, record, actor,
                                              workflow_state)
          SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql',
                 'published'
          FROM public.records r WHERE ${where}`);
        const [row] = await q.rows<{ s: string }>(sql`
          SELECT workflow_state AS s FROM public.record_versions WHERE organization_id = ${org}::uuid
            AND record_id = ${record.id}::uuid ORDER BY version DESC LIMIT 1`);
        if (row?.s === "draft") throw Object.assign(new Error("filled"), { code: "filled" });
      }),
    ).toEqual({ code: "filled" });
    expect(await stateOf(org, record.id)).toBe("draft");
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(1);
  });

  it("the writer can't delete a published record, even with a tombstone", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    const where = sql`organization_id = ${org}::uuid AND id = ${record.id}::uuid`;
    expect(
      await refusal(
        s.writer.transaction(async (q) => {
          await q.execute(sql`
            INSERT INTO public.record_versions (organization_id, record_id, version, record, actor,
                                                action)
            SELECT organization_id, id, version + 1, public.record_snapshot(r),
                   'system:direct_sql', 'delete'
            FROM public.records r WHERE ${where}`);
          await q.execute(sql`DELETE FROM public.records WHERE ${where}`);
        }),
      ),
    ).toEqual({ code: IDENTITY, constraint: "record_versions_delete_published" });
    expect(await stateOf(org, record.id)).toBe("published");
  });

  it("the rules hold in replica mode too (every trigger ALWAYS)", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    const where = sql`organization_id = ${org}::uuid AND id = ${record.id}::uuid`;
    const superuser = openDatabase(s.testDb.url, { max: 1 });
    try {
      const found = await refusal(
        superuser.transaction(async (q) => {
          await q.rows(sql`SELECT set_config('session_replication_role', 'replica', true)`);
          await q.execute(sql`
            UPDATE public.records SET workflow_state = 'published', version = version + 1
            WHERE ${where}`);
          await q.execute(sql`
            INSERT INTO public.record_versions (organization_id, record_id, version, record, actor)
            SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql'
            FROM public.records r WHERE ${where}`);
        }),
      );
      expect(found).toEqual({ code: IDENTITY, constraint: "record_versions_workflow_move" });
      const notAlways = await superuser.rows(sql`
        SELECT tg.tgname FROM pg_catalog.pg_trigger tg
        JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND NOT tg.tgisinternal AND tg.tgenabled <> 'A'`);
      expect(notAlways).toEqual([]);
    } finally {
      await superuser.close();
    }
    expect(await stateOf(org, record.id)).toBe("draft");
  });

  it("the writer role still holds exactly WRITER_PRIVILEGES: its check finds nothing", async () => {
    await ready();
    expect(await checkWriterConnection(s.writer)).toEqual([]);
    expect(await service.checkConnection()).toEqual([]);
    // Nothing new was granted for workflow states: records and record_versions as before.
    expect(WRITER_PRIVILEGES.records).toEqual(["INSERT", "UPDATE", "DELETE"]);
    expect(WRITER_PRIVILEGES.record_versions).toEqual(["INSERT"]);
  });
});

describe("stored Dublin Core mappings (T-050b, D-096)", () => {
  const rootCtx = (org: OrganizationId) => ({
    ...ctx(org),
    actor: actorOf(folks?.root ?? ("" as UserId)),
  });

  async function storedPublic(org: OrganizationId, id: RecordId, site = siteOf.get(org)) {
    return readPublicRecord(s.reader, org, site ?? ("" as SiteId), id, { baseUrl: BASE });
  }

  async function readerMapping(org: OrganizationId, site: SiteId, id: RecordId) {
    const [row] = await s.reader.rows<{ m: unknown }>(sql`
      SELECT public.public_dublin_core_mapping(${org}::uuid, ${site}::uuid, ${id}::uuid) AS m`);
    return row?.m ?? null;
  }

  it("is saved by a system manager, read back, and used for public output when none is passed", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    // No stored mapping: the record isn't shown (and nothing private goes out).
    const before = await storedPublic(org, record.id);
    expect(before.ok).toBe(false);
    expect(JSON.stringify(before)).not.toContain("Kept in the back room.");
    expect(ok(await service.readDublinCoreMapping(ctx(org), "pub-object"))).toEqual({
      key: "pub-object",
      version: 0,
      mapping: null,
    });

    // Definitions are system managers' (D-072): a site manager is refused.
    expect(
      codes(
        await service.saveDublinCoreMapping(ctx(org), "pub-object", mapping(org), {
          expectedVersion: 0,
          confirmPublished: true,
        }),
      ),
    ).toEqual(["not_permitted"]);

    // The record is published, so the first mapping shows values at once (D-076).
    const asked = await service.saveDublinCoreMapping(rootCtx(org), "pub-object", mapping(org), {
      expectedVersion: 0,
    });
    expect(codes(asked)).toContain("publishes_records");
    expect(codes(asked)).toContain("published_record_affected");
    const saved = ok(
      await service.saveDublinCoreMapping(rootCtx(org), "pub-object", mapping(org), {
        expectedVersion: 0,
        confirmPublished: true,
      }),
    );
    expect(saved.version).toBe(1);
    expect(saved.publishedRecords).toEqual([record.id]);
    expect(ok(await service.readDublinCoreMapping(ctx(org), "pub-object")).version).toBe(1);

    const out = ok(await storedPublic(org, record.id));
    expect(JSON.stringify(out.dublinCore)).toContain("Tin and glass.");
    expect(JSON.stringify(out)).not.toContain("Kept in the back room.");
    // The same output as with the mapping passed in.
    expect(out.jsonLdText).toBe(
      ok(
        await readPublicRecord(s.reader, org, siteFor(org), record.id, {
          baseUrl: BASE,
          mappings: [mapping(org)],
        }),
      ).jsonLdText,
    );

    // Saving the same mapping again needs no confirmation.
    expect(
      ok(
        await service.saveDublinCoreMapping(rootCtx(org), "pub-object", mapping(org), {
          expectedVersion: 1,
        }),
      ).version,
    ).toBe(2);
  });

  it("refuses a staff field, another organization, another template, a stale version and an unknown template", async () => {
    await ready();
    const org = await organization();
    const other = await organization();
    const withSecret = {
      ...mapping(org),
      entries: [...mapping(org).entries, { field: "secret", term: "abstract" }],
    };
    const save = (m: unknown, expectedVersion: number, key = "pub-object") =>
      service.saveDublinCoreMapping(rootCtx(org), key, m, { expectedVersion });
    expect((await save(withSecret, 0)).ok).toBe(false);
    // Without the rights, published objects would drop off the public sites.
    const noRights = { ...mapping(org), entries: mapping(org).entries.slice(1) };
    expect(codes(await save(noRights, 0))).toEqual(["rights_not_mapped"]);
    expect(codes(await save(mapping(other), 0))).toEqual(["wrong_organization"]);
    expect(codes(await save({ ...mapping(org), template: "pub-unit" }, 0))).toEqual(["wrong_key"]);
    expect(
      codes(await save({ ...mapping(org), template: "no-such-template" }, 0, "no-such-template")),
    ).toEqual(["unknown_template"]);
    expect(codes(await save(mapping(org), 0, "../x"))).toEqual(["unknown_template"]);
    ok(await save(mapping(org), 0));
    expect(codes(await save(mapping(org), 0))).toEqual(["version_conflict"]);
    expect(codes(await save(mapping(org), 5))).toEqual(["version_conflict"]);
    // Even by direct SQL, a change is the next version.
    expect(
      await refusal(
        s.writer.execute(sql`UPDATE public.dublin_core_mappings SET mapping = mapping
          WHERE organization_id = ${org}::uuid`),
      ),
    ).toEqual({ code: "23000", constraint: "dublin_core_mappings_next_version" });
    // Another organization's template of the same key is untouched.
    expect(ok(await service.readDublinCoreMapping(ctx(other), "pub-object")).version).toBe(0);
  });

  it("a template change that makes a mapped field staff only stops public output, failing closed", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(
      await service.saveDublinCoreMapping(rootCtx(org), "pub-object", mapping(org), {
        expectedVersion: 0,
      }),
    );
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    expect((await storedPublic(org, record.id)).ok).toBe(true);
    ok(
      await insertTemplateVersion(s.owner, {
        key: "pub-object",
        organizationId: org,
        label: "pub-object",
        appliesTo: ["object"],
        fields: OBJECT_FIELDS.map((f) => (f.key === "note" ? { ...f, visibility: "staff" } : f)),
      }),
    );
    const out = await storedPublic(org, record.id);
    expect(out.ok).toBe(false);
    expect(JSON.stringify(out)).not.toContain("Tin and glass.");
  });

  it("the public reader gets a mapping only for a record public on the site asked about", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(
      await service.saveDublinCoreMapping(rootCtx(org), "pub-object", mapping(org), {
        expectedVersion: 0,
      }),
    );
    const site = siteFor(org);
    expect(await readerMapping(org, site, record.id)).toBeNull();
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    expect(await readerMapping(org, site, record.id)).toMatchObject({ template: "pub-object" });
    const otherOrg = await organization();
    expect(await readerMapping(org, siteFor(otherOrg), record.id)).toBeNull();
    expect(await readerMapping(otherOrg, site, record.id)).toBeNull();
    // Still no table at all for the reader.
    const denied = await s.reader
      .rows(sql`SELECT mapping FROM public.dublin_core_mappings`)
      .catch((error: unknown) => (error as { code?: string }).code);
    expect(denied).toBe("42501");
    expect(await checkPublicReaderConnection(s.reader)).toEqual([]);
  });
});

describe("the approval step (T-035a, D-137)", () => {
  const rootCtx = (org: OrganizationId) => {
    const root = folks?.root;
    if (root === undefined) throw new Error("No people yet.");
    return ctx(org, actorOf(root));
  };

  it("is off by default, turned on and off by system managers only, each change in the log", async () => {
    await ready();
    const org = await organization();
    expect(ok(await service.readApprovalStep(ctx(org))).required).toBe(false);
    expect(codes(await service.changeApprovalStep(ctx(org), true))).toEqual(["not_permitted"]);
    expect(codes(await service.changeApprovalStep(rootCtx(org), "yes"))).toEqual(["invalid_value"]);
    const on = ok(await service.changeApprovalStep(rootCtx(org), true));
    expect(on.required).toBe(true);
    expect(on.changedBy).toBe(folks?.root);
    // Asking again for what is already so changes and logs nothing.
    ok(await service.changeApprovalStep(rootCtx(org), true));
    ok(await service.changeApprovalStep(rootCtx(org), false));
    const log = await s.owner.rows<{ enabled: boolean; changed_by: string }>(sql`
      SELECT enabled, changed_by::text AS changed_by FROM public.approval_step_events
      WHERE organization_id = ${org}::uuid ORDER BY changed_at`);
    expect(log).toEqual([
      { enabled: true, changed_by: folks?.root },
      { enabled: false, changed_by: folks?.root },
    ]);
    expect(
      await refusal(s.owner.execute(sql`DELETE FROM public.approval_step_events`)),
    ).toMatchObject({ code: "23000" });
  });

  it("while on, publishes only a record ready for review; off, as before", async () => {
    await ready();
    const org = await organization();
    ok(await service.changeApprovalStep(rootCtx(org), true));
    const { record } = await create(org, objectDraft());
    expect(codes(await service.publish(ctx(org), record.id, { expectedVersion: 1 }))).toEqual([
      "review_required",
    ]);
    expect(await stateOf(org, record.id)).toBe("draft");
    ok(await service.submitForReview(ctx(org), record.id, { expectedVersion: 1 }));
    ok(await service.publish(ctx(org, BOB), record.id, { expectedVersion: 2 }));
    ok(await service.withdraw(ctx(org), record.id, { expectedVersion: 3 }));
    // A withdrawn record goes through review again.
    expect(codes(await service.publish(ctx(org), record.id, { expectedVersion: 4 }))).toEqual([
      "review_required",
    ]);
    ok(await service.changeApprovalStep(rootCtx(org), false));
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 4 }));
    expect(await stateOf(org, record.id)).toBe("published");
  });

  it("is held by the database too, whoever changes the row", async () => {
    await ready();
    const org = await organization();
    ok(await service.changeApprovalStep(rootCtx(org), true));
    const { record } = await create(org, objectDraft());
    expect(
      await refusal(
        s.owner.execute(sql`
          UPDATE public.records SET workflow_state = 'published', version = version + 1
          WHERE organization_id = ${org}::uuid AND id = ${record.id}::uuid`),
      ),
    ).toMatchObject({ constraint: "records_approval_step" });
    // A change of the setting must say who made it.
    expect(
      await refusal(
        s.owner.execute(sql`
          UPDATE public.organizations SET approval_required = false WHERE id = ${org}::uuid`),
      ),
    ).toMatchObject({ constraint: "organizations_approval_changed_by" });
  });

  it("makes turning the step on wait for a publish in flight", async () => {
    await ready();
    const org = await organization();
    const root = folks?.root;
    if (root === undefined) throw new Error("No people yet.");
    const { record } = await create(org, objectDraft());
    await s.writer.transaction(async (tx) => {
      // The publish has read "off" and changed the row, but not committed.
      const moved = await changeWorkflowState(tx, org, record.id, "publish", {
        expectedVersion: 1,
        actor: ALICE,
      });
      expect(moved.ok).toBe(true);
      // Without the lock this would commit first, and the draft would be
      // published after the step went on.
      const early = await refusal(
        s.writer2.transaction(async (other) => {
          await other.execute(sql`SET LOCAL lock_timeout = '300ms'`);
          await writeApprovalStep(other, org, true, root);
        }),
      );
      expect(early).toMatchObject({ code: "55P03" });
    });
    // Once the publish has committed, the step turns on as usual.
    ok(await service.changeApprovalStep(rootCtx(org), true));
    expect(await stateOf(org, record.id)).toBe("published");
  });
});

describe("pending changes while the approval step is on (T-035b1, D-140)", () => {
  const rootActor = () => {
    const root = folks?.root;
    if (root === undefined) throw new Error("No people yet.");
    return actorOf(root);
  };
  const note = (record: CatalogRecord, text: string) => ({
    ...record,
    fields: { ...record.fields, note: text },
  });

  async function publishedRecord() {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 1 }));
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    return { org, record };
  }

  it("holds a published record's edits, identifiers and restores; drafts are edited as before", async () => {
    const { org, record } = await publishedRecord();
    expect(
      codes(
        await service.updateRecord(ctx(org), record.id, note(record, "Changed."), {
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["review_required"]);
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(2);
    // A save that changes nothing isn't held: it answers as with the step off (S-086b1).
    const same = ok(
      await service.updateRecord(ctx(org), record.id, record, { expectedVersion: 2 }),
    );
    expect([same.changed, same.version]).toEqual([false, 2]);
    // Nor one that sends the numbers it has already (S-1672): nothing waits for review.
    const held = { current: [], former: [] };
    const again = await service.updateRecord(ctx(org), record.id, record, {
      expectedVersion: 2,
      identifiers: held,
    });
    expect(ok(again).changed).toBe(false);
    const read = await service.updateRecordWith(ctx(org), record.id, (r) => ({ draft: r }), {
      identifiers: held,
    });
    expect(ok(read).changed).toBe(false);
    const numbered = await service.saveIdentifiers(ctx(org), record.id, held, {
      expectedVersion: 2,
    });
    expect(ok(numbered).changed).toBe(false);
    const empty = await service.proposeRecordChange(ctx(org), record.id, record, {
      expectedVersion: 2,
      identifiers: held,
    });
    expect(codes(empty)).toEqual(["no_change"]);
    // A restore of an older version, different from now: held too.
    const { record: other } = await create(org, objectDraft());
    ok(
      await service.updateRecord(ctx(org), other.id, note(other, "Second."), {
        expectedVersion: 1,
      }),
    );
    ok(await service.changeApprovalStep(ctx(org, rootActor()), false));
    ok(await service.publish(ctx(org), other.id, { expectedVersion: 2 }));
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    expect(
      codes(
        await service.restoreVersion(ctx(org), other.id, 1, {
          expectedVersion: 3,
          confirmMadePublic: ["note"],
        }),
      ),
    ).toEqual(["review_required"]);
    expect(ok(await readVersions(s.owner, org, other.id)).versions).toHaveLength(3);
    const { record: draft } = await create(org, objectDraft());
    ok(
      await service.updateRecord(ctx(org), draft.id, note(draft, "A draft edit."), {
        expectedVersion: 1,
      }),
    );
  });

  it("is proposed, then approved by someone who may publish, through every check a save makes", async () => {
    const { org, record } = await publishedRecord();
    const proposed = ok(
      await service.proposeRecordChange(
        ctx(org),
        record.id,
        note(record, "Tin, glass and a wire handle."),
        {
          expectedVersion: 2,
          reason: "The handle was found.",
        },
      ),
    );
    expect(proposed).toMatchObject({
      state: "pending",
      baseVersion: 2,
      reason: "The handle was found.",
    });
    // Nothing public changed yet.
    expect((await publicText(org, record.id)).text).not.toContain("wire handle");
    expect(ok(await service.listPendingChanges(ctx(org, BOB))).changes.map((c) => c.id)).toEqual([
      proposed.id,
    ]);
    // One change of a record waits at a time.
    expect(
      codes(
        await service.proposeRecordChange(ctx(org, BOB), record.id, note(record, "Other."), {
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["already_pending"]);

    const approved = ok(await service.approveRecordChange(ctx(org, BOB), proposed.id));
    expect(approved.change).toMatchObject({ state: "approved", appliedVersion: 3 });
    expect(approved.saved.version).toBe(3);
    expect((await publicText(org, record.id)).text).toContain("wire handle");
    const history = ok(await readVersions(s.owner, org, record.id)).versions;
    expect(history.at(-1)).toMatchObject({
      version: 3,
      actor: BOB,
      reason: "The handle was found.",
    });
    expect(await stateOf(org, record.id)).toBe("published");
    expect(codes(await service.approveRecordChange(ctx(org, BOB), proposed.id))).toEqual([
      "not_pending",
    ]);
  });

  it("is rejected or withdrawn, and changes nothing", async () => {
    const { org, record } = await publishedRecord();
    const one = ok(
      await service.proposeRecordChange(ctx(org), record.id, note(record, "No."), {
        expectedVersion: 2,
      }),
    );
    // Only the person who proposed it takes it back.
    expect(codes(await service.withdrawRecordChange(ctx(org, BOB), one.id))).toEqual([
      "not_permitted",
    ]);
    expect(ok(await service.withdrawRecordChange(ctx(org), one.id)).state).toBe("withdrawn");
    const two = ok(
      await service.proposeRecordChange(ctx(org), record.id, note(record, "Still no."), {
        expectedVersion: 2,
      }),
    );
    const rejected = ok(
      await service.rejectRecordChange(ctx(org, BOB), two.id, {
        reason: "Not what the label says.",
      }),
    );
    expect(rejected).toMatchObject({
      state: "rejected",
      decisionReason: "Not what the label says.",
    });
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(2);
    expect(ok(await service.listPendingChanges(ctx(org))).changes.length).toBe(0);
    expect(
      await refusal(s.owner.execute(sql`DELETE FROM public.pending_record_changes`)),
    ).toMatchObject({ code: "23000" });
    expect(
      await refusal(
        s.owner.execute(sql`UPDATE public.pending_record_changes SET state = 'approved'
          WHERE id = ${two.id}::uuid`),
      ),
    ).toMatchObject({ constraint: "pending_record_changes_guard" });
  });

  it("needs the publish permission to approve or reject, and the record unchanged since", async () => {
    const { org, record } = await publishedRecord();
    const cataloger = await folks?.member(org, "Carol");
    if (cataloger === undefined || folks === undefined) throw new Error("no people");
    await grant(service, folks.root, org, {
      userId: cataloger,
      role: "cataloger",
      siteId: siteFor(org),
    });
    const carol = actorOf(cataloger);
    const proposed = ok(
      await service.proposeRecordChange(ctx(org, carol), record.id, note(record, "Carol's note."), {
        expectedVersion: 2,
      }),
    );
    expect(codes(await service.approveRecordChange(ctx(org, carol), proposed.id))).toEqual([
      "not_permitted",
    ]);
    expect(codes(await service.rejectRecordChange(ctx(org, carol), proposed.id))).toEqual([
      "not_permitted",
    ]);
    // The record moves on (withdrawn and published again): the change can
    // never be applied at the version it was proposed from, so it closes
    // itself (S-086b2b) instead of waiting for someone to reject it.
    ok(await service.withdraw(ctx(org), record.id, { expectedVersion: 2 }));
    expect(ok(await service.readPendingChange(ctx(org), proposed.id))).toMatchObject({
      state: "closed",
      decisionReason: "record_changed",
      decidedBy: null,
      appliedVersion: null,
    });
    ok(await service.submitForReview(ctx(org), record.id, { expectedVersion: 3 }));
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 4 }));
    // Approving it still says why, as before changes closed themselves
    // (S-086b1's answer); it was decided, so it can't be rejected.
    expect(codes(await service.approveRecordChange(ctx(org, BOB), proposed.id))).toContain(
      "version_conflict",
    );
    expect(codes(await service.rejectRecordChange(ctx(org, BOB), proposed.id))).toEqual([
      "not_pending",
    ]);
    expect(ok(await service.readPendingChange(ctx(org), proposed.id)).state).toBe("closed");
    expect(ok(await service.listPendingChanges(ctx(org, BOB))).changes).toEqual([]);
    // And the record's one waiting place is free again.
    const again = ok(
      await service.proposeRecordChange(ctx(org, carol), record.id, note(record, "Carol again."), {
        expectedVersion: 5,
      }),
    );
    expect(again.state).toBe("pending");
  });

  // S-086b2b (T-035b1's review, item 3): a proposal never closed itself.
  it("closes a waiting change when its record is deleted, and tells the database's own closes from a person's decision", async () => {
    const { org, record } = await publishedRecord();
    const proposed = ok(
      await service.proposeRecordChange(ctx(org), record.id, note(record, "Soon gone."), {
        expectedVersion: 2,
      }),
    );
    // Deleting needs the record off the public site first: the withdrawal
    // closes the change, as a changed record.
    ok(await service.withdraw(ctx(org, BOB), record.id, { expectedVersion: 2 }));
    expect(ok(await service.readPendingChange(ctx(org, BOB), proposed.id)).state).toBe("closed");
    // By direct SQL too, for every writer: a waiting change whose record
    // goes is closed by the delete itself.
    const { record: second } = await create(org, objectDraft());
    await s.owner.execute(sql`
      INSERT INTO public.pending_record_changes (organization_id, id, record_id, base_version,
        request, proposed_by)
      SELECT ${org}::uuid, gen_random_uuid(), ${second.id}::uuid, 1,
        '{"draft": {}, "options": {}}'::jsonb, proposed_by
      FROM public.pending_record_changes WHERE id = ${proposed.id}::uuid`);
    ok(await service.deleteRecord(ctx(org, BOB), second.id, { expectedVersion: 1 }));
    const rows = await s.owner.rows<{ state: string; why: string | null; by: string | null }>(sql`
      SELECT state, decision_reason AS why, decided_by::text AS by
      FROM public.pending_record_changes WHERE record_id = ${second.id}::uuid`);
    expect(rows).toEqual([{ state: "closed", why: "record_deleted", by: null }]);
    // A closed change names one of the fixed reasons and nobody; a person's
    // decision still names the person.
    expect(
      await refusal(
        s.owner.execute(sql`
          INSERT INTO public.pending_record_changes (organization_id, id, record_id, base_version,
            request, proposed_by, state)
          SELECT organization_id, gen_random_uuid(), record_id, 1, request, proposed_by, 'closed'
          FROM public.pending_record_changes WHERE id = ${proposed.id}::uuid`),
      ),
    ).toMatchObject({ constraint: "pending_record_changes_guard" });
    const { record: third } = await create(org, objectDraft());
    await s.owner.execute(sql`
      INSERT INTO public.pending_record_changes (organization_id, id, record_id, base_version,
        request, proposed_by)
      SELECT ${org}::uuid, gen_random_uuid(), ${third.id}::uuid, 1,
        '{"draft": {}, "options": {}}'::jsonb, proposed_by
      FROM public.pending_record_changes WHERE id = ${proposed.id}::uuid`);
    for (const set of [
      sql`state = 'closed', decision_reason = 'because'`,
      sql`state = 'closed', decision_reason = 'record_changed', decided_by = proposed_by`,
      sql`state = 'rejected', decision_reason = 'record_changed'`,
    ]) {
      expect(
        await refusal(
          s.owner.execute(sql`UPDATE public.pending_record_changes SET ${set}
            WHERE record_id = ${third.id}::uuid`),
        ),
      ).toMatchObject({ constraint: "pending_record_changes_decided" });
    }
  });

  it("an approval's own write leaves its change for the approval to decide, and closes no other record's", async () => {
    const { org, record } = await publishedRecord();
    const { record: other } = await create(org, objectDraft());
    ok(await service.changeApprovalStep(ctx(org, rootActor()), false));
    ok(await service.publish(ctx(org), other.id, { expectedVersion: 1 }));
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    const mine = ok(
      await service.proposeRecordChange(ctx(org), record.id, note(record, "Mine."), {
        expectedVersion: 2,
      }),
    );
    const theirs = ok(
      await service.proposeRecordChange(ctx(org), other.id, note(other, "Theirs."), {
        expectedVersion: 2,
      }),
    );
    const approved = ok(await service.approveRecordChange(ctx(org, BOB), mine.id));
    expect(approved.change).toMatchObject({
      state: "approved",
      appliedVersion: 3,
      decidedBy: BOB.slice(5),
    });
    expect(ok(await service.readPendingChange(ctx(org), theirs.id)).state).toBe("pending");
    // The name an approval gives its change lasts only for its transaction.
    const [left] = await s.writer.rows<{ applying: string | null }>(
      sql`SELECT current_setting('oculus.applying_change', true) AS applying`,
    );
    expect(left?.applying ?? "").toBe("");
    // Naming a change excuses nothing else: another change of the same
    // record, proposed from a version it no longer has, is still closed.
    ok(await service.approveRecordChange(ctx(org, BOB), theirs.id));
  });

  it("closes a waiting change whose proposer may no longer edit the record when someone next proposes", async () => {
    const { org, record } = await publishedRecord();
    const cataloger = await folks?.member(org, "Erin");
    if (cataloger === undefined || folks === undefined) throw new Error("no people");
    const granted = await grant(service, folks.root, org, {
      userId: cataloger,
      role: "cataloger",
      siteId: siteFor(org),
    });
    const erin = actorOf(cataloger);
    const stuck = ok(
      await service.proposeRecordChange(ctx(org, erin), record.id, note(record, "Erin's."), {
        expectedVersion: 2,
      }),
    );
    // While Erin may still edit it, her change keeps the record's one place.
    expect(
      codes(
        await service.proposeRecordChange(ctx(org), record.id, note(record, "Mine."), {
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["already_pending"]);
    // Her role goes: the change could never be approved (approval asks her
    // rights again), so the next proposal closes it and takes the place.
    ok(await service.revokeRole(ctx(org, actorOf(folks.root)), granted));
    const next = ok(
      await service.proposeRecordChange(ctx(org), record.id, note(record, "Mine."), {
        expectedVersion: 2,
      }),
    );
    expect(next.state).toBe("pending");
    expect(ok(await service.readPendingChange(ctx(org), stuck.id))).toMatchObject({
      state: "closed",
      decisionReason: "proposer_lost_access",
      decidedBy: null,
    });
  });

  // S-086b2b (item 1): a restore of a held record was refused with
  // `review_required` and had no proposal path.
  it("proposes a restore of a held record, and approving it runs the restore", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(
      await service.updateRecord(ctx(org), record.id, note(record, "Second thoughts."), {
        expectedVersion: 1,
      }),
    );
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 2 }));
    // Without the step there is nothing to propose.
    expect(
      codes(
        await service.proposeRecordRestore(ctx(org), record.id, 1, {
          expectedVersion: 3,
          confirmMadePublic: ["note"],
        }),
      ),
    ).toEqual(["no_review_step"]);
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    expect(
      codes(
        await service.restoreVersion(ctx(org), record.id, 1, {
          expectedVersion: 3,
          confirmMadePublic: ["note"],
        }),
      ),
    ).toEqual(["review_required"]);
    // What the restore itself would refuse, the proposal refuses: a
    // version that isn't there, and a record changed since.
    expect(
      (
        await service.proposeRecordRestore(ctx(org), record.id, 9, {
          expectedVersion: 3,
          confirmMadePublic: ["note"],
        })
      ).ok,
    ).toBe(false);
    expect(
      (await service.proposeRecordRestore(ctx(org), record.id, 1, { expectedVersion: 2 })).ok,
    ).toBe(false);
    const proposed = ok(
      await service.proposeRecordRestore(ctx(org), record.id, 1, {
        expectedVersion: 3,
        confirmMadePublic: ["note"],
        reason: "The first description was right.",
      }),
    );
    expect(proposed).toMatchObject({ state: "pending", baseVersion: 3 });
    expect(proposed.request.restore).toEqual({ version: 1 });
    // What the record would hold, for the reviewer to compare.
    expect(proposed.request.draft).toMatchObject({ id: record.id, fields: record.fields });
    // Nothing was restored by proposing it.
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(3);
    expect((await publicText(org, record.id)).text).toContain("Second thoughts");

    const approved = ok(await service.approveRecordChange(ctx(org, BOB), proposed.id));
    expect(approved.change).toMatchObject({ state: "approved", appliedVersion: 4 });
    expect(approved.saved).toMatchObject({ version: 4, changed: true });
    expect((await publicText(org, record.id)).text).not.toContain("Second thoughts");
    const history = ok(await readVersions(s.owner, org, record.id)).versions;
    expect(history.at(-1)).toMatchObject({
      version: 4,
      actor: BOB,
      // The change log says it was a restore, as for a restore made directly.
      reason: "restored version 1: The first description was right.",
    });
    const [now] = await s.owner.rows<{ fields: unknown }>(
      sql`SELECT fields FROM public.records WHERE id = ${record.id}::uuid`,
    );
    expect(now?.fields).toEqual(record.fields);
  });

  it("a restore proposal is only what its proposer could restore, and waits like any other change", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(
      await service.updateRecord(ctx(org), record.id, note(record, "Second."), {
        expectedVersion: 1,
      }),
    );
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 2 }));
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    // Someone with no role here is refused, as for the restore itself.
    const stranger = await folks?.member(org, "Frank");
    if (stranger === undefined) throw new Error("no people");
    const refusedStranger = await service.proposeRecordRestore(
      ctx(org, actorOf(stranger)),
      record.id,
      1,
      { expectedVersion: 3, confirmMadePublic: ["note"] },
    );
    expect(refusedStranger.ok).toBe(false);
    expect(
      codes(
        await service.restoreVersion(ctx(org, actorOf(stranger)), record.id, 1, {
          expectedVersion: 3,
          confirmMadePublic: ["note"],
        }),
      ),
    ).toEqual(codes(refusedStranger));
    const proposed = ok(
      await service.proposeRecordRestore(ctx(org), record.id, 1, {
        expectedVersion: 3,
        confirmMadePublic: ["note"],
      }),
    );
    expect(
      codes(
        await service.proposeRecordChange(ctx(org), record.id, note(record, "Third."), {
          expectedVersion: 3,
        }),
      ),
    ).toEqual(["already_pending"]);
    expect(ok(await service.withdrawRecordChange(ctx(org), proposed.id)).state).toBe("withdrawn");
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(3);
  });

  // The merge of S-086b2b with S-086a, S-086b1 and S-086b2a (MT1): a
  // proposed restore under the rules the others made for proposed edits.
  it("a proposed restore is capped, listed, asks its proposer's rights when approved and closes with them", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    ok(
      await service.updateRecord(ctx(org), record.id, note(record, "Second."), {
        expectedVersion: 1,
      }),
    );
    ok(await service.publish(ctx(org), record.id, { expectedVersion: 2 }));
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    const person = await folks?.member(org, "Gwen");
    if (person === undefined || folks === undefined) throw new Error("no people");
    // A reviewer: the restore makes an old note public, which needs the
    // publish permission of whoever proposes it.
    const granted = await grant(service, folks.root, org, {
      userId: person,
      role: "reviewer",
      siteId: siteFor(org),
    });
    const gwen = actorOf(person);
    const asked = { expectedVersion: 3, confirmMadePublic: ["note"] };
    // S-086b2a's cap counts a restore's stored request too.
    const capped = createService(s.writer, { now: () => NOW, proposalByteLimit: 200 });
    expect(codes(await capped.proposeRecordRestore(ctx(org, gwen), record.id, 1, asked))).toEqual([
      "proposal_too_large",
    ]);
    expect(ok(await service.listPendingChanges(ctx(org, BOB))).changes).toEqual([]);
    // And S-086b2a's paged list shows it.
    const proposed = ok(await service.proposeRecordRestore(ctx(org, gwen), record.id, 1, asked));
    const page = ok(await service.listPendingChanges(ctx(org, BOB)));
    expect(page.next).toBeNull();
    expect(page.changes.map((c) => [c.id, c.request.restore])).toEqual([
      [proposed.id, { version: 1 }],
    ]);
    // S-086a: her role goes, and her restore isn't made through an approver.
    ok(await service.revokeRole(ctx(org, actorOf(folks.root)), granted));
    expect(codes(await service.approveRecordChange(ctx(org, BOB), proposed.id))).toEqual([
      "proposer_not_permitted",
    ]);
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(3);
    expect((await publicText(org, record.id)).text).toContain("Second.");
    expect(ok(await service.readPendingChange(ctx(org), proposed.id)).state).toBe("pending");
    // The next proposal closes it, as a proposed edit's is closed, and takes its place.
    const next = ok(await service.proposeRecordRestore(ctx(org), record.id, 1, asked));
    expect(ok(await service.readPendingChange(ctx(org), proposed.id))).toMatchObject({
      state: "closed",
      decisionReason: "proposer_lost_access",
      decidedBy: null,
    });
    expect(codes(await service.approveRecordChange(ctx(org, BOB), proposed.id))).toEqual([
      "not_pending",
    ]);
    // S-086b1: the record moves on, the waiting restore closes, and
    // approving it says the record changed; the queue no longer shows it.
    ok(await service.withdraw(ctx(org), record.id, { expectedVersion: 3 }));
    expect(ok(await service.readPendingChange(ctx(org), next.id))).toMatchObject({
      state: "closed",
      decisionReason: "record_changed",
    });
    expect(codes(await service.approveRecordChange(ctx(org, BOB), next.id))).toEqual([
      "version_conflict",
    ]);
    expect(ok(await service.listPendingChanges(ctx(org, BOB))).changes).toEqual([]);
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(4);
  });

  it("isn't approved once its proposer may no longer edit the record (S-086a)", async () => {
    const { org, record } = await publishedRecord();
    const cataloger = await folks?.member(org, "Dana");
    if (cataloger === undefined || folks === undefined) throw new Error("no people");
    const assignment = await grant(service, folks.root, org, {
      userId: cataloger,
      role: "cataloger",
      siteId: siteFor(org),
    });
    const dana = actorOf(cataloger);
    const proposed = ok(
      await service.proposeRecordChange(ctx(org, dana), record.id, note(record, "Dana's note."), {
        expectedVersion: 2,
      }),
    );
    // Her role is taken away while the proposal waits.
    ok(await service.revokeRole(ctx(org, actorOf(folks.root)), assignment));
    expect(codes(await service.approveRecordChange(ctx(org, BOB), proposed.id))).toEqual([
      "proposer_not_permitted",
    ]);
    // Nothing changed: the record, its history, the proposal.
    expect((await publicText(org, record.id)).text).not.toContain("Dana's note.");
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(2);
    expect(ok(await service.readPendingChange(ctx(org, BOB), proposed.id)).state).toBe("pending");
    // It can still be rejected, which frees the record for another proposal.
    expect(ok(await service.rejectRecordChange(ctx(org, BOB), proposed.id)).state).toBe("rejected");
    // With the role back, a new proposal of hers is approved as before.
    await grant(service, folks.root, org, {
      userId: cataloger,
      role: "cataloger",
      siteId: siteFor(org),
    });
    const again = ok(
      await service.proposeRecordChange(ctx(org, dana), record.id, note(record, "Dana's note."), {
        expectedVersion: 2,
      }),
    );
    expect(ok(await service.approveRecordChange(ctx(org, BOB), again.id)).change.state).toBe(
      "approved",
    );
    expect((await publicText(org, record.id)).text).toContain("Dana's note.");
  });

  it("isn't approved for a proposer who kept a role but not the right to edit, or who lost the place a move leaves (S-086a)", async () => {
    const { org, record } = await publishedRecord();
    const cataloger = await folks?.member(org, "Erin");
    if (cataloger === undefined || folks === undefined) throw new Error("no people");
    const root = ctx(org, actorOf(folks.root));
    const other = await makeSite(service, folks.root, org);
    const here = await grant(service, folks.root, org, {
      userId: cataloger,
      role: "cataloger",
      siteId: siteFor(org),
    });
    await grant(service, folks.root, org, { userId: cataloger, role: "cataloger", siteId: other });
    const erin = actorOf(cataloger);
    // She proposes moving the record to the other site, where she also works.
    const move = ok(
      await service.proposeRecordChange(
        ctx(org, erin),
        record.id,
        { ...record, siteId: other },
        { expectedVersion: 2 },
      ),
    );
    // Her role on the site it leaves is taken away; she keeps the other,
    // and may still see the record here.
    ok(await service.revokeRole(root, here));
    await grant(service, folks.root, org, {
      userId: cataloger,
      role: "read_only",
      siteId: siteFor(org),
    });
    expect(codes(await service.approveRecordChange(root, move.id))).toEqual([
      "proposer_not_permitted",
    ]);
    // The update the approval tried was undone with it.
    expect(ok(await readVersions(s.owner, org, record.id)).versions).toHaveLength(2);
    expect(ok(await service.readRecord(root, record.id)).record.siteId).toBe(siteFor(org));
    expect(ok(await service.readPendingChange(root, move.id)).state).toBe("pending");
    ok(await service.rejectRecordChange(root, move.id));
    // A disabled proposer's change isn't approved either.
    await grant(service, folks.root, org, {
      userId: cataloger,
      role: "cataloger",
      siteId: siteFor(org),
    });
    const edit = ok(
      await service.proposeRecordChange(ctx(org, erin), record.id, note(record, "Erin's note."), {
        expectedVersion: 2,
      }),
    );
    await s.owner.execute(
      sql`UPDATE public.users SET disabled_at = clock_timestamp() WHERE id = ${cataloger}::uuid`,
    );
    expect(codes(await service.approveRecordChange(root, edit.id))).toEqual([
      "proposer_not_permitted",
    ]);
    expect((await publicText(org, record.id)).text).not.toContain("Erin's note.");
  });

  it("is only for published records while the step is on, and another organization's is unknown", async () => {
    await ready();
    const org = await organization();
    const { record } = await create(org, objectDraft());
    expect(
      codes(
        await service.proposeRecordChange(ctx(org), record.id, note(record, "x"), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["no_review_step"]);
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    expect(
      codes(
        await service.proposeRecordChange(ctx(org), record.id, note(record, "x"), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["not_published"]);
    const other = await publishedRecord();
    const theirs = ok(
      await service.proposeRecordChange(ctx(other.org), other.record.id, note(other.record, "y"), {
        expectedVersion: 2,
      }),
    );
    expect(codes(await service.readPendingChange(ctx(org), theirs.id))).toEqual(["unknown_change"]);
    expect(codes(await service.approveRecordChange(ctx(org), theirs.id))).toEqual([
      "unknown_change",
    ]);
  });

  // The Stage 2 review's findings (W13).
  const unitOf = async (
    org: OrganizationId,
    title: string,
    level: string,
    parentId?: RecordId,
    provenance?: string,
  ) =>
    (
      await create(org, {
        kind: "archival_unit",
        level,
        ...(parentId === undefined ? {} : { parentId }),
        title,
        templateKey: "pub-unit",
        fields: { rights: { uri: INC }, ...(provenance === undefined ? {} : { provenance }) },
      })
    ).record;

  it("holds an edit of an unpublished record that a published record below it shows values from", async () => {
    await ready();
    const org = await organization();
    const fonds = await unitOf(org, "Invented Fonds", "fonds", undefined, "Gift of one family.");
    const series = await unitOf(org, "Invented series", "series", fonds.id);
    ok(await service.publish(ctx(org), series.id, { expectedVersion: 1 }));
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    expect((await publicText(org, series.id)).text).toContain("Gift of one family.");
    // The fonds is a draft, but its provenance is public on the series.
    const edited = {
      ...fonds,
      fields: { ...fonds.fields, provenance: "Gift of another family." },
    };
    expect(
      codes(await service.updateRecord(ctx(org), fonds.id, edited, { expectedVersion: 1 })),
    ).toEqual(["review_required"]);
    expect((await publicText(org, series.id)).text).toContain("Gift of one family.");
    // It is proposed and approved like a published record's change.
    const proposed = ok(
      await service.proposeRecordChange(ctx(org), fonds.id, edited, { expectedVersion: 1 }),
    );
    expect((await publicText(org, series.id)).text).toContain("Gift of one family.");
    ok(await service.approveRecordChange(ctx(org, BOB), proposed.id));
    expect((await publicText(org, series.id)).text).toContain("Gift of another family.");
    // A draft with nothing published below it is edited as before.
    const alone = await unitOf(org, "Invented Other Fonds", "fonds");
    ok(
      await service.updateRecord(
        ctx(org),
        alone.id,
        { ...alone, title: "Invented Other Fonds, renamed" },
        { expectedVersion: 1 },
      ),
    );
  });

  it("approves a change of a published record's numbers only, as its next version (S-061)", async () => {
    const { org, record } = await publishedRecord();
    const proposed = ok(
      await service.proposeRecordChange(ctx(org), record.id, record, {
        expectedVersion: 2,
        identifiers: {
          current: [{ type: "object_number", value: "INV-35", primary: true }],
          former: [],
        },
      }),
    );
    const approved = ok(await service.approveRecordChange(ctx(org, BOB), proposed.id));
    // Since S-061 a change of numbers alone is the record's next version.
    expect(approved.change).toMatchObject({ state: "approved", appliedVersion: 3 });
    expect(approved.saved).toMatchObject({ version: 3, changed: true });
    // A draft that changes nothing isn't a proposal.
    expect(
      codes(await service.proposeRecordChange(ctx(org), record.id, record, { expectedVersion: 3 })),
    ).toEqual(["no_change"]);
  });

  it("takes only a proposal its proposer could have saved: no move under what they can't see, no stale or invalid draft", async () => {
    await ready();
    const org = await organization();
    if (folks === undefined) throw new Error("not ready");
    const first = await unitOf(org, "Invented First Fonds", "fonds", undefined, "First gift.");
    const second = await unitOf(org, "Invented Second Fonds", "fonds", undefined, "Second gift.");
    const seriesA = await unitOf(org, "Invented series A", "series", first.id);
    const seriesB = await unitOf(org, "Invented series B", "series", second.id);
    const file = await unitOf(org, "Invented file", "file", seriesA.id);
    ok(await service.publish(ctx(org), file.id, { expectedVersion: 1 }));
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    // Carol reviews only below the two series: she can't see either fonds.
    const person = await folks.member(org, "Carol");
    for (const scope of [seriesA.id, seriesB.id]) {
      await grant(service, folks.root, org, {
        userId: person,
        role: "reviewer",
        siteId: siteFor(org),
        scope,
      });
    }
    const carol = actorOf(person);
    // Moving the file under series B would put out the second fonds' value.
    // Approved by someone who sees everything, it would have gone through.
    expect(
      codes(
        await service.proposeRecordChange(
          ctx(org, carol),
          file.id,
          { ...file, parentId: seriesB.id },
          { expectedVersion: 2 },
        ),
      ),
    ).toEqual(["inherits_from_hidden"]);
    expect(
      codes(
        await service.proposeRecordChange(
          ctx(org, carol),
          file.id,
          { ...file, title: "Invented file, renamed" },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["version_conflict"]);
    expect(ok(await service.listPendingChanges(ctx(org))).changes.length).toBe(0);
    // What she could save, she may propose; nothing was written by the try.
    const fine = ok(
      await service.proposeRecordChange(
        ctx(org, carol),
        file.id,
        { ...file, title: "Invented file, renamed" },
        { expectedVersion: 2 },
      ),
    );
    expect(fine.state).toBe("pending");
    expect(ok(await readVersions(s.owner, org, file.id)).versions).toHaveLength(2);
    expect((await publicText(org, file.id)).text).not.toContain("renamed");
  });

  it("lets a deployment's own publish rule decide approvals, for people who may read proposals (S-086 item 9)", async () => {
    const { org, record } = await publishedRecord();
    if (folks === undefined) throw new Error("not ready");
    const cataloger = await folks.member(org, "Cathy");
    await grant(service, folks.root, org, {
      userId: cataloger,
      role: "cataloger",
      siteId: siteFor(org),
    });
    const reader = await folks.member(org, "Rita");
    await grant(service, folks.root, org, {
      userId: reader,
      role: "read_only",
      siteId: siteFor(org),
    });
    const cathy = actorOf(cataloger);
    const rita = actorOf(reader);
    // The deployment lets Cathy publish, and nobody else.
    const widened = createService(s.writer, {
      now: () => NOW,
      mayChangePublicOutput: (_tx, request) =>
        Promise.resolve(
          request.actor === cathy
            ? undefined
            : { ok: false as const, issues: [{ path: [], code: "not_permitted", message: "No." }] },
        ),
    });
    const proposed = ok(
      await service.proposeRecordChange(ctx(org), record.id, note(record, "Widened."), {
        expectedVersion: 2,
      }),
    );
    // Without the hook, the role decides: Cathy can't.
    expect(codes(await service.approveRecordChange(ctx(org, cathy), proposed.id))).toEqual([
      "not_permitted",
    ]);
    // Rita can't read proposals: it stays unknown to her, hook or not.
    expect(codes(await widened.rejectRecordChange(ctx(org, rita), proposed.id))).toEqual([
      "unknown_change",
    ]);
    // Bob holds the role, but this deployment's rule says no.
    expect(codes(await widened.approveRecordChange(ctx(org, BOB), proposed.id))).toEqual([
      "not_permitted",
    ]);
    const approved = ok(await widened.approveRecordChange(ctx(org, cathy), proposed.id));
    expect(approved.change).toMatchObject({ state: "approved", appliedVersion: 3 });
    expect((await publicText(org, record.id)).text).toContain("Widened.");
  });

  it("shows proposals only to people who may edit or publish the record", async () => {
    const { org, record } = await publishedRecord();
    if (folks === undefined) throw new Error("not ready");
    const proposed = ok(
      await service.proposeRecordChange(ctx(org), record.id, note(record, "Not yet public."), {
        expectedVersion: 2,
      }),
    );
    const person = await folks.member(org, "Dana");
    await grant(service, folks.root, org, {
      userId: person,
      role: "read_only",
      siteId: siteFor(org),
    });
    const dana = actorOf(person);
    // She may read the record, but not a draft of it waiting for review.
    expect(codes(await service.readPendingChange(ctx(org, dana), proposed.id))).toEqual([
      "unknown_change",
    ]);
    expect(ok(await service.listPendingChanges(ctx(org, dana))).changes).toEqual([]);
    // To her it is as unknown as a missing one, whatever she asks of it.
    for (const asked of [
      service.rejectRecordChange(ctx(org, dana), proposed.id),
      service.approveRecordChange(ctx(org, dana), proposed.id),
      service.withdrawRecordChange(ctx(org, dana), proposed.id),
    ]) {
      expect(codes(await asked)).toEqual(["unknown_change"]);
    }
    expect(ok(await service.readPendingChange(ctx(org, BOB), proposed.id)).state).toBe("pending");
  });

  it("pages the queue and finds the changes a person may see past many they may not (S-086 item 2)", async () => {
    await ready();
    const org = await organization();
    if (folks === undefined) throw new Error("not ready");
    const other = await makeSite(service, folks.root, org, "Invented other site");
    const person = await folks.member(org, "Esme");
    await grant(service, folks.root, org, { userId: person, role: "site_manager", siteId: other });
    const esme = actorOf(person);
    const made = async (siteId: SiteId, count: number) => {
      const ids: RecordId[] = [];
      for (let i = 0; i < count; i += 1) {
        const saved = ok(
          await service.createRecord(
            { organizationId: org, actor: rootActor(), siteId },
            objectDraft(),
          ),
        );
        ids.push(saved.record.id);
      }
      return ids;
    };
    // More of Alice's site's changes than one batch reads, all older than
    // the other site's: before S-086 Esme saw none of hers.
    const hidden = await made(siteFor(org), MAX_PENDING_LIST + 1);
    const shown = await made(other, PENDING_PAGE + 1);
    const waiting = async (ids: readonly RecordId[], from: number) => {
      await s.owner.execute(sql`
        INSERT INTO public.pending_record_changes (organization_id, id, record_id, base_version,
          request, proposed_by, proposed_at)
        SELECT ${org}::uuid, gen_random_uuid(), r.id, 1, '{"draft": {}, "options": {}}'::jsonb,
          ${folks?.root ?? ""}::uuid,
          timestamptz '2026-01-01' + make_interval(secs => ${from}::integer + r.n::integer)
        FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS r(id, n)`);
    };
    await waiting(hidden, 0);
    await waiting(shown, 10_000);
    const first = ok(await service.listPendingChanges(ctx(org, esme)));
    expect(first.changes.map((c) => c.recordId)).toEqual(shown.slice(0, PENDING_PAGE));
    expect(first.next).toBe(first.changes.at(-1)?.id);
    const second = ok(
      await service.listPendingChanges(ctx(org, esme), { after: String(first.next) }),
    );
    expect(second.changes.map((c) => c.recordId)).toEqual(shown.slice(PENDING_PAGE));
    expect(second.next).toBeNull();
    // Alice sees her site's, a page at a time, and none of the other site's.
    const alices: string[] = [];
    let after: string | undefined;
    for (;;) {
      const page = ok(
        await service.listPendingChanges(ctx(org), after === undefined ? {} : { after }),
      );
      alices.push(...page.changes.map((c) => c.recordId));
      if (page.next === null) break;
      after = page.next;
    }
    expect(alices).toEqual(hidden);
    expect(codes(await service.listPendingChanges(ctx(org), { after: "not an id" }))).toEqual([
      "invalid_after",
    ]);
    // A cursor from another organization gives nothing.
    const elsewhere = await organization();
    expect(
      ok(await service.listPendingChanges(ctx(elsewhere), { after: String(first.next) })).changes,
    ).toEqual([]);
  }, 120_000);

  it("answers a proposal over the stored cap plainly (S-086 item 6)", async () => {
    const { org, record } = await publishedRecord();
    // The cap lowered for the test: a real one needs a draft over 4 MiB.
    const capped = createService(s.writer, { now: () => NOW, proposalByteLimit: 2_500 });
    const sized = (text: string) => ({ ...record, fields: { ...record.fields, note: text } });
    const asked = await capped.proposeRecordChange(ctx(org), record.id, sized("漢".repeat(1000)), {
      expectedVersion: 2,
    });
    expect(codes(asked)).toEqual(["proposal_too_large"]);
    expect(asked.ok ? "" : asked.issues[0]?.message).toContain("2500 bytes");
    expect(ok(await service.listPendingChanges(ctx(org))).changes).toEqual([]);
    // Under it, proposed as before.
    ok(
      await capped.proposeRecordChange(ctx(org), record.id, sized("x".repeat(1000)), {
        expectedVersion: 2,
      }),
    );
    expect(() => createService(s.writer, { proposalByteLimit: 4_194_305 })).toThrow(RangeError);
    // Measured as 0121's CHECK measures it: `jsonb` as text, with its spaces.
    const draft = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${String(i)}`, i]));
    const compact = Buffer.byteLength(JSON.stringify({ draft, options: {} }));
    const stored = (
      await s.owner.rows<{ size: number }>(
        sql`SELECT octet_length(${JSON.stringify({ draft, options: {} })}::jsonb::text) AS size`,
      )
    )[0]?.size;
    expect(stored).toBeGreaterThan(compact);
    expect(await pendingRequestTooLarge(s.owner, draft, {}, compact)).toBe(true);
    expect(await pendingRequestTooLarge(s.owner, draft, {}, stored ?? 0)).toBe(false);
    expect(await pendingRequestTooLarge(s.owner, draft, {}, compact - 1)).toBe(true);
  });

  it("holds an unpublished record with a published record further below, and checks no further (S-086 item 7)", async () => {
    await ready();
    const org = await organization();
    const fonds = await unitOf(org, "Invented Fonds", "fonds");
    const series = await unitOf(org, "Invented series", "series", fonds.id);
    const file = await unitOf(org, "Invented file", "file", series.id);
    await unitOf(org, "Invented other series", "series", fonds.id);
    expect(await s.owner.transaction((q) => hasPublishedDependent(q, org, fonds.id))).toBe(false);
    ok(await service.publish(ctx(org), file.id, { expectedVersion: 1 }));
    for (const id of [fonds.id, series.id]) {
      expect(await s.owner.transaction((q) => hasPublishedDependent(q, org, id))).toBe(true);
    }
    expect(await s.owner.transaction((q) => hasPublishedDependent(q, org, file.id))).toBe(false);
    ok(await service.changeApprovalStep(ctx(org, rootActor()), true));
    expect(
      codes(
        await service.updateRecord(
          ctx(org),
          fonds.id,
          { ...fonds, title: "Invented Fonds, renamed" },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["review_required"]);
  });
});
