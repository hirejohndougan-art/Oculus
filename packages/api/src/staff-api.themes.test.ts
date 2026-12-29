// Themes and a site's theme settings over HTTP (T-079b, D-135, on D-132),
// against a fresh migrated database: every route with no session, every
// change without CSRF; installing as a system manager (recent sign-in, the
// ETag revision, a new version with If-Match), a site manager choosing and
// adjusting a theme (If-None-Match then If-Match, low contrast refused,
// warnings returned), and a site out of reach answering the unknown path's
// 404 byte for byte. Every person, site and theme is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";
import { PAGE_PARTS } from "@oculus/core/page-part-list";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { sql } from "@oculus/db";
import { actorOf } from "../../service/src/people.fixtures.js";
import { fullSession, makeWorld, staleReauth, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};
const sessions: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)) });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: (r) => logged.push(r) }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    const s = await fullSession(w.db, user, org);
    tokens[name] = s.token;
    sessions[name] = s.sessionId;
  };
  await make("root", w.root, w.a);
  await make("staleRoot", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
  await staleReauth(w.db, sessions.staleRoot ?? "", 3600);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

interface Call {
  as?: string;
  body?: unknown;
  csrf?: boolean;
  headers?: Record<string, string>;
}

/** A publish or discard of a site's drafts: they take the drafts' tag (S-413, D-423). */
const DRAFT_CHANGE = /^\/api\/sites\/([^/]+)\/design\/(publish|draft)(?:\?|$)/;

async function call(method: string, url: string, c: Call = {}): Promise<Answered> {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin, ...c.headers };
  // Unless a test gives its own, the tag of the drafts as they are now.
  const change = method === "GET" ? null : DRAFT_CHANGE.exec(url);
  if (change !== null && headers["if-match"] === undefined && c.as !== undefined) {
    const seen = await call("GET", `/api/sites/${change[1] ?? ""}/design`, { as: c.as });
    headers["if-match"] = seen.res.headers.etag ?? '"d"';
  }
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((c.csrf ?? method !== "GET") && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  let payload: string | undefined;
  if (c.body !== undefined) {
    payload = JSON.stringify(c.body);
    headers["content-type"] = "application/json";
  }
  const res = await app.inject({
    method: method as "GET",
    url,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
  let json: unknown;
  try {
    json = JSON.parse(res.body);
  } catch {
    json = undefined;
  }
  return { status: res.statusCode, json: json as Record<string, unknown>, res };
}

interface Answered {
  status: number;
  json: Record<string, unknown>;
  res: Awaited<ReturnType<FastifyInstance["inject"]>>;
}

function shape(r: Awaited<ReturnType<typeof call>>) {
  const headers = { ...r.res.headers };
  delete headers.date;
  return { status: r.status, body: r.res.body, headers };
}

const issueCodes = (r: Awaited<ReturnType<typeof call>>): string[] =>
  ((r.json.issues as { code: string }[] | undefined) ?? []).map((i) => i.code);

const COLORS = {
  page: "#e5e9ef",
  surface: "#ffffff",
  text: "#3a3a3a",
  heading: "#111111",
  muted: "#4a5056",
  accent: "#f0792d",
  onAccent: "#1a1a1a",
  highlight: "#8a4310",
  link: "#1d4f73",
  border: "#d7dce2",
  inputBorder: "#767f88",
  inputBackground: "#ffffff",
  headerBackground: "#3c3c3c",
  headerText: "#ffffff",
  headerTitle: "#ffffff",
  footerBackground: "#3c3c3c",
  footerText: "#c9cdd1",
  placeholderBackground: "#c9d0d8",
  placeholderText: "#3c434b",
};

function themeFile(key: string, version = "1.0.0", colors: Partial<typeof COLORS> = {}) {
  return {
    format: "oculus-theme",
    formatVersion: 1,
    key,
    name: "Invented Reading Room",
    version,
    license: "MIT",
    colors: { ...COLORS, ...colors },
    fonts: { heading: "roboto", body: "open-sans", mono: "system-mono" },
    text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
    shape: { corner: 6, borderWidth: 1, shadow: "none", spacing: "regular" },
    header: { style: "bar", rule: "none" },
    footer: { rule: "none" },
    layouts: {
      item: "side",
      collection: "list",
      findingAid: "tree",
      search: "list",
      entity: "side",
      notFound: "standard",
      restricted: "standard",
      password: "standard",
    },
  };
}

it("draws each theme's preview picture (S-1000)", async () => {
  const listed = await call("GET", "/api/themes/starters", { as: "root" });
  const key = (listed.json.themes as { key: string }[] | undefined)?.[0]?.key ?? "reading-room";
  for (const theme of [key, "reading-room"]) {
    const drawn = await call("GET", `/api/themes/${theme}/preview.svg`, { as: "root" });
    expect(drawn.status, theme).toBe(200);
    expect(drawn.res.headers["content-type"]).toMatch(/^image\/svg\+xml/);
    expect(drawn.res.body).toMatch(/^<svg[\s>]/);
  }
  expect((await call("GET", "/api/themes/no-such/preview.svg", { as: "root" })).status).toBe(404);
  expect((await call("GET", `/api/themes/${key}/preview.svg`)).status).toBe(401);
});

describe("theme routes: the usual gates", () => {
  it("need a session, and CSRF for every change", async () => {
    for (const [method, url] of [
      ["GET", "/api/themes"],
      ["POST", "/api/themes"],
      ["PUT", "/api/themes/invented-x"],
      ["GET", `/api/sites/${w.a1}/theme`],
    ] as const) {
      expect([method, url, (await call(method, url)).status]).toEqual([method, url, 401]);
    }
    for (const [method, url] of [
      ["POST", "/api/themes"],
      ["PUT", "/api/themes/invented-x"],
    ] as const) {
      const r = await call(method, url, { as: "root", csrf: false, body: {} });
      expect([method, url, r.status]).toEqual([method, url, 403]);
    }
  });
});

describe("installing themes over HTTP", () => {
  it("installs for a system manager with a recent sign-in, then a new version with If-Match", async () => {
    const key = "invented-http-one";
    expect(
      (await call("POST", "/api/themes", { as: "manager", body: { theme: themeFile(key) } }))
        .status,
    ).toBe(403);
    expect(
      (await call("POST", "/api/themes", { as: "staleRoot", body: { theme: themeFile(key) } }))
        .json,
    ).toEqual({ error: "reauthentication_required" });
    const made = await call("POST", "/api/themes", { as: "root", body: { theme: themeFile(key) } });
    expect(made.status).toBe(201);
    expect(made.res.headers.etag).toBe('"v1"');
    expect(made.json.revision).toBe(1);
    expect(made.json.warnings).toEqual([]);
    // Again as new: a version conflict.
    expect(
      (await call("POST", "/api/themes", { as: "root", body: { theme: themeFile(key) } })).status,
    ).toBe(412);
    // A new version: If-Match is required, and the file's key must be the path's.
    expect(
      (await call("PUT", `/api/themes/${key}`, { as: "root", body: { theme: themeFile(key) } }))
        .status,
    ).toBe(428);
    const other = await call("PUT", `/api/themes/${key}`, {
      as: "root",
      headers: { "if-match": '"v1"' },
      body: { theme: themeFile("invented-other") },
    });
    expect([other.status, issueCodes(other)]).toEqual([422, ["key_mismatch"]]);
    const updated = await call("PUT", `/api/themes/${key}`, {
      as: "root",
      headers: { "if-match": '"v1"' },
      body: { theme: themeFile(key, "1.1.0") },
    });
    expect([updated.status, updated.res.headers.etag]).toEqual([200, '"v2"']);
    // Not installed: the unknown path's 404.
    const missing = await call("PUT", "/api/themes/invented-missing", {
      as: "root",
      headers: { "if-match": '"v1"' },
      body: { theme: themeFile("invented-missing") },
    });
    expect([missing.status, missing.json]).toEqual([404, { error: "not_found" }]);
    // The list: for system managers and site managers, not catalogers.
    const listed = await call("GET", "/api/themes", { as: "manager" });
    expect(listed.status).toBe(200);
    expect((listed.json.themes as { theme: { key: string } }[]).map((t) => t.theme.key)).toContain(
      key,
    );
    expect((await call("GET", "/api/themes", { as: "cataloger" })).status).toBe(403);
  });

  it("refuses a theme core refuses, with its issues", async () => {
    const bad = { ...themeFile("invented-http-bad"), css: "body{}" };
    const r = await call("POST", "/api/themes", { as: "root", body: { theme: bad } });
    expect([r.status, issueCodes(r)]).toEqual([422, ["unknown_key"]]);
    const extra = await call("POST", "/api/themes", {
      as: "root",
      body: { theme: themeFile("invented-http-extra"), install: true },
    });
    expect(extra.status).toBe(422);
  });
});

describe("a site's theme settings over HTTP", () => {
  it("are read with their version; the live theme is never saved here, only published (S-399)", async () => {
    const key = "invented-http-site";
    expect(
      (await call("POST", "/api/themes", { as: "root", body: { theme: themeFile(key) } })).status,
    ).toBe(201);
    const none = await call("GET", `/api/sites/${w.a1}/theme`, { as: "manager" });
    expect([none.status, none.json, none.res.headers.etag]).toEqual([
      200,
      { settings: null },
      undefined,
    ]);
    // Saving the live theme past the draft, its confirmation and its
    // accessibility check is no longer offered (S-399, D-400).
    const put = await call("PUT", `/api/sites/${w.a1}/theme`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { themeKey: key, adjustments: {} },
    });
    expect(put.status).toBe(405);
    expect((await call("GET", `/api/sites/${w.a1}/theme`, { as: "manager" })).json).toEqual({
      settings: null,
    });
    // Set by the service (as publishing does): read with its version.
    const as = { organizationId: w.a, actor: actorOf(w.manager) };
    const saved = await w.service.saveSiteTheme(
      as,
      w.a1,
      { themeKey: key, adjustments: { colors: { muted: "#686868" } } },
      { expectedVersion: 0 },
    );
    expect(saved.ok).toBe(true);
    const read = await call("GET", `/api/sites/${w.a1}/theme`, { as: "manager" });
    expect([read.status, read.res.headers.etag]).toEqual([200, '"v1"']);
    const settings = read.json.settings as {
      effective: { colors: Record<string, string> };
      warnings: { foreground: string }[];
    };
    expect(settings.effective.colors.muted).toBe("#686868");
    expect(settings.warnings.map((f) => f.foreground)).toContain("muted");
  });

  it("answer the unknown path's 404 for any site out of reach, byte for byte", async () => {
    const unknown = await call("GET", `/api/sites/${newSiteId()}/theme`, { as: "manager" });
    expect(unknown.status).toBe(404);
    for (const [who, site] of [
      ["manager", w.a2],
      ["manager", w.b1],
      ["cataloger", w.a1],
      ["stranger", w.a1],
    ] as const) {
      const r = await call("GET", `/api/sites/${site}/theme`, { as: who });
      expect([who, site, shape(r)]).toEqual([who, site, shape(unknown)]);
    }
  });
});

describe("review fixes (T-079b, Stage 2, W9)", () => {
  it("answers who and how recently before checking an update's file", async () => {
    const key = "invented-order";
    expect(
      (await call("POST", "/api/themes", { as: "root", body: { theme: themeFile(key) } })).status,
    ).toBe(201);
    const mismatched = { theme: themeFile("invented-other-order") };
    const headers = { "if-match": '"v1"' };
    const cataloger = await call("PUT", `/api/themes/${key}`, {
      as: "cataloger",
      headers,
      body: mismatched,
    });
    expect([cataloger.status, cataloger.json]).toEqual([403, { error: "not_permitted" }]);
    const manager = await call("PUT", `/api/themes/${key}`, {
      as: "manager",
      headers,
      body: mismatched,
    });
    expect([manager.status, manager.json]).toEqual([403, { error: "not_permitted" }]);
    const stale = await call("PUT", `/api/themes/${key}`, {
      as: "staleRoot",
      headers,
      body: mismatched,
    });
    expect(stale.json).toEqual({ error: "reauthentication_required" });
  });

  it("answers a stored theme core no longer accepts with its version, not as a fault (T-084a2b2)", async () => {
    const key = "invented-broken";
    expect(
      (await call("POST", "/api/themes", { as: "root", body: { theme: themeFile(key) } })).status,
    ).toBe(201);
    const site = w.a2;
    const chosen = await call("GET", `/api/sites/${site}/theme`, { as: "root" });
    const settings = chosen.json.settings as { version: number } | null;
    const saved = await w.service.saveSiteTheme(
      { organizationId: w.a, actor: actorOf(w.root) },
      site,
      { themeKey: key, adjustments: {} },
      { expectedVersion: settings?.version ?? 0 },
    );
    expect(saved.ok).toBe(true);
    // A theme row a later, stricter core refuses (written past the service).
    await w.db.execute(sql`
      UPDATE public.themes SET theme = theme - 'colors', revision = revision + 1 WHERE key = ${key}`);
    logged.length = 0;
    const read = await call("GET", `/api/sites/${site}/theme`, { as: "root" });
    // Answered with the stored version, so a manager can choose another theme (T-084a2b2).
    expect([read.status, read.json]).toEqual([
      200,
      {
        settings: {
          unreadableTheme: true,
          themeKey: key,
          version: (settings?.version ?? 0) + 1,
        },
      },
    ]);
    expect(logged).toEqual([]);
  });
});

describe("a site's design draft over HTTP (T-084b)", () => {
  it("saves the theme as a draft, publishes it live, and discards another", async () => {
    const key = "invented-http-draft";
    expect(
      (await call("POST", "/api/themes", { as: "root", body: { theme: themeFile(key) } })).status,
    ).toBe(201);
    const site = w.a1;
    const live = await call("GET", `/api/sites/${site}/theme`, { as: "manager" });
    const liveBefore = live.json;
    expect((await call("GET", `/api/sites/${site}/design`, { as: "manager" })).json).toEqual({
      draft: {
        theme: null,
        menus: null,
        pages: null,
        headerFooter: null,
        fieldDisplay: null,
        tag: "d",
      },
    });
    // A draft needs If-None-Match the first time.
    expect(
      (
        await call("PUT", `/api/sites/${site}/design/theme`, {
          as: "manager",
          body: { themeKey: key, adjustments: {} },
        })
      ).status,
    ).toBe(428);
    const saved = await call("PUT", `/api/sites/${site}/design/theme`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { themeKey: key, adjustments: { colors: { link: "#0b3d5c" } } },
    });
    expect([saved.status, saved.res.headers.etag]).toEqual([200, '"v1"']);
    // Live unchanged until published.
    expect((await call("GET", `/api/sites/${site}/theme`, { as: "manager" })).json).toEqual(
      liveBefore,
    );
    const draft = await call("GET", `/api/sites/${site}/design`, { as: "manager" });
    expect(
      (draft.json.draft as { theme: { settings: { themeKey: string } } }).theme.settings.themeKey,
    ).toBe(key);
    const published = await call("POST", `/api/sites/${site}/design/publish`, {
      as: "manager",
      body: {},
    });
    expect([published.status, published.json]).toEqual([200, { published: ["theme"] }]);
    const after = await call("GET", `/api/sites/${site}/theme`, { as: "manager" });
    expect((after.json.settings as { themeKey: string }).themeKey).toBe(key);
    const nothing = await call("POST", `/api/sites/${site}/design/publish`, {
      as: "manager",
      body: {},
    });
    expect([nothing.status, issueCodes(nothing)]).toEqual([422, ["nothing_to_publish"]]);
    // Another draft, thrown away.
    expect(
      (
        await call("PUT", `/api/sites/${site}/design/theme`, {
          as: "manager",
          headers: { "if-none-match": "*" },
          body: { themeKey: key, adjustments: {} },
        })
      ).status,
    ).toBe(200);
    // Only a change that is there is undone (S-2800); the others are left.
    const none = await call("DELETE", `/api/sites/${site}/design/draft?undo=menus`, {
      as: "manager",
    });
    expect([none.status, issueCodes(none)]).toEqual([422, ["nothing_to_undo"]]);
    const discarded = await call("DELETE", `/api/sites/${site}/design/draft?undo=theme`, {
      as: "manager",
    });
    expect([discarded.status, discarded.json]).toEqual([200, { discarded: ["theme"] }]);
    const left = await call("GET", `/api/sites/${site}/design`, { as: "manager" });
    expect((left.json.draft as { theme: unknown }).theme).toBeNull();
  });

  it("publishes and discards only the drafts the editor saw (S-413, D-423)", async () => {
    const key = "invented-http-draft";
    const site = w.a1;
    const saved = await call("PUT", `/api/sites/${site}/design/theme`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { themeKey: key, adjustments: {} },
    });
    expect(saved.status).toBe(200);
    const seen = await call("GET", `/api/sites/${site}/design`, { as: "manager" });
    const tag = String(seen.res.headers.etag);
    // The third theme draft of this site: a version is never used again (S-1459a).
    expect(tag).toBe('"d-theme.3"');
    expect((seen.json.draft as { tag: string }).tag).toBe("d-theme.3");
    // Without the tag: 428; malformed: 400.
    for (const [method, url] of [
      ["POST", `/api/sites/${site}/design/publish`],
      ["DELETE", `/api/sites/${site}/design/draft`],
    ] as const) {
      const body = method === "POST" ? { body: {} } : {};
      const bare = await app.inject({
        method,
        url,
        headers: {
          origin: SAME_ORIGIN.origin,
          cookie: `${OCULUS_COOKIES.session}=${tokens.manager ?? ""}`,
          [CSRF_HEADER]: csrfTokenFor(tokens.manager ?? "") ?? "",
          ...(method === "POST" ? { "content-type": "application/json" } : {}),
        },
        ...(method === "POST" ? { payload: "{}" } : {}),
      });
      expect(bare.statusCode).toBe(428);
      const bad = await call(method, url, {
        as: "manager",
        headers: { "if-match": '"v1"' },
        ...body,
      });
      expect(bad.status).toBe(400);
    }
    // Another editor changes the draft meanwhile: the first one's publish and
    // discard are refused, and nothing goes live or is thrown away.
    const changed = await call("PUT", `/api/sites/${site}/design/theme`, {
      as: "manager",
      headers: { "if-match": '"v3"' },
      body: { themeKey: key, adjustments: { colors: { link: "#0b3d5c" } } },
    });
    expect(changed.status).toBe(200);
    const stale = await call("POST", `/api/sites/${site}/design/publish`, {
      as: "manager",
      headers: { "if-match": tag },
      body: {},
    });
    expect([stale.status, stale.json.error, issueCodes(stale)]).toEqual([
      412,
      "version_conflict",
      ["version_conflict"],
    ]);
    const staleDiscard = await call("DELETE", `/api/sites/${site}/design/draft`, {
      as: "manager",
      headers: { "if-match": tag },
    });
    expect(staleDiscard.status).toBe(412);
    const still = await call("GET", `/api/sites/${site}/design`, { as: "manager" });
    expect(still.res.headers.etag).toBe('"d-theme.4"');
    // With the tag as it is now, the discard goes through.
    const discarded = await call("DELETE", `/api/sites/${site}/design/draft`, {
      as: "manager",
      headers: { "if-match": '"d-theme.4"' },
    });
    expect([discarded.status, discarded.json]).toEqual([200, { discarded: ["theme"] }]);
  });

  it("answers 404 for a site out of reach, and needs CSRF for every change", async () => {
    for (const [who, site] of [
      ["manager", w.a2],
      ["cataloger", w.a1],
      ["stranger", w.a1],
    ] as const) {
      expect((await call("GET", `/api/sites/${site}/design`, { as: who })).status).toBe(404);
      expect(
        (await call("POST", `/api/sites/${site}/design/publish`, { as: who, body: {} })).status,
      ).toBe(404);
      expect((await call("DELETE", `/api/sites/${site}/design/draft`, { as: who })).status).toBe(
        404,
      );
    }
    const noCsrf = await call("POST", `/api/sites/${w.a1}/design/publish`, {
      as: "manager",
      body: {},
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
    const stray = await call("POST", `/api/sites/${w.a1}/design/publish`, {
      as: "manager",
      body: { now: true },
    });
    expect(stray.status).toBeGreaterThanOrEqual(400);
  });
});

describe("a site's menus over HTTP (T-084c)", () => {
  it("saves menus as a draft, publishes them live, and refuses a bad link", async () => {
    const site = w.a1;
    const before = await call("GET", `/api/sites/${site}/menus`, { as: "manager" });
    expect([before.status, before.json]).toEqual([
      200,
      { menus: { main: [], footer: [] }, version: 0 },
    ]);
    const menus = {
      main: [{ label: "Home", link: { type: "home" } }],
      // A secondary menu too (T-206c).
      more: [
        { id: "mresearch1", name: "Research", items: [{ label: "Home", link: { type: "home" } }] },
      ],
      footer: [
        { label: "Visit", link: { type: "url", url: "https://museum.invented-county.org/visit" } },
      ],
    };
    expect(
      (await call("PUT", `/api/sites/${site}/design/menus`, { as: "manager", body: menus })).status,
    ).toBe(428);
    const bad = await call("PUT", `/api/sites/${site}/design/menus`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { main: [{ label: "x", link: { type: "url", url: "javascript:alert(1)" } }] },
    });
    expect([bad.status, issueCodes(bad)]).toEqual([422, ["invalid_url"]]);
    const stray = await call("PUT", `/api/sites/${site}/design/menus`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { ...menus, sidebar: [] },
    });
    expect(stray.status).toBeGreaterThanOrEqual(400);
    const saved = await call("PUT", `/api/sites/${site}/design/menus`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: menus,
    });
    expect([saved.status, saved.res.headers.etag]).toEqual([200, '"v1"']);
    expect((await call("GET", `/api/sites/${site}/menus`, { as: "manager" })).json).toEqual(
      before.json,
    );
    const published = await call("POST", `/api/sites/${site}/design/publish`, {
      as: "manager",
      body: {},
    });
    expect([published.status, published.json]).toEqual([200, { published: ["menus"] }]);
    expect((await call("GET", `/api/sites/${site}/menus`, { as: "manager" })).json).toEqual({
      menus,
      version: 1,
    });
    // Made from what was live before that (S-1459a).
    const from = (version: string) =>
      call("PUT", `/api/sites/${site}/design/menus`, {
        as: "manager",
        headers: { "if-none-match": "*", "x-oculus-live-version": version },
        body: menus,
      });
    expect((await from("0")).status).toBe(412);
    expect((await from("one")).status).toBe(400);
    expect((await from("1")).res.headers.etag).toBe('"v2"');
    await call("DELETE", `/api/sites/${site}/design/draft`, { as: "manager" });
  });

  it("answers 404 for a site out of reach, and needs CSRF to save", async () => {
    for (const [who, site] of [
      ["manager", w.a2],
      ["cataloger", w.a1],
      ["stranger", w.a1],
    ] as const) {
      expect((await call("GET", `/api/sites/${site}/menus`, { as: who })).status).toBe(404);
      expect(
        (
          await call("PUT", `/api/sites/${site}/design/menus`, {
            as: who,
            headers: { "if-none-match": "*" },
            body: { main: [] },
          })
        ).status,
      ).toBe(404);
    }
    const noCsrf = await call("PUT", `/api/sites/${w.a1}/design/menus`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { main: [] },
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
  });
});

describe("a site's own pages over HTTP (T-084d2)", () => {
  const listed = (r: { json: unknown }) =>
    (r.json as { parts: { id: string; name: string }[]; total: number }).parts;

  it("saves pages one by one in the draft, publishes them live, and refuses a reserved address", async () => {
    const site = w.a1;
    const at = `/api/sites/${site}/design/pages`;
    const before = await call("GET", `/api/sites/${site}/pages`, { as: "manager" });
    expect([before.status, before.json]).toEqual([200, { parts: [], total: 0, offset: 0 }]);
    const page = {
      id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b",
      title: "About us",
      address: "/about",
      blocks: [{ type: "text", paragraphs: ["An invented archive."] }],
    };
    const versions = { [page.id]: 0 };
    const reserved = await call("PUT", at, {
      as: "manager",
      body: { pages: [{ ...page, address: "/records/1" }], versions },
    });
    expect([reserved.status, issueCodes(reserved)]).toEqual([422, ["reserved_address"]]);
    for (const body of [{ pages: [page], versions, html: "<b>" }, { pages: [page] }]) {
      const stray = await call("PUT", at, { as: "manager", body });
      expect(stray.status).toBeGreaterThanOrEqual(400);
    }
    const saved = await call("PUT", at, { as: "manager", body: { pages: [page], versions } });
    expect([saved.status, saved.json]).toMatchObject([
      200,
      { saved: { versions: { [page.id]: 1 }, draft: { version: 1, basedOn: 0 } } },
    ]);
    // Read since by nobody else: another's save of it is a conflict, not an overwrite.
    const again = await call("PUT", at, { as: "manager", body: { pages: [page], versions } });
    expect([again.status, (again.json as { error: string }).error]).toEqual([
      412,
      "version_conflict",
    ]);
    const design = await call("GET", `/api/sites/${site}/design`, { as: "manager" });
    expect((design.json as { draft: { pages: unknown } }).draft.pages).toMatchObject({
      version: 1,
      waiting: 0,
      changed: 1,
      nothing: false,
    });
    const published = await call("POST", `/api/sites/${site}/design/publish`, {
      as: "manager",
      body: {},
    });
    expect([published.status, published.json]).toEqual([200, { published: ["pages"] }]);
    const one = await call("GET", `/api/sites/${site}/pages/${page.id}`, { as: "manager" });
    expect([one.status, one.res.headers.etag]).toEqual([200, '"v1"']);
    expect(one.json).toMatchObject({
      page: { id: page.id, kind: "page", live: true, drafted: false, document: page },
    });
    for (const id of ["1a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b", "x"]) {
      const none = await call("GET", `/api/sites/${site}/pages/${id}`, { as: "manager" });
      expect([none.status, none.json]).toEqual([404, { error: "not_found" }]);
    }
    const summary = await call("GET", `/api/sites/${site}/page-summary?features=1`, {
      as: "manager",
    });
    expect(summary.json).toEqual({
      summary: {
        version: 1,
        pages: 1,
        older: 1,
        globals: 0,
        exhibits: 0,
        places: { site: 0, drafts: 0, past: 0, trash: 0 },
        hidden: [],
        standard: [
          { id: page.id, name: "About us", address: "/about", live: true, waiting: false },
        ],
        features: { popups: false, maps: false, forms: false },
      },
    });
  });

  it("lists a screenful at a time, by words, state, exhibit and order (T-208c)", async () => {
    const site = w.a2;
    const at = `/api/sites/${site}`;
    const id = (n: number) => `${String(n).padStart(8, "0")}-2c4d-4c7d-8e9f-0a1b2c3d4e5f`;
    const pages = Array.from({ length: 23 }, (_, n) => ({
      id: id(n + 1),
      title: `Depot ${String(n + 1).padStart(2, "0")}`,
      address: `/depot-${String(23 - n)}`,
      blocks: [],
      ...(n === 5 ? { draft: true } : {}),
    }));
    const exhibit = { id: id(90), title: "Rails", coverPageId: id(9), pageIds: [id(4), id(2)] };
    const block = {
      id: id(91),
      name: "Hours",
      blocks: [{ type: "text", paragraphs: ["Tuesday"] }],
    };
    const placed = { ...pages[0], blocks: [{ type: "global", globalId: block.id }] };
    const all = [placed, ...pages.slice(1)];
    const saved = await call("PUT", `${at}/design/pages`, {
      as: "root",
      body: {
        pages: all,
        exhibits: [exhibit],
        globals: [block],
        hide: ["news"],
        versions: Object.fromEntries(
          [...all, exhibit, block].map((p) => [(p as { readonly id: string }).id, 0]),
        ),
      },
    });
    expect(saved.status).toBe(200);
    const names = async (query: string) => {
      const r = await call("GET", `${at}/pages?${query}`, { as: "root" });
      expect([query, r.status]).toEqual([query, 200]);
      return [
        (r.json as { total: number }).total,
        ...listed(r).map((p) => p.name.replace("Depot ", "")),
      ];
    };
    expect(await names("kind=page&limit=3")).toEqual([23, "01", "02", "03"]);
    expect(await names("kind=page&limit=3&offset=21")).toEqual([23, "22", "23"]);
    expect(await names("kind=page&limit=2&sort=address")).toEqual([23, "23", "14"]);
    expect(await names("kind=page&find=DEPOT%201&limit=1")).toEqual([10, "10"]);
    expect(await names("kind=page&find=%2Fdepot-7")).toEqual([1, "17"]);
    // Typed as they are, not as patterns.
    expect(await names("find=%25")).toEqual([0]);
    expect(await names("kind=page&state=draft")).toEqual([1, "06"]);
    expect(await names("kind=page&state=live")).toEqual([0]);
    expect(await names("state=changed&limit=1")).toEqual([25, "01"]);
    expect(await names(`exhibit=${exhibit.id}`)).toEqual([3, "09", "04", "02"]);
    expect((await names("kind=page&exhibit=none"))[0]).toBe(20);
    // Every word, in any order and without its accent; and what is typed is no pattern.
    for (const [words, total] of [
      ["", 23],
      ["17%20D%C3%A9pot-7", 1],
      ["%25", 0],
      ["nowhere", 0],
    ] as const) {
      expect((await names(`kind=page&words=${words}`))[0]).toBe(total);
    }
    expect(await names("kind=page&added=1&limit=1")).toEqual([23, "01"]);
    expect(await names(`ids=${id(3)},${id(99)}`)).toEqual([1, "03"]);
    expect(await names("addresses=/depot-1,/nowhere")).toEqual([1, "23"]);
    const [shown] = listed(await call("GET", `${at}/pages?kind=exhibit`, { as: "root" }));
    expect(shown).toMatchObject({ name: "Rails", pages: 3, drafted: true, live: false });
    const [global] = listed(await call("GET", `${at}/pages?kind=global`, { as: "root" }));
    expect(global).toMatchObject({ placedOn: { count: 1, names: ["Depot 01"] } });
    // Never what they hold, whoever asks.
    const every = await call("GET", `${at}/pages?limit=100`, { as: "root" });
    expect(JSON.stringify(every.json)).not.toMatch(/blocks|Tuesday/);
    for (const bad of [
      "limit=101",
      "limit=0",
      "offset=-1",
      "kind=menu",
      "state=x",
      "sort=x",
      "exhibit=x",
      "ids=x",
      "more=1",
      `ids=${Array.from({ length: 101 }, () => id(1)).join(",")}`,
    ]) {
      expect([bad, (await call("GET", `${at}/pages?${bad}`, { as: "root" })).status]).toEqual([
        bad,
        422,
      ]);
    }
    const refused = await call("PUT", `${at}/design/pages`, {
      as: "root",
      body: { hide: ["browse"], versions: {} },
    });
    expect([refused.status, issueCodes(refused)]).toEqual([422, ["always_shown"]]);
    // Taken away again, so the tests after start as they did: the site's own, then the exhibit's.
    const gone = await call("DELETE", `${at}/design/draft`, { as: "root" });
    expect(gone.status).toBe(200);
    expect((await names("kind=exhibit"))[0]).toBe(1);
    const one = `${at}/exhibits/${exhibit.id}`;
    const { tag } = (await call("GET", one, { as: "root" })).json.exhibit as { tag: string };
    expect((await call("DELETE", `${one}/draft`, { as: "root", headers: {} })).status).toBe(428);
    const thrown = await call("DELETE", `${one}/draft`, {
      as: "root",
      headers: { "if-match": `"${tag}"` },
    });
    expect([thrown.status, thrown.json]).toEqual([200, { exhibit: null }]);
    // It waits in the Trash, in no list, until it is erased for good (S-2940).
    expect(await names("")).toEqual([0]);
    const waiting = await call("GET", one, { as: "root" });
    expect(waiting.json).toMatchObject({ exhibit: { away: { place: "trash" } } });
    // Several at once (S-3180): a site manager's only, and those named only.
    const several = `${at}/exhibit-trash/erase`;
    const none = { exhibitIds: [exhibit.coverPageId] };
    expect((await call("POST", several, { as: "cataloger", body: none })).status).toBe(404);
    expect((await call("POST", several, { as: "root", body: { all: true } })).status).toBe(422);
    const nothing = await call("POST", several, { as: "root", body: none });
    expect([nothing.status, nothing.json]).toEqual([200, { erased: [], kept: [] }]);
    expect((await call("DELETE", one, { as: "root", headers: {} })).status).toBe(428);
    const { tag: now } = waiting.json.exhibit as { tag: string };
    const erased = await call("DELETE", one, {
      as: "root",
      headers: { "if-match": `"${now}"` },
    });
    expect([erased.status, erased.json]).toEqual([200, { exhibit: null }]);
    expect((await call("GET", one, { as: "root" })).status).toBe(404);
  });

  it("answers 404 for a site out of reach", async () => {
    for (const [who, site] of [
      ["manager", w.a2],
      ["cataloger", w.a1],
      ["stranger", w.a1],
    ] as const) {
      expect((await call("GET", `/api/sites/${site}/pages`, { as: who })).status).toBe(404);
      expect(
        (
          await call("PUT", `/api/sites/${site}/design/pages`, {
            as: who,
            body: { hide: ["news"], versions: {} },
          })
        ).status,
      ).toBe(404);
      for (const path of ["page-summary", "pages/6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b"]) {
        expect((await call("GET", `/api/sites/${site}/${path}`, { as: who })).status).toBe(404);
      }
    }
  });
});

describe("the editor pass without public sites (T-087a)", () => {
  it("answers 409 no_public_host to the site's manager and its record editors, 404 to anyone else", async () => {
    for (const as of ["manager", "cataloger"]) {
      const mine = await call("POST", `/api/sites/${w.a1}/editor-pass`, { as, body: {} });
      expect([as, mine.status]).toEqual([as, 409]);
      expect(mine.json).toEqual({ error: "no_public_host" });
    }
    for (const [who, site] of [
      ["manager", w.a2],
      ["cataloger", w.a2],
      ["stranger", w.a1],
    ] as const) {
      expect(
        (await call("POST", `/api/sites/${site}/editor-pass`, { as: who, body: {} })).status,
      ).toBe(404);
    }
    expect((await call("POST", `/api/sites/${w.a1}/editor-pass`, { body: {} })).status).toBe(401);
  });
});

describe("a site's header and footer over HTTP (T-084f1)", () => {
  it("saves them as a draft, publishes them live, and answers 404 out of reach", async () => {
    const site = w.a1;
    const before = await call("GET", `/api/sites/${site}/header-footer`, { as: "manager" });
    expect([before.status, before.json]).toEqual([
      200,
      { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
    ]);
    const document = {
      header: { blocks: [{ type: "text", paragraphs: ["Since 1909"] }] },
      footer: { blocks: [{ type: "heading", level: 3, text: "Visit us" }] },
    };
    const image = await call("PUT", `/api/sites/${site}/design/header-footer`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { header: { blocks: [{ type: "image", recordId: site, description: "x" }] } },
    });
    expect([image.status, issueCodes(image)]).toEqual([422, ["not_here"]]);
    const saved = await call("PUT", `/api/sites/${site}/design/header-footer`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: document,
    });
    expect([saved.status, saved.res.headers.etag]).toEqual([200, '"v1"']);
    const published = await call("POST", `/api/sites/${site}/design/publish`, {
      as: "manager",
      body: {},
    });
    expect([published.status, published.json]).toEqual([200, { published: ["header_footer"] }]);
    expect((await call("GET", `/api/sites/${site}/header-footer`, { as: "manager" })).json).toEqual(
      { headerFooter: document, version: 1 },
    );
    for (const [who, other] of [
      ["manager", w.a2],
      ["cataloger", w.a1],
      ["stranger", w.a1],
    ] as const) {
      expect((await call("GET", `/api/sites/${other}/header-footer`, { as: who })).status).toBe(
        404,
      );
    }
  });
});

describe("the versions of a header and its menus over HTTP (T-209b, D-1093)", () => {
  it("lists them, and brings one back into the draft the person saw", async () => {
    const site = w.a1;
    const versions = `/api/sites/${site}/header-versions`;
    const read = async (query = "") => await call("GET", `${versions}${query}`, { as: "manager" });
    // The menus published first, then the header above.
    const listed = await read();
    expect([listed.status, listed.json]).toMatchObject([
      200,
      {
        versions: [
          { version: 2, live: true },
          { version: 1, live: false },
        ],
        total: 2,
      },
    ]);
    expect((await read("?before=2")).json).toMatchObject({ versions: [{ version: 1 }] });
    expect((await read("?before=x")).status).toBe(422);
    expect((await read("?exhibit=x")).status).toBe(404);

    const at = `${versions}/2/restore`;
    const tag = (await call("GET", `/api/sites/${site}/design`, { as: "manager" })).res.headers
      .etag;
    const headers = { "if-match": tag ?? "" };
    expect((await call("POST", at, { as: "manager", body: {} })).status).toBe(428);
    expect((await call("POST", at, { as: "manager", body: {}, headers, csrf: false })).status).toBe(
      403,
    );
    expect((await call("POST", at, { as: "manager", body: { more: 1 }, headers })).status).toBe(
      422,
    );
    const none = await call("POST", `${versions}/9/restore`, { as: "manager", body: {}, headers });
    expect(none.status).toBe(404);
    const back = await call("POST", at, { as: "manager", body: {}, headers });
    expect([back.status, back.json]).toEqual([200, { leftOut: 0 }]);
    // The draft is another one now, so the same tag is refused.
    expect((await call("POST", at, { as: "manager", body: {}, headers })).status).toBe(412);
    const draft = (await call("GET", `/api/sites/${site}/design`, { as: "manager" })).json;
    expect(draft).toMatchObject({
      draft: { headerFooter: { headerFooter: { header: { blocks: [{ type: "text" }] } } } },
    });
    expect(
      (await call("DELETE", `/api/sites/${site}/design/draft`, { as: "manager" })).status,
    ).toBe(200);

    expect((await call("GET", versions)).status).toBe(401);
    for (const [who, other] of [
      ["manager", w.a2],
      ["cataloger", w.a1],
      ["stranger", w.a1],
    ] as const) {
      const theirs = `/api/sites/${other}/header-versions`;
      expect((await call("GET", theirs, { as: who })).status).toBe(404);
      expect(
        (await call("POST", `${theirs}/1/restore`, { as: who, body: {}, headers })).status,
      ).toBe(404);
    }
  });
});

describe("a site's dated notice over HTTP (T-088b, D-168)", () => {
  it("is saved with the header and footer, checked by core, and read back as stored", async () => {
    const site = w.a2;
    const badTime = await call("PUT", `/api/sites/${site}/design/header-footer`, {
      as: "root",
      headers: { "if-none-match": "*" },
      body: {
        notice: { text: "Closed", startsAt: "24 December", endsAt: "2026-12-25T00:00Z" },
      },
    });
    expect([badTime.status, issueCodes(badTime)]).toEqual([422, ["invalid_notice_time"]]);
    const notice = {
      text: "Closed on 24 December",
      startsAt: "2026-12-24T06:00:00.000Z",
      endsAt: "2026-12-25T06:00:00.000Z",
    };
    const saved = await call("PUT", `/api/sites/${site}/design/header-footer`, {
      as: "root",
      headers: { "if-none-match": "*" },
      body: { header: { blocks: [] }, footer: { blocks: [] }, notice },
    });
    expect(saved.status).toBe(200);
    const published = await call("POST", `/api/sites/${site}/design/publish`, {
      as: "root",
      body: {},
    });
    expect(published.status).toBe(200);
    const read = await call("GET", `/api/sites/${site}/header-footer`, { as: "root" });
    expect(read.json).toMatchObject({ headerFooter: { notice } });
  });

  it("takes the item page's tab names and the arranged pages with them (S-213, T-205f)", async () => {
    const site = w.a2;
    const draft = (await call("GET", `/api/sites/${site}/design`, { as: "root" })).json.draft as {
      headerFooter: { version: number } | null;
    };
    const version = draft.headerFooter?.version;
    const save = (body: object) =>
      call("PUT", `/api/sites/${site}/design/header-footer`, {
        as: "root",
        body,
        headers:
          version === undefined
            ? { "if-none-match": "*" }
            : { "if-match": `"v${String(version)}"` },
      });
    const refused = await save({ pageParts: { item: [{ part: "title" }] } });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.json)).toContain("locked_element");
    const item = PAGE_PARTS.item.map((p) => ({ part: p.key })).reverse();
    const itemTabs = { about: "More on this {type}" };
    const saved = await save({ itemTabs, pageParts: { item } });
    expect(saved.status).toBe(200);
    expect(saved.json).toMatchObject({
      headerFooter: { headerFooter: { itemTabs, pageParts: { item } } },
    });
  });
});

describe("a site's field toggles over HTTP (T-082c)", () => {
  it("lists each template's public fields, saves hidden ones as a draft and publishes them", async () => {
    const site = w.a1;
    const before = await call("GET", `/api/sites/${site}/field-display`, { as: "manager" });
    expect(before.status).toBe(200);
    expect(before.json.display).toEqual({ hidden: {} });
    expect(before.json.version).toBe(0);
    const object = (before.json.templates as { key: string; fields: unknown[] }[]).find(
      (t) => t.key === "t-object",
    );
    // Public fields only: the staff field is never listed; rights can't be hidden.
    expect(object?.fields).toEqual([
      { key: "rights", label: "rights", hideable: false },
      { key: "note", label: "note", hideable: true },
    ]);
    expect(JSON.stringify(before.json)).not.toContain("secret");

    for (const [hidden, code] of [
      [{ "t-object": ["secret"] }, "staff_field"],
      [{ "t-object": ["rights"] }, "rights_always_shown"],
      [{ "t-object": ["nothing"] }, "unknown_field"],
      [{ "t-nothing": ["note"] }, "unknown_template"],
    ] as const) {
      const r = await call("PUT", `/api/sites/${site}/design/field-display`, {
        as: "manager",
        headers: { "if-none-match": "*" },
        body: { hidden },
      });
      expect([r.status, issueCodes(r)]).toEqual([422, [code]]);
    }
    const extra = await call("PUT", `/api/sites/${site}/design/field-display`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { hidden: {}, shown: { "t-object": ["secret"] } },
    });
    expect(extra.status).toBe(422);

    const saved = await call("PUT", `/api/sites/${site}/design/field-display`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { hidden: { "t-object": ["note"] } },
    });
    expect([saved.status, saved.res.headers.etag]).toEqual([200, '"v1"']);
    expect((saved.json.fieldDisplay as { display: unknown }).display).toEqual({
      hidden: { "t-object": ["note"] },
    });
    // A stale draft version is refused; the draft is listed with the design's.
    const stale = await call("PUT", `/api/sites/${site}/design/field-display`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { hidden: {} },
    });
    expect(stale.status).toBeGreaterThanOrEqual(400);
    const draft = await call("GET", `/api/sites/${site}/design`, { as: "manager" });
    expect((draft.json.draft as { fieldDisplay: { version: number } }).fieldDisplay.version).toBe(
      1,
    );
    // Live only once published.
    expect(
      (await call("GET", `/api/sites/${site}/field-display`, { as: "manager" })).json.display,
    ).toEqual({ hidden: {} });
    const published = await call("POST", `/api/sites/${site}/design/publish`, {
      as: "manager",
      body: {},
    });
    expect([published.status, published.json]).toEqual([200, { published: ["page_templates"] }]);
    const after = await call("GET", `/api/sites/${site}/field-display`, { as: "manager" });
    expect([after.json.display, after.json.version]).toEqual([
      { hidden: { "t-object": ["note"] } },
      1,
    ]);
  });

  it("answers 404 out of reach, and needs a session and CSRF", async () => {
    for (const [who, other] of [
      ["manager", w.a2],
      ["cataloger", w.a1],
      ["stranger", w.a1],
    ] as const) {
      expect((await call("GET", `/api/sites/${other}/field-display`, { as: who })).status).toBe(
        404,
      );
      expect(
        (
          await call("PUT", `/api/sites/${other}/design/field-display`, {
            as: who,
            headers: { "if-none-match": "*" },
            body: { hidden: {} },
          })
        ).status,
      ).toBe(404);
    }
    expect((await call("GET", `/api/sites/${w.a1}/field-display`)).status).toBe(401);
    const noCsrf = await call("PUT", `/api/sites/${w.a1}/design/field-display`, {
      as: "manager",
      csrf: false,
      headers: { "if-none-match": "*" },
      body: { hidden: {} },
    });
    expect(noCsrf.status).toBe(403);
  });
});

describe("a site's search and sharing settings over HTTP (T-088c1)", () => {
  it("reads the defaults, saves with If-None-Match then If-Match, and refuses what core refuses", async () => {
    const site = w.a1;
    const before = await call("GET", `/api/sites/${site}/search`, { as: "manager" });
    expect([before.status, before.json, before.res.headers.etag]).toEqual([
      200,
      { settings: { indexing: "allow", description: "" }, version: 0 },
      '"v0"',
    ]);
    const settings = { indexing: "ask_not", description: "An invented <harbour> archive." };
    const bad = await call("PUT", `/api/sites/${site}/search`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { ...settings, description: "One\nTwo" },
    });
    expect([bad.status, issueCodes(bad)]).toEqual([422, ["not_one_line"]]);
    const extra = await call("PUT", `/api/sites/${site}/search`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { ...settings, image: "x" },
    });
    expect(extra.status).toBe(422);
    const saved = await call("PUT", `/api/sites/${site}/search`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: settings,
    });
    expect([saved.status, saved.res.headers.etag, saved.json]).toEqual([
      200,
      '"v1"',
      { settings, version: 1 },
    ]);
    const again = await call("PUT", `/api/sites/${site}/search`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: settings,
    });
    expect(again.status).toBeGreaterThanOrEqual(400);
    // Every setting the screen has can be sent: the websites that may show the site too (S-2860).
    const embeds = { indexing: "allow", description: "", embedOrigins: ["https://example.org"] };
    const shown = await call("PUT", `/api/sites/${w.a2}/search`, {
      as: "root",
      headers: { "if-none-match": "*" },
      body: embeds,
    });
    expect([shown.status, shown.json.settings]).toEqual([200, embeds]);
    const next = await call("PUT", `/api/sites/${site}/search`, {
      as: "manager",
      headers: { "if-match": '"v1"' },
      body: { indexing: "allow", description: "" },
    });
    expect([next.status, next.json.version]).toEqual([200, 2]);
    expect((await call("GET", `/api/sites/${site}/search`, { as: "manager" })).json).toEqual({
      settings: { indexing: "allow", description: "" },
      version: 2,
    });
  });

  it("answers 404 out of reach, and needs a session and CSRF", async () => {
    for (const [who, other] of [
      ["manager", w.a2],
      ["cataloger", w.a1],
      ["stranger", w.a1],
    ] as const) {
      expect((await call("GET", `/api/sites/${other}/search`, { as: who })).status).toBe(404);
      expect(
        (
          await call("PUT", `/api/sites/${other}/search`, {
            as: who,
            headers: { "if-none-match": "*" },
            body: { indexing: "allow", description: "" },
          })
        ).status,
      ).toBe(404);
    }
    expect((await call("GET", `/api/sites/${w.a1}/search`)).status).toBe(401);
    const noCsrf = await call("PUT", `/api/sites/${w.a1}/search`, {
      as: "manager",
      csrf: false,
      headers: { "if-none-match": "*" },
      body: { indexing: "allow", description: "" },
    });
    expect(noCsrf.status).toBe(403);
  });
});

describe("the starter themes over HTTP (T-081c)", () => {
  it("lists the ones not installed, and installs one for a system manager only", async () => {
    const listed = await call("GET", "/api/themes/starters", { as: "manager" });
    expect(listed.status).toBe(200);
    const keys = (listed.json.starters as { key: string }[]).map((t) => t.key);
    expect(keys).toContain("reading-room");
    expect(keys).toContain("plain-access");
    const byManager = await call("POST", "/api/themes/starters/plain-access", {
      as: "manager",
      body: {},
    });
    expect(byManager.status).toBeGreaterThanOrEqual(400);
    expect(
      (await call("POST", "/api/themes/starters/no-such-theme", { as: "root", body: {} })).status,
    ).toBe(404);
    const installed = await call("POST", "/api/themes/starters/plain-access", {
      as: "root",
      body: {},
    });
    expect([installed.status, (installed.json.theme as { key: string }).key]).toEqual([
      201,
      "plain-access",
    ]);
    const after = await call("GET", "/api/themes/starters", { as: "manager" });
    expect((after.json.starters as { key: string }[]).map((t) => t.key)).not.toContain(
      "plain-access",
    );
    // Installing it again is a conflict, not a second copy.
    const again = await call("POST", "/api/themes/starters/plain-access", { as: "root", body: {} });
    expect(again.status).toBeGreaterThanOrEqual(400);
    expect((await call("GET", "/api/themes/starters", { as: "cataloger" })).status).toBe(403);
  });
});

describe("the accessibility check at publish over HTTP (T-083, D-162)", () => {
  const draftMenus = (main: unknown[]) =>
    call("PUT", `/api/sites/${w.a1}/design/menus`, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { main, footer: [] },
    });
  const publish = (body: unknown) =>
    call("POST", `/api/sites/${w.a1}/design/publish`, { as: "manager", body });

  it("answers 422 for a serious finding, and confirming doesn't get past it", async () => {
    expect((await draftMenus([{ label: "»", link: { type: "home" } }])).status).toBe(200);
    const refused = await publish({});
    expect([refused.status, issueCodes(refused)]).toEqual([422, ["link_no_name"]]);
    const confirm = [{ code: "link_no_name", key: "menus/main/0" }];
    expect((await publish({ confirm })).status).toBe(422);
    expect(
      (await call("DELETE", `/api/sites/${w.a1}/design/draft`, { as: "manager" })).status,
    ).toBe(200);
  });

  it("answers 409 with the warnings, then publishes when exactly those are confirmed", async () => {
    expect((await draftMenus([{ label: "Click here", link: { type: "home" } }])).status).toBe(200);
    const held = await publish({});
    expect(held.status).toBe(409);
    const body = held.json as {
      error: string;
      issues: { code: string; path: [string, string, string] }[];
    };
    expect(body.error).toBe("confirmation_required");
    expect(body.issues).toContainEqual(
      expect.objectContaining({
        code: "needs_confirmation",
        path: ["confirm", "link_text_vague", "menus/main/0"],
      }),
    );
    const confirm = body.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
    // Leaving the vague link's warning out: still held.
    expect((await publish({ confirm: confirm.slice(1) })).status).toBe(409);
    expect((await publish({ confirm: "all" })).status).toBe(422);
    expect((await publish({ confirm, other: 1 })).status).toBeGreaterThanOrEqual(400);
    const published = await publish({ confirm });
    expect([published.status, published.json]).toEqual([200, { published: ["menus"] }]);
  });
});
