// Making a number type public when more published records carry it than
// can be listed (S-118): the save is confirmed by the exact count, read
// under the type's lock, as a first Dublin Core mapping is (S-039). A count
// out of date asks again; only a system manager may; a list within the
// limit is still a list. Every record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { createService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeWorld,
  objectDraft,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
/** The usual service: lists up to the full limit. */
let app: FastifyInstance;
/** The same database, a service that lists at most one record. */
let small: FastifyInstance;
let token = "";
const URL = "/api/identifier-types/object_number";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  small = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: createService(w.db, { maxListedPublished: 1 }),
      log: () => undefined,
    }),
  });
  token = (await fullSession(w.db, w.root, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await small.close();
  await w.db.close();
  await w.testDb.drop();
});

async function numbered(title: string, value: string): Promise<string> {
  const ctx = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
  const made = ok(await w.service.createRecord(ctx as never, objectDraft(title)));
  ok(
    await w.service.saveIdentifiers(
      ctx as never,
      made.record.id,
      { current: [{ type: "object_number", value, primary: true }], former: [] },
      { expectedVersion: 1 },
    ),
  );
  ok(await w.service.publish(ctx as never, made.record.id, { expectedVersion: 2 }));
  return made.record.id;
}

async function call(
  on: FastifyInstance,
  method: "GET" | "PUT",
  url: string,
  options: { body?: unknown; tag?: string; as?: string } = {},
) {
  const session = options.as ?? token;
  const res = await on.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${session}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(session) ?? "" }),
      ...(options.tag === undefined ? {} : { "if-match": `"t-${options.tag}"` }),
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(options.body === undefined ? {} : { payload: JSON.stringify(options.body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

async function tagOf(): Promise<string> {
  const list = await call(app, "GET", "/api/identifier-types");
  const entry = (list.json.identifierTypes as { type: { key: string }; tag: string }[]).find(
    (t) => t.type.key === "object_number",
  );
  return entry?.tag ?? "";
}

describe("making a number type public past the list's limit (S-118)", () => {
  it("is confirmed by its exact count, asked again when the count is out of date", async () => {
    const first = await numbered("An invented numbered kettle", "INV-0001");
    const second = await numbered("An invented numbered jug", "INV-0002");
    const tag = await tagOf();
    const body = {
      identifierType: { label: "Object number", uniqueness: "all_time", public: true },
    };
    const put = (extra: Record<string, unknown> = {}, on = small) =>
      call(on, "PUT", URL, { tag, body: { ...body, ...extra } });

    // Two published records carry it; this service lists at most one.
    const asked = await put();
    expect(asked.status).toBe(409);
    expect(asked.json.error).toBe("confirmation_required");
    const issues = asked.json.issues as { code: string; path: unknown[]; message: string }[];
    expect(issues.map((i) => i.code)).toEqual(["publishes_records", "published_records_counted"]);
    expect(issues[0]?.path).toEqual(["confirmPublishedCount"]);
    expect(issues[0]?.message).toContain("2 published records, too many to list");
    expect(issues[1]?.path).toEqual(["publishedRecordCount", 2]);
    // No list: the records aren't named one by one.
    const text = JSON.stringify(asked.json);
    expect(text).not.toContain("published_record_affected");
    expect(text).not.toContain(first);
    expect(text).not.toContain(second);

    // A plain "yes" doesn't confirm a count; nor does the wrong number.
    for (const extra of [{ confirmPublished: true }, { confirmPublishedCount: 1 }]) {
      const again = await put(extra);
      expect([JSON.stringify(extra), again.status, codes(again)]).toEqual([
        JSON.stringify(extra),
        409,
        ["publishes_records", "published_records_counted"],
      ]);
    }
    for (const bad of ["2", -1, 1.5, null]) {
      const refused = await put({ confirmPublishedCount: bad });
      expect([bad, refused.status]).toEqual([bad, 422]);
    }

    // The right number goes on to the change's own confirmation, then saves.
    const counted = await put({ confirmPublishedCount: 2 });
    expect(counted.status).toBe(409);
    expect(codes(counted)).not.toContain("publishes_records");
    const confirm = ((counted.json.issues ?? []) as { path: string[] }[]).map((i) => ({
      code: i.path[1],
      key: i.path[2],
    }));
    // A record published meanwhile: the count confirmed is out of date, so it asks again.
    await numbered("An invented numbered ewer", "INV-0003");
    const stale = await put({ confirm, confirmPublishedCount: 2 });
    expect(stale.status).toBe(409);
    expect(
      (stale.json.issues as { code: string; path: unknown[] }[]).find(
        (i) => i.code === "published_records_counted",
      )?.path,
    ).toEqual(["publishedRecordCount", 3]);
    const saved = await put({ confirm, confirmPublishedCount: 3 });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect((saved.json.type as { public?: boolean }).public).toBe(true);
    // Nothing was listed, so nothing is answered as listed.
    expect(saved.json.publishedRecords).toEqual([]);
  });

  it("confirms a rename of the public type by count too, and still lists the records when they fit", async () => {
    // Public now, with three published holders. A new name shows on every one
    // of them, and past the limit it was refused outright (`too_many_records`).
    const tag = await tagOf();
    const body = {
      identifierType: { label: "Object number (renamed)", uniqueness: "all_time", public: true },
    };
    const asked = await call(small, "PUT", URL, { tag, body });
    expect(asked.status).toBe(409);
    expect(codes(asked)).toEqual(["publishes_records", "published_records_counted"]);
    expect(JSON.stringify(asked.json)).not.toContain("too_many_records");
    let reply = await call(small, "PUT", URL, { tag, body: { ...body, confirmPublishedCount: 3 } });
    if (reply.status === 409) {
      // The change's own question, if core has one for it.
      expect(codes(reply)).not.toContain("publishes_records");
      const confirm = ((reply.json.issues ?? []) as { path: string[] }[]).map((i) => ({
        code: i.path[1],
        key: i.path[2],
      }));
      reply = await call(small, "PUT", URL, {
        tag,
        body: { ...body, confirm, confirmPublishedCount: 3 },
      });
    }
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    expect((reply.json.type as { label?: string }).label).toBe("Object number (renamed)");

    // Through a service that can list them: a list, as before, never a count.
    const listed = await call(app, "PUT", URL, {
      tag: (reply.json.tag as string | undefined) ?? "",
      body: { identifierType: { label: "Object number", uniqueness: "all_time", public: true } },
    });
    expect(listed.status).toBe(409);
    expect(codes(listed).filter((c) => c === "published_record_affected")).toHaveLength(3);
    expect(codes(listed)).not.toContain("published_records_counted");
    // And a count sent where a list is asked confirms nothing.
    const wrongKind = await call(app, "PUT", URL, {
      tag: (reply.json.tag as string | undefined) ?? "",
      body: {
        identifierType: { label: "Object number", uniqueness: "all_time", public: true },
        confirmPublishedCount: 3,
      },
    });
    expect(wrongKind.status).toBe(409);
    expect(codes(wrongKind)).toContain("publishes_records");
  });

  it("is a system manager's to confirm: anyone else is refused before any count is given", async () => {
    const cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
    const tag = await tagOf();
    const refused = await call(small, "PUT", URL, {
      tag,
      as: cataloger,
      body: {
        identifierType: { label: "Object number", uniqueness: "all_time", public: true },
        confirmPublishedCount: 3,
      },
    });
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.json)).not.toContain("published");
  });
});
