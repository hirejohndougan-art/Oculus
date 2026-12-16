// A newspaper title's pages' helpers (T-118, D-444): issue days from index
// sort keys, issues by month, and the words of a day in a page's language.
import { describe, expect, it } from "vitest";
import { issueDayOf, issueDayWords, issuesByMonth, newspaperHref } from "./public-newspapers.js";

describe("issueDayOf", () => {
  it("reads year, month and day from an EDTF sort key", () => {
    expect(issueDayOf(19250314)).toEqual({ year: 1925, month: 3, day: 14 });
    expect(issueDayOf(18981231)).toEqual({ year: 1898, month: 12, day: 31 });
    expect(issueDayOf(10101)).toEqual({ year: 1, month: 1, day: 1 });
  });

  it("refuses what isn't a real day of years 1 to 9999", () => {
    for (const key of [19250230, 19250431, 19251301, 19250300, 19250014, -19250314, 100000101]) {
      expect(issueDayOf(key), String(key)).toBeUndefined();
    }
    expect(issueDayOf(19000229)).toBeUndefined();
    expect(issueDayOf(20000229)).toEqual({ year: 2000, month: 2, day: 29 });
    expect(issueDayOf(19240229)).toEqual({ year: 1924, month: 2, day: 29 });
    expect(issueDayOf(1.5)).toBeUndefined();
  });
});

describe("issuesByMonth", () => {
  it("groups a year's issues by month, January first, keeping each month's order", () => {
    const months = issuesByMonth([
      { id: "a", key: 19250307 },
      { id: "b", key: 19250103 },
      { id: "c", key: 19250314 },
      { id: "bad", key: 19250230 },
    ]);
    expect(months.map((m) => [m.month, m.issues.map((i) => i.id)])).toEqual([
      [1, ["b"]],
      [3, ["a", "c"]],
    ]);
  });
});

describe("issueDayWords", () => {
  it("names the weekday, month and day in the page's language", () => {
    expect(issueDayWords("en", 19250314)).toBe("Saturday, March 14");
    expect(issueDayWords("es", 19250314)).toBe("sábado, 14 de marzo");
    expect(issueDayWords(undefined, 18981231)).toBe("Saturday, December 31");
    // A year below 100 is that year, not one of the 1900s.
    expect(issueDayWords("en", 790824)).toBe(
      new Intl.DateTimeFormat("en", {
        weekday: "long",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      }).format(new Date("0079-08-24T00:00:00Z")),
    );
    expect(issueDayWords("en", 19250230)).toBe("");
  });

  it("falls back to English for a language tag Intl refuses", () => {
    expect(issueDayWords("not a tag!", 19250314)).toBe("Saturday, March 14");
  });
});

describe("newspaperHref", () => {
  it("is the title's page, or one year of it", () => {
    expect(newspaperHref("x")).toBe("/newspapers/x");
    expect(newspaperHref("x", 1925)).toBe("/newspapers/x?year=1925");
  });
});
