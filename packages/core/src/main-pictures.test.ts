// The main picture of a card (S-2880): the part of a picture the frame
// shows, and what staff send to choose one.
import { describe, expect, it } from "vitest";
import { MAIN_PICTURE_SHAPE, middlePart, partAround, partAt } from "./main-picture-parts.js";
import { validateMainPicture } from "./main-pictures.js";

const fileId = "0b8e8f6e-3c1d-4a3b-9c2d-1e2f3a4b5c6d";
const shape = (p: { w: number; h: number }, s: { width: number; height: number }) =>
  (p.w * s.width) / (p.h * s.height);

describe("the part of a picture shown (S-2880)", () => {
  it("is the frame's shape, from the middle, as large as fits", () => {
    const wide = { width: 3000, height: 1000 };
    const part = middlePart(wide);
    expect(part.h).toBe(1);
    expect(shape(part, wide)).toBeCloseTo(MAIN_PICTURE_SHAPE, 2);
    expect(part.x + part.w / 2).toBeCloseTo(0.5, 3);
    const tall = { width: 400, height: 2000 };
    expect(middlePart(tall)).toEqual({ x: 0, y: 0.375, w: 1, h: 0.25 });
  });

  it("stands around a tagged person, kept inside the picture", () => {
    const size = { width: 2000, height: 1000 };
    const box = { x: 0.9, y: 0.02, w: 0.05, h: 0.12 };
    const part = partAround(size, box);
    expect(shape(part, size)).toBeCloseTo(MAIN_PICTURE_SHAPE, 1);
    expect(part.y).toBe(0);
    expect(part.x + part.w).toBeLessThanOrEqual(1);
    expect(part.x).toBeLessThan(box.x);
    expect(part.w).toBeLessThan(0.2);
  });

  it("never leaves the picture, wherever it is moved", () => {
    const size = { width: 333, height: 777 };
    for (const [x, y, w] of [
      [-50, -50, 100],
      [9999, 9999, 9999],
      [333, 0, 1],
    ] as const) {
      const p = partAt(size, x, y, w);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + p.w).toBeLessThanOrEqual(1.0000001);
      expect(p.y + p.h).toBeLessThanOrEqual(1.0000001);
      expect(validateMainPicture({ fileId, part: p }).ok).toBe(true);
    }
  });
});

describe("what staff send", () => {
  const codes = (input: unknown) => {
    const r = validateMainPicture(input);
    return r.ok ? [] : r.issues.map((i) => i.code);
  };
  it("takes a file with a part, or with none", () => {
    expect(validateMainPicture({ fileId, part: null })).toEqual({
      ok: true,
      value: { fileId, part: null },
    });
    expect(codes({ fileId, part: { x: 0.1, y: 0.1, w: 0.4, h: 0.5 } })).toEqual([]);
  });
  it("refuses anything else", () => {
    expect(codes(null)).toEqual(["invalid_main_picture"]);
    expect(codes({ fileId: "x", part: null })).toEqual(["invalid_id"]);
    expect(codes({ fileId })).toEqual(["invalid_region"]);
    expect(codes({ fileId, part: { x: 0.8, y: 0, w: 0.4, h: 1 } })).toEqual(["outside_image"]);
    expect(codes({ fileId, part: null, extra: 1 })).toEqual(["unknown_property"]);
  });
});
