/**
 * Browse's filters (S-1060, D-1147): type, decade and subject, each a fold
 * of plain links with how many records each leaves, and what is chosen as
 * chips that can be taken off, as Search shows its own. No script; the
 * values and counts are of records public now (browse-filters.ts in the
 * database package). Every value is escaped, one typed into an address too.
 * Loaded on first use, never at start-up.
 */
import {
  MAX_FACET_VALUE,
  MAX_SHOWN_OFFSET,
  isSearchFilters,
  publicSearchDocument,
  type FacetCount,
} from "@oculus/db";
import type { BrowseFilters, BrowseFound } from "@oculus/db/browse-filters";
import { html, type SafeHtml } from "./pages.js";
import { valueLabel } from "./public-search-page.js";
import { pt } from "./public-words.js";
import { BROWSE_FILTERS } from "./static-cache.js";

type Filter = keyof BrowseFilters;

/** The types and subjects a list shows before "Show all" (John, 2026-12-26, S-1703). */
export const BROWSE_VALUES_FIRST = 6;

/**
 * What an address asks for: "bad" for one no page of ours makes (a value
 * given twice, or one the index could never hold). An empty one is none.
 */
export function askedFilters(query: Readonly<Record<string, unknown>>): BrowseFilters | "bad" {
  const asked: Record<string, unknown> = {};
  for (const name of BROWSE_FILTERS) {
    const value = query[name];
    if (value === undefined || value === "") continue;
    asked[name] =
      name !== "decade"
        ? value
        : typeof value === "string" && /^(?:0|[1-9][0-9]{0,2}0)$/.test(value)
          ? Number(value)
          : undefined;
    if (asked[name] === undefined) return "bad";
  }
  return isSearchFilters(asked) ? asked : "bad";
}

/** Browse's address with these filters, always spelled one way (`pageCopyKind` counts on it). */
export function browseHref(filters: BrowseFilters, page = 1): string {
  const parts = BROWSE_FILTERS.flatMap((name) => {
    const value = filters[name];
    return value === undefined ? [] : [`${name}=${encodeURIComponent(String(value))}`];
  });
  if (page > 1) parts.push(`page=${String(page)}`);
  return parts.length === 0 ? "/browse" : `/browse?${parts.join("&")}`;
}

/**
 * Whether a record's public output has what was asked for as it reads now:
 * one whose subject was changed since the last pass isn't listed under the
 * old one.
 */
export function stillHas(
  filters: BrowseFilters,
  dublinCore: Readonly<Record<string, readonly string[]>>,
): boolean {
  const { types, decades, subjects } = publicSearchDocument(dublinCore);
  return (
    (filters.type === undefined || types.includes(filters.type)) &&
    (filters.decade === undefined || decades.includes(filters.decade)) &&
    (filters.subject === undefined || subjects.includes(filters.subject))
  );
}

/** The chosen filters in words, for the browser's tab: " · Type: Image · Decade: 1950s". */
export function filterWords(filters: BrowseFilters, language?: string): string {
  return BROWSE_FILTERS.map((name) => {
    const value = filters[name];
    return value === undefined ? "" : ` · ${chipWords(name, value, language)}`;
  }).join("");
}

const chipWords = (name: Filter, value: string | number, language?: string): string =>
  pt(language, `public.search.chip.${name}`, { value: valueLabel(name, value, language) });

/** The filters without one of them, or with another value of it. */
const withValue = (
  filters: BrowseFilters,
  name: Filter,
  value?: string | number,
): BrowseFilters => ({
  ...Object.fromEntries(Object.entries(filters).filter(([key]) => key !== name)),
  ...(value === undefined ? {} : { [name]: value }),
});

/**
 * The filters as the page draws them. `found` is left out when nothing on
 * the page could be read: then no value and no count is told (S-203's
 * rule), only what the visitor asked for and the way back.
 */
export function browseFilters(
  filters: BrowseFilters,
  found: BrowseFound | undefined,
  language?: string,
): SafeHtml | "" {
  const say = (key: string, values?: Readonly<Record<string, string | number>>) =>
    pt(language, key, values);
  const chosen = BROWSE_FILTERS.flatMap((name) => {
    const value = filters[name];
    return value === undefined ? [] : [{ name, value }];
  });
  const choices: readonly (readonly [Filter, readonly FacetCount[]])[] = [
    ["type", found?.types ?? []],
    ["decade", found?.decades ?? []],
    ["subject", found?.subjects ?? []],
  ];
  const offered = choices.filter(([, values]) => values.length > 0);
  if (chosen.length + offered.length === 0) return "";
  const chips =
    chosen.length === 0
      ? ""
      : html`<div class="active-limits">
          ${
            found === undefined || found.total === 0
              ? ""
              : html`<strong
                  >${
                    found.total > MAX_SHOWN_OFFSET
                      ? say("public.search.results_or_more", { n: MAX_SHOWN_OFFSET })
                      : say("public.home.records", { count: found.total })
                  }</strong
                >`
          }
          <ul class="chips" aria-label="${say("public.search.help.active_topic")}">
            ${chosen.map(({ name, value }) => {
              const label = chipWords(name, value, language);
              return html`<li class="chip">
                <span>${label}</span>
                <a
                  href="${browseHref(withValue(filters, name))}"
                  aria-label="${say("public.search.remove_limit", { limit: label })}"
                  ><span aria-hidden="true">×</span></a
                >
              </li>`;
            })}
          </ul>
          ${chosen.length === 1 ? "" : html`<a href="/browse">${say("public.search.clear_all")}</a>`}
        </div>`;
  const folds = offered.map(([name, values]) => {
    const own = filters[name];
    const link = (v: FacetCount) => {
      const value = name === "decade" ? Number(v.value) : v.value;
      const here = value === own;
      return html`<li>
        <a
          href="${browseHref(withValue(filters, name, value))}"
          rel="nofollow"
          ${here ? html`aria-current="true"` : ""}
          >${valueLabel(name, value, language)}</a
        >
        <span class="muted">(${say("public.search.count", { n: v.count })})</span>
      </li>`;
    };
    // Decades are short words: all of them, in columns. One left over is shown, not folded.
    const first =
      name === "decade" || values.length <= BROWSE_VALUES_FIRST + 1
        ? values.length
        : BROWSE_VALUES_FIRST;
    const rest = values.slice(first);
    return html`<details name="browse-filters">
      <summary>${say(`public.search.${name}`)}</summary>
      ${name === "subject" ? subjectBox(filters, language) : ""}
      <ul class="facet-values${name === "decade" ? " facet-decades" : ""}">
        ${values.slice(0, first).map(link)}
      </ul>
      ${
        rest.length === 0
          ? ""
          : html`<details class="facet-more">
              <summary>${say("public.listing.browse.show_more", { n: rest.length })}</summary>
              <ul class="facet-values">
                ${rest.map(link)}
              </ul>
            </details>`
      }
      ${
        name === "subject"
          ? html`<ul class="facet-values">
              <li><a href="/subjects">${say("public.listing.browse.all_subjects")}</a></li>
            </ul>`
          : ""
      }
    </details>`;
  });
  return html`<section class="browse-filters" aria-label="${say("public.listing.browse.filters")}">
    ${chips} ${folds.length === 0 ? "" : html`<div class="browse-choices">${folds}</div>`}
  </section>`;
}

/**
 * A subject typed (S-1703), with the site's own suggested by /site/search.js.
 * Search takes it, with the type and decade chosen here: it matches a subject
 * whatever its case, and looks for the words when the site has none like it.
 */
function subjectBox(filters: BrowseFilters, language?: string): SafeHtml {
  return html`<div class="browse-subject-box">
    <form class="browse-subject" action="/search" method="get" data-choices="/search/choices">
      <label for="browse-subject">${pt(language, "public.listing.browse.find_subject")}</label>
      ${(["type", "decade"] as const).map((name) =>
        filters[name] === undefined
          ? ""
          : html`<input type="hidden" name="${name}" value="${String(filters[name])}" />`,
      )}
      <input
        id="browse-subject"
        name="subject"
        type="text"
        list="browse-subject-list"
        data-facet="subjects"
        autocomplete="off"
        required
        maxlength="${MAX_FACET_VALUE}"
        placeholder="${pt(language, "public.search.subject_placeholder")}"
      />
      <datalist id="browse-subject-list"></datalist>
      <button type="submit">${pt(language, "public.search.submit")}</button>
    </form>
  </div>`;
}
