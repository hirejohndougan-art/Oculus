// "Install all" and the designed themes' list over HTTP (T-110c, D-217),
// against a fresh migrated database of its own (installing every theme
// would change what the other theme tests see): the list gives every
// designed theme not installed with its notes; installing all is refused
// without the role or a recent sign-in, before anything is installed, and
// otherwise installs each through installTheme, once, skipping any already
// installed. Every person and site is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, STARTER_THEMES, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { sql } from "@oculus/db";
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

async function call(method: string, url: string, c: Call = {}) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin, ...c.headers };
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

async function installedKeys(): Promise<string[]> {
  const rows = await w.db.rows<{ key: string }>(sql`SELECT key FROM public.themes ORDER BY key`);
  return rows.map((r) => r.key);
}

interface Listed {
  key: string;
  name: string;
  notes: string;
  colors: Record<string, string>;
}

describe("the designed themes on the Themes tab (T-110c)", () => {
  it("lists every one not installed, each with its colours and notes", async () => {
    const listed = await call("GET", "/api/themes/starters", { as: "manager" });
    expect(listed.status).toBe(200);
    const starters = listed.json.starters as Listed[];
    const installed = await installedKeys();
    expect(starters.map((t) => t.key)).toEqual(
      STARTER_THEMES.map((t) => t.key).filter((k) => !installed.includes(k)),
    );
    expect(starters.length).toBeGreaterThanOrEqual(19);
    for (const t of starters) {
      expect(t.notes.length).toBeGreaterThan(0);
      expect(t.colors.page).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(starters.find((t) => t.key === "timeline")?.notes).toContain("Decade bar");
  });

  it("refuses Install all to a site manager, a cataloger, a stale sign-in, no session and no CSRF, installing nothing", async () => {
    const before = await installedKeys();
    for (const as of ["manager", "cataloger"]) {
      expect((await call("POST", "/api/themes/starters", { as, body: {} })).status).toBe(403);
      // The role before the body: a stray key tells them nothing either.
      expect((await call("POST", "/api/themes/starters", { as, body: { x: 1 } })).status).toBe(403);
    }
    const stale = await call("POST", "/api/themes/starters", { as: "staleRoot", body: {} });
    expect([stale.status, stale.json]).toEqual([403, { error: "reauthentication_required" }]);
    expect((await call("POST", "/api/themes/starters", { body: {} })).status).toBe(401);
    expect(
      (await call("POST", "/api/themes/starters", { as: "root", body: {}, csrf: false })).status,
    ).toBe(403);
    expect(
      (await call("POST", "/api/themes/starters", { as: "root", body: { extra: 1 } })).status,
    ).toBeGreaterThanOrEqual(400);
    expect(await installedKeys()).toEqual(before);
  });

  it("installs every designed theme not installed yet, skipping one already installed, and is a no-op after", async () => {
    const one = await call("POST", "/api/themes/starters/plain-access", { as: "root", body: {} });
    expect(one.status).toBe(201);
    const all = await call("POST", "/api/themes/starters", { as: "root", body: {} });
    expect(all.status).toBe(200);
    const installed = all.json.installed as string[];
    expect(installed).not.toContain("plain-access");
    expect(new Set(await installedKeys())).toEqual(new Set(STARTER_THEMES.map((t) => t.key)));
    // Each one installed once, as revision 1, through installTheme: by the
    // system manager who clicked, and in the change log as theirs.
    const by = await w.db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.themes WHERE installed_by = ${w.root}::uuid`,
    );
    expect(by[0]?.n).toBe(STARTER_THEMES.length);
    const logged = await w.db.rows<{ key: string }>(sql`
      SELECT subject_key AS key FROM public.definition_events
      WHERE subject = 'theme' AND actor = ${"user:" + w.root}`);
    expect(new Set(logged.map((r) => r.key))).toEqual(new Set(STARTER_THEMES.map((t) => t.key)));
    const revisions = await w.db.rows<{ key: string; revision: number }>(
      sql`SELECT key, revision FROM public.themes WHERE revision <> 1`,
    );
    expect(revisions).toEqual([]);
    const listed = await call("GET", "/api/themes/starters", { as: "root" });
    expect(listed.json.starters).toEqual([]);
    const again = await call("POST", "/api/themes/starters", { as: "root", body: {} });
    expect([again.status, again.json]).toEqual([200, { installed: [] }]);
  });
});
