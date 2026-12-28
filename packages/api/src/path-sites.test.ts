// Public sites at a path on the admin's host (D-230): the settings, where a
// request goes, how answers are rewritten, and a real site's pages served
// through `/archives/` with every root-relative link kept under it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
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
import { checkSiteAddress } from "./mail-messages.js";
import {
  pathSitesFromEnv,
  prefixCss,
  prefixHtml,
  isRootRobots,
  replaceStandIns,
  rewriteAnswer,
  rootRobotsTxt,
  routePathSite,
  withPathSites,
  type PathSites,
} from "./path-sites.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER } from "./staff-api.js";
import { answerWithServer } from "./cgi.js";
import {
  PATH_SITE_HEADER,
  STATIC_MARK_HEADER,
  assetVersion,
  pathSiteMark,
} from "./static-cache.js";

const ADMIN = "https://oculus.example.org";
const SITE = "0b8c1a52-4c1e-4f6a-9d4e-1f2a3b4c5d6e";
const OTHER = "5f0e7d6c-1b2a-4c3d-8e9f-0a1b2c3d4e5f";

function paths(spec = `archives=${SITE},cemetery-walk=${OTHER}`): PathSites {
  const found = pathSitesFromEnv({ OCULUS_PATH_SITES: spec, OCULUS_ADMIN_ORIGIN: ADMIN });
  if (found === undefined) throw new Error("no path sites");
  return found;
}

describe("OCULUS_PATH_SITES (D-230)", () => {
  it("reads names and sites, each with a stand-in origin and the address visitors use", () => {
    expect(pathSitesFromEnv({})).toBeUndefined();
    const p = paths();
    expect(p.adminOrigin).toBe(ADMIN);
    expect(p.sites).toEqual([
      {
        name: "archives",
        siteId: SITE,
        standIn: "https://archives.path-site.invalid",
        base: `${ADMIN}/archives`,
      },
      {
        name: "cemetery-walk",
        siteId: OTHER,
        standIn: "https://cemetery-walk.path-site.invalid",
        base: `${ADMIN}/cemetery-walk`,
      },
    ]);
  });

  it("refuses bad names, reserved names, repeats, bad site IDs and a missing or plain-http admin origin", () => {
    const bad =
      (spec: string, ...admin: [string | undefined] | []) =>
      () =>
        pathSitesFromEnv({
          OCULUS_PATH_SITES: spec,
          OCULUS_ADMIN_ORIGIN: admin.length === 0 ? ADMIN : admin[0],
        });
    expect(bad(`Archives=${SITE}`)).toThrow(/lower case/);
    expect(bad(`arch_ives=${SITE}`)).toThrow(/lower case/);
    expect(bad(`-archives=${SITE}`)).toThrow(/lower case/);
    expect(bad(`archives=not-a-uuid`)).toThrow(/UUID/);
    expect(bad(`${"a".repeat(41)}=${SITE}`)).toThrow(/at most 40/);
    for (const reserved of [
      "api",
      "sign-in",
      "sites",
      "settings",
      "assets",
      "fonts",
      "records",
      "health",
    ]) {
      expect(bad(`${reserved}=${SITE}`)).toThrow(/used by Oculus itself/);
    }
    expect(bad(`archives=${SITE},archives=${OTHER}`)).toThrow(/listed twice/);
    expect(bad(`archives=${SITE}`, undefined)).toThrow(/OCULUS_ADMIN_ORIGIN/);
    expect(bad(`archives=${SITE}`, "http://oculus.example.org")).toThrow(/OCULUS_ADMIN_ORIGIN/);
    expect(bad(`archives=${SITE}`, `${ADMIN}/`)).toThrow(/OCULUS_ADMIN_ORIGIN/);
  });

  it("adds the stand-ins to the server's origins and public sites, after any already there", () => {
    const env = withPathSites(
      { OCULUS_ORIGINS: ADMIN, OCULUS_PUBLIC_SITES: `https://other.example.org=${OTHER}` },
      paths(`archives=${SITE}`),
    );
    expect(env.OCULUS_ORIGINS).toBe(`${ADMIN},https://archives.path-site.invalid`);
    expect(env.OCULUS_PUBLIC_SITES).toBe(
      `https://other.example.org=${OTHER},https://archives.path-site.invalid=${SITE}`,
    );
  });
});

describe("where a request goes", () => {
  const p = paths();

  it("sends a bare name on to its slash, keeping the query", () => {
    expect(routePathSite(p, "/archives", {})).toEqual({ kind: "redirect", location: "/archives/" });
    expect(routePathSite(p, "/archives?q=1", {})).toEqual({
      kind: "redirect",
      location: "/archives/?q=1",
    });
  });

  it("hands a site's path to its stand-in host, the name taken off, Origin and Referer moved onto it", () => {
    const route = routePathSite(p, "/archives/records/1?x=2", {
      Host: "oculus.example.org",
      Origin: ADMIN,
      Referer: `${ADMIN}/archives/search?q=a`,
      Cookie: "a=b",
    });
    expect(route).toEqual({
      kind: "site",
      site: p.sites[0],
      url: "/records/1?x=2",
      headers: {
        host: "archives.path-site.invalid",
        origin: "https://archives.path-site.invalid",
        referer: "https://archives.path-site.invalid/search?q=a",
        cookie: "a=b",
      },
    });
    expect(routePathSite(p, "/archives/", {})).toMatchObject({ kind: "site", url: "/" });
  });

  it("gives a site only its own site cookies, by their plain names (S-413, D-423)", () => {
    const cookie = [
      "__Host-oculus_session=staff",
      "__Host-oculus_visitor=planted",
      "__Host-oculus_visitor-archives=mine",
      "__Host-oculus_visitor-cemetery-walk=theirs",
      "__Host-oculus_editor-cemetery-walk=bar",
      "__Host-oculus_editor-archives=mybar",
      "__Host-oculus_language-archives=es",
      "__Host-oculus_language-cemetery-walk=fr",
      "__Host-oculus_language=planted",
      "other=1",
    ].join("; ");
    const archives = routePathSite(p, "/archives/", { cookie });
    expect(archives).toMatchObject({
      kind: "site",
      headers: {
        cookie:
          "__Host-oculus_session=staff; __Host-oculus_visitor=mine; __Host-oculus_editor=mybar; __Host-oculus_language=es; other=1",
      },
    });
    const cemetery = routePathSite(p, "/cemetery-walk/", { cookie });
    expect(cemetery).toMatchObject({
      kind: "site",
      headers: {
        cookie:
          "__Host-oculus_session=staff; __Host-oculus_visitor=theirs; __Host-oculus_editor=bar; __Host-oculus_language=fr; other=1",
      },
    });
    // Only other sites' cookies: none left, and no Cookie header at all.
    const none = routePathSite(p, "/archives/", { cookie: "__Host-oculus_popups-cemetery-walk=x" });
    expect(none.kind === "site" && "cookie" in none.headers).toBe(false);
    // The admin's own requests are left alone.
    expect(routePathSite(p, "/api/me", { cookie })).toEqual({ kind: "other" });
  });

  it("keeps a visitor's sign-in to the one site too (T-172c, D-658)", () => {
    const cookie = [
      "__Host-oculus_visitor_session=planted",
      "__Host-oculus_visitor_session-archives=mine",
      "__Host-oculus_visitor_session-cemetery-walk=theirs",
      "__Host-oculus_visitor_code-cemetery-walk=code",
    ].join("; ");
    expect(routePathSite(p, "/archives/site/account", { cookie })).toMatchObject({
      headers: { cookie: "__Host-oculus_visitor_session=mine" },
    });
    const [archives] = p.sites;
    const set = "=tok; Max-Age=600; Path=/; Secure; HttpOnly; SameSite=Lax";
    const answer = rewriteAnswer(p, archives, {
      status: 303,
      headers: {
        location: "/site/account",
        "set-cookie": [`__Host-oculus_visitor_session${set}`, `__Host-oculus_visitor_code${set}`],
      },
      body: Buffer.alloc(0),
    });
    expect(answer.headers["set-cookie"]).toEqual([
      `__Host-oculus_visitor_session-archives${set}`,
      `__Host-oculus_visitor_code-archives${set}`,
    ]);
    expect(answer.headers.location).toBe("/archives/site/account");
  });

  it("names a site's cookies by the site in its answers, both setting and clearing (S-413)", () => {
    const [archives] = p.sites;
    const answer = rewriteAnswer(p, archives, {
      status: 303,
      headers: {
        "set-cookie": [
          "__Host-oculus_visitor=tok; Max-Age=3600; Path=/; Secure; HttpOnly; SameSite=Lax",
          "__Host-oculus_editor=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax",
          "__Host-oculus_session=s; Path=/; Secure; HttpOnly; SameSite=Lax",
        ],
      },
      body: Buffer.alloc(0),
    });
    expect(answer.headers["set-cookie"]).toEqual([
      "__Host-oculus_visitor-archives=tok; Max-Age=3600; Path=/; Secure; HttpOnly; SameSite=Lax",
      "__Host-oculus_editor-archives=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax",
      "__Host-oculus_session=s; Path=/; Secure; HttpOnly; SameSite=Lax",
    ]);
    const one = rewriteAnswer(p, archives, {
      status: 200,
      headers: { "set-cookie": "__Host-oculus_search_view=research; Path=/" },
      body: Buffer.alloc(0),
    });
    expect(one.headers["set-cookie"]).toBe("__Host-oculus_search_view-archives=research; Path=/");
    // The admin's answers keep their names.
    const admin = rewriteAnswer(p, undefined, {
      status: 200,
      headers: { "set-cookie": "__Host-oculus_visitor=x; Path=/" },
      body: Buffer.alloc(0),
    });
    expect(admin.headers["set-cookie"]).toBe("__Host-oculus_visitor=x; Path=/");
  });

  it("leaves an Origin from anywhere else alone, so the server's own check refuses it", () => {
    const route = routePathSite(p, "/archives/site/unlock", { origin: "https://evil.example" });
    expect(route).toMatchObject({ kind: "site", headers: { origin: "https://evil.example" } });
  });

  it("passes everything else to the admin unchanged", () => {
    for (const url of ["/", "/sign-in", "/api/me", "/archivesx/", "/sites/x", "/assets/a.js"]) {
      expect(routePathSite(p, url, {})).toEqual({ kind: "other" });
    }
  });
});

describe("how answers are rewritten", () => {
  const p = paths();
  const [site] = p.sites;
  if (site === undefined) throw new Error("no site");

  it("puts root-relative links, sources, forms and srcset under the name, once", () => {
    const html = `<a href="/">Home</a><a href="/records/1">R</a><img src='/site/logo' srcset="/i/1 1x, /i/2 2x">
<form action="/search"><a href="//cdn.example/x">cdn</a><a href="https://example.org/x">abs</a>
<a href="/archives/already">same</a><a href="#top">frag</a><a href="?q=1">rel</a>
<div style="background:url(/site/images/a)"></div>`;
    expect(prefixHtml(site, html))
      .toBe(`<a href="/archives/">Home</a><a href="/archives/records/1">R</a><img src='/archives/site/logo' srcset="/archives/i/1 1x, /archives/i/2 2x">
<form action="/archives/search"><a href="//cdn.example/x">cdn</a><a href="https://example.org/x">abs</a>
<a href="/archives/already">same</a><a href="#top">frag</a><a href="?q=1">rel</a>
<div style="background:url(/archives/site/images/a)"></div>`);
  });

  it("puts style urls under the name", () => {
    expect(
      prefixCss(site, `@font-face{src:url("/site/fonts/a.woff2")} a{b:url( '/x')} c{d:url(//e/f)}`),
    ).toBe(
      `@font-face{src:url("/archives/site/fonts/a.woff2")} a{b:url( '/archives/x')} c{d:url(//e/f)}`,
    );
  });

  it("replaces stand-in origins with the visitors' address, in every text body and redirect", () => {
    expect(replaceStandIns(p, `{"url":"https://archives.path-site.invalid/records/1"}`)).toBe(
      `{"url":"${ADMIN}/archives/records/1"}`,
    );
    // Inside another address (S-1555): a share button's link holds the page's, encoded.
    const share = rewriteAnswer(p, site, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: Buffer.from(
        `<a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent("https://archives.path-site.invalid/visit")}">Share</a>`,
      ),
    });
    expect(share.body.toString()).toBe(
      `<a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(`${ADMIN}/archives/visit`)}">Share</a>`,
    );
    const admin = rewriteAnswer(p, undefined, {
      status: 200,
      headers: { "content-type": "application/json", "content-length": "99" },
      body: Buffer.from(`{"publicOrigin":"https://cemetery-walk.path-site.invalid","path":"/x"}`),
    });
    expect(admin.body.toString()).toBe(`{"publicOrigin":"${ADMIN}/cemetery-walk","path":"/x"}`);
    expect(admin.headers["content-length"]).toBeUndefined();
    const moved = rewriteAnswer(p, site, {
      status: 303,
      headers: { location: "/search?q=a" },
      body: Buffer.alloc(0),
    });
    expect(moved.headers.location).toBe("/archives/search?q=a");
    const absolute = rewriteAnswer(p, site, {
      status: 302,
      headers: { Location: "https://archives.path-site.invalid/" },
      body: Buffer.alloc(0),
    });
    expect(absolute.headers.Location).toBe(`${ADMIN}/archives/`);
  });

  it("leaves binary and compressed bodies alone", () => {
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x2f]);
    expect(
      rewriteAnswer(p, site, { status: 200, headers: { "content-type": "image/png" }, body: image })
        .body,
    ).toBe(image);
    const gz = Buffer.from(`href="/x"`);
    expect(
      rewriteAnswer(p, site, {
        status: 200,
        headers: { "content-type": "text/html", "content-encoding": "gzip" },
        body: gz,
      }).body,
    ).toBe(gz);
  });
});

describe("a site's address in an email", () => {
  it("takes an origin, or an origin and plain path segments", () => {
    expect(checkSiteAddress(ADMIN, true)).toBe(ADMIN);
    expect(checkSiteAddress(`${ADMIN}/archives`, true)).toBe(`${ADMIN}/archives`);
    for (const bad of [
      `${ADMIN}/`,
      `${ADMIN}/a?b`,
      `${ADMIN}/A`,
      `${ADMIN}/a/`,
      "http://example.org/a",
      "x",
    ]) {
      expect(() => checkSiteAddress(bad, true)).toThrow();
    }
  });
});

describe("the deep-zoom service address under the name (S-181)", () => {
  it("puts the name in front of data-zoom, as of src", () => {
    const [site] = paths().sites;
    if (site === undefined) throw new Error("site");
    const out = prefixHtml(
      site,
      '<figure class="zoom" data-zoom="/records/r/files/f/iiif" data-original="/records/r/files/f"><img src="/records/r/files/f/iiif/full/1,1/0/default.jpg"></figure>',
    );
    expect(out).toContain('data-zoom="/archives/records/r/files/f/iiif"');
    expect(out).toContain('data-original="/archives/records/r/files/f"');
    expect(out).toContain('src="/archives/records/r/files/f/iiif/full/1,1/0/default.jpg"');
  });
});

describe("the viewer an exhibit's photo opens in, under the name (S-2430)", () => {
  it("is asked for at the site's own address, so the photo opens", async () => {
    const [site] = paths().sites;
    if (site === undefined) throw new Error("site");
    expect(
      prefixHtml(site, '<script src="/site/exhibit.js" data-w-zoom-script="/site/zoom.js?v=1">'),
    ).toBe(
      '<script src="/archives/site/exhibit.js" data-w-zoom-script="/archives/site/zoom.js?v=1">',
    );
    // Any attribute a page keeps one of the site's addresses in has to be one the name is put in front of.
    const source = await readFile(new URL("./public-pages.ts", import.meta.url), "utf8");
    const kept = [...source.matchAll(/(data-[a-z-]+)"?(?:=|: )["'`]+\/(?=[a-z$])/g)].map(
      (m) => m[1],
    );
    expect(kept).toContain("data-w-zoom-script");
    for (const name of kept) {
      expect(prefixHtml(site, `<a ${String(name)}="/x">`), name).toContain('="/archives/x"');
    }
  });
});

describe("the root robots.txt (S-173)", () => {
  it("disallows the admin, allows each site under its name with its rules, and lists its sitemap", () => {
    const p = paths();
    const [archives, walk] = p.sites;
    if (archives === undefined || walk === undefined) throw new Error("sites");
    const text = rootRobotsTxt(p, [
      {
        site: archives,
        text: `User-agent: *\nAllow: /\n\nSitemap: ${archives.standIn}/sitemap.txt\n`,
      },
      {
        site: walk,
        text: "# asks not to index\nUser-agent: *\nDisallow: /records/*/files/\nDisallow: /iiif/\n",
      },
    ]);
    expect(text).toBe(
      [
        "User-agent: *",
        "Disallow: /",
        "Allow: /archives/",
        "Allow: /cemetery-walk/",
        "Disallow: /cemetery-walk/records/*/files/",
        "Disallow: /cemetery-walk/iiif/",
        "",
        "Sitemap: https://oculus.example.org/archives/sitemap.txt",
        "",
      ].join("\n"),
    );
    expect(text).not.toContain(".invalid");
  });

  it("disallows everything when no site answered", () => {
    expect(rootRobotsTxt(paths(), [])).toBe("User-agent: *\nDisallow: /\n");
  });

  it("is only the root's /robots.txt", () => {
    expect(isRootRobots("/robots.txt")).toBe(true);
    expect(isRootRobots("/robots.txt?x=1")).toBe(true);
    expect(isRootRobots("/archives/robots.txt")).toBe(false);
    expect(isRootRobots("/robots.txt/")).toBe(false);
  });
});

describe("a real site through /archives/ (D-230)", () => {
  let w: World;
  let reader: Database;
  let readerRole: string;
  let app: FastifyInstance;
  let dir: string;
  let filesDir: string;
  let p: PathSites;

  async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
    await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                            set_config('oculus_test.statement', ${statement}, true)`);
    await q.execute(sql`DO $$ BEGIN
      EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
    END $$`);
  }

  beforeAll(async () => {
    w = await makeWorld();
    readerRole = `oculus_d230_reader_${newSiteId().slice(0, 8)}`;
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
    dir = mkdtempSync(join(tmpdir(), "oculus-d230-"));
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
    mkdirSync(join(dir, "assets"));
    filesDir = mkdtempSync(join(tmpdir(), "oculus-d230-files-"));
    p = paths(`archives=${w.a1}`);
    app = await buildAdminServer({
      db: w.db,
      publicDb: reader,
      env: withPathSites(
        {
          NODE_ENV: "development",
          OCULUS_ORIGINS: ADMIN,
          OCULUS_ADMIN_ORIGIN: ADMIN,
          OCULUS_TRUSTED_PROXY: "loopback",
          OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
          OCULUS_FILES_DIR: filesDir,
        },
        p,
      ),
      adminFiles: loadAdminFiles(dir),
      log: () => undefined,
      publicAddress: (origin) => replaceStandIns(p, origin),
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

  /** What cgi.ts does for one request. */
  async function get(url: string) {
    const route = routePathSite(p, url, { host: "oculus.example.org", accept: "text/html" });
    if (route.kind === "redirect")
      return { status: 308, headers: { location: route.location }, body: "" };
    const reply = await app.inject({
      method: "GET",
      url: route.kind === "site" ? route.url : url,
      headers: {
        ...(route.kind === "site"
          ? route.headers
          : { host: "oculus.example.org", accept: "text/html" }),
        "x-forwarded-proto": "https",
      },
      remoteAddress: "127.0.0.1",
    });
    const headers: Record<string, string | string[]> = {};
    for (const [name, value] of Object.entries(reply.headers)) {
      if (value !== undefined)
        headers[name] = Array.isArray(value) ? value.map(String) : String(value);
    }
    const answer = rewriteAnswer(p, route.kind === "site" ? route.site : undefined, {
      status: reply.statusCode,
      headers,
      body: reply.rawPayload,
    });
    return { status: answer.status, headers: answer.headers, body: answer.body.toString("utf8") };
  }

  it("takes the admin's pass and draws the edit bar under the name, each request its own process (S-907)", async () => {
    // One-request mode: every request is answered by a server of its own.
    const fresh = () =>
      buildAdminServer({
        db: w.db,
        publicDb: reader,
        env: withPathSites(
          {
            NODE_ENV: "development",
            OCULUS_ORIGINS: ADMIN,
            OCULUS_ADMIN_ORIGIN: ADMIN,
            OCULUS_TRUSTED_PROXY: "loopback",
            OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
            OCULUS_FILES_DIR: filesDir,
          },
          p,
        ),
        adminFiles: loadAdminFiles(dir),
        log: () => undefined,
        servingMode: "one-request",
        housekeeping: false,
        publicAddress: (origin) => replaceStandIns(p, origin),
      });
    async function once(
      method: "GET" | "POST" | "PUT",
      url: string,
      extra: Record<string, string> = {},
      payload?: string,
    ) {
      const one = await fresh();
      try {
        const headers = { host: "oculus.example.org", accept: "text/html", ...extra };
        const route = routePathSite(p, url, headers);
        const site = route.kind === "site" ? route : undefined;
        const reply = await one.inject({
          method,
          url: site?.url ?? url,
          headers: { ...(site?.headers ?? headers), "x-forwarded-proto": "https" },
          remoteAddress: "127.0.0.1",
          ...(payload === undefined ? {} : { payload }),
        });
        const sent: Record<string, string | string[]> = {};
        for (const [name, value] of Object.entries(reply.headers)) {
          if (value !== undefined) {
            sent[name] = Array.isArray(value) ? value.map(String) : String(value);
          }
        }
        const answer = rewriteAnswer(p, site?.site, {
          status: reply.statusCode,
          headers: sent,
          body: reply.rawPayload,
        });
        return { ...answer, body: answer.body.toString("utf8") };
      } finally {
        await one.close();
      }
    }
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-object",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    const { id } = await makeObject(w, w.a, w.a1, "An invented path lantern");
    await publishAs(w, w.a, id);
    const { token } = await fullSession(w.db, w.cataloger, w.a);
    const session = `${OCULUS_COOKIES.session}=${token}`;
    const page = await once("GET", `/api/records/${id}/public-page`, {
      accept: "application/json",
      cookie: session,
    });
    expect(JSON.parse(page.body)).toEqual({ url: `${ADMIN}/archives/records/${id}` });
    const made = await once(
      "POST",
      `/api/sites/${w.a1}/editor-pass`,
      {
        origin: ADMIN,
        cookie: session,
        "content-type": "application/json",
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      },
      JSON.stringify({ path: `/records/${id}` }),
    );
    const link = new URL((JSON.parse(made.body) as { url: string }).url);
    expect(link.origin + link.pathname).toBe(`${ADMIN}/archives/site/editor`);
    const taken = await once("GET", link.pathname + link.search);
    expect([taken.status, taken.headers.location]).toEqual([303, `/archives/records/${id}`]);
    const cookie = String(taken.headers["set-cookie"]).split(";")[0] ?? "";
    expect(cookie).toMatch(/^__Host-oculus_editor-archives=/);
    const shown = await once("GET", `/archives/records/${id}`, { cookie: `${session}; ${cookie}` });
    expect(shown.status).toBe(200);
    // The admin's own address, never put under the site's name.
    expect(shown.body).toContain(`href="${ADMIN}/sites/${w.a1}/records/${id}"`);
    expect(shown.body).toContain("Edit item");
    expect((await once("GET", `/archives/records/${id}`)).body).not.toContain("editor-bar");
    const hidden = 'action="/archives/site/editor/leave"';

    // Signed in to the admin: the bar on every page, with no pass and nothing to hide it (S-998).
    const seen = async () =>
      (
        await w.db.rows<{ at: string }>(
          sql`SELECT max(last_seen_at)::text AS at FROM public.sessions`,
        )
      )[0]?.at;
    const before = await seen();
    for (const url of ["/archives/", "/archives/browse", `/archives/records/${id}`]) {
      const mine = await once("GET", url, { cookie: session });
      expect(mine.status, url).toBe(200);
      expect(mine.body, url).toContain('class="editor-bar"');
      expect(mine.body, url).not.toContain(hidden);
      expect(mine.headers["cache-control"], url).toBe("no-store");
    }
    expect((await once("GET", "/archives/nothing-here", { cookie: session })).body).toContain(
      'class="editor-bar"',
    );
    // Reading the public site isn't work in the admin: the idle limit runs on.
    expect(await seen()).toBe(before);

    // Visitor analytics on (T-203): someone with no staff session is a visitor and is counted;
    // someone with the bar isn't, and the click map's frame shows them the page without it.
    const manager = (await fullSession(w.db, w.manager, w.a)).token;
    const managing = `${OCULUS_COOKIES.session}=${manager}`;
    const count = async (counting: boolean) => {
      const saved = await once(
        "PUT",
        `/api/sites/${w.a1}/insight-settings`,
        {
          origin: ADMIN,
          cookie: managing,
          "content-type": "application/json",
          [CSRF_HEADER]: csrfTokenFor(manager) ?? "",
        },
        JSON.stringify({
          counting,
          heatmaps: true,
          notice: "notice",
          words: "",
          keepDays: 400,
          googleId: "",
        }),
      );
      expect(saved.status, saved.body).toBeLessThan(300);
    };
    await count(true);
    const script = "/archives/site/insights.js";
    expect((await once("GET", `/archives/records/${id}`)).body).toContain(script);
    const uncounted = (await once("GET", `/archives/records/${id}`, { cookie: session })).body;
    expect(uncounted).toContain('class="editor-bar"');
    expect(uncounted).not.toContain(script);
    const framed = await once("GET", `/archives/records/${id}?oculus-map=1`, {
      cookie: managing,
    });
    expect(framed.body).not.toContain('class="editor-bar"');
    await count(false);

    // Someone signed in who may edit nothing there, and a made-up session, see the plain page.
    const plain = (await once("GET", `/archives/records/${id}`)).body;
    const nobody = await fullSession(w.db, w.other, w.a);
    for (const token of [nobody.token, "invented"]) {
      const theirs = await once("GET", `/archives/records/${id}`, {
        cookie: `${OCULUS_COOKIES.session}=${token}`,
      });
      expect(theirs.body).toBe(plain);
    }

    // Signed out: gone at once, a pass's cookie left over included.
    const out = await once(
      "POST",
      "/api/sign-out",
      {
        origin: ADMIN,
        cookie: session,
        "content-type": "application/json",
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      },
      "{}",
    );
    expect(out.status).toBeLessThan(300);
    for (const kept of [session, cookie, `${session}; ${cookie}`]) {
      const after = await once("GET", `/archives/records/${id}`, { cookie: kept });
      expect(after.body).toBe(plain);
    }
  }, 60_000);

  it("prints labels whose QR code opens the item under the name, and nothing until it is published (S-1110)", async () => {
    const { id } = await makeObject(w, w.a, w.a1, "An invented labeled lantern");
    const { token } = await fullSession(w.db, w.root, w.a);
    const sheet = async (qr: boolean) => {
      const reply = await app.inject({
        method: "POST",
        url: "/api/storage/labels",
        headers: {
          host: "oculus.example.org",
          "x-forwarded-proto": "https",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        },
        remoteAddress: "127.0.0.1",
        payload: { labels: { stock: "avery-5160", start: 1, recordIds: [id], qr } },
      });
      expect(reply.statusCode, reply.body.slice(0, 200)).toBe(200);
      return reply.rawPayload.length;
    };
    // Hundreds of squares more: the code is drawn (its address is tested in the service).
    expect(await sheet(true)).toBeGreaterThan((await sheet(false)) + 500);

    // Scanned before the item is published: the same as an ID nobody has.
    const nobody = newSiteId();
    const pageOf = async (record: string) => {
      const scan = await get(`/archives/r/${record}`);
      expect([scan.status, scan.headers.location]).toEqual([302, `/archives/records/${record}`]);
      const page = await get(`/archives/records/${record}`);
      return { status: page.status, body: page.body.replaceAll(record, "ID") };
    };
    const hidden = await pageOf(id);
    expect(hidden.status).toBe(404);
    expect(hidden).toEqual(await pageOf(nobody));
    expect(hidden.body).not.toContain("labeled lantern");

    await publishAs(w, w.a, id);
    const shown = await pageOf(id);
    expect(shown.status).toBe(200);
    expect(shown.body).toContain("An invented labeled lantern");
  });

  it("serves the site's home page under the name, every root-relative link kept under it", async () => {
    expect(await get("/archives")).toMatchObject({
      status: 308,
      headers: { location: "/archives/" },
    });
    const home = await get("/archives/");
    expect(home.status).toBe(200);
    expect(String(home.headers["content-type"])).toMatch(/^text\/html/);
    const links = [...home.body.matchAll(/\s(?:href|src|action)\s*=\s*["'](\/[^"']*)["']/gi)].map(
      (m) => m[1],
    );
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toMatch(/^\/archives\/|^\/\//);
    expect(home.body).not.toContain("path-site.invalid");
    expect(home.body).toContain('href="/archives/site.css');
  });

  it("serves the site's styles with their font addresses under the name", async () => {
    const css = await get("/archives/site.css");
    expect(css.status).toBe(200);
    expect(css.body).not.toMatch(/url\(\s*["']?\/(?!archives\/|\/)/);
  });

  it("marks a site's versioned stylesheet and its fixed files for the web server's copy (S-186a)", async () => {
    /** What cgi.ts and the always-running app answer. */
    const answer = async (url: string) => {
      const request = { method: "GET", url, headers: { host: "oculus.example.org" } };
      const route = routePathSite(p, url, request.headers);
      const a = await answerWithServer(app, p, route, "GET", request);
      return { ...a, text: Buffer.from(a.body, "base64").toString("utf8") };
    };
    const home = await answer("/archives/");
    expect(home.headers[STATIC_MARK_HEADER]).toBeUndefined();
    const link = /href="\/archives\/site\.css\?v=([0-9a-f]{16})"/.exec(home.text);
    expect(link).not.toBeNull();
    const version = link?.[1] ?? "";
    const css = await answer(`/archives/site.css?v=${version}`);
    expect(css.status).toBe(200);
    expect(css.headers[STATIC_MARK_HEADER]).toBe("versioned");
    expect(css.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    // The version is of what Oculus made, before the name was put in front.
    const own = await app.inject({
      method: "GET",
      url: "/site.css",
      headers: { host: "archives.path-site.invalid", "x-forwarded-proto": "https" },
      remoteAddress: "127.0.0.1",
    });
    expect(assetVersion(own.rawPayload)).toBe(version);
    expect(css.text).not.toMatch(/url\(\s*["']?\/(?!archives\/|\/)/);
    for (const other of [
      "/archives/site.css",
      "/archives/site.css?v=0000000000000000",
      `/archives/site.css?v=${version}&x=1`,
    ]) {
      const a = await answer(other);
      expect(a.status).toBe(200);
      expect(a.headers[STATIC_MARK_HEADER]).toBeUndefined();
      expect(a.headers["cache-control"]).toBe("no-store");
    }
    // The search box's script, linked at its version (every home page has one).
    const script = /src="\/archives\/site\/search\.js\?v=([0-9a-f]{16})"/.exec(home.text);
    expect(script).not.toBeNull();
    const js = await answer(`/archives/site/search.js?v=${script?.[1] ?? ""}`);
    expect(js.headers[STATIC_MARK_HEADER]).toBe("versioned");
    expect(String(js.headers["content-type"])).toMatch(/^text\/javascript/);
    expect((await answer("/archives/favicon.ico")).headers[STATIC_MARK_HEADER]).toBe("fixed");
    expect(
      (await answer("/archives/site/artifact-icons/photograph.svg")).headers[STATIC_MARK_HEADER],
    ).toBe("fixed");
    expect((await answer("/archives/site/fonts/nothing.woff2")).headers[STATIC_MARK_HEADER]).toBe(
      undefined,
    );
    // The admin's own files are never a site's.
    expect((await answer("/favicon.ico")).headers[STATIC_MARK_HEADER]).toBeUndefined();
  });

  it("names the site holding the path on every answer under it, for index.php's copies (S-233)", async () => {
    const answer = async (url: string) => {
      const request = {
        method: "GET",
        url,
        headers: { host: "oculus.example.org" },
        pathSiteMarks: true,
      };
      return answerWithServer(app, p, routePathSite(p, url, request.headers), "GET", request);
    };
    const site = p.sites.find((s) => s.name === "archives");
    expect(site).toBeDefined();
    const mark = pathSiteMark(site ?? { name: "", siteId: "" });
    expect(mark).toMatch(/^archives [0-9a-f]{16}$/);
    // A page, a fixed file and a missing page of the site all say which site holds the name.
    expect((await answer("/archives/")).headers[PATH_SITE_HEADER]).toBe(mark);
    expect((await answer("/archives/favicon.ico")).headers[PATH_SITE_HEADER]).toBe(mark);
    expect((await answer("/archives/no-such-page")).headers[PATH_SITE_HEADER]).toBe(mark);
    // The admin's own answers say no path site holds the path.
    expect((await answer("/favicon.ico")).headers[PATH_SITE_HEADER]).toBe("none");
    expect((await answer("/no-such-page")).headers[PATH_SITE_HEADER]).toBe("none");
    // A front that doesn't ask (an index.php before S-233) never gets it.
    const old = { method: "GET", url: "/archives/", headers: { host: "oculus.example.org" } };
    const plain = await answerWithServer(
      app,
      p,
      routePathSite(p, old.url, old.headers),
      "GET",
      old,
    );
    expect(plain.headers[PATH_SITE_HEADER]).toBeUndefined();
    // Another site's ID gives another owner.
    expect(pathSiteMark({ name: "archives", siteId: "other" })).not.toBe(mark);
  });

  it("keeps the admin and the API where they were", async () => {
    const admin = await get("/");
    expect(admin.status).toBe(200);
    expect(admin.body).toContain("<title>Oculus</title>");
    expect((await get("/api/me")).status).toBe(401);
    // A public path on the admin's own host without the name is not a site's.
    expect((await get("/site.css")).status).toBe(404);
  });

  it("gathers a real site's robots.txt into the root one, its sitemap at its visitors' address (S-173)", async () => {
    const [site] = p.sites;
    if (site === undefined) throw new Error("site");
    const own = await app.inject({
      method: "GET",
      url: "/robots.txt",
      headers: { host: new URL(site.standIn).host, "x-forwarded-proto": "https" },
      remoteAddress: "127.0.0.1",
    });
    expect(own.statusCode).toBe(200);
    const text = rootRobotsTxt(p, [{ site, text: own.body }]);
    expect(text).toContain("Disallow: /\nAllow: /archives/\n");
    expect(text).toContain(`Sitemap: ${ADMIN}/archives/sitemap.xml`);
    expect(text).not.toContain(".invalid");
  });
});
