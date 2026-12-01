// A site's redirects from old links on its public host (T-088a, D-167,
// migration 0233) through the real admin server: an old path the site
// redirects answers 301 with a same-site Location, whatever the request
// accepts, with the page headers; its query and a trailing slash don't
// matter; any other path keeps the page-not-found page or the JSON 404;
// routes and the admin's host are never redirected. Every name is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { actorOf, makeWorld, ok, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (url: string, accept?: string, host = "127.0.0.1") =>
  app.inject({
    method: "GET",
    url,
    headers: { host, ...(accept === undefined ? {} : { accept }) },
  });

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t088a_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  // The site's name, with characters that must be escaped.
  await w.db.execute(sql`UPDATE public.sites SET name = 'Invented <Harbour> & Society'
    WHERE id = ${w.a1}::uuid`);
  dir = mkdtempSync(join(tmpdir(), "oculus-t088a-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t088a-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(filesDir, { recursive: true, force: true });
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

const head = (url: string, host = "127.0.0.1") =>
  app.inject({ method: "HEAD", url, headers: { host, accept: BROWSER } });

beforeAll(async () => {
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  for (const redirect of [
    { from: "/s/archive/item/12", to: "/items/abc" },
    { from: "/s/archive/page/about", to: "/pages/about?from=omeka#top" },
    { from: "/site.css", to: "/elsewhere" },
    { from: "/fichiers/été", to: "/pages/été" },
  ]) {
    ok(await w.service.saveSiteRedirect(as, w.a1, redirect, { mode: "create" }));
  }
});

describe("a site's redirects on its public host", () => {
  it("send a browser on with a permanent redirect to a path on the same site", async () => {
    const reply = await get("/s/archive/item/12", BROWSER);
    expect(reply.statusCode).toBe(301);
    expect(reply.headers.location).toBe("/items/abc");
    expect(reply.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(reply.headers["cache-control"]).toBe("no-store");
    expect(reply.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(reply.body).toContain('<a href="/items/abc">/items/abc</a>');
  });

  it("ignore the old link's query and trailing slash, and keep the target's own", async () => {
    const a = await get("/s/archive/item/12/?utm=x", BROWSER);
    expect([a.statusCode, a.headers.location]).toEqual([301, "/items/abc"]);
    const b = await get("/s/archive/page/about", BROWSER);
    expect([b.statusCode, b.headers.location]).toEqual([301, "/pages/about?from=omeka#top"]);
    expect(b.body).toContain('href="/pages/about?from=omeka#top"');
  });

  it("match an old link with escaped letters, and send an escaped target", async () => {
    const reply = await get("/fichiers/%C3%A9t%C3%A9", BROWSER);
    expect(reply.statusCode).toBe(301);
    expect(reply.headers.location).toBe("/pages/%C3%A9t%C3%A9");
  });

  it("answer data requests and HEAD the same way", async () => {
    for (const accept of [undefined, "application/json", "*/*"]) {
      const reply = await get("/s/archive/item/12", accept);
      expect([reply.statusCode, reply.headers.location], String(accept)).toEqual([
        301,
        "/items/abc",
      ]);
    }
    const reply = await head("/s/archive/item/12");
    expect([reply.statusCode, reply.headers.location]).toEqual([301, "/items/abc"]);
  });

  it("leave every other path as it was", async () => {
    const page = await get("/s/archive/item/13", BROWSER);
    expect(page.statusCode).toBe(404);
    expect(page.headers.location).toBeUndefined();
    expect(page.body).toContain("Page not found");
    const json = await get("/s/archive/item/13", "application/json");
    expect(json.statusCode).toBe(404);
    expect(json.json()).toEqual({ error: "not_found" });
    // The home page is never redirected.
    expect((await get("/", BROWSER)).headers.location).toBeUndefined();
  });

  it("never redirect a path a route answers, nor anything on the admin's host", async () => {
    const css = await get("/site.css", BROWSER);
    expect(css.statusCode).toBe(200);
    expect(css.headers.location).toBeUndefined();
    const admin = await get("/s/archive/item/12", BROWSER, "localhost");
    expect(admin.statusCode).not.toBe(301);
    expect(admin.headers.location).toBeUndefined();
  });

  it("stop at once when a redirect is removed", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(await w.service.saveSiteRedirect(as, w.a1, { from: "/gone", to: "/x" }, { mode: "create" }));
    expect((await get("/gone", BROWSER)).statusCode).toBe(301);
    ok(await w.service.removeSiteRedirect(as, w.a1, "/gone"));
    expect((await get("/gone", BROWSER)).statusCode).toBe(404);
  });
});
