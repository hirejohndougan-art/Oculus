// People tagged in a photo (T-195, D-471): a tag's shape and box, and the
// box in pixels for IIIF.
import { describe, expect, it } from "vitest";
import { tagRegionPixels, validatePhotoTag, validateTagRegion } from "./photo-tags.js";

const fileId = "0b8e8f6e-3c1d-4a3b-9c2d-1e2f3a4b5c6d";
const personId = "1c9f9a7f-4d2e-4b4c-8d3e-2f3a4b5c6d7e";
const region = { x: 0.1, y: 0.2, w: 0.25, h: 0.3 };

const codes = (input: unknown): string[] => {
  const r = validatePhotoTag(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
};

describe("photo tags (T-195)", () => {
  it("accepts a tag naming a person record, a name, or nobody known", () => {
    const a = validatePhotoTag({ fileId, region, personId, staffOnly: false });
    expect(a.ok && a.value.subject).toEqual({ personId });
    const b = validatePhotoTag({
      fileId,
      region,
      name: "  Invented   Ada  ",
      staffOnly: true,
      page: 3,
    });
    expect(b.ok && b.value).toEqual({
      fileId,
      page: 3,
      region,
      subject: { name: "Invented Ada" },
      staffOnly: true,
    });
    const c = validatePhotoTag({
      fileId,
      region,
      unidentified: true,
      note: "man, second from left",
      staffOnly: false,
    });
    expect(c.ok && c.value.note).toBe("man, second from left");
  });

  it("needs exactly one subject, and refuses bad fields", () => {
    expect(codes({ fileId, region, staffOnly: false })).toEqual(["one_subject"]);
    expect(codes({ fileId, region, personId, name: "A", staffOnly: false })).toEqual([
      "one_subject",
    ]);
    expect(codes({ fileId, region, unidentified: false, staffOnly: false })).toEqual([
      "invalid_flag",
    ]);
    expect(codes({ fileId: "x", region, personId, staffOnly: false })).toEqual(["invalid_id"]);
    expect(codes({ fileId, region, personId })).toEqual(["invalid_flag"]);
    expect(codes({ fileId, region, name: "", staffOnly: false })).toEqual(["invalid_name"]);
    expect(codes({ fileId, region, name: "A", note: "x".repeat(501), staffOnly: false })).toEqual([
      "invalid_note",
    ]);
    expect(codes({ fileId, region, personId, staffOnly: false, page: 0 })).toEqual([
      "invalid_page",
    ]);
    expect(codes({ fileId, region, personId, staffOnly: false, extra: 1 })).toEqual([
      "unknown_property",
    ]);
    expect(codes(null)).toEqual(["invalid_tag"]);
  });

  it("keeps a box inside the image, with four decimals at most", () => {
    expect(validateTagRegion({ x: 0, y: 0, w: 1, h: 1 }).ok).toBe(true);
    const codesOf = (r: unknown) => {
      const v = validateTagRegion(r);
      return v.ok ? [] : v.issues.map((i) => i.code);
    };
    expect(codesOf({ x: 0.8, y: 0, w: 0.3, h: 0.1 })).toEqual(["outside_image"]);
    expect(codesOf({ x: 0.1, y: 0.1, w: 0, h: 0.1 })).toEqual(["empty_region"]);
    expect(codesOf({ x: 0.12345, y: 0, w: 0.1, h: 0.1 })).toEqual(["invalid_fraction"]);
    expect(codesOf({ x: -0.1, y: 0, w: 0.1, h: 0.1 })).toEqual(["invalid_fraction"]);
    expect(codesOf({ x: 0.1, y: 0, w: 0.1 })).toEqual(["invalid_fraction"]);
    expect(codesOf({ x: Number.NaN, y: 0, w: 0.1, h: 0.1 })).toEqual(["invalid_fraction"]);
    expect(codesOf([1, 2])).toEqual(["invalid_region"]);
  });

  it("gives the box in whole pixels, never outside the image", () => {
    expect(tagRegionPixels(region, 2000, 1000)).toEqual({ x: 200, y: 200, w: 500, h: 300 });
    expect(tagRegionPixels({ x: 0.9999, y: 0.9999, w: 0.0001, h: 0.0001 }, 10, 10)).toEqual({
      x: 9,
      y: 9,
      w: 1,
      h: 1,
    });
  });
});
