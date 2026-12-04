// When the host's cron last ran (T-111e, D-242, migration 0275): recorded as
// the writer role, read with the database's clock.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type Database, type Queryable, type Row } from "./client.js";
import { readCronRuns, recordCronEnd, recordCronStart } from "./cron-runs.js";
import { migrate } from "./migrate.js";
import { grantWriterRole } from "./roles.js";
import { sql, type Sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let owner: Database;
const role = `cron_writer_${String(process.pid)}`;

const asWriter = <T>(work: (q: Queryable) => Promise<T>): Promise<T> =>
  owner.transaction(async (q) => {
    await q.rows(sql`SELECT set_config('role', ${role}, true)`);
    return work(q);
  });
const db: Queryable = {
  rows: <R extends Row = Row>(query: Sql) => asWriter((q) => q.rows<R>(query)),
  execute: (query: Sql) => asWriter((q) => q.execute(query)),
};

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  owner = openDatabase(testDb.url, { max: 4 });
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

describe("cron's runs", () => {
  it("knows nothing before the first run; an end with no start changes nothing", async () => {
    expect(await readCronRuns(db)).toBeUndefined();
    await recordCronEnd(db, "ok");
    expect(await readCronRuns(db)).toBeUndefined();
  });

  it("records a start, then its end, then the next start keeps the last end", async () => {
    await recordCronStart(db);
    const started = await readCronRuns(db);
    expect(started).toEqual({ sinceStartSeconds: 0, runs: 1 });

    await recordCronEnd(db, "failed");
    expect(await readCronRuns(db)).toEqual({
      sinceStartSeconds: 0,
      sinceFinishSeconds: 0,
      outcome: "failed",
      runs: 1,
    });

    await recordCronStart(db);
    const again = await readCronRuns(db);
    expect(again?.runs).toBe(2);
    expect(again?.outcome).toBe("failed");
    expect(again?.sinceFinishSeconds).toBe(0);
  });

  it("counts time by the database's clock", async () => {
    await owner.execute(
      sql`UPDATE public.cron_runs SET started_at = clock_timestamp() - interval '2 hours',
        finished_at = clock_timestamp() - interval '3 hours'`,
    );
    const runs = await readCronRuns(db);
    expect(runs?.sinceStartSeconds).toBeGreaterThanOrEqual(7200);
    expect(runs?.sinceStartSeconds).toBeLessThan(7260);
    expect(runs?.sinceFinishSeconds).toBeGreaterThanOrEqual(10_800);
  });

  it("keeps one row only, and the writer can't delete it", async () => {
    await expect(
      owner.execute(sql`INSERT INTO public.cron_runs (id, started_at) VALUES (2, now())`),
    ).rejects.toThrow();
    await expect(db.execute(sql`DELETE FROM public.cron_runs`)).rejects.toThrow(
      /permission denied/,
    );
  });
});
