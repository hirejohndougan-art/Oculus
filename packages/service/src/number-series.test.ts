// The next ID number from the numbers already typed (S-3090). Invented numbers.
import { describe, expect, it } from "vitest";
import { nextNumberAfter, numbersIn } from "./number-series.js";

/** Drawer and folder change; the last part runs on through all of them. */
const RUNNING = [
  "AB1C26N0101",
  "AB1C26N0102",
  "AB20C36N0103, AB20C36N0104",
  "AB5C46N0105 - AB5C46N0120",
  "AB20C75N0121-AB20C75N0130",
  "XYZ2C20N0131",
];

describe("numbersIn", () => {
  it("reads lists and both ends of a range, however the range is typed", () => {
    const read = (v: string) => numbersIn(v).map((u) => `${u.start}|${u.digits}`);
    expect(read("AB1C74N2051 - AB1C74N2079")).toEqual(["AB1C74N|2051", "AB1C74N|2079"]);
    expect(read("AB20C75N2347-AB20C75N2350")).toEqual(["AB20C75N|2347", "AB20C75N|2350"]);
    expect(read("AB1N5 through AB1N9 (digital)")).toEqual(["AB1N|5", "AB1N|9"]);
    expect(read("LIB-424")).toEqual(["LIB-|424"]);
    expect(read("AB20C36N2574B")).toEqual(["AB20C36N|2574"]);
    expect(read("History of the depot")).toEqual([]);
    // A hyphen inside a number is part of it (S-2040); only one between two numbers is a range.
    expect(read("DHS-PHO-0012")).toEqual(["DHS-PHO-|0012"]);
    expect(read("DHS-PHO-0012-DHS-PHO-0015")).toEqual(["DHS-PHO-|0012", "DHS-PHO-|0015"]);
    expect(read("AB1-PHO-07")).toEqual(["AB1-PHO-|07"]);
  });
});

describe("nextNumberAfter", () => {
  it("fills in the whole number of a plain series", () => {
    expect(nextNumberAfter(["LIB-1", "LIB-9", "LIB-10"])).toEqual({ value: "LIB-11" });
    expect(nextNumberAfter(["LIB-001", "LIB-002"], "LIB-")).toEqual({ value: "LIB-003" });
  });

  it("keeps the whole start of a number with letters in two parts (S-2040)", () => {
    const used = ["DHS-PHO-0011", "DHS-PHO-0012", "DHS-MAP-0001"];
    expect(nextNumberAfter(used)).toEqual({ value: "DHS-PHO-0013" });
    expect(nextNumberAfter(used, "DHS-MAP-")).toEqual({ value: "DHS-MAP-0002" });
  });

  it("asks for the start of a built-up number, and shows one", () => {
    expect(nextNumberAfter(RUNNING)).toEqual({ example: "XYZ2C20N" });
  });

  it("goes on from the highest number anywhere when the last part runs on", () => {
    expect(nextNumberAfter(RUNNING, "AB1C26N")).toEqual({ value: "AB1C26N0132" });
    // A folder never used before too.
    expect(nextNumberAfter(RUNNING, " AB9C99N ")).toEqual({ value: "AB9C99N0132" });
  });

  it("goes on from the start's own highest when each start begins again", () => {
    const restarting = ["F1-01", "F1-02", "F1-03", "F2-01", "F2-02", "F3-01", "F3-02", "F3-03"];
    expect(nextNumberAfter(restarting, "F2-")).toEqual({ value: "F2-03" });
    expect(nextNumberAfter(restarting, "F4-")).toEqual({ value: "F4-01" });
  });

  it("isn't thrown off by a number with a digit too many, and grows past 99", () => {
    expect(nextNumberAfter(["LIB-07", "LIB-08", "LIB-0900"])).toEqual({ value: "LIB-09" });
    expect(nextNumberAfter(["LIB-97", "LIB-98", "LIB-99"])).toEqual({ value: "LIB-100" });
    expect(nextNumberAfter(["LIB-97", "LIB-98", "LIB-99", "LIB-100"])).toEqual({
      value: "LIB-101",
    });
  });

  it("adds nothing to a whole number, to words, to an unknown start or with nothing to go by", () => {
    for (const start of ["AB1C26N0101", "in the attic", "Unknown", "Q7Z"]) {
      expect(nextNumberAfter(RUNNING, start), start).toEqual({});
    }
    expect(nextNumberAfter([])).toEqual({});
    expect(nextNumberAfter(["A-1", "B-1", "C-1"])).toEqual({});
  });
});
