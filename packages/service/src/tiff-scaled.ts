/**
 * A TIFF read at a smaller size (S-592), for the access copy of a master
 * scan: one strip at a time, each block of pixels averaged as it is read, so
 * a scan of a hundred megapixels needs little more memory than the copy made
 * from it. Loaded only by the background job's copies.
 *
 * **What it reads.** Classic TIFF, the first image only, in strips, pixels
 * together (planar configuration 1): greyscale, RGB and palette colour, 1, 8
 * or 16 bits a sample (16 bits are shown as 8), uncompressed, LZW, Deflate or
 * PackBits, with or without the horizontal predictor. Further channels are
 * left out. Tiles, JPEG and fax compression, CMYK, Lab and BigTIFF are
 * `unsupported`. Every offset and count is checked against the file, and
 * every strip's size against the image's before it is read.
 */
import { inflateSync } from "node:zlib";

export type TiffRead = (at: number, length: number) => Promise<Uint8Array>;

export type ScaledTiff =
  | {
      readonly ok: true;
      readonly width: number;
      readonly height: number;
      /** RGBA, opaque, 8 bits a sample. */
      readonly data: Uint8Array;
      /** The original's own size. */
      readonly fullWidth: number;
      readonly fullHeight: number;
    }
  | { readonly ok: false; readonly reason: "unsupported" | "too_large" | "damaged" };

/** The most one strip may hold, read or unpacked. */
const MAX_STRIP = 64 * 1024 * 1024;
const MAX_PIXELS = 1_000_000_000;
const MAX_SIDE = 300_000;

class Refused extends Error {
  constructor(readonly reason: "unsupported" | "too_large" | "damaged") {
    super(reason);
  }
}
const refuse = (reason: Refused["reason"]): never => {
  throw new Refused(reason);
};

/**
 * The first image of a TIFF, averaged down by whole blocks to the smallest
 * size that still covers `wanted(width, height)`; the caller scales the last
 * step. Never throws.
 */
export async function readTiffScaled(
  read: TiffRead,
  size: number,
  wanted: (width: number, height: number) => { readonly width: number; readonly height: number },
): Promise<ScaledTiff> {
  try {
    return await scaled(read, size, wanted);
  } catch (error) {
    return { ok: false, reason: error instanceof Refused ? error.reason : "damaged" };
  }
}

async function scaled(
  read: TiffRead,
  size: number,
  wanted: (width: number, height: number) => { readonly width: number; readonly height: number },
): Promise<ScaledTiff> {
  const exact = async (at: number, length: number): Promise<Uint8Array> => {
    if (!Number.isSafeInteger(at) || at < 0 || at + length > size) return refuse("damaged");
    const bytes = await read(at, length);
    return bytes.length === length ? bytes : refuse("damaged");
  };
  const head = await exact(0, 8);
  const order = String.fromCharCode(head[0] ?? 0, head[1] ?? 0);
  if (order !== "II" && order !== "MM") refuse("damaged");
  const little = order === "II";
  const u16 = (b: Uint8Array, at: number): number =>
    little ? (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) : ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
  const u32 = (b: Uint8Array, at: number): number =>
    little ? u16(b, at) + u16(b, at + 2) * 65536 : u16(b, at) * 65536 + u16(b, at + 2);
  if (u16(head, 2) !== 42) refuse("unsupported");
  const ifd = u32(head, 4);
  const count = u16(await exact(ifd, 2), 0);
  if (count === 0 || count > 4096) refuse("damaged");
  const entries = await exact(ifd + 2, count * 12);
  /** A SHORT or LONG tag's values, or undefined when it isn't there. */
  const values = async (tag: number, max: number): Promise<number[] | undefined> => {
    for (let i = 0; i < count; i++) {
      const p = i * 12;
      if (u16(entries, p) !== tag) continue;
      const type = u16(entries, p + 2);
      const n = u32(entries, p + 4);
      if ((type !== 3 && type !== 4) || n === 0) return refuse("damaged");
      if (n > max) return refuse("too_large");
      const width = type === 3 ? 2 : 4;
      const from = n * width <= 4 ? entries.subarray(p + 8, p + 12) : undefined;
      const bytes = from ?? (await exact(u32(entries, p + 8), n * width));
      return Array.from({ length: n }, (_, k) =>
        type === 3 ? u16(bytes, k * 2) : u32(bytes, k * 4),
      );
    }
    return undefined;
  };
  const one = async (tag: number, otherwise: number): Promise<number> =>
    (await values(tag, 64))?.[0] ?? otherwise;

  const width = await one(256, 0);
  const height = await one(257, 0);
  if (width < 1 || height < 1) refuse("damaged");
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) refuse("too_large");
  const samples = await one(277, 1);
  const bits = (await values(258, 64)) ?? [1];
  const depth = bits[0] ?? 1;
  if (samples < 1 || samples > 16) refuse("damaged");
  if (bits.some((b) => b !== depth) || ![1, 8, 16].includes(depth)) refuse("unsupported");
  if ((depth === 1 && samples !== 1) || (samples > 1 && (await one(284, 1)) !== 1)) {
    refuse("unsupported");
  }
  // Signed and floating-point samples would be shown wrong.
  if ((await one(339, 1)) !== 1 || (await one(266, 1)) !== 1) refuse("unsupported");
  const photometric = await one(262, 1);
  if (photometric > 3 || (photometric === 2 && samples < 3)) refuse("unsupported");
  if (photometric === 3 && depth !== 8) refuse("unsupported");
  const compression = await one(259, 1);
  if (![1, 5, 8, 32946, 32773].includes(compression)) refuse("unsupported");
  const predictor = await one(317, 1);
  if (predictor !== 1 && (predictor !== 2 || depth === 1)) refuse("unsupported");
  if ((await values(322, 1)) !== undefined) refuse("unsupported");
  const rowsPerStrip = Math.min(height, await one(278, height));
  if (rowsPerStrip < 1) refuse("damaged");
  const strips = Math.ceil(height / rowsPerStrip);
  const offsets = await values(273, MAX_SIDE);
  const counts = await values(279, MAX_SIDE);
  if (offsets?.length !== strips || counts?.length !== strips) return refuse("damaged");
  const map = photometric === 3 ? await values(320, 768) : undefined;
  if (photometric === 3 && map?.length !== 768) refuse("damaged");

  const rowBytes = Math.ceil((width * samples * depth) / 8);
  const aim = wanted(width, height);
  const block = Math.max(
    1,
    Math.floor(Math.min(width / Math.max(1, aim.width), height / Math.max(1, aim.height))),
  );
  const outWidth = Math.ceil(width / block);
  const outHeight = Math.ceil(height / block);
  const data = new Uint8Array(outWidth * outHeight * 4);
  const sums = new Float64Array(outWidth * 3);
  let rowsIn = 0;
  let outRow = 0;
  const colour = photometric === 2;
  const step = depth === 16 ? 2 : 1;
  // The byte that matters most of a 16-bit sample.
  const high = depth === 16 && little ? 1 : 0;

  const flush = (): void => {
    for (let x = 0; x < outWidth; x++) {
      const across = Math.min(block, width - x * block);
      const n = across * rowsIn;
      const to = (outRow * outWidth + x) * 4;
      for (let c = 0; c < 3; c++) data[to + c] = Math.round((sums[x * 3 + c] ?? 0) / n);
      data[to + 3] = 255;
    }
    sums.fill(0);
    rowsIn = 0;
    outRow++;
  };
  const addRow = (row: Uint8Array): void => {
    for (let x = 0; x < width; x++) {
      const at = Math.floor(x / block) * 3;
      let r: number;
      let g: number;
      let b: number;
      if (depth === 1) {
        r = g = b = (((row[x >> 3] ?? 0) >> (7 - (x & 7))) & 1) * 255;
      } else {
        const p = x * samples * step + high;
        r = row[p] ?? 0;
        if (colour) {
          g = row[p + step] ?? 0;
          b = row[p + 2 * step] ?? 0;
        } else if (map !== undefined) {
          const entry = r;
          r = (map[entry] ?? 0) >> 8;
          g = (map[256 + entry] ?? 0) >> 8;
          b = (map[512 + entry] ?? 0) >> 8;
        } else g = b = r;
      }
      if (photometric === 0) r = g = b = 255 - r;
      sums[at] = (sums[at] ?? 0) + r;
      sums[at + 1] = (sums[at + 1] ?? 0) + g;
      sums[at + 2] = (sums[at + 2] ?? 0) + b;
    }
    if (++rowsIn === block) flush();
  };

  for (let s = 0; s < strips; s++) {
    const rows = Math.min(rowsPerStrip, height - s * rowsPerStrip);
    const from = offsets[s] ?? 0;
    const packed = counts[s] ?? 0;
    const unpacked = rows * rowBytes;
    if (compression === 1) {
      if (packed < unpacked) refuse("damaged");
      // Read a few rows at a time: an uncompressed scan is often one strip.
      const atOnce = Math.max(1, Math.floor((1024 * 1024) / rowBytes));
      for (let row = 0; row < rows; row += atOnce) {
        const n = Math.min(atOnce, rows - row);
        const bytes = Uint8Array.from(await exact(from + row * rowBytes, n * rowBytes));
        for (let k = 0; k < n; k++) {
          const line = bytes.subarray(k * rowBytes, (k + 1) * rowBytes);
          if (predictor === 2) undo(line, samples, depth, little);
          addRow(line);
        }
      }
      continue;
    }
    if (packed > MAX_STRIP || unpacked > MAX_STRIP) refuse("too_large");
    // Some writers fill the last strip up to a whole one: what is past the image is left out.
    const most = Math.min(MAX_STRIP, rowsPerStrip * rowBytes) + 1024;
    const bytes = await exact(from, packed);
    const plain =
      compression === 5
        ? unLzw(bytes, unpacked)
        : compression === 32773
          ? unPackBits(bytes, unpacked)
          : Uint8Array.from(inflateSync(bytes, { maxOutputLength: most }));
    if (plain.length < unpacked) refuse("damaged");
    for (let k = 0; k < rows; k++) {
      const line = plain.subarray(k * rowBytes, (k + 1) * rowBytes);
      if (predictor === 2) undo(line, samples, depth, little);
      addRow(line);
    }
  }
  if (rowsIn > 0) flush();
  return {
    ok: true,
    width: outWidth,
    height: outHeight,
    data,
    fullWidth: width,
    fullHeight: height,
  };
}

/** Undoes the horizontal predictor in one row, in place. */
function undo(row: Uint8Array, samples: number, depth: number, little: boolean): void {
  if (depth === 8) {
    for (let i = samples; i < row.length; i++) row[i] = (row[i] ?? 0) + (row[i - samples] ?? 0);
    return;
  }
  const [low, high] = little ? [0, 1] : [1, 0];
  for (let i = samples * 2; i + 1 < row.length; i += 2) {
    const before = i - samples * 2;
    const sum =
      (row[i + low] ?? 0) +
      (row[i + high] ?? 0) * 256 +
      (row[before + low] ?? 0) +
      (row[before + high] ?? 0) * 256;
    row[i + low] = sum & 255;
    row[i + high] = (sum >> 8) & 255;
  }
}

function unPackBits(b: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let i = 0;
  let to = 0;
  while (i < b.length && to < length) {
    const n = b[i++] ?? 0;
    if (n < 128) {
      for (let k = 0; k <= n && i < b.length && to < length; k++) out[to++] = b[i++] ?? 0;
    } else if (n > 128) {
      const value = b[i++] ?? 0;
      for (let k = 0; k < 257 - n && to < length; k++) out[to++] = value;
    }
  }
  return out.subarray(0, to);
}

/** TIFF's LZW: codes from the highest bit, widths growing one code early. */
function unLzw(b: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  // A code's text: the code before it, its last byte, and how long it is.
  const prefix = new Uint16Array(4096);
  const suffix = new Uint8Array(4096);
  const lengths = new Uint16Array(4096);
  for (let i = 0; i < 256; i++) {
    suffix[i] = i;
    lengths[i] = 1;
  }
  let next = 258;
  let width = 9;
  let last = -1;
  let to = 0;
  let bits = 0;
  let held = 0;
  let i = 0;
  const put = (code: number): number => {
    const n = lengths[code] ?? 0;
    let at = to + n - 1;
    let c = code;
    for (let k = 0; k < n; k++) {
      if (at < length) out[at] = suffix[c] ?? 0;
      at--;
      if (k < n - 1) c = prefix[c] ?? 0;
    }
    to += n;
    return suffix[c] ?? 0;
  };
  while (to < length) {
    while (bits < width) {
      if (i >= b.length) return out.subarray(0, Math.min(to, length));
      held = ((held << 8) | (b[i++] ?? 0)) >>> 0;
      bits += 8;
    }
    const code = (held >>> (bits - width)) & ((1 << width) - 1);
    bits -= width;
    held &= (1 << bits) - 1;
    if (code === 257) break;
    if (code === 256) {
      next = 258;
      width = 9;
      last = -1;
      continue;
    }
    if (last < 0) {
      if (code > 255) return refuse("damaged");
      put(code);
    } else if (code < next) {
      const first = put(code);
      if (next < 4096) {
        prefix[next] = last;
        suffix[next] = first;
        lengths[next] = (lengths[last] ?? 0) + 1;
        next++;
      }
    } else {
      if (code !== next || next >= 4096) return refuse("damaged");
      // The code being made now: the last text and its own first byte.
      let c = last;
      while ((lengths[c] ?? 1) > 1) c = prefix[c] ?? 0;
      prefix[next] = last;
      suffix[next] = suffix[c] ?? 0;
      lengths[next] = (lengths[last] ?? 0) + 1;
      next++;
      put(code);
    }
    last = code;
    if (next === 511) width = 10;
    else if (next === 1023) width = 11;
    else if (next === 2047) width = 12;
  }
  return out.subarray(0, Math.min(to, length));
}
