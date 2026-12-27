/**
 * The Exhibits page (T-207e, D-1060): a standard page of every exhibit the
 * site has published, those that have closed in a section of their own
 * (T-207g). One that is only drafted, or was taken down, is never read.
 *
 * Each is the card its Card tab made (S-2480; John, 2026-12-27), or a line in
 * a plain list in alphabetical order when the visitor asks for that, and a
 * search narrows either by name and summary. Both are plain links and a form,
 * so the page needs no script; every value is escaped (D-147). Loaded on
 * first use (public-pages.ts), never at start-up.
 */
import { isPageAddress } from "@oculus/core";
import type { ShownExhibit } from "@oculus/db/on-demand";
import { html, type PageReply, type SafeHtml } from "./pages.js";
import type { Shown, cardSheets, stillCard } from "./public-exhibit-cards.js";
import { arrangedPage, exhibitDays, listPage, pageNumbers, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** How many one page shows: as cards, each read as its own page is, and as lines. */
const CARDS_ON_A_PAGE = 12;
const LINES_ON_A_PAGE = 50;
const MAX_ASKED_WORDS = 100;

/** What an address asks for: the page of the exhibits, and of those that have closed, how, and with which words. */
export interface ExhibitsAsked {
  readonly page: number;
  readonly past: number;
  readonly list: boolean;
  readonly words: string;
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
  if (page === undefined || past === undefined) return undefined;
  const words = (query.get("q") ?? "").replaceAll(/\s+/g, " ").trim().slice(0, MAX_ASKED_WORDS);
  return { page, past, list: query.get("view") === "list", words };
}

/** Where a page of the exhibits, or of those that closed, is; each list keeps the other's place. */
const addressOf = ({ page, past, list, words }: ExhibitsAsked): string => {
  const asked = [
    ...(list ? ["view=list"] : []),
    ...(words === "" ? [] : [`q=${encodeURIComponent(words)}`]),
    ...(page === 1 ? [] : [`page=${String(page)}`]),
    ...(past === 1 ? [] : [`past=${String(past)}`]),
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

/** Exhibits, each a link with its days and summary under it, its name a heading of this level. */
function lines(exhibits: readonly ShownExhibit[], level: 2 | 3, language?: string): SafeHtml {
  return html`<ul class="news-list">
    ${exhibits.map((e) => {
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

/** The same as cards; one whose card can't be read is a card with its name and summary. */
async function cards(
  exhibits: readonly ShownExhibit[],
  level: 2 | 3,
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
          ${level === 2 ? html`<h2>${link}</h2>` : html`<h3>${link}</h3>`}
          ${days === undefined ? "" : html`<p class="muted">${days}</p>`}
        </li>`;
      })}
    </ul>`;
}

/** The search, and the choice between cards and the list in alphabetical order. */
function toolsHtml(asked: ExhibitsAsked, language?: string): SafeHtml {
  const view = (list: boolean, words: string) => {
    const here = asked.list === list ? html` aria-current="true"` : "";
    return html`<a href="${addressOf({ ...asked, list, page: 1, past: 1 })}" ${here}>${words}</a>`;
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

/** The page; undefined for a page of either list there isn't. */
export async function exhibitsPage(
  look: Look,
  found: { readonly current: readonly ShownExhibit[]; readonly past: readonly ShownExhibit[] },
  asked: ExhibitsAsked,
  tools: ExhibitCardTools,
): Promise<PageReply | undefined> {
  const { language } = look;
  const each = asked.list ? LINES_ON_A_PAGE : CARDS_ON_A_PAGE;
  const listed = (exhibits: readonly ShownExhibit[]) => {
    const those = matching(exhibits, asked.words);
    return asked.list ? byName(those, language) : those;
  };
  const [current, past] = [listed(found.current), listed(found.past)];
  const pagesOf = (all: readonly unknown[]) => Math.max(1, Math.ceil(all.length / each));
  if (asked.page > pagesOf(current) || asked.past > pagesOf(past)) return undefined;
  const drawn = (all: readonly ShownExhibit[], page: number, level: 2 | 3) => {
    const these = all.slice((page - 1) * each, page * each);
    return asked.list ? lines(these, level, language) : cards(these, level, look, tools);
  };
  const [everOne, onView] = [found.current.length + found.past.length, found.current.length];
  const nothing =
    everOne === 0
      ? "public.exhibits.none"
      : onView === 0 && asked.words === ""
        ? "public.exhibits.none_now"
        : past.length > 0
          ? "public.exhibits.none_found_now"
          : "public.exhibits.none_found";
  const pastWords = arrangedPage(look, "exhibits")?.words("past");
  return listPage(look, "exhibits", {
    title: pt(language, "public.exhibits.title"),
    suffix: asked.page === 1 ? "" : pt(language, "public.search.page_suffix", { page: asked.page }),
    ...(everOne === 0 ? {} : { lead: pt(language, "public.exhibits.lead") }),
    parts: {
      // Nothing to choose between or look through with one.
      list: html`${everOne > 1 ? toolsHtml(asked, language) : ""}
      ${current.length === 0 ? html`<p class="muted">${pt(language, nothing)}</p>` : await drawn(current, asked.page, 2)}`,
      page_numbers: pageNumbers(
        asked.page,
        pagesOf(current),
        (n) => addressOf({ ...asked, page: n }),
        language,
      ),
      // "Past exhibits" (T-207g): those whose last day is over, the latest to close first.
      past:
        past.length === 0
          ? ""
          : html`<section id="past-exhibits" aria-labelledby="past-exhibits-title">
              <h2 id="past-exhibits-title">${pastWords ?? pt(language, "public.exhibits.past")}</h2>
              ${await drawn(past, asked.past, 3)}
              ${pageNumbers(
                asked.past,
                pagesOf(past),
                (n) => `${addressOf({ ...asked, past: n })}#past-exhibits`,
                language,
                pt(language, "public.exhibits.past_pages"),
              )}
            </section>`,
    },
  });
}
