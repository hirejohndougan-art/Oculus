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
import { newSiteId } from "@oculus/core";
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
import { actorOf, makeObject, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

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
