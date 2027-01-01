// Conservation treatments through the service (T-170a, D-466), over a
// fresh database as the writer role: proposing, approving by people who
// may publish, completing, the cost behind the Finances permission (D-338),
// photographs that must be digital assets the person may see, versions as
// the change log, and the database's own guards. Every person, site and
// record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
  type Row,
  type Sql,
} from "@oculus/db";
import { insertPolicyVersion, insertTreatmentVersion } from "@oculus/db/on-demand";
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
    const role = `oculus_t170a_writer_${newRecordId().slice(0, 8)}`;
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

const field = (key: string, kind: string) => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
});

interface World {
  org: OrganizationId;
  s1: SiteId;
  s2: SiteId;
  manager: UserId;
  cataloger: UserId;
  reviewer: UserId;
  reader: UserId;
  other: UserId;
  vase: RecordId;
  person: RecordId;
  photo: RecordId;
  farPhoto: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  await ready();
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Museum ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-any",
      organizationId: org,
      label: "Any",
      appliesTo: ["object", "agent", "digital_asset"],
      fields: [field("note", "text")],
    }),
  );
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented site one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented site two ${tag}`);
  const member = async (name: string, role: string, siteId: SiteId) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId });
    return userId;
  };
  const make = async (siteId: SiteId, draft: Record<string, unknown>) =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId },
        { templateKey: "t-any", fields: {}, ...draft },
      ),
    ).record.id;
  const vase = await make(s1, { kind: "object", title: "Invented vase" });
  return {
    org,
    s1,
    s2,
    manager: await member("manager", "site_manager", s1),
    cataloger: await member("cataloger", "cataloger", s1),
    reviewer: await member("reviewer", "reviewer", s1),
    reader: await member("reader", "read_only", s1),
    other: await member("other", "site_manager", s2),
    vase,
    person: await make(s1, { kind: "agent", agentType: "person", title: "Invented Person" }),
    photo: await make(s1, {
      kind: "digital_asset",
      title: "Invented photograph of the vase",
      mediaType: "image/jpeg",
      represents: vase,
    }),
    farPhoto: await make(s2, {
      kind: "digital_asset",
      title: "Invented photograph elsewhere",
      mediaType: "image/jpeg",
    }),
  };
}

const at = (organizationId: OrganizationId, userId: UserId) => ({
  organizationId,
  actor: actorOf(userId),
});

const proposal = (w: World, extra: Record<string, unknown> = {}) => ({
  recordId: w.vase,
  status: "proposed",
  proposedOn: "2026-11-02",
  proposal: "A crack across the base; propose consolidation and a fill.",
  ...extra,
});

/** The service over `base`, counting the statements its transactions send. */
function counting(base: Database): { service: RecordService; count: () => number } {
  let n = 0;
  const counted: Database = {
    rows: (q) => base.rows(q),
    execute: (q) => base.execute(q),
    close: () => Promise.resolve(),
    transaction: (work) =>
      base.transaction((tx) =>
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
  return { service: createService(counted), count: () => n };
}

describe("conservation treatments (T-170a)", () => {
  it("is proposed, approved by someone who may publish, and completed; each save a version", async () => {
    const w = await world();
    const cat = at(w.org, w.cataloger);
    const made = ok(await service.saveTreatment(cat, null, proposal(w), { expectedVersion: 0 }));
    expect(made.version).toBe(1);
    expect(made.treatment.proposedBy).toBe(w.cataloger);
    const id = made.treatment.id;
    // A cataloger can't approve it.
    const approval = (by: UserId) => ({ by, on: "2026-11-05" });
    expect(
      codes(
        await service.saveTreatment(
          cat,
          id,
          proposal(w, { status: "approved", approval: approval(w.cataloger) }),
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["not_permitted"]);
    const rev = at(w.org, w.reviewer);
    // Nor anyone in someone else's name.
    expect(
      codes(
        await service.saveTreatment(
          rev,
          id,
          proposal(w, { status: "approved", approval: approval(w.cataloger) }),
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["not_allowed"]);
    const approved = ok(
      await service.saveTreatment(
        rev,
        id,
        proposal(w, { status: "approved", approval: approval(w.reviewer) }),
        { expectedVersion: 1 },
      ),
    );
    expect(approved.version).toBe(2);
    // A stale version is a conflict.
    expect(
      codes(await service.saveTreatment(cat, id, proposal(w), { expectedVersion: 1 })),
    ).toEqual(["version_conflict"]);
    const done = ok(
      await service.saveTreatment(
        cat,
        id,
        proposal(w, {
          status: "completed",
          approval: approval(w.reviewer),
          conservator: "Invented Objects Conservation",
          startedOn: "2026-11-10",
          completedOn: "2026-11-20",
          materials: "Invented resin",
          methods: "Consolidated, filled and inpainted.",
          beforePhotos: [w.photo],
          recommendations: "Keep away from direct sun.",
        }),
        { expectedVersion: 2 },
      ),
    );
    expect(done.treatment.status).toBe("completed");
    // Completed: it never changes.
    expect(
      codes(
        await service.saveTreatment(
          cat,
          id,
          proposal(w, {
            status: "completed",
            approval: approval(w.reviewer),
            completedOn: "2026-11-21",
          }),
          { expectedVersion: 3 },
        ),
      ),
    ).toEqual(["finished"]);
    const history = ok(await service.treatmentHistory(at(w.org, w.reader), id));
    expect(history.map((v) => [v.version, v.treatment.status, v.savedBy])).toEqual([
      [1, "proposed", w.cataloger],
      [2, "approved", w.reviewer],
      [3, "completed", w.cataloger],
    ]);
    expect(ok(await service.treatments(at(w.org, w.reader), w.vase)).map((v) => v.version)).toEqual(
      [3],
    );
  });

  it("takes an approval and a cost as the same whatever order their parts come in (S-1973)", async () => {
    const w = await world();
    const mgr = at(w.org, w.manager);
    const made = ok(
      await service.saveTreatment(
        mgr,
        null,
        proposal(w, { cost: { amount: "450", currency: "USD" } }),
        { expectedVersion: 0 },
      ),
    );
    const id = made.treatment.id;
    const by = w.reviewer;
    ok(
      await service.saveTreatment(
        at(w.org, by),
        id,
        proposal(w, { status: "approved", approval: { by, on: "2026-11-05", note: "Go on." } }),
        { expectedVersion: 1 },
      ),
    );
    const done = ok(
      await service.saveTreatment(
        at(w.org, w.cataloger),
        id,
        proposal(w, {
          status: "completed",
          completedOn: "2026-11-20",
          approval: { note: "Go on.", on: "2026-11-05", by },
          cost: { currency: "USD", amount: "450" },
        }),
        { expectedVersion: 2 },
      ),
    );
    expect(done.costHidden).toBe(true);
    const kept = ok(await service.readTreatment(mgr, id)).treatment;
    expect(kept).toMatchObject({ status: "completed", cost: { amount: "450", currency: "USD" } });
  });

  it("answers a save that lost to one already done as a conflict (S-1973)", async () => {
    const w = await world();
    const mgr = at(w.org, w.manager);
    const made = ok(await service.saveTreatment(mgr, null, proposal(w), { expectedVersion: 0 }));
    ok(await service.saveTreatment(mgr, made.treatment.id, proposal(w), { expectedVersion: 1 }));
    // As the second of two saves from version 1, the first already saved.
    expect(await insertTreatmentVersion(s.writer, made.treatment, 2, w.manager)).toEqual({
      ok: false,
      code: "conflict",
    });
    const policy = {
      kind: "insurance",
      insurer: "Invented Mutual",
      policyNumber: "FA-9",
      beginsOn: "2026-01-01",
      endsOn: "2026-12-31",
      recordIds: [w.vase],
    };
    const first = ok(await service.savePolicy(mgr, null, policy, { expectedVersion: 0 }));
    ok(await service.savePolicy(mgr, first.policy.id, policy, { expectedVersion: 1 }));
    expect(await insertPolicyVersion(s.writer, first.policy, 2, w.manager)).toEqual({
      ok: false,
      code: "conflict",
    });
    const stale = await service.savePolicy(mgr, first.policy.id, policy, { expectedVersion: 1 });
    expect(stale.ok ? "" : stale.issues[0]?.message).toContain("this policy");
  });

  it("asks no more of the database for many policies than for one (S-1974)", async () => {
    const w = await world();
    const mgr = at(w.org, w.manager);
    const counted = counting(s.writer);
    const cost = async (): Promise<number> => {
      const before = counted.count();
      const list = ok(await counted.service.listPolicies(mgr));
      ok(await counted.service.policyHistory(mgr, list[0]?.policy.id));
      return counted.count() - before;
    };
    const policy = (n: number, endsOn = "2026-12-31") => ({
      kind: "insurance",
      insurer: "Invented Mutual",
      policyNumber: `FA-${String(n)}`,
      beginsOn: "2026-01-01",
      endsOn,
      recordIds: [w.vase],
    });
    const first = ok(await service.savePolicy(mgr, null, policy(1), { expectedVersion: 0 }));
    const one = await cost();
    ok(await service.savePolicy(mgr, first.policy.id, policy(1), { expectedVersion: 1 }));
    for (const n of [2, 3, 4]) {
      ok(await service.savePolicy(mgr, null, policy(n, "2027-12-31"), { expectedVersion: 0 }));
    }
    expect(await cost()).toBe(one);
  });

  it("keeps the pictures it shows, until they are taken off it (S-1631)", async () => {
    const w = await world();
    const cat = at(w.org, w.cataloger);
    const root = at(w.org, folks.root);
    const save = (id: string | null, expectedVersion: number, extra: Record<string, unknown>) =>
      service.saveTreatment(cat, id, proposal(w, extra), { expectedVersion });
    const { treatment } = ok(await save(null, 0, { afterPhotos: [w.photo] }));
    const remove = () => service.deleteRecord(root, w.photo, { expectedVersion: 1 });
    expect(codes(await remove())).toEqual(["treatment_picture"]);
    ok(await save(treatment.id, 1, {}));
    ok(await remove());
  });

  it("shows and changes the cost only with the Finances permission (D-338)", async () => {
    const w = await world();
    const mgr = at(w.org, w.manager);
    // A cataloger may not record a cost.
    expect(
      codes(
        await service.saveTreatment(
          at(w.org, w.cataloger),
          null,
          proposal(w, { cost: { amount: "450.00", currency: "USD" } }),
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["not_permitted"]);
    // A site manager holds Finances on their site (S-302).
    const made = ok(
      await service.saveTreatment(
        mgr,
        null,
        proposal(w, { cost: { amount: "450.00", currency: "USD" } }),
        { expectedVersion: 0 },
      ),
    );
    expect(made.treatment.cost).toEqual({ amount: "450.00", currency: "USD" });
    const id = made.treatment.id;
    const seen = ok(await service.readTreatment(at(w.org, w.cataloger), id));
    expect(seen.costHidden).toBe(true);
    expect(JSON.stringify(seen)).not.toContain('"450.00"');
    // A cataloger's save, without the cost they can't see, keeps it.
    const kept = ok(
      await service.saveTreatment(
        at(w.org, w.cataloger),
        id,
        proposal(w, { conservator: "Invented Conservator" }),
        { expectedVersion: 1 },
      ),
    );
    expect(kept.costHidden).toBe(true);
    expect(ok(await service.readTreatment(mgr, id)).treatment.cost?.amount).toBe("450.00");
  });

  it("answers alike for a record it can't see, and treats only objects and units", async () => {
    const w = await world();
    const elsewhere = at(w.org, w.other);
    expect(codes(await service.treatments(elsewhere, w.vase))).toEqual(["unknown_record"]);
    expect(
      codes(await service.saveTreatment(elsewhere, null, proposal(w), { expectedVersion: 0 })),
    ).toEqual(["unknown_record"]);
    expect(
      codes(
        await service.saveTreatment(
          at(w.org, w.manager),
          null,
          proposal(w, { recordId: w.person }),
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["unknown_record"]);
    const made = ok(
      await service.saveTreatment(at(w.org, w.manager), null, proposal(w), {
        expectedVersion: 0,
      }),
    );
    expect(codes(await service.readTreatment(elsewhere, made.treatment.id))).toEqual([
      "unknown_treatment",
    ]);
    // A reader may read, not save.
    expect(
      codes(
        await service.saveTreatment(at(w.org, w.reader), made.treatment.id, proposal(w), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["not_permitted"]);
    // Photographs: digital assets the person may see, never a record of another kind.
    for (const photo of [w.farPhoto, w.person]) {
      expect(
        codes(
          await service.saveTreatment(
            at(w.org, w.cataloger),
            made.treatment.id,
            proposal(w, { beforePhotos: [photo] }),
            { expectedVersion: 1 },
          ),
        ),
      ).toEqual(["unknown_photo"]);
    }
  });

  it("is never approved by the one who proposed it, however much they may do (S-634)", async () => {
    const w = await world();
    const c = at(w.org, w.manager);
    const { treatment } = ok(
      await service.saveTreatment(c, null, proposal(w), { expectedVersion: 0 }),
    );
    const approve = (by: UserId) =>
      service.saveTreatment(
        at(w.org, by),
        treatment.id,
        proposal(w, {
          status: "approved",
          approval: { by, on: "2026-11-05" },
          recallOn: "2028-11-05",
        }),
        { expectedVersion: 1 },
      );
    expect(codes(await approve(w.manager))).toEqual(["own_proposal"]);
    const approved = ok(await approve(w.reviewer));
    expect(approved.treatment.recallOn).toBe("2028-11-05");
  });

  it("never takes a care task's mark from a person, so the proposer still can't approve (S-634)", async () => {
    const w = await world();
    const c = at(w.org, w.manager);
    const marked = { ...proposal(w), careTaskId: newRecordId() };
    expect(codes(await service.saveTreatment(c, null, marked, { expectedVersion: 0 }))).toEqual([
      "invalid_request",
    ]);
  });

  it("is kept by the database for every writer: versions in order, steps, and nothing changed or deleted", async () => {
    const w = await world();
    const made = ok(
      await service.saveTreatment(at(w.org, w.manager), null, proposal(w), {
        expectedVersion: 0,
      }),
    );
    const t = made.treatment;
    const insert = (version: number, definition: Record<string, unknown>, by: UserId) =>
      s.writer.execute(sql`
        INSERT INTO public.conservation_treatments (organization_id, id, version, definition, saved_by)
        VALUES (${w.org}::uuid, ${t.id}::uuid, ${version}::integer,
                ${JSON.stringify(definition)}::jsonb, ${by}::uuid)`);
    await expect(insert(3, { ...t }, w.manager)).rejects.toThrow(/version/);
    await expect(insert(2, { ...t, status: "completed" }, w.manager)).rejects.toThrow(
      /can't become/,
    );
    await expect(insert(2, { ...t, recordId: w.person }, w.manager)).rejects.toThrow(
      /never change/,
    );
    await expect(
      insert(
        2,
        { ...t, status: "approved", approval: { by: w.reviewer, on: "2026-11-05" } },
        w.manager,
      ),
    ).rejects.toThrow(/recorded by the one who saves it/);
    // Nor may the proposer approve it, whoever writes the row (S-634).
    await expect(
      insert(
        2,
        { ...t, status: "approved", approval: { by: w.manager, on: "2026-11-05" } },
        w.manager,
      ),
    ).rejects.toThrow(/someone other than its proposer/);
    // A care task's finished treatment is signed off by its one person who
    // may publish (S-634, John 2026-12-23: "One"), but only when it names a
    // care task of the same record; any other mark changes nothing.
    const careTask = async (recordId: string) => {
      const id = newRecordId();
      await s.owner.execute(sql`
        INSERT INTO public.care_tasks (organization_id, id, record_id, what, every_months,
          next_due, created_by, changed_by)
        VALUES (${w.org}::uuid, ${id}::uuid, ${recordId}::uuid, 'Oil the leather', 12,
          '2027-11-05', ${w.manager}::uuid, ${w.manager}::uuid)`);
      return id;
    };
    const alone = async (careTaskId: string) => {
      const one = { ...t, id: newRecordId(), careTaskId };
      const put = (version: number, definition: Record<string, unknown>) =>
        s.writer.execute(sql`
          INSERT INTO public.conservation_treatments (organization_id, id, version, definition, saved_by)
          VALUES (${w.org}::uuid, ${one.id}::uuid, ${version}::integer,
                  ${JSON.stringify(definition)}::jsonb, ${w.manager}::uuid)`);
      await put(1, one);
      return put(2, { ...one, status: "approved", approval: { by: w.manager, on: "2026-11-05" } });
    };
    await expect(alone(await careTask(w.vase))).resolves.toBeDefined();
    await expect(alone(newRecordId())).rejects.toThrow(/someone other than its proposer/);
    await expect(alone(await careTask(w.person))).rejects.toThrow(
      /someone other than its proposer/,
    );
    await expect(
      insert(2, { ...t, careTaskId: await careTask(w.vase) }, w.manager),
    ).rejects.toThrow(/never change/);
    // The writer may only add versions; even the owner can't change or delete one.
    for (const db of [s.writer, s.owner]) {
      await expect(
        db.execute(sql`UPDATE public.conservation_treatments SET version = version
          WHERE organization_id = ${w.org}::uuid AND id = ${t.id}::uuid`),
      ).rejects.toThrow(db === s.owner ? /never changed or deleted/ : /permission denied/);
      await expect(
        db.execute(sql`DELETE FROM public.conservation_treatments
          WHERE organization_id = ${w.org}::uuid AND id = ${t.id}::uuid`),
      ).rejects.toThrow(db === s.owner ? /never changed or deleted/ : /permission denied/);
    }
    // A treated record is kept.
    expect(
      codes(await service.deleteRecord(at(w.org, folks.root), w.vase, { expectedVersion: 1 })),
    ).toContain("has_treatments");
  });

  it("keeps valuations behind the Finances permission; the newest by its day is the current one (T-170b)", async () => {
    const w = await world();
    const mgr = at(w.org, w.manager);
    const valuation = (valuedOn: string, amount: string) => ({
      recordId: w.vase,
      valuedOn,
      valuer: "Invented Appraisals",
      amount,
      currency: "USD",
      purpose: "insurance",
    });
    ok(await service.addValuation(mgr, valuation("2025-03-01", "9000")));
    ok(await service.addValuation(mgr, valuation("2026-03-01", "12500.50")));
    ok(await service.addValuation(mgr, valuation("2024-03-01", "7000")));
    const list = ok(await service.valuations(mgr, w.vase));
    expect(list.map((v) => v.valuation.amount)).toEqual(["12500.50", "9000", "7000"]);
    // Without Finances: not even the list, and no adding.
    for (const who of [w.cataloger, w.reviewer, w.reader]) {
      expect(codes(await service.valuations(at(w.org, who), w.vase))).toEqual(["not_permitted"]);
      expect(
        codes(await service.addValuation(at(w.org, who), valuation("2026-04-01", "1"))),
      ).toEqual(["not_permitted"]);
    }
    // Another site's manager can't see the record at all.
    expect(codes(await service.valuations(at(w.org, w.other), w.vase))).toEqual(["unknown_record"]);
    // Never changed or deleted, even by the owner; the record is kept.
    await expect(
      s.owner.execute(
        sql`DELETE FROM public.object_valuations WHERE organization_id = ${w.org}::uuid`,
      ),
    ).rejects.toThrow(/never changed or deleted/);
    expect(
      codes(await service.deleteRecord(at(w.org, folks.root), w.vase, { expectedVersion: 1 })),
    ).toContain("has_valuations");
  });

  it("keeps insurance policies to people with Finances for every record they name (T-170c1)", async () => {
    const w = await world();
    const mgr = at(w.org, w.manager);
    const root = at(w.org, folks.root);
    const onTwo = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(folks.root), siteId: w.s2 },
        { templateKey: "t-any", fields: {}, kind: "object", title: "Invented other-site jug" },
      ),
    ).record.id;
    const policy = (extra: Record<string, unknown> = {}) => ({
      kind: "insurance",
      insurer: "Invented Mutual",
      policyNumber: "FA-0001",
      beginsOn: "2026-01-01",
      endsOn: "2026-12-31",
      cover: { amount: "250000", currency: "USD" },
      recordIds: [w.vase],
      ...extra,
    });
    const made = ok(await service.savePolicy(mgr, null, policy(), { expectedVersion: 0 }));
    expect(made.version).toBe(1);
    // Site one's manager can't name site two's jug.
    expect(
      codes(
        await service.savePolicy(mgr, null, policy({ recordIds: [w.vase, onTwo] }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["not_permitted"]);
    // A system manager can; then site one's manager can't see that policy at all.
    const both = ok(
      await service.savePolicy(
        root,
        null,
        policy({
          policyNumber: "FA-0002",
          recordIds: [w.vase, onTwo],
          // Still to end whatever day this runs.
          endsOn: new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10),
        }),
        { expectedVersion: 0 },
      ),
    );
    const seen = ok(await service.listPolicies(mgr, { recordId: w.vase }));
    expect(seen.map((v) => v.policy.policyNumber)).toEqual(["FA-0001"]);
    expect(
      codes(await service.savePolicy(mgr, both.policy.id, policy(), { expectedVersion: 1 })),
    ).toEqual(["unknown_policy"]);
    // No Finances, no policies.
    expect(ok(await service.listPolicies(at(w.org, w.cataloger)))).toEqual([]);
    expect(
      codes(
        await service.savePolicy(at(w.org, w.cataloger), null, policy(), { expectedVersion: 0 }),
      ),
    ).toEqual(["not_permitted"]);
    // A new version; a stale one is a conflict.
    const renewed = ok(
      await service.savePolicy(mgr, made.policy.id, policy({ endsOn: "2027-12-31" }), {
        expectedVersion: 1,
      }),
    );
    expect(renewed.version).toBe(2);
    // Its history (T-170d3): both versions, oldest first; out of sight, unknown.
    const history = ok(await service.policyHistory(mgr, made.policy.id));
    expect(history.versions.map((v) => [v.version, v.policy.endsOn])).toEqual([
      [1, "2026-12-31"],
      [2, "2027-12-31"],
    ]);
    expect(history.hidden).toBe(0);
    expect(codes(await service.policyHistory(at(w.org, w.cataloger), made.policy.id))).toEqual([
      "unknown_policy",
    ]);
    expect(codes(await service.policyHistory(mgr, both.policy.id))).toEqual(["unknown_policy"]);
    expect(
      codes(await service.savePolicy(mgr, made.policy.id, policy(), { expectedVersion: 1 })),
    ).toEqual(["version_conflict"]);
    // Due for renewal: ending within the days asked, from today.
    expect(ok(await service.policiesDue(root, 366)).map((v) => v.policy.policyNumber)).toContain(
      "FA-0002",
    );
    expect(codes(await service.policiesDue(root, 400))).toEqual(["invalid_days"]);
    // Kept for good, and so is a record one names.
    await expect(
      s.owner.execute(
        sql`DELETE FROM public.insurance_policies WHERE organization_id = ${w.org}::uuid`,
      ),
    ).rejects.toThrow(/never changed or deleted/);
    expect(codes(await service.deleteRecord(root, onTwo, { expectedVersion: 1 }))).toContain(
      "has_policies",
    );
  });

  it("lets a policy name loans, with the Finances rule for every record a loan names (T-170c2a)", async () => {
    const w = await world();
    const mgr = at(w.org, w.manager);
    const root = at(w.org, folks.root);
    const onTwo = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(folks.root), siteId: w.s2 },
        { templateKey: "t-any", fields: {}, kind: "object", title: "Invented other-site jug" },
      ),
    ).record.id;
    const loan = async (number: string, recordId: RecordId) =>
      ok(
        await service.saveLoan(
          root,
          null,
          {
            direction: "out",
            number,
            agentId: w.person,
            beginOn: "2026-06-01",
            endOn: "2026-10-31",
            status: "agreed",
            statusOn: "2026-05-20",
            items: [{ recordId }],
          },
          { expectedVersion: 0 },
        ),
      ).loan.id;
    const near = await loan("LO-T170-1", w.vase);
    const far = await loan("LO-T170-2", onTwo);
    const policy = (loanIds: string[]) => ({
      kind: "indemnity",
      insurer: "Invented Indemnity Board",
      policyNumber: "GI-0001",
      beginsOn: "2026-06-01",
      endsOn: "2026-10-31",
      recordIds: [],
      loanIds,
    });
    const made = ok(await service.savePolicy(mgr, null, policy([near]), { expectedVersion: 0 }));
    expect(made.policy.loanIds).toEqual([near]);
    expect(ok(await service.listPolicies(mgr, { loanId: near })).map((v) => v.policy.id)).toEqual([
      made.policy.id,
    ]);
    // Site one's manager holds no Finances where the far loan's jug is.
    expect(
      codes(await service.savePolicy(mgr, null, policy([near, far]), { expectedVersion: 0 })),
    ).toEqual(["not_permitted"]);
    // A loan that isn't one is refused alike.
    expect(
      codes(await service.savePolicy(mgr, null, policy([newRecordId()]), { expectedVersion: 0 })),
    ).toEqual(["not_permitted"]);
    // The system manager's policy over both loans is out of site one's sight.
    ok(await service.savePolicy(root, null, policy([near, far]), { expectedVersion: 0 }));
    expect(ok(await service.listPolicies(mgr, { loanId: near }))).toHaveLength(1);
    expect(ok(await service.listPolicies(root, { loanId: near }))).toHaveLength(2);
    expect(codes(await service.listPolicies(mgr, { loanId: near, recordId: w.vase }))).toEqual([
      "invalid_request",
    ]);
  });

  it("totals the value at risk by place and by exhibition, only where the person holds Finances (T-170c2a)", async () => {
    const w = await world();
    const root = at(w.org, folks.root);
    const onTwo = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(folks.root), siteId: w.s2 },
        { templateKey: "t-any", fields: {}, kind: "object", title: "Invented other-site jug" },
      ),
    ).record.id;
    const value = (recordId: RecordId, valuedOn: string, amount: string) =>
      service.addValuation(root, {
        recordId,
        valuedOn,
        valuer: "Invented Appraisals",
        amount,
        currency: "USD",
        purpose: "insurance",
      });
    ok(await value(w.vase, "2025-01-01", "100.10"));
    ok(await value(w.vase, "2026-01-01", "200.20"));
    ok(await value(onTwo, "2026-01-01", "50"));
    ok(
      await service.saveExhibition(
        { organizationId: w.org, actor: actorOf(folks.root), siteId: w.s1 },
        null,
        {
          number: "EX-T170",
          title: "Invented harbor days",
          type: "temporary",
          status: "planned",
          opensOn: "2026-03-01",
          closesOn: "2026-06-30",
          curatorIds: [w.person],
          objects: [{ recordId: w.vase }],
        },
        { expectedVersion: 0 },
      ),
    );
    // The system manager counts both sites; nothing is placed yet.
    const all = ok(await service.valueAtRisk(root, "location"));
    expect(all.totals).toEqual({ USD: "250.20" });
    expect(all.groups).toEqual([{ label: "", records: 2, totals: { USD: "250.20" } }]);
    expect(all.sitesCounted).toBe(2);
    // Site one's manager counts only site one: the vase's current valuation.
    const one = ok(await service.valueAtRisk(at(w.org, w.manager), "exhibition"));
    expect(one.groups).toEqual([
      { label: "EX-T170 Invented harbor days", records: 1, totals: { USD: "200.20" } },
    ]);
    expect(one.totals).toEqual({ USD: "200.20" });
    expect(one.sitesCounted).toBe(1);
    // Without Finances anywhere, nothing.
    expect(codes(await service.valueAtRisk(at(w.org, w.cataloger), "location"))).toEqual([
      "not_permitted",
    ]);
    expect(codes(await service.valueAtRisk(root, "shelf"))).toEqual(["invalid_request"]);
  });

  it("plans renewal reminders to the staff who may read each policy, and records who sent which (T-170c2b)", async () => {
    const w = await world();
    const mgr = at(w.org, w.manager);
    const root = at(w.org, folks.root);
    const onTwo = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(folks.root), siteId: w.s2 },
        { templateKey: "t-any", fields: {}, kind: "object", title: "Invented other-site jug" },
      ),
    ).record.id;
    const inDays = (days: number) => {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };
    const policy = (extra: Record<string, unknown> = {}) => ({
      kind: "insurance",
      insurer: "Invented Mutual",
      policyNumber: "RN-0001",
      beginsOn: "2026-01-01",
      endsOn: inDays(30),
      cover: { amount: "1000", currency: "USD" },
      recordIds: [w.vase],
      ...extra,
    });
    const soon = ok(await service.savePolicy(mgr, null, policy(), { expectedVersion: 0 })).policy;
    const later = ok(
      await service.savePolicy(
        mgr,
        null,
        policy({ policyNumber: "RN-0002", endsOn: inDays(400) }),
        {
          expectedVersion: 0,
        },
      ),
    ).policy;
    const both = ok(
      await service.savePolicy(
        root,
        null,
        policy({ policyNumber: "RN-0003", recordIds: [w.vase, onTwo] }),
        { expectedVersion: 0 },
      ),
    ).policy;
    const missing = newRecordId();

    // Site one's manager: their policy goes to them (the only one with
    // Finances on site one); the far one isn't due, the two-site one is
    // out of their reach and answers as a missing one.
    const plan = ok(await service.policyReminderPlan(mgr, [soon.id, later.id, both.id, missing]));
    expect(plan.organizationName).toMatch(/^Invented Museum/);
    expect(plan.recipients).toHaveLength(1);
    expect(plan.recipients[0]?.email).toMatch(/^manager-/);
    expect(plan.recipients[0]?.policies).toEqual([
      {
        policyId: soon.id,
        insurer: "Invented Mutual",
        policyNumber: "RN-0001",
        endsOn: inDays(30),
      },
    ]);
    expect(plan.skipped).toEqual([
      { policyId: later.id, why: "not_due" },
      { policyId: both.id, why: "not_found" },
      { policyId: missing, why: "not_found" },
    ]);
    // A system manager may send the two-site one, but no member of staff
    // holds Finances on both sites: nobody to tell.
    const wide = ok(await service.policyReminderPlan(root, [soon.id, both.id]));
    expect(wide.recipients.map((r) => r.policies.map((p) => p.policyNumber))).toEqual([
      ["RN-0001"],
    ]);
    expect(wide.skipped).toEqual([{ policyId: both.id, why: "no_recipient" }]);
    // No Finances: nothing to send.
    expect(ok(await service.policyReminderPlan(at(w.org, w.cataloger), [soon.id])).skipped).toEqual(
      [{ policyId: soon.id, why: "not_found" }],
    );
    expect(codes(await service.policyReminderPlan(mgr, []))).toEqual(["invalid_list"]);
    expect(codes(await service.policyReminderPlan(mgr, [soon.id, soon.id]))).toEqual([
      "invalid_list",
    ]);

    // Recorded: then not again for 7 days, and the due list says when.
    expect(codes(await service.recordPolicyReminders(mgr, [both.id], 1))).toEqual([
      "unknown_policy",
    ]);
    expect(codes(await service.recordPolicyReminders(mgr, [soon.id], 0))).toEqual([
      "invalid_count",
    ]);
    ok(await service.recordPolicyReminders(mgr, [soon.id], 1));
    expect(ok(await service.policyReminderPlan(mgr, [soon.id])).skipped).toEqual([
      { policyId: soon.id, why: "recently_reminded" },
    ]);
    const due = ok(await service.policiesDue(mgr, 60));
    expect(due.find((v) => v.policy.id === soon.id)?.remindedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // The batches: who, when, to how many; each policy only to those who may read it.
    const batches = ok(await service.policyReminderBatches(mgr));
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({ policies: 1, policyIds: [soon.id], recipients: 1 });
    expect(ok(await service.policyReminderBatches(at(w.org, w.other)))[0]).toMatchObject({
      policies: 1,
      policyIds: [],
    });
    expect(codes(await service.policyReminderBatches(at(w.org, w.cataloger)))).toEqual([
      "not_permitted",
    ]);
    // Kept as sent, for every writer.
    await expect(
      s.writer.execute(
        sql`UPDATE public.policy_reminders SET recipients = 2 WHERE organization_id = ${w.org}::uuid`,
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      s.writer.execute(
        sql`DELETE FROM public.policy_reminders WHERE organization_id = ${w.org}::uuid`,
      ),
    ).rejects.toThrow(/permission denied/);
  });
});
