/**
 * The Library of Congress's catalog as a second place to look a book up
 * (S-484, D-714, beside Open Library, D-476): the one address asked, over
 * HTTPS, and the books in its answer.
 *
 * Its SRU service is version 1.1 at `https://lx2.loc.gov/sru/lcdb`, as its
 * own guidelines give it
 * (https://loc.gov/standards/z3950/lcserver.html, updated 2026-04-30). It
 * answers MARCXML, read by `parseXml` (no DTD, no entities, bounded) and
 * copied by `bookFromMarc`, as a MARC file is. Only the ISBN or title words
 * typed are sent. Answers are data: plain text, never followed. Never throws.
 *
 * Part of `@oculus/core/marc`, so the XML reader loads only for a look-up.
 */
import { issue, type Validated } from "./issues.js";
import {
  MAX_BOOK_RESULTS,
  bookFromMarc,
  isbn13To10,
  type BookFound,
  type BookQuery,
  type BookResult,
} from "./library-books.js";
import { MARCXML_NAMESPACE } from "./marc-export.js";
import { recordFromXml } from "./marc-read.js";
import { parseXml, type XmlElement } from "./xml-tree.js";

/** The one host asked. */
export const LOC_BOOK_HOST = "lx2.loc.gov";

/** The address a query asks, for at most `MAX_BOOK_RESULTS` records. */
export function locBookUrl(query: BookQuery): URL {
  let cql: string;
  if ("isbn" in query) {
    // Digits only, by the check that made them; older records hold only the ISBN-10.
    const ten = isbn13To10(query.isbn);
    cql = `bath.isbn=${query.isbn}${ten === undefined ? "" : ` or bath.isbn=${ten}`}`;
  } else {
    // Inside one quoted term: nothing typed can end it or stand for other letters.
    cql = `dc.title="${query.title
      .replace(/["\\?*^]/g, " ")
      .replace(/\s+/g, " ")
      .trim()}"`;
  }
  const url = new URL(`https://${LOC_BOOK_HOST}/sru/lcdb`);
  url.searchParams.set("version", "1.1");
  url.searchParams.set("operation", "searchRetrieve");
  url.searchParams.set("query", cql);
  url.searchParams.set("maximumRecords", String(MAX_BOOK_RESULTS));
  url.searchParams.set("recordSchema", "marcxml");
  url.searchParams.set("recordPacking", "xml");
  return url;
}

const under = (parent: XmlElement | undefined, name: string): XmlElement[] =>
  (parent?.children ?? []).filter((c): c is XmlElement => typeof c !== "string" && c.name === name);

/**
 * The books in an answer, those that can't be read or have no title left
 * out; refused when it isn't an SRU answer, or says only what went wrong.
 */
export function locBooks(bytes: Uint8Array): Validated<readonly BookFound[]> {
  const parsed = parseXml(bytes);
  if (!parsed.ok) return parsed;
  const root = parsed.value;
  const refuse = (code: string, message: string): Validated<never> => ({
    ok: false,
    issues: [issue([], code, message)],
  });
  if (root.name !== "searchRetrieveResponse") {
    return refuse("not_sru", "This isn't a catalog's answer.");
  }
  const records = under(under(root, "records")[0], "record").slice(0, MAX_BOOK_RESULTS);
  if (records.length === 0 && under(root, "diagnostics").length > 0) {
    return refuse("diagnostic", "The catalog couldn't answer.");
  }
  const books = records.flatMap((entry) => {
    const marc = under(under(entry, "recordData")[0], "record")[0];
    if (marc === undefined || (marc.ns !== MARCXML_NAMESPACE && marc.ns !== "")) return [];
    const read = recordFromXml(marc);
    const book = read.ok ? bookFromMarc(read.value) : undefined;
    return book === undefined ? [] : [Object.freeze({ title: book.title, fields: book.fields })];
  });
  return { ok: true, value: Object.freeze(books) };
}

/** Of the books in an answer, the one with the ISBN asked for. */
export function locBookWithIsbn(books: readonly BookFound[], isbn: string): BookFound | undefined {
  return books.find((b) => {
    const has = b.fields.isbn;
    return typeof has === "string" ? has === isbn : has?.includes(isbn) === true;
  });
}

/** A title search's result with the whole book, which may have no ISBN to ask by. */
export interface WholeBookResult extends BookResult {
  readonly book: BookFound;
}

export function locBookResults(books: readonly BookFound[]): readonly WholeBookResult[] {
  const all = (v: string | readonly string[] | undefined): readonly string[] =>
    v === undefined ? [] : typeof v === "string" ? [v] : v;
  return Object.freeze(
    books.map((book) => {
      const { subtitle, authors, publication_date: year, publisher, isbn } = book.fields;
      const sub = all(subtitle)[0];
      const [y, p, i] = [all(year)[0], all(publisher)[0], all(isbn)[0]];
      return Object.freeze({
        title: sub === undefined ? book.title : `${book.title}: ${sub}`.slice(0, 1_000),
        authors: Object.freeze(all(authors).slice(0, 10)),
        ...(y === undefined ? {} : { year: y }),
        ...(p === undefined ? {} : { publisher: p }),
        ...(i === undefined ? {} : { isbn: i }),
        book,
      });
    }),
  );
}
