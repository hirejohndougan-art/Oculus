// Recurring care over HTTP (S-555, D-670): tasks on a record or a storage
// place, read by people who may view the site's whole catalog and made,
// changed and done by those who may edit it; one out of reach answers 404;
// doing one keeps the day, writes the routine condition check or finished
// treatment chosen and sets the next date; nothing is deleted, by the
// service or the database; reminders reach who a task names, or everyone
// who may do it, once a week. Everything here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId } from "@oculus/core";
import { daysAfter, nextDueAfter } from "@oculus/core/care-tasks";
import { sql } from "@oculus/db";
import { codesOf, makeCareWorld, type CareWorld } from "./care.fixtures.js";
import type { CareReminderMailInput } from "./mail-messages.js";

let c: CareWorld;
let saddle = "";
let onTwo = "";
let person = "";
let room = "";
let box = "";
let today = "";

beforeAll(async () => {
  c = await makeCareWorld();
  saddle = await c.record(c.w.a1, "Invented saddle");
  onTwo = await c.record(c.w.a2, "Invented other-site trunk");
  person = await c.record(c.w.a1, "Invented Saddler", { kind: "agent", agentType: "person" });
  room = await c.place("Invented vault");
  box = await c.place("Box 7", {
    level: 1,
    parentId: room,
    container: true,
    containerType: "Box",
    indicator: "Box 7",
  });
  today = await c.today();
}, 120_000);

afterAll(() => c.close());

interface Task {
  id: string;
  version: number;
  nextDue: string;
  lastDone: string | null;
  state: string | null;
  targetLabel: string;
  siteId: string;
  mine: boolean;
  mayEdit: boolean;
  remindedAt: string | null;
}
const taskOf = (r: { json: Record<string, unknown> }) => r.json as unknown as Task;
const listed = (r: { json: Record<string, unknown> }) => r.json.tasks as Task[];
const fields = (extra: Record<string, unknown> = {}) => ({
  what: "Oil the leather",
  everyMonths: 6,
  nextDue: daysAfter(today, 3),
  ...extra,
});
const add = async (extra: Record<string, unknown>, as: "root" | "cataloger" = "cataloger") => {
  const made = await c.call("POST", "/api/care-tasks", as, { task: fields(extra) });
  expect(made.body).not.toContain("issues");
  expect(made.status).toBe(201);
  return taskOf(made);
};

describe("care tasks", () => {
  it("are made on a record or a place, and listed soonest due first", async () => {
    const onRecord = await add({ recordId: saddle });
    expect(onRecord).toMatchObject({
      targetLabel: "Invented saddle",
      siteId: c.w.a1,
      state: "soon",
      mayEdit: true,
      mine: false,
      lastDone: null,
      version: 1,
    });
    const onBox = await add({
      what: "Change the silica gel",
      locationId: box,
      siteId: c.w.a1,
      nextDue: daysAfter(today, -1),
      assigneeId: c.w.cataloger,
    });
    expect(onBox.targetLabel).toContain("Box 7");
    expect(onBox.targetLabel).toContain("Invented vault");
    expect(onBox).toMatchObject({ state: "overdue", mine: true });
    const all = await c.call("GET", "/api/care-tasks", "reader");
    expect(listed(all).map((t) => t.id)).toEqual([onBox.id, onRecord.id]);
    expect(listed(all).every((t) => !t.mayEdit)).toBe(true);
    const byRecord = await c.call("GET", `/api/care-tasks?recordId=${saddle}`, "cataloger");
    expect(listed(byRecord).map((t) => t.id)).toEqual([onRecord.id]);
    expect(byRecord.json.mayAdd).toBe(true);
    const byPlace = await c.call("GET", `/api/care-tasks?locationId=${box}`, "cataloger");
    expect(listed(byPlace).map((t) => t.id)).toEqual([onBox.id]);
    expect(byPlace.json.mayAdd).toBe(true);
    expect((await c.call("GET", `/api/care-tasks?locationId=${box}`, "reader")).json.mayAdd).toBe(
      false,
    );
    // The other site's people see neither.
    expect(listed(await c.call("GET", "/api/care-tasks", "other"))).toEqual([]);
    expect(listed(await c.call("GET", "/api/care-tasks", "stranger"))).toEqual([]);
  });

  it("list only what is due when asked", async () => {
    const later = await add({ recordId: saddle, what: "Wax it", nextDue: daysAfter(today, 40) });
    expect(later.state).toBe("later");
    const due = listed(await c.call("GET", "/api/care-tasks?due=true", "cataloger"));
    expect(due.length).toBeGreaterThan(0);
    expect(due.map((t) => t.id)).not.toContain(later.id);
  });

  it("refuse what isn't there, isn't theirs or doesn't check", async () => {
    const post = async (as: "cataloger" | "reader" | "other", task: Record<string, unknown>) => {
      const r = await c.call("POST", "/api/care-tasks", as, { task: fields(task) });
      return [r.status, ...codesOf(r)];
    };
    expect(await post("reader", { recordId: saddle })).toEqual([403]);
    expect(await post("other", { recordId: saddle })).toEqual([404]);
    expect(await post("cataloger", { recordId: onTwo })).toEqual([404]);
    expect(await post("cataloger", { recordId: person })).toEqual([404]);
    expect(await post("cataloger", { recordId: newRecordId() })).toEqual([404]);
    expect(await post("cataloger", { locationId: box, siteId: c.w.a2 })).toEqual([404]);
    expect(await post("cataloger", { locationId: newRecordId(), siteId: c.w.a1 })).toEqual([404]);
    expect(await post("cataloger", {})).toEqual([422, "one_target"]);
    expect(await post("cataloger", { recordId: saddle, locationId: box })).toEqual([
      422,
      "one_target",
    ]);
    expect(await post("cataloger", { recordId: saddle, everyMonths: 0 })).toEqual([
      422,
      "invalid_number",
    ]);
    // Only someone who may edit the site's records is named.
    expect(await post("cataloger", { recordId: saddle, assigneeId: c.w.reader })).toEqual([
      422,
      "unknown_person",
    ]);
    const staff = await c.call("GET", `/api/care-staff?siteId=${c.w.a1}`, "cataloger");
    const ids = (staff.json.people as { userId: string }[]).map((p) => p.userId);
    expect(ids).toContain(c.w.cataloger);
    expect(ids).not.toContain(c.w.reader);
    expect(ids).not.toContain(c.w.other);
    expect((await c.call("GET", `/api/care-staff?siteId=${c.w.a1}`, "reader")).status).toBe(403);
    expect((await c.call("GET", `/api/care-staff?siteId=${c.w.a1}`, "other")).status).toBe(404);
  });

  it("are changed at the version read, stopped, and never deleted", async () => {
    const task = await add({ recordId: saddle, what: "Dust it" });
    const put = (as: "cataloger" | "reader" | "other", expectedVersion: number, extra = {}) =>
      c.call("PUT", `/api/care-tasks/${task.id}`, as, {
        task: fields({ what: "Dust it gently", ...extra }),
        expectedVersion,
      });
    expect((await put("reader", 1)).status).toBe(403);
    expect((await put("other", 1)).status).toBe(404);
    const changed = await put("cataloger", 1);
    expect(changed.json).toMatchObject({ what: "Dust it gently", version: 2 });
    expect((await put("cataloger", 1)).status).toBe(412);
    const stopped = await put("cataloger", 2, { stopped: true });
    expect(stopped.json).toMatchObject({ stopped: true, state: null });
    expect(
      listed(await c.call("GET", "/api/care-tasks?due=true", "cataloger")).map((t) => t.id),
    ).not.toContain(task.id);
    const done = await c.call("POST", `/api/care-tasks/${task.id}/done`, "cataloger", {
      done: { doneOn: today },
      expectedVersion: 3,
    });
    expect(codesOf(done)).toEqual(["stopped"]);
    await expect(
      c.w.db.execute(sql`DELETE FROM public.care_tasks WHERE id = ${task.id}::uuid`),
    ).rejects.toThrow(/never deleted/);
  });
});

describe("a task done", () => {
  const done = (
    id: string,
    expectedVersion: number,
    body: Record<string, unknown>,
    as: "cataloger" | "manager" | "reader" = "cataloger",
  ) =>
    c.call("POST", `/api/care-tasks/${id}/done`, as, {
      done: { doneOn: today, ...body },
      expectedVersion,
    });

  it("sets the next date from the day it was done and keeps the history", async () => {
    const task = await add({ locationId: room, siteId: c.w.a1, what: "Empty the dehumidifier" });
    const once = await done(task.id, 1, { note: "Half full." });
    expect(once.json).toMatchObject({
      nextDue: nextDueAfter(today, 6),
      lastDone: today,
      state: "later",
      version: 2,
    });
    expect((await done(task.id, 1, {})).status).toBe(412);
    expect(codesOf(await done(task.id, 2, { doneOn: daysAfter(today, 1) }))).toEqual([
      "invalid_date",
    ]);
    expect(codesOf(await done(task.id, 2, { doneOn: daysAfter(today, -5) }))).toEqual([
      "before_last",
    ]);
    // A place has no condition check or treatment.
    expect(codesOf(await done(task.id, 2, { condition: "good" }))).toEqual(["no_record"]);
    expect((await done(task.id, 2, {}, "reader")).status).toBe(403);
    const read = await c.call("GET", `/api/care-tasks/${task.id}`, "reader");
    expect(read.json.done).toMatchObject([
      {
        doneOn: today,
        wasDue: task.nextDue,
        nextDue: nextDueAfter(today, 6),
        note: "Half full.",
        conditionCheckId: null,
        treatmentId: null,
        recordedBy: "Invented Cataloger",
      },
    ]);
    expect((await c.call("GET", `/api/care-tasks/${task.id}`, "other")).status).toBe(404);
    await expect(
      c.w.db.execute(sql`UPDATE public.care_done SET note = '' WHERE task_id = ${task.id}::uuid`),
    ).rejects.toThrow();
  });

  it("writes a routine condition check on the record when asked", async () => {
    const task = await add({ recordId: saddle, what: "Check the girth" });
    expect(codesOf(await done(task.id, 1, { condition: "fair", treatment: true }))).toEqual([
      "one_entry",
    ]);
    expect((await done(task.id, 1, { condition: "awful" })).status).toBe(422);
    const r = await done(task.id, 1, { condition: "fair", note: "Cracks at the buckle." });
    expect(r.status).toBe(200);
    const checks = await c.call("GET", `/api/records/${saddle}/condition-checks`, "reader");
    expect(checks.json.checks).toMatchObject([
      {
        condition: "fair",
        reason: "routine",
        checkedOn: today,
        checkedBy: "Invented Cataloger",
        note: "Check the girth\nCracks at the buckle.",
      },
    ]);
  });

  it("writes a finished treatment only for someone who may publish", async () => {
    const task = await add({ recordId: saddle, what: "Consolidate the flaking paint" });
    const refused = await done(task.id, 1, { treatment: true });
    expect(codesOf(refused)).toEqual(["needs_publish"]);
    const made = await done(task.id, 1, { treatment: true, note: "Methylcellulose." }, "manager");
    expect(made.status).toBe(200);
    const list = await c.call("GET", `/api/records/${saddle}/treatments`, "reader");
    expect(list.json.treatments).toMatchObject([
      {
        treatment: {
          status: "completed",
          proposal: "Consolidate the flaking paint",
          completedOn: today,
          methods: "Methylcellulose.",
          careTaskId: task.id,
        },
        version: 3,
      },
    ]);
    // Signed off by the one person who may publish, with no second approver (S-634).
    const [first] = list.json.treatments as {
      treatment: { proposedBy: string; approval: { by: string } };
    }[];
    expect(first?.treatment.approval.by).toBe(first?.treatment.proposedBy);
  });

  it("keeps the record it is on", async () => {
    const r = await c.w.service.deleteRecord(
      { organizationId: c.w.a, actor: `user:${c.w.root}`, siteId: c.w.a1 },
      saddle as never,
      { expectedVersion: 1 },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.code)).toContain("has_care_tasks");
  });
});

describe("reminders", () => {
  it("reach who a task names, or everyone who may do it, once a week", async () => {
    const queued: CareReminderMailInput[] = [];
    const mailing = await c.server({
      care: {
        remind: (m) => {
          queued.push(m);
          return Promise.resolve();
        },
      },
    });
    const send = (as: "cataloger" | "reader", body: unknown) =>
      c.callOn(mailing, "POST", "/api/care-reminders", as, body);
    const named = await add({
      recordId: saddle,
      what: "Turn the saddle",
      assigneeId: c.w.cataloger,
    });
    const anyone = await add({ locationId: room, siteId: c.w.a1, what: "Read the logger" });
    const later = await add({ recordId: saddle, nextDue: daysAfter(today, 90) });
    const itemIds = [named.id, anyone.id, later.id];
    expect((await c.call("POST", "/api/care-reminders", "cataloger", { itemIds })).status).toBe(
      409,
    );
    expect((await send("cataloger", { itemIds: [] })).status).toBe(422);
    expect((await send("reader", { itemIds: [named.id] })).json).toEqual({
      sent: 0,
      reminded: 0,
      skipped: [{ itemId: named.id, why: "not_found" }],
    });
    expect(queued).toEqual([]);
    const sent = await send("cataloger", { itemIds, note: "Before the holidays, please." });
    expect(sent.json).toMatchObject({
      reminded: 2,
      sent: queued.length,
      skipped: [{ itemId: later.id, why: "not_due" }],
    });
    const both = queued.filter((m) => m.lines.length === 2);
    expect(both).toHaveLength(1);
    expect(both[0]).toMatchObject({
      note: "Before the holidays, please.",
      lines: [
        { what: "Turn the saddle", target: "Invented saddle", dueOn: named.nextDue },
        { what: "Read the logger", target: "Invented vault" },
      ],
    });
    // The site's manager may do the unnamed one; the reader and the other site's people get nothing.
    expect(queued.length).toBeGreaterThan(1);
    expect(queued.some((m) => /^(reader|other)-/.test(m.email))).toBe(false);
    const again = await send("cataloger", { itemIds: [named.id] });
    expect(again.json.skipped).toEqual([{ itemId: named.id, why: "recently_reminded" }]);
    const now = listed(await c.call("GET", `/api/care-tasks?recordId=${saddle}`, "cataloger"));
    expect(now.find((t) => t.id === named.id)?.remindedAt).not.toBeNull();
  });
});
