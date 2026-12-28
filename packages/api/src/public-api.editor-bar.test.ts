// The edit bar on the public sites (T-087a, D-166) through the real admin
// server: a site's manager, or someone who edits its records (S-907b), asks
// the admin for a pass (anyone else gets the unknown path's 404, a change without CSRF is refused), the public host
// takes it once and sets the bar's cookie, pages then show the bar (Edit
// page on the site's own pages, Edit item on a record's, S-907a), another site's host never does, a
// forged or missing cookie shows nothing, and "Hide this bar" clears it.
// Every name and record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STARTER_THEMES, csrfTokenFor, newSiteId, type RecordId } from "@oculus/core";
import {
  grantPublicReaderRole,
  insertTemplateVersion,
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
  INC,
  OBJECT_FIELDS,
  actorOf,
  fullSession,
  makeAs,
  makeObject,
  makeWorld,
  objectDraft,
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
    ["reader", w.reader],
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
  // A record's page needs its template's Dublin Core mapping (T-080b).
  for (const template of ["t-object", "t-asset", "t-unit"]) {
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        template,
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
  }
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

  it("answers the unknown path's 404 to anyone who can't change the site's design or records", async () => {
    for (const [who, site] of [
      ["reader", w.a1],
      ["cataloger", w.a2],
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
    // In the page builder once the server has moved the site's pages to its format, a moment after it starts.
    expect(about.body).toMatch(
      new RegExp(`href="${ADMIN}/sites/${w.a1}/design/pages/${ABOUT}(?:/builder)?"`),
    );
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
    const record = (await makeObject(w, w.a, w.a1, "An invented public lantern")).id;
    await publishAs(w, w.a, record);
    const item = await get(`/records/${record}`, { cookie });
    expect(item.statusCode).toBe(200);
    expect(item.body).toContain('class="editor-bar"');
    expect(item.body).not.toContain("Edit page");
    expect(item.body).toContain("Edit item");
    expect(item.body).toContain(`href="${ADMIN}/sites/${w.a1}/records/${record}"`);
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

  it("draws the site in a theme being tried on, for that browser alone (S-2830)", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const night = STARTER_THEMES.find((t) => t.key === "night-archive") ?? STARTER_THEMES[0];
    ok(await w.service.installTheme(as, night, { expectedRevision: 0 }));
    const key = night?.key ?? "";
    // Only for who may change the design, and only a theme there is.
    expect((await askPass("cataloger", w.a1, { theme: key })).statusCode).toBe(404);
    expect((await askPass("manager", w.a1, { theme: "no-such-theme" })).statusCode).toBe(404);
    expect((await askPass("manager", w.a1, { theme: 3 })).statusCode).toBe(404);
    const plain = await get("/about");
    const css = (body: string) => /href="(\/site\.css\?v=[0-9a-f]+)"/.exec(body)?.[1] ?? "";
    const { url } = (await askPass("manager", w.a1, { theme: key })).json<{ url: string }>();
    const taken = await get(passPath(url));
    expect(taken.statusCode).toBe(303);
    const set = taken.headers["set-cookie"];
    // As a browser keeps them: each name once.
    const cookies = [
      ...new Set((Array.isArray(set) ? set : [String(set)]).map((c) => c.split(";")[0] ?? "")),
    ];
    const look = cookies.find((c) => c.startsWith(`${OCULUS_COOKIES.look}=`)) ?? "";
    expect(look).not.toBe("");
    const cookie = cookies.join("; ");
    const tried = await get("/about", { cookie });
    expect(tried.body).toContain(`This is ${night?.name ?? ""}. Only you see it.`);
    expect(tried.body).toContain('action="/site/editor/look/leave"');
    expect(css(tried.body)).not.toBe(css(plain.body));
    const back = night?.colors.page ?? "";
    expect((await get(css(tried.body), { cookie })).body).toContain(back);
    expect((await get("/site.css")).body).not.toContain(back);
    // Everyone else sees the site as it was, and so does another site.
    const after = await get("/about");
    expect(css(after.body)).toBe(css(plain.body));
    expect((await get("/no-such-page", { host: "[::1]", cookie })).body).not.toContain("Only you");
    // A made-up one does nothing.
    const forged = `${OCULUS_COOKIES.look}=${"A".repeat(120)}`;
    expect((await get("/about", { cookie: forged })).body).toBe(after.body);
    // "Stop trying it" keeps the bar; opening the site from the admin again ends it too.
    const stopped = await app.inject({
      method: "POST",
      url: "/site/editor/look/leave",
      headers: {
        host: "127.0.0.1",
        origin: PUBLIC,
        cookie,
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: "",
    });
    expect(stopped.statusCode).toBe(303);
    expect(String(stopped.headers["set-cookie"])).toContain(`${OCULUS_COOKIES.look}=;`);
    const again = passPath((await askPass("manager", w.a1)).json<{ url: string }>().url);
    expect(String((await get(again, { cookie })).headers["set-cookie"])).toContain(
      `${OCULUS_COOKIES.look}=;`,
    );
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

/** The bar's cookie for `who` on the first site. */
async function barOf(who: string): Promise<string> {
  const link = passPath((await askPass(who, w.a1)).json<{ url: string }>().url);
  return cookieFrom((await get(link)).headers["set-cookie"]);
}

/** The page's own edit bar, or "" when it has none. */
function barIn(body: string): string {
  const at = body.indexOf('<div\n    class="editor-bar"');
  return at < 0 ? "" : body.slice(at, body.indexOf("</form>", at)).replace(/\s+/g, " ");
}

const recordLink = (id: string) => `href="${ADMIN}/sites/${w.a1}/records/${id}"`;

describe("Edit item on the public host (S-907)", () => {
  it("gives someone who edits records the bar, with no Design link", async () => {
    const id = (await makeObject(w, w.a, w.a1, "An invented public kettle")).id;
    await publishAs(w, w.a, id);
    const cookie = await barOf("cataloger");
    const item = barIn((await get(`/records/${id}`, { cookie })).body);
    expect(item).toContain("Edit item");
    expect(item).toContain(recordLink(id));
    expect(item).not.toContain("/design");
    const about = barIn((await get("/about", { cookie })).body);
    expect(about).toContain("Hide this bar");
    expect(about).not.toContain("Edit page");
    expect(about).not.toContain("/design");
    // The book view is the same record's page.
    expect(barIn((await get(`/records/${id}?book=1`, { cookie })).body)).toContain(recordLink(id));
  });

  it("leaves a visitor's record page as it is, byte for byte", async () => {
    const id = (await makeObject(w, w.a, w.a1, "An invented public jug")).id;
    await publishAs(w, w.a, id);
    const cookie = await barOf("manager");
    const seen = (await get(`/records/${id}`)).body;
    expect(seen).not.toContain("editor-bar");
    expect(seen).not.toContain(ADMIN);
    const withBar = (await get(`/records/${id}`, { cookie })).body;
    const from = withBar.indexOf('<div\n    class="editor-bar"');
    const to = withBar.indexOf("</div>", from) + "</div>".length;
    expect(withBar.slice(0, from) + withBar.slice(to)).toBe(seen);
    // Another site's cookie, and one for this site sent there, change nothing.
    expect((await get(`/records/${id}`, { cookie: `${EDITOR}=${"B".repeat(75)}` })).body).toBe(
      seen,
    );
    expect((await get("/", { cookie, host: "[::1]" })).body).toBe(
      (await get("/", { host: "[::1]" })).body,
    );
  });

  it("opens the scan from a scan's page, its item beside it, and the collection from its page", async () => {
    const rights = { rights: { uri: INC } };
    const item = (await makeObject(w, w.a, w.a1, "An invented public map")).id;
    const scan = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      title: "An invented scan of a map",
      templateKey: "t-asset",
      mediaType: "image/tiff",
      represents: item,
      fields: rights,
    });
    const fonds = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      title: "An invented fonds",
      templateKey: "t-unit",
      level: "fonds",
      fields: rights,
    });
    await publishAs(w, w.a, item);
    await publishAs(w, w.a, scan);
    await publishAs(w, w.a, fonds);
    const cookie = await barOf("cataloger");
    const onScan = barIn((await get(`/records/${scan}`, { cookie })).body);
    expect(onScan).toContain("Edit scan");
    expect(onScan).toContain(recordLink(scan));
    expect(onScan).toContain("Edit its item");
    expect(onScan).toContain(recordLink(item));
    const onFonds = barIn((await get(`/records/${fonds}`, { cookie })).body);
    expect(onFonds).toContain("Edit collection");
    expect(onFonds).toContain(recordLink(fonds));
  });

  it("says nothing of a record that isn't public", async () => {
    const id = (await makeObject(w, w.a, w.a1, "An invented secret kettle")).id;
    const cookie = await barOf("manager");
    const page = await get(`/records/${id}`, { cookie });
    expect(page.statusCode).toBe(404);
    expect(barIn(page.body)).toContain("Hide this bar");
    expect(page.body).not.toContain(id);
    expect(page.body).not.toContain("secret kettle");
    expect(page.body).not.toContain("Edit item");
  });

  it("takes a pass in the path too, on to the home page (the desktop)", async () => {
    const pass = new URL((await askPass("cataloger", w.a1)).json<{ url: string }>().url)
      .searchParams;
    const link = `/site/editor/${pass.get("pass") ?? ""}`;
    expect((await get(link, { host: "[::1]" })).statusCode).toBe(403);
    const taken = await get(link);
    expect([taken.statusCode, taken.headers.location]).toEqual([303, "/"]);
    expect(cookieFrom(taken.headers["set-cookie"])).toContain(EDITOR);
    expect((await get(link)).statusCode).toBe(403);
    expect((await get("/site/editor/not-a-pass")).statusCode).toBe(403);
  });
});

describe("a record's public page, asked by the admin (S-907c)", () => {
  async function ask(who: string, id: string) {
    const res = await app.inject({
      method: "GET",
      url: `/api/records/${id}/public-page`,
      headers: {
        host: "localhost",
        accept: "application/json",
        ...(who === "" ? {} : { cookie: `${OCULUS_COOKIES.session}=${tokens[who] ?? ""}` }),
      },
    });
    return [res.statusCode, res.json<Record<string, unknown>>()] as const;
  }
  const root = () => ({ organizationId: w.a, actor: actorOf(w.root) });

  it("follows the record: draft, in review, published, withdrawn", async () => {
    const id = (await makeObject(w, w.a, w.a1, "An invented lamp")).id as RecordId;
    const url = `${PUBLIC}/records/${id}`;
    expect(await ask("cataloger", id)).toEqual([200, { reason: "draft" }]);
    ok(await w.service.submitForReview(root(), id, { expectedVersion: 1 }));
    expect(await ask("cataloger", id)).toEqual([200, { reason: "ready_for_review" }]);
    const waiting = ok(await w.service.readRecord(root(), id));
    ok(await w.service.publish(root(), id, { expectedVersion: waiting.version }));
    expect(await ask("cataloger", id)).toEqual([200, { url }]);
    // The address it gives is there for a visitor.
    expect((await get(new URL(url).pathname)).statusCode).toBe(200);
    const live = ok(await w.service.readRecord(root(), id));
    ok(await w.service.withdraw(root(), id, { expectedVersion: live.version }));
    expect(await ask("cataloger", id)).toEqual([200, { reason: "withdrawn" }]);
    expect((await get(new URL(url).pathname)).statusCode).toBe(404);
  });

  it("tells editors, not readers, that a change waits for approval", async () => {
    const made = await makeObject(w, w.a, w.a1, "An invented clock");
    const id = made.id as RecordId;
    await publishAs(w, w.a, id);
    ok(await w.service.changeApprovalStep(root(), true));
    try {
      const read = ok(await w.service.readRecord(root(), id));
      ok(
        await w.service.proposeRecordChange(
          { ...root(), actor: actorOf(w.cataloger), siteId: w.a1 },
          id,
          { ...read.record, title: "An invented tall clock" },
          { expectedVersion: read.version },
        ),
      );
      const url = `${PUBLIC}/records/${id}`;
      expect(await ask("cataloger", id)).toEqual([200, { url, pendingChange: true }]);
      expect(await ask("reader", id)).toEqual([200, { url }]);
    } finally {
      ok(await w.service.changeApprovalStep(root(), false));
    }
  });

  it("says why a published record has no public page, as a visitor finds it", async () => {
    // Its template has no Dublin Core mapping (D-096).
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-unmapped",
        organizationId: w.a,
        label: "Unmapped",
        appliesTo: ["object"],
        fields: OBJECT_FIELDS,
      }),
    );
    const unmapped = await makeAs(w, w.a, w.a1, {
      ...objectDraft("An invented unmapped box"),
      templateKey: "t-unmapped",
    });
    await publishAs(w, w.a, unmapped);
    expect(await ask("cataloger", unmapped)).toEqual([200, { reason: "no_mapping" }]);
    expect((await get(`/records/${unmapped}`)).statusCode).toBe(404);
    // Kept to a group by its protocol (T-172): published, but not for anyone.
    const kept = (await makeObject(w, w.a, w.a1, "An invented kept basket")).id as RecordId;
    await publishAs(w, w.a, kept);
    expect((await ask("cataloger", kept))[1]).toEqual({ url: `${PUBLIC}/records/${kept}` });
    const group = ok(
      await w.service.saveVisitorGroup(root(), w.a1, null, { name: "Clan", kind: "community" }),
    )[0];
    const protocol = ok(
      await w.service.saveCulturalProtocol(root(), w.a1, null, {
        name: "Clan only",
        access: "strict",
        groupIds: [group?.id ?? ""],
      }),
    )[0];
    ok(await w.service.setRecordProtocol(root(), kept, { protocolId: protocol?.id ?? null }));
    expect(await ask("cataloger", kept)).toEqual([200, { reason: "not_shown" }]);
    const cookie = await barOf("manager");
    const page = await get(`/records/${kept}`, { cookie });
    expect(page.statusCode).toBe(404);
    expect(page.body).not.toContain("kept basket");
    expect(page.body).not.toContain("Edit item");
    // A record on a site with no public address.
    const nowhere = await makeAs(w, w.b, w.b1, objectDraft("An invented library lamp"));
    await publishAs(w, w.b, nowhere);
    expect(await ask("stranger", nowhere)).toEqual([200, { reason: "no_public_address" }]);
  });

  it("is for those who may view the record", async () => {
    const id = (await makeObject(w, w.a, w.a1, "An invented bell")).id;
    expect((await ask("stranger", id))[0]).toBe(404);
    expect((await ask("", id))[0]).toBe(401);
    expect((await ask("cataloger", "not-a-record"))[0]).toBe(404);
  });
});
