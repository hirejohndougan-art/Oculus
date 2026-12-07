// Saved reports over HTTP (T-143b, D-326): the owner saves, renames and
// deletes; sharing shows a report to the working site's staff (who see it
// whole), never to another site's or organization's; only the owner changes
// it. Every person and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { insertRecordTypeVersion } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, ok, type World } from "./staff-api.fixtures.js";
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
  ok(
    await insertRecordTypeVersion(w.db, {
      key: "lantern",
      organizationId: w.a,
      label: "Lantern",
      kind: "object",
      defaultTemplateKey: "t-object",
    }),
  );
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "PUT" | "DELETE",
  url: string,
  as: string,
  body?: unknown,
  site = w.a1,
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: site,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

const DEFINITION = { recordType: "lantern", columns: ["title", "note"] };
const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);
const names = (r: { json: Record<string, unknown> }) =>
  ((r.json.reports ?? []) as { name: string }[]).map((x) => x.name);

describe("saved reports", () => {
  it("saves a private report its owner sees and others don't", async () => {
    const id = randomUUID();
    const made = await call("PUT", `/api/reports/saved/${id}`, "cataloger", {
      name: "My lanterns",
      definition: DEFINITION,
      shared: false,
      expectedVersion: 0,
    });
    expect(made.status).toBe(201);
    expect(made.json.report).toMatchObject({
      id,
      name: "My lanterns",
      version: 1,
      mine: true,
      sharedSiteId: null,
    });
    expect(names(await call("GET", "/api/reports/saved", "cataloger"))).toContain("My lanterns");
    expect(names(await call("GET", "/api/reports/saved", "reader"))).not.toContain("My lanterns");
    expect((await call("GET", `/api/reports/saved/${id}`, "reader")).status).toBe(404);
  });

  it("shares with the working site's staff, not another site's or organization's; only the owner changes it", async () => {
    const id = randomUUID();
    const made = await call("PUT", `/api/reports/saved/${id}`, "cataloger", {
      name: "Site lanterns",
      definition: DEFINITION,
      shared: true,
      expectedVersion: 0,
    });
    expect(made.json.report).toMatchObject({ sharedSiteId: w.a1 });
    const read = await call("GET", `/api/reports/saved/${id}`, "reader");
    expect(read.status).toBe(200);
    expect(read.json.report).toMatchObject({ mine: false, definition: DEFINITION });
    expect((await call("GET", `/api/reports/saved/${id}`, "other", undefined, w.a2)).status).toBe(
      404,
    );
    expect(
      (await call("GET", `/api/reports/saved/${id}`, "stranger", undefined, w.b1)).status,
    ).toBe(404);
    const theirs = await call("PUT", `/api/reports/saved/${id}`, "reader", {
      name: "Taken over",
      definition: DEFINITION,
      shared: true,
      expectedVersion: 1,
    });
    expect(codes(theirs)).toEqual(["not_owner"]);
    expect(codes(await call("DELETE", `/api/reports/saved/${id}?version=1`, "reader"))).toEqual([
      "not_owner",
    ]);
    // The owner renames it (next version), then deletes it.
    const renamed = await call("PUT", `/api/reports/saved/${id}`, "cataloger", {
      name: "Lanterns of the site",
      definition: DEFINITION,
      shared: true,
      expectedVersion: 1,
    });
    expect(renamed.json.report).toMatchObject({ version: 2, name: "Lanterns of the site" });
    expect(
      codes(
        await call("PUT", `/api/reports/saved/${id}`, "cataloger", {
          name: "Stale",
          definition: DEFINITION,
          shared: true,
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect((await call("DELETE", `/api/reports/saved/${id}?version=2`, "cataloger")).status).toBe(
      204,
    );
    expect((await call("GET", `/api/reports/saved/${id}`, "cataloger")).status).toBe(404);
  });

  it("refuses bad names, definitions and keys, and an ID taken in another organization stays theirs", async () => {
    const id = randomUUID();
    const bad = async (body: Record<string, unknown>) =>
      codes(await call("PUT", `/api/reports/saved/${id}`, "cataloger", body));
    const base = { name: "x", definition: DEFINITION, shared: false, expectedVersion: 0 };
    expect(await bad({ ...base, name: "" })).toEqual(["invalid_name"]);
    expect(await bad({ ...base, name: "a\u0007b" })).toEqual(["invalid_name"]);
    expect((await bad({ ...base, definition: { recordType: "lantern" } })).length).toBeGreaterThan(
      0,
    );
    expect(await bad({ ...base, shared: "yes" })).toEqual(["invalid_shared"]);
    expect(
      (await call("PUT", `/api/reports/saved/${id}`, "cataloger", { ...base, owner: "x" })).status,
    ).toBe(422);
    expect((await call("PUT", "/api/reports/saved/not-an-id", "cataloger", base)).status).toBe(422);
    const theirs = await call(
      "PUT",
      `/api/reports/saved/${id}`,
      "stranger",
      { ...base, name: "Library's" },
      w.b1,
    );
    expect(theirs.status).toBe(201);
    // The same ID in organization A: a new report there, never theirs.
    const mine = await call("PUT", `/api/reports/saved/${id}`, "cataloger", base);
    expect(mine.status).toBe(201);
    expect(names(await call("GET", "/api/reports/saved", "stranger", undefined, w.b1))).toEqual([
      "Library's",
    ]);
  });
});
