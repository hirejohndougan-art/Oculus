/**
 * ID numbers in file names (T-114, D-233): the batch upload looks for an
 * organization's numbers in the names of the files a person drops, so a
 * scan named `DS5C740014_back.tif` can go onto the record that holds
 * DS5C740014.
 *
 * Only the name is read, never the file. Its folders and its last extension
 * are dropped (`photos/DS5C740014.back.jpg` is read as `DS5C740014.back`),
 * and the rest, at most `MAX_STEM_LENGTH` characters, is searched for:
 *
 * - **a type's format** (`pattern`, D-009), tried on every stretch of the
 *   name that starts and ends at a word edge, longest first; letters are
 *   also tried in capitals, so `ds5c740014` finds a `DS5C74####` number;
 * - **a type's automatic numbering** when it has no format: its prefix
 *   (case ignored) then at least its digits (`DHS-0001`), or a four-digit
 *   year, its separator and at least its digits (`2026.014`).
 *
 * A **word edge** is the start or end of the name or a character that is not
 * an ASCII letter or digit, so `DS5C7400141` is not read as DS5C740014 and
 * `aDS5C740014` is not either, while `DS5C740014-2`, `DS5C740014 (2)` and
 * `scan_DS5C740014` are. Types with neither a format nor automatic numbering
 * can't be recognised and are skipped.
 *
 * Every candidate is only a suggestion: the server looks each one up as a
 * number the person may see (staff search's identifier lookup, D-066), and
 * a person confirms the plan before anything is written.
 *
 * **Cost.** File names are typed by anyone, so the work is bounded: the name
 * is cut to `MAX_STEM_LENGTH` characters, and at most `MAX_TRIES_PER_TYPE`
 * stretches are tried for each format, each in time proportional to (its
 * length × the format's size) as `matchesIdentifierPattern` promises.
 */
import type { IdentifierType } from "./identifiers.js";
import {
  matchesIdentifierPattern,
  parseIdentifierPattern,
  type IdentifierPattern,
} from "./identifier-pattern.js";

/** The most characters of a name (after its folders and extension go) that are searched. */
export const MAX_STEM_LENGTH = 120;
/** The most stretches of one name tried against one format. */
export const MAX_TRIES_PER_TYPE = 2000;
/** The most candidates one name gives. */
export const MAX_CANDIDATES_PER_NAME = 5;

/** A number found in a file name. */
export interface FileNameCandidate {
  /** The identifier type it fits. */
  readonly typeKey: string;
  /** The number as it is written in the name. */
  readonly value: string;
}

type Matcher =
  | { readonly kind: "pattern"; readonly typeKey: string; readonly pattern: IdentifierPattern }
  | {
      readonly kind: "prefix";
      readonly typeKey: string;
      readonly prefix: string;
      readonly digits: number;
    }
  | {
      readonly kind: "year";
      readonly typeKey: string;
      readonly separator: string;
      readonly digits: number;
    };

/** The ways a file name can name a number of these types, checked once. */
export interface FileNameMatchers {
  /** @internal */
  readonly matchers: readonly Matcher[];
}

/**
 * Prepares the organization's identifier types for `identifierCandidates`.
 * A type whose format no longer parses, or with neither format nor automatic
 * numbering, is left out.
 */
export function fileNameMatchers(types: readonly IdentifierType[]): FileNameMatchers {
  const matchers: Matcher[] = [];
  for (const type of types) {
    if (type.pattern !== undefined) {
      const parsed = parseIdentifierPattern(type.pattern);
      if (parsed.ok) {
        matchers.push({ kind: "pattern", typeKey: type.key, pattern: parsed.value });
      }
      continue;
    }
    const auto = type.autoNumber;
    if (auto === undefined) continue;
    if (auto.style === "prefix") {
      if (auto.prefix.length > 0) {
        matchers.push({
          kind: "prefix",
          typeKey: type.key,
          prefix: auto.prefix.toLowerCase(),
          digits: Math.max(1, auto.digits),
        });
      }
    } else {
      matchers.push({
        kind: "year",
        typeKey: type.key,
        separator: auto.separator,
        digits: Math.max(1, auto.digits),
      });
    }
  }
  return Object.freeze({ matchers: Object.freeze(matchers) });
}

/** The part of a file name that is searched: no folders, no last extension, cut to length. */
export function fileNameStem(fileName: string): string {
  if (typeof fileName !== "string") return "";
  const base = fileName.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return Array.from(stem.normalize("NFC")).slice(0, MAX_STEM_LENGTH).join("");
}

function isWordChar(ch: string | undefined): boolean {
  return (
    ch !== undefined &&
    ((ch >= "0" && ch <= "9") || (ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z"))
  );
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

/** Where a number may start (`starts`) or end (`ends`, exclusive) in the characters. */
function edges(chars: readonly string[]): { starts: number[]; ends: Set<number> } {
  const starts: number[] = [];
  const ends = new Set<number>();
  for (let i = 0; i <= chars.length; i += 1) {
    const before = chars[i - 1];
    const here = chars[i];
    if (i < chars.length && !isWordChar(before)) starts.push(i);
    if (i > 0 && !isWordChar(here)) ends.add(i);
    // An edge inside a word too: between a letter or digit and anything else
    // that is a word character never counts, so nothing is added there.
  }
  return { starts, ends };
}

function findPattern(chars: readonly string[], m: Extract<Matcher, { kind: "pattern" }>): string[] {
  const { starts, ends } = edges(chars);
  const found: string[] = [];
  let tries = 0;
  let after = 0;
  for (const s of starts) {
    if (s < after) continue;
    const longest = Math.min(chars.length - s, m.pattern.maxLength);
    for (let len = longest; len >= m.pattern.minLength && len > 0; len -= 1) {
      if (!ends.has(s + len)) continue;
      tries += 1;
      if (tries > MAX_TRIES_PER_TYPE) return found;
      const text = chars.slice(s, s + len).join("");
      if (
        matchesIdentifierPattern(m.pattern, text) ||
        matchesIdentifierPattern(m.pattern, text.toUpperCase())
      ) {
        found.push(text);
        after = s + len;
        break;
      }
    }
  }
  return found;
}

function digitRun(chars: readonly string[], from: number): number {
  let end = from;
  while (isDigit(chars[end])) end += 1;
  return end;
}

function findPrefix(chars: readonly string[], m: Extract<Matcher, { kind: "prefix" }>): string[] {
  const prefix = Array.from(m.prefix);
  const found: string[] = [];
  const { starts } = edges(chars);
  let after = 0;
  for (const s of starts) {
    if (s < after) continue;
    let ok = s + prefix.length <= chars.length;
    for (let i = 0; ok && i < prefix.length; i += 1) {
      if ((chars[s + i] ?? "").toLowerCase() !== prefix[i]) ok = false;
    }
    if (!ok) continue;
    const from = s + prefix.length;
    const end = digitRun(chars, from);
    if (end - from < m.digits || isWordChar(chars[end])) continue;
    found.push(chars.slice(s, end).join(""));
    after = end;
  }
  return found;
}

function findYear(chars: readonly string[], m: Extract<Matcher, { kind: "year" }>): string[] {
  const found: string[] = [];
  const { starts } = edges(chars);
  let after = 0;
  for (const s of starts) {
    if (s < after) continue;
    const yearEnd = digitRun(chars, s);
    if (yearEnd - s !== 4 || chars[yearEnd] !== m.separator) continue;
    const from = yearEnd + 1;
    const end = digitRun(chars, from);
    if (end - from < m.digits || isWordChar(chars[end])) continue;
    found.push(chars.slice(s, end).join(""));
    after = end;
  }
  return found;
}

/**
 * The numbers `fileName` seems to hold, in the order they appear (then in
 * the order of the types), each once, at most `MAX_CANDIDATES_PER_NAME`.
 */
export function identifierCandidates(
  fileName: string,
  prepared: FileNameMatchers,
): readonly FileNameCandidate[] {
  const chars = Array.from(fileNameStem(fileName));
  if (chars.length === 0) return [];
  const hits: { at: number; order: number; candidate: FileNameCandidate }[] = [];
  const stem = chars.join("");
  prepared.matchers.forEach((m, order) => {
    const values =
      m.kind === "pattern"
        ? findPattern(chars, m)
        : m.kind === "prefix"
          ? findPrefix(chars, m)
          : findYear(chars, m);
    for (const value of values) {
      hits.push({ at: stem.indexOf(value), order, candidate: { typeKey: m.typeKey, value } });
    }
  });
  hits.sort((a, b) => a.at - b.at || a.order - b.order);
  const seen = new Set<string>();
  const out: FileNameCandidate[] = [];
  for (const h of hits) {
    const key = `${h.candidate.typeKey}\u0000${h.candidate.value.toUpperCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(Object.freeze(h.candidate));
    if (out.length >= MAX_CANDIDATES_PER_NAME) break;
  }
  return Object.freeze(out);
}

/** A title for a new record made from a file: its name without the extension, separators as spaces. */
export function titleFromFileName(fileName: string): string {
  const stem = fileNameStem(fileName).replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return stem === "" ? "Untitled file" : stem;
}
