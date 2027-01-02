// Usage statistics' own statements (T-151, D-631; S-1540), on a real database.
import { randomUUID } from "node:crypto";
import type { OrganizationId } from "@oculus/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type Database, type Queryable, type Row } from "./client.js";
import { migrate } from "./migrate.js";
import { sql, type Sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";
import { addUsageCounts, usageReport, type UsageCount } from "./usage-counts.js";

let testDb: TestDatabase;
let db: Database;
const org = randomUUID() as OrganizationId;
const site = randomUUID();
const day = "2026-12-01";

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  await db.execute(
    sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Invented Society')`,
  );
  await db.execute(sql`
    INSERT INTO public.sites (organization_id, id, name)
    VALUES (${org}::uuid, ${site}::uuid, 'Invented Archives')`);
}, 120_000);
afterAll(async () => {
  await db.close();
  await testDb.drop();
});

const search = (subject: string, count = 1): UsageCount => ({
  organizationId: org,
  siteId: site,
  day,
  kind: "search",
  subject,
  count,
});
const kept = () =>
  db.rows<{ subject: string; count: number }>(sql`
    SELECT subject, count::int AS count FROM public.usage_counts ORDER BY subject`);

describe("addUsageCounts", () => {
  it("keeps a batch whose words are cut in the middle of a character (S-1540)", async () => {
    // Half of two different characters: the database stores both as one mark.
    const words = "a".repeat(99);
    await addUsageCounts(db, [
      search(`${words}\ud83d`),
      search(`${words}\ud83c`, 2),
      search("railroad", 4),
    ]);
    expect(await kept()).toEqual([
      { subject: `${words}\ufffd`, count: 3 },
      { subject: "railroad", count: 4 },
    ]);
    // The same counter twice in one batch, too.
    await addUsageCounts(db, [search("railroad"), search("railroad", 2)]);
    expect((await kept())[1]).toEqual({ subject: "railroad", count: 7 });
  });
});

describe("usageReport", () => {
  it("asks one question at a time, for it may be given one connection (S-3840)", async () => {
    let asking = 0;
    let most = 0;
    const one: Queryable = {
      async rows<R extends Row = Row>(query: Sql): Promise<R[]> {
        asking += 1;
        most = Math.max(most, asking);
        try {
          return await db.rows<R>(query);
        } finally {
          asking -= 1;
        }
      },
      execute: (query) => db.execute(query),
    };
    await usageReport(one, org, site, "2026-01-01", "2026-12-31", "year");
    expect(most).toBe(1);
  });

  it("finds the titles by the records' own key, never by reading every record (S-1540)", async () => {
    const plans: string[] = [];
    // As many records as a small archive has, without their versions: never kept.
    const undone = new Error("rolled back");
    const work = db.transaction(async (tx) => {
      await tx.rows(sql`SELECT set_config('session_replication_role', 'replica', true)`);
      await tx.execute(sql`
        INSERT INTO public.records (id, organization_id, site_id, kind, template_key, title,
                                    created_at, updated_at)
        SELECT gen_random_uuid(), ${org}::uuid, ${site}::uuid, 'object', 'object',
               'Invented record ' || n, '2026-12-01', '2026-12-01'
        FROM generate_series(1, 3000) n`);
      await tx.execute(sql`ANALYZE public.records`);
      const watched: Queryable = {
        async rows<R extends Row = Row>(query: Sql): Promise<R[]> {
          const plan = await tx.rows<{ "QUERY PLAN": string }>(sql`EXPLAIN ${query}`);
          plans.push(plan.map((line) => line["QUERY PLAN"]).join("\n"));
          return tx.rows<R>(query);
        },
        execute: (query) => tx.execute(query),
      };
      const report = await usageReport(watched, org, site, "2026-01-01", "2026-12-31", "year");
      expect(report.topSearches[0]).toEqual({ words: "railroad", count: 7 });
      throw undone;
    });
    await expect(work).rejects.toBe(undone);
    const titled = plans.filter((plan) => plan.includes(" on records r"));
    expect(titled.length).toBeGreaterThan(0);
    for (const plan of titled) {
      expect(plan).toMatch(/records_pkey on records r.*\n\s+Index Cond: \(.*\(id = /);
    }
  });
});
