// Collection assessments (T-134, D-405) through the service and over HTTP:
// added by people who may edit the target, read by people who may view it;
// the valuation only for people who may edit it (Q-16), never in the
// "appraised" event every viewer reads; another site's, another
// organization's and a missing target answer 404 alike; a container is
// assessed like containers are read and changed; the site report filters,
// counts and totals, its CSV leaves the valuation out for readers and
// defuses formulas; an assessed record isn't deleted. Everything is invented.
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
let letters = "";
let onTwo = "";
let person = "";
let boxId = "";
let roomId = "";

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
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "t-as",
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
      { templateKey: "t-as", fields: {}, ...draft },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  fonds = await create(w.a1, { kind: "object", title: "Invented fonds of letters" });
  letters = await create(w.a1, { kind: "object", title: "=Invented formula-looking title" });
  onTwo = await create(w.a2, { kind: "object", title: "Invented other-site box" });
  person = await create(w.a1, { kind: "agent", agentType: "person", title: "Invented Person" });
  const place = async (name: string, extra: Record<string, unknown>) => {
    const made = await w.service.saveStorageLocation(
      me,
      null,
      { siteId: w.a1, kind: "storage", name, level: 0, ...extra },
      { expectedVersion: 0 },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.location.id as string;
  };
  roomId = await place("Invented Assessment Room", {});
  boxId = await place("Box 7", {
    level: 2,
    parentId: roomId,
    container: true,
    containerType: "Box",
    indicator: "Box 7",
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST",
  url: string,
  as: string | undefined,
  body?: unknown,
  site = w.a1,
) {
  const token = as === undefined ? undefined : (tokens[as] ?? "");
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: site,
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
  let json: Record<string, unknown> = {};
  try {
    json = res.json<Record<string, unknown>>();
  } catch {
    // A CSV.
  }
  return { status: res.statusCode, body: res.body, headers: res.headers, json };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

const VALUED = {
  on: "2026-05-01",
  by: "Invented Assessor",
  condition: "fair",
  housing: ["rehouse", "mould"],
  processing: "partly",
  processedPercent: 40,
  researchValue: "high",
  priority: "urgent",
  linearFeet: 12.5,
  items: 300,
  valuation: { amount: "98765.43", currency: "USD", note: "Invented appraisal" },
};

describe("collection assessments (T-134)", () => {
  it("adds and lists a record's assessments, the current one first", async () => {
    const first = await call("POST", `/api/records/${fonds}/assessments`, "cataloger", {
      assessment: { on: "2026-01-10", by: "Invented Assessor", condition: "good" },
    });
    expect(first.status).toBe(201);
    expect(first.json.recordedBy).toBe(w.cataloger);
    const second = await call("POST", `/api/records/${fonds}/assessments`, "cataloger", {
      assessment: VALUED,
    });
    expect(second.status).toBe(201);
    expect((second.json.assessment as { valuation: unknown }).valuation).toEqual(VALUED.valuation);
    const list = await call("GET", `/api/records/${fonds}/assessments`, "cataloger");
    expect(list.status).toBe(200);
    const items = list.json.assessments as { assessment: { on: string } }[];
    expect(items.map((a) => a.assessment.on)).toEqual(["2026-05-01", "2026-01-10"]);
  });

  it("shows the valuation only to people who may edit the target", async () => {
    const read = await call("GET", `/api/records/${fonds}/assessments`, "reader");
    expect(read.status).toBe(200);
    expect(read.body).not.toContain("98765");
    expect(read.body).not.toContain("Invented appraisal");
    const current = (read.json.assessments as Record<string, unknown>[])[0];
    expect(current?.valuationHidden).toBe(true);
    expect((current?.assessment as Record<string, unknown>).priority).toBe("urgent");
  });

  it("adds an appraised event that never names the valuation", async () => {
    const events = await call("GET", `/api/records/${fonds}/events`, "reader");
    expect(events.status).toBe(200);
    expect(events.body).not.toContain("98765");
    const list = events.json.events as { event: { type: string; outcome?: string } }[];
    expect(list.filter((e) => e.event.type === "appraised").map((e) => e.event.outcome)).toEqual([
      "Assessed: condition fair, priority urgent",
      "Assessed: condition good",
    ]);
  });

  it("refuses what doesn't fit", async () => {
    const add = (assessment: Record<string, unknown>, who = "cataloger", id = letters) =>
      call("POST", `/api/records/${id}/assessments`, who, { assessment });
    const base = { on: "2026-01-01", by: "Invented Assessor" };
    expect(codes(await add({ on: "2026-01-01" }))).toEqual(["required"]);
    expect(codes(await add({ ...base, on: "2999-01-01" }))).toEqual(["future_date"]);
    expect(codes(await add({ ...base, condition: "shiny" }))).toEqual(["invalid_choice"]);
    expect(codes(await add({ ...base, processing: "partly" }))).toEqual(["required"]);
    expect(codes(await add({ ...base, processing: "processed", processedPercent: 50 }))).toEqual([
      "not_allowed",
    ]);
    expect(codes(await add({ ...base, housing: ["mould", "mould"] }))).toEqual(["duplicate"]);
    expect(codes(await add({ ...base, valuation: { amount: 12.5, currency: "USD" } }))).toEqual([
      "invalid_amount",
    ]);
    expect(codes(await add({ ...base, valuation: { amount: "1e9", currency: "usd" } }))).toEqual([
      "invalid_amount",
      "invalid_currency",
    ]);
    expect(codes(await add({ ...base, linearFeet: -1 }))).toEqual(["out_of_range"]);
    expect(codes(await add({ ...base, linearFeet: 1.234 }))).toEqual(["too_precise"]);
    expect(codes(await add({ ...base, items: 1.5 }))).toEqual(["out_of_range"]);
    expect(codes(await add({ ...base, sneaky: true }))).toEqual(["invalid_request"]);
    // The target is the address's: naming another in the body is refused.
    expect((await add({ ...base, recordId: onTwo })).status).toBe(422);
    expect((await add({ ...base, containerId: boxId })).status).toBe(422);
    // Read-only people add nothing; another site's record is out of sight;
    // people, places and events aren't assessed.
    expect((await add(base, "reader")).status).toBe(403);
    expect((await add(base, "cataloger", onTwo)).status).toBe(404);
    expect((await add(base, "cataloger", person)).status).toBe(404);
  });

  it("answers 404 alike for what the person can't see, 401 without a session", async () => {
    const missing = await call("GET", `/api/records/${newRecordId()}/assessments`, "cataloger");
    expect(missing.status).toBe(404);
    for (const [id, who] of [
      [onTwo, "cataloger"],
      [fonds, "other"],
      [fonds, "stranger"],
    ] as const) {
      const r = await call("GET", `/api/records/${id}/assessments`, who);
      expect(r.status, `${id} ${who}`).toBe(404);
      expect(r.body).toBe(missing.body);
    }
    expect((await call("GET", `/api/records/${fonds}/assessments`, undefined)).status).toBe(401);
  });

  it("assesses a container, never a location that isn't one", async () => {
    const made = await call("POST", `/api/storage/locations/${boxId}/assessments`, "cataloger", {
      assessment: { on: "2026-02-02", by: "Invented Assessor", housing: ["pests"] },
    });
    expect(made.status).toBe(201);
    expect((made.json.assessment as { containerId: string }).containerId).toBe(boxId);
    const read = await call("GET", `/api/storage/locations/${boxId}/assessments`, "reader");
    expect(read.status).toBe(200);
    expect((read.json.assessments as unknown[]).length).toBe(1);
    // A room is a location, not a container; another organization sees nothing.
    expect(
      (await call("GET", `/api/storage/locations/${roomId}/assessments`, "cataloger")).status,
    ).toBe(404);
    expect(
      (await call("GET", `/api/storage/locations/${boxId}/assessments`, "stranger")).status,
    ).toBe(404);
    expect(
      (
        await call("POST", `/api/storage/locations/${boxId}/assessments`, "reader", {
          assessment: { on: "2026-02-02", by: "Invented Assessor" },
        })
      ).status,
    ).toBe(403);
  });

  it("reports the site's current assessments with counts and totals", async () => {
    const add = await call("POST", `/api/records/${letters}/assessments`, "cataloger", {
      assessment: {
        on: "2026-03-03",
        by: "Invented Assessor",
        condition: "needs_conservation",
        processing: "unprocessed",
        priority: "urgent",
        linearFeet: 0.29,
        items: 5,
        valuation: { amount: "0.57", currency: "USD" },
      },
    });
    expect(add.status).toBe(201);
    const all = await call("GET", "/api/assessments/report", "cataloger");
    expect(all.status).toBe(200);
    expect(all.json.withValuation).toBe(true);
    const totals = all.json.totals as Record<string, unknown>;
    expect(totals.assessed).toBe(2);
    expect(totals.linearFeet).toBe(12.79);
    expect(totals.items).toBe(305);
    expect(totals.valuation).toEqual({ USD: "98766" });
    expect(totals.byPriority).toEqual({ urgent: 2 });
    // The current assessment only: the fonds's older "good" isn't counted.
    expect(totals.byCondition).toEqual({ fair: 1, needs_conservation: 1 });
    const filtered = await call(
      "GET",
      "/api/assessments/report?condition=fair&processing=partly",
      "cataloger",
    );
    expect((filtered.json.rows as unknown[]).length).toBe(1);
    expect((await call("GET", "/api/assessments/report?condition=shiny", "cataloger")).status).toBe(
      422,
    );
    // Another site's people see only their own site's.
    const theirs = await call("GET", "/api/assessments/report", "other", undefined, w.a2);
    expect((theirs.json.totals as { assessed: number }).assessed).toBe(0);
    // A site they don't work on is no site of theirs.
    expect(codes(await call("GET", "/api/assessments/report", "other"))).toEqual(["unknown_site"]);
  });

  it("leaves the valuation out of a reader's report and CSV, and defuses formulas", async () => {
    const report = await call("GET", "/api/assessments/report", "reader");
    expect(report.status).toBe(200);
    expect(report.json.withValuation).toBe(false);
    expect(report.body).not.toContain("98765");
    expect((report.json.totals as Record<string, unknown>).valuation).toBeUndefined();
    const csv = await call("GET", "/api/assessments/report?format=csv", "reader");
    expect(csv.status).toBe(200);
    expect(String(csv.headers["content-disposition"])).toContain("attachment");
    expect(csv.body).not.toContain("98765");
    expect(csv.body).not.toContain("Valuation");
    expect(csv.body).toContain(`"'=Invented formula-looking title"`);
    const managers = await call("GET", "/api/assessments/report?format=csv", "cataloger");
    expect(managers.body).toContain("98765.43");
  });

  it("keeps a record with assessments", async () => {
    const me = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
    const read = await w.service.readRecord(me, letters as never);
    if (!read.ok) throw new Error("unread");
    const gone = await w.service.deleteRecord(me, letters as never, {
      expectedVersion: read.value.version,
    });
    expect(gone.ok ? [] : gone.issues.map((i) => i.code)).toContain("has_assessments");
  });
});
