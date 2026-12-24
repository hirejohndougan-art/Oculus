// Unfinished wizards through the service (T-179, D-385), over a fresh
// database: a draft is its owner's alone, on one site; nobody else (another
// cataloger, a manager, a system manager) lists, reads, changes or deletes
// it; only people who may make records keep one; saves are versioned.
// Every person, site and answer here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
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
    const role = `oculus_t179_writer_${newRecordId().slice(0, 8)}`;
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, role));
    const u = new URL(testDb.url);
    u.username = role;
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 6 }), roles: [role] };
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

const at = (organizationId: OrganizationId, userId: UserId, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(userId),
  ...(siteId === undefined ? {} : { siteId }),
});

let count = 0;

async function world() {
  await ready();
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Wizard Society ${tag}` }));
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented wizard one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented wizard two ${tag}`);
  const cataloger = await folks.member(org, `wcat-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: s1 });
  const other = await folks.member(org, `wcat2-${tag}`);
  await grant(service, root, org, { userId: other, role: "cataloger", siteId: s1 });
  const manager = await folks.member(org, `wman-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: s1 });
  const reader = await folks.member(org, `wread-${tag}`);
  await grant(service, root, org, { userId: reader, role: "read_only", siteId: s1 });
  return { org, root, s1, s2, cataloger, other, manager, reader };
}

const body = (extra: Record<string, unknown> = {}) => ({
  wizard: "add-person",
  label: "Invented Mary Smith",
  contents: {
    step: "dates",
    answers: { title: "Smith, Mary", fields: { address: "1 Invented Lane" } },
    notSure: ["occupation"],
  },
  expectedVersion: 0,
  ...extra,
});

describe("unfinished wizards (T-179)", () => {
  it("keeps a draft for its owner, versioned, and lists it without its answers", async () => {
    const w = await world();
    const me = at(w.org, w.cataloger, w.s1);
    const id = newRecordId();
    const made = ok(await service.saveWizardDraft(me, id, body()));
    expect(made.version).toBe(1);
    expect(made.contents.notSure).toEqual(["occupation"]);
    const list = ok(await service.listWizardDrafts(me));
    expect(list.map((d) => d.id)).toEqual([id]);
    expect(JSON.stringify(list)).not.toContain("Invented Lane");
    const again = ok(
      await service.saveWizardDraft(
        me,
        id,
        body({ expectedVersion: 1, contents: { step: "review", answers: {}, notSure: [] } }),
      ),
    );
    expect(again.version).toBe(2);
    expect(ok(await service.readWizardDraft(me, id)).contents.step).toBe("review");
    // An old version is a conflict, never a silent overwrite.
    expect(codes(await service.saveWizardDraft(me, id, body({ expectedVersion: 1 })))).toEqual([
      "version_conflict",
    ]);
    expect(codes(await service.deleteWizardDraft(me, id, 1))).toEqual(["version_conflict"]);
    ok(await service.deleteWizardDraft(me, id, 2));
    expect(codes(await service.readWizardDraft(me, id))).toEqual(["unknown_wizard_draft"]);
  });

  it("is nobody else's: not another cataloger's, a manager's or a system manager's", async () => {
    const w = await world();
    const id = newRecordId();
    ok(await service.saveWizardDraft(at(w.org, w.cataloger, w.s1), id, body()));
    for (const user of [w.other, w.manager, w.root]) {
      const them = at(w.org, user, w.s1);
      expect(ok(await service.listWizardDrafts(them))).toEqual([]);
      expect(codes(await service.readWizardDraft(them, id))).toEqual(["unknown_wizard_draft"]);
      expect(codes(await service.deleteWizardDraft(them, id, 1))).toEqual(["unknown_wizard_draft"]);
      // Taking over its ID as a new draft is refused, without saying whose it is.
      expect(codes(await service.saveWizardDraft(them, id, body()))).toEqual(["version_conflict"]);
      expect(codes(await service.saveWizardDraft(them, id, body({ expectedVersion: 1 })))).toEqual([
        "unknown_wizard_draft",
      ]);
    }
    // The owner's draft is untouched.
    const mine = ok(await service.readWizardDraft(at(w.org, w.cataloger, w.s1), id));
    expect(mine.version).toBe(1);
    expect(JSON.stringify(mine.contents)).toContain("Invented Lane");
  });

  it("is kept per site: another site doesn't show it", async () => {
    const w = await world();
    const id = newRecordId();
    ok(await service.saveWizardDraft(at(w.org, w.root, w.s1), id, body()));
    expect(ok(await service.listWizardDrafts(at(w.org, w.root, w.s2)))).toEqual([]);
    expect(codes(await service.readWizardDraft(at(w.org, w.root, w.s2), id))).toEqual([
      "unknown_wizard_draft",
    ]);
    // Someone working only on site one can't name site two.
    expect(codes(await service.listWizardDrafts(at(w.org, w.cataloger, w.s2)))).toEqual([
      "unknown_site",
    ]);
    expect(codes(await service.listWizardDrafts(at(w.org, w.cataloger)))).toEqual([
      "site_required",
    ]);
  });

  it("is kept for people who log donations but make no records (S-931b)", async () => {
    const w = await world();
    const donors = await folks.member(w.org, `wdonor-${String(count)}`);
    await grant(service, w.root, w.org, {
      userId: donors,
      role: "donor_relations",
      siteId: w.s1,
    });
    const me = at(w.org, donors, w.s1);
    const id = newRecordId();
    ok(await service.saveWizardDraft(me, id, body({ wizard: "add-donation" })));
    expect(ok(await service.listWizardDrafts(me)).map((d) => d.wizard)).toEqual(["add-donation"]);
    expect(ok(await service.listWizardDrafts(at(w.org, w.cataloger, w.s1)))).toEqual([]);
  });

  it("is saved only by people who may do what a wizard does", async () => {
    const w = await world();
    const r = at(w.org, w.reader, w.s1);
    // Listing and deleting one's own needs no more than working on the site.
    expect(ok(await service.listWizardDrafts(r))).toEqual([]);
    expect(codes(await service.saveWizardDraft(r, newRecordId(), body()))).toEqual([
      "not_permitted",
    ]);
  });

  it("checks what it keeps", async () => {
    const w = await world();
    const me = at(w.org, w.cataloger, w.s1);
    expect(codes(await service.saveWizardDraft(me, "not-an-id", body()))).toEqual(["invalid_id"]);
    expect(
      codes(await service.saveWizardDraft(me, newRecordId(), body({ wizard: "Bad" }))),
    ).toEqual(["invalid_wizard"]);
    expect(codes(await service.saveWizardDraft(me, newRecordId(), body({ label: "" })))).toEqual([
      "invalid_label",
    ]);
    expect(
      codes(await service.saveWizardDraft(me, newRecordId(), body({ contents: { step: "x" } }))),
    ).toContain("invalid_answers");
    expect(
      codes(await service.saveWizardDraft(me, newRecordId(), { ...body(), extra: 1 })),
    ).toEqual(["invalid_wizard_draft"]);
    const id = newRecordId();
    ok(await service.saveWizardDraft(me, id, body()));
    expect(
      codes(
        await service.saveWizardDraft(me, id, body({ wizard: "catalog-item", expectedVersion: 1 })),
      ),
    ).toEqual(["wrong_wizard"]);
  });
});
