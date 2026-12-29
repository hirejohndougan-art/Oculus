/** Dates written inside files (T-115; full review F15, S-1642). */
import { describe, expect, it } from "vitest";
import { edtfDate } from "./date-text.js";

describe("edtfDate", () => {
  it.each([
    ["1920", "1920"],
    [" 1920-06 ", "1920-06"],
    ["1920-06-05", "1920-06-05"],
    ["1920-06-05T10:11:12+05:00\n", "1920-06-05"],
    ["1920-06-05 10:11", "1920-06-05"],
    ["1904-02-29", "1904-02-29"],
    ["1900-02-29", "1900-02"],
    ["1920-13-01", "1920"],
    ["1920-00", "1920"],
    ["0000", undefined],
    ["June 1920", undefined],
    ["1920x", undefined],
    ["", undefined],
  ])("%j is %s", (text, date) => {
    expect(edtfDate(text)).toBe(date);
  });

  it("reads a very long run of spaces once, not once for each", () => {
    const spaces = " ".repeat(300_000);
    const from = performance.now();
    expect(edtfDate(`1920${spaces}\nx`)).toBeUndefined();
    expect(edtfDate(`1920${spaces}`)).toBe("1920");
    // Twenty seconds and more before.
    expect(performance.now() - from).toBeLessThan(2_000);
  });
});
