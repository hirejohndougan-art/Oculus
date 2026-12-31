// Object exit through the service (T-168b1, D-354), over a fresh database
// as the writer role: Donor relations and managers read and save the exits
// of their sites, others don't see them; the records and the intake named
// must be the right kinds and in reach, and are hidden from readers who
// can't see them, in history too; numbers, versions, the overdue mark, and
// that a record an exit names can't be deleted. Every person, site and
// record here is invented.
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
    const role = `oculus_t168b_writer_${newRecordId().slice(0, 8)}`;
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

const exit = (w: World, extra: Record<string, unknown> = {}) =>
  Object.fromEntries(
    Object.entries(exitBase(w, extra) as Record<string, unknown>).filter(
      ([, v]) => v !== undefined,
    ),
  );
const omit = (o: object, ...keys: string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const exitBase = (w: World, extra: Record<string, unknown>) => ({
  siteId: w.s1,
  number: "X-2026-1",
  status: "done",
  exitedOn: "2026-11-02",
  reason: "conservation",
  // Needed before it leaves (S-631).
  authorisedBy: { name: "Invented Curator" },
  method: "courier",
  recipient: { recordId: w.curator },
  objects: [
    { description: "A tin lantern, dented", condition: "Rust at the base." },
    { description: "Invented ledger", recordId: w.ledger },
  ],
  returnBy: "2026-12-01",
  notes: "Invented: to the bindery.",
  ...extra,
});

const intakeOf = (w: World, extra: Record<string, unknown> = {}) => ({
  siteId: w.s1,
  number: "E-2026-1",
  status: "open",
  enteredOn: "2026-10-01",
  reason: "identification",
  owner: { name: "Invented Neighbour" },
  objects: [{ description: "A tin lantern" }],
  ...extra,
});

describe("object exits (T-168b1)", () => {
  it("are saved, read, listed and kept in history by Donor relations on their site", async () => {
    await ready();
    const w = await world();
    const d = at(w.org, w.donors1, w.s1);
    const made = ok(await service.saveExit(d, null, exit(w), { expectedVersion: 0 }));
    expect(made.version).toBe(1);
    expect(made.overdue).toBe(true);
    const id = made.exit.id;
    const changed = ok(
      await service.saveExit(d, id, exit(w, { status: "returned", returnedOn: "2026-11-20" }), {
        expectedVersion: 1,
      }),
    );
    expect(changed.overdue).toBe(false);
    expect(codes(await service.saveExit(d, id, exit(w), { expectedVersion: 1 }))).toEqual([
      "version_conflict",
    ]);
    expect(ok(await service.listExits(d)).map((v) => v.exit.id)).toEqual([id]);
    expect(ok(await service.exitHistory(d, id)).map((v) => v.version)).toEqual([1, 2]);
    expect(ok(await service.recordExits(d, w.ledger)).map((v) => v.exit.id)).toEqual([id]);
    expect(ok(await service.recordExits(d, w.curator)).map((v) => v.exit.id)).toEqual([id]);
    // A record an exit names can't be deleted.
    const del = await service.deleteRecord(at(w.org, folks.root), w.ledger, { expectedVersion: 1 });
    expect(codes(del)).toContain("in_exit");
  });

  it("are donor data: catalogers, readers and another site's Donor relations don't see them", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.saveExit(at(w.org, w.donors1, w.s1), null, exit(w), { expectedVersion: 0 }),
    );
    const id = made.exit.id;
    for (const who of [w.cataloger, w.reader1]) {
      expect(codes(await service.listExits(at(w.org, who)))).toEqual(["not_permitted"]);
      expect(codes(await service.readExit(at(w.org, who), id))).toEqual(["unknown_exit"]);
      expect(codes(await service.exitHistory(at(w.org, who), id))).toEqual(["unknown_exit"]);
      expect(ok(await service.recordExits(at(w.org, who), w.ledger))).toEqual([]);
    }
    expect(ok(await service.listExits(at(w.org, w.donors2)))).toEqual([]);
    expect(codes(await service.readExit(at(w.org, w.donors2), id))).toEqual(["unknown_exit"]);
    expect(
      codes(await service.saveExit(at(w.org, w.donors2), id, exit(w), { expectedVersion: 1 })),
    ).toEqual(["unknown_exit"]);
    expect(
      codes(
        await service.saveExit(at(w.org, w.donors1), id, exit(w, { siteId: w.s2 }), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(await service.saveExit(at(w.org, w.cataloger), null, exit(w), { expectedVersion: 0 })),
    ).toEqual(["not_permitted"]);
    // Another organization's ID answers as a missing one.
    const other = await world();
    expect(codes(await service.readExit(at(other.org, other.donors1), id))).toEqual([
      "unknown_exit",
    ]);
  });

  it("refuses wrong kinds, records and intakes out of reach, a taken number and an ID given", async () => {
    await ready();
    const w = await world();
    const d = at(w.org, w.donors1, w.s1);
    ok(await service.saveExit(d, null, exit(w), { expectedVersion: 0 }));
    const again = (extra: Record<string, unknown>) =>
      service.saveExit(
        d,
        null,
        exit(w, { number: "X-2026-2", objects: [{ description: "A box" }], ...extra }),
        { expectedVersion: 0 },
      );
    expect(codes(await again({ number: "x-2026-1" }))).toEqual(["duplicate_number"]);
    expect(codes(await again({ recipient: { recordId: w.lantern } }))).toEqual(["not_an_agent"]);
    expect(codes(await again({ authorisedBy: { recordId: w.place } }))).toEqual(["not_an_agent"]);
    expect(codes(await again({ objects: [{ description: "x", recordId: w.place }] }))).toEqual([
      "not_an_object",
    ]);
    expect(codes(await again({ objects: [{ description: "x", recordId: w.onTwo }] }))).toEqual([
      "unknown_record",
    ]);
    expect(codes(await again({ recipient: { recordId: newRecordId() } }))).toEqual([
      "unknown_record",
    ]);
    expect(codes(await again({ id: newRecordId() }))).toEqual(["not_allowed"]);
    expect(codes(await again({ intakeId: newRecordId() }))).toEqual(["unknown_intake"]);
    // Another site's intake is out of reach for Donor relations of site one.
    const farIntake = ok(
      await service.saveIntake(at(w.org, w.donors2, w.s2), null, intakeOf(w, { siteId: w.s2 }), {
        expectedVersion: 0,
      }),
    ).intake.id;
    expect(codes(await again({ intakeId: farIntake }))).toEqual(["unknown_intake"]);
    // Their own site's intake is fine.
    const nearIntake = ok(
      await service.saveIntake(d, null, intakeOf(w, { number: "E-2026-2" }), {
        expectedVersion: 0,
      }),
    ).intake.id;
    const back = ok(
      await again({
        reason: "return_to_owner",
        returnBy: undefined,
        authorisedBy: { name: "Invented Director" },
        intakeId: nearIntake,
      }),
    );
    expect(back.exit.intakeId).toBe(nearIntake);
  });

  it("marks the intake it returns returned on the day it left, in the same save (S-342)", async () => {
    await ready();
    const w = await world();
    const d = at(w.org, w.donors1, w.s1);
    const intake = ok(
      await service.saveIntake(d, null, intakeOf(w, { number: "E-2026-342" }), {
        expectedVersion: 0,
      }),
    ).intake;
    const back = (extra: Record<string, unknown> = {}) =>
      exit(w, {
        number: "X-2026-342",
        reason: "return_to_owner",
        returnBy: undefined,
        authorisedBy: { name: "Invented Director" },
        intakeId: intake.id,
        ...extra,
      });
    // Planned: not yet.
    const planned = ok(
      await service.saveExit(
        d,
        null,
        back({ status: "planned", exitedOn: undefined, plannedOn: "2026-11-01" }),
        {
          expectedVersion: 0,
        },
      ),
    );
    expect(
      codes(
        await service.saveExit(
          d,
          planned.exit.id,
          back({ status: "planned", exitedOn: undefined, plannedOn: "2026-11-01" }),
          {
            expectedVersion: 1,
            returnIntake: true,
          },
        ),
      ),
    ).toEqual(["not_done"]);
    // Done, with the intake marked returned in the same save.
    const done = ok(
      await service.saveExit(d, planned.exit.id, back({ plannedOn: "2026-11-01" }), {
        expectedVersion: 1,
        returnIntake: true,
      }),
    );
    expect(done.exit.status).toBe("done");
    const after = ok(await service.readIntake(d, intake.id));
    expect(after.intake.status).toBe("returned");
    expect(after.intake.returnedOn).toBe("2026-11-02");
    // Once returned it can't be returned again; and the whole save is
    // refused, so the exit stays as it was.
    const refused = await service.saveExit(
      d,
      planned.exit.id,
      back({ plannedOn: "2026-11-01", notes: "Changed." }),
      { expectedVersion: 2, returnIntake: true },
    );
    expect(codes(refused)).toEqual(["intake_not_open"]);
    expect(ok(await service.readExit(d, planned.exit.id)).version).toBe(2);
    // Not for someone who may not change the intake's site.
    const reader = at(w.org, w.reader1, w.s1);
    expect(
      codes(
        await service.saveExit(reader, planned.exit.id, back({ plannedOn: "2026-11-01" }), {
          expectedVersion: 2,
          returnIntake: true,
        }),
      ),
    ).not.toEqual([]);
  });

  it("lists many exits that return intakes, and one's history, in a few questions (S-1875)", async () => {
    await ready();
    const w = await world();
    const d = at(w.org, w.donors1, w.s1);
    let asked = 0;
    const counting = createService({
      rows: (q) => s.writer.rows(q),
      execute: (q) => s.writer.execute(q),
      close: () => Promise.resolve(),
      transaction: (work) =>
        s.writer.transaction((tx) =>
          work({
            rows: <R extends Row = Row>(q: Sql): Promise<R[]> => {
              asked += 1;
              return tx.rows<R>(q);
            },
            execute: (q) => tx.execute(q),
          }),
        ),
    });
    const returned = async (n: number) => {
      const intake = ok(
        await service.saveIntake(d, null, intakeOf(w, { number: `E-1875-${String(n)}` }), {
          expectedVersion: 0,
        }),
      ).intake.id;
      const back = {
        number: `X-1875-${String(n)}`,
        reason: "return_to_owner",
        returnBy: undefined,
        authorisedBy: { name: "Invented Director" },
        intakeId: intake,
      };
      const id = ok(await service.saveExit(d, null, exit(w, back), { expectedVersion: 0 })).exit.id;
      return { id, back, intake };
    };
    const cost = async (work: () => Promise<unknown>) => {
      asked = 0;
      await work();
      return asked;
    };
    const first = await returned(1);
    const one = await cost(() => counting.listExits(d));
    for (let n = 2; n <= 6; n++) await returned(n);
    expect(await cost(() => counting.listExits(d))).toBe(one);
    const list = ok(await counting.listExits(d));
    expect(list).toHaveLength(6);
    expect(list.at(-1)?.exit.intakeId).toBe(first.intake);

    const version = await cost(() => counting.exitHistory(d, first.id));
    for (let v = 1; v <= 4; v++) {
      ok(
        await service.saveExit(
          d,
          first.id,
          exit(w, { ...first.back, notes: `Note ${String(v)}` }),
          {
            expectedVersion: v,
          },
        ),
      );
    }
    expect(await cost(() => counting.exitHistory(d, first.id))).toBe(version);
  });

  it("hides a named record's and intake's ID from those who can't see them, in history too, and keeps the hidden link", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    const farIntake = ok(
      await service.saveIntake(root, null, intakeOf(w, { siteId: w.s2 }), { expectedVersion: 0 }),
    ).intake.id;
    const made = ok(
      await service.saveExit(
        root,
        null,
        exit(w, {
          reason: "return_to_owner",
          returnBy: undefined,
          authorisedBy: { name: "Invented Director" },
          intakeId: farIntake,
          objects: [{ description: "Invented far object", recordId: w.onTwo }],
        }),
        { expectedVersion: 0 },
      ),
    );
    const d = at(w.org, w.donors1, w.s1);
    const seen = ok(await service.readExit(d, made.exit.id));
    expect(seen.exit.objects[0]?.recordId).toBeUndefined();
    expect(seen.exit.intakeId).toBeUndefined();
    expect(JSON.stringify(seen)).not.toContain(w.onTwo);
    expect(JSON.stringify(seen)).not.toContain(farIntake);
    const history = ok(await service.exitHistory(d, made.exit.id));
    expect(JSON.stringify(history)).not.toContain(w.onTwo);
    expect(JSON.stringify(history)).not.toContain(farIntake);
    // Sending back what they were shown keeps the intake they can't see.
    const asShown = omit(seen.exit, "id", "organizationId");
    ok(
      await service.saveExit(
        d,
        made.exit.id,
        { ...asShown, notes: "Invented: sent." },
        {
          expectedVersion: 1,
        },
      ),
    );
    const after = ok(await service.readExit(root, made.exit.id)).exit;
    expect(after.intakeId).toBe(farIntake);
    expect(after.objects[0]?.recordId).toBe(w.onTwo);
    // What they can't see they can't drop, swap or test for (review of T-168b1).
    const nearIntake = ok(
      await service.saveIntake(d, null, intakeOf(w, { number: "E-2026-9" }), {
        expectedVersion: 0,
      }),
    ).intake.id;
    const send = (extra: Record<string, unknown>) =>
      service.saveExit(d, made.exit.id, { ...asShown, ...extra }, { expectedVersion: 2 });
    expect(codes(await send({ intakeId: nearIntake }))).toEqual(["not_permitted"]);
    expect(codes(await send({ intakeId: farIntake }))).toEqual(["unknown_intake"]);
    expect(codes(await send({ objects: [{ description: "Something else" }] }))).toEqual([
      "not_permitted",
    ]);
    expect(
      codes(await send({ objects: [{ description: "Invented far object", recordId: w.onTwo }] })),
    ).toEqual(["unknown_record"]);
  });

  it("keeps a hidden recipient, and doesn't move a named record to another role unchecked", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    const farAgent = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(folks.root), siteId: w.s2 },
        {
          templateKey: "t-any",
          fields: {},
          kind: "agent",
          agentType: "person",
          title: "Invented Far",
        },
      ),
    ).record.id;
    const made = ok(
      await service.saveExit(
        root,
        null,
        exit(w, {
          recipient: { recordId: farAgent, name: "Invented Far" },
          authorisedBy: { recordId: w.curator },
        }),
        { expectedVersion: 0 },
      ),
    );
    const d = at(w.org, w.donors1, w.s1);
    const seen = ok(await service.readExit(d, made.exit.id)).exit;
    expect(seen.recipient).toEqual({ name: "Invented Far" });
    const asShown = omit(seen, "id", "organizationId");
    ok(await service.saveExit(d, made.exit.id, asShown, { expectedVersion: 1 }));
    expect(ok(await service.readExit(root, made.exit.id)).exit.recipient?.recordId).toBe(farAgent);
    const noRecipient = omit(asShown, "recipient");
    expect(
      codes(await service.saveExit(d, made.exit.id, noRecipient, { expectedVersion: 2 })),
    ).toEqual(["not_permitted"]);
    // A cataloger-only record named as authoriser by a manager can't be made
    // the recipient by someone without donors.edit on its site.
    const viewer = await folks.member(w.org, `viewer-${made.exit.id.slice(0, 6)}`);
    await grant(service, folks.root, w.org, {
      userId: viewer,
      role: "donor_relations",
      siteId: w.s1,
    });
    await grant(service, folks.root, w.org, { userId: viewer, role: "read_only", siteId: w.s2 });
    const second = ok(
      await service.saveExit(
        root,
        null,
        exit(w, {
          number: "X-2026-7",
          recipient: { recordId: w.curator },
          authorisedBy: { recordId: farAgent },
        }),
        { expectedVersion: 0 },
      ),
    );
    const v = at(w.org, viewer, w.s1);
    const shown = ok(await service.readExit(v, second.exit.id)).exit;
    expect(shown.authorisedBy?.recordId).toBe(farAgent);
    const again = omit(shown, "id", "organizationId");
    expect(
      codes(
        await service.saveExit(
          v,
          second.exit.id,
          { ...again, recipient: { recordId: farAgent } },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["not_permitted"]);
  });

  it("the database keeps exits and their history from the writer", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.saveExit(at(w.org, w.donors1, w.s1), null, exit(w), { expectedVersion: 0 }),
    );
    const id = made.exit.id;
    await expect(
      s.writer.execute(sql`DELETE FROM public.exits WHERE id = ${id}::uuid`),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(sql`DELETE FROM public.exit_versions WHERE exit_id = ${id}::uuid`),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(sql`DELETE FROM public.exit_records WHERE exit_id = ${id}::uuid`),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(sql`UPDATE public.exits SET version = version + 5 WHERE id = ${id}::uuid`),
    ).rejects.toThrow();
    // The intake link column follows the definition, whatever the writer sets.
    await s.writer.execute(
      sql`UPDATE public.exits SET intake_id = ${newRecordId()}::uuid, version = version + 1
          WHERE id = ${id}::uuid`,
    );
    const [row] = await s.owner.rows<{ intake_id: string | null }>(
      sql`SELECT intake_id::text AS intake_id FROM public.exits WHERE id = ${id}::uuid`,
    );
    expect(row?.intake_id).toBeNull();
  });
});

describe("an exit's moves in storage (T-168b2)", () => {
  async function shelves(w: World) {
    const c = at(w.org, w.cataloger);
    const shelf = ok(
      await service.saveStorageLocation(
        c,
        null,
        { kind: "storage", name: "Invented shelf", level: 0 },
        { expectedVersion: 0 },
      ),
    ).location;
    const studio = ok(
      await service.saveStorageLocation(
        c,
        null,
        { kind: "external", name: "Invented bindery", agentId: w.curator },
        { expectedVersion: 0 },
      ),
    ).location;
    for (const recordId of [w.ledger, w.lantern]) {
      ok(
        await service.recordMove(c, {
          recordId,
          locationId: shelf.id,
          movedOn: "2026-10-01",
          reason: "placement",
        }),
      );
    }
    // Someone with both Donor relations and cataloging on site one.
    const both = await folks.member(w.org, `both-${w.org.slice(0, 8)}`);
    for (const role of ["donor_relations", "cataloger"]) {
      await grant(service, folks.root, w.org, { userId: both, role, siteId: w.s1 });
    }
    return { shelf, studio, both };
  }
  const history = async (w: World, recordId: RecordId) =>
    ok(await service.recordStorage(at(w.org, w.cataloger), recordId)).history;

  it("writes a temporary move due back on the return day, and links it from the exit, in one save", async () => {
    await ready();
    const w = await world();
    const { studio, both } = await shelves(w);
    const d = at(w.org, both, w.s1);
    const planned = ok(
      await service.saveExit(d, null, omit(exit(w, { status: "planned" }), "exitedOn"), {
        expectedVersion: 0,
      }),
    );
    const move = { recordId: w.ledger, locationId: studio.id };
    expect(
      codes(await service.recordExitMove(d, planned.exit.id, move, { expectedVersion: 1 })),
    ).toEqual(["not_done"]);
    const id = ok(await service.saveExit(d, planned.exit.id, exit(w), { expectedVersion: 1 })).exit
      .id;
    // Who may: Donor relations alone can't move a record; a cataloger alone doesn't see the exit.
    expect(
      codes(await service.recordExitMove(at(w.org, w.donors1), id, move, { expectedVersion: 2 })),
    ).toEqual(["not_permitted"]);
    expect(
      codes(await service.recordExitMove(at(w.org, w.cataloger), id, move, { expectedVersion: 2 })),
    ).toEqual(["unknown_exit"]);
    // A stale version writes nothing.
    expect(codes(await service.recordExitMove(d, id, move, { expectedVersion: 1 }))).toEqual([
      "version_conflict",
    ]);
    expect(await history(w, w.ledger)).toHaveLength(1);
    const done = ok(await service.recordExitMove(d, id, move, { expectedVersion: 2 }));
    expect(done.move).toMatchObject({
      recordId: w.ledger,
      locationId: studio.id,
      movedOn: "2026-11-02",
      reason: "conservation",
      expectedReturnOn: "2026-12-01",
      note: "Left on an object exit",
    });
    expect(done.exit.version).toBe(3);
    expect(done.exit.exit.moves).toEqual([{ recordId: w.ledger, moveId: done.move.id }]);
    expect((await history(w, w.ledger)).map((m) => m.id)).toContain(done.move.id);
    // Once only, for its own catalogued objects, with known keys.
    expect(codes(await service.recordExitMove(d, id, move, { expectedVersion: 3 }))).toEqual([
      "already_moved",
    ]);
    expect(
      codes(
        await service.recordExitMove(
          d,
          id,
          { recordId: w.lantern, locationId: studio.id },
          { expectedVersion: 3 },
        ),
      ),
    ).toEqual(["not_an_object"]);
    expect(
      codes(
        await service.recordExitMove(
          d,
          id,
          { ...move, reason: "departure" },
          { expectedVersion: 3 },
        ),
      ),
    ).toEqual(["invalid_request"]);
    // Saving the exit keeps its links; they can't be changed or dropped, nor
    // the exit undone or the moved object taken off it.
    const asShown = omit(done.exit.exit, "id", "organizationId");
    const resaved = ok(
      await service.saveExit(
        d,
        id,
        { ...asShown, notes: "Invented: crated." },
        {
          expectedVersion: 3,
        },
      ),
    );
    expect(resaved.exit.moves).toEqual(done.exit.exit.moves);
    const left = omit(asShown, "moves");
    const kept = ok(await service.saveExit(d, id, left, { expectedVersion: 4 }));
    expect(kept.exit.moves).toEqual(done.exit.exit.moves);
    const send = (extra: Record<string, unknown>) =>
      service.saveExit(d, id, { ...left, ...extra }, { expectedVersion: 5 });
    expect(codes(await send({ moves: [] }))).toEqual(["not_allowed"]);
    expect(codes(await send({ moves: [{ recordId: w.ledger, moveId: newRecordId() }] }))).toEqual([
      "not_allowed",
    ]);
    expect(codes(await send({ status: "cancelled" }))).toContain("moved");
    // What the move was made from stays: for a while, and not leaving later.
    expect(
      codes(
        await service.saveExit(
          d,
          id,
          {
            ...omit(left, "returnBy"),
            reason: "sale",
            authorisedBy: { name: "Invented Director" },
          },
          { expectedVersion: 5 },
        ),
      ),
    ).toEqual(["moved"]);
    expect(codes(await send({ exitedOn: "2026-11-05" }))).toEqual(["moved"]);
    expect(codes(await send({ objects: [{ description: "A tin lantern, dented" }] }))).toContain(
      "not_an_object",
    );
    // A new exit can't bring links of its own.
    expect(
      codes(
        await service.saveExit(
          d,
          null,
          exit(w, { number: "X-9", moves: [{ recordId: w.ledger, moveId: done.move.id }] }),
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["not_allowed"]);
  });

  it("sends an object leaving for good out as a departure, which storage then checks", async () => {
    await ready();
    const w = await world();
    const { shelf, studio, both } = await shelves(w);
    const d = at(w.org, both, w.s1);
    const id = ok(
      await service.saveExit(
        d,
        null,
        exit(w, {
          reason: "transfer",
          returnBy: undefined,
          authorisedBy: { name: "Invented Director" },
        }),
        { expectedVersion: 0 },
      ),
    ).exit.id;
    // A departure goes outside: core's storage rules decide.
    expect(
      (
        await service.recordExitMove(
          d,
          id,
          { recordId: w.ledger, locationId: shelf.id },
          { expectedVersion: 1 },
        )
      ).ok,
    ).toBe(false);
    expect(await history(w, w.ledger)).toHaveLength(1);
    const gone = ok(
      await service.recordExitMove(
        d,
        id,
        { recordId: w.ledger, locationId: studio.id, movedOn: "2026-11-03", note: "Invented van" },
        { expectedVersion: 1 },
      ),
    );
    expect(gone.move).toMatchObject({
      reason: "departure",
      movedOn: "2026-11-03",
      note: "Invented van",
    });
    expect("expectedReturnOn" in gone.move).toBe(false);
    // An exit's departure is explained: it isn't listed as a loan's.
    const unexplained = ok(await service.unexplainedLoanMoves(at(w.org, w.cataloger)));
    expect(unexplained.departures.map((m) => m.id)).not.toContain(gone.move.id);
    // Not before the exit.
    const early = await service.saveExit(
      d,
      null,
      exit(w, {
        number: "X-2",
        objects: [{ description: "Invented lantern", recordId: w.lantern }],
      }),
      { expectedVersion: 0 },
    );
    expect(
      codes(
        await service.recordExitMove(
          d,
          ok(early).exit.id,
          { recordId: w.lantern, locationId: studio.id, movedOn: "2026-11-01" },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["before_exit"]);
  });

  it("hides a move of a record the reader can't see, and keeps it when they save", async () => {
    await ready();
    const w = await world();
    const { both } = await shelves(w);
    const root = at(w.org, folks.root);
    const far = ok(
      await service.saveStorageLocation(
        root,
        null,
        { siteId: w.s2, kind: "storage", name: "Invented far shelf", level: 0 },
        { expectedVersion: 0 },
      ),
    ).location;
    const outside = ok(
      await service.saveStorageLocation(
        root,
        null,
        { siteId: w.s2, kind: "external", name: "Invented far bindery", agentId: w.curator },
        { expectedVersion: 0 },
      ),
    ).location;
    ok(
      await service.recordMove(root, {
        recordId: w.onTwo,
        locationId: far.id,
        movedOn: "2026-10-01",
        reason: "placement",
      }),
    );
    const id = ok(
      await service.saveExit(
        root,
        null,
        exit(w, {
          objects: [
            { description: "Invented far object", recordId: w.onTwo },
            { description: "Invented ledger", recordId: w.ledger },
          ],
        }),
        { expectedVersion: 0 },
      ),
    ).exit.id;
    const farMove = ok(
      await service.recordExitMove(
        root,
        id,
        { recordId: w.onTwo, locationId: outside.id },
        { expectedVersion: 1 },
      ),
    ).move;
    const d = at(w.org, both, w.s1);
    // They can't move it either: it answers as not one of the exit's objects.
    expect(
      codes(
        await service.recordExitMove(
          d,
          id,
          { recordId: w.onTwo, locationId: outside.id },
          { expectedVersion: 2 },
        ),
      ),
    ).toEqual(["not_an_object"]);
    const seen = ok(await service.readExit(d, id));
    expect(seen.exit.moves).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain(farMove.id);
    expect(JSON.stringify(ok(await service.exitHistory(d, id)))).not.toContain(farMove.id);
    ok(
      await service.saveExit(d, id, omit(seen.exit, "id", "organizationId"), {
        expectedVersion: 2,
      }),
    );
    expect(ok(await service.readExit(root, id)).exit.moves).toEqual([
      { recordId: w.onTwo, moveId: farMove.id },
    ]);
  });
});
