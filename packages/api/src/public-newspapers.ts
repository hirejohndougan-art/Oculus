/**
 * A newspaper title's public pages (T-118, D-444): `/newspapers/:titleId`
 * lists the years of its issues the site shows, and `?year=` one year's
 * issues by month and day, each a link to the issue's own page opened as a
 * book (`/records/:id?book=1`, T-157d), where its pages turn one by one with
 * their published text (T-117e) and words can be found on them (T-157c).
 * "Search the text of every issue" is the site's search narrowed to the
 * title, which the index holds as a collection of every issue under it
 * (S-433). Drawn without script; every value is escaped (D-147). Loaded on
 * first use (public-pages.ts), never at start-up.
 */
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import { layout, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** A year of the title and how many of its issues the site shows. */
export interface ShownIssueYear {
  readonly year: number;
  readonly issues: number;
}

/** One issue the site shows: its ID and its date's sort key (`year*10000 + month*100 + day`). */
export interface ShownIssue {
  readonly id: string;
  readonly key: number;
}

/** A calendar day from an issue's sort key, or undefined for one that isn't a real day. */
export function issueDayOf(
  key: number,
): { readonly year: number; readonly month: number; readonly day: number } | undefined {
  if (!Number.isSafeInteger(key)) return undefined;
  const year = Math.floor(key / 10_000);
  const month = Math.floor((key - year * 10_000) / 100);
  const day = key - year * 10_000 - month * 100;
  if (year < 1 || year > 9_999 || month < 1 || month > 12 || day < 1) return undefined;
  const last = new Date(Date.UTC(2000, month, 0)).getUTCDate();
  // February 29 only in a leap year (Date.UTC counts years 0 to 99 as 1900s).
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  if (day > (month === 2 ? (leap ? 29 : 28) : last)) return undefined;
  return { year, month, day };
}

/** The issues of one year by month (January first), each month's in the order given. */
export function issuesByMonth(
  issues: readonly ShownIssue[],
): readonly { readonly month: number; readonly issues: readonly ShownIssue[] }[] {
  const months = new Map<number, ShownIssue[]>();
  for (const issue of issues) {
    const day = issueDayOf(issue.key);
    if (day === undefined) continue;
    const list = months.get(day.month) ?? [];
    list.push(issue);
    months.set(day.month, list);
  }
  return [...months.entries()]
    .sort(([a], [b]) => a - b)
    .map(([month, list]) => ({ month, issues: list }));
}

/** A UTC date for formatting a calendar day of any year from 1 (not 1900 + year for 1 to 99). */
function utcDay(year: number, month: number, day: number): Date {
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return date;
}

function formatted(
  language: string | undefined,
  date: Date,
  options: Intl.DateTimeFormatOptions,
): string {
  try {
    return new Intl.DateTimeFormat(language ?? "en", { ...options, timeZone: "UTC" }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" }).format(date);
  }
}

/** An issue's date as its link reads: its weekday, month and day ("Saturday, March 14"). */
export function issueDayWords(language: string | undefined, key: number): string {
  const day = issueDayOf(key);
  if (day === undefined) return "";
  return formatted(language, utcDay(day.year, day.month, day.day), {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/** A month's heading ("March 1925"). */
function monthWords(language: string | undefined, year: number, month: number): string {
  return formatted(language, utcDay(year, month, 1), { month: "long", year: "numeric" });
}

/** The address of a title's page, or of one year of it. */
export function newspaperHref(titleId: string, year?: number): string {
  return year === undefined
    ? `/newspapers/${titleId}`
    : `/newspapers/${titleId}?year=${String(year)}`;
}

/** The list of a title's years, each linking to its issues (on the title's page and its own). */
export function issueYearsHtml(
  language: string | undefined,
  titleId: string,
  years: readonly ShownIssueYear[],
): SafeHtml {
  return html`<ul class="issue-years">
    ${years.map(
      (y) =>
        html`<li>
          <a href="${newspaperHref(titleId, y.year)}">${String(y.year)}</a>
          <span class="muted"
            >${pt(language, "public.newspaper.issue_count", { count: y.issues })}</span
          >
        </li>`,
    )}
  </ul>`;
}

/** "Search the text of every issue": the site's search narrowed to the title (S-433). */
function titleSearchHtml(language: string | undefined, collection: string | undefined): SafeHtml {
  if (collection === undefined || collection === "") return html``;
  return html`<form class="page-search unit-search" action="/search" method="get" role="search">
    <label for="newspaper-search">${pt(language, "public.newspaper.search_label")}</label>
    <input id="newspaper-search" name="q" type="search" maxlength="200" />
    <input type="hidden" name="collection" value="${collection}" />
    <button type="submit">${pt(language, "public.search.submit")}</button>
  </form>`;
}

/** What a title's page shows. */
export interface NewspaperPageData {
  readonly titleId: string;
  /** The title's public title. */
  readonly title: string;
  /** Whether the site's search takes the title as a collection (`isFacetValue`). */
  readonly searchable: boolean;
  readonly years: readonly ShownIssueYear[];
  /** Issues the site shows with no date. */
  readonly undated: number;
  /** The year shown, with its issues, and whether more than those are dated that year. */
  readonly year?: {
    readonly year: number;
    readonly issues: readonly ShownIssue[];
    readonly more: boolean;
  };
}

/** A title's page: its years, or one year's issues by month. */
export function newspaperPage(look: Look, data: NewspaperPageData): PageReply {
  const language = look.language;
  const { titleId, title, years } = data;
  const shown = data.year;
  const heading =
    shown === undefined
      ? pt(language, "public.newspaper.page_title", { title })
      : pt(language, "public.newspaper.year_title", { title, year: String(shown.year) });
  const at = shown === undefined ? -1 : years.findIndex((y) => y.year === shown.year);
  const earlier = at > 0 ? years[at - 1] : undefined;
  const later = at >= 0 && at < years.length - 1 ? years[at + 1] : undefined;
  const search = titleSearchHtml(language, data.searchable ? title : undefined);
  const body =
    shown === undefined
      ? html`<p class="muted">${pt(language, "public.newspaper.lead")}</p>
          ${search}
          ${
            years.length === 0
              ? html`<p class="muted">${pt(language, "public.newspaper.no_issues")}</p>`
              : html`<section aria-labelledby="newspaper-years">
                  <h2 id="newspaper-years">${pt(language, "public.newspaper.years")}</h2>
                  ${issueYearsHtml(language, titleId, years)}
                </section>`
          }
          ${
            data.undated > 0
              ? html`<p class="muted">
                  ${pt(language, "public.newspaper.undated", { count: data.undated })}
                </p>`
              : ""
          }`
      : html`<p class="muted">${pt(language, "public.newspaper.year_lead")}</p>
          ${search}
          <nav class="pager" aria-label="${pt(language, "public.newspaper.years")}">
            ${
              earlier === undefined
                ? ""
                : html`<a href="${newspaperHref(titleId, earlier.year)}" rel="prev"
                    >${pt(language, "public.newspaper.earlier", { year: String(earlier.year) })}</a
                  >`
            }
            <a href="${newspaperHref(titleId)}">${pt(language, "public.newspaper.all_years")}</a>
            ${
              later === undefined
                ? ""
                : html`<a href="${newspaperHref(titleId, later.year)}" rel="next"
                    >${pt(language, "public.newspaper.later", { year: String(later.year) })}</a
                  >`
            }
          </nav>
          ${issuesByMonth(shown.issues).map(
            (m) =>
              html`<section class="issue-month" aria-labelledby="month-${String(m.month)}">
                <h2 id="month-${String(m.month)}">${monthWords(language, shown.year, m.month)}</h2>
                <ul class="issue-days">
                  ${m.issues.map(
                    (issue) =>
                      html`<li>
                        <a href="/records/${issue.id}?book=1"
                          >${issueDayWords(language, issue.key)}</a
                        >
                      </li>`,
                  )}
                </ul>
              </section>`,
          )}
          ${
            shown.more
              ? html`<p class="muted">
                  ${pt(language, "public.newspaper.first_only", { count: shown.issues.length })}
                </p>`
              : ""
          }`;
  return pageReply(
    200,
    layout(look, {
      title: heading,
      main: html`<p class="breadcrumb">
          <a href="/records/${titleId}">${pt(language, "public.newspaper.about", { title })}</a>
        </p>
        <h1>${heading}</h1>
        ${body}`,
    }),
    // The title's own record, for the edit bar (S-907a).
    { editRecord: { id: titleId, as: "item" } },
  );
}
