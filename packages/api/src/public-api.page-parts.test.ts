// The pages Oculus draws, arranged by a site (T-205f, T-205g), through the whole admin
// server and a public reader: a draft changes nothing visitors see; published,
// the item page is in the site's order; and nothing that isn't public is
// named, however it was put there. Every name is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId } from "@oculus/core";
import { PAGE_PARTS } from "@oculus/core/page-part-list";
import {
  grantPublicReaderRole,
  openDatabase,
  queueScan,
  readPublicAccess,
  recordScanResult,
  sql,
  writePublicAccess,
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
import { CSRF_HEADER } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const HTML = "text/html,application/xhtml+xml";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let published: string;
let secret: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

/** Sets the public site's access (as the service stores it). */
async function setAccess(access: "open" | "password" | "restricted"): Promise<void> {
  const now = await readPublicAccess(w.db, w.a, w.a1);
  const done = await w.db.transaction((tx) =>
    writePublicAccess(tx, w.a, w.a1, access, now?.version ?? 0, w.root),
  );
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t205f_reader_${newSiteId().slice(0, 8)}`;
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
  // The object template's mapping (D-096), so a published record answers.
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  published = (await makeObject(w, w.a, w.a1, "An invented public lantern")).id;
  await publishAs(w, w.a, published);
  secret = (await makeObject(w, w.a, w.a1, "An invented secret lantern")).id;
  dir = mkdtempSync(join(tmpdir(), "oculus-t205f-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t205f-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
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

const get = (url: string) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: HTML } });

const usual = (key: keyof typeof PAGE_PARTS): { part: string }[] =>
  PAGE_PARTS[key].map((p) => ({ part: p.key }));
const links = (...items: object[]) => ({ block: { type: "links", items } });

async function save(pageParts: unknown): Promise<void> {
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
  ok(
    await w.service.saveSiteHeaderFooterDraft(
      as,
      w.a1,
      { pageParts },
      { expectedVersion: draft.headerFooter?.version ?? 0 },
    ),
  );
}
const publish = async () =>
  ok(await w.service.publishSiteDesign({ organizationId: w.a, actor: actorOf(w.root) }, w.a1));

describe("an arranged item page on its public host (T-205f)", () => {
  it("changes when the design is published, and not before", async () => {
    const before = (await get(`/records/${published}`)).body;
    expect(before.indexOf("<h1>")).toBeLessThan(before.indexOf("item-panel-rights"));
    await save({ item: usual("item").reverse() });
    expect((await get(`/records/${published}`)).body).toBe(before);
    await publish();
    const after = await get(`/records/${published}`);
    expect(after.statusCode).toBe(200);
    expect(after.body.indexOf("item-panel-rights")).toBeGreaterThan(-1);
    expect(after.body.indexOf("item-panel-rights")).toBeLessThan(after.body.indexOf("<h1>"));
    // Put back on purpose.
    await save(null);
    await publish();
    expect((await get(`/records/${published}`)).body).toBe(before);
  });

  it("never links to or names a record that isn't public", async () => {
    await save({
      item: [
        links(
          { label: "The open one", link: { type: "record", recordId: published } },
          { label: "The hidden one", link: { type: "record", recordId: secret } },
        ),
        ...usual("item"),
      ],
    });
    await publish();
    const page = await get(`/records/${published}`);
    expect(page.body).toContain("The open one");
    expect(page.body).not.toContain("The hidden one");
    expect(page.body).not.toContain(secret);
    // A record that isn't public is page not found, exactly as one that never was.
    const gone = await get(`/records/${secret}`);
    const never = await get(`/records/${secret.replace(/^......../, "00000000")}`);
    expect(gone.statusCode).toBe(404);
    expect(gone.body).toBe(never.body);
    expect(gone.body).not.toContain("The open one");
  });
});

describe("a link added to an arranged page", () => {
  it("goes to a page of the site's own by where it is", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const visit = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
    ok(
      await w.service.saveSitePageChanges(as, w.a1, {
        pages: [{ id: visit, title: "Visit", address: "/visit", blocks: [] }],
        versions: { [visit]: 0 },
      }),
    );
    await save({
      item: [links({ label: "Come by", link: { type: "page", pageId: visit } }), ...usual("item")],
    });
    await publish();
    expect((await get(`/records/${published}`)).body).toContain('<a href="/visit">Come by</a>');
  });
});

describe("arranged list pages on their public host (T-205e)", () => {
  it("change when published, name nothing that isn't public, and stay hidden when they are", async () => {
    const before = (await get("/browse")).body;
    const added = links(
      { label: "The open one", link: { type: "record", recordId: published } },
      { label: "The hidden one", link: { type: "record", recordId: secret } },
    );
    await save({
      browse: [...usual("browse").reverse(), added],
      search: usual("search").reverse(),
      news: [added, ...usual("news")],
    });
    expect((await get("/browse")).body).toBe(before);
    await publish();
    const browse = await get("/browse");
    expect(browse.statusCode).toBe(200);
    // Its usual parts are as they were, turned round; the added link after them.
    expect(browse.body.indexOf("An invented")).toBeLessThan(browse.body.indexOf("<h1>"));
    expect(browse.body.indexOf("The open one")).toBeGreaterThan(browse.body.indexOf("<h1>"));
    const search = await get("/search?q=invented");
    expect(search.body.indexOf('class="site-search"')).toBeGreaterThan(
      search.body.indexOf('id="results-heading"'),
    );
    for (const page of [browse, search, await get("/news")]) {
      expect(page.statusCode).toBe(200);
      expect(page.body).not.toContain("The hidden one");
      expect(page.body).not.toContain(secret);
    }
    // News hidden: page not found, though it was arranged.
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await w.service.saveSitePagesDraft(
        as,
        w.a1,
        { pages: [], hidden: ["news"] },
        { expectedVersion: ok(await w.service.readSiteDesignDraft(as, w.a1)).pages?.version ?? 0 },
      ),
    );
    await publish();
    const news = await get("/news");
    expect([news.statusCode, news.body.includes("The open one")]).toEqual([404, false]);
    await save(null);
    await publish();
    expect((await get("/browse")).body).toBe(before);
  });
});

describe("a picture on an arranged page, on its public host (S-1120)", () => {
  const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
  let headers: Record<string, string>;
  const add = async (site: string, body: Buffer, description: string): Promise<string> => {
    const r = await app.inject({
      method: "POST",
      url: `/api/sites/${site}/media?description=${encodeURIComponent(description)}`,
      headers: { ...headers, "content-type": "application/octet-stream" },
      payload: body,
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json<{ media: { id: string } }>().media.id;
  };
  const remove = async (id: string) => {
    const r = await app.inject({
      method: "DELETE",
      url: `/api/sites/${w.a1}/media/${id}`,
      headers,
    });
    expect(r.statusCode, r.body).toBe(200);
  };
  const picture = (mediaId: string, description: string, beside?: string) => ({
    block: { type: "media", mediaId, description },
    ...(beside === undefined ? {} : { beside }),
  });
  const trySave = async (pageParts: unknown) => {
    const draft = ok(await w.service.readSiteDesignDraft(as(), w.a1));
    return w.service.saveSiteHeaderFooterDraft(
      as(),
      w.a1,
      { pageParts },
      { expectedVersion: draft.headerFooter?.version ?? 0 },
    );
  };

  beforeAll(async () => {
    const { token } = await fullSession(w.db, w.root, w.a);
    headers = {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    };
  });

  it("shows on every kind of page it was added to, and stops when removed, replaced or infected", async () => {
    const before = (await get("/browse")).body;
    const quay = await add(w.a1, pngOf(1200, 800, new Uint8Array([11])), "Staff note: quay");
    const depot = await add(w.a1, pngOf(300, 200, new Uint8Array([12])), "Staff note: depot");
    const flagged = await add(w.a1, pngOf(300, 200, new Uint8Array([13])), "Staff note: flagged");
    await save({
      item: [picture(quay, "The invented quay", "left"), ...usual("item")],
      home: [picture(quay, "The invented quay"), ...usual("home")],
      browse: [...usual("browse"), picture(depot, "The invented depot")],
      not_found: [picture(depot, "The invented depot", "right"), ...usual("not_found")],
      search: [picture(flagged, "The invented flag"), ...usual("search")],
    });
    // A draft shows nobody anything.
    expect((await get("/browse")).body).toBe(before);
    await publish();
    const record = await get(`/records/${published}`);
    expect(record.body).toMatch(/page-beside on-left/);
    for (const [url, id, words] of [
      [`/records/${published}`, quay, "The invented quay"],
      ["/", quay, "The invented quay"],
      ["/browse", depot, "The invented depot"],
      ["/no-such-page", depot, "The invented depot"],
      ["/search", flagged, "The invented flag"],
    ] as const) {
      const { body } = await get(url);
      expect(body, url).toContain(`src="/site/media/${id}?v=1"`);
      expect(body, url).toContain(`alt="${words}"`);
      expect(body, url).not.toContain("Staff note");
      const [css] = /\/site\.css[^"]*/.exec(body) ?? ["/site.css"];
      expect((await get(css)).body, url).toContain(".page-beside{");
    }
    // Found infected: neither drawn nor sent, from then on.
    await w.db.transaction(async (tx) => {
      const [row] = await tx.rows<{ sha256: string }>(
        sql`SELECT sha256 FROM public.site_media WHERE id = ${flagged}::uuid`,
      );
      const sha = row?.sha256 ?? "";
      await queueScan(tx, w.a, sha);
      await recordScanResult(
        tx,
        w.a,
        sha,
        { state: "infected", signature: "Oculus.Invented.Marker" },
        "system:virus-scan",
        0,
      );
    });
    const search = await get("/search");
    expect([search.statusCode, search.body.includes(flagged)]).toEqual([200, false]);
    expect(search.body).not.toContain("invented flag");
    expect((await get(`/site/media/${flagged}?v=1`)).statusCode).toBe(404);
    // Removed: gone from every page at once, whose other parts stay.
    await remove(quay);
    for (const url of [`/records/${published}`, "/"]) {
      const { statusCode, body } = await get(url);
      expect(statusCode, url).toBe(200);
      expect(body, url).toContain("<h1");
      expect(body, url).not.toContain(quay);
      expect(body, url).not.toContain("invented quay");
      expect(body, url).not.toContain("page-beside on");
    }
    // The header is still saved and published, though a page names a picture that is gone.
    const draft = ok(await w.service.readSiteDesignDraft(as(), w.a1));
    ok(
      await w.service.saveSiteHeaderFooterDraft(
        as(),
        w.a1,
        { footer: { blocks: [{ type: "text", paragraphs: ["Since 1909"] }] } },
        { expectedVersion: draft.headerFooter?.version ?? 0 },
      ),
    );
    await publish();
    expect((await get("/browse")).body).toContain("Since 1909");
    // Replaced by another: only the new one shows.
    const again = await add(w.a1, pngOf(1200, 800, new Uint8Array([14])), "Staff note: again");
    await save({
      home: [picture(again, "The invented quay again"), ...usual("home")],
      browse: [...usual("browse"), picture(depot, "The invented depot")],
    });
    await publish();
    const home = (await get("/")).body;
    expect(home).toContain(`/site/media/${again}?v=1`);
    expect(home).not.toContain(quay);
    await save(null);
    await publish();
    expect((await get("/browse")).body).not.toContain(depot);
  });

  it("is only one of the site's own: another site's, or none, is refused where it is", async () => {
    const other = await add(w.a2, pngOf(40, 40, new Uint8Array([15])), "The second site's");
    const mine = await add(w.a1, pngOf(40, 40, new Uint8Array([16])), "Soon gone");
    await remove(mine);
    for (const id of [other, mine, published]) {
      const refused = await trySave({ item: [...usual("item"), picture(id, "Not here")] });
      expect(refused.ok ? [] : refused.issues.map((i) => [i.code, i.path.join("/")])).toEqual([
        [
          "unknown_media",
          `headerFooter/pageParts/item/${String(PAGE_PARTS.item.length)}/block/mediaId`,
        ],
      ]);
    }
  });
});

describe("arranged system pages on their public host (T-205g)", () => {
  it("say the same for every missing address", async () => {
    await save({
      not_found: [...usual("not_found"), { block: { type: "text", paragraphs: ["Write to us."] } }],
    });
    await publish();
    const secretly = await get(`/records/${secret}`);
    const nothing = await get("/no-such-page");
    expect([secretly.statusCode, nothing.statusCode]).toEqual([404, 404]);
    expect(nothing.body).toContain("Write to us.");
    expect(nothing.body).toContain('id="missing-q"');
    expect(secretly.body).toBe(nothing.body);
    expect(nothing.body).not.toContain("lantern");
  });

  it("name the site and no record to someone kept out, whatever the menus link to", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await w.service.saveSiteMenusDraft(
        as,
        w.a1,
        {
          main: [
            { label: "Our invented lantern", link: { type: "record", recordId: published } },
            { label: "Home", link: { type: "home" } },
          ],
          footer: [],
        },
        { expectedVersion: 0 },
      ),
    );
    const site = "{site} opens in spring.";
    await save({
      password: [
        { part: "form" },
        { part: "message", words: site },
        { part: "title" },
        { part: "ask", off: true },
      ],
      restricted: [{ part: "message", words: site }, { part: "title" }],
    });
    await publish();
    const open = (await get("/no-such-page")).body;
    expect(open).toContain("Our invented lantern");
    const name = /<title>[^<]* · ([^<]+)<\/title>/.exec(open)?.[1] ?? "?";
    for (const access of ["password", "restricted"] as const) {
      await setAccess(access);
      const record = await get(`/records/${published}`);
      const nothing = await get("/no-such-page");
      expect([record.statusCode, nothing.statusCode]).toEqual([403, 403]);
      expect(record.body).toContain(`${name} opens in spring.`);
      expect(record.body).not.toMatch(/lantern/i);
      expect(record.body).not.toContain("Ask ");
      const strip = (body: string) => body.replace(/name="return" value="[^"]*"/, "");
      expect(strip(record.body)).toBe(strip(nothing.body));
    }
    await setAccess("open");
  });
});
