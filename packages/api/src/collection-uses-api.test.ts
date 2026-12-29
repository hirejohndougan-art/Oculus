// Uses of the collection (S-616, D-649) through the service and over HTTP:
// recorded and changed by people who may edit the site's whole catalog, read
// by people who may view it; each use is of the working site; people must be
// agent records and objects objects the person may see; a change checks the
// version read; uses are never deleted; the month's calendar leaves cancelled
// ones out; the yearly counts count finished uses only, as JSON or CSV; a
// site out of reach answers 404; a research request becomes a booked visit
// once, for the site's managers, and is marked read. Every name and answer here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import { insertSubmission, sql, type Queryable, type Sql } from "@oculus/db";
import { createService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let ledger = "";
let photo = "";
let onTwo = "";
let person = "";
let school = "";
let otherPerson = "";
let duplicate = "";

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
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "t-use",
      label: "Any",
      appliesTo: ["object", "agent", "digital_asset"],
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
      { templateKey: "t-use", fields: {}, ...draft },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  ledger = await create(w.a1, { kind: "object", title: "Invented 1920 ledger" });
  photo = await create(w.a1, { kind: "object", title: "=Invented formula-looking photo" });
  onTwo = await create(w.a2, { kind: "object", title: "Invented other-site box" });
  person = await create(w.a1, { kind: "agent", agentType: "person", title: "Invented Reader" });
  school = await create(w.a1, {
    kind: "agent",
    agentType: "organization",
    title: "Invented Elementary School",
  });
  duplicate = await create(w.a1, {
    kind: "agent",
    agentType: "person",
    title: "Invented Reader (duplicate)",
  });
  otherPerson = await create(w.a2, {
    kind: "agent",
    agentType: "person",
    title: "Invented Other-site Person",
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  as: string | undefined,
  body?: unknown,
  site: string = w.a1,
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

interface UseReply {
  use: {
    id: string;
    kind: string;
    status: string;
    date: string;
    summary: string;
    peopleIds: string[];
    objectIds: string[];
    visitors: number;
    rulesAccepted?: boolean;
    fromRequestId?: string;
  };
  version: number;
  siteId: string;
  titles: Record<string, string>;
  recordedBy: string;
}

const visit = (extra: Record<string, unknown> = {}) => ({
  kind: "research-visit",
  status: "booked",
  date: "2026-03-04",
  summary: "Looking at the invented mill's wages.",
  peopleIds: [person],
  objectIds: [ledger],
  visitors: 1,
  rulesAccepted: false,
  ...extra,
});

async function request(answers: Record<string, string>, site = w.a1): Promise<string> {
  const id = newRecordId();
  await w.db.transaction((q) =>
    insertSubmission(q, {
      id,
      organizationId: w.a,
      siteId: site,
      pageId: newRecordId(),
      kind: answers.kind === "contact" ? "contact" : "research_request",
      answers: Object.fromEntries(Object.entries(answers).filter(([k]) => k !== "kind")),
    }),
  );
  return id;
}

describe("uses of the collection (S-616)", () => {
  it("records a use, with the titles of what it names, and reads it back", async () => {
    const made = await call("POST", "/api/collection-uses", "cataloger", { use: visit() });
    expect(made.status).toBe(201);
    const view = made.json as unknown as UseReply;
    expect(view.use.kind).toBe("research-visit");
    expect(view.version).toBe(1);
    expect(view.siteId).toBe(w.a1);
    expect(view.recordedBy).toBe(w.cataloger);
    expect(view.titles[person]).toBe("Invented Reader");
    expect(view.titles[ledger]).toBe("Invented 1920 ledger");
    const read = await call("GET", `/api/collection-uses/${view.use.id}`, "reader");
    expect(read.status).toBe(200);
    expect((read.json as unknown as UseReply).use.summary).toBe(
      "Looking at the invented mill's wages.",
    );
  });

  it("lets only people who may edit the site's catalog record or change uses", async () => {
    const refused = await call("POST", "/api/collection-uses", "reader", { use: visit() });
    expect(refused.status).toBe(403);
    const elsewhere = await call("POST", "/api/collection-uses", "other", { use: visit() });
    expect(elsewhere.status).toBe(404);
    const stranger = await call("GET", "/api/collection-uses?month=2026-03", "stranger");
    expect(stranger.status).toBe(404);
    const anonymous = await call("GET", "/api/collection-uses?month=2026-03", undefined);
    expect(anonymous.status).toBe(401);
  });

  it("refuses people who aren't agents, objects that aren't objects, and records out of sight", async () => {
    const swapped = await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ peopleIds: [ledger], objectIds: [person] }),
    });
    expect(swapped.status).toBe(422);
    expect(codes(swapped)).toEqual(["unknown_record", "unknown_record"]);
    // The cataloger of A1 can't see A2's records.
    const hidden = await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ peopleIds: [otherPerson], objectIds: [onTwo] }),
    });
    expect(hidden.status).toBe(422);
    expect(codes(hidden)).toEqual(["unknown_record", "unknown_record"]);
    // A system manager sees both sites' records.
    const root = await call("POST", "/api/collection-uses", "root", {
      use: visit({ peopleIds: [otherPerson], objectIds: [onTwo] }),
    });
    expect(root.status).toBe(201);
    const missing = await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ peopleIds: [newRecordId()] }),
    });
    expect(codes(missing)).toEqual(["unknown_record"]);
  });

  it("checks the use with core's rules and refuses unknown keys", async () => {
    const bad = await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ summary: "  ", date: "2026-02-30", peopleIds: [] }),
    });
    expect(bad.status).toBe(422);
    expect(codes(bad).length).toBeGreaterThanOrEqual(3);
    const done = await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ status: "done" }),
    });
    expect(done.status).toBe(422);
    const extra = await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ siteId: w.a2 }),
    });
    expect(extra.status).toBe(422);
    const control = await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ summary: "Bell\u0007 rings" }),
    });
    expect(control.status).toBe(422);
  });

  it("changes a use only at the version read, and never deletes one", async () => {
    const made = (await call("POST", "/api/collection-uses", "cataloger", { use: visit() }))
      .json as unknown as UseReply;
    const changed = await call("PUT", `/api/collection-uses/${made.use.id}`, "cataloger", {
      use: visit({ status: "done", rulesAccepted: true, visitors: 2 }),
      expectedVersion: 1,
    });
    expect(changed.status).toBe(200);
    expect((changed.json as unknown as UseReply).version).toBe(2);
    const stale = await call("PUT", `/api/collection-uses/${made.use.id}`, "cataloger", {
      use: visit({ status: "cancelled" }),
      expectedVersion: 1,
    });
    expect(stale.status).toBe(412);
    const unknown = await call("PUT", `/api/collection-uses/${newRecordId()}`, "cataloger", {
      use: visit(),
      expectedVersion: 1,
    });
    expect(unknown.status).toBe(404);
    // Another site's use is out of reach from this one.
    const fromTwo = await call(
      "GET",
      `/api/collection-uses/${made.use.id}`,
      "root",
      undefined,
      w.a2,
    );
    expect(fromTwo.status).toBe(404);
    const deleted = await call("DELETE", `/api/collection-uses/${made.use.id}`, "root");
    expect([404, 405]).toContain(deleted.status);
    await expect(
      w.db.transaction((q) =>
        q.execute(sql`DELETE FROM public.collection_uses WHERE id = ${made.use.id}::uuid`),
      ),
    ).rejects.toThrow(/never deleted/);
    // Its site never changes, and every change adds 1 to the version.
    await expect(
      w.db.transaction((q) =>
        q.execute(sql`UPDATE public.collection_uses SET site_id = ${w.a2}::uuid, version = version + 1
                      WHERE id = ${made.use.id}::uuid`),
      ),
    ).rejects.toThrow(/stays with its site/);
    await expect(
      w.db.transaction((q) =>
        q.execute(sql`UPDATE public.collection_uses SET visitors = 3
                      WHERE id = ${made.use.id}::uuid`),
      ),
    ).rejects.toThrow(/adds 1 to its version/);
  });

  it("lists a month with its calendar, cancelled uses left out of the calendar", async () => {
    await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ date: "2026-04-10", kind: "group-visit", peopleIds: [school], visitors: 24 }),
    });
    await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ date: "2026-04-10", status: "cancelled" }),
    });
    await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ date: "2026-04-30", kind: "photography-filming" }),
    });
    const april = await call("GET", "/api/collection-uses?month=2026-04", "reader");
    expect(april.status).toBe(200);
    expect((april.json.uses as unknown[]).length).toBe(3);
    const calendar = april.json.calendar as { date: string; uses: unknown[] }[];
    expect(calendar.map((d) => [d.date, d.uses.length])).toEqual([
      ["2026-04-10", 1],
      ["2026-04-30", 1],
    ]);
    expect(april.json.mayEdit).toBe(false);
    const mine = await call("GET", "/api/collection-uses?month=2026-04", "cataloger");
    expect(mine.json.mayEdit).toBe(true);
    const range = await call("GET", "/api/collection-uses?from=2026-04-11&to=2026-04-30", "reader");
    expect((range.json.uses as unknown[]).length).toBe(1);
    expect(range.json.calendar).toBeUndefined();
    const bad = await call("GET", "/api/collection-uses?month=2026-13", "reader");
    expect(bad.status).toBe(422);
    const backwards = await call(
      "GET",
      "/api/collection-uses?from=2026-04-30&to=2026-04-01",
      "reader",
    );
    expect(backwards.status).toBe(422);
  });

  it("counts finished uses per year and kind, as JSON and as a CSV download", async () => {
    await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({
        date: "2025-06-01",
        kind: "group-visit",
        status: "done",
        peopleIds: [school],
        objectIds: [ledger, photo],
        visitors: 30,
      }),
    });
    await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({
        date: "2025-09-01",
        kind: "group-visit",
        status: "done",
        peopleIds: [school],
        objectIds: [ledger],
        visitors: 12,
      }),
    });
    const counts = await call("GET", "/api/collection-uses/counts", "reader");
    expect(counts.status).toBe(200);
    const rows = counts.json.counts as {
      year: number;
      kind: string;
      uses: number;
      visitors: number;
      objects: number;
    }[];
    expect(rows.find((r) => r.year === 2025 && r.kind === "group-visit")).toEqual({
      year: 2025,
      kind: "group-visit",
      uses: 2,
      visitors: 42,
      objects: 2,
    });
    // Booked and cancelled uses are never counted.
    expect(rows.every((r) => r.year !== 2026 || r.kind !== "photography-filming")).toBe(true);
    const csv = await call("GET", "/api/collection-uses/counts?format=csv", "reader");
    expect(csv.status).toBe(200);
    expect(String(csv.headers["content-disposition"])).toContain("attachment");
    expect(csv.body).toContain('"Year","Kind of use","Uses","People","Different objects"');
    expect(csv.body).toContain('"2025","Class or group visit","2","42","2"');
    const wrong = await call("GET", "/api/collection-uses/counts?format=xml", "reader");
    expect(wrong.status).toBe(400);
  });

  it("turns a research request into a booked visit once, for the site's managers", async () => {
    const id = await request({
      name: "Invented Visitor",
      email: "visitor@example.org",
      topic: "Invented mill",
      details: "The 1910 wages book, please.",
    });
    const before = await call("GET", `/api/collection-uses/from-request/${id}`, "manager");
    expect(before.status).toBe(200);
    expect(before.json.useId).toBeNull();
    // A cataloger doesn't manage the site, so doesn't read its requests.
    const cataloger = await call("POST", "/api/collection-uses/from-request", "cataloger", {
      submissionId: id,
      date: "2026-05-02",
      personId: person,
    });
    expect(cataloger.status).toBe(404);
    const booked = await call("POST", "/api/collection-uses/from-request", "manager", {
      submissionId: id,
      date: "2026-05-02",
      personId: person,
      objectIds: [ledger, ledger],
    });
    expect(booked.status).toBe(201);
    const view = booked.json as unknown as UseReply;
    expect(view.use).toMatchObject({
      kind: "research-visit",
      status: "booked",
      date: "2026-05-02",
      summary: "Invented mill\n\nThe 1910 wages book, please.",
      peopleIds: [person],
      objectIds: [ledger],
      visitors: 1,
      rulesAccepted: false,
      fromRequestId: id,
    });
    // The visitor's contact details stay on the request, never in the use.
    expect(booked.body).not.toContain("visitor@example.org");
    const after = await call("GET", `/api/collection-uses/from-request/${id}`, "manager");
    expect(after.json.useId).toBe(view.use.id);
    const twice = await call("POST", "/api/collection-uses/from-request", "manager", {
      submissionId: id,
      date: "2026-05-03",
      personId: person,
    });
    expect(twice.status).toBe(409);
    expect(twice.json.error).toBe("already_booked");
    const [row] = await w.db.rows<{ status: string }>(
      sql`SELECT status FROM public.public_submissions WHERE id = ${id}::uuid`,
    );
    expect(row?.status).toBe("read");
  });

  it("refuses a request that isn't a research request, another site's, or a bad day or person", async () => {
    const contact = await request({
      kind: "contact",
      name: "Invented Writer",
      email: "w@example.org",
      message: "Hello",
    });
    const notResearch = await call("POST", "/api/collection-uses/from-request", "manager", {
      submissionId: contact,
      date: "2026-05-02",
      personId: person,
    });
    expect(notResearch.status).toBe(404);
    const elsewhere = await request(
      { name: "Invented Visitor", email: "v2@example.org", topic: "T", details: "D" },
      w.a2,
    );
    const otherSite = await call("POST", "/api/collection-uses/from-request", "root", {
      submissionId: elsewhere,
      date: "2026-05-02",
      personId: person,
    });
    expect(otherSite.status).toBe(404);
    const id = await request({
      name: "Invented Visitor",
      email: "v3@example.org",
      topic: "T",
      details: "D",
    });
    const badDay = await call("POST", "/api/collection-uses/from-request", "manager", {
      submissionId: id,
      date: "someday",
      personId: person,
    });
    expect(badDay.status).toBe(422);
    const notPerson = await call("POST", "/api/collection-uses/from-request", "manager", {
      submissionId: id,
      date: "2026-05-02",
      personId: ledger,
    });
    expect(notPerson.status).toBe(422);
    expect((notPerson.json.issues as { path: unknown[] }[])[0]?.path).toEqual(["personId"]);
    // Nothing was stored by the refusals.
    const still = await call("GET", `/api/collection-uses/from-request/${id}`, "manager");
    expect(still.json.useId).toBeNull();
  });

  it("keeps a person a use names from being merged away, as other tables naming them by ID", async () => {
    const merged = await call("POST", `/api/authorities/${duplicate}/merge`, "root", {
      mergedId: person,
      keptVersion: 1,
      mergedVersion: 1,
    });
    expect(merged.status).toBe(422);
    expect(codes(merged)).toEqual(["named_by_id"]);
  });

  it("finishes or cancels a use after a record it names was deleted or put out of sight (S-2030)", async () => {
    const me = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
    const made = await w.service.createRecord(me, {
      templateKey: "t-use",
      fields: {},
      kind: "object",
      title: "Invented deed, later deleted",
    });
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    const gone = made.value.record.id;
    const use = (
      await call("POST", "/api/collection-uses", "root", {
        use: visit({ objectIds: [ledger, gone, onTwo], peopleIds: [person, otherPerson] }),
      })
    ).json as unknown as UseReply;
    const deleted = await w.service.deleteRecord(me, gone, { expectedVersion: 1 });
    expect(deleted.ok).toBe(true);
    const kept = { objectIds: [ledger, gone, onTwo], peopleIds: [person, otherPerson] };
    const done = await call("PUT", `/api/collection-uses/${use.use.id}`, "cataloger", {
      use: visit({ ...kept, status: "done", rulesAccepted: true }),
      expectedVersion: 1,
    });
    expect(done.status).toBe(200);
    const view = done.json as unknown as UseReply;
    expect(view.use.objectIds).toEqual([ledger, gone, onTwo]);
    // What this person may not see is still never named to them.
    expect(Object.keys(view.titles).sort()).toEqual([ledger, person].sort());
    // One newly named is checked as ever, and a person's place takes no object.
    const added = await call("PUT", `/api/collection-uses/${use.use.id}`, "cataloger", {
      use: visit({ ...kept, objectIds: [...kept.objectIds, newRecordId()], peopleIds: [onTwo] }),
      expectedVersion: 2,
    });
    expect(added.status).toBe(422);
    expect((added.json.issues as { path: unknown[] }[]).map((i) => i.path)).toEqual([
      ["peopleIds", 0],
      ["objectIds", 3],
    ]);
  });

  it("lists a month with the same few questions however many records its uses name (S-2031)", async () => {
    let asked = 0;
    const count = (q: Queryable): Queryable => ({
      rows: (query: Sql) => ((asked += 1), q.rows(query)),
      execute: (query: Sql) => ((asked += 1), q.execute(query)),
    });
    const service = createService(
      {
        ...count(w.db),
        transaction: (work) => w.db.transaction((tx) => work(count(tx))),
        close: () => w.db.close(),
      },
      {},
    );
    const me = { organizationId: w.a, actor: `user:${w.cataloger}`, siteId: w.a1 };
    const cost = async (month: string) => {
      asked = 0;
      const list = await service.listCollectionUses(me, { month });
      if (!list.ok) throw new Error(JSON.stringify(list.issues));
      return { asked, uses: list.value.uses };
    };
    await call("POST", "/api/collection-uses", "cataloger", { use: visit({ date: "2027-01-05" }) });
    await cost("2027-01");
    const one = await cost("2027-01");
    const objects: string[] = [];
    for (let i = 0; i < 20; i++) {
      const made = await w.service.createRecord(me, {
        templateKey: "t-use",
        fields: {},
        kind: "object",
        title: `Invented box ${String(i)}`,
      });
      if (!made.ok) throw new Error(JSON.stringify(made.issues));
      objects.push(made.value.record.id);
    }
    await call("POST", "/api/collection-uses", "cataloger", {
      use: visit({ date: "2027-02-05", objectIds: objects }),
    });
    const many = await cost("2027-02");
    expect(many.uses[0]?.titles[objects[19] ?? ""]).toBe("Invented box 19");
    expect(many.asked).toBe(one.asked);
  });

  it("books a visit from a request whose words hold a tab (S-2032)", async () => {
    const id = await request({
      name: "Invented Visitor",
      email: "v4@example.org",
      topic: "Invented mill",
      details: "Box\tFolder\n12\t\t3",
    });
    const booked = await call("POST", "/api/collection-uses/from-request", "manager", {
      submissionId: id,
      date: "2026-05-02",
      personId: person,
    });
    expect(booked.status).toBe(201);
    expect((booked.json as unknown as UseReply).use.summary).toBe(
      "Invented mill\n\nBox Folder\n12 3",
    );
  });

  // Last: it leaves the records' own checks switched off.
  it("names every record of a busy month, past the 2,000 read at once (S-2031)", async () => {
    // Straight into the tables: 2,100 records, and the eleven visits naming them.
    const id = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
    await w.db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`ALTER TABLE public.records DISABLE TRIGGER ALL`);
      await q.execute(sql`
        INSERT INTO public.records (id, organization_id, kind, template_key, title, site_id, fields,
          created_at, updated_at, workflow_state)
        SELECT (lpad(n::text, 8, '0') || '-0000-4000-8000-000000000000')::uuid, ${w.a}::uuid,
          'object', 't-use', 'Invented item ' || n, ${w.a1}::uuid, '{}', '2026-01-02T00:00:00Z',
          '2026-01-02T00:00:00Z', 'draft'
        FROM generate_series(1, 2100) AS n`);
    });
    for (let from = 1; from <= 2100; from += 200) {
      const objectIds = Array.from({ length: Math.min(200, 2101 - from) }, (_, i) => id(from + i));
      const made = await call("POST", "/api/collection-uses", "cataloger", {
        use: visit({ date: "2027-03-05", objectIds }),
      });
      expect(made.status).toBe(201);
    }
    const march = await call("GET", "/api/collection-uses?month=2027-03", "cataloger");
    const uses = march.json.uses as UseReply[];
    expect(uses.flatMap((u) => u.use.objectIds.filter((o) => u.titles[o] === undefined))).toEqual(
      [],
    );
  });
});
