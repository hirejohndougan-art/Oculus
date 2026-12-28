// Imports that go on after their answer, in one-request mode (S-1462, S-1468):
// the process that takes the file ends with its answer, so the import is kept
// and the host's background job does it. Everything is invented.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { grantWriterRole, openDatabase, sql } from "@oculus/db";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { runCgiCron } from "./cgi-cron.js";
import { answerCgiRequest } from "./cgi.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { CSRF_HEADER, FILE_NAME_HEADER, SITE_HEADER } from "./staff-api.js";

const ADMIN = "https://oculus.example.org";
let w: World;
let files: string;
let writerUrl: string;
const writer = `oculus_test_cgibg_${String(process.pid)}`;

/** Makes or drops the plain writer role the server insists on (D-067),. */
async function asOwner(statement: string, role = writer): Promise<void> {
  const admin = openDatabase(testServerUrl(), { max: 1 });
  try {
    await admin.transaction(async (q) => {
      await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                              set_config('oculus_test.statement', ${statement}, true)`);
      await q.execute(sql`DO $$ BEGIN
        EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
      END $$`);
    });
  } finally {
    await admin.close();
  }
}

const env = () => ({
  NODE_ENV: "development",
  OCULUS_ORIGINS: ADMIN,
  OCULUS_ADMIN_ORIGIN: ADMIN,
  OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
  OCULUS_FILES_DIR: join(files, "files"),
  OCULUS_NEWSPAPER_DIR: join(files, "news"),
  OCULUS_OMEKA_DIR: join(files, "omeka"),
  OCULUS_DATABASE_URL: writerUrl,
});

beforeAll(async () => {
  w = await makeWorld();
  files = mkdtempSync(join(tmpdir(), "oculus-cgi-background-"));
  for (const name of ["files", "news", "omeka"]) mkdirSync(join(files, name));
  await asOwner("CREATE ROLE %I LOGIN");
  await w.db.transaction((q) => grantWriterRole(q, writer));
  const url = new URL(w.testDb.url);
  url.username = writer;
  writerUrl = url.toString();
  expect(
    await runCgiCron(
      { ...env(), OCULUS_UPDATE_SOURCE: "off", OCULUS_CRON_SECONDS: "2" },
      () => undefined,
      { adminFiles: new Map() },
    ),
  ).toBe(0);
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  await asOwner("DROP ROLE IF EXISTS %I");
  rmSync(files, { recursive: true, force: true });
});

/** One request, answered by a process of its own as the PHP front starts it. */
async function ask(method: "GET" | "POST", url: string, body: Buffer | undefined, type: string) {
  const { token } = await fullSession(w.db, w.root, w.a);
  const answer = await answerCgiRequest(
    {
      method,
      url,
      headers: {
        host: "oculus.example.org",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        [SITE_HEADER]: w.a1,
        ...(body === undefined ? {} : { "content-type": type }),
        ...(type === "application/json" ? {} : { [FILE_NAME_HEADER]: "invented.xml" }),
      },
      body: body?.toString("base64") ?? "",
      remoteAddress: "192.0.2.9",
      https: true,
    },
    env(),
    () => undefined,
    new Map(),
  );
  const text = Buffer.from(answer.body, "base64").toString("utf8");
  return { status: answer.status, json: JSON.parse(text) as Record<string, unknown> };
}

const FILE = Buffer.from(`<?xml version="1.0"?>
<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>inv</eadid><filedesc><titlestmt>
<titleproper>Invented papers</titleproper></titlestmt></filedesc></eadheader>
<archdesc level="fonds"><did><unittitle>Invented papers</unittitle></did></archdesc></ead>`);

/** The host's cron, once. */
const cron = async () => {
  const seconds = { OCULUS_UPDATE_SOURCE: "off", OCULUS_CRON_SECONDS: "2" };
  expect(
    await runCgiCron({ ...env(), ...seconds }, () => undefined, { adminFiles: new Map() }),
  ).toBe(0);
};

describe("an import that goes on after its answer, in one-request mode (S-1468)", () => {
  it("keeps a finding aid for the background job, which imports it and says so", async () => {
    const jobs = async () =>
      (await ask("GET", "/api/ead-imports/jobs", undefined, "")).json.jobs as Record<
        string,
        unknown
      >[];
    const start = () =>
      ask("POST", "/api/ead-imports/jobs?template=t-unit", FILE, "application/octet-stream");
    expect(await start()).toMatchObject({ status: 202 });
    expect((await start()).status).toBe(409);
    expect(await jobs()).toMatchObject([
      { state: "running", stage: "queued", background: true, fileName: "invented.xml" },
    ]);
    // Asked to stop before it was begun: nothing is made.
    const [first] = await jobs();
    const stopped = await ask(
      "POST",
      `/api/ead-imports/jobs/${String(first?.jobId)}/cancel`,
      Buffer.from("{}"),
      "application/json",
    );
    expect(stopped.json).toMatchObject({ state: "cancelled" });
    expect(await start()).toMatchObject({ status: 202 });
    await cron();
    const [done] = await jobs();
    expect(done).toMatchObject({ state: "done", result: { created: 1 }, issues: null });
    const kept = await w.db.rows(sql`SELECT 1 FROM public.import_jobs WHERE content IS NOT NULL`);
    expect(kept).toEqual([]);
    // The same file again fails, and why is said.
    expect(await start()).toMatchObject({ status: 202 });
    await cron();
    expect((await jobs())[0]).toMatchObject({
      state: "failed",
      issues: [{ code: "already_imported" }],
    });
  }, 120_000);

  it("keeps a newspaper batch for it too, and answers an Omeka import that can't start", async () => {
    mkdirSync(join(files, "news", w.a, "b1"), { recursive: true });
    const json = "application/json";
    const run = await ask("POST", "/api/newspaper-import/run", Buffer.from('{"batch":"b1"}'), json);
    expect(run).toMatchObject({
      status: 202,
      json: { job: { batch: "b1", state: "running", background: true } },
    });
    await cron();
    expect((await ask("GET", "/api/newspaper-import", undefined, "")).json).toMatchObject({
      job: { state: "failed", finishedAt: expect.any(String) as string },
    });
    const omeka = await ask("POST", "/api/omeka-import/run", Buffer.from("{}"), json);
    expect(omeka).toMatchObject({ status: 422, json: { issues: [{ code: "no_snapshot" }] } });
  }, 120_000);
});
