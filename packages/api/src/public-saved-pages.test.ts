// Which public pages the front may save for the next visitors (S-1004,
// D-983), through the real admin server: the site's own pages, its lists and
// its records' pages, only for a visitor like any other on a site open to
// everyone, and never one with a form. Every value is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId, type OrganizationId, type SiteId } from "@oculus/core";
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
import {
  actorOf,
  atLocalHour,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { ReadSlots } from "./public-api.js";
import { layoutOf } from "./public-insights.js";
import { publicPages, type PublicPageOptions } from "./public-pages.js";
import { enterVisitorRequest } from "./public-words.js";
import { buildServer } from "./server.js";
import { PAGE_COPY_HEADER, type PageCopyNote } from "./static-cache.js";
import type { UsageCounter } from "./usage-counter.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const HOME = "7b3a5d2f-4c6e-4f80-9bac-1d2e3f4a5b6c";
const CONTACT = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const PLAIN = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let web: string;
let record: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: BROWSER, ...headers } });

/** What the front is told about a page, or undefined when it may not be saved. */
async function noteOf(
  url: string,
  headers: Record<string, string> = {},
): Promise<PageCopyNote | undefined> {
  const page = await get(url, headers);
  expect(page.statusCode, url).toBe(200);
  const note = page.headers[PAGE_COPY_HEADER];
  return note === undefined ? undefined : (JSON.parse(String(note)) as PageCopyNote);
}

beforeAll(async () => {
  w = await makeWorld();
  await atLocalHour(w.db, w.a, 9);
  readerRole = `oculus_s1004_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-s1004-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s1004-files-"));
  web = mkdtempSync(join(tmpdir(), "oculus-s1004-web-"));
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
      OCULUS_WEB_DIR: web,
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  // Its rights mapped, so an object's public page shows.
  ok(
    await w.service.saveDublinCoreMapping(
      { ...as, siteId: w.a1 },
      "t-object",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0, confirmPublished: true },
    ),
  );
  const shown: string[] = [];
  for (let n = 0; n < 9; n++) {
    const { id } = await makeObject(w, w.a, w.a1, `An invented saved lamp ${String(n)}`);
    await publishAs(w, w.a, id);
    shown.push(id);
  }
  record = shown[0] ?? "";
  await writeOaiStamps(w.db, w.a, w.a1, new Map(shown.map((id) => [id, "e".repeat(64)])));
  const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
  ok(
    await w.service.saveSitePagesDraft(
      as,
      w.a1,
      {
        pages: [
          { id: HOME, title: "Welcome", address: "/", blocks: [{ type: "random", count: 2 }] },
          {
            id: CONTACT,
            title: "Contact",
            address: "/contact",
            blocks: [{ type: "form", kind: "contact" }],
          },
          { id: PLAIN, title: "About", address: "/about", blocks: [] },
        ],
      },
      { expectedVersion: draft.pages?.version ?? 0 },
    ),
  );
  ok(await w.service.publishSiteDesign(as, w.a1));
}, 120_000);

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(filesDir, { recursive: true, force: true });
  rmSync(web, { recursive: true, force: true });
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

describe("which public pages may be saved for the next visitors (S-1004)", () => {
  it("says how long, and what a visit counts as", async () => {
    const place = { organizationId: w.a, siteId: w.a1 };
    expect(await noteOf("/about")).toMatchObject({
      seconds: 3600,
      visit: { ...place, kind: "page", subject: "/about" },
    });
    expect(await noteOf("/")).toMatchObject({
      seconds: 3600,
      visit: { ...place, kind: "page", subject: "/" },
    });
    expect(await noteOf("/browse")).toMatchObject({
      seconds: 3600,
      visit: { ...place, kind: "page", subject: "/browse" },
    });
    expect(await noteOf(`/records/${record}`)).toMatchObject({
      seconds: 6 * 3600,
      visit: { ...place, kind: "view", subject: record },
    });
    expect((await noteOf("/about"))?.bots).toContain("crawl");
  });

  it("never one with a form, whose seal is one visitor's", async () => {
    expect((await get("/contact")).body).toContain('name="t"');
    expect(await noteOf("/contact")).toBeUndefined();
  });

  it("never for a visitor with any of Oculus's cookies", async () => {
    // All but visitor analytics' own (T-203), which draw nobody else's page.
    const own: string[] = [OCULUS_COOKIES.insights, OCULUS_COOKIES.insightsChoice];
    for (const name of Object.values(OCULUS_COOKIES).filter((n) => !own.includes(n))) {
      expect(await noteOf("/about", { cookie: `${name}=abc` }), name).toBeUndefined();
      expect(await noteOf("/about", { cookie: `${name}-archives=abc` }), name).toBeUndefined();
    }
    expect(await noteOf("/about", { cookie: "theme=dark" })).toBeDefined();
  });

  it("never a search, an address with a query or in another spelling, or a page not there", async () => {
    for (const url of [
      "/search",
      "/search?q=lamp",
      "/about?x=1",
      "/About",
      "/about/",
      `/records/${record}?tab=files`,
      "/browse?page=1&x=2",
      "/browse?sort=title",
    ]) {
      expect(await noteOf(url), url).toBeUndefined();
    }
    const missing = await get("/not-a-page-here");
    expect(missing.statusCode).toBe(404);
    expect(missing.headers[PAGE_COPY_HEADER]).toBeUndefined();
  });

  it("never while the site isn't open to everyone", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const { version } = ok(await w.service.readSitePublicAccess(as, w.a1));
    const locked = ok(
      await w.service.setSitePublicAccess(as, w.a1, "restricted", { expectedVersion: version }),
    ).version;
    try {
      for (const url of ["/", "/about", "/browse", `/records/${record}`]) {
        expect((await get(url)).headers[PAGE_COPY_HEADER], url).toBeUndefined();
      }
    } finally {
      ok(await w.service.setSitePublicAccess(as, w.a1, "open", { expectedVersion: locked }));
    }
    expect(await noteOf("/about")).toBeDefined();
  });

  it("carries more random records, unseen, only on a page that may be saved", async () => {
    const saved = (await get("/")).body;
    const [seen = "", more = ""] = saved.split("<template data-random-more>");
    const cards = (html: string) => [...html.matchAll(/href="(\/records\/[0-9a-f-]{36})"/g)];
    expect(cards(seen)).toHaveLength(2);
    expect(cards(more.split("</template>")[0] ?? "").length).toBeGreaterThan(2);
    // The script that shows others at each visit comes with it.
    expect(saved).toMatch(/<script src="\/site\/random\.js\?v=[0-9a-f]{16}">/);
    const own = (await get("/", { cookie: `${OCULUS_COOKIES.language}=en` })).body;
    expect(own).not.toContain("data-random-more");
    // The same shape to the click maps (T-203): the unseen ones don't count.
    expect(layoutOf(saved)).toBe(layoutOf(own));
    expect(cards(own)).toHaveLength(2);
  });
});

describe("the public pages by themselves", () => {
  const site = { origin: PUBLIC, siteId: "" as SiteId, organizationId: "" as OrganizationId };
  /** The pages, whose `refused`th read (from 1) finds no read slot free. */
  const pagesWith = (refused: number, more: Partial<PublicPageOptions> = {}) => {
    let asked = 0;
    class Busy extends ReadSlots {
      override take(): boolean {
        asked += 1;
        return asked !== refused && super.take();
      }
    }
    const pages = publicPages({
      db: reader,
      listDb: w.db,
      accessDb: w.db,
      cardCopies: true,
      sites: [{ ...site, siteId: w.a1, organizationId: w.a }],
      slots: new Busy(4),
      ...more,
    });
    return { pages, asked: () => asked };
  };

  it("never saves one a busy server left a part out of (S-1593)", async () => {
    const drawn = async (refused: number) => {
      const { pages, asked } = pagesWith(refused);
      const answer = await new Promise<{ body: string; note: string | undefined } | undefined>(
        (resolve, reject) => {
          enterVisitorRequest({ url: "/", at: performance.now() }, () => {
            const at = { protocol: "http", host: "127.0.0.1", url: "/" };
            pages
              .notFoundPage({ ...at, accept: BROWSER, ip: "10.83.0.1" })
              .then(async (page) =>
                page?.status === 200
                  ? {
                      body: page.body,
                      note: await pages.pageCopy({ ...at, cookie: undefined, routed: false }, page),
                    }
                  : undefined,
              )
              .then(resolve, reject);
          });
        },
      );
      return { answer, reads: asked() };
    };
    const usual = await drawn(0);
    expect(usual.answer?.body).toContain("data-random-more");
    expect(usual.answer?.note).toBeDefined();
    let without = 0;
    for (let n = 1; n <= usual.reads; n++) {
      const { answer } = await drawn(n);
      if (answer === undefined) continue;
      if (!answer.body.includes("data-random-more")) without += 1;
      // The page's own reads: the last is asked as its copy is, and draws nothing.
      if (n < usual.reads) expect([n, answer.note]).toEqual([n, undefined]);
    }
    expect(without).toBeGreaterThan(0);
  });

  it("counts a visit to a list against its address's limit once (S-1594)", async () => {
    const counted: unknown[] = [];
    const { pages } = pagesWith(0, {
      rateLimits: { public: 2 },
      usage: {
        count: (_request: unknown, what: unknown) => counted.push(what),
      } as unknown as UsageCounter,
    });
    const alone = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: pages.routes,
      notFoundPage: pages.notFoundPage,
    });
    const once = () =>
      alone.inject({
        method: "GET",
        url: "/browse",
        headers: { host: "127.0.0.1", accept: BROWSER },
      });
    try {
      expect([(await once()).statusCode, (await once()).statusCode]).toEqual([200, 200]);
      expect((await once()).statusCode).toBe(429);
      expect(counted).toHaveLength(2);
    } finally {
      await alone.close();
    }
  });
});
