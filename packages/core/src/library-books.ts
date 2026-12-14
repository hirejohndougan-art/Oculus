/**
 * A library catalogue for books (roadmap T-149, D-472): ISBNs checked and
 * kept as ISBN-13, and a MARC 21 bibliographic record copied into the
 * library-book template's fields (copy cataloguing and MARC import). The
 * template itself is `LIBRARY_BOOK_PRESET` (presets.ts).
 *
 * What is copied is plain text from the record's own fields, cleaned of
 * ISBD punctuation at the ends (" /", " :", " ;", a closing ","), never
 * guessed. Fields the record lacks stay out. Never throws.
 */
import type { MarcDataField, MarcRecord } from "./marc-export.js";

/** The digits (and X) of an ISBN as typed, hyphens and spaces left out; or undefined. */
function isbnCharacters(value: string): string | undefined {
  const text = value.replace(/[\s‐-―-]/g, "").toUpperCase();
  return /^(?:\d{9}[\dX]|\d{13})$/.test(text) ? text : undefined;
}

function isbn10Valid(isbn: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = isbn[i] ?? "";
    const d = c === "X" ? 10 : Number(c);
    if (c === "X" && i !== 9) return false;
    sum += d * (10 - i);
  }
  return sum % 11 === 0;
}

function isbn13Check(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

/**
 * An ISBN-10 or ISBN-13 as typed (hyphens and spaces allowed), checked by
 * its check digit and given back as ISBN-13 digits; undefined when it isn't
 * a valid ISBN.
 */
export function normalizeIsbn(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 40) return undefined;
  const isbn = isbnCharacters(value.trim());
  if (isbn === undefined) return undefined;
  if (isbn.length === 10) {
    if (!isbn10Valid(isbn)) return undefined;
    const first12 = `978${isbn.slice(0, 9)}`;
    return first12 + isbn13Check(first12);
  }
  if (!isbn.startsWith("978") && !isbn.startsWith("979")) return undefined;
  return isbn13Check(isbn.slice(0, 12)) === isbn[12] ? isbn : undefined;
}

/** An ISBN-13 of the 978 range as ISBN-10, for look-ups that know only that; else undefined. */
export function isbn13To10(isbn13: string): string | undefined {
  if (!/^978\d{10}$/.test(isbn13)) return undefined;
  const nine = isbn13.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(nine[i]) * (10 - i);
  const check = (11 - (sum % 11)) % 11;
  return nine + (check === 10 ? "X" : String(check));
}

/** The longest text one copied field keeps. */
const MAX_COPIED = 2_000;
const CONTROL = /[^\P{Cc}\t\n\r]/gu;

/** A subfield's text without ISBD's closing punctuation and spacing. */
function clean(value: string): string {
  return value
    .replace(CONTROL, "")
    .replace(/\s+/g, " ")
    .replace(/\s*[/:;,=]\s*$/, "")
    .replace(/^\s*\[(.*)\]\s*$/, "$1")
    .trim()
    .slice(0, MAX_COPIED);
}

function subfields(field: MarcDataField, codes: string): string[] {
  return field.subfields.filter((s) => codes.includes(s.code)).map((s) => s.value);
}

function joined(field: MarcDataField, codes: string, separator = " "): string {
  return clean(subfields(field, codes).map(clean).filter(Boolean).join(separator));
}

/** What a MARC record gives the library-book template: its title and fields. */
export interface BookFromMarc {
  readonly title: string;
  readonly fields: Readonly<Record<string, string | readonly string[]>>;
  /** ISBNs in the record that failed their check digit, as found (never stored). */
  readonly badIsbns: readonly string[];
}

/**
 * The library-book fields a MARC 21 bibliographic record gives: title (245
 * $a $n $p), authors (100, 110, 700, 710 $a), edition (250), place,
 * publisher and date (264, else 260), pages (300 $a $c), series (490),
 * ISBNs (020 $a, checked, as ISBN-13), LC (050), Dewey (082) and local
 * (090) call numbers, subjects (600, 610, 650, 651 $a with subdivisions),
 * language (041 $a, else 008/35-37), summary (520) and general note (500).
 * Undefined when the record has no title.
 */
export function bookFromMarc(record: MarcRecord): BookFromMarc | undefined {
  const all = (tag: string) => record.dataFields.filter((f) => f.tag === tag);
  const first = (tag: string) => all(tag)[0];
  const t245 = first("245");
  const title = t245 === undefined ? "" : joined(t245, "anp");
  if (title === "") return undefined;
  const fields: Record<string, string | readonly string[]> = {};
  const put = (key: string, value: string | undefined) => {
    if (value !== undefined && value !== "") fields[key] = value;
  };
  const putList = (key: string, values: readonly string[]) => {
    const kept = [...new Set(values.filter((v) => v !== ""))].slice(0, 50);
    if (kept.length > 0) fields[key] = Object.freeze(kept);
  };
  if (t245 !== undefined) {
    put("subtitle", joined(t245, "b"));
    put("statement_of_responsibility", joined(t245, "c"));
  }
  putList(
    "authors",
    ["100", "110", "700", "710"].flatMap((tag) => all(tag).map((f) => joined(f, "a"))),
  );
  const edition = first("250");
  if (edition !== undefined) put("edition", joined(edition, "a"));
  const imprint = all("264").find((f) => f.ind2 === "1") ?? first("264") ?? first("260");
  if (imprint !== undefined) {
    put("publication_place", joined(imprint, "a"));
    put("publisher", joined(imprint, "b"));
    const date = joined(imprint, "c")
      .replace(/^[©℗c]\s*/u, "")
      .replace(/\.$/, "");
    put("publication_date", /^\d{4}$/.test(date) ? date : undefined);
  }
  const extent = first("300");
  if (extent !== undefined) put("pages", joined(extent, "ac", " ; "));
  putList(
    "series",
    all("490").map((f) => joined(f, "a")),
  );
  const isbns: string[] = [];
  const bad: string[] = [];
  for (const f of all("020")) {
    for (const raw of subfields(f, "a")) {
      const candidate = raw.trim().split(/\s/)[0] ?? "";
      const isbn = normalizeIsbn(candidate);
      if (isbn !== undefined) isbns.push(isbn);
      else if (candidate !== "") bad.push(candidate.slice(0, 40));
    }
  }
  putList("isbn", isbns);
  const lc = first("050");
  if (lc !== undefined) put("lc_call_number", joined(lc, "ab"));
  const dewey = first("082");
  if (dewey !== undefined)
    put("dewey_number", clean((subfields(dewey, "a")[0] ?? "").replace(/\//g, "")));
  const local = first("090");
  if (local !== undefined) put("local_call_number", joined(local, "ab"));
  putList(
    "subjects",
    ["600", "610", "650", "651"].flatMap((tag) =>
      all(tag).map((f) => joined(f, "abcdvxyz", " -- ").replace(/\.$/, "")),
    ),
  );
  const lang041 = first("041");
  const lang008 = record.controlFields.find((c) => c.tag === "008")?.value.slice(35, 38) ?? "";
  const language =
    (lang041 === undefined ? "" : clean(subfields(lang041, "a")[0] ?? "")) ||
    (/^[a-z]{3}$/.test(lang008) ? lang008 : "");
  put("language", language);
  const summary = first("520");
  if (summary !== undefined) put("summary", joined(summary, "a"));
  const note = first("500");
  if (note !== undefined) put("general_note", joined(note, "a"));
  return Object.freeze({
    title: title.slice(0, 1000),
    fields: Object.freeze(fields),
    badIsbns: Object.freeze(bad),
  });
}
