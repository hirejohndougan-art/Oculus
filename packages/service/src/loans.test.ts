// Loans and condition checks through the service (T-018b with T-018a and
// S-013, D-118), over a fresh database as the writer role: a loan and its
// moves saved together, the overdue list worked out from what is stored
// (never from anything the caller sends), a borrowed record found here
// unlinked reported while its loan stays owed, accessions read by the service for
// "kept", who may see and change loans, condition checks against the
// stored loans, and nothing readable by the public reader. Every person,
// place and record here is invented.
import { afterAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type CatalogRecord,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  lockStorage,
  migrate,
  readConditionChecks,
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
    const roles = [`oculus_t018b_writer_${suffix}`, `oculus_t018b_reader_${suffix}`];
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

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

interface World {
  org: OrganizationId;
  site: SiteId;
  lantern: CatalogRecord;
  print: CatalogRecord;
  lender: CatalogRecord;
  borrower: CatalogRecord;
  cataloger: UserId;
  reader: UserId;
  root: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Museum ${tag}` }));
  for (const [key, appliesTo] of [
    ["t-object", ["object"]],
    ["t-agent", ["agent"]],
  ] as const) {
    ok(
      await insertTemplateVersion(s.owner, {
        key,
        organizationId: org,
        label: key,
        appliesTo: [...appliesTo],
        fields: [
          {
            key: "description",
            label: "Description",
            kind: "text",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      }),
    );
  }
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented site ${tag}`);
  const person = async (name: string, role: string) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId: site });
    return userId;
  };
  const cataloger = await person("cataloger", "cataloger");
  const reader = await person("reader", "read_only");
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const object = async (title: string) =>
    ok(
      await service.createRecord(at, {
        kind: "object",
        title,
        templateKey: "t-object",
        fields: {},
      }),
    ).record;
  const agent = async (title: string) =>
    ok(
      await service.createRecord(at, {
        kind: "agent",
        agentType: "organization",
        title,
        templateKey: "t-agent",
        fields: {},
      }),
    ).record;
  return {
    org,
    site,
    lantern: await object("Invented brass lantern"),
    print: await object("Invented depot print"),
    lender: await agent("Invented Railroad Club"),
    borrower: await agent("Invented Coastal Museum"),
    cataloger,
    reader,
    root,
  };
}

const ctx = (w: World, who: UserId) => ({ organizationId: w.org, actor: actorOf(who) });

interface Places {
  shelf: string;
  lenderPlace: string;
  borrowerPlace: string;
}

async function places(w: World): Promise<Places> {
  const save = async (location: Record<string, unknown>) =>
    ok(
      await service.saveStorageLocation(ctx(w, w.cataloger), null, location, {
        expectedVersion: 0,
      }),
    ).location.id;
  return {
    shelf: await save({ kind: "storage", name: "Invented Room", level: 0 }),
    lenderPlace: await save({ kind: "external", name: "Invented club hall", agentId: w.lender.id }),
    borrowerPlace: await save({
      kind: "external",
      name: "Invented museum hall",
      agentId: w.borrower.id,
    }),
  };
}

function loanIn(w: World, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    direction: "in",
    number: "LI-2026-001",
    agentId: w.lender.id,
    beginOn: "2026-06-01",
    endOn: "2026-10-31",
    status: "agreed",
    statusOn: "2026-05-20",
    items: [{ recordId: w.lantern.id }],
    ...extra,
  };
}

function loanOut(w: World, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    direction: "out",
    number: "LO-2026-001",
    agentId: w.borrower.id,
    beginOn: "2026-06-01",
    endOn: "2026-10-31",
    status: "agreed",
    statusOn: "2026-05-20",
    items: [{ recordId: w.print.id }],
    ...extra,
  };
}

describe("loans through the service (T-018b, D-118)", () => {
  it("a loan in and its moves are saved together, and it is overdue until it departs", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w), { expectedVersion: 0 }),
    );
    expect(saved.version).toBe(1);
    expect(saved.state.phase).toBe("agreed");
    const arrived = ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        saved.loan.id,
        { recordId: w.lantern.id, locationId: p.shelf, movedOn: "2026-06-03" },
        { expectedVersion: 1 },
      ),
    );
    expect(arrived.move.reason).toBe("placement");
    expect(arrived.loan.version).toBe(2);
    expect(arrived.loan.state.phase).toBe("on_loan");
    // Past its end (2026-10-31) and not gone back: overdue, for a reader too.
    const late = ok(await service.overdueLoans(ctx(w, w.reader)));
    expect(late.map((x) => x.loan.id)).toEqual([saved.loan.id]);
    // A departure to the wrong place: neither the move nor the link is saved.
    const wrong = await service.recordLoanMove(
      ctx(w, w.cataloger),
      saved.loan.id,
      { recordId: w.lantern.id, locationId: p.borrowerPlace, movedOn: "2026-11-02" },
      { expectedVersion: 2 },
    );
    expect(codes(wrong)).toEqual(["not_agent_location"]);
    const history = ok(await service.recordStorage(ctx(w, w.reader), w.lantern.id)).history;
    expect(history).toHaveLength(1);
    const gone = ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        saved.loan.id,
        { recordId: w.lantern.id, locationId: p.lenderPlace, movedOn: "2026-11-02" },
        { expectedVersion: 2 },
      ),
    );
    expect(gone.move.reason).toBe("departure");
    expect(gone.loan.state.items[0]?.settledBy).toBe("departed");
    expect(ok(await service.overdueLoans(ctx(w, w.reader)))).toEqual([]);
    const closed = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        saved.loan.id,
        loanIn(w, { items: gone.loan.loan.items, status: "closed", statusOn: "2026-11-03" }),
        { expectedVersion: 3 },
      ),
    );
    expect(closed.state.phase).toBe("closed");
    const versions = ok(await service.loanHistory(ctx(w, w.reader), saved.loan.id));
    expect(versions.map((v) => [v.version, v.loan.status])).toEqual([
      [1, "agreed"],
      [2, "agreed"],
      [3, "agreed"],
      [4, "closed"],
    ]);
  });

  it("S-013: a borrowed record placed here unlinked keeps its loan owed, and is reported", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w), { expectedVersion: 0 }),
    );
    // Placed through storage, not through the loan.
    const placed = ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.lantern.id,
        locationId: p.shelf,
        movedOn: "2026-06-03",
        reason: "placement",
      }),
    );
    const read = ok(await service.readLoan(ctx(w, w.reader), saved.loan.id));
    expect(read.state.unsettled).toEqual([w.lantern.id]);
    expect(ok(await service.overdueLoans(ctx(w, w.reader))).map((x) => x.loan.id)).toEqual([
      saved.loan.id,
    ]);
    expect(
      ok(await service.unexplainedLoanMoves(ctx(w, w.reader))).arrivals.map((m) => m.id),
    ).toEqual([placed.id]);
    // Moving the dates doesn't help.
    const moved = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        saved.loan.id,
        loanIn(w, { beginOn: "2026-10-01" }),
        { expectedVersion: 1 },
      ),
    );
    expect(moved.state.unsettled).toEqual([w.lantern.id]);
    // Linking the arrival clears the report.
    const linked = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        saved.loan.id,
        loanIn(w, { items: [{ recordId: w.lantern.id, arrivalMoveId: placed.id }] }),
        { expectedVersion: 2 },
      ),
    );
    expect(linked.state.phase).toBe("on_loan");
    expect(ok(await service.unexplainedLoanMoves(ctx(w, w.reader))).arrivals).toEqual([]);
  });

  it("takes nothing but the loan from the caller: no register, no book, no extra keys", async () => {
    await ready();
    const w = await world();
    for (const extra of [
      { accessions: {} },
      { register: [] },
      { id: newRecordId() },
      { organizationId: w.org },
    ]) {
      expect(
        codes(
          await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w, extra), {
            expectedVersion: 0,
          }),
        ),
      ).toEqual(["invalid_request"]);
    }
    expect(
      codes(
        await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["invalid_version"]);
  });

  it("kept for good: the service reads the accessions itself, and an accession edit reopens the loan", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w), { expectedVersion: 0 }),
    );
    const arrived = ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        saved.loan.id,
        { recordId: w.lantern.id, locationId: p.shelf, movedOn: "2026-06-03" },
        { expectedVersion: 1 },
      ),
    );
    const arrivalMoveId = arrived.move.id;
    const accessionId = "6b8f0f7e-2b1c-4c3d-9e8f-1a2b3c4d5e6f";
    const kept = loanIn(w, {
      items: [{ recordId: w.lantern.id, arrivalMoveId, keptByAccessionId: accessionId }],
    });
    // Naming an accession takes Donor relations.
    expect(
      codes(
        await service.saveLoan(ctx(w, w.cataloger), saved.loan.id, kept, { expectedVersion: 2 }),
      ),
    ).toEqual(["not_permitted"]);
    // No such accession yet.
    expect(
      codes(await service.saveLoan(ctx(w, w.root), saved.loan.id, kept, { expectedVersion: 2 })),
    ).toEqual(["not_kept"]);
    const definition = (records: string[]) => ({
      id: accessionId,
      organizationId: w.org,
      number: "2026.001",
      sourceAgent: { recordId: w.lender.id },
      deedStatus: "signed",
      records: records.map((recordId) => ({ recordId })),
    });
    await s.owner.execute(sql`INSERT INTO public.accessions
      (organization_id, id, definition, number_key, created_by, updated_by)
      VALUES (${w.org}::uuid, ${accessionId}::uuid,
              ${JSON.stringify(definition([w.lantern.id]))}::jsonb, '2026.001',
              ${w.root}::uuid, ${w.root}::uuid)`);
    const settled = ok(
      await service.saveLoan(ctx(w, w.root), saved.loan.id, kept, { expectedVersion: 2 }),
    );
    expect(settled.state.items[0]?.settledBy).toBe("kept");
    expect(ok(await service.overdueLoans(ctx(w, w.reader)))).toEqual([]);
    // The accession no longer names it: the loan is unknown and overdue again.
    await s.owner.execute(sql`UPDATE public.accessions
      SET definition = ${JSON.stringify(definition([w.print.id]))}::jsonb, version = version + 1,
          updated_by = ${w.root}::uuid
      WHERE organization_id = ${w.org}::uuid AND id = ${accessionId}::uuid`);
    const late = ok(await service.overdueLoans(ctx(w, w.reader)));
    expect(late.map((x) => [x.loan.id, x.problems.map((i) => i.code)])).toEqual([
      [saved.loan.id, ["not_kept"]],
    ]);
  });

  it("who may see and change loans; another organization's loan answers like a missing one", async () => {
    await ready();
    const a = await world();
    const b = await world();
    const saved = ok(
      await service.saveLoan(ctx(a, a.cataloger), null, loanIn(a), { expectedVersion: 0 }),
    );
    expect(
      codes(
        await service.saveLoan(ctx(a, a.reader), null, loanIn(a, { number: "LI-2" }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(ok(await service.listLoans(ctx(a, a.reader))).map((v) => v.loan.id)).toEqual([
      saved.loan.id,
    ]);
    const theirs = await service.readLoan(ctx(b, b.cataloger), saved.loan.id);
    const missing = await service.readLoan(ctx(b, b.cataloger), newRecordId());
    expect(codes(theirs)).toEqual(["unknown_loan"]);
    expect(JSON.stringify(theirs)).toBe(JSON.stringify(missing));
    expect(ok(await service.listLoans(ctx(b, b.cataloger)))).toEqual([]);
    // Another organization's records can't go on a loan.
    expect(
      codes(
        await service.saveLoan(
          ctx(b, b.cataloger),
          null,
          loanIn(b, { items: [{ recordId: a.lantern.id }] }),
          {
            expectedVersion: 0,
          },
        ),
      ),
    ).toEqual(["unknown_record"]);
    expect(
      codes(
        await service.saveLoan(ctx(b, b.cataloger), null, loanIn(b, { agentId: b.lantern.id }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_agent"]);
    // Numbers are unique per direction; in and out are kept apart.
    expect(
      codes(
        await service.saveLoan(ctx(a, a.cataloger), null, loanIn(a, { number: "li-2026-001" }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["duplicate_number"]);
    ok(
      await service.saveLoan(
        ctx(a, a.cataloger),
        null,
        loanOut(a, { number: "LI-2026-001", items: [{ recordId: a.print.id, notSent: true }] }),
        {
          expectedVersion: 0,
        },
      ),
    );
  });

  it("an agreed loan keeps its records, and a record on a loan is kept", async () => {
    await ready();
    const w = await world();
    const saved = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        null,
        loanIn(w, { items: [{ recordId: w.lantern.id }, { recordId: w.print.id }] }),
        { expectedVersion: 0 },
      ),
    );
    expect(
      codes(
        await service.saveLoan(ctx(w, w.cataloger), saved.loan.id, loanIn(w), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["item_removed"]);
    expect(
      codes(
        await service.saveLoan(
          ctx(w, w.cataloger),
          saved.loan.id,
          loanIn(w, {
            status: "declined",
            items: [{ recordId: w.lantern.id }, { recordId: w.print.id }],
          }),
          {
            expectedVersion: 1,
          },
        ),
      ),
    ).toEqual(["status_change_refused"]);
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    expect(codes(await service.deleteRecord(at, w.print.id, { expectedVersion: 1 }))).toContain(
      "on_loan",
    );
    expect(codes(await service.deleteRecord(at, w.lender.id, { expectedVersion: 1 }))).toContain(
      "loan_agent",
    );
  });

  it("two saves racing on one loan: one wins, the other is a conflict", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w), { expectedVersion: 0 }),
    );
    const results = await Promise.all(
      ["2026-06-03", "2026-06-04"].map((movedOn) =>
        service.recordLoanMove(
          ctx(w, w.cataloger),
          saved.loan.id,
          { recordId: w.lantern.id, locationId: p.shelf, movedOn },
          { expectedVersion: 1 },
        ),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.flatMap((r) => codes(r))).toEqual(["version_conflict"]);
    // Only the winner's move was written.
    expect(ok(await service.recordStorage(ctx(w, w.reader), w.lantern.id)).history).toHaveLength(1);
  });
});

// Stage 2 review (W12, 2026-11-30).
describe("review fixes: a loan can't be hidden from its site, and renewals tell nothing", () => {
  /** A second site in `w`'s organization, with an object and an agent on it, and a person on both sites. */
  async function secondSite(w: World) {
    const site = await makeSite(service, w.root, w.org, `Invented annex ${String(count)}`);
    const both = await folks.member(w.org, `both-${String(count)}`);
    await grant(service, w.root, w.org, { userId: both, role: "cataloger", siteId: w.site });
    await grant(service, w.root, w.org, { userId: both, role: "cataloger", siteId: site });
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: site };
    const make = async (kind: "object" | "agent", title: string) =>
      ok(
        await service.createRecord(at, {
          kind,
          ...(kind === "agent" ? { agentType: "organization" } : {}),
          title,
          templateKey: kind === "agent" ? "t-agent" : "t-object",
          fields: {},
        }),
      ).record;
    return {
      site,
      both,
      trunk: await make("object", "Invented annex trunk"),
      agent: await make("agent", "Invented Annex Lender"),
    };
  }

  it("an agreed loan takes no item or lender from a site it didn't already reach", async () => {
    await ready();
    const w = await world();
    const annex = await secondSite(w);
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w), { expectedVersion: 0 }),
    );
    expect(ok(await service.overdueLoans(ctx(w, w.reader))).map((x) => x.loan.id)).toEqual([
      saved.loan.id,
    ]);
    // A cataloger on both sites adds the annex's record, marked as never coming.
    const widened = await service.saveLoan(
      ctx(w, annex.both),
      saved.loan.id,
      loanIn(w, {
        items: [{ recordId: w.lantern.id }, { recordId: annex.trunk.id, notReceived: true }],
      }),
      { expectedVersion: 1 },
    );
    expect(codes(widened)).toEqual(["site_added"]);
    // Nor a lender on the other site (nothing has moved, so core would let the lender change).
    expect(
      codes(
        await service.saveLoan(
          ctx(w, annex.both),
          saved.loan.id,
          loanIn(w, { agentId: annex.agent.id }),
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["site_added"]);
    // The site's own people still see it, late.
    expect(ok(await service.overdueLoans(ctx(w, w.reader))).map((x) => x.loan.id)).toEqual([
      saved.loan.id,
    ]);
    expect(ok(await service.readLoan(ctx(w, w.reader), saved.loan.id)).version).toBe(1);
    // Another record of the same site may still join it, and a new loan may span both sites.
    ok(
      await service.saveLoan(
        ctx(w, annex.both),
        saved.loan.id,
        loanIn(w, { items: [{ recordId: w.lantern.id }, { recordId: w.print.id }] }),
        { expectedVersion: 1 },
      ),
    );
    ok(
      await service.saveLoan(
        ctx(w, annex.both),
        null,
        loanIn(w, {
          number: "LI-2026-002",
          items: [{ recordId: annex.trunk.id, notReceived: true }],
        }),
        { expectedVersion: 0 },
      ),
    );
  });

  it("a renewal naming a loan the person can't see answers exactly like one naming no loan", async () => {
    await ready();
    const w = await world();
    const annex = await secondSite(w);
    // A loan in from the same lender that reaches the annex: the site's cataloger can't see it.
    const hidden = ok(
      await service.saveLoan(
        ctx(w, annex.both),
        null,
        loanIn(w, {
          number: "LI-2026-009",
          items: [{ recordId: w.lantern.id }, { recordId: annex.trunk.id }],
        }),
        { expectedVersion: 0 },
      ),
    );
    expect(codes(await service.readLoan(ctx(w, w.cataloger), hidden.loan.id))).toEqual([
      "unknown_loan",
    ]);
    const renewal = (continuesLoanId: string) =>
      service.saveLoan(
        ctx(w, w.cataloger),
        null,
        loanIn(w, {
          number: "LI-2027-001",
          beginOn: "2026-11-01",
          endOn: "2027-03-31",
          items: [{ recordId: w.lantern.id, continuesLoanId }],
        }),
        { expectedVersion: 0 },
      );
    const theirs = await renewal(hidden.loan.id);
    const missing = await renewal("0b0f8a55-1f0e-4c7b-8d53-7b1c2f6f9a10");
    expect(codes(theirs)).toEqual(["renewal_mismatch"]);
    expect(JSON.stringify(theirs)).toBe(JSON.stringify(missing));
    // With a second problem in the same loan, too.
    const twice = (continuesLoanId: string) =>
      service.saveLoan(
        ctx(w, w.cataloger),
        null,
        loanIn(w, {
          number: "LI-2027-002",
          beginOn: "2026-11-01",
          endOn: "2027-03-31",
          items: [
            { recordId: w.lantern.id, continuesLoanId },
            { recordId: w.print.id, arrivalMoveId: "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f" },
          ],
        }),
        { expectedVersion: 0 },
      );
    const theirsTwice = await twice(hidden.loan.id);
    expect(codes(theirsTwice).sort()).toEqual(["renewal_mismatch", "unknown_move"]);
    expect(JSON.stringify(theirsTwice)).toBe(
      JSON.stringify(await twice("0b0f8a55-1f0e-4c7b-8d53-7b1c2f6f9a10")),
    );
  });

  it("a renewal can't carry an overdue item to a loan that reaches another site", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const annex = await secondSite(w);
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w), { expectedVersion: 0 }),
    );
    ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        saved.loan.id,
        { recordId: w.lantern.id, locationId: p.shelf, movedOn: "2026-06-03" },
        { expectedVersion: 1 },
      ),
    );
    const late = async () => ok(await service.overdueLoans(ctx(w, w.reader))).map((x) => x.loan.id);
    expect(await late()).toEqual([saved.loan.id]);
    const renewal = (items: Record<string, unknown>[]) =>
      service.saveLoan(
        ctx(w, annex.both),
        null,
        loanIn(w, { number: "LI-2027-001", beginOn: "2026-11-01", endOn: "2027-03-31", items }),
        { expectedVersion: 0 },
      );
    const carried = { recordId: w.lantern.id, continuesLoanId: saved.loan.id };
    expect(
      codes(await renewal([carried, { recordId: annex.trunk.id, notReceived: true }])),
    ).toEqual(["site_added"]);
    expect(await late()).toEqual([saved.loan.id]);
    // On the loan's own site, the renewal is taken, and the site's people see the new loan.
    const renewed = ok(await renewal([carried]));
    expect(ok(await service.listLoans(ctx(w, w.reader))).map((v) => v.loan.id)).toContain(
      renewed.loan.id,
    );
  });

  it("a record an agreed loan names keeps its site", async () => {
    await ready();
    const w = await world();
    const annex = await secondSite(w);
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w), { expectedVersion: 0 }),
    );
    const at = { organizationId: w.org, actor: actorOf(annex.both), siteId: w.site };
    for (const record of [w.lender, w.lantern]) {
      const read = ok(await service.readRecord(at, record.id));
      const moved = await service.updateRecord(
        at,
        record.id,
        { ...read.record, siteId: annex.site },
        { expectedVersion: read.version },
      );
      expect(codes(moved)).toEqual(["on_agreed_loan"]);
    }
    expect(ok(await service.overdueLoans(ctx(w, w.reader))).map((x) => x.loan.id)).toEqual([
      saved.loan.id,
    ]);
    // A record on no agreed loan still moves.
    const read = ok(await service.readRecord(at, w.print.id));
    ok(
      await service.updateRecord(
        at,
        w.print.id,
        { ...read.record, siteId: annex.site },
        { expectedVersion: read.version },
      ),
    );
  });
});

describe("condition checks (T-018a: checks against the stored loans, fit-to-move warnings)", () => {
  it("records checks, ties them only to a loan listing the record, and warns before a loan out", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const out = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanOut(w), { expectedVersion: 0 }),
    );
    // Never checked: a warning, not a refusal.
    const read = ok(await service.readLoan(ctx(w, w.reader), out.loan.id));
    expect(read.fitWarnings.map((f) => [f.recordId, f.because])).toEqual([
      [w.print.id, "unchecked"],
    ]);
    const check = {
      recordId: w.print.id,
      checkedOn: "2026-05-30",
      checkedBy: "Invented Conservator",
      condition: "good",
      reason: "loan_out",
      loanId: out.loan.id,
    };
    // A loan that doesn't list the record, or another organization's: refused.
    expect(
      codes(
        await service.recordConditionCheck(ctx(w, w.cataloger), {
          ...check,
          recordId: w.lantern.id,
        }),
      ),
    ).toEqual(["unknown_loan"]);
    expect(codes(await service.recordConditionCheck(ctx(w, w.reader), check))).toEqual([
      "not_permitted",
    ]);
    const made = ok(await service.recordConditionCheck(ctx(w, w.cataloger), check));
    expect(made.recordedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.print.id,
        locationId: p.shelf,
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    const sent = ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        out.loan.id,
        { recordId: w.print.id, locationId: p.borrowerPlace, movedOn: "2026-06-05" },
        { expectedVersion: 1 },
      ),
    );
    expect(sent.fitWarning).toBeNull();
    const after = ok(await service.readLoan(ctx(w, w.reader), out.loan.id));
    expect(after.fitWarnings).toEqual([]);
    expect(after.state.items[0]?.dueBack).toBe("2026-10-31");
    const history = ok(await service.conditionHistory(ctx(w, w.reader), w.print.id));
    expect(history.checks.map((c) => c.id)).toEqual([made.id]);
  });

  it("keeps loans and checks as written, and the public reader reads none of it", async () => {
    await ready();
    const w = await world();
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanIn(w), { expectedVersion: 0 }),
    );
    for (const statement of [
      sql`DELETE FROM public.loans WHERE organization_id = ${w.org}::uuid`,
      sql`DELETE FROM public.loan_versions WHERE organization_id = ${w.org}::uuid`,
      sql`INSERT INTO public.loan_records (organization_id, loan_id, record_id)
          VALUES (${w.org}::uuid, ${saved.loan.id}::uuid, ${w.print.id}::uuid)`,
      sql`UPDATE public.condition_checks SET definition = definition`,
      sql`DELETE FROM public.condition_checks`,
    ]) {
      await expect(s.writer.execute(statement)).rejects.toThrow(/permission denied/);
    }
    // The direction never changes, even by hand.
    await expect(
      s.owner.execute(sql`UPDATE public.loans
        SET definition = jsonb_set(definition, '{direction}', '"out"'), version = version + 1
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toMatchObject({ code: "OC082" });
    // A check's time is the database's.
    const id = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5e";
    const check = {
      id,
      organizationId: w.org,
      recordId: w.print.id,
      checkedOn: "2020-01-01",
      checkedBy: "Invented",
      condition: "good",
      reason: "audit",
      recordedAt: "2020-01-01T00:00:00.000Z",
    };
    await expect(
      s.writer.execute(sql`INSERT INTO public.condition_checks
        (organization_id, id, definition, recorded_by, recorded_at)
        VALUES (${w.org}::uuid, ${id}::uuid, ${JSON.stringify(check)}::jsonb,
                ${w.cataloger}::uuid, '2020-01-01T00:00:00.000Z'::timestamptz)`),
    ).rejects.toMatchObject({ code: "OC085" });
    for (const table of [
      sql`SELECT 1 FROM public.loans`,
      sql`SELECT 1 FROM public.loan_records`,
      sql`SELECT 1 FROM public.loan_versions`,
      sql`SELECT 1 FROM public.condition_checks`,
    ]) {
      await expect(s.reader.rows(table)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("who reads what of a loan (T-076b1, D-196, Q-16)", () => {
  /** A loan out of one record, valued and insured, with a borrower and free text. */
  function valued(w: World): Record<string, unknown> {
    return loanOut(w, {
      valuation: { amount: "2500.00", currency: "USD" },
      insurance: "Invented Mutual policy 77, indemnity applies",
      terms: "Display in a locked case; insured for the full value",
      authorisedBy: "Invented Director",
      authorisedOn: "2026-05-19",
      note: "The borrower asked for a private viewing.",
      purpose: "Invented exhibition",
    });
  }

  const HIDDEN = [
    "agentId",
    "valuation",
    "insurance",
    "terms",
    "authorisedBy",
    "authorisedOn",
    "note",
  ];

  it("a reader sees the dates, items, state and purpose, and none of what only managers read", async () => {
    await ready();
    const w = await world();
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, valued(w), { expectedVersion: 0 }),
    );
    expect(saved.restricted).toBe(false);
    expect(saved.loan).toMatchObject({ valuation: { amount: "2500.00" }, agentId: w.borrower.id });

    const read = ok(await service.readLoan(ctx(w, w.reader), saved.loan.id));
    expect(read.restricted).toBe(true);
    expect(read.loan).toMatchObject({
      id: saved.loan.id,
      number: "LO-2026-001",
      beginOn: "2026-06-01",
      endOn: "2026-10-31",
      status: "agreed",
      purpose: "Invented exhibition",
      restricted: true,
    });
    for (const key of HIDDEN) expect(Object.hasOwn(read.loan, key), key).toBe(false);
    // The state carries a loan too, and it is restricted as well.
    for (const key of HIDDEN) expect(Object.hasOwn(read.state.loan, key), key).toBe(false);
    expect(read.state.items).toHaveLength(1);
    expect(read.state.phase).toBe("agreed");

    const listed = ok(await service.listLoans(ctx(w, w.reader)));
    expect(listed).toHaveLength(1);
    for (const key of HIDDEN) expect(Object.hasOwn(listed[0]?.loan ?? {}, key), key).toBe(false);
    // Nothing anywhere in the reply holds the hidden values.
    const everything = JSON.stringify([read, listed]);
    for (const secret of [
      "2500.00",
      "Invented Mutual",
      "locked case",
      "private viewing",
      "Invented Director",
    ]) {
      expect(everything, secret).not.toContain(secret);
    }
    expect(everything).not.toContain(w.borrower.id);
  });

  it("the history and the overdue list are restricted the same way", async () => {
    await ready();
    const w = await world();
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, valued(w), { expectedVersion: 0 }),
    );
    const changed = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        saved.loan.id,
        { ...valued(w), insurance: "Invented Mutual policy 78" },
        { expectedVersion: 1 },
      ),
    );
    expect(changed.version).toBe(2);
    const versions = ok(await service.loanHistory(ctx(w, w.reader), saved.loan.id));
    expect(versions).toHaveLength(2);
    expect(JSON.stringify(versions)).not.toContain("Invented Mutual");
    expect(JSON.stringify(versions)).not.toContain("2500.00");
    for (const v of versions) expect(Object.hasOwn(v.loan, "valuation")).toBe(false);
    // A manager's history is whole.
    const whole = ok(await service.loanHistory(ctx(w, w.cataloger), saved.loan.id));
    expect(JSON.stringify(whole)).toContain("Invented Mutual policy 77");
    // Past its end and nothing sent: overdue, and restricted for the reader.
    const late = ok(await service.overdueLoans(ctx(w, w.reader)));
    expect(late.map((x) => x.loan.id)).toEqual([saved.loan.id]);
    expect(JSON.stringify(late)).not.toContain("2500.00");
    expect(Object.hasOwn(late[0]?.loan ?? {}, "agentId")).toBe(false);
    const lateForManager = ok(await service.overdueLoans(ctx(w, w.cataloger)));
    expect(lateForManager[0]?.loan).toMatchObject({ valuation: { amount: "2500.00" } });
  });

  it("someone who may edit every record on the loan, and a system manager, read it whole", async () => {
    await ready();
    const w = await world();
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, valued(w), { expectedVersion: 0 }),
    );
    for (const who of [w.cataloger, w.root]) {
      const read = ok(await service.readLoan(ctx(w, who), saved.loan.id));
      expect(read.restricted).toBe(false);
      expect(read.loan).toMatchObject({
        agentId: w.borrower.id,
        insurance: "Invented Mutual policy 77, indemnity applies",
      });
    }
  });

  it("someone who may edit only some of its records reads it restricted", async () => {
    await ready();
    const w = await world();
    const other = await makeSite(service, w.root, w.org, "Invented second site");
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: other };
    const far = ok(
      await service.createRecord(at, {
        kind: "object",
        title: "Invented far medal",
        templateKey: "t-object",
        fields: {},
      }),
    ).record;
    const both = await folks.member(w.org, `both-${String(count)}`);
    await grant(service, w.root, w.org, { userId: both, role: "cataloger", siteId: w.site });
    const half = await folks.member(w.org, `half-${String(count)}`);
    await grant(service, w.root, w.org, { userId: half, role: "cataloger", siteId: w.site });
    await grant(service, w.root, w.org, { userId: half, role: "read_only", siteId: other });
    await grant(service, w.root, w.org, { userId: both, role: "cataloger", siteId: other });
    const saved = ok(
      await service.saveLoan(
        ctx(w, both),
        null,
        { ...valued(w), items: [{ recordId: w.print.id }, { recordId: far.id }] },
        { expectedVersion: 0 },
      ),
    );
    const wholeRead = ok(await service.readLoan(ctx(w, both), saved.loan.id));
    expect(wholeRead.restricted).toBe(false);
    const halfRead = ok(await service.readLoan(ctx(w, half), saved.loan.id));
    expect(halfRead.restricted).toBe(true);
    expect(JSON.stringify(halfRead)).not.toContain("2500.00");
  });

  it("a reader can't save a loan, and a restricted loan can't be saved back as read", async () => {
    await ready();
    const w = await world();
    const saved = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, valued(w), { expectedVersion: 0 }),
    );
    const read = ok(await service.readLoan(ctx(w, w.reader), saved.loan.id));
    const attempt = await service.saveLoan(ctx(w, w.reader), saved.loan.id, read.loan, {
      expectedVersion: 1,
    });
    expect(attempt.ok).toBe(false);
  });
});

describe("a condition check's loan is hidden from someone who can't see the loan (T-076b1)", () => {
  it("shows a check's loanId only to readers who may see that loan", async () => {
    await ready();
    const w = await world();
    const other = await makeSite(service, w.root, w.org, "Invented second site");
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: other };
    const far = ok(
      await service.createRecord(at, {
        kind: "object",
        title: "Invented far medal",
        templateKey: "t-object",
        fields: {},
      }),
    ).record;
    const both = await folks.member(w.org, `checker-${String(count)}`);
    await grant(service, w.root, w.org, { userId: both, role: "cataloger", siteId: w.site });
    await grant(service, w.root, w.org, { userId: both, role: "cataloger", siteId: other });
    const loan = ok(
      await service.saveLoan(
        ctx(w, both),
        null,
        loanOut(w, { items: [{ recordId: w.print.id }, { recordId: far.id }] }),
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.recordConditionCheck(ctx(w, both), {
        recordId: w.print.id,
        checkedOn: "2026-05-25",
        checkedBy: "Invented conservator",
        condition: "good",
        reason: "loan_out",
        fitToMove: true,
        loanId: loan.loan.id,
      }),
    );
    // The reader sees only the first site: the loan reaches a record they can't see.
    const forReader = ok(await service.conditionHistory(ctx(w, w.reader), w.print.id));
    expect(forReader.checks).toHaveLength(1);
    expect(forReader.checks[0]?.condition).toBe("good");
    expect(Object.hasOwn(forReader.checks[0] ?? {}, "loanId")).toBe(false);
    expect(JSON.stringify(forReader)).not.toContain(loan.loan.id);
    // Someone who may see the whole loan reads the loan it was made for.
    const forBoth = ok(await service.conditionHistory(ctx(w, both), w.print.id));
    expect(forBoth.checks[0]?.loanId).toBe(loan.loan.id);
  });

  it("shows it to a reader who may view every record on the loan", async () => {
    await ready();
    const w = await world();
    const loan = ok(
      await service.saveLoan(ctx(w, w.cataloger), null, loanOut(w), { expectedVersion: 0 }),
    );
    ok(
      await service.recordConditionCheck(ctx(w, w.cataloger), {
        recordId: w.print.id,
        checkedOn: "2026-05-25",
        checkedBy: "Invented conservator",
        condition: "good",
        reason: "loan_out",
        fitToMove: true,
        loanId: loan.loan.id,
      }),
    );
    const read = ok(await service.conditionHistory(ctx(w, w.reader), w.print.id));
    expect(read.checks[0]?.loanId).toBe(loan.loan.id);
  });
});

describe("a fit-to-move warning never names a loan the reader may not see (T-076b1)", () => {
  it("drops the loan a warning's check was made for when it is another, unseen loan", async () => {
    await ready();
    const w = await world();
    const other = await makeSite(service, w.root, w.org, "Invented second site");
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: other };
    const far = ok(
      await service.createRecord(at, {
        kind: "object",
        title: "Invented far medal",
        templateKey: "t-object",
        fields: {},
      }),
    ).record;
    const both = await folks.member(w.org, `warn-${String(count)}`);
    await grant(service, w.root, w.org, { userId: both, role: "cataloger", siteId: w.site });
    await grant(service, w.root, w.org, { userId: both, role: "cataloger", siteId: other });
    const first = ok(
      await service.saveLoan(ctx(w, both), null, loanOut(w), { expectedVersion: 0 }),
    );
    const hidden = ok(
      await service.saveLoan(
        ctx(w, both),
        null,
        loanOut(w, {
          number: "LO-2026-002",
          items: [{ recordId: w.print.id }, { recordId: far.id }],
        }),
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.recordConditionCheck(ctx(w, both), {
        recordId: w.print.id,
        checkedOn: "2026-05-25",
        checkedBy: "Invented conservator",
        condition: "needs_conservation",
        reason: "loan_out",
        fitToMove: false,
        loanId: hidden.loan.id,
      }),
    );
    const read = ok(await service.readLoan(ctx(w, w.reader), first.loan.id));
    expect(read.fitWarnings).toHaveLength(1);
    expect(read.fitWarnings[0]?.because).toBe("unfit");
    expect(JSON.stringify(read)).not.toContain(hidden.loan.id);
    // Someone who may see both loans reads the link.
    const full = ok(await service.readLoan(ctx(w, both), first.loan.id));
    expect(full.fitWarnings[0]?.check?.loanId).toBe(hidden.loan.id);
    // Nor does sending the item out, to someone who may change only the first (S-1792).
    const p = await places(w);
    const sent = ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        first.loan.id,
        { recordId: w.print.id, locationId: p.borrowerPlace, movedOn: "2026-06-01" },
        { expectedVersion: 1 },
      ),
    );
    expect(sent.fitWarning?.because).toBe("unfit");
    expect(JSON.stringify(sent)).not.toContain(hidden.loan.id);
  });
});

describe("renewing a loan in, and the accessions an item may be kept by (T-076b2b)", () => {
  /** A loan in with both records here: the lantern (the lender's L-9) and the print. */
  async function borrowed(w: World, p: Places): Promise<string> {
    const saved = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        null,
        loanIn(w, {
          purpose: "Invented exhibition",
          terms: "Keep it dry",
          insurance: "Invented Mutual 77",
          valuation: { amount: "250.00", currency: "USD" },
          authorisedBy: "The old board",
          note: "An old note",
          items: [{ recordId: w.lantern.id, lenderNumber: "L-9" }, { recordId: w.print.id }],
        }),
        { expectedVersion: 0 },
      ),
    );
    for (const [recordId, expectedVersion] of [
      [w.lantern.id, 1],
      [w.print.id, 2],
    ] as const) {
      ok(
        await service.recordLoanMove(
          ctx(w, w.cataloger),
          saved.loan.id,
          { recordId, locationId: p.shelf, movedOn: "2026-06-03" },
          { expectedVersion },
        ),
      );
    }
    return saved.loan.id;
  }
  const renewal = (over: Record<string, unknown> = {}) => ({
    number: "LI-2027-001",
    beginOn: "2026-11-01",
    endOn: "2999-10-31",
    agreedOn: "2026-10-20",
    ...over,
  });

  it("makes a new agreed loan that continues the old one, and settles the old one's item", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const id = await borrowed(w, p);
    const made = ok(
      await service.renewLoan(
        ctx(w, w.cataloger),
        id,
        renewal({ recordIds: [w.lantern.id], authorisedBy: "The new board", terms: null }),
        { expectedVersion: 3 },
      ),
    );
    expect(made.loan).toEqual({
      id: made.loan.id,
      organizationId: w.org,
      direction: "in",
      number: "LI-2027-001",
      agentId: w.lender.id,
      beginOn: "2026-11-01",
      endOn: "2999-10-31",
      status: "agreed",
      statusOn: "2026-10-20",
      // Carried over, but for the terms dropped and who authorised it.
      purpose: "Invented exhibition",
      insurance: "Invented Mutual 77",
      valuation: { amount: "250.00", currency: "USD" },
      authorisedBy: "The new board",
      authorisedOn: "2026-10-20",
      items: [{ recordId: w.lantern.id, continuesLoanId: id, lenderNumber: "L-9" }],
    });
    expect(made.state.phase).toBe("on_loan");
    const old = ok(await service.readLoan(ctx(w, w.cataloger), id));
    // The old loan is as it was, its lantern settled and its print still owed.
    expect(old.version).toBe(3);
    expect(old.state.items.map((i) => i.settledBy)).toEqual(["renewed", null]);
    expect(ok(await service.overdueLoans(ctx(w, w.reader))).map((s) => s.loan.id)).toEqual([id]);
    // The lantern can't be renewed from the old loan again, though its version is the same.
    const again = await service.renewLoan(
      ctx(w, w.cataloger),
      id,
      renewal({ number: "LI-2027-002", recordIds: [w.lantern.id] }),
      { expectedVersion: 3 },
    );
    expect(codes(again)).toEqual(["not_open"]);
    // Left out, recordIds is everything still open: only the print now.
    const rest = ok(
      await service.renewLoan(ctx(w, w.cataloger), id, renewal({ number: "LI-2027-002" }), {
        expectedVersion: 3,
      }),
    );
    expect(rest.loan.items.map((i) => i.recordId)).toEqual([w.print.id]);
    expect(ok(await service.readLoan(ctx(w, w.cataloger), id)).state.phase).toBe("renewed");
    expect(
      codes(
        await service.renewLoan(ctx(w, w.cataloger), id, renewal({ number: "LI-3" }), {
          expectedVersion: 3,
        }),
      ),
    ).toEqual(["nothing_to_renew"]);
  });

  it("refuses a renewal that isn't one, and saves nothing", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const id = await borrowed(w, p);
    const tryIt = async (r: unknown, expectedVersion = 3, who = w.cataloger) =>
      codes(await service.renewLoan(ctx(w, who), id, r, { expectedVersion }));
    expect(await tryIt(renewal(), 2)).toEqual(["version_conflict"]);
    expect(await tryIt(renewal(), 0)).toEqual(["invalid_version"]);
    expect(await tryIt(renewal({ endOn: "2026-10-31" }))).toEqual(["not_later"]);
    expect(await tryIt({ number: "LI-5", beginOn: "2026-11-01" })).toContain("invalid_date");
    expect(await tryIt(renewal({ number: "LI-2026-001" }))).toEqual(["duplicate_number"]);
    expect(await tryIt(renewal({ recordIds: [] }))).toEqual(["required"]);
    expect(await tryIt(renewal({ recordIds: [w.lender.id] }))).toEqual(["not_open"]);
    expect(await tryIt(renewal({ agentId: w.borrower.id }))).toEqual(["invalid_request"]);
    expect(await tryIt(renewal(), 3, w.reader)).toEqual(["not_permitted"]);
    expect(ok(await service.listLoans(ctx(w, w.cataloger)))).toHaveLength(1);
    const asked = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        null,
        loanIn(w, { number: "LI-9", status: "requested" }),
        { expectedVersion: 0 },
      ),
    );
    expect(
      codes(
        await service.renewLoan(ctx(w, w.cataloger), asked.loan.id, renewal(), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["not_agreed"]);
  });

  it("a reader who can't see the loan it continues isn't told of it", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    // The earlier loan also names a record of another site, which the reader can't see.
    const far = await makeSite(service, w.root, w.org, "Invented annex");
    const trunk = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(w.root), siteId: far },
        { kind: "object", title: "Invented trunk", templateKey: "t-object", fields: {} },
      ),
    ).record;
    const wide = ok(
      await service.saveLoan(
        ctx(w, w.root),
        null,
        loanIn(w, { items: [{ recordId: w.lantern.id }, { recordId: trunk.id }] }),
        { expectedVersion: 0 },
      ),
    ).loan.id;
    ok(
      await service.recordLoanMove(
        ctx(w, w.root),
        wide,
        { recordId: w.lantern.id, locationId: p.shelf, movedOn: "2026-06-03" },
        { expectedVersion: 1 },
      ),
    );
    const made = ok(
      await service.renewLoan(ctx(w, w.root), wide, renewal({ endOn: "2026-11-30" }), {
        expectedVersion: 2,
      }),
    );
    const id = made.loan.id;
    const reader = ctx(w, w.reader);
    const seen = [
      ok(await service.readLoan(reader, id)),
      ok(await service.listLoans(reader)),
      ok(await service.loanHistory(reader, id)),
      ok(await service.overdueLoans(reader)),
    ];
    for (const reply of seen) {
      expect(JSON.stringify(reply)).toContain(id);
      expect(JSON.stringify(reply)).not.toContain(wide);
    }
    // Someone who sees both is told; so is a reader of a loan that is all theirs.
    expect(JSON.stringify(ok(await service.readLoan(ctx(w, w.root), id)))).toContain(wide);
    const own = await world();
    const mine = await borrowed(own, await places(own));
    const next = ok(
      await service.renewLoan(ctx(own, own.cataloger), mine, renewal(), { expectedVersion: 3 }),
    );
    const read = ok(await service.readLoan(ctx(own, own.reader), next.loan.id));
    expect(read.restricted).toBe(true);
    expect(read.state.items.map((i) => i.continues)).toEqual([mine, mine]);
    // The lender's own number may say who lent, so it stays hidden here too.
    expect(JSON.stringify(read)).not.toContain("L-9");
  });

  it("two renewals racing: one is made, the other finds nothing left", async () => {
    await ready();
    const w = await world();
    const id = await borrowed(w, await places(w));
    const both = await Promise.all(
      ["LI-A", "LI-B"].map((number) =>
        service.renewLoan(ctx(w, w.cataloger), id, renewal({ number }), { expectedVersion: 3 }),
      ),
    );
    expect(both.map((r) => r.ok).sort()).toEqual([false, true]);
    expect(both.flatMap(codes)).toEqual(["nothing_to_renew"]);
  });

  it("lists the accessions naming an item to someone with Donor relations who may change the loan", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const id = await borrowed(w, await places(w));
    const accession = async (accessionId: string, number: string, records: string[]) =>
      s.owner.execute(sql`INSERT INTO public.accessions
        (organization_id, id, definition, number_key, created_by, updated_by)
        VALUES (${w.org}::uuid, ${accessionId}::uuid,
                ${JSON.stringify({
                  id: accessionId,
                  organizationId: w.org,
                  number: { type: "accession", value: number },
                  receivedOn: "2026-09-01",
                  sourceAgent: { recordId: w.lender.id, label: "Invented donor" },
                  deedStatus: "signed",
                  records: records.map((recordId) => ({ recordId })),
                })}::jsonb, ${number}, ${w.root}::uuid, ${w.root}::uuid)`);
    const mine = "7b8f0f7e-2b1c-4c3d-9e8f-1a2b3c4d5e6f";
    await accession(mine, "2026.001", [w.lantern.id]);
    await accession("8b8f0f7e-2b1c-4c3d-9e8f-1a2b3c4d5e6f", "2026.002", [w.print.id]);
    const choices = (who: UserId, loanId: unknown = id, recordId: unknown = w.lantern.id) =>
      service.loanKeepChoices(ctx(w, who), loanId, recordId);
    // Its number and day, never who gave it.
    expect(ok(await choices(w.root))).toEqual([
      { accessionId: mine, number: "2026.001", receivedOn: "2026-09-01" },
    ]);
    // A cataloger without Donor relations, and a reader, are refused.
    expect(codes(await choices(w.cataloger))).toEqual(["not_permitted"]);
    expect(codes(await choices(w.reader))).toEqual(["not_permitted"]);
    // With Donor relations as well, the cataloger sees them.
    await grant(service, w.root, w.org, {
      userId: w.cataloger,
      role: "donor_relations",
      siteId: w.site,
    });
    expect(ok(await choices(w.cataloger))).toHaveLength(1);
    // A record not on the loan, and another organization's loan.
    expect(codes(await choices(w.root, id, w.borrower.id))).toEqual(["unknown_record"]);
    const theirs = await service.loanKeepChoices(ctx(other, other.root), id, w.lantern.id);
    expect(codes(theirs)).toEqual(["unknown_loan"]);
    // Donor relations on another site only: the accessions of this one aren't listed.
    const far = await makeSite(service, w.root, w.org, "Invented far site");
    const split = await folks.member(w.org, `split-${w.org}`);
    await grant(service, w.root, w.org, { userId: split, role: "cataloger", siteId: w.site });
    await grant(service, w.root, w.org, { userId: split, role: "donor_relations", siteId: far });
    expect(ok(await choices(split))).toEqual([]);
  });
});

describe("extending and renewing a loan out (T-076b3, D-830)", () => {
  /** A loan out of the lantern and the print, both housed here first; the lantern sent. */
  async function lent(w: World, p: Places): Promise<string> {
    for (const recordId of [w.lantern.id, w.print.id]) {
      ok(
        await service.recordMove(ctx(w, w.cataloger), {
          recordId,
          locationId: p.shelf,
          movedOn: "2026-01-05",
          reason: "placement",
        }),
      );
    }
    const saved = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        null,
        loanOut(w, {
          purpose: "Invented exhibition",
          insurance: "Invented Mutual 77",
          items: [{ recordId: w.lantern.id }, { recordId: w.print.id }],
        }),
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        saved.loan.id,
        { recordId: w.lantern.id, locationId: p.borrowerPlace, movedOn: "2026-06-03" },
        { expectedVersion: 1 },
      ),
    );
    return saved.loan.id;
  }
  const later = (over: Record<string, unknown> = {}) => ({
    endOn: "2999-03-31",
    agreedOn: "2026-10-20",
    ...over,
  });
  const renewal = (over: Record<string, unknown> = {}) => ({
    number: "LO-2027-001",
    beginOn: "2026-11-01",
    endOn: "2999-10-31",
    agreedOn: "2026-10-20",
    ...over,
  });
  const movesOf = async (w: World, id: string) =>
    ok(await service.recordStorage(ctx(w, w.cataloger), id as never)).history;

  it("extends the loan and each item away in one save", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const id = await lent(w, p);
    expect(ok(await service.overdueLoans(ctx(w, w.reader))).map((s) => s.loan.id)).toEqual([id]);
    const done = ok(
      await service.extendLoan(ctx(w, w.cataloger), id, later({ note: "Asked by letter" }), {
        expectedVersion: 2,
      }),
    );
    // Only the lantern is away; the print is covered by the later end.
    expect(done.moves).toHaveLength(1);
    expect(done.moves[0]).toMatchObject({
      recordId: w.lantern.id,
      locationId: p.borrowerPlace,
      movedOn: "2026-10-20",
      reason: "loan_out",
      expectedReturnOn: "2999-03-31",
      note: "Asked by letter",
    });
    expect(done.loan.version).toBe(3);
    expect(done.loan.loan.endOn).toBe("2999-03-31");
    expect(done.loan.state.items[0]).toMatchObject({
      out: true,
      dueBack: "2999-03-31",
      dueMatchesLoan: true,
    });
    expect(await movesOf(w, w.lantern.id)).toHaveLength(3);
    expect(await movesOf(w, w.print.id)).toHaveLength(1);
    expect(ok(await service.overdueLoans(ctx(w, w.reader)))).toEqual([]);
    // The move is no stray: the loan explains it.
    expect(ok(await service.unexplainedLoanMoves(ctx(w, w.root))).loanOutMoves).toEqual([]);
    // It still comes home on the same loan.
    const back = ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        id,
        { recordId: w.lantern.id, locationId: p.shelf, movedOn: "2026-11-15" },
        { expectedVersion: 3 },
      ),
    );
    expect(back.move.reason).toBe("return");
    expect(back.loan.state.items[0]?.settledBy).toBe("returned");
  });

  it("puts right an end date moved without the move log", async () => {
    await ready();
    const w = await world();
    const id = await lent(w, await places(w));
    const read = ok(await service.readLoan(ctx(w, w.cataloger), id));
    const edited = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        id,
        loanOut(w, { endOn: "2999-03-31", items: read.loan.items }),
        { expectedVersion: 2 },
      ),
    );
    expect(edited.state.items[0]?.dueMatchesLoan).toBe(false);
    const done = ok(
      await service.extendLoan(ctx(w, w.cataloger), id, later(), { expectedVersion: 3 }),
    );
    expect(done.loan.state.items[0]?.dueMatchesLoan).toBe(true);
    // Now nothing is behind: the same end again is no extension.
    expect(
      codes(await service.extendLoan(ctx(w, w.cataloger), id, later(), { expectedVersion: 4 })),
    ).toEqual(["not_later"]);
  });

  it("refuses what isn't an extension, and then neither the loan nor a move is saved", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const p = await places(w);
    const id = await lent(w, p);
    const tryIt = async (e: unknown, expectedVersion = 2, who = w.cataloger) =>
      codes(await service.extendLoan(ctx(w, who), id, e, { expectedVersion }));
    expect(await tryIt(later(), 1)).toEqual(["version_conflict"]);
    expect(await tryIt(later({ endOn: "2026-10-01" }))).toEqual(["not_later"]);
    expect(await tryIt({ agreedOn: "2026-10-20" })).toEqual(["invalid_date"]);
    expect(await tryIt({ endOn: "2999-03-31" })).toEqual(["invalid_date"]);
    expect(await tryIt(later({ agreedOn: "2026-06-01" }))).toEqual(["before_last_move"]);
    expect(await tryIt(later({ agreedOn: "2998-01-01" }))).toEqual(["future_move"]);
    expect(await tryIt(later({ items: [] }))).toEqual(["invalid_request"]);
    expect(await tryIt(later(), 2, w.reader)).toEqual(["not_permitted"]);
    // Another organization's loan answers like a missing one, for both steps.
    for (const step of [
      service.extendLoan(ctx(other, other.root), id, later(), { expectedVersion: 2 }),
      service.renewLoan(ctx(other, other.root), id, renewal(), { expectedVersion: 2 }),
    ]) {
      expect(await step).toEqual(
        await service.extendLoan(ctx(other, other.root), newRecordId(), later(), {
          expectedVersion: 2,
        }),
      );
    }
    expect(ok(await service.readLoan(ctx(w, w.cataloger), id)).version).toBe(2);
    expect(await movesOf(w, w.lantern.id)).toHaveLength(2);
    // A loan in is renewed, not extended here.
    const borrowed = ok(
      await service.saveLoan(
        ctx(w, w.cataloger),
        null,
        loanIn(w, { items: [{ recordId: w.print.id }] }),
        { expectedVersion: 0 },
      ),
    );
    expect(
      codes(
        await service.extendLoan(ctx(w, w.cataloger), borrowed.loan.id, later(), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["not_a_loan_out"]);
  });

  it("never saves half an extension: an item sent on to a second place refuses it all", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const id = await lent(w, p);
    const annex = ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        null,
        { kind: "external", name: "Invented museum annex", agentId: w.borrower.id },
        { expectedVersion: 0 },
      ),
    ).location.id;
    ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        id,
        { recordId: w.print.id, locationId: p.borrowerPlace, movedOn: "2026-06-04" },
        { expectedVersion: 2 },
      ),
    );
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.print.id,
        locationId: annex,
        movedOn: "2026-07-01",
        reason: "loan_out",
        expectedReturnOn: "2026-10-31",
      }),
    );
    const refused = await service.extendLoan(ctx(w, w.cataloger), id, later(), {
      expectedVersion: 3,
    });
    expect(codes(refused)).toEqual(["due_unchanged"]);
    // The lantern, which could have been dated, wasn't.
    expect(await movesOf(w, w.lantern.id)).toHaveLength(2);
    expect(ok(await service.readLoan(ctx(w, w.cataloger), id)).loan.endOn).toBe("2026-10-31");
  });

  it("renews it as a new loan to the same borrower, dated in the move log", async () => {
    await ready();
    const w = await world();
    const p = await places(w);
    const id = await lent(w, p);
    // The print never left, so it can't be renewed; left out, only the lantern goes on.
    expect(
      codes(
        await service.renewLoan(ctx(w, w.cataloger), id, renewal({ recordIds: [w.print.id] }), {
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["not_open"]);
    const made = ok(
      await service.renewLoan(ctx(w, w.cataloger), id, renewal(), { expectedVersion: 2 }),
    );
    expect(made.loan).toMatchObject({
      direction: "out",
      agentId: w.borrower.id,
      purpose: "Invented exhibition",
      insurance: "Invented Mutual 77",
      items: [{ recordId: w.lantern.id, continuesLoanId: id }],
    });
    expect(made.state.phase).toBe("on_loan");
    expect(made.state.items[0]).toMatchObject({ dueBack: "2999-10-31", dueMatchesLoan: true });
    const moves = await movesOf(w, w.lantern.id);
    expect(moves.map((m) => m.reason)).toEqual(["placement", "loan_out", "loan_out"]);
    const old = ok(await service.readLoan(ctx(w, w.cataloger), id));
    expect(old.version).toBe(2);
    expect(old.state.items.map((i) => i.settledBy)).toEqual(["renewed", null]);
    expect(ok(await service.unexplainedLoanMoves(ctx(w, w.root))).loanOutMoves).toEqual([]);
    // The renewed loan judges no fit to travel: nothing travels.
    expect(ok(await service.readLoan(ctx(w, w.cataloger), made.loan.id)).fitWarnings).toEqual([]);
    // Extended, then home, on the new loan.
    const more = ok(
      await service.extendLoan(
        ctx(w, w.cataloger),
        made.loan.id,
        later({ endOn: "2999-12-31", agreedOn: "2026-11-05" }),
        { expectedVersion: 1 },
      ),
    );
    expect(more.loan.state.items[0]?.dueBack).toBe("2999-12-31");
    expect(ok(await service.unexplainedLoanMoves(ctx(w, w.root))).loanOutMoves).toEqual([]);
    const back = ok(
      await service.recordLoanMove(
        ctx(w, w.cataloger),
        made.loan.id,
        { recordId: w.lantern.id, locationId: p.shelf, movedOn: "2026-11-15" },
        { expectedVersion: 2 },
      ),
    );
    expect(back.loan.state.phase).toBe("returned");
  });

  it("an item marked possibly NAGPRA-related stays away longer only with a consent", async () => {
    await ready();
    const w = await world();
    const id = await lent(w, await places(w));
    ok(await service.setNagpraSettings(ctx(w, w.root), { enabled: true }));
    ok(
      await service.setNagpraMark(ctx(w, w.root), w.lantern.id, {
        mark: { category: "undetermined" },
      }),
    );
    const extended = await service.extendLoan(ctx(w, w.cataloger), id, later(), {
      expectedVersion: 2,
    });
    const renewed = await service.renewLoan(ctx(w, w.cataloger), id, renewal(), {
      expectedVersion: 2,
    });
    expect([codes(extended), codes(renewed)]).toEqual([
      ["nagpra_consent_needed"],
      ["nagpra_consent_needed"],
    ]);
    expect(await movesOf(w, w.lantern.id)).toHaveLength(2);
  });

  it("a renewal refused for its number leaves no move behind", async () => {
    await ready();
    const w = await world();
    const id = await lent(w, await places(w));
    expect(
      codes(
        await service.renewLoan(ctx(w, w.cataloger), id, renewal({ number: "LO-2026-001" }), {
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["duplicate_number"]);
    expect(await movesOf(w, w.lantern.id)).toHaveLength(2);
  });
});

describe("a condition check on its own (S-1791)", () => {
  it("naming no loan waits for no storage save, and reads only its own record's checks", async () => {
    await ready();
    const w = await world();
    const check = (recordId: string) =>
      service.recordConditionCheck(ctx(w, w.cataloger), {
        recordId,
        checkedOn: "2026-05-25",
        checkedBy: "Invented conservator",
        condition: "good",
        reason: "routine",
        fitToMove: true,
      });
    // Someone else's move or loan is being saved meanwhile.
    await s.owner.transaction(async (tx) => {
      await lockStorage(tx, w.org, "exclusive");
      const first = await Promise.race([
        check(w.print.id),
        new Promise<undefined>((r) => {
          setTimeout(() => {
            r(undefined);
          }, 5_000);
        }),
      ]);
      expect(first?.ok).toBe(true);
    });
    ok(await check(w.lantern.id));
    const mine = await readConditionChecks(s.owner, w.org, [w.print.id]);
    expect(mine.map((c) => (c as { recordId: string }).recordId)).toEqual([w.print.id]);
    expect(
      ok(await service.conditionHistory(ctx(w, w.reader), w.print.id)).checks.map(
        (c) => c.recordId,
      ),
    ).toEqual([w.print.id]);
  });
});
