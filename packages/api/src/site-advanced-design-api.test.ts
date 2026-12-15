// A site's Advanced design for the page builder over the staff API (T-131f,
// D-247): off by default (version 0); read by the site's managers, changed
// by system managers only, turned on only with the ADA warning confirmed,
// from the version read, logged in the audit trail; anyone else, another
// site and none answer 404 alike; CSRF and a precondition. Every name is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";
import { readAuditTrail, sql } from "@oculus/db";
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

describe("a site's Advanced design over HTTP", () => {
  it("is off by default; only a system manager turns it on, after the warning, logged", async () => {
    const url = `/api/sites/${w.a1}/advanced-design`;
    const first = await call("GET", url, { as: "manager" });
    expect([first.status, first.json]).toEqual([
      200,
      { enabled: false, version: 0, mayChange: false },
    ]);
    expect((await call("GET", url, { as: "root" })).json).toMatchObject({ mayChange: true });
    // The site's own manager can read it but not change it.
    const managerTry = await call("PUT", url, {
      as: "manager",
      headers: { "if-none-match": "*" },
      body: { enabled: true, confirm: true },
    });
    expect(managerTry.status).toBe(403);
    // Turning it on needs the warning confirmed.
    const unconfirmed = await call("PUT", url, {
      as: "root",
      headers: { "if-none-match": "*" },
      body: { enabled: true },
    });
    expect(unconfirmed.status).toBe(409);
    expect(JSON.stringify(unconfirmed.json)).toContain("ADA");
    const on = await call("PUT", url, {
      as: "root",
      headers: { "if-none-match": "*" },
      body: { enabled: true, confirm: true },
    });
    expect([on.status, on.json, on.res.headers.etag]).toEqual([
      200,
      { enabled: true, version: 1, mayChange: true },
      '"v1"',
    ]);
    // The other site keeps its own (off).
    expect(
      (await call("GET", `/api/sites/${w.a2}/advanced-design`, { as: "root" })).json,
    ).toMatchObject({ enabled: false });
    for (const body of [
      { enabled: "yes" },
      {},
      { enabled: false, extra: 1 },
      { enabled: false, confirm: "y" },
    ]) {
      const bad = await call("PUT", url, { as: "root", headers: { "if-match": '"v1"' }, body });
      expect([JSON.stringify(body), bad.status]).toEqual([JSON.stringify(body), 422]);
    }
    // Turning it off needs no confirmation.
    const off = await call("PUT", url, {
      as: "root",
      headers: { "if-match": '"v1"' },
      body: { enabled: false },
    });
    expect([off.status, off.res.headers.etag]).toEqual([200, '"v2"']);
    const trail = await readAuditTrail(w.db, w.a, { records: "all", people: "all" }, { limit: 50 });
    const lines = trail.entries.flatMap((e) =>
      e.type === "site_advanced_design" ? [[e.enabled, e.siteId, e.version]] : [],
    );
    expect(lines).toEqual([
      [false, w.a1, 2],
      [true, w.a1, 1],
    ]);
  });

  it("answers 404 for anyone else, another site and none, and needs CSRF", async () => {
    for (const [who, site] of [
      ["cataloger", w.a1],
      ["manager", w.a2],
      ["stranger", w.a1],
      ["root", newSiteId()],
    ] as const) {
      const url = `/api/sites/${site}/advanced-design`;
      expect([who, site, (await call("GET", url, { as: who })).status]).toEqual([who, site, 404]);
      const put = await call("PUT", url, {
        as: who,
        headers: { "if-none-match": "*" },
        body: { enabled: false },
      });
      expect([who, site, put.status]).toEqual([who, site, 404]);
    }
    const noCsrf = await call("PUT", `/api/sites/${w.a1}/advanced-design`, {
      as: "root",
      headers: { "if-match": '"v2"' },
      body: { enabled: false },
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
  });

  it("keeps a change log that can't be changed or emptied", async () => {
    await expect(
      w.db.execute(sql`UPDATE public.site_advanced_design_events SET enabled = NOT enabled`),
    ).rejects.toThrow(/never changed or emptied/);
    await expect(w.db.execute(sql`DELETE FROM public.site_advanced_design_events`)).rejects.toThrow(
      /never changed or emptied/,
    );
  });
});
