// A record's own position on a map through the service (S-493 part a,
// D-637, D-484), over a fresh database as the writer role: anyone who sees
// the record reads it; an editor sets it while the record is a draft, a
// publisher once it is published; a place keeps its own coordinates; the
// public reader gets only published records' points, blurred ones at their
// cell's middle and hidden ones left out. Every name and place is invented.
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
  grantPublicReaderRole,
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

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_s493_writer_${suffix}`, `oculus_s493_reader_${suffix}`];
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
    const as = (role: string): Database => {
      const u = new URL(testDb.url);
      u.username = role;
      return openDatabase(u.toString(), { max: 4 });
    };
    return { testDb, owner, writer: as(roles[0] ?? ""), reader: as(roles[1] ?? ""), roles };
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
  cataloger: UserId;
  watcher: UserId;
  stranger: UserId;
  root: UserId;
  grave: RecordId;
  draft: RecordId;
  place: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  for (const [key, appliesTo] of [
    ["t-object", ["object"]],
    ["t-place", ["place"]],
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
            label: "description",
            kind: "text",
            required: false,
            repeatable: false,
            visibility: "public" as const,
            inherited: false,
          },
          {
            key: "rights",
            label: "rights",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public" as const,
            inherited: false,
          },
          {
            key: "where",
            label: "where",
            kind: "place",
            required: false,
            repeatable: true,
            visibility: "public" as const,
            inherited: false,
          },
        ],
      }),
    );
  }
  ok(
    await service.saveDublinCoreMapping(
      { organizationId: org, actor: actorOf(folks.root) },
      "t-object",
      {
        entries: [
          { field: "description", term: "description" },
          { field: "rights", term: "rights" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const watcher = await folks.member(org, `watcher-${tag}`);
  await grant(service, root, org, { userId: watcher, role: "read_only", siteId: site });
  const stranger = await folks.member(org, `stranger-${tag}`);
  await grant(service, root, org, { userId: stranger, role: "cataloger", siteId: otherSite });
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const make = async (title: string, kind: "object" | "place" = "object") =>
    ok(
      await service.createRecord(at, {
        kind,
        title,
        templateKey: kind === "place" ? "t-place" : "t-object",
        fields: {
          description: "Invented.",
          rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        },
      }),
    ).record;
  const grave = await make("Invented headstone");
  const draft = await make("Invented carved paddle");
  const place = await make("Invented Bayou", "place");
  return {
    org,
    site,
    cataloger,
    watcher,
    stranger,
    root,
    grave: grave.id,
    draft: draft.id,
    place: place.id,
  };
}

const who = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });

async function publicPoints(w: World) {
  const [row] = await s.reader.rows<{
    points: { id: string; lat: number; lng: number; placeId?: string }[];
  }>(sql`
    SELECT public.public_record_points(${w.org}::uuid, ${w.site}::uuid) AS points`);
  return row?.points ?? [];
}

describe("a record's own position on a map (S-493)", () => {
  it("is read by anyone who sees the record and set by its editor while a draft", async () => {
    await ready();
    const w = await world();
    const empty = ok(await service.recordPosition(who(w, w.watcher), w.draft));
    expect(empty).toEqual({ recordId: w.draft, position: null, canChange: false });
    expect(
      codes(
        await service.setRecordPosition(who(w, w.watcher), w.draft, {
          position: { latitude: 29.46, longitude: -95.05 },
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(codes(await service.recordPosition(who(w, w.stranger), w.draft))).toEqual([
      "unknown_record",
    ]);
    const set = ok(
      await service.setRecordPosition(who(w, w.cataloger), w.draft, {
        position: { latitude: 29.46, longitude: -95.05 },
      }),
    );
    expect(set.position).toMatchObject({
      latitude: 29.46,
      longitude: -95.05,
      precision: "exact",
      setBy: w.cataloger,
    });
    const changed = ok(
      await service.setRecordPosition(who(w, w.cataloger), w.draft, {
        position: { latitude: -33.5, longitude: 151.25, precision: "blurred" },
      }),
    );
    expect(changed.position).toMatchObject({ latitude: -33.5, precision: "blurred" });
    const off = ok(
      await service.setRecordPosition(who(w, w.cataloger), w.draft, { position: null }),
    );
    expect(off.position).toBeNull();
  });

  it("refuses a place, numbers out of range, an unknown precision and extra keys", async () => {
    await ready();
    const w = await world();
    const set = (position: unknown) =>
      service.setRecordPosition(who(w, w.root), w.draft, { position });
    expect(codes(await set({ latitude: 91, longitude: 0 }))).toEqual(["invalid_latitude"]);
    expect(codes(await set({ latitude: 0, longitude: -180.5 }))).toEqual(["invalid_longitude"]);
    expect(codes(await set({ latitude: "29", longitude: 0 }))).toEqual(["invalid_latitude"]);
    expect(codes(await set({ latitude: 0, longitude: 0, precision: "fuzzy" }))).toEqual([
      "invalid_precision",
    ]);
    expect(codes(await set({ latitude: 0, longitude: 0, height: 3 }))).toEqual(["invalid_request"]);
    expect(
      codes(
        await service.setRecordPosition(who(w, w.root), w.place, {
          position: { latitude: 29.4, longitude: -95.1 },
        }),
      ),
    ).toEqual(["place_has_coordinates"]);
    expect(
      codes(await service.setRecordPosition(who(w, w.root), newRecordId(), { position: null })),
    ).toEqual(["unknown_record"]);
  });

  it("is a publisher's to change once published, and public maps get only what they may show", async () => {
    await ready();
    const w = await world();
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    ok(
      await service.setRecordPosition(who(w, w.cataloger), w.grave, {
        position: { latitude: 29.4612, longitude: -95.0487, precision: "blurred" },
      }),
    );
    ok(
      await service.setRecordPosition(who(w, w.cataloger), w.draft, {
        position: { latitude: 10, longitude: 10 },
      }),
    );
    // Neither is published yet: no public point.
    expect(await publicPoints(w)).toEqual([]);
    ok(await service.publish(at, w.grave, { expectedVersion: 1 }));
    expect(ok(await service.recordPosition(who(w, w.cataloger), w.grave)).canChange).toBe(false);
    expect(
      codes(
        await service.setRecordPosition(who(w, w.cataloger), w.grave, {
          position: { latitude: 29.4612, longitude: -95.0487 },
        }),
      ),
    ).toEqual(["not_permitted"]);
    // Blurred: the middle of its 0.01 degree cell, never the true spot.
    expect(await publicPoints(w)).toEqual([
      { id: w.grave, kind: "object", lat: 29.465, lng: -95.045, precision: "blurred" },
    ]);
    ok(
      await service.setRecordPosition(who(w, w.root), w.grave, {
        position: { latitude: 29.4612, longitude: -95.0487, precision: "hidden" },
      }),
    );
    expect(await publicPoints(w)).toEqual([]);
    ok(
      await service.setRecordPosition(who(w, w.root), w.grave, {
        position: { latitude: 29.4612, longitude: -95.0487, precision: "exact" },
      }),
    );
    expect(await publicPoints(w)).toEqual([
      { id: w.grave, kind: "object", lat: 29.4612, lng: -95.0487, precision: "exact" },
    ]);
    // The public reader can't read the table itself.
    await expect(
      s.reader.rows(sql`SELECT count(*) FROM public.record_positions`),
    ).rejects.toThrow();
  });

  it("takes the first public place a record links to when it has no position of its own (S-493b)", async () => {
    await ready();
    const w = await world();
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
    const place = async (title: string, coordinates?: { lat: number; lng: number }) =>
      ok(
        await service.createRecord(at, {
          kind: "place",
          title,
          templateKey: "t-place",
          fields: { description: "Invented.", rights },
          ...(coordinates === undefined ? {} : { coordinates }),
        }),
      ).record.id;
    const bayou = await place("Invented Creek", { lat: 29.46, lng: -95.05 });
    const unmapped = await place("Invented Prairie");
    const hidden = await place("Invented Marsh", { lat: 10, lng: 10 });
    const object = async (title: string, where: RecordId[]) =>
      ok(
        await service.createRecord(at, {
          kind: "object",
          title,
          templateKey: "t-object",
          fields: {
            description: "Invented.",
            rights,
            where: where.map((recordId) => ({ label: "Somewhere invented", recordId })),
          },
        }),
      ).record.id;
    // The first place has no coordinates, so the next one is taken.
    const bucket = await object("Invented bucket", [unmapped, bayou]);
    // Its only place is never published on the site: no point.
    const net = await object("Invented net", [hidden]);
    // Its own position is hidden: the place doesn't stand in for it.
    const lure = await object("Invented lure", [bayou]);
    ok(
      await service.setRecordPosition(who(w, w.root), lure, {
        position: { latitude: 1, longitude: 1, precision: "hidden" },
      }),
    );
    // Its own position wins over the place.
    const oar = await object("Invented oar", [bayou]);
    ok(
      await service.setRecordPosition(who(w, w.root), oar, {
        position: { latitude: 2, longitude: 3 },
      }),
    );
    for (const id of [bayou, unmapped, bucket, net, lure, oar]) {
      ok(await service.publish(at, id, { expectedVersion: 1 }));
    }
    const points = await publicPoints(w);
    expect(points).toEqual(
      [
        // Nobody has said the place's point is exact, so it is an estimate (T-210).
        {
          id: bucket,
          kind: "object",
          lat: 29.46,
          lng: -95.05,
          precision: "exact",
          placeId: bayou,
          approximate: true,
        },
        { id: oar, kind: "object", lat: 2, lng: 3, precision: "exact" },
      ].sort((a, b) => (a.id < b.id ? -1 : 1)),
    );
    // Once the place is withdrawn from the site, it stands in for nothing.
    ok(await service.withdraw(at, bayou, { expectedVersion: 2 }));
    expect((await publicPoints(w)).map((p) => p.id)).toEqual([oar]);
  });

  it("gives the map to pick on, opened at a linked place the person may see (S-493b part 2)", async () => {
    await ready();
    const w = await world();
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
    const place = async (siteId: SiteId, coordinates?: { lat: number; lng: number }) =>
      ok(
        await service.createRecord(
          { ...at, siteId },
          {
            kind: "place",
            title: "Invented Landing",
            templateKey: "t-place",
            fields: { description: "Invented.", rights },
            ...(coordinates === undefined ? {} : { coordinates }),
          },
        ),
      ).record.id;
    const elsewhere = await makeSite(service, w.root, w.org, "Invented annex");
    const unseen = await place(elsewhere, { lat: 10, lng: 10 });
    const unmapped = await place(w.site);
    const landing = await place(w.site, { lat: 29.46, lng: -95.05 });
    const later = await place(w.site, { lat: 1, lng: 2 });
    const object = async (where: RecordId[]) =>
      ok(
        await service.createRecord(at, {
          kind: "object",
          title: "Invented skiff",
          templateKey: "t-object",
          fields: {
            description: "Invented.",
            rights,
            where: where.map((recordId) => ({ label: "Somewhere invented", recordId })),
          },
        }),
      ).record.id;
    const skiff = await object([unseen, unmapped, landing, later]);
    const osm = { template: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", maxZoom: 19 };
    // The first place is on a site the cataloger doesn't work on, the next has no coordinates.
    const map = ok(await service.recordPositionMap(who(w, w.cataloger), skiff));
    expect(map.tiles).toMatchObject(osm);
    expect(map.linkedPlace).toEqual({ latitude: 29.46, longitude: -95.05 });
    expect(ok(await service.recordPositionMap(who(w, w.root), skiff)).linkedPlace).toEqual({
      latitude: 10,
      longitude: 10,
    });
    expect(ok(await service.recordPositionMap(who(w, w.cataloger), w.draft)).linkedPlace).toBe(
      null,
    );
    // Only for someone who may change the position, on a record of their own sites, not a place.
    expect(codes(await service.recordPositionMap(who(w, w.watcher), skiff))).toEqual([
      "not_permitted",
    ]);
    expect(codes(await service.recordPositionMap(who(w, w.stranger), skiff))).toEqual([
      "unknown_record",
    ]);
    expect(codes(await service.recordPositionMap(who(w, w.root), landing))).toEqual([
      "place_has_coordinates",
    ]);

    // The System settings' provider; none when maps are off or the stored one can't be used.
    const root = who(w, w.root);
    const before = ok(await service.readSystemSettings(root));
    const tiles = {
      template: "https://tiles.example.org/{z}/{x}/{y}.png",
      attribution: "© Invented Maps",
      maxZoom: 12,
    };
    let version = before.version;
    const change = async (mapTiles: unknown) => {
      version = ok(
        await service.changeSystemSettings(
          root,
          { ...before.settings, mapTiles },
          { expectedVersion: version },
        ),
      ).version;
    };
    await change(tiles);
    expect(ok(await service.recordPositionMap(who(w, w.cataloger), skiff)).tiles).toEqual(tiles);
    await change(null);
    expect(ok(await service.recordPositionMap(who(w, w.cataloger), skiff)).tiles).toBeNull();
    await s.owner.execute(sql`
      UPDATE public.system_settings SET version = version + 1, changed_at = now(), settings = jsonb_set(settings, '{mapTiles}',
        ${JSON.stringify({ ...tiles, template: "https://{x}.example.org/{z}/{y}.png" })}::jsonb)`);
    expect(ok(await service.recordPositionMap(who(w, w.cataloger), skiff)).tiles).toBeNull();
    await s.owner.execute(sql`DELETE FROM public.system_settings`);
  });

  it("gives the place form the same map, and only to someone who makes or changes records", async () => {
    await ready();
    const w = await world();
    const own = ok(await service.recordPositionMap(who(w, w.cataloger), w.draft)).tiles;
    expect(own).not.toBeNull();
    expect(ok(await service.placeMap(who(w, w.cataloger)))).toEqual({ tiles: own });
    expect(ok(await service.placeMap(who(w, w.root)))).toEqual({ tiles: own });
    expect(codes(await service.placeMap(who(w, w.watcher)))).toEqual(["not_permitted"]);
    // Someone of no organization here is told no more.
    expect(codes(await service.placeMap(who(w, newRecordId() as unknown as UserId)))).toEqual([
      "not_permitted",
    ]);
    const root = who(w, w.root);
    const before = ok(await service.readSystemSettings(root));
    ok(
      await service.changeSystemSettings(
        root,
        { ...before.settings, mapTiles: null },
        { expectedVersion: before.version },
      ),
    );
    expect(ok(await service.placeMap(who(w, w.cataloger)))).toEqual({ tiles: null });
    await s.owner.execute(sql`DELETE FROM public.system_settings`);
  });
});
