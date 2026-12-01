// The edit bar on the public sites (T-087a, D-166) through the real admin
// server: a site's manager asks the admin for a pass (anyone else gets the
// unknown path's 404, a change without CSRF is refused), the public host
// takes it once and sets the bar's cookie, pages then show the bar (Edit
// page on the site's own pages only), another site's host never does, a
// forged or missing cookie shows nothing, and "Hide this bar" clears it.
// Every name and record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId } from "@oculus/core";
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
import { OCULUS_COOKIES } from "./cookies.js";
import { EDITOR_BAR_MARKER } from "./pages.js";
import { CSRF_HEADER } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const OTHER_PUBLIC = "http://[::1]";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const ABOUT = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const EDITOR = OCULUS_COOKIES.editor;

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
const tokens: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (url: string, options: { host?: string; cookie?: string; accept?: string } = {}) =>
  app.inject({
    method: "GET",
    url,
    headers: {
      host: options.host ?? "127.0.0.1",
      accept: options.accept ?? BROWSER,
      ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
    },
  });

/** `POST /api/sites/:id/editor-pass` on the admin's host, as `who`. */
async function askPass(who: string, siteId: string, body: unknown = {}, csrf = true) {
  const token = tokens[who] ?? "";
  const res = await app.inject({
    method: "POST",
    url: `/api/sites/${siteId}/editor-pass`,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      "content-type": "application/json",
      ...(csrf ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
    },
    payload: JSON.stringify(body),
  });
  return res;
}

/** The pass link's path and query on the public host. */
function passPath(url: string): string {
  const parsed = new URL(url);
  expect(parsed.origin).toBe(PUBLIC);
  return `${parsed.pathname}${parsed.search}`;
}

/** The bar's cookie as a browser would send it back, from a Set-Cookie reply. */
function cookieFrom(setCookie: string | string[] | undefined): string {
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  const pair = (first ?? "").split(";")[0] ?? "";
  expect(pair.startsWith(`${EDITOR}=`)).toBe(true);
  return pair;
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t087a_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t087a-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t087a-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC},${OTHER_PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1},${OTHER_PUBLIC}=${w.a2}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
  for (const [name, user] of [
    ["manager", w.manager],
    ["cataloger", w.cataloger],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, w.a)).token;
  }
  tokens.stranger = (await fullSession(w.db, w.stranger, w.b)).token;
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
  ok(
    await w.service.saveSitePagesDraft(
      as,
      w.a1,
      { pages: [{ id: ABOUT, title: "About", address: "/about", blocks: [] }] },
      { expectedVersion: draft.pages?.version ?? 0 },
    ),
  );
  ok(await w.service.publishSiteDesign(as, w.a1));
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

describe("the editor pass in the admin", () => {
  it("is given to the site's manager, as a link to its public host", async () => {
    const res = await askPass("manager", w.a1, { path: "/about" });
    expect(res.statusCode).toBe(200);
    const { url } = res.json<{ url: string }>();
    expect(url).toMatch(
      new RegExp(
        `^${PUBLIC.replaceAll(".", "\\.")}/site/editor\\?pass=[A-Za-z0-9_-]+&to=%2Fabout$`,
      ),
    );
    const home = (await askPass("manager", w.a1)).json<{ url: string }>().url;
    expect(home.endsWith("&to=%2F")).toBe(true);
  });

  it("answers the unknown path's 404 to anyone who can't change the site's design", async () => {
    for (const [who, site] of [
      ["cataloger", w.a1],
      ["stranger", w.a1],
      ["manager", w.a2],
      ["manager", "not-a-site"],
    ] as const) {
      expect([who, site, (await askPass(who, site)).statusCode]).toEqual([who, site, 404]);
    }
  });

  it("needs CSRF, a plain path and nothing else in the body", async () => {
    expect((await askPass("manager", w.a1, {}, false)).statusCode).toBe(403);
    for (const path of ["//evil.example", "https://evil.example", "/a?b", 3]) {
      const res = await askPass("manager", w.a1, { path });
      expect([path, res.statusCode]).toEqual([path, 400]);
    }
    expect((await askPass("manager", w.a1, { path: "/", extra: 1 })).statusCode).toBe(422);
  });

  it("is never answered on a public host", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/sites/${w.a1}/editor-pass`,
      headers: { host: "127.0.0.1", origin: PUBLIC, "content-type": "application/json" },
      payload: "{}",
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("the edit bar on the public host", () => {
  it("takes a pass once, sets the bar's cookie and goes on to the page", async () => {
    const link = passPath(
      (await askPass("manager", w.a1, { path: "/about" })).json<{ url: string }>().url,
    );
    const taken = await get(link);
    expect(taken.statusCode).toBe(303);
    expect(taken.headers.location).toBe("/about");
    const setCookie = String(taken.headers["set-cookie"]);
    expect(setCookie).toMatch(
      new RegExp(`^${EDITOR}=[A-Za-z0-9_-]+; Path=/; HttpOnly; Secure; SameSite=Lax$`),
    );
    // Once only.
    const again = await get(link);
    expect(again.statusCode).toBe(403);
    expect(again.headers["set-cookie"]).toBeUndefined();
    expect(again.headers["cache-control"]).toBe("no-store");
    expect(again.body).toContain("This link has run out");
    // On the admin's host there is no such page.
    expect((await get(link, { host: "localhost" })).statusCode).toBe(404);
  });

  it("refuses a pass on another site's host, or one that was changed", async () => {
    const link = passPath((await askPass("manager", w.a1)).json<{ url: string }>().url);
    const elsewhere = await get(link, { host: "[::1]" });
    expect(elsewhere.statusCode).toBe(403);
    expect(elsewhere.headers["set-cookie"]).toBeUndefined();
    const changed = link.replace(/pass=(.)/, (_m, c: string) => `pass=${c === "A" ? "B" : "A"}`);
    expect((await get(changed)).statusCode).toBe(403);
    expect((await get("/site/editor")).statusCode).toBe(403);
    // A path off the host is never followed: home instead.
    const fresh = passPath((await askPass("manager", w.a1)).json<{ url: string }>().url);
    const offHost = await get(fresh.replace(/&to=.*$/, "&to=%2F%2Fevil.example"));
    expect(offHost.statusCode).toBe(303);
    expect(offHost.headers.location).toBe("/");
  });

  it("shows the bar with the cookie: Edit page on the site's own pages", async () => {
    const link = passPath((await askPass("manager", w.a1)).json<{ url: string }>().url);
    const cookie = cookieFrom((await get(link)).headers["set-cookie"]);
    const about = await get("/about", { cookie });
    expect(about.statusCode).toBe(200);
    expect(about.headers["cache-control"]).toBe("no-store");
    expect(about.body).toContain('class="editor-bar"');
    expect(about.body).toContain(`href="${ADMIN}/sites/${w.a1}/design/pages?page=${ABOUT}"`);
    expect(about.body).toContain(`href="${ADMIN}/sites/${w.a1}/design"`);
    expect(about.body).not.toContain(EDITOR_BAR_MARKER);
    // The bar comes after the skip link and before the banner.
    expect(about.body.indexOf("editor-bar")).toBeGreaterThan(about.body.indexOf('class="skip"'));
    expect(about.body.indexOf("editor-bar")).toBeLessThan(about.body.indexOf("site-header"));
    // Other pages: the bar, without Edit page.
    const missing = await get("/no-such-page", { cookie });
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toContain('class="editor-bar"');
    expect(missing.body).not.toContain("Edit page");
    // A record's page needs its template's Dublin Core mapping (T-080b).
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        "t-object",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    const record = (await makeObject(w, w.a, w.a1, "An invented public lantern")).id;
    await publishAs(w, w.a, record);
    const item = await get(`/records/${record}`, { cookie });
    expect(item.statusCode).toBe(200);
    expect(item.body).toContain('class="editor-bar"');
    expect(item.body).not.toContain("Edit page");
    // JSON replies are never touched.
    expect(
      (await get(`/records/${record}`, { cookie, accept: "application/json" })).body,
    ).not.toContain("editor-bar");
  });

  it("shows nothing without the cookie, with a forged one, or on another site's host", async () => {
    const link = passPath((await askPass("manager", w.a1)).json<{ url: string }>().url);
    const cookie = cookieFrom((await get(link)).headers["set-cookie"]);
    const plain = await get("/about");
    expect(plain.body).not.toContain("editor-bar");
    expect(plain.body).not.toContain(EDITOR_BAR_MARKER);
    const forged = `${EDITOR}=${"A".repeat(74)}`;
    expect((await get("/about", { cookie: forged })).body).not.toContain("editor-bar");
    // The pages without the bar are the same as for anyone.
    expect((await get("/about", { cookie: forged })).body).toBe(plain.body);
    const other = await get("/no-such-page", { host: "[::1]", cookie });
    expect(other.body).not.toContain("editor-bar");
    // Two copies of the cookie: refused, as for every Oculus cookie.
    expect((await get("/about", { cookie: `${cookie}; ${cookie}` })).statusCode).toBe(400);
  });

  it("hides the bar on request", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/site/editor/leave",
      headers: {
        host: "127.0.0.1",
        origin: PUBLIC,
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: "",
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe("/");
    expect(String(res.headers["set-cookie"])).toBe(
      `${EDITOR}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
    // From another origin: refused.
    const cross = await app.inject({
      method: "POST",
      url: "/site/editor/leave",
      headers: {
        host: "127.0.0.1",
        origin: "https://evil.example",
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: "",
    });
    expect(cross.statusCode).toBe(403);
  });
});
