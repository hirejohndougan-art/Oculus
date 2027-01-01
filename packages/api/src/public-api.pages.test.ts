// The public sites' server-built pages (T-080a, D-147, migration 0150)
// through the real admin server: on a public host, a request for a page at
// any path nothing answers gets the site's page-not-found page, the same
// bytes every time, with the page policy (no script); a request for data
// gets the JSON 404 as before; the site's stylesheet is drawn from its
// chosen theme and adjustments; its logo is shown with its description and
// sent from its public host. Every name, record and file is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { csrfTokenFor, newRecordId, newSiteId } from "@oculus/core";
import {
  checkPublicReaderConnection,
  grantPublicReaderRole,
  insertTemplateVersion,
  listBesideOnSite,
  openDatabase,
  publicTermCountsForStaff,
  queueScan,
  readPublicRelationLabels,
  recordScanResult,
  releaseQuarantine,
  sql,
  writeOaiStamps,
  writePublicSearchDocuments,
  writeSitemapDays,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { clearSitePages, fillSite } from "../../db/src/site-page-parts.fixtures.js";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { pngOf } from "../../service/src/images.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer, lookCacheFromEnv } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { checkPublicSites } from "./public-sites.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import {
  DEFAULT_LOOK,
  MAX_LOOK_CACHE_MS,
  PUBLIC_LOOK_CACHE_MS,
  publicPages,
  TREE_PARTS,
} from "./public-pages.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let token = "";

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
  readerRole = `oculus_t080a_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t080a-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t080a-files-"));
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
      // These tests change the look and read it at once; how long a look is
      // kept has tests of its own below (S-113).
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
  token = (await fullSession(w.db, w.root, w.a)).token;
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

/** What a site that wants to be found still keeps robots out of (S-1427). */
const NOT_FOR_ROBOTS =
  "Disallow: /records/*?\nDisallow: /records/*/mods\nDisallow: /records/*/ead\nDisallow: /records/*/marc\nDisallow: /records/*/eac-cpf\nDisallow: /iiif/\nDisallow: /search?\nDisallow: /people?\nDisallow: /subjects?\nDisallow: /collections?\nDisallow: /site/messages/\nDisallow: /site/transcribe/\nDisallow: /site/account\n";

describe("the page-not-found page on a public host", () => {
  it("is the same page for every path nothing answers, with the page policy", async () => {
    const first = await get("/no-such-page", BROWSER);
    expect(first.statusCode).toBe(404);
    expect(first.headers["content-type"]).toBe("text/html; charset=utf-8");
    const csp = String(first.headers["content-security-policy"]);
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toMatch(/script-src|unsafe-inline/);
    expect(first.headers["x-content-type-options"]).toBe("nosniff");
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(first.headers.vary).toBe("Accept");
    expect(first.body.startsWith("<!doctype html>")).toBe(true);
    expect(first.body).toContain("Page not found");
    expect(first.body).toContain("Invented &lt;Harbour&gt; &amp; Society");
    expect(first.body).not.toContain("<Harbour>");
    expect(first.body).not.toMatch(/<script/i);
    for (const path of ["/items/1", "/a/b/c", "/records/x/y/z", "/site.css/extra"]) {
      const r = await get(path, BROWSER);
      expect([path, r.statusCode, r.body]).toEqual([path, 404, first.body]);
    }
  });

  it("leaves data requests, other hosts and other methods with the JSON replies", async () => {
    for (const accept of [undefined, "application/json", "*/*"]) {
      const r = await get("/no-such-page", accept);
      expect([accept, r.statusCode, r.json()]).toEqual([accept, 404, { error: "not_found" }]);
    }
    const other = await get("/no-such-page", BROWSER, "unlisted.example.org");
    expect(other.statusCode).toBe(404);
    expect(other.body).not.toContain("Invented");
    const post = await app.inject({
      method: "POST",
      url: "/no-such-page",
      headers: { host: "127.0.0.1", origin: PUBLIC, accept: BROWSER },
    });
    expect(post.body).not.toContain("<!doctype html>");
  });

  it("reads the Host as the routes do: one that carries a path or a name and password is no site's", async () => {
    for (const host of ["127.0.0.1/x", "127.0.0.1/x/", "user:pw@127.0.0.1", "127.0.0.1:81"]) {
      const r = await get("/no-such-page", BROWSER, host);
      expect([host, r.statusCode]).toEqual([host, r.statusCode === 400 ? 400 : 404]);
      expect([host, r.body.includes("<!doctype html>"), r.body.includes("Invented")]).toEqual([
        host,
        false,
        false,
      ]);
    }
  });
});

describe("the site's stylesheet and logo", () => {
  it("draws the default look until a theme is chosen, then the theme with its adjustments", async () => {
    const before = await get("/site.css");
    expect(before.statusCode).toBe(200);
    expect(before.headers["content-type"]).toBe("text/css; charset=utf-8");
    expect(before.body).toContain(`background:${DEFAULT_LOOK.colors.page}`);
    const theme = {
      format: "oculus-theme",
      formatVersion: 1,
      key: "invented-harbour",
      name: "Invented Harbour",
      version: "1.0.0",
      license: "MIT",
      colors: { ...DEFAULT_LOOK.colors, page: "#fbfaf6", headerBackground: "#0b2a44" },
      fonts: { heading: "roboto", body: "open-sans", mono: "system-mono" },
      text: { baseSize: 19, headingWeight: 700, headingCase: "none", navigationCase: "none" },
      shape: { corner: 2, borderWidth: 1, shadow: "none", spacing: "compact" },
      header: { style: "bar", rule: "none" },
      footer: { rule: "thin" },
      layouts: {
        item: "side",
        collection: "list",
        findingAid: "tree",
        search: "list",
        entity: "side",
        notFound: "standard",
        restricted: "standard",
        password: "standard",
      },
    };
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(await w.service.installTheme(as, theme, { expectedRevision: 0 }));
    ok(
      await w.service.saveSiteTheme(
        as,
        w.a1,
        { themeKey: "invented-harbour", adjustments: { colors: { headerBackground: "#102030" } } },
        { expectedVersion: 0 },
      ),
    );
    const after = await get("/site.css");
    expect(after.body).toContain("background:#fbfaf6");
    expect(after.body).toContain("background:#102030");
    expect(after.body).toContain("html{font-size:19px}");
    // The admin's host has no stylesheet of a site.
    expect((await get("/site.css", undefined, "localhost")).statusCode).not.toBe(200);
  });

  it("sends the bundled fonts by exact name from the public host, and nothing else (T-081b)", async () => {
    const font = await get("/site/fonts/lora-latin-700-normal.woff2");
    expect(font.statusCode).toBe(200);
    expect(font.rawPayload.subarray(0, 4).toString("latin1")).toBe("wOF2");
    expect(font.headers["content-type"]).toBe("application/octet-stream");
    expect(font.headers["x-content-type-options"]).toBe("nosniff");
    expect(font.headers["cross-origin-resource-policy"]).toBe("same-origin");
    for (const path of [
      "/site/fonts/lora-latin-500-normal.woff2",
      "/site/fonts/FONTS.json",
      "/site/fonts/Lora-OFL.txt",
      "/site/fonts/..%2Fpackage.json",
      "/site/fonts/%2E%2E%2Fsrc%2Fpublic-fonts.ts",
      "/site/fonts/",
      "/site/fonts/lora-latin-700-normal.woff2/x",
    ]) {
      const r = await get(path);
      // An encoded slash is refused before routing (400); the rest find nothing.
      expect([path, [400, 404].includes(r.statusCode)]).toEqual([path, true]);
      expect(r.rawPayload.subarray(0, 4).toString("latin1")).not.toBe("wOF2");
    }
    // The admin's host and unlisted hosts get none.
    expect(
      (await get("/site/fonts/lora-latin-700-normal.woff2", undefined, "localhost")).statusCode,
    ).toBe(404);
    expect(
      (await get("/site/fonts/lora-latin-700-normal.woff2", undefined, "unlisted.example.org"))
        .statusCode,
    ).toBe(404);
  });

  it("shows the logo with its description, and sends it from the public host", async () => {
    expect((await get("/site/logo")).statusCode).toBe(404);
    const png = pngOf(300, 100, new Uint8Array([0]));
    const set = await app.inject({
      method: "POST",
      url: `/api/sites/${w.a1}/logo?description=${encodeURIComponent('The "Harbour" lighthouse')}`,
      headers: {
        host: "localhost",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/octet-stream",
      },
      payload: png,
    });
    expect(set.statusCode, set.body).toBe(201);
    const page = await get("/no-such-page", BROWSER);
    expect(page.body).toContain('src="/site/logo?v=1"');
    expect(page.body).toContain('alt="The &quot;Harbour&quot; lighthouse"');
    const logo = await get("/site/logo?v=1");
    expect(logo.statusCode).toBe(200);
    expect(logo.headers["content-type"]).toBe("image/png");
    expect(logo.rawPayload.equals(png)).toBe(true);
    // S-188d: the current version is kept a day by the visitor's browser
    // only; any other address for it is never kept.
    expect(logo.headers["cache-control"]).toBe("private, max-age=86400");
    expect((await get("/site/logo?v=0")).headers["cache-control"]).toBe("private, no-store");
    expect((await get("/site/logo")).headers["cache-control"]).toBe("private, no-store");
  });

  it("neither shows nor sends a logo released from quarantine until a scan finds it clean", async () => {
    // As the public file route (S-040a, 0142): with no scanner a logo is
    // "not scanned" and shown; not one flagged, released and never found clean.
    const [logo] = await w.db.rows<{ sha256: string }>(
      sql`SELECT sha256 FROM public.site_logos WHERE site_id = ${w.a1}::uuid`,
    );
    const sha = logo?.sha256 ?? "";
    await w.db.transaction(async (tx) => {
      await queueScan(tx, w.a, sha);
      await recordScanResult(
        tx,
        w.a,
        sha,
        { state: "infected", signature: "Oculus.Invented.Marker" },
        "system:virus-scan",
        0,
      );
      expect(
        await releaseQuarantine(
          tx,
          w.a,
          sha,
          "Oculus.Invented.Marker",
          "user:0f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b90",
          "Checked by hand.",
        ),
      ).toBe("released");
    });
    expect((await get("/site/logo?v=1")).statusCode).toBe(404);
    expect((await get("/no-such-page", BROWSER)).body).not.toContain("/site/logo");
    await w.db.transaction((tx) =>
      recordScanResult(tx, w.a, sha, { state: "clean" }, "system:virus-scan", 1),
    );
    expect((await get("/site/logo?v=1")).statusCode).toBe(200);
    expect((await get("/no-such-page", BROWSER)).body).toContain('src="/site/logo?v=1"');
  });

  it("caps the logo streams one client address may have open", async () => {
    const routesWith = (perClient: number) =>
      publicPages({
        db: reader,
        sites: [{ origin: PUBLIC, organizationId: w.a, siteId: w.a1 }] as never,
        files: {
          store: { openContent: () => Promise.resolve(undefined) } as never,
          logoStreams: { perClient },
        },
      }).routes.find((route) => route.path === "/site/logo");
    const ask = async (perClient: number) => {
      try {
        await routesWith(perClient)?.handler(
          { protocol: "http", host: "127.0.0.1", ip: "203.0.113.9" } as never,
          {} as never,
        );
        return "sent";
      } catch (error) {
        return (error as { code?: string }).code;
      }
    };
    // At the cap: refused before anything is read. Under it: on to the copy (missing here).
    expect(await ask(0)).toBe("too_many_downloads");
    expect(await ask(1)).toBe("unavailable");
  });

  it("lets the web server keep the sitemap with the cards only for a site open to everyone (S-440b)", async () => {
    const sitemapOf = async (accessDb?: Database) => {
      const route = publicPages({
        db: reader,
        sites: [{ origin: PUBLIC, organizationId: w.a, siteId: w.a1 }] as never,
        cardCopies: true,
        ...(accessDb === undefined ? {} : { accessDb }),
      }).routes.find((r) => r.path === "/sitemap.txt");
      const headers: Record<string, string> = {};
      const reply = {
        header(name: string, value: string) {
          headers[name] = value;
          return reply;
        },
        type() {
          return reply;
        },
        status() {
          return reply;
        },
      };
      const body = await route?.handler(
        { protocol: "http", host: "127.0.0.1", ip: "203.0.113.9", params: {}, query: {} } as never,
        reply as never,
      );
      return { body, copy: headers["x-oculus-card-copy"] };
    };
    expect(await sitemapOf()).toEqual({ body: `${PUBLIC}/\n`, copy: "1" });
    expect((await sitemapOf(w.db)).copy).toBe("1");
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const now = ok(await w.service.readSitePublicAccess(as, w.a1)).version;
    const locked = ok(
      await w.service.setSitePublicAccess(as, w.a1, "restricted", { expectedVersion: now }),
    ).version;
    try {
      expect((await sitemapOf(w.db)).copy).toBeUndefined();
    } finally {
      ok(await w.service.setSitePublicAccess(as, w.a1, "open", { expectedVersion: locked }));
    }
  });

  it("caps the site's own image streams one client address may have open (S-412)", async () => {
    const routesWith = (perClient: number) =>
      publicPages({
        db: reader,
        sites: [{ origin: PUBLIC, organizationId: w.a, siteId: w.a1 }] as never,
        files: {
          store: { openContent: () => Promise.resolve(undefined) } as never,
          imageStreams: { perClient },
        },
      }).routes;
    const ask = async (perClient: number, path: string, params: Record<string, string>) => {
      const route = routesWith(perClient).find((r) => r.path === path);
      try {
        await route?.handler(
          {
            protocol: "http",
            host: "127.0.0.1",
            ip: "203.0.113.9",
            params,
            query: {},
            cookies: {},
          } as never,
          {} as never,
        );
        return "sent";
      } catch (error) {
        return (error as { code?: string }).code;
      }
    };
    const media = ["/site/media/:mediaId", { mediaId: newRecordId() }] as const;
    const image = [
      "/site/images/:recordId/:fileId",
      { recordId: newRecordId(), fileId: newRecordId() },
    ] as const;
    // At the cap: refused before anything is read. Under it: on to the read
    // (nothing there), and the stream given back each time.
    for (const [path, params] of [media, image]) {
      expect(await ask(0, path, params)).toBe("too_many_downloads");
      expect(await ask(1, path, params)).toBe("not_found");
    }
    const routes = routesWith(1);
    const twice = routes.find((r) => r.path === media[0]);
    for (let n = 0; n < 2; n++) {
      await expect(
        twice?.handler(
          {
            protocol: "http",
            host: "127.0.0.1",
            ip: "203.0.113.9",
            params: media[1],
            query: {},
          } as never,
          {} as never,
        ),
      ).rejects.toMatchObject({ code: "not_found" });
    }
  });

  it("is read through a public reader that still holds no table privilege", async () => {
    expect(await checkPublicReaderConnection(reader)).toEqual([]);
    await expect(reader.rows(sql`SELECT * FROM public.site_logos`)).rejects.toThrow(
      /permission denied/,
    );
    // Another organization's site: nothing.
    const rows = await reader.rows<{ look: unknown }>(sql`
      SELECT public.public_site_look(${w.a}::uuid, ${w.b1}::uuid) AS look`);
    expect(rows).toEqual([{ look: null }]);
  });
});

// T-080b: a public record's page, for requests that ask for a page.
describe("a public record's page", () => {
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    for (const key of ["t-object", "t-asset"]) {
      ok(
        await w.service.saveDublinCoreMapping(
          as,
          key,
          {
            entries: [
              { field: "rights", term: "rights" },
              ...(key === "t-object" ? [{ field: "note", term: "description" }] : []),
            ],
          },
          { expectedVersion: 0 },
        ),
      );
    }
    ids.object = (await makeObject(w, w.a, w.a1, "An invented <lantern> & lamp")).id;
    await publishAs(w, w.a, ids.object);
    ids.draft = (await makeObject(w, w.a, w.a1, "An invented draft lantern")).id;
    ids.asset = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      mediaType: "image/png",
      title: "An invented harbour photograph",
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
    const png = pngOf(640, 480, new Uint8Array([0]));
    const r = await app.inject({
      method: "POST",
      url: `/api/records/${ids.asset}/files`,
      headers: {
        host: "localhost",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/octet-stream",
        "if-match": '"v1"',
        "x-oculus-file-name": "Private%20donor%20name.png",
      },
      payload: png,
    });
    expect([200, 201], r.body).toContain(r.statusCode);
    ids.file = r.json<{ file: { id: string } }>().file.id;
    await publishAs(w, w.a, ids.asset);
  });

  it("shows its public values, escaped, and nothing staff-only", async () => {
    const r = await get(`/records/${ids.object ?? ""}`, BROWSER);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("text/html; charset=utf-8");
    // Only the server's own script, for the item page's tabs (John, 2026-12-07).
    expect(String(r.headers["content-security-policy"])).toContain("script-src 'self'");
    expect(r.body).toContain("<h1>An invented &lt;lantern&gt; &amp; lamp</h1>");
    // The description reads first, in larger type (S-204).
    expect(r.body).toContain('<div class="item-description">');
    expect(r.body).toContain("Tin.");
    expect(r.body).toContain('<a href="http://rightsstatements.org/vocab/InC/1.0/">');
    expect(r.body).not.toContain("Back room.");
    expect(r.body).not.toContain("staffWarnings");
    expect(r.body.match(/<script[^>]*>/gi)).toEqual([
      expect.stringMatching(/^<script src="\/site\/search\.js\?v=[0-9a-f]{16}">$/),
    ]);
    // A data request still gets the JSON.
    const data = await get(`/records/${ids.object ?? ""}`, "application/json");
    expect(Object.keys(data.json<Record<string, unknown>>()).sort()).toEqual([
      "dublinCore",
      "id",
      "jsonLd",
    ]);
  });

  it("lists a digital asset's files by number and type, never by name, with its IIIF manifest", async () => {
    // Beside the picture, the one file to download (S-1020); no Share (S-430).
    const first = await get(`/records/${ids.asset ?? ""}`, BROWSER);
    expect(first.body).toContain(
      `<a class="item-download" href="${PUBLIC}/records/${ids.asset ?? ""}/files/${ids.file ?? ""}" download>Download</a>`,
    );
    expect(first.body).not.toContain("<summary>Share</summary>");
    expect(first.body).not.toContain("Private");
    const r = await get(`/records/${ids.asset ?? ""}?tab=details`, BROWSER);
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain(
      `href="${PUBLIC}/records/${ids.asset ?? ""}/files/${ids.file ?? ""}" download`,
    );
    expect(r.body).toContain("Download file 1");
    expect(r.body).toContain("PNG image");
    expect(r.body).not.toContain("Private");
    expect(r.body).toContain(`href="/iiif/${ids.asset ?? ""}/manifest"`);
  });

  it("offers no Download of a file the public may not have, while it may not (S-1020)", async () => {
    const [file] = await w.db.rows<{ sha256: string }>(
      sql`SELECT sha256 FROM public.stored_files WHERE id = ${ids.file ?? ""}::uuid`,
    );
    const sha = file?.sha256 ?? "";
    const infected = { state: "infected", signature: "Oculus.Invented.Marker" } as const;
    await w.db.transaction(async (tx) => {
      await queueScan(tx, w.a, sha);
      await recordScanResult(tx, w.a, sha, infected, "system:virus-scan", 0);
    });
    const flagged = await get(`/records/${ids.asset ?? ""}`, BROWSER);
    expect(flagged.statusCode).toBe(200);
    expect(flagged.body).not.toContain("item-download");
    expect(flagged.body).not.toContain(ids.file ?? "none");
    // Let out of quarantine by hand, it is public again once a scan finds it clean.
    const by = "user:0f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b90";
    await w.db.transaction((tx) =>
      releaseQuarantine(tx, w.a, sha, infected.signature, by, "Checked by hand."),
    );
    expect((await get(`/records/${ids.asset ?? ""}`, BROWSER)).body).not.toContain("item-download");
    await w.db.transaction((tx) =>
      recordScanResult(tx, w.a, sha, { state: "clean" }, "system:virus-scan", 1),
    );
    expect((await get(`/records/${ids.asset ?? ""}`, BROWSER)).body).toContain("item-download");
  });

  it("shows an image from its IIIF service and loads the deep-zoom script (T-058d)", async () => {
    const r = await get(`/records/${ids.asset ?? ""}`, BROWSER);
    expect(r.statusCode).toBe(200);
    const service = `/records/${ids.asset ?? ""}/files/${ids.file ?? ""}/iiif`;
    expect(r.body).toContain(`data-zoom="${service}"`);
    expect(r.body).toContain('data-width="640"');
    expect(r.body).toContain('data-height="480"');
    expect(r.body).toContain('alt="An invented harbour photograph"');
    expect(r.body.match(/<script[^>]*>/gi)).toEqual([
      expect.stringMatching(/^<script src="\/site\/zoom\.js\?v=[0-9a-f]{16}">$/),
      expect.stringMatching(/^<script src="\/site\/search\.js\?v=[0-9a-f]{16}">$/),
    ]);
    expect(String(r.headers["content-security-policy"])).toContain("script-src 'self'");
    expect(r.body).not.toContain("Private");
    // The picture the page shows is one the service answers.
    const src = /<img\b[^>]*?\ssrc="([^"]+)"/.exec(
      r.body.slice(r.body.indexOf('class="zoom')),
    )?.[1];
    expect(src).toBe(`${service}/full/640,480/0/default.jpg`);
    // (This fixture's pixels are a stub, so only its description is read here;
    // public-api.iiif.test.ts renders real images.)
    const info = await get(`${service}/info.json`);
    expect(info.statusCode, info.body).toBe(200);
    expect(info.json<{ sizes: unknown[] }>().sizes).toContainEqual({ width: 640, height: 480 });
    // The script, from the public host only, as a script of the server's own.
    const js = await get("/site/zoom.js");
    expect(js.statusCode).toBe(200);
    expect(js.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(js.headers["x-content-type-options"]).toBe("nosniff");
    expect(js.body).toContain("figure.zoom[data-zoom]");
    expect((await get("/site/zoom.js", undefined, "localhost")).statusCode).not.toBe(200);
    // A page with no image loads no viewer, only the tabs' script.
    const object = await get(`/records/${ids.object ?? ""}`, BROWSER);
    expect(object.body).not.toContain("/site/zoom.js");
  });

  it("answers every 'not here' asked for as a page with the same page-not-found page", async () => {
    const unknown = await get("/no-such-page", BROWSER);
    for (const path of [
      `/records/${ids.draft ?? ""}`,
      "/records/00000000-0000-4000-8000-000000000999",
      "/records/not-an-id",
      `/records/${ids.object ?? ""}/files/00000000-0000-4000-8000-000000000999`,
      `/records/${ids.draft ?? ""}/files/${ids.file ?? ""}`,
      `/iiif/${ids.object ?? ""}/manifest`,
    ]) {
      const r = await get(path, BROWSER);
      expect([path, r.statusCode, r.body]).toEqual([path, 404, unknown.body]);
    }
    // As data, the JSON 404 as before.
    const data = await get(`/records/${ids.draft ?? ""}`, "application/json");
    expect([data.statusCode, data.json()]).toEqual([404, { error: "not_found" }]);
  });
});

// T-080c: an archival unit's page lists its public parts: a page of them,
// or a finding aid's tree; nothing unpublished named or counted.
describe("the picture an item page is shared with (T-088c4b)", () => {
  const step = async (on: boolean): Promise<void> => {
    ok(await w.service.changeApprovalStep({ organizationId: w.a, actor: actorOf(w.root) }, on));
  };
  /** Uploads to an asset (version 1 before publishing, 2 after); its file ID and whether it is held. */
  async function upload(
    id: string,
    body: Buffer | Uint8Array,
    version: number,
  ): Promise<{ file: string; held: boolean }> {
    const r = await app.inject({
      method: "POST",
      url: `/api/records/${id}/files`,
      headers: {
        host: "localhost",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/octet-stream",
        "if-match": `"v${String(version)}"`,
        "x-oculus-file-name": "Private%20donor%20snapshot.png",
      },
      payload: body,
    });
    expect([200, 201], r.body).toContain(r.statusCode);
    const reply = r.json<{ file: { id: string }; held?: boolean }>();
    return { file: reply.file.id, held: reply.held === true };
  }
  const image = (title: string) =>
    makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      mediaType: "image/png",
      title,
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
  const shared = (body: string) =>
    [...body.matchAll(/<meta property="(og:image[^"]*)" content="([^"]*)"/g)].map(
      (m) => `${m[1] ?? ""}=${m[2] ?? ""}`,
    );

  it("is the first public picture, at its address on the site's host, with its size and description", async () => {
    await step(false);
    const id = await image("An invented pier at dawn");
    const { file } = await upload(id, pngOf(640, 480, new Uint8Array([3])), 1);
    await publishAs(w, w.a, id);
    const r = await get(`/records/${id}`, BROWSER);
    expect(r.statusCode).toBe(200);
    expect(shared(r.body)).toEqual([
      `og:image=${PUBLIC}/records/${id}/files/${file}/iiif/full/640,480/0/default.jpg`,
      "og:image:type=image/jpeg",
      "og:image:width=640",
      "og:image:height=480",
      "og:image:alt=An invented pier at dawn",
    ]);
    // The address is one the public host answers.
    const picture = await get(`/records/${id}/files/${file}/iiif/info.json`);
    expect(picture.statusCode).toBe(200);
    expect(r.body).not.toContain("Private");
  });

  it("is never a file waiting for approval, nor an unpublished record's picture", async () => {
    await step(false);
    // A published asset whose only public file isn't a picture, then a
    // picture attached while the approval step is on: held, so not public.
    const id = await image("An invented harbour wall");
    const first = await upload(id, Buffer.from("An invented note about the wall."), 1);
    await publishAs(w, w.a, id);
    await step(true);
    try {
      const held = await upload(id, pngOf(800, 600, new Uint8Array([4])), 2);
      expect(held.held).toBe(true);
      const r = await get(`/records/${id}`, BROWSER);
      expect(r.statusCode).toBe(200);
      expect(shared(r.body)).toEqual([]);
      expect(r.body).not.toContain(held.file);
      expect(r.body).toContain(first.file);

      // A published asset with a public picture keeps it as the shared one
      // when a second picture waits: never the waiting one.
      await step(false);
      const both = await image("An invented lighthouse");
      const pub = await upload(both, pngOf(320, 240, new Uint8Array([5])), 1);
      await publishAs(w, w.a, both);
      await step(true);
      const waiting = await upload(both, pngOf(1000, 500, new Uint8Array([6])), 2);
      expect(waiting.held).toBe(true);
      const page = await get(`/records/${both}`, BROWSER);
      expect(shared(page.body)[0]).toBe(
        `og:image=${PUBLIC}/records/${both}/files/${pub.file}/iiif/full/320,240/0/default.jpg`,
      );
      expect(page.body).not.toContain(waiting.file);

      // A draft (never published) asset with a picture: no page, no picture.
      await step(false);
      const draft = await image("An invented unpublished buoy");
      const unpublished = await upload(draft, pngOf(640, 480, new Uint8Array([8])), 1);
      const none = await get(`/records/${draft}`, BROWSER);
      expect(none.statusCode).toBe(404);
      expect(shared(none.body)).toEqual([]);
      expect(none.body).not.toContain(unpublished.file);
    } finally {
      await step(false);
    }
  });

  it("is left out of a page with no picture", async () => {
    const rope = (await makeObject(w, w.a, w.a1, "An invented rope")).id;
    await publishAs(w, w.a, rope);
    const r = await get(`/records/${rope}`, BROWSER);
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('<meta property="og:title"');
    expect(shared(r.body)).toEqual([]);
  });
});

describe("an archival unit's contents", () => {
  const ids: Record<string, string> = {};
  const unit = async (title: string, level: string, parentId?: string) =>
    makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level,
      ...(parentId === undefined ? {} : { parentId }),
      title,
      templateKey: "t-unit",
      fields: { rights: { uri: INC } },
    });

  beforeAll(async () => {
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        "t-unit",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    ids.series = await unit("Invented series of letters", "series");
    await publishAs(w, w.a, ids.series);
    for (let n = 1; n <= 27; n++) {
      const id = await unit(`Invented file ${String(n).padStart(2, "0")}`, "file", ids.series);
      if (n !== 5) await publishAs(w, w.a, id);
      ids[`file${String(n)}`] = id;
    }
    // A published part whose output doesn't read (its template has no mapping): never shown.
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-unit-plain",
        organizationId: w.a,
        label: "Plain unit",
        appliesTo: ["archival_unit"],
        fields: [
          {
            key: "rights",
            label: "rights",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      }),
    );
    ids.unmapped = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "file",
      parentId: ids.series,
      title: "Invented unmapped file",
      templateKey: "t-unit-plain",
      fields: { rights: { uri: INC } },
    });
    await publishAs(w, w.a, ids.unmapped);
    // A fonds with a tree: series, then files, one series unpublished.
    ids.fonds = await unit("Invented family fonds", "fonds");
    await publishAs(w, w.a, ids.fonds);
    ids.s1 = await unit("Invented series A", "series", ids.fonds);
    await publishAs(w, w.a, ids.s1);
    ids.s2 = await unit("Invented secret series", "series", ids.fonds);
    ids.f1 = await unit("Invented file A1", "file", ids.s1);
    await publishAs(w, w.a, ids.f1);
    ids.f2 = await unit("Invented file under the secret series", "file", ids.s2);
    await publishAs(w, w.a, ids.f2);
  });

  it("lists one page of the public parts, by title, with pages before and after", async () => {
    const first = await get(`/records/${ids.series ?? ""}?view=list`, BROWSER);
    expect(first.statusCode).toBe(200);
    expect(first.body).toContain('<h2 id="item-contents">Contents</h2>');
    expect(first.body).toContain("Invented file 01");
    // The unpublished part is neither named nor counted.
    expect(first.body).not.toContain("Invented file 05");
    expect(first.body).toContain(
      `href="/records/${ids.series ?? ""}?view=list&amp;page=2#item-contents"`,
    );
    expect(first.body).not.toContain('rel="prev"');
    expect((first.body.match(/Invented file \d\d/g) ?? []).length).toBe(25);
    const second = await get(`/records/${ids.series ?? ""}?view=list&page=2`, BROWSER);
    expect(second.body).toContain("Invented file 27");
    expect(second.body).not.toContain("unmapped");
    expect(second.body).toContain('rel="prev"');
    expect(second.body).not.toContain('rel="next"');
    // A page past the end, or a nonsense page, still answers.
    expect((await get(`/records/${ids.series ?? ""}?view=list&page=99`, BROWSER)).body).toContain(
      "No more parts.",
    );
    expect((await get(`/records/${ids.series ?? ""}?view=list&page=x`, BROWSER)).body).toContain(
      "Invented file 01",
    );
  });

  it("opens as picture cards a page at a time, with a switch to the list (S-2102)", async () => {
    const at = `/records/${ids.series ?? ""}`;
    const first = (await get(at, BROWSER)).body;
    const cards = (body: string) => body.match(/class="home-card-title">Invented file \d\d/g) ?? [];
    expect(cards(first)).toHaveLength(24);
    expect(first).toContain(`href="${at}?page=2#item-contents" rel="next"`);
    expect(first).toContain(`<a href="${at}?view=list#item-contents">List</a>`);
    expect(first).toContain('<span class="view-here" aria-current="page">Cards</span>');
    // The unpublished part and the one whose output doesn't read have no card.
    expect(first).not.toContain("Invented file 05");
    const second = (await get(`${at}?page=2`, BROWSER)).body;
    expect(cards(second)).toHaveLength(2);
    expect(new Set([...cards(first), ...cards(second)]).size).toBe(26);
    expect(second).toContain(`href="${at}#item-contents" rel="prev"`);
    expect(second).not.toContain("unmapped");
    expect(second).not.toContain('rel="next"');
    // Any other view asked for is the page as it opens.
    expect(cards((await get(`${at}?view=x`, BROWSER)).body)).toHaveLength(24);
    const list = (await get(`${at}?view=list`, BROWSER)).body;
    expect(cards(list)).toHaveLength(0);
    expect(list).toContain(`<a href="${at}#item-contents">Cards</a>`);
  });

  it("draws a long finding aid a page at a time (S-2102)", async () => {
    const long = await unit("Invented long fonds", "fonds");
    await publishAs(w, w.a, long);
    for (let n = 1; n <= 27; n++) {
      const id = await unit(`Invented box ${String(n).padStart(2, "0")}`, "file", long);
      await publishAs(w, w.a, id);
    }
    const boxes = (body: string) => new Set(body.match(/Invented box \d\d/g) ?? []);
    const first = (await get(`/records/${long}?view=list`, BROWSER)).body;
    expect(first).toContain('<ul class="fa-tree">');
    expect(boxes(first).size).toBe(25);
    expect(first).not.toContain("Not every part is shown here.");
    expect(first).toContain(
      `href="/records/${long}?view=list&amp;page=2#item-contents" rel="next"`,
    );
    const second = (await get(`/records/${long}?view=list&page=2`, BROWSER)).body;
    expect(boxes(second)).toEqual(new Set(["Invented box 26", "Invented box 27"]));
    expect(second).toContain(`href="/records/${long}?view=list#item-contents" rel="prev"`);
    expect(second).not.toContain('rel="next"');
  }, 60_000);

  it("names every series of a finding aid, however many parts the first ones have (S-1590)", async () => {
    const deep = await unit("Invented deep fonds", "fonds");
    await publishAs(w, w.a, deep);
    for (let s = 1; s <= 4; s++) {
      const series = await unit(`Invented deep series ${String(s)}`, "series", deep);
      await publishAs(w, w.a, series);
      // Two with ten folders of ten each, more than one page of a finding aid holds.
      for (let f = 1; s <= 2 && f <= 10; f++) {
        const folder = await unit(`Folder ${String(s)}.${String(f)}`, "file", series);
        await publishAs(w, w.a, folder);
        for (let n = 1; n <= 10; n++) {
          await publishAs(w, w.a, await unit(`Leaf ${String(n)}`, "item", folder));
        }
      }
    }
    const { body } = await get(`/records/${deep}?view=list`, BROWSER);
    const named = new Set(body.match(/Invented deep series \d/g) ?? []);
    expect([...named].sort()).toEqual([1, 2, 3, 4].map((n) => `Invented deep series ${String(n)}`));
    expect(body).toContain("Not every part is shown here.");
    // No more in all than before.
    expect((body.match(/>(?:Leaf|Folder) /g) ?? []).length + named.size).toBe(TREE_PARTS);
  }, 180_000);

  it("draws a fonds as a finding aid's tree, leaving out what isn't public and what's under it", async () => {
    const r = await get(`/records/${ids.fonds ?? ""}?view=list`, BROWSER);
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('<h2 id="item-contents">Finding aid</h2>');
    expect(r.body).toContain("Invented series A");
    expect(r.body).toContain("Invented file A1");
    expect(r.body).not.toContain("secret");
    expect(r.body).not.toContain(ids.s2 ?? "none");
    expect(r.body).not.toContain(ids.f2 ?? "none");
    // A file has no contents section.
    const file = await get(`/records/${ids.f1 ?? ""}`, BROWSER);
    expect(file.body).not.toContain("item-contents");
  });

  it("searches within one collection: every public record below a unit, from its page (S-433)", async () => {
    const counted = await publicTermCountsForStaff(w.db, w.a, w.a1, {
      baseUrl: `${PUBLIC}/records/`,
      terms: ["subject"],
    });
    if (!counted.ok) throw new Error("not counted");
    // The file two levels down holds the fonds and its series as collections;
    // the unpublished series lends nothing to the file under it.
    expect(counted.value.searchDocuments.get(ids.f1 ?? "")?.collections).toEqual([
      "Invented series A",
      "Invented family fonds",
    ]);
    expect(counted.value.searchDocuments.get(ids.f2 ?? "")?.collections).toEqual([
      "Invented family fonds",
    ]);
    await writePublicSearchDocuments(w.db, w.a, w.a1, counted.value.searchDocuments);
    // The fonds's page: a search box narrowed to it.
    const page = await get(`/records/${ids.fonds ?? ""}`, BROWSER);
    expect(page.body).toContain('class="page-search unit-search"');
    expect(page.body).toContain("Search this collection");
    expect(page.body).toContain('name="collection" value="Invented family fonds"');
    // Its search finds what is below it, and nothing unpublished.
    const found = await get("/search?q=&collection=Invented+family+fonds", BROWSER);
    expect(found.statusCode).toBe(200);
    expect(found.body).toContain("Invented series A");
    expect(found.body).toContain("Invented file A1");
    expect(found.body).not.toContain("Invented secret series");
    // A file's page has no contents, so no box.
    expect((await get(`/records/${ids.f1 ?? ""}`, BROWSER)).body).not.toContain("unit-search");
  });

  it("answers nothing through the reader for a unit that isn't public here", async () => {
    const rows = await reader.rows<{ c: unknown }>(sql`
      SELECT public.public_record_contents(${w.a}::uuid, ${w.a1}::uuid, ${ids.s2 ?? ""}::uuid,
        0, 50) AS c`);
    expect(rows).toEqual([{ c: null }]);
    const page = await reader.rows<{ c: { children: { id: string }[]; more: boolean } }>(sql`
      SELECT public.public_record_contents(${w.a}::uuid, ${w.a1}::uuid, ${ids.fonds ?? ""}::uuid,
        0, 50) AS c`);
    expect(page[0]?.c.children.map((c) => c.id)).toEqual([ids.s1]);
    expect(page[0]?.c.more).toBe(false);
  });
});

// S-373b (D-373): a collection's public page lists the published items
// (objects) filed in it, through the same reader as its parts, and nothing
// about an unpublished item or one filed under an unpublished unit.
describe("the items filed in a collection, on its public page", () => {
  const ids: Record<string, string> = {};
  const item = async (title: string, parentId: string) =>
    makeAs(w, w.a, w.a1, {
      kind: "object",
      title,
      templateKey: "t-object",
      parentId,
      fields: { rights: { uri: INC }, note: "Tin.", secret: "Back room." },
    });

  beforeAll(async () => {
    ids.series = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "series",
      title: "Invented series of lighthouse things",
      templateKey: "t-unit",
      fields: { rights: { uri: INC } },
    });
    await publishAs(w, w.a, ids.series);
    ids.hidden = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "file",
      parentId: ids.series,
      title: "Invented unpublished file",
      templateKey: "t-unit",
      fields: { rights: { uri: INC } },
    });
    ids.shown = await item("Invented keeper lantern", ids.series);
    await publishAs(w, w.a, ids.shown);
    ids.draft = await item("Invented draft foghorn", ids.series);
    ids.under = await item("Invented buoy under the unpublished file", ids.hidden);
    await publishAs(w, w.a, ids.under);
  });

  it("lists the published item and nothing of the others", async () => {
    const r = await get(`/records/${ids.series ?? ""}`, BROWSER);
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('<h2 id="item-contents">Contents</h2>');
    expect(r.body).toContain("Invented keeper lantern");
    expect(r.body).toContain(`/records/${ids.shown ?? ""}`);
    expect(r.body).not.toContain("foghorn");
    expect(r.body).not.toContain(ids.draft ?? "none");
    expect(r.body).not.toContain("unpublished");
    expect(r.body).not.toContain(ids.under ?? "none");
    expect(r.body).not.toContain("Back room.");
    const rows = await reader.rows<{ c: { children: { id: string }[] } }>(sql`
      SELECT public.public_record_contents(${w.a}::uuid, ${w.a1}::uuid, ${ids.series ?? ""}::uuid,
        0, 50) AS c`);
    expect(rows[0]?.c.children.map((c) => c.id)).toEqual([ids.shown]);
  });

  it("shows a few others of the collection on an item's page, only public ones (S-1020)", async () => {
    // Alone in its collection: no section.
    const alone = await get(`/records/${ids.shown ?? ""}`, BROWSER);
    expect(alone.statusCode).toBe(200);
    expect(alone.body).not.toContain("More from this collection");
    const made: string[] = [];
    for (let n = 1; n <= 6; n++) {
      const id = await item(`Invented lens ${String(n)}`, ids.series ?? "");
      await publishAs(w, w.a, id);
      made.push(id);
    }
    // The background pass's list, with a draft and a since-hidden item in it.
    await writeOaiStamps(
      w.db,
      w.a,
      w.a1,
      new Map(
        [...made, ids.shown, ids.draft, ids.under, ids.series].map((id) => [
          id ?? "",
          "f".repeat(64),
        ]),
      ),
    );
    const more = async (id: string | undefined) => {
      const body = (await get(`/records/${id ?? ""}`, BROWSER)).body;
      const at = body.indexOf('class="home-section item-more-from"');
      return at < 0 ? undefined : body.slice(at, body.indexOf("</section>", at));
    };
    const titles = (html: string | undefined) =>
      [...(html ?? "").matchAll(/class="home-card-title">([^<]*)</g)].map((m) => m[1]);
    const first = await more(ids.shown);
    expect(first).toContain("More from this collection");
    expect(first).toContain(`<a href="/records/${ids.series ?? ""}"`);
    expect(first).toContain("See all of Invented series of lighthouse things");
    // The four after it, never itself or the draft.
    expect(titles(first)).toEqual([1, 2, 3, 4].map((n) => `Invented lens ${String(n)}`));
    // Near the end it goes on from the start.
    expect(titles(await more(made[4]))).toEqual([
      "Invented lens 6",
      "Invented keeper lantern",
      "Invented lens 1",
      "Invented lens 2",
    ]);
    // Not on the collection's own page, nor for an item in an unpublished unit.
    expect(await more(ids.series)).toBeUndefined();
    expect(await more(ids.under)).toBeUndefined();
    // Nothing on another site, and only checked IDs and limits.
    expect(await listBesideOnSite(w.db, w.a, w.a2, ids.shown ?? "", 4)).toBeUndefined();
    await expect(listBesideOnSite(w.db, w.a, w.a1, "x", 4)).rejects.toThrow(TypeError);
    await expect(listBesideOnSite(w.db, w.a, w.a1, ids.shown ?? "", 0)).rejects.toThrow(TypeError);
    // The collection withdrawn: its items name it no more.
    ok(
      await w.service.withdraw(
        { organizationId: w.a, actor: actorOf(w.root) },
        ids.series as never,
        { expectedVersion: 2 },
      ),
    );
    expect(await more(ids.shown)).toBeUndefined();
  });
});

// S-427: a unit's parts as short catalogue entries: date, medium, identifier
// and a small picture, from the public output already read, with the
// pictures of a page in one batched read.
describe("a unit's parts as catalogue entries (S-427)", () => {
  const ids: Record<string, string> = {};
  const f = (key: string, kind: string, extra: Record<string, unknown> = {}) => ({
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    ...extra,
  });
  const part = async (
    template: string,
    parentId: string,
    title: string,
    fields: Record<string, unknown>,
    picture: "none" | "scan" | "unread-scan" = "none",
  ): Promise<string> => {
    const id = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title,
      templateKey: template,
      parentId,
      fields: { rights: { uri: INC }, ...fields },
    });
    await publishAs(w, w.a, id);
    if (picture !== "none") {
      // Files are attached to digital assets: a part's picture is its scan's.
      const scan = await makeAs(w, w.a, w.a1, {
        kind: "digital_asset",
        mediaType: "image/png",
        title: `${title} scan`,
        templateKey: picture === "scan" ? "t-cat-asset" : "t-cat-asset-plain",
        fields: { rights: { uri: INC } },
        represents: id,
      });
      const r = await app.inject({
        method: "POST",
        url: `/api/records/${scan}/files`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          "content-type": "application/octet-stream",
          "if-match": '"v1"',
          "x-oculus-file-name": "Private%20name.png",
        },
        payload: pngOf(640, 480, new Uint8Array([id.charCodeAt(0) % 200, id.charCodeAt(1) % 200])),
      });
      expect([200, 201], r.body).toContain(r.statusCode);
      ids[`${title}:file`] = r.json<{ file: { id: string } }>().file.id;
      ids[`${title}:scan`] = scan;
      await publishAs(w, w.a, scan);
    }
    return id;
  };
  const unit = async (title: string, level: string, parentId?: string) => {
    const id = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level,
      ...(parentId === undefined ? {} : { parentId }),
      title,
      templateKey: "t-cat-unit",
      fields: { rights: { uri: INC } },
    });
    await publishAs(w, w.a, id);
    return id;
  };

  beforeAll(async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const entries = [
      { field: "rights", term: "rights" },
      { field: "made_on", term: "date" },
      { field: "ref", term: "identifier" },
      { field: "medium", term: "format" },
    ];
    for (const [key, kind, fields, mapped] of [
      [
        "t-cat",
        "object",
        [f("rights", "rights"), f("made_on", "date"), f("ref", "text"), f("medium", "text")],
        entries,
      ],
      [
        "t-cat-asset",
        "digital_asset",
        [f("rights", "rights"), f("made_on", "date"), f("ref", "text"), f("medium", "text")],
        entries,
      ],
      ["t-cat-asset-plain", "digital_asset", [f("rights", "rights")], undefined],
      ["t-cat-unit", "archival_unit", [f("rights", "rights")], [entries[0]]],
      ["t-cat-plain", "object", [f("rights", "rights")], undefined],
    ] as const) {
      ok(
        await insertTemplateVersion(w.db, {
          key,
          organizationId: w.a,
          label: key,
          appliesTo: [kind],
          fields: fields as never,
        }),
      );
      if (mapped !== undefined) {
        ok(
          await w.service.saveDublinCoreMapping(
            as,
            key,
            { entries: [...mapped] },
            { expectedVersion: 0 },
          ),
        );
      }
    }
    ids.series = await unit("Invented catalogue series", "series");
    const full = {
      made_on: "1950/1955",
      ref: "INV-1950.7",
      medium: "Glass plate negative",
    };
    ids.pictured = await part("t-cat", ids.series, "Invented pictured entry", full, "scan");
    ids.bare = await part("t-cat", ids.series, "Invented bare entry", { made_on: "1920" });
    ids.pictured2 = await part("t-cat", ids.series, "Invented second pictured entry", {}, "scan");
    // A published part whose output doesn't read (no mapping): still left out.
    ids.unread = await part("t-cat-plain", ids.series, "Invented unread entry", {});
    // Its scan's own output doesn't read: no picture, and the scan is never hinted at.
    ids.held = await part("t-cat", ids.series, "Invented held-scan entry", {}, "unread-scan");
    ids.lonely = await unit("Invented lonely series", "series");
    ids.lonelyPart = await part("t-cat", ids.lonely, "Invented lonely entry", {});
    // A fonds's tree: a series (with a file under it) and a pictured item.
    ids.fonds = await unit("Invented catalogue fonds", "fonds");
    ids.sub = await unit("Invented catalogue subseries", "series", ids.fonds);
    ids.subFile = await unit("Invented catalogue file", "file", ids.sub);
    ids.subPart = await part("t-cat", ids.sub, "Invented subseries item", full, "scan");
  }, 120_000);

  it("shows a part's date, medium and identifier, and a picture for one that has it", async () => {
    const r = await get(`/records/${ids.series ?? ""}?view=list`, BROWSER);
    expect(r.statusCode).toBe(200);
    const entry = (title: string): string => {
      const at = r.body.indexOf(`>${title}</a>`);
      expect(at, title).toBeGreaterThan(0);
      const start = r.body.lastIndexOf("<li>", at);
      return r.body.slice(start, r.body.indexOf("</li>", at));
    };
    const pictured = entry("Invented pictured entry");
    expect(pictured).toContain("1950 to 1955");
    expect(pictured).toContain("Glass plate negative");
    expect(pictured).toContain("INV-1950.7");
    expect(pictured).toContain(
      `src="/site/images/${ids["Invented pictured entry:scan"] ?? ""}/${ids["Invented pictured entry:file"] ?? ""}?size=card"`,
    );
    expect(pictured).toContain('alt=""');
    expect(pictured).toContain('loading="lazy"');
    const bare = entry("Invented bare entry");
    expect(bare).toContain("1920");
    expect(bare).not.toContain("<img");
    expect(entry("Invented held-scan entry")).not.toContain("<img");
    expect(r.body).not.toContain(ids["Invented held-scan entry:scan"] ?? "none");
    expect(r.body).not.toContain(ids["Invented held-scan entry:file"] ?? "none");
    // A part whose output doesn't read is left out.
    expect(r.body).not.toContain("Invented unread entry");
    expect(r.body).not.toContain("Private");
  });

  it("shows the same pictures on its cards, and never hints at a held one (S-2102)", async () => {
    const r = await get(`/records/${ids.series ?? ""}`, BROWSER);
    expect(r.body).toContain('class="home-cards"');
    for (const name of ["Invented pictured entry", "Invented second pictured entry"]) {
      expect(r.body).toContain(
        `src="/site/images/${ids[`${name}:scan`] ?? ""}/${ids[`${name}:file`] ?? ""}?size=card"`,
      );
    }
    expect(r.body).not.toContain(ids["Invented held-scan entry:scan"] ?? "none");
    expect(r.body).not.toContain("Invented unread entry");
    expect(r.body).not.toContain("Private");
  });

  it("serves the picture it points at", async () => {
    const img = await get(
      `/site/images/${ids["Invented pictured entry:scan"] ?? ""}/${ids["Invented pictured entry:file"] ?? ""}?size=card`,
    );
    expect(img.statusCode).toBe(200);
  });

  it("draws the banner's icons on every page, not only the home page (S-436)", async () => {
    const r = await get(`/records/${ids.fonds ?? ""}`, BROWSER);
    expect(r.statusCode).toBe(200);
    const at = r.body.indexOf('class="home-banner"');
    expect(at).toBeGreaterThan(0);
    const banner = r.body.slice(at, r.body.indexOf("</div>", at));
    expect(banner).toMatch(/<svg [^>]*>\s*<[a-z]/);
  });

  it("shows the finding aid's series folded, its parts as compact rows without pictures (S-432)", async () => {
    const r = await get(`/records/${ids.fonds ?? ""}?view=list`, BROWSER);
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('<ul class="fa-tree">');
    expect(r.body).toContain('<details class="fa-series">');
    const item = r.body.slice(r.body.indexOf(">Invented subseries item</a>") - 50);
    expect(item.slice(0, 400)).toContain("1950 to 1955");
    expect(item.slice(0, 400)).toContain("INV-1950.7");
    // No thumbnails in a finding aid: nothing to load until a row is opened.
    expect(r.body).not.toContain(`/site/images/${ids["Invented subseries item:scan"] ?? ""}/`);
    expect(r.body).not.toContain("part-entry-picture");
  });

  it("asks for a page's pictures in one read, whatever the number of parts", async () => {
    const calls = async (id: string | undefined): Promise<number> => {
      let n = 0;
      const original = reader.transaction.bind(reader);
      const spy = vi.spyOn(reader, "transaction").mockImplementation(((...args: unknown[]) => {
        n += 1;
        return (original as (...a: unknown[]) => unknown)(...args);
      }) as never);
      try {
        const r = await get(`/records/${id ?? ""}`, BROWSER);
        expect(r.statusCode).toBe(200);
      } finally {
        spy.mockRestore();
      }
      return n;
    };
    await calls(ids.series); // warm the page's own caches
    const lonely = await calls(ids.lonely);
    const full = await calls(ids.series);
    // Three readable parts (two with pictures) cost each part's own text read
    // only: the pictures add one read, not one a part.
    expect(full - lonely).toBeLessThanOrEqual(3 * 2 + 1);
  });
});

// T-080e: a person's, group's or place's page lists the published records
// whose public output names it; a link in a staff-only field never counts.
describe("a person's, group's or place's page", () => {
  const ids: Record<string, string> = {};
  const f = (key: string, kind: string, extra: Record<string, unknown> = {}) => ({
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    ...extra,
  });

  beforeAll(async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    for (const [key, kind, fields] of [
      [
        "t-agent",
        "agent",
        [
          f("rights", "rights"),
          // A donor's private details (T-138g): staff-only, never on a public page.
          f("address", "text", { visibility: "staff" }),
          f("phone", "text", { visibility: "staff" }),
        ],
      ],
      [
        "t-linked",
        "object",
        [
          f("rights", "rights"),
          f("creator", "record_link", { recordKinds: ["agent"] }),
          f("hidden_maker", "record_link", { recordKinds: ["agent"], visibility: "staff" }),
        ],
      ],
    ] as const) {
      ok(
        await insertTemplateVersion(w.db, {
          key,
          organizationId: w.a,
          label: key,
          appliesTo: [kind],
          fields: fields as never,
        }),
      );
    }
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-agent",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-linked",
        {
          entries: [
            { field: "rights", term: "rights" },
            { field: "creator", term: "creator" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    ids.maker = await makeAs(w, w.a, w.a1, {
      kind: "agent",
      agentType: "person",
      title: "Invented Maker",
      templateKey: "t-agent",
      fields: { rights: { uri: INC }, address: "1 Invented Private Lane", phone: "555-0100" },
    });
    await publishAs(w, w.a, ids.maker);
    const object = async (title: string, fields: Record<string, unknown>, publish = true) => {
      const id = await makeAs(w, w.a, w.a1, {
        kind: "object",
        title,
        templateKey: "t-linked",
        fields: { rights: { uri: INC }, ...fields },
      });
      if (publish) await publishAs(w, w.a, id);
      return id;
    };
    const link = { recordId: ids.maker, label: "Invented Maker" };
    ids.chair = await object("An invented chair", { creator: link });
    ids.table = await object("An invented table", { creator: link });
    ids.secret = await object("An invented secretly made box", { hidden_maker: link });
    ids.draft = await object("An invented draft stool", { creator: link }, false);
    // A relationship type (T-155b3b): its labels beside a public link only.
    ok(
      await w.service.saveRelationshipType(
        as,
        "made_by",
        { label: "Made by", inverseLabel: "Maker of", fromKinds: ["object"], toKinds: ["agent"] },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await w.service.saveRelationshipType(
        as,
        "secretly_made",
        { label: "SECRET-made", inverseLabel: "SECRET-maker-of" },
        { expectedVersion: 0 },
      ),
    );
    ids.bench = await object("An invented bench", {
      creator: { ...link, relation: "made_by" },
      hidden_maker: { ...link, relation: "secretly_made" },
    });
    ids.draftBench = await object(
      "An invented draft bench",
      { creator: { ...link, relation: "secretly_made" } },
      false,
    );
  });

  it("shows a public link's relationship labels both ways, and nothing of a hidden one (T-155b3b)", async () => {
    const item = await get(`/records/${ids.bench ?? ""}?tab=details`, BROWSER);
    expect(item.statusCode).toBe(200);
    expect(item.body).toMatch(/<span class="relation">Made by:<\/span>\s*Invented Maker/);
    expect(item.body).not.toContain("SECRET");
    expect(item.body).not.toContain("secretly_made");
    const maker = await get(`/records/${ids.maker ?? ""}`, BROWSER);
    expect(maker.statusCode).toBe(200);
    expect(maker.body).toMatch(
      new RegExp(
        `<a href="/records/${ids.bench ?? ""}">(?:(?!</a>)[\\s\\S])*An invented bench</span>\\s*<span class="muted">Maker of</span>`,
      ),
    );
    // A link with no relation says none; nothing of the draft or the staff-only field.
    expect(maker.body).toMatch(
      new RegExp(
        `<a href="/records/${ids.chair ?? ""}">(?:(?!</a>)[\\s\\S])*An invented chair</span>\\s*</a>`,
      ),
    );
    expect(maker.body).not.toContain("SECRET");
    expect(maker.body).not.toContain("draft bench");
  });

  it("gives the public reader the labels of the keys asked for only, of its organization (0573)", async () => {
    const labels = await readPublicRelationLabels(reader, w.a, [
      "made_by",
      "nothing_here",
      "Bad Key",
    ]);
    expect([...labels]).toEqual([["made_by", { label: "Made by", inverseLabel: "Maker of" }]]);
    expect((await readPublicRelationLabels(reader, w.b, ["made_by"])).size).toBe(0);
    expect((await readPublicRelationLabels(reader, w.a, [])).size).toBe(0);
    // More than 50 keys at once: the function answers nothing at all.
    const many = Array.from({ length: 51 }, (_, i) => `k${String(i)}`);
    const [row] = await reader.rows<{ labels: unknown }>(
      sql`SELECT public.public_relationship_labels(${w.a}::uuid, ${[...many, "made_by"]}::text[]) AS labels`,
    );
    expect(row?.labels).toEqual({});
    // Never the type's note, kinds or version.
    const [whole] = await reader.rows<{ labels: unknown }>(
      sql`SELECT public.public_relationship_labels(${w.a}::uuid, ${["made_by"]}::text[]) AS labels`,
    );
    expect(whole?.labels).toEqual({ made_by: ["Made by", "Maker of"] });
  });

  it("lists the published records whose public output names it", async () => {
    const r = await get(`/records/${ids.maker ?? ""}`, BROWSER);
    expect(r.statusCode).toBe(200);
    // As the cards of the person's own page (S-2910), counted.
    expect(r.body).toMatch(/<h2 id="item-naming">\s*In our collection \(\d+\)\s*<\/h2>/);
    expect(r.body).toContain(`href="/records/${ids.chair ?? ""}"`);
    expect(r.body).toContain("An invented chair");
    expect(r.body).toContain("An invented table");
    // A link in a staff-only field, and an unpublished record: never.
    expect(r.body).not.toContain("secretly");
    expect(r.body).not.toContain(ids.secret ?? "none");
    expect(r.body).not.toContain("draft stool");
  });

  it("never shows a person's staff-only details (T-138g)", async () => {
    const r = await get(`/records/${ids.maker ?? ""}`, BROWSER);
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain("Invented Private Lane");
    expect(r.body).not.toContain("555-0100");
  });

  it("lists the published people on /people and no objects; /places has none yet (T-138g)", async () => {
    // What the background pass writes, as these lists read it.
    await writeOaiStamps(
      w.db,
      w.a,
      w.a1,
      new Map([
        [ids.maker ?? "", "a".repeat(64)],
        [ids.chair ?? "", "b".repeat(64)],
      ]),
    );
    const index = await publicTermCountsForStaff(w.db, w.a, w.a1, {
      baseUrl: `${PUBLIC}/records/`,
      terms: ["subject"],
    });
    if (!index.ok) throw new Error(JSON.stringify(index.issues));
    await writePublicSearchDocuments(w.db, w.a, w.a1, index.value.searchDocuments);
    const people = await get("/people", BROWSER);
    expect(people.statusCode).toBe(200);
    expect(people.body).toContain("<h1>People and places</h1>");
    expect(people.body).toContain(`/records/${ids.maker ?? ""}`);
    expect(people.body).not.toContain("An invented chair");
    expect(people.body).not.toContain("Invented Private Lane");
    const places = await get("/places", BROWSER);
    expect(places.statusCode).toBe(200);
    expect(places.body).toContain("No places have been published here yet.");
    expect((await get("/people?page=99", BROWSER)).statusCode).toBe(404);
    expect((await get("/people?page=x", BROWSER)).statusCode).toBe(404);
  });

  it("answers nothing through the reader for a record that isn't a published agent or place", async () => {
    const rows = await reader.rows<{ n: unknown }>(sql`
      SELECT public.public_records_naming(${w.a}::uuid, ${w.a1}::uuid, ${ids.chair ?? ""}::uuid,
        0, 25) AS n`);
    expect(rows).toEqual([{ n: null }]);
    const naming = await reader.rows<{ n: { records: string[] } }>(sql`
      SELECT public.public_records_naming(${w.a}::uuid, ${w.a1}::uuid, ${ids.maker ?? ""}::uuid,
        0, 25) AS n`);
    // The candidates hold the staff-linked one (filtered on the page), never the draft.
    expect(naming[0]?.n.records).toContain(ids.secret);
    expect(naming[0]?.n.records).not.toContain(ids.draft);
  });
});

describe("a site's search and sharing settings on its public host (T-088c2)", () => {
  it("answers robots.txt and the page tags by the site's settings, live when saved", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const before = await get("/robots.txt");
    expect([before.statusCode, before.headers["content-type"], before.body]).toEqual([
      200,
      "text/plain; charset=utf-8",
      `User-agent: *\nAllow: /\nDisallow: /browse?*&\n${NOT_FOR_ROBOTS}\nSitemap: ${PUBLIC}/sitemap.xml\n`,
    ]);
    // The sitemap (S-440): the home page, then the records the background
    // pass stamped as shown (as Browse lists them, kept in the database),
    // by ID, each still public now: one withdrawn since leaves at once.
    const shown = (await makeObject(w, w.a, w.a1, "An invented sitemap lantern")).id;
    await publishAs(w, w.a, shown);
    const gone = (await makeObject(w, w.a, w.a1, "An invented withdrawn sitemap lantern")).id;
    await publishAs(w, w.a, gone);
    await writeOaiStamps(
      w.db,
      w.a,
      w.a1,
      new Map([
        [shown, "c".repeat(64)],
        [gone, "d".repeat(64)],
      ]),
    );
    const before2 = await get("/sitemap.txt");
    expect(before2.body.split("\n")).toContain(`${PUBLIC}/records/${gone}`);
    const now = ok(await w.service.readRecord(as, gone as never));
    ok(await w.service.withdraw(as, gone as never, { expectedVersion: now.version }));
    const sitemap = await get("/sitemap.txt");
    expect([sitemap.statusCode, sitemap.headers["content-type"]]).toEqual([
      200,
      "text/plain; charset=utf-8",
    ]);
    const lines = sitemap.body.split("\n");
    expect(lines[0]).toBe(`${PUBLIC}/`);
    expect(lines).toContain(`${PUBLIC}/records/${shown}`);
    expect(lines).not.toContain(`${PUBLIC}/records/${gone}`);
    const listed = lines.filter((l) => l.startsWith(`${PUBLIC}/records/`));
    expect(listed).toEqual([...listed].sort());
    expect((await get("/sitemap.txt", undefined, "localhost")).statusCode).toBe(404);
    expect((await get("/robots.txt", undefined, "localhost")).statusCode).toBe(404);
    const page = await get("/no-such-page", BROWSER);
    expect(page.body).not.toContain('name="robots"');
    expect(page.body).toContain('<meta property="og:site_name"');
    const current = await w.service.readSiteSearch(as, w.a1);
    if (!current.ok) throw new Error("no settings");
    ok(
      await w.service.saveSiteSearch(
        as,
        w.a1,
        { indexing: "ask_not", description: "An invented <harbour> archive." },
        { expectedVersion: current.value.version },
      ),
    );
    const robots = await get("/robots.txt");
    expect(robots.body).toContain("Disallow: /records/*/files/\n");
    expect(robots.body).not.toContain("Sitemap:");
    expect((await get("/sitemap.txt")).statusCode).toBe(404);
    expect(robots.body).not.toMatch(/^Disallow: \/$/m);
    const after = await get("/no-such-page", BROWSER);
    expect(after.body).toContain('<meta name="robots" content="noindex" />');
    expect(after.body).toContain(
      '<meta name="description" content="An invented &lt;harbour&gt; archive." />',
    );
    // Back to the defaults for the other tests.
    ok(
      await w.service.saveSiteSearch(
        as,
        w.a1,
        { indexing: "allow", description: "" },
        { expectedVersion: current.value.version + 1 },
      ),
    );
    expect((await get("/robots.txt")).body).toContain("Sitemap:");
    expect((await get("/sitemap.txt")).statusCode).toBe(200);
  });
});

describe("a sitemap past one file's limit (S-440c)", () => {
  it("is an index of its parts, each record in one of them, a withdrawn one in none", async () => {
    const made: string[] = [];
    for (let n = 0; n < 6; n++) {
      const { id } = await makeObject(w, w.a, w.a1, `An invented big-site lamp ${String(n)}`);
      await publishAs(w, w.a, id);
      made.push(id);
    }
    const draft = (await makeObject(w, w.a, w.a1, "An invented unpublished lamp")).id;
    await writeOaiStamps(
      w.db,
      w.a,
      w.a1,
      new Map([...made, draft].map((id) => [id, "e".repeat(64)])),
    );
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const big = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: publicPages({
        db: reader,
        sites,
        listDb: w.db,
        cardCopies: true,
        sitemapLimits: { whole: 5, part: 2 },
      }).routes,
    });
    const ask = (url: string) => big.inject({ method: "GET", url, headers: { host: "127.0.0.1" } });
    try {
      const index = await ask("/sitemap.xml");
      expect([index.statusCode, index.headers["content-type"]]).toEqual([
        200,
        "application/xml; charset=utf-8",
      ]);
      expect(index.body).toContain("<sitemapindex ");
      const parts = [...index.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");
      expect(parts.length).toBeGreaterThanOrEqual(4);
      expect(parts[0]).toBe(`${PUBLIC}/sitemap.xml?part=1`);
      const listed: string[] = [];
      for (const [n, part] of parts.entries()) {
        const answer = await ask(part.slice(PUBLIC.length));
        expect(answer.statusCode, part).toBe(200);
        expect(answer.body).toContain("<urlset ");
        const urls = [...answer.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");
        // The home page and the site's pages in the first, no record.
        expect(urls.includes(`${PUBLIC}/`)).toBe(n === 0);
        expect(urls.some((u) => u.includes("/records/"))).toBe(n > 0 && urls.length > 0);
        listed.push(...urls);
      }
      expect(new Set(listed).size).toBe(listed.length);
      for (const id of made) expect(listed).toContain(`${PUBLIC}/records/${id}`);
      expect(listed).not.toContain(`${PUBLIC}/records/${draft}`);
      // No part past the last, nor any that isn't a number: not found, so nothing to keep.
      for (const bad of [String(parts.length + 1), "0", "-1", "1.5", "x", "99999", ""]) {
        expect((await ask(`/sitemap.xml?part=${bad}`)).statusCode, bad).toBe(404);
      }
      // The text format has no index: it sends on to the XML one.
      const text = await ask("/sitemap.txt");
      expect(text.statusCode).toBeGreaterThanOrEqual(300);
      expect(text.statusCode).toBeLessThan(400);
      expect(text.headers.location).toBe("/sitemap.xml");
      // One withdrawn since is in no part at once.
      const [gone = ""] = made;
      const as = { organizationId: w.a, actor: actorOf(w.root) };
      const now = ok(await w.service.readRecord(as, gone as never));
      ok(await w.service.withdraw(as, gone as never, { expectedVersion: now.version }));
      for (const part of parts) {
        expect((await ask(part.slice(PUBLIC.length))).body).not.toContain(gone);
      }
    } finally {
      await big.close();
    }
    // A site within one file has no parts.
    expect((await get("/sitemap.xml?part=1")).statusCode).toBe(404);
    expect((await get("/sitemap.xml")).body).toContain("<urlset ");
  });

  it("gives its own pages as many parts as they need, each page once (T-208b)", async () => {
    await clearSitePages(w.db, w.a1);
    await fillSite(
      w.db,
      { organizationId: w.a, siteId: w.a1, by: w.root },
      { pages: 7, exhibits: 0 },
    );
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const big = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: publicPages({
        db: reader,
        sites,
        listDb: w.db,
        sitemapLimits: { whole: 5, part: 3 },
      }).routes,
    });
    const urlsOf = async (url: string) => {
      const answer = await big.inject({ method: "GET", url, headers: { host: "127.0.0.1" } });
      expect(answer.statusCode, url).toBe(200);
      return [...answer.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");
    };
    try {
      const parts = await urlsOf("/sitemap.xml");
      const listed: string[][] = [];
      for (const part of parts) listed.push(await urlsOf(part.slice(PUBLIC.length)));
      expect(listed.slice(0, 3)).toEqual([
        [`${PUBLIC}/`, `${PUBLIC}/p/1`, `${PUBLIC}/p/2`, `${PUBLIC}/p/3`],
        [`${PUBLIC}/p/4`, `${PUBLIC}/p/5`, `${PUBLIC}/p/6`],
        [`${PUBLIC}/p/7`],
      ]);
      expect(
        listed
          .slice(3)
          .flat()
          .every((u) => u.includes("/records/")),
      ).toBe(true);
      expect(new Set(listed.flat()).size).toBe(listed.flat().length);
    } finally {
      await big.close();
      await clearSitePages(w.db, w.a1);
    }
  });
});

describe("the XML sitemap's last-changed days (S-440d)", () => {
  const dayOf = async (id: string) => {
    const rows = await w.db.rows<{ day: string }>(sql`
      SELECT to_char(day, 'YYYY-MM-DD') AS day FROM public.sitemap_days
      WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid AND item_id = ${id}::uuid`);
    return rows[0]?.day;
  };
  const today = async () => {
    const rows = await w.db.rows<{ day: string }>(sql`
      SELECT to_char((clock_timestamp() AT TIME ZONE o.time_zone)::date, 'YYYY-MM-DD') AS day
      FROM public.organizations o WHERE o.id = ${w.a}::uuid`);
    return rows[0]?.day ?? "";
  };

  it("moves a record's day only when its public page changes, day only, in the organization's time zone", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const one = (await makeObject(w, w.a, w.a1, "An invented lastmod lantern")).id;
    await publishAs(w, w.a, one);
    await writeOaiStamps(w.db, w.a, w.a1, new Map([[one, "e".repeat(64)]]));
    // Seen for the first time: the day of its datestamp (when first shown).
    await w.db.execute(sql`
      UPDATE public.oai_datestamps SET stamp = '2026-03-04T12:00:00.000Z'
      WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid AND record_id = ${one}::uuid`);
    expect(
      await writeSitemapDays(w.db, w.a, w.a1, new Map([[one, "1".repeat(64)]])),
    ).toBeGreaterThan(0);
    expect(await dayOf(one)).toBe("2026-03-04");
    // The same public page again (a recount, a staff-only edit): no move.
    expect(await writeSitemapDays(w.db, w.a, w.a1, new Map([[one, "1".repeat(64)]]))).toBe(0);
    expect(await dayOf(one)).toBe("2026-03-04");
    // What its page shows changed: today, in the organization's time zone.
    await w.db.execute(
      sql`UPDATE public.organizations SET time_zone = 'Pacific/Kiritimati' WHERE id = ${w.a}::uuid`,
    );
    try {
      await writeSitemapDays(w.db, w.a, w.a1, new Map([[one, "2".repeat(64)]]));
      expect(await dayOf(one)).toBe(await today());
    } finally {
      await w.db.execute(
        sql`UPDATE public.organizations SET time_zone = 'UTC' WHERE id = ${w.a}::uuid`,
      );
    }
    // The XML sitemap shows the day, no time of day; robots.txt names it.
    const xml = await get("/sitemap.xml");
    expect([xml.statusCode, xml.headers["content-type"]]).toEqual([
      200,
      "application/xml; charset=utf-8",
    ]);
    expect(xml.headers["x-content-type-options"]).toBe("nosniff");
    expect(xml.body).toMatch(
      new RegExp(
        `<url><loc>${PUBLIC}/records/${one}</loc><lastmod>\\d{4}-\\d{2}-\\d{2}</lastmod></url>`,
      ),
    );
    expect(xml.body).not.toMatch(/T\d{2}:/);
    expect(xml.body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset')).toBe(true);
    // No longer shown: its row goes, so one that comes back takes a new day.
    await writeSitemapDays(w.db, w.a, w.a1, new Map());
    expect(await dayOf(one)).toBeUndefined();
    // Withdrawn: it leaves the XML sitemap at once, as the text one.
    await writeSitemapDays(w.db, w.a, w.a1, new Map([[one, "2".repeat(64)]]));
    const now = ok(await w.service.readRecord(as, one as never));
    ok(await w.service.withdraw(as, one as never, { expectedVersion: now.version }));
    expect((await get("/sitemap.xml")).body).not.toContain(`/records/${one}<`);
  });

  it("moves an item's day when a scan its page shows is added, changed or withdrawn (S-601)", async () => {
    const item = (await makeObject(w, w.a, w.a1, "An invented scanned lantern")).id;
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-sitemap-scan",
        organizationId: w.a,
        label: "t-sitemap-scan",
        appliesTo: ["digital_asset"],
        fields: [
          {
            key: "rights",
            label: "rights",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public" as const,
            inherited: false,
          },
        ],
      }),
    );
    const scan = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      mediaType: "image/png",
      title: "An invented scanned lantern, scan",
      templateKey: "t-sitemap-scan",
      fields: { rights: { uri: INC } },
      represents: item,
    });
    const old = async () =>
      w.db.execute(sql`
        UPDATE public.sitemap_days SET day = '2026-01-02'
        WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid AND item_id = ${item}::uuid`);
    const itemPrint = "4".repeat(64);
    await writeSitemapDays(w.db, w.a, w.a1, new Map([[item, itemPrint]]));
    await old();
    // The scan shown on the site: the item's own output is unchanged, its page isn't.
    await writeSitemapDays(
      w.db,
      w.a,
      w.a1,
      new Map([
        [item, itemPrint],
        [scan, "5".repeat(64)],
      ]),
    );
    expect(await dayOf(item)).toBe(await today());
    await old();
    // The same scan again: no move.
    await writeSitemapDays(
      w.db,
      w.a,
      w.a1,
      new Map([
        [item, itemPrint],
        [scan, "5".repeat(64)],
      ]),
    );
    expect(await dayOf(item)).toBe("2026-01-02");
    // The scan changed: the item moves.
    await writeSitemapDays(
      w.db,
      w.a,
      w.a1,
      new Map([
        [item, itemPrint],
        [scan, "6".repeat(64)],
      ]),
    );
    expect(await dayOf(item)).toBe(await today());
    await old();
    // The scan withdrawn (no longer shown): the item moves.
    await writeSitemapDays(w.db, w.a, w.a1, new Map([[item, itemPrint]]));
    expect(await dayOf(item)).toBe(await today());
  });

  it("gives a live page the day its live version was published, kept while it is unchanged", async () => {
    const page = "0b0e0c4a-2222-4333-8444-555566667777";
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
    const pages = {
      pages: [{ id: page, title: "Invented visit", address: "/invented-visit", blocks: [] }],
    };
    ok(
      await w.service.saveSitePagesDraft(as, w.a1, pages, {
        expectedVersion: draft.pages?.version ?? 0,
      }),
    );
    ok(await w.service.publishSiteDesign(as, w.a1, { only: ["pages"] }));
    await writeSitemapDays(w.db, w.a, w.a1, new Map());
    expect(await dayOf(page)).toBe(await today());
    await w.db.execute(sql`
      UPDATE public.sitemap_days SET day = '2026-01-02'
      WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid AND item_id = ${page}::uuid`);
    expect(await writeSitemapDays(w.db, w.a, w.a1, new Map())).toBe(0);
    expect(await dayOf(page)).toBe("2026-01-02");
  });
});

describe("how long a site's look is kept (S-113)", () => {
  const rename = (name: string) =>
    w.db.execute(sql`UPDATE public.sites SET name = ${name} WHERE id = ${w.a1}::uuid`);

  async function serverKeeping(lookCacheMs: number | undefined) {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const pages = publicPages({
      db: reader,
      sites,
      ...(lookCacheMs === undefined ? {} : { lookCacheMs }),
    });
    return buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: pages.routes,
      notFoundPage: pages.notFoundPage,
    });
  }
  const page = (on: FastifyInstance) =>
    on.inject({
      method: "GET",
      url: "/no-such-page",
      headers: { host: "127.0.0.1", accept: "text/html" },
    });

  it("reads the look every time unless told to keep it", async () => {
    const on = await serverKeeping(undefined);
    try {
      await rename("Invented name one");
      expect((await page(on)).body).toContain("Invented name one");
      await rename("Invented name two");
      expect((await page(on)).body).toContain("Invented name two");
    } finally {
      await on.close();
    }
  });

  it("answers a page, its stylesheet and what follows from one read, and shows a change once the time is up", async () => {
    // Long enough that a busy machine still asks inside the time.
    const on = await serverKeeping(3_000);
    try {
      await rename("Invented name three");
      const first = await page(on);
      expect(first.body).toContain("Invented name three");
      // Changed in the database: requests inside the time still get the look as read.
      await rename("Invented name four");
      const css = await on.inject({
        method: "GET",
        url: "/site.css",
        headers: { host: "127.0.0.1" },
      });
      expect(css.statusCode).toBe(200);
      expect((await page(on)).body).toContain("Invented name three");
      // Only the kept look answered them: the public reader made no further read.
      await new Promise((resolve) => setTimeout(resolve, 3_100));
      expect((await page(on)).body).toContain("Invented name four");
    } finally {
      await on.close();
      await rename("Invented <Harbour> & Society");
    }
  });

  it("a burst of pages costs one read of the look where it cost one each (the measure)", async () => {
    // Every use of the public reader's pool, counted.
    const counted = (db: Database) => {
      let uses = 0;
      const proxy = new Proxy(db, {
        get(target, prop, receiver) {
          const value: unknown = Reflect.get(target, prop, receiver);
          if (typeof value !== "function") return value;
          return (...args: unknown[]) => {
            if (prop === "rows" || prop === "execute" || prop === "transaction") uses++;
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        },
      });
      return { db: proxy, uses: () => uses };
    };
    const burst = async (lookCacheMs: number) => {
      const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
      const pool = counted(reader);
      const pages = publicPages({ db: pool.db, sites, lookCacheMs });
      const on = await buildServer({
        env: { OCULUS_ORIGINS: PUBLIC },
        logger: false,
        routes: pages.routes,
        notFoundPage: pages.notFoundPage,
      });
      try {
        const before = pool.uses();
        for (let i = 0; i < 20; i++) {
          const reply = await on.inject({
            method: "GET",
            url: `/no-such-page-${String(i)}`,
            headers: { host: "127.0.0.1", accept: "text/html" },
          });
          expect(reply.statusCode).toBe(404);
          const css = await on.inject({
            method: "GET",
            url: "/site.css",
            headers: { host: "127.0.0.1" },
          });
          expect(css.statusCode).toBe(200);
        }
        return pool.uses() - before;
      } finally {
        await on.close();
      }
    };
    const every = await burst(0);
    const kept = await burst(10_000);
    // Forty requests: forty reads of the look before, one with the look kept.
    // An unknown path also looks for one of the site's own pages (T-084d3)
    // and a redirect (T-088a), whatever the look's keeping: those reads are
    // in both counts, so the look's saving is the difference.
    expect(every).toBeGreaterThanOrEqual(40);
    expect(every - kept).toBeGreaterThanOrEqual(39);
    expect(kept).toBeGreaterThanOrEqual(1);
  });

  it("never keeps a look longer than the longest time allowed, whatever it is told", () => {
    expect(MAX_LOOK_CACHE_MS).toBeLessThanOrEqual(10_000);
    expect(PUBLIC_LOOK_CACHE_MS).toBeLessThanOrEqual(MAX_LOOK_CACHE_MS);
    for (const [given, ms] of [
      [{}, PUBLIC_LOOK_CACHE_MS],
      [{ OCULUS_PUBLIC_LOOK_CACHE_MS: "" }, PUBLIC_LOOK_CACHE_MS],
      [{ OCULUS_PUBLIC_LOOK_CACHE_MS: "0" }, 0],
      [{ OCULUS_PUBLIC_LOOK_CACHE_MS: " 500 " }, 500],
      [{ OCULUS_PUBLIC_LOOK_CACHE_MS: "10000" }, 10_000],
    ] as const) {
      expect([given, lookCacheFromEnv(given)]).toEqual([given, ms]);
    }
    for (const bad of ["10001", "-1", "1.5", "2s", "on", "00", "999999"]) {
      expect(() => lookCacheFromEnv({ OCULUS_PUBLIC_LOOK_CACHE_MS: bad })).toThrow(
        /OCULUS_PUBLIC_LOOK_CACHE_MS must be a whole number of milliseconds from 0 to 10000/,
      );
    }
  });
});

// Last: it replaces the server the tests above use.
describe("the public pages' limit", () => {
  it("counts against the same per-client limit as record reads", async () => {
    // The files folder has one server at a time: this one takes the place of the first.
    await app.close();
    const limited = await buildAdminServer({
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
      publicRateLimits: { public: 4 },
    });
    app = limited;
    {
      const ask = (url: string, accept?: string) =>
        limited.inject({
          method: "GET",
          url,
          headers: { host: "127.0.0.1", ...(accept === undefined ? {} : { accept }) },
        });
      const missing = "/records/00000000-0000-4000-8000-000000000001";
      // Two record reads, a page and the stylesheet: four of the four.
      expect((await ask(missing)).statusCode).toBe(404);
      expect((await ask(missing)).statusCode).toBe(404);
      const page = await ask("/no-such-page", BROWSER);
      expect(page.body.startsWith("<!doctype html>")).toBe(true);
      expect((await ask("/site.css")).statusCode).toBe(200);
      // Past it: record reads and the stylesheet are braked, and so is any
      // other path: since S-412 the gate looks at the limit before it reads
      // the site's access (it was the plain 404 page before, after that read).
      expect((await ask(missing)).statusCode).toBe(429);
      expect((await ask("/site.css")).statusCode).toBe(429);
      const after = await ask("/no-such-page", BROWSER);
      expect([after.statusCode, after.json()]).toEqual([429, { error: "rate_limited" }]);
    }
  });
});
