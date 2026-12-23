/**
 * Embed pages (T-167, D-493): a site's search, its newest records, a set
 * (a collection, or a type or subject) and a single item, drawn to be shown
 * in a frame on another website. Loaded on first use by the routes in
 * public-pages.ts, which read everything through the public reader as the
 * site's own pages do (D-080) and hand the results here.
 *
 * - **Off unless the site lists the website.** A page is framed only by the
 *   site itself and the https origins its managers list
 *   (`embedOrigins` in the search and sharing settings); a site that lists
 *   none answers 404 on every embed address, so nothing is embeddable by
 *   default.
 * - **No script, here or on the host.** The embed code is a plain
 *   `<iframe>`; the pages run no script (`PAGE_SECURITY_HEADERS`), use the
 *   site's own stylesheet, and work without script in the host page too.
 * - **Links leave the frame.** A record opens on the site's own page in a
 *   new tab (`target="_blank" rel="noopener"`, said once at the foot of
 *   every page), since the site's own pages can't be framed; the search
 *   form and the pager stay in the frame.
 * - **Public, published data only.** Every card is a record the public
 *   reader answered for just now; titles and words are escaped by `html`.
 */
import { embedOriginOf, MAX_EMBED_ORIGINS } from "@oculus/core";
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import { dateWords, pageDirection, pt, typeWords } from "./public-words.js";

/** Cards one embed page lists. */
export const EMBED_PAGE_SIZE = 12;
/** The last page of results an embed page offers. */
export const MAX_EMBED_PAGE = 50;
/** The longest search, collection, type or subject an embed address carries. */
export const MAX_EMBED_TEXT = 200;
/** The most of an item's description its embed card shows, in characters. */
export const EMBED_DESCRIPTION_CHARS = 400;

/** What an embed page needs of the site's look. */
export interface EmbedLook {
  readonly siteName: string;
  readonly language?: string | undefined;
  /** The site's stylesheet, a path on the site (`/site.css?v=…`). */
  readonly stylesheet: string;
}

/** A record as an embed card shows it: read through the public reader just now. */
export interface EmbedCard {
  readonly id: string;
  readonly title: string;
  readonly type?: string;
  readonly date?: string;
  /** The picture: one of the record's own public images, or a public scan's (`pictureOf`). */
  readonly fileId?: string;
  readonly pictureOf?: string;
}

/**
 * The websites a site's stored list lets frame its embed pages: each entry
 * checked again with core's `embedOriginOf` (anything else dropped), each
 * once, at most `MAX_EMBED_ORIGINS`; `[]` means embedding is off.
 */
export function embedOrigins(stored: unknown): readonly string[] {
  if (!Array.isArray(stored)) return [];
  const out: string[] = [];
  for (const entry of stored as unknown[]) {
    const origin = embedOriginOf(entry);
    if (origin !== undefined && !out.includes(origin)) out.push(origin);
    if (out.length === MAX_EMBED_ORIGINS) break;
  }
  return Object.freeze(out);
}

/** What an embed search or set asks for. */
export interface EmbedSearch {
  readonly q: string;
  readonly collection?: string;
  readonly type?: string;
  readonly subject?: string;
  readonly page: number;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** A text from the address: undefined when left out or empty, null when malformed. */
function embedText(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null;
  const text = value.normalize("NFC").trim();
  if (text.length > MAX_EMBED_TEXT || CONTROL.test(text)) return null;
  return text === "" ? undefined : text;
}

/** A page number from 1 to `MAX_EMBED_PAGE` (left out: 1), or undefined when malformed. */
export function embedPage(value: unknown): number | undefined {
  if (value === undefined) return 1;
  if (typeof value !== "string" || !/^[1-9][0-9]{0,2}$/.test(value)) return undefined;
  const n = Number(value);
  return n > MAX_EMBED_PAGE ? undefined : n;
}

/**
 * The search an embed address asks for (`q`, `collection`, `type`,
 * `subject`, `page`), or undefined when any part is malformed (the route
 * answers 404, as for an address no page of ours makes).
 */
export function embedSearchOf(query: Readonly<Record<string, unknown>>): EmbedSearch | undefined {
  const q = embedText(query.q);
  const collection = embedText(query.collection);
  const type = embedText(query.type);
  const subject = embedText(query.subject);
  const page = embedPage(query.page);
  if (q === null || collection === null || type === null || subject === null) return undefined;
  if (page === undefined) return undefined;
  return {
    q: q ?? "",
    ...(collection === undefined ? {} : { collection }),
    ...(type === undefined ? {} : { type }),
    ...(subject === undefined ? {} : { subject }),
    page,
  };
}

/** Whether the search names anything to look for: words, or a set. */
export function embedSearchAsks(search: EmbedSearch): boolean {
  return (
    search.q !== "" ||
    search.collection !== undefined ||
    search.type !== undefined ||
    search.subject !== undefined
  );
}

function searchHref(search: EmbedSearch, page: number): string {
  const params = new URLSearchParams();
  if (search.q !== "") params.set("q", search.q);
  if (search.collection !== undefined) params.set("collection", search.collection);
  if (search.type !== undefined) params.set("type", search.type);
  if (search.subject !== undefined) params.set("subject", search.subject);
  if (page > 1) params.set("page", String(page));
  const text = params.toString();
  return text === "" ? "/embed/search" : `/embed/search?${text}`;
}

/** A page in the frame: the site's stylesheet, the main part, and where its links go. */
function embedLayout(
  look: EmbedLook,
  origin: string,
  page: { readonly title: string; readonly main: SafeHtml },
): SafeHtml {
  const lang = look.language ?? "en";
  return html`<!doctype html>
    <html lang="${lang}" dir="${pageDirection(lang)}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>${page.title} · ${look.siteName}</title>
        <link rel="stylesheet" href="${look.stylesheet}" />
      </head>
      <body class="embed">
        <main id="main">${page.main}</main>
        <p class="embed-from muted">
          <a href="${origin}/" target="_blank" rel="noopener"
            >${pt(look.language, "public.embed.from", { site: look.siteName })}</a
          >
          ${pt(look.language, "public.embed.new_tab")}
        </p>
      </body>
    </html>`;
}

function cardsHtml(look: EmbedLook, origin: string, cards: readonly EmbedCard[]): SafeHtml {
  return html`<ul class="home-cards">
    ${cards.map(
      (c) =>
        html`<li>
          <a href="${origin}/records/${c.id}" target="_blank" rel="noopener">
            ${
              c.fileId === undefined
                ? ""
                : html`<img
                    class="home-card-picture"
                    src="/site/images/${c.pictureOf ?? c.id}/${c.fileId}?size=card"
                    alt=""
                    loading="lazy"
                  />`
            }
            ${c.type === undefined ? "" : html`<span class="home-card-type">${typeWords(c.type, look.language)}</span>`}
            <span class="home-card-title"
              >${c.title === "" ? pt(look.language, "public.embed.untitled") : c.title}</span
            >
            ${c.date === undefined ? "" : html`<span class="muted">${dateWords(c.date, look.language)}</span>`}
          </a>
        </li>`,
    )}
  </ul>`;
}

function pager(
  look: EmbedLook,
  page: number,
  more: boolean,
  href: (n: number) => string,
): SafeHtml | "" {
  if (page <= 1 && !more) return "";
  return html`<nav class="pager" aria-label="${pt(look.language, "public.pager.label")}">
    ${page > 1 ? html`<a href="${href(page - 1)}" rel="prev">${pt(look.language, "public.embed.previous")}</a>` : ""}
    ${more ? html`<a href="${href(page + 1)}" rel="next">${pt(look.language, "public.embed.next")}</a>` : ""}
  </nav>`;
}

/**
 * The embed search (and a set): a search box, then one page of cards.
 * `cards` is undefined when nothing was asked (the box alone).
 */
export function embedSearchPage(
  look: EmbedLook,
  origin: string,
  frameAncestors: readonly string[],
  search: EmbedSearch,
  found: { readonly cards: readonly EmbedCard[]; readonly more: boolean } | undefined,
): PageReply {
  const lang = look.language;
  const title = pt(lang, "public.embed.search_title");
  const kept = [
    ["collection", search.collection],
    ["type", search.type],
    ["subject", search.subject],
  ].filter((pair): pair is [string, string] => pair[1] !== undefined);
  const results =
    found === undefined
      ? html`<p class="muted">${pt(lang, "public.embed.prompt")}</p>`
      : found.cards.length === 0
        ? html`<p class="muted">
            ${pt(lang, search.page > 1 ? "public.embed.no_more" : "public.embed.none")}
          </p>`
        : cardsHtml(look, origin, found.cards);
  return pageReply(
    200,
    embedLayout(look, origin, {
      title,
      main: html`<form class="embed-search" role="search" method="get" action="/embed/search">
          <label for="embed-q">${pt(lang, "public.embed.search_label")}</label>
          <input
            id="embed-q"
            name="q"
            type="search"
            maxlength="${MAX_EMBED_TEXT}"
            value="${search.q}"
          />
          ${kept.map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}" />`)}
          <button type="submit">${pt(lang, "public.search.submit")}</button>
        </form>
        <div aria-live="polite">${results}</div>
        ${found === undefined ? "" : pager(look, search.page, found.more, (n) => searchHref(search, n))}`,
    }),
    { frameAncestors },
  );
}

/** The embed browse: the site's newest records, a page of cards at a time. */
export function embedBrowsePage(
  look: EmbedLook,
  origin: string,
  frameAncestors: readonly string[],
  page: number,
  found: { readonly cards: readonly EmbedCard[]; readonly more: boolean },
): PageReply {
  const lang = look.language;
  const title = pt(lang, "public.embed.browse_title");
  return pageReply(
    200,
    embedLayout(look, origin, {
      title,
      main: html`<h1>${title}</h1>
        ${
          found.cards.length === 0
            ? html`<p class="muted">
                ${pt(lang, page > 1 ? "public.embed.no_more" : "public.embed.empty")}
              </p>`
            : cardsHtml(look, origin, found.cards)
        }
        ${pager(look, page, found.more, (n) => (n === 1 ? "/embed/browse" : `/embed/browse?page=${String(n)}`))}`,
    }),
    { frameAncestors },
  );
}

/** The first `EMBED_DESCRIPTION_CHARS` characters of a description, cut at a word, with "…". */
export function embedDescription(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  if (chars.length <= EMBED_DESCRIPTION_CHARS) return flat;
  const cut = chars.slice(0, EMBED_DESCRIPTION_CHARS).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > EMBED_DESCRIPTION_CHARS / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** One item in the frame: its picture, title, type, date, the start of its description and a link. */
export function embedRecordPage(
  look: EmbedLook,
  origin: string,
  frameAncestors: readonly string[],
  card: EmbedCard,
  description: string | undefined,
): PageReply {
  const lang = look.language;
  const title = card.title === "" ? pt(lang, "public.embed.untitled") : card.title;
  const href = `${origin}/records/${card.id}`;
  return pageReply(
    200,
    embedLayout(look, origin, {
      title,
      main: html`<article class="embed-item">
        ${
          card.fileId === undefined
            ? ""
            : html`<img
                src="/site/images/${card.pictureOf ?? card.id}/${card.fileId}?size=card"
                alt=""
              />`
        }
        <div>
          <h1>${title}</h1>
          ${card.type === undefined ? "" : html`<p class="home-card-type">${typeWords(card.type, lang)}</p>`}
          ${card.date === undefined ? "" : html`<p class="muted">${dateWords(card.date, lang)}</p>`}
          ${description === undefined || description === "" ? "" : html`<p>${embedDescription(description)}</p>`}
          <p>
            <a href="${href}" target="_blank" rel="noopener"
              >${pt(lang, "public.embed.view", { site: look.siteName })}</a
            >
          </p>
        </div>
      </article>`,
    }),
    { frameAncestors },
  );
}
