// The font program a PDF carries for a downloaded Chinese, Japanese or
// Korean font (S-127d, D-840), on a small CID-keyed font built here by hand:
// glyph 1 has CID 5 and glyph 2 CID 9, as those fonts number theirs.
import { describe, expect, it } from "vitest";
import { cffKeeping, cffTableOf } from "./cff-keep.js";

const index = (...items: number[][]): number[] => {
  if (items.length === 0) return [0, 0];
  const offsets = [1];
  for (const item of items) offsets.push((offsets.at(-1) ?? 1) + item.length);
  return [0, items.length, 1, ...offsets, ...items.flat()];
};
/** A whole number as a DICT writes it in five bytes. */
const int = (n: number) => [29, (n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];

const GLYPHS = [
  [139, 14], // .notdef
  [140, 139, 21, 14], // CID 5
  [141, 139, 21, 14], // CID 9
];

/** The font: one private dictionary, with one subroutine after it. */
function font({ cid = true } = {}): Uint8Array {
  const head = [1, 0, 4, 1];
  const name = index([84, 105, 110, 121]);
  const strings = index([65], [73]);
  const globals = index([11]);
  const top = (at: number[]) =>
    index([
      ...(cid ? [...int(391), ...int(392), 139, 12, 30] : []),
      ...int(at[0] ?? 0),
      15,
      ...int(at[1] ?? 0),
      12,
      37,
      ...int(at[2] ?? 0),
      17,
      ...int(at[3] ?? 0),
      12,
      36,
    ]);
  const charset = [0, 0, 5, 0, 9];
  const select = [3, 0, 1, 0, 0, 0, 0, 3];
  const outlines = index(...GLYPHS);
  // The private dictionary: a real number, then its subroutines 9 bytes on.
  const own = [30, 0x0a, 0x14, 0x0f, 10, 145 + 2, 19, 0, 0];
  const start = head.length + name.length + top([]).length + strings.length + globals.length;
  const selectAt = start + charset.length;
  const outlinesAt = selectAt + select.length;
  const fontsAt = outlinesAt + outlines.length;
  const fonts = (at: number) => index([...int(7), ...int(at), 18]);
  const privateAt = fontsAt + fonts(0).length;
  return Uint8Array.from([
    ...head,
    ...name,
    ...top([start, selectAt, outlinesAt, fontsAt]),
    ...strings,
    ...globals,
    ...charset,
    ...select,
    ...outlines,
    ...fonts(privateAt),
    ...own.slice(0, 7),
    // A gap, then the subroutine.
    0,
    ...index([11]),
  ]);
}

describe("the font program put in a PDF (cffKeeping)", () => {
  it("numbers each glyph as its place, and keeps only the outlines used", () => {
    const kept = Buffer.from(cffKeeping(font(), new Set([2])));
    // One range from CID 1: the glyph at place 2 is CID 2, not 9.
    expect(kept.includes(Buffer.from([2, 0, 1, 0, 1]))).toBe(true);
    expect(kept.includes(Buffer.from([0, 0, 5, 0, 9]))).toBe(false);
    // The missing-letter glyph and glyph 2 as they were; glyph 1 empty, in its place.
    expect(kept.includes(Buffer.from(index(GLYPHS[0] ?? [], [14], GLYPHS[2] ?? [])))).toBe(true);
  });

  it("can be read again, and is the same the second time", () => {
    const once = cffKeeping(font(), new Set([1, 2]));
    expect(Buffer.from(cffKeeping(once, new Set([1, 2])))).toEqual(Buffer.from(once));
    // Its subroutine is still there, straight after the private dictionary.
    expect(Buffer.from(once).subarray(-6)).toEqual(Buffer.from(index([11])));
  });

  it("refuses a font that isn't CID-keyed, is cut short, or has no CFF table", () => {
    expect(() => cffKeeping(font({ cid: false }), new Set())).toThrow("CID-keyed");
    expect(() => cffKeeping(font().subarray(0, 60), new Set())).toThrow();
    expect(() => cffTableOf(new Uint8Array(12))).toThrow("no CFF table");
  });
});
