// Documentation plans, collections reviews and audits over HTTP (S-633,
// D-680): progress read from the records, a review's results and its end,
// an audit nobody checks their own work in, discrepancies followed to fixed,
// who may read and change them, and whose an object in an inventory is.
// Every person, place and record here is invented.
import { sql } from "@oculus/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { actorOf, field, makeAs, makeObject, ok } from "./staff-api.fixtures.js";
import { codesOf, makeStaffCaller, type StaffCaller } from "./staff-caller.fixtures.js";

/** The parts of the replies these tests read. */
interface Json {
  id: string;
  mayEdit: boolean;
  plans: { projects: unknown[] }[];
  projects: { id: string }[];
  people: { name: string }[];
  review: { id: string; finishedOn: string | null };
  results: unknown[];
  audit: { id: string; open: number };
  audits: unknown[];
  checks: { recordId: string }[];
  inventory: { id: string; entries: { recordId: string; owner: unknown }[] };
}

let c: StaffCaller<Json>;
const ids = { lamp: "", kettle: "", saddle: "", far: "", shelf: "", plan: "" };
const root = () => ({ organizationId: c.w.a, actor: actorOf(c.w.root) });

beforeAll(async () => {
  c = await makeStaffCaller<Json>();
  const { w } = c;
  ids.lamp = (await makeObject(w, w.a, w.a1, "Invented lamp")).id;
  ids.kettle = (await makeObject(w, w.a, w.a1, "Invented kettle")).id;
  ids.saddle = (await makeObject(w, w.a, w.a1, "Invented saddle")).id;
  ids.far = (await makeObject(w, w.a, w.a2, "Invented far clock")).id;
  ids.shelf = ok(
    await w.service.saveStorageLocation(
      root(),
      null,
      { siteId: w.a1, kind: "storage", name: "Invented room", level: 0 },
      { expectedVersion: 0 },
    ),
  ).location.id;
  const move = (recordId: string, user = w.root) =>
    w.service.recordMove(
      { organizationId: w.a, actor: actorOf(user) },
      {
        recordId,
        locationId: ids.shelf,
        movedOn: "2026-01-02",
        reason: "placement",
      },
    );
  ok(await move(ids.lamp, w.cataloger));
  ok(await move(ids.saddle));
}, 120_000);

afterAll(async () => {
  await c.close();
});

describe("documentation plans", () => {
  const plan = {
    title: "Backlog plan",
    objectives: "Find a place for everything",
    startsOn: "2026-12-01",
  };

  it("count the site's backlog and read a project's progress from it", async () => {
    const empty = await c.call("GET", `/api/documentation-plans?siteId=${c.w.a1}`, "reader");
    expect(empty.json).toMatchObject({
      plans: [],
      mayEdit: false,
      backlog: { objects: 3, counts: { no_place: 1, no_accession: 3, never_checked: 3 } },
    });
    const made = await c.call("POST", "/api/documentation-plans", "cataloger", {
      siteId: c.w.a1,
      plan,
    });
    expect(made.status).toBe(201);
    ids.plan = made.json.id;
    const staff = await c.call("GET", `/api/documentation-staff?siteId=${c.w.a1}`, "cataloger");
    const names = staff.json.people.map((p) => p.name);
    expect(names).toContain("Invented Cataloger");
    expect(names).not.toContain("Invented Reader");
    const project = {
      title: "Shelve the rest",
      procedure: "location",
      measure: "no_place",
      target: 0,
      ownerId: c.w.cataloger,
      dueOn: "2027-06-30",
      state: "under_way",
    };
    const url = `/api/documentation-plans/${ids.plan}/projects`;
    const added = await c.call("POST", url, "cataloger", { project });
    expect(added.json.projects).toMatchObject([
      { startCount: 1, countNow: 1, percent: 0, ownerName: "Invented Cataloger", version: 1 },
    ]);
    ok(
      await c.w.service.recordMove(root(), {
        recordId: ids.kettle,
        locationId: ids.shelf,
        movedOn: "2026-02-02",
        reason: "placement",
      }),
    );
    const after = await c.call("GET", `/api/documentation-plans?siteId=${c.w.a1}`, "reader");
    expect(after.json.plans[0]?.projects[0]).toMatchObject({ countNow: 0, percent: 100 });
    // Someone with no right to edit the site's records can't be named.
    const named = await c.call("POST", url, "cataloger", {
      project: { ...project, ownerId: c.w.reader },
    });
    expect(codesOf(named)).toEqual(["unknown_person"]);
    const id = added.json.projects[0]?.id ?? "";
    const change = { project: { ...project, state: "done" }, expectedVersion: 1 };
    const done = await c.call("PUT", `/api/documentation-projects/${id}`, "cataloger", change);
    expect(done.json.projects[0]).toMatchObject({ state: "done", startCount: 1, version: 2 });
    expect(
      (await c.call("PUT", `/api/documentation-projects/${id}`, "cataloger", change)).status,
    ).toBe(412);
  });

  it("are changed at the version read, closed not deleted, and only by editors of the site", async () => {
    const url = `/api/documentation-plans/${ids.plan}`;
    const body = { plan: { ...plan, closed: true }, expectedVersion: 1 };
    expect((await c.call("PUT", url, "reader", body)).status).toBe(403);
    for (const as of ["other", "stranger", "donor"] as const) {
      expect((await c.call("PUT", url, as, body)).status).toBe(404);
      expect((await c.call("GET", `/api/documentation-plans?siteId=${c.w.a1}`, as)).status).toBe(
        404,
      );
    }
    expect((await c.call("PUT", url, "cataloger", body)).json).toMatchObject({ closed: true });
    expect((await c.call("PUT", url, "cataloger", body)).status).toBe(412);
    const late = await c.call("POST", `${url}/projects`, "cataloger", {
      project: { title: "x", procedure: "other" },
    });
    expect(codesOf(late)).toEqual(["closed"]);
    await expect(c.w.db.execute(sql`DELETE FROM public.documentation_plans`)).rejects.toThrow(
      /never deleted/,
    );
  });
});

describe("collections reviews", () => {
  it("score records on the review's criteria, keep the latest, and finish for good", async () => {
    const review = {
      title: "Metalwork",
      method: "Two people score each.",
      criteria: [
        { label: "Relevance", max: 5 },
        { label: "Condition", max: 3 },
      ],
      startsOn: "2026-01-01",
      recommendations: "",
    };
    const made = await c.call("POST", "/api/collection-reviews", "cataloger", {
      siteId: c.w.a1,
      review,
    });
    expect(made.status).toBe(201);
    const url = `/api/collection-reviews/${made.json.review.id}`;
    expect(
      codesOf(await c.call("PUT", url, "cataloger", { review, expectedVersion: 1, finish: true })),
    ).toEqual(["nothing_reviewed"]);
    const result = {
      recordId: ids.lamp,
      scores: [5, 1],
      recommendation: "deaccession",
      reviewedOn: "2026-01-05",
    };
    const add = (body: unknown, as: "cataloger" | "reader" = "cataloger") =>
      c.call("POST", `${url}/results`, as, { result: body });
    expect((await add(result, "reader")).status).toBe(403);
    expect((await add(result)).status).toBe(201);
    expect((await add({ ...result, recordId: ids.far })).status).toBe(404);
    expect(codesOf(await add({ ...result, scores: [5] }))).toEqual(["invalid_scores"]);
    const again = await add({ ...result, recommendation: "conserve", note: "Rusty" });
    expect(again.json.review).toMatchObject({ keep: 0, conserve: 1, deaccession: 0 });
    expect(again.json.results).toMatchObject([
      { title: "Invented lamp", recommendation: "conserve", recordedBy: "Invented Cataloger" },
    ]);
    // Both results are kept; the record itself is untouched.
    const [kept] = await c.w.db.rows<{ n: string }>(
      sql`SELECT count(*) AS n FROM public.collection_review_results`,
    );
    expect(Number(kept?.n)).toBe(2);
    expect(
      codesOf(
        await c.call("PUT", url, "cataloger", {
          review: { ...review, criteria: [{ label: "Other", max: 5 }] },
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["in_use"]);
    const done = await c.call("PUT", url, "cataloger", {
      review: { ...review, recommendations: "Treat the lamp." },
      expectedVersion: 1,
      finish: true,
    });
    expect(done.json.review.finishedOn).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(codesOf(await add(result))).toEqual(["finished"]);
    expect((await c.call("GET", url, "reader")).json.mayEdit).toBe(false);
    expect((await c.call("GET", url, "stranger")).status).toBe(404);
    await expect(
      c.w.db.execute(sql`UPDATE public.collection_reviews SET version = version + 1`),
    ).rejects.toThrow(/finished/);
  });
});

describe("audits", () => {
  it("draw a sample, refuse a check of one's own work, and follow a discrepancy to fixed", async () => {
    const audit = { title: "Room check", area: "location", scope: "The invented room" };
    const made = await c.call("POST", "/api/collection-audits", "cataloger", {
      siteId: c.w.a1,
      audit: { ...audit, sampleSize: 50 },
    });
    expect(made.status).toBe(201);
    expect(made.json.audit).toMatchObject({ sample: "random", sampledFrom: 3, pending: 3 });
    const id = made.json.audit.id;
    const url = `/api/collection-audits/${id}`;
    const check = (record: string, as: "cataloger" | "manager" | "reader", body: unknown) =>
      c.call("POST", `${url}/records/${record}/check`, as, body);
    // The cataloger put the lamp there, so someone else checks it.
    expect(codesOf(await check(ids.lamp, "cataloger", { outcome: "right" }))).toEqual(["own_work"]);
    await expect(
      c.w.db.execute(sql`
        UPDATE public.collection_audit_checks
        SET outcome = 'right', done_by = ARRAY[${c.w.cataloger}::uuid],
            checked_by = ${c.w.cataloger}::uuid, checked_at = clock_timestamp()
        WHERE record_id = ${ids.lamp}::uuid`),
    ).rejects.toThrow(/not_own_work/);
    expect((await check(ids.lamp, "reader", { outcome: "right" })).status).toBe(403);
    expect((await check(ids.far, "manager", { outcome: "right" })).status).toBe(404);
    expect(codesOf(await check(ids.lamp, "manager", { outcome: "discrepancy" }))).toEqual([
      "required",
    ]);
    expect(
      (await check(ids.lamp, "manager", { outcome: "discrepancy", finding: "On the wrong shelf" }))
        .status,
    ).toBe(200);
    expect((await check(ids.kettle, "manager", { outcome: "right" })).status).toBe(200);
    const finish = { findings: "One of three wrong.", expectedVersion: 1 };
    expect(codesOf(await c.call("POST", `${url}/finish`, "manager", finish))).toEqual([
      "not_checked",
    ]);
    expect((await check(ids.saddle, "cataloger", { outcome: "right" })).status).toBe(200);
    const done = await c.call("POST", `${url}/finish`, "manager", finish);
    expect(done.json.audit).toMatchObject({ right: 2, discrepancies: 1, open: 1, pending: 0 });
    expect(codesOf(await check(ids.lamp, "manager", { outcome: "right" }))).toEqual(["finished"]);
    const fix = (record: string, body: unknown) =>
      c.call("POST", `${url}/records/${record}/fix`, "cataloger", body);
    expect(codesOf(await fix(ids.lamp, { fixedOn: "2999-01-01" }))).toEqual(["invalid_date"]);
    expect((await fix(ids.kettle, { fixedOn: "2026-12-01" })).status).not.toBe(200);
    const fixed = await fix(ids.lamp, { fixedOn: "2026-12-01", fix: "Moved back" });
    expect(fixed.json.audit.open).toBe(0);
    expect(fixed.json.checks.find((x) => x.recordId === ids.lamp)).toMatchObject({
      checkedBy: "Invented Manager",
      fixedBy: "Invented Cataloger",
      fix: "Moved back",
    });
    expect((await fix(ids.lamp, { fixedOn: "2026-12-02" })).status).not.toBe(200);
  });

  it("take records named by hand only when there is something of theirs to check", async () => {
    const start = (audit: Record<string, unknown>, as: "cataloger" | "reader" = "cataloger") =>
      c.call("POST", "/api/collection-audits", as, {
        siteId: c.w.a1,
        audit: { title: "By hand", area: "catalog", scope: "Two", ...audit },
      });
    const made = await start({ recordIds: [ids.saddle, ids.lamp] });
    expect(made.json.audit).toMatchObject({ sample: "chosen", sampledFrom: null });
    expect(made.json.checks.map((x) => x.recordId)).toEqual([ids.saddle, ids.lamp]);
    expect((await start({ sampleSize: 1 }, "reader")).status).toBe(403);
    expect(codesOf(await start({ recordIds: [ids.far] }))).toEqual(["nothing_to_check"]);
    expect(codesOf(await start({ area: "condition", sampleSize: 5 }))).toEqual([
      "nothing_to_check",
    ]);
    expect(codesOf(await start({}))).toEqual(["invalid_number"]);
    expect(codesOf(await start({ sampleSize: 1, recordIds: [ids.lamp] }))).toEqual([
      "invalid_list",
    ]);
    const list = await c.call("GET", `/api/collection-audits?siteId=${c.w.a1}`, "reader");
    expect(list.json.audits).toHaveLength(2);
  });
});

describe("an inventory", () => {
  it("says whose an object is beside its place, by name only to those who may know", async () => {
    const { w } = c;
    ok(
      await w.service.saveTemplate(
        root(),
        { key: "t-agent", label: "Agent", appliesTo: ["agent"], fields: [field("note", "text")] },
        { expectedVersion: 0 },
      ),
    );
    const lender = await makeAs(w, w.a, w.a1, {
      kind: "agent",
      agentType: "organization",
      title: "Invented Railroad Club",
      templateKey: "t-agent",
      fields: {},
    });
    ok(
      await w.service.saveLoan(
        root(),
        null,
        {
          number: "LI-1",
          direction: "in",
          agentId: lender,
          beginOn: "2026-01-01",
          endOn: "2027-12-31",
          status: "agreed",
          statusOn: "2026-01-01",
          items: [{ recordId: ids.lamp }],
        },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await w.service.saveIntake(
        root(),
        null,
        {
          siteId: w.a1,
          number: "E-1",
          status: "open",
          enteredOn: "2026-10-01",
          reason: "identification",
          owner: { name: "Invented Neighbour" },
          objects: [{ description: "A saddle", recordId: ids.saddle }],
        },
        { expectedVersion: 0 },
      ),
    );
    const made = await c.call("POST", "/api/inventories", "cataloger", {
      siteId: w.a1,
      name: "Room",
      scope: { kind: "site" },
    });
    const owners = (json: Json) =>
      Object.fromEntries(json.inventory.entries.map((e) => [e.recordId, e.owner]));
    // A cataloger reads the loan, not the intake; a reader neither; a manager both.
    expect(owners(made.json)).toEqual({
      [ids.lamp]: { from: "loan", name: "Invented Railroad Club" },
      [ids.saddle]: { from: "intake", name: null },
      [ids.kettle]: null,
    });
    const url = `/api/inventories/${made.json.inventory.id}`;
    expect(owners((await c.call("GET", url, "reader")).json)[ids.lamp]).toEqual({
      from: "loan",
      name: null,
    });
    expect(owners((await c.call("GET", url, "root")).json)[ids.saddle]).toEqual({
      from: "intake",
      name: "Invented Neighbour",
    });
  });
});
