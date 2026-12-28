// The pictures on an authority's card over HTTP (S-2880, D-1440): a reader
// lists them, a cataloger chooses the main one, and someone of another site
// gets a missing record's answer. Every person and picture is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import { insertTemplateVersion, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let person = "";
let fileId = "";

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
  await make("other", w.other, w.a);
  const ctx = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
  const template = await insertTemplateVersion(w.db, {
    key: "t-agent",
    organizationId: w.a,
    label: "Invented people",
    appliesTo: ["agent"],
    fields: [
      {
        key: "note",
        label: "Note",
        kind: "text",
        required: false,
        repeatable: false,
        visibility: "staff",
        inherited: false,
      },
    ],
  });
  if (!template.ok) throw new Error(JSON.stringify(template.issues));
  const made = await w.service.createRecord(ctx, {
    kind: "agent",
    agentType: "person",
    title: "Invented, Edna",
    templateKey: "t-agent",
    fields: {},
  });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  person = made.value.record.id;
  const scan = await w.service.createRecord(ctx, {
    kind: "digital_asset",
    title: "Invented portrait",
    templateKey: "t-asset",
    mediaType: "image/png",
    represents: person as never,
    fields: {},
  });
  if (!scan.ok) throw new Error(JSON.stringify(scan.issues));
  fileId = newRecordId();
  await w.db.execute(sql`
    INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
      media_type, original_name, created_by, created_at)
    VALUES (${w.a}::uuid, ${fileId}::uuid, ${scan.value.record.id}::uuid, ${"d".repeat(64)},
      10, 'image/png', 'portrait.png', ${`user:${w.root}`}, date_trunc('milliseconds', now()))`);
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
      cookie: `${OCULUS_COOKIES.session}=${token}`,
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

describe("the pictures on a card over HTTP (S-2880)", () => {
  it("are listed, and the main one chosen", async () => {
    const url = `/api/authorities/${person}`;
    const listed = await call("GET", `${url}/photos`, "reader");
    expect(listed.status).toBe(200);
    expect(listed.json).toMatchObject({
      canChange: false,
      more: false,
      main: { fileId, chosen: false },
      photos: [{ fileId, title: "Invented portrait", source: "own" }],
    });
    const part = { x: 0, y: 0, w: 0.5, h: 0.5 };
    const body = { fileId, part };
    expect((await call("PUT", `${url}/main-picture`, "reader", body)).status).toBe(403);
    expect((await call("PUT", `${url}/main-picture`, "other", body)).status).toBe(404);
    expect((await call("GET", `${url}/photos`, "other")).status).toBe(404);
    const chosen = await call("PUT", `${url}/main-picture`, "cataloger", body);
    expect(chosen.status).toBe(200);
    expect(chosen.json).toMatchObject({ canChange: true, main: { fileId, chosen: true, part } });
    expect((await call("PUT", `${url}/main-picture`, "cataloger", { fileId })).json).toMatchObject({
      main: { fileId, chosen: true },
    });
    const wrong = { fileId, part: { ...part, w: 9 } };
    expect((await call("PUT", `${url}/main-picture`, "cataloger", wrong)).status).toBe(422);
    expect(
      (await call("PUT", `${url}/main-picture`, "cataloger", { ...body, by: "me" })).status,
    ).toBe(422);
  });
});
