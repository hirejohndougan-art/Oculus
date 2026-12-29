// Intake, or object entry, through the service (T-168a, D-351), over a
// fresh database as the writer role: Donor relations and managers read and
// save the intakes of their sites, others don't see them; the records named
// must be the right kinds and in reach; numbers, versions, history, the
// overdue mark, and that a record an intake names can't be deleted. Every
// person, site and record here is invented.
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
    const role = `oculus_t168a_writer_${newRecordId().slice(0, 8)}`;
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
  cataloger: UserId;
  donors1: UserId;
  donors2: UserId;
  reader1: UserId;
  reader2: UserId;
  lantern: RecordId;
  ledger: RecordId;
  onTwo: RecordId;
  curator: RecordId;
  place: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Museum ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-any",
      organizationId: org,
      label: "Any",
      appliesTo: ["object", "agent", "place"],
      fields: [field("note", "text")],
    }),
  );
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented site one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented site two ${tag}`);
  const person = async (name: string, role: string, siteId: SiteId) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId });
    return userId;
  };
  const cataloger = await person("cataloger", "cataloger", s1);
  const donors1 = await person("donors1", "donor_relations", s1);
  const donors2 = await person("donors2", "donor_relations", s2);
  const reader1 = await person("reader1", "read_only", s1);
  const reader2 = await person("reader2", "read_only", s2);
  const make = async (siteId: SiteId, draft: Record<string, unknown>) =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId },
        {
          templateKey: "t-any",
          fields: {},
          ...draft,
        },
      ),
    ).record.id;
  return {
    org,
    s1,
    s2,
    cataloger,
    donors1,
    donors2,
    reader1,
    reader2,
    lantern: await make(s1, { kind: "object", title: "Invented lantern" }),
    ledger: await make(s1, { kind: "object", title: "Invented ledger" }),
    onTwo: await make(s2, { kind: "object", title: "Invented other-site object" }),
    curator: await make(s1, { kind: "agent", agentType: "person", title: "Invented Curator" }),
    place: await make(s1, { kind: "place", title: "Invented Depot" }),
  };
}

const at = (organizationId: OrganizationId, userId: UserId, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(userId),
  ...(siteId === undefined ? {} : { siteId }),
});

const intake = (w: World, extra: Record<string, unknown> = {}) => ({
  siteId: w.s1,
  number: "E-2026-1",
  status: "open",
  enteredOn: "2026-11-01",
  reason: "offered_as_gift",
  method: "in_person",
  owner: { recordId: w.curator },
  depositor: { name: "Invented Neighbour" },
  objects: [
    { description: "A tin lantern, dented", condition: "Rust at the base." },
    { description: "Invented ledger", recordId: w.ledger },
  ],
  returnBy: "2026-12-01",
  notes: "Invented: may be a gift once the family agrees.",
  ...extra,
});

describe("intakes (T-168a)", () => {
  it("are saved, read, listed and kept in history by Donor relations on their site", async () => {
    await ready();
    const w = await world();
    const d = at(w.org, w.donors1, w.s1);
    const made = ok(await service.saveIntake(d, null, intake(w), { expectedVersion: 0 }));
    expect(made.version).toBe(1);
    expect(made.overdue).toBe(true);
    const id = made.intake.id;
    const changed = ok(
      await service.saveIntake(d, id, intake(w, { status: "returned", returnedOn: "2026-11-20" }), {
        expectedVersion: 1,
      }),
    );
    expect(changed.overdue).toBe(false);
    expect(codes(await service.saveIntake(d, id, intake(w), { expectedVersion: 1 }))).toEqual([
      "version_conflict",
    ]);
    expect(ok(await service.listIntakes(d)).map((v) => v.intake.id)).toEqual([id]);
    expect(ok(await service.intakeHistory(d, id)).map((v) => v.version)).toEqual([1, 2]);
    expect(ok(await service.recordIntakes(d, w.ledger)).map((v) => v.intake.id)).toEqual([id]);
    // A record an intake names can't be deleted.
    const del = await service.deleteRecord(at(w.org, folks.root), w.ledger, { expectedVersion: 1 });
    expect(codes(del)).toContain("in_intake");
  });

  it("are donor data: catalogers, readers and another site's Donor relations don't see them", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.saveIntake(at(w.org, w.donors1, w.s1), null, intake(w), { expectedVersion: 0 }),
    );
    const id = made.intake.id;
    for (const who of [w.cataloger, w.reader1]) {
      expect(codes(await service.listIntakes(at(w.org, who)))).toEqual(["not_permitted"]);
      expect(codes(await service.readIntake(at(w.org, who), id))).toEqual(["unknown_intake"]);
      expect(ok(await service.recordIntakes(at(w.org, who), w.ledger))).toEqual([]);
    }
    expect(ok(await service.listIntakes(at(w.org, w.donors2)))).toEqual([]);
    expect(codes(await service.readIntake(at(w.org, w.donors2), id))).toEqual(["unknown_intake"]);
    expect(codes(await service.intakeHistory(at(w.org, w.donors2), id))).toEqual([
      "unknown_intake",
    ]);
    // Nor may they save it, or move it to their site.
    expect(
      codes(await service.saveIntake(at(w.org, w.donors2), id, intake(w), { expectedVersion: 1 })),
    ).toEqual(["unknown_intake"]);
    expect(
      codes(
        await service.saveIntake(at(w.org, w.donors1), id, intake(w, { siteId: w.s2 }), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.saveIntake(at(w.org, w.cataloger), null, intake(w), { expectedVersion: 0 }),
      ),
    ).toEqual(["not_permitted"]);
  });

  it("refuses wrong kinds, records out of reach, a taken number and an ID given", async () => {
    await ready();
    const w = await world();
    const d = at(w.org, w.donors1, w.s1);
    ok(await service.saveIntake(d, null, intake(w), { expectedVersion: 0 }));
    const again = (extra: Record<string, unknown>) =>
      service.saveIntake(
        d,
        null,
        intake(w, { number: "E-2026-2", objects: [{ description: "A box" }], ...extra }),
        {
          expectedVersion: 0,
        },
      );
    expect(codes(await again({ number: "e-2026-1" }))).toEqual(["duplicate_number"]);
    expect(codes(await again({ owner: { recordId: w.lantern } }))).toEqual(["not_an_agent"]);
    expect(codes(await again({ objects: [{ description: "x", recordId: w.place }] }))).toEqual([
      "not_an_object",
    ]);
    expect(codes(await again({ objects: [{ description: "x", recordId: w.onTwo }] }))).toEqual([
      "unknown_record",
    ]);
    expect(codes(await again({ owner: { recordId: newRecordId() } }))).toEqual(["unknown_record"]);
    expect(codes(await again({ id: newRecordId() }))).toEqual(["not_allowed"]);
    expect(codes(await again({ objects: [] }))).toEqual(["required"]);
  });

  it("the database keeps intakes and their history from the writer", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.saveIntake(at(w.org, w.donors1, w.s1), null, intake(w), { expectedVersion: 0 }),
    );
    const id = made.intake.id;
    await expect(
      s.writer.execute(sql`DELETE FROM public.intakes WHERE id = ${id}::uuid`),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(sql`DELETE FROM public.intake_versions WHERE intake_id = ${id}::uuid`),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(sql`UPDATE public.intakes SET version = version + 5 WHERE id = ${id}::uuid`),
    ).rejects.toThrow();
  });

  it("shows a named record's ID only to those who may see it, and keeps what others named", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    const made = ok(
      await service.saveIntake(
        root,
        null,
        intake(w, { objects: [{ description: "Invented far object", recordId: w.onTwo }] }),
        { expectedVersion: 0 },
      ),
    );
    const d = at(w.org, w.donors1, w.s1);
    const seen = ok(await service.readIntake(d, made.intake.id));
    expect(seen.intake.objects[0]?.recordId).toBeUndefined();
    expect(JSON.stringify(seen)).not.toContain(w.onTwo);
    // Donor relations at the intake's site can still mark it returned,
    // sending back what they were shown: the stored record stays named
    // (review of T-168b1).
    const back = await service.saveIntake(
      d,
      made.intake.id,
      intake(w, {
        objects: [{ description: "Invented far object" }],
        status: "returned",
        returnedOn: "2026-11-20",
      }),
      { expectedVersion: 1 },
    );
    expect(back.ok).toBe(true);
    const stored = ok(await service.readIntake(root, made.intake.id));
    expect(stored.intake.objects[0]?.recordId).toBe(w.onTwo);
    // They can't drop it, and sending its ID is no test of what is linked.
    const drop = (objects: unknown[]) =>
      service.saveIntake(d, made.intake.id, intake(w, { objects }), { expectedVersion: 2 });
    expect(codes(await drop([{ description: "Something else" }]))).toEqual(["not_permitted"]);
    expect(codes(await drop([{ description: "Invented far object", recordId: w.onTwo }]))).toEqual([
      "unknown_record",
    ]);
  });
});

describe("an intake for a loan in (S-474)", () => {
  it("names the loan it came on, only a loan in that lists its records, and shows it only to people who see that loan", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    const loan = async (direction: "in" | "out", items: RecordId[]) =>
      ok(
        await service.saveLoan(
          root,
          null,
          {
            direction,
            number: `L-${direction}-${String(items.length)}`,
            agentId: w.curator,
            beginOn: "2026-11-01",
            endOn: "2026-12-01",
            status: "agreed",
            statusOn: "2026-10-30",
            items: items.map((recordId) =>
              direction === "in" ? { recordId, lenderNumber: "X-1" } : { recordId },
            ),
          },
          { expectedVersion: 0 },
        ),
      ).loan.id;
    const came = await loan("in", [w.ledger, w.onTwo]);
    const went = await loan("out", [w.ledger]);
    const from = (loanId: unknown, extra: Record<string, unknown> = {}) =>
      intake(w, { reason: "loan_in", loanId, ...extra });
    const save = (input: unknown) => service.saveIntake(root, null, input, { expectedVersion: 0 });
    expect(codes(await save(from(came, { reason: "deposit" })))).toEqual(["not_a_loan_in"]);
    expect(codes(await save(from(went)))).toEqual(["unknown_loan"]);
    expect(codes(await save(from(newRecordId())))).toEqual(["unknown_loan"]);
    expect(codes(await save(from(3)))).toEqual(["unknown_loan"]);
    expect(
      codes(await save(from(came, { objects: [{ description: "L", recordId: w.lantern }] }))),
    ).toEqual(["not_on_loan"]);
    const made = ok(await save(from(came)));
    expect(made.intake.loanId).toBe(came);
    // Nor is one added to it later (S-1792).
    expect(
      codes(
        await service.saveIntake(
          root,
          made.intake.id,
          from(came, {
            objects: [
              { description: "Ledger", recordId: w.ledger },
              { description: "Lantern", recordId: w.lantern },
            ],
          }),
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["not_on_loan"]);

    // The loan also names a record of the second site, out of sight for the
    // first site's Donor relations: the intake reads without it, and keeps
    // it when they save.
    const d = at(w.org, w.donors1, w.s1);
    const seen = ok(await service.readIntake(d, made.intake.id));
    expect(seen.intake).not.toHaveProperty("loanId");
    expect(
      codes(await service.saveIntake(d, made.intake.id, from(came), { expectedVersion: 1 })),
    ).toEqual([]);
    ok(
      await service.saveIntake(
        d,
        made.intake.id,
        intake(w, { reason: "loan_in", notes: "Changed" }),
        { expectedVersion: 2 },
      ),
    );
    const kept = ok(await service.readIntake(root, made.intake.id));
    expect([kept.intake.loanId, kept.intake.notes]).toEqual([came, "Changed"]);
    // A lender's own numbers are only for people who may change the loan (D-196).
    const whole = ok(await service.readLoan(root, came));
    expect(JSON.stringify(whole)).toContain("X-1");
    const both = await folks.member(w.org, "reads-both");
    for (const siteId of [w.s1, w.s2]) {
      await grant(service, folks.root, w.org, { userId: both, role: "read_only", siteId });
    }
    const viewed = ok(await service.readLoan(at(w.org, both), came));
    expect(viewed.restricted).toBe(true);
    expect(JSON.stringify(viewed)).not.toContain("X-1");
    expect(JSON.stringify(ok(await service.loanHistory(at(w.org, both), came)))).not.toContain(
      "X-1",
    );
  });
});
