// An exhibit's touch screen (T-207q, D-1090) on its public host, through the
// real admin server: the published pages under `<exhibit>/touch`, with no
// link, form, picture, stylesheet or script outside that address; an item
// opened from the exhibit; and nothing at all of an exhibit that isn't
// published. Every name and record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { addUsageCounts, usageReport } from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { pngOf } from "../../service/src/images.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER, FILE_NAME_HEADER } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const MAIN = "1b7e2b3c-4d5e-4f60-8a1b-2c3d4e5f6071";
const DEPOT = "2c8f3c4d-5e6f-4a71-9b2c-3d4e5f607182";
const LATER = "3d9a4d5e-6f7a-4b82-8c3d-4e5f60718293";
const OURS = "4eab5e6f-7a8b-4c93-9d4e-5f60718293a4";
const RAIL = "5fbc6f7a-8b9c-4da4-8e5f-60718293a4b5";
const PLAIN = "6acd7a8b-9cad-4eb5-9f6a-718293a4b5c6";
const SHED = "7bde8b9c-adbe-4fc6-8a7b-8293a4b5c6d7";
const TOUCH = "/exhibits/trains/touch";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let photo = "";
let png = "";
let chair = "";
let secret = "";

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}
const get = (url: string, accept: string | undefined = BROWSER) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept } });
const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
/** A page's markup with each run of white space as one space, and none before a tag's end. */
const flat = (body: string) => body.replace(/\s+/g, " ").replace(/\s+>/g, ">");
const text = (words: string) => ({ type: "text", paragraphs: [words] });

/** Every address a page or stylesheet leads to or loads. */
const addresses = (body: string) => [
  ...[...body.matchAll(/\s(?:href|src|action|srcset|poster|data-zoom|data-original)="([^"]*)"/g)]
    .map((m) => m[1] ?? "")
    .filter((a) => a !== ""),
  ...[...body.matchAll(/url\(["']?([^"')]+)/g)].map((m) => m[1] ?? ""),
];
const outside = (body: string) =>
  addresses(body.replace(/<link rel="canonical"[^>]*>/, "")).filter(
    (a) => !a.startsWith("#") && a !== TOUCH && !a.startsWith(`${TOUCH}/`),
  );

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t207q_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t207q-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t207q-files-"));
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

  ok(
    await w.service.saveDublinCoreMapping(
      as(),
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
  photo = await makeAs(w, w.a, w.a1, asset("An invented photograph"));
  const { token } = await fullSession(w.db, w.root, w.a);
  const sent = await app.inject({
    method: "POST",
    url: `/api/records/${photo}/files`,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: "photo.png",
    },
    payload: pngOf(64, 48, new Uint8Array([0])),
  });
  png = sent.json<{ file: { id: string } }>().file.id;
  await publishAs(w, w.a, photo);
  chair = await makeAs(w, w.a, w.a1, asset("An invented waiting-room chair"));
  await publishAs(w, w.a, chair);
  secret = await makeAs(w, w.a, w.a1, asset("An unpublished lantern"));

  const pages = [
    { id: OURS, title: "Ours", address: "/ours", blocks: [text("Ours")] },
    {
      id: MAIN,
      title: "Trains",
      address: "/exhibits/trains",
      blocks: [
        text("How the trains came."),
        { type: "search" },
        { type: "image", recordId: photo, description: "The depot at dawn", caption: "1909" },
        {
          type: "links",
          items: [
            { label: "The chair", link: { type: "record", recordId: chair } },
            { label: "About us", link: { type: "page", pageId: OURS } },
            { label: "Another website", link: { type: "url", url: "https://www.loc.gov/" } },
            { label: "See the depot", link: { type: "page", pageId: DEPOT } },
          ],
        },
      ],
    },
    {
      id: DEPOT,
      title: "The <depot>",
      address: "/exhibits/trains/depot",
      blocks: [
        text("Inside the depot."),
        {
          type: "links",
          items: [{ label: "The chair", link: { type: "record", recordId: chair } }],
        },
      ],
    },
    { id: LATER, title: "Not yet", address: "/exhibits/trains/not-yet", draft: true, blocks: [] },
    { id: PLAIN, title: "Sheds", address: "/sheds", blocks: [text("Sheds")] },
    { id: SHED, title: "A shed", address: "/sheds/one", blocks: [text("One shed")] },
  ];
  const draft = ok(await w.service.readSiteDesignDraft(as(), w.a1));
  ok(
    await w.service.saveSitePagesDraft(
      as(),
      w.a1,
      { pages },
      { expectedVersion: draft.pages?.version ?? 0 },
    ),
  );
  ok(await w.service.publishSiteDesign(as(), w.a1));
  ok(
    await w.service.saveSitePageChanges(as(), w.a1, {
      exhibits: [
        { id: RAIL, title: "Trains & the town", coverPageId: MAIN, pageIds: [DEPOT, LATER] },
      ],
      versions: { [RAIL]: 0 },
    }),
  );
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

describe("an exhibit's touch screen (T-207q, D-1090)", () => {
  it("answers as page not found until the exhibit is published, its items too", async () => {
    const missing = await get("/no-such-page");
    for (const address of [
      TOUCH,
      `${TOUCH}/`,
      `${TOUCH}/depot`,
      `${TOUCH}/not-yet`,
      `${TOUCH}/items/${chair}`,
      `/sheds/touch`,
    ]) {
      const page = await get(address);
      expect([address, page.statusCode]).toEqual([address, 404]);
      expect(page.body).toBe(missing.body);
    }
    ok(await w.service.publishSiteExhibit(as(), w.a1, RAIL));
    expect((await get(TOUCH)).statusCode).toBe(200);
  });

  it("shows the published pages, and nothing on them leads or loads from outside its address", async () => {
    const page = await get(TOUCH);
    expect(page.headers["content-type"]).toContain("text/html");
    const { body } = page;
    expect(body).toContain("How the trains came.");
    expect(body).toContain('alt="The depot at dawn"');
    expect(body).toContain(`${TOUCH}/site/images/${photo}/${png}`);
    expect(body).toContain(`<a href="${TOUCH}/depot">The &lt;depot&gt;</a>`);
    expect(body).toContain(`<a href="${TOUCH}/items/${chair}">The chair</a>`);
    // What would leave the exhibit keeps its words and loses its link.
    expect(body).toContain("<span>About us</span>");
    expect(body).toContain("<span>Another website</span>");
    expect(outside(body)).toEqual([]);
    expect(body).not.toMatch(/<form|<iframe|<footer|site-link|Not yet|oculus-editor-bar/);
    // The start has no "Start again"; the question it asks when idle does.
    expect(body).not.toContain("touch-bar");
    expect(body).toContain('data-idle="120"');
    // Search engines are pointed to the regular address, which is as it was.
    expect(body).toContain(`<link rel="canonical" href="${PUBLIC}/exhibits/trains" />`);
    const regular = (await get("/exhibits/trains")).body;
    expect(regular).not.toMatch(/\/touch["/]|touch-(?!icon)/);
    expect(regular).toContain('href="/ours"');
    expect(regular).toContain("Advanced search");
    expect(body).not.toContain("Advanced search");
    expect((await get("/sitemap.xml")).body).not.toContain("touch");
  });

  it("shows each of its pages, with the way back to the start", async () => {
    const body = flat((await get(`${TOUCH}/depot`)).body);
    expect(body).toContain("Inside the depot.");
    expect(body).toContain(`<a href="${TOUCH}/items/${chair}?from=depot">The chair</a>`);
    expect(body).toContain(`<a class="touch-start" href="${TOUCH}">Start again</a>`);
    expect(outside(body)).toEqual([]);
    // A page of the site's own, one still a draft, or one that isn't there.
    for (const name of ["ours", "not-yet", "nothing", "depot/more", "items", "items/nothing"]) {
      expect([name, (await get(`${TOUCH}/${name}`)).statusCode]).toEqual([name, 404]);
    }
    // Only an exhibit's main page has one.
    expect((await get("/exhibits/trains/depot/touch")).statusCode).toBe(404);
    expect((await get("/ours/touch")).statusCode).toBe(404);
  });

  it("opens an item under its address, with nothing to follow but the way back", async () => {
    expect((await get(`/records/${chair}`)).statusCode).toBe(200);
    const opened = await get(`${TOUCH}/items/${chair}?from=depot`);
    expect(opened.statusCode).toBe(200);
    const body = flat(opened.body);
    expect(body).toContain("An invented waiting-room chair");
    expect(body).toContain(`<a class="touch-back" href="${TOUCH}/depot">Back</a>`);
    expect(outside(body)).toEqual([]);
    expect(body).not.toMatch(/item-actions|citation|Do you know more|<form/);
    // The exhibit's own header stands above it, with its menu.
    expect(body).toContain(`<a href="${TOUCH}">Trains &amp; the town</a>`);
    // `from` is only ever one of the exhibit's own pages.
    for (const from of ["//evil.example", "nothing", "not-yet", '"><script>']) {
      const other = await get(`${TOUCH}/items/${chair}?from=${encodeURIComponent(from)}`);
      expect(flat(other.body)).toContain(`<a class="touch-back" href="${TOUCH}">Back</a>`);
      expect(other.body).not.toContain("evil");
    }
    const picture = (await get(`${TOUCH}/items/${photo}`)).body;
    expect(picture).toContain("An invented photograph");
    // Its Zoom button works here as anywhere: its tiles are under this address too (S-1450).
    const service = `/records/${photo}/files/${png}/iiif`;
    expect((await get(`/records/${photo}`)).body).toContain(`data-zoom="${service}"`);
    expect(picture).toContain(`data-zoom="${TOUCH}${service}"`);
    expect(outside(picture)).toEqual([]);
    // What isn't public isn't here either, and says nothing.
    const hidden = await get(`${TOUCH}/items/${secret}`);
    expect(hidden.statusCode).toBe(404);
    expect(hidden.body).not.toContain("lantern");
  });

  it("serves everything its pages load under its address, exactly as from its usual one", async () => {
    const pages = [TOUCH, `${TOUCH}/depot`, `${TOUCH}/items/${photo}`];
    const loaded = new Set<string>();
    for (const page of pages) {
      for (const m of (await get(page)).body.matchAll(
        /<(?:link|img|script|image|source)[^>]*?\s(?:href|src)="([^"]+)"/g,
      )) {
        if (m[1]?.startsWith(TOUCH) === true) loaded.add(m[1].replaceAll("&amp;", "&"));
      }
    }
    expect([...loaded].some((a) => a.includes("/site/touch.js"))).toBe(true);
    expect([...loaded].some((a) => a.includes("/exhibit-styles/"))).toBe(true);
    for (const address of loaded) {
      const there = await get(address, "*/*");
      const usual = await get(address.slice(TOUCH.length), "*/*");
      // This server makes no sizes of pictures (it has no image service of its own here).
      expect([address, there.statusCode]).toEqual([
        address,
        address.includes("/iiif/") ? usual.statusCode : 200,
      ]);
      expect(there.headers["content-type"]).toBe(usual.headers["content-type"]);
      if (!String(there.headers["content-type"]).startsWith("text/css")) {
        expect(there.rawPayload.equals(usual.rawPayload)).toBe(true);
        continue;
      }
      // A stylesheet's own pictures and fonts are under it too.
      expect(outside(there.body)).toEqual([]);
      expect(there.headers["content-length"]).toBe(String(Buffer.byteLength(there.body)));
    }
  });

  it("answers nothing else under its address", async () => {
    for (const address of [
      "/site/account",
      "/site/language?lang=es",
      "/search",
      "/browse",
      `/records/${chair}`,
      "/api/me",
      "/robots.txt",
      "/site/insights.js",
      "/site/forms/x",
    ]) {
      const there = await get(TOUCH + address);
      expect([address, there.statusCode]).toEqual([address, 404]);
    }
    const posted = await app.inject({
      method: "POST",
      url: `${TOUCH}/site/touch.css`,
      headers: { host: "127.0.0.1", origin: PUBLIC },
    });
    expect(posted.statusCode).toBe(404);
  });

  it("waits as long as the exhibit says, and shows an exhibit with no header of its own simply", async () => {
    const now = ok(await w.service.readSiteExhibit(as(), w.a1, RAIL));
    const save = (more: object) =>
      w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...now.exhibit, ...more }],
        versions: { [RAIL]: now.version },
      });
    expect((await save({ touchMinutes: 4 })).ok).toBe(false);
    ok(await save({ touchMinutes: 5 }));
    ok(await w.service.publishSiteExhibit(as(), w.a1, RAIL));
    expect((await get(TOUCH)).body).toContain('data-idle="300"');

    // One from before exhibits had headers of their own (T-207c): never the site's menu.
    await w.db.execute(sql`UPDATE public.site_page_parts
      SET live = live - 'header' - 'menu', check_mark = NULL, check_version = NULL,
          live_version = live_version + 1
      WHERE id = ${RAIL}::uuid`);
    const { body } = await get(TOUCH);
    expect(body).toContain(`<a href="${TOUCH}">Trains &amp; the town</a>`);
    expect(body).not.toMatch(/menu-toggle|home-banner|Browse/);
    expect(outside(body)).toEqual([]);
  });

  it("has a code for the exhibit and each page that finds it wherever it is, and counts its scans (T-207r)", async () => {
    const scan = async (id: string) => {
      const reply = await get(`/r/${id}`);
      return [reply.statusCode, reply.headers.location];
    };
    expect(await scan(RAIL)).toEqual([302, "/exhibits/trains"]);
    expect(await scan(DEPOT)).toEqual([302, "/exhibits/trains/depot"]);
    // One still a draft, and another site's or nobody's: as any record nobody may see.
    const nobody = newSiteId();
    expect(await scan(LATER)).toEqual([302, `/records/${LATER}`]);
    expect(await scan(nobody)).toEqual([302, `/records/${nobody}`]);
    expect((await get(`/records/${LATER}`)).statusCode).toBe(404);
    expect(await scan(chair)).toEqual([302, `/records/${chair}`]);

    // The main page moves, its pages with it: the same codes.
    const [{ version } = { version: 0 }] = await w.db.rows<{ version: number }>(
      sql`SELECT version::int FROM public.site_page_parts WHERE id = ${MAIN}::uuid`,
    );
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [{ id: MAIN, title: "Trains", address: "/rails", blocks: [text("Moved.")] }],
        versions: { [MAIN]: version },
      }),
    );
    expect(await scan(DEPOT)).toEqual([302, "/exhibits/trains/depot"]);
    ok(await w.service.publishSiteExhibit(as(), w.a1, RAIL));
    expect(await scan(RAIL)).toEqual([302, "/rails"]);
    expect(await scan(DEPOT)).toEqual([302, "/rails/depot"]);

    // Counted as labels are, by name for staff; taken down, a code opens nothing.
    ok(await w.service.unpublishSiteExhibit(as(), w.a1, RAIL));
    expect(await scan(RAIL)).toEqual([302, `/records/${RAIL}`]);
    expect(await scan(DEPOT)).toEqual([302, `/records/${DEPOT}`]);
    ok(await w.service.publishSiteExhibit(as(), w.a1, RAIL));
    const day = "2026-01-05";
    const count = (subject: string, n: number) => ({
      organizationId: w.a,
      siteId: w.a1,
      day,
      kind: "scan" as const,
      subject,
      count: n,
    });
    await addUsageCounts(w.db, [
      count(RAIL, 5),
      count(DEPOT, 4),
      count(chair, 3),
      count(nobody, 2),
      count(LATER, 1),
    ]);
    const report = await usageReport(w.db, w.a, w.a1, day, day, "day");
    expect(report.topScans).toEqual([
      { recordId: RAIL, title: "Trains & the town", address: "/rails", count: 5 },
      { recordId: DEPOT, title: "The <depot>", address: "/rails/depot", count: 4 },
      { recordId: chair, title: "An invented waiting-room chair", count: 3 },
      { recordId: nobody, title: null, count: 2 },
      { recordId: LATER, title: "Not yet", address: "", count: 1 },
    ]);
  });

  it("shows the header picture of the home page and of an exhibit's main page there alone (T-209a)", async () => {
    const draft = ok(await w.service.readSiteDesignDraft(as(), w.a1));
    const tall = { kind: "color", color: "accent", height: 300 };
    ok(
      await w.service.saveSiteHeaderFooterDraft(
        as(),
        w.a1,
        {
          header: { blocks: [], picture: { kind: "none" }, homePicture: tall, sticky: true },
          footer: { blocks: [] },
        },
        { expectedVersion: draft.headerFooter?.version ?? 0 },
      ),
    );
    ok(await w.service.publishSiteDesign(as(), w.a1));
    // The site's own welcome at `/`, one of its pages, and a list.
    expect((await get("/")).body).toMatch(/<body class="header-\w+ on-home">/);
    for (const address of ["/ours", "/browse"]) {
      const { body } = await get(address);
      expect(body).not.toMatch(/on-home|home-banner/);
      expect(body).toContain('class="header-stays"');
    }
    expect((await get("/site.css")).body).toContain("body.on-home .home-banner{height:300px");

    const now = ok(await w.service.readSiteExhibit(as(), w.a1, RAIL));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...now.exhibit, header: "site" }],
        versions: { [RAIL]: now.version },
      }),
    );
    ok(await w.service.publishSiteExhibit(as(), w.a1, RAIL));
    expect((await get("/rails")).body).toMatch(/<body class="header-\w+ on-home">/);
    expect((await get("/rails/touch")).body).toMatch(/<body class="header-\w+ on-home touch">/);
    const depot = (await get("/rails/depot")).body;
    expect(depot).not.toContain("on-home");
    expect(depot).toContain('class="header-stays"');
  });

  it("keeps its address free: no page of an exhibit can be there", async () => {
    const said = async (address: string) => {
      const page = { id: newSiteId(), title: "Touch", address, blocks: [text("Touch")] };
      const now = ok(await w.service.readSiteExhibit(as(), w.a1, RAIL));
      const result = await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [page],
        exhibits: [{ ...now.exhibit, pageIds: [...now.exhibit.pageIds, page.id] }],
        versions: { [RAIL]: now.version, [page.id]: 0 },
      });
      return result.ok ? [] : result.issues.map((i) => i.code);
    };
    expect(await said("/rails/touch")).toEqual(["touch_address"]);
    expect(await said("/rails/touch/me")).toEqual(["touch_address"]);
    // One that would be moved there.
    expect(await said("/touch")).toEqual(["touch_address"]);
    expect(await said("/rails/touching")).toEqual([]);
  });
});
