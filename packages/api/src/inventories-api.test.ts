// Inventory checks over HTTP (T-148a, D-501): start one of a place, mark
// records found, elsewhere and missing, finish it (confirmed, at the version
// read), see what is flagged missing; a reader looks but doesn't change; an
// inventory another organization's person asks for is 404; CSRF is required.
// Every person, place and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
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
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("stranger", w.stranger, w.b);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

/** The parts of a reply these tests read. */
interface Inv {
  inventory: {
    id: string;
    version: number;
    state: string;
    movesApplied: boolean;
    entries: unknown[];
    counts: Record<string, number>;
  };
  inventories: { id: string }[];
  missing: { recordId: string }[];
  issues?: { code: string }[];
}

async function call(
  method: "GET" | "POST",
  url: string,
  as: string,
  body?: unknown,
  { csrf = true }: { csrf?: boolean } = {},
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: as === "stranger" ? w.b1 : w.a1,
      ...(csrf && method !== "GET" ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    json: (res.body === "" ? {} : res.json<Inv>()) as Inv,
  };
}

const codes = (r: { json: Inv }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

async function room(name: string): Promise<string> {
  return ok(
    await w.service.saveStorageLocation(
      { organizationId: w.a, actor: actorOf(w.root) },
      null,
      { siteId: w.a1, kind: "storage", name, level: 0 },
      { expectedVersion: 0 },
    ),
  ).location.id;
}

async function placed(title: string, locationId: string): Promise<string> {
  const made = await makeObject(w, w.a, w.a1, title);
  ok(
    await w.service.recordMove(
      { organizationId: w.a, actor: actorOf(w.root) },
      { recordId: made.id, locationId, movedOn: "2026-12-01", reason: "placement" },
    ),
  );
  return made.id;
}

describe("inventory checks over the staff API (T-148a)", () => {
  it("starts, marks, finishes and flags what is missing", async () => {
    const a = await room("Invented Room A");
    const b = await room("Invented Room B");
    const jug = await placed("Invented jug", a);
    const bowl = await placed("Invented bowl", a);
    const lamp = await placed("Invented lamp", a);

    const started = await call("POST", "/api/inventories", "cataloger", {
      siteId: w.a1,
      name: "Room A",
      scope: { kind: "location", locationId: a },
    });
    expect(started.status, JSON.stringify(started.json)).toBe(201);
    const id = started.json.inventory.id;
    expect(started.json.inventory.entries).toHaveLength(3);

    const mark = (body: unknown, as = "cataloger") =>
      call("POST", `/api/inventories/${id}/marks`, as, body);
    expect((await mark({ recordId: jug, action: "found", locationId: a })).status).toBe(200);
    const moved = await mark({ recordId: bowl, action: "found", locationId: b });
    expect(moved.json.inventory.counts).toEqual({
      pending: 1,
      in_place: 1,
      elsewhere: 1,
      missing: 0,
    });

    // A reader looks, but may not mark or start.
    expect((await call("GET", `/api/inventories/${id}`, "reader")).status).toBe(200);
    expect((await mark({ recordId: lamp, action: "missing" }, "reader")).status).toBe(403);
    // CSRF is required.
    expect(
      (
        await call(
          "POST",
          `/api/inventories/${id}/marks`,
          "cataloger",
          { recordId: lamp, action: "missing" },
          { csrf: false },
        )
      ).status,
    ).toBe(403);
    // Finishing needs the confirmation and the version read.
    const finish = (body: unknown) =>
      call("POST", `/api/inventories/${id}/finish`, "cataloger", body);
    expect(codes(await finish({ expectedVersion: moved.json.inventory.version }))).toEqual([
      "confirmation_needed",
    ]);
    const done = await finish({
      expectedVersion: moved.json.inventory.version,
      confirm: true,
      applyMoves: true,
    });
    expect(done.status, JSON.stringify(done.json)).toBe(200);
    expect(done.json.inventory).toMatchObject({ state: "finished", movesApplied: true });
    expect(done.json.inventory.counts).toEqual({
      pending: 0,
      in_place: 1,
      elsewhere: 1,
      missing: 1,
    });

    const flagged = await call("GET", "/api/missing-records", "reader");
    expect(flagged.json.missing.map((m) => m.recordId)).toEqual([lamp]);
    const one = await call("GET", `/api/missing-records?record=${jug}`, "reader");
    expect(one.json.missing).toEqual([]);
    const list = await call("GET", "/api/inventories", "reader");
    expect(list.json.inventories.map((i) => i.id)).toContain(id);
  });

  it("marks one item missing and found, and lists it to print (S-3210, S-3220)", async () => {
    const a = await room("Invented Room D");
    const clock = await placed("Invented clock", a);
    const url = `/api/missing-records?record=${clock}`;
    expect((await call("GET", url, "cataloger")).json).toEqual({ missing: [], mayMark: true });
    expect((await call("GET", url, "reader")).json).toEqual({ missing: [], mayMark: false });
    const mark = (as: string, body: unknown, options = {}) =>
      call("POST", "/api/missing-records", as, body, options);
    const missing = { recordId: clock, missing: true, note: "Gone from its hook" };
    expect((await mark("reader", missing)).status).toBe(403);
    expect((await mark("cataloger", missing, { csrf: false })).status).toBe(403);
    expect((await mark("stranger", missing)).status).not.toBe(200);
    expect((await mark("cataloger", { ...missing, by: "me" })).status).toBe(422);
    const marked = await mark("cataloger", missing);
    expect(marked.status, JSON.stringify(marked.json)).toBe(200);
    expect(marked.json).toMatchObject({
      missing: [{ recordId: clock, note: "Gone from its hook", inventoryId: null }],
      mayMark: true,
    });
    const details = await call("GET", "/api/missing-records?details=1", "reader");
    expect(details.json.missing.find((m) => m.recordId === clock)).toMatchObject({
      title: "Invented clock",
      number: "",
      picture: null,
      expectedLabel: "Invented Room D",
    });
    expect((await mark("cataloger", { recordId: clock, missing: false })).json).toEqual({
      missing: [],
      mayMark: true,
    });
  });

  it("answers 404 to someone from another organization, and refuses unknown keys", async () => {
    const a = await room("Invented Room C");
    await placed("Invented plate", a);
    const started = await call("POST", "/api/inventories", "cataloger", {
      siteId: w.a1,
      name: "Room C",
      scope: { kind: "location", locationId: a },
    });
    const id = started.json.inventory.id;
    expect((await call("GET", `/api/inventories/${id}`, "stranger")).status).toBe(404);
    expect((await call("GET", "/api/inventories", "stranger")).json.inventories).toEqual([]);
    const extra = await call("POST", "/api/inventories", "cataloger", {
      siteId: w.a1,
      name: "x",
      scope: { kind: "site" },
      more: 1,
    });
    expect(extra.status).toBe(422);
  });
});
