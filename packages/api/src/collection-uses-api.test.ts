// The use of collections log over HTTP (S-616, D-649): a use is made, read,
// changed with If-Match and deleted by the reading room's staff only; people
// and objects out of sight are counted, never named, and kept by a change; a
// month's calendar; finished uses counted by year for a grant report; a
// visitor's research request becomes one booked visit and is archived; who
// took part is forgotten with the researcher, or after the organization's
// period, and the counts stand; a record a use names isn't deleted. Every
// name is invented.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type SiteId, type UserId } from "@oculus/core";
import { yearlyCounts, type CollectionUse } from "@oculus/core/collection-use";
import { namedOutsideFields } from "@oculus/db/authority-merges";
import { forgetOldUseNames } from "@oculus/db/collection-uses";
import { sql } from "@oculus/db";
import { PUBLIC_FORM_ACTOR } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { actorOf, fullSession, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { grant } from "../../service/src/people.fixtures.js";

const NOTE = {
  key: "note",
  label: "Note",
  kind: "text",
  visibility: "public",
  required: false,
  repeatable: false,
  inherited: false,
};

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
/** A school (an authority), two objects on A1 and one on A2. */
let school = "";
let ledger = "";
let map = "";
let elsewhere = "";
let researcher = "";

interface UseReply {
  use: {
    id: string;
    version: number;
    status: string;
    summary: string;
    date: string;
    rulesAccepted: boolean;
    fromRequest: boolean;
    people: { from: string; id: string; name: string }[];
    hiddenPeople: number;
    objects: { recordId: string; title: string }[];
    hiddenObjects: number;
  };
  history: { action: string; status: string }[];
  canChange: boolean;
}

async function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  as: string | undefined,
  body?: unknown,
  version?: number,
) {
  const token = as === undefined ? undefined : (tokens[as] ?? "");
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      ...(token === undefined
        ? {}
        : {
            cookie: `${OCULUS_COOKIES.session}=${token}`,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
            [SITE_HEADER]: w.a1,
          }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(version === undefined ? {} : { "if-match": `"v${String(version)}"` }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, body: res.body, etag: res.headers.etag, json: res.json() };
}

const record = async (siteId: SiteId, draft: Record<string, unknown>): Promise<string> =>
  ok(
    await w.service.createRecord(
      { organizationId: w.a, actor: actorOf(w.root), siteId },
      { templateKey: "t-any", fields: {}, ...draft },
    ),
  ).record.id;

const visit = (extra: Record<string, unknown> = {}) => ({
  siteId: w.a1,
  kind: "group-visit",
  status: "booked",
  date: "2026-03-10",
  startsAt: "10:00",
  endsAt: "11:30",
  place: "Reading room",
  summary: "Fourth-grade class looks at the invented mill.",
  visitors: 24,
  peopleIds: [school],
  objectIds: [ledger, map],
  ...extra,
});

/** A use for a PUT: `visit` without its site. */
const change = (extra: Record<string, unknown> = {}) => {
  const { siteId: _site, ...rest } = visit(extra);
  return rest;
};

const add = async (extra: Record<string, unknown> = {}): Promise<UseReply> => {
  const made = await call("POST", "/api/collection-uses", "root", { use: visit(extra) });
  expect(made.status, made.body).toBe(201);
  return made.json as UseReply;
};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  const otherManager: UserId = await w.member(w.a, "otto");
  await grant(w.service, w.root, w.a, { userId: otherManager, role: "site_manager", siteId: w.a2 });
  const viewer: UserId = await w.member(w.a, "vera");
  const root = { organizationId: w.a, actor: actorOf(w.root) };
  ok(
    await w.service.saveCustomRole(
      root,
      { key: "desk", label: "Desk", permissions: ["records.view", "researchers.view"] },
      { expectedVersion: 0, confirm: ["researchers.view"] },
    ),
  );
  ok(
    await w.service.saveTemplate(
      root,
      { key: "t-any", label: "Any", appliesTo: ["object", "agent"], fields: [NOTE] },
      { expectedVersion: 0 },
    ),
  );
  await grant(w.service, w.root, w.a, { userId: viewer, role: "desk", siteId: w.a1 });
  for (const [name, user, org] of [
    ["manager", w.manager, w.a],
    ["otherManager", otherManager, w.a],
    ["viewer", viewer, w.a],
    ["cataloger", w.cataloger, w.a],
    ["stranger", w.stranger, w.b],
    ["root", w.root, w.a],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  school = await record(w.a1, {
    kind: "agent",
    agentType: "organization",
    title: "Invented School",
  });
  const object = { kind: "object" };
  ledger = await record(w.a1, { ...object, title: "Invented ledger" });
  map = await record(w.a1, { ...object, title: "Invented map" });
  elsewhere = await record(w.a2, { ...object, title: "Secret second-site thing" });
  const made = await call("POST", "/api/researchers", "manager", {
    researcher: { siteId: w.a1, name: "Ada Invented", rulesAgreedOn: "2026-01-05" },
  });
  researcher = (made.json as { researcher: { id: string } }).researcher.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("the use of collections log over HTTP (S-616)", () => {
  it("makes, reads, changes with If-Match and deletes a use, logging each", async () => {
    const made = await call("POST", "/api/collection-uses", "manager", {
      use: visit({ researcherIds: [researcher] }),
    });
    expect(made.status, made.body).toBe(201);
    expect(made.etag).toBe('"v1"');
    const { use } = made.json as UseReply;
    expect(use.people).toEqual([
      { from: "researcher", id: researcher, name: "Ada Invented" },
      { from: "record", id: school, name: "Invented School" },
    ]);
    expect(use.objects.map((o) => o.title)).toEqual(["Invented ledger", "Invented map"]);
    const url = `/api/collection-uses/${use.id}`;

    expect((await call("PUT", url, "manager", { use: change() }, 7)).status).toBe(412);
    const changed = await call(
      "PUT",
      url,
      "manager",
      { use: change({ status: "done", outcome: "All of it seen.", objectIds: [map, ledger] }) },
      1,
    );
    expect(changed.status, changed.body).toBe(200);
    expect(changed.etag).toBe('"v2"');
    const after = (await call("GET", url, "manager")).json as UseReply;
    expect(after.use.objects.map((o) => o.title)).toEqual(["Invented map", "Invented ledger"]);
    expect(after.use.people.map((p) => p.name)).toEqual(["Invented School"]);
    expect(after.history.map((h) => `${h.action} ${h.status}`)).toEqual([
      "created booked",
      "changed done",
    ]);
    expect(after.canChange).toBe(true);

    expect((await call("DELETE", url, "manager")).status).toBe(200);
    expect((await call("GET", url, "manager")).status).toBe(404);
    const [log] = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::integer AS n FROM public.collection_use_events WHERE use_id = ${use.id}::uuid`);
    expect(log?.n).toBe(3);
  });

  it("refuses what isn't a use, naming the field", async () => {
    const bad = async (extra: Record<string, unknown>) => {
      const res = await call("POST", "/api/collection-uses", "manager", { use: visit(extra) });
      expect(res.status, res.body).toBe(422);
      return res.body;
    };
    expect(await bad({ date: "2026-02-30" })).toContain("invalid_date");
    expect(await bad({ status: "done", date: "2999-01-01" })).toContain("date_to_come");
    expect(await bad({ kind: "research-visit", status: "done" })).toContain("rules_not_accepted");
    expect(await bad({ peopleIds: [] })).toContain("required");
    expect(await bad({ peopleIds: [ledger] })).toContain("not_an_agent");
    expect(await bad({ objectIds: [school] })).toContain("not_an_object");
    expect(await bad({ objectIds: [newRecordId()] })).toContain("unknown_record");
    // Another site's record answers as a missing one.
    expect(await bad({ objectIds: [elsewhere] })).toContain("unknown_record");
    expect(await bad({ researcherIds: [newRecordId()] })).toContain("not_in_register");
    expect(await bad({ visitors: "24" })).toContain("invalid_number");
    expect(await bad({ phone: "555 0100" })).toContain("invalid_request");
  });

  it("is only for those who may see the site's researchers", async () => {
    const { use } = await add();
    const url = `/api/collection-uses/${use.id}`;
    for (const as of ["otherManager", "cataloger", "stranger"]) {
      expect((await call("GET", url, as)).status, as).toBe(404);
      expect((await call("DELETE", url, as)).status, as).toBe(404);
    }
    expect((await call("GET", "/api/collection-uses", "cataloger")).status).toBe(403);
    expect((await call("GET", "/api/collection-uses", undefined)).status).toBe(401);
    expect((await call("GET", `/api/collection-uses?siteId=${w.a1}`, "otherManager")).status).toBe(
      404,
    );
    const theirs = await call("GET", "/api/collection-uses", "otherManager");
    expect((theirs.json as { uses: unknown[] }).uses).toEqual([]);
    // Seeing without changing.
    const seen = await call("GET", url, "viewer");
    expect(seen.status).toBe(200);
    expect((seen.json as UseReply).canChange).toBe(false);
    expect((await call("PUT", url, "viewer", { use: change() }, 1)).status).toBe(403);
    expect((await call("DELETE", url, "viewer")).status).toBe(403);
    expect((await call("POST", "/api/collection-uses", "viewer", { use: visit() })).status).toBe(
      403,
    );
  });

  it("counts what is out of sight without naming it, and a change keeps it", async () => {
    const { use } = await add({ objectIds: [ledger, elsewhere] });
    const url = `/api/collection-uses/${use.id}`;
    const seen = await call("GET", url, "manager");
    expect((seen.json as UseReply).use).toMatchObject({
      objects: [{ recordId: ledger, title: "Invented ledger" }],
      hiddenObjects: 1,
    });
    expect(seen.body).not.toContain(elsewhere);
    expect(seen.body).not.toContain("Secret");
    const changed = await call("PUT", url, "manager", { use: change({ objectIds: [map] }) }, 1);
    expect(changed.status, changed.body).toBe(200);
    const whole = (await call("GET", url, "root")).json as UseReply;
    expect(whole.use.objects.map((o) => o.recordId)).toEqual([map, elsewhere]);
  });

  it("lists by site, kind, status and day, in pages, and gives a month without cancelled uses", async () => {
    const early = await add({ date: "2027-05-02", kind: "photography-filming" });
    const late = await add({ date: "2027-05-20" });
    const off = await add({ date: "2027-05-21", status: "cancelled" });
    await add({ date: "2027-06-01" });
    const ids = async (query: string) => {
      const res = await call("GET", `/api/collection-uses?${query}`, "manager");
      expect(res.status, res.body).toBe(200);
      return (res.json as { uses: { id: string }[] }).uses.map((u) => u.id);
    };
    const may = `siteId=${w.a1}&from=2027-05-01&to=2027-05-31`;
    expect(await ids(may)).toEqual([off.use.id, late.use.id, early.use.id]);
    expect(await ids(`${may}&kind=photography-filming`)).toEqual([early.use.id]);
    expect(await ids(`${may}&status=booked`)).toEqual([late.use.id, early.use.id]);
    expect(await ids(`${may}&before=2027-05-20~${late.use.id}`)).toEqual([early.use.id]);
    for (const bad of ["kind=party", "from=May", "before=x~y"]) {
      expect((await call("GET", `/api/collection-uses?${bad}`, "manager")).status).toBe(422);
    }
    const month = await call(
      "GET",
      `/api/collection-use-calendar?siteId=${w.a1}&month=2027-05`,
      "manager",
    );
    expect((month.json as { uses: { id: string }[] }).uses.map((u) => u.id)).toEqual([
      early.use.id,
      late.use.id,
    ]);
    expect(
      (await call("GET", `/api/collection-use-calendar?siteId=${w.a1}&month=2027-13`, "manager"))
        .status,
    ).toBe(422);
  });

  it("counts finished uses by year as core does, with each year's total", async () => {
    const done: CollectionUse[] = [];
    for (const [date, kind, visitors, objectIds, status] of [
      ["2019-02-01", "group-visit", 20, [ledger], "done"],
      ["2019-04-01", "group-visit", 5, [ledger, map], "done"],
      ["2019-05-01", "photography-filming", 2, [ledger], "done"],
      ["2019-06-01", "group-visit", 99, [ledger], "booked"],
      ["2020-01-01", "event-handling", 3, [], "done"],
    ] as const) {
      await add({ date, kind, visitors, objectIds, status });
      done.push({
        id: `${date}${kind}`,
        kind,
        status,
        date,
        summary: "x",
        peopleIds: ["p"],
        objectIds,
        visitors,
      });
    }
    const res = await call(
      "GET",
      `/api/collection-use-years?siteId=${w.a1}&from=2019&to=2020`,
      "manager",
    );
    expect(res.status, res.body).toBe(200);
    const { years } = res.json as { years: { year: number; kind: string | null }[] };
    const byKey = (a: { year: number; kind: string }, b: { year: number; kind: string }) =>
      a.year - b.year || a.kind.localeCompare(b.kind);
    expect(years.filter((y) => y.kind !== null)).toEqual([...yearlyCounts(done)].sort(byKey));
    expect(years.filter((y) => y.kind === null)).toEqual([
      { year: 2019, kind: null, uses: 3, visitors: 27, objects: 2 },
      { year: 2020, kind: null, uses: 1, visitors: 3, objects: 0 },
    ]);
    expect(
      (await call("GET", "/api/collection-use-years?from=2020&to=2019", "manager")).status,
    ).toBe(422);
    expect((await call("GET", "/api/collection-use-years?from=x&to=2019", "manager")).status).toBe(
      400,
    );
    expect(
      (await call("GET", "/api/collection-use-years?from=2019&to=2020", "cataloger")).status,
    ).toBe(403);
  });
});

describe("a research request becomes a booked visit (S-616)", () => {
  let page = "";
  const send = async (name: string): Promise<string> =>
    ok(
      await w.service.receivePublicSubmission(
        { organizationId: w.a, actor: PUBLIC_FORM_ACTOR },
        w.a1,
        page,
        {
          name,
          email: "visitor@example.org",
          topic: "The invented mill",
          details: "The 1920 ledgers, please.",
        },
        randomBytes(16).toString("hex"),
      ),
    ).id;
  const book = (id: string, as: string, body: Record<string, unknown>, site = w.a1) =>
    call("POST", `/api/sites/${site}/submissions/${id}/visit`, as, { visit: body });

  beforeAll(async () => {
    page = newRecordId();
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await w.service.saveSitePagesDraft(
        as,
        w.a1,
        {
          pages: [
            {
              id: page,
              title: "Ask us",
              address: "/ask",
              blocks: [{ type: "form", kind: "research_request" }],
            },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    ok(await w.service.publishSiteDesign(as, w.a1));
  });

  it("adds the visitor to the register, books once and archives the request", async () => {
    const id = await send("Invented Visitor");
    const made = await book(id, "manager", {
      date: "2027-02-03",
      startsAt: "13:00",
      addResearcher: true,
      objectIds: [ledger],
    });
    expect(made.status, made.body).toBe(201);
    const { use } = made.json as UseReply;
    expect(use).toMatchObject({
      status: "booked",
      kind: "research-visit",
      startsAt: "13:00",
      summary: "The invented mill\n\nThe 1920 ledgers, please.",
      rulesAccepted: false,
      fromRequest: true,
      people: [{ from: "researcher", name: "Invented Visitor" }],
      objects: [{ recordId: ledger }],
    });
    const list = await call("GET", `/api/sites/${w.a1}/submissions/${id}`, "manager");
    expect((list.json as { submission: { status: string } }).submission.status).toBe("archived");
    const again = await book(id, "manager", { date: "2027-02-04", researcherId: researcher });
    expect(again.status).toBe(422);
    expect(again.body).toContain("already_booked");
  });

  it("uses someone in the register, with the rules they agreed to", async () => {
    const id = await send("Ada Invented");
    const made = await book(id, "manager", { date: "2027-02-05", researcherId: researcher });
    expect(made.status, made.body).toBe(201);
    expect((made.json as UseReply).use).toMatchObject({
      rulesAccepted: true,
      people: [{ id: researcher }],
    });
  });

  it("makes nothing when refused, and answers only the site's managers", async () => {
    const id = await send("Invented Other");
    const before = (await call("GET", "/api/researchers", "manager")).json as {
      researchers: unknown[];
    };
    for (const body of [
      { date: "2027-02-30", addResearcher: true },
      { date: "2027-02-05" },
      { date: "2027-02-05", addResearcher: true, researcherId: researcher },
      { date: "2027-02-05", addResearcher: true, objectIds: [elsewhere] },
    ]) {
      expect((await book(id, "manager", body)).status, JSON.stringify(body)).toBe(422);
    }
    const after = (await call("GET", "/api/researchers", "manager")).json as {
      researchers: unknown[];
    };
    expect(after.researchers.length).toBe(before.researchers.length);
    const good = { date: "2027-02-05", addResearcher: true };
    for (const as of ["otherManager", "viewer", "cataloger", "stranger"]) {
      expect((await book(id, as, good)).status, as).toBe(404);
    }
    expect((await book(id, "root", good, w.a2)).status).toBe(404);
    const still = await call("GET", `/api/sites/${w.a1}/submissions/${id}`, "manager");
    expect((still.json as { submission: { status: string } }).submission.status).toBe("new");
  });
});

describe("what the log keeps and forgets (S-616, D-364)", () => {
  const root = () => ({ organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 });

  it("keeps a record a use names, as an object or a person", async () => {
    const object = await record(w.a1, {
      kind: "object",
      title: "Invented kettle",
    });
    const { use } = await add({ objectIds: [object] });
    const refused = await w.service.deleteRecord(root(), object as never, { expectedVersion: 1 });
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toContain("in_collection_use");
    expect(await namedOutsideFields(w.db, w.a, school as never)).toBe(true);
    await call("DELETE", `/api/collection-uses/${use.id}`, "root");
    expect((await w.service.deleteRecord(root(), object as never, { expectedVersion: 1 })).ok).toBe(
      true,
    );
  });

  it("drops a researcher deleted on request, and the use can still be put right", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: { siteId: w.a1, name: "Gone Invented" },
    });
    const gone = (made.json as { researcher: { id: string } }).researcher.id;
    const { use } = await add({ peopleIds: [], researcherIds: [gone] });
    expect((await call("DELETE", `/api/researchers/${gone}`, "manager")).status).toBe(200);
    const url = `/api/collection-uses/${use.id}`;
    const left = (await call("GET", url, "manager")).json as UseReply;
    expect(left.use).toMatchObject({ people: [], hiddenPeople: 0 });
    const fixed = await call(
      "PUT",
      url,
      "manager",
      { use: change({ peopleIds: [], status: "done" }) },
      left.use.version,
    );
    expect(fixed.status, fixed.body).toBe(200);
  });

  it("forgets who took part after the organization's period; the counts stand", async () => {
    const old = await add({
      date: "2018-03-01",
      kind: "research-visit",
      status: "done",
      rulesAccepted: true,
      researcherIds: [researcher],
    });
    const group = await add({
      date: "2018-03-02",
      status: "done",
      researcherIds: [researcher],
    });
    const recent = await add({ date: "2026-03-02", researcherIds: [researcher] });
    expect(await forgetOldUseNames(w.db, w.a)).toBeGreaterThanOrEqual(2);
    expect(await forgetOldUseNames(w.db, w.a)).toBe(0);
    const people = async (id: string) =>
      (
        (await call("GET", `/api/collection-uses/${id}`, "manager")).json as UseReply
      ).use.people.map((p) => p.name);
    expect(await people(old.use.id)).toEqual([]);
    // A school that came stays named; the person in the register doesn't.
    expect(await people(group.use.id)).toEqual(["Invented School"]);
    expect(await people(recent.use.id)).toEqual(["Ada Invented", "Invented School"]);
    const years = await call("GET", "/api/collection-use-years?from=2018&to=2018", "manager");
    expect((years.json as { years: { kind: string | null; uses: number }[] }).years.at(-1)).toEqual(
      { year: 2018, kind: null, uses: 2, visitors: 48, objects: 2 },
    );
  });
});
