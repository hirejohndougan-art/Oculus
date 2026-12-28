/**
 * Image decoding for thumbnails (M-003, T-072, D-097), run in a decoder
 * process of its own (thumbnails.ts) so a slow or hostile image never
 * stalls the server, and memory a plan misses is held by a hard cap.
 *
 * - **The format is told, never guessed.** Each decoder is called only for
 *   the type Oculus sniffed when the file was stored (D-086), and only for
 *   JPEG (jpeg-js, BSD-3-Clause), PNG (pngjs, MIT), GIF (omggif, MIT) and
 *   WebP (libwebp 1.6.0's decoder, BSD-3-Clause, built to WebAssembly
 *   here: vendor/libwebp, S-057; loaded from its own file, never fetched). The
 *   bytes must start with that format's signature; nothing is
 *   auto-detected. Every other type gets no thumbnail.
 * - **Every decode is planned first** (`planDecode`): the file walked
 *   strictly as its decoder reads it, its size within `THUMBNAIL_LIMITS`,
 *   and what decoding it costs within `DECODE_BUDGET_BYTES`. A JPEG is
 *   rebuilt from its walk, every segment exactly as long as what jpeg-js
 *   reads of it, before jpeg-js sees it; a PNG's image data is inflated
 *   with a ceiling of exactly what its header allows; a VP8L stream (a
 *   lossless WebP, or a compressed alpha channel) is read as far as its
 *   prefix-code groups, so their tables are counted at libwebp's largest.
 * - **The plan is not the last guard.** The decoder process is killed when
 *   its resident memory grows past `DECODE_MEMORY_CAP_BYTES`, or when it
 *   takes too long (thumbnails.ts).
 * - **Large JPEGs are decoded at a scale** (T-074a, T-074b1, `decodeJpegDc`):
 *   one too large for the budget decoded whole is read by our own strict
 *   reader of the rebuilt file, for its DC terms only (a block's average,
 *   1/8 of each side) or its lowest terms (1/4 or 1/2, enough for the
 *   medium thumbnail; a progressive file's from its AC scans, T-074b2), so
 *   camera photographs and scans up to
 *   `THUMBNAIL_LIMITS` get thumbnails.
 * - The output is always a baseline JPEG, transparency flattened onto
 *   white, scaled down (never up) to fit a square box. Originals (WebP
 *   included) are never changed.
 *
 * This file has no relative imports, so the decoder process can be
 * started from the build or, in tests, from the source with Node's type
 * stripping.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { fstatSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { totalmem } from "node:os";
import { inflateSync } from "node:zlib";

/** The formats Oculus makes thumbnails of (sniffed types, D-086). */
export const THUMBNAIL_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

/** The formats the admin may show inline (D-086's binding allow-list). */
export const VIEW_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

export interface ImageLimits {
  /** The most pixels (width × height). */
  readonly maxPixels: number;
  /** The longest side, in pixels. */
  readonly maxSide: number;
  /**
   * What a decode may cost, in bytes (default `DECODE_BUDGET_BYTES`). Only
   * smaller: in-process decoding has a budget of its own (T-111f,
   * `IN_PROCESS_LIMITS`).
   */
  readonly budgetBytes?: number;
  /**
   * The most work a JPEG's scans may add up to (`JpegLayout`'s
   * `scanBlocks`: each block a scan visits, weighted by its band), for a decode in Oculus's own process only (S-172,
   * D-251): jpeg-js's whole decode of a progressive file has no work limit
   * of its own, and in process nothing can stop it. Absent: no limit here
   * (a decoder process has its time limit; the scaled decode its
   * `JPEG_AC_WORK_LIMIT`). Past it: `too_large`.
   */
  readonly scanWork?: number;
}

/** What a thumbnail may be made from: 50 megapixels, 20,000 pixels a side. */
export const THUMBNAIL_LIMITS: ImageLimits = Object.freeze({
  maxPixels: 50_000_000,
  maxSide: 20_000,
});

/** What may be shown inline: 100 megapixels, 30,000 pixels a side. */
export const VIEW_LIMITS: ImageLimits = Object.freeze({ maxPixels: 100_000_000, maxSide: 30_000 });

/** The thumbnail sizes: the longest side of the box, in pixels. */
export const THUMBNAIL_BOXES = Object.freeze({ small: 160, medium: 480 });
export type ThumbnailSize = keyof typeof THUMBNAIL_BOXES;

/** JPEG quality of the thumbnails and IIIF renderings (jpeg-js, 1 to 100). */
export const QUALITY = 80;

/**
 * The version of how renderings are made (S-079b): part of every IIIF
 * cache key and of every cached thumbnail's name (`<sha256>.r1q80.jpg`),
 * so a change to the encoder, its quality or the scaling is never served
 * from renderings made the old way. Raise the `r` number with any change
 * to how pixels are made; the quality follows `QUALITY` on its own. Only
 * letters and digits, as it is part of a file name.
 */
export const RENDERING_VERSION = `r1q${String(QUALITY)}`;

export interface Rgba {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  /**
   * A JPEG decoded at a scale (T-074b3): the divisor of each side (8, 4 or
   * 2) and the full image's size, whose coordinates a region job is in.
   * Absent for a decode at full size.
   */
  readonly scale?: number;
  readonly fullWidth?: number;
  readonly fullHeight?: number;
}

// The codecs are CommonJS without bundled types (but jpeg-js's): loaded
// through createRequire and typed here with only what is used.
const load = createRequire(import.meta.url);
const jpeg = load("jpeg-js") as {
  decode(
    data: Uint8Array,
    options: {
      useTArray: true;
      formatAsRGBA: true;
      tolerantDecoding: boolean;
      maxResolutionInMP: number;
      maxMemoryUsageInMB: number;
      /** `false`: three components are red, green and blue as they are (S-1720). */
      colorTransform?: boolean;
    },
  ): Rgba;
  encode(image: Rgba, quality: number): { data: Uint8Array };
};
const pngjs = load("pngjs") as {
  PNG: {
    sync: {
      read(
        data: Buffer,
        options: { checkCRC: boolean },
      ): { width: number; height: number; data: Buffer };
    };
  };
};
const omggif = load("omggif") as {
  GifReader: new (data: Uint8Array) => {
    readonly width: number;
    readonly height: number;
    numFrames(): number;
    frameInfo(index: number): { x: number; y: number; width: number; height: number };
    decodeAndBlitFrameRGBA(index: number, pixels: Uint8Array): void;
  };
};

const u16be = (b: Uint8Array, i: number): number => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u16le = (b: Uint8Array, i: number): number => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
const u24le = (b: Uint8Array, i: number): number => u16le(b, i) | ((b[i + 2] ?? 0) << 16);
const u32be = (b: Uint8Array, i: number): number => u16be(b, i) * 65_536 + u16be(b, i + 2);
/** Whether `text` (ASCII) is at `i`: byte for byte, no strings made (B2). */
function ascii(b: Uint8Array, i: number, text: string): boolean {
  if (b.length < i + text.length) return false;
  for (let k = 0; k < text.length; k++) if (b[i + k] !== text.charCodeAt(k)) return false;
  return true;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** One component of a JPEG frame, as its frame header gives it. */
interface JpegComponent {
  readonly id: number;
  /** Horizontal and vertical sampling factors (1 to 4). */
  readonly h: number;
  readonly v: number;
}

/** What the strict JPEG walk found: the one frame, and the file rebuilt from what was walked. */
interface JpegLayout {
  readonly width: number;
  readonly height: number;
  readonly components: readonly JpegComponent[];
  /** A progressive frame (SOF2): its AC terms come in scans of their own (T-074b1). */
  readonly progressive?: boolean;
  /**
   * The work its scans take, added up (S-172): each scan's components'
   * blocks, padded to whole MCUs, each weighted `SCAN_BLOCK_WEIGHT` plus
   * the coefficients of the scan's band (1 for a DC scan, Se − Ss + 1 for
   * an AC one), since jpeg-js steps through every coefficient of the band
   * in every block, an EOB run's included (independent review). Only with
   * `whole`.
   */
  readonly scanBlocks?: number;
  /**
   * Three components that are red, green and blue, not YCbCr (S-1720), told
   * as libjpeg and browsers tell it: no JFIF marker, and an Adobe marker
   * whose transform is 0 or, without one, components named "R", "G", "B".
   * Only with `whole`.
   */
  readonly rgb?: boolean;
  /**
   * The file as jpeg-js is given it (T-072): SOI, every DQT, DHT, DRI, SOF
   * and SOS segment exactly as walked (each scan's entropy-coded data
   * copied), an Adobe APP14 marker normalised to the 12 bytes jpeg-js
   * reads (for three components, its transform saying what `rgb` does, so
   * the file alone tells its colours, S-1720), then EOI. Comments and other APPn segments are dropped. Only
   * with `whole` and `rebuild`.
   */
  readonly canonical?: Uint8Array;
}

/** Markers allowed as segments (with a length) before and between scans. */
const JPEG_SEGMENTS = new Set([
  0xc4, // DHT
  0xdb, // DQT
  0xdd, // DRI
  0xfe, // COM
  ...Array.from({ length: 16 }, (_, k) => 0xe0 + k), // APP0–15
]);
/** The frame types jpeg-js decodes: baseline, extended, progressive. */
const JPEG_FRAMES = new Set([0xc0, 0xc1, 0xc2]);
/** The component names an RGB file without an Adobe marker has: "R", "G", "B" (S-1720). */
const RGB_COMPONENTS = [0x52, 0x47, 0x42];
/** An Adobe APP14 marker whose transform is 0: the components' colours as they are. */
const ADOBE_RGB = [
  0xff, 0xee, 0x00, 0x0e, 0x41, 0x64, 0x6f, 0x62, 0x65, 0x00, 0x64, 0x00, 0x00, 0x00, 0x00, 0x00,
];
/** The largest sampling factor JPEG allows (ITU T.81 B.2.2); jpeg-js takes up to 15. */
const JPEG_MAX_SAMPLING = 4;
/**
 * The most segments a JPEG may have (review of T-072, B2: millions of tiny
 * segments cost time and, kept, memory): 64 DHT, DQT and DRI together,
 * 1,000 scans, 4,096 segments of any kind. Real files have a few dozen.
 */
export const JPEG_LIMITS = Object.freeze({ tables: 64, scans: 1000, segments: 4096 });

/**
 * Checks a segment's length against exactly what jpeg-js reads of it
 * (T-072: jpeg-js steps past SOF, SOS, DRI, DHT and DQT by what it
 * parsed, not by the length, so slack inside one could hide a second
 * frame header from a walk that trusts the length). Returns the frame of a
 * SOF; throws `ImageRefused` otherwise.
 */
function checkJpegSegment(
  b: Uint8Array,
  marker: number,
  at: number,
  length: number,
  frame: JpegLayout | undefined,
): JpegLayout | undefined {
  const data = at + 4;
  const end = at + 2 + length;
  if (JPEG_FRAMES.has(marker)) {
    // SOF: precision, height, width, Nc, then 3 bytes a component.
    const count = b[data + 5] ?? 0;
    if (length !== 8 + 3 * count || count < 1 || count > 4) throw new ImageRefused("jpeg_segment");
    if (b[data] !== 8) throw new ImageRefused("jpeg_precision");
    const components: JpegComponent[] = [];
    for (let k = 0; k < count; k++) {
      const c = data + 6 + 3 * k;
      const id = b[c] ?? 0;
      const h = (b[c + 1] ?? 0) >> 4;
      const v = (b[c + 1] ?? 0) & 0x0f;
      if (h < 1 || v < 1 || h > JPEG_MAX_SAMPLING || v > JPEG_MAX_SAMPLING) {
        throw new ImageRefused("jpeg_sampling");
      }
      if ((b[c + 2] ?? 0) > 3 || components.some((o) => o.id === id)) {
        throw new ImageRefused("jpeg_segment");
      }
      components.push({ id, h, v });
    }
    return {
      height: u16be(b, data + 1),
      width: u16be(b, data + 3),
      components,
      progressive: marker === 0xc2,
    };
  }
  switch (marker) {
    case 0xda: {
      // SOS: Ns, 2 bytes a component, then Ss, Se, Ah/Al.
      const count = b[data] ?? 0;
      if (length !== 6 + 2 * count || count < 1 || count > 4) {
        throw new ImageRefused("jpeg_segment");
      }
      const seen = new Set<number>();
      for (let k = 0; k < count; k++) {
        const id = b[data + 1 + 2 * k] ?? 0;
        if (seen.has(id) || frame?.components.some((c) => c.id === id) !== true) {
          throw new ImageRefused("jpeg_segment");
        }
        seen.add(id);
      }
      return frame;
    }
    case 0xdd:
      if (length !== 4) throw new ImageRefused("jpeg_segment");
      return frame;
    case 0xc4: {
      // DHT: tables of class/id, 16 counts and their values, filling it exactly.
      let i = data;
      while (i < end) {
        const spec = b[i] ?? 0;
        if (spec >> 4 > 1 || (spec & 0x0f) > 3 || i + 17 > end) {
          throw new ImageRefused("jpeg_segment");
        }
        let sum = 0;
        for (let k = 1; k <= 16; k++) sum += b[i + k] ?? 0;
        if (sum > 256) throw new ImageRefused("jpeg_segment");
        i += 17 + sum;
      }
      if (i !== end || length < 2 + 17) throw new ImageRefused("jpeg_segment");
      return frame;
    }
    case 0xdb: {
      // DQT: whole tables of 1 + 64 or 1 + 128 bytes, filling it exactly.
      let i = data;
      while (i < end) {
        const spec = b[i] ?? 0;
        if (spec >> 4 > 1 || (spec & 0x0f) > 3) throw new ImageRefused("jpeg_segment");
        i += 1 + 64 * ((spec >> 4) + 1);
      }
      if (i !== end || length < 2 + 65) throw new ImageRefused("jpeg_segment");
      return frame;
    }
    default:
      // APPn and COM: skipped by their length, as jpeg-js does.
      return frame;
  }
}

/**
 * Walks a JPEG's markers strictly, as its decoder reads them: SOI, then
 * only DHT, DQT, DRI, APPn, COM and exactly one SOF0, SOF1 or SOF2 before
 * the first SOS; `FF 00`, fill bytes, restart markers and every other
 * marker where a marker belongs are refused (review B2a), and every SOF,
 * SOS, DRI, DHT and DQT must be exactly as long as what jpeg-js reads of it
 * (T-072). With `whole`, the scans are walked too (their entropy-coded
 * data skipped by its `FF 00` stuffing and RST markers): a second frame
 * header, or anything but those segments, SOS and EOI, is refused, the
 * file must reach EOI, and the file is rebuilt from what was walked
 * (`canonical`, with `rebuild`: only the decoder needs the copy), so
 * jpeg-js reads exactly the segments checked here. Without `whole`, the
 * walk ends at the first SOS (the inline view's check).
 */
function walkJpeg(b: Uint8Array, whole: boolean, rebuild = false): JpegLayout {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new ImageRefused("header");
  let frame: JpegLayout | undefined;
  let scanned = false;
  // What is kept, as start and end offsets (never views, B2): SOI, tables, the frame, scans, EOI.
  const kept = new Uint32Array(2 * (2 + JPEG_LIMITS.tables + 1 + JPEG_LIMITS.scans + 1));
  let keptCount = 0;
  const keep = (start: number, end: number): void => {
    kept[2 * keptCount] = start;
    kept[2 * keptCount + 1] = end;
    keptCount++;
  };
  keep(0, 2);
  let adobe: Uint8Array | undefined;
  let jfif = false;
  let tables = 0;
  let scans = 0;
  let scanBlocks = 0;
  let segments = 0;
  let i = 2;
  for (;;) {
    if (i + 2 > b.length) throw new ImageRefused("jpeg_truncated");
    if (b[i] !== 0xff) throw new ImageRefused("jpeg_marker");
    const marker = b[i + 1] ?? 0;
    if (marker === 0xd9) {
      if (!scanned || frame === undefined) throw new ImageRefused("jpeg_truncated");
      const { components } = frame;
      const rgb =
        components.length === 3 &&
        !jfif &&
        (adobe === undefined
          ? components.every((c, k) => c.id === RGB_COMPONENTS[k])
          : adobe[15] === 0);
      if (!rebuild) return { ...frame, scanBlocks, rgb };
      if (rgb) {
        adobe = Uint8Array.from(ADOBE_RGB);
      } else if (components.length === 3 && adobe !== undefined) {
        adobe[15] = 1;
      }
      keep(i, i + 2);
      let total = adobe?.length ?? 0;
      for (let k = 0; k < keptCount; k++) total += (kept[2 * k + 1] ?? 0) - (kept[2 * k] ?? 0);
      const canonical = new Uint8Array(total);
      let at = 0;
      for (let k = 0; k < keptCount; k++) {
        const part = b.subarray(kept[2 * k] ?? 0, kept[2 * k + 1] ?? 0);
        canonical.set(part, at);
        at += part.length;
        // The Adobe marker right after SOI.
        if (k === 0 && adobe !== undefined) {
          canonical.set(adobe, at);
          at += adobe.length;
        }
      }
      return { ...frame, scanBlocks, rgb, canonical };
    }
    if (!JPEG_FRAMES.has(marker) && marker !== 0xda && !JPEG_SEGMENTS.has(marker)) {
      // FF 00, fill bytes, RST, TEM, DNL and every other marker.
      throw new ImageRefused("jpeg_marker");
    }
    if (++segments > JPEG_LIMITS.segments) throw new ImageRefused("jpeg_segments");
    if ((marker === 0xc4 || marker === 0xdb || marker === 0xdd) && ++tables > JPEG_LIMITS.tables) {
      throw new ImageRefused("jpeg_segments");
    }
    if (marker === 0xda && ++scans > JPEG_LIMITS.scans) throw new ImageRefused("jpeg_segments");
    if (i + 4 > b.length) throw new ImageRefused("jpeg_truncated");
    const length = u16be(b, i + 2);
    const end = i + 2 + length;
    if (length < 2 || end > b.length) throw new ImageRefused("jpeg_truncated");
    if (JPEG_FRAMES.has(marker) && (frame !== undefined || scanned)) {
      throw new ImageRefused("jpeg_second_frame");
    }
    if (marker === 0xda && frame === undefined) throw new ImageRefused("jpeg_marker");
    frame = checkJpegSegment(b, marker, i, length, frame);
    if (marker === 0xe0 && length >= 2 + 5 && ascii(b, i + 4, "JFIF\0")) jfif = true;
    if (marker === 0xee && length >= 2 + 12 && ascii(b, i + 4, "Adobe\0")) {
      // jpeg-js reads the first 12 bytes of an Adobe APP14 (the last one wins).
      adobe = new Uint8Array([0xff, 0xee, 0x00, 0x0e, ...b.subarray(i + 4, i + 16)]);
    }
    if (marker === 0xda) {
      scanned = true;
      if (!whole) return frame ?? { width: 0, height: 0, components: [] };
      if (frame !== undefined) scanBlocks += blocksOfScan(frame, b, i + 4);
      // The entropy-coded data: up to the next marker that isn't stuffing or RST.
      let j = end;
      for (;;) {
        j = b.indexOf(0xff, j);
        if (j < 0 || j + 1 >= b.length) throw new ImageRefused("jpeg_truncated");
        const next = b[j + 1] ?? 0;
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
          j += 2;
          continue;
        }
        break;
      }
      keep(i, j);
      i = j;
      continue;
    }
    if (marker < 0xe0) keep(i, end);
    i = end;
  }
}

/**
 * What visiting one block costs in a scan, against one coefficient
 * (S-172): measured with jpeg-js, a scan of one coefficient over a block
 * costs about as much as eight more coefficients.
 */
const SCAN_BLOCK_WEIGHT = 8;

/**
 * The work one scan takes (S-172): for each of its components, that
 * component's blocks padded to whole MCUs of the frame (an upper bound
 * for a scan of one component, exact for an interleaved one), each
 * weighted by the block's own cost and the band's coefficients.
 */
function blocksOfScan(frame: JpegLayout, b: Uint8Array, data: number): number {
  const hMax = Math.max(...frame.components.map((c) => c.h));
  const vMax = Math.max(...frame.components.map((c) => c.v));
  const mcusX = Math.ceil(frame.width / (8 * hMax));
  const mcusY = Math.ceil(frame.height / (8 * vMax));
  const count = b[data] ?? 0;
  const ss = b[data + 1 + 2 * count] ?? 0;
  const se = b[data + 2 + 2 * count] ?? 0;
  // A band as written, within 1 to 64 coefficients whatever the bytes say.
  const band = ss === 0 ? 1 : Math.min(64, Math.max(1, se - ss + 1));
  let blocks = 0;
  for (let k = 0; k < count; k++) {
    const id = b[data + 1 + 2 * k] ?? 0;
    const c = frame.components.find((o) => o.id === id);
    if (c !== undefined) blocks += mcusX * c.h * mcusY * c.v;
  }
  return blocks * (SCAN_BLOCK_WEIGHT + band);
}

function jpegDimensions(b: Uint8Array): { width: number; height: number } | undefined {
  try {
    const layout = walkJpeg(b, false);
    return { width: layout.width, height: layout.height };
  } catch {
    return undefined;
  }
}

function webpDimensions(b: Uint8Array): { width: number; height: number } | undefined {
  if (!ascii(b, 0, "RIFF") || !ascii(b, 8, "WEBP")) return undefined;
  if (ascii(b, 12, "VP8 ")) {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a || b.length < 30) return undefined;
    return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  }
  if (ascii(b, 12, "VP8L")) {
    if (b[20] !== 0x2f || b.length < 25) return undefined;
    const b1 = b[21] ?? 0;
    const b2 = b[22] ?? 0;
    const b3 = b[23] ?? 0;
    const b4 = b[24] ?? 0;
    return {
      width: 1 + (b1 | ((b2 & 0x3f) << 8)),
      height: 1 + ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10)),
    };
  }
  if (ascii(b, 12, "VP8X")) {
    if (b.length < 30) return undefined;
    return { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
  }
  return undefined;
}

/**
 * An image's width and height from its header, read as the format named
 * (never guessed); `undefined` when the bytes don't start as that format
 * does or the header isn't within them.
 */
export function imageDimensions(
  format: string,
  bytes: Uint8Array,
): { readonly width: number; readonly height: number } | undefined {
  switch (format) {
    case "image/jpeg":
      return jpegDimensions(bytes);
    case "image/png":
      if (!PNG_SIGNATURE.every((v, i) => bytes[i] === v) || !ascii(bytes, 12, "IHDR")) {
        return undefined;
      }
      return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
    case "image/gif":
      if (!ascii(bytes, 0, "GIF87a") && !ascii(bytes, 0, "GIF89a")) return undefined;
      if (bytes.length < 10) return undefined;
      return { width: u16le(bytes, 6), height: u16le(bytes, 8) };
    case "image/webp":
      return webpDimensions(bytes);
    default:
      return undefined;
  }
}

/** Whether dimensions are within the limits (and not zero). */
export function withinLimits(
  size: { readonly width: number; readonly height: number } | undefined,
  limits: ImageLimits,
): boolean {
  if (size === undefined) return false;
  const { width, height } = size;
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= limits.maxSide &&
    height <= limits.maxSide &&
    width * height <= limits.maxPixels
  );
}

/** Thrown for an image that is refused; its message is a fixed code, never content. */
export class ImageRefused extends Error {
  constructor(code: string) {
    super(code);
    this.name = "ImageRefused";
  }
}

/** Bytes a PNG's image data inflates to at most (each pass's rows plus filter bytes). */
function pngInflatedBytes(
  width: number,
  height: number,
  bitsPerPixel: number,
  interlaced: boolean,
) {
  const rowBytes = (w: number): number => Math.ceil((w * bitsPerPixel) / 8) + 1;
  if (!interlaced) return rowBytes(width) * height;
  // Adam7: the seven passes' starting points and steps.
  const passes = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
  ] as const;
  let total = 0;
  for (const [x0, y0, dx, dy] of passes) {
    const w = width > x0 ? Math.ceil((width - x0) / dx) : 0;
    const h = height > y0 ? Math.ceil((height - y0) / dy) : 0;
    if (w > 0 && h > 0) total += rowBytes(w) * h;
  }
  return total;
}

const PNG_CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** The bit depths each colour type allows (PNG 3rd edition, table 11.1). */
const PNG_DEPTHS: Readonly<Record<number, readonly number[]>> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

/** A PNG's one header and its image data, as the strict walk found them. */
interface PngLayout {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly colorType: number;
  readonly interlaced: boolean;
  /** Each IDAT chunk's data as start and end offsets (never views, B2). */
  readonly idat: Uint32Array;
  readonly idatBytes: number;
}

/**
 * The most chunks a PNG may have (review of T-072, B2): 65,536, room for
 * libpng's 8 KiB IDAT chunks in a 100 MiB file, far below the millions of
 * empty chunks a hostile file can hold.
 */
export const PNG_MAX_CHUNKS = 65_536;

/** Whether four bytes are a PNG chunk type (letters only), compared as bytes. */
function pngType(b: Uint8Array, i: number): boolean {
  for (let k = 0; k < 4; k++) {
    const c = (b[i + k] ?? 0) | 0x20;
    if (c < 0x61 || c > 0x7a) return false;
  }
  return true;
}

/**
 * Walks a PNG's chunks strictly (review B1: pngjs decodes by the last
 * IHDR, so a second one could smuggle a larger image past the limits):
 * the signature, then exactly one IHDR of length 13 first; at most one
 * PLTE, before the image data, present for colour type 3 and absent for
 * grey types; the IDAT chunks consecutive and none empty; IEND last with
 * nothing after it; every length within the file; at most `PNG_MAX_CHUNKS`
 * chunks. Anything else is refused.
 */
function walkPng(bytes: Uint8Array): PngLayout {
  if (!PNG_SIGNATURE.every((v, i) => bytes[i] === v)) throw new ImageRefused("png_header");
  if (u32be(bytes, 8) !== 13 || !ascii(bytes, 12, "IHDR")) throw new ImageRefused("png_header");
  const width = u32be(bytes, 16);
  const height = u32be(bytes, 20);
  const depth = bytes[24] ?? 0;
  const colorType = bytes[25] ?? 0;
  const compression = bytes[26] ?? 0;
  const filter = bytes[27] ?? 0;
  const interlace = bytes[28] ?? 0;
  if (
    PNG_DEPTHS[colorType]?.includes(depth) !== true ||
    compression !== 0 ||
    filter !== 0 ||
    interlace > 1
  ) {
    throw new ImageRefused("png_header");
  }
  let idat = new Uint32Array(64);
  let idatCount = 0;
  let idatBytes = 0;
  let palettes = 0;
  let chunks = 1;
  let idatState: "before" | "in" | "after" = "before";
  let i = 8 + 25;
  for (;;) {
    if (++chunks > PNG_MAX_CHUNKS) throw new ImageRefused("png_chunks");
    if (i + 12 > bytes.length) throw new ImageRefused("png_truncated");
    const length = u32be(bytes, i);
    const end = i + 12 + length;
    if (length > 0x7fffffff || end > bytes.length) throw new ImageRefused("png_truncated");
    if (!pngType(bytes, i + 4)) throw new ImageRefused("png_chunk");
    if (ascii(bytes, i + 4, "IHDR")) throw new ImageRefused("png_second_header");
    if (ascii(bytes, i + 4, "IDAT")) {
      if (idatState === "after" || length === 0) throw new ImageRefused("png_chunk");
      idatState = "in";
      if (2 * idatCount + 2 > idat.length) {
        const grown = new Uint32Array(idat.length * 2);
        grown.set(idat);
        idat = grown;
      }
      idat[2 * idatCount] = i + 8;
      idat[2 * idatCount + 1] = i + 8 + length;
      idatCount++;
      idatBytes += length;
    } else {
      if (idatState === "in") idatState = "after";
      if (ascii(bytes, i + 4, "PLTE")) {
        palettes++;
        if (palettes > 1 || idatState !== "before" || colorType === 0 || colorType === 4) {
          throw new ImageRefused("png_palette");
        }
      }
      if (ascii(bytes, i + 4, "IEND")) {
        if (end !== bytes.length) throw new ImageRefused("png_after_end");
        break;
      }
    }
    i = end;
  }
  if (idatCount === 0) throw new ImageRefused("png_truncated");
  if (colorType === 3 && palettes !== 1) throw new ImageRefused("png_palette");
  return {
    width,
    height,
    depth,
    colorType,
    interlaced: interlace === 1,
    idat: idat.subarray(0, 2 * idatCount),
    idatBytes,
  };
}

/**
 * Inflates a PNG's image data with a ceiling of exactly what its header
 * allows, so a few kilobytes that inflate to gigabytes are refused there.
 */
function checkPngData(bytes: Uint8Array, layout: PngLayout): void {
  const channels = PNG_CHANNELS[layout.colorType] ?? 4;
  const ceiling = pngInflatedBytes(
    layout.width,
    layout.height,
    layout.depth * channels,
    layout.interlaced,
  );
  const data = new Uint8Array(layout.idatBytes);
  for (let k = 0, at = 0; k < layout.idat.length; k += 2) {
    const part = bytes.subarray(layout.idat[k] ?? 0, layout.idat[k + 1] ?? 0);
    data.set(part, at);
    at += part.length;
  }
  try {
    inflateSync(data, { maxOutputLength: ceiling });
  } catch {
    // Over the ceiling (a bomb) or not valid zlib data.
    throw new ImageRefused("png_data");
  }
}

/** A WebP's ALPH chunk, as the walk found it. */
interface WebpAlpha {
  /** 0: raw alpha values; 1: compressed as a headerless VP8L image stream. */
  readonly compression: number;
  /** Where the compressed stream starts (after the 1-byte header) and ends. */
  readonly start: number;
  readonly end: number;
}

/** The chunks of a WebP file, walked strictly. */
interface WebpLayout {
  readonly width: number;
  readonly height: number;
  readonly lossless: boolean;
  /** The bytes the RIFF size names. */
  readonly body: Uint8Array;
  /** The VP8 or VP8L frame's data, within `body`. */
  readonly frameStart: number;
  readonly frameEnd: number;
  readonly alpha?: WebpAlpha;
}

/** The most chunks a WebP may have (B2; real files have a handful). */
export const WEBP_MAX_CHUNKS = 64;

/** Width and height from a VP8 or VP8L chunk's own data. */
function webpFrameSize(
  type: string,
  b: Uint8Array,
  at: number,
  length: number,
): { width: number; height: number } {
  if (type === "VP8 ") {
    if (length < 10 || b[at + 3] !== 0x9d || b[at + 4] !== 0x01 || b[at + 5] !== 0x2a) {
      throw new ImageRefused("webp_frame");
    }
    return { width: u16le(b, at + 6) & 0x3fff, height: u16le(b, at + 8) & 0x3fff };
  }
  // VP8L: the signature, then 14 + 14 bits of size, the alpha hint and a version of 0.
  if (length < 5 || b[at] !== 0x2f || (b[at + 4] ?? 0) >> 5 !== 0) {
    throw new ImageRefused("webp_frame");
  }
  const b1 = b[at + 1] ?? 0;
  const b2 = b[at + 2] ?? 0;
  const b3 = b[at + 3] ?? 0;
  const b4 = b[at + 4] ?? 0;
  return {
    width: 1 + (b1 | ((b2 & 0x3f) << 8)),
    height: 1 + ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10)),
  };
}

/**
 * Walks a WebP's RIFF container strictly: the RIFF size within the file
 * (only those bytes are decoded); a simple file (one VP8 or VP8L chunk) or
 * an extended one (VP8X first, then at most one ICCP and, for a VP8 frame
 * only, at most one ALPH, then exactly one VP8 or VP8L chunk, then
 * metadata); no animation (the VP8X flag, ANIM or ANMF chunks); every chunk
 * within the RIFF size; the frame's own size equal to the VP8X canvas. The
 * size used for the limits is the frame's. An ALPH chunk's header must be
 * one libwebp accepts (T-072: its compression is planned for).
 */
function walkWebp(bytes: Uint8Array): WebpLayout {
  if (!ascii(bytes, 0, "RIFF") || !ascii(bytes, 8, "WEBP")) throw new ImageRefused("header");
  const riffSize =
    (bytes[4] ?? 0) +
    (bytes[5] ?? 0) * 256 +
    (bytes[6] ?? 0) * 65_536 +
    (bytes[7] ?? 0) * 16_777_216;
  if (riffSize < 12 || riffSize + 8 > bytes.length) throw new ImageRefused("webp_riff");
  const body = bytes.subarray(0, riffSize + 8);
  let canvas: { width: number; height: number } | undefined;
  let frame:
    { width: number; height: number; lossless: boolean; start: number; end: number } | undefined;
  let alpha: WebpAlpha | undefined;
  let iccp = false;
  let i = 12;
  let first = true;
  let chunks = 0;
  while (i < body.length) {
    if (++chunks > WEBP_MAX_CHUNKS) throw new ImageRefused("webp_chunks");
    if (i + 8 > body.length) throw new ImageRefused("webp_chunk");
    const is = (fourcc: string): boolean => ascii(body, i, fourcc);
    const length =
      (body[i + 4] ?? 0) +
      (body[i + 5] ?? 0) * 256 +
      (body[i + 6] ?? 0) * 65_536 +
      (body[i + 7] ?? 0) * 16_777_216;
    const end = i + 8 + length + (length % 2);
    if (end > body.length && i + 8 + length !== body.length) throw new ImageRefused("webp_chunk");
    if (is("VP8X")) {
      if (!first || length !== 10) throw new ImageRefused("webp_chunk");
      if (((body[i + 8] ?? 0) & 0x02) !== 0) throw new ImageRefused("webp_animated");
      canvas = { width: 1 + u24le(body, i + 12), height: 1 + u24le(body, i + 15) };
    } else if (is("ANIM") || is("ANMF")) {
      throw new ImageRefused("webp_animated");
    } else if (is("VP8 ") || is("VP8L")) {
      const lossless = is("VP8L");
      if (frame !== undefined) throw new ImageRefused("webp_second_frame");
      if (!first && canvas === undefined) throw new ImageRefused("webp_chunk");
      // libwebp ignores ALPH for a lossless frame (its alpha is its own): refused.
      if (lossless && alpha !== undefined) throw new ImageRefused("webp_chunk");
      frame = {
        ...webpFrameSize(lossless ? "VP8L" : "VP8 ", body, i + 8, length),
        lossless,
        start: i + 8,
        end: i + 8 + length,
      };
    } else if (is("ALPH")) {
      if (canvas === undefined || frame !== undefined || alpha !== undefined || length < 1) {
        throw new ImageRefused("webp_chunk");
      }
      // Reserved (2 bits, zero), pre-processing (at most 1), filtering, compression (0 or 1).
      const header = body[i + 8] ?? 0;
      if (header >> 6 !== 0 || ((header >> 4) & 3) > 1 || (header & 3) > 1) {
        throw new ImageRefused("webp_alpha");
      }
      alpha = { compression: header & 3, start: i + 9, end: i + 8 + length };
    } else if (is("ICCP")) {
      if (canvas === undefined || frame !== undefined || iccp) throw new ImageRefused("webp_chunk");
      iccp = true;
    } else if (first) {
      throw new ImageRefused("webp_chunk");
    }
    first = false;
    i = end;
  }
  if (frame === undefined) throw new ImageRefused("webp_frame");
  if (canvas !== undefined && (canvas.width !== frame.width || canvas.height !== frame.height)) {
    throw new ImageRefused("webp_canvas");
  }
  return {
    width: frame.width,
    height: frame.height,
    lossless: frame.lossless,
    body,
    frameStart: frame.start,
    frameEnd: frame.end,
    ...(alpha === undefined ? {} : { alpha }),
  };
}

/**
 * libwebp's largest table for one prefix-code group, by colour-cache bits
 * (`kTableSize` in `src/dec/vp8l_dec.c`, libwebp main, read 2026-11-25:
 * 630 × 3 + 410 entries for red, blue, alpha and distance, plus green's,
 * which grows with the cache), in 4-byte `HuffmanCode` entries.
 */
const VP8L_TABLE_ENTRIES = [654, 656, 658, 662, 670, 686, 718, 782, 912, 1168, 1680, 2704].map(
  (green) => 630 * 3 + 410 + green,
);
/** A group's `HTreeGroup` (five table pointers, flags, a 64-entry packed table), rounded up. */
const VP8L_GROUP_STRUCT_BYTES = 640;

/** What one VP8L prefix-code group can cost libwebp, at most, for these cache bits. */
export function vp8lGroupBytes(cacheBits: number): number {
  return (
    (VP8L_TABLE_ENTRIES[cacheBits] ?? VP8L_TABLE_ENTRIES[11] ?? 0) * 4 + VP8L_GROUP_STRUCT_BYTES
  );
}

/** Reads a VP8L bitstream, least significant bit first; past its end is a refusal. */
class Vp8lBits {
  private pos = 0;
  private readonly b: Uint8Array;
  private readonly start: number;
  private readonly end: number;
  // No parameter properties: this file runs under Node's type stripping.
  constructor(b: Uint8Array, start: number, end: number) {
    this.b = b;
    this.start = start;
    this.end = end;
  }
  read(n: number): number {
    let value = 0;
    let got = 0;
    while (got < n) {
      const at = this.start + (this.pos >>> 3);
      if (at >= this.end) throw new ImageRefused("webp_lossless");
      const bit = this.pos & 7;
      const take = Math.min(8 - bit, n - got);
      value |= (((this.b[at] ?? 0) >>> bit) & ((1 << take) - 1)) << got;
      got += take;
      this.pos += take;
    }
    return value >>> 0;
  }
}

/** A canonical prefix code for reading (one symbol: no bits). */
interface Vp8lCode {
  readonly single: number;
  readonly count: Int32Array;
  readonly symbols: Int32Array;
}

/** The code for these lengths: complete, or a single symbol, as libwebp accepts. */
function vp8lCode(lengths: Uint8Array): Vp8lCode {
  const count = new Int32Array(16);
  let used = 0;
  let last = -1;
  for (let s = 0; s < lengths.length; s++) {
    const len = lengths[s] ?? 0;
    if (len > 0) {
      count[len] = (count[len] ?? 0) + 1;
      used++;
      last = s;
    }
  }
  if (used === 0) throw new ImageRefused("webp_lossless");
  if (used === 1) return { single: last, count, symbols: new Int32Array(0) };
  let left = 1;
  for (let len = 1; len < 16; len++) {
    left = 2 * left - (count[len] ?? 0);
    if (left < 0) throw new ImageRefused("webp_lossless");
  }
  if (left !== 0) throw new ImageRefused("webp_lossless");
  const offsets = new Int32Array(16);
  for (let len = 1; len < 15; len++) offsets[len + 1] = (offsets[len] ?? 0) + (count[len] ?? 0);
  // Symbols by length, then by value: the canonical order.
  const symbols = new Int32Array(used);
  for (let s = 0; s < lengths.length; s++) {
    const len = lengths[s] ?? 0;
    if (len === 0) continue;
    const at = offsets[len] ?? 0;
    symbols[at] = s;
    offsets[len] = at + 1;
  }
  return { single: -1, count, symbols };
}

function vp8lSymbol(br: Vp8lBits, code: Vp8lCode): number {
  if (code.single >= 0) return code.single;
  let value = 0;
  let first = 0;
  let index = 0;
  for (let len = 1; len < 16; len++) {
    value |= br.read(1);
    const n = code.count[len] ?? 0;
    if (value - first < n) return code.symbols[index + value - first] ?? 0;
    index += n;
    first = (first + n) << 1;
    value <<= 1;
  }
  throw new ImageRefused("webp_lossless");
}

const CODE_LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

/** One prefix code over an alphabet (RFC 9649 §3.7.2.1). */
function vp8lReadCode(br: Vp8lBits, alphabet: number): Vp8lCode {
  const lengths = new Uint8Array(alphabet);
  if (br.read(1) === 1) {
    // A simple code: one or two symbols.
    const two = br.read(1) === 1;
    const first = br.read(br.read(1) === 1 ? 8 : 1);
    if (first < alphabet) lengths[first] = 1;
    if (two) {
      const second = br.read(8);
      if (second < alphabet) lengths[second] = 1;
    }
    return vp8lCode(lengths);
  }
  const lengthLengths = new Uint8Array(19);
  const n = 4 + br.read(4);
  for (let k = 0; k < n; k++) lengthLengths[CODE_LENGTH_ORDER[k] ?? 0] = br.read(3);
  const lengthCode = vp8lCode(lengthLengths);
  let max = alphabet;
  if (br.read(1) === 1) {
    max = 2 + br.read(2 + 2 * br.read(3));
    if (max > alphabet) throw new ImageRefused("webp_lossless");
  }
  let symbol = 0;
  let previous = 8;
  while (symbol < alphabet) {
    if (max-- === 0) break;
    const len = vp8lSymbol(br, lengthCode);
    if (len < 16) {
      lengths[symbol++] = len;
      if (len !== 0) previous = len;
      continue;
    }
    const slot = len - 16;
    const repeat = br.read([2, 3, 7][slot] ?? 0) + ([3, 3, 11][slot] ?? 0);
    if (symbol + repeat > alphabet) throw new ImageRefused("webp_lossless");
    lengths.fill(len === 16 ? previous : 0, symbol, symbol + repeat);
    symbol += repeat;
  }
  return vp8lCode(lengths);
}

/** An LZ77 length or distance from its prefix symbol (RFC 9649 §3.6.2.2). */
function vp8lPrefixValue(br: Vp8lBits, symbol: number): number {
  if (symbol < 4) return symbol + 1;
  const extra = (symbol - 2) >> 1;
  return ((2 + (symbol & 1)) << extra) + br.read(extra) + 1;
}

/**
 * The distance map for distance codes 1 to 120 (RFC 9649 figure 20), as
 * (x, y) offset pairs: the distance is x + y × width, at least 1.
 */
// prettier-ignore
const VP8L_DISTANCE_MAP = [
  0, 1, 1, 0, 1, 1, -1, 1, 0, 2, 2, 0, 1, 2,
  -1, 2, 2, 1, -2, 1, 2, 2, -2, 2, 0, 3, 3, 0,
  1, 3, -1, 3, 3, 1, -3, 1, 2, 3, -2, 3, 3, 2,
  -3, 2, 0, 4, 4, 0, 1, 4, -1, 4, 4, 1, -4, 1,
  3, 3, -3, 3, 2, 4, -2, 4, 4, 2, -4, 2, 0, 5,
  3, 4, -3, 4, 4, 3, -4, 3, 5, 0, 1, 5, -1, 5,
  5, 1, -5, 1, 2, 5, -2, 5, 5, 2, -5, 2, 4, 4,
  -4, 4, 3, 5, -3, 5, 5, 3, -5, 3, 0, 6, 6, 0,
  1, 6, -1, 6, 6, 1, -6, 1, 2, 6, -2, 6, 6, 2,
  -6, 2, 4, 5, -4, 5, 5, 4, -5, 4, 3, 6, -3, 6,
  6, 3, -6, 3, 0, 7, 7, 0, 1, 7, -1, 7, 5, 5,
  -5, 5, 7, 1, -7, 1, 4, 6, -4, 6, 6, 4, -6, 4,
  2, 7, -2, 7, 7, 2, -7, 2, 3, 7, -3, 7, 7, 3,
  -7, 3, 5, 6, -5, 6, 6, 5, -6, 5, 8, 0, 4, 7,
  -4, 7, 7, 4, -7, 4, 8, 1, 8, 2, 6, 6, -6, 6,
  8, 3, 5, 7, -5, 7, 7, 5, -7, 5, 8, 4, 6, 7,
  -6, 7, 7, 6, -7, 6, 8, 5, 7, 7, -7, 7, 8, 6,
  8, 7,
];

/** A sub-image of `width` × `height` pixels: one group of codes, its own colour cache. */
function vp8lSubImage(br: Vp8lBits, width: number, height: number): Uint32Array {
  const cacheBits = vp8lCacheBits(br);
  const cacheSize = cacheBits > 0 ? 1 << cacheBits : 0;
  const [green, red, blue, alphaCode, distance] = [256 + 24 + cacheSize, 256, 256, 256, 40].map(
    (size) => vp8lReadCode(br, size),
  ) as [Vp8lCode, Vp8lCode, Vp8lCode, Vp8lCode, Vp8lCode];
  const total = width * height;
  const pixels = new Uint32Array(total);
  const cache = cacheSize > 0 ? new Uint32Array(cacheSize) : undefined;
  const shift = 32 - cacheBits;
  const insert = (px: number): void => {
    if (cache !== undefined) cache[Math.imul(px, 0x1e35a7bd) >>> shift] = px;
  };
  let pos = 0;
  while (pos < total) {
    const g = vp8lSymbol(br, green);
    if (g < 256) {
      const r = vp8lSymbol(br, red);
      const b = vp8lSymbol(br, blue);
      const a = vp8lSymbol(br, alphaCode);
      const px = ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;
      pixels[pos++] = px;
      insert(px);
    } else if (g < 256 + 24) {
      const length = vp8lPrefixValue(br, g - 256);
      const code = vp8lPrefixValue(br, vp8lSymbol(br, distance));
      let dist: number;
      if (code > 120) {
        dist = code - 120;
      } else {
        const dx = VP8L_DISTANCE_MAP[2 * (code - 1)] ?? 0;
        const dy = VP8L_DISTANCE_MAP[2 * (code - 1) + 1] ?? 0;
        dist = Math.max(1, dx + dy * width);
      }
      if (dist > pos || length > total - pos) throw new ImageRefused("webp_lossless");
      for (let k = 0; k < length; k++) {
        const px = pixels[pos - dist] ?? 0;
        pixels[pos++] = px;
        insert(px);
      }
    } else {
      if (cache === undefined) throw new ImageRefused("webp_lossless");
      const px = cache[g - 280] ?? 0;
      pixels[pos++] = px;
      insert(px);
    }
  }
  return pixels;
}

function vp8lCacheBits(br: Vp8lBits): number {
  if (br.read(1) === 0) return 0;
  const bits = br.read(4);
  if (bits < 1 || bits > 11) throw new ImageRefused("webp_lossless");
  return bits;
}

/** What a VP8L image stream's prefix codes will cost libwebp (T-072). */
interface Vp8lCost {
  /** Prefix-code groups of the main image: the largest in its entropy image, plus one. */
  readonly groups: number;
  /** The main image's colour-cache bits (0 for none). */
  readonly cacheBits: number;
  /** Pixels of the transforms' and entropy image's sub-images, all together. */
  readonly subPixels: number;
  /** Sub-images read (each has one group of its own). */
  readonly subImages: number;
  /**
   * Reads every group's five prefix codes and checks each is valid
   * (CVE-2023-4863): call once the plan is within the budget.
   */
  readonly checkGroups: () => void;
}

/**
 * Reads a VP8L image stream (RFC 9649) as far as libwebp allocates its
 * prefix-code tables (T-072, review finding 2): every transform (each
 * sub-image decoded, so the stream is followed exactly), the colour-cache
 * bits, and the entropy image, whose largest group index says how many
 * groups libwebp makes. Nothing of the main image's own pixels is read.
 * `start` is the stream after VP8L's 5-byte header, or an ALPH chunk's
 * compressed data (which has none). Throws `ImageRefused` for a stream
 * that isn't valid as far as it is read.
 */
function vp8lCost(
  b: Uint8Array,
  start: number,
  end: number,
  width: number,
  height: number,
): Vp8lCost {
  const br = new Vp8lBits(b, start, end);
  let xsize = width;
  let subPixels = 0;
  let subImages = 0;
  let seen = 0;
  const sub = (w: number, h: number): Uint32Array => {
    subPixels += w * h;
    subImages++;
    return vp8lSubImage(br, w, h);
  };
  const scaled = (size: number, bits: number): number => (size + (1 << bits) - 1) >> bits;
  while (br.read(1) === 1) {
    const type = br.read(2);
    if ((seen & (1 << type)) !== 0) throw new ImageRefused("webp_lossless");
    seen |= 1 << type;
    if (type === 0 || type === 1) {
      const bits = br.read(3) + 2;
      sub(scaled(xsize, bits), scaled(height, bits));
    } else if (type === 3) {
      const colours = br.read(8) + 1;
      sub(colours, 1);
      xsize = scaled(xsize, colours > 16 ? 0 : colours > 4 ? 1 : colours > 2 ? 2 : 3);
    }
  }
  const cacheBits = vp8lCacheBits(br);
  let groups = 1;
  if (br.read(1) === 1) {
    const bits = br.read(3) + 2;
    const entropy = sub(scaled(xsize, bits), scaled(height, bits));
    let largest = 0;
    for (const px of entropy) largest = Math.max(largest, (px >> 8) & 0xffff);
    groups = largest + 1;
  }
  const checkGroups = (): void => {
    const green = 256 + 24 + (cacheBits > 0 ? 1 << cacheBits : 0);
    for (let g = 0; g < groups; g++) {
      for (const size of [green, 256, 256, 256, 40]) vp8lReadCode(br, size);
    }
  };
  return { groups, cacheBits, subPixels, subImages, checkGroups };
}

/** What libwebp's prefix-code tables and sub-images cost for one VP8L stream, at most. */
function vp8lTableBytes(cost: Vp8lCost): number {
  return (
    cost.groups * vp8lGroupBytes(cost.cacheBits) +
    cost.subImages * vp8lGroupBytes(11) +
    cost.subPixels * 4
  );
}

/**
 * The most memory one decode may take, input and every copy included
 * (review B2: `resourceLimits` bounds only the JavaScript heap, and pixel
 * buffers live outside it): 320 MiB. Each format's cost per pixel below
 * was measured (thumbnails.test.ts, peak RSS) and rounded up. The plan is
 * the first guard; the decoder process's hard cap (`DECODE_MEMORY_CAP_BYTES`)
 * is the one that holds whatever a plan misses (T-072).
 */
export const DECODE_BUDGET_BYTES = 320 * 1024 * 1024;

/**
 * The hard cap on a decoder process's resident memory growth (T-072): its
 * resident size never grows past its size after start-up by more than
 * this (thumbnails.ts). Above the budget, so a planned decode is never
 * killed; far below what would trouble a small server.
 */
export const DECODE_MEMORY_CAP_BYTES = 384 * 1024 * 1024;

/**
 * How far below the cap the decoder process is killed: what a decode can
 * add between two samples (measured for the review's repros on a loaded
 * two-core machine: 1 to 11 MiB past the trigger at 10 ms), with room to
 * spare, so the peak stays within the cap. The trigger (352 MiB) is still
 * above the budget, so a planned decode is never killed.
 */
export const KILL_HEADROOM_BYTES = 32 * 1024 * 1024;

/** What decoding and scaling an image costs at most, in bytes (see `DECODE_BUDGET_BYTES`). */
export interface DecodePlan {
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  /**
   * When a JPEG too large to decode whole is decoded at a scale: 8 (1/8 of
   * each side, from its DC terms, T-074a), or 4 or 2 (a baseline file's
   * lowest terms, T-074b1); the image decoded is then
   * `ceil(width / scale)` × `ceil(height / scale)`.
   */
  readonly scale?: number;
}

/** The headroom on every plan (measured peaks vary by some 10% between runs). */
const PLAN_MARGIN = 1.1;

/**
 * What one of jpeg-js's coefficient blocks costs: an `Int32Array(64)` of
 * its own, so 256 bytes of data and some 450 of V8's bookkeeping (measured:
 * 670–770 bytes a block, rows included).
 */
export const JPEG_BLOCK_BYTES = 720;

/** Scaling after decoding: flattening in place, then halving (⅓ more at most). */
const SCALE_BYTES_PER_PIXEL = 4 * (4 / 3);

/**
 * What jpeg-js allocates for a frame, beyond its RGBA output (T-072):
 * coefficient blocks for whole MCUs (`prepareComponents`: rounded up to
 * the largest sampling factors, so a thin image with large factors costs
 * far more than its pixels), each component's sample lines, and the
 * interleaved samples (`getData`).
 */
function jpegFrameBytes(layout: JpegLayout): number {
  const { width, height, components } = layout;
  const maxH = Math.max(...components.map((c) => c.h));
  const maxV = Math.max(...components.map((c) => c.v));
  const mcusX = Math.ceil(width / 8 / maxH);
  const mcusY = Math.ceil(height / 8 / maxV);
  let bytes = width * height * components.length;
  for (const c of components) {
    bytes += mcusX * c.h * mcusY * c.v * JPEG_BLOCK_BYTES;
    const lineBlocks = Math.ceil((Math.ceil(width / 8) * c.h) / maxH);
    const columnBlocks = Math.ceil((Math.ceil(height / 8) * c.v) / maxV);
    bytes += lineBlocks * 8 * columnBlocks * 8;
  }
  return bytes;
}

/**
 * Large JPEGs at an eighth of their size (T-074a, D-097). jpeg-js keeps
 * every coefficient of every block, so the budget admits only about 6
 * megapixels. A block's DC coefficient alone is its average (ITU T.81
 * A.3.3: the inverse DCT of a block with only its DC term is DC/8 at every
 * sample), so decoding only the DC terms gives the image at 1/8 of each
 * side, as libjpeg's smallest DCT scaling (which for 4:2:0 also uses a
 * chroma block's lowest AC terms), at 4 bytes a block: a 50-megapixel
 * photograph needs some 10 MB instead of several GB. Baseline and extended
 * (SOF0, SOF1) scans are read in full, every AC coefficient decoded and
 * dropped; progressive (SOF2) DC scans are read and, at 1/8, AC scans
 * skipped unread (a DC scan always comes before a component's AC scans,
 * T.81 G.1.1.1.1); at 1/4 and 1/2 the AC scans are read too, each block's
 * lowest terms kept and a history of which terms are nonzero (T-074b2). The reading is strict: a broken table, a code that isn't in
 * its table, a coefficient past the block's end, a marker inside an
 * interval or data that runs out is refused, never guessed. Colours follow
 * jpeg-js's own conversion, so a thumbnail looks the same either way.
 */
export const JPEG_DC_SCALE = 8;

/** A Huffman table for reading (ITU T.81 F.2.2.3 and C: `maxcode`, `valptr`, `mincode`). */
interface DcHuffman {
  readonly maxcode: Int32Array;
  readonly valptr: Int32Array;
  readonly mincode: Int32Array;
  readonly values: Uint8Array;
}

/** A frame component as the DC decoder needs it. */
interface DcComponent {
  readonly id: number;
  readonly h: number;
  readonly v: number;
  readonly tq: number;
  /** Blocks a line and a column, rounded up to whole MCUs (what interleaved scans cover). */
  readonly paddedW: number;
  readonly paddedH: number;
  /** Blocks a line and a column of the component's own samples (what a scan of it alone covers). */
  readonly blocksW: number;
  readonly blocksH: number;
  /** DC coefficients, `paddedW` × `paddedH`, before dequantization. */
  readonly dc: Int32Array;
  /** The DC quantizer, taken at the first scan that holds the component. */
  q0: number;
  /** The whole quantizer table (zig-zag order), taken with `q0`; only for a scaled decode (T-074b1). */
  qt: Int32Array | undefined;
  /**
   * A scaled progressive decode's AC terms (T-074b2): the lowest `n` × `n`
   * terms of each block, `n * n` an entry, in natural order (the DC slot
   * unused: the DC terms are in `dc`), before dequantization; each term
   * with the point transform of the scans so far applied. Empty otherwise.
   */
  readonly coef: Int32Array;
  /**
   * A scaled progressive decode's nonzero history (T-074b2): two words a
   * block, bit `k` of 0 to 63 set once the AC term of zig-zag index `k` has
   * been made nonzero, whether it is kept or not: a refinement scan must
   * know which terms it passes (T.81 G.1.2.3). Empty otherwise.
   */
  readonly seen: Uint32Array;
  /**
   * The point transform of the last AC scan to cover each zig-zag index,
   * or -1 before its first (T.81 G.1.1.1.1: a refinement's Ah is that Al),
   * so every term is coded at most once at each bit and the scans a file
   * may hold are bounded (T-074b2).
   */
  readonly acAl: Int8Array;
  /** How many blocks have each AC term (by zig-zag index) nonzero so far; a refinement with none in its band has nothing to read (T-074b2). */
  readonly acCount: Int32Array;
  /**
   * A scaled decode's samples (T-074b1): `n` × `n` a block, `paddedW × n`
   * a line, level-shifted and clamped; empty at 1/8.
   */
  readonly samples: Uint8Array;
  pred: number;
  /**
   * The DC point transform of the component's last DC scan, or -1 before
   * its first (T.81 G.1.1.1.2: a refinement's Ah is the last Al). A
   * sequential scan sets 0x10, so nothing may follow it.
   */
  dcAl: number;
}

/** A refusal while reading the entropy-coded data (a fixed code). */
function dcRefuse(code: string): never {
  throw new ImageRefused(code);
}

/** Builds a Huffman table from its 16 counts and values; refuses one whose codes don't fit. */
function dcHuffman(counts: Uint8Array, values: Uint8Array): DcHuffman {
  const maxcode = new Int32Array(18).fill(-1);
  const valptr = new Int32Array(17);
  const mincode = new Int32Array(17);
  let code = 0;
  let k = 0;
  for (let l = 1; l <= 16; l++) {
    const n = counts[l - 1] ?? 0;
    valptr[l] = k;
    mincode[l] = code;
    code += n;
    k += n;
    if (n > 0) maxcode[l] = code - 1;
    // libjpeg's check (jdhuff.c): the all-ones code is never used, and
    // more codes than a length holds is a broken table.
    if (code >= 1 << l && n > 0) dcRefuse("jpeg_huffman");
    code <<= 1;
  }
  maxcode[17] = 0x7fffffff;
  return { maxcode, valptr, mincode, values };
}

/**
 * Decodes the DC terms of a JPEG that `walkJpeg` rebuilt (`canonical`:
 * only SOI, DQT, DHT, DRI, the frame, scans with their data, a normalised
 * Adobe APP14 and EOI) to RGBA at 1/8 of each side, rounded up. Throws
 * `ImageRefused` for anything it won't read.
 */
export function decodeJpegDc(
  b: Uint8Array,
  scale: number = JPEG_DC_SCALE,
  workLimit: number = JPEG_AC_WORK_LIMIT,
): { width: number; height: number; data: Uint8Array } {
  if (!JPEG_SCALES.includes(scale)) dcRefuse("jpeg_scale");
  // What the progressive AC scans have cost so far (T-074b2).
  const work = { used: 0, limit: workLimit };
  // Samples a block of each side: 1 at 1/8, 2 at 1/4, 4 at 1/2 (T-074b1).
  const n = 8 / scale;
  const quant: (number | undefined)[] = [];
  const tables: (Int32Array | undefined)[] = [];
  const dcTables: (DcHuffman | undefined)[] = [];
  const acTables: (DcHuffman | undefined)[] = [];
  let restart = 0;
  let adobe: number | undefined;
  let progressive = false;
  let width = 0;
  let height = 0;
  let maxH = 1;
  let maxV = 1;
  let mcusX = 0;
  let mcusY = 0;
  let components: DcComponent[] | undefined;
  let i = 2;
  for (;;) {
    if (i + 2 > b.length || b[i] !== 0xff) dcRefuse("jpeg_marker");
    const marker = b[i + 1] ?? 0;
    if (marker === 0xd9) break;
    if (i + 4 > b.length) dcRefuse("jpeg_truncated");
    const length = u16be(b, i + 2);
    const data = i + 4;
    const end = i + 2 + length;
    if (length < 2 || end > b.length) dcRefuse("jpeg_truncated");
    if (marker === 0xdb) {
      for (let j = data; j < end;) {
        const spec = b[j] ?? 0;
        // The DC quantizer (zig-zag index 0, the same in natural order); a
        // scaled decode also keeps the whole table (T-074b1).
        quant[spec & 0x0f] = spec >> 4 === 0 ? (b[j + 1] ?? 0) : u16be(b, j + 1);
        if (n > 1) {
          const table = new Int32Array(64);
          for (let k = 0; k < 64; k++) {
            table[k] = spec >> 4 === 0 ? (b[j + 1 + k] ?? 0) : u16be(b, j + 1 + 2 * k);
          }
          tables[spec & 0x0f] = table;
        }
        j += 1 + 64 * ((spec >> 4) + 1);
      }
    } else if (marker === 0xc4) {
      for (let j = data; j < end;) {
        const spec = b[j] ?? 0;
        const counts = b.subarray(j + 1, j + 17);
        let sum = 0;
        for (const n of counts) sum += n;
        const table = dcHuffman(counts, b.subarray(j + 17, j + 17 + sum));
        if (spec >> 4 === 0) dcTables[spec & 0x0f] = table;
        else acTables[spec & 0x0f] = table;
        j += 17 + sum;
      }
    } else if (marker === 0xdd) {
      restart = u16be(b, data);
    } else if (marker === 0xee) {
      // The normalised Adobe APP14: its transform flag (jpeg-js's `transformCode`).
      if (length >= 14) adobe = b[data + 11] ?? 0;
    } else if (JPEG_FRAMES.has(marker)) {
      progressive = marker === 0xc2;
      height = u16be(b, data + 1);
      width = u16be(b, data + 3);
      const count = b[data + 5] ?? 0;
      // Two components (no colour model jpeg-js reads) is refused, as jpeg-js does.
      if (count === 2 || width < 1 || height < 1) dcRefuse("jpeg_header");
      const raw: { id: number; h: number; v: number; tq: number }[] = [];
      for (let k = 0; k < count; k++) {
        const c = data + 6 + 3 * k;
        raw.push({
          id: b[c] ?? 0,
          h: (b[c + 1] ?? 0) >> 4,
          v: (b[c + 1] ?? 0) & 0x0f,
          tq: b[c + 2] ?? 0,
        });
      }
      maxH = Math.max(...raw.map((c) => c.h));
      maxV = Math.max(...raw.map((c) => c.v));
      mcusX = Math.ceil(width / (8 * maxH));
      mcusY = Math.ceil(height / (8 * maxV));
      components = raw.map((c) => ({
        ...c,
        paddedW: mcusX * c.h,
        paddedH: mcusY * c.v,
        blocksW: Math.ceil(Math.ceil((width * c.h) / maxH) / 8),
        blocksH: Math.ceil(Math.ceil((height * c.v) / maxV) / 8),
        dc: new Int32Array(mcusX * c.h * mcusY * c.v),
        samples: new Uint8Array(n > 1 ? mcusX * c.h * n * mcusY * c.v * n : 0),
        q0: -1,
        qt: undefined,
        coef: new Int32Array(progressive && n > 1 ? mcusX * c.h * mcusY * c.v * n * n : 0),
        seen: new Uint32Array(progressive && n > 1 ? mcusX * c.h * mcusY * c.v * 2 : 0),
        acAl: new Int8Array(64).fill(-1),
        acCount: new Int32Array(64),
        pred: 0,
        dcAl: -1,
      }));
    } else if (marker === 0xda) {
      if (components === undefined) dcRefuse("jpeg_marker");
      const count = b[data] ?? 0;
      const scan: {
        c: DcComponent;
        dcTable: DcHuffman | undefined;
        acTable: DcHuffman | undefined;
      }[] = [];
      for (let k = 0; k < count; k++) {
        const id = b[data + 1 + 2 * k] ?? 0;
        const tables = b[data + 2 + 2 * k] ?? 0;
        const c = components.find((o) => o.id === id);
        if (c === undefined) dcRefuse("jpeg_scan");
        scan.push({ c, dcTable: dcTables[tables >> 4], acTable: acTables[tables & 0x0f] });
      }
      const ss = b[data + 1 + 2 * count] ?? 0;
      const se = b[data + 2 + 2 * count] ?? 0;
      const ah = (b[data + 3 + 2 * count] ?? 0) >> 4;
      const al = (b[data + 3 + 2 * count] ?? 0) & 0x0f;
      // The entropy-coded data runs to the next marker that isn't stuffing or RST.
      let stop = end;
      for (;;) {
        stop = b.indexOf(0xff, stop);
        if (stop < 0 || stop + 1 >= b.length) dcRefuse("jpeg_truncated");
        const next = b[stop + 1] ?? 0;
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
          stop += 2;
          continue;
        }
        break;
      }
      const mode = progressive
        ? ss === 0
          ? se === 0 && al <= 13 && (ah === 0 || ah === al + 1)
            ? ah === 0
              ? "dc_first"
              : "dc_refine"
            : dcRefuse("jpeg_scan")
          : n > 1
            ? ah === 0
              ? "ac_first"
              : "ac_refine"
            : "skip"
        : ss === 0 && se === 63 && ah === 0 && al === 0
          ? "sequential"
          : dcRefuse("jpeg_scan");
      if (mode === "ac_first" || mode === "ac_refine") {
        // A progressive AC scan (T-074b2) holds one component and a band of
        // the AC terms, at most once at each bit (T.81 G.1.1.1.1).
        const only = scan[0];
        if (scan.length !== 1 || only === undefined) dcRefuse("jpeg_scan");
        if (se < ss || se > 63 || al > 13 || (ah !== 0 && ah !== al + 1)) dcRefuse("jpeg_scan");
        const c = only.c;
        // The DC terms (and so the quantizer) come first.
        if (c.dcAl < 0 || c.qt === undefined) dcRefuse("jpeg_scan");
        for (let k = ss; k <= se; k++) {
          if (c.acAl[k] !== (mode === "ac_first" ? -1 : ah)) dcRefuse("jpeg_scan");
        }
        for (let k = ss; k <= se; k++) c.acAl[k] = al;
        const table = only.acTable ?? dcRefuse("jpeg_table");
        acScan(b, end, stop, c, table, mode === "ac_refine", ss, se, al, restart, n, work);
      } else if (mode !== "skip") {
        // Each component's DC scans in T.81's order, each at most once: one
        // sequential scan, or a first scan then refinements whose Ah is the
        // last Al (so Al falls each time). Repeated scans would otherwise
        // cost a bit a block each, as many times as the file holds them.
        for (const s of scan) {
          if (mode === "dc_refine" ? s.c.dcAl !== ah : s.c.dcAl !== -1) dcRefuse("jpeg_scan");
          s.c.dcAl = mode === "sequential" ? 0x10 : al;
        }
        for (const s of scan) {
          if (s.c.q0 < 0) {
            const q = quant[s.c.tq];
            if (q === undefined) dcRefuse("jpeg_table");
            s.c.q0 = q;
            s.c.qt = tables[s.c.tq];
            if (n > 1 && s.c.qt === undefined) dcRefuse("jpeg_table");
          }
          if (mode !== "dc_refine" && s.dcTable === undefined) dcRefuse("jpeg_table");
          if (mode === "sequential" && s.acTable === undefined) dcRefuse("jpeg_table");
        }
        dcScan(b, end, stop, scan, mode, al, restart, mcusX, mcusY, n);
      }
      i = stop;
      continue;
    }
    i = end;
  }
  if (components === undefined) dcRefuse("jpeg_marker");
  // A progressive file's blocks are whole only now: their samples from the terms kept.
  if (progressive && n > 1) progressiveSamples(components, n);
  return dcPixels(components, width, height, maxH, maxV, adobe, n);
}

/** The bit reader of one scan's entropy-coded data, `start` to `stop` (strict: see `decodeJpegDc`). */
function jpegBitReader(
  b: Uint8Array,
  start: number,
  stop: number,
): {
  bit: () => number;
  bits: (count: number) => number;
  symbol: (t: DcHuffman) => number;
  restartAt: () => void;
} {
  let pos = start;
  let byte = 0;
  let left = 0;
  const bit = (): number => {
    if (left === 0) {
      if (pos >= stop) dcRefuse("jpeg_data");
      byte = b[pos] ?? 0;
      if (byte === 0xff) {
        // Only stuffing inside an interval: a marker here is a broken file.
        if (b[pos + 1] !== 0x00) dcRefuse("jpeg_data");
        pos += 2;
      } else {
        pos++;
      }
      left = 8;
    }
    left--;
    return (byte >> left) & 1;
  };
  const bits = (count: number): number => {
    let v = 0;
    for (let k = 0; k < count; k++) v = (v << 1) | bit();
    return v;
  };
  const symbol = (t: DcHuffman): number => {
    let code = bit();
    let l = 1;
    while (code > (t.maxcode[l] ?? -1)) {
      if (++l > 16) dcRefuse("jpeg_data");
      code = (code << 1) | bit();
    }
    const at = (t.valptr[l] ?? 0) + code - (t.mincode[l] ?? 0);
    if (at >= t.values.length) dcRefuse("jpeg_data");
    return t.values[at] ?? 0;
  };
  // Byte-aligned, then a restart marker, which is stepped over.
  const restartAt = (): void => {
    left = 0;
    const next = b[pos + 1] ?? 0;
    if (pos + 1 >= stop || b[pos] !== 0xff || next < 0xd0 || next > 0xd7) dcRefuse("jpeg_data");
    pos += 2;
  };
  return { bit, bits, symbol, restartAt };
}

/** Reads one scan's DC terms (and, for a sequential scan, steps over its AC terms). */
function dcScan(
  b: Uint8Array,
  start: number,
  stop: number,
  scan: readonly {
    c: DcComponent;
    dcTable: DcHuffman | undefined;
    acTable: DcHuffman | undefined;
  }[],
  mode: "sequential" | "dc_first" | "dc_refine",
  al: number,
  restart: number,
  mcusX: number,
  mcusY: number,
  n = 1,
): void {
  // A scaled decode (T-074b1): each block's lowest n × n terms, dequantized.
  const kept = new Float64Array(n * n);
  const idct = n > 1 ? reducedIdct(n) : undefined;
  const { bit, bits, symbol, restartAt } = jpegBitReader(b, start, stop);
  const diff = (t: DcHuffman | undefined): number => {
    const s = symbol(t ?? dcRefuse("jpeg_table"));
    // Difference categories run to 11 for 8-bit samples (T.81 F.1.2.1.1).
    if (s > 11) dcRefuse("jpeg_data");
    if (s === 0) return 0;
    const v = bits(s);
    return v < 1 << (s - 1) ? v - (1 << s) + 1 : v;
  };
  const block = (
    s: { c: DcComponent; dcTable: DcHuffman | undefined; acTable: DcHuffman | undefined },
    at: number,
  ): void => {
    const c = s.c;
    if (mode === "dc_refine") {
      if (bit() === 1) c.dc[at] = (c.dc[at] ?? 0) | (1 << al);
      return;
    }
    c.pred += diff(s.dcTable);
    c.dc[at] = mode === "dc_first" ? c.pred * (1 << al) : c.pred;
    if (mode !== "sequential") return;
    const ac = s.acTable ?? dcRefuse("jpeg_table");
    const qt = c.qt;
    if (idct !== undefined) {
      kept.fill(0);
      kept[0] = c.pred * (qt?.[0] ?? 0);
    }
    for (let k = 1; k < 64;) {
      const rs = symbol(ac);
      const run = rs >> 4;
      const size = rs & 0x0f;
      if (size === 0) {
        if (run !== 15) break; // EOB
        k += 16; // ZRL
        continue;
      }
      // AC magnitudes run to 10 bits for 8-bit samples (T.81 F.1.2.2.1).
      if (size > 10) dcRefuse("jpeg_data");
      k += run;
      if (k > 63) dcRefuse("jpeg_data");
      const v = bits(size);
      if (idct !== undefined) {
        // Kept only when its frequencies are among the lowest n of each direction.
        const natural = JPEG_NATURAL_ORDER[k] ?? 0;
        const u = natural & 7;
        const w = natural >> 3;
        if (u < n && w < n) {
          const value = v < 1 << (size - 1) ? v - (1 << size) + 1 : v;
          kept[w * n + u] = value * (qt?.[k] ?? 0);
        }
      }
      k++;
    }
    if (idct !== undefined) {
      // The block's n × n samples, where block `at` sits in the component's plane.
      const bx = at % c.paddedW;
      const by = Math.floor(at / c.paddedW);
      idct(kept, c.samples, by * n * (c.paddedW * n) + bx * n, c.paddedW * n);
    }
  };
  // A scan of one component covers that component's own blocks, one an
  // MCU; a scan of several covers whole MCUs (T.81 A.2).
  const single = scan.length === 1;
  const first = scan[0];
  if (first === undefined) return;
  const total = single ? first.c.blocksW * first.c.blocksH : mcusX * mcusY;
  for (const s of scan) s.c.pred = 0;
  for (let m = 0; m < total; m++) {
    if (restart > 0 && m > 0 && m % restart === 0) {
      // Byte-aligned, then a restart marker; predictions start again.
      restartAt();
      for (const s of scan) s.c.pred = 0;
    }
    if (single) {
      const row = Math.floor(m / first.c.blocksW);
      block(first, row * first.c.paddedW + (m % first.c.blocksW));
      continue;
    }
    const mx = m % mcusX;
    const my = Math.floor(m / mcusX);
    for (const s of scan) {
      for (let y = 0; y < s.c.v; y++) {
        for (let x = 0; x < s.c.h; x++) {
          block(s, (my * s.c.v + y) * s.c.paddedW + mx * s.c.h + x);
        }
      }
    }
  }
}

/**
 * The most steps the AC scans of one progressive file may take (T-074b2):
 * a step is a block a scan visits, plus a coefficient it passes or reads
 * there. A real file stays far below (libjpeg's default ten scans take
 * about 150 a block; a 50-megapixel 4:4:4 photograph some 350 million),
 * but a file of a thousand scans over every block, each of a few bytes
 * (an EOB run of thousands of blocks costs a few bits), would take
 * minutes. Past it the file is refused (`jpeg_work`), within seconds.
 */
export const JPEG_AC_WORK_LIMIT = 2 ** 29;

/** One progressive AC scan of one component, at a scale (T-074b2). */
function acScan(
  b: Uint8Array,
  start: number,
  stop: number,
  c: DcComponent,
  table: DcHuffman,
  refine: boolean,
  ss: number,
  se: number,
  al: number,
  restart: number,
  n: number,
  work: { used: number; limit: number },
): void {
  const { bit, bits, symbol, restartAt } = jpegBitReader(b, start, stop);
  const nn = n * n;
  const p1 = 1 << al;
  const m1 = -p1;
  // The band as the two words of the history's bits.
  let bandLo = 0;
  let bandHi = 0;
  for (let k = ss; k <= se; k++) {
    if (k < 32) bandLo |= 1 << k;
    else bandHi |= 1 << (k - 32);
  }
  /** Where zig-zag index `k` of block `at` is kept in `coef`, or -1 when its frequency is above the lowest n. */
  const slot = (at: number, k: number): number => {
    const natural = JPEG_NATURAL_ORDER[k] ?? 0;
    const u = natural & 7;
    const w = natural >> 3;
    return u < n && w < n ? at * nn + w * n + u : -1;
  };
  const isSeen = (at: number, k: number): boolean =>
    (((c.seen[at * 2 + (k >> 5)] ?? 0) >>> (k & 31)) & 1) === 1;
  // The terms nonzero in this scan's band, in all blocks (new ones are made in the band only).
  let bandCount = 0;
  for (let k = ss; k <= se; k++) bandCount += c.acCount[k] ?? 0;
  const mark = (at: number, k: number): void => {
    c.seen[at * 2 + (k >> 5)] = (c.seen[at * 2 + (k >> 5)] ?? 0) | (1 << (k & 31));
    c.acCount[k] = (c.acCount[k] ?? 0) + 1;
    bandCount++;
  };
  /** A refinement's correction bit for a term that is already nonzero (T.81 G.1.2.3). */
  const correct = (at: number, k: number): void => {
    if (bit() === 0) return;
    const i = slot(at, k);
    if (i < 0) return;
    const v = c.coef[i] ?? 0;
    if ((v & p1) === 0) c.coef[i] = v >= 0 ? v + p1 : v + m1;
  };
  let eobrun = 0;
  const firstBlock = (at: number): void => {
    if (eobrun > 0) {
      eobrun--;
      work.used += 1;
      return;
    }
    let k = ss;
    for (; k <= se; k++) {
      const rs = symbol(table);
      const run = rs >> 4;
      const size = rs & 0x0f;
      if (size !== 0) {
        k += run;
        // A term past the band's end is a broken file (libjpeg writes past its block).
        if (k > se) dcRefuse("jpeg_data");
        // AC magnitudes run to 10 bits for 8-bit samples (T.81 F.1.2.2.1).
        if (size > 10) dcRefuse("jpeg_data");
        const v = bits(size);
        const value = v < 1 << (size - 1) ? v - (1 << size) + 1 : v;
        mark(at, k);
        const i = slot(at, k);
        if (i >= 0) c.coef[i] = value * p1;
      } else if (run === 15) {
        k += 15; // ZRL: sixteen zeros
      } else {
        // An EOB run: this block's end and the next blocks'.
        eobrun = (1 << run) - 1;
        if (run > 0) eobrun += bits(run);
        break;
      }
    }
    work.used += 1 + (Math.min(k, se + 1) - ss);
  };
  const refineBlock = (at: number): void => {
    let k = ss;
    if (eobrun === 0) {
      for (; k <= se; k++) {
        const rs = symbol(table);
        let run = rs >> 4;
        const size = rs & 0x0f;
        let value = 0;
        if (size !== 0) {
          // A refinement's new term is always +1 or -1 at this bit.
          if (size !== 1) dcRefuse("jpeg_data");
          value = bit() === 1 ? p1 : m1;
        } else if (run !== 15) {
          eobrun = 1 << run;
          if (run > 0) eobrun += bits(run);
          break; // the band's end for this block and the blocks the run covers
        }
        // Past the terms already nonzero (each with its correction bit) and
        // `run` still-zero ones, to where the new term, or the 16th zero of
        // a ZRL, goes.
        do {
          if (isSeen(at, k)) {
            correct(at, k);
          } else if (--run < 0) {
            break;
          }
          k++;
        } while (k <= se);
        if (value !== 0) {
          if (k > se) dcRefuse("jpeg_data");
          mark(at, k);
          const i = slot(at, k);
          if (i >= 0) c.coef[i] = value;
        }
      }
    }
    if (eobrun > 0) {
      // The rest of the band: only the terms already nonzero have a bit.
      const lo = (c.seen[at * 2] ?? 0) & bandLo;
      const hi = (c.seen[at * 2 + 1] ?? 0) & bandHi;
      for (let w = 0; w < 2; w++) {
        let m = w === 0 ? lo : hi;
        while (m !== 0) {
          const low = m & -m;
          const index = 31 - Math.clz32(low);
          m ^= low;
          const kk = w * 32 + index;
          // From the point the block reached: terms before `k` were passed already.
          if (kk >= k) correct(at, kk);
        }
      }
      eobrun--;
    }
    work.used += 1 + (Math.min(k, se + 1) - ss);
  };
  const block = refine ? refineBlock : firstBlock;
  // One component's AC scan covers that component's own blocks, one an MCU.
  const total = c.blocksW * c.blocksH;
  let m = 0;
  while (m < total) {
    if (restart > 0 && m > 0 && m % restart === 0) {
      restartAt();
      eobrun = 0;
    }
    if (work.used > work.limit) dcRefuse("jpeg_work");
    if (eobrun > 0 && (!refine || bandCount === 0)) {
      // An EOB run over blocks with nothing to read (a first scan's, or a
      // refinement's with no term of the band nonzero anywhere): over them
      // at once, to the run's end or the next restart marker.
      let span = Math.min(eobrun, total - m);
      if (restart > 0) span = Math.min(span, restart - (m % restart));
      eobrun -= span;
      m += span;
      work.used += 1;
      continue;
    }
    let row = Math.floor(m / c.blocksW);
    let col = m % c.blocksW;
    if (eobrun > 0) {
      // A refinement's EOB run over blocks that have none of the band's
      // terms nonzero: past them at once (a few steps each), to the first
      // that has one, the run's end or the next restart marker.
      let span = Math.min(eobrun, total - m);
      if (restart > 0) span = Math.min(span, restart - (m % restart));
      let skipped = 0;
      while (skipped < span) {
        const at = row * c.paddedW + col;
        if (((c.seen[at * 2] ?? 0) & bandLo) !== 0 || ((c.seen[at * 2 + 1] ?? 0) & bandHi) !== 0)
          break;
        skipped++;
        if (++col === c.blocksW) {
          col = 0;
          row++;
        }
      }
      if (skipped > 0) {
        eobrun -= skipped;
        m += skipped;
        work.used += (skipped >> 1) + 1;
        continue;
      }
    }
    block(row * c.paddedW + col);
    m++;
  }
}

/**
 * The samples of a scaled progressive decode (T-074b2): every block's DC
 * term and the lowest terms kept, dequantized, through the reduced inverse
 * DCT (as `dcScan` does for each block of a baseline scan).
 */
function progressiveSamples(components: readonly DcComponent[], n: number): void {
  const nn = n * n;
  const kept = new Float64Array(nn);
  const idct = reducedIdct(n);
  for (const c of components) {
    const qt = c.qt;
    if (c.q0 < 0 || qt === undefined) continue;
    const blocks = c.paddedW * c.paddedH;
    for (let at = 0; at < blocks; at++) {
      kept[0] = (c.dc[at] ?? 0) * (qt[0] ?? 0);
      for (let w = 0; w < n; w++) {
        for (let u = 0; u < n; u++) {
          if (w === 0 && u === 0) continue;
          kept[w * n + u] =
            (c.coef[at * nn + w * n + u] ?? 0) * (qt[JPEG_ZIGZAG_OF[w * 8 + u] ?? 0] ?? 0);
        }
      }
      const bx = at % c.paddedW;
      const by = Math.floor(at / c.paddedW);
      idct(kept, c.samples, by * n * (c.paddedW * n) + bx * n, c.paddedW * n);
    }
  }
}

const clamp8 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/**
 * The scales a large JPEG may be decoded at, as the divisor of each side
 * (T-074a's 1/8; T-074b1's 1/4 and 1/2 for baseline and extended files).
 */
export const JPEG_SCALES: readonly number[] = Object.freeze([8, 4, 2]);

/** Zig-zag index to natural (row-major) index (ITU T.81 figure A.6). */
const JPEG_NATURAL_ORDER = Uint8Array.from([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]);

/** Natural (row-major) index to zig-zag index: the inverse of `JPEG_NATURAL_ORDER`. */
const JPEG_ZIGZAG_OF = (() => {
  const inverse = new Uint8Array(64);
  JPEG_NATURAL_ORDER.forEach((natural, zigzag) => {
    inverse[natural] = zigzag;
  });
  return inverse;
})();

/**
 * An n-point inverse DCT of a block's lowest n × n terms (T-074b1), as
 * libjpeg's reduced decodes (`jidctred.c`) make it: the 8-point inverse DCT
 * (T.81 A.3.3) sampled at the centre of each group of 8/n samples, which is
 * the n-point inverse DCT with the 8-point one's scaling,
 * `C(u)/2 · cos((2x+1)uπ/2n)`. With only the DC term it gives DC/8 at every
 * sample, as the 1/8 decode does. The result is level-shifted (+128),
 * rounded and clamped into `out` at `at`, `stride` a line.
 */
function reducedIdct(
  n: number,
): (coefficients: Float64Array, out: Uint8Array, at: number, stride: number) => void {
  const basis = new Float64Array(n * n);
  for (let x = 0; x < n; x++) {
    for (let u = 0; u < n; u++) {
      const cu = u === 0 ? Math.SQRT1_2 : 1;
      basis[x * n + u] = (cu / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / (2 * n));
    }
  }
  const rows = new Float64Array(n * n);
  return (coefficients, out, at, stride) => {
    // Along each line of frequencies (v), then down each column (x).
    for (let v = 0; v < n; v++) {
      for (let x = 0; x < n; x++) {
        let sum = 0;
        for (let u = 0; u < n; u++) sum += (basis[x * n + u] ?? 0) * (coefficients[v * n + u] ?? 0);
        rows[v * n + x] = sum;
      }
    }
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let sum = 0;
        for (let v = 0; v < n; v++) sum += (basis[y * n + v] ?? 0) * (rows[v * n + x] ?? 0);
        out[at + y * stride + x] = clamp8(sum + 128);
      }
    }
  };
}

/**
 * The image at 1/8, RGBA: each output pixel is one luma block (the DC
 * term dequantized: DC × Q0 / 8 + 128); a subsampled component's block
 * covers several. Colours as jpeg-js converts them: one component grey;
 * three YCbCr, or RGB when the Adobe marker's transform is 0 (as `walkJpeg`
 * writes it, S-1720); four CMYK (inverted, as Adobe writes it) only with an Adobe
 * marker, YCCK when its transform flag is set.
 */
function dcPixels(
  components: readonly DcComponent[],
  width: number,
  height: number,
  maxH: number,
  maxV: number,
  adobe: number | undefined,
  n = 1,
): { width: number; height: number; data: Uint8Array } {
  if (components.length === 4 && adobe === undefined) dcRefuse("jpeg_header");
  const outW = Math.ceil((width * n) / 8);
  const outH = Math.ceil((height * n) / 8);
  const out = new Uint8Array(outW * outH * 4);
  const sample = new Float64Array(4);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      for (let k = 0; k < components.length; k++) {
        const c = components[k];
        if (c === undefined) continue;
        const bx = Math.floor((x * c.h) / maxH);
        const by = Math.floor((y * c.v) / maxV);
        if (n > 1) {
          // A scaled decode's own samples (T-074b1); a component no scan
          // covered is mid-grey, as at 1/8 below.
          sample[k] = c.q0 < 0 ? 128 : (c.samples[by * c.paddedW * n + bx] ?? 0);
          continue;
        }
        const q0 = c.q0 < 0 ? 0 : c.q0;
        sample[k] = clamp8(((c.dc[by * c.paddedW + bx] ?? 0) * q0) / 8 + 128);
      }
      const o = (y * outW + x) * 4;
      const s0 = sample[0] ?? 0;
      const s1 = sample[1] ?? 0;
      const s2 = sample[2] ?? 0;
      if (components.length === 1) {
        out[o] = s0;
        out[o + 1] = s0;
        out[o + 2] = s0;
      } else if (components.length === 3 && adobe === 0) {
        out[o] = s0;
        out[o + 1] = s1;
        out[o + 2] = s2;
      } else if (components.length === 3) {
        out[o] = clamp8(s0 + 1.402 * (s2 - 128));
        out[o + 1] = clamp8(s0 - 0.3441363 * (s1 - 128) - 0.71413636 * (s2 - 128));
        out[o + 2] = clamp8(s0 + 1.772 * (s1 - 128));
      } else {
        const k4 = sample[3] ?? 0;
        let cc: number;
        let mm: number;
        let yy: number;
        if (adobe === 0) {
          cc = 255 - s0;
          mm = 255 - s1;
          yy = 255 - s2;
        } else {
          cc = clamp8(s0 + 1.402 * (s2 - 128));
          mm = clamp8(s0 - 0.3441363 * (s1 - 128) - 0.71413636 * (s2 - 128));
          yy = clamp8(s0 + 1.772 * (s1 - 128));
        }
        const kk = 255 - k4;
        out[o] = 255 - clamp8(cc * (1 - kk / 255) + kk);
        out[o + 1] = 255 - clamp8(mm * (1 - kk / 255) + kk);
        out[o + 2] = 255 - clamp8(yy * (1 - kk / 255) + kk);
      }
      out[o + 3] = 255;
    }
  }
  return { width: outW, height: outH, data: out };
}

/**
 * What a DC decode costs beyond the buffers counted below (T-074a):
 * measured in the decoder process at 14–26 MiB (V8's own heap growth while
 * it runs, the Huffman tables, the thumbnail's encoding) for 7,000² and
 * 8,000 × 6,000 images, rounded up to 40 MiB.
 */
const JPEG_DC_FIXED_BYTES = 40 * 1024 * 1024;

/**
 * What decoding a JPEG's DC terms costs (T-074a): a 4-byte term per block
 * of every component (whole MCUs), then the RGBA image at 1/8 and its
 * scaling, and the fixed part; the inputs are counted by the caller.
 */
function jpegDcBytes(layout: JpegLayout, scale: number = JPEG_DC_SCALE): number {
  const { width, height, components } = layout;
  const maxH = Math.max(...components.map((c) => c.h));
  const maxV = Math.max(...components.map((c) => c.v));
  const mcusX = Math.ceil(width / 8 / maxH);
  const mcusY = Math.ceil(height / 8 / maxV);
  // At 1/4 and 1/2 (T-074b1), each block's samples too: (8/scale)² bytes.
  const n = 8 / scale;
  const samples = n > 1 ? n * n : 0;
  // A progressive file's kept AC terms (4 bytes each) and its nonzero
  // history (8 bytes) a block as well (T-074b2).
  const terms = n > 1 && layout.progressive === true ? 4 * n * n + 8 : 0;
  let bytes = JPEG_DC_FIXED_BYTES;
  for (const c of components) bytes += mcusX * c.h * mcusY * c.v * (4 + samples + terms);
  const pixels = Math.ceil(width / scale) * Math.ceil(height / scale);
  return bytes + pixels * (4 + SCALE_BYTES_PER_PIXEL);
}

/**
 * The long side a JPEG too large to decode whole is decoded to at least,
 * when it can be (T-074b1): the medium thumbnail's box, so it is never
 * smaller than the box only because it was decoded at 1/8.
 */
export const JPEG_SCALED_MIN_SIDE = 480;

/**
 * The scales to try for a JPEG too large to decode whole, best first
 * (T-074b1): the smallest decode whose long side still reaches
 * `JPEG_SCALED_MIN_SIDE` (or 1/2, the largest, when none does), then the
 * smaller ones, cheaper, if the budget can't take it. Baseline, extended
 * and (T-074b2) progressive files alike; a progressive file costs more a
 * block (its kept terms and history), so it more often falls back to 1/8.
 */
function jpegScalesFor(layout: JpegLayout): readonly number[] {
  const side = Math.max(layout.width, layout.height);
  const best =
    JPEG_SCALES.find((s) => Math.ceil(side / s) >= JPEG_SCALED_MIN_SIDE) ??
    JPEG_SCALES[JPEG_SCALES.length - 1] ??
    JPEG_DC_SCALE;
  return JPEG_SCALES.filter((s) => s >= best).sort((a, b) => a - b);
}

/** How much of a file's start the server reads before handing it to the decoder process (64 KiB). */
export const THUMBNAIL_HEADER_BYTES = 64 * 1024;

/**
 * The server's own check before a thumbnail is queued (review of T-072,
 * B2): only `head`, at most `THUMBNAIL_HEADER_BYTES` of the file's start,
 * so it costs the server nothing whatever the file holds. The bytes must
 * start as the format named does, and a size its header declares within
 * them must be within the limits; anything the header doesn't settle is
 * left to the decoder process, which walks and plans the whole file.
 * Throws `ImageRefused` for a file to remember as having no thumbnail.
 */
export function precheckThumbnail(format: string, head: Uint8Array, limits: ImageLimits): void {
  if (!THUMBNAIL_TYPES.has(format)) throw new ImageRefused("format");
  const bounded = head.subarray(0, THUMBNAIL_HEADER_BYTES);
  const signed =
    format === "image/jpeg"
      ? bounded[0] === 0xff && bounded[1] === 0xd8
      : format === "image/png"
        ? PNG_SIGNATURE.every((v, i) => bounded[i] === v)
        : format === "image/gif"
          ? ascii(bounded, 0, "GIF87a") || ascii(bounded, 0, "GIF89a")
          : ascii(bounded, 0, "RIFF") && ascii(bounded, 8, "WEBP");
  if (!signed) throw new ImageRefused("header");
  const size = imageDimensions(format, bounded);
  if (size !== undefined && !withinLimits(size, limits)) throw new ImageRefused("too_large");
}

/**
 * Checks an image as the format named (never guessed), walking it strictly
 * for JPEG, PNG, WebP and GIF, against the limits and the memory budget,
 * and returns what decoding it will cost; throws `ImageRefused` otherwise.
 * It reads the whole file (a VP8L stream's sub-images included), so it
 * runs in the decoder process only (review of T-072, B2): the server
 * checks just the header (`precheckThumbnail`). `scales` (T-074b3) are the
 * only scales a JPEG too large to decode whole may be decoded at, best
 * first (a region's: `regionScales`), instead of the thumbnail's choice;
 * `extraBytes` is what the caller needs beyond the decode.
 */
/** A decode's budget under `limits`: theirs, never above `DECODE_BUDGET_BYTES`. */
function budgetOf(limits: ImageLimits): number {
  const own = limits.budgetBytes;
  if (own === undefined) return DECODE_BUDGET_BYTES;
  // A budget given but not a positive number allows nothing, never more.
  return Number.isFinite(own) && own > 0 ? Math.min(own, DECODE_BUDGET_BYTES) : 0;
}

export function planDecode(
  format: string,
  bytes: Uint8Array,
  limits: ImageLimits,
  scales?: readonly number[],
  extraBytes = 0,
): DecodePlan {
  if (!THUMBNAIL_TYPES.has(format)) throw new ImageRefused("format");
  // Never above the decoder process's own budget (its hard cap is set for it).
  const budget = budgetOf(limits);
  let width: number;
  let height: number;
  let perPixel: number;
  let extra = 0;
  let check: (() => number) | undefined;
  let jpegLayout: JpegLayout | undefined;
  if (format === "image/png") {
    const layout = walkPng(bytes);
    ({ width, height } = layout);
    const channels = PNG_CHANNELS[layout.colorType] ?? 4;
    const inflated = pngInflatedBytes(width, height, layout.depth * channels, layout.interlaced);
    // Our ceiling check's inflate, pngjs's inflate and its unfiltered copy;
    // a 16-bit image's 16-bit bitmap; the RGBA output; scaling.
    extra = 3 * inflated;
    perPixel = (layout.depth === 16 ? 8 : 0) + 4 + SCALE_BYTES_PER_PIXEL;
  } else if (format === "image/webp") {
    const layout = walkWebp(bytes);
    ({ width, height } = layout);
    // libwebp's output in WebAssembly memory, its copy out, scaling; for
    // lossless, its ARGB working buffer; and a VP8L stream's prefix-code
    // tables (T-072): every group at libwebp's largest table for its
    // colour-cache bits (about 12–20 KB), for the groups its entropy image
    // names, read from the stream itself.
    perPixel = 4 + 4 + (layout.lossless ? 4 : 0) + SCALE_BYTES_PER_PIXEL;
    extra = 2 * bytes.length;
    const alpha = layout.alpha;
    if (alpha !== undefined) {
      // The alpha plane; a compressed one also a 32-bit working buffer (T-072, finding 3).
      extra += width * height * (alpha.compression === 1 ? 5 : 1);
    }
    const { body } = layout;
    // libwebp here is 1.6.0 (S-057), past 1.3.2's fix for CVE-2023-4863 (a
    // crafted prefix code overflowing its tables); every code of every
    // group is still read and must be complete (or one symbol) before
    // libwebp sees the stream, so the tables never pass kTableSize.
    const stream = layout.lossless
      ? { start: layout.frameStart + 5, end: layout.frameEnd }
      : alpha?.compression === 1
        ? { start: alpha.start, end: alpha.end }
        : undefined;
    if (stream !== undefined) {
      check = () => {
        const cost = vp8lCost(body, stream.start, stream.end, width, height);
        const tables = vp8lTableBytes(cost);
        if (
          Math.ceil((width * height * perPixel + extra + tables + bytes.length) * PLAN_MARGIN) <=
          budget
        ) {
          cost.checkGroups();
        }
        return tables;
      };
    }
  } else if (format === "image/jpeg") {
    const layout = walkJpeg(bytes, true);
    jpegLayout = layout;
    ({ width, height } = layout);
    // jpeg-js's copy of the input, ours rebuilt from the walk, its blocks,
    // lines and samples (whole MCUs), then RGBA and scaling.
    extra = 2 * bytes.length + (withinLimits(layout, limits) ? jpegFrameBytes(layout) : 0);
    perPixel = 4 + SCALE_BYTES_PER_PIXEL;
  } else {
    const size = imageDimensions(format, bytes);
    if (size === undefined) throw new ImageRefused("header");
    // Every block walked to the trailer, at most GIF_MAX_BLOCKS of them (B2).
    if (gifExtent(bytes) === undefined) throw new ImageRefused("gif_blocks");
    ({ width, height } = size);
    // omggif: one index byte a pixel of the first frame, the RGBA screen, scaling.
    perPixel = 1 + 4 + SCALE_BYTES_PER_PIXEL;
  }
  if (!withinLimits({ width, height }, limits)) throw new ImageRefused("too_large");
  // With a budget of its own (in process, T-111f), a region's output and
  // its encoding count on a whole decode too: no hard cap catches them there.
  const regionExtra = limits.budgetBytes === undefined ? 0 : extraBytes;
  const plan = (): number =>
    Math.ceil((width * height * perPixel + extra + regionExtra + bytes.length) * PLAN_MARGIN);
  // The cheap estimate first: past the budget, nothing more is read.
  if (plan() > budget) {
    // A JPEG too large to decode whole is decoded at a scale (T-074a: its
    // DC terms at 1/8; T-074b1: a baseline file's lowest terms at 1/4 or
    // 1/2): the input, its rebuilt copy and the scaled decode.
    if (jpegLayout !== undefined && jpegLayout.components.length !== 2) {
      for (const scale of scales ?? jpegScalesFor(jpegLayout)) {
        // A region's output and its encoding (`extraBytes`) come on top (T-074b3).
        const scaled = Math.ceil(
          (3 * bytes.length + jpegDcBytes(jpegLayout, scale) + extraBytes) * PLAN_MARGIN,
        );
        if (scaled <= budget) return { width, height, bytes: scaled, scale };
      }
    }
    throw new ImageRefused("too_large");
  }
  if (check !== undefined) extra += check();
  const cost = plan();
  if (cost > budget) throw new ImageRefused("too_large");
  return { width, height, bytes: cost };
}

/** The most frames and extension blocks a GIF may have (B2). */
export const GIF_MAX_BLOCKS = 10_000;
/**
 * The most data sub-blocks a GIF may have, all its frames and extensions
 * together: 1,048,576, room for 100 MiB in sub-blocks of 100 bytes
 * (encoders write 255).
 */
export const GIF_MAX_SUB_BLOCKS = 1_048_576;

/**
 * The extent a GIF's frames reach (the largest of its logical screen and
 * every image descriptor), walking its blocks; `undefined` when the walk
 * doesn't reach the trailer within `bytes` (review: the browser draws
 * every frame, not only the screen).
 */
export function gifExtent(b: Uint8Array): { width: number; height: number } | undefined {
  if (!ascii(b, 0, "GIF87a") && !ascii(b, 0, "GIF89a")) return undefined;
  if (b.length < 13) return undefined;
  let blocks = 0;
  let width = u16le(b, 6);
  let height = u16le(b, 8);
  const flags = b[10] ?? 0;
  let i = 13 + ((flags & 0x80) !== 0 ? 3 * 2 ** ((flags & 0x07) + 1) : 0);
  let subBlocks = 0;
  const skipSubBlocks = (): boolean => {
    for (;;) {
      if (i >= b.length) return false;
      // Every data sub-block counted too (review 2: a 16 MiB GIF of 1-byte sub-blocks).
      if (++subBlocks > GIF_MAX_SUB_BLOCKS) return false;
      const size = b[i] ?? 0;
      i += 1;
      if (size === 0) return true;
      i += size;
    }
  };
  for (;;) {
    if (i >= b.length) return undefined;
    const block = b[i];
    if (block === 0x3b) return { width, height };
    // Frames and extensions together, at most GIF_MAX_BLOCKS (B2: omggif
    // makes an object for every frame before it decodes the first).
    if (++blocks > GIF_MAX_BLOCKS) return undefined;
    if (block === 0x21) {
      i += 2;
      if (!skipSubBlocks()) return undefined;
    } else if (block === 0x2c) {
      if (i + 10 > b.length) return undefined;
      const x = u16le(b, i + 1);
      const y = u16le(b, i + 3);
      width = Math.max(width, x + u16le(b, i + 5));
      height = Math.max(height, y + u16le(b, i + 7));
      const local = b[i + 9] ?? 0;
      i += 10 + ((local & 0x80) !== 0 ? 3 * 2 ** ((local & 0x07) + 1) : 0);
      i += 1; // LZW minimum code size
      if (!skipSubBlocks()) return undefined;
    } else {
      return undefined;
    }
  }
}

/**
 * The size a browser would draw an image at, read as the format named, for
 * the inline view's limits: the GIF's every frame, a WebP walked strictly
 * (or, longer than `bytes`, sized by its first chunk, never animated and
 * never claiming more than `fileSize`, the stored file's size, when given);
 * `undefined` when it can't be told from `bytes`.
 */
export function viewDimensions(
  format: string,
  bytes: Uint8Array,
  fileSize?: number,
): { readonly width: number; readonly height: number } | undefined {
  if (format === "image/gif") return gifExtent(bytes);
  if (format === "image/webp") {
    // Walked strictly when the whole RIFF is within `bytes`; a file longer
    // than what was read (over 1 MiB) is sized from its first chunk's VP8,
    // VP8L or VP8X header (review 2: such files were refused).
    const riffSize =
      (bytes[4] ?? 0) +
      (bytes[5] ?? 0) * 256 +
      (bytes[6] ?? 0) * 65_536 +
      (bytes[7] ?? 0) * 16_777_216;
    if (riffSize + 8 > bytes.length) {
      // Never more than the stored file holds, and never animated (review 3).
      if (fileSize !== undefined && riffSize + 8 > fileSize) return undefined;
      if (ascii(bytes, 12, "VP8X") && ((bytes[20] ?? 0) & 0x02) !== 0) return undefined;
      return webpDimensions(bytes);
    }
    try {
      const layout = walkWebp(bytes);
      return { width: layout.width, height: layout.height };
    } catch {
      return undefined;
    }
  }
  return imageDimensions(format, bytes);
}

/** libwebp's decoder (vendor/libwebp, S-057), loaded once per worker from its own file. */
type WebpDecode = (data: Uint8Array) => {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
};
let webpDecoder: Promise<WebpDecode> | undefined;

/**
 * Oculus's own WebAssembly build of libwebp 1.6.0's decoder (S-057, D-125;
 * `vendor/libwebp/build.sh`, its SHA-256 pinned in README.md and checked by
 * a test). The same path from the source and the build.
 */
export const WEBP_WASM = fileURLToPath(new URL("../vendor/libwebp/webp_dec.wasm", import.meta.url));

/** The oldest libwebp decoder allowed: 1.3.2 fixed CVE-2023-4863. */
export const WEBP_DECODER_MIN_VERSION = 0x010302;

/** What vendor/libwebp/oculus_webp.c exports. */
export interface WebpExports {
  readonly memory: { readonly buffer: ArrayBuffer };
  _initialize(): void;
  oculus_alloc(size: number): number;
  oculus_free(pointer: number): void;
  oculus_decoder_version(): number;
  oculus_width(): number;
  oculus_height(): number;
  oculus_decode_rgba(data: number, size: number, out: number): number;
}

/** Node's WebAssembly (the project's type library has no DOM types). */
const wasm = (
  globalThis as unknown as {
    WebAssembly: {
      compile(bytes: Uint8Array): Promise<object>;
      instantiate(module: object, imports: object): Promise<{ exports: unknown }>;
    };
  }
).WebAssembly;

/** libwebp's VP8_STATUS_OUT_OF_MEMORY. */
const WEBP_OUT_OF_MEMORY = 1;

/** A new instance of the decoder, its version checked. */
export async function instantiateWebp(file: string = WEBP_WASM): Promise<WebpExports> {
  const { randomFillSync } = await import("node:crypto");
  // Set once the instance exists; random_get is never called before that.
  const host: { memory?: { readonly buffer: ArrayBuffer } } = {};
  const { exports } = await wasm.instantiate(await wasm.compile(readFileSync(file)), {
    // Its only import: wasi-libc seeds its stack-check value once, at start-up.
    wasi_snapshot_preview1: {
      random_get(pointer: number, length: number): number {
        if (host.memory === undefined) return 8; // EBADF: nothing to fill yet
        randomFillSync(new Uint8Array(host.memory.buffer, pointer, length));
        return 0;
      },
    },
  });
  const decoder = exports as WebpExports;
  host.memory = decoder.memory;
  decoder._initialize();
  if (decoder.oculus_decoder_version() < WEBP_DECODER_MIN_VERSION) {
    throw new Error("libwebp decoder older than 1.3.2");
  }
  return decoder;
}

/**
 * Decodes one still WebP on `decoder` and copies the pixels out. Throws
 * `ImageRefused` when libwebp refuses the file (the same every time), and
 * an "out of memory" or "could not allocate" error, which says nothing
 * about the file (`transient`), when an allocation failed. Everything it
 * allocated is freed on every path.
 */
export function decodeWebpWith(decoder: WebpExports, data: Uint8Array): ReturnType<WebpDecode> {
  // Addresses come back as signed 32-bit numbers: read them unsigned, so
  // one past 2 GB is still an address and not a negative offset.
  const input = decoder.oculus_alloc(data.length) >>> 0;
  const slot = input === 0 ? 0 : decoder.oculus_alloc(4) >>> 0;
  if (slot === 0) {
    decoder.oculus_free(input);
    throw new Error("could not allocate the WebP's input");
  }
  try {
    new Uint8Array(decoder.memory.buffer, input, data.length).set(data);
    const status = decoder.oculus_decode_rgba(input, data.length, slot);
    if (status === WEBP_OUT_OF_MEMORY) throw new Error("out of memory");
    if (status !== 0) throw new ImageRefused("decode");
    const pixels = new DataView(decoder.memory.buffer).getUint32(slot, true);
    const width = decoder.oculus_width();
    const height = decoder.oculus_height();
    try {
      // A copy out of WebAssembly memory, which the next decode reuses.
      const rgba = new Uint8Array(decoder.memory.buffer, pixels, width * height * 4).slice();
      return { width, height, data: rgba };
    } finally {
      decoder.oculus_free(pixels);
    }
  } finally {
    decoder.oculus_free(slot);
    decoder.oculus_free(input);
  }
}

function loadWebp(): Promise<WebpDecode> {
  webpDecoder ??= (async () => {
    // The WebAssembly is compiled from Oculus's own file: nothing is fetched.
    const decoder = await instantiateWebp();
    return (data: Uint8Array) => decodeWebpWith(decoder, data);
  })();
  return webpDecoder;
}

/** A decoder that couldn't be loaded. */
class Unavailable extends Error {
  constructor(cause: unknown) {
    super("decoder unavailable", { cause });
    this.name = "Unavailable";
  }
}

/** A failure that says nothing about the file (an allocation, no decoder): never remembered. */
function transient(error: unknown): boolean {
  // Only an allocation that failed (or a decoder that didn't load) says
  // nothing about the file; every other exception inside a decoder (a
  // RangeError from pngjs on a malformed tRNS, say) is a refusal, the same
  // every time, and remembered (review of T-072).
  if (error instanceof Unavailable) return true;
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return (
    message.includes("allocation failed") ||
    message.includes("out of memory") ||
    message.includes("could not allocate")
  );
}

/**
 * How a decode is checked first. `planned` (always, but in the tests of
 * the decoder process's memory cap): the plan, its walks and the budget.
 * `unplanned`: the decoder is given the bytes as they are, so a test can
 * show the hard cap holding what a plan would have missed. Nothing outside
 * the tests asks for it.
 */
export type DecodeCheck = "planned" | "unplanned";

/**
 * Decodes an image of the format named to RGBA pixels, within the limits
 * and the memory budget (`planDecode` first). Throws `ImageRefused` for an
 * image it won't decode (the same every time), anything else for a
 * failure that may pass (memory).
 */
export async function decodeAny(
  format: string,
  bytes: Uint8Array,
  limits: ImageLimits,
  check: DecodeCheck = "planned",
  scales?: readonly number[],
  extraBytes = 0,
): Promise<Rgba> {
  if (format !== "image/webp") {
    return decodeImage(format, bytes, limits, check, scales, extraBytes);
  }
  const plan = check === "planned" ? planDecode(format, bytes, limits) : undefined;
  const body = check === "planned" ? walkWebp(bytes).body : bytes;
  let image: ReturnType<WebpDecode>;
  // The decoder failing to load says nothing about the file.
  const decode = await loadWebp().catch((error: unknown) => {
    throw new Unavailable(error);
  });
  try {
    image = decode(body);
  } catch (error) {
    // A trap may leave the decoder's heap half-changed: the next decode gets a new one.
    if (!(error instanceof ImageRefused)) webpDecoder = undefined;
    if (transient(error)) throw error;
    throw new ImageRefused("decode");
  }
  if (plan !== undefined && (image.width !== plan.width || image.height !== plan.height)) {
    throw new ImageRefused("webp_header");
  }
  return {
    width: image.width,
    height: image.height,
    data: new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength),
  };
}

/** Decodes a JPEG, PNG or GIF (WebP: `decodeAny`) within the limits and the budget. */
export function decodeImage(
  format: string,
  bytes: Uint8Array,
  limits: ImageLimits,
  check: DecodeCheck = "planned",
  scales?: readonly number[],
  extraBytes = 0,
): Rgba {
  if (format === "image/webp") throw new ImageRefused("format");
  const size =
    check === "planned" ? planDecode(format, bytes, limits, scales, extraBytes) : undefined;
  const same = (width: number, height: number): boolean =>
    size === undefined || (width === size.width && height === size.height);
  try {
    if (format === "image/jpeg") {
      // jpeg-js reads the file rebuilt from the strict walk (T-072): only
      // the segments walked, each exactly as long as what it reads.
      const walked = check === "planned" ? walkJpeg(bytes, true, true) : undefined;
      const canonical = walked?.canonical;
      if (check === "planned" && canonical === undefined) throw new ImageRefused("jpeg_marker");
      // In process (S-172, D-251): a whole decode (jpeg-js, no work limit of
      // its own) whose scans add up to more work than `scanWork` is too
      // large here. A scaled decode reads only the scans its scale needs
      // and counts them itself (`decodeJpegDc`'s work limit), so a large
      // photograph at 1/8 isn't refused for AC scans it skips (review).
      if (
        size?.scale === undefined &&
        limits.scanWork !== undefined &&
        !((walked?.scanBlocks ?? 0) <= limits.scanWork)
      ) {
        throw new ImageRefused("too_large");
      }
      if (size?.scale !== undefined && canonical !== undefined) {
        // Too large to decode whole: at 1/8 from its DC terms (T-074a), or
        // at 1/4 or 1/2 from its lowest terms (T-074b1).
        const small = decodeJpegDc(
          canonical,
          size.scale,
          // In process, a smaller AC work limit to go with the scans' (S-172).
          limits.scanWork === undefined
            ? JPEG_AC_WORK_LIMIT
            : Math.min(JPEG_AC_WORK_LIMIT, Math.max(0, limits.scanWork)),
        );
        if (
          small.width !== Math.ceil(size.width / size.scale) ||
          small.height !== Math.ceil(size.height / size.scale)
        ) {
          throw new ImageRefused("jpeg_header");
        }
        return { ...small, scale: size.scale, fullWidth: size.width, fullHeight: size.height };
      }
      const input = canonical ?? bytes;
      const image = jpeg.decode(input, {
        useTArray: true,
        formatAsRGBA: true,
        tolerantDecoding: false,
        maxResolutionInMP: limits.maxPixels / 1_000_000,
        maxMemoryUsageInMB: Math.ceil(budgetOf(limits) / (1024 * 1024)),
        ...(walked?.rgb === true ? { colorTransform: false } : {}),
      });
      // The size decoded must be the size planned (review B2a).
      if (!same(image.width, image.height)) throw new ImageRefused("jpeg_header");
      return { width: image.width, height: image.height, data: image.data };
    }
    if (format === "image/png") {
      // One header (walkPng refused a second), so pngjs decodes this size.
      if (check === "planned") checkPngData(bytes, walkPng(bytes));
      const image = pngjs.PNG.sync.read(
        Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        { checkCRC: true },
      );
      if (!same(image.width, image.height)) throw new ImageRefused("png_header");
      return { width: image.width, height: image.height, data: image.data };
    }
    const reader = new omggif.GifReader(bytes);
    if (!same(reader.width, reader.height) || reader.numFrames() < 1) {
      throw new ImageRefused("gif_header");
    }
    // The first frame, which must lie inside the screen.
    const frame = reader.frameInfo(0);
    if (frame.x + frame.width > reader.width || frame.y + frame.height > reader.height) {
      throw new ImageRefused("gif_frame");
    }
    const data = new Uint8Array(reader.width * reader.height * 4);
    reader.decodeAndBlitFrameRGBA(0, data);
    return { width: reader.width, height: reader.height, data };
  } catch (error) {
    if (error instanceof ImageRefused || transient(error)) throw error;
    // The decoder's own refusal (its message may quote the file): a fixed code.
    throw new ImageRefused("decode");
  }
}

/** The pixels with transparency flattened onto white (in place), every alpha 255. */
function flatten(image: Rgba): Rgba {
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] ?? 255;
    if (a === 255) continue;
    const keep = a / 255;
    const white = 255 * (1 - keep);
    d[i] = Math.round((d[i] ?? 0) * keep + white);
    d[i + 1] = Math.round((d[i + 1] ?? 0) * keep + white);
    d[i + 2] = Math.round((d[i + 2] ?? 0) * keep + white);
    d[i + 3] = 255;
  }
  return image;
}

/** Halves an image (2×2 averages; an odd last row or column is repeated). */
function halve(image: Rgba): Rgba {
  const width = Math.max(1, Math.floor(image.width / 2));
  const height = Math.max(1, Math.floor(image.height / 2));
  const src = image.data;
  const sw = image.width;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.min(2 * y, image.height - 1);
    const y1 = Math.min(2 * y + 1, image.height - 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.min(2 * x, sw - 1);
      const x1 = Math.min(2 * x + 1, sw - 1);
      const a = (y0 * sw + x0) * 4;
      const b = (y0 * sw + x1) * 4;
      const c = (y1 * sw + x0) * 4;
      const d = (y1 * sw + x1) * 4;
      const o = (y * width + x) * 4;
      for (let k = 0; k < 4; k++) {
        out[o + k] =
          ((src[a + k] ?? 0) + (src[b + k] ?? 0) + (src[c + k] ?? 0) + (src[d + k] ?? 0) + 2) >> 2;
      }
    }
  }
  return { width, height, data: out };
}

/** Scales to exactly `width` × `height` by bilinear interpolation. */
function bilinear(image: Rgba, width: number, height: number): Rgba {
  if (image.width === width && image.height === height) return image;
  const src = image.data;
  const sw = image.width;
  const sh = image.height;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, Math.min(sh - 1, ((y + 0.5) * sh) / height - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(y0 + 1, sh - 1);
    const wy = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.max(0, Math.min(sw - 1, ((x + 0.5) * sw) / width - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(x0 + 1, sw - 1);
      const wx = fx - x0;
      const o = (y * width + x) * 4;
      for (let k = 0; k < 4; k++) {
        const top =
          (src[(y0 * sw + x0) * 4 + k] ?? 0) * (1 - wx) + (src[(y0 * sw + x1) * 4 + k] ?? 0) * wx;
        const bottom =
          (src[(y1 * sw + x0) * 4 + k] ?? 0) * (1 - wx) + (src[(y1 * sw + x1) * 4 + k] ?? 0) * wx;
        out[o + k] = Math.round(top * (1 - wy) + bottom * wy);
      }
    }
  }
  return { width, height, data: out };
}

/** The size that fits `box` × `box`, never larger than the image. */
export function fitInBox(
  width: number,
  height: number,
  box: number,
): { readonly width: number; readonly height: number } {
  const scale = Math.min(1, box / width, box / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Scales an image down to fit the box: halving first, then bilinear. */
export function scaleDown(image: Rgba, box: number): Rgba {
  const target = fitInBox(image.width, image.height, box);
  let current = image;
  while (current.width >= target.width * 2 && current.height >= target.height * 2) {
    current = halve(current);
  }
  return bilinear(current, target.width, target.height);
}

/** An image flattened onto white, scaled down to fit `box`, as JPEG bytes (S-592's access copies). */
export function encodeScaledJpeg(image: Rgba, box: number, quality: number): Uint8Array {
  return jpeg.encode(scaleDown(flatten(image), box), quality).data;
}

/** The thumbnail of an image as JPEG bytes; throws `ImageRefused` for one it won't make. */
export async function renderThumbnail(
  format: string,
  bytes: Uint8Array,
  box: number,
  check: DecodeCheck = "planned",
  limits: ImageLimits = THUMBNAIL_LIMITS,
  post?: PostSteps,
): Promise<Uint8Array> {
  const steps = checkPostSteps(post);
  const image = flatten(await decodeAny(format, bytes, limits, check));
  const small = scaleDown(image, box);
  return jpeg.encode(applyPostSteps(small, steps), QUALITY).data;
}

/**
 * The widest and tallest a logo is decoded to for its watermark cells
 * (T-158d2b2b2): four sampled points a cell of core's `logoCells` (at most
 * 192 columns and 48 rows), so the answer is at most 768 × 192 pixels.
 */
export const LOGO_PIXELS_WIDTH = 768;
export const LOGO_PIXELS_HEIGHT = 192;

/** A logo's decoded pixels (RGBA, transparency kept), for its watermark cells. */
export interface LogoPixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/**
 * A site logo decoded for its watermark cells (T-158d2b2b2): within the
 * limits and the plan as a thumbnail, its transparency kept (never
 * flattened), scaled down (never up) to fit `LOGO_PIXELS_WIDTH` ×
 * `LOGO_PIXELS_HEIGHT`. Throws `ImageRefused` for one it won't decode.
 */
export async function renderLogoPixels(
  format: string,
  bytes: Uint8Array,
  check: DecodeCheck = "planned",
  limits: ImageLimits = THUMBNAIL_LIMITS,
): Promise<LogoPixels> {
  const image = await decodeAny(format, bytes, limits, check);
  const scale = Math.min(1, LOGO_PIXELS_WIDTH / image.width, LOGO_PIXELS_HEIGHT / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  let current: Rgba = image;
  while (current.width >= width * 2 && current.height >= height * 2) current = halve(current);
  const out = bilinear(current, width, height);
  return { width: out.width, height: out.height, data: out.data };
}

/**
 * What is done to a rendering after it is made (S-437, D-430): an image
 * file's adjustments, sent with the job by the service (core's
 * `imagePostSteps`): `turns` quarter turns clockwise, then mirrored left
 * to right (`flip`), then greyscale, then a table of 256 values for every
 * channel (`tone`). The crop is the service's: it asks for that region.
 */
export interface PostSteps {
  readonly turns: number;
  readonly flip: boolean;
  /**
   * Straightening (S-437d, core's `imageSourceRegion`): after turning, the
   * rendering turned `angle` degrees clockwise about (`x`, `y`), and the
   * `width` × `height` box centred there kept.
   */
  readonly straighten?: StraightenStep;
  readonly greyscale: boolean;
  readonly tone?: readonly number[];
  /** A watermark drawn last, in the finished rendering's pixels (T-158d). */
  readonly mark?: MarkStep;
}

/**
 * A watermark's part on one rendering (T-158d, core's `watermarkStep`):
 * rows of cells (`w` white, `s` dark shadow, `.` nothing), the first
 * cell's top left corner and one cell's size in the rendering's pixels,
 * and the opacity.
 */
export interface MarkStep {
  readonly cells: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly dotX: number;
  readonly dotY: number;
  readonly opacity: number;
}

export interface StraightenStep {
  readonly angle: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A job's straightening checked here; anything else is `bad_adjustment`. */
function checkStraighten(value: unknown): StraightenStep | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null) throw new ImageRefused("bad_adjustment");
  const v = value as Record<string, unknown>;
  const finite = (n: unknown, min: number, max: number): n is number =>
    typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
  const whole = (n: unknown): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= 100_000;
  if (
    !finite(v.angle, -45, 45) ||
    !finite(v.x, -1e6, 1e6) ||
    !finite(v.y, -1e6, 1e6) ||
    !whole(v.width) ||
    !whole(v.height)
  ) {
    throw new ImageRefused("bad_adjustment");
  }
  return { angle: v.angle, x: v.x, y: v.y, width: v.width, height: v.height };
}

/**
 * The rendering straightened (S-437d): each pixel of the kept box read
 * from the turned rendering with bilinear sampling (an edge pixel where it
 * falls just outside, by rounding). The box is no larger than the job's
 * own output limits, as the service asks for it.
 */
export function straighten(image: Rgba, step: StraightenStep): Rgba {
  const { width: ow, height: oh } = step;
  if (ow * oh > image.width * image.height * 4 + 4) throw new ImageRefused("bad_adjustment");
  const rad = (step.angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const src = image.data;
  const w = image.width;
  const h = image.height;
  const data = new Uint8Array(ow * oh * 4);
  for (let j = 0; j < oh; j++) {
    const dy = j + 0.5 - oh / 2;
    for (let i = 0; i < ow; i++) {
      const dx = i + 0.5 - ow / 2;
      // Back through the turn: the kept box is the rendering turned by the angle.
      const sx = Math.min(w - 1, Math.max(0, step.x + dx * cos + dy * sin - 0.5));
      const sy = Math.min(h - 1, Math.max(0, step.y - dx * sin + dy * cos - 0.5));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(w - 1, x0 + 1);
      const y1 = Math.min(h - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const to = (j * ow + i) * 4;
      for (let c = 0; c < 4; c++) {
        const a = src[(y0 * w + x0) * 4 + c] ?? 0;
        const b = src[(y0 * w + x1) * 4 + c] ?? 0;
        const d = src[(y1 * w + x0) * 4 + c] ?? 0;
        const e = src[(y1 * w + x1) * 4 + c] ?? 0;
        data[to + c] = Math.round(
          (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy,
        );
      }
    }
  }
  return { width: ow, height: oh, data };
}

/**
 * The most rows and columns of watermark cells a job may carry: a name's
 * 8 rows, or a logo's (core's `logoCells`, at most 48 rows and 192
 * columns and their shadow, T-158d2b2b).
 */
const MAX_MARK_ROWS = 64;
const MAX_MARK_COLUMNS = 512;

/** A job's watermark checked here; anything else is `bad_adjustment`. */
function checkMark(mark: unknown): MarkStep | undefined {
  if (mark === undefined) return undefined;
  if (typeof mark !== "object" || mark === null) throw new ImageRefused("bad_adjustment");
  const m = mark as Record<string, unknown>;
  const cells = m.cells;
  const finite = (v: unknown, min: number, max: number): v is number =>
    typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
  const width = Array.isArray(cells) && typeof cells[0] === "string" ? cells[0].length : 0;
  if (
    !Array.isArray(cells) ||
    cells.length < 1 ||
    cells.length > MAX_MARK_ROWS ||
    width < 1 ||
    width > MAX_MARK_COLUMNS ||
    !cells.every(
      (row) => typeof row === "string" && row.length === width && /^[ws.]+$/.test(row),
    ) ||
    !finite(m.x, -1e7, 1e7) ||
    !finite(m.y, -1e7, 1e7) ||
    !finite(m.dotX, 1e-6, 1e7) ||
    !finite(m.dotY, 1e-6, 1e7) ||
    !finite(m.opacity, 0.1, 1)
  ) {
    throw new ImageRefused("bad_adjustment");
  }
  return {
    cells: cells as string[],
    x: m.x,
    y: m.y,
    dotX: m.dotX,
    dotY: m.dotY,
    opacity: m.opacity,
  };
}

/**
 * Draws a watermark on a rendering in place (T-158d): each pixel whose
 * centre falls in a `w` cell is blended towards white, in an `s` cell
 * towards black (the shadow a little lighter), at the opacity. Only the
 * pixels under the watermark are visited.
 */
export function drawMark(image: Rgba, mark: MarkStep): void {
  const rows = mark.cells.length;
  const cols = mark.cells[0]?.length ?? 0;
  const x0 = Math.max(0, Math.floor(mark.x));
  const y0 = Math.max(0, Math.floor(mark.y));
  const x1 = Math.min(image.width, Math.ceil(mark.x + mark.dotX * cols));
  const y1 = Math.min(image.height, Math.ceil(mark.y + mark.dotY * rows));
  const d = image.data;
  const white = mark.opacity;
  const dark = mark.opacity * 0.6;
  for (let py = y0; py < y1; py++) {
    const v = Math.floor((py + 0.5 - mark.y) / mark.dotY);
    const row = mark.cells[v];
    if (row === undefined) continue;
    for (let px = x0; px < x1; px++) {
      const u = Math.floor((px + 0.5 - mark.x) / mark.dotX);
      const cell = row[u];
      if (cell !== "w" && cell !== "s") continue;
      const toward = cell === "w" ? 255 : 0;
      const a = cell === "w" ? white : dark;
      const i = (py * image.width + px) * 4;
      for (let c = 0; c < 3; c++) {
        const was = d[i + c] ?? 0;
        d[i + c] = Math.round(was + (toward - was) * a);
      }
    }
  }
}

/** The job's post steps checked here, whatever the caller checked; anything else is `bad_adjustment`. */
export function checkPostSteps(post: unknown): PostSteps | undefined {
  if (post === undefined) return undefined;
  if (typeof post !== "object" || post === null) throw new ImageRefused("bad_adjustment");
  const p = post as Record<string, unknown>;
  const tone = p.tone;
  if (
    !(typeof p.turns === "number" && Number.isInteger(p.turns) && p.turns >= 0 && p.turns <= 3) ||
    typeof p.flip !== "boolean" ||
    typeof p.greyscale !== "boolean" ||
    (tone !== undefined &&
      !(
        Array.isArray(tone) &&
        tone.length === 256 &&
        tone.every((v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 255)
      ))
  ) {
    throw new ImageRefused("bad_adjustment");
  }
  const mark = checkMark(p.mark);
  const straightening = checkStraighten(p.straighten);
  return {
    turns: p.turns,
    flip: p.flip,
    ...(straightening === undefined ? {} : { straighten: straightening }),
    greyscale: p.greyscale,
    ...(tone === undefined ? {} : { tone: tone as number[] }),
    ...(mark === undefined ? {} : { mark }),
  };
}

/**
 * The rendering turned, mirrored, toned and watermarked (S-437, T-158d). Memory: one more copy
 * of the rendering (at most `REGION_OUTPUT_LIMITS`, or a thumbnail), only
 * when it is turned or mirrored; tone is changed in place.
 */
export function applyPostSteps(image: Rgba, post: PostSteps | undefined): Rgba {
  if (post === undefined) return image;
  let out = image;
  if (post.turns !== 0 || post.flip) {
    const w = image.width;
    const h = image.height;
    const odd = post.turns % 2 === 1;
    const ow = odd ? h : w;
    const oh = odd ? w : h;
    const src = image.data;
    const data = new Uint8Array(ow * oh * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // A quarter turn clockwise takes (x, y) to (h - 1 - y, x); then the mirror.
        let nx: number;
        let ny: number;
        switch (post.turns) {
          case 1:
            nx = h - 1 - y;
            ny = x;
            break;
          case 2:
            nx = w - 1 - x;
            ny = h - 1 - y;
            break;
          case 3:
            nx = y;
            ny = w - 1 - x;
            break;
          default:
            nx = x;
            ny = y;
        }
        if (post.flip) nx = ow - 1 - nx;
        const from = (y * w + x) * 4;
        const to = (ny * ow + nx) * 4;
        data[to] = src[from] ?? 0;
        data[to + 1] = src[from + 1] ?? 0;
        data[to + 2] = src[from + 2] ?? 0;
        data[to + 3] = src[from + 3] ?? 255;
      }
    }
    out = { width: ow, height: oh, data };
  }
  if (post.straighten !== undefined) out = straighten(out, post.straighten);
  const tone = post.tone;
  if (post.greyscale || tone !== undefined) {
    const d = out.data;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] ?? 0;
      let g = d[i + 1] ?? 0;
      let b = d[i + 2] ?? 0;
      if (post.greyscale) {
        // Rec. 601 luma, as JPEG's own Y.
        r = g = b = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      }
      if (tone !== undefined) {
        r = tone[r] ?? r;
        g = tone[g] ?? g;
        b = tone[b] ?? b;
      }
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
  }
  // Drawn in place, as the tone is: the rendering is the job's own.
  if (post.mark !== undefined) drawMark(out, post.mark);
  return out;
}

/** A region of a decoded image and the exact size to scale it to (IIIF, T-058c2). */
export interface RegionJob {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly width: number;
  readonly height: number;
}

/** The largest output a region job makes: IIIF's limits (D-136), 3,000 a side and 4 megapixels. */
export const REGION_OUTPUT_LIMITS = Object.freeze({ maxSide: 3000, maxPixels: 4_000_000 });

function wholeNumber(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
}

/**
 * The block size on each side for `reduceRegion`: the largest power of two
 * that still leaves at least the output's size on that side, chosen per
 * side, so the reduced copy is under twice the output on each side even
 * when the size changes the region's shape (Stage 2 review: one `k` for
 * both sides made `full/1,2501` of a 10,000 × 5,000 image copy it whole).
 */
export function regionBlocks(job: RegionJob): { readonly kx: number; readonly ky: number } {
  let kx = 1;
  while (job.w / (kx * 2) >= job.width) kx *= 2;
  let ky = 1;
  while (job.h / (ky * 2) >= job.height) ky *= 2;
  return { kx, ky };
}

/**
 * Box-averages `kx` × `ky` blocks of a region straight from the decoded
 * image, so the full-size region is never copied: the result is at most
 * the region's size divided by `kx` and `ky` (a block cut by the region's
 * edge averages what it has).
 */
function reduceRegion(image: Rgba, job: RegionJob, kx: number, ky: number): Rgba {
  const width = Math.max(1, Math.floor(job.w / kx));
  const height = Math.max(1, Math.floor(job.h / ky));
  const src = image.data;
  const sw = image.width;
  const out = new Uint8Array(width * height * 4);
  const sums = new Float64Array(4);
  for (let oy = 0; oy < height; oy++) {
    const y0 = job.y + oy * ky;
    const y1 = oy === height - 1 ? job.y + job.h : Math.min(job.y + job.h, y0 + ky);
    for (let ox = 0; ox < width; ox++) {
      const x0 = job.x + ox * kx;
      const x1 = ox === width - 1 ? job.x + job.w : Math.min(job.x + job.w, x0 + kx);
      sums.fill(0);
      for (let y = y0; y < y1; y++) {
        let i = (y * sw + x0) * 4;
        for (let x = x0; x < x1; x++, i += 4) {
          sums[0] = (sums[0] ?? 0) + (src[i] ?? 0);
          sums[1] = (sums[1] ?? 0) + (src[i + 1] ?? 0);
          sums[2] = (sums[2] ?? 0) + (src[i + 2] ?? 0);
          sums[3] = (sums[3] ?? 0) + (src[i + 3] ?? 0);
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const o = (oy * width + ox) * 4;
      for (let c = 0; c < 4; c++) out[o + c] = Math.round((sums[c] ?? 0) / n);
    }
  }
  return { width, height, data: out };
}

/**
 * The scales a region of a JPEG too large to decode whole may be read at
 * (T-074b3): those of `JPEG_SCALES` that leave at least the output's size
 * on each side of the region (so the scaled decode is never upscaled, as
 * the region never is), cheapest first. A region asked for at more than half
 * its size has none: the full-size decode it needs doesn't fit, as before.
 * Half of an odd size counts rounded up, as a viewer asks for a picture's
 * last tile (S-1570): the scaled decode has that last sample too.
 */
export function regionScales(job: RegionJob): readonly number[] {
  if (!wholeNumber(job.w, 1, THUMBNAIL_LIMITS.maxSide)) return [];
  if (!wholeNumber(job.h, 1, THUMBNAIL_LIMITS.maxSide)) return [];
  const ratio = Math.min(job.w / job.width, job.h / job.height);
  const half = job.width <= Math.ceil(job.w / 2) && job.height <= Math.ceil(job.h / 2);
  return JPEG_SCALES.filter((scale) => scale <= ratio || (scale === 2 && half));
}

/** What a region's output and its encoding cost beyond the decode: 16 bytes a pixel, counted in the plan of a scaled decode. */
const REGION_OUTPUT_BYTES_PER_PIXEL = 16;

/**
 * The box `x`, `y`, `w`, `h` (fractions of a pixel, in `image`'s own
 * coordinates) averaged into `width` × `height` pixels, each the area-
 * weighted mean of the pixels its share of the box covers, so a region cut
 * from a scaled decode lands where it does in the full image (T-074b3: its
 * edges fall between the scaled samples, not on them). The box is at least
 * the output's size each way, and read only inside the image.
 */
function resampleBox(
  image: Rgba,
  box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  width: number,
  height: number,
): Rgba {
  const out = new Uint8Array(width * height * 4);
  const fw = box.w / width;
  const fh = box.h / height;
  const src = image.data;
  const sums = new Float64Array(4);
  for (let oy = 0; oy < height; oy++) {
    const ya = box.y + oy * fh;
    const yb = ya + fh;
    const iy1 = Math.min(Math.ceil(yb), image.height);
    for (let ox = 0; ox < width; ox++) {
      const xa = box.x + ox * fw;
      const xb = xa + fw;
      const ix1 = Math.min(Math.ceil(xb), image.width);
      sums.fill(0);
      let weight = 0;
      for (let y = Math.floor(ya); y < iy1; y++) {
        const wy = Math.min(y + 1, yb) - Math.max(y, ya);
        if (wy <= 0) continue;
        for (let x = Math.floor(xa); x < ix1; x++) {
          const wx = Math.min(x + 1, xb) - Math.max(x, xa);
          if (wx <= 0) continue;
          const w = wx * wy;
          const i = (y * image.width + x) * 4;
          sums[0] = (sums[0] ?? 0) + w * (src[i] ?? 0);
          sums[1] = (sums[1] ?? 0) + w * (src[i + 1] ?? 0);
          sums[2] = (sums[2] ?? 0) + w * (src[i + 2] ?? 0);
          sums[3] = (sums[3] ?? 0) + w * (src[i + 3] ?? 0);
          weight += w;
        }
      }
      const o = (oy * width + ox) * 4;
      for (let c = 0; c < 4; c++) out[o + c] = weight > 0 ? Math.round((sums[c] ?? 0) / weight) : 0;
    }
  }
  return { width, height, data: out };
}

/**
 * A region of an image, scaled down (never up) to exactly the job's size,
 * as JPEG bytes (IIIF Image API, T-058c2, D-136). The job is checked
 * against the decoded image here, whatever the caller checked: whole
 * numbers, the region inside the image, the size at least 1 and at most
 * the region's and `REGION_OUTPUT_LIMITS`; anything else is
 * `ImageRefused("bad_region")`. Memory: the decode (planned, as a
 * thumbnail's), then at most twice the output size on each side.
 *
 * A JPEG too large to decode whole (T-074b3) is decoded at the coarsest
 * scale that still leaves the output's size (`regionScales`: 1/2, 1/4 or
 * 1/8), and the region, whose coordinates are the full image's, is cut from
 * that decode through the scale factor (`resampleBox`): a region asked for
 * at more than half its size still has no rendering (`too_large`).
 */
export async function renderRegion(
  format: string,
  bytes: Uint8Array,
  job: RegionJob,
  check: DecodeCheck = "planned",
  limits: ImageLimits = THUMBNAIL_LIMITS,
  post?: PostSteps,
): Promise<Uint8Array> {
  const steps = checkPostSteps(post);
  if (
    !wholeNumber(job.width, 1, REGION_OUTPUT_LIMITS.maxSide) ||
    !wholeNumber(job.height, 1, REGION_OUTPUT_LIMITS.maxSide) ||
    job.width * job.height > REGION_OUTPUT_LIMITS.maxPixels
  ) {
    throw new ImageRefused("bad_region");
  }
  const image = flatten(
    await decodeAny(
      format,
      bytes,
      limits,
      check,
      regionScales(job),
      REGION_OUTPUT_BYTES_PER_PIXEL * job.width * job.height,
    ),
  );
  // The job is in the full image's coordinates, whatever the decode's scale.
  const fullWidth = image.fullWidth ?? image.width;
  const fullHeight = image.fullHeight ?? image.height;
  if (
    !wholeNumber(job.x, 0, fullWidth - 1) ||
    !wholeNumber(job.y, 0, fullHeight - 1) ||
    !wholeNumber(job.w, 1, fullWidth - job.x) ||
    !wholeNumber(job.h, 1, fullHeight - job.y) ||
    job.width > job.w ||
    job.height > job.h
  ) {
    throw new ImageRefused("bad_region");
  }
  const scale = image.scale ?? 1;
  if (scale > 1) {
    // `regionScales` kept the scaled region at least the output's size, or half a sample short of it.
    const box = { x: job.x / scale, y: job.y / scale, w: job.w / scale, h: job.h / scale };
    if (box.w < job.width - 0.5 || box.h < job.height - 0.5) throw new ImageRefused("too_large");
    return jpeg.encode(
      applyPostSteps(resampleBox(image, box, job.width, job.height), steps),
      QUALITY,
    ).data;
  }
  const { kx, ky } = regionBlocks(job);
  const reduced = reduceRegion(image, job, kx, ky);
  return jpeg.encode(applyPostSteps(bilinear(reduced, job.width, job.height), steps), QUALITY).data;
}

/** The largest file a thumbnail is made from (100 MiB): the decoder process reads it whole. */
export const THUMBNAIL_SOURCE_MAX_BYTES = 100 * 1024 * 1024;

/** A job sent to the decoder process (its file is its descriptor 4), and its answer. */
export interface ThumbnailJob {
  readonly id: number;
  readonly format: string;
  readonly box: number;
  /** The job's wall-clock limit, which its watchdog enforces too. */
  readonly timeoutMs: number;
  /** Tests of the memory cap only (`DecodeCheck`). */
  readonly check?: DecodeCheck;
  /** A region job (IIIF, T-058c2) instead of a thumbnail; `box` is then unused. */
  readonly region?: RegionJob;
  /** The image file's adjustments, done to the rendering (S-437, D-430). */
  readonly post?: PostSteps;
  /**
   * A site logo's pixels for its watermark cells (T-158d2b2b2,
   * `renderLogoPixels`) instead of a JPEG; `box` is then unused.
   */
  readonly logo?: true;
}
export type ThumbnailAnswer =
  | {
      readonly id: number;
      readonly ok: true;
      /** Empty for a logo job, which answers `pixels`. */
      readonly jpeg: Uint8Array;
      readonly pixels?: LogoPixels;
    }
  | { readonly id: number; readonly ok: false; readonly code: string };

/** The code of a failure that says nothing about the file (never remembered). */
export const TRANSIENT = "transient";

/** The argument that marks a decoder process started by `spawnDecoder` (and only it). */
export const WORKER_MARK = "oculus-thumbnail-decoder";

/** The decoder process's descriptors: the file it decodes, and the pipe its watchdog reports on. */
export const DECODER_FILE_FD = 4;
export const DECODER_MARKER_FD = 5;

/** The exit code of a decoder process its watchdog killed (where a signal can't say so). */
export const KILLED_EXIT_CODE = 137;

/**
 * A process's resident size (swap included) and its peak since last
 * reset, from Linux's /proc (bytes); `undefined` elsewhere.
 */
export function procMemory(pid: number | "self"): { rss: number; peak: number } | undefined {
  try {
    const status = readFileSync(`/proc/${String(pid)}/status`, "latin1");
    const field = (key: string): number => {
      const at = status.indexOf(`\n${key}:`);
      if (at < 0) return Number.NaN;
      return Number.parseInt(status.slice(at + key.length + 2).trimStart(), 10) * 1024;
    };
    const rss = field("VmRSS") + (field("VmSwap") || 0);
    const peak = field("VmHWM");
    // A size past the machine's memory is no reading (S-346).
    return plausibleMemory(rss) && plausibleMemory(peak) ? { rss, peak } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether a process size can be real: more than nothing, less than twice
 * the machine's memory (S-346: a host with no /proc gave tens of terabytes,
 * and the memory guard killed every image). The decoder's watchdog uses the
 * same rule.
 */
export function plausibleMemory(bytes: number, machine: number = totalmem()): boolean {
  return Number.isFinite(bytes) && bytes > 0 && bytes < Math.max(machine, 1) * 2;
}

/** Resets this process's peak resident size to its current size (Linux; else nothing). */
function resetPeak(): void {
  try {
    writeFileSync("/proc/self/clear_refs", "5");
  } catch {
    // Not Linux, or not allowed: the peak then counts from the start.
  }
}

/**
 * The decoder process's own guard (review of T-072, B1: the parent's
 * sampler stalls whenever the server's event loop is busy, and dies with
 * it): a thread of the decoder process, started before any job, that every
 * 5 ms reads the process's resident size plus swap (/proc/self/status,
 * else `process.memoryUsage.rss()`; a size past twice the machine's memory
 * is no reading, and the memory check then stands aside, S-346) and kills the whole process once it
 * has grown past `killAt` from its size when the job started (the same
 * moment the parent takes its baseline), after writing "killed <peak
 * growth>" to the marker pipe; that ends the job at its deadline
 * ("timeout"); and that kills it at once if its parent is gone (its parent
 * process ID changed, or `process.kill(parent, 0)` finds none). The decode runs on the main thread, so only another
 * thread can watch it, whatever the main thread is doing (WebAssembly
 * included).
 */
const WATCHDOG = `
const { parentPort, workerData } = require("node:worker_threads");
const { readFileSync, writeSync } = require("node:fs");
const { totalmem } = require("node:os");
const { killAt, parent, marker } = workerData;
// A size no process here can have: more than the machine's memory. A host
// with no /proc (SiteGround's) gives Node a resident size in the tens of
// terabytes, which killed every image (S-346, found on the live site): a
// reading like that is no reading, and the memory guard stands aside,
// leaving the decoders' own size limits and the heap limit.
const LIMIT = Math.max(totalmem(), 1) * 2;
const plausible = (n) => Number.isFinite(n) && n > 0 && n < LIMIT;
const field = (status, key) => {
  const at = status.indexOf("\\n" + key + ":");
  return at < 0 ? 0 : Number.parseInt(status.slice(at + key.length + 2).trimStart(), 10) * 1024 || 0;
};
const read = () => {
  let m;
  try {
    const status = readFileSync("/proc/self/status", "latin1");
    m = { now: field(status, "VmRSS") + field(status, "VmSwap"), peak: field(status, "VmHWM") };
  } catch {
    const rss = process.memoryUsage.rss();
    m = { now: rss, peak: rss };
  }
  return plausible(m.now) ? m : undefined;
};
// The baseline: its size at start-up, then (review 2) its size when the
// job starts, the same moment the parent takes its own, so both guards
// kill at the same growth. The job's deadline is enforced here too.
let base = read()?.now;
let deadline = Infinity;
parentPort.on("message", (message) => {
  base = read()?.now;
  deadline = Date.now() + message.timeoutMs;
  parentPort.postMessage("started");
});
const die = (line) => {
  try { writeSync(marker, line + "\\n"); } catch {}
  process.kill(process.pid, "SIGKILL");
};
const parentGone = () => {
  if (process.ppid !== parent) return true;
  // Where a process ID isn't reparented (Windows): is the parent still there?
  try { process.kill(parent, 0); return false; } catch (error) { return error.code === "ESRCH"; }
};
setInterval(() => {
  if (parentGone()) die("orphan");
  if (Date.now() > deadline) die("timeout");
  const m = read();
  if (m === undefined || base === undefined) return;
  if (m.now - base > killAt) die("killed " + String(Math.max(m.now, m.peak) - base));
}, 5);
`;

/** Reads the whole file on a descriptor by position (a retry's process reads it again). */
function readDescriptor(fd: number): Uint8Array {
  const size = fstatSync(fd).size;
  if (size > THUMBNAIL_SOURCE_MAX_BYTES) throw new ImageRefused("too_large");
  const bytes = new Uint8Array(size);
  let filled = 0;
  while (filled < size) {
    const read = readSync(fd, bytes, filled, size - filled, filled);
    if (read === 0) break;
    filled += read;
  }
  if (filled !== size) throw new ImageRefused("truncated");
  return bytes;
}

/**
 * The decoder process (T-072): started by `spawnDecoder` for one job. It
 * loads the decoders and warms them up, starts its watchdog, resets its
 * peak and says it is ready; then it decodes the one job it is sent, from
 * the file on its descriptor 4, and answers. Its parent kills it after the
 * answer, past the memory cap or the time limit; if its parent goes, so
 * does it.
 */
async function serve(
  send: (message: unknown) => void,
  killAt: number,
  parent: number,
): Promise<void> {
  process.on("disconnect", () => process.exit(0));
  const { Worker } = await import("node:worker_threads");
  const watchdog = new Worker(WATCHDOG, {
    eval: true,
    workerData: { killAt, parent, marker: DECODER_MARKER_FD },
  });
  watchdog.unref();
  await new Promise((resolve) => watchdog.once("online", resolve));
  // Warm-up: every decoder loaded and run once, so the baseline holds them.
  await loadWebp().catch(() => undefined);
  const tiny = jpeg.encode({ width: 8, height: 8, data: new Uint8Array(256) }, QUALITY).data;
  await renderThumbnail("image/jpeg", tiny, 160).catch(() => undefined);
  resetPeak();
  process.on("message", (job: ThumbnailJob) => {
    void (async () => {
      // The watchdog takes its baseline now and starts the job's deadline;
      // nothing is read or decoded until it says so.
      const started = new Promise((resolve) => watchdog.once("message", resolve));
      watchdog.postMessage({ timeoutMs: job.timeoutMs });
      await started;
      // The parent: from now on a death is the job's, not the start's (review 3).
      send({ started: job.id });
      let answer: ThumbnailAnswer;
      try {
        const bytes = readDescriptor(DECODER_FILE_FD);
        if (job.logo === true) {
          const pixels = await renderLogoPixels(job.format, bytes, job.check);
          answer = { id: job.id, ok: true, jpeg: new Uint8Array(0), pixels };
        } else {
          const jpegBytes =
            job.region === undefined
              ? await renderThumbnail(job.format, bytes, job.box, job.check, undefined, job.post)
              : await renderRegion(job.format, bytes, job.region, job.check, undefined, job.post);
          answer = { id: job.id, ok: true, jpeg: jpegBytes };
        }
      } catch (error) {
        // A refusal is the same every time; a failed allocation may pass.
        answer = {
          id: job.id,
          ok: false,
          code:
            error instanceof ImageRefused ? error.message : transient(error) ? TRANSIENT : "decode",
        };
      }
      send(answer);
    })();
  });
  send({ ready: true });
}

/**
 * Starts a decoder process for one job on the file open on `fd` (T-072):
 * this very file, run by the same Node.js with heap flags and an empty
 * environment (none of the server's variables, no NODE_OPTIONS), its
 * output discarded; the file on its descriptor 4 (it reads it itself, so
 * no bytes are copied over IPC), its watchdog's pipe on descriptor 5.
 */
export function spawnDecoder(options: {
  readonly fd: number;
  readonly killAt: number;
  readonly heapMiB: number;
}): ChildProcess {
  const root = process.env.SystemRoot;
  return spawn(
    process.execPath,
    [
      `--max-old-space-size=${String(options.heapMiB)}`,
      "--max-semi-space-size=16",
      fileURLToPath(import.meta.url),
      WORKER_MARK,
      String(options.killAt),
      String(process.pid),
    ],
    {
      stdio: ["ignore", "ignore", "ignore", "ipc", options.fd, "pipe"],
      serialization: "advanced",
      env: root === undefined ? {} : { SystemRoot: root },
      windowsHide: true,
    },
  );
}

if (process.argv[2] === WORKER_MARK && typeof process.send === "function") {
  const send = process.send.bind(process);
  void serve(
    (message) => send(message),
    Number(process.argv[3] ?? 0) || DECODE_MEMORY_CAP_BYTES - KILL_HEADROOM_BYTES,
    Number(process.argv[4] ?? 0),
  );
}
