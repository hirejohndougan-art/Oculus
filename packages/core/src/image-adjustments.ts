/**
 * Image adjustments (S-437, D-430): rotate, flip, crop and tone fixes for
 * one image file of a digital asset, kept as a **recipe**, never written
 * into the file. The stored original stays exactly as it was uploaded (its
 * checksum and fixity unchanged, its download the master); thumbnails,
 * IIIF sizes and tiles and `info.json` are made from the original with the
 * recipe applied, and their caches are keyed by the recipe
 * (`imageAdjustmentKey`), so a changed recipe never meets an old rendering.
 *
 * The recipe, applied in this order:
 * 1. **Orientation:** `turns` quarter turns clockwise, then `flip`
 *    (mirrored left to right). Every rotate and flip a person can ask for
 *    is one of these eight (`applyImageSteps`), so a recipe never piles up
 *    steps.
 * 2. **Crop:** a rectangle in the turned image's pixels.
 * 3. **Tone:** greyscale, then levels (black point, white point, gamma),
 *    brightness, contrast, and invert (for scanned negatives), as one
 *    table per channel (`imageToneTable`).
 *
 * Straightening by a small angle is not here yet (S-437d). Where no
 * adjusted rendering can be made, a page draws the original adjusted with
 * SVG (`adjustedDrawing`, S-437b4).
 *
 * Nothing here reads pixels: the decoder process applies the orientation
 * and tone to what it renders, and the service maps a requested region of
 * the adjusted image back to the original's (`imageSourceRegion`).
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import type { ImageSize } from "./iiif-image.js";

/** A rectangle in whole pixels. */
export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Levels: input black and white points (0 to 255) and a gamma (0.1 to 10). */
export interface ImageLevels {
  readonly black: number;
  readonly white: number;
  readonly gamma: number;
}

/** One image file's adjustments (see the module's comment for the order). */
export interface ImageAdjustment {
  /** Quarter turns clockwise, 0 to 3. */
  readonly turns: 0 | 1 | 2 | 3;
  /** Mirrored left to right, after turning. */
  readonly flip: boolean;
  /** The part kept, in the turned image's pixels; absent: all of it. */
  readonly crop?: PixelRect;
  /** -100 to 100; 0 changes nothing. */
  readonly brightness: number;
  /** -100 to 100; 0 changes nothing. */
  readonly contrast: number;
  /** Absent: no levels. */
  readonly levels?: ImageLevels;
  readonly invert: boolean;
  readonly greyscale: boolean;
}

/** The recipe that changes nothing. */
export const NO_IMAGE_ADJUSTMENT: ImageAdjustment = Object.freeze({
  turns: 0,
  flip: false,
  brightness: 0,
  contrast: 0,
  invert: false,
  greyscale: false,
});

/** The rotate and flip steps a person (or the connector) can ask for. */
export const IMAGE_ORIENTATION_STEPS = Object.freeze([
  "rotate_left",
  "rotate_right",
  "rotate_180",
  "flip_horizontal",
  "flip_vertical",
] as const);
export type ImageOrientationStep = (typeof IMAGE_ORIENTATION_STEPS)[number];

/** The largest side a crop may name (the decoders' own limit is far below). */
const MAX_SIDE = 1_000_000;

const isWhole = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const isNumberIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

/** A number rounded to at most two decimals (so a recipe's key is stable). */
const two = (n: number): number => Math.round(n * 100) / 100;

const KEYS = new Set([
  "turns",
  "flip",
  "crop",
  "brightness",
  "contrast",
  "levels",
  "invert",
  "greyscale",
]);

/**
 * Checks a recipe from outside (the staff API, the connector, the
 * database). Every field may be left out (its "no change" value); unknown
 * fields, wrong types and values out of range are issues, never fixed.
 */
export function parseImageAdjustment(value: unknown): Validated<ImageAdjustment> {
  if (!isPlainObject(value)) {
    return { ok: false, issues: [issue([], "not_an_object", "Adjustments must be an object.")] };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!KEYS.has(key)) issues.push(issue([key], "unknown_field", `Unknown adjustment "${key}".`));
  }
  const turns = value.turns ?? 0;
  if (!isWhole(turns, 0, 3)) {
    issues.push(issue(["turns"], "bad_turns", "Turns must be 0, 1, 2 or 3 quarter turns."));
  }
  const bool = (key: string): boolean => {
    const v = value[key] ?? false;
    if (typeof v !== "boolean") {
      issues.push(issue([key], "not_a_boolean", `${key} must be true or false.`));
      return false;
    }
    return v;
  };
  const flip = bool("flip");
  const invert = bool("invert");
  const greyscale = bool("greyscale");
  const amount = (key: string): number => {
    const v = value[key] ?? 0;
    if (!isNumberIn(v, -100, 100)) {
      issues.push(issue([key], "out_of_range", `${key} must be a number from -100 to 100.`));
      return 0;
    }
    return two(v);
  };
  const brightness = amount("brightness");
  const contrast = amount("contrast");
  let crop: PixelRect | undefined;
  if (value.crop !== undefined) {
    const c = value.crop;
    if (
      !isPlainObject(c) ||
      Object.keys(c).some((k) => !["x", "y", "width", "height"].includes(k)) ||
      !isWhole(c.x, 0, MAX_SIDE) ||
      !isWhole(c.y, 0, MAX_SIDE) ||
      !isWhole(c.width, 1, MAX_SIDE) ||
      !isWhole(c.height, 1, MAX_SIDE)
    ) {
      issues.push(issue(["crop"], "bad_crop", "A crop is x, y, width and height in whole pixels."));
    } else {
      crop = { x: c.x, y: c.y, width: c.width, height: c.height };
    }
  }
  let levels: ImageLevels | undefined;
  if (value.levels !== undefined) {
    const l = value.levels;
    if (
      !isPlainObject(l) ||
      Object.keys(l).some((k) => !["black", "white", "gamma"].includes(k)) ||
      !isWhole(l.black ?? 0, 0, 254) ||
      !isWhole(l.white ?? 255, 1, 255) ||
      !isNumberIn(l.gamma ?? 1, 0.1, 10) ||
      ((l.black ?? 0) as number) >= ((l.white ?? 255) as number)
    ) {
      issues.push(
        issue(
          ["levels"],
          "bad_levels",
          "Levels are a black point and a white point from 0 to 255 (black below white) and a gamma from 0.1 to 10.",
        ),
      );
    } else {
      levels = {
        black: (l.black ?? 0) as number,
        white: (l.white ?? 255) as number,
        gamma: two((l.gamma ?? 1) as number),
      };
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: normalImageAdjustment({
      turns: turns as 0 | 1 | 2 | 3,
      flip,
      ...(crop === undefined ? {} : { crop }),
      brightness,
      contrast,
      ...(levels === undefined ? {} : { levels }),
      invert,
      greyscale,
    }),
  };
}

/** The recipe with levels that change nothing left out, frozen. */
function normalImageAdjustment(
  a: Omit<ImageAdjustment, "crop"> & { readonly crop?: PixelRect | undefined },
): ImageAdjustment {
  const levels =
    a.levels !== undefined &&
    (a.levels.black !== 0 || a.levels.white !== 255 || a.levels.gamma !== 1)
      ? Object.freeze({ ...a.levels })
      : undefined;
  return Object.freeze({
    turns: a.turns,
    flip: a.flip,
    ...(a.crop === undefined ? {} : { crop: Object.freeze({ ...a.crop }) }),
    brightness: a.brightness,
    contrast: a.contrast,
    ...(levels === undefined ? {} : { levels }),
    invert: a.invert,
    greyscale: a.greyscale,
  });
}

/** Whether the recipe changes nothing. */
export function isNoImageAdjustment(a: ImageAdjustment): boolean {
  return imageAdjustmentKey(a) === "";
}

/** Whether the recipe changes any colour (as opposed to only shape). */
export function hasImageTone(a: ImageAdjustment): boolean {
  return (
    a.brightness !== 0 || a.contrast !== 0 || a.levels !== undefined || a.invert || a.greyscale
  );
}

/**
 * A short, stable text naming the recipe, for cache keys and file names
 * (letters, digits, `.`, `_` and `-` only); `""` for no change. Two recipes
 * that render the same have the same key.
 */
export function imageAdjustmentKey(a: ImageAdjustment): string {
  const parts: string[] = [];
  if (a.turns !== 0 || a.flip) parts.push(`o${String(a.turns)}${a.flip ? "f" : ""}`);
  if (a.crop !== undefined) {
    const c = a.crop;
    parts.push(`c${String(c.x)}_${String(c.y)}_${String(c.width)}_${String(c.height)}`);
  }
  if (a.greyscale) parts.push("g");
  if (a.levels !== undefined) {
    const l = a.levels;
    parts.push(`l${String(l.black)}_${String(l.white)}_${String(l.gamma)}`);
  }
  if (a.brightness !== 0) parts.push(`b${String(a.brightness)}`);
  if (a.contrast !== 0) parts.push(`k${String(a.contrast)}`);
  if (a.invert) parts.push("i");
  return parts.length === 0 ? "" : `a1-${parts.join("-")}`;
}

/**
 * The orientation (turns, flip) after one more step, applied after the
 * ones already there. A flip after turning `t` equals turning `-t` and
 * flipping: rotating right after a flip is a quarter turn back.
 */
function stepOrientation(
  turns: number,
  flip: boolean,
  step: ImageOrientationStep,
): { turns: 0 | 1 | 2 | 3; flip: boolean } {
  const mod = (n: number): 0 | 1 | 2 | 3 => (((n % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  switch (step) {
    case "rotate_right":
      return { turns: mod(turns + (flip ? 3 : 1)), flip };
    case "rotate_left":
      return { turns: mod(turns + (flip ? 1 : 3)), flip };
    case "rotate_180":
      return { turns: mod(turns + 2), flip };
    case "flip_horizontal":
      return { turns: mod(turns), flip: !flip };
    case "flip_vertical":
      return { turns: mod(turns + 2), flip: !flip };
  }
}

/**
 * The recipe after rotate and flip steps. A crop is kept on the same part
 * of the picture: it is turned and mirrored with it, which needs the
 * original's size (`size`); without one, a crop is dropped by a step.
 */
export function applyImageSteps(
  a: ImageAdjustment,
  steps: readonly ImageOrientationStep[],
  size?: ImageSize,
): ImageAdjustment {
  let turns: number = a.turns;
  let flip = a.flip;
  for (const step of steps) ({ turns, flip } = stepOrientation(turns, flip, step));
  const next = { ...a, turns: turns as 0 | 1 | 2 | 3, flip };
  if (a.crop === undefined || steps.length === 0) return normalImageAdjustment(next);
  if (size === undefined) {
    return normalImageAdjustment({ ...next, crop: undefined });
  }
  // The crop in the original's pixels stays the same part of the picture.
  const inSource = orientRect(a.crop, orientedSize(a, size), inverse(a));
  const crop = orientRect(inSource, size, next);
  return normalImageAdjustment({ ...next, crop });
}

/** The size after turning (before cropping). */
function orientedSize(o: { readonly turns: number }, size: ImageSize): ImageSize {
  return o.turns % 2 === 1 ? { width: size.height, height: size.width } : size;
}

/** The orientation that undoes `o`: a mirroring undoes itself. */
function inverse(o: { readonly turns: number; readonly flip: boolean }): {
  turns: number;
  flip: boolean;
} {
  return o.flip ? { turns: o.turns, flip: true } : { turns: (4 - o.turns) % 4, flip: false };
}

/** Where pixel (x, y) of a `size` image goes after turning and flipping. */
function orientPoint(
  o: { readonly turns: number; readonly flip: boolean },
  size: ImageSize,
  x: number,
  y: number,
): { x: number; y: number } {
  let w = size.width;
  let h = size.height;
  for (let t = 0; t < o.turns; t++) {
    // A quarter turn clockwise: (x, y) of w × h goes to (h - 1 - y, x) of h × w.
    [x, y] = [h - 1 - y, x];
    [w, h] = [h, w];
  }
  if (o.flip) x = w - 1 - x;
  return { x, y };
}

/** A rectangle of a `size` image, turned and flipped. */
function orientRect(
  r: PixelRect,
  size: ImageSize,
  o: { readonly turns: number; readonly flip: boolean },
): PixelRect {
  const a = orientPoint(o, size, r.x, r.y);
  const b = orientPoint(o, size, r.x + r.width - 1, r.y + r.height - 1);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1 };
}

/**
 * The adjusted image's size, from the original's; `undefined` when the
 * crop doesn't fit inside the turned image (a recipe for another file).
 */
export function adjustedImageSize(a: ImageAdjustment, size: ImageSize): ImageSize | undefined {
  const turned = orientedSize(a, size);
  if (a.crop === undefined) return turned;
  const c = a.crop;
  if (c.x + c.width > turned.width || c.y + c.height > turned.height) return undefined;
  return { width: c.width, height: c.height };
}

/** A region of the original to render, and what to do to the result. */
export interface ImageSourceRegion {
  /** The region of the original, in its pixels. */
  readonly region: PixelRect;
  /** The size to render it at, before turning (sides swapped for an odd turn). */
  readonly width: number;
  readonly height: number;
}

/**
 * The region of the original that makes `region` of the adjusted image at
 * `width` × `height`: the crop's offset added, then turned back. The
 * rendering of that region, turned and flipped as the recipe says, is the
 * asked-for region. `undefined` when the region isn't inside the adjusted
 * image (`adjustedImageSize`).
 */
export function imageSourceRegion(
  a: ImageAdjustment,
  size: ImageSize,
  region: PixelRect,
  width: number,
  height: number,
): ImageSourceRegion | undefined {
  const adjusted = adjustedImageSize(a, size);
  if (
    adjusted === undefined ||
    !isWhole(region.x, 0, adjusted.width - 1) ||
    !isWhole(region.y, 0, adjusted.height - 1) ||
    !isWhole(region.width, 1, adjusted.width - region.x) ||
    !isWhole(region.height, 1, adjusted.height - region.y)
  ) {
    return undefined;
  }
  const inTurned = {
    ...region,
    x: region.x + (a.crop?.x ?? 0),
    y: region.y + (a.crop?.y ?? 0),
  };
  const source = orientRect(inTurned, orientedSize(a, size), inverse(a));
  const swap = a.turns % 2 === 1;
  return {
    region: source,
    width: swap ? height : width,
    height: swap ? width : height,
  };
}

/**
 * The tone of a recipe as one table of 256 values, the same for red, green
 * and blue (greyscale is applied before it). `undefined` when the recipe
 * changes no tone.
 */
export function imageToneTable(a: ImageAdjustment): Uint8Array | undefined {
  if (a.brightness === 0 && a.contrast === 0 && a.levels === undefined && !a.invert) {
    return undefined;
  }
  const table = new Uint8Array(256);
  const black = a.levels?.black ?? 0;
  const white = a.levels?.white ?? 255;
  const gamma = a.levels?.gamma ?? 1;
  const c = (a.contrast * 255) / 100;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  for (let v = 0; v < 256; v++) {
    let n = Math.min(1, Math.max(0, (v - black) / (white - black)));
    n = Math.pow(n, 1 / gamma) * 255;
    n += (a.brightness * 255) / 100;
    n = factor * (n - 128) + 128;
    n = Math.min(255, Math.max(0, Math.round(n)));
    table[v] = a.invert ? 255 - n : n;
  }
  return table;
}

/** The orientation and tone the decoder applies to what it renders (sent with a job). */
export interface ImagePostSteps {
  readonly turns: 0 | 1 | 2 | 3;
  readonly flip: boolean;
  readonly greyscale: boolean;
  /** 256 values, or absent for no tone change. */
  readonly tone?: readonly number[];
}

/** What the decoder does to a rendering for this recipe; `undefined`: nothing. */
export function imagePostSteps(a: ImageAdjustment): ImagePostSteps | undefined {
  const table = imageToneTable(a);
  if (a.turns === 0 && !a.flip && !a.greyscale && table === undefined) return undefined;
  return {
    turns: a.turns,
    flip: a.flip,
    greyscale: a.greyscale,
    ...(table === undefined ? {} : { tone: Array.from(table) }),
  };
}

/**
 * How a page draws the original file adjusted, where no adjusted rendering
 * can be made (S-437b4: a shared host, where pictures are shown directly):
 * the original as an SVG `<image>` of its own size, placed with `transform`
 * (an SVG `matrix`, the turn and mirror), seen through `viewBox` (the
 * crop, in the turned picture's pixels), coloured by an SVG filter
 * (`greyscale`, then `tone` as one `feFunc` table for red, green and blue).
 * SVG attributes, not inline styles, so it needs no change to a page's
 * content security policy.
 */
export interface AdjustedDrawing {
  /** The adjusted picture's size (`adjustedImageSize`). */
  readonly width: number;
  readonly height: number;
  /** `x y width height`, for the `<svg>`'s `viewBox`. */
  readonly viewBox: string;
  /** `matrix(a b c d e f)`, for the `<image>`; `""` when it isn't turned or mirrored. */
  readonly transform: string;
  readonly greyscale: boolean;
  /** 256 numbers from 0 to 1, for `tableValues`; absent for no tone change. */
  readonly tone?: string;
}

/**
 * The drawing of an original of `size` with recipe `a` (see
 * `AdjustedDrawing`); `undefined` when the crop doesn't fit the picture.
 */
export function adjustedDrawing(a: ImageAdjustment, size: ImageSize): AdjustedDrawing | undefined {
  const adjusted = adjustedImageSize(a, size);
  if (adjusted === undefined) return undefined;
  const { width: w, height: h } = size;
  // Where a point of the original goes when turned (continuous
  // coordinates, so a quarter turn takes (x, y) of w × h to (h - y, x)).
  type Matrix = [number, number, number, number, number, number];
  const turned: Matrix =
    a.turns === 0
      ? [1, 0, 0, 1, 0, 0]
      : a.turns === 1
        ? [0, 1, -1, 0, h, 0]
        : a.turns === 2
          ? [-1, 0, 0, -1, w, h]
          : [0, -1, 1, 0, 0, w];
  let [ma, mc, me] = [turned[0], turned[2], turned[4]];
  const [mb, md, mf] = [turned[1], turned[3], turned[5]];
  if (a.flip) {
    // Mirrored in the turned picture: x becomes its width less x.
    const tw = orientedSize(a, size).width;
    [ma, mc, me] = [-ma, -mc, tw - me];
  }
  const identity = ma === 1 && mb === 0 && mc === 0 && md === 1 && me === 0 && mf === 0;
  const n = (v: number): string => String(v === 0 ? 0 : v);
  const crop = a.crop ?? { x: 0, y: 0, ...orientedSize(a, size) };
  const table = imageToneTable(a);
  return Object.freeze({
    width: adjusted.width,
    height: adjusted.height,
    viewBox: `${String(crop.x)} ${String(crop.y)} ${String(crop.width)} ${String(crop.height)}`,
    transform: identity ? "" : `matrix(${[ma, mb, mc, md, me, mf].map(n).join(" ")})`,
    greyscale: a.greyscale,
    ...(table === undefined
      ? {}
      : {
          tone: Array.from(table, (v) => String(Math.round((v / 255) * 1000) / 1000)).join(" "),
        }),
  });
}

/** The smallest largest side a site may set for its public images (T-158a). */
export const MIN_PUBLIC_SIDE = 200;
/** The largest it may set: past the decoders' own limit it would mean nothing. */
export const MAX_PUBLIC_SIDE = 30_000;

/** Whether `side` is a largest public side a setting may hold. */
export function isLargestPublicSide(side: unknown): side is number {
  return (
    typeof side === "number" &&
    Number.isSafeInteger(side) &&
    side >= MIN_PUBLIC_SIDE &&
    side <= MAX_PUBLIC_SIDE
  );
}

/**
 * The size the public is shown of an image of `size` under a largest
 * public side (T-158a, D-432): scaled down, never up, so its longer side is
 * at most `largestSide`; each side at least 1. `undefined`: no cap.
 */
export function cappedImageSize(size: ImageSize, largestSide: number | undefined): ImageSize {
  if (largestSide === undefined) return size;
  const longer = Math.max(size.width, size.height);
  if (longer <= largestSide) return size;
  const scale = largestSide / longer;
  return {
    width: Math.max(1, Math.min(largestSide, Math.round(size.width * scale))),
    height: Math.max(1, Math.min(largestSide, Math.round(size.height * scale))),
  };
}

/**
 * The region of the full image (`size`) that a region of its capped copy
 * (`cappedImageSize`) shows: scaled up and widened to whole pixels, kept
 * inside the image. The rendering of it at the asked-for size (never more
 * than the capped region's) is the capped image's region, so no tile or
 * size, however asked for, shows more detail than the cap.
 */
export function uncappedRegion(
  size: ImageSize,
  largestSide: number | undefined,
  region: PixelRect,
): PixelRect {
  const capped = cappedImageSize(size, largestSide);
  if (capped.width === size.width && capped.height === size.height) return region;
  const sx = size.width / capped.width;
  const sy = size.height / capped.height;
  const x = Math.min(size.width - 1, Math.max(0, Math.floor(region.x * sx)));
  const y = Math.min(size.height - 1, Math.max(0, Math.floor(region.y * sy)));
  const right = Math.min(size.width, Math.max(x + 1, Math.ceil((region.x + region.width) * sx)));
  const bottom = Math.min(size.height, Math.max(y + 1, Math.ceil((region.y + region.height) * sy)));
  return { x, y, width: right - x, height: bottom - y };
}
