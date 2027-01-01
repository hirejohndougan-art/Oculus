// A site's own pages and its menus on its public host (T-084d3, D-159,
// D-161, migration 0159) through the real admin server: a live page drawn
// at its address with every value as text; the menus in the banner and the
// footer; a link to a record shown only while the record is public on the
// site, a link to a page only while the page is live; drafts never shown;
// every other path the same page-not-found page. Every name and record is
// invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId } from "@oculus/core";
import {
  checkPublicReaderConnection,
  grantPublicReaderRole,
  insertTemplateVersion,
  openDatabase,
  SITE_NEWS_LIST_LIMIT,
  sql,
  writeOaiStamps,
  writePublicSearchDocuments,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  createInProcessRenderer,
  makeWantedThumbnails,
  openFileStore,
  thumbnailAdjustKeyOf,
} from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { clearSitePages } from "../../db/src/site-page-parts.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { makeJpeg, pngOf } from "../../service/src/images.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER, FILE_NAME_HEADER } from "./staff-api.js";
import { liveMapAssets } from "./live-map.js";
import { PUBLIC_LOOK_CACHE_MS } from "./public-pages.js";
import {
  INC,
  actorOf,
  field,
  fullSession,
  makeAs,
  makeObject,
  hideStandardPages,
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
  readerRole = `oculus_t084d3_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t084d3-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t084d3-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      // These tests publish a design and read the page at once; how long a
      // look is kept (S-113, two seconds by default) has tests of its own.
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
      OCULUS_FILES_DIR: filesDir,
      // S-258: Oculus reaches the web folder, so cards may be copied there.
      OCULUS_WEB_DIR: dir,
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

const ABOUT = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const VISIT = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
let shown = "";
let hidden = "";

/** Publishes these pages (as the site's only ones) and menus. */
async function publishDesign(pages: unknown, menus: unknown): Promise<void> {
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  if (pages !== undefined) {
    // These tests share a site, and a site keeps its standard pages (T-205a):
    // each starts from a site that has none.
    await clearSitePages(w.db, w.a1);
  }
  const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
  if (pages !== undefined) {
    ok(
      await w.service.saveSitePagesDraft(as, w.a1, pages, {
        expectedVersion: draft.pages?.version ?? 0,
      }),
    );
  }
  if (menus !== undefined) {
    ok(
      await w.service.saveSiteMenusDraft(as, w.a1, menus, {
        expectedVersion: draft.menus?.version ?? 0,
      }),
    );
  }
  ok(await w.service.publishSiteDesign(as, w.a1));
  // Each exhibit is published by itself (T-207b).
  for (const { id } of (pages as { exhibits?: { id: string }[] } | undefined)?.exhibits ?? [])
    ok(await w.service.publishSiteExhibit(as, w.a1, id));
}

describe("a site's own pages and menus on its public host", () => {
  it("draws a live page at its address, its values as text, with the menus", async () => {
    shown = (await makeObject(w, w.a, w.a1, "An invented public lantern")).id;
    await publishAs(w, w.a, shown);
    hidden = (await makeObject(w, w.a, w.a1, "An invented draft lantern")).id;
    // Nothing published yet: the address is the page-not-found page.
    const before = await get("/about", BROWSER);
    expect(before.statusCode).toBe(404);
    await publishDesign(
      {
        pages: [
          {
            id: ABOUT,
            title: "About <us> & more",
            address: "/about",
            blocks: [
              { type: "heading", level: 2, text: "Who we are <b>" },
              { type: "text", paragraphs: ["An invented archive.", "<script>alert(1)</script>"] },
              { type: "image", recordId: shown, description: "A lantern" },
              {
                type: "links",
                items: [
                  { label: "Our lantern", link: { type: "record", recordId: shown } },
                  { label: "A secret lantern", link: { type: "record", recordId: hidden } },
                  { label: "Visit us", link: { type: "page", pageId: VISIT } },
                ],
              },
            ],
          },
          { id: VISIT, title: "Visit", address: "/visit/hours", blocks: [] },
        ],
      },
      {
        main: [
          { label: "About", link: { type: "page", pageId: ABOUT } },
          { label: "Lanterns", link: { type: "search", query: "lantern & lamp" } },
          { label: "Secret", link: { type: "record", recordId: hidden } },
        ],
        footer: [
          {
            label: "Donate",
            link: { type: "url", url: "https://museum.invented-county.org/give?a=1&b=2" },
          },
        ],
      },
    );
    const page = await get("/about", BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-security-policy"]).toContain("default-src 'none'");
    const body = page.body;
    expect(body).toContain("<h1>About &lt;us&gt; &amp; more</h1>");
    expect(body).toContain("<h2>Who we are &lt;b&gt;</h2>");
    expect(body).toContain("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
    expect(body).not.toMatch(/<script/i);
    expect(body).toContain(`href="/records/${shown}"`);
    expect(body).toContain('href="/visit/hours"');
    // A record that isn't public is left out, never named.
    expect(body).not.toContain(hidden);
    expect(body).not.toContain("secret lantern");
    expect(body).not.toContain("Secret");
    // The image block waits for T-084d4.
    expect(body).not.toContain("<img");
    // The menus: main in the banner, footer in the footer.
    expect(body).toContain('<nav class="site-nav" aria-label="Main">');
    expect(body).toContain('href="/about"');
    expect(body).toContain('href="/search?q=lantern%20%26%20lamp"');
    expect(body).toContain('<nav class="site-nav" aria-label="Footer">');
    expect(body).toContain('href="https://museum.invented-county.org/give?a=1&amp;b=2"');
    // Case and a trailing slash don't matter; a query is ignored.
    for (const path of ["/About/", "/ABOUT?x=1", "/visit/hours/"]) {
      expect([path, (await get(path, BROWSER)).statusCode]).toEqual([path, 200]);
    }
    // The menus show on the page-not-found page too, which stays the same everywhere.
    const missing = await get("/no-such-page", BROWSER);
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toContain('aria-label="Main"');
    expect((await get("/visit", BROWSER)).body).toBe(missing.body);
    // A request for data still gets the JSON 404.
    expect((await get("/about", "application/json")).json()).toEqual({ error: "not_found" });
  });

  it("never shows a draft, and stops showing a page once it is taken off", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
    ok(
      await w.service.saveSitePagesDraft(
        as,
        w.a1,
        {
          pages: [
            { id: ABOUT, title: "About", address: "/about", blocks: [] },
            { id: VISIT, title: "Visit", address: "/visit/hours", blocks: [] },
            {
              id: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
              title: "Draft only",
              address: "/draft",
              blocks: [],
            },
          ],
        },
        { expectedVersion: draft.pages?.version ?? 0 },
      ),
    );
    expect((await get("/draft", BROWSER)).statusCode).toBe(404);
    expect((await get("/about", BROWSER)).body).toContain("About &lt;us&gt; &amp; more");
    ok(await w.service.discardSiteDesignDraft(as, w.a1));
    // The menus no longer link to the visiting page, which then goes.
    await publishDesign(
      { pages: [{ id: ABOUT, title: "About", address: "/about", blocks: [] }] },
      { main: [{ label: "About", link: { type: "page", pageId: ABOUT } }], footer: [] },
    );
    expect((await get("/visit/hours", BROWSER)).statusCode).toBe(404);
    expect((await get("/about", BROWSER)).body).toContain("<h1>About</h1>");
  });

  it("reads through a public reader with no table privilege, and nothing of another organization", async () => {
    expect(await checkPublicReaderConnection(reader)).toEqual([]);
    await expect(reader.rows(sql`SELECT * FROM public.site_pages`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(reader.rows(sql`SELECT * FROM public.site_menus`)).rejects.toThrow(
      /permission denied/,
    );
    const rows = await reader.rows<{ page: unknown }>(sql`
      SELECT public.public_site_page(${w.a}::uuid, ${w.b1}::uuid, '/about') AS page`);
    expect(rows).toEqual([{ page: null }]);
    const mine = await reader.rows<{ page: { publicRecords: unknown } | null }>(sql`
      SELECT public.public_site_page(${w.a}::uuid, ${w.a1}::uuid, '/about') AS page`);
    expect(mine[0]?.page?.publicRecords).toEqual([]);
  });
});

describe("standard pages in the menus on the public host (T-205c)", () => {
  const standard = (label: string, page: string) => ({ label, link: { type: "standard", page } });
  const menu = {
    main: [
      standard("Browse", "browse"),
      {
        label: "Explore",
        children: [standard("Our collections", "collections"), standard("Subjects", "subjects")],
      },
      { label: "What's on", children: [standard("News", "news"), standard("Events", "events")] },
      standard("Papers", "newspapers"),
      { label: "About", children: [standard("About us", "about"), standard("Privacy", "privacy")] },
    ],
    footer: [standard("Our privacy", "privacy"), standard("Give", "deed")],
  };
  const PRIVACY = "5d3c5d2e-4c6e-4f80-9bac-1d2e3f4a5b6c";
  const about = { id: ABOUT, title: "About", address: "/about", blocks: [] };
  const privacy = { id: PRIVACY, title: "Secret wording", address: "/privacy", blocks: [] };

  it("link to a page while it is public, and never name one that isn't", async () => {
    await publishDesign(
      { pages: [about, { ...privacy, draft: true }], hidden: ["events", "newspapers"] },
      menu,
    );
    for (const path of ["/about", "/no-such-page", "/browse"]) {
      const { body } = await get(path, BROWSER);
      for (const [label, href] of [
        ["Browse", "/browse"],
        ["Subjects", "/subjects"],
        ["News", "/news"],
        ["About us", "/about"],
        ["Give", "/deed-of-gift"],
      ] as const) {
        expect(body).toContain(`<li><a href="${href}">${label}</a></li>`);
      }
      // Hidden, still a draft, or never made: left out wherever it was.
      for (const gone of ["Events", "Papers", "Our collections", "Privacy", "Our privacy"]) {
        expect([path, gone, body.includes(`>${gone}<`)]).toEqual([path, gone, false]);
      }
      expect(body).not.toMatch(/Secret wording|\/privacy|\/events|\/newspapers|our-collections/);
    }
    expect((await get("/privacy", BROWSER)).statusCode).toBe(404);
    expect((await get("/sitemap.xml")).body).not.toContain("privacy");
  });

  it("take a heading with them once nothing under it is left, and bring it back", async () => {
    await publishDesign({ pages: [about], hidden: ["events", "news"] }, undefined);
    expect((await get("/about", BROWSER)).body).not.toContain("What&#39;s on");
    await publishDesign({ pages: [about, privacy] }, undefined);
    const { body } = await get("/about", BROWSER);
    expect(body).toMatch(/What(&#39;|')s on/);
    expect(body).toContain('<li><a href="/events">Events</a></li>');
    expect(body).toContain('<li><a href="/privacy">Our privacy</a></li>');
    await publishDesign({ pages: [about] }, { main: [], footer: [] });
  });
});

describe("secondary menus on the public host (T-206c, D-1042)", () => {
  const PRIVACY = "5d3c5d2e-4c6e-4f80-9bac-1d2e3f4a5b6c";
  const nav = (id: string, menu: string) => ({
    id,
    elType: "widget",
    widgetType: "nav-menu",
    settings: { menu },
  });
  const row = (...elements: object[]) => ({
    v: 1,
    elements: [{ id: "row", elType: "container", settings: {}, elements }],
  });
  const page = (menu: string) => ({
    id: ABOUT,
    title: "About",
    address: "/about",
    blocks: [],
    blueprint: row(nav("onpage", menu)),
  });
  const more = [
    {
      id: "mresearch1",
      name: "Research <links>",
      items: [
        { label: "Subjects", link: { type: "standard", page: "subjects" } },
        { label: "Our privacy", link: { type: "standard", page: "privacy" } },
        {
          label: "Lamps",
          children: [
            { label: "The lantern", link: { type: "record", recordId: "" } },
            { label: "Events", link: { type: "standard", page: "events" } },
          ],
        },
      ],
    },
    { id: "munplaced1", name: "Never placed", items: [{ label: "Lost", link: { type: "home" } }] },
  ];
  const withLantern = (recordId: string) =>
    JSON.parse(JSON.stringify(more).replace('"recordId":""', `"recordId":"${recordId}"`)) as object;

  it("show in the header, folded into the phone's Menu button, and on a page; hidden things leave them", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const privacy = { id: PRIVACY, title: "Secret wording", address: "/privacy", blocks: [] };
    const hf = ok(await w.service.readSiteDesignDraft(as, w.a1)).headerFooter?.version ?? 0;
    ok(
      await w.service.saveSiteHeaderFooterDraft(
        as,
        w.a1,
        {
          header: {
            blocks: [],
            blueprint: row(
              nav("one", "main"),
              nav("two", "mresearch1"),
              nav("three", "mgonemenu1"),
            ),
          },
          footer: { blocks: [] },
        },
        { expectedVersion: hf },
      ),
    );
    await publishDesign(
      { pages: [page("mresearch1"), { ...privacy, draft: true }], hidden: ["events"] },
      { main: [], footer: [], more: withLantern(hidden) },
    );
    const all = async () => {
      const { body } = await get("/about", BROWSER);
      const at = body.indexOf("<main");
      return { header: body.slice(0, at), main: body.slice(at) };
    };
    const first = await all();
    for (const [where, times] of [
      [first.header, 2],
      [first.main, 1],
    ] as const) {
      // In the header twice: where it is put, and inside the phone's button.
      expect(where.split('aria-label="Research &lt;links&gt;"')).toHaveLength(times + 1);
      expect(where).toContain('<li><a href="/subjects">Subjects</a></li>');
      // A draft page, a record that isn't public, a hidden page and the heading left empty: never named.
      expect(where).not.toMatch(/Our privacy|\/privacy|The lantern|>Events<|Lamps|Secret/);
      expect(where).not.toContain(hidden);
      // Nor a menu nobody placed, or one that is gone.
      expect(where).not.toMatch(/Never placed|>Lost<|mgonemenu1|munplaced1/);
    }
    expect(first.header.match(/id="menu-toggle"/g)).toHaveLength(1);
    expect(first.header).toMatch(/<div class="nav-fold">[\s\S]*Research &lt;links&gt;<\/p>/);
    expect(first.header).toMatch(/<div class="nav-folded">/);

    // Once they are public, they come back by themselves.
    await publishDesign(
      { pages: [page("mresearch1"), privacy] },
      { main: [], footer: [], more: withLantern(shown) },
    );
    const second = await all();
    for (const where of [second.header, second.main]) {
      expect(where).toContain('<li><a href="/privacy">Our privacy</a></li>');
      expect(where).toContain("<summary>Lamps</summary>");
      expect(where).toContain(`<li><a href="/records/${shown}">The lantern</a></li>`);
      expect(where).toContain('<li><a href="/events">Events</a></li>');
    }

    // The menu removed: its elements show nothing, and the pages still open.
    await publishDesign(undefined, { main: [], footer: [] });
    const third = await all();
    expect(third.header + third.main).not.toMatch(/Research|nav-fold|Subjects</);
    expect(third.header).toContain('aria-label="Main"');
    await publishDesign({ pages: [{ ...page("main"), blueprint: row() }] }, undefined);
    const last = ok(await w.service.readSiteDesignDraft(as, w.a1)).headerFooter?.version ?? 0;
    ok(
      await w.service.saveSiteHeaderFooterDraft(
        as,
        w.a1,
        { header: { blocks: [] }, footer: { blocks: [] } },
        { expectedVersion: last },
      ),
    );
    ok(await w.service.publishSiteDesign(as, w.a1, { only: ["header_footer"] }));
  });

  it("are refused when they link to another organization's record", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const refused = await w.service.saveSiteMenusDraft(
      as,
      w.a1,
      { main: [], footer: [], more: withLantern("0b6e4a8e-6f1d-4c3a-9b2e-1d5f7a9c3e21") },
      { expectedVersion: ok(await w.service.readSiteDesignDraft(as, w.a1)).menus?.version ?? 0 },
    );
    expect(refused.ok ? [] : refused.issues.map((i) => [i.code, i.path.join(".")])).toEqual([
      ["unknown_record", "menus.more.0.items.2.children.0.link.recordId"],
    ]);
  });
});

describe("legal pages on the public host (T-088d, D-170)", () => {
  const PRIVACY = "7b3c5d2e-4c6e-4f80-9bac-1d2e3f4a5b6c";
  const ACCESS = "8c4d6e3f-5d7f-4a91-8cbd-2e3f4a5b6c7d";

  it("links every page's footer to each live legal page, in fixed order, and no other", async () => {
    await publishDesign(
      {
        pages: [
          { id: ABOUT, title: "About", address: "/about", blocks: [] },
          {
            id: ACCESS,
            title: "Our <accessibility> statement",
            address: "/accessibility",
            blocks: [{ type: "text", paragraphs: ["Invented wording."] }],
          },
          { id: PRIVACY, title: "Privacy notice", address: "/privacy", blocks: [] },
        ],
      },
      { main: [], footer: [] },
    );
    const legalNav =
      '<nav class="site-nav" aria-label="Legal">\n    <ul>\n      <li><a href="/privacy">Privacy</a></li><li><a href="/accessibility">Accessibility</a></li>\n    </ul>\n  </nav>';
    for (const path of ["/about", "/privacy", "/accessibility", "/no-such-page"]) {
      const page = await get(path, BROWSER);
      expect([path, page.body.includes(legalNav)]).toEqual([path, true]);
      expect(page.body).not.toContain("/terms-of-use");
    }
    const statement = await get("/accessibility", BROWSER);
    expect(statement.statusCode).toBe(200);
    expect(statement.body).toContain("<h1>Our &lt;accessibility&gt; statement</h1>");
  });

  it("never links a legal page that is only in the draft", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
    ok(
      await w.service.saveSitePagesDraft(
        as,
        w.a1,
        {
          pages: [
            { id: ABOUT, title: "About", address: "/about", blocks: [] },
            {
              id: "9d5e7f4a-6e8a-4ba2-9dce-3f4a5b6c7d8e",
              title: "Terms",
              address: "/terms-of-use",
              blocks: [],
            },
            { id: PRIVACY, title: "Privacy notice", address: "/privacy", blocks: [] },
            { id: ACCESS, title: "Accessibility", address: "/accessibility", blocks: [] },
          ],
        },
        { expectedVersion: draft.pages?.version ?? 0 },
      ),
    );
    const page = await get("/about", BROWSER);
    expect(page.body).not.toContain("/terms-of-use");
    expect(page.body).toContain('href="/privacy"');
    ok(await w.service.discardSiteDesignDraft(as, w.a1));
    // A live legal page is a standard page: it can't be taken off (T-205a).
    const refused = await w.service.saveSitePagesDraft(
      as,
      w.a1,
      { pages: [{ id: ABOUT, title: "About", address: "/about", blocks: [] }] },
      { expectedVersion: 0 },
    );
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual([
      "standard_page",
      "standard_page",
    ]);
  });
});

describe("image blocks on the public host (T-084d4)", () => {
  it("draw a public asset's first image, with the block's description, and nothing else", async () => {
    const token = (await fullSession(w.db, w.root, w.a)).token;
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        "t-asset",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    const asset = (title: string) => ({
      kind: "digital_asset",
      mediaType: "image/png",
      title,
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
    const upload = async (record: string, body: Buffer, name: string) => {
      const r = await app.inject({
        method: "POST",
        url: `/api/records/${record}/files`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          "content-type": "application/octet-stream",
          "if-match": '"v1"',
          [FILE_NAME_HEADER]: encodeURIComponent(name),
        },
        payload: body,
      });
      expect([200, 201], r.body).toContain(r.statusCode);
      return r.json<{ file: { id: string } }>().file.id;
    };
    const photo = await makeAs(w, w.a, w.a1, asset("An invented photograph"));
    await upload(photo, Buffer.from("An invented caption file."), "caption.txt");
    const png = await upload(photo, pngOf(64, 48, new Uint8Array([0])), "private-name.png");
    await publishAs(w, w.a, photo);
    const unpublished = await makeAs(w, w.a, w.a1, asset("An invented draft photograph"));
    const draftPng = await upload(unpublished, pngOf(32, 32, new Uint8Array([1])), "draft.png");
    await publishDesign(
      {
        pages: [
          {
            id: ABOUT,
            title: "About",
            address: "/about",
            blocks: [
              {
                type: "image",
                recordId: photo,
                description: 'The "Harbour" at dawn',
                caption: "Invented <harbour>, 1909",
              },
              { type: "image", recordId: unpublished, description: "Not yet public" },
            ],
          },
        ],
      },
      undefined,
    );
    const page = await get("/about", BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(`src="/site/images/${photo}/${png}"`);
    expect(page.body).toContain('alt="The &quot;Harbour&quot; at dawn"');
    expect(page.body).toContain("<figcaption>Invented &lt;harbour&gt;, 1909</figcaption>");
    expect(page.body).not.toContain("private-name");
    // The unpublished asset's image is left out, never named.
    expect(page.body).not.toContain(unpublished);
    expect(page.body).not.toContain(draftPng);
    expect(page.body).not.toContain("Not yet public");
    // As the header's picture too (S-2950): drawn while its record is public, else no band.
    const headed = async (recordId: string) => {
      const as = { organizationId: w.a, actor: actorOf(w.root) };
      const picture = { kind: "image", recordId, description: "The harbour band" };
      const expectedVersion =
        ok(await w.service.readSiteDesignDraft(as, w.a1)).headerFooter?.version ?? 0;
      ok(
        await w.service.saveSiteHeaderFooterDraft(
          as,
          w.a1,
          { header: { blocks: [], picture }, footer: { blocks: [] } },
          { expectedVersion },
        ),
      );
      ok(await w.service.publishSiteDesign(as, w.a1, { only: ["header_footer"] }));
      const { body } = await get("/about", BROWSER);
      return body.slice(0, body.indexOf("<main"));
    };
    const banded = await headed(photo);
    expect(banded).toContain('<div class="home-banner home-banner-image">');
    expect(banded).toContain(`src="/site/images/${photo}/${png}"`);
    expect(banded).toContain('alt="The harbour band"');
    const without = await headed(unpublished);
    expect(without).not.toContain("home-banner");
    expect(without).not.toContain("The harbour band");
    // The image is sent inline from the public host, under the files' own rules.
    const image = await get(`/site/images/${photo}/${png}`);
    expect([image.statusCode, image.headers["content-type"]]).toEqual([200, "image/png"]);
    expect(String(image.headers["content-disposition"])).toMatch(/^inline/);
    expect(image.headers["x-content-type-options"]).toBe("nosniff");
    for (const path of [
      `/site/images/${unpublished}/${draftPng}`,
      `/site/images/${photo}/${draftPng}`,
      `/site/images/${photo}/not-an-id`,
    ]) {
      expect([path, (await get(path)).statusCode]).toEqual([path, 404]);
    }
    // Not from the admin's host.
    expect((await get(`/site/images/${photo}/${png}`, undefined, "localhost")).statusCode).not.toBe(
      200,
    );
    // A card's picture (S-194, D-270): the original until the background
    // job has made it, a note left meanwhile, nothing decoded here.
    const before = await get(`/site/images/${photo}/${png}?size=card`);
    expect([before.statusCode, before.headers["content-type"]]).toEqual([200, "image/png"]);
    const store = await openFileStore({ dir: filesDir });
    const wanted = await store.wantedThumbnails(w.a, 100);
    expect(wanted.map((x) => [x.size, x.mediaType])).toEqual([["medium", "image/png"]]);
    // Not for a file the site doesn't show, nor any other size asked.
    for (const path of [
      `/site/images/${photo}/${draftPng}?size=card`,
      `/site/images/${unpublished}/${draftPng}?size=card`,
    ]) {
      expect((await get(path)).statusCode).toBe(404);
    }
    expect((await get(`/site/images/${photo}/${png}?size=huge`)).headers["content-type"]).toBe(
      "image/png",
    );
    expect((await store.wantedThumbnails(w.a, 100)).length).toBe(1);
    // The background job tries it: this PNG is broken on purpose, so it is
    // remembered as none and the card stays the original, with no new note.
    const sha256 = wanted[0]?.sha256 ?? "";
    const renderer = createInProcessRenderer();
    try {
      expect(await makeWantedThumbnails({ store, renderer, organizations: [w.a] })).toEqual({
        made: 0,
        marked: 1,
        left: 0,
      });
    } finally {
      await renderer.close();
    }
    expect((await get(`/site/images/${photo}/${png}?size=card`)).headers["content-type"]).toBe(
      "image/png",
    );
    expect(await store.wantedThumbnails(w.a, 100)).toEqual([]);
    // Once a picture is cached (as the job caches one it makes), the card is it.
    await store.writeThumbnail(w.a, sha256, "medium", makeJpeg(48, 36));
    const after = await get(`/site/images/${photo}/${png}?size=card`);
    expect([after.statusCode, after.headers["content-type"]]).toEqual([200, "image/jpeg"]);
    expect(String(after.headers["content-disposition"])).toMatch(/^inline/);
    // S-188d: the visitor's own browser keeps a card or page image five
    // minutes; never a shared cache. A refusal is never kept.
    expect(after.headers["cache-control"]).toBe("private, max-age=300");
    expect(before.headers["cache-control"]).toBe("private, max-age=300");
    expect(
      (await get(`/site/images/${photo}/${draftPng}?size=card`)).headers["cache-control"],
    ).toBe("no-store");
    expect(after.rawPayload.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    // S-258: only the cached card of an open site is offered to the web
    // server (the front takes the header off); never the original.
    expect(after.headers["x-oculus-card-copy"]).toBe("1");
    expect(before.headers["x-oculus-card-copy"]).toBeUndefined();
    // Nor while a cultural protocol has a season: the web server couldn't
    // tell when it ends (S-1004's second check).
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const season = { name: "Winter", access: "open", season: { from: "11-01", to: "03-31" } };
    const winter = ok(await w.service.saveCulturalProtocol(as, w.a1, null, season as never));
    expect(
      (await get(`/site/images/${photo}/${png}?size=card`)).headers["x-oculus-card-copy"],
    ).toBeUndefined();
    ok(await w.service.removeCulturalProtocol(as, w.a1, winter[0]?.id));
    expect(
      (await get(`/site/images/${photo}/${png}`)).headers["x-oculus-card-copy"],
    ).toBeUndefined();
    // The page image itself (no size) is still the original.
    expect((await get(`/site/images/${photo}/${png}`)).headers["content-type"]).toBe("image/png");
    expect(await store.wantedThumbnails(w.a, 100)).toEqual([]);
    // Adjusted (S-437b4b): the card is the adjusted thumbnail or nothing,
    // never the picture as uploaded, until the background job makes it.
    const adjusted = await w.service.setImageAdjustments(
      { organizationId: w.a, actor: actorOf(w.root) },
      photo,
      { all: true, steps: ["rotate_right"] },
    );
    expect(adjusted.ok).toBe(true);
    expect((await get(`/site/images/${photo}/${png}?size=card`)).statusCode).toBe(404);
    expect((await get(`/site/images/${photo}/${png}`)).headers["content-type"]).toBe("image/png");
    // (No note: this broken PNG is remembered as one the decoder refuses.)
    const key = await thumbnailAdjustKeyOf({
      turns: 1,
      flip: false,
      brightness: 0,
      contrast: 0,
      invert: false,
      greyscale: false,
    });
    await store.writeThumbnail(w.a, sha256, "medium", makeJpeg(36, 48), key);
    const turned = await get(`/site/images/${photo}/${png}?size=card`);
    expect([turned.statusCode, turned.headers["content-type"]]).toEqual([200, "image/jpeg"]);
  });
});

describe("the site's own media on the public host (T-088e2, D-171)", () => {
  it("draws a media block with its description, and sends this site's image only", async () => {
    const token = (await fullSession(w.db, w.root, w.a)).token;
    const add = async (site: string, body: Buffer, description: string) => {
      const r = await app.inject({
        method: "POST",
        url: `/api/sites/${site}/media?description=${encodeURIComponent(description)}`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          "content-type": "application/octet-stream",
        },
        payload: body,
      });
      expect(r.statusCode, r.body).toBe(201);
      return r.json<{ media: { id: string; version: number } }>().media;
    };
    const banner = await add(w.a1, pngOf(1200, 300, new Uint8Array([2])), "Staff note: banner");
    const other = await add(w.a2, pngOf(40, 40, new Uint8Array([3])), "The second site's");
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    // Another site's image can't be put on this site's page: as a missing one.
    const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
    const refused = await w.service.saveSitePagesDraft(
      as,
      w.a1,
      {
        pages: [
          {
            id: ABOUT,
            title: "About",
            address: "/about",
            blocks: [{ type: "media", mediaId: other.id, description: "Theirs" }],
          },
        ],
      },
      { expectedVersion: draft.pages?.version ?? 0 },
    );
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["unknown_media"]);
    await publishDesign(
      {
        pages: [
          {
            id: ABOUT,
            title: "About",
            address: "/about",
            blocks: [
              {
                type: "media",
                mediaId: banner.id,
                description: 'Our "harbour" banner',
                caption: "Invented <harbour>",
              },
            ],
          },
        ],
      },
      undefined,
    );
    const page = await get("/about", BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(`src="/site/media/${banner.id}?v=${String(banner.version)}"`);
    expect(page.body).toContain('alt="Our &quot;harbour&quot; banner"');
    expect(page.body).toContain('width="1200"');
    expect(page.body).toContain("<figcaption>Invented &lt;harbour&gt;</figcaption>");
    // The block's words are shown, never the staff's own description of the image.
    expect(page.body).not.toContain("Staff note");
    const image = await get(`/site/media/${banner.id}`);
    expect([image.statusCode, image.headers["content-type"]]).toEqual([200, "image/png"]);
    expect(String(image.headers["content-disposition"])).toMatch(/^inline/);
    expect(image.headers["x-content-type-options"]).toBe("nosniff");
    // S-177: the address the page names (its current version) is kept a day;
    // any other version, or none, isn't kept.
    expect(image.headers["cache-control"]).toBe("private, no-store");
    const named = await get(`/site/media/${banner.id}?v=${String(banner.version)}`);
    expect(named.headers["cache-control"]).toBe("private, max-age=86400");
    expect(
      (await get(`/site/media/${banner.id}?v=${String(banner.version + 1)}`)).headers[
        "cache-control"
      ],
    ).toBe("private, no-store");
    // Another site's image, a made-up one and a malformed ID: the same 404.
    for (const path of [
      `/site/media/${other.id}`,
      "/site/media/00000000-0000-4000-8000-000000000999",
      "/site/media/not-an-id",
    ]) {
      expect([path, (await get(path)).statusCode]).toEqual([path, 404]);
    }
    // The public reader reads it through its function, and no table.
    const [row] = await reader.rows<{ found: unknown }>(sql`
      SELECT public.public_site_media(${w.a}::uuid, ${w.a2}::uuid, ${banner.id}::uuid) AS found`);
    expect(row?.found).toBeNull();
    await expect(reader.rows(sql`SELECT * FROM public.site_media`)).rejects.toThrow(
      /permission denied/,
    );
    // S-1610: a scan still to come leaves the image on its page, as a logo's
    // does; one let out of quarantine waits until it is found clean.
    const content = sql`organization_id = ${w.a}::uuid AND sha256 = (
      SELECT m.sha256 FROM public.site_media m WHERE m.id = ${banner.id}::uuid)`;
    const served = async () => (await get(`/site/media/${banner.id}`)).statusCode;
    await w.db.execute(sql`
      INSERT INTO public.file_scans (organization_id, sha256, state)
      SELECT m.organization_id, m.sha256, 'pending' FROM public.site_media m
      WHERE m.id = ${banner.id}::uuid`);
    expect(await served()).toBe(200);
    await w.db.execute(sql`
      UPDATE public.file_scans SET state = 'infected', signature = 'Invented.Test',
        quarantined_at = now(), scanned_at = now(), next_attempt_at = NULL WHERE ${content}`);
    expect(await served()).toBe(404);
    await w.db.execute(sql`
      SELECT public.release_file_quarantine(s.organization_id, s.sha256, s.signature,
        ${actorOf(w.root)}, 'An invented false alarm')
      FROM public.file_scans s WHERE ${content}`);
    expect(await served()).toBe(404);
    await w.db.execute(sql`
      UPDATE public.file_scans SET state = 'clean', scanned_at = now(), next_attempt_at = NULL
      WHERE ${content}`);
    expect(await served()).toBe(200);
    // The header's picture and a picture among its elements (T-206b): this site's images only.
    const headed = (mediaId: string) => ({
      header: {
        blocks: [],
        picture: { kind: "image", mediaId, description: "The invented quay" },
        blueprint: {
          v: 1,
          elements: [
            {
              id: "row",
              elType: "container",
              settings: {},
              elements: [
                {
                  id: "pic",
                  elType: "widget",
                  widgetType: "image",
                  settings: { image: { mediaId, alt: "Our invented seal" } },
                },
              ],
            },
          ],
        },
      },
      footer: { blocks: [] },
    });
    const hfDraft = ok(await w.service.readSiteDesignDraft(as, w.a1)).headerFooter?.version ?? 0;
    const theirs = await w.service.saveSiteHeaderFooterDraft(as, w.a1, headed(other.id), {
      expectedVersion: hfDraft,
    });
    expect(theirs.ok ? [] : theirs.issues.map((i) => i.code)).toEqual(["unknown_media"]);
    ok(
      await w.service.saveSiteHeaderFooterDraft(as, w.a1, headed(banner.id), {
        expectedVersion: hfDraft,
      }),
    );
    const live = ok(await w.service.publishSiteDesign(as, w.a1, { only: ["header_footer"] }));
    expect(live.published).toEqual(["header_footer"]);
    const topped = (await get("/about", BROWSER)).body;
    const top = topped.slice(0, topped.indexOf("<main"));
    const address = `src="/site/media/${banner.id}?v=${String(banner.version)}"`;
    expect(top.split(address)).toHaveLength(3);
    expect(top).toContain('alt="The invented quay"');
    expect(top).toContain('alt="Our invented seal"');
    // Removed: the page leaves it out, and it is no longer sent.
    const removed = await app.inject({
      method: "DELETE",
      url: `/api/sites/${w.a1}/media/${banner.id}`,
      headers: {
        host: "localhost",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      },
    });
    expect(removed.statusCode).toBe(200);
    const after = await get("/about", BROWSER);
    expect(after.statusCode).toBe(200);
    expect(after.body).not.toContain(banner.id);
    expect(after.body).not.toContain("harbour");
    expect((await get(`/site/media/${banner.id}`)).statusCode).toBe(404);
  });
});

describe("a news post's day and picture (S-2850)", () => {
  it("waits for its day on the organization's clocks, as missing as a draft until then", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    // The furthest zones there are: their days differ by one or two at every moment.
    const dayIn = (zone: string, days = 0) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(Date.now() + days * 86_400_000);
    const zoneTo = (zone: string) =>
      w.db.transaction((q) =>
        q.execute(sql`UPDATE public.organizations SET time_zone = ${zone} WHERE id = ${w.a}::uuid`),
      );
    const [{ zone: before } = { zone: "UTC" }] = await w.db.transaction((q) =>
      q.rows<{ zone: string }>(
        sql`SELECT time_zone AS zone FROM public.organizations WHERE id = ${w.a}::uuid`,
      ),
    );
    const made: { id: string; version: number }[] = [];
    const post = async (slug: string, date: string) =>
      made.push(
        ok(
          await w.service.saveNewsPost(
            as,
            w.a1,
            null,
            { title: `Post ${slug}`, slug, date, paragraphs: ["Words."], state: "published" },
            { expectedVersion: 0 },
          ),
        ),
      );
    await post("today-far-east", dayIn("Pacific/Kiritimati"));
    await post("next-year", dayIn("UTC", 400));
    try {
      await zoneTo("Pacific/Kiritimati");
      expect((await get("/news/today-far-east", BROWSER)).statusCode).toBe(200);
      const list = (await get("/news", BROWSER)).body;
      expect(list).toContain("today-far-east");
      expect(list).not.toContain("next-year");
      expect((await get("/news/next-year", BROWSER)).statusCode).toBe(404);
      // The same moment is still the day before there.
      await zoneTo("Pacific/Pago_Pago");
      expect((await get("/news/today-far-east", BROWSER)).statusCode).toBe(404);
      expect((await get("/news", BROWSER)).body).not.toContain("today-far-east");
    } finally {
      await zoneTo(before);
      for (const p of made)
        ok(await w.service.deleteNewsPost(as, w.a1, p.id, { expectedVersion: p.version }));
    }
  });

  it("shows one of the site's own pictures, never another site's, and shares the site by one (S-2860)", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const token = (await fullSession(w.db, w.root, w.a)).token;
    const add = async (site: string, description: string, shade: number) => {
      const r = await app.inject({
        method: "POST",
        url: `/api/sites/${site}/media?description=${encodeURIComponent(description)}`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          "content-type": "application/octet-stream",
        },
        payload: pngOf(300, 200, new Uint8Array([shade])),
      });
      expect(r.statusCode, r.body).toBe(201);
      return r.json<{ media: { id: string; version: number } }>().media;
    };
    const depot = await add(w.a1, "The <depot>", 21);
    const theirs = await add(w.a2, "Theirs", 22);
    const save = (mediaId: string) =>
      w.service.saveNewsPost(
        as,
        w.a1,
        null,
        {
          title: "Pictured",
          slug: "pictured",
          date: "2026-02-03",
          paragraphs: ["Words."],
          mediaId,
          state: "published",
        },
        { expectedVersion: 0 },
      );
    const refused = await save(theirs.id);
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["unknown_media"]);
    const made = ok(await save(depot.id));
    const src = `src="/site/media/${depot.id}?v=${String(depot.version)}"`;
    expect((await get("/news", BROWSER)).body).toContain(src);
    const one = (await get("/news/pictured", BROWSER)).body;
    expect(one).toContain(src);
    expect(one).toContain('alt="The &lt;depot&gt;"');

    // The picture a page with none of its own is shared with.
    const { version } = ok(await w.service.readSiteSearch(as, w.a1));
    const share = (more: object, expectedVersion: number) =>
      w.service.saveSiteSearch(
        as,
        w.a1,
        { indexing: "allow", description: "An invented archive.", ...more },
        { expectedVersion },
      );
    const shared = async () =>
      /<meta property="og:image" content="([^"]*)"/.exec((await get("/news", BROWSER)).body)?.[1];
    const other = await share({ shareImage: theirs.id }, version);
    expect(other.ok ? [] : other.issues.map((i) => i.code)).toEqual(["unknown_media"]);
    const saved = ok(await share({ shareImage: depot.id }, version));
    expect(await shared()).toMatch(
      new RegExp(`^https?://[^/]+/site/media/${depot.id}\\?v=${String(depot.version)}$`),
    );
    ok(await share({}, saved.version));
    expect(await shared()).toBeUndefined();
    ok(await w.service.deleteNewsPost(as, w.a1, made.id, { expectedVersion: made.version }));
  });
});

describe("news and events on the public host (T-088j2, D-176)", () => {
  it("shows published posts and coming events only, as text, and nothing else", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const post = (slug: string, date: string, state: string, title = `Post ${slug}`) =>
      w.service.saveNewsPost(
        as,
        w.a1,
        null,
        { title, slug, date, paragraphs: [`About <${slug}> & more.`], state },
        { expectedVersion: 0 },
      );
    ok(await post("reopening", "2026-12-01", "published", "The <reading room> reopens"));
    ok(await post("older", "2026-01-05", "published"));
    ok(await post("secret-draft", "2026-12-20", "draft"));
    const hour = 3_600_000;
    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    const event = async (title: string, start: number, end: number, state: string) =>
      ok(
        await w.service.saveSiteEvent(
          as,
          w.a1,
          null,
          { title, startsAt: at(start), endsAt: at(end), place: "The <hall>", state },
          { expectedVersion: 0 },
        ),
      ).id;
    const talk = await event("A lantern <talk>", 24 * hour, 25 * hour, "published");
    const past = await event("A past talk", -25 * hour, -24 * hour, "published");
    const hidden = await event("A drafted talk", 24 * hour, 26 * hour, "draft");

    const news = await get("/news", BROWSER);
    expect(news.statusCode).toBe(200);
    expect(news.body).toContain('<a href="/news/reopening">The &lt;reading room&gt; reopens</a>');
    expect(news.body).toContain('<time datetime="2026-12-01">1 December 2026</time>');
    expect(news.body).toContain("About &lt;reopening&gt; &amp; more.");
    expect(news.body.indexOf("reopening")).toBeLessThan(news.body.indexOf("older"));
    expect(news.body).not.toContain("secret-draft");
    const one = await get("/news/reopening", BROWSER);
    expect(one.statusCode).toBe(200);
    expect(one.body).toContain("<h1>The &lt;reading room&gt; reopens</h1>");
    expect(one.body).not.toMatch(/<script/i);
    const events = await get("/events", BROWSER);
    expect(events.statusCode).toBe(200);
    expect(events.body).toContain(`<a href="/events/${talk}">A lantern &lt;talk&gt;</a>`);
    expect(events.body).toContain("The &lt;hall&gt;");
    expect(events.body).not.toContain("A past talk");
    expect(events.body).not.toContain("A drafted talk");
    expect((await get(`/events/${talk}`, BROWSER)).statusCode).toBe(200);
    // A past event is still found by its link; a draft never.
    expect((await get(`/events/${past}`, BROWSER)).statusCode).toBe(200);
    const notFound = (await get("/no-such-page", BROWSER)).body;
    for (const path of [
      "/news/secret-draft",
      "/news/no-such-post",
      `/events/${hidden}`,
      "/events/00000000-0000-4000-8000-000000000999",
      "/news?page=2",
      "/news?page=1&page=1",
      "/news/reopening/extra",
    ]) {
      const r = await get(path, BROWSER);
      expect([path, r.statusCode]).toEqual([path, 404]);
      expect(r.body).toBe(notFound);
    }
    // Another site's posts never show here.
    ok(
      await w.service.saveNewsPost(
        as,
        w.a2,
        null,
        {
          title: "The second site's news",
          slug: "elsewhere",
          date: "2026-12-02",
          paragraphs: ["Not here."],
          state: "published",
        },
        { expectedVersion: 0 },
      ),
    );
    expect((await get("/news", BROWSER)).body).not.toContain("second site");
    expect((await get("/news/elsewhere", BROWSER)).statusCode).toBe(404);
    // The pages as the tests before left them, without the image one of them took away.
    const { pages } = ok(await w.service.readSitePages(as, w.a1)).pages;
    await publishDesign({ pages: pages.map((p) => ({ ...p, blocks: [] })) }, undefined);
    // Hidden (T-205a): the list and all under it, each on its own; the drafted choice changes nothing.
    const rows = await reader.rows<{ look: { hiddenPages: unknown } }>(sql`
      SELECT public.public_site_look(${w.a}::uuid, ${w.a1}::uuid) AS look`);
    expect(rows[0]?.look.hiddenPages).toEqual([]);
    await hideStandardPages(w, ["news"]);
    for (const path of ["/news", "/news/", "/news/reopening"]) {
      const r = await get(path, BROWSER);
      expect([path, r.statusCode, r.body]).toEqual([path, 404, notFound]);
    }
    expect((await get("/events", BROWSER)).statusCode).toBe(200);
    await hideStandardPages(w, ["events"]);
    for (const path of ["/events", `/events/${talk}`]) {
      const r = await get(path, BROWSER);
      expect([path, r.statusCode, r.body]).toEqual([path, 404, notFound]);
    }
    expect((await get("/news", BROWSER)).statusCode).toBe(200);
    for (const map of ["/sitemap.xml", "/sitemap.txt"]) {
      expect((await get(map)).body).not.toMatch(/\/(news|events)\b/);
    }
    await hideStandardPages(w, []);
    // The public reader reads them through its functions, and no table.
    await expect(reader.rows(sql`SELECT * FROM public.site_news_posts`)).rejects.toThrow(
      /permission denied/,
    );
    const [row] = await reader.rows<{ found: unknown }>(sql`
      SELECT public.public_site_news_post(${w.a}::uuid, ${w.a1}::uuid, 'secret-draft') AS found`);
    expect(row?.found).toBeNull();
    expect(await checkPublicReaderConnection(reader)).toEqual([]);

    // S-177: past the staff list's limit, the oldest events are left out,
    // never an upcoming one (they were listed oldest first and cut).
    await w.db.execute(sql`
      INSERT INTO public.site_events
        (organization_id, site_id, id, starts_at, ends_at, state, document, version, changed_by)
      SELECT organization_id, site_id, gen_random_uuid(),
             now() - make_interval(days => 400 + n), now() - make_interval(days => 400 + n) + interval '1 hour',
             'draft', document, 1, changed_by
      FROM public.site_events, generate_series(1, ${SITE_NEWS_LIST_LIMIT}::integer) AS n
      WHERE organization_id = ${w.a}::uuid AND id = ${past}::uuid`);
    const listed = ok(await w.service.listSiteEvents(as, w.a1));
    expect(listed).toHaveLength(SITE_NEWS_LIST_LIMIT);
    expect(listed.map((e) => e.id)).toEqual(expect.arrayContaining([talk, past, hidden]));
    expect(
      listed
        .slice(-2)
        .map((e) => e.id)
        .sort(),
    ).toEqual([talk, hidden].sort());
  });
});

describe("the header and footer on the public host (T-084f2)", () => {
  it("draws them on every page, as text, with only the links that may be shown", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
    ok(
      await w.service.saveSiteHeaderFooterDraft(
        as,
        w.a1,
        {
          header: { blocks: [{ type: "text", paragraphs: ["Since <1909> & before"] }] },
          footer: {
            blocks: [
              { type: "heading", level: 3, text: "Visit us" },
              {
                type: "links",
                items: [
                  { label: "Our lantern", link: { type: "record", recordId: shown } },
                  { label: "A secret lantern", link: { type: "record", recordId: hidden } },
                  { label: "About", link: { type: "page", pageId: ABOUT } },
                ],
              },
            ],
          },
        },
        { expectedVersion: draft.headerFooter?.version ?? 0 },
      ),
    );
    // A draft isn't shown.
    expect((await get("/about", BROWSER)).body).not.toContain("Since");
    ok(await w.service.publishSiteDesign(as, w.a1));
    for (const [path, status] of [
      ["/about", 200],
      ["/no-such-page", 404],
    ] as const) {
      const r = await get(path, BROWSER);
      expect([path, r.statusCode]).toEqual([path, status]);
      expect(r.body).toContain('<div class="site-blocks"><p>Since &lt;1909&gt; &amp; before</p>');
      expect(r.body).toContain("<h3>Visit us</h3>");
      expect(r.body).toContain(`href="/records/${shown}"`);
      expect(r.body).not.toContain(hidden);
      expect(r.body).not.toContain("secret lantern");
      // The header's blocks are in the banner, the footer's in the footer.
      const footer = r.body.slice(r.body.indexOf("<footer"));
      expect(footer).toContain("Visit us");
      expect(footer).not.toContain("Since");
    }
    const css = (await get("/site.css")).body;
    expect(css).toContain(".site-header .site-blocks h2");
  });
});

describe("the dated notice on the public host (T-088b, D-168)", () => {
  const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
  async function publishNotice(notice: unknown): Promise<void> {
    const draft = ok(await w.service.readSiteDesignDraft(as(), w.a1));
    ok(
      await w.service.saveSiteHeaderFooterDraft(
        as(),
        w.a1,
        { header: { blocks: [] }, footer: { blocks: [] }, notice },
        { expectedVersion: draft.headerFooter?.version ?? 0 },
      ),
    );
    ok(await w.service.publishSiteDesign(as(), w.a1));
  }
  const hour = 3_600_000;
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();

  it("shows a running notice above the header on every page, as text, and only while it runs", async () => {
    await publishNotice({
      text: "Closed <early> & on 24 December",
      startsAt: at(-hour),
      endsAt: at(hour),
    });
    for (const [path, status] of [
      ["/about", 200],
      ["/no-such-page", 404],
    ] as const) {
      const r = await get(path, BROWSER);
      expect([path, r.statusCode]).toEqual([path, status]);
      expect(r.body).toContain('<aside class="site-notice" aria-label="Notice">');
      expect(r.body).toContain("<p>Closed &lt;early&gt; &amp; on 24 December</p>");
      expect(r.body).not.toContain("<early>");
      // Above the banner, after the skip link.
      expect(r.body.indexOf("site-notice")).toBeLessThan(r.body.indexOf('role="banner"'));
      expect(r.body.indexOf('class="skip"')).toBeLessThan(r.body.indexOf("site-notice"));
    }
    // The page-not-found page is still the same bytes for every path.
    expect((await get("/no-such-page", BROWSER)).body).toBe(
      (await get("/another-missing-page", BROWSER)).body,
    );
    expect((await get("/site.css")).body).toContain(".site-notice{");
    // Not yet started, or ended: not shown.
    for (const window of [
      { startsAt: at(hour), endsAt: at(2 * hour) },
      { startsAt: at(-2 * hour), endsAt: at(-hour) },
    ]) {
      await publishNotice({ text: "A notice out of its time", ...window });
      expect((await get("/about", BROWSER)).body).not.toContain("site-notice");
    }
    // Taken off.
    await publishNotice(null);
    expect((await get("/about", BROWSER)).body).not.toContain("site-notice");
  });

  it("isn't shown while only a draft", async () => {
    await publishNotice(null);
    const draft = ok(await w.service.readSiteDesignDraft(as(), w.a1));
    ok(
      await w.service.saveSiteHeaderFooterDraft(
        as(),
        w.a1,
        { notice: { text: "A drafted notice", startsAt: at(-hour), endsAt: at(hour) } },
        { expectedVersion: draft.headerFooter?.version ?? 0 },
      ),
    );
    expect((await get("/about", BROWSER)).body).not.toContain("A drafted notice");
    ok(await w.service.discardSiteDesignDraft(as(), w.a1));
  });
});

describe("collection blocks on the public host (T-085a)", () => {
  it("draw a search box, a featured record and recent additions, only from what is public", async () => {
    // Digital assets: their mapping was saved for the image blocks above.
    const asset = (title: string) => ({
      kind: "digital_asset",
      mediaType: "image/png",
      title,
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
    const lantern = await makeAs(w, w.a, w.a1, asset("An invented <brass> lantern"));
    await publishAs(w, w.a, lantern);
    const kettle = await makeAs(w, w.a, w.a1, asset("An invented unpublished kettle"));
    // The background pass's stamps, as the browse page reads them: the
    // kettle's too (as if it had been public), so the page must check it.
    await writeOaiStamps(
      w.db,
      w.a,
      w.a1,
      new Map([
        [lantern, "1".padStart(64, "0")],
        [kettle, "2".padStart(64, "0")],
      ]),
    );
    await publishDesign(
      {
        pages: [
          // Kept: the menus and footer link to it.
          { id: ABOUT, title: "About", address: "/about", blocks: [] },
          {
            id: VISIT,
            title: "Collections",
            address: "/our-collection",
            blocks: [
              { type: "search", label: "Search the <letters>" },
              {
                type: "featured",
                recordId: lantern,
                description: "A lantern",
                caption: "Gift of an <invented> family",
              },
              { type: "featured", recordId: kettle, description: "Not yet public" },
              { type: "recent", heading: "New & noted", count: 5 },
              { type: "items", recordId: lantern, count: 3 },
            ],
          },
        ],
      },
      undefined,
    );
    const page = await get("/our-collection", BROWSER);
    expect(page.statusCode).toBe(200);
    // The search box: to the site's search page, its label as text.
    expect(page.body).toMatch(
      /<form class="page-search" action="\/search" method="get" role="search">/,
    );
    expect(page.body).toContain('<label for="page-search-1">Search the &lt;letters&gt;</label>');
    expect(page.body).toContain('id="page-search-1" name="q" type="search"');
    // The featured record: its public title, linking to its page; no image, as it has none.
    expect(page.body).toContain(
      `<a href="/records/${lantern}">An invented &lt;brass&gt; lantern</a>`,
    );
    expect(page.body).toContain("<span>Gift of an &lt;invented&gt; family</span>");
    // The unpublished one is never named, nor its block's words.
    expect(page.body).not.toContain(kettle);
    expect(page.body).not.toContain("unpublished kettle");
    expect(page.body).not.toContain("Not yet public");
    // Recent additions: the published records, newest first, under the block's heading.
    expect(page.body).toContain("<h2>New &amp; noted</h2>");
    const recent = page.body.slice(page.body.indexOf("New &amp; noted"));
    expect(recent).toContain(`href="/records/${lantern}"`);
    expect(recent).toContain('<a href="/browse">Browse the whole collection</a>');
    // Not drawn before T-085b: nothing, not a broken block.
    expect(page.body).not.toContain("undefined");
  });
});

describe("a Random items block on the public host (S-189b)", () => {
  it("draws a few public records at random, never an unpublished one, and keeps to its kind", async () => {
    const asset = (title: string) => ({
      kind: "digital_asset",
      mediaType: "image/png",
      title,
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
    const shown = await makeAs(w, w.a, w.a1, asset("An invented random <spyglass>"));
    await publishAs(w, w.a, shown);
    const hidden = await makeAs(w, w.a, w.a1, asset("An invented unpublished compass"));
    // As if both had been public at the last pass: the page must check each again.
    await writeOaiStamps(
      w.db,
      w.a,
      w.a1,
      new Map([
        [shown, "3".padStart(64, "0")],
        [hidden, "4".padStart(64, "0")],
      ]),
    );
    await publishDesign(
      {
        pages: [
          { id: ABOUT, title: "About", address: "/about", blocks: [] },
          {
            id: VISIT,
            title: "At random",
            address: "/at-random",
            blocks: [
              { type: "random", count: 12 },
              { type: "random", heading: "Places at random", count: 4, kind: "place" },
            ],
          },
        ],
      },
      undefined,
    );
    const page = await get("/at-random", BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("<h2>From the collection</h2>");
    expect(page.body).toContain(`href="/records/${shown}"`);
    expect(page.body).toContain("An invented random &lt;spyglass&gt;");
    expect(page.body).not.toContain(hidden);
    expect(page.body).not.toContain("unpublished compass");
    // No public place: that block draws nothing, not even its heading.
    expect(page.body).not.toContain("Places at random");
  });
});

describe("exhibition history on a public item page (S-274)", () => {
  it("lists installed and closed exhibitions' titles and dates only, when the site chooses", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    // Its rights mapped, so an object's public page shows (as the asset's above).
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-object",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0, confirmPublished: true },
      ),
    );
    const object = (await makeObject(w, w.a, w.a1, "An invented exhibited teapot")).id;
    await publishAs(w, w.a, object);
    const exhibit = (extra: Record<string, unknown>) =>
      w.service.saveExhibition(
        as,
        null,
        {
          type: "temporary",
          curatorIds: [],
          objects: [{ recordId: object, section: "SECRET SECTION", case: "SECRET CASE" }],
          notes: "STAFF NOTE",
          ...extra,
        },
        { expectedVersion: 0 },
      );
    ok(
      await exhibit({
        number: "S274-1",
        title: "Invented <tea> and talk",
        status: "closed",
        opensOn: "2025-03-01",
        closesOn: "2025-06-30",
      }),
    );
    ok(
      await exhibit({ number: "S274-2", title: "Invented plans not yet open", status: "planned" }),
    );
    ok(
      await exhibit({
        number: "S274-3",
        title: "Invented harbour lights",
        status: "installed",
        opensOn: "2026-11-01",
      }),
    );
    const before = await get(`/records/${object}`, BROWSER);
    expect(before.statusCode).toBe(200);
    expect(before.body).not.toContain("Exhibition history");
    const current = ok(await w.service.readSiteSearch(as, w.a1));
    ok(
      await w.service.saveSiteSearch(
        as,
        w.a1,
        { ...current.settings, exhibitionHistory: true },
        { expectedVersion: current.version },
      ),
    );
    // The site's look is kept for PUBLIC_LOOK_CACHE_MS (S-113): read it again after.
    await new Promise((done) => setTimeout(done, PUBLIC_LOOK_CACHE_MS + 100));
    const page = await get(`/records/${object}`, BROWSER);
    expect(page.statusCode).toBe(200);
    const history = page.body.slice(page.body.indexOf("Exhibition history"));
    expect(history).toContain("<li>Invented &lt;tea&gt; and talk, 2025-03-01 to 2025-06-30</li>");
    expect(history).toContain("<li>Invented harbour lights, from 2026-11-01</li>");
    expect(page.body).not.toContain("not yet open");
    for (const secret of ["STAFF NOTE", "SECRET SECTION", "SECRET CASE", "S274-1"]) {
      expect(page.body).not.toContain(secret);
    }
    ok(
      await w.service.saveSiteSearch(as, w.a1, current.settings, {
        expectedVersion: current.version + 1,
      }),
    );
  });
});

describe("item grids, finding-aid trees and browse facets on the public host (T-085b)", () => {
  it("draw a unit's public parts and the site's public facets, nothing unpublished", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-unit",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    const unit = (title: string, level: string, parentId?: string) =>
      makeAs(w, w.a, w.a1, {
        kind: "archival_unit",
        level,
        ...(parentId === undefined ? {} : { parentId }),
        title,
        templateKey: "t-unit",
        fields: { rights: { uri: INC } },
      });
    const fonds = await unit("An invented <harbour> fonds", "fonds");
    await publishAs(w, w.a, fonds);
    const series = await unit("An invented series of letters", "series", fonds);
    await publishAs(w, w.a, series);
    const secret = await unit("An invented secret series", "series", fonds);
    const file1 = await unit("An invented file of 1909", "file", series);
    await publishAs(w, w.a, file1);
    const file2 = await unit("An invented file of 1910", "file", series);
    await publishAs(w, w.a, file2);
    const file3 = await unit("An invented file of 1911", "file", series);
    await publishAs(w, w.a, file3);
    const hidden = await unit("An invented unpublished fonds", "fonds");
    // The public search index, as the background pass writes it.
    await writePublicSearchDocuments(
      w.db,
      w.a,
      w.a1,
      new Map([
        [
          file1,
          { text: "letters", types: ["Text"], subjects: ["Harbours & <ships>"], decades: [1900] },
        ],
        [file2, { text: "letters", types: ["Text"], subjects: [], decades: [1910] }],
      ]),
    );
    await publishDesign(
      {
        pages: [
          { id: ABOUT, title: "About", address: "/about", blocks: [] },
          {
            id: VISIT,
            title: "Finding aids",
            address: "/finding-aids",
            blocks: [
              { type: "tree", recordId: fonds },
              { type: "items", recordId: series, count: 2 },
              { type: "facets", heading: "Browse by <kind>" },
              { type: "items", recordId: hidden, count: 4 },
              { type: "tree", recordId: hidden },
            ],
          },
        ],
      },
      undefined,
    );
    const page = await get("/finding-aids", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    // The tree: the fonds' public parts under it, its title escaped.
    const tree = body.slice(body.indexOf('<section class="page-tree">'));
    expect(tree).toContain(`<a href="/records/${fonds}">An invented &lt;harbour&gt; fonds</a>`);
    expect(tree).toContain(`href="/records/${series}"`);
    expect(tree).toContain(`href="/records/${file1}"`);
    // The grid: two of the series' parts, and a link to see the rest.
    const grid = body.slice(body.indexOf('<section class="page-items">'));
    expect(grid).toMatch(/<ul class="contents grid">/);
    expect((grid.slice(0, grid.indexOf("</ul>")).match(/<li>/g) ?? []).length).toBe(2);
    expect(grid).toContain(`<a href="/records/${series}">See everything in`);
    // The facets: public values only, as links to searches.
    expect(body).toContain('<nav aria-label="Browse by &lt;kind&gt;" class="facets page-facets">');
    expect(body).toContain(
      `<a href="/search?subject=${encodeURIComponent("Harbours & <ships>").replace(/&/g, "&amp;")}">`,
    );
    expect(body).toContain("Harbours &amp; &lt;ships&gt;");
    expect(body).toContain('href="/search?decade=1910"');
    // Nothing unpublished is named or drawn.
    for (const id of [secret, hidden]) expect(body).not.toContain(id);
    expect(body).not.toContain("secret series");
    expect(body).not.toContain("unpublished fonds");
    expect((body.match(/<section class="page-items">/g) ?? []).length).toBe(1);
    expect((body.match(/<section class="page-tree">/g) ?? []).length).toBe(1);
  });
});

describe("the Collections block on the public host (S-370)", () => {
  it("draws the site's published top-level collections as cards, nothing unpublished or filed below", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-coll",
        organizationId: w.a,
        label: "Collection",
        appliesTo: ["archival_unit"],
        fields: [field("rights", "rights"), field("summary", "long_text")],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-coll",
        {
          entries: [
            { field: "rights", term: "rights" },
            { field: "summary", term: "description" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const unit = (title: string, level: string, summary: string, parentId?: string) =>
      makeAs(w, w.a, w.a1, {
        kind: "archival_unit",
        level,
        ...(parentId === undefined ? {} : { parentId }),
        title,
        templateKey: "t-coll",
        fields: { rights: { uri: INC }, summary },
      });
    const long = `An invented garden club's <slides> and minutes. ${"More words about it. ".repeat(20)}`;
    const club = await unit("An invented <garden> club collection", "collection", long);
    await publishAs(w, w.a, club);
    const family = await unit(
      // After the club's by title in any database's language rules: some pass over the "<".
      "An invented orchard family fonds",
      "fonds",
      "Letters of an invented family.",
    );
    await publishAs(w, w.a, family);
    const series = await unit("An invented series below", "series", "Not a top level.", family);
    await publishAs(w, w.a, series);
    const draft = await unit("An invented draft collection", "collection", "Not published.");
    // A photograph filed in the club collection, its picture on a scan: the club's card shows it.
    const photo = await unit("An invented photograph of the club", "item", "A photo.", club);
    await publishAs(w, w.a, photo);
    const token = (await fullSession(w.db, w.root, w.a)).token;
    const scan = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      mediaType: "image/png",
      represents: photo,
      title: "An invented scan",
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
    const sent = await app.inject({
      method: "POST",
      url: `/api/records/${scan}/files`,
      headers: {
        host: "localhost",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/octet-stream",
        "if-match": '"v1"',
        [FILE_NAME_HEADER]: encodeURIComponent("club.png"),
      },
      payload: pngOf(40, 30, new Uint8Array([7])),
    });
    expect([200, 201], sent.body).toContain(sent.statusCode);
    const scanFile = sent.json<{ file: { id: string } }>().file.id;
    await publishAs(w, w.a, scan);
    await publishDesign(
      {
        pages: [
          { id: ABOUT, title: "About", address: "/about", blocks: [] },
          {
            id: VISIT,
            title: "Our collections",
            address: "/our-collections",
            blocks: [{ type: "collections", heading: "Our <collections>" }],
          },
        ],
      },
      undefined,
    );
    const page = await get("/our-collections", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    const section = body.slice(body.indexOf('<section class="page-collections">'));
    expect(section).toContain("<h2>Our &lt;collections&gt;</h2>");
    // A card each (with the fonds an earlier test published), by title,
    // each linking to the collection's page twice (title and View).
    expect((section.match(/<li class="collection-card">/g) ?? []).length).toBe(3);
    expect(section.split(`href="/records/${club}"`).length - 1).toBe(2);
    expect(section.indexOf(family)).toBeGreaterThan(section.indexOf(club));
    expect(section).toContain(
      `<a href="/records/${club}">An invented &lt;garden&gt; club collection</a>`,
    );
    expect(section).toContain(
      `<a href="/records/${family}" aria-label="View collection: An invented orchard family fonds">View collection</a>`,
    );
    // The description, escaped and shortened.
    expect(section).toContain("An invented garden club&#39;s &lt;slides&gt; and minutes.");
    expect(section).toContain("…</p>");
    expect(section).toContain("<p>Letters of an invented family.</p>");
    // The club's picture comes from what is filed in it; the family has none: the archive box icon.
    const clubCard = section.slice(0, section.indexOf(`href="/records/${club}"`));
    expect(clubCard.slice(clubCard.lastIndexOf('<li class="collection-card">'))).toContain(
      `src="/site/images/${scan}/${scanFile}?size=card"`,
    );
    const familyCard = section.slice(0, section.indexOf(`href="/records/${family}"`));
    expect(familyCard.slice(familyCard.lastIndexOf('<li class="collection-card">'))).toContain(
      'src="/site/artifact-icons/archive-box.svg"',
    );
    // Nothing unpublished, and nothing filed below a collection.
    for (const id of [series, draft, photo]) expect(body).not.toContain(id);
    expect(body).not.toContain("draft collection");
  });
});

describe("theme blocks on the public host (T-086a)", () => {
  it("draw a decade bar, a film strip, a departure board and a postcard from public output only", async () => {
    const token = (await fullSession(w.db, w.root, w.a)).token;
    const asset = (title: string) => ({
      kind: "digital_asset",
      mediaType: "image/png",
      title,
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
    const upload = async (record: string, body: Buffer, name: string) => {
      const r = await app.inject({
        method: "POST",
        url: `/api/records/${record}/files`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          "content-type": "application/octet-stream",
          "if-match": '"v1"',
          [FILE_NAME_HEADER]: encodeURIComponent(name),
        },
        payload: body,
      });
      expect([200, 201], r.body).toContain(r.statusCode);
      return r.json<{ file: { id: string } }>().file.id;
    };
    const depot = await makeAs(w, w.a, w.a1, asset("The invented <depot>, 1909"));
    const depotPng = await upload(depot, pngOf(40, 30, new Uint8Array([2])), "depot-secret.png");
    await publishAs(w, w.a, depot);
    const bridge = await makeAs(w, w.a, w.a1, asset("An invented bridge, no picture"));
    await upload(bridge, Buffer.from("An invented note."), "note.txt");
    await publishAs(w, w.a, bridge);
    const draft = await makeAs(w, w.a, w.a1, asset("An invented draft cupola"));
    const draftPng = await upload(draft, pngOf(16, 16, new Uint8Array([3])), "cupola.png");
    await writePublicSearchDocuments(
      w.db,
      w.a,
      w.a1,
      new Map([
        [depot, { text: "depot", types: ["StillImage"], subjects: [], decades: [1900] }],
        [bridge, { text: "bridge", types: ["Text"], subjects: [], decades: [1920] }],
      ]),
    );
    await writeOaiStamps(
      w.db,
      w.a,
      w.a1,
      new Map([
        [depot, "a".padStart(64, "0")],
        [bridge, "b".padStart(64, "0")],
        [draft, "c".padStart(64, "0")],
      ]),
    );
    await publishDesign(
      {
        pages: [
          { id: ABOUT, title: "About", address: "/about", blocks: [] },
          {
            id: VISIT,
            title: "The depot",
            address: "/depot",
            blocks: [
              { type: "decades", heading: "Through the <years>" },
              {
                type: "filmstrip",
                heading: "Contact sheet",
                frames: [{ recordId: depot }, { recordId: bridge }, { recordId: draft }],
              },
              { type: "departures", count: 5 },
              {
                type: "postcard",
                recordId: depot,
                description: "The depot with passengers",
                message: "Wish you were <here>",
              },
              { type: "postcard", recordId: draft, description: "Not yet public" },
            ],
          },
        ],
      },
      undefined,
    );
    const page = await get("/depot", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    // The decade bar: earliest first, each a link to its search.
    expect(body).toContain('<nav aria-label="Through the &lt;years&gt;" class="page-decades">');
    const bar = body.slice(body.indexOf('<ol class="decade-bar">'));
    expect(bar.indexOf('href="/search?decade=1900"')).toBeGreaterThan(-1);
    expect(bar.indexOf('href="/search?decade=1920"')).toBeGreaterThan(
      bar.indexOf('href="/search?decade=1900"'),
    );
    // The film strip: only the public record with an image.
    const strip = body.slice(body.indexOf('<section class="page-filmstrip">'));
    const stripEnd = strip.indexOf("</section>");
    // As a card's picture (S-194).
    expect(strip.slice(0, stripEnd)).toContain(`src="/site/images/${depot}/${depotPng}?size=card"`);
    expect(strip.slice(0, stripEnd)).not.toContain(bridge);
    // The departure board: a table of the public records, with their pages.
    const board = body.slice(body.indexOf('<section class="page-departures">'));
    expect(board).toContain('<th scope="col">Date</th>');
    expect(board.slice(0, board.indexOf("</table>"))).toContain(`href="/records/${depot}"`);
    expect(board.slice(0, board.indexOf("</table>"))).toContain(`href="/records/${bridge}"`);
    // The postcard: the image with its description, the title and the message, as text.
    expect(body).toContain('alt="The depot with passengers"');
    expect(body).toContain("The invented &lt;depot&gt;, 1909");
    expect(body).toContain('<p class="postcard-message">Wish you were &lt;here&gt;</p>');
    // The unpublished record is never named, nor its words; no private file name.
    for (const text of [draft, draftPng, "draft cupola", "Not yet public", "depot-secret"]) {
      expect([text, body.includes(text)]).toEqual([text, false]);
    }
    expect((body.match(/<figure class="page-postcard">/g) ?? []).length).toBe(1);
  });
});

describe("map blocks on the public host (T-086b1)", () => {
  it("draw public places as pins on the provider's tiles, open images to that host only, and list them", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-place",
        organizationId: w.a,
        label: "Place",
        appliesTo: ["place"],
        fields: [field("rights", "rights")],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-place",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    const place = (title: string, coordinates?: { lat: number; lng: number }) =>
      makeAs(w, w.a, w.a1, {
        kind: "place",
        title,
        templateKey: "t-place",
        fields: { rights: { uri: INC } },
        ...(coordinates === undefined ? {} : { coordinates }),
      });
    const depot = await place("The invented <depot>", { lat: 29.4606, lng: -95.0513 });
    await publishAs(w, w.a, depot);
    const bridge = await place("An invented bridge", { lat: 29.462, lng: -95.045 });
    await publishAs(w, w.a, bridge);
    const nowhere = await place("An invented place with no position");
    await publishAs(w, w.a, nowhere);
    const secret = await place("An invented secret burial ground", { lat: 29.47, lng: -95.06 });
    await publishDesign(
      {
        pages: [
          { id: ABOUT, title: "About", address: "/about", blocks: [] },
          {
            id: VISIT,
            title: "Where",
            address: "/where",
            blocks: [
              {
                type: "map",
                heading: "Around <town>",
                places: [
                  { recordId: depot },
                  { recordId: bridge },
                  { recordId: nowhere },
                  { recordId: secret },
                ],
              },
            ],
          },
        ],
      },
      undefined,
    );
    const page = await get("/where", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    // Tiles from the default provider, pins as links with the places' names.
    expect(body).toMatch(
      /<image\s+href="https:\/\/tile\.openstreetmap\.org\/1[0-6]\/\d+\/\d+\.png"/,
    );
    expect(body).toMatch(
      new RegExp(
        `<a href="/records/${depot}"\\s*><title>The invented &lt;depot&gt; \\(approximate location\\)</title`,
      ),
    );
    // Nobody has marked either point exact, so both are drawn as estimates (T-210b).
    expect((body.match(/<circle\s+class="pin pin-approximate"/g) ?? []).length).toBe(2);
    // The list holds every public place, with or without a position.
    const list = body.slice(body.indexOf('<ul class="map-places">'));
    expect(list).toContain(`href="/records/${nowhere}"`);
    expect(body).toContain(
      '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
    );
    // The unpublished place: never named, never pinned (its position never leaves).
    expect(body).not.toContain(secret);
    expect(body).not.toContain("burial ground");
    expect(body).not.toContain("29.47");
    // Images from that one host, an origin-only Referer, and nothing else loosened.
    const csp = String(page.headers["content-security-policy"]);
    expect(csp).toContain("img-src 'self' https://tile.openstreetmap.org;");
    expect(csp).toContain("default-src 'none'");
    // The map's own script, where the build made it (S-3120): this site's, and no other's.
    if (liveMapAssets() === null) expect(csp).not.toContain("script-src");
    else {
      expect(csp).toContain("script-src 'self';");
      expect(csp).toContain("connect-src 'self';");
      expect(body).toMatch(/<script src="\/site\/live-map\.js\?v=[0-9a-f]{16}" defer><\/script>/);
    }
    expect(csp).not.toMatch(/unsafe|\*/);
    expect(page.headers["referrer-policy"]).toBe("strict-origin");
    // A page without a map keeps the usual policy.
    const about = await get("/about", BROWSER);
    expect(String(about.headers["content-security-policy"])).toContain("img-src 'self';");
    expect(about.headers["referrer-policy"]).toBe("no-referrer");

    // Maps turned off in System settings: the list only, the usual policy.
    const settings = ok(await w.service.readSystemSettings(as));
    ok(
      await w.service.changeSystemSettings(
        as,
        { ...settings.settings, mapTiles: null },
        { expectedVersion: settings.version },
      ),
    );
    const off = await get("/where", BROWSER);
    // No map drawing; the banner's icons above the header (every page since
    // 2026-12-10) are not the map.
    expect(off.body.slice(off.body.indexOf("<main"))).not.toContain("<svg");
    expect(off.body).toContain(`href="/records/${depot}"`);
    expect(String(off.headers["content-security-policy"])).not.toContain("script-src");
    expect(String(off.headers["content-security-policy"])).toContain("img-src 'self';");
    expect(off.headers["referrer-policy"]).toBe("no-referrer");
  });
});

describe("records maps on the public host (S-494)", () => {
  it("cluster the site's public records by position, filter by type and decade, and list them", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    // Maps on (an earlier test turned them off): the default provider.
    const before = ok(await w.service.readSystemSettings(as));
    const withDefault = { ...before.settings };
    delete withDefault.mapTiles;
    ok(await w.service.changeSystemSettings(as, withDefault, { expectedVersion: before.version }));
    const asset = (title: string) =>
      makeAs(w, w.a, w.a1, {
        kind: "digital_asset",
        mediaType: "image/png",
        title,
        templateKey: "t-asset",
        fields: { rights: { uri: INC } },
      });
    const place = async (
      id: string,
      latitude: number,
      longitude: number,
      precision?: "exact" | "blurred" | "hidden",
    ) =>
      ok(
        await w.service.setRecordPosition(as, id, {
          position: { latitude, longitude, ...(precision === undefined ? {} : { precision }) },
        }),
      );
    const depot = await asset("The invented <depot> map photo");
    await place(depot, 29.4606, -95.0513);
    await publishAs(w, w.a, depot);
    const grave = await asset("An invented grave marker");
    await place(grave, 29.4777777, -95.0666666, "blurred");
    await publishAs(w, w.a, grave);
    const hidden = await asset("An invented hidden find");
    await place(hidden, 29.49, -95.07, "hidden");
    await publishAs(w, w.a, hidden);
    const draft = await asset("An invented unpublished map draft");
    await place(draft, 29.5, -95.08);
    await writePublicSearchDocuments(
      w.db,
      w.a,
      w.a1,
      new Map([
        [
          depot,
          {
            text: "depot",
            types: ["StillImage"],
            subjects: [],
            decades: [1900],
            yearFrom: 1909,
            yearTo: 1909,
            sortTitle: "the invented depot",
          },
        ],
        [
          grave,
          {
            text: "grave",
            types: ["PhysicalObject"],
            subjects: [],
            decades: [1920],
            yearFrom: 1921,
            yearTo: 1921,
            sortTitle: "an invented grave",
          },
        ],
      ]),
    );
    await publishDesign(
      {
        pages: [
          { id: ABOUT, title: "About", address: "/about", blocks: [] },
          {
            id: VISIT,
            title: "Map of everything",
            address: "/everything",
            blocks: [{ type: "recordmap", heading: "All of <it>" }],
          },
        ],
      },
      undefined,
    );
    const page = await get("/everything", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    const section = body.slice(body.indexOf('class="page-map page-records-map"'));
    expect(section).toContain("All of &lt;it&gt;");
    expect(section).toMatch(
      /<image\s+href="https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png"/,
    );
    expect(section).toContain(`href="/records/${depot}"`);
    expect(section).toContain(`href="/records/${grave}"`);
    expect(section).toContain("2 records on the map.");
    // The blurred one only at its cell's middle; the hidden and unpublished never.
    expect(body).not.toContain("29.4777777");
    for (const text of [hidden, draft, "hidden find", "unpublished map draft"]) {
      expect([text, body.includes(text)]).toEqual([text, false]);
    }
    // Its pins for the map that moves (S-3121): the two public ones, no more than the page says.
    if (liveMapAssets() !== null) {
      const facts = JSON.parse(
        (/data-live-map="([^"]*)"/.exec(section)?.[1] ?? "").replaceAll("&quot;", '"'),
      ) as { records: [number, number, string, number, string?][] };
      expect(facts.records.map((r) => r[2]).sort()).toEqual([depot, grave].sort());
      expect(section).toContain('<a href="/map" data-live-from>');
    }
    // Filters as links; images from the provider only.
    expect(section).toContain('href="/everything?map-type=StillImage"');
    expect(section).toContain('href="/everything?map-decade=1920"');
    expect(String(page.headers["content-security-policy"])).toContain(
      "img-src 'self' https://tile.openstreetmap.org;",
    );
    const stills = await get("/everything?map-type=StillImage", BROWSER);
    const narrowed = stills.body.slice(stills.body.indexOf('class="page-map page-records-map"'));
    expect(narrowed).toContain("1 record on the map.");
    expect(narrowed).toContain(`href="/records/${depot}"`);
    expect(narrowed).not.toContain(`href="/records/${grave}"`);
    expect(narrowed).toContain('<strong aria-current="true">StillImage</strong>');
  });
});

describe("exhibits on the public host (T-088i1)", () => {
  it("draw the cover's summary, days and menu, and each page's place with previous and next", async () => {
    const COVER = "4c5d6e7f-8a9b-4c0d-9e1f-3a4b5c6d7e8f";
    const ONE = "5d6e7f8a-9b0c-4d1e-8f2a-4b5c6d7e8f9a";
    const TWO = "6e7f8a9b-0c1d-4e2f-9a3b-5c6d7e8f9a0b";
    const text = (words: string) => [{ type: "text", paragraphs: [words] }];
    await publishDesign(
      {
        pages: [
          { id: ABOUT, title: "About", address: "/about", blocks: [] },
          { id: COVER, title: "Saving the <depot>", address: "/depot", blocks: text("Cover") },
          { id: ONE, title: "Arrival", address: "/depot/arrival", blocks: text("One") },
          { id: TWO, title: "Moving day", address: "/depot/moving-day", blocks: text("Two") },
        ],
        exhibits: [
          {
            id: "7f8a9b0c-1d2e-4f3a-8b4c-6d7e8f9a0b1c",
            title: "Saving the <depot>",
            coverPageId: COVER,
            pageIds: [ONE, TWO],
            summary: "How an invented town saved its <depot>.",
            opensOn: "2026-03-01",
            closesOn: "2126-12-31",
          },
        ],
      },
      undefined,
    );
    const cover = (await get("/depot", BROWSER)).body;
    expect(cover).toContain(
      '<p class="exhibit-summary">How an invented town saved its &lt;depot&gt;.</p>',
    );
    expect(cover).toContain("On view 1 March 2026 to 31 December 2126");
    expect(cover).toContain(
      '<nav class="exhibit-menu" aria-label="Exhibit: Saving the &lt;depot&gt;">',
    );
    const menu = cover.slice(cover.indexOf('<nav class="exhibit-menu"'));
    expect(menu.indexOf('href="/depot/arrival"')).toBeLessThan(
      menu.indexOf('href="/depot/moving-day"'),
    );
    const one = (await get("/depot/arrival", BROWSER)).body;
    expect(one).toContain(
      'Part of the exhibit <a href="/depot">Saving the &lt;depot&gt;</a>, page 1 of',
    );
    expect(one).toContain('<a href="/depot" rel="prev">Previous: Saving the &lt;depot&gt;</a>');
    expect(one).toContain('<a href="/depot/moving-day" rel="next">Next: Moving day</a>');
    const two = (await get("/depot/moving-day", BROWSER)).body;
    expect(two).toContain('<a href="/depot/arrival" rel="prev">Previous: Arrival</a>');
    expect(two).not.toContain('rel="next"');
    // Where Next was, the way back to the main page (S-1300).
    expect(two).toContain('<a href="/depot">Back to the main page: Saving the &lt;depot&gt;</a>');
    // A page in no exhibit shows none of it.
    const about = (await get("/about", BROWSER)).body;
    expect(about).not.toContain("exhibit");
  });

  it("never draws one core refuses, and core refuses one naming a page the site doesn't have", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
    const refused = await w.service.saveSitePagesDraft(
      as,
      w.a1,
      {
        pages: [{ id: ABOUT, title: "About", address: "/about", blocks: [] }],
        exhibits: [
          {
            id: "8a9b0c1d-2e3f-4a4b-9c5d-7e8f9a0b1c2d",
            title: "Nowhere",
            coverPageId: ABOUT,
            pageIds: ["9b0c1d2e-3f4a-4b5c-8d6e-8f9a0b1c2d3e"],
          },
        ],
      },
      { expectedVersion: draft.pages?.version ?? 0 },
    );
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["unknown_page"]);
    // Stored by hand, past core: a bad exhibit isn't drawn, the page still is.
    const bad = "8a9b0c1d-2e3f-4a4b-9c5d-7e8f9a0b1c2d";
    await w.db.execute(sql`
      INSERT INTO public.site_page_parts
        (organization_id, site_id, id, kind, live, live_position, next_position, version,
         live_version, changed_by, live_changed_by, live_changed_at)
      VALUES (${w.a}::uuid, ${w.a1}::uuid, ${bad}::uuid, 'exhibit',
              ${JSON.stringify({ id: bad, title: "<script>" })}::jsonb, 9, 9, 1, 1,
              ${w.root}::uuid, ${w.root}::uuid, now())`);
    await w.db.execute(sql`
      INSERT INTO public.site_exhibit_pages
        (organization_id, site_id, live, page_id, exhibit_id, position)
      SELECT organization_id, site_id, true, id, ${bad}::uuid, 0 FROM public.site_page_parts
      WHERE site_id = ${w.a1}::uuid AND live_address = '/about'
      ON CONFLICT (organization_id, site_id, live, page_id) DO UPDATE SET exhibit_id = ${bad}::uuid`);
    const about = await get("/about", BROWSER);
    expect(about.statusCode).toBe(200);
    expect(about.body).not.toContain("exhibit");
    expect(about.body).not.toContain("<script>");
  });
});

describe("an exhibit nobody has published yet (T-207b, D-1051)", () => {
  const MAIN = "1a7e2b3c-4d5e-4f60-8a1b-2c3d4e5f6071";
  const HALL = "2b8f3c4d-5e6f-4a71-9b2c-3d4e5f607182";
  const HOME = "3c9a4d5e-6f7a-4b82-8c3d-4e5f60718293";
  const SECRET = "4dab5e6f-7a8b-4c93-9d4e-5f60718293a4";
  const LINKS = {
    type: "links",
    items: [
      { label: "Come and see the unseen", link: { type: "page", pageId: MAIN } },
      { label: "The unseen hall", link: { type: "page", pageId: HALL } },
      { label: "About", link: { type: "page", pageId: HOME } },
    ],
  };
  const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
  const text = (words: string) => [{ type: "text", paragraphs: [words] }];

  it("is found nowhere: not at its addresses, in menus, links, lists, the sitemap or a redirect", async () => {
    await clearSitePages(w.db, w.a1);
    // The hall was once a page of the site's own, and an old link was sent on to it.
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [
          { id: HOME, title: "About us", address: "/about-us", blocks: [LINKS] },
          {
            id: MAIN,
            title: "Quietly unseen",
            address: "/exhibits/unseen",
            blocks: text("Whisper"),
          },
          { id: HALL, title: "Hall of the unseen", address: "/hall", blocks: text("Murmur") },
          {
            id: "5ebc6f7a-8b9c-4da4-8e5f-60718293a4b5",
            title: "Everything here",
            address: "/everything",
            blocks: [],
            blueprint: {
              v: 1,
              elements: [
                {
                  id: "aaaaaa1",
                  elType: "container",
                  settings: {},
                  elements: [
                    { id: "aaaaaa2", elType: "widget", widgetType: "sitemap", settings: {} },
                  ],
                },
              ],
            },
          },
        ],
        exhibits: [
          {
            id: SECRET,
            title: "The unseen exhibit",
            coverPageId: MAIN,
            pageIds: [HALL],
            summary: "Nobody may know.",
          },
        ],
        versions: {
          [HOME]: 0,
          [MAIN]: 0,
          [HALL]: 0,
          [SECRET]: 0,
          "5ebc6f7a-8b9c-4da4-8e5f-60718293a4b5": 0,
        },
      }),
    );
    const draft = ok(await w.service.readSiteDesignDraft(as(), w.a1));
    ok(
      await w.service.saveSiteMenusDraft(
        as(),
        w.a1,
        {
          main: [
            { label: "Unseen, top", link: { type: "page", pageId: MAIN } },
            {
              label: "Explore",
              children: [
                { label: "Unseen, under", link: { type: "page", pageId: HALL } },
                { label: "Records", link: { type: "standard", page: "browse" } },
              ],
            },
          ],
          footer: [{ label: "Unseen, foot", link: { type: "page", pageId: MAIN } }],
        },
        { expectedVersion: draft.menus?.version ?? 0 },
      ),
    );
    const asked = await w.service.publishSiteDesign(as(), w.a1);
    const confirm = (asked.ok ? [] : asked.issues).map((i) => ({
      code: i.path[1],
      key: i.path[2],
    }));
    ok(await w.service.publishSiteDesign(as(), w.a1, { confirm }));
    ok(
      await w.service.saveSiteRedirect(
        as(),
        w.a1,
        { from: "/old-hall", to: "/exhibits/unseen/hall" },
        { mode: "create" },
      ),
    );
    const nowhere = await get("/no-such-place", BROWSER);
    expect(nowhere.statusCode).toBe(404);
    for (const address of [
      "/exhibits/unseen",
      "/exhibits/unseen/",
      "/EXHIBITS/unseen",
      "/exhibits/unseen/hall",
      "/hall",
      "/old-hall",
      `/site/page/${MAIN}.css`,
      `/site/pages/${MAIN}.css`,
    ]) {
      const answer = await get(address, BROWSER);
      expect([address, answer.statusCode]).toEqual([address, 404]);
      expect([address, answer.headers.location]).toEqual([address, undefined]);
      expect(answer.body).not.toMatch(/unseen|whisper|murmur|nobody may/i);
      // A browser is told the very same as for an address that never was.
      if (answer.headers["content-type"]?.toString().startsWith("text/html") === true)
        expect(answer.body).toBe(nowhere.body);
    }
    for (const address of [
      "/",
      "/about-us",
      "/everything",
      "/browse",
      "/search?q=unseen",
      "/sitemap.xml",
      "/sitemap.txt",
      "/robots.txt",
      "/site/map",
      "/records",
      "/api/public/records?q=unseen",
      "/exhibits",
    ]) {
      const { body } = await get(address, BROWSER);
      expect([
        address,
        /come and see|unseen (hall|exhibit)|quietly|unseen, |hall of|nobody may|exhibits\/unseen/i.exec(
          body,
        )?.[0],
      ]).toEqual([address, undefined]);
    }
    expect((await get("/about-us", BROWSER)).body).toContain(">About<");
  });

  it("is found once it is published, and gone again once it is taken down", async () => {
    ok(await w.service.publishSiteExhibit(as(), w.a1, SECRET));
    expect((await get("/exhibits/unseen", BROWSER)).body).toContain("Whisper");
    const about = (await get("/about-us", BROWSER)).body;
    expect(about).toContain('href="/exhibits/unseen"');
    expect(about).toContain("Unseen, under");
    expect((await get("/old-hall", BROWSER)).headers.location).toBe("/exhibits/unseen/hall");
    expect((await get("/sitemap.xml")).body).toContain("/exhibits/unseen/hall");
    ok(await w.service.unpublishSiteExhibit(as(), w.a1, SECRET));
    for (const address of ["/exhibits/unseen", "/exhibits/unseen/hall", "/old-hall"])
      expect([address, (await get(address, BROWSER)).statusCode]).toEqual([address, 404]);
    for (const address of ["/", "/about-us", "/everything", "/sitemap.xml"])
      expect([address, /unseen/i.exec((await get(address, BROWSER)).body)?.[0]]).toEqual([
        address,
        undefined,
      ]);
  });

  it("shows visitors what was published while its draft says something else", async () => {
    ok(await w.service.publishSiteExhibit(as(), w.a1, SECRET));
    const { version } = ok(await w.service.readSitePage(as(), w.a1, HALL));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [
          {
            id: HALL,
            title: "Renamed in secret",
            address: "/exhibits/unseen/new-hall",
            blocks: [],
          },
        ],
        versions: { [HALL]: version },
      }),
    );
    // The site is published meanwhile: nothing of the exhibit's draft goes with it.
    const about = ok(await w.service.readSitePage(as(), w.a1, HOME));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [{ ...(about.document as object), title: "About all of us" }],
        versions: { [HOME]: about.version },
      }),
    );
    ok(await w.service.publishSiteDesign(as(), w.a1));
    expect((await get("/about-us", BROWSER)).body).toContain("About all of us");
    expect((await get("/exhibits/unseen/new-hall", BROWSER)).statusCode).toBe(404);
    const cover = (await get("/exhibits/unseen", BROWSER)).body;
    expect(cover).toContain('href="/exhibits/unseen/hall"');
    expect(cover).not.toContain("Renamed in secret");
    ok(await w.service.unpublishSiteExhibit(as(), w.a1, SECRET));
    // The menus as the other tests find them.
    const { version: menus } = ok(await w.service.readSiteMenus(as(), w.a1));
    expect(menus).toBeGreaterThan(0);
    ok(
      await w.service.saveSiteMenusDraft(
        as(),
        w.a1,
        { main: [], footer: [] },
        { expectedVersion: 0 },
      ),
    );
    ok(await w.service.publishSiteDesign(as(), w.a1));
  });
});

describe("an exhibit's own header and menus on its pages (T-207c, D-1052)", () => {
  const MAIN = "1b7e2b3c-4d5e-4f60-8a1b-2c3d4e5f6071";
  const DEPOT = "2c8f3c4d-5e6f-4a71-9b2c-3d4e5f607182";
  const LATER = "3d9a4d5e-6f7a-4b82-8c3d-4e5f60718293";
  const OWN = "4eab5e6f-7a8b-4c93-9d4e-5f60718293a4";
  const RAIL = "5fbc6f7a-8b9c-4da4-8e5f-60718293a4b5";
  const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
  const toPage = (label: string, pageId: string) => ({ label, link: { type: "page", pageId } });
  const text = (words: string) => [{ type: "text", paragraphs: [words] }];
  const header = (body: string) =>
    body.slice(body.indexOf("<header"), body.indexOf("</header>")).replaceAll(/\s+/g, " ");
  const footer = (body: string) => body.slice(body.indexOf("<footer")).replaceAll(/\s+/g, " ");
  const sheets = (body: string) =>
    [...body.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].map((m) => m[1] ?? "");
  /** Saves the exhibit as `change` makes it, and publishes it. */
  async function change(more: object): Promise<void> {
    const now = ok(await w.service.readSiteExhibit(as(), w.a1, RAIL));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...now.exhibit, ...more }],
        versions: { [RAIL]: now.version },
      }),
    );
    ok(await w.service.publishSiteExhibit(as(), w.a1, RAIL));
  }

  it("stand where the site's do, with a link back, and the site's footer", async () => {
    await publishDesign(
      {
        pages: [
          { id: OWN, title: "Ours", address: "/ours", blocks: text("Ours") },
          { id: MAIN, title: "Trains", address: "/trains", blocks: text("Trains") },
          { id: DEPOT, title: "The depot", address: "/trains/depot", blocks: text("Depot") },
          { id: LATER, title: "Not yet", address: "/trains/not-yet", draft: true, blocks: [] },
        ],
      },
      { main: [toPage("Ours here", OWN)], footer: [toPage("Ours below", OWN)] },
    );
    const site = (await get("/ours", BROWSER)).body;
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [
          {
            id: RAIL,
            title: "Trains <of> the town",
            coverPageId: MAIN,
            pageIds: [DEPOT, LATER],
          },
        ],
        versions: { [RAIL]: 0 },
      }),
    );
    ok(await w.service.publishSiteExhibit(as(), w.a1, RAIL));
    for (const address of ["/trains", "/trains/depot"]) {
      const { body } = await get(address, BROWSER);
      const top = header(body);
      expect(top).toContain('<a class="site-link" href="/" >Back to Invented &lt;Harbour&gt;');
      expect(top).toContain('<a href="/trains">Trains &lt;of&gt; the town</a>');
      expect(top).toContain('<li><a href="/trains/depot">The depot</a></li>');
      expect(top).not.toContain("Ours here");
      // One of its pages still marked as a draft is named nowhere.
      expect(body).not.toContain("Not yet");
      expect(footer(body)).toBe(footer(site));
      // Its styles are its own, and read as a stylesheet.
      expect(sheets(body)).toEqual([
        expect.stringMatching(new RegExp(`^/site/exhibit-styles/${RAIL}\\.css\\?v=[0-9a-f]{16}$`)),
      ]);
      const sheet = await get(sheets(body)[0] ?? "");
      expect(sheet.headers["content-type"]).toContain("text/css");
      expect(sheet.body).toContain(".site-link");
    }
    // The site's own pages are exactly as they were.
    expect((await get("/ours", BROWSER)).body).toBe(site);
    expect(sheets(site)).toEqual([expect.stringMatching(/^\/site\.css\?v=/)]);
  });

  it("are the exhibit's own to change: its menus, words, picture and elements", async () => {
    await change({
      header: { blocks: [], back: "To the <museum>", picture: { kind: "color", color: "accent" } },
      menu: [
        toPage("Begin", MAIN),
        { label: "Stops", children: [toPage("Depot", DEPOT), toPage("Later stop", LATER)] },
        { label: "Unseen lantern", link: { type: "record", recordId: hidden } },
        { label: "Lantern", link: { type: "record", recordId: shown } },
      ],
    });
    const plain = (await get("/trains", BROWSER)).body;
    const top = header(plain);
    expect(top).toContain(">To the &lt;museum&gt;</a >");
    expect(top).toContain('<a href="/trains">Begin</a>');
    expect(top).toContain("<summary>Stops</summary>");
    expect(top).toContain(`href="/records/${shown}"`);
    expect(plain).not.toMatch(/Later stop|Unseen lantern/);
    expect(plain).toContain('<div class="home-banner" aria-hidden="true"></div>');
    const widget = (id: string, widgetType: string, settings: object = {}) => ({
      id,
      elType: "widget",
      widgetType,
      settings,
    });
    await change({
      header: {
        blocks: [],
        blueprint: {
          v: 1,
          elements: [
            {
              id: "box",
              elType: "container",
              settings: {},
              elements: [
                widget("a", "site-logo"),
                widget("b", "nav-menu"),
                widget("c", "nav-menu", { menu: "mabcdefgh" }),
                widget("d", "site-link", { label: "Out of here" }),
              ],
            },
          ],
        },
      },
      more: [{ id: "mabcdefgh", name: "Sources", items: [toPage("Papers", DEPOT)] }],
    });
    const { body } = await get("/trains/depot", BROWSER);
    const made = header(body);
    expect(made).toMatch(/Trains &lt;of&gt; the town[\s\S]*Begin[\s\S]*Papers[\s\S]*Out of here/);
    expect(made).toContain('aria-label="Sources"');
    expect(sheets(body)).toHaveLength(2);
    for (const sheet of sheets(body)) {
      expect(sheet).toContain(`/site/exhibit-styles/${RAIL}`);
      expect((await get(sheet)).statusCode).toBe(200);
    }
    // The site's page still has none of it.
    expect((await get("/ours", BROWSER)).body).not.toMatch(/Out of here|Papers|exhibit-styles/);
  });

  it("are sent to nobody once the exhibit is down, and never while they are a draft", async () => {
    const now = ok(await w.service.readSiteExhibit(as(), w.a1, RAIL));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...now.exhibit, menu: [toPage("Whispered", MAIN)] }],
        versions: { [RAIL]: now.version },
      }),
    );
    expect((await get("/trains", BROWSER)).body).not.toContain("Whispered");
    ok(await w.service.unpublishSiteExhibit(as(), w.a1, RAIL));
    for (const path of [`${RAIL}.css`, `${RAIL}-blueprint.css`, `${MAIN}.css`, "nonsense"]) {
      const answer = await get(`/site/exhibit-styles/${path}`);
      expect([path, answer.statusCode]).toEqual([path, 404]);
      expect(answer.body).not.toMatch(/trains|whisper/i);
    }
  });

  it("aren't given to an exhibit from before it had its own: it is shown as it was", async () => {
    await clearSitePages(w.db, w.a1);
    await publishDesign(
      {
        pages: [
          { id: OWN, title: "Ours", address: "/ours", blocks: text("Ours") },
          { id: MAIN, title: "Trains", address: "/trains", blocks: text("Trains") },
          { id: DEPOT, title: "The depot", address: "/trains/depot", blocks: text("Depot") },
        ],
        exhibits: [{ id: RAIL, title: "Trains", coverPageId: MAIN, pageIds: [DEPOT] }],
      },
      undefined,
    );
    const { body } = await get("/trains", BROWSER);
    expect(header(body)).toContain("Ours here");
    expect(body).not.toContain("site-link");
    expect(sheets(body)).toEqual([expect.stringMatching(/^\/site\.css\?v=/)]);
    // The menus as the other tests find them.
    await clearSitePages(w.db, w.a1);
    await publishDesign(undefined, { main: [], footer: [] });
  });
});

describe("the Oculus icon and 'Powered by Oculus' on the public host (T-108, T-109)", () => {
  it("names the icon in every page's head and serves each icon file with its type", async () => {
    const { readFileSync } = await import("node:fs");
    const design = new URL("../../../design/icon/", import.meta.url);
    for (const path of ["/about", "/no-such-page", "/search"]) {
      const page = await get(path, BROWSER);
      expect([
        path,
        page.body.includes('<link rel="icon" href="/favicon.ico" sizes="any" />'),
      ]).toEqual([path, true]);
      expect(page.body).toContain(
        '<link rel="icon" href="/oculus-icon.svg" type="image/svg+xml" />',
      );
      expect(page.body).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
      expect(page.body).toContain(
        '<a href="https://github.com/hirejohndougan-art/Oculus" rel="noopener">Powered by Oculus</a>',
      );
    }
    for (const [name, type] of [
      ["favicon.ico", "image/x-icon"],
      ["oculus-icon.svg", "image/svg+xml"],
      ["apple-touch-icon.png", "image/png"],
    ] as const) {
      const reply = await get(`/${name}`);
      expect([name, reply.statusCode, reply.headers["content-type"]?.split(";")[0]]).toEqual([
        name,
        200,
        type,
      ]);
      expect(reply.rawPayload.equals(readFileSync(new URL(name, design)))).toBe(true);
      expect(reply.headers["x-content-type-options"]).toBe("nosniff");
      if (name.endsWith(".svg")) {
        // Opened on its own, the SVG can run nothing.
        expect(reply.headers["content-security-policy"]).toContain("sandbox");
      }
    }
    // Only those three: nothing else from the design folder is served.
    for (const path of ["/icon-512.png", "/README.md", "/favicon.ico/x", "/oculus-icon-1024.png"]) {
      expect([path, (await get(path)).statusCode]).toEqual([path, 404]);
    }
  });
});

describe("the artifact icons on the public host (T-124)", () => {
  it("serves an icon by exact id as a sandboxed SVG, and nothing else from that path", async () => {
    const reply = await get("/site/artifact-icons/letter.svg");
    expect(reply.statusCode).toBe(200);
    expect(reply.headers["content-type"]?.split(";")[0]).toBe("image/svg+xml");
    expect(reply.headers["x-content-type-options"]).toBe("nosniff");
    expect(reply.headers["content-security-policy"]).toContain("sandbox");
    expect(reply.body).toMatch(/^<svg [^>]*viewBox="0 0 64 64"/);
    expect((await get("/site/artifact-icons/letter-teal.svg")).statusCode).toBe(200);
    for (const path of [
      "/site/artifact-icons/no-such-icon.svg",
      "/site/artifact-icons/letter",
      "/site/artifact-icons/%3Cscript%3E.svg",
    ]) {
      expect([path, (await get(path)).statusCode]).toEqual([path, 404]);
    }
    // An encoded slash never reaches the handler: the router refuses it first.
    expect((await get("/site/artifact-icons/..%2Fsite.css")).statusCode).toBe(400);
  });
});

describe("the home page at / (D-222)", () => {
  const HOME = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";

  it("is the site's own welcome in its theme while no page is at /, never the old placeholder", async () => {
    await publishDesign({ pages: [] }, undefined);
    const home = await get("/", BROWSER);
    expect(home.statusCode).toBe(200);
    expect(home.body).toContain('<h1 id="home-title">Invented &lt;Harbour&gt; &amp; Society</h1>');
    // The search hero and the default menu (T-113).
    expect(home.body).toContain(
      '<form class="home-search" action="/search" method="get" role="search">',
    );
    expect(home.body).toContain('<a href="/browse">Browse</a>');
    expect(home.body).toContain('href="/site.css');
    expect(home.body).toContain('<label for="home-q">Search the collection</label>');
    expect(home.body).not.toContain("being built");
  });

  it("is the live page at / once one is published, and the old welcome again once it is gone", async () => {
    await publishDesign(
      {
        pages: [
          {
            id: HOME,
            title: "Welcome to the invented harbour",
            address: "/",
            blocks: [{ type: "text", paragraphs: ["Our <home> page."] }],
          },
        ],
      },
      {
        main: [{ label: "Home", link: { type: "page", pageId: HOME } }],
        footer: [],
      },
    );
    const home = await get("/", BROWSER);
    expect(home.statusCode).toBe(200);
    expect(home.body).toContain("<h1>Welcome to the invented harbour</h1>");
    expect(home.body).toContain("Our &lt;home&gt; page.");
    expect(home.body).not.toContain("Search the collection");
    // A menu link to the home page goes to /.
    expect(home.body).toMatch(/<a href="\/"[^>]*>Home<\/a>/);
    // `/` is the home page however it is asked for, as D-109's page was.
    expect((await get("/", "application/json")).statusCode).toBe(200);
    expect((await get("/")).statusCode).toBe(200);

    await publishDesign({ pages: [] }, { main: [], footer: [] });
    const after = await get("/", BROWSER);
    expect(after.body).not.toContain("Welcome to the invented harbour");
    expect(after.body).toContain("Search the collection");
  });
});

// Usage statistics of a site's pages that aren't an item's (S-626): counted
// by address through the whole server, only where a page is, never who.
describe("usage statistics of the home page, browse and the site's own pages (S-626)", () => {
  it("counts each by its address without its query, and never an address that isn't a page", async () => {
    await publishDesign(
      { pages: [{ id: ABOUT, title: "About <us> & more", address: "/about", blocks: [] }] },
      undefined,
    );
    const env = {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_FILES_DIR: filesDir,
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
    };
    const visits = async (
      paths: readonly (readonly [string, Record<string, string>?])[],
      more: Record<string, string> = {},
    ): Promise<Record<string, number>> => {
      await w.db.execute(sql`DELETE FROM public.usage_counts`);
      const server = await buildAdminServer({
        db: w.db,
        publicDb: reader,
        env: { ...env, ...more },
        adminFiles: loadAdminFiles(dir),
        log: () => undefined,
      });
      for (const [url, headers = {}] of paths) {
        const method = headers.method === "HEAD" ? "HEAD" : "GET";
        await server.inject({
          method,
          url,
          headers: {
            host: "127.0.0.1",
            accept: BROWSER,
            "user-agent": "Mozilla/5.0 (X11; Linux x86_64) InventedBrowser/1.0",
            ...headers,
          },
        });
      }
      // What is counted is written as the server closes.
      await server.close();
      const rows = await w.db.rows<{ kind: string; subject: string; count: string }>(sql`
        SELECT kind, subject, count::text AS count FROM public.usage_counts
        WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid`);
      return Object.fromEntries(rows.map((r) => [`${r.kind} ${r.subject}`, Number(r.count)]));
    };
    expect(
      await visits([
        ["/", { referer: "https://www.news.example/story?id=secret" }],
        ["/?from=a-private-link"],
        ["/about"],
        ["/About/?q=typed"],
        ["/browse"],
        ["/browse?page=1"],
        ["/news"],
        // Nothing answers these: counted apart (S-2860), without their query.
        ["/no-such-page?from=someone"],
        ["/no-such-page/"],
        ["/news/no-such-post"],
        // Never a file, a program's guess, anything encoded or with an @, or a list past its end.
        ["/old.php"],
        ["/wp-login"],
        ["/unsubscribe/someone@example.org"],
        ["/caf%C3%A9"],
        ["/browse?page=999"],
        ["/no-such-page", { "user-agent": "Googlebot/2.1" }],
        // Not visitors.
        ["/about", { "user-agent": "Googlebot/2.1" }],
        ["/about", { "sec-purpose": "prefetch" }],
        ["/about", { method: "HEAD" }],
        ["/about", { accept: "application/json" }],
        // Another host of this server isn't the site.
        ["/", { host: "localhost" }],
      ]),
    ).toEqual({
      "missed /news/no-such-post": 1,
      "missed /no-such-page": 2,
      "page /": 2,
      "page /about": 2,
      "page /browse": 2,
      "page /news": 1,
      "referrer news.example": 1,
    });
    const day = new Date().toISOString().slice(0, 10);
    const asked = { siteId: w.a1, from: day, to: day, unit: "day" };
    const report = ok(
      await w.service.usageStatistics({ organizationId: w.a, actor: actorOf(w.root) }, asked),
    );
    expect(report.totals).toMatchObject({ pages: 7, views: 0 });
    expect(report.periods).toEqual([expect.objectContaining({ period: day, pages: 7 })]);
    expect(report.topPages).toEqual([
      { address: "/", title: null, count: 2 },
      { address: "/about", title: "About <us> & more", count: 2 },
      { address: "/browse", title: null, count: 2 },
      { address: "/news", title: null, count: 1 },
    ]);
    // The managers' list of them (S-2860): less what is sent on, answered now, or ignored.
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const missed = async () => ok(await w.service.siteMissedAddresses(as, w.a1));
    expect(await missed()).toEqual([
      { address: "/no-such-page", count: 2 },
      { address: "/news/no-such-post", count: 1 },
    ]);
    expect(ok(await w.service.ignoreSiteAddress(as, w.a1, "/news/no-such-post", true))).toEqual([
      { address: "/no-such-page", count: 2 },
    ]);
    expect(
      ok(await w.service.ignoreSiteAddress(as, w.a1, "/news/no-such-post", false)),
    ).toHaveLength(2);
    ok(
      await w.service.saveSiteRedirect(
        as,
        w.a1,
        { from: "/no-such-page", to: "/about" },
        { mode: "create" },
      ),
    );
    expect(await missed()).toEqual([{ address: "/news/no-such-post", count: 1 }]);
    ok(await w.service.removeSiteRedirect(as, w.a1, "/no-such-page"));
    for (const [who, address] of [
      [w.cataloger, "/x"],
      [w.root, "/x y"],
      [w.root, "//elsewhere.example"],
    ] as const) {
      const refused = await w.service.ignoreSiteAddress(
        { organizationId: w.a, actor: actorOf(who) },
        w.a1,
        address,
        true,
      );
      expect([address, refused.ok]).toEqual([address, false]);
    }
    // One site's day holds only so many different ones: anyone can make them up.
    const { addUsageCounts, MAX_MISSED_A_DAY } = await import("@oculus/db/on-demand");
    const made = Array.from({ length: MAX_MISSED_A_DAY }, (_, n) => ({
      organizationId: w.a,
      siteId: w.a2,
      day,
      kind: "missed" as const,
      subject: `/made-up-${String(n)}`,
      count: 1,
    }));
    await addUsageCounts(w.db, made);
    const more = { ...made[0], subject: "/one-more" } as (typeof made)[number];
    expect(await addUsageCounts(w.db, [more])).toBe(0);
    expect(await addUsageCounts(w.db, made.slice(0, 1))).toBe(1);
    const { usageCsv } = await import("./staff-api.js");
    expect(usageCsv(report)).toContain('"Most viewed pages","Address","Views"');
    expect(usageCsv(report)).toContain('"About <us> & more","/about","2"');
    // Another organization's or a cataloger's answer: as a missing site.
    const other = await w.service.usageStatistics(
      { organizationId: w.a, actor: actorOf(w.cataloger) },
      asked,
    );
    expect(other.ok).toBe(false);
    // Turned off for the install: nothing at all.
    expect(await visits([["/"], ["/about"]], { OCULUS_USAGE_STATISTICS: "off" })).toEqual({});
  });
});
