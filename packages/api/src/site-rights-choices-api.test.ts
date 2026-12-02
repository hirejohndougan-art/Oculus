// A site's rights choices over the staff API (T-112, D-223): none hidden by
// default (version 0); read by anyone with a grant on the site, changed by
// its manager or a system manager from the version read, logged in the
// audit trail; anyone else, another site and none answer 404 alike; only
// accepted canonical URIs, each once, never all; CSRF and a precondition.
// Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  RIGHTS_TERMS,
  csrfTokenFor,
  newSiteId,
  type OrganizationId,
  type UserId,
} from "@oculus/core";
import { readAuditTrail, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const INC = "http://rightsstatements.org/vocab/InC/1.0/";
const EU = "http://rightsstatements.org/vocab/InC-OW-EU/1.0/";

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

describe("a site's rights choices over HTTP", () => {
  it("hides none by default, and is changed by the site's manager or a system manager from the version read, logged", async () => {
    const url = `/api/sites/${w.a1}/rights-choices`;
    const first = await call("GET", url, { as: "manager" });
    expect([first.status, first.json]).toEqual([200, { hidden: [], version: 0, canChange: true }]);
    expect((await call("PUT", url, { as: "manager", body: { hidden: [EU] } })).status).toBe(428);
    // No recent sign-in needed; stored in core's order.
    const set = await call("PUT", url, {
      as: "stale",
      headers: { "if-none-match": "*" },
      body: { hidden: [EU, INC] },
    });
    expect([set.status, set.json, set.res.headers.etag]).toEqual([
      200,
      { hidden: [INC, EU], version: 1, canChange: true },
      '"v1"',
    ]);
    // Someone who edits the site's records reads it, but can't change it.
    const cataloger = await call("GET", url, { as: "cataloger" });
    expect([cataloger.status, cataloger.json]).toEqual([
      200,
      { hidden: [INC, EU], version: 1, canChange: false },
    ]);
    const tried = await call("PUT", url, {
      as: "cataloger",
      headers: { "if-match": '"v1"' },
      body: { hidden: [] },
    });
    expect(tried.status).toBe(404);
    // The other site keeps its own (none hidden).
    expect((await call("GET", `/api/sites/${w.a2}/rights-choices`, { as: "root" })).json).toEqual({
      hidden: [],
      version: 0,
      canChange: true,
    });
    const conflict = await call("PUT", url, {
      as: "manager",
      headers: { "if-match": '"v7"' },
      body: { hidden: [] },
    });
    expect(conflict.status).toBe(412);
    const all = RIGHTS_TERMS.map((t) => t.uri);
    for (const body of [
      { hidden: "x" },
      { hidden: ["https://rightsstatements.org/page/InC/1.0/"] },
      { hidden: [INC, INC] },
      { hidden: [1] },
      { hidden: all },
      {},
      { hidden: [], extra: 1 },
    ]) {
      const bad = await call("PUT", url, { as: "manager", headers: { "if-match": '"v1"' }, body });
      expect([JSON.stringify(body).slice(0, 60), bad.status]).toEqual([
        JSON.stringify(body).slice(0, 60),
        422,
      ]);
    }
    const cleared = await call("PUT", url, {
      as: "root",
      headers: { "if-match": '"v1"' },
      body: { hidden: [] },
    });
    expect([cleared.status, cleared.json, cleared.res.headers.etag]).toEqual([
      200,
      { hidden: [], version: 2, canChange: true },
      '"v2"',
    ]);
    const trail = await readAuditTrail(w.db, w.a, { records: "all", people: "all" }, { limit: 50 });
    const lines = trail.entries.flatMap((e) =>
      e.type === "site_rights_choices" ? [[e.hiddenCount, e.siteId, e.version]] : [],
    );
    expect(lines).toEqual([
      [0, w.a1, 2],
      [2, w.a1, 1],
    ]);
  });

  it("answers 404 for anyone else, another site and none, and needs CSRF", async () => {
    for (const [who, site] of [
      ["manager", w.a2],
      ["stranger", w.a1],
      ["manager", newSiteId()],
    ] as const) {
      const url = `/api/sites/${site}/rights-choices`;
      expect([who, site, (await call("GET", url, { as: who })).status]).toEqual([who, site, 404]);
      const put = await call("PUT", url, {
        as: who,
        headers: { "if-none-match": "*" },
        body: { hidden: [EU] },
      });
      expect([who, site, put.status]).toEqual([who, site, 404]);
    }
    const noCsrf = await call("PUT", `/api/sites/${w.a1}/rights-choices`, {
      as: "manager",
      headers: { "if-match": '"v2"' },
      body: { hidden: [EU] },
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
  });

  it("the change log can't be changed or emptied", async () => {
    await expect(
      w.db.execute(sql`UPDATE public.site_rights_choice_events SET version = version + 1`),
    ).rejects.toThrow(/never changed or emptied/);
    await expect(w.db.execute(sql`DELETE FROM public.site_rights_choice_events`)).rejects.toThrow(
      /never changed or emptied/,
    );
  });
});
