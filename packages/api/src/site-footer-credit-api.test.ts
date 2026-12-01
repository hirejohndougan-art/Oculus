// "Powered by Oculus" in a site's footer over the staff API (T-108, D-218):
// on by default (version 0); turned off and on by the site's manager or a
// system manager from the version read, logged in the audit trail; anyone
// else, another site and none answer 404 alike; only true or false; CSRF
// and a precondition. And what the public side reads: true until a site
// turns it off, the boolean only. Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";
import { readAuditTrail, readPublicSiteLook, sql } from "@oculus/db";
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

describe("a site's footer credit over HTTP", () => {
  it("is on by default, and changed by the site's manager or a system manager from the version read, logged", async () => {
    const url = `/api/sites/${w.a1}/footer-credit`;
    const first = await call("GET", url, { as: "manager" });
    expect([first.status, first.json]).toEqual([200, { shown: true, version: 0 }]);
    expect((await readPublicSiteLook(w.db, w.a, w.a1))?.footerCredit).toBe(true);
    expect((await call("PUT", url, { as: "manager", body: { shown: false } })).status).toBe(428);
    // Only a change to one footer line: no recent sign-in needed.
    const off = await call("PUT", url, {
      as: "stale",
      headers: { "if-none-match": "*" },
      body: { shown: false },
    });
    expect([off.status, off.json, off.res.headers.etag]).toEqual([
      200,
      { shown: false, version: 1 },
      '"v1"',
    ]);
    expect((await readPublicSiteLook(w.db, w.a, w.a1))?.footerCredit).toBe(false);
    // The other site keeps its own (on).
    expect((await readPublicSiteLook(w.db, w.a, w.a2))?.footerCredit).toBe(true);
    const conflict = await call("PUT", url, {
      as: "manager",
      headers: { "if-match": '"v7"' },
      body: { shown: true },
    });
    expect(conflict.status).toBe(412);
    for (const body of [{ shown: "yes" }, { shown: 1 }, {}, { shown: true, extra: 1 }]) {
      const bad = await call("PUT", url, { as: "manager", headers: { "if-match": '"v1"' }, body });
      expect([JSON.stringify(body), bad.status]).toEqual([JSON.stringify(body), 422]);
    }
    const on = await call("PUT", url, {
      as: "root",
      headers: { "if-match": '"v1"' },
      body: { shown: true },
    });
    expect([on.status, on.res.headers.etag]).toEqual([200, '"v2"']);
    expect((await readPublicSiteLook(w.db, w.a, w.a1))?.footerCredit).toBe(true);
    const trail = await readAuditTrail(w.db, w.a, { records: "all", people: "all" }, { limit: 50 });
    const lines = trail.entries.flatMap((e) =>
      e.type === "site_footer_credit" ? [[e.shown, e.siteId, e.version]] : [],
    );
    expect(lines).toEqual([
      [true, w.a1, 2],
      [false, w.a1, 1],
    ]);
    const scoped = await readAuditTrail(
      w.db,
      w.a,
      { records: [w.a1], people: [w.a1] },
      { limit: 50 },
    );
    expect(scoped.entries.some((e) => e.type === "site_footer_credit")).toBe(false);
  });

  it("answers 404 for anyone else, another site and none, and needs CSRF", async () => {
    for (const [who, site] of [
      ["cataloger", w.a1],
      ["manager", w.a2],
      ["stranger", w.a1],
      ["manager", newSiteId()],
    ] as const) {
      const url = `/api/sites/${site}/footer-credit`;
      expect([who, site, (await call("GET", url, { as: who })).status]).toEqual([who, site, 404]);
      const put = await call("PUT", url, {
        as: who,
        headers: { "if-none-match": "*" },
        body: { shown: false },
      });
      expect([who, site, put.status]).toEqual([who, site, 404]);
    }
    const noCsrf = await call("PUT", `/api/sites/${w.a1}/footer-credit`, {
      as: "manager",
      headers: { "if-match": '"v2"' },
      body: { shown: false },
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
  });

  it("the change log can't be changed or emptied, and the public function gives the boolean only", async () => {
    await expect(
      w.db.execute(sql`UPDATE public.site_footer_credit_events SET shown = NOT shown`),
    ).rejects.toThrow(/never changed or emptied/);
    await expect(w.db.execute(sql`DELETE FROM public.site_footer_credit_events`)).rejects.toThrow(
      /never changed or emptied/,
    );
    const [row] = await w.db.rows<{ credit: unknown }>(
      sql`SELECT public.public_site_footer_credit(${w.a}::uuid, ${w.a2}::uuid) AS credit`,
    );
    expect(row?.credit).toBe(true);
  });
});
