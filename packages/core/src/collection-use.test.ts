import { describe, expect, it } from "vitest";
import {
  calendarOf,
  checkUse,
  isDay,
  useProblems,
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

  it("names each problem's field, and takes people from the register too (S-616)", () => {
    expect(useProblems({ ...base, peopleIds: [], researcherIds: ["r1"] })).toEqual([]);
    const codes = (use: CollectionUse, today?: string) =>
      useProblems(use, today).map((p) => `${p.path.join(".")}:${p.code}`);
    expect(codes(base, "2025-03-04")).toEqual([]);
    expect(codes(base, "2025-03-03")).toEqual(["date:date_to_come"]);
    expect(codes({ ...base, status: "booked" }, "2025-03-03")).toEqual([]);
    expect(codes({ ...base, startsAt: "10:00", endsAt: "09:30" })).toEqual(["endsAt:ends_first"]);
    expect(codes({ ...base, endsAt: "09:30" })).toEqual(["startsAt:required"]);
    expect(codes({ ...base, startsAt: "24:00" })).toEqual(["startsAt:invalid_time"]);
    expect(codes({ ...base, place: "x".repeat(201), outcome: "a\u0000b" })).toEqual([
      "place:too_long",
      "outcome:invalid_text",
    ]);
  });

  it("books a request for someone in the register, rules as they agreed to them", () => {
    const v = visitFromRequest({
      id: "r9",
      useId: "u9",
      summary: "Deeds",
      personId: "p2",
      researcher: true,
      objectIds: [],
      date: "2026-01-10",
      startsAt: "10:00",
      rulesAccepted: true,
    });
    expect(v).toMatchObject({
      id: "u9",
      peopleIds: [],
      researcherIds: ["p2"],
      startsAt: "10:00",
      rulesAccepted: true,
    });
  });

  it("orders a day by the time each starts", () => {
    const uses = [
      { ...base, id: "a", startsAt: "14:00" },
      { ...base, id: "b", startsAt: "09:00" },
      { ...base, id: "c" },
    ];
    expect(calendarOf(uses, "2025-03")[0]?.uses.map((u) => u.id)).toEqual(["c", "b", "a"]);
  });
});
