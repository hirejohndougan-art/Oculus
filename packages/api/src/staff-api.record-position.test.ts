// A record's own position on a map over HTTP (S-493 part a, D-637): read
// with the record, set and taken off with `{ position }`, extra keys
// refused, and a record out of sight answered as missing. Everything here
// is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeObject, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let item = "";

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
  await make("stranger", w.stranger, w.b);
  item = (await makeObject(w, w.a, w.a1, "An invented headstone")).id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "PUT", as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url: `/api/records/${item}/position`,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

describe("a record's position over HTTP (S-493)", () => {
  it("is read, set, refused with extra keys and taken off", async () => {
    expect((await call("GET", "root")).json).toEqual({
      recordId: item,
      position: null,
      canChange: true,
    });
    const set = await call("PUT", "root", {
      position: { latitude: 29.46, longitude: -95.05, precision: "blurred" },
    });
    expect(set.status).toBe(200);
    expect(set.json.position).toMatchObject({ latitude: 29.46, precision: "blurred" });
    expect((await call("PUT", "root", { position: null, x: 1 })).status).toBe(422);
    expect((await call("PUT", "root", { position: { latitude: 99, longitude: 0 } })).status).toBe(
      422,
    );
    expect((await call("GET", "stranger")).status).toBe(404);
    const off = await call("PUT", "root", { position: null });
    expect(off.json.position).toBeNull();
  });
});
