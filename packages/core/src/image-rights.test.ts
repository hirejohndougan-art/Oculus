// Image rights (T-158, D-432): a largest public side and a watermark,
// checked from outside.
import { describe, expect, it } from "vitest";
import { isNoImageRights, parseImageRights, parseImageWatermark } from "./image-rights.js";

describe("parseImageRights", () => {
  it("reads both, either, or none, and null as not set", () => {
    const watermark = { kind: "logo", position: "center", opacity: 25 };
    expect(parseImageRights({ largestSide: 1200, watermark })).toEqual({
      ok: true,
      value: { largestSide: 1200, watermark },
    });
    expect(parseImageRights({ largestSide: null, watermark: null })).toEqual({
      ok: true,
      value: {},
    });
    expect(parseImageRights({})).toEqual({ ok: true, value: {} });
    expect(isNoImageRights({})).toBe(true);
    expect(isNoImageRights({ largestSide: 200 })).toBe(false);
  });

  it("refuses what isn't in range or isn't known", () => {
    for (const side of [199, 30_001, 500.5, "500"]) {
      expect(parseImageRights({ largestSide: side })).toMatchObject({
        ok: false,
        issues: [{ code: "bad_largest_side" }],
      });
    }
    expect(parseImageRights({ size: 5 })).toMatchObject({
      ok: false,
      issues: [{ code: "unknown_field" }],
    });
    expect(parseImageRights([])).toMatchObject({ ok: false });
    expect(
      parseImageRights({ watermark: { kind: "text", position: "center", opacity: 50 } }),
    ).toMatchObject({ ok: false, issues: [{ path: ["watermark", "kind"] }] });
  });
});

describe("parseImageWatermark", () => {
  it("takes a kind, a place and a whole percent from 10 to 100", () => {
    expect(parseImageWatermark({ kind: "name", position: "top_left", opacity: 10 }).ok).toBe(true);
    for (const opacity of [9, 101, 50.5]) {
      expect(parseImageWatermark({ kind: "name", position: "top_left", opacity }).ok).toBe(false);
    }
    expect(
      parseImageWatermark({ kind: "name", position: "top_left", opacity: 50, font: "x" }),
    ).toMatchObject({ ok: false, issues: [{ code: "unknown_field" }] });
  });
});
