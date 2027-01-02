// A background run the host kills partway is in the Problems list after the
// next one (S-952): the whole run, over a fresh database and a writer role.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { grantWriterRole, openDatabase, sql, type Queryable } from "@oculus/db";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { runCgiCron } from "./cgi-cron.js";
import { CRON_RUN_FILE } from "./crash-watch.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";

const writer = `oculus_test_s952_w_${String(process.pid)}_${String(Date.now() % 100_000)}`;
let w: World;
let home: string;

async function withRole(q: Queryable, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${writer}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  w = await makeWorld();
  home = mkdtempSync(join(tmpdir(), "oculus-cron-crash-"));
  mkdirSync(join(home, "files"));
  await w.db.transaction((tx) => withRole(tx, "CREATE ROLE %I LOGIN PASSWORD 'x'"));
  await w.db.transaction((tx) => grantWriterRole(tx, writer));
}, 120_000);
afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  const admin = openDatabase(testServerUrl(), { max: 1 });
  await admin.transaction((tx) => withRole(tx, "DROP ROLE IF EXISTS %I"));
  await admin.close();
  rmSync(home, { recursive: true, force: true });
});

it("lists the run that died, with why, and leaves no mark after one that ends", async () => {
  const url = new URL(w.testDb.url);
  url.username = writer;
  url.password = "x";
  const died = spawnSync(process.execPath, ["-e", "process.kill(process.pid, 'SIGKILL')"]);
  expect(died.signal).toBe("SIGKILL");
  writeFileSync(join(home, "oculus-cron.log"), "FATAL ERROR: JavaScript heap out of memory\n");
  writeFileSync(
    join(home, CRON_RUN_FILE),
    JSON.stringify({ pid: died.pid, startedAt: Date.now() - 300_000, logBytes: 0 }),
  );
  const said: string[] = [];
  const code = await runCgiCron(
    {
      NODE_ENV: "development",
      HOME: home,
      OCULUS_ORIGINS: "https://oculus.example.org",
      OCULUS_ADMIN_ORIGIN: "https://oculus.example.org",
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_FILES_DIR: join(home, "files"),
      OCULUS_DATABASE_URL: url.toString(),
      OCULUS_UPDATE_SOURCE: "off",
      OCULUS_CRON_SECONDS: "2",
    },
    (line) => said.push(line),
    { adminFiles: new Map() },
  );
  expect(said).toEqual([expect.stringContaining("At work then: not known.")]);
  expect(code).toBe(0);
  expect(existsSync(join(home, CRON_RUN_FILE))).toBe(false);
  const found = await w.db.rows(sql`
    SELECT source, error_code FROM public.system_problems
    WHERE place = 'background jobs stopped partway'`);
  expect(found).toEqual([{ source: "job", error_code: "out_of_memory" }]);
}, 60_000);
