/**
 * The Exhibits page (T-207e, D-1060): a standard page of every exhibit on
 * view. One that is only drafted, was taken down or has closed (S-2940) is
 * never read; an old link to one that has closed says so (`closedPage`).
 *
 * Each is the card its Card tab made (S-2480; John, 2026-12-27), or a line in
 * a plain list in alphabetical order when the visitor asks for that, and a
 * search narrows either by name and summary. Both are plain links and a form,
 * so the page needs no script; every value is escaped (D-147). Loaded on
 * first use (public-pages.ts), never at start-up.
 */
import { isPageAddress } from "@oculus/core";
import type { ShownExhibit } from "@oculus/db/on-demand";
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import type { Shown, cardSheets, stillCard } from "./public-exhibit-cards.js";
import { exhibitDays, layout, listPage, pageNumbers, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** How many one page shows: as cards, each read as its own page is, and as lines. */
const CARDS_ON_A_PAGE = 12;
const LINES_ON_A_PAGE = 50;
const MAX_ASKED_WORDS = 100;

/** What an address asks for: the page of the exhibits, how, and with which words. */
export interface ExhibitsAsked {
  readonly page: number;
  readonly list: boolean;
  readonly words: string;
}

/** What an address asks for; undefined for a page there can't be. */
export function exhibitsPageAsked(url: string): ExhibitsAsked | undefined {
  const query = new URLSearchParams(/\?([^#]*)/.exec(url)?.[1] ?? "");
  const numbers = query.getAll("page");
  const [first = "1"] = numbers;
  if (numbers.length > 1 || !/^[1-9][0-9]{0,4}$/.test(first)) return undefined;
  const page = Number(first);
  const words = (query.get("q") ?? "").replaceAll(/\s+/g, " ").trim().slice(0, MAX_ASKED_WORDS);
  return { page, list: query.get("view") === "list", words };
}

/** Where a page of the exhibits is. */
const addressOf = ({ page, list, words }: ExhibitsAsked): string => {
  const asked = [
    ...(list ? ["view=list"] : []),
    ...(words === "" ? [] : [`q=${encodeURIComponent(words)}`]),
    ...(page === 1 ? [] : [`page=${String(page)}`]),
  ];
  return asked.length === 0 ? "/exhibits" : `/exhibits?${asked.join("&")}`;
};

/** Without accents or capitals, so "Jose" finds "José". */
const plain = (text: string): string =>
  text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase();

/** Those with every word asked for in their name or summary. */
function matching(exhibits: readonly ShownExhibit[], words: string): readonly ShownExhibit[] {
  const asked = plain(words)
    .split(" ")
    .filter((w) => w !== "");
  return exhibits.filter((e) => {
    // Only addresses core would accept become links (never `javascript:` and the like).
    if (!isPageAddress(e.address)) return false;
    const said = plain(`${e.title} ${e.summary ?? ""}`);
    return asked.every((w) => said.includes(w));
  });
}

/** By name, as a library files them: without the "The", "A" or "An" in front. */
function byName(exhibits: readonly ShownExhibit[], language = "en"): readonly ShownExhibit[] {
  const { compare } = new Intl.Collator(language, { numeric: true, sensitivity: "base" });
  const filed = (e: ShownExhibit) =>
    language.startsWith("en") ? e.title.replace(/^(?:the|an?)\s+/i, "") : e.title;
  return [...exhibits].sort((a, b) => compare(filed(a), filed(b)) || compare(a.title, b.title));
}

export interface ExhibitCardTools {
  readonly shownAt: (address: string) => Promise<Shown | undefined>;
  readonly cardSheets: typeof cardSheets;
  readonly stillCard: typeof stillCard;
}

/** Exhibits, each a link with its days and summary under it, its name a heading. */
function lines(exhibits: readonly ShownExhibit[], language?: string): SafeHtml {
  return html`<ul class="news-list">
    ${exhibits.map((e) => {
      const days = exhibitDays(e, language);
      const link = html`<a href="${e.address}">${e.title}</a>`;
      return html`<li>
        <h2>${link}</h2>
        ${days === undefined ? "" : html`<p class="muted">${days}</p>`}
        ${e.summary === undefined ? "" : html`<p>${e.summary}</p>`}
      </li>`;
    })}
  </ul>`;
}

/** The same as cards; one whose card can't be read is a card with its name and summary. */
async function cards(
  exhibits: readonly ShownExhibit[],
  look: Look,
  tools: ExhibitCardTools,
): Promise<SafeHtml> {
  const { language } = look;
  const read: { readonly card: Shown; readonly days: string | undefined }[] = [];
  for (const e of exhibits) {
    const card = (await tools.shownAt(e.address)) ?? {
      id: "",
      address: e.address,
      name: e.title,
      ...(e.summary === undefined ? {} : { text: e.summary }),
      style: "top",
      tone: "dark",
      photos: [],
    };
    read.push({ card, days: exhibitDays(e, language) });
  }
  return html`${tools.cardSheets(
      read.map((r) => r.card),
      look,
    )}
    <ul class="xcards-grid">
      ${read.map(({ card, days }, n) => {
        const link = tools.stillCard(card, n > 2, language);
        return html`<li>
          <h2>${link}</h2>
          ${days === undefined ? "" : html`<p class="muted">${days}</p>`}
        </li>`;
      })}
    </ul>`;
}

/** The search, and the choice between cards and the list in alphabetical order. */
function toolsHtml(asked: ExhibitsAsked, language?: string): SafeHtml {
  const view = (list: boolean, words: string) => {
    const here = asked.list === list ? html` aria-current="true"` : "";
    return html`<a href="${addressOf({ ...asked, list, page: 1 })}" ${here}>${words}</a>`;
  };
  return html`<div class="list-tools">
    <form action="/exhibits" method="get" role="search">
      ${asked.list ? html`<input type="hidden" name="view" value="list" />` : ""}
      <label for="exhibits-q">${pt(language, "public.exhibits.search")}</label>
      <input
        id="exhibits-q"
        name="q"
        type="search"
        maxlength="${MAX_ASKED_WORDS}"
        value="${asked.words}"
      />
      <button type="submit">${pt(language, "public.search.submit")}</button>
    </form>
    <nav class="list-views" aria-label="${pt(language, "public.list_tools.view")}">
      ${view(false, pt(language, "public.list_tools.cards"))}
      ${view(true, pt(language, "public.list_tools.a_to_z"))}
    </nav>
  </div>`;
}

/** The page; undefined for a page of the list there isn't. */
export async function exhibitsPage(
  look: Look,
  found: readonly ShownExhibit[],
  asked: ExhibitsAsked,
  tools: ExhibitCardTools,
): Promise<PageReply | undefined> {
  const { language } = look;
  const each = asked.list ? LINES_ON_A_PAGE : CARDS_ON_A_PAGE;
  const listed = (exhibits: readonly ShownExhibit[]) => {
    const those = matching(exhibits, asked.words);
    return asked.list ? byName(those, language) : those;
  };
  const current = listed(found);
  const pages = Math.max(1, Math.ceil(current.length / each));
  if (asked.page > pages) return undefined;
  const these = current.slice((asked.page - 1) * each, asked.page * each);
  const nothing = found.length === 0 ? "public.exhibits.none" : "public.exhibits.none_found";
  return listPage(look, "exhibits", {
    title: pt(language, "public.exhibits.title"),
    suffix: asked.page === 1 ? "" : pt(language, "public.search.page_suffix", { page: asked.page }),
    ...(found.length === 0 ? {} : { lead: pt(language, "public.exhibits.lead") }),
    parts: {
      // Nothing to choose between or look through with one.
      list: html`${found.length > 1 ? toolsHtml(asked, language) : ""}
      ${current.length === 0 ? html`<p class="muted">${pt(language, nothing)}</p>` : asked.list ? lines(these, language) : await cards(these, look, tools)}`,
      page_numbers: pageNumbers(
        asked.page,
        pages,
        (n) => addressOf({ ...asked, page: n }),
        language,
      ),
    },
  });
}

/**
 * What an old link to a past exhibit shows (S-2940; John, 2026-12-27): that
 * it has closed, whichever exhibit and page it was. The same words for every
 * one, so nothing that is off the site is named. `listed`: the site shows its
 * Exhibits page.
 */
export function closedPage(look: Look, listed: boolean): PageReply {
  const { language } = look;
  const title = pt(language, "public.exhibits.closed");
  return pageReply(
    404,
    layout(look, {
      title,
      main: html`<h1>${title}</h1>
        <div class="panel">
          <p>${pt(language, "public.exhibits.closed_text")}</p>
          <p>
            ${listed ? html`<a href="/exhibits">${pt(language, "public.exhibits.closed_link")}</a>` : html`<a href="/">${pt(language, "public.go_home", { site: look.siteName })}</a>`}
          </p>
        </div>`,
    }),
  );
}
