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
 * 2. **Straighten** (S-437d): a turn of up to 45° clockwise (`angle`,
 *    negative anticlockwise) about the turned image's centre, cut to the
 *    largest upright rectangle inside it (`straightenedSize`).
 * 3. **Crop:** a rectangle in the straightened image's pixels.
 * 4. **Tone:** greyscale, then levels (black point, white point, gamma),
 *    brightness, contrast, and invert (for scanned negatives), as one
 *    table per channel (`imageToneTable`).
 *
 * Where no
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
  /**
   * Straightened by this many degrees clockwise (S-437d), -10 to 10, after
   * turning and mirroring; absent: not straightened.
   */
  readonly angle?: number;
  /** The part kept, in the straightened (else turned) image's pixels; absent: all of it. */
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

/**
 * The most a picture may be turned by hand, in degrees either way (S-437d;
 * 45 since S-2790): with the quarter turns, any angle there is.
 */
export const MAX_STRAIGHTEN_DEGREES = 45;

const KEYS = new Set([
  "turns",
  "flip",
  "angle",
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
  const angleValue = value.angle ?? 0;
  let angle = 0;
  if (!isNumberIn(angleValue, -MAX_STRAIGHTEN_DEGREES, MAX_STRAIGHTEN_DEGREES)) {
    issues.push(
      issue(["angle"], "bad_angle", "Straightening is a number of degrees from -45 to 45."),
    );
  } else {
    angle = two(angleValue);
  }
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
      ...(angle === 0 ? {} : { angle }),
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
  a: Omit<ImageAdjustment, "crop" | "angle"> & {
    readonly crop?: PixelRect | undefined;
    readonly angle?: number | undefined;
  },
): ImageAdjustment {
  const levels =
    a.levels !== undefined &&
    (a.levels.black !== 0 || a.levels.white !== 255 || a.levels.gamma !== 1)
      ? Object.freeze({ ...a.levels })
      : undefined;
  const angle = a.angle === undefined || a.angle === 0 ? undefined : two(a.angle);
  return Object.freeze({
    turns: a.turns,
    flip: a.flip,
    ...(angle === undefined || angle === 0 ? {} : { angle }),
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
  if (a.angle !== undefined && a.angle !== 0) parts.push(`s${String(a.angle)}`);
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
  // Straightening turns with the picture; a mirror makes it the other way (S-437d).
  const angle = a.angle === undefined ? undefined : flip !== a.flip ? -a.angle : a.angle;
  const next = { ...a, turns: turns as 0 | 1 | 2 | 3, flip, angle };
  if (a.crop === undefined || steps.length === 0) return normalImageAdjustment(next);
  if (size === undefined) {
    return normalImageAdjustment({ ...next, crop: undefined });
  }
  // The crop stays the same part of the picture: taken back to the
  // straightened original's pixels (the straightened picture turns and
  // mirrors as a whole), then turned again.
  const plain = straightenedSize(size, a.angle ?? 0);
  const inSource = orientRect(a.crop, orientedSize(a, plain), inverse(a));
  const crop = orientRect(inSource, plain, next);
  return normalImageAdjustment({ ...next, crop });
}

/**
 * The largest upright rectangle inside a `size` picture turned by `angle`
 * degrees about its centre (S-437d), in whole pixels (at least 1 × 1), and
 * centred where the picture's centre is; `size` itself for no angle. The
 * same for `angle` and `-angle`, and its sides swap when `size`'s do.
 */
export function straightenedSize(size: ImageSize, angle: number): ImageSize {
  if (angle === 0) return size;
  const { width: w, height: h } = size;
  const sin = Math.abs(Math.sin((angle * Math.PI) / 180));
  const cos = Math.abs(Math.cos((angle * Math.PI) / 180));
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  let wr: number;
  let hr: number;
  if (short <= 2 * sin * cos * long) {
    // Thin: the rectangle touches both long sides at their middle.
    const x = 0.5 * short;
    [wr, hr] = w >= h ? [x / sin, x / cos] : [x / cos, x / sin];
  } else {
    const cos2 = cos * cos - sin * sin;
    [wr, hr] = [(w * cos - h * sin) / cos2, (h * cos - w * sin) / cos2];
  }
  // A hair under, so rounding never takes in a corner of the background.
  const floor = (v: number): number => Math.max(1, Math.floor(v + 1e-9));
  return { width: Math.min(w, floor(wr)), height: Math.min(h, floor(hr)) };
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
  const turned = straightenedSize(orientedSize(a, size), a.angle ?? 0);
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
  /**
   * For a straightened recipe (S-437d): after turning, the rendering is
   * turned by `angle` degrees clockwise about (`x`, `y`) (in its pixels,
   * once turned), and the `width` × `height` box centred there is the
   * asked-for region (`ImagePostSteps.straighten`).
   */
  readonly straighten?: ImageStraighten;
}

/** The straightening the decoder does to one rendering (S-437d). */
export interface ImageStraighten {
  readonly angle: number;
  readonly x: number;
  readonly y: number;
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
  const turned = orientedSize(a, size);
  const swap = a.turns % 2 === 1;
  const inStraightened = {
    ...region,
    x: region.x + (a.crop?.x ?? 0),
    y: region.y + (a.crop?.y ?? 0),
  };
  const angle = a.angle ?? 0;
  if (angle === 0) {
    const source = orientRect(inStraightened, turned, inverse(a));
    return {
      region: source,
      width: swap ? height : width,
      height: swap ? width : height,
    };
  }
  // Straightened (S-437d): the region's corners turned back by the angle
  // about the centres (the straightened picture's centre is the turned
  // picture's), and the upright box around them, kept inside the picture,
  // is what is rendered; the decoder turns that and cuts the region out.
  const straight = straightenedSize(turned, angle);
  const rad = (angle * Math.PI) / 180;
  const sin = Math.sin(rad);
  const cos = Math.cos(rad);
  const back = (px: number, py: number): { x: number; y: number } => {
    const dx = px - straight.width / 2;
    const dy = py - straight.height / 2;
    return {
      x: turned.width / 2 + dx * cos + dy * sin,
      y: turned.height / 2 - dx * sin + dy * cos,
    };
  };
  const r = inStraightened;
  const corners = [
    back(r.x, r.y),
    back(r.x + r.width, r.y),
    back(r.x, r.y + r.height),
    back(r.x + r.width, r.y + r.height),
  ];
  const left = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x))));
  const top = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y))));
  const right = Math.min(turned.width, Math.ceil(Math.max(...corners.map((c) => c.x))));
  const bottom = Math.min(turned.height, Math.ceil(Math.max(...corners.map((c) => c.y))));
  const box = {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
  // The rendering's scale: the asked-for size over the region's.
  const sx = width / r.width;
  const sy = height / r.height;
  const boxWidth = Math.max(1, Math.round(box.width * sx));
  const boxHeight = Math.max(1, Math.round(box.height * sy));
  const centre = back(r.x + r.width / 2, r.y + r.height / 2);
  return {
    region: orientRect(box, turned, inverse(a)),
    width: swap ? boxHeight : boxWidth,
    height: swap ? boxWidth : boxHeight,
    straighten: {
      angle,
      x: (centre.x - box.x) * (boxWidth / box.width),
      y: (centre.y - box.y) * (boxHeight / box.height),
      width,
      height,
    },
  };
}

/**
 * Where a box of the original (in its `size` pixels, such as a word OCR
 * found, S-453) is on the adjusted image: turned and mirrored with it,
 * turned by the straightening about the centres (the upright box around
 * its corners), moved by the crop and cut to it. With the adjusted image's
 * size; `undefined` when the box is wholly cropped away, isn't inside the
 * original, or the recipe isn't for a picture of this size.
 */
export function adjustedBox(
  a: ImageAdjustment,
  size: ImageSize,
  box: PixelRect,
): { readonly box: PixelRect; readonly size: ImageSize } | undefined {
  const adjusted = adjustedImageSize(a, size);
  if (
    adjusted === undefined ||
    !isNumberIn(box.x, 0, size.width) ||
    !isNumberIn(box.y, 0, size.height) ||
    !isNumberIn(box.width, 0, size.width - box.x) ||
    !isNumberIn(box.height, 0, size.height - box.y) ||
    box.width <= 0 ||
    box.height <= 0
  ) {
    return undefined;
  }
  const turned = orientedSize(a, size);
  // Whole pixels for the turning (as `orientRect` counts them), kept inside.
  const x0 = Math.min(size.width - 1, Math.floor(box.x));
  const y0 = Math.min(size.height - 1, Math.floor(box.y));
  const whole = {
    x: x0,
    y: y0,
    width: Math.max(1, Math.min(size.width - x0, Math.ceil(box.x + box.width) - x0)),
    height: Math.max(1, Math.min(size.height - y0, Math.ceil(box.y + box.height) - y0)),
  };
  let r: { x: number; y: number; width: number; height: number } = orientRect(whole, size, a);
  const angle = a.angle ?? 0;
  if (angle !== 0) {
    // The inverse of `imageSourceRegion`'s `back`: the turned picture's
    // pixels onto the straightened one's, both about their centres.
    const straight = straightenedSize(turned, angle);
    const rad = (angle * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const on = (px: number, py: number): { x: number; y: number } => {
      const dx = px - turned.width / 2;
      const dy = py - turned.height / 2;
      return {
        x: straight.width / 2 + dx * cos - dy * sin,
        y: straight.height / 2 + dx * sin + dy * cos,
      };
    };
    const corners = [
      on(r.x, r.y),
      on(r.x + r.width, r.y),
      on(r.x, r.y + r.height),
      on(r.x + r.width, r.y + r.height),
    ];
    const left = Math.min(...corners.map((c) => c.x));
    const top = Math.min(...corners.map((c) => c.y));
    r = {
      x: left,
      y: top,
      width: Math.max(...corners.map((c) => c.x)) - left,
      height: Math.max(...corners.map((c) => c.y)) - top,
    };
  }
  const offsetX = a.crop?.x ?? 0;
  const offsetY = a.crop?.y ?? 0;
  const left = Math.max(0, Math.floor(r.x - offsetX));
  const top = Math.max(0, Math.floor(r.y - offsetY));
  const right = Math.min(adjusted.width, Math.ceil(r.x + r.width - offsetX));
  const bottom = Math.min(adjusted.height, Math.ceil(r.y + r.height - offsetY));
  if (right <= left || bottom <= top) return undefined;
  return {
    box: { x: left, y: top, width: right - left, height: bottom - top },
    size: adjusted,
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
  /** After turning, for a straightened recipe's rendering (S-437d, `imageSourceRegion`). */
  readonly straighten?: ImageStraighten;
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
  let [na, nb, nc, nd, ne, nf] = [ma, mb, mc, md, me, mf];
  const turnedSize = orientedSize(a, size);
  const straight = straightenedSize(turnedSize, a.angle ?? 0);
  if (a.angle !== undefined && a.angle !== 0) {
    // Then straightened (S-437d): turned by the angle about the turned
    // picture's centre, which becomes the straightened picture's centre.
    const rad = (a.angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const tx = straight.width / 2 - (cos * turnedSize.width) / 2 + (sin * turnedSize.height) / 2;
    const ty = straight.height / 2 - (sin * turnedSize.width) / 2 - (cos * turnedSize.height) / 2;
    [na, nb, nc, nd, ne, nf] = [
      cos * ma - sin * mb,
      sin * ma + cos * mb,
      cos * mc - sin * md,
      sin * mc + cos * md,
      cos * me - sin * mf + tx,
      sin * me + cos * mf + ty,
    ];
  }
  const identity = na === 1 && nb === 0 && nc === 0 && nd === 1 && ne === 0 && nf === 0;
  const n = (v: number): string => {
    const r = Math.round(v * 1e6) / 1e6;
    return String(r === 0 ? 0 : r);
  };
  const crop = a.crop ?? { x: 0, y: 0, ...straight };
  const table = imageToneTable(a);
  return Object.freeze({
    width: adjusted.width,
    height: adjusted.height,
    viewBox: `${String(crop.x)} ${String(crop.y)} ${String(crop.width)} ${String(crop.height)}`,
    transform: identity ? "" : `matrix(${[na, nb, nc, nd, ne, nf].map(n).join(" ")})`,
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
