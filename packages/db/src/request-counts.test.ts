// Request counts kept in the database (T-111b, D-236, migration 0272): the
// limits that must hold across requests in one-request mode. On a real
// database, as the writer role.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type Database, type Queryable, type Row } from "./client.js";
import { migrate } from "./migrate.js";
import { deleteOldRequestCounts, requestCountAtLimit, takeRequestCount } from "./request-counts.js";
import { grantWriterRole } from "./roles.js";
import { sql, type Sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let owner: Database;
const role = `counts_writer_${String(process.pid)}`;

/** A connection's work as the writer role (SET LOCAL ROLE in a transaction of its own). */
const db: Queryable = {
  rows: <R extends Row = Row>(query: Sql): Promise<R[]> =>
    owner.transaction(async (q) => {
      await q.rows(sql`SELECT set_config('role', ${role}, true)`);
      return q.rows<R>(query);
    }),
  execute: (query: Sql): Promise<number> =>
    owner.transaction(async (q) => {
      await q.rows(sql`SELECT set_config('role', ${role}, true)`);
      return q.execute(query);
    }),
};

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  owner = openDatabase(testDb.url, { max: 8 });
  await owner.transaction(async (q) => {
    await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true)`);
    await q.execute(sql`DO $$ BEGIN
      EXECUTE format('CREATE ROLE %I NOLOGIN', current_setting('oculus_test.role'));
    END $$`);
  });
  await owner.transaction((q) => grantWriterRole(q, role));
}, 120_000);
afterAll(async () => {
  await owner.close();
  await testDb.drop();
});

describe("takeRequestCount", () => {
  it("lets the first `limit` requests of a window through and refuses the rest", async () => {
    const results: boolean[] = [];
    for (let i = 0; i < 5; i += 1)
      results.push(await takeRequestCount(db, "credentials", "a", 3, 60));
    expect(results).toEqual([true, true, true, false, false]);
    expect(await requestCountAtLimit(db, "credentials", "a", 3, 60)).toBe(true);
    // Another key and another bucket count apart.
    expect(await takeRequestCount(db, "credentials", "b", 3, 60)).toBe(true);
    expect(await takeRequestCount(db, "deedForm", "a", 3, 60)).toBe(true);
    expect(await requestCountAtLimit(db, "credentials", "b", 3, 60)).toBe(false);
  });

  it("starts a new window once the last one ended", async () => {
    for (let i = 0; i < 3; i += 1) await takeRequestCount(db, "credentials", "w", 2, 60);
    expect(await takeRequestCount(db, "credentials", "w", 2, 60)).toBe(false);
    await owner.execute(sql`
      UPDATE public.request_counts SET window_start = now() - interval '61 seconds'
      WHERE bucket = 'credentials'`);
    expect(await requestCountAtLimit(db, "credentials", "w", 2, 60)).toBe(false);
    expect(await takeRequestCount(db, "credentials", "w", 2, 60)).toBe(true);
  });

  it("gives the last place to one of many requests at once, never more", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => takeRequestCount(db, "credentials", "race", 5, 60)),
    );
    expect(results.filter(Boolean)).toHaveLength(5);
  });

  it("keeps only a hash of the key, and the cleanup deletes old windows", async () => {
    await takeRequestCount(db, "credentials", "address:source:v4:203.0.113.9", 3, 60);
    const rows = await db.rows<{ key: string }>(sql`SELECT key FROM public.request_counts`);
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.key))).toBe(true);
    expect(JSON.stringify(rows)).not.toContain("203.0.113");
    await owner.execute(
      sql`UPDATE public.request_counts SET window_start = now() - interval '3 days'`,
    );
    expect(await deleteOldRequestCounts(db)).toBe(rows.length);
  });

  it("refuses a bad bucket, limit or window before asking the database", async () => {
    await expect(takeRequestCount(db, "Bad bucket", "a", 3, 60)).rejects.toThrow(RangeError);
    await expect(takeRequestCount(db, "credentials", "a", 0, 60)).rejects.toThrow(RangeError);
    await expect(takeRequestCount(db, "credentials", "a", 3, 0)).rejects.toThrow(RangeError);
  });
});
