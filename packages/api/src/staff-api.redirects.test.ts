// A site's redirects over the staff API (T-088a, D-167): list, add, change
// and remove with the usual session, CSRF and origin rules; core's checks
// as 422 with issues (never an open redirect); a missing redirect, another
// organization's site and one the person can't manage all the same 404.
// Every name here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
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

describe("a site's redirects over the staff API", () => {
  it("are added, listed, changed and removed by the site's manager", async () => {
    const base = `/api/sites/${w.a1}/redirects`;
    const made = await call("POST", base, {
      as: "manager",
      body: { from: "/s/archive/item/12/", to: "/items/abc" },
    });
    expect(made.status).toBe(201);
    expect(made.json.redirect).toMatchObject({ from: "/s/archive/item/12", to: "/items/abc" });
    const again = await call("POST", base, {
      as: "manager",
      body: { from: "/s/archive/item/12", to: "/x" },
    });
    expect(again.status).toBe(422);
    expect(JSON.stringify(again.json)).toContain("redirect_exists");

    const changed = await call("PUT", base, {
      as: "manager",
      body: { from: "/s/archive/item/12", to: "/items/def" },
    });
    expect(changed.status).toBe(200);
    expect(changed.json.redirect).toMatchObject({ to: "/items/def" });
    expect(
      (await call("PUT", base, { as: "manager", body: { from: "/nothing", to: "/x" } })).status,
    ).toBe(404);

    const list = await call("GET", base, { as: "manager" });
    expect(list.status).toBe(200);
    expect(list.json).toMatchObject({ total: 1, next: null });
    const after = await call("GET", `${base}?after=${encodeURIComponent("/s/archive/item/12")}`, {
      as: "manager",
    });
    expect(after.json).toMatchObject({ redirects: [], total: 1, next: null });

    const removed = await call(
      "DELETE",
      `${base}?from=${encodeURIComponent("/s/archive/item/12")}`,
      { as: "manager" },
    );
    expect([removed.status, removed.json]).toEqual([200, { removed: true }]);
    expect(
      (
        await call("DELETE", `${base}?from=${encodeURIComponent("/s/archive/item/12")}`, {
          as: "manager",
        })
      ).status,
    ).toBe(404);
    expect((await call("DELETE", base, { as: "manager" })).status).toBe(400);
  });

  it("refuse an open redirect and unknown keys, naming the field", async () => {
    const base = `/api/sites/${w.a1}/redirects`;
    const open = await call("POST", base, {
      as: "manager",
      body: { from: "/old", to: "//evil.example/" },
    });
    expect(open.status).toBe(422);
    expect(open.json).toMatchObject({
      error: "invalid",
      issues: [{ path: ["to"], code: "invalid_to" }],
    });
    const extra = await call("POST", base, {
      as: "manager",
      body: { from: "/old", to: "/new", site: "x" },
    });
    expect(extra.status).toBe(422);
  });

  it("answer anyone who can't manage the site with the same 404, and need CSRF", async () => {
    const body = { from: "/old", to: "/new" };
    for (const who of ["cataloger", "stranger"]) {
      expect((await call("POST", `/api/sites/${w.a1}/redirects`, { as: who, body })).status).toBe(
        404,
      );
      expect((await call("GET", `/api/sites/${w.a1}/redirects`, { as: who })).status).toBe(404);
    }
    expect(
      (await call("POST", `/api/sites/${newSiteId()}/redirects`, { as: "root", body })).status,
    ).toBe(404);
    expect((await call("GET", `/api/sites/${w.a1}/redirects`)).status).toBe(401);
    expect(
      (await call("POST", `/api/sites/${w.a1}/redirects`, { as: "manager", body, csrf: false }))
        .status,
    ).toBe(403);
  });
});
