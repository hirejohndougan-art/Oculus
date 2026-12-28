// A date among a search's words (T-218).
import { describe, expect, it } from "vitest";
import { askedYears } from "./public-search-kinds.js";

describe("the years a search asks for", () => {
  it.each([
    ["depot 1950s", { from: 1950, to: 1959, rest: "depot" }],
    ["1902", { from: 1902, to: 1902, rest: "" }],
    ["flood of 1900-1910", { from: 1900, to: 1910, rest: "flood of" }],
    ["depot 1900 to 1910 park", { from: 1900, to: 1910, rest: "depot park" }],
    ["1950's cars", { from: 1950, to: 1959, rest: "cars" }],
  ])("reads %s", (q, years) => {
    expect(askedYears(q)).toEqual(years);
  });
  it.each(["2801 Main", "DS19C18N1293", '"class of 1934"', "depot", "19500", "x1950"])(
    "reads none in %s",
    (q) => {
      expect(askedYears(q)).toBeUndefined();
    },
  );
});
