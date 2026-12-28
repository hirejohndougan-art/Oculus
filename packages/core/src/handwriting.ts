/**
 * Handwriting read by a machine on another computer and checked by a person
 * (T-217, D-1475): reading what comes back, how wrong it was once a person has
 * corrected it, and where the corrected words are on the page. Its own entry
 * point (`@oculus/core/handwriting`), so start-up doesn't carry it.
 *
 * A machine's reading is a draft and nothing more. It never becomes a page's
 * text by itself.
 */
import { isPlainObject, issue, textProblem, type Validated } from "./issues.js";

/** The most lines one page has. */
export const MAX_HANDWRITING_LINES = 500;
/** The most characters one line has. */
export const MAX_HANDWRITING_LINE = 1_000;
/** The most characters one page has. */
export const MAX_HANDWRITING_TEXT = 20_000;
/** The most pages one set for the other computer holds. */
export const HANDWRITING_SET_PAGES = 10;
/** The largest side, in pixels, of the pictures sent out and compared with. */
export const HANDWRITING_PICTURE_SIDE = 3_000;
/** What the set's list and the results file call themselves. */
export const HANDWRITING_SET_FORMAT = "oculus-handwriting-pages";
export const HANDWRITING_RESULTS_FORMAT = "oculus-handwriting-results";

/** Left, top, width and height, in the picture's pixels. */
export type HandwritingBox = readonly [number, number, number, number];

export interface HandwritingLine {
  readonly text: string;
  readonly box: HandwritingBox;
  /** How sure the machine was, 0 to 100. */
  readonly sure?: number;
  /** Where each of its words is, in order; left out when they weren't told apart. */
  readonly words?: readonly HandwritingBox[];
}

export interface HandwritingReading {
  readonly engine: string;
  /** The picture's size the boxes are in. */
  readonly width: number;
  readonly height: number;
  readonly lines: readonly HandwritingLine[];
}

/** A line as a person has it: the machine's line it was (`from`), or none for one they added. */
export interface CorrectedLine {
  readonly from: number | null;
  readonly text: string;
}

/** Text on one line, composed, without control characters or doubled spaces. */
const oneLine = (text: string): string =>
  text
    .normalize("NFC")
    // eslint-disable-next-line no-control-regex -- matching control characters is the point
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();

const wordsOf = (text: string): string[] => text.split(/\s+/u).filter((w) => w !== "");

function boxIn(value: unknown, width: number, height: number): HandwritingBox | undefined {
  if (!Array.isArray(value) || value.length !== 4) return undefined;
  const all = value as unknown[];
  if (!all.every((n): n is number => typeof n === "number" && Number.isFinite(n))) return undefined;
  const [x = 0, y = 0, w = 0, h = 0] = all;
  // A line may reach a little past the picture's edge: what is on it counts.
  const left = Math.min(Math.max(0, Math.floor(x)), width - 1);
  const top = Math.min(Math.max(0, Math.floor(y)), height - 1);
  const right = Math.min(Math.max(left + 1, Math.ceil(x + w)), width);
  const bottom = Math.min(Math.max(top + 1, Math.ceil(y + h)), height);
  return [left, top, right - left, bottom - top];
}

const refuse = (path: (string | number)[], code: string, message: string) =>
  ({ ok: false, issues: [issue(path, code, message)] }) as const;

/** One page of a results file, checked: a line with no words on it is left out. */
export function checkReading(input: unknown): Validated<HandwritingReading> {
  if (!isPlainObject(input)) return refuse([], "not_a_reading", "This isn't a page's reading.");
  const { engine, width, height, lines } = input;
  if (typeof engine !== "string" || !/^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,99}$/.test(engine)) {
    return refuse(["engine"], "invalid_engine", "Name the program and model that read the page.");
  }
  const side = (n: unknown): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= 100_000;
  if (!side(width) || !side(height)) {
    return refuse(["width"], "invalid_size", "Give the picture's width and height in pixels.");
  }
  if (!Array.isArray(lines) || lines.length > MAX_HANDWRITING_LINES) {
    return refuse(
      ["lines"],
      "invalid_lines",
      `A page has at most ${String(MAX_HANDWRITING_LINES)} lines.`,
    );
  }
  const out: HandwritingLine[] = [];
  let length = 0;
  for (const [n, line] of (lines as unknown[]).entries()) {
    const at = ["lines", n];
    if (!isPlainObject(line) || typeof line.text !== "string") {
      return refuse(at, "invalid_line", "A line is its text and where it is.");
    }
    const text = oneLine(line.text);
    const box = boxIn(line.box, width, height);
    if (box === undefined || text.length > MAX_HANDWRITING_LINE || textProblem(text)) {
      return refuse(at, "invalid_line", "A line is its text and where it is.");
    }
    if (text === "") continue;
    length += text.length + 1;
    const { sure, words } = line;
    const boxes = Array.isArray(words)
      ? (words as unknown[]).slice(0, 1_000).map((w) => boxIn(w, width, height))
      : [];
    out.push({
      text,
      box,
      ...(typeof sure === "number" && sure >= 0 && sure <= 100 ? { sure: Math.round(sure) } : {}),
      // Of use only when each word has one.
      ...(boxes.length === wordsOf(text).length && boxes.every((b) => b !== undefined)
        ? { words: boxes }
        : {}),
    });
  }
  if (length > MAX_HANDWRITING_TEXT) {
    return refuse(["lines"], "too_long", "The page's text is too long.");
  }
  if (out.length === 0) return refuse(["lines"], "nothing_read", "Nothing was read on the page.");
  return { ok: true, value: { engine, width, height, lines: out } };
}

/** What a person made of a reading, checked; a line they emptied is left out. */
export function checkCorrected(
  input: unknown,
  /** How many lines the machine read. */
  read: number,
): Validated<readonly CorrectedLine[]> {
  if (!Array.isArray(input) || input.length > MAX_HANDWRITING_LINES) {
    return refuse(
      ["lines"],
      "invalid_lines",
      `A page has at most ${String(MAX_HANDWRITING_LINES)} lines.`,
    );
  }
  const out: CorrectedLine[] = [];
  const seen = new Set<number>();
  let length = 0;
  for (const [n, line] of (input as unknown[]).entries()) {
    const from: unknown = isPlainObject(line) ? line.from : undefined;
    const text: unknown = isPlainObject(line) ? line.text : undefined;
    const known =
      typeof from === "number" && Number.isSafeInteger(from) && from >= 0 && from < read;
    if (typeof text !== "string" || (from !== null && !(known && !seen.has(from)))) {
      return refuse(["lines", n], "invalid_line", "A line is its text and the line it was.");
    }
    if (known) seen.add(from);
    const clean = oneLine(text);
    if (clean.length > MAX_HANDWRITING_LINE || textProblem(clean) !== undefined) {
      return refuse(
        ["lines", n],
        "invalid_text",
        `A line has at most ${String(MAX_HANDWRITING_LINE)} characters, all of them visible.`,
      );
    }
    if (clean === "") continue;
    length += clean.length + 1;
    out.push({ from: known ? from : null, text: clean });
  }
  if (length > MAX_HANDWRITING_TEXT) {
    return refuse(["lines"], "too_long", "The page's text is too long.");
  }
  return { ok: true, value: out };
}

/** How many single changes (one put in, taken out or swapped) turn `a` into `b`. */
export function changesBetween<T>(a: readonly T[], b: readonly T[]): number {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const width = endB - start;
  let row = Uint32Array.from({ length: width + 1 }, (_, n) => n);
  let next = new Uint32Array(width + 1);
  for (let i = start; i < endA; i += 1) {
    next[0] = i - start + 1;
    for (let j = 0; j < width; j += 1) {
      const swap = (row[j] ?? 0) + (a[i] === b[start + j] ? 0 : 1);
      next[j + 1] = Math.min(swap, (row[j + 1] ?? 0) + 1, (next[j] ?? 0) + 1);
    }
    [row, next] = [next, row];
  }
  return row[width] ?? 0;
}

/** How a reading did against the text a person approved. */
export interface ReadingErrors {
  readonly characters: number;
  readonly wrongCharacters: number;
  readonly words: number;
  readonly wrongWords: number;
}

/**
 * The errors of a reading, counted as is usual for handwriting: the single
 * changes that turn it into the approved text, by character and by word,
 * beside how many the approved text has. Spaces and line ends count as one.
 */
export function readingErrors(read: string, approved: string): ReadingErrors {
  const plain = (text: string) => wordsOf(text.normalize("NFC")).join(" ");
  const from = Array.from(plain(read));
  const to = Array.from(plain(approved));
  const words = wordsOf(plain(approved));
  return {
    characters: to.length,
    wrongCharacters: changesBetween(from, to),
    words: words.length,
    wrongWords: changesBetween(wordsOf(plain(read)), words),
  };
}

/**
 * Where the approved words are, in the form a page's word boxes are kept
 * (T-157a: `<left> <top> <width> <height> <word>` a line). A line whose words
 * still match the machine's in number keeps its boxes; in one that doesn't,
 * the words share the line by their length. A line a person added has none.
 */
export function correctedWordBoxes(
  reading: Pick<HandwritingReading, "lines">,
  corrected: readonly CorrectedLine[],
): string {
  const out: string[] = [];
  for (const { from, text } of corrected) {
    const line = from === null ? undefined : reading.lines[from];
    if (line === undefined) continue;
    const words = wordsOf(text);
    const [x, y, w, h] = line.box;
    const total = words.reduce((sum, word) => sum + word.length + 1, -1);
    let at = 0;
    for (const [n, word] of words.entries()) {
      const box: HandwritingBox =
        line.words?.length === words.length
          ? (line.words[n] ?? line.box)
          : [
              Math.floor(x + (w * at) / total),
              y,
              Math.max(1, Math.floor((w * word.length) / total)),
              h,
            ];
      at += word.length + 1;
      out.push(`${box.join(" ")} ${word}`);
    }
  }
  return out.join("\n");
}
