// S-234 (D-310): the always-running app reads the sites' public addresses
// kept in Oculus (D-289) again every few seconds, and at once after a change
// it answered, and builds its server again when they differ; a site given
// an address works there without a restart. Over a fresh database with a
// throwaway writer role. Every value is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  grantPublicReaderRole,
  grantWriterRole,
  openDatabase,
  sql,
  type Queryable,
} from "@oculus/db";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import {
  ALWAYS_ON_ANSWER_PATH,
  ALWAYS_ON_TOKEN_HEADER,
  PATH_NAMES_TTL_MS,
  createAlwaysOn,
  filesIdOf,
  type AlwaysOn,
} from "./always-on.js";
import { runCgiCron } from "./cgi-cron.js";
import { PATH_SITE_HEADER, pathSiteMark } from "./static-cache.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";

const TOKEN = "test-token-not-a-secret-0123456789abcdef";
const VERSION = "0123456789abcdef0123456789abcdef01234567";
const ADMIN = "https://oculus.example.org";
const suffix = `${String(process.pid)}_${String(Date.now() % 100_000)}`;
const writer = `oculus_test_s234_w_${suffix}`;
const reader = `oculus_test_s234_r_${suffix}`;

async function withRole(q: Queryable, role: string, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

describe("the always-running app re-reads the sites' stored addresses (S-234)", () => {
  let w: World;
  let filesDir: string;
  let app: AlwaysOn;
  let server: Server;
  let base: string;
  let clock = 1_000_000;
  const said: string[] = [];
  const root = () => ({ organizationId: w.a, actor: `user:${w.root}` });

  beforeAll(async () => {
    w = await makeWorld();
    const admin = openDatabase(testServerUrl(), { max: 1 });
    try {
      await admin.transaction((q) => withRole(q, writer, "CREATE ROLE %I LOGIN"));
      await admin.transaction((q) => withRole(q, reader, "CREATE ROLE %I LOGIN"));
    } finally {
      await admin.close();
    }
    await w.db.transaction((q) => grantWriterRole(q, writer));
    await w.db.transaction((q) => grantPublicReaderRole(q, reader));
    filesDir = mkdtempSync(join(tmpdir(), "oculus-s234-files-"));
    const asWriter = new URL(w.testDb.url);
    asWriter.username = writer;
    const asReader = new URL(w.testDb.url);
    asReader.username = reader;
    const env = {
      NODE_ENV: "development",
      OCULUS_ORIGINS: ADMIN,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_FILES_DIR: filesDir,
      OCULUS_DATABASE_URL: asWriter.toString(),
      // Named so that stored names are served (D-289).
      OCULUS_PUBLIC_DATABASE_URL: asReader.toString(),
    };
    // One-request mode's first run (here the host's cron) binds the files folder.
    expect(
      await runCgiCron(
        { ...env, OCULUS_UPDATE_SOURCE: "off", OCULUS_CRON_SECONDS: "4" },
        () => undefined,
        { adminFiles: new Map() },
      ),
    ).toBe(0);
    app = createAlwaysOn({
      env,
      token: TOKEN,
      version: VERSION,
      err: (line) => said.push(line),
      adminFiles: new Map(),
      now: () => clock,
    });
    server = createServer(app.handle);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    base = `http://127.0.0.1:${String(typeof address === "object" && address !== null ? address.port : 0)}`;
  }, 120_000);

  afterAll(async () => {
    server.close();
    await app.close();
    await w.db.close();
    await w.testDb.drop();
    const admin = openDatabase(testServerUrl(), { max: 1 });
    try {
      await admin.transaction((q) => withRole(q, writer, "DROP ROLE IF EXISTS %I"));
      await admin.transaction((q) => withRole(q, reader, "DROP ROLE IF EXISTS %I"));
    } finally {
      await admin.close();
    }
    rmSync(filesDir, { recursive: true, force: true });
  });

  const ask = async (url: string, method = "GET") => {
    const r = await fetch(`${base}${ALWAYS_ON_ANSWER_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", [ALWAYS_ON_TOKEN_HEADER]: TOKEN },
      body: JSON.stringify({
        method,
        url,
        headers: { host: "oculus.example.org" },
        remoteAddress: "192.0.2.10",
        https: true,
        frontVersion: VERSION,
        filesId: filesIdOf(filesDir),
        pathSiteMarks: true,
      }),
    });
    expect(r.status).toBe(200);
    return (await r.json()) as {
      status: number;
      headers: Record<string, string>;
    };
  };

  it("serves a site given an address in Oculus once the names are read again, without a restart", async () => {
    const made = await w.service.createSite(root(), {
      name: "Invented reading room",
      publicPath: null,
    });
    if (!made.ok) throw new Error("not made");
    const siteId = made.value.id;
    // No address yet: the admin's, and nobody's name.
    const before = await ask("/reading-room/");
    expect(before.headers[PATH_SITE_HEADER]).toBe("none");
    expect((await ask("/reading-room")).status).not.toBe(308);

    // Given an address elsewhere (one-request mode, the connector): within
    // a few seconds the app still knows the old names...
    const set = await w.service.setSitePublicPath(root(), { siteId, publicPath: "reading-room" });
    expect(set.ok).toBe(true);
    clock += PATH_NAMES_TTL_MS - 1;
    expect((await ask("/reading-room")).status).not.toBe(308);

    // ...and then reads them again: the bare name is sent on, and the site's
    // pages are answered by a server built with its address.
    clock += 2;
    expect(await ask("/reading-room")).toMatchObject({
      status: 308,
      headers: { location: "/reading-room/" },
    });
    const page = await ask("/reading-room/");
    expect(page.headers[PATH_SITE_HEADER]).toBe(pathSiteMark({ name: "reading-room", siteId }));

    // Renamed: the old name is sent on to the new one after the next read.
    await w.service.setSitePublicPath(root(), { siteId, publicPath: "reading-hall" });
    clock += PATH_NAMES_TTL_MS;
    expect(await ask("/reading-room/items/1")).toMatchObject({
      status: 308,
      headers: { location: "/reading-hall/items/1" },
    });
    expect((await ask("/reading-hall/")).headers[PATH_SITE_HEADER]).toBe(
      pathSiteMark({ name: "reading-hall", siteId }),
    );
    expect(said).toEqual([]);
  }, 60_000);

  it("reads the names again at once after a change it answered", async () => {
    const made = await w.service.createSite(root(), {
      name: "Invented map room",
      publicPath: null,
    });
    if (!made.ok) throw new Error("not made");
    // Read now, so the names are fresh.
    clock += PATH_NAMES_TTL_MS;
    await ask("/");
    await w.service.setSitePublicPath(root(), { siteId: made.value.id, publicPath: "map-room" });
    // A change answered here: the names are read again for the next request.
    expect((await ask("/map-room")).status).not.toBe(308);
    expect((await ask("/api/nothing", "POST")).status).toBeGreaterThanOrEqual(400);
    expect((await ask("/map-room")).status).toBe(308);
  }, 60_000);
});
