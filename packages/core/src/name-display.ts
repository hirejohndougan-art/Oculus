/**
 * A heading as a person reads it (S-2870): "Marsh, Ada, 1866-1934" is filed
 * that way, and a card says "Ada Marsh", 1866 to 1934. The heading itself is
 * never changed; a card shows it beside this as what the name is filed under.
 *
 * Only a person's heading is turned round, and only when it reads as the
 * order the name composer writes (authority-names.ts, D-295): `Surname,
 * Forenames (Fuller form), Title, Dates`. Anything else is said as it is, so
 * a wrong guess never makes a wrong name. Pure, never throws.
 */

/** The heading's own dates, at its end: `1866-1934`, `1946-`, `active 1890`. */
const DATES =
  /,\s*((?:(?:active|approximately|about|circa|ca\.|c\.|born|died|b\.|d\.)\s+)?\d{3,4}\??(?:\s*[-–]\s*(?:(?:approximately|about|circa|ca\.|c\.)\s+)?(?:\d{3,4}\??)?)?)\s*$/iu;

/** Words after a name that stay after it: "Jr.", "III". */
const SUFFIX = /^(?:jr|sr|ii|iii|iv|v|esq|m\.?d|ph\.?d)\.?$/iu;

export interface NameDisplay {
  /** The name in the order it is said. */
  readonly name: string;
  /** The dates the heading ends with, in words ("1866 to 1934"); absent for none. */
  readonly dates?: string;
}

/** How a span of dates is said, in the reader's language. */
export interface DateWords {
  readonly to: (from: string, until: string) => string;
  readonly from: (from: string) => string;
  readonly until: (until: string) => string;
}

const ENGLISH: DateWords = {
  to: (a, b) => `${a} to ${b}`,
  from: (a) => `From ${a}`,
  until: (b) => `Until ${b}`,
};

/** Dates as a card says them: `1866-1934` and EDTF's `1866/1934` are "1866 to 1934". */
export function datesInWords(text: string, words: DateWords = ENGLISH): string {
  const plain = text.replace(/\s+/g, " ").trim();
  const span = /^(\d{3,4}|\.\.|X{4})?\s*[-–/]\s*(\d{3,4}|\.\.|X{4})?$/u.exec(plain) ?? undefined;
  if (span === undefined) return /^X{4}$/u.test(plain) ? "" : plain;
  const known = (part: string | undefined) =>
    part === undefined || part === ".." || part === "XXXX" ? undefined : part;
  const a = known(span[1]);
  const b = known(span[2]);
  if (a !== undefined && b !== undefined) {
    return a === b ? a : words.to(a, b);
  }
  if (a !== undefined) return words.from(a);
  if (b !== undefined) return words.until(b);
  return "";
}

/** The heading of an authority, as a card says it (`agentType` null for a place or event). */
export function nameDisplay(
  heading: string,
  agentType: string | null | undefined,
  words?: DateWords,
): NameDisplay {
  if (agentType !== "person") return Object.freeze({ name: heading });
  const found = DATES.exec(heading);
  const dates = found?.[1] === undefined ? undefined : datesInWords(found[1], words);
  const rest = found === null ? heading : heading.slice(0, found.index);
  const parts = rest.split(",").map((p) => p.trim());
  const said = (name: string): NameDisplay =>
    Object.freeze({ name, ...(dates === undefined || dates === "" ? {} : { dates }) });
  if (parts.some((p) => p === "") || parts.length > 3) return Object.freeze({ name: heading });
  const [surname, forenames, last] = parts;
  if (surname === undefined || forenames === undefined) return said(rest.trim());
  // "Marsh, Jr." has no forenames to put first.
  if (SUFFIX.test(forenames)) return said(rest.trim());
  if (last === undefined) return said(`${forenames} ${surname}`);
  return said(
    SUFFIX.test(last) ? `${forenames} ${surname} ${last}` : `${forenames} ${surname}, ${last}`,
  );
}
