/**
 * The Exhibits page (T-207e, D-1060): a standard page listing every exhibit
 * the site has published, each with its days and summary and linking to its
 * main page, those that have closed in a section of their own (T-207g). One that is only drafted, or was taken down, is never read.
 * Drawn without script; every value is escaped (D-147). Loaded on first use
 * (public-pages.ts), never at start-up.
 */
import { isPageAddress } from "@oculus/core";
import { EXHIBITS_ON_A_PAGE, type ShownExhibit, type ShownExhibits } from "@oculus/db/on-demand";
import { html, type PageReply, type SafeHtml } from "./pages.js";
import { arrangedPage, exhibitDays, listPage, pageNumbers, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** Which page of the exhibits, and of those that have closed, an address asks for. */
export interface ExhibitsAsked {
  readonly page: number;
  readonly past: number;
}

/** What an address asks for; undefined for a page there can't be. */
export function exhibitsPageAsked(url: string): ExhibitsAsked | undefined {
  const query = new URLSearchParams(/\?([^#]*)/.exec(url)?.[1] ?? "");
  const number = (key: string): number | undefined => {
    const asked = query.getAll(key);
    const [first = "1"] = asked;
    return asked.length <= 1 && /^[1-9][0-9]{0,4}$/.test(first) ? Number(first) : undefined;
  };
  const [page, past] = [number("page"), number("past")];
  return page === undefined || past === undefined ? undefined : { page, past };
}

/** Exhibits, each a link with its days and summary under it, its name a heading of this level. */
function listed(exhibits: readonly ShownExhibit[], level: 2 | 3, language?: string): SafeHtml {
  // Only addresses core would accept become links (never `javascript:` and the like).
  return html`<ul class="news-list">
    ${exhibits
      .filter((e) => isPageAddress(e.address))
      .map((e) => {
        const days = exhibitDays(e, language);
        const link = html`<a href="${e.address}">${e.title}</a>`;
        return html`<li>
          ${level === 2 ? html`<h2>${link}</h2>` : html`<h3>${link}</h3>`}
          ${days === undefined ? "" : html`<p class="muted">${days}</p>`}
          ${e.summary === undefined ? "" : html`<p>${e.summary}</p>`}
        </li>`;
      })}
  </ul>`;
}

const pagesOf = ({ total }: ShownExhibits): number =>
  Math.max(1, Math.ceil(total / EXHIBITS_ON_A_PAGE));

/** Where a page of the exhibits, or of those that closed, is; each list keeps the other's place. */
const addressOf = ({ page, past }: ExhibitsAsked): string => {
  const asked = [
    ...(page === 1 ? [] : [`page=${String(page)}`]),
    ...(past === 1 ? [] : [`past=${String(past)}`]),
  ];
  return asked.length === 0 ? "/exhibits" : `/exhibits?${asked.join("&")}`;
};

/**
 * "Past exhibits" (T-207g): those whose last day is over, the latest to
 * close first. Each is still where it was, to be read. Nothing for none.
 */
function pastSection(look: Look, past: ShownExhibits, asked: ExhibitsAsked): SafeHtml | string {
  if (past.total === 0) return "";
  const { language } = look;
  const words = arrangedPage(look, "exhibits")?.words("past");
  return html`<section id="past-exhibits" aria-labelledby="past-exhibits-title">
    <h2 id="past-exhibits-title">${words ?? pt(language, "public.exhibits.past")}</h2>
    ${listed(past.exhibits, 3, language)}
    ${pageNumbers(
      asked.past,
      pagesOf(past),
      (n) => `${addressOf({ ...asked, past: n })}#past-exhibits`,
      language,
      pt(language, "public.exhibits.past_pages"),
    )}
  </section>`;
}

/** The page; undefined for a page of either list there isn't. */
export function exhibitsPage(
  look: Look,
  found: { readonly current: ShownExhibits; readonly past: ShownExhibits },
  asked: ExhibitsAsked,
): PageReply | undefined {
  const { language } = look;
  const { current, past } = found;
  const { page } = asked;
  if (page > pagesOf(current) || asked.past > pagesOf(past)) return undefined;
  const none = current.total === 0;
  return listPage(look, "exhibits", {
    title: pt(language, "public.exhibits.title"),
    suffix: page === 1 ? "" : pt(language, "public.search.page_suffix", { page }),
    ...(none && past.total === 0 ? {} : { lead: pt(language, "public.exhibits.lead") }),
    parts: {
      list: none
        ? html`<p class="muted">
            ${pt(language, past.total === 0 ? "public.exhibits.none" : "public.exhibits.none_now")}
          </p>`
        : listed(current.exhibits, 2, language),
      page_numbers: pageNumbers(
        page,
        pagesOf(current),
        (n) => addressOf({ ...asked, page: n }),
        language,
      ),
      past: pastSection(look, past, asked),
    },
  });
}
