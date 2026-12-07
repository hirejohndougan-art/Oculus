// "Duplicate this record" over the staff API (T-153a). Harness as the
// storage API's test: a
// cataloger makes rooms, boxes and container profiles with the session's
// CSRF token and the version read; readers read and scan; a box's contents
// list only records the person may see; another organization's location,
// profile and barcode answer the same 404 as missing ones. Every person,
// place and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { createService } from "@oculus/service";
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
  type World,
} from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
const at = (name: string): string => {
  const value = ids[name];
  if (value === undefined) throw new Error(`${name} isn't made yet`);
  return value;
};

interface Reply {
  status: number;
  headers: Record<string, unknown>;
  json: Record<string, unknown>;
}

async function send(
  path: string,
  s: {
    as?: string;
    method?: "GET" | "POST" | "PUT";
    body?: unknown;
    csrf?: boolean;
    headers?: Record<string, string>;
  } = {},
): Promise<Reply> {
  const method = s.method ?? "GET";
  const token = s.as === undefined ? undefined : tokens[s.as];
  const headers: Record<string, string> = { origin: ORIGIN, host: "localhost", ...s.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((s.csrf ?? method !== "GET") && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  const r = await app.inject({
    method,
    url: path,
    headers,
    ...(s.body === undefined ? {} : { payload: s.body as Record<string, unknown> }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = r.json<Record<string, unknown>>();
  } catch {
    // An empty reply.
  }
  return { status: r.statusCode, headers: r.headers, json };
}

beforeAll(async () => {
  w = await makeWorld();
  const service = createService(w.db);
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["cataloger", w.cataloger, w.a],
    ["reader", w.reader, w.a],
    ["other", w.other, w.a],
    ["donor", w.donor, w.a],
    ["bRoot", w.root, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  const lantern = await makeObject(w, w.a, w.a1, "Invented lantern");
  ids.lantern = lantern.id;
  ok(
    await w.service.saveIdentifiers(
      { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
      lantern.id as RecordId,
      { current: [{ type: "object_number", value: "INV-DUP-1", primary: true }], former: [] },
      { expectedVersion: 1 },
    ),
  );
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("duplicate a record (T-153a)", () => {
  it("makes a new draft with the same fields and none of the identifiers", async () => {
    const made = await send(`/api/records/${at("lantern")}/duplicate`, {
      as: "cataloger",
      method: "POST",
      body: {},
      headers: { "x-oculus-site": w.a1 },
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    expect(made.headers.etag).toBe('"v1"');
    const copy = made.json.record as { id: string; title: string; fields: Record<string, unknown> };
    expect(copy.id).not.toBe(at("lantern"));
    expect(copy.title).toBe("Invented lantern");
    expect(copy.fields.note).toBe("Tin.");
    expect(copy.fields.secret).toBe("Back room.");
    const read = await send(`/api/records/${copy.id}`, {
      as: "cataloger",
      headers: { "x-oculus-site": w.a1 },
    });
    expect(read.status).toBe(200);
    expect(read.json.state).toBe("draft");
    expect(JSON.stringify(read.json)).not.toContain("INV-DUP-1");
  });

  it("answers people who can't see the record like a missing one, and readers can't make one", async () => {
    for (const who of ["bRoot"]) {
      const r = await send(`/api/records/${at("lantern")}/duplicate`, {
        as: who,
        method: "POST",
        body: {},
      });
      expect(r.status).toBe(404);
    }
    const reader = await send(`/api/records/${at("lantern")}/duplicate`, {
      as: "reader",
      method: "POST",
      body: {},
      headers: { "x-oculus-site": w.a1 },
    });
    expect([403, 404]).toContain(reader.status);
    const noCsrf = await send(`/api/records/${at("lantern")}/duplicate`, {
      as: "cataloger",
      method: "POST",
      body: {},
      csrf: false,
      headers: { "x-oculus-site": w.a1 },
    });
    expect(noCsrf.status).toBe(403);
  });
});
