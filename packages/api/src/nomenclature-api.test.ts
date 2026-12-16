// Nomenclature over HTTP (S-558a, S-558c, D-588): search and the matching of
// older names answer with nothing loaded; the match takes names or { name,
// category } and refuses other keys; a change-free POST still needs CSRF.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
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
  await make("cataloger", w.cataloger, w.a);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "POST", url: string, body?: unknown, csrf = true) {
  const token = tokens.cataloger ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      ...(csrf && method !== "GET" ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, body: res.json<Record<string, unknown>>() };
}

describe("Nomenclature over HTTP", () => {
  it("searches and matches, with nothing loaded yet", async () => {
    const searched = await call("GET", "/api/nomenclature?q=jar");
    expect(searched).toEqual({
      status: 200,
      body: { termCount: 0, loadedAt: null, matches: [] },
    });
    const matched = await call("POST", "/api/nomenclature/match", {
      names: ["Jar, Water", { name: "Pitcher", category: "Food Service" }],
      limit: 3,
    });
    expect(matched).toEqual({
      status: 200,
      body: {
        termCount: 0,
        names: [
          { name: "Jar, Water", matches: [] },
          { name: "Pitcher", matches: [] },
        ],
      },
    });
    expect((await call("POST", "/api/nomenclature/match", { names: ["x"], x: 1 })).status).toBe(
      422,
    );
    expect((await call("POST", "/api/nomenclature/match", { names: [] })).status).toBe(422);
    expect((await call("POST", "/api/nomenclature/match", { names: ["x"] }, false)).status).toBe(
      403,
    );
  });
});
