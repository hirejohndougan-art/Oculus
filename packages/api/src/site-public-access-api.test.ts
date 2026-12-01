// A site's public access over the staff API (T-080f4, D-152): read and set
// by the site's manager and system managers with a recent sign-in, from the
// version read; anyone else, another site and none answer 404 alike; a bad
// value is 422; every change needs CSRF and a precondition. Every name is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";
import { readAuditTrail } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
  const stale = await fullSession(w.db, w.manager, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: string,
  url: string,
  c: { as?: string; body?: unknown; headers?: Record<string, string>; csrf?: boolean } = {},
) {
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
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(res.body) as Record<string, unknown>;
  } catch {
    // Not JSON.
  }
  return { status: res.statusCode, json, res };
}

describe("a site's public access over HTTP", () => {
  it("is set by the site's manager with a recent sign-in, from the version read, and logged", async () => {
    const url = `/api/sites/${w.a1}/public-access`;
    const first = await call("GET", url, { as: "manager" });
    expect([first.status, first.json, first.res.headers.etag]).toEqual([
      200,
      { access: "open", version: 0, passwordSet: false, effective: "open" },
      undefined,
    ]);
    expect((await call("PUT", url, { as: "manager", body: { access: "password" } })).status).toBe(
      428,
    );
    const stale = await call("PUT", url, {
      as: "stale",
      headers: { "if-none-match": "*" },
      body: { access: "password" },
    });
    expect([stale.status, stale.json.error]).toEqual([403, "reauthentication_required"]);
    const set = await call("PUT", url, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { access: "password" },
    });
    expect([set.status, set.json, set.res.headers.etag]).toEqual([
      200,
      { access: "password", version: 1, passwordSet: false, effective: "restricted" },
      '"v1"',
    ]);
    const conflict = await call("PUT", url, {
      as: "manager",
      headers: { "if-match": '"v7"' },
      body: { access: "open" },
    });
    expect(conflict.status).toBe(412);
    const bad = await call("PUT", url, {
      as: "manager",
      headers: { "if-match": '"v1"' },
      body: { access: "closed" },
    });
    expect(bad.status).toBe(422);
    const root = await call("PUT", url, {
      as: "root",
      headers: { "if-match": '"v1"' },
      body: { access: "restricted" },
    });
    expect([root.status, root.res.headers.etag]).toEqual([200, '"v2"']);
    const trail = await readAuditTrail(w.db, w.a, { records: "all", people: "all" }, { limit: 50 });
    const lines = trail.entries.flatMap((e) =>
      e.type === "site_public_access" ? [[e.access, e.siteId, e.version]] : [],
    );
    expect(lines).toEqual([
      ["restricted", w.a1, 2],
      ["password", w.a1, 1],
    ]);
    // Someone who sees only one site's records: none of it.
    const scoped = await readAuditTrail(
      w.db,
      w.a,
      { records: [w.a1], people: [w.a1] },
      { limit: 50 },
    );
    expect(scoped.entries.some((e) => e.type === "site_public_access")).toBe(false);
  });

  it("answers 404 for anyone else, another site and none, and needs CSRF", async () => {
    for (const [who, site] of [
      ["cataloger", w.a1],
      ["manager", w.a2],
      ["stranger", w.a1],
      ["manager", newSiteId()],
    ] as const) {
      const url = `/api/sites/${site}/public-access`;
      expect([who, site, (await call("GET", url, { as: who })).status]).toEqual([who, site, 404]);
      const put = await call("PUT", url, {
        as: who,
        headers: { "if-none-match": "*" },
        body: { access: "restricted" },
      });
      expect([who, site, put.status]).toEqual([who, site, 404]);
    }
    const noCsrf = await call("PUT", `/api/sites/${w.a1}/public-access`, {
      as: "manager",
      headers: { "if-match": '"v2"' },
      body: { access: "open" },
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
  });
});
