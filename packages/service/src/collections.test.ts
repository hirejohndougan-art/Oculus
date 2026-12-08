// The Collections screen through the service (S-310, D-341), over a fresh
// database as the writer role: the working site's archival units filed under
// nothing with their level, identifier, state and what is below them; a
// unit's parts a page at a time with the path above it; the move picker's
// targets; and above all that lists, counts and paths come only from units
// the person may see (the working site, sites they see whole), and that
// another site's, another organization's or a non-unit record answers like a
// missing one. Moving a unit is the ordinary update of its parent: the last
// tests show the checks the screen relies on. Every person, site and record
// here is invented.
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
    const role = `oculus_s310_writer_${newRecordId().slice(0, 8)}`;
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
      appliesTo: ["archival_unit", "object"],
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

describe("listCollections (S-310)", () => {
  it("lists the working site's top-level units by title, with what is below each", async () => {
    await ready();
    const w = await world();
    const list = ok(await service.listCollections(at(w, w.reader1)));
    expect(list.collections.map((c) => c.recordId)).toEqual([w.fonds, w.collection, w.unfiled]);
    expect(list.next).toBeUndefined();
    const fonds = list.collections[0];
    expect(fonds).toMatchObject({
      title: "Invented Harbor Company records",
      level: "fonds",
      identifier: "MS-10",
      siteId: w.s1,
      parentId: null,
      state: "draft",
      parts: 2,
      // Two series and a file; two items. The site-two file under the
      // series isn't counted: the list reads site one only.
      below: { units: 3, items: 2, capped: false },
    });
    expect(list.collections[1]).toMatchObject({
      level: "collection",
      identifier: null,
      parts: 0,
      below: { units: 0, items: 0, capped: false },
    });
    // A unit not filed yet is listed with its level, so it can be filed.
    expect(list.collections[2]).toMatchObject({ level: "item", parts: 0 });
  });

  it("searches by words of the title and pages", async () => {
    await ready();
    const w = await world();
    const found = ok(await service.listCollections(at(w, w.reader1), { query: "lighthouse" }));
    expect(found.collections.map((c) => c.recordId)).toEqual([w.collection]);
    const none = ok(await service.listCollections(at(w, w.reader1), { query: "invented zebra" }));
    expect(none.collections).toEqual([]);
    const first = ok(await service.listCollections(at(w, w.reader1), { limit: 2 }));
    expect(first.collections.map((c) => c.recordId)).toEqual([w.fonds, w.collection]);
    expect(first.next).toBe("2");
    const second = ok(
      await service.listCollections(at(w, w.reader1), { limit: 2, after: first.next }),
    );
    expect(second.collections.map((c) => c.recordId)).toEqual([w.unfiled]);
    expect(second.next).toBeUndefined();
  });

  it("lists only the working site, and only for people who see it whole", async () => {
    await ready();
    const w = await world();
    const two = ok(await service.listCollections(at(w, w.reader2, w.s2)));
    // S-315: the file filed under a unit on site one is listed with the top
    // level, flagged, because its parent isn't on a site this person sees.
    expect(two.collections.map((c) => c.recordId)).toEqual([w.crossSite, w.elsewhere]);
    expect(two.collections[0]?.parentHidden).toBe(true);
    expect(two.collections[1]?.parentHidden).toBeUndefined();
    // A unit whose parent is shown isn't flagged, and the system manager's
    // unrestricted list doesn't list the cross-site file at the top.
    expect(
      ok(await service.listCollections(at(w, w.reader1))).collections.some((c) => c.parentHidden),
    ).toBe(false);
    // A site they don't work on answers like a missing one.
    expect(codes(await service.listCollections(at(w, w.reader2, w.s1)))).toEqual(["unknown_site"]);
    // With no working site, the system manager sees every site, and the
    // cross-site file is counted below the fonds.
    const all = ok(await service.listCollections(at(w, w.root, null)));
    expect(all.collections.map((c) => c.recordId)).toContain(w.elsewhere);
    expect(all.collections.map((c) => c.recordId)).not.toContain(w.crossSite);
    expect(all.collections.find((c) => c.recordId === w.fonds)?.below).toEqual({
      units: 4,
      items: 2,
      capped: false,
    });
  });

  it("gives the move picker every unit but items, without counts", async () => {
    await ready();
    const w = await world();
    const targets = ok(await service.listCollections(at(w, w.cataloger), { targets: true }));
    const ids = targets.collections.map((c) => c.recordId);
    expect(new Set(ids)).toEqual(new Set([w.fonds, w.seriesA, w.seriesB, w.file, w.collection]));
    expect(targets.collections.every((c) => c.below === undefined)).toBe(true);
    const found = ok(
      await service.listCollections(at(w, w.cataloger), { targets: true, query: "letters" }),
    );
    expect(found.collections.map((c) => c.recordId)).toEqual([w.file]);
  });

  it("refuses bad options", async () => {
    await ready();
    const w = await world();
    const me = at(w, w.reader1);
    expect(codes(await service.listCollections(me, { limit: 51 }))).toEqual(["invalid_limit"]);
    expect(codes(await service.listCollections(me, { limit: 0 }))).toEqual(["invalid_limit"]);
    expect(codes(await service.listCollections(me, { after: "-1" }))).toEqual(["invalid_after"]);
    expect(codes(await service.listCollections(me, { after: "999999" }))).toEqual([
      "invalid_after",
    ]);
    expect(codes(await service.listCollections(me, { query: "  " }))).toEqual(["invalid_query"]);
    expect(codes(await service.listCollections(me, { targets: "yes" }))).toEqual([
      "invalid_options",
    ]);
    expect(codes(await service.listCollections(me, { sort: "title" }))).toEqual([
      "invalid_options",
    ]);
  });
});

describe("siteAbilities edit (S-315)", () => {
  it("says whether the person may edit on the working site", async () => {
    await ready();
    const w = await world();
    expect(ok(await service.siteAbilities(at(w, w.cataloger))).edit).toBe(true);
    expect(ok(await service.siteAbilities(at(w, w.reader1))).edit).toBe(false);
    expect(ok(await service.siteAbilities(at(w, w.root, null))).edit).toBe(true);
  });
});

describe("collectionParts (S-310)", () => {
  it("gives a unit, the units above it and its parts by identifier", async () => {
    await ready();
    const w = await world();
    const top = ok(await service.collectionParts(at(w, w.reader1), w.fonds));
    expect(top.unit).toMatchObject({ recordId: w.fonds, below: { units: 3, items: 2 } });
    expect(top.path).toEqual([]);
    // MS-11 before MS-12, though made after it.
    expect(top.parts.map((p) => p.recordId)).toEqual([w.seriesA, w.seriesB]);
    expect(top.parts[0]).toMatchObject({ identifier: "MS-11", parts: 1 });
    expect(top.parts[0]?.below).toBeUndefined();
    const file = ok(await service.collectionParts(at(w, w.reader1), w.file));
    expect(file.path?.map((p) => p.recordId)).toEqual([w.fonds, w.seriesA]);
    expect(file.path?.[0]).toEqual({
      recordId: w.fonds,
      title: "Invented Harbor Company records",
      level: "fonds",
    });
    // Untitled-by-number parts by title.
    expect(file.parts.map((p) => p.recordId)).toEqual([w.item2, w.item1]);
  });

  it("pages the parts; later pages leave out the unit and its path", async () => {
    await ready();
    const w = await world();
    const first = ok(await service.collectionParts(at(w, w.reader1), w.fonds, { limit: 1 }));
    expect(first.parts.map((p) => p.recordId)).toEqual([w.seriesA]);
    expect(first.next).toBe("1");
    const second = ok(
      await service.collectionParts(at(w, w.reader1), w.fonds, { limit: 1, after: "1" }),
    );
    expect(second.unit).toBeUndefined();
    expect(second.path).toBeUndefined();
    expect(second.parts.map((p) => p.recordId)).toEqual([w.seriesB]);
    expect(second.next).toBeUndefined();
  });

  it("leaves out parts on sites the person doesn't see here", async () => {
    await ready();
    const w = await world();
    const seen = ok(await service.collectionParts(at(w, w.reader1), w.seriesA));
    expect(seen.parts.map((p) => p.recordId)).toEqual([w.file]);
    expect(seen.unit?.parts).toBe(1);
    const everything = ok(await service.collectionParts(at(w, w.root, null), w.seriesA));
    expect(new Set(everything.parts.map((p) => p.recordId))).toEqual(
      new Set([w.file, w.crossSite]),
    );
    // Site two's reader sees the cross-site file, but nothing above it.
    const fromTwo = ok(await service.collectionParts(at(w, w.reader2, w.s2), w.crossSite));
    expect(fromTwo.path).toEqual([]);
  });

  it("answers a unit elsewhere, another organization's, a non-unit or a bad ID like a missing one", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const me = at(w, w.reader1);
    for (const id of [w.elsewhere, other.fonds, w.object, newRecordId(), "not-an-id", 7]) {
      expect(codes(await service.collectionParts(me, id))).toEqual(["unknown_record"]);
    }
    expect(codes(await service.collectionParts(at(w, w.reader2, w.s2), w.fonds))).toEqual([
      "unknown_record",
    ]);
    expect(codes(await service.collectionParts(me, w.fonds, { after: "x" }))).toEqual([
      "invalid_after",
    ]);
  });
});

describe("moving a unit is the ordinary update of its parent (S-310)", () => {
  async function move(w: World, user: UserId, id: RecordId, parentId: RecordId | null) {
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

  it("moves a unit under another and back to the top for a cataloger", async () => {
    await ready();
    const w = await world();
    ok(await move(w, w.cataloger, w.collection, w.fonds));
    const top = ok(await service.listCollections(at(w, w.reader1)));
    expect(top.collections.map((c) => c.recordId)).toEqual([w.fonds, w.unfiled]);
    expect(top.collections[0]?.parts).toBe(3);
    ok(await move(w, w.cataloger, w.collection, null));
    const again = ok(await service.listCollections(at(w, w.reader1)));
    expect(again.collections.map((c) => c.recordId)).toContain(w.collection);
  });

  it("refuses a loop, a level that can't sit there, another site's unit and a reader", async () => {
    await ready();
    const w = await world();
    const other = await world();
    // The fonds under its own file: a loop.
    expect((await move(w, w.root, w.fonds, w.file)).ok).toBe(false);
    // A series under an item: items hold nothing.
    expect((await move(w, w.cataloger, w.seriesB, w.item1)).ok).toBe(false);
    // Under another organization's unit.
    expect((await move(w, w.cataloger, w.collection, other.fonds)).ok).toBe(false);
    // Under a unit on a site the cataloger doesn't work on.
    expect((await move(w, w.cataloger, w.collection, w.elsewhere)).ok).toBe(false);
    // A reader may not move anything.
    expect((await move(w, w.reader1, w.collection, w.fonds)).ok).toBe(false);
    const top = ok(await service.listCollections(at(w, w.reader1)));
    expect(top.collections.map((c) => c.recordId)).toEqual([w.fonds, w.collection, w.unfiled]);
  });
});
