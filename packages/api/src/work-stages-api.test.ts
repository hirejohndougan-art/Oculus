// Custom working stages over HTTP (T-193, D-470): stage sets saved by
// system managers only, a record moved through its stages with the moves
// logged, a queue, and records, stage sets and saved sets out of sight
// answering 404. Every person and record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let unit = "";
const setId = newRecordId();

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
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  const made = await w.service.createRecord(
    { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 },
    {
      kind: "archival_unit",
      level: "collection",
      title: "Invented letters",
      templateKey: "t-unit",
      fields: {},
    },
  );
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  unit = made.value.record.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  as: string,
  body?: unknown,
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  const text = res.body;
  return {
    status: res.statusCode,
    json: text === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

const definition = {
  label: "Invented processing",
  appliesTo: { kind: "archival_unit" },
  stages: [
    { key: "received", label: "Received" },
    { key: "processed", label: "Processed", requiredFields: ["rights"] },
    { key: "done", label: "Done" },
  ],
};

describe("working stages over HTTP (T-193)", () => {
  it("saves stage sets for system managers only", async () => {
    const refused = await call("PUT", `/api/stage-sets/${setId}`, "manager", {
      definition,
      expectedVersion: 0,
    });
    expect(refused.status).toBe(403);
    const made = await call("PUT", `/api/stage-sets/${setId}`, "root", {
      definition,
      expectedVersion: 0,
    });
    expect(made.status).toBe(201);
    const extra = await call("PUT", `/api/stage-sets/${setId}`, "root", {
      definition,
      expectedVersion: 1,
      sneaky: true,
    });
    expect(extra.status).toBe(422);
    const listed = await call("GET", "/api/stage-sets", "cataloger");
    expect(listed.status).toBe(200);
    expect((listed.json.sets as { id: string }[]).map((s) => s.id)).toEqual([setId]);
  });

  it("moves a record through its stages, checks first, and lists the queue", async () => {
    const entered = await call("POST", `/api/records/${unit}/stage`, "cataloger", {
      from: null,
      to: "received",
    });
    expect(entered.status).toBe(200);
    const skip = await call("POST", `/api/records/${unit}/stage`, "cataloger", {
      from: "received",
      to: "done",
    });
    expect(skip.status).toBe(422);
    expect(codes(skip)).toEqual(["missing_field"]);
    const queue = await call("GET", `/api/stage-sets/${setId}/queue?stages=received`, "cataloger");
    expect(queue.status).toBe(200);
    expect((queue.json.records as { id: string }[]).map((r) => r.id)).toEqual([unit]);
    const read = await call("GET", `/api/records/${unit}/stage`, "cataloger");
    const stage = read.json.stage as { stage: { key: string }; history: unknown[] };
    expect(stage.stage.key).toBe("received");
    expect(stage.history).toHaveLength(1);
  });

  it("answers 404 for what the person can't see", async () => {
    expect((await call("GET", `/api/records/${unit}/stage`, "other")).status).toBe(404);
    expect((await call("GET", `/api/records/${unit}/stage`, "stranger")).status).toBe(404);
    expect((await call("GET", `/api/stage-sets/${setId}/queue`, "stranger")).status).toBe(404);
    expect(
      (await call("POST", `/api/sets/${newRecordId()}/batch-stage`, "cataloger", { to: "done" }))
        .status,
    ).toBe(404);
    expect(
      (await call("GET", `/api/stage-sets/${setId}/queue?mine=maybe`, "cataloger")).status,
    ).toBe(400);
  });
});
