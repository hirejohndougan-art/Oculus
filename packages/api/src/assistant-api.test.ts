// The Claude connection's settings, levels and action log over HTTP
// (T-107a, D-210): system managers only, a recent sign-in for changes, the
// key never sent back, and a person reading their own Claude. Every person
// and key here is invented.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { loadSecretKeyring } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const API_KEY = `sk-ant-api03-invented${"k".repeat(40)}AbCd`;
let w: World;
let app: FastifyInstance;
let bare: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      assistant: { keyring },
    }),
  });
  bare = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  const stale = await fullSession(w.db, w.root, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await bare.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "PUT",
  url: string,
  as: string,
  body?: unknown,
  headers: Record<string, string> = {},
  server: FastifyInstance = app,
) {
  const token = tokens[as] ?? "";
  const res = await server.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>(), res };
}

const ON = { enabled: true, model: "claude-sonnet-5-5", confirm: "every_change" };

describe("the Claude settings", () => {
  it("are off before the first save, and only system managers read them", async () => {
    const read = await call("GET", "/api/system/assistant", "root");
    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ settings: { enabled: false }, key: null, version: 0 });
    for (const who of ["manager", "cataloger"]) {
      expect((await call("GET", "/api/system/assistant", who)).status).toBe(403);
    }
  });

  it("need a recent sign-in, a key to turn on, and never send the key back", async () => {
    const stale = await call(
      "PUT",
      "/api/system/assistant",
      "stale",
      { settings: ON, apiKey: API_KEY },
      { "if-none-match": "*" },
    );
    expect(stale.status).toBe(403);
    expect(stale.json.error).toBe("reauthentication_required");
    const noKey = await call(
      "PUT",
      "/api/system/assistant",
      "root",
      { settings: ON },
      { "if-none-match": "*" },
    );
    expect([noKey.status, noKey.json.error]).toEqual([422, "key_required"]);
    const saved = await call(
      "PUT",
      "/api/system/assistant",
      "root",
      { settings: ON, apiKey: API_KEY },
      { "if-none-match": "*" },
    );
    expect(saved.status).toBe(200);
    expect(saved.res.headers.etag).toBe('"v1"');
    expect(saved.json).toMatchObject({ settings: ON, key: { hint: "AbCd" } });
    expect(saved.res.body).not.toContain("sk-ant");
    const read = await call("GET", "/api/system/assistant", "root");
    expect(read.res.body).not.toContain("sk-ant");
    // A stale version is 412.
    const stale2 = await call(
      "PUT",
      "/api/system/assistant",
      "root",
      { settings: { ...ON, confirm: "risky_only" } },
      { "if-match": '"v9"' },
    );
    expect(stale2.status).toBe(412);
  });

  it("refuse a key of the wrong shape, and anything but settings and apiKey", async () => {
    const read = await call("GET", "/api/system/assistant", "root");
    const etag = read.res.headers.etag ?? "";
    const bad = await call(
      "PUT",
      "/api/system/assistant",
      "root",
      { settings: ON, apiKey: "hunter2" },
      { "if-match": etag },
    );
    expect(bad.status).toBe(422);
    const extra = await call(
      "PUT",
      "/api/system/assistant",
      "root",
      { settings: ON, levels: [] },
      { "if-match": etag },
    );
    expect(extra.status).toBe(422);
  });

  it("answer 503 when the server has no keyring to seal the key with", async () => {
    const r = await call(
      "PUT",
      "/api/system/assistant",
      "root",
      { settings: ON, apiKey: API_KEY },
      { "if-match": '"v1"' },
      bare,
    );
    expect([r.status, r.json.error]).toEqual([503, "assistant_unavailable"]);
  });
});

describe("levels and a person's own Claude", () => {
  it("lets a system manager set levels, and each person read their own", async () => {
    const before = await call("GET", "/api/assistant/me", "cataloger");
    expect(before.json).toMatchObject({ level: { reach: "none" } });
    const set = await call("PUT", `/api/system/assistant/levels/${w.cataloger}`, "root", {
      level: { reach: "sites", sites: [w.a1], abilities: ["catalog", "files"] },
    });
    expect(set.status).toBe(200);
    const mine = await call("GET", "/api/assistant/me", "cataloger");
    expect(mine.json).toMatchObject({
      enabled: true,
      level: { reach: "sites", sites: [w.a1], abilities: ["read", "catalog", "files"] },
    });
    const list = await call("GET", "/api/system/assistant/levels", "root");
    const people = list.json.people as { userId: string; level: { reach: string } }[];
    expect(people.find((p) => p.userId === w.cataloger)?.level.reach).toBe("sites");
  });

  it("refuses levels from anyone but a system manager, and for people outside the organization", async () => {
    const r = await call("PUT", `/api/system/assistant/levels/${w.cataloger}`, "manager", {
      level: { reach: "system" },
    });
    expect(r.status).toBe(403);
    const outside = await call("PUT", `/api/system/assistant/levels/${w.stranger}`, "root", {
      level: { reach: "system" },
    });
    expect(outside.status).toBe(404);
    const junk = await call("PUT", "/api/system/assistant/levels/not-a-person", "root", {
      level: { reach: "system" },
    });
    expect(junk.status).toBe(404);
  });

  it("serves the action log: a person's own, or everyone's for system managers", async () => {
    const mine = await call("GET", "/api/assistant/actions", "cataloger");
    expect(mine.status).toBe(200);
    expect(mine.json).toMatchObject({ actions: [], next: null });
    const theirs = await call("GET", `/api/assistant/actions?userId=${w.root}`, "cataloger");
    expect(theirs.status).toBe(403);
    expect((await call("GET", "/api/assistant/actions", "root")).status).toBe(200);
  });
});
