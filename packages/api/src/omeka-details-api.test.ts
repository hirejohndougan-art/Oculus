// The Omeka details in staff notes over HTTP (S-183, D-281):
// `GET`/`POST /api/templates/:key/omeka-details`. Only a system manager plans
// or moves; the plan writes nothing; the move starts from the plan's version
// and leaves every other line of a note staff-only. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
let recordId = "";
const tokens: Record<string, string> = {};
const NOTES = "Identifier: DS99X0001\nFormat: Photograph\nAn invented private remark.";

const field = (key: string, kind: string, visibility: "public" | "staff") => ({
  key,
  label: key,
  kind,
  visibility,
  required: false,
  repeatable: false,
  inherited: false,
});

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
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "item",
      label: "Item",
      appliesTo: ["object"],
      fields: [field("rights", "rights", "public"), field("staff_notes", "long_text", "staff")],
    },
    { expectedVersion: 0 },
  );
  if (!saved.ok) throw new Error(JSON.stringify(saved.issues));
  const mapped = await w.service.saveDublinCoreMapping(
    me,
    "item",
    { entries: [{ field: "rights", term: "rights" }] },
    { expectedVersion: 0 },
  );
  if (!mapped.ok) throw new Error(JSON.stringify(mapped.issues));
  const made = await w.service.createRecord(
    { ...me, siteId: w.a1 },
    {
      kind: "object",
      title: "An invented photograph",
      templateKey: "item",
      fields: { staff_notes: NOTES },
    },
  );
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  recordId = made.value.record.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "POST", url: string, as: string, body?: unknown) {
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
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const URL_ITEM = "/api/templates/item/omeka-details";
const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

describe("the Omeka details over HTTP (S-183)", () => {
  it("only a system manager plans or moves", async () => {
    for (const who of ["manager", "cataloger"]) {
      expect((await call("GET", URL_ITEM, who)).status).toBe(403);
      const moved = await call("POST", URL_ITEM, who, { expectedTemplateVersion: 1, records: [] });
      expect(moved.status).toBe(403);
    }
  });

  it("plans without writing, then moves from the plan's version", async () => {
    const plan = await call("GET", URL_ITEM, "root");
    expect(plan.status).toBe(200);
    expect(plan.json.templateVersion).toBe(1);
    expect(plan.json.fieldsToAdd).toHaveLength(9);
    expect((plan.json.records as { recordId: string }[]).map((r) => r.recordId)).toEqual([
      recordId,
    ]);
    expect(
      codes(await call("POST", URL_ITEM, "root", { expectedTemplateVersion: 7, records: [] })),
    ).toEqual(["version_conflict"]);
    expect((await call("POST", URL_ITEM, "root", { other: 1 })).status).toBe(422);
    const records = (plan.json.records as { recordId: string; version: number }[]).map((r) => ({
      recordId: r.recordId,
      version: r.version,
    }));
    const moved = await call("POST", URL_ITEM, "root", { expectedTemplateVersion: 1, records });
    expect(moved.status).toBe(200);
    expect(moved.json.records).toEqual([
      { recordId, outcome: "saved", fields: ["identifier", "format"] },
    ]);
    const read = await w.service.readRecord(
      { organizationId: w.a, actor: `user:${w.root}` },
      recordId as never,
    );
    if (!read.ok) throw new Error("unread");
    expect(read.value.record.fields).toMatchObject({
      identifier: ["DS99X0001"],
      format: ["Photograph"],
      staff_notes: "An invented private remark.",
    });
  });
});
