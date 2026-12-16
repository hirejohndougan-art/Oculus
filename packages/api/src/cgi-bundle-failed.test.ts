// S-560: when index.php answers a request a second time with the unbundled
// files because the bundle died, the run records one problem (counted, not
// one per request) and ignores a value that isn't an exit status.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listProblems, migrate, openDatabase, type Database } from "@oculus/db";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { recordBundleFailure } from "./cgi.js";

let testDb: TestDatabase;
let db: Database;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
});

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("recordBundleFailure (S-560)", () => {
  it("records one problem and counts every later one", async () => {
    await recordBundleFailure(db, 134);
    await recordBundleFailure(db, 134);
    const problems = await listProblems(db, {});
    const ours = problems.filter((p) => p.errorName === "BundleNoAnswer");
    expect(ours).toHaveLength(1);
    expect(ours[0]?.errorCode).toBe("exit_134");
    expect(ours[0]?.source).toBe("server");
    expect(ours[0]?.occurrences).toBe(2);
  });

  it("ignores anything that is not an exit status", async () => {
    const before = (await listProblems(db, {})).length;
    for (const bad of ["134", 1.5, 9999, -7, null, undefined, {}]) {
      await recordBundleFailure(db, bad);
    }
    expect((await listProblems(db, {})).length).toBe(before);
  });
});
