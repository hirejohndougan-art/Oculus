// Deaccessioning through the service (T-146a, D-339), over a fresh
// database as the writer role: proposing, the second person's approval or
// a board decision, the checks before approval (open exhibitions, deed
// restrictions), completion only once the records are withdrawn, a
// deaccessioned record never published again, who may take each step, and
// the database's own guards. Every person, site and record is invented.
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
import { deaccessionNumberKey } from "@oculus/core/deaccessions";
import { updateDeaccession } from "@oculus/db/on-demand";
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
    const role = `oculus_t146a_writer_${newRecordId().slice(0, 8)}`;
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
  reviewer: UserId;
  reviewer2: UserId;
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
      fields: [field("note", "text"), field("rights", "rights")],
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
  const reviewer = await person("reviewer", "reviewer", s1);
  const reviewer2 = await person("reviewer2", "reviewer", s1);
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
    reviewer,
    reviewer2,
    reader1,
    reader2,
    lantern: await make(s1, {
      kind: "object",
      title: "Invented lantern",
      fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
    }),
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

const proposal = (w: World, extra: Record<string, unknown> = {}) => ({
  number: "D-2026-1",
  status: "proposed",
  recordIds: [w.lantern],
  reason: "duplicate",
  reasonNote: "A second lantern of the same make, in worse condition.",
  proposedOn: "2026-12-01",
  donorNotice: "not_needed",
  ...extra,
});

const today = "2026-12-07";

async function stateOf(w: World, id: RecordId): Promise<string> {
  const [row] = await s.owner.rows<{ workflow_state: string }>(sql`
    SELECT workflow_state FROM public.records
    WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`);
  return row?.workflow_state ?? "missing";
}

describe("deaccessions (T-146a)", () => {
  it("is proposed, approved by a second person, disposed of and completed once withdrawn; the record is never published again", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.reviewer, w.s1);
    const r2 = at(w.org, w.reviewer2, w.s1);
    ok(await service.publish(at(w.org, folks.root), w.lantern, { expectedVersion: 1 }));
    const made = ok(await service.saveDeaccession(c, null, proposal(w), { expectedVersion: 0 }));
    expect(made.version).toBe(1);
    expect(made.deaccession.proposedBy).toBe(w.reviewer);
    expect(made.checks?.[0]).toMatchObject({ recordId: w.lantern, published: true });
    const id = made.deaccession.id;
    const base = { ...proposal(w), proposedBy: w.reviewer };
    // The proposer can't be the second person.
    expect(
      codes(
        await service.saveDeaccession(
          c,
          id,
          {
            ...base,
            status: "approved",
            approval: { kind: "person", by: w.reviewer, approvedOn: today },
          },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["second_person"]);
    // Nor record an approval in someone else's name.
    expect(
      codes(
        await service.saveDeaccession(
          r2,
          id,
          {
            ...base,
            status: "approved",
            approval: { kind: "person", by: w.reviewer, approvedOn: today },
          },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["not_allowed"]);
    const approval = { kind: "person", by: w.reviewer2, approvedOn: today };
    const approved = ok(
      await service.saveDeaccession(
        r2,
        id,
        { ...base, status: "approved", approval },
        {
          expectedVersion: 1,
        },
      ),
    );
    expect(approved.version).toBe(2);
    // What was approved is fixed.
    expect(
      codes(
        await service.saveDeaccession(
          c,
          id,
          { ...base, status: "approved", approval, recordIds: [w.lantern, w.ledger] },
          { expectedVersion: 2 },
        ),
      ),
    ).toEqual(["fixed"]);
    const disposal = { method: "transfer", recipient: "Invented County Museum", disposedOn: today };
    const done = { ...base, status: "completed", approval, disposal, completedOn: today };
    // Still published: withdraw first.
    expect(codes(await service.saveDeaccession(c, id, done, { expectedVersion: 2 }))).toEqual([
      "withdraw_first",
    ]);
    ok(await service.withdraw(at(w.org, folks.root), w.lantern, { expectedVersion: 2 }));
    const completed = ok(await service.saveDeaccession(c, id, done, { expectedVersion: 2 }));
    expect(completed.deaccession.status).toBe("completed");
    // Final.
    expect(
      codes(
        await service.saveDeaccession(c, id, { ...done, notes: "Later." }, { expectedVersion: 3 }),
      ),
    ).toEqual(["final"]);
    // Never published again, by the service or by hand.
    expect(
      codes(await service.publish(at(w.org, folks.root), w.lantern, { expectedVersion: 3 })),
    ).toContain("deaccessioned");
    expect(await stateOf(w, w.lantern)).toBe("withdrawn");
    await expect(
      s.writer.execute(sql`UPDATE public.records SET workflow_state = 'published'
        WHERE organization_id = ${w.org}::uuid AND id = ${w.lantern}::uuid`),
    ).rejects.toThrow();
    // Nor deaccessioned twice, nor deleted.
    expect(
      codes(
        await service.saveDeaccession(c, null, proposal(w, { number: "D-2026-2" }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["in_another_deaccession"]);
    expect(ok(await service.deaccessionHistory(c, id)).map((v) => v.deaccession.status)).toEqual([
      "proposed",
      "approved",
      "completed",
    ]);
    expect(ok(await service.recordDeaccessions(c, w.lantern)).map((v) => v.deaccession.id)).toEqual(
      [id],
    );
  });

  it("takes a board decision with its date and minute, recorded by someone other than the proposer", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.reviewer, w.s1);
    const r2 = at(w.org, w.reviewer2, w.s1);
    const made = ok(await service.saveDeaccession(c, null, proposal(w), { expectedVersion: 0 }));
    const base = { ...proposal(w), proposedBy: w.reviewer };
    const board = (by: UserId, extra: Record<string, unknown> = {}) => ({
      ...base,
      status: "approved",
      approval: { kind: "board", by, decidedOn: today, ...extra },
    });
    expect(
      codes(
        await service.saveDeaccession(r2, made.deaccession.id, board(w.reviewer2), {
          expectedVersion: 1,
        }),
      ),
    ).toContain("required");
    // The proposer may record the board's decision only with its minute (S-311, D-464).
    expect(
      codes(
        await service.saveDeaccession(c, made.deaccession.id, board(w.reviewer), {
          expectedVersion: 1,
        }),
      ),
    ).toContain("required");
    // Nor may someone else change what was proposed, then approve it.
    expect(
      codes(
        await service.saveDeaccession(
          r2,
          made.deaccession.id,
          { ...base, recordIds: [w.ledger] },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["proposer_only"]);
    await expect(
      s.writer.execute(sql`UPDATE public.deaccessions
        SET definition = ${JSON.stringify({ ...made.deaccession, reason: "hazardous" })}::jsonb,
            version = version + 1, updated_by = ${w.reviewer2}::uuid
        WHERE organization_id = ${w.org}::uuid AND id = ${made.deaccession.id}::uuid`),
    ).rejects.toThrow(/proposed/);
    // The approving save can't swap what was proposed.
    expect(
      codes(
        await service.saveDeaccession(
          r2,
          made.deaccession.id,
          { ...board(w.reviewer2, { minute: "Minutes 2026-12, item 4" }), recordIds: [w.ledger] },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["fixed"]);
    const approved = ok(
      await service.saveDeaccession(
        r2,
        made.deaccession.id,
        board(w.reviewer2, { minute: "Minutes 2026-12, item 4" }),
        { expectedVersion: 1 },
      ),
    );
    expect(approved.deaccession.status).toBe("approved");
    // A reader sees that it exists and why, not the case, approval or notes.
    const seen = ok(await service.readDeaccession(at(w.org, w.reader1), made.deaccession.id));
    expect(seen.deaccession.reasonNote).toBeUndefined();
    expect(seen.deaccession.approval).toBeUndefined();
    expect(seen.checks).toBeUndefined();
    expect(JSON.stringify(seen)).not.toContain("worse condition");
    // Nor through the history or the record's list (review of T-146a).
    const reader = at(w.org, w.reader1);
    expect(
      JSON.stringify(ok(await service.deaccessionHistory(reader, made.deaccession.id))),
    ).not.toContain("worse condition");
    expect(JSON.stringify(ok(await service.recordDeaccessions(reader, w.lantern)))).not.toContain(
      "worse condition",
    );
  });

  it("lets the proposer record the board's decision, with its day and minute; the history names them as both (S-311, D-464)", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.reviewer, w.s1);
    const made = ok(await service.saveDeaccession(c, null, proposal(w), { expectedVersion: 0 }));
    const id = made.deaccession.id;
    const base = { ...proposal(w), proposedBy: w.reviewer, status: "approved" };
    // Still never as the second person.
    expect(
      codes(
        await service.saveDeaccession(
          c,
          id,
          { ...base, approval: { kind: "person", by: w.reviewer, approvedOn: today } },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["second_person"]);
    // Nor without the meeting's day.
    expect(
      codes(
        await service.saveDeaccession(
          c,
          id,
          {
            ...base,
            approval: { kind: "board", by: w.reviewer, minute: "Minutes 2026-12, item 4" },
          },
          { expectedVersion: 1 },
        ),
      ),
    ).toContain("required");
    // The database holds the same rule for every writer.
    const direct = (approval: Record<string, unknown>) =>
      s.writer.execute(sql`UPDATE public.deaccessions
        SET definition = ${JSON.stringify({ ...made.deaccession, status: "approved", approval })}::jsonb,
            version = version + 1, updated_by = ${w.reviewer}::uuid
        WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`);
    await expect(direct({ kind: "person", by: w.reviewer, approvedOn: today })).rejects.toThrow(
      /day and minute/,
    );
    await expect(
      direct({ kind: "board", by: w.reviewer, decidedOn: today, minute: "  " }),
    ).rejects.toThrow(/day and minute/);
    await expect(
      direct({ kind: "board", by: w.reviewer, minute: "Minutes 2026-12, item 4" }),
    ).rejects.toThrow(/day and minute/);
    const approved = ok(
      await service.saveDeaccession(
        c,
        id,
        {
          ...base,
          approval: {
            kind: "board",
            by: w.reviewer,
            decidedOn: today,
            minute: "Minutes 2026-12, item 4",
          },
        },
        { expectedVersion: 1 },
      ),
    );
    expect(approved.deaccession.status).toBe("approved");
    const history = ok(await service.deaccessionHistory(c, id));
    const last = history.find((v) => v.version === 2);
    expect(last?.savedBy).toBe(w.reviewer);
    expect(last?.deaccession.proposedBy).toBe(w.reviewer);
    expect(last?.deaccession.approval).toMatchObject({
      kind: "board",
      by: w.reviewer,
      minute: "Minutes 2026-12, item 4",
    });
  });

  it("is decided only by people who may publish; a cataloger proposes; others don't see it", async () => {
    await ready();
    const w = await world();
    const cat = at(w.org, w.cataloger, w.s1);
    const made = ok(await service.saveDeaccession(cat, null, proposal(w), { expectedVersion: 0 }));
    const base = { ...proposal(w), proposedBy: w.cataloger };
    expect(
      codes(
        await service.saveDeaccession(
          cat,
          made.deaccession.id,
          { ...base, status: "rejected" },
          {
            expectedVersion: 1,
          },
        ),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.saveDeaccession(at(w.org, w.reader2, w.s2), made.deaccession.id, base, {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(codes(await service.readDeaccession(at(w.org, w.reader2), made.deaccession.id))).toEqual(
      ["unknown_deaccession"],
    );
    expect(ok(await service.listDeaccessions(at(w.org, w.reader2)))).toEqual([]);
    expect(
      ok(await service.readDeaccession(at(w.org, w.reader1), made.deaccession.id)).version,
    ).toBe(1);
    const rejected = ok(
      await service.saveDeaccession(
        at(w.org, w.reviewer, w.s1),
        made.deaccession.id,
        { ...base, status: "rejected", rejectionNote: "Still used in the school programme." },
        { expectedVersion: 1 },
      ),
    );
    expect(rejected.deaccession.status).toBe("rejected");
    // A rejected one frees its records for a later proposal.
    ok(
      await service.saveDeaccession(cat, null, proposal(w, { number: "D-2026-9" }), {
        expectedVersion: 0,
      }),
    );
  });

  it("refuses authorities, records out of reach, a taken number, and IDs or a proposer given", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.reviewer, w.s1);
    ok(await service.saveDeaccession(c, null, proposal(w), { expectedVersion: 0 }));
    const again = (extra: Record<string, unknown>) =>
      service.saveDeaccession(
        c,
        null,
        proposal(w, { number: "D-2026-3", recordIds: [w.ledger], ...extra }),
        {
          expectedVersion: 0,
        },
      );
    expect(codes(await again({ number: "d-2026-1" }))).toEqual(["duplicate_number"]);
    expect(codes(await again({ recordIds: [w.curator] }))).toEqual(["not_a_collection_item"]);
    expect(codes(await again({ recordIds: [w.onTwo] }))).toEqual(["unknown_record"]);
    expect(codes(await again({ recordIds: [newRecordId()] }))).toEqual(["unknown_record"]);
    expect(codes(await again({ id: newRecordId() }))).toEqual(["not_allowed"]);
    expect(codes(await again({ proposedBy: w.reviewer2 }))).toEqual(["not_allowed"]);
    expect(codes(await again({ status: "approved" }))).not.toEqual([]);
  });

  it("checks open exhibitions and the deed's restrictions before approval", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.reviewer, w.s1);
    const r2 = at(w.org, w.reviewer2, w.s1);
    const ex = ok(
      await service.saveExhibition(
        c,
        null,
        {
          number: "EX-1",
          title: "Invented lamps",
          type: "temporary",
          status: "planned",
          curatorIds: [],
          objects: [{ recordId: w.ledger }],
        },
        { expectedVersion: 0 },
      ),
    );
    const made = ok(
      await service.saveDeaccession(c, null, proposal(w, { recordIds: [w.ledger] }), {
        expectedVersion: 0,
      }),
    );
    const approve = (extra: Record<string, unknown> = {}, version = 1) =>
      service.saveDeaccession(
        r2,
        made.deaccession.id,
        {
          ...proposal(w, { recordIds: [w.ledger] }),
          proposedBy: w.reviewer,
          status: "approved",
          approval: { kind: "person", by: w.reviewer2, approvedOn: today },
          ...extra,
        },
        { expectedVersion: version },
      );
    expect(codes(await approve())).toEqual(["in_open_exhibition"]);
    ok(
      await service.saveExhibition(
        c,
        ex.exhibition.id,
        {
          number: "EX-1",
          title: "Invented lamps",
          type: "temporary",
          status: "cancelled",
          curatorIds: [],
          objects: [{ recordId: w.ledger }],
        },
        { expectedVersion: 1 },
      ),
    );
    // A deed with the donor's restrictions: written by hand as the owner.
    const accession = newRecordId();
    await s.owner.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`INSERT INTO public.accessions
          (organization_id, id, definition, number_key, created_by, updated_by)
        VALUES (${w.org}::uuid, ${accession}::uuid,
          jsonb_build_object('id', ${accession}::text, 'organizationId', ${w.org}::text,
            'deedStatus', 'signed', 'records', '[]'::jsonb,
            'restrictions', 'Invented: never to be sold.'),
          'acc-1', ${folks.root}::uuid, ${folks.root}::uuid)`);
      await q.execute(sql`INSERT INTO public.accession_records (organization_id, accession_id, record_id)
        VALUES (${w.org}::uuid, ${accession}::uuid, ${w.ledger}::uuid)`);
    });
    const read = ok(await service.readDeaccession(c, made.deaccession.id));
    expect(read.checks?.[0]?.deedRestricted).toBe(true);
    expect(JSON.stringify(read)).not.toContain("never to be sold");
    // Reviewing them means reading them: a reviewer without Donor relations can't.
    expect(codes(await approve({ restrictionsReviewed: true }))).toEqual([
      "deed_restrictions_need_donors",
    ]);
    // Nor may the proposer tick it while proposing.
    expect(
      codes(
        await service.saveDeaccession(
          c,
          made.deaccession.id,
          {
            ...proposal(w, { recordIds: [w.ledger] }),
            proposedBy: w.reviewer,
            restrictionsReviewed: true,
          },
          { expectedVersion: 1 },
        ),
      ),
    ).toContain("not_approved");
    const root = at(w.org, folks.root);
    const asRoot = (extra: Record<string, unknown>) =>
      service.saveDeaccession(
        root,
        made.deaccession.id,
        {
          ...proposal(w, { recordIds: [w.ledger] }),
          proposedBy: w.reviewer,
          status: "approved",
          approval: { kind: "person", by: folks.root, approvedOn: today },
          ...extra,
        },
        { expectedVersion: 1 },
      );
    expect(codes(await asRoot({}))).toEqual(["deed_restrictions"]);
    expect(ok(await asRoot({ restrictionsReviewed: true })).deaccession.status).toBe("approved");
  });

  it("the database refuses steps out of order and a second person's approval by the proposer, for every writer", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.reviewer, w.s1);
    const made = ok(await service.saveDeaccession(c, null, proposal(w), { expectedVersion: 0 }));
    const id = made.deaccession.id;
    const def = (extra: Record<string, unknown>) =>
      JSON.stringify({ ...made.deaccession, ...extra });
    // Approved by the proposer as the "second person", written by hand.
    await expect(
      s.writer.execute(sql`UPDATE public.deaccessions
        SET definition = ${def({ status: "approved", approval: { kind: "person", by: w.reviewer, approvedOn: today } })}::jsonb,
            version = version + 1, updated_by = ${w.reviewer}::uuid
        WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`),
    ).rejects.toThrow(/second person/);
    // An approval with no kind or author, written by hand by someone else: refused, not let through.
    for (const approval of [{ by: w.reviewer2 }, {}, null]) {
      await expect(
        s.writer.execute(sql`UPDATE public.deaccessions
          SET definition = ${def({ status: "approved", approval })}::jsonb,
              version = version + 1, updated_by = ${w.reviewer2}::uuid
          WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`),
      ).rejects.toThrow(/second person|only an approved/);
    }
    // Approved properly, then completed by hand with no disposal: refused.
    ok(
      await service.saveDeaccession(
        at(w.org, w.reviewer2, w.s1),
        id,
        {
          ...proposal(w),
          proposedBy: w.reviewer,
          status: "approved",
          approval: { kind: "person", by: w.reviewer2, approvedOn: today },
        },
        { expectedVersion: 1 },
      ),
    );
    const approvedDef = JSON.stringify({
      ...made.deaccession,
      status: "completed",
      approval: { kind: "person", by: w.reviewer2, approvedOn: today },
      completedOn: today,
    });
    await expect(
      s.writer.execute(sql`UPDATE public.deaccessions
        SET definition = ${approvedDef}::jsonb, version = version + 1
        WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`),
    ).rejects.toThrow(/disposal/);
    // Straight to completed.
    await expect(
      s.writer.execute(sql`UPDATE public.deaccessions
        SET definition = ${def({ status: "completed" })}::jsonb, version = version + 1
        WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`),
    ).rejects.toThrow(/can't become|fixed/);
    // Made already approved.
    const other = newRecordId();
    await expect(
      s.writer.execute(sql`INSERT INTO public.deaccessions
          (organization_id, id, definition, number_key, created_by, updated_by)
        VALUES (${w.org}::uuid, ${other}::uuid,
          ${JSON.stringify({ ...made.deaccession, id: other, number: "X", status: "approved" })}::jsonb,
          'x', ${w.reviewer}::uuid, ${w.reviewer}::uuid)`),
    ).rejects.toThrow(/proposed/);
    // Never deleted, and the history is the trigger's.
    await expect(
      s.writer.execute(sql`DELETE FROM public.deaccessions WHERE id = ${id}::uuid`),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(
        sql`DELETE FROM public.deaccession_versions WHERE deaccession_id = ${id}::uuid`,
      ),
    ).rejects.toThrow();
    // A record named can't be deleted.
    const del = await service.deleteRecord(at(w.org, folks.root), w.lantern, {
      expectedVersion: 1,
    });
    expect(codes(del)).toContain("in_deaccession");
  });

  it("keeps a donor to be told until told, and the proceeds to those who may see money", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.reviewer, w.s1);
    const r2 = at(w.org, w.reviewer2, w.s1);
    const made = ok(
      await service.saveDeaccession(c, null, proposal(w, { donorNotice: "to_notify" }), {
        expectedVersion: 0,
      }),
    );
    const approval = { kind: "person", by: w.reviewer2, approvedOn: today };
    const base = {
      ...proposal(w, { donorNotice: "to_notify" }),
      proposedBy: w.reviewer,
      status: "approved",
      approval,
    };
    ok(await service.saveDeaccession(r2, made.deaccession.id, base, { expectedVersion: 1 }));
    expect(
      codes(
        await service.saveDeaccession(
          c,
          made.deaccession.id,
          { ...base, donorNotice: "not_needed" },
          {
            expectedVersion: 2,
          },
        ),
      ),
    ).toEqual(["fixed"]);
    // A reviewer has no finances.view: proceeds can't be given, and stored ones aren't shown.
    const sale = {
      method: "sale",
      recipient: "Invented auction house",
      proceeds: "100.00",
      currency: "USD",
    };
    expect(
      codes(
        await service.saveDeaccession(
          c,
          made.deaccession.id,
          { ...base, disposal: sale },
          {
            expectedVersion: 2,
          },
        ),
      ),
    ).toEqual(["not_permitted"]);
    const root = at(w.org, folks.root);
    ok(
      await service.saveDeaccession(
        root,
        made.deaccession.id,
        { ...base, disposal: sale },
        { expectedVersion: 2 },
      ),
    );
    const asReviewer = ok(await service.readDeaccession(c, made.deaccession.id));
    expect(asReviewer.deaccession.disposal?.method).toBe("sale");
    expect(JSON.stringify(asReviewer)).not.toContain("100.00");
    // Nor can they be dropped by leaving the whole disposal out (S-1780).
    expect(
      codes(await service.saveDeaccession(c, made.deaccession.id, base, { expectedVersion: 3 })),
    ).toEqual(["not_permitted"]);
    // Saving it again without the money keeps the stored proceeds.
    const { proceeds: _p, currency: _c, ...noMoney } = sale;
    const kept = ok(
      await service.saveDeaccession(
        c,
        made.deaccession.id,
        {
          ...base,
          disposal: { ...noMoney, disposedOn: today },
          donorNotice: "notified",
          notifiedOn: today,
        },
        { expectedVersion: 3 },
      ),
    );
    // The reply doesn't tell them either (S-1780).
    expect(kept.deaccession.disposal?.disposedOn).toBe(today);
    expect(JSON.stringify(kept)).not.toContain("100.00");
    expect(
      ok(await service.readDeaccession(root, made.deaccession.id)).deaccession.disposal?.proceeds,
    ).toBe("100.00");
    expect([_p, _c]).toEqual(["100.00", "USD"]);
  });

  it("asks for the restrictions of the deed of the collection a record is filed in (S-1784)", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root, w.s1);
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-more",
        organizationId: w.org,
        label: "More",
        appliesTo: ["archival_unit", "digital_asset"],
        fields: [field("note", "text")],
      }),
    );
    const make = async (draft: Record<string, unknown>) =>
      ok(await service.createRecord(root, { templateKey: "t-more", fields: {}, ...draft } as never))
        .record.id;
    const papers = await make({
      kind: "archival_unit",
      level: "collection",
      title: "Invented family papers",
    });
    const letter = await make({
      kind: "archival_unit",
      level: "item",
      title: "Invented letter",
      parentId: papers,
    });
    const scan = await make({
      kind: "digital_asset",
      title: "Invented scan of the letter",
      mediaType: "image/tiff",
      represents: letter,
    });
    const accession = newRecordId();
    await s.owner.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`INSERT INTO public.accessions
          (organization_id, id, definition, number_key, created_by, updated_by)
        VALUES (${w.org}::uuid, ${accession}::uuid,
          jsonb_build_object('id', ${accession}::text, 'organizationId', ${w.org}::text,
            'deedStatus', 'signed', 'records', '[]'::jsonb,
            'restrictions', 'Invented: back to the family, never sold.'),
          'acc-1', ${folks.root}::uuid, ${folks.root}::uuid)`);
      await q.execute(sql`INSERT INTO public.accession_records (organization_id, accession_id, record_id)
        VALUES (${w.org}::uuid, ${accession}::uuid, ${papers}::uuid)`);
    });
    const named = proposal(w, { recordIds: [letter, scan, w.ledger] });
    const made = ok(
      await service.saveDeaccession(at(w.org, w.reviewer, w.s1), null, named, {
        expectedVersion: 0,
      }),
    );
    expect(new Map(made.checks?.map((c) => [c.recordId, c.deedRestricted]))).toEqual(
      new Map([
        [letter, true],
        [scan, true],
        [w.ledger, false],
      ]),
    );
    const approve = (extra: Record<string, unknown>) =>
      service.saveDeaccession(
        root,
        made.deaccession.id,
        {
          ...named,
          proposedBy: w.reviewer,
          status: "approved",
          approval: { kind: "person", by: folks.root, approvedOn: today },
          ...extra,
        },
        { expectedVersion: 1 },
      );
    expect(codes(await approve({}))).toEqual(["deed_restrictions"]);
    ok(await approve({ restrictionsReviewed: true }));
  });

  it("names a recipient chosen by their own record in the year's report (S-1782)", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.reviewer, w.s1);
    const made = ok(await service.saveDeaccession(c, null, proposal(w), { expectedVersion: 0 }));
    const base = {
      ...proposal(w),
      proposedBy: w.reviewer,
      status: "approved",
      approval: { kind: "person", by: w.reviewer2, approvedOn: today },
    };
    const id = made.deaccession.id;
    const r2 = at(w.org, w.reviewer2, w.s1);
    ok(await service.saveDeaccession(r2, id, base, { expectedVersion: 1 }));
    ok(
      await service.saveDeaccession(
        c,
        id,
        {
          ...base,
          status: "completed",
          completedOn: today,
          disposal: { method: "transfer", recipientId: w.curator, disposedOn: today },
        },
        { expectedVersion: 2 },
      ),
    );
    const report = ok(await service.deaccessionReport(c, 2026));
    const column = report.columns.findIndex((x) => x.key === "recipient");
    expect(report.rows.map((r) => r[column])).toEqual(["Invented Curator"]);
  });

  it("lists a unit's parts and scans, and refuses approval and completion while one it doesn't name is public (S-312)", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-s312",
        organizationId: w.org,
        label: "Units and scans",
        appliesTo: ["archival_unit", "digital_asset"],
        fields: [field("note", "text"), field("rights", "rights")],
      }),
    );
    const make = async (siteId: SiteId, draft: Record<string, unknown>) =>
      ok(
        await service.createRecord(
          { organizationId: w.org, actor: actorOf(folks.root), siteId },
          {
            templateKey: "t-s312",
            fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
            ...draft,
          },
        ),
      ).record.id;
    const unit = await make(w.s1, {
      kind: "archival_unit",
      level: "fonds",
      title: "Invented papers",
    });
    const series = await make(w.s1, {
      kind: "archival_unit",
      level: "series",
      title: "Invented letters",
      parentId: unit,
    });
    const file = await make(w.s1, {
      kind: "archival_unit",
      level: "file",
      title: "Invented letters, 1901",
      parentId: series,
    });
    // A scan on the other site: the cataloger of site one can't see it.
    const scan = await make(w.s2, {
      kind: "digital_asset",
      title: "Invented scan of the papers",
      mediaType: "image/jpeg",
      represents: unit,
    });
    ok(await service.publish(root, series, { expectedVersion: 1 }));
    ok(await service.publish(root, scan, { expectedVersion: 1 }));
    const c = at(w.org, w.reviewer, w.s1);
    const r2 = at(w.org, w.reviewer2, w.s1);
    const made = ok(
      await service.saveDeaccession(c, null, proposal(w, { recordIds: [unit] }), {
        expectedVersion: 0,
      }),
    );
    const id = made.deaccession.id;
    // Listed for the people deciding: the series (published) and the file
    // (a draft) under it; the scan they can't see only counted.
    expect(made.partsOpen).toBe(true);
    expect(made.partsNotShown).toBe(1);
    expect(
      (made.parts ?? []).map((p) => [p.recordId, p.underId, p.via, p.workflowState, p.open]),
    ).toEqual(
      [
        [series, unit, "part", "published", true],
        [file, unit, "part", "draft", false],
      ].sort((a, b) => Number(b[4]) - Number(a[4]) || String(a[0]).localeCompare(String(b[0]))),
    );
    expect(made.parts?.find((p) => p.recordId === series)?.title).toBe("Invented letters");
    const everything = ok(await service.readDeaccession(root, id));
    expect(everything.partsNotShown).toBe(0);
    expect(everything.parts?.map((p) => p.recordId).sort()).toEqual([series, file, scan].sort());
    const base = { ...proposal(w, { recordIds: [unit] }), proposedBy: w.reviewer };
    const approval = { kind: "person", by: w.reviewer2, approvedOn: today };
    const approve = () =>
      service.saveDeaccession(
        r2,
        id,
        { ...base, status: "approved", approval },
        {
          expectedVersion: 1,
        },
      );
    expect(codes(await approve())).toEqual(["parts_published"]);
    ok(await service.withdraw(root, series, { expectedVersion: 2 }));
    expect(codes(await approve())).toEqual(["parts_published"]);
    ok(await service.withdraw(root, scan, { expectedVersion: 2 }));
    ok(await approve());
    // A part published again after approval: completing is refused, by the
    // service and by the database for every writer.
    ok(await service.publish(root, series, { expectedVersion: 3 }));
    const disposal = { method: "transfer", recipient: "Invented County Museum", disposedOn: today };
    const done = { ...base, status: "completed", approval, disposal, completedOn: today };
    expect(codes(await service.saveDeaccession(c, id, done, { expectedVersion: 2 }))).toEqual([
      "parts_published",
    ]);
    const stored = ok(await service.readDeaccession(root, id)).deaccession;
    // The database's own refusal is answered, not thrown.
    expect(
      await s.writer.transaction((tx) =>
        updateDeaccession(
          tx,
          { ...stored, status: "completed", disposal, completedOn: today } as never,
          deaccessionNumberKey(stored.number),
          w.reviewer,
          2,
        ),
      ),
    ).toEqual({ ok: false, code: "refused", constraint: "deaccessions_parts_withdrawn" });
    ok(await service.withdraw(root, series, { expectedVersion: 4 }));
    expect(
      ok(await service.saveDeaccession(c, id, done, { expectedVersion: 2 })).deaccession.status,
    ).toBe("completed");
    // Nothing is published under it afterwards, however far down, by the
    // service or by hand.
    expect(codes(await service.publish(root, series, { expectedVersion: 5 }))).toEqual([
      "under_deaccessioned",
    ]);
    expect(codes(await service.publish(root, file, { expectedVersion: 1 }))).toEqual([
      "under_deaccessioned",
    ]);
    expect(codes(await service.publish(root, scan, { expectedVersion: 3 }))).toEqual([
      "under_deaccessioned",
    ]);
    await expect(
      s.writer.execute(sql`UPDATE public.records SET workflow_state = 'published'
        WHERE organization_id = ${w.org}::uuid AND id = ${file}::uuid`),
    ).rejects.toThrow();
    // Nor is a published unit moved under it.
    const other = await make(w.s1, {
      kind: "archival_unit",
      level: "fonds",
      title: "Invented other papers",
    });
    ok(await service.publish(root, other, { expectedVersion: 1 }));
    const move = async (id: RecordId, parentId: RecordId, level: string) => {
      const now = ok(await service.readRecord(root, id));
      return service.updateRecord(
        root,
        id,
        { ...now.record, parentId, level },
        { expectedVersion: now.version },
      );
    };
    expect(codes(await move(other, unit, "series"))).toEqual(["under_deaccessioned"]);
    // Nor a draft unit with a published part under it.
    const draft = await make(w.s1, {
      kind: "archival_unit",
      level: "series",
      title: "Invented draft series",
      parentId: other,
    });
    const inside = await make(w.s1, {
      kind: "archival_unit",
      level: "file",
      title: "Invented published file",
      parentId: draft,
    });
    ok(await service.publish(root, inside, { expectedVersion: 1 }));
    expect(codes(await move(draft, unit, "series"))).toEqual(["under_deaccessioned"]);
    ok(await service.withdraw(root, inside, { expectedVersion: 2 }));
    ok(await move(draft, unit, "series"));
    // Moved elsewhere, a part may be published again.
    const keeper = await make(w.s1, {
      kind: "archival_unit",
      level: "fonds",
      title: "Invented keeping collection",
    });
    ok(await move(series, keeper, "series"));
    ok(await service.publish(root, series, { expectedVersion: 6 }));
  });
});
