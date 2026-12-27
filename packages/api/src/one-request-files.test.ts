// The files folder where each request is a process of its own, and its cron
// run (S-1441 to S-1443): a visit leaves the folder's lease alone, the
// automatic purge runs though no process there lives a day, and a background
// pass that fails is in the Problems list. A fresh database and a writer
// role; everything in it is invented.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { grantWriterRole, openDatabase, sql, type Queryable } from "@oculus/db";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { answerCgiRequest } from "./cgi.js";
import { runCgiCron } from "./cgi-cron.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";

const writer = `oculus_test_s1442_w_${String(process.pid)}_${String(Date.now() % 100_000)}`;
let w: World;
let home: string;
let env: Record<string, string>;

async function withRole(q: Queryable, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${writer}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const epochs = async (): Promise<Record<string, number>> => {
  const rows = await w.db.rows<{ kind: string; n: number }>(sql`
    SELECT kind, count(*)::int AS n FROM public.file_store_epochs GROUP BY kind`);
  return Object.fromEntries(rows.map((r) => [r.kind, r.n]));
};

const visit = () =>
  answerCgiRequest(
    {
      method: "GET",
      url: "/api/nothing-here",
      headers: { host: "oculus.example.org" },
      remoteAddress: "192.0.2.1",
    } as never,
    env,
    () => undefined,
    new Map(),
  );

const cron = (more: Record<string, string> = {}) => {
  const said: string[] = [];
  return runCgiCron({ ...env, OCULUS_CRON_SECONDS: "2", ...more }, (line) => said.push(line), {
    adminFiles: new Map(),
  }).then((code) => ({ code, said }));
};

beforeAll(async () => {
  w = await makeWorld();
  home = mkdtempSync(join(tmpdir(), "oculus-one-request-files-"));
  mkdirSync(join(home, "files"), { mode: 0o700 });
  await w.db.transaction((tx) => withRole(tx, "CREATE ROLE %I LOGIN PASSWORD 'x'"));
  await w.db.transaction((tx) => grantWriterRole(tx, writer));
  const url = new URL(w.testDb.url);
  url.username = writer;
  url.password = "x";
  env = {
    NODE_ENV: "development",
    HOME: home,
    OCULUS_ORIGINS: "https://oculus.example.org",
    OCULUS_ADMIN_ORIGIN: "https://oculus.example.org",
    OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
    OCULUS_FILES_DIR: join(home, "files"),
    OCULUS_DOWNLOAD_QUEUE: join(home, "downloads"),
    OCULUS_DATABASE_URL: url.toString(),
    OCULUS_UPDATE_SOURCE: "off",
  };
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  const admin = openDatabase(testServerUrl(), { max: 1 });
  await admin.transaction((tx) => withRole(tx, "DROP ROLE IF EXISTS %I"));
  await admin.close();
  rmSync(home, { recursive: true, force: true });
});

it("moves the folder's lease on once an hour, not with every visit or cron run", async () => {
  expect((await visit()).status).toBe(404);
  const first = await epochs();
  const marker = join(home, "files", ".oculus-store-id");
  const held = readFileSync(marker, "utf8");
  for (let i = 0; i < 3; i++) expect((await visit()).status).toBe(404);
  expect((await cron()).code).toBe(0);
  expect(await epochs()).toEqual(first);
  expect(readFileSync(marker, "utf8")).toBe(held);
}, 60_000);

it("doesn't hold a visit up over a folder known to be shared", async () => {
  const marker = join(home, "files", ".oculus-store-id");
  const held = readFileSync(marker, "utf8");
  const [id, database] = held.split("\n");
  try {
    // As a renewal that found the folder's lease moved leaves it.
    writeFileSync(marker, `${String(id)}\npoisoned:${String(database)}\n${randomUUID()}\n`);
    const from = performance.now();
    expect((await visit()).status).toBe(404);
    // Two looks a second apart, before, for every visitor until an operator came.
    expect(performance.now() - from).toBeLessThan(1_900);
  } finally {
    writeFileSync(marker, held);
  }
}, 60_000);

it("runs the automatic purge from cron, once in 25 hours, when it is turned on", async () => {
  expect((await cron()).code).toBe(0);
  expect((await epochs()).purge).toBeUndefined();
  expect(await cron({ OCULUS_FILES_AUTO_PURGE: "on" })).toEqual({ code: 0, said: [] });
  expect((await epochs()).purge).toBe(1);
  expect((await cron({ OCULUS_FILES_AUTO_PURGE: "on" })).code).toBe(0);
  expect((await epochs()).purge).toBe(1);
}, 60_000);

it("puts a background pass that fails in the Problems list", async () => {
  await w.db.execute(sql`ALTER TABLE public.site_publish_dates RENAME COLUMN tag TO gone`);
  expect((await cron()).code).toBe(0);
  const found = await w.db.rows(sql`
    SELECT source, error_code FROM public.system_problems WHERE place = 'datePass'`);
  expect(found).toEqual([{ source: "job", error_code: "42703" }]);
}, 60_000);
