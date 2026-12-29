// Recurring care's rules (S-555, D-670): the next date after a task is done
// (short months, leap years), what is overdue and due soon, and a task's
// fields checked with every problem named.
import { describe, expect, it } from "vitest";
import {
  NO_CARE_NEEDS,
  careState,
  checkCareNeeds,
  checkCareTask,
  cutText,
  daysAfter,
  isCareDay,
  nextDueAfter,
  plannedCheckState,
} from "./care-tasks.js";

const GOOD = {
  what: "Oil the leather",
  instructions: "Neatsfoot oil, soft cloth.",
  everyMonths: 6,
  nextDue: "2026-12-31",
  assigneeId: null,
  stopped: false,
};
const codes = (r: ReturnType<typeof checkCareTask>) =>
  r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);

describe("the next date", () => {
  it.each([
    ["2026-01-31", 1, "2026-02-28"],
    ["2028-01-31", 1, "2028-02-29"],
    ["2026-12-15", 1, "2027-01-15"],
    ["2026-06-30", 6, "2026-12-30"],
    ["2026-11-30", 3, "2027-02-28"],
    ["2026-05-05", 120, "2036-05-05"],
    ["2026-01-10", 11, "2026-12-10"],
    ["2026-01-10", 12, "2027-01-10"],
  ])("%s every %i months is %s", (done, months, next) => {
    expect(nextDueAfter(done, months)).toBe(next);
  });

  it("knows a real day", () => {
    expect(isCareDay("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-29", "2026-13-01", "2026-00-10", "26-1-1", "", null, 20260101]) {
      expect(isCareDay(bad)).toBe(false);
    }
    expect(daysAfter("2026-12-30", 3)).toBe("2027-01-02");
  });
});

describe("what is due", () => {
  it("is overdue the day after, due soon for two weeks, then later", () => {
    expect(careState("2026-12-22", "2026-12-23")).toBe("overdue");
    expect(careState("2026-12-23", "2026-12-23")).toBe("soon");
    expect(careState("2027-01-06", "2026-12-23")).toBe("soon");
    expect(careState("2027-01-07", "2026-12-23")).toBe("later");
  });
});

describe("a task's fields", () => {
  it("are trimmed and frozen, with nobody named by default", () => {
    const r = checkCareTask({ what: "  Oil it ", everyMonths: 1, nextDue: "2027-01-01" });
    expect(r).toEqual({
      ok: true,
      value: {
        what: "Oil it",
        instructions: "",
        everyMonths: 1,
        nextDue: "2027-01-01",
        assigneeId: null,
        stopped: false,
      },
    });
  });

  it.each([
    [{ what: " " }, "what:required"],
    [{ what: "a\nb" }, "what:line_break"],
    [{ what: "x".repeat(201) }, "what:too_long"],
    [{ what: "a\u0007b" }, "what:invalid_text"],
    [{ instructions: 5 }, "instructions:invalid_text"],
    [{ everyMonths: 0 }, "everyMonths:invalid_number"],
    [{ everyMonths: 1.5 }, "everyMonths:invalid_number"],
    [{ everyMonths: 121 }, "everyMonths:invalid_number"],
    [{ everyMonths: "6" }, "everyMonths:invalid_number"],
    [{ nextDue: "2026-02-30" }, "nextDue:invalid_date"],
    [{ assigneeId: "someone" }, "assigneeId:invalid_user"],
    [{ stopped: "yes" }, "stopped:invalid_choice"],
  ])("%j is refused", (patch, code) => {
    expect(codes(checkCareTask({ ...GOOD, ...patch }))).toContain(code);
  });
});

describe("what a record needs (S-632)", () => {
  it("is plain text, with an optional next check", () => {
    expect(
      checkCareNeeds({ hazards: " Arsenic in the feathers ", nextCheckOn: "2027-03-01" }),
    ).toEqual({
      ok: true,
      value: { ...NO_CARE_NEEDS, hazards: "Arsenic in the feathers", nextCheckOn: "2027-03-01" },
    });
    expect(checkCareNeeds({})).toEqual({ ok: true, value: NO_CARE_NEEDS });
  });

  it("names every problem", () => {
    const r = checkCareNeeds({
      hazards: 7,
      handling: "x".repeat(2_001),
      packing: "a\u202eb",
      nextCheckOn: "soon",
    });
    expect(r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`)).toEqual([
      "hazards:invalid_text",
      "handling:too_long",
      "packing:invalid_text",
      "nextCheckOn:invalid_date",
    ]);
  });

  it("counts a check as the planned one only once it was due", () => {
    const state = (last: string | null) => plannedCheckState("2027-01-10", last, "2027-01-20");
    expect(state(null)).toBe("overdue");
    expect(state("2026-12-26")).toBe("overdue");
    expect(state("2026-12-27")).toBeNull();
    expect(state("2027-01-15")).toBeNull();
    expect(plannedCheckState(null, null, "2027-01-20")).toBeNull();
    expect(plannedCheckState("2027-06-01", null, "2027-01-20")).toBe("later");
  });
});

describe("cutting a long text", () => {
  it("never leaves half a character, which no record may hold (S-1978)", () => {
    expect(cutText("short", 10)).toBe("short");
    expect(cutText("abcdef", 3)).toBe("abc");
    expect(cutText("ab😀cd", 3)).toBe("ab");
    expect(cutText("ab😀cd", 4)).toBe("ab😀");
  });
});
