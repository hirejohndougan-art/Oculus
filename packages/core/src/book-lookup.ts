/**
 * Looking a book up for copy cataloguing (roadmap T-149b, D-476): the one
 * address a look-up asks (Open Library, over HTTPS), and what its answers
 * give the library-book template's fields (D-472's keys). The server makes
 * the request (`/api/book-lookup`); nothing about the record is sent but
 * the ISBN or the title words typed. Answers are data: every value is
 * plain text, cut to a length, and an ISBN is kept only when its check
 * digit is right. Nothing is saved by a look-up; the cataloguer fills the
 * form from it and saves as always. Never throws.
 */
import { normalizeIsbn } from "./library-books.js";

/** The one host book look-ups ask. */
export const BOOK_LOOKUP_HOST = "openlibrary.org";
/** The most results a title search gives. */
export const MAX_BOOK_RESULTS = 10;
/** The largest answer read, in bytes. */
export const MAX_BOOK_REPLY_BYTES = 512 * 1024;

const MAX_TEXT = 1_000;
const MAX_LIST = 50;
const CONTROL = /[^\P{Cc}\t\n\r]/gu;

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
