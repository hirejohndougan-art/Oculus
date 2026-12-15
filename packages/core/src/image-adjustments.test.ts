import { describe, expect, it } from "vitest";
import {
  adjustedDrawing,
  adjustedImageSize,
  applyImageSteps,
  cappedImageSize,
  hasImageTone,
  imageAdjustmentKey,
  imagePostSteps,
  imageSourceRegion,
  imageToneTable,
  isLargestPublicSide,
  isNoImageAdjustment,
  IMAGE_ORIENTATION_STEPS,
  NO_IMAGE_ADJUSTMENT,
  parseImageAdjustment,
  uncappedRegion,
  type ImageAdjustment,
  type ImageOrientationStep,
} from "./image-adjustments.js";

/** A picture as rows of labels, so every pixel can be followed. */
type Grid = string[][];

function grid(width: number, height: number): Grid {
  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => `${String(x)},${String(y)}`),
  );
}

/** The steps done literally, one at a time, on the pixels. */
function literal(g: Grid, step: ImageOrientationStep): Grid {
  const h = g.length;
  const w = g[0]?.length ?? 0;
  const at = (x: number, y: number): string => g[y]?.[x] ?? "?";
  switch (step) {
    case "rotate_right": // new (x, y) comes from old (y, h - 1 - x); new is h wide
      return Array.from({ length: w }, (_, y) =>
        Array.from({ length: h }, (_, x) => at(y, h - 1 - x)),
      );
    case "rotate_left":
      return Array.from({ length: w }, (_, y) =>
        Array.from({ length: h }, (_, x) => at(w - 1 - y, x)),
      );
    case "rotate_180":
      return g.map((row) => [...row].reverse()).reverse();
    case "flip_horizontal":
      return g.map((row) => [...row].reverse());
    case "flip_vertical":
      return [...g].reverse();
  }
}

/** The recipe's orientation done the way the decoder does it: turns right, then a mirror. */
function oriented(g: Grid, a: ImageAdjustment): Grid {
  let out = g;
  for (let t = 0; t < a.turns; t++) out = literal(out, "rotate_right");
  return a.flip ? literal(out, "flip_horizontal") : out;
}

function cut(g: Grid, x: number, y: number, w: number, h: number): Grid {
  return g.slice(y, y + h).map((row) => row.slice(x, x + w));
}

function adjusted(g: Grid, a: ImageAdjustment): Grid {
  const o = oriented(g, a);
  return a.crop === undefined ? o : cut(o, a.crop.x, a.crop.y, a.crop.width, a.crop.height);
}

const ok = (value: unknown): ImageAdjustment => {
  const parsed = parseImageAdjustment(value);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.value;
};

describe("parseImageAdjustment", () => {
  it("takes an empty object as no change", () => {
    const a = ok({});
    expect(a).toEqual(NO_IMAGE_ADJUSTMENT);
    expect(isNoImageAdjustment(a)).toBe(true);
    expect(imageAdjustmentKey(a)).toBe("");
  });

  it("refuses unknown fields, wrong types and values out of range, all at once", () => {
    const parsed = parseImageAdjustment({
      turns: 4,
      flip: "yes",
      brightness: 101,
      contrast: Number.NaN,
      crop: { x: -1, y: 0, width: 1, height: 1 },
      levels: { black: 200, white: 100 },
      sharpen: 1,
    });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.issues.map((i) => i.code).sort()).toEqual(
      [
        "bad_crop",
        "bad_levels",
        "bad_turns",
        "not_a_boolean",
        "out_of_range",
        "out_of_range",
        "unknown_field",
      ].sort(),
    );
  });

  it("refuses what isn't an object, and a crop with extra fields", () => {
    expect(parseImageAdjustment(null).ok).toBe(false);
    expect(parseImageAdjustment([]).ok).toBe(false);
    expect(parseImageAdjustment({ crop: { x: 0, y: 0, width: 1, height: 1, z: 1 } }).ok).toBe(
      false,
    );
    expect(parseImageAdjustment({ crop: { x: 0, y: 0, width: 0, height: 1 } }).ok).toBe(false);
    expect(parseImageAdjustment({ levels: { gamma: 0 } }).ok).toBe(false);
  });

  it("drops levels that change nothing and rounds to two decimals", () => {
    const a = ok({ levels: { black: 0, white: 255, gamma: 1 }, brightness: 10.123 });
    expect(a.levels).toBeUndefined();
    expect(a.brightness).toBe(10.12);
    expect(imageAdjustmentKey(a)).toBe("a1-b10.12");
  });

  it("names a recipe with a stable key of safe characters", () => {
    const a = ok({
      turns: 2,
      flip: true,
      crop: { x: 1, y: 2, width: 3, height: 4 },
      greyscale: true,
      levels: { black: 10, white: 240, gamma: 1.5 },
      brightness: -5,
      contrast: 20,
      invert: true,
    });
    const key = imageAdjustmentKey(a);
    expect(key).toBe("a1-o2f-c1_2_3_4-g-l10_240_1.5-b-5-k20-i");
    expect(key).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(hasImageTone(a)).toBe(true);
    expect(hasImageTone(ok({ turns: 1 }))).toBe(false);
  });
});

describe("applyImageSteps", () => {
  const source = grid(3, 2);

  it("matches doing every sequence of up to three steps literally", () => {
    const seqs: ImageOrientationStep[][] = [[]];
    for (let n = 0; n < 3; n++) {
      for (const s of [...seqs]) {
        if (s.length !== n) continue;
        for (const step of IMAGE_ORIENTATION_STEPS) seqs.push([...s, step]);
      }
    }
    for (const steps of seqs) {
      let want = source;
      for (const step of steps) want = literal(want, step);
      const a = applyImageSteps(NO_IMAGE_ADJUSTMENT, steps);
      expect(oriented(source, a), steps.join(" ")).toEqual(want);
    }
  });

  it("never piles up: four quarter turns, or two flips, are no change", () => {
    const four = applyImageSteps(NO_IMAGE_ADJUSTMENT, [
      "rotate_right",
      "rotate_right",
      "rotate_right",
      "rotate_right",
    ]);
    expect(isNoImageAdjustment(four)).toBe(true);
    const flips = applyImageSteps(NO_IMAGE_ADJUSTMENT, ["flip_vertical", "flip_vertical"]);
    expect(isNoImageAdjustment(flips)).toBe(true);
  });

  it("turns an upside-down scan right side up with one step", () => {
    const a = applyImageSteps(NO_IMAGE_ADJUSTMENT, ["rotate_180"]);
    expect(a.turns).toBe(2);
    expect(a.flip).toBe(false);
    expect(imageAdjustmentKey(a)).toBe("a1-o2");
  });

  it("keeps a crop on the same part of the picture through later steps", () => {
    const size = { width: 5, height: 3 };
    const g = grid(5, 3);
    const start = ok({ turns: 1, crop: { x: 0, y: 1, width: 2, height: 3 } });
    const before = adjusted(g, start);
    for (const step of IMAGE_ORIENTATION_STEPS) {
      const next = applyImageSteps(start, [step], size);
      expect(adjusted(g, next), step).toEqual(literal(before, step));
    }
    // Without the size, a step drops the crop rather than guess.
    expect(applyImageSteps(start, ["rotate_left"]).crop).toBeUndefined();
  });
});

describe("adjustedImageSize and imageSourceRegion", () => {
  const size = { width: 7, height: 4 };
  const g = grid(7, 4);

  it("swaps the sides for an odd turn and takes the crop's size", () => {
    expect(adjustedImageSize(ok({ turns: 1 }), size)).toEqual({ width: 4, height: 7 });
    expect(adjustedImageSize(ok({ turns: 2 }), size)).toEqual(size);
    expect(
      adjustedImageSize(ok({ turns: 3, crop: { x: 1, y: 2, width: 3, height: 4 } }), size),
    ).toEqual({ width: 3, height: 4 });
    // A crop outside the turned image belongs to another file.
    expect(
      adjustedImageSize(ok({ turns: 1, crop: { x: 0, y: 0, width: 5, height: 1 } }), size),
    ).toBeUndefined();
  });

  it("maps every region of every orientation back to the original's pixels", () => {
    const recipes = [
      ...[0, 1, 2, 3].flatMap((turns) => [ok({ turns }), ok({ turns, flip: true })]),
      ok({ turns: 1, flip: true, crop: { x: 1, y: 2, width: 3, height: 4 } }),
      ok({ turns: 2, crop: { x: 2, y: 1, width: 4, height: 2 } }),
    ];
    for (const a of recipes) {
      const want = adjusted(g, a);
      const out = adjustedImageSize(a, size);
      if (out === undefined) throw new Error("no size");
      for (let y = 0; y < out.height; y++) {
        for (let x = 0; x < out.width; x++) {
          for (const [w, h] of [
            [1, 1],
            [out.width - x, out.height - y],
            [Math.min(2, out.width - x), Math.min(3, out.height - y)],
          ] as const) {
            const mapped = imageSourceRegion(a, size, { x, y, width: w, height: h }, w, h);
            if (mapped === undefined) throw new Error("not mapped");
            const r = mapped.region;
            const got = oriented(cut(g, r.x, r.y, r.width, r.height), a);
            expect(
              got,
              `${imageAdjustmentKey(a)} ${String(x)},${String(y)} ${String(w)}x${String(h)}`,
            ).toEqual(cut(want, x, y, w, h));
            expect([mapped.width, mapped.height]).toEqual(a.turns % 2 === 1 ? [h, w] : [w, h]);
          }
        }
      }
    }
  });

  it("refuses a region outside the adjusted image", () => {
    const a = ok({ turns: 1 });
    expect(imageSourceRegion(a, size, { x: 0, y: 0, width: 5, height: 1 }, 5, 1)).toBeUndefined();
    expect(imageSourceRegion(a, size, { x: 4, y: 0, width: 1, height: 1 }, 1, 1)).toBeUndefined();
    expect(imageSourceRegion(a, size, { x: 0, y: 0, width: 0, height: 1 }, 1, 1)).toBeUndefined();
  });
});

describe("imageToneTable and imagePostSteps", () => {
  it("has no table and no steps for no change", () => {
    expect(imageToneTable(NO_IMAGE_ADJUSTMENT)).toBeUndefined();
    expect(imagePostSteps(NO_IMAGE_ADJUSTMENT)).toBeUndefined();
    // A crop alone is the service's to do: nothing for the decoder.
    expect(imagePostSteps(ok({ crop: { x: 0, y: 0, width: 1, height: 1 } }))).toBeUndefined();
  });

  it("inverts, brightens and stretches levels", () => {
    const inv = imageToneTable(ok({ invert: true }));
    expect(inv?.[0]).toBe(255);
    expect(inv?.[255]).toBe(0);
    expect(inv?.[100]).toBe(155);
    const bright = imageToneTable(ok({ brightness: 100 }));
    expect(bright?.[0]).toBe(255);
    const dark = imageToneTable(ok({ brightness: -100 }));
    expect(dark?.[255]).toBe(0);
    const levels = imageToneTable(ok({ levels: { black: 50, white: 150 } }));
    expect(levels?.[50]).toBe(0);
    expect(levels?.[40]).toBe(0);
    expect(levels?.[100]).toBe(128);
    expect(levels?.[150]).toBe(255);
    expect(levels?.[200]).toBe(255);
  });

  it("raises contrast around the middle and keeps the table in order", () => {
    const t = imageToneTable(ok({ contrast: 50 }));
    if (t === undefined) throw new Error("no table");
    expect(t[128]).toBe(128);
    expect(t[64] ?? 0).toBeLessThan(64);
    expect(t[192] ?? 0).toBeGreaterThan(192);
    for (let v = 1; v < 256; v++) expect(t[v] ?? 0).toBeGreaterThanOrEqual(t[v - 1] ?? 0);
  });

  it("sends the orientation, greyscale and table", () => {
    const steps = imagePostSteps(ok({ turns: 3, flip: true, greyscale: true, invert: true }));
    expect(steps?.turns).toBe(3);
    expect(steps?.flip).toBe(true);
    expect(steps?.greyscale).toBe(true);
    expect(steps?.tone).toHaveLength(256);
  });
});

describe("cappedImageSize and uncappedRegion (T-158a)", () => {
  it("scales the longer side down to the cap, never up", () => {
    expect(cappedImageSize({ width: 4000, height: 3000 }, 2000)).toEqual({
      width: 2000,
      height: 1500,
    });
    expect(cappedImageSize({ width: 3000, height: 4000 }, 2000)).toEqual({
      width: 1500,
      height: 2000,
    });
    expect(cappedImageSize({ width: 800, height: 600 }, 2000)).toEqual({ width: 800, height: 600 });
    expect(cappedImageSize({ width: 800, height: 600 }, undefined)).toEqual({
      width: 800,
      height: 600,
    });
    // A very long strip keeps a side of at least one pixel.
    expect(cappedImageSize({ width: 30_000, height: 3 }, 200)).toEqual({ width: 200, height: 1 });
  });

  it("maps a region of the capped copy onto the full image, covering it and staying inside", () => {
    const size = { width: 4001, height: 2999 };
    const cap = 1000;
    const capped = cappedImageSize(size, cap);
    // The whole capped copy is the whole image.
    expect(uncappedRegion(size, cap, { x: 0, y: 0, ...capped })).toEqual({ x: 0, y: 0, ...size });
    for (const r of [
      { x: 0, y: 0, width: 1, height: 1 },
      { x: 999, y: 749, width: 1, height: 1 },
      { x: 512, y: 512, width: 488, height: 237 },
      { x: 13, y: 7, width: 300, height: 200 },
    ]) {
      const u = uncappedRegion(size, cap, r);
      expect(u.x).toBeGreaterThanOrEqual(0);
      expect(u.y).toBeGreaterThanOrEqual(0);
      expect(u.x + u.width).toBeLessThanOrEqual(size.width);
      expect(u.y + u.height).toBeLessThanOrEqual(size.height);
      // At least as large as the region, so the rendering is never scaled up.
      expect(u.width).toBeGreaterThanOrEqual(r.width);
      expect(u.height).toBeGreaterThanOrEqual(r.height);
      // And about four times it: the cap's scale.
      expect(Math.abs(u.width / r.width - size.width / capped.width)).toBeLessThan(1 + 1 / r.width);
    }
    // No cap, or an image already within it: the region as asked.
    const r = { x: 1, y: 2, width: 3, height: 4 };
    expect(uncappedRegion(size, undefined, r)).toBe(r);
    expect(uncappedRegion({ width: 500, height: 500 }, 1000, r)).toBe(r);
  });

  it("knows which caps a setting may hold", () => {
    expect(isLargestPublicSide(2000)).toBe(true);
    for (const bad of [199, 30_001, 1000.5, "2000", null, undefined, Number.NaN]) {
      expect(isLargestPublicSide(bad)).toBe(false);
    }
  });
});

describe("adjustedDrawing", () => {
  const size = { width: 7, height: 4 };
  const g = grid(7, 4);

  it("places every pixel where the decoder's rendering has it, seen through the crop", () => {
    const recipes = [
      ...[0, 1, 2, 3].flatMap((turns) => [ok({ turns }), ok({ turns, flip: true })]),
      ok({ turns: 1, flip: true, crop: { x: 1, y: 2, width: 3, height: 4 } }),
      ok({ turns: 2, crop: { x: 2, y: 1, width: 4, height: 2 } }),
    ];
    for (const a of recipes) {
      const want = adjusted(g, a);
      const drawing = adjustedDrawing(a, size);
      if (drawing === undefined) throw new Error("no drawing");
      expect([drawing.width, drawing.height]).toEqual([want[0]?.length, want.length]);
      const [vx, vy, vw, vh] = drawing.viewBox.split(" ").map(Number);
      expect([vw, vh]).toEqual([drawing.width, drawing.height]);
      const m =
        drawing.transform === ""
          ? [1, 0, 0, 1, 0, 0]
          : drawing.transform.slice(7, -1).split(" ").map(Number);
      const [ma = 0, mb = 0, mc = 0, md = 0, me = 0, mf = 0] = m;
      for (let y = 0; y < size.height; y++) {
        for (let x = 0; x < size.width; x++) {
          // The pixel's centre, through the matrix, then into the view box.
          const cx = ma * (x + 0.5) + mc * (y + 0.5) + me - (vx ?? 0);
          const cy = mb * (x + 0.5) + md * (y + 0.5) + mf - (vy ?? 0);
          const inside = cx > 0 && cy > 0 && cx < drawing.width && cy < drawing.height;
          if (!inside) continue;
          expect(want[Math.floor(cy)]?.[Math.floor(cx)], imageAdjustmentKey(a)).toBe(
            `${String(x)},${String(y)}`,
          );
        }
      }
    }
  });

  it("gives no transform for no turn, the tone as a table, and none for a crop that doesn't fit", () => {
    const plain = adjustedDrawing(ok({ greyscale: true }), size);
    expect(plain).toEqual({
      width: 7,
      height: 4,
      viewBox: "0 0 7 4",
      transform: "",
      greyscale: true,
    });
    const toned = adjustedDrawing(ok({ invert: true }), size);
    const values = (toned?.tone ?? "").split(" ");
    expect(values).toHaveLength(256);
    expect([values[0], values[255]]).toEqual(["1", "0"]);
    expect(
      adjustedDrawing(ok({ turns: 1, crop: { x: 0, y: 0, width: 5, height: 1 } }), size),
    ).toBeUndefined();
  });
});
