// A page's popup on the site's public pages (T-088g, D-177, migration
// 0237) through the real admin server: the global block it shows drawn in
// a non-modal box after the page's content, titled, closed by a button that
// needs no script; its records only while public on the site; nothing when
// the stored global block can't be drawn; and the box's style in site.css.
// Every name and record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  readPublicSitePage,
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
  readerRole = `oculus_t088g_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t088g-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t088g-files-"));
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

const G_NOTICE = "9d3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";

describe("a page's popup on the public site", () => {
  it("draws the global block in a titled box after the page, closed without script", async () => {
    shown = (await makeObject(w, w.a, w.a1, "An invented public bell")).id;
    await publishAs(w, w.a, shown);
    hidden = (await makeObject(w, w.a, w.a1, "An invented draft bell")).id;
    await publishDesign(
      {
        pages: [
          {
            id: ABOUT,
            title: "About",
            address: "/about",
            blocks: [{ type: "text", paragraphs: ["The page itself."] }],
            popup: { globalId: G_NOTICE, title: "Closed <Monday>" },
          },
          { id: VISIT, title: "Visit", address: "/visit", blocks: [] },
        ],
        globals: [
          {
            id: G_NOTICE,
            name: "Holiday notice",
            blocks: [
              { type: "text", paragraphs: ["We reopen on <b>Tuesday</b>."] },
              {
                type: "links",
                items: [
                  { label: "Our bell", link: { type: "record", recordId: shown } },
                  { label: "A secret bell", link: { type: "record", recordId: hidden } },
                ],
              },
            ],
          },
        ],
      },
      undefined,
    );
    const page = await get("/about", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    expect(body).toContain('<dialog open class="site-popup" aria-labelledby="site-popup-title">');
    expect(body).toContain('<h2 id="site-popup-title">Closed &lt;Monday&gt;</h2>');
    expect(body).toContain("We reopen on &lt;b&gt;Tuesday&lt;/b&gt;.");
    // Closed by a plain form post, with a notice about the one cookie it sets (T-088g2).
    expect(body).toContain('<form method="post" action="/site/popup/close">');
    expect(body).toContain(`<input type="hidden" name="popup" value="${G_NOTICE}"`);
    expect(body).toContain('<input type="hidden" name="return" value="/about"');
    expect(body).toContain("Closing this box saves one small cookie in your browser");
    expect(body).toContain(`href="/records/${shown}"`);
    expect(body).not.toContain(hidden);
    expect(body).not.toContain("secret bell");
    expect(body).not.toContain("Holiday notice");
    expect(body).not.toMatch(/<script/i);
    // After the page's own content.
    expect(body.indexOf("The page itself.")).toBeLessThan(body.indexOf("<dialog"));
    // Only on the page that has it.
    expect((await get("/visit", BROWSER)).body).not.toContain("<dialog");
    // Its style comes from the site's stylesheet, never inline.
    const css = await get("/site.css", "text/css");
    expect(css.body).toContain(".site-popup{position:fixed;");
  });

  it("reads the popup's global block, and its records, through the public reader", async () => {
    const found = await readPublicSitePage(reader, w.a, w.a1, "/about");
    expect(Object.keys(found?.globals ?? {})).toEqual([G_NOTICE]);
    expect(found?.publicRecords).toEqual([shown]);
    expect(
      Object.keys((await readPublicSitePage(reader, w.a, w.a1, "/visit"))?.globals ?? {}),
    ).toEqual([]);
  });

  it("draws no box when the stored global block can't be drawn", async () => {
    await w.db.execute(sql`
      UPDATE public.site_pages
      SET pages = jsonb_set(pages, '{globals,0,blocks,0}', '{"type":"script","src":"x"}'::jsonb),
          version = version + 1, changed_at = clock_timestamp()
      WHERE site_id = ${w.a1}::uuid`);
    const page = await get("/about", BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("The page itself.");
    expect(page.body).not.toContain("<dialog");
  });

  it("remembers a closed popup in one small cookie, and shows it once (T-088g2, D-203)", async () => {
    // The page set up by the first test is gone from the third test's damage: put it back.
    await w.db.execute(sql`
      UPDATE public.site_pages
      SET pages = jsonb_set(pages, '{globals,0,blocks,0}', '{"type":"text","paragraphs":["We reopen."]}'::jsonb),
          version = version + 1, changed_at = clock_timestamp()
      WHERE site_id = ${w.a1}::uuid`);
    const post = (payload: string, cookie?: string, host = "127.0.0.1") =>
      app.inject({
        method: "POST",
        url: "/site/popup/close",
        headers: {
          host,
          origin: `http://${host}`,
          "content-type": "application/x-www-form-urlencoded",
          ...(cookie === undefined ? {} : { cookie }),
        },
        payload,
      });
    const withCookie = (cookie?: string) =>
      app.inject({
        method: "GET",
        url: "/about",
        headers: {
          host: "127.0.0.1",
          accept: BROWSER,
          ...(cookie === undefined ? {} : { cookie }),
        },
      });
    expect((await withCookie()).body).toContain("<dialog");

    const closed = await post(`popup=${G_NOTICE}&return=%2Fabout`);
    expect(closed.statusCode).toBe(303);
    expect(closed.headers.location).toBe("/about");
    const set = String(closed.headers["set-cookie"]);
    // The host-only functional cookie: nothing but the popup's ID, a year, no script access.
    expect(set).toMatch(
      new RegExp(
        `^__Host-oculus_popups=${G_NOTICE}; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax$`,
      ),
    );
    const cookie = `__Host-oculus_popups=${G_NOTICE}`;
    const again = await withCookie(cookie);
    expect(again.statusCode).toBe(200);
    expect(again.body).toContain("The page itself.");
    expect(again.body).not.toContain("<dialog");
    expect(again.body).not.toContain("site-popup-title");
    // Another popup's ID in the cookie closes nothing here; text that isn't an ID is dropped.
    expect((await withCookie(`__Host-oculus_popups=${VISIT}`)).body).toContain("<dialog");
    expect((await withCookie("__Host-oculus_popups=x_y-z")).body).toContain("<dialog");
    // Closing a second popup keeps the first, and closing one twice keeps one copy.
    const second = await post(`popup=${VISIT}&return=%2Fvisit`, cookie);
    expect(String(second.headers["set-cookie"])).toContain(`oculus_popups=${G_NOTICE}_${VISIT};`);
    const twice = await post(`popup=${G_NOTICE}&return=%2Fabout`, cookie);
    expect(String(twice.headers["set-cookie"])).toContain(`oculus_popups=${G_NOTICE};`);
  });

  it("sets nothing for a popup ID that isn't one, and sends a visitor back only to this site", async () => {
    const post = (payload: string) =>
      app.inject({
        method: "POST",
        url: "/site/popup/close",
        headers: {
          host: "127.0.0.1",
          origin: "http://127.0.0.1",
          "content-type": "application/x-www-form-urlencoded",
        },
        payload,
      });
    for (const bad of [
      "popup=nope",
      "popup=",
      "",
      `popup=${G_NOTICE}_${VISIT}`,
      "popup=%3Cscript%3E",
    ]) {
      const reply = await post(`${bad}&return=%2Fabout`);
      expect(reply.statusCode).toBe(303);
      expect(reply.headers["set-cookie"]).toBeUndefined();
    }
    for (const away of ["https://evil.example/", "//evil.example/x", "/\\evil.example", ""]) {
      const reply = await post(`popup=${G_NOTICE}&return=${encodeURIComponent(away)}`);
      expect(reply.statusCode).toBe(303);
      expect(reply.headers.location).toBe("/");
    }
  });

  it("refuses a close from another site's page, and the page sets no other cookie", async () => {
    const cross = await app.inject({
      method: "POST",
      url: "/site/popup/close",
      headers: {
        host: "127.0.0.1",
        origin: "http://evil.example",
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: `popup=${G_NOTICE}&return=%2Fabout`,
    });
    expect(cross.statusCode).toBeGreaterThanOrEqual(400);
    expect(cross.headers["set-cookie"]).toBeUndefined();
    // Showing the popup sets no cookie: only closing it does.
    expect((await get("/about", BROWSER)).headers["set-cookie"]).toBeUndefined();
  });
});
