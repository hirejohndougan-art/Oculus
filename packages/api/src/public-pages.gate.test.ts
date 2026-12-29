// The public host's gate (T-080f3, D-152) through the whole admin server,
// against a fresh migrated database with a public reader: a site whose
// public access is `password` or `restricted` answers every path the same
// (the password or restricted page for a page request, one JSON 403 for
// data), records included, until a visitor enters the site's password on
// the unlock form; the stylesheet and the logo stay served; the unlock is a
// form post on the site's own host that sets a host-only cookie and sends
// the visitor back to a path on this host only; a wrong password, a wait
// and another site's or a stale token are refused; an open site is as
// before. Every name and password is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword, newRecordId, newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  insertSiteMedia,
  openDatabase,
  readPublicAccess,
  sql,
  unlockSiteForVisitor,
  writePublicAccess,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { actorOf, makeObject, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const SITE_PASSWORD = "harbor kettle orchard 1909";
const HTML = "text/html,application/xhtml+xml";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let published: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

/** Sets the public site's access (as the service stores it). */
async function setAccess(access: "open" | "password" | "restricted"): Promise<void> {
  const now = await readPublicAccess(w.db, w.a, w.a1);
  const done = await w.db.transaction((tx) =>
    writePublicAccess(tx, w.a, w.a1, access, now?.version ?? 0, w.root),
  );
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
}

async function setPassword(password: string): Promise<void> {
  const hash = await hashPassword(password);
  await w.db.execute(sql`
    INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
    VALUES (${w.a}::uuid, ${w.a1}::uuid, ${hash}, 1, ${w.root}::uuid)
    ON CONFLICT (organization_id, site_id) DO UPDATE
      SET password_hash = EXCLUDED.password_hash, version = public.site_passwords.version + 1,
          set_at = clock_timestamp()`);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t080f3_reader_${newSiteId().slice(0, 8)}`;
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
  // The object template's mapping (D-096), so a published record answers.
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  published = (await makeObject(w, w.a, w.a1, "An invented public lantern")).id;
  await publishAs(w, w.a, published);
  dir = mkdtempSync(join(tmpdir(), "oculus-t080f3-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t080f3-files-"));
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
      // A header is looked for as soon as it is published.
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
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

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", ...headers } });

let addresses = 0;
function unlock(
  password: string,
  back = "/records/x",
  headers: Record<string, string> = {},
): Promise<LightMyRequestResponse> {
  addresses += 1;
  return app.inject({
    method: "POST",
    url: "/site/unlock",
    headers: {
      host: "127.0.0.1",
      origin: PUBLIC,
      accept: HTML,
      "content-type": "application/x-www-form-urlencoded",
      ...headers,
    },
    remoteAddress: `10.80.0.${String(addresses)}`,
    payload: new URLSearchParams({ password, return: back }).toString(),
  });
}

function visitorCookie(reply: LightMyRequestResponse): string | undefined {
  const set = reply.headers["set-cookie"];
  const list = Array.isArray(set) ? set : typeof set === "string" ? [set] : [];
  for (const c of list) {
    const m = new RegExp(`^${OCULUS_COOKIES.visitor}=([^;]+)`).exec(c);
    if (m?.[1] !== undefined) return m[1];
  }
  return undefined;
}

describe("the gate", () => {
  it("lets everything through on an open site", async () => {
    expect((await get(`/records/${published}`)).statusCode).toBe(200);
    expect((await get("/nothing-here", { accept: HTML })).statusCode).toBe(404);
  });

  it("answers every path on a password site the same, records included, but the look", async () => {
    await setPassword(SITE_PASSWORD);
    await setAccess("password");
    const data = await get(`/records/${published}`);
    expect([data.statusCode, data.json()]).toEqual([403, { error: "site_locked" }]);
    for (const path of ["/no-such-path", `/records/${newSiteId()}`, "/oai?verb=Identify"]) {
      const r = await get(path);
      expect([path, r.statusCode, r.body]).toEqual([path, 403, data.body]);
    }
    const page = await get(`/records/${published}`, { accept: HTML });
    expect(page.statusCode).toBe(403);
    expect(page.body).toContain("This site needs a password");
    expect(page.body).not.toContain("lantern");
    // The edit bar's marker is taken out, never sent as it is (S-399).
    expect(page.body).not.toContain("oculus-editor-bar");
    expect(page.headers["content-security-policy"]).toBeDefined();
    const other = await get("/no-such-path", { accept: HTML });
    // The same page but for its hidden return path.
    const strip = (body: string) => body.replace(/name="return" value="[^"]*"/, "");
    expect(strip(other.body)).toBe(strip(page.body));
    // The stylesheet still loads for the page.
    expect((await get("/site.css")).statusCode).toBe(200);
    // So do the scripts and icons the same for every site, with no access read (S-398).
    expect((await get("/site/zoom.js")).statusCode).toBe(200);
    expect((await get("/site/artifact-icons/archive-box.svg")).statusCode).toBe(200);
    // A site's own data stays closed.
    expect((await get("/site/media/x")).statusCode).toBe(403);
    // The admin host is untouched.
    expect(
      (await app.inject({ method: "GET", url: "/", headers: { host: "localhost" } })).statusCode,
    ).toBe(200);
  });

  it("covers the routes built after it: a locked site answers each like any other path", async () => {
    // The site's own pages (found by the not-found handler), their images
    // and media, the fonts, browse and search, the sitemap, the edit bar
    // and the forms came from branches built beside the gate (T-084d3 and
    // T-084d4's notes ask for this check at their merge). None is exempt:
    // only the stylesheet, the logo, the unlock post and the files the same
    // for every site (fonts, scripts, artifact icons: S-398) are served.
    await setPassword(SITE_PASSWORD);
    await setAccess("password");
    const locked = await get(`/records/${published}`);
    expect([locked.statusCode, locked.json()]).toEqual([403, { error: "site_locked" }]);
    const id = newSiteId();
    for (const path of [
      "/about",
      "/news",
      "/events",
      "/browse",
      "/search?q=lantern",
      "/subjects",
      "/robots.txt",
      "/sitemap.txt",
      "/sitemap.xml",
      "/sitemap.xml?part=1",
      `/iiif/${published}/manifest`,
      `/records/${published}/ead`,
      `/records/${published}/files/${id}`,
      `/site/images/${published}/${id}`,
      `/site/media/${id}`,
      "/site/editor",
    ]) {
      const data = await get(path);
      expect([path, data.statusCode, data.body]).toEqual([path, 403, locked.body]);
      const page = await get(path, { accept: HTML });
      expect([path, page.statusCode, page.body.includes("This site needs a password")]).toEqual([
        path,
        403,
        true,
      ]);
    }
    // Addresses refused before the lock is asked (S-1550): an empty part, and
    // `/api` on a public host. A browser got the site's own page for these.
    const inside = await get("/no-such-page", { accept: HTML });
    for (const path of ["/records/", "/iiif/", "/api", "/api/records"]) {
      const page = await get(path, { accept: HTML });
      expect([path, page.statusCode, page.body.includes("This site needs a password")]).toEqual([
        path,
        403,
        true,
      ]);
      expect(page.body.length).toBeLessThan(inside.body.length + 200);
    }
    // And what is posted to it: a form's answers, leaving the edit bar.
    for (const url of [`/site/forms/${id}`, "/site/editor/leave"]) {
      const posted = await app.inject({
        method: "POST",
        url,
        headers: {
          host: "127.0.0.1",
          origin: PUBLIC,
          "content-type": "application/x-www-form-urlencoded",
        },
        payload: "message=hello",
      });
      expect([url, posted.statusCode, posted.body]).toEqual([url, 403, locked.body]);
    }
    await setAccess("open");
  });

  it("unlocks with the right password: a host-only cookie and a 303 back to this host only", async () => {
    await setPassword(SITE_PASSWORD);
    await setAccess("password");
    const wrong = await unlock("copper meadow ferry 1887");
    expect(wrong.statusCode).toBe(403);
    expect(wrong.body).toContain("That password isn&#39;t right");
    expect(visitorCookie(wrong)).toBeUndefined();
    const right = await unlock(SITE_PASSWORD, `/records/${published}`);
    expect(right.statusCode).toBe(303);
    expect(right.headers.location).toBe(`/records/${published}`);
    const token = visitorCookie(right);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const set = String(right.headers["set-cookie"]);
    expect(set).toContain("HttpOnly");
    expect(set).toContain("Secure");
    expect(set).toContain("Path=/");
    expect(set).not.toContain("Domain");
    expect(set).toContain(`Max-Age=${String(7 * 24 * 3600)}`);
    const cookie = `${OCULUS_COOKIES.visitor}=${token ?? ""}`;
    expect((await get(`/records/${published}`, { cookie })).statusCode).toBe(200);
    expect((await get("/no-such-path", { accept: HTML, cookie })).statusCode).toBe(404);
    // A return path that would leave the host goes home.
    const away = await unlock(SITE_PASSWORD, "//evil.example/x");
    expect([
      away.statusCode,
      away.headers.location,
      away.statusCode === 303 ? "" : away.body,
    ]).toEqual([303, "/", ""]);
    // A new password ends the unlock.
    await setPassword("a new invented passphrase 2026");
    expect((await get(`/records/${published}`, { cookie })).statusCode).toBe(403);
  });

  it("refuses a token for another site, a malformed one and a forged one", async () => {
    await setPassword(SITE_PASSWORD);
    await setAccess("password");
    // Site A2 (not a public host here) unlocked: its token doesn't open A1.
    const hash = await hashPassword(SITE_PASSWORD);
    await w.db.execute(sql`
      INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
      VALUES (${w.a}::uuid, ${w.a2}::uuid, ${hash}, 1, ${w.root}::uuid)
      ON CONFLICT DO NOTHING`);
    const now = await readPublicAccess(w.db, w.a, w.a2);
    await w.db.transaction((tx) =>
      writePublicAccess(tx, w.a, w.a2, "password", now?.version ?? 0, w.root),
    );
    const theirs = await unlockSiteForVisitor(w.db, {
      organizationId: w.a,
      siteId: w.a2,
      password: SITE_PASSWORD,
      address: "10.81.0.1",
    });
    if (!theirs.ok) throw new Error(JSON.stringify(theirs));
    for (const value of [theirs.token, "x".repeat(43), "not a token"]) {
      const r = await get(`/records/${published}`, {
        cookie: `${OCULUS_COOKIES.visitor}=${value}`,
      });
      expect([value, r.statusCode]).toEqual([value, 403]);
    }
  });

  it("sends a visitor back to the whole address asked for, its query too (S-1595)", async () => {
    await setPassword(SITE_PASSWORD);
    await setAccess("password");
    for (const url of [
      "/search?q=lantern&type=Photograph",
      "/site/language?lang=en&return=%2Fbrowse",
    ]) {
      const { body } = await get(url, { accept: HTML });
      const back = /name="return" value="([^"]*)"/.exec(body)?.[1]?.replaceAll("&amp;", "&");
      expect(back).toBe(url);
      const done = await unlock(SITE_PASSWORD, back);
      expect([done.statusCode, done.headers.location]).toEqual([303, url]);
    }
  });

  it("shows someone kept out none of the site's pictures, which it wouldn't send (S-1595)", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const media = newRecordId();
    await insertSiteMedia(w.db, {
      organizationId: w.a,
      siteId: w.a1,
      id: media,
      sha256: "a".repeat(64),
      size: 100,
      mediaType: "image/png",
      width: 300,
      height: 300,
      description: "An invented quay",
      setBy: actorOf(w.root),
    });
    const picture = { kind: "image", mediaId: media, description: "An invented band" };
    ok(
      await w.service.saveSiteHeaderFooterDraft(
        as,
        w.a1,
        { header: { blocks: [], picture }, footer: { blocks: [] } },
        {
          expectedVersion:
            ok(await w.service.readSiteDesignDraft(as, w.a1)).headerFooter?.version ?? 0,
        },
      ),
    );
    ok(await w.service.publishSiteDesign(as, w.a1, { only: ["header_footer"] }));
    ok(
      await w.service.saveSiteSearch(
        as,
        w.a1,
        { indexing: "allow", description: "", favicon: media },
        { expectedVersion: 0 },
      ),
    );
    await setPassword(SITE_PASSWORD);
    for (const access of ["password", "restricted"] as const) {
      await setAccess(access);
      const { statusCode, body } = await get("/anything", { accept: HTML });
      expect([access, statusCode]).toEqual([access, 403]);
      expect(body).not.toContain("/site/media/");
      expect(body).not.toContain("An invented band");
      expect(body).toContain('href="/favicon.ico"');
    }
    // Everyone else has them.
    await setAccess("open");
    const { body } = await get("/browse", { accept: HTML });
    expect(body).toContain(`src="/site/media/${media}?v=1"`);
    expect(body).toMatch(new RegExp(`rel="icon" href="/site/media/${media}`));
  });

  it("closes a restricted site to everyone, the unlock form included", async () => {
    await setPassword(SITE_PASSWORD);
    await setAccess("password");
    const right = await unlock(SITE_PASSWORD);
    const cookie = `${OCULUS_COOKIES.visitor}=${visitorCookie(right) ?? ""}`;
    await setAccess("restricted");
    const data = await get(`/records/${published}`, { cookie });
    expect([data.statusCode, data.json()]).toEqual([403, { error: "site_restricted" }]);
    const page = await get("/anything", { accept: HTML });
    expect([page.statusCode, page.body.includes("This site is restricted")]).toEqual([403, true]);
    expect(page.body).not.toContain("oculus-editor-bar");
    const tried = await unlock(SITE_PASSWORD);
    expect(tried.statusCode).toBe(403);
    expect(tried.body).toContain("This site is restricted");
    expect(visitorCookie(tried)).toBeUndefined();
  });

  it("counts a locked site's answers against the public limit, and past it reads nothing (S-412)", async () => {
    await setAccess("restricted");
    const once = async () =>
      (
        await app.inject({
          method: "GET",
          url: `/records/${published}`,
          headers: { host: "127.0.0.1" },
          remoteAddress: "10.81.0.9",
        })
      ).statusCode;
    const answers: number[] = [];
    for (let n = 0; n < 301; n++) answers.push(await once());
    // The default public limit (300 a minute): the gate's own answers count.
    expect(answers.slice(0, 300).every((s) => s === 403)).toBe(true);
    expect(answers[300]).toBe(429);
    const past = await app.inject({
      method: "GET",
      url: "/anything",
      headers: { host: "127.0.0.1", accept: HTML },
      remoteAddress: "10.81.0.9",
    });
    expect([past.statusCode, past.json()]).toEqual([429, { error: "rate_limited" }]);
    // Another address is answered as before.
    const other = await app.inject({
      method: "GET",
      url: `/records/${published}`,
      headers: { host: "127.0.0.1" },
      remoteAddress: "10.81.0.10",
    });
    expect(other.statusCode).toBe(403);
  });

  it("answers a password site with no password set as restricted", async () => {
    await w.db.execute(sql`
      UPDATE public.site_passwords SET password_hash = NULL, version = version + 1,
        set_at = clock_timestamp()
      WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid AND password_hash IS NOT NULL`);
    await setAccess("password");
    const r = await get(`/records/${published}`);
    expect([r.statusCode, r.json()]).toEqual([403, { error: "site_restricted" }]);
  });

  it("makes an address wait after five wrong tries", async () => {
    await setPassword(SITE_PASSWORD);
    await setAccess("password");
    const from = { "x-test": "1" };
    const send = (password: string) =>
      app.inject({
        method: "POST",
        url: "/site/unlock",
        headers: {
          host: "127.0.0.1",
          origin: PUBLIC,
          accept: HTML,
          "content-type": "application/x-www-form-urlencoded",
          ...from,
        },
        remoteAddress: "10.82.0.9",
        payload: new URLSearchParams({ password, return: "/" }).toString(),
      });
    for (let i = 0; i < 5; i++) expect((await send(`wrong ${String(i)}`)).statusCode).toBe(403);
    const waiting = await send(SITE_PASSWORD);
    expect(waiting.statusCode).toBe(403);
    expect(waiting.body).toContain("Too many tries");
    expect(visitorCookie(waiting)).toBeUndefined();
  });

  it("refuses an unlock posted from another origin", async () => {
    await setPassword(SITE_PASSWORD);
    await setAccess("password");
    const r = await unlock(SITE_PASSWORD, "/", { origin: "https://evil.example" });
    expect(r.statusCode).toBe(403);
    expect(visitorCookie(r)).toBeUndefined();
  });
});
