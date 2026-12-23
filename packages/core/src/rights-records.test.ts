// Rights records' rules (S-629, D-710): a right, a permission received and a
// license granted; a holder not found needs a search; days, fees and records
// checked; when one is about to end. Everything is invented.
import { describe, expect, it } from "vitest";
import { checkRightsRecord, rightsState } from "./rights-records.js";

const TODAY = "2026-12-23";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const right = (extra: Record<string, unknown> = {}) => ({
  kind: "right",
  type: "copyright",
  party: "Invented Photographer",
  objects: [A],
  ...extra,
});
const codes = (extra: Record<string, unknown>) => {
  const r = checkRightsRecord(right(extra), TODAY);
  return r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);
};

describe("checkRightsRecord", () => {
  it("fills what is left out, and trims what is given", () => {
    const r = checkRightsRecord(right({ party: "  Invented Photographer " }), TODAY);
    expect(r).toMatchObject({
      ok: true,
      value: {
        status: "active",
        holder: "known",
        party: "Invented Photographer",
        partyId: null,
        searches: [],
        startsOn: null,
        endsOn: null,
        fee: null,
        remindDays: 60,
        objects: [A],
      },
    });
  });

  it("wants a search before a holder is called not found, and no name for one who isn't known", () => {
    expect(codes({ holder: "not_found", party: "" })).toEqual(["searches:search_required"]);
    const searches = [{ on: "2026-12-01", where: "Invented registry", result: "Nothing." }];
    expect(codes({ holder: "not_found", party: "", searches })).toEqual([]);
    expect(codes({ holder: "unknown", party: "" })).toEqual([]);
    expect(codes({ holder: "unknown" })).toEqual(["party:holder_named"]);
    expect(codes({ party: "" })).toEqual(["party:required"]);
    expect(codes({ searches: [{ on: "2026-12-24", where: "" }] })).toEqual([
      "searches.0.on:invalid_date",
      "searches.0.where:required",
    ]);
    expect(codes({ searches: [{ on: "2026-12-01", where: "x", who: "y" }] })).toEqual([
      "searches.0:invalid_row",
    ]);
  });

  it("keeps each kind to what fits it", () => {
    expect(codes({ status: "asked" })).toEqual(["status:not_for_kind"]);
    expect(codes({ fee: { amount: "5", currency: "USD" } })).toEqual(["fee:not_for_kind"]);
    expect(codes({ kind: "received", status: "asked" })).toEqual([]);
    expect(codes({ kind: "granted", holder: "unknown", party: "" })).toEqual([
      "holder:not_for_kind",
    ]);
    expect(codes({ kind: "loan" })).toEqual(["kind:invalid_choice"]);
  });

  it("refuses wrong days, fees, reminders and records", () => {
    expect(codes({ startsOn: "2026-02-30" })).toEqual(["startsOn:invalid_date"]);
    expect(codes({ startsOn: "2027-01-02", endsOn: "2027-01-01" })).toEqual([
      "endsOn:before_start",
    ]);
    const granted = { kind: "granted" };
    expect(codes({ ...granted, fee: { amount: "1,000", currency: "usd" } })).toEqual([
      "fee:invalid_amount",
      "fee:invalid_currency",
    ]);
    expect(codes({ ...granted, fee: 5 })).toEqual(["fee:invalid_fee"]);
    expect(codes({ ...granted, feePaidOn: "2026-12-01" })).toEqual(["feePaidOn:no_fee"]);
    expect(
      codes({ ...granted, fee: { amount: "25.00", currency: "USD" }, feePaidOn: "2026-12-24" }),
    ).toEqual(["feePaidOn:in_future"]);
    expect(codes({ remindDays: 731 })).toEqual(["remindDays:invalid_number"]);
    expect(codes({ objects: [] })).toEqual(["objects:required"]);
    expect(codes({ objects: [A, A] })).toEqual(["objects:duplicate"]);
    expect(codes({ objects: ["x"] })).toEqual(["objects:invalid_list"]);
    expect(codes({ partyId: "x" })).toEqual(["partyId:invalid_id"]);
    expect(codes({ territory: "a\nb" })).toEqual(["territory:line_break"]);
    expect(codes({ objects: [A, B] })).toEqual([]);
  });
});

describe("rightsState", () => {
  const state = (extra: Record<string, unknown>) =>
    rightsState(
      { status: "active", startsOn: null, endsOn: null, remindDays: 30, ...extra } as never,
      TODAY,
    );
  it("says when one is about to end, has ended, or hasn't begun", () => {
    expect(state({})).toBe("in_force");
    expect(state({ endsOn: "2027-01-23" })).toBe("in_force");
    expect(state({ endsOn: "2027-01-22" })).toBe("ending");
    expect(state({ endsOn: TODAY, remindDays: 0 })).toBe("ending");
    expect(state({ endsOn: "2026-12-22" })).toBe("expired");
    expect(state({ endsOn: "2026-12-22", status: "ended" })).toBe("closed");
    expect(state({ status: "refused" })).toBe("closed");
    expect(state({ status: "asked", endsOn: "2026-12-24" })).toBe("asked");
    expect(state({ startsOn: "2027-06-01" })).toBe("not_started");
  });
});
