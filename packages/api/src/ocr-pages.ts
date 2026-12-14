/**
 * Every page of a TIFF and every frame of a GIF, checked before any decoder
 * sees the file (S-414, D-439). A header gives only the first page's size
 * (TIFF) or the screen's (GIF), but a decoder allocates for each page or
 * frame as that one says (independent review of T-117b: a "1×1" GIF decoded
 * to 225 million pixels). So the whole file's structure is walked, bounded:
 * - a TIFF's image file directories (IFDs) one by one, each page's width
 *   and height within the limits, at most `MAX_TIFF_PAGES`, no directory
 *   read twice (a loop) and none outside the file;
 * - a GIF's blocks, each frame's size (and where it sits on the screen)
 *   within the limits, at most `MAX_GIF_FRAMES`, ending at its trailer.
 *
 * A multi-page TIFF is then read page by page: `tiffPagePatch` gives the
 * bytes that make a private copy of the file show one page only (the
 * header pointing at that page's directory, whose "next" is cleared), so
 * each engine reads one page at a time and each page is saved as its own.
 */

/** Reads up to `length` bytes at `offset` (fewer at the end of the file). */
export type ByteReader = (offset: number, length: number) => Promise<Uint8Array>;

export interface PageLimits {
  readonly maxSide: number;
  readonly maxPixels: number;
}

/** The most pages of a TIFF read (and directories walked). */
export const MAX_TIFF_PAGES = 1_000;
/** The most frames of a GIF walked. */
export const MAX_GIF_FRAMES = 10_000;
/** The most blocks of a GIF walked (frames, extensions and their parts). */
const MAX_GIF_BLOCKS = 5_000_000;

export interface WalkProblem {
  readonly ok: false;
  readonly code: "too_large" | "unreadable";
}

export interface TiffPage {
  /** Where the page's directory starts. */
  readonly ifd: number;
  /** Where its "next directory" offset is kept. */
  readonly nextAt: number;
  /** The offset kept there. */
  readonly next: number;
  readonly width: number;
  readonly height: number;
}

export interface TiffWalk {
  readonly ok: true;
  readonly littleEndian: boolean;
  readonly pages: readonly TiffPage[];
}

function within(width: number, height: number, limits: PageLimits): boolean {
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

const TAG_WIDTH = 256;
const TAG_HEIGHT = 257;
const SHORT = 3;
const LONG = 4;

/** Walks a TIFF's pages (classic TIFF; BigTIFF is `unreadable`). */
export async function walkTiff(
  read: ByteReader,
  size: number,
  limits: PageLimits,
): Promise<TiffWalk | WalkProblem> {
  const unreadable = { ok: false, code: "unreadable" } as const;
  const head = await read(0, 8);
  if (head.length < 8) return unreadable;
  const order = String.fromCharCode(head[0] ?? 0, head[1] ?? 0);
  if (order !== "II" && order !== "MM") return unreadable;
  const le = order === "II";
  const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (view(head).getUint16(2, le) !== 42) return unreadable;
  let offset = view(head).getUint32(4, le);
  const pages: TiffPage[] = [];
  const seen = new Set<number>();
  while (offset !== 0) {
    if (pages.length >= MAX_TIFF_PAGES) return { ok: false, code: "too_large" };
    // A directory starts on a word boundary, inside the file, after the header.
    if (offset < 8 || offset % 2 !== 0 || offset + 2 > size || seen.has(offset)) {
      return unreadable;
    }
    seen.add(offset);
    const countBytes = await read(offset, 2);
    if (countBytes.length < 2) return unreadable;
    const count = view(countBytes).getUint16(0, le);
    const nextAt = offset + 2 + count * 12;
    if (count === 0 || nextAt + 4 > size) return unreadable;
    const entries = await read(offset + 2, count * 12 + 4);
    if (entries.length < count * 12 + 4) return unreadable;
    const dv = view(entries);
    let width: number | undefined;
    let height: number | undefined;
    for (let i = 0; i < count; i++) {
      const at = i * 12;
      const tag = dv.getUint16(at, le);
      if (tag !== TAG_WIDTH && tag !== TAG_HEIGHT) continue;
      const type = dv.getUint16(at + 2, le);
      if (dv.getUint32(at + 4, le) !== 1) return unreadable;
      let value: number;
      if (type === SHORT) value = dv.getUint16(at + 8, le);
      else if (type === LONG) value = dv.getUint32(at + 8, le);
      else return unreadable;
      if (tag === TAG_WIDTH) width = value;
      else height = value;
    }
    if (width === undefined || height === undefined) return unreadable;
    if (!within(width, height, limits)) return { ok: false, code: "too_large" };
    const next = dv.getUint32(count * 12, le);
    pages.push(Object.freeze({ ifd: offset, nextAt, next, width, height }));
    offset = next;
  }
  if (pages.length === 0) return unreadable;
  return { ok: true, littleEndian: le, pages: Object.freeze(pages) };
}

/** A few bytes to write at `offset`. */
export interface Patch {
  readonly offset: number;
  readonly bytes: Uint8Array;
}

/**
 * The bytes that make a copy of the TIFF show only page `index` (from 0),
 * and the bytes that put it back as it was.
 */
export function tiffPagePatch(
  walk: TiffWalk,
  index: number,
): { readonly apply: readonly Patch[]; readonly undo: readonly Patch[] } {
  const page = walk.pages[index];
  const first = walk.pages[0];
  if (page === undefined || first === undefined) throw new RangeError("No such page.");
  const u32 = (n: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n, walk.littleEndian);
    return b;
  };
  return {
    apply: [
      { offset: 4, bytes: u32(page.ifd) },
      { offset: page.nextAt, bytes: u32(0) },
    ],
    undo: [
      { offset: page.nextAt, bytes: u32(page.next) },
      { offset: 4, bytes: u32(first.ifd) },
    ],
  };
}

/** Reads a file front to back through a window, for walking many small blocks. */
class Cursor {
  private window: Uint8Array = new Uint8Array(0);
  private start = 0;
  constructor(
    private readonly read: ByteReader,
    public at: number,
  ) {}
  async bytes(length: number): Promise<Uint8Array | undefined> {
    const end = this.at + length;
    if (this.at < this.start || end > this.start + this.window.length) {
      this.start = this.at;
      this.window = await this.read(this.at, Math.max(length, 64 * 1024));
    }
    const from = this.at - this.start;
    if (from + length > this.window.length) return undefined;
    this.at = end;
    return this.window.subarray(from, from + length);
  }
  async byte(): Promise<number | undefined> {
    return (await this.bytes(1))?.[0];
  }
}

/** Walks a GIF's frames, to its trailer; the number of frames. */
export async function walkGif(
  read: ByteReader,
  limits: PageLimits,
): Promise<{ readonly ok: true; readonly frames: number } | WalkProblem> {
  const unreadable = { ok: false, code: "unreadable" } as const;
  const c = new Cursor(read, 0);
  const head = await c.bytes(13);
  if (head === undefined) return unreadable;
  const signature = String.fromCharCode(...head.subarray(0, 6));
  if (signature !== "GIF87a" && signature !== "GIF89a") return unreadable;
  const u16 = (b: Uint8Array, at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
  const screenWidth = u16(head, 6);
  const screenHeight = u16(head, 8);
  if (!within(screenWidth, screenHeight, limits)) return { ok: false, code: "too_large" };
  const flags = head[10] ?? 0;
  if (flags & 0x80) {
    if ((await c.bytes(3 * 2 ** ((flags & 7) + 1))) === undefined) return unreadable;
  }
  // Skips data sub-blocks to their empty terminator.
  let blocks = 0;
  const skipSubBlocks = async (): Promise<boolean> => {
    for (;;) {
      if (++blocks > MAX_GIF_BLOCKS) return false;
      const length = await c.byte();
      if (length === undefined) return false;
      if (length === 0) return true;
      if ((await c.bytes(length)) === undefined) return false;
    }
  };
  let frames = 0;
  for (;;) {
    if (++blocks > MAX_GIF_BLOCKS) return { ok: false, code: "too_large" };
    const kind = await c.byte();
    if (kind === undefined) return unreadable;
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      if ((await c.byte()) === undefined || !(await skipSubBlocks())) return unreadable;
      continue;
    }
    if (kind !== 0x2c) return unreadable;
    if (++frames > MAX_GIF_FRAMES) return { ok: false, code: "too_large" };
    const d = await c.bytes(9);
    if (d === undefined) return unreadable;
    const left = u16(d, 0);
    const top = u16(d, 2);
    const width = u16(d, 4);
    const height = u16(d, 6);
    // A decoder makes room for the frame, and for the screen it is drawn on.
    if (
      !within(width, height, limits) ||
      !within(Math.max(screenWidth, left + width), Math.max(screenHeight, top + height), limits)
    ) {
      return { ok: false, code: "too_large" };
    }
    const local = d[8] ?? 0;
    if (local & 0x80) {
      if ((await c.bytes(3 * 2 ** ((local & 7) + 1))) === undefined) return unreadable;
    }
    // LZW minimum code size, then the frame's data.
    if ((await c.byte()) === undefined || !(await skipSubBlocks())) return unreadable;
  }
  if (frames === 0) return unreadable;
  return { ok: true, frames };
}
