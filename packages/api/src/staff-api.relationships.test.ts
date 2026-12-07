// Relationship types over the staff API (T-155b1, D-318): made and changed
// by system managers only, with versions; listed for staff; another
// organization's answer like missing ones; kinds only widen; a record link's
// relation checked when the record is saved. Every record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { insertTemplateVersion } from "@oculus/db";
import { createService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { field, fullSession, makeObject, makeWorld, ok, type World } from "./staff-api.fixtures.js";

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
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-linked",
      organizationId: w.a,
      label: "Linked",
      appliesTo: ["object"],
      fields: [field("rights", "rights"), field("related", "record_link", { repeatable: true })],
    }),
  );
  ids.print = (await makeObject(w, w.a, w.a1, "Invented print")).id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

const TYPE = {
  label: "is a copy of",
  inverseLabel: "has a copy",
  fromKinds: ["object"],
  toKinds: ["object"],
};

describe("relationship types (T-155b1)", () => {
  it("are made by system managers only, with versions, and listed for staff", async () => {
    const byCataloger = await send("/api/relationship-types/copy_of", {
      as: "cataloger",
      method: "PUT",
      headers: { "if-none-match": "*" },
      body: { type: TYPE },
    });
    expect(byCataloger.status).toBe(403);
    const made = await send("/api/relationship-types/copy_of", {
      as: "root",
      method: "PUT",
      headers: { "if-none-match": "*" },
      body: { type: TYPE },
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    expect(made.headers.etag).toBe('"v1"');
    const again = await send("/api/relationship-types/copy_of", {
      as: "root",
      method: "PUT",
      headers: { "if-none-match": "*" },
      body: { type: TYPE },
    });
    expect(again.status).toBe(412);
    const changed = await send("/api/relationship-types/copy_of", {
      as: "root",
      method: "PUT",
      headers: { "if-match": '"v1"' },
      body: { type: { ...TYPE, inverseLabel: "has copies" } },
    });
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    const narrowed = await send("/api/relationship-types/copy_of", {
      as: "root",
      method: "PUT",
      headers: { "if-match": '"v2"' },
      body: { type: { ...TYPE, inverseLabel: "has copies", toKinds: ["agent"] } },
    });
    expect(narrowed.status).toBe(422);
    expect(JSON.stringify(narrowed.json)).toContain("kinds_narrowed");
    expect(changed.headers.etag).toBe('"v2"');
    const listed = await send("/api/relationship-types", { as: "reader" });
    expect(listed.status).toBe(200);
    expect(listed.json.types).toEqual([
      {
        type: { organizationId: w.a, key: "copy_of", ...TYPE, inverseLabel: "has copies" },
        version: 2,
      },
    ]);
    // Another organization's list doesn't hold it, and its key is a missing one there.
    const theirs = await send("/api/relationship-types", { as: "bRoot" });
    expect(theirs.json.types).toEqual([]);
    const missing = await send("/api/relationship-types/copy_of", {
      as: "bRoot",
      method: "PUT",
      headers: { "if-match": '"v1"' },
      body: { type: TYPE },
    });
    expect(missing.status).toBe(404);
  });

  it("checks a link's relation when the record is saved", async () => {
    const draft = (relation: string) => ({
      record: {
        kind: "object",
        title: "Invented reprint",
        templateKey: "t-linked",
        fields: {
          rights: { uri: "http://rightsstatements.org/vocab/CNE/1.0/" },
          related: [{ recordId: at("print"), label: "Invented print", relation }],
        },
      },
    });
    const good = await send("/api/records", {
      as: "cataloger",
      method: "POST",
      body: draft("copy_of"),
      headers: { "x-oculus-site": w.a1 },
    });
    expect(good.status, JSON.stringify(good.json)).toBe(201);
    const bad = await send("/api/records", {
      as: "cataloger",
      method: "POST",
      body: draft("painted_by"),
      headers: { "x-oculus-site": w.a1 },
    });
    expect(bad.status).toBe(422);
    expect(JSON.stringify(bad.json)).toContain("unknown_relation");
  });
});
