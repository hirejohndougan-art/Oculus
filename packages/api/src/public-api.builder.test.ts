// Builder pages on the public host over the server (T-131d, T-131o,
// D-247): sections, columns and widgets drawn as the simple editor's blocks
// are, a global widget's block found by the public read, formatted text
// written by the server with links only where they may be shown, and the
// page's own stylesheet served from the live page. Every name is invented.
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
  readerRole = `oculus_t131_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t131-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t131-files-"));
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

const B_PAGE = "2e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const G_NOTE = "9d3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";

describe("a builder page on the public site, over the server", () => {
  it("draws its widgets, global widgets and formatted text, and serves its stylesheet", async () => {
    shown = (await makeObject(w, w.a, w.a1, "An invented public lamp")).id;
    await publishAs(w, w.a, shown);
    hidden = (await makeObject(w, w.a, w.a1, "An invented draft lamp")).id;
    await publishDesign(
      {
        pages: [
          {
            id: B_PAGE,
            title: "Visit",
            address: "/visit",
            blocks: [],
            layout: {
              sections: [
                {
                  id: "sec001",
                  kind: "section",
                  style: { desktop: { background: "surface" } },
                  children: [
                    {
                      id: "col001",
                      kind: "column",
                      span: { desktop: 12 },
                      children: [
                        {
                          id: "wid001",
                          kind: "widget",
                          widget: "richtext",
                          settings: {
                            content: [
                              {
                                type: "paragraph",
                                runs: [
                                  { text: "Open " },
                                  { text: "<b>Tuesday</b>", bold: true },
                                  { text: ", see the " },
                                  { text: "lamp", link: { type: "record", recordId: shown } },
                                  { text: " and the " },
                                  {
                                    text: "secret lamp",
                                    link: { type: "record", recordId: hidden },
                                  },
                                ],
                              },
                              {
                                type: "list",
                                ordered: false,
                                items: [[{ text: "Free entry", italic: true }]],
                              },
                            ],
                          },
                        },
                        {
                          id: "wid002",
                          kind: "widget",
                          widget: "global",
                          settings: { globalId: G_NOTE },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          },
        ],
        globals: [
          {
            id: G_NOTE,
            name: "Holiday note",
            blocks: [{ type: "text", paragraphs: ["Closed on holidays."] }],
          },
        ],
      },
      undefined,
    );
    const page = await get("/visit", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    expect(body).toContain('<section class="bl bl-sec001">');
    expect(body).toContain("<strong>&lt;b&gt;Tuesday&lt;/b&gt;</strong>");
    expect(body).toContain(`<a href="/records/${shown}">lamp</a>`);
    // A record that isn't public: its words stay, never its link.
    expect(body).toContain("secret lamp");
    expect(body).not.toContain(hidden);
    expect(body).toContain("<li><em>Free entry</em></li>");
    // The global widget's block, found by the public read in the layout.
    expect(body).toContain("<p>Closed on holidays.</p>");
    expect(body).not.toContain("Holiday note");
    const link = /href="(\/site\/page-styles\/[^"]+)"/.exec(body)?.[1];
    expect(link).toBe(link?.startsWith(`/site/page-styles/${B_PAGE}.css?v=`) ? link : "no link");
    const css = await get(link ?? "/nothing");
    expect(css.statusCode).toBe(200);
    expect(css.headers["content-type"]).toMatch(/^text\/css/);
    expect(css.body).toContain(".bl-sec001{display:grid");
    // Only a live builder page has one.
    expect(
      (await get("/site/page-styles/0e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b.css")).statusCode,
    ).toBe(404);
    expect((await get("/site/page-styles/nothing")).statusCode).toBe(404);
  });

  it("reads the global blocks a builder page's widgets place, through the public reader", async () => {
    const found = await readPublicSitePage(reader, w.a, w.a1, "/visit");
    expect(Object.keys(found?.globals ?? {})).toEqual([G_NOTE]);
    expect(found?.publicRecords).toEqual([shown]);
  });
});
