/**
 * The public Subjects list and a page for each subject (S-2920; John,
 * 2026-12-27). The list: the popular subjects with a photograph, a search,
 * and A to Z, each subject once under the first part of its headings with
 * the rest in plain words under "Narrow it". A subject's page,
 * `/subjects?subject=`: its records, narrowed by where and when, the people
 * and places in them, and the subjects often found with it. Drawn without a
 * script; every value is escaped (D-147). Loaded on first use.
 *
 * Every count is of records public now (public-lists.ts in the database
 * package); every record and picture is read again through the public reader.
 */
import type { PublicOutput } from "@oculus/core";
import { MAX_FACET_VALUE, type Database } from "@oculus/db";
import {
  headOf,
  publicOnSubject,
  publicSubjectHeads,
  type SubjectHead,
  type SubjectRecord,
} from "@oculus/db/public-lists";
import { html, redirectReply, type PageReply, type SafeHtml } from "./pages.js";
import { nameLines, nameListHtml, type NameLine, type NamesDeps } from "./public-name-lists.js";
import {
  BROWSE_PAGE_SIZE,
  listPage,
  pageNumbers,
  type HomeCard,
  type Look,
} from "./public-pages.js";
import type { PublicSite } from "./public-sites.js";
import { restWords, spanWords, subjectParts } from "./public-subject-words.js";
import { pt } from "./public-words.js";

/** How many subjects one page lists: three columns of 33. */
export const SUBJECTS_ON_A_PAGE = 99;
/** How many popular subjects come first, each with a photograph. */
export const POPULAR_SUBJECTS = 8;
/** The pages before S-2920 listed this many each, with no letters. */
const SUBJECTS_ON_A_PAGE_BEFORE = 100;
/** How many names and subjects a subject's page says are found with it. */
const FOUND_WITH = 12;

type Query = Readonly<Record<string, unknown>>;

/** One value typed or chosen: "" when it isn't there, `undefined` for one no page of ours makes. */
function one(query: Query, name: string): string | undefined {
  const value = query[name];
  if (value === undefined) return "";
  // eslint-disable-next-line no-control-regex
  if (typeof value !== "string" || /[\u0000-\u001f\u007f]/.test(value)) return undefined;
  const text = value.normalize("NFC").trim();
  return text.length > MAX_FACET_VALUE ? undefined : text;
}

function pageOf(query: Query): number | undefined {
  const { page } = query;
  if (page === undefined) return 1;
  return typeof page === "string" && /^[1-9][0-9]{0,5}$/.test(page) ? Number(page) : undefined;
}

const fold = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();

/** The letter a subject is under; "#" for one that starts with a number or sign. */
function letterOf(name: string): string {
  const first = Array.from(fold(name).replace(/^[\s"'([“‘¿¡]+/, ""))[0] ?? "";
  return /\p{L}/u.test(first) ? first.toUpperCase() : "#";
}

/** A subject and every heading under it. */
export type ListedSubject = Pick<SubjectHead, "head" | "records" | "headings">;

/**
 * The subjects by name: the headings of the site's search index, and any the
 * counts have that the index can't hold (one too long for it).
 */
export function subjectsListed(
  heads: readonly ListedSubject[],
  counted: readonly { readonly label: string; readonly records: number }[],
  language?: string,
): readonly ListedSubject[] {
  const listed = new Map(heads.map((head) => [head.head, head]));
  const known = new Set(heads.flatMap((head) => head.headings.map((h) => h.heading)));
  for (const { label, records } of counted) {
    if (known.has(label)) continue;
    const head = headOf(label);
    const now = listed.get(head);
    listed.set(head, {
      head,
      records: Math.max(records, now?.records ?? 0),
      headings: [...(now?.headings ?? []), { heading: label, records }],
    });
  }
  return [...listed.values()].sort((a, b) => a.head.localeCompare(b.head, language));
}

const listHref = (asked: { letter?: string; q?: string; page?: number }): string => {
  const { letter = "", q = "", page = 1 } = asked;
  const parts = [
    ...(q === "" ? [] : [`q=${encodeURIComponent(q)}`]),
    ...(letter === "" || q !== "" ? [] : [`letter=${encodeURIComponent(letter)}`]),
    ...(page > 1 ? [`page=${String(page)}`] : []),
  ];
  return parts.length === 0 ? "/subjects" : `/subjects?${parts.join("&")}`;
};

/** A subject's page, narrowed or not. */
export const subjectHref = (
  subject: string,
  narrowed: { readonly where?: string; readonly when?: string; readonly page?: number } = {},
): string => {
  const { where = "", when = "", page = 1 } = narrowed;
  return `/subjects?${[
    `subject=${encodeURIComponent(subject)}`,
    ...(where === "" ? [] : [`where=${encodeURIComponent(where)}`]),
    ...(when === "" ? [] : [`when=${encodeURIComponent(when)}`]),
    ...(page > 1 ? [`page=${String(page)}`] : []),
  ].join("&")}`;
};

/** A popular subject and the photograph it is shown with. */
export interface PopularSubject {
  readonly head: string;
  readonly records: number;
  readonly card: HomeCard;
}

/** The first page of the list has these; which it is, is asked before they are read. */
export function isFirstView(query: Query): boolean {
  return query.letter === undefined && query.q === undefined && query.page === undefined;
}

/**
 * The Subjects list. Undefined for a page there isn't; `null`: the counts
 * aren't ready.
 */
export function subjectsPage(
  look: Look,
  subjects: readonly ListedSubject[] | null,
  query: Query,
  popular: readonly PopularSubject[] = [],
): PageReply | undefined {
  const { language } = look;
  const say = (key: string, values?: Readonly<Record<string, string | number>>) =>
    pt(language, key, values);
  const page = pageOf(query);
  const q = one(query, "q");
  const wanted = one(query, "letter")?.toUpperCase();
  if (page === undefined || q === undefined || wanted === undefined) return undefined;
  const all = subjects ?? [];
  const letters = [...new Set(all.map((s) => letterOf(s.head)))].sort((a, b) =>
    a === "#" ? 1 : b === "#" ? -1 : a.localeCompare(b, language),
  );
  if (wanted !== "" && !letters.includes(wanted)) return undefined;
  const letter = wanted === "" ? (letters[0] ?? "") : wanted;
  const words = fold(q)
    .split(/[\s,.;:()"“”-]+/)
    .filter((word) => word !== "");
  const found =
    q === ""
      ? all.filter((s) => letterOf(s.head) === letter)
      : all.filter((s) =>
          [s.head, ...s.headings.map((h) => h.heading)].some((text) => {
            const folded = fold(text);
            return words.length > 0 && words.every((word) => folded.includes(word));
          }),
        );
  const pages = Math.max(1, Math.ceil(found.length / SUBJECTS_ON_A_PAGE));
  if (page > pages) {
    return q === "" &&
      wanted === "" &&
      page <= Math.ceil(headingsIn(all) / SUBJECTS_ON_A_PAGE_BEFORE)
      ? redirectReply("/subjects", 302)
      : undefined;
  }
  const shown = found.slice((page - 1) * SUBJECTS_ON_A_PAGE, page * SUBJECTS_ON_A_PAGE);
  const heading =
    q === ""
      ? say("public.names.letter", { list: say("public.subjects.title"), letter })
      : say("public.names.found", { count: found.length, typed: q });
  const count = (n: number) => say("public.subjects.records", { count: n });
  const rows = shown.map(
    (s) =>
      html`<li>
        <a href="${subjectHref(s.head)}">${s.head}</a><small>${count(s.records)}</small>${
          s.headings.length < 2 && s.headings[0]?.heading === s.head
            ? ""
            : html`<details>
                <summary>
                  ${say("public.subjects.narrow")}<span class="visually-hidden">: ${s.head}</span>
                </summary>
                <ul>
                  ${s.headings.map(
                    (h) =>
                      html`<li>
                        <a href="/search?subject=${encodeURIComponent(h.heading)}"
                          >${restWords(h.heading, language)}</a
                        >
                        (${say("public.search.count", { n: h.records })})
                      </li>`,
                  )}
                </ul>
              </details>`
        }
      </li>`,
  );
  return listPage(look, "subjects", {
    status: subjects === null ? 503 : 200,
    title: say("public.subjects.title"),
    suffix: `${all.length === 0 || isFirstView(query) ? "" : ` · ${heading}`}${
      page === 1 ? "" : say("public.search.page_suffix", { page })
    }`,
    lead: say("public.subjects.lead"),
    parts: {
      list:
        all.length === 0
          ? html`<p class="muted">
              ${say(subjects === null ? "public.subjects.not_ready" : "public.subjects.none")}
            </p>`
          : html`<form class="name-search" role="search" action="/subjects" method="get">
                <label for="subjects-q">${say("public.listing.browse.find_subject")}</label>
                <span
                  ><input
                    id="subjects-q"
                    name="q"
                    type="search"
                    maxlength="${MAX_FACET_VALUE}"
                    autocomplete="off"
                    value="${q}"
                  /><button type="submit">${say("public.search.submit")}</button></span
                >
              </form>
              ${popularHtml(popular, language)}
              ${
                q !== ""
                  ? html`<p>
                      <a href="/subjects">${say("public.listing.browse.all_subjects")}</a>
                    </p>`
                  : html`<nav aria-label="${say("public.names.letters")}">
                      <h2>${say("public.subjects.a_to_z")}</h2>
                      <ul class="letter-bar">
                        ${letters.map(
                          (l) =>
                            html`<li>
                              <a
                                href="${listHref({ letter: l })}"
                                ${l === letter ? html`aria-current="true"` : ""}
                                >${l}</a
                              >
                            </li>`,
                        )}
                      </ul>
                    </nav>`
              }
              <section aria-labelledby="subjects-head">
                <h2 id="subjects-head">${heading}</h2>
                ${
                  rows.length === 0
                    ? html`<p class="muted">${say("public.subjects.nothing")}</p>`
                    : html`<ul class="subject-heads">
                        ${rows}
                      </ul>`
                }
              </section>`,
      page_numbers: pageNumbers(
        page,
        pages,
        (n) => listHref({ letter: wanted === "" && n === 1 ? "" : letter, q, page: n }),
        language,
      ),
    },
  });
}

const headingsIn = (all: readonly ListedSubject[]): number =>
  all.reduce((n, s) => n + s.headings.length, 0);

function popularHtml(popular: readonly PopularSubject[], language?: string): SafeHtml | "" {
  if (popular.length === 0) return "";
  return html`<section aria-labelledby="subjects-popular">
    <h2 id="subjects-popular">${pt(language, "public.subjects.popular")}</h2>
    <ul class="picture-cards">
      ${popular.map(
        (s) =>
          html`<li>
            <a href="${subjectHref(s.head)}"
              ><img
                src="/site/images/${s.card.pictureOf ?? s.card.id}/${s.card.fileId ?? ""}?size=card"
                alt=""
                loading="lazy"
              /><span
                ><b>${s.head}</b
                ><small
                  >${pt(language, "public.subjects.records", { count: s.records })}</small
                ></span
              ></a
            >
          </li>`,
      )}
    </ul>
  </section>`;
}

export interface SubjectDeps extends NamesDeps {
  readonly listDb: Database;
  readonly drawCards: (cards: readonly HomeCard[], language?: string) => SafeHtml;
}

/** The popular subjects, no two with the same photograph; names have pages of their own. */
async function popularOf(
  deps: SubjectDeps,
  site: PublicSite,
  heads: readonly SubjectHead[],
): Promise<PopularSubject[]> {
  const chosen = heads
    .filter((head) => !head.name && head.records > 1 && head.pictures.length > 0)
    .slice(0, POPULAR_SUBJECTS * 2);
  const ids = [...new Set(chosen.flatMap((head) => head.pictures))];
  if (ids.length === 0) return [];
  const read = await deps.read(site, ids);
  const cards = new Map(
    (
      await deps.cards(
        site,
        [...read].map(([id, output]) => deps.entry(site, id, output)),
      )
    ).map((card) => [card.id, card]),
  );
  const used = new Set<string>();
  const popular: PopularSubject[] = [];
  for (const { head, records, pictures } of chosen) {
    if (popular.length === POPULAR_SUBJECTS) break;
    const card = pictures
      .map((id) => cards.get(id))
      .find((c) => c?.fileId !== undefined && !used.has(c.fileId));
    if (card?.fileId === undefined) continue;
    used.add(card.fileId);
    popular.push({ head, records, card });
  }
  return popular;
}

/** Answers `/subjects`, with a read slot already taken; undefined for no such page. */
export async function answerSubjects(
  deps: SubjectDeps,
  site: PublicSite,
  look: Look,
  counted: readonly { readonly label: string; readonly records: number }[] | null,
  query: Query,
): Promise<PageReply | undefined> {
  const limits = deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs };
  if (query.subject !== undefined) return answerSubject(deps, site, look, query);
  if (counted === null) return subjectsPage(look, null, {});
  const heads = await publicSubjectHeads(deps.listDb, site.organizationId, site.siteId, limits);
  const popular = isFirstView(query) ? await popularOf(deps, site, heads) : [];
  return subjectsPage(look, subjectsListed(heads, counted, look.language), query, popular);
}

/** How many of `records` say each place or span of years, as the row of choices says them. */
function choicesOf(
  records: readonly SubjectRecord[],
  part: "where" | "when",
): { readonly value: string; readonly records: number }[] {
  const found = new Map<string, number>();
  for (const { headings } of records) {
    const values = new Set(headings.flatMap((h) => subjectParts(h)[part] ?? []));
    for (const value of values) found.set(value, (found.get(value) ?? 0) + 1);
  }
  const choices = [...found].map(([value, n]) => ({ value, records: n }));
  return part === "when"
    ? choices.sort((a, b) => (a.value < b.value ? -1 : 1))
    : choices.sort((a, b) => b.records - a.records || (a.value < b.value ? -1 : 1));
}

/** The records one of whose headings says both. */
const narrowedTo = (
  records: readonly SubjectRecord[],
  where: string,
  when: string,
): readonly SubjectRecord[] =>
  where === "" && when === ""
    ? records
    : records.filter(({ headings }) =>
        headings.some((heading) => {
          const parts = subjectParts(heading);
          return (where === "" || parts.where === where) && (when === "" || parts.when === when);
        }),
      );

/** What a subject's page is drawn from. */
export interface SubjectView {
  readonly subject: string;
  readonly where: string;
  readonly when: string;
  readonly page: number;
  readonly total: number;
  readonly wheres: readonly { readonly value: string; readonly records: number }[];
  readonly whens: readonly { readonly value: string; readonly records: number }[];
  readonly cards: SafeHtml | "";
  readonly names: readonly NameLine[];
  readonly beside: readonly string[];
}

/** One subject's page. */
export function subjectPage(look: Look, view: SubjectView): PageReply {
  const { language } = look;
  const say = (key: string, values?: Readonly<Record<string, string | number>>) =>
    pt(language, key, values);
  const { subject, where, when, page, total } = view;
  const row = (
    name: "where" | "when",
    chosen: string,
    choices: SubjectView["wheres"],
    href: (value: string) => string,
  ): SafeHtml | "" =>
    choices.length === 0
      ? ""
      : html`<div class="narrow-row" role="group" aria-labelledby="narrow-${name}">
          <b id="narrow-${name}">${say(`public.subjects.${name}`)}</b>
          <ul>
            ${choices.map(
              (c) =>
                html`<li>
                  <a
                    href="${href(c.value === chosen ? "" : c.value)}"
                    rel="nofollow"
                    ${c.value === chosen ? html`aria-current="true"` : ""}
                    >${name === "when" ? spanWords(c.value, language) : c.value}
                    (${say("public.search.count", { n: c.records })})</a
                  >
                </li>`,
            )}
          </ul>
        </div>`;
  const narrow = html`${row("where", where, view.wheres, (value) =>
    subjectHref(subject, { where: value, when }),
  )}${row("when", when, view.whens, (value) => subjectHref(subject, { where, when: value }))}`;
  const said = [where, when === "" ? "" : spanWords(when, language)].filter((w) => w !== "");
  return listPage(look, "subjects", {
    fixed: true,
    title: subject,
    tab: `${subject} · ${say("public.subjects.title")}`,
    suffix: `${said.length === 0 ? "" : ` · ${said.join(", ")}`}${
      page === 1 ? "" : say("public.search.page_suffix", { page })
    }`,
    lead: say("public.subjects.records", { count: total }),
    parts: {
      list: html`<p class="back-link"><a href="/subjects">${say("public.subjects.back")}</a></p>
        ${
          view.wheres.length + view.whens.length === 0
            ? ""
            : html`<section class="narrow-box" aria-label="${say("public.subjects.narrow")}">
                ${narrow}
                ${
                  said.length === 0
                    ? ""
                    : html`<p>
                        <a href="${subjectHref(subject)}">${say("public.subjects.show_all")}</a>
                      </p>`
                }
              </section>`
        }
        ${view.cards === "" ? html`<p class="muted">${say("public.naming.none_more")}</p>` : view.cards}`,
      page_numbers: html`${pageNumbers(
        page,
        Math.max(1, Math.ceil(total / BROWSE_PAGE_SIZE)),
        (n) => subjectHref(subject, { where, when, page: n }),
        language,
      )}
      ${
        view.names.length + view.beside.length === 0
          ? ""
          : html`<div class="beside-lists">
              ${
                view.names.length === 0
                  ? ""
                  : html`<section aria-labelledby="subject-names">
                      <h2 id="subject-names">${say("public.subjects.names")}</h2>
                      ${nameListHtml(view.names, language)}
                    </section>`
              }
              ${
                view.beside.length === 0
                  ? ""
                  : html`<section aria-labelledby="subject-beside">
                      <h2 id="subject-beside">${say("public.subjects.beside")}</h2>
                      <ul class="name-list">
                        ${view.beside.map(
                          (other) => html`<li><a href="${subjectHref(other)}">${other}</a></li>`,
                        )}
                      </ul>
                    </section>`
              }
            </div>`
      }`,
    },
  });
}

async function answerSubject(
  deps: SubjectDeps,
  site: PublicSite,
  look: Look,
  query: Query,
): Promise<PageReply | undefined> {
  const subject = one(query, "subject");
  const where = one(query, "where");
  const when = one(query, "when");
  const page = pageOf(query);
  if (!subject || where === undefined || when === undefined || page === undefined) return undefined;
  // A whole heading's own page is its first part's.
  if (headOf(subject) !== subject) return redirectReply(subjectHref(headOf(subject)), 302);
  const found = await publicOnSubject(
    deps.listDb,
    site.organizationId,
    site.siteId,
    subject,
    (records) => narrowedTo(records, where, when),
    deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs },
  );
  const records = narrowedTo(found.records, where, when);
  const shown = records.slice((page - 1) * BROWSE_PAGE_SIZE, page * BROWSE_PAGE_SIZE);
  if (shown.length === 0) return undefined;
  const read: ReadonlyMap<string, PublicOutput> = await deps.read(
    site,
    shown.map((record) => record.id),
  );
  const cards = await deps.cards(
    site,
    shown.flatMap(({ id }) => {
      const output = read.get(id);
      // One changed since the last pass is left out when it isn't on the subject any more.
      return output?.dublinCore.subject?.some((value) => headOf(value) === subject) === true
        ? [deps.entry(site, id, output)]
        : [];
    }),
  );
  // Nothing on the page can be read: no value, name or count is told (S-203).
  if (cards.length === 0) return undefined;
  const { language } = look;
  const beside = new Map<string, number>();
  for (const { value, records: n } of found.subjects) {
    beside.set(headOf(value), (beside.get(headOf(value)) ?? 0) + n);
  }
  return subjectPage(look, {
    subject,
    where,
    when,
    page,
    total: records.length,
    // Each row with the other as chosen, so one can be changed for another.
    wheres: choicesOf(narrowedTo(found.records, "", when), "where"),
    whens: choicesOf(narrowedTo(found.records, where, ""), "when"),
    cards: deps.drawCards(cards, language),
    names: await nameLines(deps, site, found.names.slice(0, FOUND_WITH), language, false),
    beside: [...beside]
      .sort((a, b) => b[1] - a[1])
      .slice(0, FOUND_WITH)
      .map(([head]) => head),
  });
}
