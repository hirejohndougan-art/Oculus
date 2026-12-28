// Which part of a picture is kept once it is turned and cropped (S-2810).
import { describe, expect, it } from "vitest";
import { SHAPES, UNCHANGED, isUnchanged, keptPart, type Shape } from "./crop";

const kept = (part: object) => keptPart(400, 200, { ...UNCHANGED, ...part });

describe("the part of a picture that is kept (S-2810)", () => {
  it("is all of it until something is chosen, its sides changed over by a quarter turn", () => {
    expect(isUnchanged(UNCHANGED)).toBe(true);
    expect(kept({})).toEqual({ width: 400, height: 200, x: 0, y: 0, w: 400, h: 200 });
    expect(kept({ turns: 1 })).toEqual({ width: 200, height: 400, x: 0, y: 0, w: 200, h: 400 });
    expect(kept({ turns: 2 })).toMatchObject({ w: 400, h: 200 });
    expect(isUnchanged({ ...UNCHANGED, flipped: true })).toBe(false);
    expect(isUnchanged({ ...UNCHANGED, turns: 3 })).toBe(false);
  });

  it("is the largest of its shape, in the middle, or as much and as far over as asked", () => {
    expect(kept({ shape: "square" })).toMatchObject({ x: 100, y: 0, w: 200, h: 200 });
    expect(kept({ shape: "square", across: 0 })).toMatchObject({ x: 0, w: 200 });
    expect(kept({ shape: "square", across: 100, size: 50 })).toMatchObject({
      ...{ x: 300, y: 50, w: 100, h: 100 },
    });
    expect(kept({ shape: "tall" })).toMatchObject({ w: 150, h: 200 });
  });

  it("never leaves the picture, whatever its size or what is asked", () => {
    for (const [w, h] of [
      [1, 1],
      [8000, 3],
      [3, 8000],
      [333, 777],
    ] as const)
      for (const shape of Object.keys(SHAPES) as Shape[])
        for (const turns of [0, 1, 2, 3])
          for (const [size, at] of [
            [100, 100],
            [20, 100],
            [57, 33],
            [0, -5],
            [900, 900],
          ] as const) {
            const k = keptPart(w, h, { turns, flipped: false, shape, size, across: at, down: at });
            expect(k.w).toBeGreaterThanOrEqual(1);
            expect(k.h).toBeGreaterThanOrEqual(1);
            expect(k.x).toBeGreaterThanOrEqual(0);
            expect(k.y).toBeGreaterThanOrEqual(0);
            expect(k.x + k.w).toBeLessThanOrEqual(k.width);
            expect(k.y + k.h).toBeLessThanOrEqual(k.height);
          }
  });
});
