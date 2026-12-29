// Rights records over HTTP (S-629, D-710): recorded and changed by people who
// may edit the site's whole catalog, read by those who may view it; a record
// or person out of sight can't be named; what is about to end listed apart
// and reminded of once a week, naming no other site's record; every save
// kept, and a record or person one names kept too. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { daysAfter } from "@oculus/core/care-tasks";
import { sql } from "@oculus/db";
import { codesOf, makeCareWorld, type CareWorld, type PersonName } from "./care.fixtures.js";
import type { DateReminderMailInput } from "./mail-messages.js";

let c: CareWorld;
let today = "";
let print = "";
let scan = "";
let onTwo = "";
let maker = "";

beforeAll(async () => {
  c = await makeCareWorld();
  today = await c.today();
  print = await c.record(c.w.a1, "Invented print");
  scan = await c.record(c.w.a1, "Invented scan", {
    kind: "digital_asset",
    represents: print,
    mediaType: "image/tiff",
  });
  onTwo = await c.record(c.w.a2, "Invented other-site poster");
  maker = await c.record(c.w.a1, "Invented Maker", { kind: "agent", agentType: "person" });
}, 120_000);
afterAll(() => c.close());

const right = (extra: Record<string, unknown> = {}) => ({
  kind: "right",
  type: "copyright",
  party: "Invented Maker",
  objects: [print],
  ...extra,
});
const post = (as: PersonName, extra: Record<string, unknown> = {}, siteId: string = c.w.a1) =>
  c.call("POST", "/api/rights-records", as, { siteId, rights: right(extra) });
const idOf = (r: { json: Record<string, unknown> }) => r.json.id as string;
const listed = async (query: string, as: PersonName = "cataloger") =>
  (await c.call("GET", `/api/rights-records${query}`, as)).json.rights as {
    id: string;
    state: string;
  }[];

describe("rights records", () => {
  it("are recorded, listed by record, changed at the version read, and never deleted", async () => {
    expect((await post("reader")).status).toBe(403);
    expect((await post("other")).status).toBe(404);
    expect((await post("cataloger", {}, c.w.a2)).status).toBe(404);
    expect(codesOf(await post("cataloger", { objects: [onTwo] }))).toEqual(["unknown_record"]);
    expect(codesOf(await post("cataloger", { objects: [maker] }))).toEqual(["unknown_record"]);
    expect(codesOf(await post("cataloger", { partyId: print }))).toEqual(["unknown_record"]);
    expect(codesOf(await post("cataloger", { price: 5 }))).toEqual(["invalid_request"]);
    expect(codesOf(await post("cataloger", { holder: "not_found", party: "" }))).toEqual([
      "search_required",
    ]);
    const made = await post("cataloger", { partyId: maker, objects: [print, scan] });
    expect(made.status, made.body).toBe(201);
    expect(made.json).toMatchObject({
      version: 1,
      state: "in_force",
      mayEdit: true,
      titles: { [print]: "Invented print", [scan]: "Invented scan", [maker]: "Invented Maker" },
    });
    const id = idOf(made);
    const url = `/api/rights-records/${id}`;
    expect((await listed(`?recordId=${scan}`, "reader")).map((r) => r.id)).toEqual([id]);
    expect((await listed(`?siteId=${c.w.a1}`, "reader")).map((r) => r.id)).toEqual([id]);
    expect(await listed("", "other")).toEqual([]);
    // Whether one may be recorded at the record's own site (S-1776).
    const mayAdd = async (as: PersonName) =>
      (await c.call("GET", `/api/rights-records?recordId=${print}`, as)).json.mayAdd;
    expect([await mayAdd("cataloger"), await mayAdd("reader")]).toEqual([true, false]);
    expect((await c.call("GET", "/api/rights-records?due=no", "reader")).status).toBe(400);
    expect((await c.call("GET", url, "reader")).json.mayEdit).toBe(false);
    expect((await c.call("GET", url, "other")).status).toBe(404);
    expect((await c.call("GET", url, "stranger")).status).toBe(404);
    const put = (as: PersonName, expectedVersion: number, extra = {}) =>
      c.call("PUT", url, as, { rights: right(extra), expectedVersion });
    expect((await put("reader", 1)).status).toBe(403);
    expect((await put("other", 1)).status).toBe(404);
    const ended = await put("cataloger", 1, { status: "ended" });
    expect(ended.json).toMatchObject({ version: 2, state: "closed" });
    expect(ended.json.history).toHaveLength(2);
    expect((await put("cataloger", 1)).status).toBe(412);
    // The scan is named only by the first version now.
    expect(await listed(`?recordId=${scan}`)).toEqual([]);
    await expect(
      c.w.db.execute(sql`DELETE FROM public.rights_records WHERE id = ${id}::uuid`),
    ).rejects.toThrow();
    for (const kept of [scan, maker]) {
      const gone = await c.w.service.deleteRecord(
        { organizationId: c.w.a, actor: `user:${c.w.root}`, siteId: c.w.a1 },
        kept as never,
        { expectedVersion: 1 },
      );
      expect(gone.ok ? [] : gone.issues.map((i) => i.code)).toContain("has_rights_records");
    }
  });
});

describe("reminders", () => {
  it("go to the site's editors for what ends soon or has ended, once a week", async () => {
    const queued: DateReminderMailInput[] = [];
    const mailing = await c.server({
      dates: {
        remind: (m) => {
          queued.push(m);
          return Promise.resolve();
        },
      },
    });
    const send = (as: PersonName, itemIds: unknown, note?: string) =>
      c.callOn(mailing, "POST", "/api/rights-reminders", as, {
        itemIds,
        ...(note === undefined ? {} : { note }),
      });
    const soon = daysAfter(today, 20);
    const ending = idOf(await post("cataloger", { kind: "granted", party: "A.", endsOn: soon }));
    // Recorded by a system manager, who sees both sites' records.
    const gone = idOf(
      await post("root", {
        kind: "received",
        party: "B.",
        startsOn: "2020-01-01",
        endsOn: "2020-02-01",
        objects: [onTwo],
      }),
    );
    const far = idOf(await post("cataloger", { endsOn: daysAfter(today, 400) }));
    expect((await listed(`?siteId=${c.w.a1}&due=true`)).map((r) => [r.id, r.state])).toEqual([
      [gone, "expired"],
      [ending, "ending"],
    ]);
    expect(
      (await c.call("POST", "/api/rights-reminders", "cataloger", { itemIds: [ending] })).status,
    ).toBe(409);
    expect((await send("cataloger", [])).status).toBe(422);
    expect((await send("reader", [ending])).json).toEqual({
      sent: 0,
      reminded: 0,
      skipped: [{ itemId: ending, why: "not_found" }],
    });
    expect(queued).toEqual([]);
    const sent = await send("cataloger", [ending, gone, far], "Please renew.");
    expect(sent.json).toMatchObject({
      reminded: 2,
      sent: queued.length,
      skipped: [{ itemId: far, why: "not_due" }],
    });
    expect(queued.length).toBeGreaterThan(0);
    expect(queued.some((m) => /^(reader|other)-/.test(m.email))).toBe(false);
    expect(queued[0]).toMatchObject({
      about: "rights",
      note: "Please renew.",
      lines: [
        { what: "A license ends: A.", target: "Invented print", dueOn: soon },
        // Another site's record isn't named to people who may not see it.
        { what: "A permission ends: B.", target: "A record", dueOn: "2020-02-01" },
      ],
    });
    expect((await send("cataloger", [ending])).json.skipped).toEqual([
      { itemId: ending, why: "recently_reminded" },
    ]);
    const read = await c.call("GET", `/api/rights-records/${ending}`, "reader");
    expect(read.json.remindedAt).not.toBeNull();
  });
});
