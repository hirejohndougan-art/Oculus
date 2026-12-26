// Pages, headers and footers of Blueprint's editor on the public host over
// the server (T-199e, D-634): drawn by core's engine with nothing inline,
// Oculus's own widgets as the blocks they stand for, links and pictures only
// where they may be shown, and the styles, masks and patterns served from
// the site itself. Every name is invented.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId } from "@oculus/core";

import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  writeOaiStamps,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { isSharedStaticPath } from "./static-cache.js";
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
  readerRole = `oculus_t199_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t199-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t199-files-"));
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

const PAGE = "2e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5c";
const UNDER = "4e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5c";
const SHARED = "5e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5c";
const HOME = "3e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5c";
const widget = (id: string, widgetType: string, settings: object) => ({
  id,
  elType: "widget",
  widgetType,
  settings,
});
const box = (id: string, elements: object[], settings: object = {}) => ({
  id,
  elType: "container",
  settings,
  elements,
});

describe("a page of Blueprint's editor on the public site, over the server", () => {
  let shown = "";
  let hidden = "";
  let page = "";

  beforeAll(async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-asset",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    shown = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      mediaType: "image/png",
      title: "An invented public lamp",
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
    await publishAs(w, w.a, shown);
    hidden = (await makeObject(w, w.a, w.a1, "An invented draft lamp")).id;
    // The site's listing pass, which "Recently added" reads.
    await writeOaiStamps(w.db, w.a, w.a1, new Map([[shown, "3".padStart(64, "0")]]));
    ok(
      await w.service.saveSitePagesDraft(
        as,
        w.a1,
        {
          globals: [
            {
              id: SHARED,
              name: "Note",
              blocks: [{ type: "heading", level: 2, text: "A shared note" }],
            },
          ],
          pages: [
            {
              id: UNDER,
              title: "Parking & buses",
              address: "/visit/parking",
              blocks: [],
              blueprint: {
                v: 1,
                elements: [
                  box("un", [
                    widget("bc", "breadcrumbs", {}),
                    widget("sm", "sitemap", { sections: [{ _id: "s1", title: "Pages" }] }),
                    widget("vd", "video", {
                      address: "https://youtu.be/dQw4w9WgXcQ",
                      title: "The depot <1902>",
                    }),
                    widget("ch", "chart", {
                      title: "Visitors",
                      labels: "2025, 2026",
                      datasets: [{ _id: "d1", label: "Visits", values: "1200, 1500" }],
                    }),
                    widget("up", "back-to-top", {}),
                    widget("gb", "oculus-block", { block: { type: "global", globalId: SHARED } }),
                  ]),
                ],
              },
            },
            {
              id: HOME,
              title: "Home",
              address: "/",
              blocks: [],
              blueprint: { v: 1, elements: [] },
            },
            {
              id: PAGE,
              title: "Visit",
              address: "/visit",
              blocks: [],
              blueprint: {
                v: 1,
                elements: [
                  box(
                    "top",
                    [
                      widget("h1", "heading", {
                        title: "Hours <now>",
                        title_color: "globals/link",
                        link: { link: { type: "record", recordId: shown } },
                      }),
                      widget("t1", "text-editor", {
                        editor: [
                          {
                            type: "paragraph",
                            runs: [
                              { text: "See " },
                              { text: "one", link: { type: "record", recordId: shown } },
                              { text: " and " },
                              { text: "two", link: { type: "record", recordId: hidden } },
                            ],
                          },
                        ],
                      }),
                      widget("i1", "image", { image: { recordId: hidden, alt: "A draft lamp" } }),
                      widget("b1", "button-group", {
                        buttons: [
                          {
                            _id: "a1",
                            text: "Home",
                            link: { link: { type: "page", pageId: HOME } },
                          },
                          {
                            _id: "a2",
                            text: "Draft",
                            link: { link: { type: "record", recordId: hidden } },
                          },
                        ],
                      }),
                      widget("s1", "search-form", {}),
                      widget("r1", "recently-added", { heading: "Just in", count: 3 }),
                      widget("d1", "divider", {}),
                      widget("sh", "share-buttons", {
                        networks: [{ _id: "n1", network: "facebook" }],
                      }),
                    ],
                    { padding: { top: 20, right: 20, bottom: 20, left: 20, unit: "px" } },
                  ),
                ],
              },
            },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await w.service.saveSiteHeaderFooterDraft(
        as,
        w.a1,
        {
          header: {
            blocks: [],
            blueprint: {
              v: 1,
              elements: [
                box("hd", [
                  widget("lg", "site-logo", {}),
                  widget("mn", "nav-menu", { menu: "main" }),
                  widget("hh", "heading", { title: "Since 1909", tag: "p" }),
                ]),
              ],
            },
          },
          footer: {
            blocks: [],
            blueprint: {
              v: 1,
              elements: [box("ft", [widget("fh", "heading", { title: "Find us" })])],
            },
          },
        },
        { expectedVersion: 0 },
      ),
    );
    const publishing = await w.service.publishSiteDesign(as, w.a1);
    if (!publishing.ok) {
      // Warnings (a page with no picture, say) are confirmed as a person would.
      const confirm = publishing.issues.flatMap((i) =>
        i.code === "needs_confirmation" ? [{ code: i.path[1], key: i.path[2] }] : [],
      );
      expect(publishing.issues.map((i) => i.code)).toEqual(confirm.map(() => "needs_confirmation"));
      ok(await w.service.publishSiteDesign(as, w.a1, { confirm }));
    }
    const reply = await get("/visit", BROWSER);
    expect(reply.statusCode).toBe(200);
    page = reply.body;
  }, 60_000);

  it("draws the widgets with every word escaped and nothing inline", () => {
    expect(page).toContain("Hours &lt;now&gt;");
    expect(page).toContain('<main id="main" class="blueprint-page"');
    expect(page).not.toMatch(/ style="|<style|<script(?! [^>]*src=)|javascript:/);
    expect(page).not.toMatch(/data-id=|bpb-editor/);
  });

  it("follows the public rules for links and pictures", () => {
    expect(page).toContain(`href="/records/${shown}"`);
    expect(page).not.toContain(hidden);
    expect(page).not.toContain("A draft lamp");
    expect(page).toMatch(/<a [^>]*href="\/"[^>]*>.*?Home/s);
  });

  it("shares the page's whole address", () => {
    expect(page).toContain(encodeURIComponent(`${PUBLIC}/visit`));
    expect(page).toContain("Share on Facebook");
  });

  it("says where a page is, lists the site's pages, and shows a shared block", async () => {
    const reply = await get("/visit/parking", BROWSER);
    expect(reply.statusCode).toBe(200);
    expect(reply.body).toMatch(/bpb-breadcrumbs__link" href="\/visit">Visit</);
    expect(reply.body).toMatch(/aria-current="page">Parking &amp; buses</);
    expect(reply.body).toMatch(/bpb-sitemap__link" href="\/visit\/parking">Parking &amp; buses</);
    expect(reply.body).toContain("A shared note");
  });

  it("plays a video from its own player only, and draws a chart with no script (T-200e)", async () => {
    const reply = await get("/visit/parking", BROWSER);
    expect(reply.body).toContain("Play the video: The depot &lt;1902&gt;");
    expect(reply.headers["content-security-policy"]).toContain("https://www.youtube-nocookie.com");
    expect(reply.body).toContain('aria-label="Chart: Visitors"');
    expect(reply.body).toContain('<th scope="row">2026</th><td>1,500</td>');
    expect(reply.body).toContain('aria-label="Back to top"');
    expect(reply.body).not.toMatch(/ style="|<style|<script(?! [^>]*src=)/);
    // A page without one frames nothing.
    const plain = await get("/visit", BROWSER);
    expect(plain.headers["content-security-policy"]).not.toContain("youtube");
  });

  it("draws Oculus's own widgets as their blocks", () => {
    expect(page).toContain("<h2>Just in</h2>");
    expect(page).toContain("An invented public lamp");
    expect(page).toContain('action="/search"');
  });

  it("draws a header and footer, with the logo and one Menu button", () => {
    const header = page.slice(page.indexOf("<header"), page.indexOf("</header>"));
    expect(header).toContain("site-header-bp");
    expect(header).toContain("Invented &lt;Harbour&gt; &amp; Society");
    expect(header.match(/id="menu-toggle"/g)).toHaveLength(1);
    expect(header).toContain("Since 1909");
    const footer = page.slice(page.indexOf("<footer"));
    expect(footer).toContain("Find us");
    expect(footer).not.toContain("menu-toggle");
  });

  it("serves the styles it names, and the masks and patterns they name", async () => {
    const links = [...page.matchAll(/<link rel="stylesheet" href="([^"]+)"/gs)].map(
      (m) => m[1] ?? "",
    );
    const others = [...page.matchAll(/href="(\/site\/blueprint\.css[^"]*)"/g)].map(
      (m) => m[1] ?? "",
    );
    const own = links.find((l) => l.includes("page-styles")) ?? "";
    expect(own).toContain(`${PAGE}.css?v=`);
    const css = await get(own);
    expect(css.statusCode).toBe(200);
    expect(css.headers["content-type"]).toContain("text/css");
    expect(css.body).toContain(".bpb-el-h1");
    expect(css.body).toContain("var(--bpb-c-link)");
    const shared = await get(others[0] ?? "");
    expect(shared.statusCode).toBe(200);
    expect(shared.body).toContain("--bpb-c-accent:#");
    expect(shared.body).toContain(".bpb-el-hd");
    const files = [
      ...new Set([...shared.body.matchAll(/url\("?([^")]+)"?\)/g)].map((m) => m[1] ?? "")),
    ];
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      expect(file).toMatch(/^\/site\/blueprint\/[a-z-]+\.svg$/);
      const reply = await get(file);
      expect(reply.statusCode, file).toBe(200);
      expect(reply.headers["content-type"]).toContain("image/svg+xml");
    }
    expect((await get("/site/blueprint/constructor.svg")).statusCode).toBe(404);
    // Kept by the web server and open on a locked site's own pages, as the site's other styles are.
    expect(isSharedStaticPath("/site/blueprint.css")).toBe(true);
    expect(files.every((file) => isSharedStaticPath(file))).toBe(true);
  });

  describe("the page builder's preview of Oculus's own widgets", () => {
    const preview = async (user: World["root"], body: object, siteId: string = w.a1) => {
      const { token } = await fullSession(w.db, user, w.a);
      const reply = await app.inject({
        method: "POST",
        url: `/api/sites/${siteId}/builder-preview`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        },
        payload: body,
      });
      return { status: reply.statusCode, json: reply.json<Record<string, string>>() };
    };

    const record = (recordId: string) => ({ link: { type: "record", recordId } });

    it("draws unsaved widgets as the public page would, and stores nothing", async () => {
      const before = await w.service.readSiteDesignDraft(
        { organizationId: w.a, actor: actorOf(w.root) },
        w.a1,
      );
      const drawn = await preview(w.root, {
        part: "page",
        elements: [
          box("own", [
            widget("own0", "recently-added", { heading: "Fresh", count: 2 }),
            widget("own1", "image", { image: { recordId: hidden, alt: "A draft lamp" } }),
            widget("own2", "site-form", { kind: "contact" }),
            widget("own3", "featured-record", { record: record(shown), caption: "Lit <1909>" }),
            widget("own4", "featured-record", { record: record(hidden) }),
            widget("own5", "arrivals-board", { heading: "Just landed" }),
            widget("own6", "random-items", { heading: "By chance", count: 2 }),
            widget("own7", "collection-items", {}),
          ]),
        ],
      });
      expect(drawn.status).toBe(200);
      expect(drawn.json.html).toContain("<h2>Fresh</h2>");
      expect(drawn.json.html).toContain("An invented public lamp");
      expect(drawn.json.html).toContain("Your name");
      expect(drawn.json.html).not.toContain("A draft lamp");
      expect(drawn.json.html).toContain("Lit &lt;1909&gt;");
      expect(drawn.json.html).toContain(`href="/records/${shown}"`);
      expect(drawn.json.html).not.toContain(hidden);
      for (const heading of ["Just landed", "By chance"])
        expect(drawn.json.html).toContain(`<h2>${heading}</h2>`);
      expect(drawn.json.css).toContain("main{max-width");
      expect(drawn.json.look).toHaveProperty("colors.accent");
      expect(
        await w.service.readSiteDesignDraft({ organizationId: w.a, actor: actorOf(w.root) }, w.a1),
      ).toEqual(before);
    });

    it("draws a header's logo and menu", async () => {
      const drawn = await preview(w.root, {
        part: "header",
        elements: [box("own", [widget("own0", "site-logo", {}), widget("own1", "nav-menu", {})])],
      });
      expect(drawn.json.html).toContain('class="site-brand"');
      expect(drawn.json.html).toContain('href="/browse"');
    });

    it("draws an exhibit's own header with its name, its menu and the link back (T-207d)", async () => {
      const as = { organizationId: w.a, actor: actorOf(w.root) };
      const [cover, show, first] = [randomUUID(), randomUUID(), randomUUID()];
      const saved = await w.service.saveSitePageChanges(as, w.a1, {
        pages: [
          { id: cover, title: "Wicks", address: "/invented-wicks", blocks: [] },
          { id: first, title: "Trimming", address: "/invented-wicks/trimming", blocks: [] },
        ],
        exhibits: [{ id: show, title: "Invented & wicks", coverPageId: cover, pageIds: [first] }],
        versions: { [cover]: 0, [first]: 0, [show]: 0 },
      });
      expect(saved.ok ? [] : saved.issues).toEqual([]);
      const elements = [
        box("own", [
          widget("own0", "site-logo", {}),
          widget("own1", "nav-menu", {}),
          widget("own2", "site-link", { label: "To the archive" }),
        ]),
      ];
      const drawn = await preview(w.root, { part: "header", elements, exhibit: show });
      expect(drawn.status).toBe(200);
      expect(drawn.json.html).toContain("Invented &amp; wicks</a>");
      expect(drawn.json.html).toContain(">To the archive</a");
      // Its menu leads to its pages, though none is published.
      expect(drawn.json.html).toContain('href="/invented-wicks/trimming"');
      expect(drawn.json.html).not.toContain('href="/browse"');
      // The site's own header has no such link, and only a header is an exhibit's.
      expect((await preview(w.root, { part: "header", elements })).status).toBe(422);
      expect((await preview(w.root, { part: "page", elements: [], exhibit: show })).status).toBe(
        400,
      );
      expect((await preview(w.root, { part: "header", elements, exhibit: cover })).status).toBe(
        404,
      );
      expect((await preview(w.cataloger, { part: "header", elements, exhibit: show })).status).toBe(
        404,
      );
    });

    it("refuses what a page may not hold, and people who may not change the design", async () => {
      const bad = { part: "page", elements: [box("own", [widget("x", "html", { code: "<b>" })])] };
      expect((await preview(w.root, bad)).status).toBe(422);
      expect((await preview(w.root, { part: "page", elements: "x" })).status).toBe(400);
      expect((await preview(w.cataloger, { part: "page", elements: [] })).status).toBe(404);
    });
  });

  it("moves a whole site to this format, for its managers only (T-199g)", async () => {
    const move = async (user: World["root"], body: object = {}) => {
      const { token } = await fullSession(w.db, user, w.a);
      return app.inject({
        method: "POST",
        url: `/api/sites/${w.a2}/design/to-blueprint`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        },
        payload: body,
      });
    };
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const blocks = [{ type: "text", paragraphs: ["An invented page."] }];
    ok(
      await w.service.saveSitePagesDraft(
        as,
        w.a2,
        { pages: [{ id: PAGE, title: "Old", address: "/old", blocks }] },
        { expectedVersion: 0 },
      ),
    );
    ok(await w.service.publishSiteDesign(as, w.a2));
    expect((await move(w.cataloger)).statusCode).toBe(404);
    expect((await move(w.root, { all: true })).statusCode).toBe(422);
    const done = await move(w.root);
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({ pages: 1, kept: [] });
    const pages = ok(await w.service.readSitePages(as, w.a2)).pages.pages;
    expect(pages[0]).toMatchObject({ title: "Old", blocks: [] });
    expect(JSON.stringify(pages[0]?.blueprint)).toContain("An invented page.");
    // A second time there is nothing left to do.
    expect((await move(w.root)).json()).toMatchObject({ pages: 0 });
  });
});
