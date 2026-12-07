// The Collections screen over HTTP (S-310, D-341): `GET /api/collections`
// and `GET /api/collections/:id/parts`. The working site's top-level units
// with what is below them, a unit's parts, the move picker's targets;
// another site's, another organization's, a non-unit and a missing record
// all answer 404 alike; people with no catalog permission get 403; nothing
// is answered without a session. Making a collection and a part, and moving
// a unit, go through the ordinary record routes, as the screen sends them.
// Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let fonds = "";
let series = "";
let onSiteTwo = "";
let object = "";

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
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  await make("donor", w.donor, w.a);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "t-s310",
      label: "Archival description",
      appliesTo: ["archival_unit", "object"],
      fields: [
        {
          key: "scope",
          label: "Scope",
          kind: "text",
          visibility: "public",
          required: false,
          repeatable: false,
          inherited: false,
        },
      ],
    },
    { expectedVersion: 0 },
  );
  if (!saved.ok) throw new Error(JSON.stringify(saved.issues));
  const create = async (siteId: typeof w.a1, draft: Record<string, unknown>) => {
    const made = await w.service.createRecord({ ...me, siteId }, draft);
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  const unit = (title: string, level: string, parentId?: string) => ({
    kind: "archival_unit",
    title,
    level,
    templateKey: "t-s310",
    fields: {},
    ...(parentId === undefined ? {} : { parentId }),
  });
  fonds = await create(w.a1, unit("Invented Harbor records", "fonds"));
  series = await create(w.a1, unit("Invented correspondence", "series", fonds));
  await create(w.a1, unit("Invented letter", "item", series));
  onSiteTwo = await create(w.a2, unit("Invented Site Two papers", "fonds"));
  object = await create(w.a1, {
    kind: "object",
    title: "Invented lantern",
    templateKey: "t-s310",
    fields: {},
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

function headers(as: string | undefined, site: string) {
  const token = as === undefined ? undefined : (tokens[as] ?? "");
  return {
    origin: SAME_ORIGIN.origin,
    [SITE_HEADER]: site,
    ...(token === undefined
      ? {}
      : {
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        }),
  };
}

async function get(url: string, as: string | undefined, site: string) {
  const res = await app.inject({ method: "GET", url, headers: headers(as, site) });
  return { status: res.statusCode, body: res.body, json: res.json<Record<string, unknown>>() };
}

describe("GET /api/collections", () => {
  it("lists the working site's top-level units with what is below them", async () => {
    const r = await get("/api/collections", "cataloger", w.a1);
    expect(r.status).toBe(200);
    expect(r.json.next).toBeNull();
    const list = r.json.collections as {
      recordId: string;
      level: string;
      parts: number;
      below: unknown;
    }[];
    expect(list.map((c) => [c.recordId, c.level, c.parts, c.below])).toEqual([
      [fonds, "fonds", 1, { units: 1, items: 1, capped: false }],
    ]);
    expect(r.body).not.toContain(onSiteTwo);
    const found = await get("/api/collections?q=harbor&limit=5", "cataloger", w.a1);
    expect((found.json.collections as unknown[]).length).toBe(1);
    const targets = await get("/api/collections?targets=1", "cataloger", w.a1);
    expect((targets.json.collections as { recordId: string }[]).map((c) => c.recordId)).toEqual([
      series,
      fonds,
    ]);
  });

  it("refuses malformed queries", async () => {
    for (const query of ["after=-1", "after=01", "q=%20", "limit=0", "limit=51", "targets=yes"]) {
      expect((await get(`/api/collections?${query}`, "cataloger", w.a1)).status, query).toBe(400);
    }
  });

  it("answers nothing without a session, 403 without catalog permission, never another site", async () => {
    expect((await get("/api/collections", undefined, w.a1)).status).toBe(401);
    expect((await get("/api/collections", "donor", w.a1)).status).toBe(403);
    for (const who of ["other", "stranger"]) {
      const r = await get("/api/collections", who, w.a1);
      expect(r.status, who).not.toBe(200);
      expect(r.body).not.toContain(fonds);
    }
  });
});

describe("GET /api/collections/:id/parts", () => {
  it("gives the unit, its path and its parts", async () => {
    const r = await get(`/api/collections/${series}/parts`, "cataloger", w.a1);
    expect(r.status).toBe(200);
    expect((r.json.unit as { recordId: string }).recordId).toBe(series);
    expect((r.json.path as { recordId: string }[]).map((p) => p.recordId)).toEqual([fonds]);
    expect((r.json.parts as { level: string }[]).map((p) => p.level)).toEqual(["item"]);
    expect(r.json.next).toBeNull();
  });

  it("answers 404 alike for anything the person can't open here", async () => {
    const missing = await get(`/api/collections/${newRecordId()}/parts`, "cataloger", w.a1);
    expect(missing.status).toBe(404);
    for (const [id, who, site] of [
      [object, "cataloger", w.a1],
      [onSiteTwo, "cataloger", w.a1],
      [fonds, "other", w.a2],
      ["not-an-id", "cataloger", w.a1],
    ] as const) {
      const r = await get(`/api/collections/${id}/parts`, who, site);
      expect(r.status, `${id} as ${who}`).toBe(404);
      expect(r.body).toBe(missing.body);
    }
    expect((await get(`/api/collections/${fonds}/parts?after=x`, "cataloger", w.a1)).status).toBe(
      400,
    );
  });
});

describe("making and moving units through the record routes, as the screen does", () => {
  it("makes a new collection and a part, and moves the part to the top", async () => {
    const send = async (method: "POST" | "PUT", url: string, body: unknown, ifMatch?: number) => {
      const res = await app.inject({
        method,
        url,
        headers: {
          ...headers("cataloger", w.a1),
          "content-type": "application/json",
          ...(ifMatch === undefined ? {} : { "if-match": `"v${String(ifMatch)}"` }),
        },
        payload: JSON.stringify(body),
      });
      return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
    };
    const made = await send("POST", "/api/records", {
      record: {
        kind: "archival_unit",
        level: "collection",
        title: "Invented new collection",
        templateKey: "t-s310",
        fields: {},
      },
    });
    expect(made.status).toBe(201);
    const collection = (made.json.record as { id: string }).id;
    const part = await send("POST", "/api/records", {
      record: {
        kind: "archival_unit",
        level: "file",
        title: "Invented new file",
        templateKey: "t-s310",
        parentId: collection,
        fields: {},
      },
    });
    expect(part.status).toBe(201);
    const partId = (part.json.record as { id: string }).id;
    const parts = await get(`/api/collections/${collection}/parts`, "cataloger", w.a1);
    expect((parts.json.parts as { recordId: string }[]).map((p) => p.recordId)).toEqual([partId]);
    const read = await get(`/api/records/${partId}`, "cataloger", w.a1);
    const record = { ...(read.json.record as Record<string, unknown>) };
    delete record.parentId;
    const moved = await send(
      "PUT",
      `/api/records/${partId}`,
      { record },
      read.json.version as number,
    );
    expect(moved.status).toBe(200);
    const top = await get("/api/collections", "cataloger", w.a1);
    expect((top.json.collections as { recordId: string }[]).map((c) => c.recordId)).toContain(
      partId,
    );
  });
});
