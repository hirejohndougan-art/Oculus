// Inventory checks through the service (T-148a, D-501), over a fresh database
// as the writer role: an inventory of a place lists what storage says is in
// it; marks are found in place, found elsewhere (and where) or missing; a
// record found that wasn't listed is added; finishing needs confirmation and
// the version that was read, turns what was never found into missing, and
// can write the new places down as storage moves; a finished inventory
// never changes; a record is flagged missing until a later move; who may do
// what. Every person, place and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
import { randomUUID } from "node:crypto";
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
    const roles = [`oculus_t148_writer_${suffix}`, `oculus_t148_reader_${suffix}`];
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

interface World {
  org: OrganizationId;
  site: SiteId;
  vase: CatalogRecord;
  conservator: CatalogRecord;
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
  const vase = ok(
    await service.createRecord(at, {
      kind: "object",
      title: "Invented blue vase",
      templateKey: "t-object",
      fields: {},
    }),
  ).record;
  const conservator = ok(
    await service.createRecord(at, {
      kind: "agent",
      agentType: "organization",
      title: "Invented Paper Conservation Studio",
      templateKey: "t-agent",
      fields: {},
    }),
  ).record;
  return { org, site, vase, conservator, cataloger, reader, root };
}

const ctx = (w: World, who: UserId) => ({ organizationId: w.org, actor: actorOf(who) });

async function place(w: World, name: string) {
  return ok(
    await service.saveStorageLocation(
      ctx(w, w.cataloger),
      null,
      { kind: "storage", name, level: 0 },
      { expectedVersion: 0 },
    ),
  ).location;
}

async function newVase(w: World, title: string, at: string | null) {
  const made = ok(
    await service.createRecord(
      { organizationId: w.org, actor: actorOf(w.root), siteId: w.site },
      { kind: "object", title, templateKey: "t-object", fields: {} },
    ),
  ).record;
  if (at !== null) {
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: made.id,
        locationId: at,
        movedOn: "2026-12-01",
        reason: "placement",
      }),
    );
  }
  return made;
}

describe("inventory checks (T-148a)", () => {
  it("lists what storage says is in a place, and marks found, elsewhere and missing", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const b = await place(w, "Invented Room B");
    const one = await newVase(w, "Invented jug", a.id);
    const two = await newVase(w, "Invented bowl", a.id);
    const three = await newVase(w, "Invented lamp", b.id);
    const started = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "Room A, December",
        scope: { kind: "location", locationId: a.id },
      }),
    );
    expect(started.entries.map((e) => e.title)).toEqual(["Invented bowl", "Invented jug"]);
    expect(started.counts.pending).toBe(2);
    expect(started.scopeLabel).toBe("Invented Room A");
    const id = started.id;
    // In place: the place it is recorded in.
    let seen = ok(
      await service.markInventoryRecord(ctx(w, w.cataloger), id, {
        recordId: one.id,
        action: "found",
        locationId: a.id,
      }),
    );
    expect(seen.entries.find((e) => e.recordId === one.id)?.outcome).toBe("in_place");
    // Elsewhere: found in Room B (and where is kept).
    seen = ok(
      await service.markInventoryRecord(ctx(w, w.cataloger), id, {
        recordId: two.id,
        action: "found",
        locationId: b.id,
        note: "On the sill",
      }),
    );
    const bowl = seen.entries.find((e) => e.recordId === two.id);
    expect(bowl).toMatchObject({
      outcome: "elsewhere",
      foundLabel: "Invented Room B",
      note: "On the sill",
    });
    // A record not on the list, found here: added, elsewhere, with its recorded place kept.
    seen = ok(
      await service.markInventoryRecord(ctx(w, w.cataloger), id, {
        recordId: three.id,
        action: "found",
        locationId: a.id,
      }),
    );
    expect(seen.entries.find((e) => e.recordId === three.id)).toMatchObject({
      outcome: "elsewhere",
      expectedLabel: "Invented Room B",
      foundLabel: "Invented Room A",
    });
    // A mark can be taken back.
    seen = ok(
      await service.markInventoryRecord(ctx(w, w.cataloger), id, {
        recordId: two.id,
        action: "undo",
      }),
    );
    expect(seen.entries.find((e) => e.recordId === two.id)?.outcome).toBe("pending");
    expect(seen.counts).toEqual({ pending: 1, in_place: 1, elsewhere: 1, missing: 0 });
  });

  it("checks a whole site (records with a place), and a saved set", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Shelf");
    const one = await newVase(w, "Invented plate", a.id);
    await newVase(w, "Invented cup with no place", null);
    const site = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "Whole site",
        scope: { kind: "site" },
      }),
    );
    expect(site.entries.map((e) => e.recordId)).toEqual([one.id]);
    const set = ok(
      await service.saveRecordSet(ctx(w, w.cataloger), randomUUID(), {
        name: "Two to check",
        shared: false,
        contents: { recordIds: [one.id] },
        expectedVersion: 0,
      }),
    );
    const bySet = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "From a set",
        scope: { kind: "set", setId: set.id },
      }),
    );
    expect(bySet.entries.map((e) => e.recordId)).toEqual([one.id]);
    // Another person's private set is no set.
    expect(
      codes(
        await service.startInventory(ctx(w, w.root), {
          siteId: w.site,
          name: "Not mine",
          scope: { kind: "set", setId: set.id },
        }),
      ),
    ).toEqual(["unknown_set"]);
  });

  it("finishes only when confirmed and current, marks the rest missing, and can write places down", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const b = await place(w, "Invented Room B");
    const found = await newVase(w, "Invented found jug", a.id);
    const moved = await newVase(w, "Invented moved bowl", a.id);
    const gone = await newVase(w, "Invented lost lamp", a.id);
    const started = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "Room A",
        scope: { kind: "location", locationId: a.id },
      }),
    );
    const mark = (recordId: string, locationId: string) =>
      service.markInventoryRecord(ctx(w, w.cataloger), started.id, {
        recordId,
        action: "found",
        locationId,
      });
    ok(await mark(found.id, a.id));
    const afterMoved = ok(await mark(moved.id, b.id));
    expect(
      codes(
        await service.finishInventory(ctx(w, w.cataloger), started.id, {
          expectedVersion: afterMoved.version,
        }),
      ),
    ).toEqual(["confirmation_needed"]);
    // A mark made after the version was read is not lost under a finish.
    expect(
      codes(
        await service.finishInventory(ctx(w, w.cataloger), started.id, {
          expectedVersion: started.version,
          confirm: true,
        }),
      ),
    ).toEqual(["version_conflict"]);
    const done = ok(
      await service.finishInventory(ctx(w, w.cataloger), started.id, {
        expectedVersion: afterMoved.version,
        confirm: true,
        applyMoves: true,
      }),
    );
    expect(done.state).toBe("finished");
    expect(done.movesApplied).toBe(true);
    expect(done.counts).toEqual({ pending: 0, in_place: 1, elsewhere: 1, missing: 1 });
    expect(done.entries.find((e) => e.recordId === moved.id)?.applied).toBe(true);
    // The bowl's place is now Room B (an ordinary correction move); the lamp is flagged missing.
    const bowl = ok(await service.recordStorage(ctx(w, w.cataloger), moved.id));
    expect(bowl.whereabouts?.currentLabel).toBe("Invented Room B");
    expect(bowl.whereabouts?.reason).toBe("correction");
    const flagged = ok(await service.missingRecords(ctx(w, w.cataloger)));
    expect(flagged.map((m) => m.recordId)).toEqual([gone.id]);
    expect(flagged[0]).toMatchObject({ inventoryName: "Room A", expectedLabel: "Invented Room A" });
    // Nothing changes in a finished inventory.
    expect(
      codes(
        await service.markInventoryRecord(ctx(w, w.cataloger), started.id, {
          recordId: gone.id,
          action: "undo",
        }),
      ),
    ).toEqual(["inventory_finished"]);
    expect(
      codes(
        await service.finishInventory(ctx(w, w.cataloger), started.id, {
          expectedVersion: done.version,
          confirm: true,
        }),
      ),
    ).toEqual(["inventory_finished"]);
    // A later move of the lamp lifts the flag.
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: gone.id,
        locationId: b.id,
        movedOn: "2026-12-15",
        reason: "correction",
      }),
    );
    expect(ok(await service.missingRecords(ctx(w, w.cataloger)))).toEqual([]);
  });

  it("keeps a finished inventory and its entries as they were, whoever writes (0498's triggers)", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const bowl = await newVase(w, "Invented bowl", a.id);
    const started = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "Room A",
        scope: { kind: "location", locationId: a.id },
      }),
    );
    const done = ok(
      await service.finishInventory(ctx(w, w.cataloger), started.id, {
        expectedVersion: started.version,
        confirm: true,
      }),
    );
    expect(done.counts.missing).toBe(1);
    await expect(
      s.writer.execute(
        sql`UPDATE public.inventories SET name = 'Renamed' WHERE id = ${started.id}::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(
        sql`UPDATE public.inventory_entries SET outcome = 'pending', checked_at = NULL, checked_by = NULL
            WHERE inventory_id = ${started.id}::uuid AND record_id = ${bowl.id}::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(
        sql`INSERT INTO public.inventory_entries (organization_id, inventory_id, record_id)
            VALUES (${w.org}::uuid, ${started.id}::uuid, ${randomUUID()}::uuid)`,
      ),
    ).rejects.toThrow();
    // Never deleted by the writer.
    await expect(
      s.writer.execute(
        sql`DELETE FROM public.inventory_entries WHERE inventory_id = ${started.id}::uuid`,
      ),
    ).rejects.toThrow();
  });

  it("keeps a move made after a record was found, and passes over one deleted since (S-1970)", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const b = await place(w, "Invented Room B");
    const c = await place(w, "Invented Room C");
    const moved = await newVase(w, "Invented moved bowl", a.id);
    const kept = await newVase(w, "Invented kept jug", a.id);
    const loose = await newVase(w, "Invented loose print", null);
    const lost = await newVase(w, "Invented lost stamp", null);
    const started = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "Room A",
        scope: { kind: "location", locationId: a.id },
      }),
    );
    const mark = async (recordId: string, input: Record<string, unknown>) =>
      ok(
        await service.markInventoryRecord(ctx(w, w.cataloger), started.id, { recordId, ...input }),
      );
    for (const recordId of [moved.id, kept.id, loose.id]) {
      await mark(recordId, { action: "found", locationId: b.id });
    }
    const seen = await mark(lost.id, { action: "missing" });
    // Before the inventory is finished, someone moves the bowl on to Room C.
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: moved.id,
        locationId: c.id,
        movedOn: "2026-12-10",
        reason: "correction",
      }),
    );
    for (const gone of [loose, lost]) {
      ok(
        await service.deleteRecord(
          { organizationId: w.org, actor: actorOf(w.root), siteId: w.site },
          gone.id,
          { expectedVersion: 1 },
        ),
      );
    }
    const done = ok(
      await service.finishInventory(ctx(w, w.cataloger), started.id, {
        expectedVersion: seen.version,
        confirm: true,
        applyMoves: true,
      }),
    );
    const applied = (id: string) => done.entries.find((e) => e.recordId === id)?.applied;
    expect([applied(moved.id), applied(kept.id), applied(loose.id)]).toEqual([false, true, false]);
    const where = async (id: string) =>
      ok(await service.recordStorage(ctx(w, w.cataloger), id)).whereabouts?.currentLabel;
    expect(await where(moved.id)).toBe("Invented Room C");
    expect(await where(kept.id)).toBe("Invented Room B");
    // Nothing could ever find a deleted record, so it isn't flagged for good.
    expect(ok(await service.missingRecords(ctx(w, w.cataloger)))).toEqual([]);
  });

  it("takes a record scanned by mistake off the list, not flagging it missing (S-1970)", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const b = await place(w, "Invented Room B");
    const listed = await newVase(w, "Invented jug", a.id);
    const other = await newVase(w, "Invented lamp", b.id);
    const started = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "Room A",
        scope: { kind: "location", locationId: a.id },
      }),
    );
    const mark = async (recordId: string, action: "found" | "undo") =>
      ok(
        await service.markInventoryRecord(ctx(w, w.cataloger), started.id, {
          recordId,
          action,
          ...(action === "found" ? { locationId: a.id } : {}),
        }),
      );
    expect((await mark(other.id, "found")).entries).toHaveLength(2);
    const undone = await mark(other.id, "undo");
    expect(undone.entries.map((e) => e.recordId)).toEqual([listed.id]);
    // One that was on the list is still to find.
    await mark(listed.id, "found");
    const back = await mark(listed.id, "undo");
    expect(back.counts.pending).toBe(1);
    await expect(
      s.writer.execute(sql`
        DELETE FROM public.inventory_entries WHERE record_id = ${listed.id}::uuid`),
    ).rejects.toMatchObject({ constraint: "inventory_entries_kept" });
    ok(
      await service.finishInventory(ctx(w, w.cataloger), started.id, {
        expectedVersion: back.version,
        confirm: true,
      }),
    );
    expect(ok(await service.missingRecords(ctx(w, w.cataloger))).map((m) => m.recordId)).toEqual([
      listed.id,
    ]);
  });

  it("reads every storage move once for a mark, not twice (S-1971)", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const one = await newVase(w, "Invented jug", a.id);
    const started = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "Room A",
        scope: { kind: "location", locationId: a.id },
      }),
    );
    let reads = 0;
    const counted = createService({
      rows: (query) => s.writer.rows(query),
      execute: (query) => s.writer.execute(query),
      transaction: (work) =>
        s.writer.transaction((q) =>
          work({
            rows: <R extends Row = Row>(query: Sql): Promise<R[]> => {
              if (query.text.includes("SELECT definition FROM public.storage_moves")) reads += 1;
              return q.rows<R>(query);
            },
            execute: (query) => q.execute(query),
          }),
        ),
      close: () => Promise.resolve(),
    });
    ok(
      await counted.markInventoryRecord(ctx(w, w.cataloger), started.id, {
        recordId: one.id,
        action: "found",
        locationId: a.id,
      }),
    );
    expect(reads).toBe(1);
  });

  it("leaves the places alone when not asked to write them down", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const b = await place(w, "Invented Room B");
    const bowl = await newVase(w, "Invented bowl", a.id);
    const started = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "Room A",
        scope: { kind: "location", locationId: a.id },
      }),
    );
    const marked = ok(
      await service.markInventoryRecord(ctx(w, w.cataloger), started.id, {
        recordId: bowl.id,
        action: "found",
        locationId: b.id,
      }),
    );
    const done = ok(
      await service.finishInventory(ctx(w, w.cataloger), started.id, {
        expectedVersion: marked.version,
        confirm: true,
      }),
    );
    expect(done.movesApplied).toBe(false);
    expect(
      ok(await service.recordStorage(ctx(w, w.cataloger), bowl.id)).whereabouts?.currentLabel,
    ).toBe("Invented Room A");
  });

  it("lets a reader look but not start, mark or finish, and hides inventories from people without the site", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    await newVase(w, "Invented bowl", a.id);
    expect(
      codes(
        await service.startInventory(ctx(w, w.reader), {
          siteId: w.site,
          name: "Not allowed",
          scope: { kind: "location", locationId: a.id },
        }),
      ),
    ).toEqual(["not_permitted"]);
    const started = ok(
      await service.startInventory(ctx(w, w.cataloger), {
        siteId: w.site,
        name: "Room A",
        scope: { kind: "location", locationId: a.id },
      }),
    );
    const seen = ok(await service.readInventory(ctx(w, w.reader), started.id));
    expect(seen.entries).toHaveLength(1);
    expect(ok(await service.listInventories(ctx(w, w.reader))).map((i) => i.id)).toEqual([
      started.id,
    ]);
    const entry = seen.entries[0];
    expect(
      codes(
        await service.markInventoryRecord(ctx(w, w.reader), started.id, {
          recordId: entry?.recordId,
          action: "missing",
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.finishInventory(ctx(w, w.reader), started.id, {
          expectedVersion: seen.version,
          confirm: true,
        }),
      ),
    ).toEqual(["not_permitted"]);
    // Someone working at another site only is told there is no such inventory.
    const other = await makeSite(service, w.root, w.org, "Invented other site");
    const stranger = await folks.member(w.org, "stranger-" + String(Math.random()).slice(2, 8));
    await grant(service, w.root, w.org, { userId: stranger, role: "cataloger", siteId: other });
    expect(codes(await service.readInventory(ctx(w, stranger), started.id))).toEqual([
      "unknown_inventory",
    ]);
    expect(
      codes(
        await service.markInventoryRecord(ctx(w, stranger), started.id, {
          recordId: entry?.recordId,
          action: "missing",
        }),
      ),
    ).toEqual(["unknown_inventory"]);
    expect(ok(await service.listInventories(ctx(w, stranger)))).toEqual([]);
    // A list's limit counts only the sites the person may see (train-M3-16):
    // 201 newer inventories at the other site don't push this one out.
    await s.owner.execute(sql`
      INSERT INTO public.inventories (organization_id, id, site_id, name, scope, started_by)
      SELECT ${w.org}::uuid, gen_random_uuid(), ${other}::uuid, 'Invented ' || n,
             '{"kind":"site"}'::jsonb, ${w.cataloger}::uuid
      FROM generate_series(1, 201) AS n`);
    expect(ok(await service.listInventories(ctx(w, w.reader))).map((i) => i.id)).toEqual([
      started.id,
    ]);
  });

  it("refuses odd input: unknown place, wrong keys, a name that isn't one", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const bad = (input: unknown) => service.startInventory(ctx(w, w.cataloger), input);
    expect(
      codes(
        await bad({
          siteId: w.site,
          name: "x",
          scope: { kind: "location", locationId: randomUUID() },
        }),
      ),
    ).toEqual(["unknown_location"]);
    expect(codes(await bad({ siteId: w.site, name: " ", scope: { kind: "site" } }))).toEqual([
      "invalid_name",
    ]);
    expect(codes(await bad({ siteId: w.site, name: "x", scope: { kind: "everything" } }))).toEqual([
      "invalid_scope",
    ]);
    expect(
      codes(
        await bad({
          siteId: w.site,
          name: "x",
          scope: { kind: "location", locationId: a.id, extra: 1 },
        }),
      ),
    ).toEqual(["invalid_scope"]);
    expect(
      codes(await bad({ siteId: w.site, name: "x", scope: { kind: "site" }, more: 1 })),
    ).toEqual(["invalid_request"]);
    expect(codes(await bad({ siteId: randomUUID(), name: "x", scope: { kind: "site" } }))).toEqual([
      "unknown_site",
    ]);
  });
});

describe("one item marked missing (S-3210)", () => {
  const flags = async (w: World) =>
    ok(await service.missingRecords(ctx(w, w.cataloger))).map((m) => m.recordId);

  it("is flagged with who, when, why and where it should be, until it is found", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const jug = await newVase(w, "Invented jug", a.id);
    expect(ok(await service.recordMissing(ctx(w, w.cataloger), jug.id))).toEqual({
      missing: [],
      mayMark: true,
    });
    const marked = ok(
      await service.markMissing(ctx(w, w.cataloger), {
        recordId: jug.id,
        missing: true,
        note: " Not on the shelf. ",
      }),
    );
    expect(marked.missing).toMatchObject([
      {
        recordId: jug.id,
        siteId: w.site,
        inventoryId: null,
        inventoryName: null,
        incidentId: null,
        note: "Not on the shelf.",
        expectedLabel: "Invented Room A",
      },
    ]);
    expect(marked.missing[0]?.markedBy).toBeTruthy();
    const again = { recordId: jug.id, missing: true };
    expect(codes(await service.markMissing(ctx(w, w.cataloger), again))).toEqual([
      "already_missing",
    ]);
    const found = { recordId: jug.id, missing: false };
    expect(ok(await service.markMissing(ctx(w, w.cataloger), found)).missing).toEqual([]);
    expect(codes(await service.markMissing(ctx(w, w.cataloger), found))).toEqual(["not_missing"]);
    expect(await flags(w)).toEqual([]);
    // Missing once more, then moved: the move says where it is.
    ok(await service.markMissing(ctx(w, w.cataloger), again));
    expect(await flags(w)).toEqual([jug.id]);
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: jug.id,
        locationId: (await place(w, "Invented Room B")).id,
        movedOn: "2026-12-15",
        reason: "correction",
      }),
    );
    expect(await flags(w)).toEqual([]);
  });

  it("goes by whichever came last, a mark or a finished inventory", async () => {
    await ready();
    const w = await world();
    const a = await place(w, "Invented Room A");
    const jug = await newVase(w, "Invented jug", a.id);
    const check = async (found: boolean) => {
      const started = ok(
        await service.startInventory(ctx(w, w.cataloger), {
          siteId: w.site,
          name: "Room A",
          scope: { kind: "location", locationId: a.id },
        }),
      );
      const now = ok(
        await service.markInventoryRecord(
          ctx(w, w.cataloger),
          started.id,
          found
            ? { recordId: jug.id, action: "found", locationId: a.id }
            : { recordId: jug.id, action: "missing" },
        ),
      );
      ok(
        await service.finishInventory(ctx(w, w.cataloger), started.id, {
          expectedVersion: now.version,
          confirm: true,
        }),
      );
    };
    await check(false);
    expect(await flags(w)).toEqual([jug.id]);
    // "Found it" clears what an inventory said.
    ok(await service.markMissing(ctx(w, w.cataloger), { recordId: jug.id, missing: false }));
    expect(await flags(w)).toEqual([]);
    ok(await service.markMissing(ctx(w, w.cataloger), { recordId: jug.id, missing: true }));
    expect(await flags(w)).toEqual([jug.id]);
    // And an inventory that finds it clears a mark.
    await check(true);
    expect(await flags(w)).toEqual([]);
  });

  it("is for people who may edit the site's catalog, seen by those who may view it", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const jug = await newVase(w, "Invented jug", null);
    const mark = { recordId: jug.id, missing: true };
    expect(codes(await service.markMissing(ctx(w, w.reader), mark))).toEqual(["not_permitted"]);
    ok(await service.markMissing(ctx(w, w.cataloger), mark));
    expect(ok(await service.recordMissing(ctx(w, w.reader), jug.id))).toMatchObject({
      missing: [{ recordId: jug.id, expectedLabel: null }],
      mayMark: false,
    });
    // Another organization's person learns nothing and changes nothing.
    const outside = ctx(other, other.cataloger);
    expect(ok(await service.recordMissing(outside, jug.id))).toEqual({
      missing: [],
      mayMark: false,
    });
    expect((await service.markMissing(outside, { recordId: jug.id, missing: false })).ok).toBe(
      false,
    );
    expect(ok(await service.missingDetails(outside))).toEqual([]);
    // Only objects and units go missing, and a mark is given in full.
    for (const bad of [
      { recordId: w.conservator.id, missing: true },
      { recordId: jug.id },
      { recordId: jug.id, missing: "yes" },
      { recordId: jug.id, missing: true, note: "x".repeat(2001) },
      { recordId: jug.id, missing: true, since: "2020-01-01" },
    ]) {
      expect((await service.markMissing(ctx(w, w.cataloger), bad)).ok).toBe(false);
    }
  });

  it("someone of another site of the organization isn't told, and can't mark", async () => {
    await ready();
    const w = await world();
    const jug = await newVase(w, "Invented jug", null);
    ok(await service.markMissing(ctx(w, w.cataloger), { recordId: jug.id, missing: true }));
    const second = await makeSite(service, w.root, w.org, "Invented second site");
    const elsewhere = await folks.member(w.org, `elsewhere-${newRecordId()}`);
    await grant(service, w.root, w.org, { userId: elsewhere, role: "cataloger", siteId: second });
    expect(ok(await service.missingRecords(ctx(w, elsewhere)))).toEqual([]);
    expect(ok(await service.missingDetails(ctx(w, elsewhere)))).toEqual([]);
    expect(ok(await service.recordMissing(ctx(w, elsewhere), jug.id))).toEqual({
      missing: [],
      mayMark: false,
    });
    expect(
      (await service.markMissing(ctx(w, elsewhere), { recordId: jug.id, missing: false })).ok,
    ).toBe(false);
  });

  it("keeps every mark as it was written, whoever writes, unseen by the public reader", async () => {
    await ready();
    const w = await world();
    const jug = await newVase(w, "Invented jug", null);
    ok(await service.markMissing(ctx(w, w.cataloger), { recordId: jug.id, missing: true }));
    for (const change of [
      sql`UPDATE public.missing_marks SET missing = false`,
      sql`DELETE FROM public.missing_marks`,
    ]) {
      await expect(s.owner.execute(change)).rejects.toThrow();
      await expect(s.writer.execute(change)).rejects.toThrow();
    }
    await expect(s.reader.rows(sql`SELECT 1 FROM public.missing_marks`)).rejects.toThrow();
  });
});
