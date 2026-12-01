// The approval step over HTTP (T-035a, D-137): anyone in the organization
// reads it; only a system manager with a recent sign-in turns it on or off,
// for the session's organization only, with CSRF and nothing but
// { required }. Every person here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};
const PATH = "/api/organization/approval-step";

beforeAll(async () => {
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)) });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: (r) => logged.push(r) }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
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

async function call(
  method: "GET" | "PUT",
  as: string | undefined,
  body?: unknown,
  { csrf = true }: { csrf?: boolean } = {},
) {
  const token = as === undefined ? undefined : tokens[as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin };
  if (token !== undefined) {
    headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
    if (method !== "GET" && csrf) headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  let payload: string | undefined;
  if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["content-type"] = "application/json";
  }
  const res = await app.inject({
    method,
    url: PATH,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
  return { status: res.statusCode, json: JSON.parse(res.body) as Record<string, unknown> };
}

const stepOf = async (org: OrganizationId) =>
  (
    await w.db.rows<{ on: boolean }>(
      sql`SELECT approval_required AS on FROM public.organizations WHERE id = ${org}::uuid`,
    )
  )[0]?.on;

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

describe("the approval step setting (T-035a)", () => {
  it("needs a session, and is read by anyone in the organization", async () => {
    expect((await call("GET", undefined)).status).toBe(401);
    expect((await call("PUT", undefined, { required: true })).status).toBe(401);
    const read = await call("GET", "cataloger");
    expect([read.status, read.json]).toEqual([
      200,
      { required: false, changedBy: null, changedAt: null },
    ]);
  });

  it("is turned on and off only by a system manager, with CSRF and a recent sign-in", async () => {
    for (const who of ["manager", "cataloger", "stranger"]) {
      const refused = await call("PUT", who, { required: true });
      expect([who, refused.status]).toEqual([who, 403]);
    }
    expect((await call("PUT", "root", { required: true }, { csrf: false })).status).toBe(403);
    const stale = await call("PUT", "stale", { required: true });
    expect([stale.status, stale.json]).toEqual([403, { error: "reauthentication_required" }]);
    expect(await stepOf(w.a)).toBe(false);

    const on = await call("PUT", "root", { required: true });
    expect(on.status).toBe(200);
    expect(on.json.required).toBe(true);
    expect(on.json.changedBy).toBe(w.root);
    expect(await stepOf(w.a)).toBe(true);
    expect(await stepOf(w.b)).toBe(false);
    // Everyone reads whether it is on; who changed it and when only a
    // system manager (S-085b).
    const mine = await call("GET", "root");
    expect(mine.json).toMatchObject({ required: true, changedBy: w.root });
    expect(typeof mine.json.changedAt).toBe("string");
    for (const who of ["manager", "cataloger"]) {
      expect((await call("GET", who)).json).toEqual({
        required: true,
        changedBy: null,
        changedAt: null,
      });
    }
    const off = await call("PUT", "root", { required: false });
    expect(off.json.required).toBe(false);
  });

  it("refuses anything but { required: true | false }", async () => {
    for (const body of [{ required: "yes" }, { required: 1 }, {}]) {
      const r = await call("PUT", "root", body);
      expect([JSON.stringify(body), r.status]).toEqual([JSON.stringify(body), 422]);
    }
    const extra = await call("PUT", "root", { required: true, organizationId: w.b });
    expect(extra.status).toBe(422);
    expect(codes(extra)).toContain("unknown_property");
    expect(await stepOf(w.b)).toBe(false);
  });
});
