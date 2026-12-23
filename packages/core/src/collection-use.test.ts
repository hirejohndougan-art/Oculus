import { describe, expect, it } from "vitest";
import {
  calendarOf,
  checkUse,
  isDay,
  MAX_USE_SUMMARY,
  requestSummary,
  visitFromRequest,
  yearlyCounts,
  type CollectionUse,
} from "./collection-use.js";

const base: CollectionUse = {
  id: "u1",
  kind: "research-visit",
  status: "done",
  date: "2025-03-04",
  summary: "Looked at the 1920 ledgers.",
  peopleIds: ["p1"],
  objectIds: ["o1", "o2"],
  visitors: 1,
  rulesAccepted: true,
};

describe("collection use", () => {
  it("accepts real days only", () => {
    expect(isDay("2024-02-29")).toBe(true);
    expect(isDay("2025-02-29")).toBe(false);
    expect(isDay("2025-2-1")).toBe(false);
  });

  it("accepts a complete use", () => {
    expect(checkUse(base)).toEqual([]);
  });

  it("names what is missing", () => {
    const bad = { ...base, summary: " ", peopleIds: [], visitors: 0, date: "nope" };
    expect(checkUse(bad)).toHaveLength(4);
  });

  it("needs the rules accepted before a research visit is done", () => {
    expect(checkUse({ ...base, rulesAccepted: false })).toHaveLength(1);
    expect(checkUse({ ...base, status: "booked", rulesAccepted: false })).toEqual([]);
    expect(checkUse({ ...base, kind: "group-visit", rulesAccepted: false })).toEqual([]);
  });

  it("turns a request into a booked visit", () => {
    const v = visitFromRequest({
      id: "r9",
      summary: "Deeds",
      personId: "p2",
      objectIds: ["a", "a", "b"],
      date: "2026-01-10",
    });
    expect(v.status).toBe("booked");
    expect(v.objectIds).toEqual(["a", "b"]);
    expect(v.fromRequestId).toBe("r9");
    expect(checkUse(v)).toEqual([]);
  });

  it("groups a month by day and skips cancelled uses", () => {
    const uses = [
      { ...base, id: "b", date: "2025-03-10" },
      { ...base, id: "a", date: "2025-03-04" },
      { ...base, id: "c", date: "2025-03-04", status: "cancelled" as const },
      { ...base, id: "d", date: "2025-04-01" },
    ];
    const cal = calendarOf(uses, "2025-03");
    expect(cal.map((d) => d.date)).toEqual(["2025-03-04", "2025-03-10"]);
    expect(cal[0]?.uses.map((u) => u.id)).toEqual(["a"]);
  });

  it("counts finished uses per year and kind", () => {
    const uses: CollectionUse[] = [
      base,
      { ...base, id: "u2", visitors: 3, objectIds: ["o2", "o3"] },
      { ...base, id: "u3", status: "booked" },
      { ...base, id: "u4", kind: "group-visit", date: "2024-05-01", visitors: 20, objectIds: [] },
    ];
    expect(yearlyCounts(uses)).toEqual([
      { year: 2024, kind: "group-visit", uses: 1, visitors: 20, objects: 0 },
      { year: 2025, kind: "research-visit", uses: 2, visitors: 4, objects: 3 },
    ]);
  });

  it("refuses too many people or groups and an unlikely number of visitors (S-616)", () => {
    const many = Array.from({ length: 51 }, (_, i) => `p${String(i)}`);
    expect(checkUse({ ...base, peopleIds: many })).toHaveLength(1);
    expect(checkUse({ ...base, visitors: 100_001 })).toHaveLength(1);
    expect(checkUse({ ...base, visitors: 100_000 })).toEqual([]);
  });

  it("makes a booked visit's summary from a research request's answers (S-616)", () => {
    expect(
      requestSummary({ topic: " Invented mill ", details: "The 1910 wages book.", records: "" }),
    ).toBe("Invented mill\n\nThe 1910 wages book.");
    expect(requestSummary({})).toBe("");
    const long = requestSummary({ topic: "a".repeat(MAX_USE_SUMMARY + 10) });
    expect(long).toHaveLength(MAX_USE_SUMMARY);
    // A character outside the BMP is never cut in half.
    const emoji = requestSummary({ topic: "\u{1F4DC}".repeat(MAX_USE_SUMMARY) });
    expect(emoji.length).toBeLessThanOrEqual(MAX_USE_SUMMARY);
    expect(() => encodeURIComponent(emoji)).not.toThrow();
    expect(long.endsWith("…")).toBe(true);
  });
});
