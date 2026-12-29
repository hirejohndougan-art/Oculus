// Visitor analytics, heatmaps and Google Analytics on the public sites
// (T-203, D-970) through the real admin server: nothing on a page until a
// manager turns it on; then the notice and the script, one message counted
// with a visitor's cookie, a message that isn't the page's own ignored; a
// visitor who declines forgotten; Google's addresses allowed only on pages
// that use it, with the ID every site shares and the site's own; and the
// click map for someone with the edit bar only. Every name is invented.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  loadSecretKeyring,
  sealKeyFor,
} from "@oculus/db";
import {
  MAX_SITE_SPOTS,
  addInsights,
  eraseInsights,
  forgetOldInsights,
  insightReport,
} from "@oculus/db/insights";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { countedAddress, layoutOf, sourceOf } from "./public-insights.js";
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
const OTHER_PUBLIC = "http://[::1]";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36";
const ABOUT = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const EDITOR = OCULUS_COOKIES.editor;

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
const tokens: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (url: string, options: { host?: string; cookie?: string; accept?: string } = {}) =>
  app.inject({
    method: "GET",
    url,
    headers: {
      host: options.host ?? "127.0.0.1",
      accept: options.accept ?? BROWSER,
      "user-agent": AGENT,
      ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
    },
  });

/** A staff request on the admin's host, as `who`. */
async function staff(
  who: string,
  method: "GET" | "PUT" | "POST" | "DELETE",
  url: string,
  body?: unknown,
) {
  const token = tokens[who] ?? "";
  return app.inject({
    method,
    url,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
}

/** What a page's script sends, on the public host. */
const send = (path: string, body: unknown, cookie?: string, agent = AGENT) =>
  app.inject({
    method: "POST",
    url: path,
    headers: {
      host: "127.0.0.1",
      origin: PUBLIC,
      "content-type": "application/json",
      "user-agent": agent,
      ...(cookie === undefined ? {} : { cookie }),
    },
    payload: JSON.stringify(body),
  });

/** The cookies a reply sets, as a browser would send them back. */
function cookiesOf(header: string | string[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of [header ?? []].flat()) {
    const [name = "", value = ""] = (line.split(";")[0] ?? "").split("=");
    out[name] = value;
  }
  return out;
}

const SCRIPT = /<script\s+src="\/site\/insights\.js\?v=[0-9a-f]{16}"[^>]*>/;
/** The script tag's data on a page. */
function tagOf(body: string): Record<string, string> {
  const tag = SCRIPT.exec(body)?.[0] ?? "";
  return Object.fromEntries(
    [...tag.matchAll(/data-([a-z]+)="([^"]*)"/g)].map((m) => [m[1] ?? "", m[2] ?? ""]),
  );
}

const DEFAULTS = {
  counting: true,
  heatmaps: true,
  notice: "notice",
  words: "",
  keepDays: 400,
  googleId: "",
};
const settings = (update: object = {}) =>
  staff("manager", "PUT", `/api/sites/${w.a1}/insight-settings`, { ...DEFAULTS, ...update });
/** A page's message with its own token. */
const message = (tag: Record<string, string>, update: object = {}) => ({
  page: tag.page,
  layout: tag.layout,
  token: tag.token,
  device: 0,
  view: true,
  from: "www.google.com",
  source: "",
  campaign: "",
  cookies: true,
  depth: 0,
  events: [],
  ...update,
});
const rowsOf = (table: "insight_visits" | "insight_counts" | "insight_spots") =>
  table === "insight_visits"
    ? w.db.rows(
        sql`SELECT device, source, campaign, entry, views, is_new FROM public.insight_visits ORDER BY visitor`,
      )
    : table === "insight_counts"
      ? w.db.rows(
          sql`SELECT kind, page, target, label, count FROM public.insight_counts ORDER BY kind, target`,
        )
      : w.db.rows(
          sql`SELECT page, device, part, x, y, count FROM public.insight_spots ORDER BY part, x`,
        );
async function empty() {
  await w.db.execute(sql`DELETE FROM public.insight_visits`);
  await w.db.execute(sql`DELETE FROM public.insight_counts`);
  await w.db.execute(sql`DELETE FROM public.insight_spots`);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t203_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t203-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t203-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC},${OTHER_PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1},${OTHER_PUBLIC}=${w.a2}`,
      OCULUS_FILES_DIR: filesDir,
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
  for (const [name, user] of [
    ["manager", w.manager],
    ["cataloger", w.cataloger],
    ["reader", w.reader],
    ["root", w.root],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, w.a)).token;
  }
  tokens.stranger = (await fullSession(w.db, w.stranger, w.b)).token;
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
  ok(
    await w.service.saveSitePagesDraft(
      as,
      w.a1,
      { pages: [{ id: ABOUT, title: "About", address: "/about", blocks: [] }] },
      { expectedVersion: draft.pages?.version ?? 0 },
    ),
  );
  ok(await w.service.publishSiteDesign(as, w.a1));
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

describe("visitor analytics on a public site (T-203)", () => {
  it("adds nothing to a page until a manager turns it on", async () => {
    const page = await get("/about");
    expect(page.statusCode).toBe(200);
    expect(page.body).not.toContain("insights");
    expect(page.headers["content-security-policy"]).not.toContain("script-src");
    for (const who of ["cataloger", "reader"]) {
      expect((await staff(who, "GET", `/api/sites/${w.a1}/insight-settings`)).statusCode).toBe(404);
      expect(
        (await staff(who, "GET", `/api/sites/${w.a1}/insights?from=2026-01-01&to=2026-01-02`))
          .statusCode,
      ).toBe(404);
    }
  });

  it("shows the notice and the script once it is on, and never on a form's or missing page", async () => {
    const saved = await settings();
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      site: { counting: true, words: null },
      everySite: null,
      mayChangeEverySite: false,
    });
    const page = await get("/about?utm_source=x");
    expect(tagOf(page.body)).toMatchObject({
      page: "/about",
      count: "1",
      heat: "1",
      ask: "",
      choice: "",
      google: "",
    });
    expect(page.body).toMatch(/id="oculus-notice"\s+hidden/);
    const policy = String(page.headers["content-security-policy"]);
    expect(policy).toContain("script-src 'self';");
    expect(policy).not.toContain("google");
    // Another view of the same address isn't put on its map.
    expect(tagOf((await get("/about?view=other")).body).heat).toBe("");
    expect((await get("/nothing-here")).body).not.toContain("insights.js");
    expect((await get("/about", { host: "[::1]" })).body).not.toContain("insights.js");
    const script = await get(SCRIPT.exec(page.body)?.[0].split('"')[1] ?? "");
    expect(script.headers["content-type"]).toContain("text/javascript");
  });

  it("counts a page's one message, the visitor by a cookie no script reads", async () => {
    await empty();
    const tag = tagOf((await get("/about")).body);
    const first = await send(
      "/site/insights/hit",
      message(tag, {
        device: 2,
        campaign: "Spring",
        depth: 7,
        events: [
          ["c", "page", "/browse?q=private", "Browse"],
          ["c", "email", "info@example.org", "Write"],
          ["c", "nonsense", "x", "x"],
          ["f", "/site/messages/6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b"],
          ["f", "/site/account/code"],
          ["h", "main/0/1", 3, 39],
          ["h", "main/0/1", 3, 39],
          ["h", "main/0/1", 40, 0],
          ["h", "body<script>", 1, 1],
        ],
      }),
    );
    expect(first.statusCode).toBe(204);
    const set = String(first.headers["set-cookie"]);
    expect(set).toContain("HttpOnly");
    const id = cookiesOf(first.headers["set-cookie"])[OCULUS_COOKIES.insights] ?? "";
    expect(id).toMatch(/^[A-Za-z0-9_-]{44}$/);
    // The same visitor goes on: a second message of the page, with no new view.
    const more = await send(
      "/site/insights/hit",
      message(tag, {
        view: false,
        device: 2,
        events: [
          ["h", "main/0/1", 3, 39],
          ["c", "page", "/browse", "Browse"],
        ],
      }),
      `${OCULUS_COOKIES.insights}=${id}`,
    );
    expect(more.statusCode).toBe(204);
    const again = await send(
      "/site/insights/hit",
      message(tag, { from: "" }),
      `${OCULUS_COOKIES.insights}=${id}`,
    );
    expect(again.headers["set-cookie"]).toBeUndefined();
    expect(await rowsOf("insight_visits")).toEqual([
      { device: 2, source: "Google", campaign: "Spring", entry: "/about", views: 2, is_new: true },
    ]);
    expect(await rowsOf("insight_counts")).toEqual([
      { kind: "email", page: "/about", target: "info@example.org", label: "Write", count: 1 },
      { kind: "form", page: "/about", target: "/site/messages", label: "", count: 1 },
      { kind: "page", page: "/about", target: "/browse", label: "Browse", count: 2 },
      { kind: "view", page: "/about", target: "", label: "", count: 2 },
    ]);
    expect(await rowsOf("insight_spots")).toEqual([
      { page: "/about", device: 2, part: "main/0/1", x: 3, y: 39, count: 3 },
      { page: "/about", device: 2, part: "scroll", x: 0, y: 7, count: 1 },
    ]);
    // The database can't be matched to the cookie without the install's key.
    const held = await w.db.rows<{ visitor: string }>(
      sql`SELECT visitor FROM public.insight_visits`,
    );
    expect(held[0]?.visitor).not.toContain(id.slice(0, 10));
  });

  it("ignores a made-up page, a made-up visitor, a bot, and another site's page", async () => {
    await empty();
    const tag = tagOf((await get("/about")).body);
    await send("/site/insights/hit", message(tag, { page: "/made-up" }));
    await send("/site/insights/hit", message(tag, { layout: "0123456789abcdef" }));
    await send("/site/insights/hit", message(tag), undefined, "Googlebot/2.1");
    await send("/site/insights/hit", ["nothing"]);
    expect(await rowsOf("insight_counts")).toEqual([]);
    const forged = await send(
      "/site/insights/hit",
      message(tag),
      `${OCULUS_COOKIES.insights}=${"a".repeat(44)}`,
    );
    // Not an ID this server gave out: a new one.
    expect(cookiesOf(forged.headers["set-cookie"])[OCULUS_COOKIES.insights]).not.toBe(
      "a".repeat(44),
    );
    const cross = await app.inject({
      method: "POST",
      url: "/site/insights/hit",
      headers: {
        host: "127.0.0.1",
        origin: "https://elsewhere.example",
        "content-type": "application/json",
        "user-agent": AGENT,
      },
      payload: JSON.stringify(message(tag)),
    });
    expect(cross.statusCode).toBe(403);
    expect(await rowsOf("insight_counts")).toMatchObject([{ kind: "view", count: 1 }]);
  });

  it("forgets a visitor who declines, and waits for a yes where the site asks", async () => {
    await empty();
    const declined = await send("/site/insights/choice", { choice: "essential" });
    const set = cookiesOf(declined.headers["set-cookie"]);
    expect(set).toEqual({
      [OCULUS_COOKIES.insightsChoice]: "essential",
      [OCULUS_COOKIES.insights]: "",
    });
    const no = `${OCULUS_COOKIES.insightsChoice}=essential`;
    const tag = tagOf((await get("/about")).body);
    expect((await get("/about", { cookie: no })).body).not.toContain("insights.js");
    await send("/site/insights/hit", message(tag), no);
    expect(await rowsOf("insight_counts")).toEqual([]);
    expect((await send("/site/insights/choice", { choice: "maybe" })).statusCode).toBe(400);

    expect((await settings({ notice: "ask", words: "May we <count> you?" })).statusCode).toBe(200);
    const asked = await get("/about");
    expect(asked.body).toContain("May we &lt;count&gt; you?");
    expect(tagOf(asked.body).ask).toBe("1");
    await send("/site/insights/hit", message(tag));
    expect(await rowsOf("insight_counts")).toEqual([]);
    const yes = `${OCULUS_COOKIES.insightsChoice}=all`;
    expect((await get("/about", { cookie: yes })).body).not.toContain("oculus-notice");
    await send("/site/insights/hit", message(tag), yes);
    expect(await rowsOf("insight_counts")).toHaveLength(1);
    expect((await settings()).statusCode).toBe(200);
  });

  it("puts Google Analytics on every site with one ID, and a site's own beside it", async () => {
    const every = (who: string, googleId: unknown) =>
      staff(who, "PUT", "/api/system/google-analytics", { googleId });
    expect((await every("manager", "G-SHARED1234")).statusCode).toBe(403);
    expect((await every("root", "UA-12345-1")).statusCode).toBe(422);
    expect((await every("root", " g-shared1234 ")).json()).toEqual({ everySite: "G-SHARED1234" });
    // A site that has nothing of its own on still has the shared one.
    const other = await get("/", { host: "[::1]" });
    expect(tagOf(other.body)).toMatchObject({ google: "G-SHARED1234", count: "", heat: "" });
    expect((await settings({ googleId: "G-SITE00001" })).statusCode).toBe(200);
    const page = await get("/about");
    expect(tagOf(page.body).google).toBe("G-SHARED1234 G-SITE00001");
    const policy = String(page.headers["content-security-policy"]);
    expect(policy).toContain("script-src 'self' https://www.googletagmanager.com;");
    expect(policy).toContain("https://*.google-analytics.com");
    expect(policy).toContain("default-src 'none'");
    expect((await settings({ googleId: "nonsense" })).statusCode).toBe(422);
    // The same ID twice counts once.
    expect((await settings({ googleId: "G-SHARED1234" })).statusCode).toBe(200);
    expect(tagOf((await get("/about")).body).google).toBe("G-SHARED1234");
    expect((await every("root", "")).json()).toEqual({ everySite: null });
    expect((await settings()).statusCode).toBe(200);
    expect(String((await get("/about")).headers["content-security-policy"])).not.toContain(
      "google",
    );
  });

  it("reports to the site's managers, as CSV too, and deletes it all when asked", async () => {
    await empty();
    const tag = tagOf((await get("/about")).body);
    await send(
      "/site/insights/hit",
      message(tag, {
        events: [
          ["c", "out", "example.org/=x", "=Formula"],
          ["h", "main/0", 1, 1],
        ],
      }),
    );
    const today = new Date().toISOString().slice(0, 10);
    const path = `/api/sites/${w.a1}/insights?from=${today}&to=${today}`;
    const report = await staff("manager", "GET", path);
    expect(report.json()).toMatchObject({
      counting: true,
      totals: { visitors: 1, returning: 0, views: 1, clicks: 1, forms: 0 },
      previous: { visitors: 0, views: 0 },
      daily: [{ day: today, visitors: 1, views: 1 }],
      pages: [{ address: "/about", title: "About", count: 1 }],
      links: [{ kind: "out", target: "example.org/=x", label: "=Formula", count: 1 }],
      sources: [{ source: "Google", count: 1 }],
      devices: [{ device: "desktop", count: 1 }],
    });
    const csv = await staff("manager", "GET", `${path}&format=csv`);
    expect(csv.headers["content-disposition"]).toContain("visitors-");
    expect(csv.body).toContain("'=Formula");
    expect(
      (await staff("manager", "GET", `/api/sites/${w.a1}/insights?from=2020-01-01&to=2026-01-01`))
        .statusCode,
    ).toBe(422);
    expect((await staff("manager", "GET", `/api/sites/${w.a1}/heatmaps`)).json()).toEqual({
      pages: [{ address: "/about", title: "About", count: 1 }],
    });
    expect((await staff("cataloger", "DELETE", `/api/sites/${w.a1}/insights`)).statusCode).toBe(
      404,
    );
    expect((await staff("manager", "DELETE", `/api/sites/${w.a1}/insights`)).json()).toEqual({
      erased: true,
    });
    expect(await rowsOf("insight_counts")).toEqual([]);
  });

  it("draws the click map only for someone who may change the site's design", async () => {
    await empty();
    const tag = tagOf((await get("/about")).body);
    await send("/site/insights/hit", message(tag, { depth: 5, events: [["h", "main/0", 20, 20]] }));
    const data = `/site/heatmap-data?page=/about&device=desktop&layout=${tag.layout ?? ""}`;
    for (const url of ["/site/heatmap", "/site/heatmap/phone/about", data]) {
      expect((await get(url)).statusCode).toBe(404);
    }
    const pass = await staff("manager", "POST", `/api/sites/${w.a1}/editor-pass`, {
      path: "/site/heatmap/desktop/about",
    });
    const link = new URL(pass.json<{ url: string }>().url);
    const taken = await get(`${link.pathname}${link.search}`);
    expect(taken.headers.location).toBe("/site/heatmap/desktop/about");
    const cookie = `${EDITOR}=${cookiesOf(taken.headers["set-cookie"])[EDITOR] ?? ""}`;
    const map = await get("/site/heatmap/desktop/about", { cookie });
    expect(map.statusCode).toBe(200);
    expect(map.headers["content-security-policy"]).toContain("frame-src 'self'");
    expect(map.body).toContain('data-page="/about"');
    expect((await get("/site/heatmap?page=/about&device=phone", { cookie })).body).toContain(
      'width="390"',
    );
    // The home page's, with nothing after the device.
    expect((await get("/site/heatmap/desktop/", { cookie })).body).toContain('data-page="/"');
    expect((await get("/site/heatmap/watch/about", { cookie })).statusCode).toBe(404);
    // The framed page: the same shape, no bar, nothing that counts; framed by its own site only.
    const framed = await get("/about?oculus-map=1", { cookie });
    expect(framed.body).toContain(`<template id="oculus-map" data-layout="${tag.layout ?? ""}"`);
    expect(framed.body).not.toContain("insights.js");
    expect(framed.body).not.toContain('class="editor-bar"');
    expect(framed.headers["content-security-policy"]).toContain("frame-ancestors 'self'");
    expect((await get("/about?oculus-map=1")).headers["content-security-policy"]).toContain(
      "frame-ancestors 'none'",
    );
    // Staff with the bar aren't counted.
    expect((await get("/about", { cookie })).body).not.toContain("insights.js");
    expect((await get(data, { cookie, accept: "application/json" })).json()).toEqual({
      layout: tag.layout,
      clicks: 1,
      spots: [["main/0", 20, 20, 1]],
      scroll: [1, 1, 1, 1, 1, 0, 0, 0, 0, 0],
    });
  });

  it("stops a site's click maps growing, however many shapes a page has", async () => {
    await empty();
    const day = new Date().toISOString().slice(0, 10);
    const visit = (layout: string, part: string, x: number) =>
      addInsights(w.db, {
        organizationId: w.a,
        siteId: w.a1,
        day,
        page: "/search",
        layout,
        device: 0,
        clicks: [],
        spots: [{ part, x, y: 1 }],
      });
    // One short of the limit, over many shapes of a page, each far below its own.
    await w.db.execute(sql`
      INSERT INTO public.insight_spots
        (organization_id, site_id, page, layout, device, part, x, y, count, last_day)
      SELECT ${w.a}::uuid, ${w.a1}::uuid, '/search', lpad(to_hex(n / 1000), 16, '0'), 0,
             'main/' || (n % 1000), 0, 0, 1, ${day}::date
      FROM generate_series(1, ${MAX_SITE_SPOTS - 1}::integer) AS n`);
    const count = async () =>
      (
        await w.db.rows<{ n: number }>(sql`SELECT count(*)::integer AS n FROM public.insight_spots`)
      )[0]?.n;
    await visit("f".repeat(16), "main/1", 1);
    expect(await count()).toBe(MAX_SITE_SPOTS);
    await visit("e".repeat(16), "main/1", 1);
    await visit("e".repeat(16), "scroll", 0);
    expect(await count()).toBe(MAX_SITE_SPOTS);
    // One already there is still added to.
    await visit("f".repeat(16), "main/1", 1);
    expect(
      await w.db.rows(sql`SELECT count FROM public.insight_spots WHERE layout = ${"f".repeat(16)}`),
    ).toEqual([{ count: 2 }]);
    await empty();
  });

  it("names a record in the report only while visitors can see it", async () => {
    await empty();
    const made = await makeObject(w, w.a, w.a1, "Invented hidden letter");
    const day = new Date().toISOString().slice(0, 10);
    await addInsights(w.db, {
      organizationId: w.a,
      siteId: w.a1,
      day,
      page: `/records/${made.id}`,
      layout: "0".repeat(16),
      device: 0,
      view: { isNew: true, source: "", campaign: "" },
      clicks: [],
      spots: [],
    });
    const named = async () => (await insightReport(w.db, w.a, w.a1, day, day)).pages;
    expect(await named()).toEqual([{ address: `/records/${made.id}`, title: null, count: 1 }]);
    await publishAs(w, w.a, made.id, made.version);
    expect(await named()).toMatchObject([{ title: "Invented hidden letter" }]);
    await empty();
    // On another site it is shown on, by that site's report too (S-1562).
    const other = async () => (await insightReport(w.db, w.a, w.a2, day, day)).pages;
    const visit = {
      organizationId: w.a,
      siteId: w.a2,
      day,
      layout: "0".repeat(16),
      device: 0 as const,
      view: { isNew: true, source: "", campaign: "" },
      clicks: [],
      spots: [],
    };
    await addInsights(w.db, { ...visit, page: `/records/${made.id}` });
    await addInsights(w.db, { ...visit, page: "/records/not-a-record" });
    expect((await other()).map((p) => p.title)).toEqual([null, null]);
    ok(
      await w.service.showOnSite({ organizationId: w.a, actor: actorOf(w.root) }, made.id, {
        siteId: w.a2,
      }),
    );
    expect((await other()).map((p) => p.title).sort()).toEqual(["Invented hidden letter", null]);
    await eraseInsights(w.db, w.a, w.a2);
  });

  it("deletes what is older than the site keeps", async () => {
    await empty();
    const tag = tagOf((await get("/about")).body);
    await send("/site/insights/hit", message(tag, { events: [["h", "main/0", 1, 1]] }));
    expect((await settings({ keepDays: 90 })).statusCode).toBe(200);
    expect(await forgetOldInsights(w.db)).toBe(0);
    await w.db.execute(sql`UPDATE public.insight_visits SET day = day - 91`);
    await w.db.execute(sql`UPDATE public.insight_counts SET day = day - 91`);
    await w.db.execute(sql`UPDATE public.insight_spots SET last_day = last_day - 91`);
    expect(await forgetOldInsights(w.db)).toBe(3);
  });

  it("counts the messages the front kept as it counts its own, and no others (S-1428)", async () => {
    await settings();
    const tag = tagOf((await get("/about")).body);
    const first = await send("/site/insights/hit", message(tag));
    const cookie = /__Host-oculus_insights=([^;]+)/.exec(String(first.headers["set-cookie"]))?.[1];
    expect(cookie).toMatch(/^[A-Za-z0-9_-]{44}$/);
    const { countKeptHits } = await import("./kept-hits.js");
    const key = sealKeyFor(
      loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY }),
      "visitor insights",
    );
    const file = join(dir, "kept-hits");
    const at = Math.floor(Date.now() / 1000);
    const line = (update: object = {}, body: object = {}) =>
      `${JSON.stringify({
        t: at,
        organizationId: w.a,
        siteId: w.a1,
        host: "127.0.0.1",
        choice: "",
        visitor: cookie,
        from: "a",
        body: message(tag, body),
        ...update,
      })}\n`;
    const count = async (notes: string) => {
      writeFileSync(file, notes);
      writeFileSync(`${file}.key`, "k");
      const counted = await countKeptHits(file, w.db, key);
      expect([existsSync(file), existsSync(`${file}.key`)]).toEqual([false, false]);
      return counted;
    };
    const click = { view: false, events: [["c", "page", "/browse", "Browse"]] };
    expect(await count(line() + line({ choice: "all" }, click))).toBe(2);
    expect(await rowsOf("insight_visits")).toMatchObject([{ views: 2, source: "Google" }]);
    expect(await rowsOf("insight_counts")).toMatchObject([
      { kind: "page", target: "/browse", count: 1 },
      { kind: "view", page: "/about", count: 2 },
    ]);
    // Made up, another site's, too old, declined, or not its shape: none is counted.
    expect(
      await count(
        "x\nnull\n{}\n" +
          line({}, { page: "/made-up" }) +
          line({ siteId: w.a2 }) +
          line({ t: at - 2 * 86_400 }) +
          line({ t: at + 3600 }) +
          line({ choice: "essential" }) +
          line({ body: [] }),
      ),
    ).toBe(0);
    // One address's are counted up to the route's own limit.
    expect(await count(line({}, click).repeat(302) + line({ from: "b" }, click))).toBe(301);
    // As the site is now, not as it was when they were kept.
    await settings({ notice: "ask" });
    expect(await count(line() + line({ choice: "all" }))).toBe(1);
    await settings({ counting: false });
    expect(await count(line())).toBe(0);
    expect(await countKeptHits(file, w.db, key)).toBe(0);
  });

  it("reads addresses, page shapes and sources plainly", () => {
    expect(countedAddress("/about/?q=1#x")).toBe("/about");
    expect(countedAddress("/")).toBe("/");
    expect(countedAddress("///")).toBe("/");
    // An address of slashes costs no more than any other (S-1500).
    const began = performance.now();
    countedAddress(`${"/".repeat(100_000)}x`);
    expect(performance.now() - began).toBeLessThan(1_000);
    for (const url of ["/site/account", "/deed-of-gift/link?t=secret", "about", undefined]) {
      expect(countedAddress(url)).toBeUndefined();
    }
    const page = (words: string) =>
      `<body><main id="main"><p>${words}</p><svg><path></path></svg></main></body>`;
    expect(layoutOf(page("one"))).toBe(layoutOf(page("two")));
    expect(layoutOf(page("one"))).not.toBe(layoutOf(page("one</p><p>two")));
    expect(sourceOf("l.facebook.com", "", "a.example")).toBe("Facebook");
    expect(sourceOf("www.a.example", "", "a.example")).toBe("");
    expect(sourceOf("news.example.com", "", "a.example")).toBe("news.example.com");
    expect(sourceOf("", "Newsletter", "a.example")).toBe("Newsletter");
  });
});
