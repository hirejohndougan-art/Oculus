// A site's own pages and its menus on its public host (T-084d3, D-159,
// D-161, migration 0101) through the real admin server: a live page drawn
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
import { pngOf } from "../../service/src/images.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER, FILE_NAME_HEADER } from "./staff-api.js";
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

const ABOUT = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const VISIT = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
let shown = "";
let hidden = "";

async function publishDesign(pages: unknown, menus: unknown): Promise<void> {
  const as = { organizationId: w.a, actor: actorOf(w.root) };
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
          { label: "Donate", link: { type: "url", url: "https://example.org/give?a=1&b=2" } },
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
    expect(body).toContain('href="https://example.org/give?a=1&amp;b=2"');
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
    // The public reader reads them through its functions, and no table.
    await expect(reader.rows(sql`SELECT * FROM public.site_news_posts`)).rejects.toThrow(
      /permission denied/,
    );
    const [row] = await reader.rows<{ found: unknown }>(sql`
      SELECT public.public_site_news_post(${w.a}::uuid, ${w.a1}::uuid, 'secret-draft') AS found`);
    expect(row?.found).toBeNull();
    expect(await checkPublicReaderConnection(reader)).toEqual([]);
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
