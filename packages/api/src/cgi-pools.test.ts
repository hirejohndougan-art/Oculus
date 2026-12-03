// The one-request-at-a-time entry points' writer pools (cgi.ts,
// cgi-cron.ts) carry S-063's staff time limits (S-063 review, R1): without
// them a stuck lock or runaway statement held the host's process with no
// end, the outage S-063 removed from `npm run admin` and the desktop. Also
// the cron run's alert-notice interval, which must fire inside every run.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, sql, type Database } from "@oculus/db";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { cgiPoolOptions } from "./cgi.js";
import { cronNoticesEveryMs, cronPoolOptions } from "./cgi-cron.js";
import {
  CGI_POOL_SIZE,
  STAFF_IDLE_IN_TRANSACTION_MS,
  STAFF_LOCK_TIMEOUT_MS,
  STAFF_POOL_WAIT_MS,
  STAFF_QUERY_TIMEOUT_MS,
  STAFF_STATEMENT_TIMEOUT_MS,
} from "./staff-pool.js";

let testDb: TestDatabase;
const pools: Database[] = [];

beforeAll(async () => {
  testDb = await freshDatabase();
});

afterAll(async () => {
  await Promise.allSettled(pools.map((p) => p.close()));
  await testDb.drop();
});

const limits = {
  connectionTimeoutMillis: STAFF_POOL_WAIT_MS,
  lockTimeoutMillis: STAFF_LOCK_TIMEOUT_MS,
  statementTimeoutMillis: STAFF_STATEMENT_TIMEOUT_MS,
  idleInTransactionTimeoutMillis: STAFF_IDLE_IN_TRANSACTION_MS,
  queryTimeoutMillis: STAFF_QUERY_TIMEOUT_MS,
};

describe("the CGI and cron writer pools (S-063 review)", () => {
  it.each([
    ["cgi", cgiPoolOptions, "oculus-cgi"],
    ["cron", cronPoolOptions, "oculus-cron"],
  ] as const)("%s keeps its small pool and gets every staff time limit", (_, options, name) => {
    expect(options()).toEqual({ applicationName: name, max: CGI_POOL_SIZE, ...limits });
  });

  it.each([
    ["cgi", cgiPoolOptions],
    ["cron", cronPoolOptions],
  ] as const)("%s's connections carry the limits on the server", async (_, options) => {
    const db = openDatabase(testDb.url, options());
    pools.push(db);
    const rows = await db.rows<{ l: string; s: string; i: string }>(
      sql`SELECT current_setting('lock_timeout') AS l, current_setting('statement_timeout') AS s,
                 current_setting('idle_in_transaction_session_timeout') AS i`,
    );
    expect(rows).toEqual([{ l: "10s", s: "2min", i: "10min" }]);
  });
});

describe("cronNoticesEveryMs (S-063 review)", () => {
  it("runs the notices at least twice in a run and at most every minute", () => {
    for (const hold of [20, 1_000, 50_000, 119_999, 120_000, 600_000]) {
      const every = cronNoticesEveryMs(hold);
      expect(every).toBeLessThan(hold);
      expect(every).toBeLessThanOrEqual(60_000);
      expect(Number.isInteger(every)).toBe(true);
      expect(every).toBeGreaterThanOrEqual(10);
    }
    // The default 50 s run: before, the interval equalled the hold and only
    // the order the two timers were made in let the one run happen.
    expect(cronNoticesEveryMs(50_000)).toBe(25_000);
  });
});
