// What a record needs, and its planned condition checks, over HTTP (S-632,
// D-671): read by people who may view the site's whole catalog, saved as a
// new version by those who may edit it, a stale save refused; a planned
// check is due until one is made once it was due, whoever makes it; and a
// reminder names it by its record. Everything here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import { daysAfter } from "@oculus/core/care-tasks";
import { sql } from "@oculus/db";
import { codesOf, makeCareWorld, type CareWorld, type PersonName } from "./care.fixtures.js";
import type { CareReminderMailInput } from "./mail-messages.js";

let c: CareWorld;
let today = "";

beforeAll(async () => {
  c = await makeCareWorld();
  today = await c.today();
}, 120_000);
afterAll(() => c.close());

const save = (
  as: PersonName,
  id: string,
  expectedVersion: number,
  needs: Record<string, unknown>,
) => c.call("PUT", `/api/records/${id}/care-needs`, as, { needs, expectedVersion });
const read = (as: PersonName, id: string) => c.call("GET", `/api/records/${id}/care-needs`, as);
const planned = async (as: PersonName, query = "") =>
  (await c.call("GET", `/api/planned-checks${query}`, as)).json.checks as {
    recordId: string;
    state: string;
    lastCheckOn: string | null;
    remindedAt: string | null;
  }[];
const check = (id: string, checkedOn: string) =>
  c.call("POST", `/api/records/${id}/condition-checks`, "cataloger", {
    check: { checkedOn, checkedBy: "Invented Checker", condition: "good", reason: "routine" },
  });

describe("what a record needs", () => {
  it("is saved as versions by those who may edit, and read by those who may view", async () => {
    const id = await c.record(c.w.a1, "Invented feather hat");
    expect((await read("reader", id)).json).toMatchObject({
      version: 0,
      needs: { hazards: "", nextCheckOn: null },
      checkState: null,
      mayEdit: false,
      history: [],
    });
    const first = await save("cataloger", id, 0, {
      hazards: "Arsenic in the feathers.",
      handling: "Nitrile gloves.",
    });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ version: 1, mayEdit: true });
    const second = await save("cataloger", id, 1, {
      hazards: "Arsenic in the feathers.",
      display: "50 lux at most.",
      nextCheckOn: daysAfter(today, 200),
    });
    expect(second.json).toMatchObject({
      version: 2,
      checkState: "later",
      needs: { handling: "", display: "50 lux at most." },
      history: [
        { version: 2, savedBy: "Invented Cataloger" },
        { version: 1, handling: "Nitrile gloves." },
      ],
    });
    expect((await save("cataloger", id, 1, {})).status).toBe(412);
    expect((await save("reader", id, 2, {})).status).toBe(403);
    expect((await save("other", id, 2, {})).status).toBe(404);
    expect((await read("other", id)).status).toBe(404);
    expect((await read("stranger", id)).status).toBe(404);
    expect(codesOf(await save("cataloger", id, 2, { nextCheckOn: "soon" }))).toEqual([
      "invalid_date",
    ]);
    expect(codesOf(await save("cataloger", id, 2, { price: "5" }))).toEqual(["invalid_request"]);
    await expect(
      c.w.db.execute(sql`DELETE FROM public.record_care_needs WHERE record_id = ${id}::uuid`),
    ).rejects.toThrow(/never changed or deleted/);
  });

  it("goes with a deleted record", async () => {
    const id = await c.record(c.w.a1, "Invented mistake");
    await save("cataloger", id, 0, { packing: "Acid-free tissue." });
    const gone = await c.w.service.deleteRecord(
      { organizationId: c.w.a, actor: `user:${c.w.root}`, siteId: c.w.a1 },
      id as RecordId,
      { expectedVersion: 1 },
    );
    expect(gone.ok).toBe(true);
    expect((await read("cataloger", id)).status).toBe(404);
  });
});

describe("a planned condition check", () => {
  it("is due until a check is made once it was due", async () => {
    const id = await c.record(c.w.a1, "Invented wooden plough");
    await save("cataloger", id, 0, { nextCheckOn: daysAfter(today, -30) });
    // One made long before the planned day doesn't count.
    expect((await check(id, daysAfter(today, -60))).status).toBe(201);
    expect((await planned("reader", "?due=true")).find((p) => p.recordId === id)).toMatchObject({
      state: "overdue",
      lastCheckOn: daysAfter(today, -60),
    });
    expect(await planned("other")).toEqual([]);
    expect(await planned("stranger")).toEqual([]);
    expect((await c.call("GET", `/api/planned-checks?siteId=${c.w.a1}`, "other")).status).toBe(404);
    expect((await check(id, today)).status).toBe(201);
    expect((await planned("reader")).map((p) => p.recordId)).not.toContain(id);
    expect((await read("reader", id)).json.checkState).toBeNull();
    // The next one, a year on, is planned but not due.
    await save("cataloger", id, 1, { nextCheckOn: daysAfter(today, 365) });
    expect((await planned("reader")).map((p) => p.recordId)).toContain(id);
    expect((await planned("reader", "?due=true")).map((p) => p.recordId)).not.toContain(id);
  });

  it("is reminded of by its record, once a week", async () => {
    const queued: CareReminderMailInput[] = [];
    const mailing = await c.server({
      care: {
        remind: (m) => {
          queued.push(m);
          return Promise.resolve();
        },
      },
    });
    const id = await c.record(c.w.a1, "Invented glass negative");
    await save("cataloger", id, 0, { nextCheckOn: today });
    const send = (as: PersonName) =>
      c.callOn(mailing, "POST", "/api/care-reminders", as, { itemIds: [id] });
    expect((await send("reader")).json.skipped).toEqual([{ itemId: id, why: "not_found" }]);
    const sent = await send("cataloger");
    expect(sent.json).toMatchObject({ reminded: 1, skipped: [] });
    expect(queued[0]?.lines).toEqual([
      { what: "Condition check", target: "Invented glass negative", dueOn: today },
    ]);
    expect((await send("cataloger")).json.skipped).toEqual([
      { itemId: id, why: "recently_reminded" },
    ]);
    expect((await planned("cataloger")).find((p) => p.recordId === id)?.remindedAt).not.toBeNull();
  });
});
