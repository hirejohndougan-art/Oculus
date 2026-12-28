// The approval queue of someone who publishes one collection of a site
// (T-063) in a large collection (S-1665): the same records as ever, and the
// collection gone through once, not again for every record waiting. Every
// record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId, SiteId } from "@oculus/core";
import { recordsInState, sql, type Queryable } from "@oculus/db";
import { makeWorld, type World } from "./staff-api.fixtures.js";

let w: World;
/** Items filed in the collection, every one waiting for review. */
const ITEMS = 3000;
const id = (n: number) =>
  `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000` as unknown as RecordId;
const [TOP, SERIES, OTHER] = [id(90_000_001), id(90_000_002), id(90_000_003)];
const [SCAN, DETAIL, ELSEWHERE, NOWHERE, APART] = [
  id(91_000_001),
  id(91_000_002),
  id(91_000_003),
  id(91_000_004),
  id(91_000_005),
];

beforeAll(async () => {
  w = await makeWorld();
  await w.db.transaction(async (q) => {
    await q.execute(sql`SET LOCAL session_replication_role = replica`);
    await q.execute(sql`ALTER TABLE public.records DISABLE TRIGGER ALL`);
    const put = (
      record: RecordId,
      kind: string,
      o: { parent?: RecordId; represents?: RecordId; site?: SiteId | null; state?: string } = {},
    ) =>
      q.execute(sql`
        INSERT INTO public.records (id, organization_id, kind, template_key, title, site_id, fields,
          created_at, updated_at, workflow_state, level, media_type, parent_id, represents_id)
        VALUES (${record}::uuid, ${w.a}::uuid, ${kind}, 't-unit', 'Invented', 
          ${o.site === undefined ? w.a1 : o.site}::uuid, '{}', '2026-01-02T00:00:00Z',
          '2026-01-02T00:00:00Z', ${o.state ?? "ready_for_review"},
          ${kind === "archival_unit" ? "series" : null},
          ${kind === "digital_asset" ? "image/tiff" : null},
          ${o.parent ?? null}::uuid, ${o.represents ?? null}::uuid)`);
    await put(TOP, "archival_unit", { state: "draft" });
    await put(SERIES, "archival_unit", { parent: TOP });
    await put(OTHER, "archival_unit");
    await q.execute(sql`
      INSERT INTO public.records (id, organization_id, kind, template_key, title, site_id, fields,
        created_at, updated_at, workflow_state, parent_id)
      SELECT (lpad(n::text, 8, '0') || '-0000-4000-8000-000000000000')::uuid, ${w.a}::uuid,
        'object', 't-object', 'Invented item ' || n, ${w.a1}::uuid, '{}', '2026-01-02T00:00:00Z',
        '2026-01-02T00:00:00Z', 'ready_for_review', ${SERIES}::uuid
      FROM generate_series(1, ${ITEMS}::integer) AS n`);
    // A scan of an item, a detail of that scan, and what isn't the reviewer's.
    await put(SCAN, "digital_asset", { represents: id(1) });
    await put(DETAIL, "digital_asset", { represents: SCAN });
    await put(ELSEWHERE, "object", { parent: SERIES, site: w.a2 });
    await put(NOWHERE, "object", { parent: SERIES, site: null });
    await put(APART, "object", { parent: OTHER });
  });
  await w.db.execute(sql`ANALYZE public.records`);
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

/** Every waiting record the scope reaches, a page at a time. */
async function queue(siteId: SiteId | null, unit: RecordId): Promise<string[]> {
  const out: string[] = [];
  for (let after: RecordId | undefined; ; after = out.at(-1) as RecordId) {
    const page = await recordsInState(w.db, w.a, "ready_for_review", {
      sites: [],
      scopes: [{ siteId, unit }],
      limit: 200,
      ...(after === undefined ? {} : { after }),
    });
    if (!page.ok) throw new Error(JSON.stringify(page.issues));
    out.push(...page.value.records.map((r) => r.id));
    if (!page.value.truncated) return out;
  }
}

interface Plan {
  readonly "Actual Rows": number;
  readonly "Actual Loops": number;
  readonly "Rows Removed by Filter"?: number;
  readonly "Rows Removed by Join Filter"?: number;
  readonly Plans?: readonly Plan[];
}
/** Every row the plan looked at, once for each time it did. */
const looked = (p: Plan): number =>
  (p["Actual Rows"] +
    (p["Rows Removed by Filter"] ?? 0) +
    (p["Rows Removed by Join Filter"] ?? 0)) *
    p["Actual Loops"] +
  (p.Plans ?? []).reduce((n, child) => n + looked(child), 0);

describe("the approval queue of one collection's reviewer", () => {
  it("lists what is filed in it, its scans and theirs, on the grant's site only", async () => {
    const items = Array.from({ length: ITEMS }, (_, i) => id(i + 1));
    const mine = [...items, SERIES, SCAN, DETAIL];
    expect(await queue(w.a1, TOP)).toEqual(mine);
    // On every site: the other site's too, never a record on no site.
    expect(await queue(null, TOP)).toEqual([...mine, ELSEWHERE]);
    expect(await queue(w.a2, TOP)).toEqual([ELSEWHERE]);
    expect(await queue(w.a1, OTHER)).toEqual([OTHER, APART]);
  });

  it("goes through the collection once, not again for each record waiting", async () => {
    let rows = 0;
    const explained: Queryable = {
      rows: async <T>(query: Parameters<Queryable["rows"]>[0]) => {
        const [plan] = await w.db.rows<{ "QUERY PLAN": readonly { Plan: Plan }[] }>(
          sql`EXPLAIN (ANALYZE, FORMAT JSON) ${query}`,
        );
        rows = plan?.["QUERY PLAN"][0] === undefined ? 0 : looked(plan["QUERY PLAN"][0].Plan);
        return [] as T[];
      },
      execute: (query) => w.db.execute(query),
    };
    await recordsInState(explained, w.a, "ready_for_review", {
      sites: [],
      scopes: [{ siteId: w.a1, unit: TOP }],
      limit: 200,
    });
    expect(rows).toBeGreaterThan(ITEMS);
    expect(rows).toBeLessThan(ITEMS * 30);
  });
});
