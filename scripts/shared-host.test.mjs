// The stand-in for the shared host (S-421b): what it measures with, not the
// numbers, which are this computer's.
import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { inventedJpeg, optionsFrom, summary } from "./shared-host.mjs";

describe("scripts/shared-host.mjs (S-421b)", () => {
  it("reads its options, and refuses one that isn't a number it can use", () => {
    expect(optionsFrom([])).toEqual({ pictures: 24, listed: 12, times: 15, oneCore: false });
    expect(optionsFrom(["--pictures", "3", "--times", "4", "--one-core"])).toEqual({
      pictures: 3,
      listed: 3,
      times: 4,
      oneCore: true,
    });
    for (const bad of [["--pictures", "25"], ["--times", "0"], ["--listed"]]) {
      expect(() => optionsFrom(bad)).toThrow(/whole number/);
    }
  });

  it("gives the middle and the slow end", () => {
    expect(summary([5, 1, 100, 2, 3])).toEqual({ middle: 3, slow: 100 });
  });

  it("makes a file that starts and ends as a JPEG does, of the size asked for", () => {
    const file = inventedJpeg(5000);
    expect(file.length).toBe(5000);
    expect(file.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(file.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
  });
});
