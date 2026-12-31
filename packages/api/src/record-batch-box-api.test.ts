// Batch moving a set's records into a box or out of one over HTTP
// (T-147c2b, D-357): each record the person may see is moved through the
// ordinary storage move (a rehousing), into the box from anywhere else, or
// from the box itself to a chosen place. A place that isn't a container,
// another organization's, or missing answers alike; a reader moves
// nothing; a set of another organization is 404; CSRF is required. Every
// person, place and record here is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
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
  await make("manager", w.manager, w.a);
  await make("reader", w.reader, w.a);
  await make("stranger", w.stranger, w.b);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  url: string,
  as: string,
  body: unknown,
  {
    site = w.a1,
    csrf = true,
    method = "POST",
  }: { site?: string; csrf?: boolean; method?: "PUT" | "POST" } = {},
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: site,
      ...(csrf ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
      "content-type": "application/json",
    },
    payload: JSON.stringify(body),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

interface Row {
  id: string;
  title: string;
  applies: boolean;
  editable: boolean;
  now: string | null;
}
interface Result {
  id: string;
  outcome: string;
  moveId?: string;
  issues?: { code: string }[];
}

const root = (org = w.a) => ({ organizationId: org, actor: actorOf(w.root) });

async function makeSet(as: string, recordIds: string[]): Promise<string> {
  const id = randomUUID();
  const made = await call(
    `/api/sets/${id}`,
    as,
    { name: "Invented boxes to fill", shared: false, contents: { recordIds }, expectedVersion: 0 },
    { method: "PUT" },
  );
  expect(made.status).toBe(201);
  return id;
}

async function place(name: string, extra: Record<string, unknown> = {}, org = w.a) {
  return ok(
    await w.service.saveStorageLocation(
      root(org),
      null,
      { siteId: org === w.b ? w.b1 : w.a1, kind: "storage", name, level: 0, ...extra },
      { expectedVersion: 0 },
    ),
  ).location.id as string;
}

const box = (name: string, parentId: string) =>
  place(name, { level: 2, parentId, container: true, containerType: "Box", indicator: name });

async function moveTo(recordId: string, locationId: string, extra: Record<string, unknown> = {}) {
  ok(
    await w.service.recordMove(root(), {
      recordId,
      locationId,
      movedOn: "2026-11-01",
      reason: "placement",
      ...extra,
    }),
  );
}

const whereIs = async (id: string) =>
  ok(await w.service.recordStorage(root(), id as RecordId)).whereabouts?.current.id;

describe("batch moving into a box (T-147c2b)", () => {
  it("previews where each record is, and moves each one not in the box yet into it", async () => {
    const room = await place("Invented Box Room");
    const b = await box("Box 21", room);
    const one = (await makeObject(w, w.a, w.a1, "Invented placed lantern")).id;
    const two = (await makeObject(w, w.a, w.a1, "Invented unplaced lantern")).id;
    const three = (await makeObject(w, w.a, w.a1, "Invented boxed lantern")).id;
    const away = (await makeObject(w, w.a, w.a2, "Invented Site Two lantern")).id;
    await moveTo(one, room);
    await moveTo(three, b);
    const setId = await makeSet("cataloger", [one, two, three, away]);

    const preview = await call(`/api/sets/${setId}/batch-box/preview`, "cataloger", {
      action: "into",
      containerId: b,
    });
    expect(preview.status).toBe(200);
    const rows = preview.json.rows as Row[];
    expect(rows.map((r) => r.id)).toEqual([one, two, three]);
    expect(rows.map((r) => r.applies)).toEqual([true, true, false]);
    expect(rows.map((r) => r.now)).toEqual([
      "Invented Box Room",
      null,
      "Invented Box Room › Box 21",
    ]);
    expect(JSON.stringify(preview.json)).not.toContain("Site Two");

    const applied = await call(`/api/sets/${setId}/batch-box/apply`, "cataloger", {
      action: "into",
      containerId: b,
      movedOn: "2026-12-07",
      position: "Folder 3",
      records: [one, two, three, away],
      reason: "Rehoused after the flood",
    });
    expect(applied.status).toBe(200);
    const results = applied.json.results as Result[];
    expect(results.map((r) => r.outcome)).toEqual(["moved", "moved", "unchanged", "refused"]);
    expect(results[3]?.issues?.map((i) => i.code)).toEqual(["not_in_set"]);
    expect(await whereIs(one)).toBe(b);
    expect(await whereIs(two)).toBe(b);
    expect(await whereIs(away)).toBeUndefined();
    const history = ok(await w.service.recordStorage(root(), one as RecordId)).history;
    const last = history[history.length - 1];
    expect(last?.reason).toBe("rehousing");
    expect(last?.position).toBe("Folder 3");
    expect(last?.note).toContain("Batch move of the set");
  });

  it("moves out only the records in the box itself, to the place chosen", async () => {
    const room = await place("Invented Out Room");
    const b = await box("Box 22", room);
    const one = (await makeObject(w, w.a, w.a1, "Invented lantern to take out")).id;
    const two = (await makeObject(w, w.a, w.a1, "Invented lantern on the shelf")).id;
    await moveTo(one, b);
    await moveTo(two, room);
    const setId = await makeSet("cataloger", [one, two]);
    const preview = await call(`/api/sets/${setId}/batch-box/preview`, "cataloger", {
      action: "out",
      containerId: b,
    });
    expect((preview.json.rows as Row[]).map((r) => r.applies)).toEqual([true, false]);
    const noPlace = await call(`/api/sets/${setId}/batch-box/apply`, "cataloger", {
      action: "out",
      containerId: b,
      movedOn: "2026-12-07",
      records: [one, two],
    });
    expect(codes(noPlace)).toEqual(["unknown_location"]);
    const intoItself = await call(`/api/sets/${setId}/batch-box/apply`, "cataloger", {
      action: "out",
      containerId: b,
      to: b,
      movedOn: "2026-12-07",
      records: [one, two],
    });
    expect(codes(intoItself)).toEqual(["unknown_location"]);
    const applied = await call(`/api/sets/${setId}/batch-box/apply`, "cataloger", {
      action: "out",
      containerId: b,
      to: room,
      movedOn: "2026-12-07",
      records: [one, two],
    });
    expect((applied.json.results as Result[]).map((r) => r.outcome)).toEqual([
      "moved",
      "unchanged",
    ]);
    expect(await whereIs(one)).toBe(room);
  });

  it("answers a place that isn't a box, another organization's or none alike, and refuses what isn't a batch", async () => {
    const room = await place("Invented Plain Room");
    const b = await box("Box 23", room);
    const foreignRoom = await place("Invented other society room", {}, w.b);
    const foreignBox = await place(
      "Box 99",
      { level: 2, parentId: foreignRoom, container: true, containerType: "Box", indicator: "99" },
      w.b,
    );
    const one = (await makeObject(w, w.a, w.a1, "Invented lantern kept still")).id;
    const setId = await makeSet("cataloger", [one]);
    for (const containerId of [room, foreignBox, randomUUID(), 7]) {
      const preview = await call(`/api/sets/${setId}/batch-box/preview`, "cataloger", {
        action: "into",
        containerId,
      });
      expect(codes(preview)).toEqual(["unknown_container"]);
      const apply = await call(`/api/sets/${setId}/batch-box/apply`, "cataloger", {
        action: "into",
        containerId,
        movedOn: "2026-12-07",
        records: [one],
      });
      expect(codes(apply)).toEqual(["unknown_container"]);
    }
    const toForeign = await call(`/api/sets/${setId}/batch-box/apply`, "cataloger", {
      action: "out",
      containerId: b,
      to: foreignRoom,
      movedOn: "2026-12-07",
      records: [one],
    });
    expect(codes(toForeign)).toEqual(["unknown_location"]);
    const base = { action: "into", containerId: b, movedOn: "2026-12-07", records: [one] };
    for (const [body, code] of [
      [{ ...base, movedOn: "7 December" }, "invalid_day"],
      [{ ...base, records: [one, one] }, "invalid_records"],
      [{ ...base, records: [] }, "invalid_records"],
      [{ ...base, action: "under" }, "invalid_action"],
      [{ ...base, to: room }, "unknown_property"],
      [{ ...base, locationId: room }, "unknown_property"],
      [{ ...base, action: "out", to: room, position: "Folder 1" }, "unknown_property"],
      [{ ...base, reason: "two\nlines" }, "invalid_reason"],
    ] as const) {
      expect(codes(await call(`/api/sets/${setId}/batch-box/apply`, "cataloger", body))).toEqual([
        code,
      ]);
    }
    const outsider = await call(
      `/api/sets/${setId}/batch-box/preview`,
      "stranger",
      { action: "into", containerId: foreignBox },
      { site: w.b1 },
    );
    expect(outsider.status).toBe(404);
    const noCsrf = await call(`/api/sets/${setId}/batch-box/apply`, "cataloger", base, {
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
    expect(await whereIs(one)).toBeUndefined();
  });

  it("shows a read-only reader where records are but moves none of them", async () => {
    const room = await place("Invented Reading Room");
    const b = await box("Box 24", room);
    const one = (await makeObject(w, w.a, w.a1, "Invented lantern for the reader")).id;
    const setId = await makeSet("reader", [one]);
    const preview = await call(`/api/sets/${setId}/batch-box/preview`, "reader", {
      action: "into",
      containerId: b,
    });
    expect((preview.json.rows as Row[])[0]?.editable).toBe(false);
    const applied = await call(`/api/sets/${setId}/batch-box/apply`, "reader", {
      action: "into",
      containerId: b,
      movedOn: "2026-12-07",
      records: [one],
    });
    expect((applied.json.results as Result[])[0]?.outcome).toBe("refused");
    expect(await whereIs(one)).toBeUndefined();
  });

  it("leaves records inside the box, away or moved later alone (review)", async () => {
    const room = await place("Invented Review Room");
    const b = await box("Box 25", room);
    const folder = await place("Folder 1", {
      level: 3,
      parentId: b,
      container: true,
      containerType: "Folder",
      indicator: "1",
    });
    const lab = await place("Invented Conservation Lab");
    const inFolder = (await makeObject(w, w.a, w.a1, "Invented lantern in a folder")).id;
    const away = (await makeObject(w, w.a, w.a1, "Invented lantern at the lab")).id;
    const later = (await makeObject(w, w.a, w.a1, "Invented lantern moved later")).id;
    await moveTo(inFolder, folder);
    await moveTo(away, room);
    await moveTo(away, lab, {
      movedOn: "2026-11-02",
      reason: "conservation",
      expectedReturnOn: "2027-01-01",
    });
    await moveTo(later, room, { movedOn: "2026-11-20" });
    const setId = await makeSet("cataloger", [inFolder, away, later]);
    const preview = await call(`/api/sets/${setId}/batch-box/preview`, "cataloger", {
      action: "into",
      containerId: b,
    });
    const rows = preview.json.rows as (Row & { away: boolean })[];
    expect(rows.map((r) => r.applies)).toEqual([false, false, true]);
    expect(rows.map((r) => r.away)).toEqual([false, true, false]);
    const applied = await call(`/api/sets/${setId}/batch-box/apply`, "cataloger", {
      action: "into",
      containerId: b,
      movedOn: "2026-11-10",
      records: [inFolder, away, later],
    });
    const results = applied.json.results as Result[];
    expect(results.map((r) => r.outcome)).toEqual(["unchanged", "refused", "refused"]);
    expect(results.map((r) => r.issues?.[0]?.code)).toEqual([
      undefined,
      "away",
      "before_last_move",
    ]);
    expect(await whereIs(inFolder)).toBe(folder);
    expect(await whereIs(away)).toBe(lab);
    expect(await whereIs(later)).toBe(room);
  });

  it("answers a wrong container even when the person sees none of the set's records (S-355)", async () => {
    const room = await place("Invented Empty Page Room");
    const away = (await makeObject(w, w.a, w.a2, "Invented Site Two jar")).id;
    const setId = await makeSet("cataloger", [away]);
    const preview = await call(`/api/sets/${setId}/batch-box/preview`, "cataloger", {
      action: "into",
      containerId: room,
    });
    expect(codes(preview)).toEqual(["unknown_container"]);
  });
});
