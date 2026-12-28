/**
 * A site's public "Books" page (T-149e2, D-472, D-477's T-149e bullets):
 * its library books (records of the `library-book` template the site
 * shows), by title, each with its call number, copy and shelf ("where to
 * find it") from the book's public output (`bookPlace`, T-149e1); and a
 * search by title or call number. Drawn without script; every value is
 * escaped (D-147). Loaded on first use (public-pages.ts), never at start-up.
 * No circulation and no patron accounts.
 */
import type { BookPlaceKey } from "@oculus/core";
import { html, type PageReply, type SafeHtml } from "./pages.js";
import { arrangedPage, listPage, pageNumbers, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** One book as the page shows it: only public output. */
export interface ShownBook {
  readonly id: string;
  readonly title: string;
  readonly creator?: string;
  readonly date?: string;
  readonly place?: Readonly<Partial<Record<BookPlaceKey, string>>>;
}

/** The call number shown on a card: local, else Library of Congress, else Dewey. */
const CALL_NUMBERS = [
  ["local_call_number", "public.books.local_call_number"],
  ["lc_call_number", "public.books.lc_call_number"],
  ["dewey_number", "public.books.dewey_number"],
] as const;

/** Whether a book's public title holds `q`, or one of its public call numbers starts with it. */
export function bookMatches(book: ShownBook, q: string): boolean {
  const want = q.toLocaleLowerCase();
  if (book.title.toLocaleLowerCase().includes(want)) return true;
  return CALL_NUMBERS.some(([key]) => {
    return book.place?.[key]?.toLocaleLowerCase().startsWith(want) === true;
  });
}

function bookCard(language: string | undefined, book: ShownBook): SafeHtml {
  const call = CALL_NUMBERS.find(([key]) => (book.place?.[key] ?? "") !== "");
  const copy = book.place?.copy_number;
  const shelf = book.place?.shelf_location;
  const byline = [book.creator, book.date].filter((v) => v !== undefined && v !== "").join(", ");
  return html`<li class="book-card">
    <h2><a href="/records/${book.id}">${book.title}</a></h2>
    ${byline === "" ? "" : html`<p class="muted">${byline}</p>`}
    ${
      call === undefined && copy === undefined && shelf === undefined
        ? ""
        : html`<dl>
            ${
              call === undefined
                ? ""
                : html`<dt>${pt(language, call[1])}</dt>
                    <dd>${book.place?.[call[0]] ?? ""}</dd>`
            }
            ${
              copy === undefined || copy === ""
                ? ""
                : html`<dt>${pt(language, "public.books.copy_number")}</dt>
                    <dd>${copy}</dd>`
            }
            ${
              shelf === undefined || shelf === ""
                ? ""
                : html`<dt>${pt(language, "public.books.shelf_location")}</dt>
                    <dd>${shelf}</dd>`
            }
          </dl>`
    }
  </li>`;
}

/** The "Books" page: the search box, the books, and page numbers (a search has one page). */
export function booksPage(
  look: Look,
  books: readonly ShownBook[],
  where: {
    readonly page: number;
    readonly pages: number;
    readonly q: string;
    /** A search that stopped at the most it shows. */
    readonly more?: boolean;
  },
): PageReply {
  const language = look.language;
  const { page, pages, q } = where;
  const heading =
    q === "" ? pt(language, "public.books.title") : pt(language, "public.books.results", { q });
  const title =
    q === "" && page > 1 ? pt(language, "public.books.page_title", { n: String(page) }) : heading;
  const none =
    q === "" ? pt(language, "public.books.none") : pt(language, "public.books.no_match", { q });
  const arranged = arrangedPage(look, "books");
  return listPage(look, "books", {
    title: heading,
    tab: title,
    fixed: q !== "",
    lead: pt(language, "public.books.lead"),
    parts: {
      search: html`<form class="book-search" method="get" action="/books" role="search">
        <label for="book-q"
          >${arranged?.words("search") ?? pt(language, "public.books.search_label")}</label
        >
        <input id="book-q" name="q" type="search" maxlength="100" value="${q}" />
        <button type="submit">${pt(language, "public.books.search")}</button>
      </form>`,
      list: html`${
        books.length === 0
          ? html`<p class="muted">${none}</p>`
          : html`<ul class="book-list">
              ${books.map((b) => bookCard(language, b))}
            </ul>`
      }
      ${
        where.more === true
          ? html`<p class="muted">
              ${pt(language, "public.books.first_only", { n: String(books.length) })}
            </p>`
          : ""
      }`,
      page_numbers:
        q === ""
          ? pageNumbers(
              page,
              pages,
              (n) => (n === 1 ? "/books" : `/books?page=${String(n)}`),
              language,
            )
          : "",
    },
  });
}
