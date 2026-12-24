// Site passwords over HTTP (T-019d2, D-052, D-128), against a fresh migrated
// database: a system manager with a recent sign-in sets, reads and removes
// a site's password; others are refused; a member unlocks the site with a
// credentials post (new cookie, new CSRF token), after which the staff API
// lets the session work there and before which it answers as for a site
// that doesn't exist; wrong tries are 403, waits 429; a body past 8 KiB is
// refused before anything is asked; the password never comes back. Every
// person, site and password is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { signInRoutes } from "./sign-in-api.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const SITE_PASSWORD = "harbor kettle orchard 1909";
const keys = testKeyring();

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: [
      ...staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
      ...signInRoutes({
        db: w.db,
        keys,
        service: w.service,
        deliverReset: () => Promise.resolve(),
        log: () => undefined,
      }),
    ],
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  const stale = await fullSession(w.db, w.root, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

interface Call {
  as?: string;
  token?: string;
  body?: unknown;
  raw?: string;
  headers?: Record<string, string>;
}

async function call(method: string, url: string, c: Call = {}) {
  const token = c.token ?? (c.as === undefined ? undefined : tokens[c.as]);
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin, ...c.headers };
  if (token !== undefined) {
    headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
    if (method !== "GET") headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  let payload: string | undefined = c.raw;
  if (c.body !== undefined) payload = JSON.stringify(c.body);
  if (payload !== undefined) headers["content-type"] = "application/json";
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
    // Not JSON: the test looks at the status.
  }
  return { status: res.statusCode, json, res };
}

/** The new session token a reply's cookie carries. */
function cookieToken(res: { headers: Record<string, unknown> }): string | undefined {
  const set = res.headers["set-cookie"];
  const list = Array.isArray(set) ? (set as string[]) : typeof set === "string" ? [set] : [];
  for (const c of list) {
    const m = new RegExp(`^${OCULUS_COOKIES.session}=([^;]+)`).exec(c);
    if (m?.[1] !== undefined) return m[1];
  }
  return undefined;
}

describe("setting and removing a site's password over HTTP", () => {
  it("is for a system manager with a recent sign-in; the password never comes back", async () => {
    const url = `/api/sites/${w.a2}/password`;
    expect((await call("GET", url, { as: "root" })).json).toEqual({
      protected: false,
      version: 0,
      stored: "none",
    });
    for (const who of ["manager", "cataloger"]) {
      expect((await call("PUT", url, { as: who, body: { password: SITE_PASSWORD } })).status).toBe(
        403,
      );
      expect((await call("GET", url, { as: who })).status).toBe(403);
    }
    const stale = await call("PUT", url, { as: "stale", body: { password: SITE_PASSWORD } });
    expect([stale.status, stale.json.error]).toEqual([403, "reauthentication_required"]);
    const weak = await call("PUT", url, { as: "root", body: { password: "only 14 chars!" } });
    expect(weak.status).toBe(422);
    expect(weak.json).toMatchObject({ error: "invalid", issues: [{ code: "too_short" }] });
    expect(weak.res.body).not.toContain("only 14 chars!");
    const set = await call("PUT", url, { as: "root", body: { password: SITE_PASSWORD } });
    expect([set.status, set.json]).toEqual([200, { protected: true, version: 1 }]);
    expect(set.res.body).not.toContain(SITE_PASSWORD);
    expect((await call("GET", url, { as: "root" })).json).toEqual({
      protected: true,
      version: 1,
      stored: "current",
    });
    // Another organization's site, or none: not found.
    expect(
      (
        await call("PUT", `/api/sites/${w.b1}/password`, {
          as: "root",
          body: { password: SITE_PASSWORD },
        })
      ).status,
    ).toBe(404);
    expect((await call("GET", `/api/sites/${newSiteId()}/password`, { as: "root" })).status).toBe(
      404,
    );
    expect((await call("GET", "/api/sites/not-a-site/password", { as: "root" })).status).toBe(404);
    // Stray keys and no CSRF token.
    expect(
      (await call("PUT", url, { as: "root", body: { password: SITE_PASSWORD, x: "1" } })).status,
    ).toBe(400);
    const noCsrf = await app.inject({
      method: "PUT",
      url,
      headers: {
        origin: SAME_ORIGIN.origin,
        cookie: `${OCULUS_COOKIES.session}=${tokens.root ?? ""}`,
        "content-type": "application/json",
      },
      payload: JSON.stringify({ password: SITE_PASSWORD }),
    });
    expect(noCsrf.statusCode).toBe(403);
    // Removed; removing again is 409.
    const removed = await call("DELETE", url, { as: "root" });
    expect([removed.status, removed.json]).toEqual([200, { protected: false, version: 2 }]);
    expect((await call("DELETE", url, { as: "root" })).status).toBe(409);
  });
});

describe("unlocking a site over HTTP", () => {
  it("closes the site to the staff API until the session unlocks it, then opens it", async () => {
    const set = await call("PUT", `/api/sites/${w.a1}/password`, {
      as: "root",
      body: { password: SITE_PASSWORD },
    });
    expect(set.status).toBe(200);
    const session = await fullSession(w.db, w.cataloger, w.a);
    // Locked: the selector is told, and the working site answers as unknown.
    expect((await call("GET", "/api/site-locks", { token: session.token })).json).toEqual({
      locked: [w.a1],
    });
    const before = await call("GET", "/api/working-site", {
      token: session.token,
      headers: { [SITE_HEADER]: w.a1 },
    });
    expect(before.status).toBeGreaterThanOrEqual(400);
    // System managers aren't limited.
    expect((await call("GET", "/api/site-locks", { as: "root" })).json).toEqual({ locked: [] });

    const wrong = await call("POST", `/api/sites/${w.a1}/unlock`, {
      token: session.token,
      body: { password: "copper meadow ferry 1887" },
    });
    expect([wrong.status, wrong.json]).toEqual([403, { error: "wrong_password" }]);
    expect(cookieToken(wrong.res)).toBeUndefined();

    const right = await call("POST", `/api/sites/${w.a1}/unlock`, {
      token: session.token,
      body: { password: SITE_PASSWORD },
    });
    expect(right.status).toBe(200);
    expect(right.res.body).not.toContain(SITE_PASSWORD);
    const next = cookieToken(right.res);
    expect(next).toBeDefined();
    expect(next).not.toBe(session.token);
    const view = right.json.session as { csrfToken: string };
    expect(view.csrfToken).toBe(csrfTokenFor(next ?? ""));
    // The old token is dead; the new one works there.
    expect((await call("GET", "/api/site-locks", { token: session.token })).status).toBe(401);
    expect((await call("GET", "/api/site-locks", { token: next ?? "" })).json).toEqual({
      locked: [],
    });
    const after = await call("GET", "/api/working-site", {
      token: next ?? "",
      headers: { [SITE_HEADER]: w.a1 },
    });
    expect(after.status).toBe(200);
  });

  it("answers a site the person can't open, another organization's and none alike, and needs CSRF", async () => {
    const session = await fullSession(w.db, w.other, w.a); // a role on A2 only
    for (const site of [w.a1, w.b1, newSiteId()]) {
      const r = await call("POST", `/api/sites/${site}/unlock`, {
        token: session.token,
        body: { password: SITE_PASSWORD },
      });
      expect([r.status, r.json]).toEqual([404, { error: "not_found" }]);
    }
    // Nor does the list of locked sites name A1 (it has a password since
    // the test above) to someone who can't open it.
    expect((await call("GET", "/api/site-locks", { token: session.token })).json).toEqual({
      locked: [],
    });
    const open = await call("POST", `/api/sites/${w.a2}/unlock`, {
      token: session.token,
      body: { password: SITE_PASSWORD },
    });
    expect([open.status, open.json]).toEqual([409, { error: "not_protected" }]);
    const noCsrf = await app.inject({
      method: "POST",
      url: `/api/sites/${w.a1}/unlock`,
      headers: {
        origin: SAME_ORIGIN.origin,
        cookie: `${OCULUS_COOKIES.session}=${session.token}`,
        "content-type": "application/json",
      },
      payload: JSON.stringify({ password: SITE_PASSWORD }),
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(
      (await call("POST", `/api/sites/${w.a1}/unlock`, { body: { password: SITE_PASSWORD } }))
        .status,
    ).toBe(401);
    // A body past 8 KiB is refused before anything is asked.
    const big = await call("POST", `/api/sites/${w.a1}/unlock`, {
      token: session.token,
      raw: JSON.stringify({ password: "x".repeat(9000) }),
    });
    expect(big.status).toBe(413);
  });

  it("makes a person wait after five wrong tries, with Retry-After", async () => {
    const session = await fullSession(w.db, w.reader, w.a);
    for (let i = 0; i < 5; i++) {
      const r = await call("POST", `/api/sites/${w.a1}/unlock`, {
        token: session.token,
        body: { password: `copper meadow ferry ${String(i)}` },
      });
      expect(r.status).toBe(403);
    }
    const waiting = await call("POST", `/api/sites/${w.a1}/unlock`, {
      token: session.token,
      body: { password: SITE_PASSWORD },
    });
    expect(waiting.status).toBe(429);
    expect(waiting.json.error).toBe("throttled");
    expect(Number(waiting.res.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("says a stored password that can't be checked any more has to be set again (S-091)", async () => {
    // As the owner: a hash with settings today's rules don't accept.
    await w.db.execute(sql`
      UPDATE public.site_passwords
      SET password_hash = '$argon2id$v=19$m=8,t=1,p=1$' || repeat('A', 22) || '$' || repeat('A', 43),
          version = version + 1, set_at = clock_timestamp()
      WHERE site_id = ${w.a1}::uuid`);
    const told = await call("GET", `/api/sites/${w.a1}/password`, { as: "root" });
    expect(told.json).toMatchObject({ protected: true, stored: "unusable" });
    expect(told.res.body).not.toContain("argon2");
    const session = await fullSession(w.db, w.cataloger, w.a);
    const r = await call("POST", `/api/sites/${w.a1}/unlock`, {
      token: session.token,
      body: { password: SITE_PASSWORD },
    });
    expect([r.status, r.json]).toEqual([409, { error: "password_unusable" }]);
    expect(cookieToken(r.res)).toBeUndefined();
  });
});
