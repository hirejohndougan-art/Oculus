// What is due a second look, and what objects are booked for, over HTTP
// (S-634, D-694): staff only, the query read strictly, and another
// organization's records never said to be booked. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { staffApiRoutes } from "./staff-api.js";
import { fullSession, makeObject, makeWorld, ok, type World } from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";
let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let lantern = "";
let showId = "";

async function get(url: string, as?: string) {
  const r = await app.inject({
    method: "GET",
    url,
    headers: {
      origin: ORIGIN,
      host: "localhost",
      ...(as === undefined ? {} : { cookie: `${OCULUS_COOKIES.session}=${tokens[as] ?? ""}` }),
    },
  });
  return { status: r.statusCode, json: r.json<Record<string, unknown>>() };
}

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  tokens.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  lantern = (await makeObject(w, w.a, w.a1, "An invented brass lantern")).id;
  showId = ok(
    await w.service.saveExhibition(
      { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 },
      null,
      {
        number: "EX-1",
        title: "Invented railroad days",
        type: "temporary",
        status: "planned",
        opensOn: "2027-03-01",
        closesOn: "2027-06-30",
        curatorIds: [],
        objects: [{ recordId: lantern }],
      },
      { expectedVersion: 0 },
    ),
  ).exhibition.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("bookings and care due over the staff API (S-634)", () => {
  it("answers signed-in staff only", async () => {
    expect((await get("/api/care-due")).status).toBe(401);
    expect(
      (await get(`/api/bookings?recordIds=${lantern}&from=2027-03-01&to=2027-03-02`)).status,
    ).toBe(401);
  });

  it("lists what an object is booked for, less the booking being changed", async () => {
    const path = `/api/bookings?recordIds=${lantern}&from=2027-06-30&to=2027-07-02`;
    const found = await get(path, "cataloger");
    expect(found.status, JSON.stringify(found.json)).toBe(200);
    expect(found.json.bookings).toEqual([
      {
        recordId: lantern,
        kind: "exhibition",
        from: "2027-03-01",
        until: "2027-06-30",
        detail: { id: showId, number: "EX-1", title: "Invented railroad days" },
      },
    ]);
    const without = await get(`${path}&except=exhibition:${showId}`, "cataloger");
    expect(without.json).toEqual({ bookings: [] });
  });

  it("refuses a query it can't read", async () => {
    const at = "from=2027-06-30&to=2027-07-02";
    expect((await get(`/api/bookings?${at}`, "cataloger")).status).toBe(422);
    expect(
      (await get(`/api/bookings?recordIds=${lantern}&${at}&except=x`, "cataloger")).status,
    ).toBe(400);
    expect((await get(`/api/bookings?recordIds=${lantern}&from=soon`, "cataloger")).status).toBe(
      422,
    );
    expect((await get("/api/care-due?withinDays=-1", "cataloger")).status).toBe(400);
    expect((await get("/api/care-due?withinDays=999", "cataloger")).status).toBe(422);
  });

  it("answers what is due a second look, with valuations only for Finances", async () => {
    const due = await get("/api/care-due?withinDays=30", "cataloger");
    expect(due.status).toBe(200);
    expect(due.json).toMatchObject({ treatments: [], valuations: null, more: false });
  });
});
