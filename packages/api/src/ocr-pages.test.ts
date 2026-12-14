// Every page of a TIFF and every frame of a GIF, walked and checked before
// any decoder sees the file (S-414, D-439).
import { describe, expect, it } from "vitest";
import { makeGif } from "../../service/src/images.fixtures.js";
import { SURVEY_TIFF } from "./ocr.fixtures.js";
import {
  MAX_TIFF_PAGES,
  tiffPagePatch,
  walkGif,
  walkTiff,
  type ByteReader,
  type TiffWalk,
} from "./ocr-pages.js";

const limits = { maxSide: 20_000, maxPixels: 80_000_000 };

/** Reads from bytes in memory, counting the reads. */
function readerOf(bytes: Uint8Array): ByteReader & { reads: number } {
  const read = Object.assign(
    (offset: number, length: number) => {
      read.reads += 1;
      return Promise.resolve(bytes.subarray(offset, offset + length));
    },
    { reads: 0 },
  );
  return read;
}

/** An invented uncompressed 8-bit grey TIFF, one directory per size given. */
function makeTiff(
  sizes: readonly (readonly [number, number])[],
  options: { littleEndian?: boolean; loop?: boolean } = {},
): Uint8Array {
  const le = options.littleEndian ?? true;
  const tags = 9;
  const ifdBytes = 2 + tags * 12 + 4;
  // Header, then each page: its directory and one pixel's strip.
  const total = 8 + sizes.length * (ifdBytes + 2);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  out.set(le ? [0x49, 0x49] : [0x4d, 0x4d], 0);
  dv.setUint16(2, 42, le);
  dv.setUint32(4, 8, le);
  let at = 8;
  sizes.forEach(([width, height], i) => {
    const strip = at + ifdBytes;
    dv.setUint16(at, tags, le);
    const entries: [number, number, number][] = [
      [256, 4, width],
      [257, 4, height],
      [258, 3, 8],
      [259, 3, 1],
      [262, 3, 1],
      [273, 4, strip],
      [277, 3, 1],
      [278, 4, height],
      [279, 4, 1],
    ];
    entries.forEach(([tag, type, value], j) => {
      const e = at + 2 + j * 12;
      dv.setUint16(e, tag, le);
      dv.setUint16(e + 2, type, le);
      dv.setUint32(e + 4, 1, le);
      if (type === 3) dv.setUint16(e + 8, value, le);
      else dv.setUint32(e + 8, value, le);
    });
    const last = i === sizes.length - 1;
    const next = last ? (options.loop === true ? 8 : 0) : strip + 2;
    dv.setUint32(at + 2 + tags * 12, next, le);
    at = strip + 2;
  });
  return out;
}

describe("a TIFF's pages (S-414)", () => {
  it("finds every page, in either byte order", async () => {
    for (const littleEndian of [true, false]) {
      const tiff = makeTiff(
        [
          [100, 50],
          [2000, 3000],
          [10, 10],
        ],
        { littleEndian },
      );
      const walk = await walkTiff(readerOf(tiff), tiff.length, limits);
      expect(walk.ok).toBe(true);
      if (!walk.ok) return;
      expect(walk.pages.map((p) => [p.width, p.height])).toEqual([
        [100, 50],
        [2000, 3000],
        [10, 10],
      ]);
    }
  });

  it("finds the invented two-page survey's pages", async () => {
    const walk = await walkTiff(readerOf(SURVEY_TIFF), SURVEY_TIFF.length, limits);
    expect(walk.ok && walk.pages.map((p) => [p.width, p.height])).toEqual([
      [520, 70],
      [520, 70],
    ]);
  });

  it("refuses a file with any page past the limits, however small the first", async () => {
    const tiff = makeTiff([
      [1, 1],
      [15_000, 15_000],
    ]);
    expect(await walkTiff(readerOf(tiff), tiff.length, limits)).toEqual({
      ok: false,
      code: "too_large",
    });
    const wide = makeTiff([[25_000, 1]]);
    expect(await walkTiff(readerOf(wide), wide.length, limits)).toMatchObject({
      code: "too_large",
    });
  });

  it("stops at a loop, a directory outside the file, too many pages, or what isn't a TIFF", async () => {
    const loop = makeTiff(
      [
        [10, 10],
        [10, 10],
      ],
      { loop: true },
    );
    expect(await walkTiff(readerOf(loop), loop.length, limits)).toMatchObject({
      code: "unreadable",
    });
    const outside = makeTiff([[10, 10]]);
    new DataView(outside.buffer).setUint32(4, 1_000_000, true);
    expect(await walkTiff(readerOf(outside), outside.length, limits)).toMatchObject({
      code: "unreadable",
    });
    const many = makeTiff(Array.from({ length: MAX_TIFF_PAGES + 1 }, () => [1, 1] as const));
    const reader = readerOf(many);
    expect(await walkTiff(reader, many.length, limits)).toMatchObject({ code: "too_large" });
    expect(reader.reads).toBeLessThanOrEqual(2 * MAX_TIFF_PAGES + 1);
    const big = new Uint8Array(16);
    big.set([0x49, 0x49, 43, 0], 0); // BigTIFF
    expect(await walkTiff(readerOf(big), big.length, limits)).toMatchObject({
      code: "unreadable",
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
    expect(await walkTiff(readerOf(png), png.length, limits)).toMatchObject({
      code: "unreadable",
    });
    const noSize = makeTiff([[10, 10]]);
    new DataView(noSize.buffer).setUint16(10, 999, true); // the width's tag
    expect(await walkTiff(readerOf(noSize), noSize.length, limits)).toMatchObject({
      code: "unreadable",
    });
  });

  it("shows one page alone in a copy, and puts the copy back", async () => {
    const tiff = makeTiff([
      [100, 50],
      [200, 60],
      [300, 70],
    ]);
    const original = tiff.slice();
    const walk = (await walkTiff(readerOf(tiff), tiff.length, limits)) as TiffWalk;
    for (const index of [0, 1, 2]) {
      const patch = tiffPagePatch(walk, index);
      for (const p of patch.apply) tiff.set(p.bytes, p.offset);
      const alone = await walkTiff(readerOf(tiff), tiff.length, limits);
      expect(alone.ok && alone.pages.map((p) => p.width)).toEqual([[100, 200, 300][index]]);
      for (const p of patch.undo) tiff.set(p.bytes, p.offset);
      expect(tiff).toEqual(original);
    }
    expect(() => tiffPagePatch(walk, 3)).toThrow(RangeError);
  });
});

describe("a GIF's frames (S-414)", () => {
  it("walks every frame of a GIF to its trailer", async () => {
    const gif = makeGif(40, 30);
    const walk = await walkGif(readerOf(gif), limits);
    expect(walk.ok).toBe(true);
    if (walk.ok) expect(walk.frames).toBeGreaterThanOrEqual(1);
  });

  /** A GIF whose screen is `screen`, with one frame of `frame` at `at`. */
  function craftedGif(
    screen: [number, number],
    frame: [number, number],
    at: [number, number] = [0, 0],
  ): Uint8Array {
    const u16 = (n: number) => [n & 0xff, n >> 8];
    return new Uint8Array([
      ...[0x47, 0x49, 0x46, 0x38, 0x39, 0x61], // GIF89a
      ...u16(screen[0]),
      ...u16(screen[1]),
      0x80, // a global colour table of two
      0,
      0,
      ...[0, 0, 0, 255, 255, 255],
      ...[0x21, 0xf9, 4, 0, 0, 0, 0, 0], // a graphic control extension
      0x2c,
      ...u16(at[0]),
      ...u16(at[1]),
      ...u16(frame[0]),
      ...u16(frame[1]),
      0,
      2, // LZW minimum code size
      ...[2, 0x4c, 0x01, 0], // a little data, then the end of the frame
      0x3b,
    ]);
  }

  it("refuses a tiny screen with a huge frame (the 225-million-pixel GIF)", async () => {
    expect(await walkGif(readerOf(craftedGif([1, 1], [15_000, 15_000])), limits)).toEqual({
      ok: false,
      code: "too_large",
    });
    expect(await walkGif(readerOf(craftedGif([1, 1], [10, 10])), limits)).toEqual({
      ok: true,
      frames: 1,
    });
  });

  it("counts where a frame sits on the screen", async () => {
    const small = { maxSide: 1000, maxPixels: 1_000_000 };
    expect(
      await walkGif(readerOf(craftedGif([10, 10], [10, 10], [60_000, 0])), small),
    ).toMatchObject({ code: "too_large" });
  });

  it("calls a cut-off or foreign file unreadable", async () => {
    const whole = craftedGif([10, 10], [10, 10]);
    expect(await walkGif(readerOf(whole.subarray(0, whole.length - 3)), limits)).toMatchObject({
      code: "unreadable",
    });
    const noFrames = new Uint8Array([...whole.subarray(0, 19), 0x3b]);
    expect(await walkGif(readerOf(noFrames), limits)).toMatchObject({ code: "unreadable" });
    expect(await walkGif(readerOf(new Uint8Array([1, 2, 3])), limits)).toMatchObject({
      code: "unreadable",
    });
  });
});
