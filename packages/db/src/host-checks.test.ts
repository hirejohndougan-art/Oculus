// The host check's saved results (T-111d, D-239, migration 0273): saved as
// the writer role, what changed kept, a check due daily and after an update.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type Database, type Queryable, type Row } from "./client.js";
import {
  hostCheckDue,
  readHostChecks,
  saveHostChecks,
  type HostCheckInput,
} from "./host-checks.js";
import { migrate } from "./migrate.js";
import { grantWriterRole } from "./roles.js";
import { sql, type Sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let owner: Database;
const role = `checks_writer_${String(process.pid)}`;

/** Work as the writer role (SET LOCAL ROLE in a transaction of its own). */
const asWriter = <T>(work: (q: Queryable) => Promise<T>): Promise<T> =>
  owner.transaction(async (q) => {
    await q.rows(sql`SELECT set_config('role', ${role}, true)`);
    return work(q);
  });
const db: Queryable & { transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T> } = {
  rows: <R extends Row = Row>(query: Sql) => asWriter((q) => q.rows<R>(query)),
  execute: (query: Sql) => asWriter((q) => q.execute(query)),
  transaction: (work) => asWriter(work),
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

const probe = (feature: string, status: HostCheckInput["status"], using = "x"): HostCheckInput => ({
  feature,
  label: feature,
  status,
  using,
  detail: `About ${feature}.`,
});

describe("the host check's saved results", () => {
  it("is due with none saved; saves in order; not due again the same day and version", async () => {
    expect(await hostCheckDue(db, "1.4.0", 86_400)).toBe(true);
    const changes = await saveHostChecks(
      db,
      [
        probe("serving", "ok", "a port of its own"),
        { ...probe("email", "warning"), fix: "Fix it." },
      ],
      "1.4.0",
    );
    expect(changes).toEqual([]);
    const saved = await readHostChecks(db);
    expect(saved.map((s) => [s.feature, s.status, s.using, s.fix ?? null, s.version])).toEqual([
      ["serving", "ok", "a port of its own", null, "1.4.0"],
      ["email", "warning", "x", "Fix it.", "1.4.0"],
    ]);
    expect(saved[0]?.previous).toBeUndefined();
    expect(await hostCheckDue(db, "1.4.0", 86_400)).toBe(false);
    // After an update (another version) or a day, it is due again.
    expect(await hostCheckDue(db, "1.5.0", 86_400)).toBe(true);
    await owner.execute(
      sql`UPDATE public.host_checks SET checked_at = now() - interval '25 hours'`,
    );
    expect(await hostCheckDue(db, "1.4.0", 86_400)).toBe(true);
  });

  it("names what changed and keeps what it was until the next change", async () => {
    const changes = await saveHostChecks(
      db,
      [probe("serving", "fallback", "one-request mode (SH-1)"), probe("email", "warning")],
      "1.5.0",
    );
    expect(changes).toEqual([{ feature: "serving", label: "serving", from: "ok", to: "fallback" }]);
    const once = await readHostChecks(db);
    expect(once[0]?.previous).toMatchObject({ status: "ok", using: "a port of its own" });
    expect(once[1]?.previous).toBeUndefined();
    // The next check with the same result keeps the change.
    expect(
      await saveHostChecks(
        db,
        [probe("serving", "fallback", "one-request mode (SH-1)"), probe("email", "warning")],
        "1.5.0",
      ),
    ).toEqual([]);
    const again = await readHostChecks(db);
    expect(again[0]?.previous?.at).toBe(once[0]?.previous?.at);
    // A feature no longer checked goes; a new one isn't a change.
    await saveHostChecks(
      db,
      [probe("serving", "fallback", "one-request mode (SH-1)"), probe("admin", "ok")],
      "1.5.0",
    );
    expect((await readHostChecks(db)).map((s) => s.feature)).toEqual(["serving", "admin"]);
  });

  it("saves two checks at once without a clash", async () => {
    await Promise.all([
      saveHostChecks(db, [probe("serving", "ok"), probe("email", "ok")], "1.6.0"),
      saveHostChecks(db, [probe("serving", "ok"), probe("email", "ok")], "1.6.0"),
    ]);
    expect((await readHostChecks(db)).map((s) => s.feature)).toEqual(["serving", "email"]);
  });

  it("clips long text and skips bad or repeated feature names", async () => {
    await saveHostChecks(
      db,
      [
        { ...probe("files", "ok"), detail: "d".repeat(5000), using: "u".repeat(500) },
        probe("files", "stop"),
        probe("Bad Name", "ok"),
      ],
      "not a version!",
    );
    const saved = await readHostChecks(db);
    expect(saved.map((s) => s.feature)).toEqual(["files"]);
    expect(saved[0]?.detail.length).toBe(1000);
    expect(saved[0]?.using.length).toBe(200);
    expect(saved[0]?.version).toBe("unknown");
  });
});
