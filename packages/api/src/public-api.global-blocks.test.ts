// A site's global blocks on its public pages (T-088f1, D-172, migration
// 0236) through the real admin server: a global block placed on a page is
// drawn in its place, its values as text; a record it uses is shown only
// while public on the site; a global block no page places, and one in a
// draft, never reach a page; a stored global block core refuses is left
// out. Every name and record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId, type SitePage } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  readPublicSitePage,
  sql,
  type Database,
  type PublicSitePage,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { pageBlocksWithGlobals, readyPage } from "./public-pages.js";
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
  readerRole = `oculus_t088f1_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t088f1-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t088f1-files-"));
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

const G_HOURS = "7b3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const G_UNUSED = "8c3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";

describe("a site's global blocks on its public pages", () => {
  it("draws a placed global block in its place, and nothing of one not placed", async () => {
    shown = (await makeObject(w, w.a, w.a1, "An invented public kettle")).id;
    await publishAs(w, w.a, shown);
    hidden = (await makeObject(w, w.a, w.a1, "An invented draft kettle")).id;
    await publishDesign(
      {
        pages: [
          {
            id: ABOUT,
            title: "About",
            address: "/about",
            blocks: [
              { type: "heading", level: 2, text: "Before the hours" },
              { type: "global", globalId: G_HOURS },
              { type: "text", paragraphs: ["After the hours."] },
            ],
          },
          {
            id: VISIT,
            title: "Visit",
            address: "/visit",
            blocks: [{ type: "global", globalId: G_HOURS }],
          },
        ],
        globals: [
          {
            id: G_HOURS,
            name: "Opening hours",
            blocks: [
              { type: "text", paragraphs: ["Open <b>Tuesday</b> to Saturday."] },
              {
                type: "links",
                items: [
                  { label: "Our kettle", link: { type: "record", recordId: shown } },
                  { label: "A secret kettle", link: { type: "record", recordId: hidden } },
                  { label: "Visit", link: { type: "page", pageId: VISIT } },
                ],
              },
            ],
          },
          {
            id: G_UNUSED,
            name: "Unused notice",
            blocks: [{ type: "text", paragraphs: ["A notice nobody placed."] }],
          },
        ],
      },
      undefined,
    );
    const page = await get("/about", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    const before = body.indexOf("Before the hours");
    const hours = body.indexOf("Open &lt;b&gt;Tuesday&lt;/b&gt; to Saturday.");
    const after = body.indexOf("After the hours.");
    expect(before).toBeGreaterThan(-1);
    expect(hours).toBeGreaterThan(before);
    expect(after).toBeGreaterThan(hours);
    expect(body).toContain(`href="/records/${shown}"`);
    expect(body).toContain('href="/visit"');
    // A record that isn't public is left out, never named.
    expect(body).not.toContain(hidden);
    expect(body).not.toContain("secret kettle");
    // Neither the global block's name nor one no page places.
    expect(body).not.toContain("Opening hours");
    expect(body).not.toContain("A notice nobody placed.");
    // The same block on another page.
    expect((await get("/visit", BROWSER)).body).toContain(
      "Open &lt;b&gt;Tuesday&lt;/b&gt; to Saturday.",
    );
  });

  it("reads only the global blocks a page places, through the public reader", async () => {
    const found = await readPublicSitePage(reader, w.a, w.a1, "/about");
    expect(Object.keys(found?.globals ?? {})).toEqual([G_HOURS]);
    expect(found?.publicRecords).toEqual([shown]);
  });

  it("never draws a draft's change, and leaves out a stored global block core refuses", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
    const live = ok(await w.service.readSitePages(as, w.a1));
    const pages = live.pages as unknown as {
      pages: unknown[];
      globals: { id: string; name: string }[];
    };
    ok(
      await w.service.saveSitePagesDraft(
        as,
        w.a1,
        {
          ...pages,
          globals: pages.globals.map((g) =>
            g.id === G_HOURS
              ? { ...g, blocks: [{ type: "text", paragraphs: ["Drafted hours."] }] }
              : g,
          ),
        },
        { expectedVersion: draft.pages?.version ?? 0 },
      ),
    );
    expect((await get("/about", BROWSER)).body).not.toContain("Drafted hours.");
    // A stored global block core refuses (written past the service).
    await w.db.execute(sql`
      UPDATE public.site_pages
      SET pages = jsonb_set(pages, '{globals,0,blocks,0}', '{"type":"script","src":"x"}'::jsonb),
          version = version + 1, changed_at = clock_timestamp()
      WHERE site_id = ${w.a1}::uuid`);
    const page = await get("/about", BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Before the hours");
    expect(page.body).not.toContain("Tuesday");
    expect(page.body).not.toContain("script");
  });
});

describe("collection blocks inside a global block (S-177)", () => {
  it("get their data, and the page's own blocks keep theirs", async () => {
    const G_FEATURE = "9d3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    // Its public output reads only with a mapping that carries its rights.
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        "t-object",
        { entries: [{ field: "rights", term: "rights" }] },
        // The earlier test's kettle is published already.
        { expectedVersion: 0, confirmPublished: true },
      ),
    );
    const kettle = (await makeObject(w, w.a, w.a1, "An invented featured kettle")).id;
    await publishAs(w, w.a, kettle);
    // The test before wrote the live pages past the service: start a new draft.
    ok(
      await w.service.discardSiteDesignDraft({ organizationId: w.a, actor: actorOf(w.root) }, w.a1),
    );
    await publishDesign(
      {
        pages: [
          {
            id: ABOUT,
            title: "About",
            address: "/about",
            blocks: [
              { type: "global", globalId: G_FEATURE },
              { type: "text", paragraphs: ["After the feature."] },
            ],
          },
        ],
        globals: [
          {
            id: G_FEATURE,
            name: "Featured kettle",
            blocks: [
              { type: "heading", level: 2, text: "From the collection" },
              { type: "featured", recordId: kettle, description: "A kettle" },
            ],
          },
        ],
      },
      undefined,
    );
    const page = await get("/about", BROWSER);
    expect(page.statusCode).toBe(200);
    // Before S-177 the public host read the featured record only for the
    // page's own blocks, so this drew nothing.
    expect(page.body).toContain(`<a href="/records/${kettle}">An invented featured kettle</a>`);
    expect(page.body).toContain("After the feature.");
  });
});

describe("a form stored in a global block (S-399)", () => {
  it("is left out where the global block is drawn; the page's own form stays", async () => {
    const page = {
      id: VISIT,
      title: "Visit",
      address: "/visit",
      blocks: [
        { type: "form", kind: "contact" },
        { type: "global", globalId: G_UNUSED },
      ],
    } as unknown as SitePage;
    const found = {
      globals: {
        [G_UNUSED]: {
          id: G_UNUSED,
          name: "Invented stored form",
          blocks: [
            { type: "text", paragraphs: ["Write to us."] },
            { type: "form", kind: "research_request" },
          ],
        },
      },
    } as unknown as PublicSitePage;
    await readyPage(found);
    expect(pageBlocksWithGlobals(page, found).map((b) => b.type)).toEqual(["form", "text"]);
  });
});
