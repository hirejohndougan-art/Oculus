// People tagged in a photo over HTTP (T-195, D-471): staff who may edit
// the photo add, change and remove tags; readers list them; a tag or
// record out of sight answers 404. Every person and record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import { sql } from "@oculus/db";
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
  const made = await w.service.createRecord(ctx, {
    kind: "archival_unit",
    level: "collection",
    title: "Invented reunion",
    templateKey: "t-unit",
    fields: {},
  });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  unit = made.value.record.id;
  const scan = await w.service.createRecord(ctx, {
    kind: "digital_asset",
    title: "Invented reunion scan",
    templateKey: "t-asset",
    mediaType: "image/png",
    represents: unit as never,
    fields: {},
  });
  if (!scan.ok) throw new Error(JSON.stringify(scan.issues));
  fileId = newRecordId();
  await w.db.execute(sql`
    INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
      media_type, original_name, created_by, created_at)
    VALUES (${w.a}::uuid, ${fileId}::uuid, ${scan.value.record.id}::uuid, ${"d".repeat(64)},
      10, 'image/png', 'reunion.png', ${`user:${w.root}`}, date_trunc('milliseconds', now()))`);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "PUT" | "DELETE", url: string, as: string, body?: unknown) {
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

describe("photo tags over HTTP (T-195)", () => {
  it("adds, lists, changes and removes a tag", async () => {
    const id = newRecordId();
    const tag = {
      fileId,
      region: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      unidentified: true,
      note: "girl in the front row",
      staffOnly: false,
    };
    const made = await call("PUT", `/api/photo-tags/${id}`, "cataloger", {
      tag,
      expectedVersion: 0,
    });
    expect(made.status).toBe(201);
    expect(
      (await call("PUT", `/api/photo-tags/${newRecordId()}`, "reader", { tag, expectedVersion: 0 }))
        .status,
    ).toBe(403);
    const listed = await call("GET", `/api/records/${unit}/photo-tags`, "reader");
    expect(listed.status).toBe(200);
    expect((listed.json.tags as { note: string }[]).map((t) => t.note)).toEqual([
      "girl in the front row",
    ]);
    const changed = await call("PUT", `/api/photo-tags/${id}`, "cataloger", {
      tag: { ...tag, unidentified: undefined, name: "Invented Edna" },
      expectedVersion: 1,
    });
    expect(changed.status).toBe(200);
    expect((await call("DELETE", `/api/photo-tags/${id}?version=1`, "cataloger")).status).toBe(412);
    expect((await call("DELETE", `/api/photo-tags/${id}?version=2`, "cataloger")).status).toBe(204);
    expect((await call("DELETE", `/api/photo-tags/${id}?version=3`, "cataloger")).status).toBe(404);
  });

  it("lists the photos with unidentified people, on the sites the reader sees (T-195c2)", async () => {
    const id = newRecordId();
    const tag = {
      fileId,
      region: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      unidentified: true,
      staffOnly: false,
    };
    expect(
      (await call("PUT", `/api/photo-tags/${id}`, "cataloger", { tag, expectedVersion: 0 })).status,
    ).toBe(201);
    const listed = await call("GET", "/api/photo-tags/unidentified?limit=10", "reader");
    expect(listed.status).toBe(200);
    expect(listed.json.records).toEqual([
      expect.objectContaining({ title: "Invented reunion scan", itemId: unit, unidentified: 1 }),
    ]);
    // Another site's cataloger sees none of the first site's photos.
    const other = await call("GET", "/api/photo-tags/unidentified", "other");
    expect(other.status).toBe(200);
    expect(other.json.records).toEqual([]);
    expect((await call("GET", "/api/photo-tags/unidentified?limit=0", "reader")).status).toBe(400);
    const people = await call("GET", "/api/photo-tags/people-without-photos", "reader");
    expect(people.status).toBe(200);
    expect(Array.isArray(people.json.records)).toBe(true);
    expect((await call("DELETE", `/api/photo-tags/${id}?version=1`, "cataloger")).status).toBe(204);
  });

  it("answers 404 for a record out of sight", async () => {
    expect((await call("GET", `/api/records/${unit}/photo-tags`, "other")).status).toBe(404);
  });
});
