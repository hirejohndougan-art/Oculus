// The public site trusts a stored page, header or footer by the mark of the
// full check it passed, and by nothing else (S-551, D-761): what was changed
// by hand, checked by older rules or never checked is checked in full before
// it is drawn, and refused if bad. Every name is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SITE_CHECK_VERSION, newSiteId, type SitePage } from "@oculus/core";

import {
  grantPublicReaderRole,
  openDatabase,
  readPublicSiteLook,
  readPublicSitePage,
  sitePartMark,
  sitePartPassed,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { markUncheckedSites } from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { tamperPart } from "../../db/src/site-page-parts.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { pageBlocksWithGlobals, popupBlocks, readyPage } from "./public-pages.js";
import { actorOf, makeWorld, ok, type World } from "./staff-api.fixtures.js";

/** Every full check the public host makes; none when a visit trusts the marks. */
const checked = vi.hoisted(() => ({ kinds: [] as string[] }));
vi.mock("@oculus/core/site-checks", async (original) => {
  const real = await original<typeof import("@oculus/core/site-checks")>();
  return {
    ...real,
    checkSitePart: (kind: Parameters<typeof real.checkSitePart>[0], value: unknown) => {
      checked.kinds.push(kind);
      return real.checkSitePart(kind, value);
    },
  };
});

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
  readerRole = `oculus_s551_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-s551-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s551-files-"));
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
      // Read again on every visit, so each one shows what is stored now.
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

const VISIT = "2e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const ABOUT = "3e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const BUILT = "4e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const NOTE = "9d3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const SHOW = "8d3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";

const text = (words: string) => ({ type: "text", paragraphs: [words] });
const PAGES = {
  pages: [
    {
      id: VISIT,
      title: "Visit",
      address: "/visit",
      blocks: [text("Open on Tuesdays."), { type: "global", globalId: NOTE }],
      popup: { globalId: NOTE, title: "Notice" },
    },
    {
      id: ABOUT,
      title: "About",
      address: "/visit/about",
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
                    widget: "text",
                    settings: { paragraphs: ["Built."] },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    {
      id: BUILT,
      title: "Garden",
      address: "/garden",
      blocks: [],
      blueprint: {
        v: 1,
        elements: [
          {
            id: "aaaaaa1",
            elType: "container",
            settings: {},
            elements: [
              {
                id: "aaaaaa2",
                elType: "widget",
                widgetType: "heading",
                settings: { title: "Roses" },
              },
            ],
          },
        ],
      },
    },
  ],
  globals: [{ id: NOTE, name: "Holiday note", blocks: [text("Closed on holidays.")] }],
  exhibits: [{ id: SHOW, title: "Tides", coverPageId: VISIT, pageIds: [ABOUT] }],
};
const HEADER_FOOTER = {
  header: { blocks: [text("The invented header.")] },
  footer: { blocks: [text("The invented footer.")] },
};

async function publishAll(): Promise<void> {
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
  ok(
    await w.service.saveSitePagesDraft(as, w.a1, PAGES, {
      expectedVersion: draft.pages?.version ?? 0,
    }),
  );
  ok(
    await w.service.saveSiteHeaderFooterDraft(as, w.a1, HEADER_FOOTER, {
      expectedVersion: draft.headerFooter?.version ?? 0,
    }),
  );
  ok(await w.service.publishSiteDesign(as, w.a1));
  // The exhibit and its pages are published by themselves (T-207b).
  const { nothing } = ok(await w.service.readSiteExhibit(as, w.a1, SHOW));
  if (!nothing) ok(await w.service.publishSiteExhibit(as, w.a1, SHOW));
}

/** Changes a stored page behind Oculus's back, its mark left as it was. */
const tamperPages = (id: string, path: string, value: unknown) =>
  tamperPart(w.db, w.a1, id, path, value);
const tamperHeaderFooter = (path: string, value: unknown) =>
  w.db.execute(sql`
    UPDATE public.site_header_footers
    SET document = jsonb_set(document, ${path}::text[], ${JSON.stringify(value)}::jsonb),
        version = version + 1, changed_at = clock_timestamp()
    WHERE site_id = ${w.a1}::uuid`);
const pageMarks = async () =>
  w.db.rows<{ version: string; mark: string | null }>(sql`
    SELECT check_version AS version, check_mark AS mark FROM public.site_page_parts
    WHERE site_id = ${w.a1}::uuid`);
const marksOf = async (part: string) =>
  (
    await w.db.rows<{ check_version: string; marks: string[] }>(sql`
      SELECT check_version, marks FROM public.site_checks
      WHERE site_id = ${w.a1}::uuid AND part = ${part}`)
  )[0];

describe("a public page trusts the mark of a check it passed (S-551)", () => {
  beforeEach(async () => {
    await publishAll();
    checked.kinds.length = 0;
  });

  it("marks every page, global block and exhibit, and the header and footer, when they are published", async () => {
    const pages = await pageMarks();
    expect(new Set(pages.map((p) => p.version))).toEqual(new Set([SITE_CHECK_VERSION]));
    expect(pages.map((p) => p.mark).sort()).toEqual(
      [
        ...PAGES.pages.map((p) => sitePartMark("page", p)),
        ...PAGES.globals.map((g) => sitePartMark("global", g)),
        // An exhibit's own words: its pages are rows of their own (T-208b).
        ...PAGES.exhibits.map((e) => sitePartMark("exhibit", { id: e.id, title: e.title })),
      ].sort(),
    );
    expect((await marksOf("header_footer"))?.marks).toEqual([
      sitePartMark("header_footer", HEADER_FOOTER),
    ]);
  });

  it("draws every kind of page, its global block, popup, exhibit, header and footer with no full check", async () => {
    const visit = await get("/visit", BROWSER);
    expect(visit.statusCode).toBe(200);
    for (const words of [
      "Open on Tuesdays.",
      "Closed on holidays.",
      "site-popup",
      "Tides",
      "The invented header.",
      "The invented footer.",
    ]) {
      expect(visit.body).toContain(words);
    }
    const about = await get("/visit/about", BROWSER);
    expect(about.body).toContain('<section class="bl bl-sec001">');
    const css = /href="(\/site\/page-styles\/[^"]+)"/.exec(about.body)?.[1] ?? "/nothing";
    expect((await get(css)).body).toContain(".bl-sec001{display:grid");
    expect((await get("/garden", BROWSER)).body).toContain("Roses");
    expect(checked.kinds).toEqual([]);
  });

  it("checks a page changed behind its back in full, and never draws a bad one", async () => {
    await tamperPages(VISIT, "{blocks,0}", { type: "text", paragraphs: "<script>raw()</script>" });
    const bad = await get("/visit", BROWSER);
    expect(checked.kinds).toEqual(["page"]);
    expect(bad.statusCode).toBe(404);
    expect(bad.body).not.toContain("raw()");
    expect(bad.body).not.toContain("Closed on holidays.");
    // Its neighbours are still trusted.
    checked.kinds.length = 0;
    expect((await get("/visit/about", BROWSER)).statusCode).toBe(200);
    expect(checked.kinds).toEqual([]);
  });

  it("refuses a built page with a bad style or element, its stylesheet too", async () => {
    await tamperPages(ABOUT, "{layout,sections,0,id}", "x{}body{display:none}");
    expect((await get("/visit/about", BROWSER)).statusCode).toBe(404);
    expect((await get(`/site/page-styles/${ABOUT}.css`)).statusCode).toBe(404);
    await tamperPages(BUILT, "{blueprint,elements,0,elements,0,widgetType}", "html");
    expect((await get("/garden", BROWSER)).statusCode).toBe(404);
    expect((await get(`/site/page-styles/${BUILT}.css`)).statusCode).toBe(404);
    expect(new Set(checked.kinds)).toEqual(new Set(["page"]));
  });

  it("draws a changed page that passes the full check, as the check gives it", async () => {
    await tamperPages(VISIT, "{blocks,0,paragraphs,0}", "  Open on Fridays.  ");
    const page = await get("/visit", BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("<p>Open on Fridays.</p>");
    expect(checked.kinds).toEqual(["page"]);
  });

  it("leaves out a changed global block or exhibit that is refused, and draws the rest", async () => {
    await tamperPages(NOTE, "{blocks,0}", { type: "text", paragraphs: ["Bad"], onclick: "x" });
    await tamperPages(SHOW, "{summary}", 7);
    const page = await get("/visit", BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Open on Tuesdays.");
    expect(page.body).not.toContain("Bad");
    expect(page.body).not.toContain("site-popup");
    expect(page.body).not.toContain("Tides");
    expect(checked.kinds.sort()).toEqual(["exhibit", "global"]);
  });

  it("draws no header or footer when a changed one is refused", async () => {
    await tamperHeaderFooter("{header,blocks,0}", { type: "html", html: "<b>raw header</b>" });
    const page = await get("/visit", BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.body).not.toContain("raw header");
    expect(page.body).not.toContain("The invented footer.");
    expect(checked.kinds).toEqual(["header_footer"]);
  });

  it("checks in full what older checks marked, or nothing did, until the background job marks it", async () => {
    await w.db.execute(sql`
      UPDATE public.site_checks SET check_version = '0123456789abcdef' WHERE site_id = ${w.a1}::uuid`);
    await w.db.execute(sql`
      UPDATE public.site_page_parts SET check_version = '0123456789abcdef'
      WHERE site_id = ${w.a1}::uuid`);
    expect((await get("/visit", BROWSER)).statusCode).toBe(200);
    expect([...checked.kinds].sort()).toEqual(["exhibit", "global", "header_footer", "page"]);

    // An old, now refused document gets no mark and is still never drawn.
    await tamperPages(ABOUT, "{layout,sections,0,kind}", "script");
    // Three pages, a global block, an exhibit, and the header and footer.
    expect(await markUncheckedSites(w.db)).toBe(6);
    expect(await markUncheckedSites(w.db)).toBe(0);
    expect((await pageMarks()).map((p) => p.mark)).not.toContain(
      sitePartMark("page", PAGES.pages[1]),
    );
    checked.kinds.length = 0;
    expect((await get("/visit", BROWSER)).statusCode).toBe(200);
    expect(checked.kinds).toEqual([]);
    expect((await get("/visit/about", BROWSER)).statusCode).toBe(404);
    expect(checked.kinds).toEqual(["page"]);

    await w.db.execute(
      sql`UPDATE public.site_page_parts SET check_mark = NULL WHERE site_id = ${w.a1}::uuid`,
    );
    checked.kinds.length = 0;
    expect((await get("/visit", BROWSER)).statusCode).toBe(200);
    expect(checked.kinds).toContain("page");
    // Looked at by the background job again, they have their marks back.
    await w.db.execute(
      sql`UPDATE public.site_page_parts SET check_version = NULL WHERE site_id = ${w.a1}::uuid`,
    );
    expect(await markUncheckedSites(w.db)).toBe(5);
    expect(await pageMarks()).toContainEqual({
      version: SITE_CHECK_VERSION,
      mark: sitePartMark("page", PAGES.pages[0]),
    });
  });

  it("gives the public reader marks only, and only of the site asked for", async () => {
    const look = await readPublicSiteLook(reader, w.a, w.a1);
    expect(sitePartPassed("header_footer", look?.headerFooter, look?.passed)).toBe(true);
    const found = await readPublicSitePage(reader, w.a, w.a1, "/visit");
    expect(sitePartPassed("page", found?.page, found?.passed)).toBe(true);
    // The same contents under another kind of check are not what passed.
    expect(sitePartPassed("global", found?.page, found?.passed)).toBe(false);
    const other = await reader.rows<{ checks: unknown }>(sql`
      SELECT public.public_site_checks(${w.a}::uuid, ${w.b1}::uuid) AS checks`);
    expect(other[0]?.checks).toEqual({});
    await expect(reader.rows(sql`SELECT * FROM public.site_checks`)).rejects.toThrow();
  });

  it("draws nothing of a page's parts that were never checked", async () => {
    const page = PAGES.pages[0] as unknown as SitePage;
    const raw = {
      page,
      globals: { [NOTE]: { id: NOTE, name: "x", blocks: [text("Never checked")] } },
      pageAddresses: {},
      publicRecords: [],
    };
    expect(popupBlocks(page, raw)).toEqual([]);
    expect(pageBlocksWithGlobals(page, raw)).toEqual([text("Open on Tuesdays.")]);
    await readyPage(raw);
    expect(popupBlocks(page, raw)).toEqual([text("Never checked")]);
    expect(checked.kinds).toEqual(["page", "global"]);
  });
});
