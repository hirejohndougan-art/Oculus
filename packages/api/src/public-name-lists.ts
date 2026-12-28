/**
 * The public "People and places" list (S-2900; John, 2026-12-27): one page
 * with a tab for people, families, organizations and places, one search over
 * all four, the letters of the alphabet, and a few with photographs first.
 * `/people` and `/places` are its addresses, as before; `?list=` is another
 * tab, `?letter=` a letter, `?q=` what was typed. Drawn without a script;
 * every value is escaped (D-147). Loaded on first use, never at start-up.
 *
 * Which names, letters and counts there are comes from public output of
 * records public now (public-lists.ts in the database package), and each
 * name drawn is read again through the public reader: one it refuses isn't
 * on the page.
 */
import { isRecordId, type PublicOutput } from "@oculus/core";
import { MAX_FACET_VALUE, MAX_SHOWN_OFFSET, type Database } from "@oculus/db";
import {
  NAME_LISTS,
  publicNames,
  type ListedName,
  type NameList,
  type NamesFound,
} from "@oculus/db/public-lists";
import { Refusal } from "./errors.js";
import { html, redirectReply, type PageReply, type SafeHtml } from "./pages.js";
import { nameWords, saidName, yearsWords } from "./public-name-words.js";
import {
  BROWSE_PAGE_SIZE,
  listPage,
  pageNumbers,
  type BrowseEntry,
  type HomeCard,
  type Look,
} from "./public-pages.js";
import type { PublicSite } from "./public-sites.js";
import { dateWords, pt } from "./public-words.js";

/** How many names one page lists: three columns of 33. */
export const NAMES_ON_A_PAGE = 99;
/** How many with photographs come first. */
export const NAMES_PICTURED = 4;

/** What an address asks the list for. */
export interface NamesAsked {
  readonly list: NameList;
  readonly letter?: string;
  readonly typed: string;
  readonly page: number;
}

/** What an address asks for: "bad" for one no page of ours makes. */
export function askedNames(
  path: "/people" | "/places",
  query: Readonly<Record<string, unknown>>,
): NamesAsked | "bad" {
  const { list, letter, q, page } = query;
  const own = path === "/places" ? "places" : "people";
  const asked = list === undefined || list === "" ? own : list;
  if (typeof asked !== "string" || !(NAME_LISTS as readonly string[]).includes(asked)) return "bad";
  // One address for each tab.
  if ((path === "/places" || asked === "places") && asked !== own) return "bad";
  for (const value of [letter, q]) {
    if (value === undefined) continue;
    // eslint-disable-next-line no-control-regex
    if (typeof value !== "string" || /[\u0000-\u001f\u007f]/.test(value)) return "bad";
  }
  const first = typeof letter === "string" ? letter.normalize("NFC").toUpperCase() : "";
  if (Array.from(first).length > 1) return "bad";
  const typed = typeof q === "string" ? q.normalize("NFC").trim() : "";
  if (typed.length > MAX_FACET_VALUE) return "bad";
  if (page !== undefined && (typeof page !== "string" || !/^[1-9][0-9]{0,3}$/.test(page))) {
    return "bad";
  }
  return {
    list: asked as NameList,
    ...(first === "" ? {} : { letter: first }),
    typed,
    page: page === undefined ? 1 : Number(page),
  };
}

/** The list's address for a tab, a letter, what was typed and a page past the first. */
export function namesHref(asked: {
  readonly list: NameList;
  readonly letter?: string | undefined;
  readonly typed?: string;
  readonly page?: number;
}): string {
  const { list, letter, typed = "", page = 1 } = asked;
  const parts = [
    ...(typed !== "" || list === "people" || list === "places" ? [] : [`list=${list}`]),
    ...(typed === "" ? [] : [`q=${encodeURIComponent(typed)}`]),
    ...(letter === undefined || typed !== "" ? [] : [`letter=${encodeURIComponent(letter)}`]),
    ...(page > 1 ? [`page=${String(page)}`] : []),
  ];
  const path = typed === "" && list === "places" ? "/places" : "/people";
  return parts.length === 0 ? path : `${path}?${parts.join("&")}`;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The main picture of a name (S-2880): a public one, and the page it is on. */
export interface NamePicture {
  readonly src: string;
  readonly href: string;
  readonly alt: string;
  /** The part staff chose, in fractions of the picture. */
  readonly part?: Box;
  /** Where the person is in it, when nobody chose a part. */
  readonly spot?: Box;
}

/** Which part of a picture stays in sight where it is cut, by classes, as pages have no inline style. */
export function spotClass({ part, spot }: NamePicture): string {
  const box = part ?? spot;
  if (box === undefined) return "";
  const step = (at: number) => String(Math.min(4, Math.max(0, Math.round(at * 4))));
  return `spot-x${step(box.x + box.w / 2)} spot-y${step(box.y + box.h / 2)}`;
}

/** A name as a line of the list, or a card with its picture. */
export interface NameLine extends ListedName {
  /** Its public title. */
  readonly title: string;
  /** Its public date, or when a place was opened, when its title has no years. */
  readonly when?: string;
  readonly picture?: NamePicture;
}

const linesOf = (line: NameLine, language: string | undefined, kind: boolean): string => {
  const { years } = nameWords(line.title);
  return [
    line.list === "places" || years === undefined ? (line.when ?? "") : yearsWords(years, language),
    line.records === 0 ? "" : pt(language, "public.subjects.records", { count: line.records }),
    kind && line.list !== "people" ? pt(language, `public.names.one.${line.list}`) : "",
  ]
    .filter((part) => part !== "")
    .join(" · ");
};

const nameOf = (line: NameLine): string =>
  line.list === "places" ? line.title : nameWords(line.title).name;

/** Names as a list of links, each with its years and how many records name it. */
export function nameListHtml(
  lines: readonly NameLine[],
  language?: string,
  /** Say which are families, groups and places. */
  kind = false,
): SafeHtml {
  return html`<ul class="name-list">
    ${lines.map((line) => {
      const more = linesOf(line, language, kind);
      return html`<li>
        <a href="/records/${line.id}">${nameOf(line)}</a
        >${more === "" ? "" : html`<small>${more}</small>`}
      </li>`;
    })}
  </ul>`;
}

/** A few with photographs: the picture, the name as it is said, and its years. */
function picturedHtml(lines: readonly NameLine[], language?: string): SafeHtml | "" {
  const shown = lines.filter((line) => line.picture !== undefined);
  if (shown.length === 0) return "";
  return html`<section aria-labelledby="names-pictured">
    <h2 id="names-pictured">${pt(language, "public.names.pictured")}</h2>
    <ul class="picture-cards">
      ${shown.map((line) => {
        const name = nameOf(line);
        const { years } = nameWords(line.title);
        const more = line.list === "places" ? (line.when ?? "") : yearsWords(years, language);
        return html`<li>
          <a href="/records/${line.id}"
            ><img
              class="${line.picture === undefined ? "" : spotClass(line.picture)}"
              src="${line.picture?.src ?? ""}"
              alt=""
              loading="lazy"
            /><span
              ><b>${line.list === "people" ? saidName(name) : name}</b>${
                more === "" ? "" : html`<small>${more}</small>`
              }</span
            ></a
          >
        </li>`;
      })}
    </ul>
  </section>`;
}

/** The page as drawn from what was found; `views` is the places' own choice of list or map. */
export function namesPage(
  look: Look,
  asked: NamesAsked,
  found: Pick<NamesFound, "counts" | "letters" | "letter" | "total">,
  lines: readonly NameLine[],
  pictured: readonly NameLine[] = [],
  views: SafeHtml | "" = "",
): PageReply {
  const { language } = look;
  const say = (key: string, values?: Readonly<Record<string, string | number>>) =>
    pt(language, key, values);
  const { list, typed, page } = asked;
  const { letter } = found;
  const pages = Math.max(1, Math.ceil(found.total / NAMES_ON_A_PAGE));
  const tab = (one: NameList) => say(`public.names.${one}`);
  const heading =
    typed !== ""
      ? say("public.names.found", { count: found.total, typed })
      : letter === undefined
        ? tab(list)
        : say("public.names.letter", { list: tab(list), letter });
  const none =
    found.total > 0
      ? say("public.naming.none_more")
      : typed !== ""
        ? say("public.names.nothing")
        : say(`public.names.none.${list}`);
  const letters =
    typed !== "" || found.letters.length === 0
      ? ""
      : html`<nav aria-label="${say("public.names.letters")}">
          <ul class="letter-bar">
            ${found.letters.map(
              (one) =>
                html`<li>
                  <a
                    href="${namesHref({ list, letter: one })}"
                    ${one === letter ? html`aria-current="true"` : ""}
                    >${one}</a
                  >
                </li>`,
            )}
          </ul>
        </nav>`;
  return listPage(look, list === "places" && typed === "" ? "places" : "people", {
    title: say("public.names.title"),
    suffix: ` · ${heading}${page === 1 ? "" : say("public.search.page_suffix", { page })}`,
    lead: say("public.names.lead"),
    parts: {
      list: html`<form class="name-search" role="search" action="/people" method="get">
          <label for="names-q">${say("public.names.find")}</label>
          <span
            ><input
              id="names-q"
              name="q"
              type="search"
              maxlength="${MAX_FACET_VALUE}"
              autocomplete="off"
              value="${typed}"
            /><button type="submit">${say("public.search.submit")}</button></span
          >
        </form>
        ${picturedHtml(pictured, language)}
        <nav aria-label="${say("public.names.lists")}">
          <ul class="list-tabs">
            ${NAME_LISTS.map(
              (one) =>
                html`<li>
                  <a
                    href="${namesHref({ list: one })}"
                    ${typed === "" && one === list ? html`aria-current="page"` : ""}
                    >${tab(one)} (${String(found.counts[one])})</a
                  >
                </li>`,
            )}
          </ul>
        </nav>
        ${views} ${letters}
        <section aria-labelledby="names-head">
          <h2 id="names-head">${heading}</h2>
          ${
            lines.length === 0
              ? html`<p class="muted">${none}</p>`
              : nameListHtml(lines, language, typed !== "")
          }
          ${
            typed === ""
              ? ""
              : html`<p>
                  <a href="/search?q=${encodeURIComponent(typed)}"
                    >${say("public.names.search_all", { typed })}</a
                  >
                </p>`
          }
        </section>`,
      page_numbers: pageNumbers(
        page,
        lines.length === 0 ? 1 : pages,
        (n) => namesHref({ list, letter, typed, page: n }),
        language,
      ),
    },
  });
}

/** How a list reads what it draws. */
export interface RecordReads {
  readonly timeLimitMs?: number;
  /** Records as their own pages read them; one not public is left out. */
  readonly read: (site: PublicSite, ids: readonly string[]) => Promise<Map<string, PublicOutput>>;
  readonly entry: (site: PublicSite, id: string, output: PublicOutput) => BrowseEntry;
  readonly cards: (site: PublicSite, entries: readonly BrowseEntry[]) => Promise<HomeCard[]>;
}

export interface NamesDeps extends RecordReads {
  /** The main picture of a name (S-2880) that the site serves now. */
  readonly picture: (site: PublicSite, id: string) => Promise<NamePicture | undefined>;
}

/** The records of `listed` that can be read now, as lines. */
export async function nameLines(
  deps: Pick<RecordReads, "read" | "entry">,
  site: PublicSite,
  listed: readonly ListedName[],
  language: string | undefined,
): Promise<NameLine[]> {
  if (listed.length === 0) return [];
  const read = await deps.read(
    site,
    listed.map((name) => name.id).filter((id) => isRecordId(id)),
  );
  const entries = listed.flatMap((name) => {
    const output = read.get(name.id);
    return output === undefined ? [] : [{ name, output, e: deps.entry(site, name.id, output) }];
  });
  return entries.map(({ name, output, e }) => {
    const opened = name.list === "places" ? output.placeHistory?.opened : undefined;
    const when =
      opened !== undefined
        ? pt(language, "public.names.opened", { date: dateWords(opened, language) })
        : name.list === "places" || e.date === undefined
          ? undefined
          : dateWords(e.date, language);
    return {
      ...name,
      title: e.title,
      ...(when === undefined ? {} : { when }),
    };
  });
}

/** Answers `/people` and `/places`, with a read slot already taken. */
export async function answerNames(
  deps: NamesDeps & { readonly listDb: Database },
  site: PublicSite,
  look: Look,
  asked: NamesAsked,
  views: SafeHtml,
  /** The views are offered with no place to list too: the site shows old maps (T-215). */
  viewsAnyway = false,
): Promise<PageReply> {
  const { list, letter, typed, page } = asked;
  const offset = (page - 1) * NAMES_ON_A_PAGE;
  if (offset > MAX_SHOWN_OFFSET) throw new Refusal(404, "not_found");
  const first = page === 1 && typed === "" && letter === undefined;
  const found = await publicNames(deps.listDb, site.organizationId, site.siteId, {
    list,
    ...(letter === undefined ? {} : { letter }),
    typed,
    offset,
    limit: NAMES_ON_A_PAGE,
    // A few more than are shown: a picture may be one the site no longer serves.
    pictured: first ? NAMES_PICTURED * 2 : 0,
    ...(deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs }),
  });
  // A letter none of them starts with has no page.
  if (letter !== undefined && typed === "" && found.letter !== letter) {
    throw new Refusal(404, "not_found");
  }
  if (page > Math.max(1, Math.ceil(found.total / NAMES_ON_A_PAGE))) {
    // The numbered pages of before (24 cards each, no letters) lead to the list.
    const { people, families, organizations, places } = found.counts;
    const were = list === "places" ? places : people + families + organizations;
    if (typed === "" && letter === undefined && page <= Math.ceil(were / BROWSE_PAGE_SIZE)) {
      return redirectReply(namesHref({ list }), 302);
    }
    throw new Refusal(404, "not_found");
  }
  const { language } = look;
  const lines = await nameLines(deps, site, found.names, language);
  const pictured: NameLine[] = [];
  for (const line of await nameLines(deps, site, found.pictured, language)) {
    if (pictured.length === NAMES_PICTURED) break;
    const picture = await deps.picture(site, line.id);
    if (picture !== undefined) pictured.push({ ...line, picture });
  }
  return namesPage(
    look,
    asked,
    found,
    lines,
    pictured,
    list === "places" && typed === "" && (found.counts.places > 0 || viewsAnyway) ? views : "",
  );
}
