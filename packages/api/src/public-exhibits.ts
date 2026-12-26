/**
 * The Exhibits page (T-207e, D-1060): a standard page listing every exhibit
 * the site has published, each with its days and summary and linking to its
 * main page. One that is only drafted, or was taken down, is never read.
 * Drawn without script; every value is escaped (D-147). Loaded on first use
 * (public-pages.ts), never at start-up.
 */
import { isPageAddress } from "@oculus/core";
import { EXHIBITS_ON_A_PAGE, type ShownExhibit, type ShownExhibits } from "@oculus/db/on-demand";
import { html, type PageReply, type SafeHtml } from "./pages.js";
import { exhibitDays, listPage, pageNumbers, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** Which page of the list an address asks for; undefined for one there can't be. */
export function exhibitsPageAsked(url: string): number | undefined {
  const asked = new URLSearchParams(/\?([^#]*)/.exec(url)?.[1] ?? "").getAll("page");
  if (asked.length === 0) return 1;
  const [first = ""] = asked;
  return asked.length === 1 && /^[1-9][0-9]{0,4}$/.test(first) ? Number(first) : undefined;
}

/** Exhibits, each a link with its days and summary under it. */
function listed(exhibits: readonly ShownExhibit[], language?: string): SafeHtml {
  // Only addresses core would accept become links (never `javascript:` and the like).
  return html`<ul class="news-list">
    ${exhibits
      .filter((e) => isPageAddress(e.address))
      .map((e) => {
        const days = exhibitDays(e, language);
        return html`<li>
          <h2><a href="${e.address}">${e.title}</a></h2>
          ${days === undefined ? "" : html`<p class="muted">${days}</p>`}
          ${e.summary === undefined ? "" : html`<p>${e.summary}</p>`}
        </li>`;
      })}
  </ul>`;
}

/** The page; undefined for a page of the list there isn't. */
export function exhibitsPage(
  look: Look,
  found: ShownExhibits,
  page: number,
): PageReply | undefined {
  const { language } = look;
  const pages = Math.max(1, Math.ceil(found.total / EXHIBITS_ON_A_PAGE));
  if (page > pages) return undefined;
  return listPage(look, "exhibits", {
    title: pt(language, "public.exhibits.title"),
    suffix: page === 1 ? "" : pt(language, "public.search.page_suffix", { page }),
    ...(found.total === 0 ? {} : { lead: pt(language, "public.exhibits.lead") }),
    parts: {
      list:
        found.total === 0
          ? html`<p class="muted">${pt(language, "public.exhibits.none")}</p>`
          : listed(found.exhibits, language),
      page_numbers: pageNumbers(
        page,
        pages,
        (n) => (n === 1 ? "/exhibits" : `/exhibits?page=${String(n)}`),
        language,
      ),
    },
  });
}
