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
  /** The date of publication in the record's words, when it isn't one plain year (never stored). */
  readonly unreadDate?: string;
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
  let unreadDate: string | undefined;
  const imprint = all("264").find((f) => f.ind2 === "1") ?? first("264") ?? first("260");
  if (imprint !== undefined) {
    put("publication_place", joined(imprint, "a"));
    put("publisher", joined(imprint, "b"));
    const date = joined(imprint, "c")
      .replace(/^[©℗c]\s*/u, "")
      .replace(/\.$/, "");
    if (/^\d{4}$/.test(date)) put("publication_date", date);
    else if (date !== "") unreadDate = date;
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
      all(tag).map((f) =>
        // The name with its parts and dates is one heading; what follows subdivides it.
        [clean(subfields(f, "abcd").join(" ")), ...subfields(f, "vxyz").map(clean)]
          .filter((part) => part !== "")
          .map((part, i, parts) => (i === parts.length - 1 ? part.replace(/\.$/, "") : part))
          .join(" -- "),
      ),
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
    ...(unreadDate === undefined ? {} : { unreadDate }),
  });
}

/** One record of a MARC file as a book import would make it (T-149c, D-477). */
export interface BookImportRow {
  /** Its place in the file, from 1. */
  readonly record: number;
  readonly status: "create" | "refused";
  readonly title?: string;
  /** Why it would be refused, or what was left out: plain sentences. */
  readonly problems: readonly string[];
  /** ISBNs in it that failed their check digit, as found (never stored). */
  readonly badIsbns: readonly string[];
  /** The fields it would be made with: only the template's, a list where the field repeats. */
  readonly fields?: Readonly<Record<string, string | readonly string[]>>;
}

/**
 * What a book import would make of a file's records (T-149c, D-477), each
 * checked on its own: a record that can't be read, or has no title, is
 * refused; otherwise its title and the fields `bookFromMarc` gives that the
 * template has (a repeatable field as a list, another as the values
 * joined by "; "). Fields the template lacks are named in its problems, so
 * nothing is dropped silently. Never throws.
 */
export function planBookImport(
  records: readonly (
    | { readonly ok: true; readonly value: MarcRecord }
    | { readonly ok: false; readonly issues: readonly { readonly message: string }[] }
  )[],
  template: {
    readonly fields: readonly { readonly key: string; readonly repeatable: boolean }[];
  },
): readonly BookImportRow[] {
  const byKey = new Map(template.fields.map((f) => [f.key, f]));
  return Object.freeze(
    records.map((read, i): BookImportRow => {
      const record = i + 1;
      if (!read.ok) {
        return Object.freeze({
          record,
          status: "refused",
          problems: Object.freeze(read.issues.map((x) => x.message)),
          badIsbns: Object.freeze([]),
        });
      }
      const book = bookFromMarc(read.value);
      if (book === undefined) {
        return Object.freeze({
          record,
          status: "refused",
          problems: Object.freeze(["It has no title (MARC 245)."]),
          badIsbns: Object.freeze([]),
        });
      }
      const fields: Record<string, string | readonly string[]> = {};
      const left: string[] = [];
      for (const [key, value] of Object.entries(book.fields)) {
        const field = byKey.get(key);
        if (field === undefined) {
          left.push(key);
          continue;
        }
        const values = typeof value === "string" ? [value] : [...value];
        fields[key] = field.repeatable ? Object.freeze(values) : values.join("; ");
      }
      const problems = [
        ...(left.length === 0
          ? []
          : [`The template has no field for: ${left.join(", ")}. Those values are left out.`]),
        ...(book.badIsbns.length === 0
          ? []
          : [`ISBNs that failed their check digit are left out: ${book.badIsbns.join(", ")}.`]),
        ...(book.unreadDate === undefined
          ? []
          : [
              `The date of publication, "${book.unreadDate.slice(0, 200)}", isn't one plain year, so it is left out.`,
            ]),
      ];
      return Object.freeze({
        record,
        status: "create",
        title: book.title,
        problems: Object.freeze(problems),
        badIsbns: book.badIsbns,
        fields: Object.freeze(fields),
      });
    }),
  );
}

// ---------------------------------------------------------------------------
/*
 * Looking a book up for copy cataloguing (roadmap T-149b, D-476): the one
 * address a look-up asks (Open Library, over HTTPS), and what its answers
 * give the library-book template's fields (D-472's keys). The server makes
 * the request (`/api/book-lookup`); nothing about the record is sent but
 * the ISBN or the title words typed. Answers are data: every value is
 * plain text, cut to a length, and an ISBN is kept only when its check
 * digit is right. Nothing is saved by a look-up; the cataloguer fills the
 * form from it and saves as always. Never throws.
 */
/** The one host book look-ups ask. */
export const BOOK_LOOKUP_HOST = "openlibrary.org";
/** The most results a title search gives. */
export const MAX_BOOK_RESULTS = 10;
/** The largest answer read, in bytes. */
export const MAX_BOOK_REPLY_BYTES = 512 * 1024;

const MAX_TEXT = 1_000;
const MAX_LIST = 50;

/** A look-up: by ISBN (checked, as ISBN-13), or by title words (1 to 200 characters). */
export type BookQuery = { readonly isbn: string } | { readonly title: string };

/** A query from what was typed: an ISBN when `isbn` is one, else the title words; or undefined. */
export function bookQuery(isbn: unknown, title: unknown): BookQuery | undefined {
  if (typeof isbn === "string" && isbn.trim() !== "") {
    const checked = normalizeIsbn(isbn);
    return checked === undefined ? undefined : { isbn: checked };
  }
  if (typeof title !== "string") return undefined;
  const words = title.replace(/\s+/g, " ").trim();
  if (words === "" || words.length > 200 || /\p{Cc}/u.test(words)) return undefined;
  return { title: words };
}

/** The address a query asks. */
export function bookLookupUrl(query: BookQuery): URL {
  if ("isbn" in query) {
    const url = new URL(`https://${BOOK_LOOKUP_HOST}/api/books`);
    url.searchParams.set("bibkeys", `ISBN:${query.isbn}`);
    url.searchParams.set("format", "json");
    url.searchParams.set("jscmd", "data");
    return url;
  }
  const url = new URL(`https://${BOOK_LOOKUP_HOST}/search.json`);
  url.searchParams.set("title", query.title);
  url.searchParams.set("limit", String(MAX_BOOK_RESULTS));
  url.searchParams.set("fields", "title,subtitle,author_name,first_publish_year,publisher,isbn");
  return url;
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const out = String(value).replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  return out === "" ? undefined : out;
}

function list(value: unknown, pick: (item: unknown) => string | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value.slice(0, MAX_LIST * 2)) {
    const v = pick(item);
    if (v !== undefined && !out.includes(v)) out.push(v);
    if (out.length >= MAX_LIST) break;
  }
  return out;
}

const named = (item: unknown): string | undefined =>
  typeof item === "object" && item !== null ? text((item as { name?: unknown }).name) : text(item);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** What a look-up gives the library-book form: its title and fields (D-472's keys). */
export interface BookFound {
  readonly title: string;
  readonly fields: Readonly<Record<string, string | readonly string[]>>;
}

/** A plain year from a date as Open Library writes it ("1988", "June 1988"), or undefined. */
function yearOf(value: unknown): string | undefined {
  const t = text(value);
  const m = t === undefined ? null : /(?:^|\D)(1[0-9]{3}|20[0-9]{2})(?:\D|$)/.exec(t);
  return m?.[1];
}

/**
 * The book in an answer to `/api/books?bibkeys=ISBN:<isbn>&jscmd=data`:
 * title, subtitle, authors, statement of responsibility, publishers and
 * places, the year, pages, ISBNs (checked, as ISBN-13, the one asked
 * first), LC and Dewey call numbers and subjects. Undefined when the answer
 * holds no book with a title.
 */
export function bookFromOpenLibrary(answer: unknown, isbn: string): BookFound | undefined {
  if (!isObject(answer)) return undefined;
  const book = answer[`ISBN:${isbn}`];
  if (!isObject(book)) return undefined;
  const title = text(book.title);
  if (title === undefined) return undefined;
  const fields: Record<string, string | readonly string[]> = {};
  const put = (key: string, value: string | undefined) => {
    if (value !== undefined) fields[key] = value;
  };
  const putList = (key: string, values: readonly string[]) => {
    if (values.length > 0) fields[key] = Object.freeze([...values]);
  };
  put("subtitle", text(book.subtitle));
  putList("authors", list(book.authors, named));
  put("statement_of_responsibility", text(book.by_statement));
  put("publisher", list(book.publishers, named).join(" ; ") || undefined);
  put("publication_place", list(book.publish_places, named).join(" ; ") || undefined);
  put("publication_date", yearOf(book.publish_date));
  const pages = book.number_of_pages;
  if (typeof pages === "number" && Number.isInteger(pages) && pages > 0 && pages < 100_000) {
    put("pages", `${String(pages)} pages`);
  } else put("pages", text(book.pagination));
  const ids = isObject(book.identifiers) ? book.identifiers : {};
  const isbns = [
    isbn,
    ...list(ids.isbn_13, text).map((v) => normalizeIsbn(v)),
    ...list(ids.isbn_10, text).map((v) => normalizeIsbn(v)),
  ].filter((v): v is string => v !== undefined);
  putList("isbn", [...new Set(isbns)]);
  const classes = isObject(book.classifications) ? book.classifications : {};
  put("lc_call_number", list(classes.lc_classifications, text)[0]);
  put("dewey_number", list(classes.dewey_decimal_class, text)[0]?.replace(/\//g, ""));
  putList("subjects", list(book.subjects, named));
  return Object.freeze({ title, fields: Object.freeze(fields) });
}

/** One title search result: enough to choose, and its ISBN to look up whole. */
export interface BookResult {
  readonly title: string;
  readonly authors: readonly string[];
  readonly year?: string;
  readonly publisher?: string;
  /** A checked ISBN-13 of it, when the result lists one. */
  readonly isbn?: string;
}

/** The results in an answer to `/search.json?title=…`, at most `MAX_BOOK_RESULTS`. */
export function bookResults(answer: unknown): readonly BookResult[] {
  if (!isObject(answer) || !Array.isArray(answer.docs)) return Object.freeze([]);
  const out: BookResult[] = [];
  for (const doc of answer.docs.slice(0, MAX_BOOK_RESULTS)) {
    if (!isObject(doc)) continue;
    const main = text(doc.title);
    if (main === undefined) continue;
    const sub = text(doc.subtitle);
    const year = yearOf(doc.first_publish_year);
    const publisher = list(doc.publisher, text)[0];
    const isbn = list(doc.isbn, text)
      .map((v) => normalizeIsbn(v))
      .find((v) => v !== undefined);
    out.push(
      Object.freeze({
        title: sub === undefined ? main : `${main}: ${sub}`.slice(0, MAX_TEXT),
        authors: Object.freeze(list(doc.author_name, text).slice(0, 10)),
        ...(year === undefined ? {} : { year }),
        ...(publisher === undefined ? {} : { publisher }),
        ...(isbn === undefined ? {} : { isbn }),
      }),
    );
  }
  return Object.freeze(out);
}

// ---------------------------------------------------------------------------
// Spine labels (T-149d, D-477)

/** The most lines a spine label prints. */
export const MAX_SPINE_LINES = 6;

/**
 * A call number split onto lines as libraries print them on a spine
 * (T-149d): LC ("F394.G2 S65 1998") as its class letters, class number,
 * each cutter and the rest ("F", "394", ".G2", "S65", "1998"); Dewey and
 * local numbers at their spaces ("976.4139 SMI" as "976.4139", "SMI"). At
 * most `MAX_SPINE_LINES`, the last holding whatever is left. Empty when
 * there is no number.
 */
export function callNumberLines(value: unknown, scheme: "lc" | "dewey" | "local"): string[] {
  if (typeof value !== "string") return [];
  const text = value.replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (text === "") return [];
  let parts: string[];
  const lc = scheme === "lc" ? /^([A-Z]{1,3})\s*(\d+(?:\.\d+)?)\s*(.*)$/.exec(text) : null;
  if (lc !== null) {
    const rest = (lc[3] ?? "")
      .split(" ")
      .filter(Boolean)
      // A cutter run on to the one before it (".G2S65") starts a line of its own.
      .flatMap((token) => token.split(/(?<=\d)(?=\.?[A-Z]\d)/));
    parts = [lc[1] ?? "", lc[2] ?? "", ...rest];
  } else {
    parts = text.split(" ");
  }
  parts = parts.filter((p) => p !== "");
  if (parts.length > MAX_SPINE_LINES) {
    parts = [...parts.slice(0, MAX_SPINE_LINES - 1), parts.slice(MAX_SPINE_LINES - 1).join(" ")];
  }
  return parts;
}

/**
 * A book's call number and the scheme it is in (T-149d): the local number
 * when there is one (a library that shelves by neither), else LC, else
 * Dewey; undefined when the record holds none.
 */
export function bookCallNumber(
  fields: Readonly<Record<string, unknown>>,
): { readonly value: string; readonly scheme: "lc" | "dewey" | "local" } | undefined {
  const first = (key: string): string | undefined => {
    const v = fields[key];
    const s: unknown = Array.isArray(v)
      ? (v as unknown[]).find((x) => typeof x === "string" && x.trim() !== "")
      : v;
    return typeof s === "string" && s.trim() !== "" ? s.trim() : undefined;
  };
  const local = first("local_call_number");
  if (local !== undefined) return { value: local, scheme: "local" };
  const lc = first("lc_call_number");
  if (lc !== undefined) return { value: lc, scheme: "lc" };
  const dewey = first("dewey_number");
  if (dewey !== undefined) return { value: dewey, scheme: "dewey" };
  return undefined;
}
