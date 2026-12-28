// Walks below a large collection, and a site's map, cost what they are
// about, not the whole catalogue again for each record (S-1620 to S-1622;
// full review, run F13; migration 1236), and answer as before. Every value
// is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  newSiteId,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import { publishedPerhapsHeld } from "./access-holds.js";
import { publishedBelow, sitesBelow } from "./accessions.js";
import { openDatabase, type Database, type Queryable } from "./client.js";
import { publishedAmong } from "./definitions.js";
import { migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";
import { hasPublishedDependent, recordDependents } from "./workflow.js";

let testDb: TestDatabase;
let db: Database;
const org: OrganizationId = newOrganizationId();
const site = newSiteId();
/** One collection holding everything, as a new site has: units, and a scan of each. */
const collection: RecordId = newRecordId();
const PARTS = 6000;
/** The old walk took ten seconds and more; the new one a tenth of a second. */
const LIMIT_MS = 4000;

const small: OrganizationId = newOrganizationId();
const smallSite = newSiteId();

/** Runs `work` where no statement may take longer than `LIMIT_MS`. */
const quickly = <T>(work: (q: Queryable) => Promise<T>): Promise<T> =>
  db.transaction(async (q) => {
    await q.execute(sql`SELECT set_config('statement_timeout', ${String(LIMIT_MS)}, true)`);
    return work(q);
  });

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  for (const [id, where] of [
    [org, site],
    [small, smallSite],
  ] as const) {
    await db.execute(sql`
      INSERT INTO public.organizations (id, name) VALUES (${id}::uuid, 'An invented museum')`);
    await db.execute(sql`
      INSERT INTO public.sites (organization_id, id, name)
      VALUES (${id}::uuid, ${where}::uuid, 'Invented site')`);
    await db.execute(sql`
      INSERT INTO public.templates (organization_id, key) VALUES (${id}::uuid, 'plain')`);
  }
  // Rows with no versions of their own: only what walking them costs matters
  // here, in a database that is thrown away.
  await db.execute(sql`ALTER TABLE public.records DISABLE TRIGGER USER`);
  await db.execute(sql`ALTER TABLE public.deaccession_records DISABLE TRIGGER ALL`);
  await db.execute(sql`
    INSERT INTO public.records (id, organization_id, kind, template_key, title, site_id,
      created_at, updated_at, workflow_state, level)
    VALUES (${collection}::uuid, ${org}::uuid, 'archival_unit', 'plain', 'Invented papers',
      ${site}::uuid, '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z', 'draft', 'collection')`);
  // The last hundred are drafts.
  await db.execute(sql`
    INSERT INTO public.records (id, organization_id, kind, template_key, title, site_id,
      created_at, updated_at, workflow_state, level, parent_id)
    SELECT gen_random_uuid(), ${org}::uuid, 'archival_unit', 'plain', 'Invented letter ' || n,
           ${site}::uuid, '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z',
           CASE WHEN n > ${PARTS - 100}::integer THEN 'draft' ELSE 'published' END,
           'item', ${collection}::uuid
    FROM generate_series(1, ${PARTS}::integer) AS n`);
  await db.execute(sql`
    INSERT INTO public.records (id, organization_id, kind, template_key, title, site_id,
      created_at, updated_at, workflow_state, media_type, represents_id)
    SELECT gen_random_uuid(), ${org}::uuid, 'digital_asset', 'plain', 'Scan of ' || r.title,
           ${site}::uuid, '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z', r.workflow_state,
           'image/jpeg', r.id
    FROM public.records r WHERE r.parent_id = ${collection}::uuid`);
  await db.execute(sql`VACUUM ANALYZE public.records`);
}, 120_000);
afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("a walk below a collection of thousands (S-1620)", () => {
  const all = PARTS * 2;
  const shown = (PARTS - 100) * 2;

  it("finds everything that depends on it", async () => {
    const found = await quickly((q) => recordDependents(q, org, collection));
    expect(found).toHaveLength(all);
    expect(found.filter((r) => r.published)).toHaveLength(shown);
    expect(found.map((r) => r.id)).not.toContain(collection);
    expect(await quickly((q) => hasPublishedDependent(q, org, collection))).toBe(true);
  }, 60_000);

  it("finds what is published below it", async () => {
    // More than the lists hold: each says so in its own way.
    expect(await quickly((q) => publishedBelow(q, org, [collection]))).toHaveLength(10_001);
    expect(
      await quickly((q) => publishedAmong(q, org, [collection], { below: true })),
    ).toBeUndefined();
    expect(await quickly((q) => sitesBelow(q, org, [collection]))).toEqual([site]);
    // Nothing holds anything back here: an empty start stays cheap.
    expect(await quickly((q) => publishedPerhapsHeld(q, org, "2026-12-28"))).toEqual([]);
  }, 60_000);

  it("takes it off the public lists when it is put under a protocol", async () => {
    await db
      .transaction(async (q) => {
        const [user] = await q.rows<{ id: string }>(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (gen_random_uuid(), 'invented@example.org', 'Invented Person',
                '$scrypt$ln=14,r=8,p=5$' || repeat('A', 22) || '$' || repeat('A', 43), true, true)
        RETURNING id::text AS id`);
        await q.execute(sql`
        INSERT INTO public.cultural_protocols (organization_id, site_id, id, name, access, changed_by)
        VALUES (${org}::uuid, ${site}::uuid, gen_random_uuid(), 'Invented protocol', 'strict',
                ${user?.id ?? ""}::uuid)`);
        await q.execute(sql`
        INSERT INTO public.public_search_documents (organization_id, site_id, record_id, document)
        SELECT organization_id, site_id, id, '' FROM public.records
        WHERE organization_id = ${org}::uuid AND workflow_state = 'published'
        ORDER BY id LIMIT 500`);
        // What each record's own check costs is not this test's: only the walk to them.
        await q.execute(sql`
        CREATE OR REPLACE FUNCTION public.record_protocol_hides(r public.records) RETURNS boolean
        LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp
        AS $$ BEGIN RETURN r.kind = 'digital_asset'; END $$`);
        await q.execute(sql`SELECT set_config('statement_timeout', ${String(LIMIT_MS)}, true)`);
        await q.execute(sql`
        INSERT INTO public.record_protocols (organization_id, record_id, protocol_id, set_by)
        SELECT ${org}::uuid, ${collection}::uuid, c.id, c.changed_by
        FROM public.cultural_protocols c`);
        const left = await q.rows<{ kind: string }>(sql`
        SELECT DISTINCT r.kind FROM public.public_search_documents d
        JOIN public.records r ON r.id = d.record_id`);
        expect(left).toEqual([{ kind: "archival_unit" }]);
        throw new Error("undone");
      })
      .catch((error: unknown) => {
        expect(String(error)).toContain("undone");
      });
  }, 60_000);

  it("refuses to complete a deaccession over it, or to file it under one", async () => {
    // The two checks on their own, on tables shaped as theirs.
    await db.execute(sql`
      CREATE TABLE public.probe_done (organization_id uuid, definition jsonb)`);
    await db.execute(sql`
      CREATE TRIGGER probe BEFORE INSERT ON public.probe_done
      FOR EACH ROW EXECUTE FUNCTION public.deaccessions_parts_withdrawn()`);
    await db.execute(sql`
      CREATE TABLE public.probe_filed (organization_id uuid, id uuid, parent_id uuid,
        represents_id uuid, workflow_state text)`);
    await db.execute(sql`
      CREATE TRIGGER probe BEFORE INSERT ON public.probe_filed
      FOR EACH ROW EXECUTE FUNCTION public.records_not_under_deaccessioned()`);
    const gone = newRecordId();
    await db.execute(sql`
      INSERT INTO public.deaccession_records (organization_id, deaccession_id, record_id, active,
        completed)
      VALUES (${org}::uuid, gen_random_uuid(), ${gone}::uuid, true, true)`);
    const complete = (q: Queryable) =>
      q.execute(sql`
        INSERT INTO public.probe_done VALUES (${org}::uuid,
          jsonb_build_object('recordIds', jsonb_build_array(${collection}::text)))`);
    const file = (q: Queryable) =>
      q.execute(sql`
        INSERT INTO public.probe_filed
        VALUES (${org}::uuid, ${collection}::uuid, ${gone}::uuid, NULL, 'draft')`);
    await expect(quickly(complete)).rejects.toMatchObject({
      constraint: "deaccessions_parts_withdrawn",
    });
    await expect(quickly(file)).rejects.toMatchObject({
      constraint: "records_under_deaccessioned",
    });
    // With nothing published below, both walk it whole and let it be.
    await db
      .transaction(async (q) => {
        await q.execute(sql`
        UPDATE public.records SET workflow_state = 'withdrawn'
        WHERE organization_id = ${org}::uuid AND workflow_state = 'published'`);
        await q.execute(sql`SELECT set_config('statement_timeout', ${String(LIMIT_MS)}, true)`);
        expect(await complete(q)).toBe(1);
        expect(await file(q)).toBe(1);
        throw new Error("undone");
      })
      .catch((error: unknown) => {
        expect(String(error)).toContain("undone");
      });
  }, 60_000);
});

describe("the points of a site's map (S-1621)", () => {
  it("asks of each place and each record once", async () => {
    const add = (count: number, kind: string, fields: object, more: { at?: number } = {}) =>
      db.rows<{ id: string }>(sql`
        INSERT INTO public.records (id, organization_id, kind, template_key, title, site_id,
          fields, created_at, updated_at, workflow_state, latitude, longitude)
        SELECT gen_random_uuid(), ${small}::uuid, ${kind}, 'plain', 'Invented ' || n,
               ${smallSite}::uuid, ${JSON.stringify(fields)}::jsonb, '2026-01-02T00:00:00Z',
               '2026-01-02T00:00:00Z', 'published', ${more.at ?? null}::float8,
               ${more.at === undefined ? null : -95}::float8
        FROM generate_series(1, ${count}::integer) AS n
        RETURNING id::text AS id`);
    const [town] = await add(1, "place", {}, { at: 29 });
    const places = await add(30, "place", { within: { recordId: town?.id } }, { at: 29.5 });
    const [area] = await add(1, "place", { location_certainty: "area" }, { at: 30 });
    const [exact] = await add(1, "place", { location_certainty: "exact" }, { at: 31 });
    const about = await add(200, "object", {
      a_place: { recordId: places[3]?.id },
      b_place: { recordId: exact?.id },
    });
    const near = await add(5, "object", { place: { recordId: places[4]?.id } });
    // On no map: its place is an area, or a town with places in it, or it has none.
    await add(5, "object", { place: { recordId: area?.id } });
    await add(5, "object", { place: { recordId: town?.id } });
    await add(100, "object", {});
    await db.execute(sql`VACUUM ANALYZE public.records`);

    const { points, asked } = await db.transaction(async (q) => {
      await q.execute(sql`SELECT set_config('track_functions', 'all', true)`);
      const calls = async () =>
        (
          await q.rows<{ n: number }>(sql`
            SELECT coalesce(sum(calls), 0)::int AS n FROM pg_stat_xact_user_functions
            WHERE schemaname = 'public' AND funcname = 'record_public_on_site'`)
        )[0]?.n ?? 0;
      const before = await calls();
      const [row] = await q.rows<{ points: Record<string, unknown>[] }>(sql`
        SELECT public.public_record_points(${small}::uuid, ${smallSite}::uuid) AS points`);
      return { points: row?.points ?? [], asked: (await calls()) - before };
    });
    expect(points.map((p) => p.id)).toEqual([...about, ...near].map((r) => r.id).sort());
    const of = (id: string | undefined) => points.find((p) => p.id === id);
    // An exact place is chosen before one named earlier.
    expect(of(about[0]?.id)).toMatchObject({ placeId: exact?.id, lat: 31 });
    expect(of(about[0]?.id)).not.toHaveProperty("approximate");
    expect(of(near[0]?.id)).toMatchObject({ placeId: places[4]?.id, approximate: true });
    // 33 places and the 205 records shown; it was over ten thousand.
    expect(asked).toBe(33 + 205);
  }, 60_000);
});

describe("the check of a visitor's groups (S-1622)", () => {
  it("keeps its plan between the records it is asked of", async () => {
    const [row] = await db.rows<{ language: string }>(sql`
      SELECT l.lanname AS language FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.oid = 'public.visitor_sees_protocol(uuid, uuid)'::regprocedure`);
    expect(row?.language).toBe("plpgsql");
  });
});
