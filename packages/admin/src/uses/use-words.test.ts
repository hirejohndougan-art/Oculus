// Use of collections' small rules (S-616): months move across years, the
// calendar's weeks start on Monday with blanks for the months either side,
// the form sends trimmed values, a number of people as a number, the rules
// only for a research visit, and a record is chosen once.
import { describe, expect, it } from "vitest";
import {
  bodyOf,
  emptyForm,
  formOf,
  monthOf,
  shiftMonth,
  weekdayNames,
  weeksOf,
  withPicked,
  wordKey,
  type UseView,
} from "./use-words";

const P = "11111111-1111-4111-8111-111111111111";
const O = "22222222-2222-4222-8222-222222222222";

describe("months", () => {
  it("names the browser's month and moves across years", () => {
    expect(monthOf(new Date(2026, 0, 31))).toBe("2026-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2025-12", 1)).toBe("2026-01");
    expect(shiftMonth("2026-03", 14)).toBe("2027-05");
    expect(shiftMonth("2026-03", -15)).toBe("2024-12");
  });

  it("lays a month out in weeks from Monday", () => {
    // 1 June 2026 is a Monday; 30 days.
    const june = weeksOf("2026-06");
    expect(june[0]?.[0]).toBe("2026-06-01");
    expect(
      june
        .at(-1)
        ?.filter((d) => d !== null)
        .at(-1),
    ).toBe("2026-06-30");
    expect(june.every((w) => w.length === 7)).toBe(true);
    // 1 February 2026 is a Sunday: six blanks first; 28 days.
    const feb = weeksOf("2026-02");
    expect(feb[0]?.slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(feb[0]?.[6]).toBe("2026-02-01");
    expect(feb.flat().filter((d) => d !== null)).toHaveLength(28);
    // A leap year's February.
    expect(
      weeksOf("2028-02")
        .flat()
        .filter((d) => d !== null),
    ).toHaveLength(29);
    expect(weekdayNames("en-GB")[0]).toBe("Mon");
  });
});

describe("the form", () => {
  it("sends trimmed values, the number of people as a number, the rules only for a research visit", () => {
    const form = {
      ...emptyForm("2026-04-01"),
      kind: "group-visit",
      date: " 2026-04-10 ",
      summary: "  A class of invented pupils. ",
      people: [{ id: P, title: "Invented School" }],
      objects: [{ id: O, title: "Invented ledger" }],
      visitors: " 24 ",
      rulesAccepted: true,
    };
    expect(bodyOf(form)).toEqual({
      kind: "group-visit",
      status: "booked",
      date: "2026-04-10",
      summary: "A class of invented pupils.",
      peopleIds: [P],
      objectIds: [O],
      visitors: 24,
      rulesAccepted: false,
    });
    expect(bodyOf({ ...form, kind: "research-visit" }).rulesAccepted).toBe(true);
    // Not a whole number: sent as typed, for the server to refuse in its own words.
    expect(bodyOf({ ...form, visitors: "2.5" }).visitors).toBe("2.5");
    expect(bodyOf({ ...form, visitors: "" }).visitors).toBe("");
  });

  it("opens a stored use with the titles the person may see", () => {
    const view: UseView = {
      use: {
        id: "u",
        kind: "research-visit",
        status: "done",
        date: "2026-04-10",
        summary: "S",
        peopleIds: [P],
        objectIds: [O],
        visitors: 1,
        rulesAccepted: true,
      },
      siteId: "s",
      version: 3,
      titles: { [P]: "Invented Reader" },
      recordedBy: "r",
      recordedAt: "t",
      changedBy: "r",
      changedAt: "t",
    };
    const form = formOf(view, "Hidden");
    expect(form.people).toEqual([{ id: P, title: "Invented Reader" }]);
    expect(form.objects).toEqual([{ id: O, title: "Hidden" }]);
    expect(form.visitors).toBe("1");
    expect(form.rulesAccepted).toBe(true);
  });

  it("chooses a record once", () => {
    const one = withPicked([], { id: P, title: "A" });
    expect(withPicked(one, { id: P, title: "A" })).toBe(one);
    expect(withPicked(one, undefined)).toBe(one);
    expect(withPicked(one, { id: O, title: "B" })).toHaveLength(2);
    expect(wordKey("photography-filming")).toBe("photography_filming");
  });
});
