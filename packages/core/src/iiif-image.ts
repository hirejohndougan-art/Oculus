/**
 * IIIF Image API 3.0 requests and image information (T-058c1, D-136): pure
 * functions, no I/O. T-058c2 renders what these answer; T-058c3 serves it.
 *
 * Source: IIIF Image API 3.0 and its compliance document (iiif.io/api/image/3.0,
 * read 2026-11-30 from IIIF's own sources, github.com/IIIF/api,
 * source/image/3.0/index.md and compliance.md).
 *
 * **What Oculus supports** (level 1, and a little more):
 * - region: `full`, `square` (centred), `x,y,w,h` (cropped at the image's
 *   edge), `pct:x,y,w,h`;
 * - size: `max`, `w,`, `,h`, `pct:n`, `w,h`, `!w,h`; the `^` forms are
 *   understood, and answer 501 when they would really upscale (no upscaling,
 *   so the server never makes an image larger than the stored one);
 * - rotation: `0` only (mirroring and other angles: 400, as §4.3 says for
 *   an unsupported rotation);
 * - quality: `default` and `color` (both the stored colours; §4.4 says
 *   `color` must never fail); `gray` and `bitonal` are 400;
 * - format: `jpg` only (anything else 400, §4.5).
 *
 * **Limits.** Every answer is at most `maxWidth` × `maxHeight` and `maxArea`
 * pixels (`IIIF_OUTPUT_LIMITS` by default), and at least one pixel a side;
 * `max` is the region scaled down to fit them, anything else beyond them is
 * 400 (§4.2). Numbers are checked by their characters before they are read:
 * pixel values are whole numbers of at most 9 digits, percentages and the
 * rotation decimal digits and one "." (§4.7), so no request can make a
 * huge, negative or not-a-number size.
 *
 * Rounding is the implementation's choice (§4.7): a scaled side is rounded
 * to the nearest pixel, never below one; a percentage region rounds its
 * edges to whole pixels.
 */

/** An image's full size, in pixels. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

/** The largest image an Image API answer may be (§5.2's maxWidth, maxHeight, maxArea). */
export interface IiifLimits {
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly maxArea: number;
}

/**
 * Oculus's default output limits: 3,000 pixels a side and 4 megapixels, so a
 * rendered answer holds at most 16 MB of pixels while it is made (T-058c2).
 */
export const IIIF_OUTPUT_LIMITS: IiifLimits = Object.freeze({
  maxWidth: 3000,
  maxHeight: 3000,
  maxArea: 4_000_000,
});

/** The tile width `iiifImageInformation` describes (§5.4). */
export const IIIF_TILE_WIDTH = 512;

/** The five path parameters of an image request (§2.1), as received (already URI-decoded). */
export interface IiifImageRequest {
  readonly region: string;
  readonly size: string;
  readonly rotation: string;
  readonly quality: string;
  readonly format: string;
}

/** What to render: a region of the full image and the size to scale it to. */
export interface IiifRendering {
  /** In full-image pixels, within the image, at least 1 × 1. */
  readonly region: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
  /** The answer's size, within the limits, at most the region's size, at least 1 × 1. */
  readonly size: ImageSize;
  /** `jpg` (the only format served). */
  readonly format: "jpg";
  /** The request's canonical form (§4.8): `region/size/rotation/quality.format`. */
  readonly canonical: string;
}

/** A refusal: the status the spec gives (§7.3) and a short, fixed reason code. */
export interface IiifRefusal {
  readonly status: 400 | 501;
  readonly code:
    | "bad_region"
    | "empty_region"
    | "bad_size"
    | "too_large"
    | "upscaling"
    | "bad_rotation"
    | "bad_quality"
    | "bad_format"
    | "bad_image";
}

export type IiifAnswer =
  | { readonly ok: true; readonly value: IiifRendering }
  | { readonly ok: false; readonly refusal: IiifRefusal };

/** A whole number of pixels: digits only, at most 9 (under a billion). */
const PIXELS = /^\d{1,9}$/;
/** A non-negative decimal (§4.7): digits and at most one ".", at most 12 characters. */
const DECIMAL = /^(?=.{1,12}$)(\d+(\.\d*)?|\.\d+)$/;

function refuse(status: 400 | 501, code: IiifRefusal["code"]): IiifAnswer {
  return { ok: false, refusal: Object.freeze({ status, code }) };
}

function validImage(image: ImageSize): boolean {
  return (
    Number.isSafeInteger(image.width) &&
    Number.isSafeInteger(image.height) &&
    image.width >= 1 &&
    image.height >= 1
  );
}

function validLimits(limits: IiifLimits): boolean {
  return [limits.maxWidth, limits.maxHeight, limits.maxArea].every(
    (n) => Number.isSafeInteger(n) && n >= 1,
  );
}

interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** §4.1: the region in full-image pixels, cropped at the edges; or a refusal. */
function regionOf(text: string, image: ImageSize): Region | IiifRefusal {
  const { width, height } = image;
  if (text === "full") return { x: 0, y: 0, w: width, h: height };
  if (text === "square") {
    const side = Math.min(width, height);
    return {
      x: Math.floor((width - side) / 2),
      y: Math.floor((height - side) / 2),
      w: side,
      h: side,
    };
  }
  let x: number;
  let y: number;
  let w: number;
  let h: number;
  if (text.startsWith("pct:")) {
    const parts = text.slice(4).split(",");
    if (parts.length !== 4 || !parts.every((p) => DECIMAL.test(p))) {
      return { status: 400, code: "bad_region" };
    }
    const [px, py, pw, ph] = parts.map(Number) as [number, number, number, number];
    if (px > 100 || py > 100) return { status: 400, code: "empty_region" };
    // Edges rounded to whole pixels, so neighbouring percentages meet.
    x = Math.round((px / 100) * width);
    y = Math.round((py / 100) * height);
    w = Math.round(((px + Math.min(pw, 100)) / 100) * width) - x;
    h = Math.round(((py + Math.min(ph, 100)) / 100) * height) - y;
  } else {
    const parts = text.split(",");
    if (parts.length !== 4 || !parts.every((p) => PIXELS.test(p))) {
      return { status: 400, code: "bad_region" };
    }
    [x, y, w, h] = parts.map(Number) as [number, number, number, number];
  }
  if (w <= 0 || h <= 0 || x >= width || y >= height) {
    return { status: 400, code: "empty_region" };
  }
  // Cropped at the image's edge, never padded.
  return { x, y, w: Math.min(w, width - x), h: Math.min(h, height - y) };
}

/** The largest size of the region's shape that fits the limits (and `cap` on each side). */
function largestWithin(
  region: { w: number; h: number },
  limits: IiifLimits,
  capW: number,
  capH: number,
): ImageSize {
  let scale = Math.min(1, capW / region.w, capH / region.h);
  scale = Math.min(scale, limits.maxWidth / region.w, limits.maxHeight / region.h);
  const area = region.w * region.h * scale * scale;
  if (area > limits.maxArea) scale *= Math.sqrt(limits.maxArea / area);
  // A product like 161 × (100 / 161) comes out a hair under 100: floor it
  // with room for that, then hold each side to what it may be (Stage 2
  // review: `!100,161` was once 99×99, `max` a pixel narrow).
  const side = (length: number, cap: number) =>
    Math.max(1, Math.min(cap, Math.floor(length * scale + 1e-9)));
  let w = side(region.w, Math.min(region.w, capW, limits.maxWidth));
  let h = side(region.h, Math.min(region.h, capH, limits.maxHeight));
  // Floating point can leave the area a pixel row over the limit.
  while (w * h > limits.maxArea && (w > 1 || h > 1)) {
    if (w >= h) w -= 1;
    else h -= 1;
  }
  return { width: w, height: h };
}

/**
 * §4.2: the answer's size for the region, or a refusal. `upscale` is
 * whether the request had `^`; Oculus never upscales, so a `^` request that
 * would is 501, and a plain one 400.
 */
function sizeOf(text: string, region: Region, limits: IiifLimits): ImageSize | IiifRefusal {
  const upscale = text.startsWith("^");
  const body = upscale ? text.slice(1) : text;
  const tooBig = (): IiifRefusal =>
    upscale ? { status: 501, code: "upscaling" } : { status: 400, code: "bad_size" };
  const scaled = (n: number): number => Math.max(1, Math.round(n));
  let size: ImageSize;
  if (body === "max") {
    size = largestWithin(region, limits, region.w, region.h);
  } else if (body.startsWith("pct:")) {
    const n = body.slice(4);
    if (!DECIMAL.test(n)) return { status: 400, code: "bad_size" };
    const pct = Number(n);
    if (pct <= 0) return { status: 400, code: "bad_size" };
    if (pct > 100) return tooBig();
    size = { width: scaled((region.w * pct) / 100), height: scaled((region.h * pct) / 100) };
  } else if (body.startsWith("!")) {
    const parts = body.slice(1).split(",");
    if (parts.length !== 2 || !parts.every((p) => PIXELS.test(p))) {
      return { status: 400, code: "bad_size" };
    }
    const [w, h] = parts.map(Number) as [number, number];
    if (w < 1 || h < 1) return { status: 400, code: "bad_size" };
    // As large as possible within w × h, the region (no upscaling) and the limits.
    size = largestWithin(region, limits, Math.min(w, region.w), Math.min(h, region.h));
    // With `^!w,h` the spec allows larger than the region: Oculus answers
    // the largest it makes, which is within what was asked.
  } else {
    const parts = body.split(",");
    if (parts.length !== 2) return { status: 400, code: "bad_size" };
    const [wText, hText] = parts as [string, string];
    if ((wText !== "" && !PIXELS.test(wText)) || (hText !== "" && !PIXELS.test(hText))) {
      return { status: 400, code: "bad_size" };
    }
    if (wText === "" && hText === "") return { status: 400, code: "bad_size" };
    const w = wText === "" ? undefined : Number(wText);
    const h = hText === "" ? undefined : Number(hText);
    if (w === 0 || h === 0) return { status: 400, code: "bad_size" };
    if ((w ?? 0) > region.w || (h ?? 0) > region.h) return tooBig();
    if (w !== undefined && h !== undefined) size = { width: w, height: h };
    else if (w !== undefined) size = { width: w, height: scaled((region.h * w) / region.w) };
    else size = { width: scaled((region.w * (h ?? 1)) / region.h), height: h ?? 1 };
  }
  if (size.width > region.w || size.height > region.h) return tooBig();
  if (
    size.width > limits.maxWidth ||
    size.height > limits.maxHeight ||
    size.width * size.height > limits.maxArea
  ) {
    return { status: 400, code: "too_large" };
  }
  return size;
}

/**
 * Checks one Image API request against an image of `image`'s size and
 * `limits`: what to render and the canonical form (§4.8), or the status and
 * reason the spec gives. Parameters are checked in the URI's order.
 */
export function iiifImageRequest(
  request: IiifImageRequest,
  image: ImageSize,
  limits: IiifLimits = IIIF_OUTPUT_LIMITS,
): IiifAnswer {
  if (!validImage(image) || !validLimits(limits)) return refuse(400, "bad_image");
  const region = regionOf(request.region, image);
  if ("status" in region) return { ok: false, refusal: Object.freeze(region) };
  const size = sizeOf(request.size, region, limits);
  if ("status" in size) return { ok: false, refusal: Object.freeze(size) };
  // Only no rotation: "0", or a decimal equal to it ("0.0").
  if (!DECIMAL.test(request.rotation) || Number(request.rotation) !== 0) {
    return refuse(400, "bad_rotation");
  }
  if (request.quality !== "default" && request.quality !== "color") {
    return refuse(400, "bad_quality");
  }
  if (request.format !== "jpg") return refuse(400, "bad_format");
  const full =
    region.x === 0 && region.y === 0 && region.w === image.width && region.h === image.height;
  const largest = largestWithin(region, limits, region.w, region.h);
  const canonicalRegion = full
    ? "full"
    : `${String(region.x)},${String(region.y)},${String(region.w)},${String(region.h)}`;
  const canonicalSize =
    size.width === largest.width && size.height === largest.height
      ? "max"
      : `${String(size.width)},${String(size.height)}`;
  return {
    ok: true,
    value: Object.freeze({
      region: Object.freeze({ ...region }),
      size: Object.freeze({ ...size }),
      format: "jpg",
      canonical: `${canonicalRegion}/${canonicalSize}/0/${request.quality}.jpg`,
    }),
  };
}

/** The image information document (§5) of one image service. */
export interface IiifImageInformation {
  readonly "@context": "http://iiif.io/api/image/3/context.json";
  readonly id: string;
  readonly type: "ImageService3";
  readonly protocol: "http://iiif.io/api/image";
  readonly profile: "level1";
  readonly width: number;
  readonly height: number;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly maxArea: number;
  readonly sizes: readonly { readonly width: number; readonly height: number }[];
  readonly tiles: readonly { readonly width: number; readonly scaleFactors: readonly number[] }[];
  readonly extraFeatures: readonly string[];
}

/**
 * `info.json` for an image of `image`'s size served at `id` (the service's
 * base URI, no trailing slash, §5.2). Level 1, with the extra features
 * Oculus also supports. `tiles`: 512-pixel square tiles at scale factors
 * 1, 2, 4 … up to the one where the whole image fits one tile. `sizes`: the
 * full image at those same factors, each within the limits, smallest
 * first; every one is answered (§5.3, compliance §3.2).
 */
export function iiifImageInformation(
  id: string,
  image: ImageSize,
  limits: IiifLimits = IIIF_OUTPUT_LIMITS,
): IiifImageInformation {
  if (!validImage(image) || !validLimits(limits)) throw new RangeError("Not an image size.");
  if (!/^https?:\/\/[^\s]+[^/\s]$/.test(id)) throw new TypeError("Not a base URI.");
  const factors: number[] = [1];
  while (Math.max(image.width, image.height) / (factors.at(-1) ?? 1) > IIIF_TILE_WIDTH) {
    factors.push((factors.at(-1) ?? 1) * 2);
  }
  const sizes: { width: number; height: number }[] = [];
  for (const factor of [...factors].reverse()) {
    const width = Math.max(1, Math.round(image.width / factor));
    const height = Math.max(1, Math.round(image.height / factor));
    const answer = iiifImageRequest(
      {
        region: "full",
        size: `${String(width)},${String(height)}`,
        rotation: "0",
        quality: "default",
        format: "jpg",
      },
      image,
      limits,
    );
    if (answer.ok && !sizes.some((s) => s.width === width && s.height === height)) {
      sizes.push(Object.freeze({ width, height }));
    }
  }
  return Object.freeze({
    "@context": "http://iiif.io/api/image/3/context.json",
    id,
    type: "ImageService3",
    protocol: "http://iiif.io/api/image",
    profile: "level1",
    width: image.width,
    height: image.height,
    maxWidth: limits.maxWidth,
    maxHeight: limits.maxHeight,
    maxArea: limits.maxArea,
    sizes: Object.freeze(sizes),
    tiles: Object.freeze([
      Object.freeze({ width: IIIF_TILE_WIDTH, scaleFactors: Object.freeze([...factors]) }),
    ]),
    extraFeatures: Object.freeze(["regionByPct", "sizeByConfinedWh", "sizeByPct", "sizeByWh"]),
  });
}

/**
 * Whether a rendering is one of those `iiifImageInformation` lists for the
 * image: a listed size of the full image, or one of its tiles at a listed
 * scale factor (a tile's size within a pixel of its region divided by the
 * factor, as viewers round it). Only these are worth caching (T-058c2):
 * a client asking for endless other sizes gets each one rendered, never
 * kept.
 */
export function iiifListed(
  rendering: IiifRendering,
  image: ImageSize,
  limits: IiifLimits = IIIF_OUTPUT_LIMITS,
): boolean {
  if (!validImage(image) || !validLimits(limits)) return false;
  const { region, size } = rendering;
  const full =
    region.x === 0 && region.y === 0 && region.w === image.width && region.h === image.height;
  const info = iiifImageInformation("https://cache.invalid/x", image, limits);
  if (full && info.sizes.some((s) => s.width === size.width && s.height === size.height)) {
    return true;
  }
  for (const factor of info.tiles[0]?.scaleFactors ?? []) {
    const span = IIIF_TILE_WIDTH * factor;
    if (region.x % span !== 0 || region.y % span !== 0) continue;
    if (region.w !== Math.min(span, image.width - region.x)) continue;
    if (region.h !== Math.min(span, image.height - region.y)) continue;
    // The tile's size as a viewer works it out: rounded down or up, so an
    // inner tile is cached at one size and an edge tile at no more than
    // four (S-079b; ±1 pixel let each tile be cached nine ways).
    const fits = (got: number, whole: number) =>
      got === Math.floor(whole / factor) || got === Math.ceil(whole / factor);
    if (fits(size.width, region.w) && fits(size.height, region.h)) return true;
  }
  return false;
}
