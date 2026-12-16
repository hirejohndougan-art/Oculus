// TK and BC Labels and Notices over HTTP (T-173d): a cataloger sets a draft
// record's list and reads it back with the Labels' names; a reader sees it
// but changes nothing; another organization's person is told there is no
// such record; a Label without its community is a field error. Everything
// is invented.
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

describe("TK and BC Labels over HTTP (T-173d)", () => {
  it("are set and read by the record's editors, seen by its readers", async () => {
    const path = `/api/records/${basket}/cultural-labels`;
    const set = await call("PUT", path, "cataloger", {
      labels: [
        { code: "tk_attribution", community: "Invented River People", text: "Ours." },
        { code: "notice_open_to_collaboration" },
      ],
    });
    expect(set.status).toBe(200);
    expect((set.json.labels as { name: string }[]).map((l) => l.name)).toEqual([
      "TK Attribution",
      "Open to Collaboration Notice",
    ]);
    expect(set.json.canChange).toBe(true);
    expect(codes(await call("PUT", path, "cataloger", { labels: [], other: 1 }))).toEqual([
      "unknown_property",
    ]);
    expect(codes(await call("PUT", path, "cataloger", { labels: [{ code: "bc_clan" }] }))).toEqual([
      "community_required",
    ]);
    const seen = await call("GET", path, "reader");
    expect(seen.json).toMatchObject({ canChange: false });
    expect((await call("PUT", path, "reader", { labels: [] })).status).toBe(403);
    expect((await call("GET", `${path}/history`, "reader")).status).toBe(403);
    expect((await call("GET", path, "stranger")).status).toBe(404);
    const history = await call("GET", `${path}/history`, "cataloger");
    expect((history.json.changes as unknown[]).length).toBe(1);
  });
});
