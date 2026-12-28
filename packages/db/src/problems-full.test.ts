// The Problems list when it is full (S-1541): a new kind of problem takes an
// old one's place, on a real database. Every place is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { listProblems, recordProblem } from "./problems.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let db: Database;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
}, 120_000);
afterAll(async () => {
  await db.close();
  await testDb.drop();
});

const MOST = 3;
const report = (place: string) => recordProblem(db, { source: "server", place }, 1, MOST);
const places = async () =>
  (await listProblems(db, { state: "all" })).map((p) => p.place).sort((a, b) => a.localeCompare(b));

describe("a full list", () => {
  it("lets go of what is fixed, then of what wasn't seen for 90 days, never of the rest", async () => {
    for (const place of ["one", "two", "three"]) expect(await report(place)).toBe(true);
    // All three are current: nothing gives way, and known ones still count.
    expect(await report("four")).toBe(false);
    expect(await report("two")).toBe(true);
    expect(await places()).toEqual(["one", "three", "two"]);

    await db.execute(sql`
      UPDATE public.system_problems SET last_seen = now() - interval '91 days' WHERE place = 'one'`);
    await db.execute(sql`
      UPDATE public.system_problems SET state = 'fixed', note = 'mended' WHERE place = 'two'`);
    const old = (await listProblems(db, { state: "fixed" }))[0];
    expect(await report("four")).toBe(true);
    expect(await places()).toEqual(["four", "one", "three"]);
    const four = (await listProblems(db)).find((p) => p.place === "four");
    expect(four).toMatchObject({ state: "open", note: null, occurrences: 1, version: 1 });
    expect(four?.id).not.toBe(old?.id);

    expect(await report("five")).toBe(true);
    expect(await places()).toEqual(["five", "four", "three"]);
    expect(await report("six")).toBe(false);
  });
});
