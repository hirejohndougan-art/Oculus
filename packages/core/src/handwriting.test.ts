// Handwriting read by a machine (T-217): what a results file may say, how its
// errors are counted, and where corrected words are. Every word is invented.
import { describe, expect, it } from "vitest";
import {
  changesBetween,
  checkCorrected,
  checkReading,
  correctedWordBoxes,
  readingErrors,
  type HandwritingReading,
} from "./handwriting.js";

const LINE = { text: "Dear Ada", box: [100, 200, 500, 60], sure: 81.6 };
const READING = { engine: "kraken 7.3 (old hand)", width: 1000, height: 1600, lines: [LINE] };
const codes = (result: { ok: boolean; issues?: readonly { code: string }[] }) =>
  result.issues?.map((i) => i.code) ?? [];

describe("a page of a results file", () => {
  it("is kept on its picture, cleaned, without empty lines", () => {
    const got = checkReading({
      ...READING,
      lines: [
        {
          ...LINE,
          text: "  Dear\u0007  Ada ",
          words: [
            [100, 200, 200, 60],
            [320, 200, 200, 60],
          ],
        },
        { text: " ", box: [0, 0, 5, 5] },
        { text: "past the edge", box: [-20, 1590, 5000, 60], words: [[1, 1, 1, 1]] },
      ],
    });
    expect(got).toEqual({
      ok: true,
      value: {
        ...READING,
        lines: [
          {
            ...LINE,
            sure: 82,
            words: [
              [100, 200, 200, 60],
              [320, 200, 200, 60],
            ],
          },
          // Three words and one box: the box is no use.
          { text: "past the edge", box: [0, 1590, 1000, 10] },
        ],
      },
    });
  });

  it("is refused when it isn't one, says nothing, or is far too long", () => {
    expect(codes(checkReading(null))).toEqual(["not_a_reading"]);
    expect(codes(checkReading({ ...READING, engine: "<b>" }))).toEqual(["invalid_engine"]);
    expect(codes(checkReading({ ...READING, width: 0 }))).toEqual(["invalid_size"]);
    expect(codes(checkReading({ ...READING, lines: [{ text: "x", box: [1, 2] }] }))).toEqual([
      "invalid_line",
    ]);
    expect(
      codes(checkReading({ ...READING, lines: [{ text: "a\u202eb", box: [1, 2, 3, 4] }] })),
    ).toEqual(["invalid_line"]);
    expect(codes(checkReading({ ...READING, lines: [] }))).toEqual(["nothing_read"]);
    const long = Array.from({ length: 30 }, () => ({ ...LINE, text: "a".repeat(900) }));
    expect(codes(checkReading({ ...READING, lines: long }))).toEqual(["too_long"]);
  });
});

describe("a person's corrections", () => {
  it("name each of the machine's lines once at most, and may add their own", () => {
    expect(
      checkCorrected(
        [
          { from: 1, text: "second " },
          { from: null, text: "added" },
          { from: 0, text: "  " },
        ],
        2,
      ),
    ).toEqual({
      ok: true,
      value: [
        { from: 1, text: "second" },
        { from: null, text: "added" },
      ],
    });
    for (const bad of [[{ from: 2, text: "x" }], [{ text: "x" }], [{ from: 0, text: 1 }], ["x"]]) {
      expect(codes(checkCorrected(bad, 2)), JSON.stringify(bad)).toEqual(["invalid_line"]);
    }
    expect(
      codes(
        checkCorrected(
          [
            { from: 0, text: "a" },
            { from: 0, text: "b" },
          ],
          2,
        ),
      ),
    ).toEqual(["invalid_line"]);
    expect(codes(checkCorrected("x", 2))).toEqual(["invalid_lines"]);
  });
});

describe("counting what the machine got wrong", () => {
  it("counts the fewest single changes", () => {
    const by = (a: string, b: string) => changesBetween(Array.from(a), Array.from(b));
    expect([by("", ""), by("abc", "abc"), by("", "abc"), by("abc", "")]).toEqual([0, 0, 3, 3]);
    expect([by("kitten", "sitting"), by("flaw", "lawn"), by("abcd", "abxd")]).toEqual([3, 2, 1]);
  });

  it("measures by letters and words of the approved text, whatever the line ends", () => {
    expect(readingErrors("Deer Ada,\nthe bay", "Dear Ada, the bay is calm")).toEqual({
      characters: 25,
      wrongCharacters: 9,
      words: 6,
      wrongWords: 3,
    });
    expect(readingErrors("same", "same").wrongCharacters).toBe(0);
  });

  it("is quick for the longest page", () => {
    const a = Array.from({ length: 20_000 }, (_, n) => n % 7);
    const b = Array.from({ length: 20_000 }, (_, n) => (n * 3) % 11);
    const started = Date.now();
    changesBetween(a, b);
    expect(Date.now() - started).toBeLessThan(20_000);
  });
});

describe("where corrected words are", () => {
  it("keeps the machine's boxes where the words still match, and shares the line where not", () => {
    const reading: HandwritingReading = {
      engine: "x",
      width: 1000,
      height: 1000,
      lines: [
        {
          text: "Deer Ada",
          box: [100, 0, 200, 50],
          words: [
            [100, 0, 80, 50],
            [200, 5, 100, 40],
          ],
        },
        { text: "the bay", box: [0, 100, 100, 50] },
      ],
    };
    expect(
      correctedWordBoxes(reading, [
        { from: 0, text: "Dear Ada" },
        { from: null, text: "added words" },
        { from: 1, text: "ab cd efg" },
      ]).split("\n"),
    ).toEqual([
      "100 0 80 50 Dear",
      "200 5 100 40 Ada",
      "0 100 22 50 ab",
      "33 100 22 50 cd",
      "66 100 33 50 efg",
    ]);
  });
});
