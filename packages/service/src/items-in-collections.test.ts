// An item (an object record) filed in one collection (S-373a, D-373),
// through the service over a fresh database as the writer role: an item's
// collection is its `parentId`, saved by the ordinary record update; only an
// archival unit that isn't an item takes it; the database refuses what the
// writer would (a direct write); a unit holding items can't become an item;
// a scoped grant on a collection covers the items filed in it and their
// scans, and nothing else; and filing follows D-074's rule of the place it
// leaves and the place it goes. Every person, site and record is invented.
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
  insertIdentifierType,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  recordDependents,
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
    const role = `oculus_s373_writer_${newRecordId().slice(0, 8)}`;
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

interface World {
  org: OrganizationId;
  s1: SiteId;
  s2: SiteId;
  root: UserId;
  /** A cataloger on s1; a reader on s2 only; a reader on s1. */
  cataloger: UserId;
  reader2: UserId;
  reader1: UserId;
  fonds: RecordId;
  seriesA: RecordId;
  seriesB: RecordId;
  file: RecordId;
  item1: RecordId;
  item2: RecordId;
  collection: RecordId;
  unfiled: RecordId;
  /** A fonds on site two. */
  elsewhere: RecordId;
  /** A file on site two filed by the system manager under seriesA (site one). */
  crossSite: RecordId;
  /** An object record on site one. */
  object: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-unit",
      organizationId: org,
      label: "Archival description",
      appliesTo: ["archival_unit", "object", "digital_asset", "agent"],
      fields: [
        {
          key: "scope",
          label: "Scope and content",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    }),
  );
  ok(
    await s.owner.transaction((q) =>
      insertIdentifierType(q, {
        organizationId: org,
        key: "call_number",
        label: "Call number",
        uniqueness: "none",
        pattern: "MS-##",
      }),
    ),
  );
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented site one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented site two ${tag}`);
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: s1 });
  const reader2 = await folks.member(org, `reader2-${tag}`);
  await grant(service, root, org, { userId: reader2, role: "read_only", siteId: s2 });
  const reader1 = await folks.member(org, `reader1-${tag}`);
  await grant(service, root, org, { userId: reader1, role: "read_only", siteId: s1 });
  const unit = async (
    siteId: SiteId,
    title: string,
    level: string,
    parentId?: RecordId,
    callNumber?: string,
  ) =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId },
        {
          kind: "archival_unit",
          title,
          level,
          templateKey: "t-unit",
          fields: {},
          ...(parentId === undefined ? {} : { parentId }),
        },
        callNumber === undefined
          ? {}
          : {
              identifiers: {
                current: [{ type: "call_number", value: callNumber, primary: true }],
                former: [],
              },
            },
      ),
    ).record.id;
  const fonds = await unit(s1, "Invented Harbor Company records", "fonds", undefined, "MS-10");
  const seriesB = await unit(s1, "Invented ledgers", "series", fonds, "MS-12");
  const seriesA = await unit(s1, "Invented correspondence", "series", fonds, "MS-11");
  const file = await unit(s1, "Invented letters, 1901", "file", seriesA);
  const item1 = await unit(s1, "Invented letter to the harbor master", "item", file);
  const item2 = await unit(s1, "Invented letter from the mayor", "item", file);
  const collection = await unit(s1, "Invented Lighthouse Keepers collection", "collection");
  const unfiled = await unit(s1, "Invented loose photograph", "item");
  const elsewhere = await unit(s2, "Invented Site Two papers", "fonds");
  const crossSite = await unit(s2, "Invented cross-site file", "file", seriesA);
  const object = ok(
    await service.createRecord(
      { organizationId: org, actor: actorOf(root), siteId: s1 },
      { kind: "object", title: "Invented lantern", templateKey: "t-unit", fields: {} },
    ),
  ).record.id;
  return {
    org,
    s1,
    s2,
    root,
    cataloger,
    reader2,
    reader1,
    fonds,
    seriesA,
    seriesB,
    file,
    item1,
    item2,
    collection,
    unfiled,
    elsewhere,
    crossSite,
    object,
  };
}

const at = (w: World, user: UserId, site: SiteId | null = w.s1) => ({
  organizationId: w.org,
  actor: actorOf(user),
  ...(site === null ? {} : { siteId: site }),
});

async function file(w: World, user: UserId, id: RecordId, parentId: RecordId | null) {
  const read = ok(await service.readRecord(at(w, w.root), id));
  const rest = Object.fromEntries(
    Object.entries(read.record).filter(([key]) => key !== "parentId"),
  );
  return service.updateRecord(
    at(w, user),
    id,
    { ...rest, ...(parentId === null ? {} : { parentId }) },
    { expectedVersion: read.version },
  );
}

async function scan(w: World, of: RecordId): Promise<RecordId> {
  return ok(
    await service.createRecord(at(w, w.root), {
      kind: "digital_asset",
      title: "Invented scan of the lantern",
      mediaType: "image/tiff",
      represents: of,
      templateKey: "t-unit",
      fields: {},
    }),
  ).record.id;
}

describe("an item filed in one collection (S-373a)", () => {
  it("files an item in a collection, keeps it in versions, and takes it out again", async () => {
    await ready();
    const w = await world();
    ok(await file(w, w.cataloger, w.object, w.collection));
    const read = ok(await service.readRecord(at(w, w.reader1), w.object));
    expect(read.record.kind).toBe("object");
    expect((read.record as { parentId?: string }).parentId).toBe(w.collection);
    // Filed in a series, a file and a fonds too: any level but item.
    ok(await file(w, w.cataloger, w.object, w.seriesA));
    ok(await file(w, w.cataloger, w.object, w.file));
    ok(await file(w, w.cataloger, w.object, w.fonds));
    ok(await file(w, w.cataloger, w.object, null));
    const after = ok(await service.readRecord(at(w, w.reader1), w.object));
    expect((after.record as { parentId?: string }).parentId).toBeUndefined();
  });

  it("makes a new item already filed in a collection", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.createRecord(at(w, w.cataloger), {
        kind: "object",
        title: "Invented brass bell",
        templateKey: "t-unit",
        fields: {},
        parentId: w.collection,
      }),
    );
    expect((made.record as { parentId?: string }).parentId).toBe(w.collection);
  });

  it("refuses an item-level unit, another item, a missing record and another site's unit", async () => {
    await ready();
    const w = await world();
    const other = await world();
    expect(codes(await file(w, w.cataloger, w.object, w.item1))).toContain("wrong_level");
    const second = ok(
      await service.createRecord(at(w, w.root), {
        kind: "object",
        title: "Invented oar",
        templateKey: "t-unit",
        fields: {},
      }),
    ).record.id;
    expect(codes(await file(w, w.cataloger, w.object, second))).toContain("missing_parent");
    expect(codes(await file(w, w.cataloger, w.object, newRecordId()))).toContain("missing_parent");
    expect((await file(w, w.cataloger, w.object, other.collection)).ok).toBe(false);
    // A unit on a site the cataloger doesn't work on reads as missing.
    expect((await file(w, w.cataloger, w.object, w.elsewhere)).ok).toBe(false);
    // A reader may not file anything.
    expect((await file(w, w.reader1, w.object, w.collection)).ok).toBe(false);
    const read = ok(await service.readRecord(at(w, w.root), w.object));
    expect((read.record as { parentId?: string }).parentId).toBeUndefined();
  });

  it("refuses making a unit that holds items an item", async () => {
    await ready();
    const w = await world();
    ok(await file(w, w.cataloger, w.object, w.collection));
    const read = ok(await service.readRecord(at(w, w.root), w.collection));
    const changed = await service.updateRecord(
      at(w, w.cataloger),
      w.collection,
      { ...read.record, level: "item" },
      { expectedVersion: read.version },
    );
    expect(codes(changed)).toContain("wrong_level");
  });

  it("is refused by the database for a writer that skips the checks", async () => {
    await ready();
    const w = await world();
    // A direct write, as any direct SQL writer must make it (T-029).
    const direct = (id: RecordId, set: ReturnType<typeof sql>) =>
      s.owner.transaction(async (q) => {
        await q.execute(sql`UPDATE public.records SET ${set}, version = version + 1
          WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`);
        await storeDirectVersion(q, w.org, id);
      });
    const parent = (to: RecordId) => sql`parent_id = ${to}::uuid`;
    await expect(direct(w.object, parent(w.item1))).rejects.toThrow(
      /records_item_collection|filed only/,
    );
    const agent = ok(
      await service.createRecord(at(w, w.root), {
        kind: "agent",
        agentType: "person",
        title: "Invented Keeper",
        templateKey: "t-unit",
        fields: {},
      }),
    ).record.id;
    await expect(direct(w.object, parent(agent))).rejects.toThrow(
      /records_item_collection|filed only/,
    );
    // An agent, place or event still has no parent at all.
    await expect(direct(agent, parent(w.collection))).rejects.toThrow(/records_parent_kinds/);
    await direct(w.object, parent(w.collection));
    await expect(direct(w.collection, sql`level = 'item'`)).rejects.toThrow(
      /records_item_collection|can't become an item/,
    );
  });

  it("lets a grant scoped to a collection reach the items filed in it and their scans, and no others", async () => {
    await ready();
    const w = await world();
    const scoped = await folks.member(w.org, `scoped-${String(count)}`);
    await grant(service, w.root, w.org, {
      userId: scoped,
      role: "cataloger",
      siteId: w.s1,
      scope: w.collection,
    });
    const picture = await scan(w, w.object);
    // Not filed: outside the arrangement, so the scoped grant doesn't reach it.
    expect((await service.readRecord(at(w, scoped), w.object)).ok).toBe(false);
    expect((await service.readRecord(at(w, scoped), picture)).ok).toBe(false);
    // Filing it there needs the edit permission where it leaves (only a
    // whole-catalog grant reaches an unfiled item).
    expect((await file(w, scoped, w.object, w.collection)).ok).toBe(false);
    ok(await file(w, w.cataloger, w.object, w.collection));
    ok(await service.readRecord(at(w, scoped), w.object));
    ok(await service.readRecord(at(w, scoped), picture));
    // It may edit it there, but not move it out to a place it doesn't reach.
    const read = ok(await service.readRecord(at(w, scoped), w.object));
    ok(
      await service.updateRecord(
        at(w, scoped),
        w.object,
        { ...read.record, title: "Invented ship's lantern" },
        { expectedVersion: read.version },
      ),
    );
    expect((await file(w, scoped, w.object, w.fonds)).ok).toBe(false);
    expect((await file(w, scoped, w.object, null)).ok).toBe(false);
    // Filed elsewhere by someone else: out of its reach again.
    ok(await file(w, w.cataloger, w.object, w.seriesB));
    expect((await service.readRecord(at(w, scoped), w.object)).ok).toBe(false);
    expect((await service.readRecord(at(w, scoped), picture)).ok).toBe(false);
  });

  it("doesn't count filed items as records that inherit from their collection", async () => {
    await ready();
    const w = await world();
    ok(await file(w, w.cataloger, w.object, w.collection));
    const picture = await scan(w, w.object);
    const below = await recordDependents(s.owner, w.org, w.collection);
    expect(below.map((d) => d.id)).not.toContain(w.object);
    expect(below.map((d) => d.id)).not.toContain(picture);
    // The item's own scans still depend on the item.
    expect((await recordDependents(s.owner, w.org, w.object)).map((d) => d.id)).toEqual([picture]);
  });

  it("counts filed items among the items below a unit on the Collections screen (S-373b)", async () => {
    await ready();
    const w = await world();
    const before = ok(await service.listCollections(at(w, w.reader1)));
    const fondsBefore = before.collections.find((c) => c.recordId === w.fonds);
    ok(await file(w, w.cataloger, w.object, w.file));
    const after = ok(await service.listCollections(at(w, w.reader1)));
    const fonds = after.collections.find((c) => c.recordId === w.fonds);
    expect(fonds?.below?.items).toBe((fondsBefore?.below?.items ?? 0) + 1);
    expect(fonds?.below?.units).toBe(fondsBefore?.below?.units);
    // The item is still no "part" a unit is listed with, and no move target.
    expect(fonds?.parts).toBe(fondsBefore?.parts);
  });
});
