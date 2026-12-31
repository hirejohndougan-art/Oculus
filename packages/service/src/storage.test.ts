// Storage levels, locations and moves through the service (T-018d, D-115),
// over a fresh database as the writer role: who may read and change them,
// core's whole-storage checks on every save, the move log written down at
// the database's time and never changed, a record that has moved can't be
// deleted, and the public reader can read none of it. Every person, place
// and record here is invented.
import { randomUUID } from "node:crypto";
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
  insertIdentifierType,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  readAuditTrail,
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
    const roles = [`oculus_t018d_writer_${suffix}`, `oculus_t018d_reader_${suffix}`];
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

async function room(w: World, name = "Invented Room 1") {
  return ok(
    await service.saveStorageLocation(
      ctx(w, w.cataloger),
      null,
      { kind: "storage", name, level: 0 },
      { expectedVersion: 0 },
    ),
  ).location;
}

describe("storage through the service (T-018d)", () => {
  it("lets a cataloger make locations and a reader see them, not change them", async () => {
    await ready();
    const w = await world();
    const r = await room(w);
    expect(
      codes(
        await service.saveStorageLocation(
          ctx(w, w.reader),
          null,
          { kind: "storage", name: "Invented Room 2", level: 0 },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["not_permitted"]);
    const seen = ok(await service.readStorage(ctx(w, w.reader)));
    expect(seen.locations.map((l) => l.location.id)).toEqual([r.id]);
    expect(seen.levelsVersion).toBe(0);
    // A rename names the version it was made from.
    const renamed = ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        r.id,
        { kind: "storage", name: "Invented Store Room", level: 0 },
        { expectedVersion: 1 },
      ),
    );
    expect(renamed.version).toBe(2);
    expect(
      codes(
        await service.saveStorageLocation(
          ctx(w, w.cataloger),
          r.id,
          { kind: "storage", name: "Invented again", level: 0 },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["version_conflict"]);
  });

  it("keeps the levels system managers'", async () => {
    await ready();
    const w = await world();
    const levels = { levels: ["Building", "Room", "Shelf", "Box"] };
    expect(
      codes(await service.saveStorageLevels(ctx(w, w.cataloger), levels, { expectedVersion: 0 })),
    ).toEqual(["not_permitted"]);
    const saved = ok(
      await service.saveStorageLevels(ctx(w, w.root), levels, { expectedVersion: 0 }),
    );
    expect(saved.version).toBe(1);
    expect(ok(await service.readStorage(ctx(w, w.reader))).levels.levels).toEqual(levels.levels);
  });

  it("records moves, works out where a record is, and lists what is overdue", async () => {
    await ready();
    const w = await world();
    const r = await room(w);
    const studio = ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        null,
        { kind: "external", name: "Invented studio", agentId: w.conservator.id },
        { expectedVersion: 0 },
      ),
    ).location;
    // A return before the record was ever placed: core refuses it.
    const early = await service.recordMove(ctx(w, w.cataloger), {
      recordId: w.vase.id,
      locationId: r.id,
      movedOn: "2026-01-02",
      reason: "return",
    });
    expect(early.ok).toBe(false);
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: r.id,
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    const out = ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: studio.id,
        movedOn: "2026-02-01",
        reason: "conservation",
        expectedReturnOn: "2026-03-01",
      }),
    );
    expect(out.recordedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    const where = ok(await service.recordStorage(ctx(w, w.reader), w.vase.id));
    expect(where.whereabouts?.current.id).toBe(studio.id);
    expect(where.whereabouts?.away).toBe(true);
    expect(where.history).toHaveLength(2);
    const late = ok(await service.overdueReturns(ctx(w, w.reader)));
    expect(late.map((x) => x.recordId)).toEqual([w.vase.id]);
    // A reader can't move it.
    expect(
      codes(
        await service.recordMove(ctx(w, w.reader), {
          recordId: w.vase.id,
          locationId: r.id,
          movedOn: "2026-03-01",
          reason: "return",
        }),
      ),
    ).toEqual(["not_permitted"]);
  });

  it("puts locations made and renamed, and moves, in the audit trail (S-064)", async () => {
    await ready();
    const w = await world();
    const r = await room(w, "Invented Room 9");
    ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        r.id,
        { kind: "storage", name: "Invented Room 9 East", level: 0 },
        { expectedVersion: 1 },
      ),
    );
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: r.id,
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    const trail = await readAuditTrail(
      s.owner,
      w.org,
      { records: "all", people: "all" },
      { limit: 100 },
    );
    const lines = trail.entries.filter((e) => e.type === "move" || e.type === "definition");
    expect(lines.find((e) => e.type === "move")).toMatchObject({
      actor: actorOf(w.cataloger),
      recordId: w.vase.id,
      title: "Invented blue vase",
      locationId: r.id,
      locationName: "Invented Room 9 East",
    });
    const location = lines.filter((e) => e.type === "definition" && e.key === r.id);
    expect(location).toEqual([
      expect.objectContaining({
        action: "changed",
        actor: actorOf(w.cataloger),
        name: "Invented Room 9 East",
        changes: ["name"],
      }),
      expect.objectContaining({ action: "created", name: "Invented Room 9" }),
    ]);
    // Moves follow the record's site (review): its site sees them, another doesn't.
    const other = await makeSite(service, w.root, w.org, `Invented other site ${String(count)}`);
    const scoped = async (site: SiteId) =>
      (
        await readAuditTrail(s.owner, w.org, { records: [site], people: [site] }, { limit: 100 })
      ).entries.filter((e) => e.type === "move");
    expect(await scoped(w.site)).toHaveLength(1);
    expect(await scoped(other)).toEqual([]);
    // A record filter keeps the record's moves and drops the definitions.
    const one = await readAuditTrail(
      s.owner,
      w.org,
      { records: "all", people: "all" },
      { recordId: w.vase.id, limit: 100 },
    );
    expect(one.entries.some((e) => e.type === "move")).toBe(true);
    expect(one.entries.some((e) => e.type === "definition")).toBe(false);
  });

  it("answers another organization's record like a missing one", async () => {
    await ready();
    const a = await world();
    const b = await world();
    const r = await room(b);
    const theirs = await service.recordMove(ctx(b, b.cataloger), {
      recordId: a.vase.id,
      locationId: r.id,
      movedOn: "2026-01-02",
      reason: "placement",
    });
    const missing = await service.recordMove(ctx(b, b.cataloger), {
      recordId: newRecordId(),
      locationId: r.id,
      movedOn: "2026-01-02",
      reason: "placement",
    });
    expect(codes(theirs)).toEqual(["unknown_record"]);
    expect(JSON.stringify(theirs)).toBe(JSON.stringify(missing));
    expect(codes(await service.recordStorage(ctx(b, b.reader), a.vase.id))).toEqual([
      "unknown_record",
    ]);
  });

  it("keeps moves as written, and records that moved", async () => {
    await ready();
    const w = await world();
    const r = await room(w);
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: r.id,
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    await expect(
      s.writer.execute(sql`UPDATE public.storage_moves SET definition = definition
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      s.writer.execute(
        sql`DELETE FROM public.storage_moves WHERE organization_id = ${w.org}::uuid`,
      ),
    ).rejects.toThrow(/permission denied/);
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    expect(codes(await service.deleteRecord(at, w.vase.id, { expectedVersion: 1 }))).toContain(
      "has_moves",
    );
    // The database checks a move's time itself.
    const id = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
    const move = (recordedAt: string | undefined) => ({
      id,
      organizationId: w.org,
      recordId: w.vase.id,
      locationId: r.id,
      movedOn: "2026-01-03",
      reason: "rehousing",
      ...(recordedAt === undefined ? {} : { recordedAt }),
    });
    for (const [recordedAt, at, code] of [
      ["2020-01-01T00:00:00.000Z", "2020-01-01T00:00:00.000Z", "OC085"],
      [undefined, "2026-01-01T00:00:00.000Z", "OC084"],
    ] as const) {
      await expect(
        s.writer.execute(sql`INSERT INTO public.storage_moves
          (organization_id, id, definition, recorded_by, recorded_at)
          VALUES (${w.org}::uuid, ${id}::uuid, ${JSON.stringify(move(recordedAt))}::jsonb,
                  ${w.cataloger}::uuid, ${at}::timestamptz)`),
      ).rejects.toMatchObject({ code });
    }
    for (const table of ["levels", "locations", "moves"]) {
      await expect(
        s.reader.rows(
          table === "levels"
            ? sql`SELECT 1 FROM public.storage_levels`
            : table === "locations"
              ? sql`SELECT 1 FROM public.storage_locations`
              : sql`SELECT 1 FROM public.storage_moves`,
        ),
      ).rejects.toThrow(/permission denied/);
    }
  });
});

describe("containers through the service (T-133a)", () => {
  async function boxOn(w: World, extra: Record<string, unknown> = {}) {
    const r = await room(w);
    return ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        null,
        {
          kind: "storage",
          name: "Invented Box 12",
          level: 2,
          parentId: r.id,
          container: true,
          ...extra,
        },
        { expectedVersion: 0 },
      ),
    ).location;
  }

  it("saves container profiles for catalogers only, with unique names, in the change log", async () => {
    await ready();
    const w = await world();
    const profile = { name: "Invented 15 x 10 x 5", width: 15, height: 10, depth: 5, unit: "in" };
    expect(
      codes(
        await service.saveContainerProfile(ctx(w, w.reader), null, profile, {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["not_permitted"]);
    const saved = ok(
      await service.saveContainerProfile(ctx(w, w.cataloger), null, profile, {
        expectedVersion: 0,
      }),
    );
    expect(saved.version).toBe(1);
    expect(
      codes(
        await service.saveContainerProfile(
          ctx(w, w.cataloger),
          null,
          { ...profile, name: "INVENTED 15 x 10 x 5" },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["duplicate_name"]);
    // Organization and ID come from the service, never the caller.
    expect(
      codes(
        await service.saveContainerProfile(
          ctx(w, w.cataloger),
          null,
          { ...profile, organizationId: newOrganizationId() },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["invalid_request"]);
    const changed = ok(
      await service.saveContainerProfile(
        ctx(w, w.cataloger),
        saved.profile.id,
        { ...profile, depth: 6 },
        { expectedVersion: 1 },
      ),
    );
    expect(changed.version).toBe(2);
    expect(ok(await service.readStorage(ctx(w, w.reader))).profiles).toEqual([
      { profile: changed.profile, version: 2 },
    ]);
    const trail = await readAuditTrail(
      s.owner,
      w.org,
      { records: "all", people: "all" },
      { limit: 100 },
    );
    expect(JSON.stringify(trail)).toContain("container_profile");
  });

  it("gives a box a barcode no other container has, and finds it by scanning", async () => {
    await ready();
    const w = await world();
    const profile = ok(
      await service.saveContainerProfile(
        ctx(w, w.cataloger),
        null,
        { name: "Invented record carton", width: 15, height: 10, depth: 12, unit: "in" },
        { expectedVersion: 0 },
      ),
    ).profile;
    const box = await boxOn(w, {
      containerType: "Box",
      indicator: "12",
      barcode: "INV-0012",
      profileId: profile.id,
    });
    const found = ok(await service.findByBarcode(ctx(w, w.reader), " inv-0012 "));
    expect(found.location.id).toBe(box.id);
    expect(found.label).toBe("Invented Room 1 › Invented Box 12");
    expect(codes(await service.findByBarcode(ctx(w, w.reader), "INV-9999"))).toEqual([
      "unknown_barcode",
    ]);
    const r2 = await room(w, "Invented Room 2");
    const twin = await service.saveStorageLocation(
      ctx(w, w.cataloger),
      null,
      {
        kind: "storage",
        name: "Invented Box 13",
        level: 2,
        parentId: r2.id,
        container: true,
        barcode: "Inv-0012",
      },
      { expectedVersion: 0 },
    );
    expect(codes(twin)).toEqual(["duplicate_barcode"]);
    const missing = await service.saveStorageLocation(
      ctx(w, w.cataloger),
      null,
      {
        kind: "storage",
        name: "Invented Box 14",
        level: 2,
        parentId: r2.id,
        container: true,
        profileId: "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      },
      { expectedVersion: 0 },
    );
    expect(codes(missing)).toEqual(["unknown_profile"]);
    // The database refuses a second one too, ignoring case, past core.
    const id = "4f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
    await expect(
      s.owner
        .execute(sql`INSERT INTO public.storage_locations (organization_id, id, definition, updated_by)
        VALUES (${w.org}::uuid, ${id}::uuid,
                ${JSON.stringify({ id, organizationId: w.org, siteId: w.site, kind: "storage", name: "X", level: 2, parentId: r2.id, container: true, barcode: "inv-0012" })}::jsonb,
                ${w.cataloger}::uuid)`),
    ).rejects.toMatchObject({ code: "23505" });
    // Another organization's scan finds nothing.
    const other = await world();
    expect(codes(await service.findByBarcode(ctx(other, other.reader), "INV-0012"))).toEqual([
      "unknown_barcode",
    ]);
  });

  it("lists what is in a box, with each record's folder, only for those who may see it", async () => {
    await ready();
    const w = await world();
    const box = await boxOn(w);
    const folder = ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        null,
        { kind: "storage", name: "Invented Folder 3", level: 3, parentId: box.id, container: true },
        { expectedVersion: 0 },
      ),
    ).location;
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: box.id,
        position: "Folder 3",
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.conservator.id,
        locationId: folder.id,
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    const seen = ok(await service.containerContents(ctx(w, w.reader), box.id));
    expect(seen.records).toEqual([
      {
        recordId: w.vase.id,
        locationId: box.id,
        position: "Folder 3",
        title: w.vase.title,
        siteId: w.vase.siteId,
      },
    ]);
    expect(seen.inside.map((i) => i.location.id)).toEqual([folder.id]);
    const all = ok(await service.containerContents(ctx(w, w.reader), box.id, { within: true }));
    expect(all.records.map((r) => r.recordId).sort()).toEqual([w.vase.id, w.conservator.id].sort());
    expect(ok(await service.recordStorage(ctx(w, w.reader), w.vase.id)).whereabouts?.position).toBe(
      "Folder 3",
    );
    // To someone on another site only, the box isn't there: each site keeps its own storage (S-3540).
    const elsewhere = await makeSite(service, w.root, w.org, "Invented other site");
    const outsider = await folks.member(w.org, `outsider-${String(count)}`);
    await grant(service, w.root, w.org, { userId: outsider, role: "read_only", siteId: elsewhere });
    expect(
      codes(await service.containerContents(ctx(w, outsider), box.id, { within: true })),
    ).toEqual(["unknown_location"]);
    // Another organization's box answers like a missing one.
    const other = await world();
    expect(codes(await service.containerContents(ctx(other, other.reader), box.id))).toEqual([
      "unknown_location",
    ]);
    // The public reader can read no profile.
    await expect(
      s.reader.rows(sql`SELECT 1 FROM public.storage_container_profiles`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("many containers at once, and merging two (T-133f1)", () => {
  async function shelfWithBoxes(w: World) {
    const r = await room(w);
    const make = async (name: string, extra: Record<string, unknown> = {}) =>
      ok(
        await service.saveStorageLocation(
          ctx(w, w.cataloger),
          null,
          { kind: "storage", name, level: 2, parentId: r.id, container: true, ...extra },
          { expectedVersion: 0 },
        ),
      );
    return { r, a: await make("Invented Box A"), b: await make("Invented Box B") };
  }

  it("changes many boxes in one save, all or none", async () => {
    await ready();
    const w = await world();
    const { r, a, b } = await shelfWithBoxes(w);
    const profile = ok(
      await service.saveContainerProfile(
        ctx(w, w.cataloger),
        null,
        { name: "Invented carton", width: 15, height: 10, depth: 12, unit: "in" },
        { expectedVersion: 0 },
      ),
    ).profile;
    const strip = (l: typeof a.location) =>
      Object.fromEntries(
        Object.entries(l).filter(([key]) => key !== "id" && key !== "organizationId"),
      );
    const saved = ok(
      await service.saveStorageLocations(ctx(w, w.cataloger), [
        {
          locationId: a.location.id,
          expectedVersion: 1,
          location: { ...strip(a.location), profileId: profile.id },
        },
        {
          locationId: b.location.id,
          expectedVersion: 1,
          location: { ...strip(b.location), profileId: profile.id },
        },
      ]),
    );
    expect(saved.map((s) => s.version)).toEqual([2, 2]);
    // One stale version or a taken barcode: nothing is saved.
    const before = ok(await service.readStorage(ctx(w, w.reader)));
    expect(
      codes(
        await service.saveStorageLocations(ctx(w, w.cataloger), [
          {
            locationId: a.location.id,
            expectedVersion: 2,
            location: { ...strip(a.location), barcode: "X-1" },
          },
          { locationId: b.location.id, expectedVersion: 1, location: strip(b.location) },
        ]),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      codes(
        await service.saveStorageLocations(ctx(w, w.cataloger), [
          {
            locationId: a.location.id,
            expectedVersion: 2,
            location: { ...strip(a.location), barcode: "X-1" },
          },
          {
            locationId: b.location.id,
            expectedVersion: 2,
            location: { ...strip(b.location), barcode: "x-1" },
          },
        ]),
      ),
    ).toEqual(["duplicate_barcode"]);
    expect(ok(await service.readStorage(ctx(w, w.reader)))).toEqual(before);
    expect(
      codes(
        await service.saveStorageLocations(ctx(w, w.reader), [
          {
            locationId: r.id,
            expectedVersion: 1,
            location: { kind: "storage", name: "X", level: 0 },
          },
        ]),
      ),
    ).toEqual(["not_permitted"]);
  });

  it("merges one box into another: records keep their folders, folders move too", async () => {
    await ready();
    const w = await world();
    const { a, b } = await shelfWithBoxes(w);
    const folder = ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        null,
        {
          kind: "storage",
          name: "Invented Folder 1",
          level: 3,
          parentId: a.location.id,
          container: true,
        },
        { expectedVersion: 0 },
      ),
    ).location;
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: a.location.id,
        position: "Folder 3",
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    expect(
      codes(
        await service.mergeContainers(ctx(w, w.reader), {
          from: a.location.id,
          into: b.location.id,
          movedOn: "2026-01-03",
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.mergeContainers(ctx(w, w.cataloger), {
          from: a.location.id,
          into: folder.id,
          movedOn: "2026-01-03",
        }),
      ),
    ).toEqual(["inside_itself"]);
    // Dated before the record went in: refused, nothing written.
    expect(
      codes(
        await service.mergeContainers(ctx(w, w.cataloger), {
          from: a.location.id,
          into: b.location.id,
          movedOn: "2025-12-01",
        }),
      ),
    ).toEqual(["merge_before_move"]);
    const done = ok(
      await service.mergeContainers(ctx(w, w.cataloger), {
        from: a.location.id,
        into: b.location.id,
        movedOn: "2026-01-03",
      }),
    );
    expect(done).toEqual({ moved: 1, rehoused: 1 });
    const where = ok(await service.recordStorage(ctx(w, w.reader), w.vase.id)).whereabouts;
    expect(where?.current.id).toBe(b.location.id);
    expect(where?.normal?.id).toBe(b.location.id);
    expect(where?.position).toBe("Folder 3");
    const inB = ok(await service.containerContents(ctx(w, w.reader), b.location.id));
    expect(inB.inside.map((i) => i.location.id)).toEqual([folder.id]);
    expect(ok(await service.containerContents(ctx(w, w.reader), a.location.id)).records).toEqual(
      [],
    );
    // The record rehoused gets one "rehoused" event, dated as the merge
    // (T-159b2); the refused merges above added none.
    const events = ok(await service.collectionEvents(ctx(w, w.reader), w.vase.id));
    expect(events.map((e) => [e.event.type, e.event.on])).toEqual([["rehoused", "2026-01-03"]]);
    expect(events[0]?.event.outcome).toBe(
      "Containers merged: moved from Invented Box A into Invented Box B",
    );
  });

  it("adds a rehoused event for a rehousing move only (T-159b2)", async () => {
    await ready();
    const w = await world();
    const { a, b } = await shelfWithBoxes(w);
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: a.location.id,
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    expect(ok(await service.collectionEvents(ctx(w, w.reader), w.vase.id))).toEqual([]);
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: b.location.id,
        movedOn: "2026-01-04",
        reason: "rehousing",
      }),
    );
    const events = ok(await service.collectionEvents(ctx(w, w.reader), w.vase.id));
    expect(events.map((e) => [e.event.type, e.event.on])).toEqual([["rehoused", "2026-01-04"]]);
    expect(events[0]?.event.outcome).toMatch(/^Rehoused in .*Invented Box B$/);
    // A refused move adds nothing.
    codes(
      await service.recordMove(ctx(w, w.reader), {
        recordId: w.vase.id,
        locationId: a.location.id,
        movedOn: "2026-01-05",
        reason: "rehousing",
      }),
    );
    expect(ok(await service.collectionEvents(ctx(w, w.reader), w.vase.id))).toHaveLength(1);
  });

  it("won't empty a box whose records are out, and won't move records the person may not edit", async () => {
    await ready();
    const w = await world();
    const { a, b } = await shelfWithBoxes(w);
    const studio = ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        null,
        { kind: "external", name: "Invented studio", agentId: w.conservator.id },
        { expectedVersion: 0 },
      ),
    ).location;
    for (const [locationId, reason, movedOn] of [
      [a.location.id, "placement", "2026-01-02"],
      [studio.id, "conservation", "2026-01-03"],
    ] as const) {
      ok(
        await service.recordMove(ctx(w, w.cataloger), {
          recordId: w.vase.id,
          locationId,
          movedOn,
          reason,
        }),
      );
    }
    expect(
      codes(
        await service.mergeContainers(ctx(w, w.cataloger), {
          from: a.location.id,
          into: b.location.id,
          movedOn: "2026-01-04",
        }),
      ),
    ).toEqual(["records_away"]);
    // A cataloger of another site only: these boxes aren't theirs to see or change (S-3540).
    const w2 = await world();
    const boxes = await shelfWithBoxes(w2);
    ok(
      await service.recordMove(ctx(w2, w2.cataloger), {
        recordId: w2.vase.id,
        locationId: boxes.a.location.id,
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    const elsewhere = await makeSite(service, w2.root, w2.org, "Invented other site");
    const outsider = await folks.member(w2.org, `merger-${String(count)}`);
    await grant(service, w2.root, w2.org, {
      userId: outsider,
      role: "cataloger",
      siteId: elsewhere,
    });
    expect(
      codes(
        await service.mergeContainers(ctx(w2, outsider), {
          from: boxes.a.location.id,
          into: boxes.b.location.id,
          movedOn: "2026-01-03",
        }),
      ),
    ).toEqual(["unknown_location"]);
  });
});

describe("calculate extent (T-133f3)", () => {
  it("adds up the boxes a record sits in, for people who may see it", async () => {
    await ready();
    const w = await world();
    const r = await room(w);
    const profile = ok(
      await service.saveContainerProfile(
        ctx(w, w.cataloger),
        null,
        { name: "Invented cube", width: 12, height: 12, depth: 12, unit: "in" },
        { expectedVersion: 0 },
      ),
    ).profile;
    const box = ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        null,
        {
          kind: "storage",
          name: "Invented Box",
          level: 2,
          parentId: r.id,
          container: true,
          profileId: profile.id,
        },
        { expectedVersion: 0 },
      ),
    ).location;
    expect(ok(await service.calculateExtent(ctx(w, w.reader), w.vase.id)).draft).toBeNull();
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: box.id,
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    const found = ok(await service.calculateExtent(ctx(w, w.reader), w.vase.id));
    expect(found).toEqual({
      containers: 1,
      withoutProfile: 0,
      cubicFeet: 1,
      notInContainers: 0,
      draft: "1 cubic foot (1 container)",
    });
    const other = await world();
    expect(codes(await service.calculateExtent(ctx(other, other.reader), w.vase.id))).toEqual([
      "unknown_record",
    ]);
  });
});

describe("box and folder text into containers (T-133e3)", () => {
  it("plans, then makes the containers and places the record; refuses another site's cataloger", async () => {
    await ready();
    const w = await world();
    const r = await room(w);
    // As an EAD import or an older catalog leaves it: text in the storage-location field.
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-boxed",
        organizationId: w.org,
        label: "t-boxed",
        appliesTo: ["object"],
        fields: [
          {
            key: "storage_location",
            label: "Storage location",
            kind: "text",
            required: false,
            repeatable: false,
            visibility: "staff",
            inherited: false,
          },
        ],
      }),
    );
    const letters = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(w.root), siteId: w.site },
        {
          kind: "object",
          title: "Invented letters",
          templateKey: "t-boxed",
          fields: { storage_location: "Box 4; Folder 2" },
        },
      ),
    ).record;
    const link = { placeId: r.id, recordId: letters.id, movedOn: "2026-01-05" };
    const dry = ok(await service.linkContainerText(ctx(w, w.cataloger), { ...link, apply: false }));
    expect(dry).toEqual({
      applied: false,
      made: ["Invented Room 1 › Box 4", "Invented Room 1 › Box 4 › Folder 2"],
      placed: [{ recordId: letters.id, label: "Invented Room 1 › Box 4 › Folder 2" }],
      unplaced: [],
    });
    expect(ok(await service.readStorage(ctx(w, w.reader))).locations).toHaveLength(1);
    expect(
      codes(await service.linkContainerText(ctx(w, w.reader), { ...link, apply: true })),
    ).toEqual(["not_permitted"]);
    // Applying must name what the check said.
    expect(
      codes(
        await service.linkContainerText(ctx(w, w.cataloger), {
          ...link,
          apply: true,
          expect: { made: 1, placed: 1 },
        }),
      ),
    ).toEqual(["plan_changed"]);
    const done = ok(
      await service.linkContainerText(ctx(w, w.cataloger), {
        ...link,
        apply: true,
        expect: { made: 2, placed: 1 },
      }),
    );
    expect(done.applied).toBe(true);
    const where = ok(await service.recordStorage(ctx(w, w.reader), letters.id)).whereabouts;
    expect(where?.currentLabel).toBe("Invented Room 1 › Box 4 › Folder 2");
    expect(where?.reason).toBe("placement");
    // Run again: the record has moved, so it is left alone.
    const again = ok(
      await service.linkContainerText(ctx(w, w.cataloger), { ...link, apply: false }),
    );
    expect(again.unplaced.map((u) => u.reason)).toEqual(["already_placed"]);
    expect(again.made).toEqual([]);
  });
});

describe("records into a spreadsheet's boxes and folders (T-116)", () => {
  it("checks a record not made yet, places and moves, and says why one can't go", async () => {
    await ready();
    const w = await world();
    const r = await room(w);
    const here = { organizationId: w.org, actor: actorOf(w.cataloger), siteId: w.site };
    const base = { placeId: r.id, movedOn: "2026-01-05" };
    const dry = ok(
      await service.placeFromSheet(here, {
        ...base,
        apply: false,
        items: [
          { recordId: null, text: "Box 4; Folder 2" },
          { recordId: null, text: "Box 4" },
        ],
      }),
    );
    expect(dry.made).toEqual(["Invented Room 1 › Box 4", "Invented Room 1 › Box 4 › Folder 2"]);
    expect(dry.items.map((i) => (i.outcome === "placed" ? i.label : i))).toEqual([
      "Invented Room 1 › Box 4 › Folder 2",
      "Invented Room 1 › Box 4",
    ]);
    // Nothing was written, and a record not made yet can only be checked.
    expect(ok(await service.readStorage(ctx(w, w.reader))).locations).toHaveLength(1);
    expect(
      codes(
        await service.placeFromSheet(here, {
          ...base,
          apply: true,
          items: [{ recordId: null, text: "Box 4" }],
        }),
      ),
    ).toEqual(["invalid_request"]);
    // The person must be able to edit there; a day and a place are needed.
    const items = [{ recordId: w.vase.id, text: "Box 4" }];
    expect(
      codes(await service.placeFromSheet(ctx(w, w.reader), { ...base, apply: true, items })),
    ).toEqual(["not_permitted"]);
    expect(
      codes(await service.placeFromSheet(here, { ...base, movedOn: "soon", apply: true, items })),
    ).toEqual(["invalid_date"]);
    expect(
      codes(await service.placeFromSheet(here, { ...base, placeId: "x", apply: true, items })),
    ).toEqual(["unknown_location"]);

    const first = ok(await service.placeFromSheet(here, { ...base, apply: true, items }));
    expect(first.items[0]).toMatchObject({ outcome: "placed", from: null });
    const second = ok(
      await service.placeFromSheet(here, {
        ...base,
        movedOn: "2026-01-06",
        apply: true,
        items: [{ recordId: w.vase.id, text: "box 4; folder 2" }],
      }),
    );
    expect(second.made).toEqual(["Invented Room 1 › Box 4 › folder 2"]);
    expect(second.items[0]).toMatchObject({
      outcome: "placed",
      from: { label: "Invented Room 1 › Box 4" },
    });
    const stored = ok(await service.recordStorage(ctx(w, w.reader), w.vase.id));
    expect(stored.whereabouts?.reason).toBe("rehousing");
    expect(stored.history).toHaveLength(2);
    // Already there; and a day before its last move.
    const text = "Box 4; Folder 2";
    const third = ok(
      await service.placeFromSheet(here, {
        ...base,
        movedOn: "2026-01-06",
        apply: true,
        items: [{ recordId: w.vase.id, text }],
      }),
    );
    expect(third.items[0]?.outcome).toBe("same");
    const early = ok(
      await service.placeFromSheet(here, {
        ...base,
        apply: true,
        items: [{ recordId: w.vase.id, text: "Box 9" }],
      }),
    );
    expect(early).toEqual({
      made: [],
      items: [{ outcome: "unplaced", message: "it moved after that day: give a later day" }],
    });
    expect(ok(await service.recordStorage(ctx(w, w.reader), w.vase.id)).history).toHaveLength(2);
  });
});

describe("label sheets (T-133d)", () => {
  it("makes a PDF of box and item labels for people who may see them", async () => {
    await ready();
    const w = await world();
    const r = await room(w);
    const box = ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        null,
        {
          kind: "storage",
          name: "Invented Box 7",
          level: 2,
          parentId: r.id,
          container: true,
          barcode: "INV-BOX-7",
        },
        { expectedVersion: 0 },
      ),
    ).location;
    ok(
      await s.owner.transaction((q) =>
        insertIdentifierType(q, {
          organizationId: w.org,
          key: "object_number",
          label: "Object number",
          uniqueness: "all_time",
          public: false,
        }),
      ),
    );
    const vase = ok(await service.readRecord(ctx(w, w.root), w.vase.id));
    ok(
      await service.saveIdentifiers(
        ctx(w, w.root),
        w.vase.id,
        { current: [{ type: "object_number", value: "INV-2026.1", primary: true }], former: [] },
        { expectedVersion: vase.version },
      ),
    );
    ok(
      await service.recordMove(ctx(w, w.cataloger), {
        recordId: w.vase.id,
        locationId: box.id,
        position: "Folder 3",
        movedOn: "2026-01-02",
        reason: "placement",
      }),
    );
    const sheet = ok(
      await service.storageLabels(ctx(w, w.reader), {
        stock: "avery-5160",
        start: 30,
        locationIds: [box.id, r.id],
        recordIds: [w.vase.id],
      }),
    );
    // The last label on the first sheet, then two on a second.
    expect(sheet).toMatchObject({ pages: 2, labels: 3, withoutBarcode: 0 });
    // Books' spine and pocket labels (T-149d): a record with no call number still gets one.
    for (const book of ["spine", "pocket"]) {
      const books = ok(
        await service.storageLabels(ctx(w, w.reader), {
          stock: "avery-5160",
          recordIds: [w.vase.id],
          book,
        }),
      );
      expect(books).toMatchObject({ pages: 1, labels: 1 });
    }
    expect(
      codes(
        await service.storageLabels(ctx(w, w.reader), {
          stock: "avery-5160",
          recordIds: [w.vase.id],
          book: "jacket",
        }),
      ),
    ).toEqual(["invalid_request"]);
    expect(new TextDecoder().decode(sheet.pdf.slice(0, 5))).toBe("%PDF-");
    // A code for a site on its own host and at a path on the admin's (S-1110); none with no address.
    for (const [origin, withoutQr] of [
      ["https://archive.example.org", 0],
      ["https://oculus.example.org/archives", 0],
      [null, 1],
    ] as const) {
      const coded = ok(
        await service.storageLabels(
          ctx(w, w.reader),
          { stock: "avery-5160", recordIds: [w.vase.id], qr: true },
          { publicOrigin: () => origin },
        ),
      );
      expect([origin, coded.withoutQr]).toEqual([origin, withoutQr]);
    }
  });

  it("prints the records of a saved set as labels, only for someone who may read the set (T-166)", async () => {
    await ready();
    const w = await world();
    const set = ok(
      await service.saveRecordSet(ctx(w, w.cataloger), randomUUID(), {
        name: "For labels",
        shared: false,
        contents: { recordIds: [w.vase.id] },
        expectedVersion: 0,
      }),
    );
    const sheet = ok(
      await service.storageLabels(ctx(w, w.cataloger), { stock: "avery-5160", setId: set.id }),
    );
    expect(sheet).toMatchObject({ pages: 1, labels: 1 });
    // A private set is nobody else's, and a bad ID names no set.
    expect(
      codes(await service.storageLabels(ctx(w, w.reader), { stock: "avery-5160", setId: set.id })),
    ).toEqual(["unknown_set"]);
    expect(
      codes(await service.storageLabels(ctx(w, w.cataloger), { stock: "avery-5160", setId: 7 })),
    ).toEqual(["unknown_set"]);
  });

  it("refuses records and places the person can't see, outside places and bad requests", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const outside = ok(
      await service.saveStorageLocation(
        ctx(w, w.cataloger),
        null,
        { kind: "external", name: "Invented Studio", agentId: w.conservator.id },
        { expectedVersion: 0 },
      ),
    ).location;
    const r = await room(w);
    const asks: [unknown, string][] = [
      [{ stock: "avery-5160", recordIds: [w.vase.id] }, "unknown_record"],
      [{ stock: "avery-5160", locationIds: [r.id] }, "unknown_location"],
    ];
    for (const [input, code] of asks) {
      expect(codes(await service.storageLabels(ctx(other, other.reader), input))).toEqual([code]);
    }
    const mine: [unknown, string][] = [
      [{ stock: "avery-5160", locationIds: [outside.id] }, "unknown_location"],
      [{ stock: "avery-9999", locationIds: [r.id] }, "unknown_stock"],
      [{ stock: "avery-5160", start: 31, locationIds: [r.id] }, "invalid_start"],
      [{ stock: "avery-5160", start: "1", locationIds: [r.id] }, "invalid_start"],
      [{ stock: "avery-5160" }, "no_labels"],
      [{ stock: "avery-5160", locationIds: Array(601).fill(r.id) }, "too_many_labels"],
      [{ stock: "avery-5160", recordIds: ["not-an-id"] }, "unknown_record"],
      [{ stock: "avery-5160", locationIds: r.id }, "invalid_request"],
      [{ stock: "avery-5160", locationIds: [r.id], organizationId: other.org }, "invalid_request"],
    ];
    for (const [input, code] of mine) {
      expect(codes(await service.storageLabels(ctx(w, w.reader), input))).toEqual([code]);
    }
    // Someone in the organization with no grant may print nothing.
    const stranger = await folks.member(w.org, "stranger-labels");
    expect(
      codes(
        await service.storageLabels(ctx(w, stranger), {
          stock: "avery-5160",
          locationIds: [r.id],
        }),
      ),
    ).toEqual(["not_permitted"]);
  });
});

describe("each site's own storage (S-3540)", () => {
  async function twoSites() {
    await ready();
    const w = await world();
    const other = await makeSite(service, w.root, w.org, "Invented library site");
    const librarian = await folks.member(w.org, `librarian-${String(count)}`);
    await grant(service, w.root, w.org, { userId: librarian, role: "cataloger", siteId: other });
    const book = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(w.root), siteId: other },
        { kind: "object", title: "Invented scrapbook", templateKey: "t-object", fields: {} },
      ),
    ).record;
    const box = async (who: UserId, name: string, more: Record<string, unknown> = {}) =>
      ok(
        await service.saveStorageLocation(
          ctx(w, who),
          null,
          { kind: "storage", name, level: 2, container: true, ...more },
          { expectedVersion: 0 },
        ),
      ).location;
    const ours = await box(w.cataloger, "Box 1", { barcode: "OURS-1" });
    // The same name is free on the other site: the two lists are apart.
    const theirs = await box(librarian, "Box 1", { barcode: "THEIRS-1" });
    return { w, other, librarian, book, ours, theirs, box };
  }
  const listed = async (context: unknown) =>
    ok(await service.readStorage(context))
      .locations.map((l) => l.location.id)
      .sort();

  it("shows each site's people their own places, and the working site's only", async () => {
    const { w, other, librarian, ours, theirs } = await twoSites();
    expect([ours.siteId, theirs.siteId]).toEqual([w.site, other]);
    expect(await listed(ctx(w, w.reader))).toEqual([ours.id]);
    expect(await listed(ctx(w, librarian))).toEqual([theirs.id]);
    // A system manager sees both, or the site they work in.
    expect(await listed(ctx(w, w.root))).toEqual([ours.id, theirs.id].sort());
    expect(await listed({ ...ctx(w, w.root), siteId: other })).toEqual([theirs.id]);
    expect(codes(await service.readStorage({ ...ctx(w, librarian), siteId: w.site }))).toEqual([
      "not_permitted",
    ]);
    // A scan finds this site's containers, and only the site's own.
    expect(codes(await service.findByBarcode(ctx(w, librarian), "OURS-1"))).toEqual([
      "unknown_barcode",
    ]);
    expect(
      codes(await service.findByBarcode({ ...ctx(w, w.root), siteId: other }, "OURS-1")),
    ).toEqual(["unknown_barcode"]);
    expect(ok(await service.findByBarcode(ctx(w, w.root), "OURS-1")).location.id).toBe(ours.id);
    expect(
      codes(
        await service.storageLabels(ctx(w, librarian), {
          stock: "avery-5160",
          locationIds: [ours.id],
        }),
      ),
    ).not.toEqual([]);
  });

  it("lets no one change another site's places, or put one in the other's", async () => {
    const { w, other, librarian, ours, theirs } = await twoSites();
    const fields = { kind: "storage", name: "Box 1b", level: 2, container: true };
    expect(
      codes(
        await service.saveStorageLocation(ctx(w, librarian), ours.id, fields, {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["unknown_location"]);
    expect(
      codes(
        await service.saveStorageLocations(ctx(w, librarian), [
          { locationId: ours.id, expectedVersion: 1, location: fields },
        ]),
      ),
    ).toEqual(["unknown_location"]);
    // Not made on a site the person may not edit, nor moved to another site by anyone.
    expect(
      codes(
        await service.saveStorageLocation(
          ctx(w, librarian),
          null,
          { ...fields, siteId: w.site },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.saveStorageLocation(
          ctx(w, w.root),
          ours.id,
          { ...fields, siteId: other },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["other_site"]);
    const folder = { kind: "storage", name: "Folder 1", level: 3, container: true };
    expect(
      codes(
        await service.saveStorageLocation(
          ctx(w, w.root),
          null,
          { ...folder, siteId: other, parentId: ours.id },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["other_site"]);
    // In a box, a new folder takes the box's site; at the top with two sites, one is named.
    const inside = ok(
      await service.saveStorageLocation(
        ctx(w, w.root),
        null,
        { ...folder, parentId: theirs.id },
        { expectedVersion: 0 },
      ),
    ).location;
    expect(inside.siteId).toBe(other);
    expect(
      codes(
        await service.saveStorageLocation(ctx(w, w.root), null, fields, { expectedVersion: 0 }),
      ),
    ).toEqual(["site_required"]);
    expect(
      codes(
        await service.mergeContainers(ctx(w, w.root), {
          from: theirs.id,
          into: ours.id,
          movedOn: "2026-01-04",
        }),
      ),
    ).toEqual(["other_site"]);
  });

  it("puts a record only in its own site's places", async () => {
    const { w, book, ours, theirs } = await twoSites();
    const move = (recordId: string, locationId: string) =>
      service.recordMove(ctx(w, w.root), {
        recordId,
        locationId,
        movedOn: "2026-01-02",
        reason: "placement",
      });
    expect(codes(await move(book.id, ours.id))).toEqual(["other_site"]);
    ok(await move(book.id, theirs.id));
    for (const check of [true, false]) {
      const results = ok(
        await service.containerBatchMove(ctx(w, w.root), {
          action: "into",
          containerId: ours.id,
          movedOn: "2026-01-03",
          recordIds: [w.vase.id, book.id],
          check,
        }),
      );
      expect(results.map((r) => r.outcome)).toEqual(["moved", "refused"]);
      expect(results[1]?.issues?.map((i) => i.code)).toEqual(["other_site"]);
    }
    const sheet = ok(
      await service.placeFromSheet(ctx(w, w.root), {
        placeId: theirs.id,
        movedOn: "2026-01-04",
        items: [{ recordId: w.vase.id, text: "Folder 2" }],
        apply: true,
      }),
    );
    expect(sheet.items.map((i) => i.outcome)).toEqual(["unplaced"]);
    expect(ok(await service.recordStorage(ctx(w, w.root), w.vase.id)).whereabouts?.current.id).toBe(
      ours.id,
    );
  });
});
