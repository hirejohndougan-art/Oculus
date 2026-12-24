// A Local Contexts Hub project's Labels over HTTP (T-173c, D-601), with a
// fake transport: what is sent (the project ID to the Hub's one host, with
// the key in a header), what comes back (checked Labels only), how failures
// look (404, 503; the key never logged or returned), and off without a key.
// Every name and key here is invented.
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import type { HttpGet, HttpReply } from "./update-github.js";

const KEY = "invented-key-1234567890";
const ID = "e4c0de12-973a-4957-865b-d1f624983637";

let w: World;
let app: FastifyInstance;
let off: FastifyInstance;
let token = "";
const asked: { url: URL; headers: Readonly<Record<string, string>> }[] = [];
const logs: ApiLogRecord[] = [];
let next: () => Promise<HttpReply> = () => Promise.reject(new Error("unset"));

function reply(status: number, body: string, type = "application/json"): HttpReply {
  return {
    status,
    header: (name) => (name === "content-type" ? type : undefined),
    body: Readable.from([Buffer.from(body)]),
    close: () => undefined,
  };
}

const fakeGet: HttpGet = (url, headers) => {
  asked.push({ url, headers });
  return next();
};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: (r) => logs.push(r),
      localContexts: { env: { OCULUS_LOCAL_CONTEXTS_API_KEY: KEY }, get: fakeGet },
    }),
  });
  off = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      localContexts: { env: {}, get: fakeGet },
    }),
  });
  token = (await fullSession(w.db, w.cataloger, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await off.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(path: string, server = app, as = token) {
  const res = await server.inject({
    method: "GET",
    url: path,
    headers: { origin: SAME_ORIGIN.origin, cookie: `${OCULUS_COOKIES.session}=${as}` },
  });
  return { status: res.statusCode, text: res.body, json: res.json<Record<string, unknown>>() };
}

describe("Local Contexts Hub fetch", () => {
  it("asks the Hub for the project with the key, and gives checked Labels", async () => {
    asked.length = 0;
    next = () =>
      Promise.resolve(
        reply(
          200,
          JSON.stringify({
            unique_id: ID,
            title: "Invented project",
            tklabels: [{ name: "TK Seasonal", community: "Invented River People" }],
            notice: [{ notice_type: "biocultural" }],
          }),
        ),
      );
    expect((await call("/api/local-contexts/status")).json).toEqual({
      enabled: true,
      sandbox: false,
    });
    const got = await call(`/api/local-contexts/projects/${ID}`);
    expect(got.status).toBe(200);
    expect(got.json).toMatchObject({
      projectId: ID,
      title: "Invented project",
      labels: [
        { code: "notice_bc", projectId: ID },
        { code: "tk_seasonal", community: "Invented River People" },
      ],
      unmatched: [],
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.url.href).toBe(`https://localcontextshub.org/api/v2/projects/${ID}/`);
    expect(asked[0]?.headers["x-api-key"]).toBe(KEY);
    expect(got.text).not.toContain(KEY);
  });

  it("refuses what isn't a project ID before asking anything", async () => {
    asked.length = 0;
    const got = await call("/api/local-contexts/projects/not-a-project");
    expect(got.status).toBe(422);
    expect(asked).toHaveLength(0);
  });

  it("answers 404 for no such project and 503 when the Hub fails, never logging the key", async () => {
    logs.length = 0;
    next = () => Promise.resolve(reply(404, "{}"));
    expect((await call(`/api/local-contexts/projects/${ID}`)).status).toBe(404);
    // A key the Hub doesn't take is said as that, not as a missing project (S-612).
    for (const status of [401, 403]) {
      next = () => Promise.resolve(reply(status, "{}"));
      const refused = await call(`/api/local-contexts/projects/${ID}`);
      expect([refused.status, refused.json.error]).toEqual([503, "hub_refused"]);
    }
    next = () => Promise.resolve(reply(503, "maintenance", "text/html"));
    expect((await call(`/api/local-contexts/projects/${ID}`)).status).toBe(503);
    next = () => Promise.resolve(reply(200, "<html>", "text/html"));
    expect((await call(`/api/local-contexts/projects/${ID}`)).status).toBe(503);
    next = () => Promise.resolve(reply(200, JSON.stringify({ unique_id: "other" })));
    expect((await call(`/api/local-contexts/projects/${ID}`)).status).toBe(503);
    next = () => Promise.reject(new Error("connect ECONNREFUSED"));
    expect((await call(`/api/local-contexts/projects/${ID}`)).status).toBe(503);
    const logged = JSON.stringify(logs);
    expect(logged).toContain("local_contexts_fetch_failed");
    expect(logged).not.toContain(KEY);
    expect(logged).not.toContain(ID);
  });

  it("is off without a key, and for no one signed out", async () => {
    asked.length = 0;
    expect((await call("/api/local-contexts/status", off)).json).toMatchObject({
      enabled: false,
    });
    expect((await call(`/api/local-contexts/projects/${ID}`, off)).status).toBe(404);
    expect((await call(`/api/local-contexts/projects/${ID}`, app, "nope")).status).toBe(401);
    expect(asked).toHaveLength(0);
  });
});
