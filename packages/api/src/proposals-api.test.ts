// Proposed changes over HTTP (T-035b2, D-140): while the approval step is
// on, PUT of a published record is refused (review_required) and the same
// body is proposed instead; a site manager approves (the record changes
// then, with a new ETag) or rejects; the proposer withdraws; a cataloger
// can't approve; another organization's proposal is the same 404 as a
// missing one; CSRF is required. Every person and record here is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      {
        entries: [
          { field: "rights", term: "rights" },
          { field: "note", term: "description" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  ok(await w.service.changeApprovalStep({ organizationId: w.a, actor: actorOf(w.root) }, true));
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "PUT" | "POST",
  url: string,
  as: string,
  body?: unknown,
  extra: { ifMatch?: string; csrf?: boolean } = {},
) {
  const token = tokens[as] ?? "";
  const headers: Record<string, string> = {
    origin: SAME_ORIGIN.origin,
    cookie: `${OCULUS_COOKIES.session}=${token}`,
  };
  if (method !== "GET" && extra.csrf !== false) headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  if (extra.ifMatch !== undefined) headers["if-match"] = extra.ifMatch;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await app.inject({
    method,
    url,
    headers,
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    headers: res.headers,
    json: JSON.parse(res.body === "" ? "{}" : res.body) as Record<string, unknown>,
  };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

async function publishedRecord(): Promise<{ id: string; record: Record<string, unknown> }> {
  const { id } = await makeObject(w, w.a, w.a1, "An invented proposal lantern");
  // Published with the step off, then on again (T-035a: publish only from review).
  ok(await w.service.changeApprovalStep({ organizationId: w.a, actor: actorOf(w.root) }, false));
  await publishAs(w, w.a, id);
  ok(await w.service.changeApprovalStep({ organizationId: w.a, actor: actorOf(w.root) }, true));
  const read = await call("GET", `/api/records/${id}`, "manager");
  return { id, record: read.json.record as Record<string, unknown> };
}

const withNote = (record: Record<string, unknown>, note: string) => ({
  ...record,
  fields: { ...(record.fields as Record<string, unknown>), note },
});

describe("proposed changes over HTTP (T-035b2)", () => {
  it("are proposed instead of saved, and applied when a manager approves", async () => {
    const { id, record } = await publishedRecord();
    const put = await call(
      "PUT",
      `/api/records/${id}`,
      "cataloger",
      { record: withNote(record, "Direct.") },
      {
        ifMatch: '"v2"',
      },
    );
    expect([put.status, codes(put)]).toEqual([422, ["review_required"]]);
    const proposed = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "Tin and a new wick."), reason: "Wick replaced." },
      { ifMatch: '"v2"' },
    );
    expect(proposed.status).toBe(201);
    const change = proposed.json.change as { id: string; state: string };
    expect(change.state).toBe("pending");
    const listed = await call("GET", "/api/proposals", "manager");
    expect((listed.json.changes as { id: string }[]).map((c) => c.id)).toContain(change.id);

    // A cataloger can't approve; a manager can.
    const refused = await call("POST", `/api/proposals/${change.id}/approve`, "cataloger");
    expect(refused.status).toBe(403);
    const approved = await call("POST", `/api/proposals/${change.id}/approve`, "manager", {
      reason: "Checked against the object.",
    });
    expect(approved.status).toBe(200);
    expect(approved.headers.etag).toBe('"v3"');
    expect(approved.json.change).toMatchObject({ state: "approved", appliedVersion: 3 });
    const now = await call("GET", `/api/records/${id}`, "manager");
    expect((now.json.record as { fields: { note: string } }).fields.note).toBe(
      "Tin and a new wick.",
    );
  });

  it("are rejected by a manager or withdrawn by the proposer, changing nothing", async () => {
    const { id, record } = await publishedRecord();
    const first = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "A.") },
      {
        ifMatch: '"v2"',
      },
    );
    const firstId = (first.json.change as { id: string }).id;
    expect((await call("POST", `/api/proposals/${firstId}/withdraw`, "manager")).status).toBe(403);
    const withdrawn = await call("POST", `/api/proposals/${firstId}/withdraw`, "cataloger");
    expect(withdrawn.json.change).toMatchObject({ state: "withdrawn" });
    const second = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "B.") },
      {
        ifMatch: '"v2"',
      },
    );
    const secondId = (second.json.change as { id: string }).id;
    const rejected = await call("POST", `/api/proposals/${secondId}/reject`, "manager", {
      reason: "Not so.",
    });
    expect(rejected.json.change).toMatchObject({ state: "rejected", decisionReason: "Not so." });
    expect((await call("GET", `/api/records/${id}`, "manager")).headers.etag).toBe('"v2"');
    // Decided once.
    expect(codes(await call("POST", `/api/proposals/${secondId}/approve`, "manager"))).toEqual([
      "not_pending",
    ]);
  });

  it("answers another organization's and a missing proposal alike, and needs CSRF", async () => {
    const { id, record } = await publishedRecord();
    const proposed = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "C.") },
      {
        ifMatch: '"v2"',
      },
    );
    const changeId = (proposed.json.change as { id: string }).id;
    const missing = await call("GET", `/api/proposals/${randomUUID()}`, "manager");
    const theirs = await call("GET", `/api/proposals/${changeId}`, "stranger");
    expect([missing.status, theirs.status]).toEqual([404, 404]);
    expect(theirs.json).toEqual(missing.json);
    expect((await call("POST", `/api/proposals/${changeId}/approve`, "stranger")).status).toBe(404);
    expect(
      (
        await call("POST", `/api/proposals/${changeId}/approve`, "manager", undefined, {
          csrf: false,
        })
      ).status,
    ).toBe(403);
    expect(
      (await call("POST", `/api/proposals/${changeId}/approve`, "manager", { extra: true })).status,
    ).toBe(422);
  });
});
