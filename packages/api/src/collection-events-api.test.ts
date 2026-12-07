// Collection management events (T-159a, D-331) through the service and over
// HTTP: added by people who may edit the record, read by people who may view
// it; another site's, another organization's and a missing record answer
// 404 alike; a corrected event names an earlier one of the same record; who
// did it is an agent record; never a future day; a record with events, or
// an agent named by one, isn't deleted. Everything is invented.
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
let box = "";
let onTwo = "";
let archivist = "";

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
  await make("stranger", w.stranger, w.b);
  await make("donor", w.donor, w.a);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "t-ev",
      label: "Any",
      appliesTo: ["object", "agent"],
      fields: [
        {
          key: "note",
          label: "Note",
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
    const made = await w.service.createRecord(
      { ...me, siteId },
      { templateKey: "t-ev", fields: {}, ...draft },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  box = await create(w.a1, { kind: "object", title: "Invented box of letters" });
  onTwo = await create(w.a2, { kind: "object", title: "Invented other-site box" });
  archivist = await create(w.a1, {
    kind: "agent",
    agentType: "person",
    title: "Invented Archivist",
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "POST", url: string, as: string | undefined, body?: unknown) {
  const token = as === undefined ? undefined : (tokens[as] ?? "");
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      ...(token === undefined
        ? {}
        : {
            cookie: `${OCULUS_COOKIES.session}=${token}`,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, body: res.body, json: res.json<Record<string, unknown>>() };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

describe("collection management events (T-159a)", () => {
  it("adds and lists a record's events, the most recent first", async () => {
    const first = await call("POST", `/api/records/${box}/events`, "cataloger", {
      event: {
        type: "processed",
        on: "2026-03-01",
        agentId: archivist,
        outcome: "Arranged in 4 folders",
      },
    });
    expect(first.status).toBe(201);
    const firstId = (first.json.event as { id: string }).id;
    expect(first.json.recordedBy).toBe(w.cataloger);
    const second = await call("POST", `/api/records/${box}/events`, "cataloger", {
      event: { type: "other", label: "Pest inspection", on: "2026-04-01", by: "Invented Pest Co." },
    });
    expect(second.status).toBe(201);
    const fix = await call("POST", `/api/records/${box}/events`, "cataloger", {
      event: { type: "processed", on: "2026-03-02", corrects: firstId, note: "The day was wrong." },
    });
    expect(fix.status).toBe(201);
    const list = await call("GET", `/api/records/${box}/events`, "reader");
    expect(list.status).toBe(200);
    expect((list.json.events as { event: { on: string } }[]).map((e) => e.event.on)).toEqual([
      "2026-04-01",
      "2026-03-02",
      "2026-03-01",
    ]);
  });

  it("refuses what doesn't fit", async () => {
    const add = (event: Record<string, unknown>, who = "cataloger", id = box) =>
      call("POST", `/api/records/${id}/events`, who, { event });
    expect(codes(await add({ type: "danced", on: "2026-01-01" }))).toEqual(["invalid_type"]);
    expect(codes(await add({ type: "other", on: "2026-01-01" }))).toEqual(["required"]);
    expect(codes(await add({ type: "digitized", on: "2999-01-01" }))).toEqual(["future_date"]);
    expect(codes(await add({ type: "digitized", on: "2026-01-01", agentId: box }))).toEqual([
      "unknown_agent",
    ]);
    expect(
      codes(await add({ type: "digitized", on: "2026-01-01", corrects: newRecordId() })),
    ).toEqual(["unknown_event"]);
    expect((await add({ type: "digitized", on: "2026-01-01", recordId: onTwo })).status).toBe(422);
    // Read-only people add nothing; another site's record is out of sight.
    expect((await add({ type: "digitized", on: "2026-01-01" }, "reader")).status).toBe(403);
    expect((await add({ type: "digitized", on: "2026-01-01" }, "cataloger", onTwo)).status).toBe(
      404,
    );
  });

  it("answers 404 alike for what the person can't see, 401 without a session", async () => {
    const missing = await call("GET", `/api/records/${newRecordId()}/events`, "cataloger");
    expect(missing.status).toBe(404);
    for (const [id, who] of [
      [onTwo, "cataloger"],
      [box, "other"],
      [box, "stranger"],
    ] as const) {
      const r = await call("GET", `/api/records/${id}/events`, who);
      expect(r.status, `${id} ${who}`).toBe(404);
      expect(r.body).toBe(missing.body);
    }
    expect((await call("GET", `/api/records/${box}/events`, undefined)).status).toBe(401);
  });

  it("keeps a record with events, and an agent named by one", async () => {
    const me = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
    for (const [id, code] of [
      [box, "has_events"],
      [archivist, "event_agent"],
    ] as const) {
      const read = await w.service.readRecord(me, id as never);
      if (!read.ok) throw new Error("unread");
      const gone = await w.service.deleteRecord(me, id as never, {
        expectedVersion: read.value.version,
      });
      expect(gone.ok ? [] : gone.issues.map((i) => i.code)).toContain(code);
    }
  });
});
