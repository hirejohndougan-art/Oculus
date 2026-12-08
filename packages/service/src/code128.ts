/**
 * Code 128 barcodes for storage labels (T-133d, D-383): text to symbol
 * values and bar and space widths, drawn by label-pdf.ts.
 *
 * The symbol table (values 0 to 105 and the stop character) was read from
 * GS1 General Specifications, Release 26.0, section 5.4.3, Table 5-25
 * "Code 128 character encodation" (https://ref.gs1.org/standards/genspecs),
 * and checked row by row against Wikipedia's "Code 128" table: the two
 * agree on all 107 patterns. The tests also check what the symbology
 * guarantees of every pattern: three bars and three spaces, eleven modules,
 * an even number of bar modules, and no two alike. The check character is
 * GS1's 5.4.7.5.1: the start value plus each following value times its
 * position (1, 2, 3 …), modulo 103.
 *
 * Only Code Sets B (ASCII 32 to 126) and C (digit pairs) are used: storage
 * barcodes and ID numbers are printable ASCII, and Code Set C keeps runs of
 * digits short (ISO/IEC 15417's Annex E, "minimizing symbol length":
 * start in C for four or more leading digits, change to C for six or more
 * digits inside the data or four or more at its end). Text with any other
 * character isn't encoded (`null`); the label prints it as words only.
 */

/** Each symbol value's widths (bar, space, bar, space, bar, space), in modules, values 0 to 105. */
const PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232",
]; // prettier-ignore

/** The stop character: four bars and three spaces, thirteen modules. */
const STOP_PATTERN = "2331112";

export const CODE_C = 99;
export const CODE_B = 100;
export const START_B = 104;
export const START_C = 105;

/** The widths of symbol value `value` (0 to 105), in modules. */
export function code128Pattern(value: number): readonly number[] {
  const pattern = PATTERNS[value];
  if (pattern === undefined) throw new RangeError(`No Code 128 symbol value ${String(value)}.`);
  return Array.from(pattern, Number);
}

/** The stop character's widths, in modules. */
export function code128Stop(): readonly number[] {
  return Array.from(STOP_PATTERN, Number);
}

/** The check character for a start value and the data values after it (GS1 5.4.7.5.1). */
export function code128Check(values: readonly number[]): number {
  let sum = values[0] ?? 0;
  for (let i = 1; i < values.length; i += 1) sum += (values[i] ?? 0) * i;
  return sum % 103;
}

/** The longest text encoded (a storage barcode is at most 64 characters, D-290). */
export const MAX_CODE128_TEXT = 80;

function isDigit(text: string, at: number): boolean {
  const code = text.charCodeAt(at);
  return code >= 48 && code <= 57;
}

function digitsFrom(text: string, at: number): number {
  let end = at;
  while (end < text.length && isDigit(text, end)) end += 1;
  return end - at;
}

/**
 * `text` as symbol values: a start, the data (Code Sets B and C) and the
 * check character, without the stop. `null` when it can't be encoded:
 * empty, longer than MAX_CODE128_TEXT, or with a character outside ASCII
 * 32 to 126.
 */
export function code128Values(text: string): number[] | null {
  if (text.length === 0 || text.length > MAX_CODE128_TEXT) return null;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 32 || code > 126) return null;
  }
  const values: number[] = [];
  const lead = digitsFrom(text, 0);
  // All digits: C for two or four or more (three are shorter in B: three symbols, not four).
  let inC = lead === text.length ? lead === 2 || lead >= 4 : lead >= 4;
  values.push(inC ? START_C : START_B);
  let at = 0;
  while (at < text.length) {
    if (inC) {
      if (digitsFrom(text, at) >= 2) {
        values.push(Number(text.slice(at, at + 2)));
        at += 2;
        continue;
      }
      values.push(CODE_B);
      inC = false;
      continue;
    }
    const run = digitsFrom(text, at);
    const toEnd = at + run === text.length;
    if (run >= 6 || (toEnd && run >= 4)) {
      // An odd run keeps its first digit in B, so C takes whole pairs.
      if (run % 2 === 1) {
        values.push(text.charCodeAt(at) - 32);
        at += 1;
      }
      values.push(CODE_C);
      inC = true;
      continue;
    }
    values.push(text.charCodeAt(at) - 32);
    at += 1;
  }
  values.push(code128Check(values));
  return values;
}

/**
 * The whole symbol's bar and space widths in modules (bar first), from the
 * start character to the stop, without the quiet zones (each at least 10
 * modules, which the caller leaves). `null` when `text` can't be encoded.
 */
export function code128Widths(text: string): number[] | null {
  const values = code128Values(text);
  if (values === null) return null;
  const widths: number[] = [];
  for (const value of values) widths.push(...code128Pattern(value));
  widths.push(...code128Stop());
  return widths;
}

/** The quiet zone each side of a Code 128 symbol, in modules (GS1 5.4.4.2). */
export const CODE128_QUIET_ZONE = 10;
