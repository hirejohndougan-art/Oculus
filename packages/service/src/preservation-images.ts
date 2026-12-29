/**
 * Preservation copies' images (T-144b4, D-546): reads the at-risk image
 * formats Oculus can read with its own code, and writes a baseline TIFF
 * (TIFF 6.0, Part 1: baseline; uncompressed, one image, 8 bits a sample),
 * the copy John chose (answer 5: baseline TIFF only). Loaded only by the
 * background pass, never at start-up.
 *
 * **What it reads.** Each reader is strict and bounded: every length, offset
 * and count is checked against the bytes before anything is read, the image
 * size is checked against `COPY_LIMITS` before any pixel buffer is made, and
 * anything malformed is `damaged`, never guessed at.
 * - **BMP** (Windows bitmap, versions 2 to 5): 1, 4 and 8 bits with a
 *   palette, RLE8 and RLE4, 16 and 32 bits with or without bit fields, 24
 *   bits; an alpha channel only where bit fields name one. A colour channel
 *   of more than 8 bits (10-bit fields) is `unsupported` rather than cut.
 *   An embedded colour profile (version 5) is not carried over.
 * - **ICO and CUR**: the largest image (then the deepest), a bitmap with its
 *   AND mask as transparency, or an embedded PNG (pngjs, MIT, as the
 *   thumbnails, at most 1,024 pixels a side).
 * - **Photoshop** (PSD and PSB): the merged image Photoshop saves beside
 *   the layers, raw or RLE (PackBits), 8-bit greyscale, indexed and RGB, and
 *   1-bit bitmap; extra channels (saved selections, spot colours) are left
 *   out. CMYK, Lab, duotone, multichannel and 16- or 32-bit images are
 *   `unsupported`: a baseline TIFF can't hold them without changing them.
 * Everything else (HEIF, DjVu…) is `unsupported`.
 *
 * **What it writes.** Little-endian, the image data first in strips of about
 * 64 KiB, then one IFD with baseline fields only, in ascending order, every
 * offset on a word boundary: greyscale (BlackIsZero) or RGB, with an
 * unassociated alpha channel (ExtraSamples 2) only when some pixel isn't
 * opaque; the resolution the original stated (pixels per centimetre or per
 * inch), else "no absolute unit" at 1:1 rather than an invented one. The
 * same pixels always give the same bytes (no date is written).
 */
import { createRequire } from "node:module";

/** The copier's name and version, as written in the copy and its history. Raise it when it reads more. */
export const PRESERVATION_COPIER = "oculus-tiff 1";

/** The most an original or its copy may be (memory on shared hosting, S-188). */
export const COPY_LIMITS = Object.freeze({
  /** The most pixels (width × height): 16 megapixels. */
  maxPixels: 16_000_000,
  /** The longest side. */
  maxSide: 30_000,
  /** The largest original read. */
  maxSourceBytes: 128 * 1024 * 1024,
});

/** The media types (as the format pass names them, T-144b1) a copy may be made from. */
export const COPYABLE_TYPES: ReadonlySet<string> = new Set([
  "image/bmp",
  "image/vnd.microsoft.icon",
  "image/vnd.adobe.photoshop",
]);

/** Pixels, row by row, 8 bits a sample: grey, grey + alpha, RGB or RGBA. */
export interface CopyImage {
  readonly width: number;
  readonly height: number;
  readonly channels: 1 | 2 | 3 | 4;
  readonly data: Uint8Array;
  /** What the original held that the copy can't (said in the copy's history note). */
  readonly leftOut?: readonly string[];
  /** The resolution the original stated, if any. */
  readonly resolution?: {
    readonly unit: "inch" | "centimeter";
    /** As a fraction, so nothing is rounded: [numerator, denominator]. */
    readonly x: readonly [number, number];
    readonly y: readonly [number, number];
  };
  /** How the pixels are to be turned to be seen upright, as EXIF and TIFF say it (2 to 8; S-1664). */
  readonly orientation?: number;
}

export type CopyRefusal = "unsupported" | "too_large" | "damaged";

export type DecodeOutcome =
  | { readonly ok: true; readonly image: CopyImage; readonly from: string }
  | { readonly ok: false; readonly reason: CopyRefusal; readonly detail: string };

export interface ImageLimits {
  readonly maxPixels: number;
  readonly maxSide: number;
}

class Refused extends Error {
  constructor(
    readonly reason: CopyRefusal,
    detail: string,
  ) {
    super(detail);
  }
}

const damaged = (detail: string): never => {
  throw new Refused("damaged", detail);
};
const unsupported = (detail: string): never => {
  throw new Refused("unsupported", detail);
};

const u16le = (b: Uint8Array, i: number): number => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
const u32le = (b: Uint8Array, i: number): number => (u16le(b, i) + u16le(b, i + 2) * 0x10000) >>> 0;
const i32le = (b: Uint8Array, i: number): number => u32le(b, i) | 0;
const u16be = (b: Uint8Array, i: number): number => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u32be = (b: Uint8Array, i: number): number => (u16be(b, i) * 0x10000 + u16be(b, i + 2)) >>> 0;

function need(b: Uint8Array, end: number, what: string): void {
  if (!Number.isSafeInteger(end) || end > b.length)
    damaged(`${what} runs past the end of the file`);
}

function checkSize(width: number, height: number, limits: ImageLimits): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    damaged("the image has no size");
  }
  if (width > limits.maxSide || height > limits.maxSide || width * height > limits.maxPixels) {
    throw new Refused(
      "too_large",
      `${String(width)} × ${String(height)} pixels is past the copy limit (${String(limits.maxPixels)} pixels, ${String(limits.maxSide)} a side)`,
    );
  }
}

/** Reads an original for its copy; never throws. */
export function decodeForCopy(
  bytes: Uint8Array,
  mediaType: string,
  limits: ImageLimits = COPY_LIMITS,
): DecodeOutcome {
  try {
    if (mediaType === "image/bmp" && bytes[0] === 0x42 && bytes[1] === 0x4d) {
      return { ok: true, image: decodeBmp(bytes, limits), from: "BMP" };
    }
    if (mediaType === "image/vnd.microsoft.icon") {
      return { ok: true, image: decodeIco(bytes, limits), from: "ICO" };
    }
    if (
      mediaType === "image/vnd.adobe.photoshop" &&
      String.fromCharCode(...bytes.subarray(0, 4)) === "8BPS"
    ) {
      return { ok: true, image: decodePsd(bytes, limits), from: "PSD" };
    }
    if (COPYABLE_TYPES.has(mediaType)) damaged("the file doesn't start as its format does");
    return { ok: false, reason: "unsupported", detail: `Oculus can't read ${mediaType} images` };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.reason, detail: error.message };
    if (error instanceof RangeError) {
      return { ok: false, reason: "damaged", detail: "the image couldn't be read" };
    }
    return { ok: false, reason: "damaged", detail: "the image couldn't be read" };
  }
}

// ---------------------------------------------------------------- BMP

interface Field {
  readonly mask: number;
  readonly shift: number;
  readonly bits: number;
}

function field(mask: number, what: string, bpp = 32): Field {
  const m = mask >>> 0;
  if (bpp < 32 && m >>> bpp !== 0) damaged(`the ${what} bit field is wider than a pixel`);
  if (m === 0) return { mask: 0, shift: 0, bits: 0 };
  let shift = 0;
  while (((m >>> shift) & 1) === 0) shift++;
  let bits = 0;
  while (shift + bits < 32 && ((m >>> (shift + bits)) & 1) === 1) bits++;
  if (shift + bits < 32 && m >>> (shift + bits) !== 0) damaged(`the ${what} bit field has gaps`);
  if (bits > 8)
    unsupported(`a ${what} channel of ${String(bits)} bits doesn't fit a baseline TIFF`);
  return { mask: m, shift, bits };
}

/** A channel widened to 8 bits by repeating its bits (5-bit 31 is 255, 3 is 24), as readers do. */
function scaled(value: number, f: Field): number {
  if (f.bits === 0) return 0;
  const v = (value & f.mask) >>> f.shift;
  let out = 0;
  for (let at = 8 - f.bits; at > -f.bits; at -= f.bits) out |= at >= 0 ? v << at : v >> -at;
  return out & 0xff;
}

interface DibOptions {
  /** Where the header starts. */
  readonly at: number;
  /** Where the pixels start; undefined: right after the header and palette (an icon's). */
  readonly pixelsAt?: number;
  /** An icon's bitmap: half its stated height, then the AND mask. */
  readonly icon: boolean;
}

function decodeBmp(b: Uint8Array, limits: ImageLimits): CopyImage {
  need(b, 26, "the header");
  const pixelsAt = u32le(b, 10);
  return decodeDib(b, limits, { at: 14, pixelsAt, icon: false });
}

function decodeDib(b: Uint8Array, limits: ImageLimits, o: DibOptions): CopyImage {
  const at = o.at;
  need(b, at + 4, "the header");
  const size = u32le(b, at);
  if (![12, 40, 52, 56, 108, 124].includes(size))
    unsupported(`a ${String(size)}-byte bitmap header`);
  need(b, at + size, "the header");
  let width: number;
  let stated: number;
  let bpp: number;
  let compression = 0;
  let paletteCount = 0;
  let paletteEntry = 4;
  let xppm = 0;
  let yppm = 0;
  if (size === 12) {
    width = u16le(b, at + 4);
    stated = u16le(b, at + 6);
    if (u16le(b, at + 8) !== 1) damaged("the bitmap has more than one plane");
    bpp = u16le(b, at + 10);
    paletteEntry = 3;
  } else {
    width = i32le(b, at + 4);
    stated = i32le(b, at + 8);
    if (u16le(b, at + 12) !== 1) damaged("the bitmap has more than one plane");
    bpp = u16le(b, at + 14);
    compression = u32le(b, at + 16);
    xppm = i32le(b, at + 24);
    yppm = i32le(b, at + 28);
    paletteCount = u32le(b, at + 32);
  }
  if (width < 1) damaged("the image has no width");
  if (stated === 0) damaged("the image has no height");
  const topDown = stated < 0;
  if (topDown && o.icon) damaged("an icon's bitmap is stored bottom up");
  let height = Math.abs(stated);
  if (o.icon) {
    if (height % 2 !== 0) damaged("an icon's bitmap holds its image and its mask");
    height /= 2;
  }
  if (![1, 4, 8, 16, 24, 32].includes(bpp)) unsupported(`${String(bpp)} bits a pixel`);
  // 0 RGB, 1 RLE8, 2 RLE4, 3 bit fields, 6 bit fields with alpha.
  if (compression === 1 && bpp !== 8) damaged("RLE8 is for 8-bit bitmaps");
  if (compression === 2 && bpp !== 4) damaged("RLE4 is for 4-bit bitmaps");
  if ((compression === 3 || compression === 6) && bpp !== 16 && bpp !== 32) {
    damaged("bit fields are for 16- and 32-bit bitmaps");
  }
  if (![0, 1, 2, 3, 6].includes(compression)) {
    unsupported(
      compression === 4 || compression === 5
        ? "a bitmap holding a JPEG or PNG"
        : "this bitmap compression",
    );
  }
  if ((compression === 1 || compression === 2) && (topDown || o.icon)) {
    damaged("a compressed bitmap is stored bottom up");
  }
  checkSize(width, height, limits);

  // Bit fields: inside a version 3 to 5 header, else just after a version 1 header.
  let after = at + size;
  let red: Field | undefined;
  let green: Field | undefined;
  let blue: Field | undefined;
  let alpha: Field = { mask: 0, shift: 0, bits: 0 };
  if (compression === 3 || compression === 6) {
    let masksAt = at + 40;
    if (size === 40) {
      need(b, after + (compression === 6 ? 16 : 12), "the bit fields");
      masksAt = after;
      after += compression === 6 ? 16 : 12;
    }
    red = field(u32le(b, masksAt), "red", bpp);
    green = field(u32le(b, masksAt + 4), "green", bpp);
    blue = field(u32le(b, masksAt + 8), "blue", bpp);
    if (compression === 6 || size >= 56) alpha = field(u32le(b, masksAt + 12), "alpha", bpp);
    if (red.bits === 0 || green.bits === 0 || blue.bits === 0) damaged("a colour has no bits");
    const masks = [red.mask, green.mask, blue.mask, alpha.mask];
    for (let i = 0; i < masks.length; i++) {
      for (let k = i + 1; k < masks.length; k++) {
        if (((masks[i] ?? 0) & (masks[k] ?? 0)) !== 0) damaged("two bit fields overlap");
      }
    }
  } else if (o.icon && bpp === 32) {
    // An icon's 32-bit bitmap: B, G, R and alpha.
    red = field(0x00ff0000, "red");
    green = field(0x0000ff00, "green");
    blue = field(0x000000ff, "blue");
    alpha = field(0xff000000, "alpha");
  } else if (bpp === 16) {
    red = field(0x7c00, "red");
    green = field(0x03e0, "green");
    blue = field(0x001f, "blue");
  }

  let palette: Uint8Array | undefined;
  if (bpp <= 8) {
    const most = 2 ** bpp;
    const count = paletteCount === 0 ? most : paletteCount;
    if (count > most) damaged("the palette is larger than its bits allow");
    need(b, after + count * paletteEntry, "the palette");
    palette = new Uint8Array(count * 3);
    for (let i = 0; i < count; i++) {
      const p = after + i * paletteEntry;
      palette[i * 3] = b[p + 2] ?? 0;
      palette[i * 3 + 1] = b[p + 1] ?? 0;
      palette[i * 3 + 2] = b[p] ?? 0;
    }
    after += count * paletteEntry;
  } else if (paletteCount > 0 && size > 12) {
    // An optional palette for display only: skipped.
    if (paletteCount > 256) damaged("the palette is too large");
    after += paletteCount * 4;
  }
  const start = o.pixelsAt ?? after;
  if (start < after || start > b.length) damaged("the pixels start inside the header");

  const hasAlpha = alpha.bits > 0;
  const channels = hasAlpha ? 4 : 3;
  const out = new Uint8Array(width * height * channels);
  if (hasAlpha) out.fill(255);
  // RLE leaves some pixels unwritten (a jump, an early end of line): they
  // are the palette's first colour, as readers draw them.
  if ((compression === 1 || compression === 2) && palette !== undefined) {
    for (let i = 0; i < width * height; i++) {
      out[i * channels] = palette[0] ?? 0;
      out[i * channels + 1] = palette[1] ?? 0;
      out[i * channels + 2] = palette[2] ?? 0;
    }
  }
  const stride = Math.floor((bpp * width + 31) / 32) * 4;

  const put = (x: number, y: number, index: number): void => {
    if (palette === undefined) return;
    if (index * 3 + 2 >= palette.length) damaged("a pixel names a colour the palette lacks");
    const o2 = (y * width + x) * channels;
    out[o2] = palette[index * 3] ?? 0;
    out[o2 + 1] = palette[index * 3 + 1] ?? 0;
    out[o2 + 2] = palette[index * 3 + 2] ?? 0;
  };

  let end: number;
  if (compression === 1 || compression === 2) {
    end = readRle(b, start, width, height, bpp, (x, row, index) => {
      put(x, height - 1 - row, index);
    });
  } else {
    end = start + stride * height;
    need(b, end, "the pixels");
    for (let row = 0; row < height; row++) {
      const y = topDown ? row : height - 1 - row;
      const r = start + row * stride;
      for (let x = 0; x < width; x++) {
        if (bpp <= 8) {
          const bit = x * bpp;
          const byte = b[r + (bit >> 3)] ?? 0;
          const index = (byte >> (8 - bpp - (bit & 7))) & (2 ** bpp - 1);
          put(x, y, index);
          continue;
        }
        const o2 = (y * width + x) * channels;
        if (bpp === 24) {
          const p = r + x * 3;
          out[o2] = b[p + 2] ?? 0;
          out[o2 + 1] = b[p + 1] ?? 0;
          out[o2 + 2] = b[p] ?? 0;
          continue;
        }
        const value = bpp === 16 ? u16le(b, r + x * 2) : u32le(b, r + x * 4);
        if (red === undefined || green === undefined || blue === undefined) {
          // 32 bits, no bit fields: B, G, R and a byte Windows ignores.
          const p = r + x * 4;
          out[o2] = b[p + 2] ?? 0;
          out[o2 + 1] = b[p + 1] ?? 0;
          out[o2 + 2] = b[p] ?? 0;
          continue;
        }
        out[o2] = scaled(value, red);
        out[o2 + 1] = scaled(value, green);
        out[o2 + 2] = scaled(value, blue);
        if (hasAlpha) out[o2 + 3] = scaled(value, alpha);
      }
    }
  }

  let image: CopyImage = { width, height, channels, data: out };
  if (hasAlpha && allZeroAlpha(out)) image = dropAlpha(image);
  if (o.icon) image = applyAndMask(b, end, image, image.channels === 4);
  // A version 5 header may embed or link a colour profile (CSType
  // PROFILE_EMBEDDED or PROFILE_LINKED): the copy doesn't carry it.
  if (size === 124) {
    const cs = u32le(b, at + 56);
    if (cs === 0x4d424544 || cs === 0x4c494e4b)
      image = { ...image, leftOut: ["its colour profile"] };
  }
  if (xppm > 0 && yppm > 0) {
    image = {
      ...image,
      resolution: { unit: "centimeter", x: [xppm, 100], y: [yppm, 100] },
    };
  }
  return image;
}

/** RLE8 and RLE4 (bottom-up rows), every run checked; returns where the data ended. */
function readRle(
  b: Uint8Array,
  start: number,
  width: number,
  height: number,
  bpp: number,
  put: (x: number, row: number, index: number) => void,
): number {
  let p = start;
  let x = 0;
  let row = 0;
  const at = (n: number): number => {
    need(b, p + n, "the compressed pixels");
    return b[p + n - 1] ?? 0;
  };
  for (;;) {
    const count = at(1);
    const value = at(2);
    p += 2;
    if (count > 0) {
      // Pixels past the row's end (some writers pad a row to an even width) are dropped.
      for (let i = 0; i < count; i++) {
        const index = bpp === 8 ? value : i % 2 === 0 ? value >> 4 : value & 0x0f;
        if (x < width && row < height) put(x, row, index);
        x++;
      }
      continue;
    }
    if (value === 0) {
      x = 0;
      row++;
      continue;
    }
    if (value === 1) return p;
    if (value === 2) {
      const dx = at(1);
      const dy = at(2);
      p += 2;
      x += dx;
      row += dy;
      continue;
    }
    // Absolute: `value` pixels as they are, padded to a 16-bit boundary.
    const bytes = bpp === 8 ? value : Math.ceil(value / 2);
    need(b, p + bytes, "the compressed pixels");
    for (let i = 0; i < value; i++) {
      const byte = b[p + (bpp === 8 ? i : i >> 1)] ?? 0;
      const index = bpp === 8 ? byte : i % 2 === 0 ? byte >> 4 : byte & 0x0f;
      if (x < width && row < height) put(x, row, index);
      x++;
    }
    p += bytes + (bytes % 2);
  }
}

function allZeroAlpha(data: Uint8Array): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return false;
  return true;
}

function dropAlpha(image: CopyImage): CopyImage {
  const n = image.width * image.height;
  const rgb = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    rgb[i * 3] = image.data[i * 4] ?? 0;
    rgb[i * 3 + 1] = image.data[i * 4 + 1] ?? 0;
    rgb[i * 3 + 2] = image.data[i * 4 + 2] ?? 0;
  }
  return { ...image, channels: 3, data: rgb };
}

/** An icon's AND mask (1 = transparent), after its colour bitmap; kept alpha wins. */
function applyAndMask(b: Uint8Array, at: number, image: CopyImage, keepAlpha: boolean): CopyImage {
  if (keepAlpha) return image;
  const { width, height } = image;
  const stride = Math.floor((width + 31) / 32) * 4;
  // Some writers leave the mask out of 32-bit icons: then all is opaque.
  if (at + stride * height > b.length) return image;
  const rgba = new Uint8Array(width * height * 4);
  let transparent = false;
  for (let row = 0; row < height; row++) {
    const y = height - 1 - row;
    for (let x = 0; x < width; x++) {
      const bit = ((b[at + row * stride + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
      const i = y * width + x;
      rgba[i * 4] = image.data[i * 3] ?? 0;
      rgba[i * 4 + 1] = image.data[i * 3 + 1] ?? 0;
      rgba[i * 4 + 2] = image.data[i * 3 + 2] ?? 0;
      rgba[i * 4 + 3] = bit === 1 ? 0 : 255;
      if (bit === 1) transparent = true;
    }
  }
  return transparent ? { ...image, channels: 4, data: rgba } : image;
}

// ---------------------------------------------------------------- ICO

/** An embedded PNG's largest side. */
const ICON_PNG_MAX_SIDE = 1024;

let pngReader:
  | ((
      data: Buffer,
      options: { checkCRC: boolean },
    ) => {
      width: number;
      height: number;
      data: Buffer;
    })
  | undefined;

function readPng(data: Buffer): { width: number; height: number; data: Buffer } {
  if (pngReader === undefined) {
    const pngjs = createRequire(import.meta.url)("pngjs") as {
      PNG: { sync: { read: NonNullable<typeof pngReader> } };
    };
    pngReader = pngjs.PNG.sync.read;
  }
  return pngReader(data, { checkCRC: true });
}

function decodeIco(b: Uint8Array, limits: ImageLimits): CopyImage {
  need(b, 6, "the header");
  const type = u16le(b, 2);
  const count = u16le(b, 4);
  if (u16le(b, 0) !== 0 || (type !== 1 && type !== 2) || count === 0) damaged("not an icon file");
  need(b, 6 + count * 16, "the icon directory");
  let best: { w: number; h: number; bpp: number; size: number; offset: number } | undefined;
  for (let i = 0; i < count; i++) {
    const e = 6 + i * 16;
    const w = (b[e] ?? 0) === 0 ? 256 : (b[e] ?? 0);
    const h = (b[e + 1] ?? 0) === 0 ? 256 : (b[e + 1] ?? 0);
    const bpp = type === 1 ? u16le(b, e + 6) : 0;
    const size = u32le(b, e + 8);
    const offset = u32le(b, e + 12);
    if (size < 1 || offset < 6 + count * 16) damaged("an icon image starts inside the directory");
    need(b, offset + size, "an icon image");
    if (
      best === undefined ||
      w * h > best.w * best.h ||
      (w * h === best.w * best.h && bpp > best.bpp)
    ) {
      best = { w, h, bpp, size, offset };
    }
  }
  if (best === undefined) return damaged("the icon holds no image");
  const data = b.subarray(best.offset, best.offset + best.size);
  if (
    data.length >= 24 &&
    data[0] === 0x89 &&
    String.fromCharCode(...data.subarray(1, 4)) === "PNG" &&
    String.fromCharCode(...data.subarray(12, 16)) === "IHDR"
  ) {
    const width = u32be(data, 16);
    const height = u32be(data, 20);
    checkSize(width, height, {
      maxPixels: limits.maxPixels,
      maxSide: Math.min(limits.maxSide, ICON_PNG_MAX_SIDE),
    });
    let png: { width: number; height: number; data: Buffer };
    try {
      png = readPng(Buffer.from(data));
    } catch {
      return damaged("the icon's PNG couldn't be read");
    }
    if (png.width !== width || png.height !== height) damaged("the icon's PNG changed its size");
    const rgba = new Uint8Array(png.data.buffer, png.data.byteOffset, width * height * 4);
    const image: CopyImage = { width, height, channels: 4, data: Uint8Array.from(rgba) };
    return opaque(image) ? dropAlpha(image) : image;
  }
  return decodeDib(data, limits, { at: 0, icon: true });
}

function opaque(image: CopyImage): boolean {
  if (image.channels !== 4) return true;
  for (let i = 3; i < image.data.length; i += 4) if (image.data[i] !== 255) return false;
  return true;
}

// ---------------------------------------------------------------- PSD

function decodePsd(b: Uint8Array, limits: ImageLimits): CopyImage {
  need(b, 26, "the header");
  const version = u16be(b, 4);
  if (version !== 1 && version !== 2) damaged("not a Photoshop version this reads");
  const big = version === 2;
  const channels = u16be(b, 12);
  const height = u32be(b, 14);
  const width = u32be(b, 18);
  const depth = u16be(b, 22);
  const mode = u16be(b, 24);
  if (channels < 1 || channels > 56) damaged("a Photoshop file has 1 to 56 channels");
  const most = big ? 300_000 : 30_000;
  if (width > most || height > most) damaged("the image is larger than its format allows");
  const modes: Record<number, string> = {
    0: "bitmap",
    1: "greyscale",
    2: "indexed",
    3: "RGB",
    4: "CMYK",
    7: "multichannel",
    8: "duotone",
    9: "Lab",
  };
  const name = modes[mode];
  if (name === undefined) damaged("an unknown colour mode");
  if (!(mode === 0 && depth === 1) && !([1, 2, 3].includes(mode) && depth === 8)) {
    unsupported(
      `a ${String(depth)}-bit ${name ?? ""} Photoshop image doesn't fit a baseline TIFF unchanged`,
    );
  }
  const base = mode === 3 ? 3 : 1;
  if (channels < base) damaged("the image lacks its colour channels");
  checkSize(width, height, limits);

  let p = 26;
  need(b, p + 4, "the colour mode data");
  const modeLength = u32be(b, p);
  p += 4;
  need(b, p + modeLength, "the colour mode data");
  let palette: Uint8Array | undefined;
  if (mode === 2) {
    if (modeLength < 768) damaged("an indexed image lacks its palette");
    palette = b.subarray(p, p + 768);
  }
  p += modeLength;

  need(b, p + 4, "the image resources");
  const resourcesLength = u32be(b, p);
  p += 4;
  need(b, p + resourcesLength, "the image resources");
  const resolution = psdResolution(b, p, p + resourcesLength);
  p += resourcesLength;

  // Layers and masks: skipped whole; the merged image follows.
  if (big) {
    need(b, p + 8, "the layer data");
    const high = u32be(b, p);
    const low = u32be(b, p + 4);
    const length = high * 0x1_0000_0000 + low;
    p += 8;
    need(b, p + length, "the layer data");
    p += length;
  } else {
    need(b, p + 4, "the layer data");
    const length = u32be(b, p);
    p += 4;
    need(b, p + length, "the layer data");
    p += length;
  }

  need(b, p + 2, "the merged image");
  const compression = u16be(b, p);
  p += 2;
  const rowBytes = depth === 1 ? Math.ceil(width / 8) : width;
  // Each row of each colour channel is read (or unpacked into one row's
  // buffer) and written straight into the interleaved pixels: no whole
  // planes are held (memory on shared hosting, independent review).
  const pal = mode === 2 ? (palette ?? damaged("no palette")) : undefined;
  const outChannels = mode === 3 || mode === 2 ? 3 : 1;
  const out = new Uint8Array(width * height * outChannels);
  const rowBuf = new Uint8Array(rowBytes);
  const write = (c: number, y: number, row: Uint8Array): void => {
    const o = y * width * outChannels;
    if (mode === 0) {
      for (let x = 0; x < width; x++) {
        const bit = ((row[x >> 3] ?? 0) >> (7 - (x & 7))) & 1;
        out[o + x] = bit === 1 ? 0 : 255;
      }
    } else if (mode === 1) {
      out.set(row.subarray(0, width), o);
    } else if (pal !== undefined) {
      for (let x = 0; x < width; x++) {
        const index = row[x] ?? 0;
        out[o + x * 3] = pal[index] ?? 0;
        out[o + x * 3 + 1] = pal[256 + index] ?? 0;
        out[o + x * 3 + 2] = pal[512 + index] ?? 0;
      }
    } else {
      for (let x = 0; x < width; x++) out[o + x * 3 + c] = row[x] ?? 0;
    }
  };
  if (compression === 0) {
    need(b, p + rowBytes * height * base, "the merged image");
    for (let c = 0; c < base; c++) {
      for (let y = 0; y < height; y++) {
        const at = p + (c * height + y) * rowBytes;
        write(c, y, b.subarray(at, at + rowBytes));
      }
    }
  } else if (compression === 1) {
    const each = big ? 4 : 2;
    const rows = channels * height;
    need(b, p + rows * each, "the merged image's row lengths");
    let data = p + rows * each;
    for (let c = 0; c < base; c++) {
      for (let y = 0; y < height; y++) {
        const i = c * height + y;
        const length = big ? u32be(b, p + i * 4) : u16be(b, p + i * 2);
        need(b, data + length, "the merged image");
        unpackBits(b, data, data + length, rowBuf, 0, rowBytes);
        data += length;
        write(c, y, rowBuf);
      }
    }
  } else {
    unsupported("a merged image compressed with ZIP");
  }
  const image: CopyImage = { width, height, channels: outChannels, data: out };
  const leftOut =
    channels > base
      ? [
          `${String(channels - base)} extra channel${channels - base === 1 ? "" : "s"} (transparency, saved selections or spot colours)`,
        ]
      : [];
  return withResolution(leftOut.length > 0 ? { ...image, leftOut } : image, resolution);
}

function withResolution(image: CopyImage, resolution: CopyImage["resolution"]): CopyImage {
  return resolution === undefined ? image : { ...image, resolution };
}

/** PackBits into exactly `length` bytes of `out` at `at`, using exactly the bytes from `p` to `end`. */
function unpackBits(
  b: Uint8Array,
  p: number,
  end: number,
  out: Uint8Array,
  at: number,
  length: number,
): void {
  let o = 0;
  while (p < end) {
    const h = b[p++] ?? 0;
    if (h < 128) {
      const n = h + 1;
      if (p + n > end || o + n > length) damaged("a literal run goes past the row");
      out.set(b.subarray(p, p + n), at + o);
      p += n;
      o += n;
    } else if (h > 128) {
      const n = 257 - h;
      if (p >= end || o + n > length) damaged("a repeat goes past the row");
      out.fill(b[p++] ?? 0, at + o, at + o + n);
      o += n;
    }
  }
  if (o !== length) damaged("a row is short");
}

/** ResolutionInfo (resource 0x03ED): pixels per inch or per centimetre, 16.16 fixed. */
function psdResolution(b: Uint8Array, start: number, end: number): CopyImage["resolution"] {
  let p = start;
  while (p + 12 <= end) {
    if (String.fromCharCode(...b.subarray(p, p + 4)) !== "8BIM") return undefined;
    const id = u16be(b, p + 4);
    const nameLength = b[p + 6] ?? 0;
    const nameBytes = 1 + nameLength + ((1 + nameLength) % 2);
    const sizeAt = p + 6 + nameBytes;
    if (sizeAt + 4 > end) return undefined;
    const size = u32be(b, sizeAt);
    const data = sizeAt + 4;
    if (data + size > end) return undefined;
    if (id === 0x03ed && size >= 16) {
      const h = u32be(b, data);
      const hUnit = u16be(b, data + 4);
      const v = u32be(b, data + 8);
      const vUnit = u16be(b, data + 12);
      // hRes and vRes are always pixels per inch; the units are only how
      // Photoshop shows them (independent review).
      if (h === 0 || v === 0 || hUnit < 1 || hUnit > 2 || vUnit < 1 || vUnit > 2) {
        return undefined;
      }
      return { unit: "inch", x: lowest(h, 65536), y: lowest(v, 65536) };
    }
    p = data + size + (size % 2);
  }
  return undefined;
}

function lowest(n: number, d: number): [number, number] {
  let a = n;
  let b = d;
  while (b !== 0) [a, b] = [b, a % b];
  return [n / a, d / a];
}

// ---------------------------------------------------------------- TIFF

/** About this many bytes a strip (TIFF 6.0 suggests 8 KiB; larger strips mean a shorter IFD). */
const STRIP_BYTES = 64 * 1024;
const SOFTWARE = `Oculus (${PRESERVATION_COPIER})`;

const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;
const ASCII = 2;

/** A baseline TIFF of the image; alpha only when some pixel isn't opaque. */
export function baselineTiff(input: CopyImage): Uint8Array {
  let image = input;
  if ((image.channels === 4 || image.channels === 2) && opaqueAny(image)) {
    image = withoutAlpha(image);
  }
  const { width, height, channels, data } = image;
  if (data.length !== width * height * channels) throw new RangeError("The pixels don't fit.");
  const rowBytes = width * channels;
  let rowsPerStrip = Math.max(1, Math.min(height, Math.floor(STRIP_BYTES / rowBytes)));
  // Every strip starts on a word boundary: an odd row length takes an even row count.
  if (rowBytes % 2 === 1 && rowsPerStrip < height && rowsPerStrip % 2 === 1) {
    rowsPerStrip = rowsPerStrip === 1 ? 2 : rowsPerStrip - 1;
  }
  const strips = Math.ceil(height / rowsPerStrip);
  const pixelsAt = 8;
  const pixelsEnd = pixelsAt + data.length;
  const ifdAt = pixelsEnd + (pixelsEnd % 2);

  const colour = channels >= 3;
  const extra = channels === 2 || channels === 4 ? 1 : 0;
  const resolution = image.resolution;
  const [xr, yr, unit] =
    resolution === undefined
      ? ([[1, 1], [1, 1], 1] as const)
      : ([resolution.x, resolution.y, resolution.unit === "inch" ? 2 : 3] as const);

  interface Entry {
    tag: number;
    type: number;
    values: readonly number[] | string;
  }
  const offsets: number[] = [];
  const counts: number[] = [];
  for (let s = 0; s < strips; s++) {
    const rows = Math.min(rowsPerStrip, height - s * rowsPerStrip);
    offsets.push(pixelsAt + s * rowsPerStrip * rowBytes);
    counts.push(rows * rowBytes);
  }
  const entries: Entry[] = [
    { tag: 254, type: LONG, values: [0] },
    { tag: 256, type: LONG, values: [width] },
    { tag: 257, type: LONG, values: [height] },
    { tag: 258, type: SHORT, values: new Array<number>(channels).fill(8) },
    { tag: 259, type: SHORT, values: [1] },
    { tag: 262, type: SHORT, values: [colour ? 2 : 1] },
    { tag: 273, type: LONG, values: offsets },
    ...(image.orientation === undefined
      ? []
      : [{ tag: 274, type: SHORT, values: [image.orientation] }]),
    { tag: 277, type: SHORT, values: [channels] },
    { tag: 278, type: LONG, values: [rowsPerStrip] },
    { tag: 279, type: LONG, values: counts },
    { tag: 282, type: RATIONAL, values: [xr[0], xr[1]] },
    { tag: 283, type: RATIONAL, values: [yr[0], yr[1]] },
    { tag: 284, type: SHORT, values: [1] },
    { tag: 296, type: SHORT, values: [unit] },
    { tag: 305, type: ASCII, values: `${SOFTWARE}\0` },
  ];
  if (extra === 1) entries.push({ tag: 338, type: SHORT, values: [2] });

  const sizeOf = (e: Entry): number =>
    typeof e.values === "string"
      ? e.values.length
      : e.type === SHORT
        ? e.values.length * 2
        : e.type === LONG
          ? e.values.length * 4
          : (e.values.length / 2) * 8;
  const ifdBytes = 2 + entries.length * 12 + 4;
  let spill = ifdAt + ifdBytes;
  const placed = entries.map((e) => {
    const bytes = sizeOf(e);
    if (bytes <= 4) return { e, at: -1 };
    const at = spill;
    spill += bytes + (bytes % 2);
    return { e, at };
  });
  const total = spill;
  if (total > 0xffff_ffff) throw new RangeError("Too large for a TIFF.");
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out[0] = 0x49;
  out[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdAt, true);
  out.set(data, pixelsAt);
  view.setUint16(ifdAt, entries.length, true);
  const write = (e: Entry, at: number): void => {
    if (typeof e.values === "string") {
      for (let i = 0; i < e.values.length; i++) out[at + i] = e.values.charCodeAt(i);
      return;
    }
    e.values.forEach((v, i) => {
      if (e.type === SHORT) view.setUint16(at + i * 2, v, true);
      else view.setUint32(at + i * 4, v, true);
    });
  };
  placed.forEach(({ e, at }, i) => {
    const entry = ifdAt + 2 + i * 12;
    view.setUint16(entry, e.tag, true);
    view.setUint16(entry + 2, e.type, true);
    const count =
      typeof e.values === "string"
        ? e.values.length
        : e.type === RATIONAL
          ? e.values.length / 2
          : e.values.length;
    view.setUint32(entry + 4, count, true);
    if (at === -1) write(e, entry + 8);
    else {
      view.setUint32(entry + 8, at, true);
      write(e, at);
    }
  });
  view.setUint32(ifdAt + 2 + entries.length * 12, 0, true);
  return out;
}

function opaqueAny(image: CopyImage): boolean {
  const step = image.channels;
  for (let i = step - 1; i < image.data.length; i += step) if (image.data[i] !== 255) return false;
  return true;
}

function withoutAlpha(image: CopyImage): CopyImage {
  const keep = image.channels - 1;
  const n = image.width * image.height;
  const out = new Uint8Array(n * keep);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < keep; c++) out[i * keep + c] = image.data[i * image.channels + c] ?? 0;
  }
  return { ...image, channels: keep as 1 | 3, data: out };
}
