import { describe, expect, it } from "vitest";
import {
  CODE_B,
  CODE_C,
  START_B,
  START_C,
  code128Check,
  code128Pattern,
  code128Stop,
  code128Values,
  code128Widths,
} from "./code128.js";

/**
 * GS1 General Specifications, Release 26.0, Table 5-25, as read from
 * https://ref.gs1.org/standards/genspecs (values 0 to 105, in order), kept
 * here apart from the encoder's table so a slip in either shows.
 */
const GS1_TABLE_5_25 = `
212222 222122 222221 121223 121322 131222 122213 122312 132212 221213
221312 231212 112232 122132 122231 113222 123122 123221 223211 221132
221231 213212 223112 312131 311222 321122 321221 312212 322112 322211
212123 212321 232121 111323 131123 131321 112313 132113 132311 211313
231113 231311 112133 112331 132131 113123 113321 133121 313121 211331
231131 213113 213311 213131 311123 311321 331121 312113 312311 332111
314111 221411 431111 111224 111422 121124 121421 141122 141221 112214
112412 122114 122411 142112 142211 241211 221114 413111 241112 134111
111242 121142 121241 114212 124112 124211 411212 421112 421211 212141
214121 412121 111143 111341 131141 114113 114311 411113 411311 113141
114131 311141 411131 211412 211214 211232`
  .trim()
  .split(/\s+/);

const STOP = "2331112";

/** A decoder written from the fixture table alone: widths back to text (Code Sets B and C). */
function decode(widths: readonly number[]): { text: string; checkOk: boolean } {
  const byPattern = new Map(GS1_TABLE_5_25.map((p, value) => [p, value]));
  expect(widths.slice(-7).join("")).toBe(STOP);
  const body = widths.slice(0, -7);
  expect(body.length % 6).toBe(0);
  const values: number[] = [];
  for (let at = 0; at < body.length; at += 6) {
    const value = byPattern.get(body.slice(at, at + 6).join(""));
    expect(value).toBeDefined();
    values.push(value ?? -1);
  }
  const check = values.at(-1) ?? -1;
  const data = values.slice(0, -1);
  let sum = data[0] ?? 0;
  data.forEach((v, i) => {
    if (i > 0) sum += v * i;
  });
  let set: "B" | "C" = data[0] === 105 ? "C" : "B";
  expect([104, 105]).toContain(data[0]);
  let text = "";
  for (const v of data.slice(1)) {
    if (v === 99) set = "C";
    else if (v === 100) set = "B";
    else if (set === "C") text += String(v).padStart(2, "0");
    else text += String.fromCharCode(v + 32);
  }
  return { text, checkOk: sum % 103 === check };
}

describe("Code 128's symbol table (T-133d)", () => {
  it("matches GS1's Table 5-25 for every value and the stop", () => {
    GS1_TABLE_5_25.forEach((pattern, value) => {
      expect(code128Pattern(value).join("")).toBe(pattern);
    });
    expect(GS1_TABLE_5_25).toHaveLength(106);
    expect(code128Stop().join("")).toBe(STOP);
    expect(() => code128Pattern(106)).toThrow(RangeError);
  });

  it("holds the symbology's rules for every pattern: 3 bars, 3 spaces, 11 modules, even bars, none alike", () => {
    const seen = new Set<string>();
    for (let value = 0; value < 106; value += 1) {
      const w = code128Pattern(value);
      expect(w).toHaveLength(6);
      expect(w.reduce((a, b) => a + b, 0)).toBe(11);
      expect(((w[0] ?? 0) + (w[2] ?? 0) + (w[4] ?? 0)) % 2).toBe(0);
      for (const x of w) expect(x >= 1 && x <= 4).toBe(true);
      seen.add(w.join(""));
    }
    expect(seen.size).toBe(106);
    expect(code128Stop().reduce((a, b) => a + b, 0)).toBe(13);
  });

  it("works out the check character as GS1's and Wikipedia's worked examples do", () => {
    // GS1 Table 5-27: Start C, FNC1, 10, 25, 03, Code B, X → 17.
    expect(code128Check([105, 102, 10, 25, 3, 100, 56])).toBe(17);
    // Wikipedia: "PJJ123C" in Code Set A → 54 ("V").
    expect(code128Check([103, 48, 42, 42, 17, 18, 19, 35])).toBe(54);
  });
});

describe("code128Values and code128Widths", () => {
  it("encodes letters in Code Set B", () => {
    // "Box-12": B, then o, x, -, 1, 2 (two digits at the end stay in B).
    expect(code128Values("Box-12")).toEqual([
      START_B,
      34,
      79,
      88,
      13,
      17,
      18,
      code128Check([START_B, 34, 79, 88, 13, 17, 18]),
    ]);
  });

  it("starts in Code Set C for an all-digit barcode and keeps digit pairs", () => {
    expect(code128Values("123456")).toEqual([
      START_C,
      12,
      34,
      56,
      code128Check([START_C, 12, 34, 56]),
    ]);
  });

  it("changes to Code Set C for a long run of digits, an odd run's first digit staying in B", () => {
    const values = code128Values("A1234567") ?? [];
    expect(values.slice(0, 7)).toEqual([START_B, 33, 17, CODE_C, 23, 45, 67]);
    // Three digits alone are shorter in B (three symbols) than in C (four).
    expect(code128Values("123")?.[0]).toBe(START_B);
    expect(code128Values("12")?.[0]).toBe(START_C);
    const back = code128Values("12345X") ?? [];
    expect(back.slice(0, 5)).toEqual([START_C, 12, 34, CODE_B, 21]);
  });

  it("round-trips through a decoder built from GS1's table, check character included", () => {
    for (const text of [
      "BOX-0001",
      "a.b_c-d",
      "2024.15.3",
      "1",
      "12",
      "123",
      "1234",
      "12345",
      "X12345678Y",
      "DHS 1987.004.0012",
      '~!@#$%^&*()_+{}|:"<>?`',
      "0".repeat(64),
    ]) {
      const widths = code128Widths(text);
      expect(widths).not.toBeNull();
      const decoded = decode(widths ?? []);
      expect(decoded).toEqual({ text, checkOk: true });
    }
  });

  it("refuses what Code Sets B and C can't carry", () => {
    expect(code128Values("")).toBeNull();
    expect(code128Values("Café")).toBeNull();
    expect(code128Values("tab\there")).toBeNull();
    expect(code128Values("x".repeat(81))).toBeNull();
  });
});
