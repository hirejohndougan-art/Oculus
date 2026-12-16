// The NAGPRA switch and mark over HTTP (T-171b1, D-602): a system manager
// turns the tools on and marks a record; a cataloger can't read or set the
// mark; a bad category is a field error. Everything is invented.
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
let basket = "";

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
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("stranger", w.stranger, w.b);
  const made = await w.service.createRecord(
    { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 },
    {
      kind: "archival_unit",
      level: "item",
      title: "Invented woven basket",
      templateKey: "t-unit",
      fields: {},
    },
  );
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  basket = made.value.record.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "PUT", url: string, as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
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

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

describe("the NAGPRA mark over HTTP (T-171b1)", () => {
  it("is turned on and set by a system manager, refused to a cataloger", async () => {
    const path = `/api/records/${basket}/nagpra`;
    expect((await call("PUT", "/api/nagpra/settings", "cataloger", { enabled: true })).status).toBe(
      403,
    );
    const on = await call("PUT", "/api/nagpra/settings", "root", { enabled: true });
    expect(on.status).toBe(200);
    expect(on.json).toEqual({ enabled: true, canChange: true });
    expect((await call("GET", "/api/nagpra/settings", "cataloger")).json).toMatchObject({
      enabled: true,
      canChange: false,
    });
    const bad = await call("PUT", path, "root", { mark: { category: "pottery" } });
    expect(bad.status).toBe(422);
    expect(codes(bad)).toEqual(["invalid_category"]);
    const set = await call("PUT", path, "root", {
      mark: { category: "human_remains", handling: "Keep covered." },
    });
    expect(set.status).toBe(200);
    expect(set.json).toMatchObject({ mark: { category: "human_remains" }, canChange: true });
    expect((await call("GET", path, "cataloger")).status).toBe(403);
    expect((await call("PUT", path, "cataloger", { mark: null })).status).toBe(403);
    const history = await call("GET", `${path}/history`, "root");
    expect((history.json.changes as unknown[]).length).toBe(1);
    expect((await call("PUT", path, "root", { mark: null, extra: 1 })).status).toBe(422);
  });
});
