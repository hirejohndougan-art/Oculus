/**
 * The public search page (S-203, D-268; amends S-193 and S-196): search
 * first, narrow after.
 *
 * - **One search box**, the same matching for everyone (the public index
 *   only, D-153). Nothing narrows before the search: everything that does
 *   (facets, dates, "Look in", Exact phrase, conditions) comes after it, on
 *   the results, each with a count, so no limit removes records unseen.
 * - **Two views of the same hits**: Browse (the default: S-193's picture
 *   cards, quick chips for type and decade, "Keep exploring") and Research
 *   (a table, a filter sidebar with the date first, sorting, numbered
 *   pages and a CSV of the page's public fields). The switch is a link
 *   (`?view=research`); the choice is kept in a small first-party cookie
 *   (no tracking), and a theme whose search layout is `research` starts there.
 * - **Each change says what it did** ("Titles only: 3 results (was 12 in all
 *   fields)", with Undo), and each active limit is a chip with × and, in the
 *   Research view, "without: N" (at most `MAX_CHIP_COUNTS` counts, cached;
 *   left off rather than slow the page, S-188).
 * - **"?" help notes** are `<details>`, so they open by keyboard and with
 *   scripts off; `/site/search.js` keeps one open at a time.
 * - **No results** is never "0 results" alone: a spelling suggestion from
 *   the site's own public words, the nearest public subjects, decades,
 *   places, collections and the contact page when the site's menu has one.
 *
 * Every value drawn is public (D-133, D-153): the hits are read again
 * through the public reader before they are shown, and every count is of
 * the public index. What the visitor typed comes back escaped only.
 */
import {
  MAX_FACET_HITS,
  MAX_PUBLIC_SEARCH_OFFSET,
  MAX_PUBLIC_SEARCH_QUERY,
  MAX_SEARCH_CONDITIONS,
  SEARCH_PARTS,
  SEARCH_SORTS,
  hasFilters,
  isDecade,
  isFacetValue,
  isSearchYear,
  isSortFieldKey,
  MAX_RANGE_FIELDS,
  type FacetCount,
  type FieldRange,
  type RangeUnit,
  type FieldSort,
  type PublicSearchFilters,
  type SearchCondition,
  type SearchFacets,
  type SearchPart,
  type SearchSort,
  type SearchWords,
  type SortableField,
} from "@oculus/db";
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import { dateWords, pt, typeWords } from "./public-words.js";
import { inPersonHtml } from "./public-item-parts.js";
import type { Arranged } from "./public-pages.js";

/** The two views of a search's hits. */
export type SearchView = "browse" | "research";

/** What a change on the results page was, for "what it did" and Undo. */
export type SearchChange = "in" | "exact" | "cond";

/** Everything a search address says (S-203). */
export interface SearchState {
  /** The words typed in the box (or an S-193 advanced search's, as one text). */
  readonly q: string;
  /** The view asked for in the address; left out, the cookie or the theme decides. */
  readonly view?: SearchView;
  /** Look in one part only; left out, all fields. */
  readonly part?: SearchPart;
  readonly exact: boolean;
  readonly conditions: readonly SearchCondition[];
  /** A fixed sort, or (S-214) `f.<field>` / `f.<field>.desc` for a sortable field. */
  readonly sort: SearchSortName;
  readonly filters: PublicSearchFilters;
  readonly page: number;
  /** The change just made, when the address came from one of the page's own controls. */
  readonly did?: SearchChange;
}

/** A sort an address may name: a fixed one, or a sortable field's (S-214, D-304). */
export type SearchSortName = SearchSort | `f.${string}`;

const FIELD_SORT = /^f\.([a-z][a-z0-9_]{0,63})(\.desc)?$/;

/** What `searchShownOnSite` takes for a sort name (S-214). */
export function sortOptionsOf(sort: SearchSortName): {
  readonly sort: SearchSort;
  readonly fieldSort?: FieldSort;
} {
  const m = FIELD_SORT.exec(sort);
  if (m === null) return { sort: sort as SearchSort };
  return { sort: "relevance", fieldSort: { field: m[1] ?? "", descending: m[2] !== undefined } };
}

/** Whether `value` is a sort an address may name (S-214: a field's only by a valid key). */
export function isSearchSortName(value: string): value is SearchSortName {
  if ((SEARCH_SORTS as readonly string[]).includes(value)) return true;
  const m = FIELD_SORT.exec(value);
  return m !== null && isSortFieldKey(m[1]);
}

/** How many hits a search page lists (both views). */
export const RESULTS_PAGE_SIZE = 20;
/** The last results page there is: no further than `MAX_PUBLIC_SEARCH_OFFSET` hits in. */
export const MAX_RESULTS_PAGE = Math.floor(MAX_PUBLIC_SEARCH_OFFSET / RESULTS_PAGE_SIZE) + 1;
/** The most "without: N" counts one page asks for (S-203, S-188). */
export const MAX_CHIP_COUNTS = 6;

/** Gives a message of the catalog in the page's language (S-466). */
export type Say = (key: string, values?: Readonly<Record<string, string | number>>) => string;

/** The words of a language, for the functions below; English without one. */
export function sayIn(language?: string): Say {
  return (key, values) => pt(language, key, values);
}

/** A sentence with an element where the message names one, so a translator can move it. */
function withMarkup(
  say: Say,
  key: string,
  nodes: Readonly<Record<string, SafeHtml>>,
  values: Readonly<Record<string, string | number>> = {},
): SafeHtml {
  // Private-use characters no message has, around each element's place.
  const names = Object.keys(nodes);
  const text = say(key, {
    ...values,
    ...Object.fromEntries(names.map((name, i) => [name, `\uE000${String(i)}\uE001`])),
  });
  return html`${text
    .split(/\uE000(\d+)\uE001/)
    .map((piece, i) => (i % 2 === 0 ? piece : (nodes[names[Number(piece)] ?? ""] ?? "")))}`;
}

const partLabel = (say: Say, part: SearchPart): string => say(`public.search.part.${part}`);

const opLabel = (say: Say, op: SearchCondition["op"]): string => say(`public.search.op.${op}`);

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** One search page number in a URL: 1 to `maxPage`, no leading zero. */
function pageOf(value: string | undefined, maxPage: number): number | "bad" {
  if (value === undefined) return 1;
  if (!/^[1-9][0-9]{0,2}$/.test(value)) return "bad";
  const page = Number(value);
  return page > maxPage ? "bad" : page;
}

/** A condition's words: plain words only (quotes, dashes and a bare "or" dropped). */
export function plainWords(text: string): string {
  return text
    .replace(/["-]/g, " ")
    .split(/\s+/)
    .filter((w) => w !== "" && w.toLowerCase() !== "or")
    .join(" ");
}

/**
 * A search address's state (S-203), or "bad" for anything a page of ours
 * never makes: a value given twice, a control character, an unknown view,
 * part, sort or operator, a facet value the index couldn't hold, a year
 * outside 0 to 9999, From after To, or a page past `maxPage`. `q` is the
 * caller's (the box's words, or an S-193 advanced search as one text).
 */
export function parseSearchState(
  query: Readonly<Record<string, unknown>>,
  q: string,
  maxPage: number,
): SearchState | "bad" {
  const one = (name: string): string | undefined | null => {
    const raw = query[name];
    if (raw === undefined) return undefined;
    if (typeof raw !== "string" || CONTROL.test(raw)) return null;
    return raw;
  };
  const names = [
    "view",
    "in",
    "exact",
    "sort",
    "type",
    "subject",
    "decade",
    "place",
    "collection",
    "image",
    "from",
    "to",
    "page",
    "did",
  ] as const;
  const got: Partial<Record<(typeof names)[number], string>> = {};
  for (const name of names) {
    const v = one(name);
    if (v === null) return "bad";
    if (v !== undefined) got[name] = v;
  }
  const view = got.view;
  if (view !== undefined && view !== "browse" && view !== "research") return "bad";
  const part = got.in;
  if (part !== undefined && part !== "all" && !(SEARCH_PARTS as readonly string[]).includes(part)) {
    return "bad";
  }
  if (got.exact !== undefined && got.exact !== "1") return "bad";
  const sort = got.sort ?? "relevance";
  if (!isSearchSortName(sort)) return "bad";
  const did = got.did;
  if (did !== undefined && did !== "in" && did !== "exact" && did !== "cond") return "bad";
  const filters: Record<string, string | number | true> = {};
  for (const name of ["type", "subject", "place", "collection"] as const) {
    const v = got[name];
    if (v === undefined) continue;
    if (!isFacetValue(v)) return "bad";
    filters[name] = v;
  }
  if (got.decade !== undefined) {
    if (!/^(0|[1-9][0-9]{0,2}0)$/.test(got.decade) || !isDecade(Number(got.decade))) return "bad";
    filters.decade = Number(got.decade);
  }
  if (got.image !== undefined) {
    if (got.image !== "1") return "bad";
    filters.image = true;
  }
  for (const name of ["from", "to"] as const) {
    const v = got[name];
    if (v === undefined || v === "") continue;
    if (!/^(0|[1-9][0-9]{0,3})$/.test(v) || !isSearchYear(Number(v))) return "bad";
    filters[name] = Number(v);
  }
  if (
    typeof filters.from === "number" &&
    typeof filters.to === "number" &&
    filters.to < filters.from
  ) {
    return "bad";
  }
  const ranges = parseRanges(query);
  if (ranges === "bad") return "bad";
  if (ranges !== undefined) filters.ranges = ranges as never;
  // Conditions: c1..c4 with o1..o4; an empty one is left out.
  const conditions: SearchCondition[] = [];
  for (let n = 1; n <= MAX_SEARCH_CONDITIONS; n++) {
    const words = one(`c${String(n)}`);
    const op = one(`o${String(n)}`);
    if (words === null || op === null) return "bad";
    if (words === undefined && op === undefined) continue;
    if (op !== undefined && op !== "and" && op !== "or" && op !== "not") return "bad";
    if (words !== undefined && words.length > MAX_PUBLIC_SEARCH_QUERY) return "bad";
    const plain = plainWords(words ?? "");
    if (plain === "") continue;
    conditions.push({ op: op ?? "and", words: plain });
  }
  for (const key of Object.keys(query)) {
    if (/^[co][5-9]$|^[co][1-9][0-9]+$/.test(key)) return "bad";
  }
  const page = pageOf(got.page, maxPage);
  if (page === "bad") return "bad";
  return {
    q,
    ...(view === undefined ? {} : { view }),
    ...(part === undefined || part === "all" ? {} : { part: part as SearchPart }),
    exact: got.exact === "1",
    conditions,
    sort,
    filters,
    page,
    ...(did === undefined ? {} : { did }),
  };
}

/** The address names of a range filter (T-192c): `num.<field>.min`, `dur.<field>.max`, `yr.<field>.min`. */
const RANGE_NAME = /^(num|dur|yr)\.([a-z][a-z0-9_]{0,63})\.(min|max)$/;
const RANGE_PREFIX: Readonly<Record<string, RangeUnit>> = Object.freeze({
  num: "number",
  dur: "duration",
  yr: "date",
});
const UNIT_PREFIX: Readonly<Record<RangeUnit, string>> = Object.freeze({
  number: "num",
  duration: "dur",
  date: "yr",
});

/**
 * One range bound as typed: a number or measurement as a decimal with at most
 * three decimals and twelve whole digits (kept to a thousandth, as the sort
 * keys are), a duration as whole seconds, a date as a year 0 to 9999 (a
 * minimum from the year's start, a maximum to its end). `undefined` for
 * anything else.
 */
export function rangeBoundOf(
  unit: RangeUnit,
  which: "min" | "max",
  text: string,
): number | undefined {
  if (unit === "number") {
    const m = /^(-?)(0|[1-9][0-9]{0,11})(?:\.([0-9]{1,3}))?$/.exec(text);
    if (m === null) return undefined;
    const n = Number(m[2]) * 1000 + Number((m[3] ?? "").padEnd(3, "0"));
    return m[1] === "-" ? (n === 0 ? 0 : -n) : n;
  }
  if (unit === "duration") {
    return /^(0|[1-9][0-9]{0,9})$/.test(text) ? Number(text) : undefined;
  }
  if (!/^(0|[1-9][0-9]{0,3})$/.test(text)) return undefined;
  return Number(text) * 10_000 + (which === "max" ? 9_999 : 0);
}

/** A range bound as typed again (the reverse of `rangeBoundOf`), for addresses, chips and the form. */
export function rangeBoundText(unit: RangeUnit, value: number): string {
  if (unit === "duration") return String(value);
  if (unit === "date") return String(Math.floor(value / 10_000));
  const abs = Math.abs(value);
  const frac = String(abs % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return `${value < 0 ? "-" : ""}${String(Math.floor(abs / 1000))}${frac === "" ? "" : `.${frac}`}`;
}

/** The ranges an address names (T-192c), at most `MAX_RANGE_FIELDS` fields; "bad" for any malformed one. */
function parseRanges(
  query: Readonly<Record<string, unknown>>,
): Readonly<Record<string, FieldRange>> | undefined | "bad" {
  const found: Record<string, { unit: RangeUnit; min?: number; max?: number }> = {};
  for (const [name, raw] of Object.entries(query)) {
    const m = RANGE_NAME.exec(name);
    if (m === null) continue;
    if (typeof raw !== "string" || CONTROL.test(raw)) return "bad";
    const field = m[2] ?? "";
    const which = m[3] === "max" ? "max" : "min";
    const unit = RANGE_PREFIX[m[1] ?? ""];
    if (unit === undefined || !isSortFieldKey(field)) return "bad";
    // An empty box is no limit.
    if (raw === "") continue;
    const bound = rangeBoundOf(unit, which, raw);
    if (bound === undefined) return "bad";
    const entry = (found[field] ??= { unit });
    // The same field in two units is an address no page of ours makes.
    if (entry.unit !== unit || entry[which] !== undefined) return "bad";
    entry[which] = bound;
  }
  const fields = Object.keys(found);
  if (fields.length === 0) return undefined;
  if (fields.length > MAX_RANGE_FIELDS) return "bad";
  for (const entry of Object.values(found)) {
    if (entry.min !== undefined && entry.max !== undefined && entry.max < entry.min) return "bad";
  }
  return Object.freeze(found);
}

/** How much of a limit left out is said back, and how many of them. */
const LEFT_OUT_TEXT = 40;
const LEFT_OUT_MOST = 6;

/**
 * The limits a visitor typed, made ready for `parseSearchState` (S-1581): a
 * From after its To is turned round, and what isn't a year or a number
 * ("1950s", "about 1920") is left out and said, never a page not found.
 * Anything no box could send (a value given twice, a control character) is
 * passed on as it is, to be refused.
 */
export function tidyLimits(query: Readonly<Record<string, unknown>>): {
  readonly query: Readonly<Record<string, unknown>>;
  readonly leftOut: readonly string[];
} {
  const out: Record<string, unknown> = { ...query };
  const leftOut: string[] = [];
  const pairs = new Map<string, { unit: RangeUnit; min: string; max: string }>();
  pairs.set("", { unit: "date", min: "from", max: "to" });
  for (const name of Object.keys(query)) {
    const m = RANGE_NAME.exec(name);
    const unit = RANGE_PREFIX[m?.[1] ?? ""];
    if (m === null || unit === undefined) continue;
    const base = `${m[1] ?? ""}.${m[2] ?? ""}`;
    pairs.set(base, { unit, min: `${base}.min`, max: `${base}.max` });
  }
  for (const { unit, min, max } of pairs.values()) {
    const read = (name: string, which: "min" | "max"): number | undefined => {
      const raw = out[name];
      if (typeof raw !== "string" || raw === "" || CONTROL.test(raw)) return undefined;
      const typed = raw.trim();
      const bound = rangeBoundOf(unit, which, typed);
      if (bound === undefined && typed !== "") {
        leftOut.push(typed.length > LEFT_OUT_TEXT ? `${typed.slice(0, LEFT_OUT_TEXT)}…` : typed);
      }
      out[name] = bound === undefined ? "" : typed;
      return bound;
    };
    const low = read(min, "min");
    const high = read(max, "max");
    if (low !== undefined && high !== undefined && high < low) {
      [out[min], out[max]] = [out[max], out[min]];
    }
  }
  return { query: out, leftOut: leftOut.slice(0, LEFT_OUT_MOST) };
}

/** The words the index is asked for (S-203): the box's, as one phrase when Exact, then the conditions. */
export function searchWordsOf(state: SearchState): SearchWords {
  const phrase = state.q.replace(/"/g, " ").trim();
  // A phrase of nothing but quotes is no phrase: no words at all.
  const exact = state.exact && phrase !== "";
  return {
    words: state.exact ? phrase : state.q,
    ...(exact ? { exact: true } : {}),
    ...(state.conditions.length === 0 ? {} : { conditions: state.conditions }),
  };
}

/** Whether the state asks anything of the index (words, conditions or a limit). */
export function isSearch(state: SearchState): boolean {
  return (
    searchWordsOf(state).words.trim() !== "" ||
    state.conditions.some((c) => c.words.trim() !== "") ||
    hasFilters(state.filters)
  );
}

/** A state changed: `changes` set or (as `undefined`) removed. `page` and `did` reset unless given. */
export function withState(
  state: SearchState,
  changes: Partial<{ -readonly [K in keyof SearchState]: SearchState[K] | undefined }>,
): SearchState {
  const merged: Record<string, unknown> = { ...state, did: undefined, page: 1, ...changes };
  return Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value !== undefined),
  ) as unknown as SearchState;
}

/** The filters without `key`. */
export function filtersWithout(
  filters: PublicSearchFilters,
  ...keys: (keyof PublicSearchFilters)[]
): PublicSearchFilters {
  return Object.fromEntries(
    Object.entries(filters).filter(([key]) => !keys.includes(key as keyof PublicSearchFilters)),
  );
}

/**
 * A state's address: only what differs from the defaults, in a fixed order,
 * every value encoded. `view` is written only when the state names one.
 */
export function stateHref(state: SearchState, format?: "csv"): string {
  const parts: string[] = [];
  const add = (name: string, value: string | number | undefined) => {
    if (value === undefined || value === "") return;
    parts.push(`${name}=${encodeURIComponent(String(value))}`);
  };
  add("q", state.q);
  if (state.view !== undefined) add("view", state.view);
  add("in", state.part);
  if (state.exact) add("exact", "1");
  state.conditions.forEach((c, i) => {
    add(`o${String(i + 1)}`, c.op);
    add(`c${String(i + 1)}`, c.words);
  });
  const f = state.filters;
  add("type", f.type);
  add("subject", f.subject);
  add("decade", f.decade);
  add("place", f.place);
  add("collection", f.collection);
  if (f.image === true) add("image", "1");
  add("from", f.from);
  add("to", f.to);
  for (const [field, range] of Object.entries(f.ranges ?? {})) {
    const prefix = UNIT_PREFIX[range.unit];
    if (range.min !== undefined)
      add(`${prefix}.${field}.min`, rangeBoundText(range.unit, range.min));
    if (range.max !== undefined)
      add(`${prefix}.${field}.max`, rangeBoundText(range.unit, range.max));
  }
  if (state.sort !== "relevance") add("sort", state.sort);
  if (state.page > 1) add("page", state.page);
  add("did", state.did);
  if (format === "csv") add("format", "csv");
  return parts.length === 0 ? "/search" : `/search?${parts.join("&")}`;
}

/** The state as it was before its last change (`did`), for Undo and the "was" count. */
export function stateBefore(state: SearchState): SearchState | undefined {
  if (state.did === "in" && state.part !== undefined) return withState(state, { part: undefined });
  if (state.did === "exact" && state.exact) return withState(state, { exact: false });
  if (state.did === "cond" && state.conditions.length > 0) {
    return withState(state, { conditions: state.conditions.slice(0, -1) });
  }
  return undefined;
}

/** One active limit: what it says, and the state without it. */
export interface Chip {
  readonly key: string;
  readonly label: string;
  readonly without: SearchState;
}

const DCMI_TYPE = "http://purl.org/dc/dcmitype/";
const isEnglish = (language?: string): boolean => /^en(?:-|$)/i.test(language ?? "en");

/** A facet value as a visitor reads it. */
export function valueLabel(facet: string, value: string | number, language?: string): string {
  if (facet === "decade" || facet === "decades") {
    return pt(language, "public.recordmap.decade_name", { decade: String(value) });
  }
  const text = String(value);
  if (facet === "type" || facet === "types") {
    if (!text.startsWith(DCMI_TYPE)) return typeWords(text, language);
    const words = text.slice(DCMI_TYPE.length).replace(/([a-z])([A-Z])/g, "$1 $2");
    return isEnglish(language) ? words : typeWords(text, language);
  }
  return text;
}

/** The active limits of a state (S-203 part 4), in a fixed order. */
export function chipsOf(
  state: SearchState,
  labels: Readonly<Record<string, string>> = {},
  language?: string,
): Chip[] {
  const say = sayIn(language);
  const chips: Chip[] = [];
  const f = state.filters;
  const drop = (...keys: (keyof PublicSearchFilters)[]) =>
    withState(state, { filters: filtersWithout(f, ...keys) });
  if (f.type !== undefined) {
    chips.push({
      key: "type",
      label: say("public.search.chip.type", { value: valueLabel("type", f.type, language) }),
      without: drop("type"),
    });
  }
  if (f.decade !== undefined) {
    chips.push({
      key: "decade",
      label: say("public.search.chip.decade", { value: valueLabel("decade", f.decade, language) }),
      without: drop("decade"),
    });
  }
  if (f.from !== undefined || f.to !== undefined) {
    const label =
      f.from !== undefined && f.to !== undefined
        ? say("public.search.chip.dates", { from: String(f.from), to: String(f.to) })
        : f.from !== undefined
          ? say("public.search.chip.dates_from", { from: String(f.from) })
          : say("public.search.chip.dates_to", { to: String(f.to) });
    chips.push({ key: "dates", label, without: drop("from", "to") });
  }
  for (const [field, range] of Object.entries(f.ranges ?? {})) {
    const name = labels[field] ?? field;
    const lo = range.min === undefined ? undefined : rangeBoundText(range.unit, range.min);
    const hi = range.max === undefined ? undefined : rangeBoundText(range.unit, range.max);
    const label =
      lo !== undefined && hi !== undefined
        ? say("public.search.chip.range", { name, lo, hi })
        : lo !== undefined
          ? say("public.search.chip.range_from", { name, lo })
          : say("public.search.chip.range_to", { name, hi: hi ?? "" });
    const left = Object.fromEntries(Object.entries(f.ranges ?? {}).filter(([k]) => k !== field));
    chips.push({
      key: `range.${field}`,
      label,
      without: withState(state, {
        filters: {
          ...filtersWithout(f, "ranges"),
          ...(Object.keys(left).length === 0 ? {} : { ranges: left }),
        },
      }),
    });
  }
  if (f.subject !== undefined) {
    chips.push({
      key: "subject",
      label: say("public.search.chip.subject", { value: f.subject }),
      without: drop("subject"),
    });
  }
  if (f.place !== undefined) {
    chips.push({
      key: "place",
      label: say("public.search.chip.place", { value: f.place }),
      without: drop("place"),
    });
  }
  if (f.collection !== undefined) {
    chips.push({
      key: "collection",
      label: say("public.search.chip.collection", { value: f.collection }),
      without: drop("collection"),
    });
  }
  if (f.image === true) {
    chips.push({ key: "image", label: say("public.search.has_picture"), without: drop("image") });
  }
  if (state.part !== undefined) {
    chips.push({
      key: "in",
      label: say("public.search.chip.in", { value: partLabel(say, state.part) }),
      without: withState(state, { part: undefined }),
    });
  }
  if (state.exact) {
    chips.push({
      key: "exact",
      label: say("public.search.exact"),
      without: withState(state, { exact: false }),
    });
  }
  state.conditions.forEach((c, i) => {
    chips.push({
      key: `cond${String(i + 1)}`,
      label: `${opLabel(say, c.op)} ${c.words}`,
      without: withState(state, { conditions: state.conditions.filter((_, j) => j !== i) }),
    });
  });
  return chips;
}

/** One record in the results: its public title, type, date, identifier, place and collection, and its card picture. */
export interface ResultEntry {
  readonly id: string;
  readonly title: string;
  readonly type?: string;
  readonly date?: string;
  readonly identifier?: string;
  readonly place?: string;
  readonly collection?: string;
  readonly fileId?: string;
  readonly pictureOf?: string;
  /** No picture shown because a hidden asset stands for it (T-132c). */
  readonly inPerson?: boolean;
  /**
   * The words searched for, when they are on its pages' pictures (S-454):
   * its link asks the item page to mark them (`?q=`, and `book=found` for
   * the book view of an item of several pages, T-157c, T-157d).
   */
  readonly findWords?: string;
}

/** The longest words a result's link carries to its item page (its find box's own limit). */
export const MAX_ITEM_FIND_WORDS = 200;

/** A result's address: its item page, asking it to mark the words found on its pages (S-454). */
export function resultHref(e: Pick<ResultEntry, "id" | "findWords">): string {
  return e.findWords === undefined
    ? `/records/${e.id}`
    : `/records/${e.id}?q=${encodeURIComponent(e.findWords)}&book=found`;
}

/** What the no-results page offers instead (S-203 part 6): public values only. */
export interface NoResultsHelp {
  /** The search with misspelt words replaced by the site's own, when one is close. */
  readonly suggestion?: string;
  readonly subjects: readonly FacetCount[];
  readonly decades: readonly FacetCount[];
  readonly places: readonly FacetCount[];
  readonly collections: readonly FacetCount[];
  /** The site's contact page, when its menus link one. */
  readonly contact?: string;
}

/** What one results page shows. */
export interface SearchResults {
  readonly state: SearchState;
  readonly view: SearchView;
  readonly entries: readonly ResultEntry[];
  /** How many hits in all (to `MAX_FACET_HITS` + 1); left out when it couldn't be read. */
  readonly total?: number;
  readonly more: boolean;
  readonly facets?: SearchFacets;
  /** The count before the last change (`did`), for "was M". */
  readonly before?: number;
  /** "without: N" for chips, by chip key (Research view only). */
  readonly chipCounts?: ReadonlyMap<string, number>;
  readonly noResults?: NoResultsHelp;
  /** The site's own decades, for the date bars when the hits' are short. */
  readonly siteFacets?: SearchFacets;
  /** S-214: the sortable fields the Sort offers (public fields' keys and labels only). */
  readonly sortFields?: readonly SortableField[];
}

/** The page's look, layout and card drawing (from public-pages.ts, passed in to avoid an import cycle). */
export interface SearchDrawing {
  /** The page's language (S-466); English without one. */
  readonly language?: string;
  readonly layout: (page: { readonly title: string; readonly main: SafeHtml }) => SafeHtml;
  readonly cards: (cards: readonly ResultEntry[]) => SafeHtml;
  readonly pageNumbers: (page: number, pages: number, href: (n: number) => string) => SafeHtml;
  readonly scriptSrc: string;
  /** Limits typed that couldn't be used, said under the box (S-1581). */
  readonly leftOut?: readonly string[];
  /** The site's whole advanced search (S-2103), open or shut. */
  readonly advanced?: (open: boolean, siteFacets?: SearchFacets) => SafeHtml;
  /** How the site arranged this page (T-205e); undefined when it is drawn as usual. */
  readonly arranged?: Arranged | undefined;
}

/** A count as a visitor reads it: "5,000 or more" past the counting limit. */
export function countWords(n: number, say: Say = sayIn()): string {
  return n > MAX_FACET_HITS
    ? say("public.search.count_or_more", { n: MAX_FACET_HITS })
    : say("public.search.count", { n });
}

function resultsWords(n: number, say: Say): string {
  return n > MAX_FACET_HITS
    ? say("public.search.results_or_more", { n: MAX_FACET_HITS })
    : say("public.search.results_count", { n });
}

/** A "?" help note (S-203 part 5): a disclosure that works with scripts off. */
export function helpNote(
  id: string,
  topic: string,
  body: SafeHtml | string,
  say: Say = sayIn(),
): SafeHtml {
  const label = say("public.search.help.about", { topic });
  return html`<details class="help" id="help-${id}">
    <summary aria-label="${label}" title="${label}">
      <span aria-hidden="true">?</span>
    </summary>
    <div class="help-note" role="note">${body}</div>
  </details>`;
}

/** What each "?" says. */
function helpText(
  say: Say,
  id: "view" | "date" | "in" | "exact" | "cond" | "active" | "sort",
): SafeHtml {
  const strong = (key: string) => html`<strong>${say(key)}</strong>`;
  if (id === "view") {
    return html`<p>
      ${withMarkup(say, "public.search.help.view", {
        browse: strong("public.search.view.browse"),
        research: strong("public.search.view.research"),
      })}
    </p>`;
  }
  if (id === "cond") {
    return html`${(["and", "or", "not"] as const).map(
        (op) =>
          html`<p>
            ${withMarkup(say, `public.search.help.${op}`, { op: strong(`public.search.op.${op}`) })}
          </p>`,
      )}
      <p>${say("public.search.help.cond_example")}</p>`;
  }
  return html`<p>${say(`public.search.help.${id}`)}</p>`;
}

/** A view switch's address: through `SEARCH_VIEW_PATH`, which keeps the choice. */
export function switchHref(state: SearchState, view: SearchView): string {
  const back = stateHref(state);
  // Past the return path's limit, a plain link (the choice isn't kept, the search is).
  if (back.length > SEARCH_RETURN_MAX) return back;
  return `${SEARCH_VIEW_PATH}?view=${view}&return=${encodeURIComponent(back)}`;
}

function viewSwitch(state: SearchState, view: SearchView, say: Say): SafeHtml {
  const link = (v: SearchView, label: string) =>
    v === view
      ? html`<li><span class="view-here" aria-current="page">${label}</span></li>`
      : html`<li>
          <a href="${switchHref(withState(state, { view: v, page: state.page }), v)}">${label}</a>
        </li>`;
  return html`<div class="view-switch">
    <nav aria-label="${say("public.search.view_label")}">
      <ul>
        ${link("browse", say("public.search.view.browse"))}
        ${link("research", say("public.search.view.research"))}
      </ul>
    </nav>
    ${helpNote("view", say("public.search.help.view_topic"), helpText(say, "view"), say)}
  </div>`;
}

/** "Look for '<words>' in", Exact phrase and the conditions (S-203 part 3). */
function fineTuning(state: SearchState, say: Say): SafeHtml {
  const words = state.q.trim();
  const inLink = (part: SearchPart | undefined, label: string) =>
    part === state.part
      ? html`<li><span class="tune-here" aria-current="true">${label}</span></li>`
      : html`<li>
          <a
            href="${stateHref(withState(state, { part, did: part === undefined ? undefined : "in" }))}"
            >${label}</a
          >
        </li>`;
  const lookIn =
    words === ""
      ? ""
      : html`<div class="tune-row">
          <span class="tune-label">${say("public.search.look_for", { words })}</span>
          <ul class="tune-choices">
            ${inLink(undefined, say("public.search.all_fields"))}
            ${SEARCH_PARTS.map((p) => inLink(p, partLabel(say, p)))}
          </ul>
          ${helpNote("in", say("public.search.help.in_topic"), helpText(say, "in"), say)}
        </div>`;
  const exact =
    words === "" || !/\s/.test(words)
      ? ""
      : html`<div class="tune-row">
          ${
            state.exact
              ? html`<a href="${stateHref(withState(state, { exact: false }))}"
                  >${say("public.search.exact_on")}</a
                >`
              : html`<a href="${stateHref(withState(state, { exact: true, did: "exact" }))}"
                  >${say("public.search.exact")}</a
                >`
          }
          ${helpNote("exact", say("public.search.exact"), helpText(say, "exact"), say)}
        </div>`;
  // The condition form carries the whole state as hidden fields, plus one new row.
  const n = state.conditions.length + 1;
  const hidden = hiddenFields(withState(state, { did: "cond" }));
  const addCondition =
    state.conditions.length >= MAX_SEARCH_CONDITIONS
      ? ""
      : html`<form class="tune-row add-condition" action="/search" method="get">
          ${hidden}
          <span class="tune-label">+ ${say("public.search.add_condition")}</span>
          <label class="visually-hidden" for="cond-op">${say("public.search.join_with")}</label>
          <select id="cond-op" name="o${n}">
            <option value="and">${opLabel(say, "and")}</option>
            <option value="or">${opLabel(say, "or")}</option>
            <option value="not">${opLabel(say, "not")}</option>
          </select>
          <label class="visually-hidden" for="cond-words">${say("public.search.words")}</label>
          <input
            id="cond-words"
            name="c${n}"
            type="text"
            maxlength="${MAX_PUBLIC_SEARCH_QUERY}"
            required
          />
          <button type="submit">${say("public.search.add")}</button>
          ${helpNote("cond", say("public.search.add_condition"), helpText(say, "cond"), say)}
        </form>`;
  return html`<section class="fine-tune" aria-label="${say("public.search.fine_tune")}">
    ${lookIn} ${exact} ${addCondition}
  </section>`;
}

/** The state as hidden fields of a form (every field the address would carry, page and did aside). */
function hiddenFields(state: SearchState): SafeHtml {
  const href = stateHref(withState(state, { page: 1, did: state.did }));
  const query = href.includes("?") ? href.slice(href.indexOf("?") + 1) : "";
  const fields = query === "" ? [] : query.split("&").map((pair) => pair.split("="));
  const one = (name: string, value: string) =>
    html`<input type="hidden" name="${name}" value="${value}" />`;
  return html`${fields.map(([name = "", value = ""]) =>
    one(decodeURIComponent(name), decodeURIComponent(value)),
  )}`;
}

function changeLine(results: SearchResults, say: Say): SafeHtml | "" {
  const { state, total, before } = results;
  const undo = stateBefore(state);
  if (undo === undefined || state.did === undefined || total === undefined) return "";
  const was =
    before === undefined
      ? ""
      : state.did === "in"
        ? ` ${say("public.search.was_all_fields", { count: countWords(before, say) })}`
        : state.did === "exact"
          ? ` ${say("public.search.was_anywhere", { count: countWords(before, say) })}`
          : ` ${say("public.search.was", { count: countWords(before, say) })}`;
  const last = state.conditions.at(-1);
  const what =
    state.did === "in" && state.part !== undefined
      ? say(`public.search.part_done.${state.part}`)
      : state.did === "exact"
        ? say("public.search.exact")
        : last === undefined
          ? say("public.search.condition_added")
          : say("public.search.added_condition", { op: opLabel(say, last.op), words: last.words });
  return html`<p class="change-line" role="status">
    ${what}: ${resultsWords(total, say)}${was}.
    <a href="${stateHref(undo)}">${say("public.search.undo")}</a>
  </p>`;
}

function chipsHtml(results: SearchResults, view: SearchView, language?: string): SafeHtml | "" {
  const say = sayIn(language);
  const chips = chipsOf(
    results.state,
    Object.fromEntries((results.sortFields ?? []).map((f) => [f.key, f.label])),
    language,
  );
  if (chips.length === 0) return "";
  const clear = withState(results.state, {
    filters: {},
    part: undefined,
    exact: false,
    conditions: [],
  });
  return html`<div class="active-limits">
    <span class="tune-label" id="active-label">${say("public.search.active")}</span>
    ${helpNote("active", say("public.search.help.active_topic"), helpText(say, "active"), say)}
    <ul class="chips" aria-labelledby="active-label">
      ${chips.map((chip) => {
        const n = view === "research" ? results.chipCounts?.get(chip.key) : undefined;
        const remove = say("public.search.remove_limit", { limit: chip.label });
        return html`<li class="chip">
          <span>${chip.label}</span>
          ${n === undefined ? "" : html`<span class="muted">${say("public.search.without", { count: countWords(n, say) })}</span>`}
          <a href="${stateHref(chip.without)}" aria-label="${remove}"
            ><span aria-hidden="true">×</span></a
          >
        </li>`;
      })}
    </ul>
    ${isSearch(clear) ? html`<a href="${stateHref(clear)}">${say("public.search.clear_all")}</a>` : html`<a href="/search">${say("public.search.clear_all")}</a>`}
  </div>`;
}

/** A facet's values as links that add it, with their counts; none with 0 is offered. */
function facetLinks(
  state: SearchState,
  facet: "type" | "subject" | "decade" | "place" | "collection",
  counts: readonly FacetCount[],
  className = "facet-values",
  language?: string,
): SafeHtml | "" {
  const say = sayIn(language);
  const shown = counts.filter((c) => c.count > 0);
  if (shown.length === 0) return "";
  return html`<ul class="${className}">
    ${shown.map((c) => {
      const value = facet === "decade" ? Number(c.value) : c.value;
      const chosen = state.filters[facet] === value;
      const next = withState(state, {
        filters: chosen
          ? filtersWithout(state.filters, facet)
          : { ...state.filters, [facet]: value },
      });
      return html`<li>
        <a href="${stateHref(next)}" ${chosen ? html`aria-current="true"` : ""}
          >${valueLabel(facet, value, language)}</a
        >
        <span class="muted">(${countWords(c.count, say)})</span>
      </li>`;
    })}
  </ul>`;
}

/** The Research view's date filter: decade bars and From/To years (S-203 part 2). */
function dateFilter(results: SearchResults, language?: string): SafeHtml {
  const say = sayIn(language);
  const { state } = results;
  const decades = [...(results.facets?.decades ?? [])]
    .filter((d) => d.count > 0)
    .sort((a, b) => Number(a.value) - Number(b.value));
  const most = Math.max(1, ...decades.map((d) => d.count));
  const bars =
    decades.length === 0
      ? ""
      : html`<ul class="date-bars">
          ${decades.map((d) => {
            const share = Math.max(1, Math.round((d.count / most) * 10));
            const next = withState(state, {
              filters: { ...filtersWithout(state.filters, "decade"), decade: Number(d.value) },
            });
            return html`<li>
              <a href="${stateHref(next)}">
                <span class="date-bar date-bar-${share}" aria-hidden="true"></span>
                <span>${valueLabel("decade", d.value, language)}</span>
                <span class="muted">(${countWords(d.count, say)})</span>
              </a>
            </li>`;
          })}
        </ul>`;
  const kept = withState(state, { filters: filtersWithout(state.filters, "from", "to") });
  return html`<section class="filter-group" aria-labelledby="filter-date">
    <div class="filter-head">
      <h3 id="filter-date">${say("public.item.date")}</h3>
      ${helpNote("date", say("public.item.date"), helpText(say, "date"), say)}
    </div>
    ${bars}
    <form class="date-range" action="/search" method="get">
      ${hiddenFields(kept)}
      ${rangeBox(say("public.search.from"), "from", state.filters.from === undefined ? "" : String(state.filters.from))}
      ${rangeBox(say("public.search.to"), "to", state.filters.to === undefined ? "" : String(state.filters.to))}
      <button type="submit">${say("public.search.apply")}</button>
    </form>
  </section>`;
}

/**
 * T-192c: one From/To form for each sortable number, measurement, duration or
 * date field the site offers (public fields' labels only), above the other
 * filters. A date field takes years; a duration whole seconds; a number or
 * measurement a plain decimal (a measurement in its base unit: millimetres,
 * grams or millilitres).
 */
function rangeBox(label: string, name: string, value: string): SafeHtml {
  return html`<label
    >${label}
    <input type="text" inputmode="decimal" maxlength="16" size="7" name="${name}" value="${value}"
  /></label>`;
}

function rangeFilters(results: SearchResults, say: Say): SafeHtml {
  const { state } = results;
  const limited = state.filters.ranges ?? {};
  // A search takes so many of these at once: past that, only those in use (S-1581).
  const full = Object.keys(limited).length >= MAX_RANGE_FIELDS;
  const fields = (results.sortFields ?? [])
    .slice(0, 10)
    .filter((f) => !full || Object.hasOwn(limited, f.key));
  return html`${fields.map((f) => {
    const unit: RangeUnit =
      f.kind === "duration" ? "duration" : f.kind === undefined ? "date" : "number";
    const prefix = UNIT_PREFIX[unit];
    const now = state.filters.ranges?.[f.key];
    const left = Object.fromEntries(
      Object.entries(state.filters.ranges ?? {}).filter(([k]) => k !== f.key),
    );
    const kept = withState(state, {
      filters: {
        ...filtersWithout(state.filters, "ranges"),
        ...(Object.keys(left).length === 0 ? {} : { ranges: left }),
      },
    });
    const hint =
      unit === "duration"
        ? say("public.search.hint.seconds")
        : unit === "date"
          ? say("public.search.hint.year")
          : f.kind === "measurement"
            ? say("public.search.hint.measurement")
            : say("public.search.hint.number");
    const input = (which: "min" | "max", label: string) => {
      const bound = now?.[which];
      return rangeBox(
        label,
        `${prefix}.${f.key}.${which}`,
        bound === undefined || now === undefined ? "" : rangeBoundText(now.unit, bound),
      );
    };
    return html`<section class="filter-group" aria-labelledby="range-${f.key}">
      <h3 id="range-${f.key}">${f.label} <span class="muted">(${hint})</span></h3>
      <form class="date-range" action="/search" method="get">
        ${hiddenFields(kept)} ${input("min", say("public.search.from"))}
        ${input("max", say("public.search.to"))}
        <button type="submit">${say("public.search.apply")}</button>
      </form>
    </section>`;
  })}`;
}

function researchSidebar(results: SearchResults, language?: string): SafeHtml {
  const say = sayIn(language);
  const { state, facets } = results;
  const group = (
    id: string,
    heading: string,
    facet: "type" | "decade" | "place" | "collection" | "subject",
    counts: readonly FacetCount[] | undefined,
  ) => {
    const list = facetLinks(state, facet, counts ?? [], undefined, language);
    return list === ""
      ? ""
      : html`<section class="filter-group" aria-labelledby="filter-${id}">
          <h3 id="filter-${id}">${heading}</h3>
          ${list}
        </section>`;
  };
  const images = facets?.images ?? 0;
  const imageGroup =
    images === 0 && state.filters.image !== true
      ? ""
      : html`<section class="filter-group" aria-labelledby="filter-image">
          <h3 id="filter-image">${say("public.search.has_picture")}</h3>
          <ul class="facet-values">
            <li>
              <a
                href="${stateHref(
                  withState(state, {
                    filters:
                      state.filters.image === true
                        ? filtersWithout(state.filters, "image")
                        : { ...state.filters, image: true },
                  }),
                )}"
                ${state.filters.image === true ? html`aria-current="true"` : ""}
                >${say("public.search.with_picture")}</a
              >
              ${images === 0 ? "" : html`<span class="muted">(${countWords(images, say)})</span>`}
            </li>
          </ul>
        </section>`;
  return html`<aside class="research-filters" aria-label="${say("public.search.narrow")}">
    <h2>${say("public.search.narrow")}</h2>
    ${dateFilter(results, language)} ${rangeFilters(results, say)}
    ${group("type", say("public.search.type"), "type", facets?.types)}
    ${group("decade", say("public.search.decade"), "decade", facets?.decades)}
    ${group("place", say("public.item.place"), "place", facets?.places)}
    ${group("collection", say("public.search.collection"), "collection", facets?.collections)}
    ${group("subject", say("public.search.subject"), "subject", facets?.subjects)} ${imageGroup}
  </aside>`;
}

function sortControl(state: SearchState, fields: readonly SortableField[], say: Say): SafeHtml {
  const option = (value: string, label: string) =>
    html`<option value="${value}" ${value === state.sort ? html`selected` : ""}>${label}</option>`;
  return html`<form class="sort-form" action="/search" method="get">
    ${hiddenFields(withState(state, { sort: "relevance" }))}
    <label for="sort">${say("public.search.sort")}</label>
    <select id="sort" name="sort">
      ${SEARCH_SORTS.map((s) => option(s, say(`public.search.sort_by.${s}`)))}
      ${fields.map(
        (f) =>
          html`${option(`f.${f.key}`, say(f.kind === undefined ? "public.search.field_oldest" : "public.search.field_lowest", { field: f.label }))}
          ${option(`f.${f.key}.desc`, say(f.kind === undefined ? "public.search.field_newest" : "public.search.field_highest", { field: f.label }))}`,
      )}
    </select>
    <button type="submit">${say("public.search.sort")}</button>
    ${helpNote("sort", say("public.search.help.sort_topic"), helpText(say, "sort"), say)}
  </form>`;
}

function researchTable(entries: readonly ResultEntry[], language?: string): SafeHtml {
  const say = sayIn(language);
  return html`<table class="research-table">
    <caption class="visually-hidden">
      ${say("public.search.results")}
    </caption>
    <thead>
      <tr>
        <th scope="col"><span class="visually-hidden">${say("public.search.picture")}</span></th>
        <th scope="col">${say("public.search.part.title")}</th>
        <th scope="col">${say("public.item.date")}</th>
        <th scope="col">${say("public.search.part.identifier")}</th>
        <th scope="col">${say("public.search.collection")}</th>
        <th scope="col"><span class="visually-hidden">${say("public.search.links")}</span></th>
      </tr>
    </thead>
    <tbody>
      ${entries.map((e) => {
        const kind = e.type === undefined ? undefined : valueLabel("type", e.type, language);
        const sub = [kind, e.place].filter((x) => x !== undefined && x !== "").join(" · ");
        return html`<tr>
          <td class="rt-thumb">
            ${
              e.fileId === undefined && e.inPerson === true
                ? inPersonHtml(e.id, "thumb", language)
                : e.fileId === undefined
                  ? html`<span class="rt-empty" aria-hidden="true"></span>`
                  : html`<img
                      src="/site/images/${e.pictureOf ?? e.id}/${e.fileId}?size=card"
                      alt=""
                      loading="lazy"
                      width="64"
                      height="48"
                    />`
            }
          </td>
          <td>
            <a href="${resultHref(e)}">${e.title}</a>
            ${sub === "" ? "" : html`<span class="rt-sub muted">${sub}</span>`}
          </td>
          <td>${e.date === undefined ? "" : dateWords(e.date, language)}</td>
          <td>${e.identifier ?? ""}</td>
          <td>${e.collection ?? ""}</td>
          <td class="rt-links">
            <a
              href="/records/${e.id}?tab=citations#item-panel-citations"
              aria-label="${say("public.search.cite_title", { title: e.title })}"
              >${say("public.search.cite")}</a
            >
          </td>
        </tr>`;
      })}
    </tbody>
  </table>`;
}

/** Browse view's quick chips: a few types and decades (S-203 part 1). */
function quickChips(results: SearchResults, language?: string): SafeHtml | "" {
  const types = (results.facets?.types ?? []).slice(0, 5);
  const decades = [...(results.facets?.decades ?? [])]
    .slice(0, 6)
    .sort((a, b) => Number(a.value) - Number(b.value));
  const t = facetLinks(results.state, "type", types, "quick-chips", language);
  const d = facetLinks(results.state, "decade", decades, "quick-chips", language);
  if (t === "" && d === "") return "";
  return html`<nav class="quick" aria-label="${pt(language, "public.search.quick")}">
    ${t} ${d}
  </nav>`;
}

function keepExploring(results: SearchResults, language?: string): SafeHtml | "" {
  const say = sayIn(language);
  const subjects = (results.facets?.subjects ?? []).slice(0, 8);
  const decades = [...(results.siteFacets?.decades ?? results.facets?.decades ?? [])]
    .slice(0, 8)
    .sort((a, b) => Number(a.value) - Number(b.value));
  const places = (results.facets?.places ?? []).slice(0, 6);
  if (subjects.length + decades.length + places.length === 0) return "";
  const list = (facet: "subject" | "decade" | "place", values: readonly FacetCount[]) =>
    html`<ul class="explore-links">
      ${values.map(
        (v) =>
          html`<li>
            <a
              href="${stateHref({
                q: "",
                exact: false,
                conditions: [],
                sort: "relevance",
                page: 1,
                filters: { [facet]: facet === "decade" ? Number(v.value) : v.value },
              })}"
              >${valueLabel(facet, v.value, language)}</a
            >
            <span class="muted">(${countWords(v.count, say)})</span>
          </li>`,
      )}
    </ul>`;
  return html`<section class="keep-exploring" aria-labelledby="keep-exploring">
    <h2 id="keep-exploring">${say("public.search.keep_exploring")}</h2>
    ${
      subjects.length === 0
        ? ""
        : html`<h3>${say("public.search.related_subjects")}</h3>
            ${list("subject", subjects)}`
    }
    ${
      decades.length === 0
        ? ""
        : html`<h3>${say("public.search.by_decade_long")}</h3>
            ${list("decade", decades)}`
    }
    ${
      places.length === 0
        ? ""
        : html`<h3>${say("public.search.places")}</h3>
            ${list("place", places)}`
    }
    <p><a href="/browse">${say("public.search.browse_every")}</a></p>
  </section>`;
}

function noResultsHtml(results: SearchResults, language?: string): SafeHtml {
  const say = sayIn(language);
  const help = results.noResults;
  const { state } = results;
  const fresh = (filters: PublicSearchFilters): SearchState => ({
    q: "",
    exact: false,
    conditions: [],
    sort: "relevance",
    page: 1,
    filters,
  });
  const list = (
    facet: "subject" | "decade" | "place" | "collection",
    values: readonly FacetCount[] | undefined,
  ) =>
    values === undefined || values.length === 0
      ? ""
      : html`<ul class="explore-links">
          ${values.map(
            (v) =>
              html`<li>
                <a
                  href="${stateHref(fresh({ [facet]: facet === "decade" ? Number(v.value) : v.value }))}"
                  >${valueLabel(facet, v.value, language)}</a
                >
                <span class="muted">(${countWords(v.count, say)})</span>
              </li>`,
          )}
        </ul>`;
  // Without words there is nothing to search alone.
  const narrowed = chipsOf(state).length > 0 && state.q.trim() !== "";
  return html`<section class="no-results" aria-label="${say("public.search.other_ways")}">
    ${
      help?.suggestion === undefined
        ? ""
        : html`<p class="suggestion">
            ${withMarkup(say, "public.search.did_you_mean", {
              words: html`<a href="${stateHref(withState(state, { q: help.suggestion }))}"
                >${help.suggestion}</a
              >`,
            })}
          </p>`
    }
    ${
      narrowed
        ? html`<p>
            ${withMarkup(say, "public.search.try_removing", {
              link: html`<a
                href="${stateHref(withState(state, { filters: {}, part: undefined, exact: false, conditions: [] }))}"
                >${say("public.search.words_alone")}</a
              >`,
            })}
          </p>`
        : ""
    }
    ${
      help !== undefined && help.subjects.length > 0
        ? html`<h3>${say("public.search.close_subjects")}</h3>
            ${list("subject", help.subjects)}`
        : ""
    }
    ${
      help !== undefined && help.decades.length > 0
        ? html`<h3>${say("public.search.by_decade_long")}</h3>
            ${list("decade", help.decades)}`
        : ""
    }
    ${
      help !== undefined && help.places.length > 0
        ? html`<h3>${say("public.search.by_place")}</h3>
            ${list("place", help.places)}`
        : ""
    }
    ${
      help !== undefined && help.collections.length > 0
        ? html`<h3>${say("public.search.by_collection")}</h3>
            ${list("collection", help.collections)}`
        : ""
    }
    <p>
      <a href="/browse">${say("public.search.browse_every")}</a>
      ${
        help?.contact === undefined
          ? ""
          : html` ·
            ${withMarkup(say, "public.search.ask_us_line", {
              link: html`<a href="${help.contact}">${say("public.search.ask_us")}</a>`,
            })}`
      }
    </p>
  </section>`;
}

/** Whether the first page found nothing at all. */
function nothingFound(results: SearchResults): boolean {
  return results.entries.length === 0 && results.state.page === 1;
}

/**
 * The search page: the box, then (for a search) the results in the chosen
 * view. `results` is undefined for the empty form; `tooLong` for words past
 * the limit.
 */
export function searchResultsPage(
  draw: SearchDrawing,
  state: SearchState,
  view: SearchView,
  results: SearchResults | undefined,
  options: {
    readonly tooLong?: boolean;
    readonly siteFacets?: SearchFacets;
    /** What the words name, by kind, above the records found (T-218). */
    readonly groups?: SafeHtml | "";
    /** Everything of one kind instead of the records found (T-218). */
    readonly only?: SafeHtml;
  } = {},
): PageReply {
  const { language, arranged } = draw;
  const groups = options.groups ?? "";
  const say = sayIn(language);
  // New words keep the narrowing by values and the sort, not the old words' fine-tuning.
  const keep = withState(state, {
    q: "",
    page: 1,
    sort: state.sort,
    part: undefined,
    exact: false,
    conditions: [],
  });
  const form = html`<form class="site-search" action="/search" method="get" role="search">
      <label for="q">${arranged?.words("search") ?? say("public.search.label")}</label>
      <input
        id="q"
        name="q"
        type="search"
        maxlength="${MAX_PUBLIC_SEARCH_QUERY}"
        value="${state.q}"
      />
      ${hiddenFields(withState(keep, { view: state.view }))}
      <button type="submit">${say("public.search.submit")}</button>
    </form>
    ${
      draw.leftOut === undefined || draw.leftOut.length === 0
        ? ""
        : html`<p class="change-line" role="status">
            ${say("public.search.limits_left_out", {
              values: draw.leftOut.map((v) => `“${v}”`).join(", "),
            })}
          </p>`
    }
    ${draw.advanced?.(results === undefined, options.siteFacets) ?? ""}`;
  let body: SafeHtml | string;
  /** The same, part by part, for a page the site arranged (T-205e). */
  const pieces: Record<string, SafeHtml | string> = {
    title: html`<h1>${arranged?.words("title") ?? say("public.search.submit")}</h1>`,
    search: form,
  };
  if (options.only !== undefined) {
    body = options.only;
    pieces.results = body;
  } else if (options.tooLong === true) {
    body = html`<p role="status">
      ${say("public.search.too_long", { max: MAX_PUBLIC_SEARCH_QUERY })}
    </p>`;
    pieces.results = body;
  } else if (results === undefined) {
    const facets = options.siteFacets;
    const types = facets?.types ?? [];
    const decades = [...(facets?.decades ?? [])].sort((a, b) => Number(a.value) - Number(b.value));
    const intro = html`<p class="search-intro muted">
      ${arranged?.words("lead") ?? say("public.search.intro")}
    </p>`;
    const explore = html`${
      types.length + decades.length === 0
        ? ""
        : html`<section class="keep-exploring" aria-labelledby="explore">
            <h2 id="explore">${say("public.search.start_exploring")}</h2>
            ${
              types.length === 0
                ? ""
                : html`<h3>${say("public.search.by_type")}</h3>
                    ${facetLinks(state, "type", types, "explore-links", language)}`
            }
            ${
              decades.length === 0
                ? ""
                : html`<h3>${say("public.search.by_decade")}</h3>
                    ${facetLinks(state, "decade", decades, "explore-links", language)}`
            }
          </section>`
    }`;
    const all = html`<p>
      <a href="/browse">${arranged?.words("browse_all") ?? say("public.search.browse_every")}</a>
    </p>`;
    body = html`${intro} ${explore} ${all}`;
    Object.assign(pieces, { lead: intro, explore, browse_all: all });
  } else {
    const { entries, total, more } = results;
    const words = state.q.trim();
    const count = total === undefined ? "" : resultsWords(total, say);
    const heading = nothingFound(results)
      ? words === ""
        ? say("public.search.nothing_limits")
        : say("public.search.nothing_words", { words })
      : words === ""
        ? count === ""
          ? say("public.search.results")
          : `${count[0]?.toUpperCase() ?? ""}${count.slice(1)}`
        : count === ""
          ? say("public.search.results_for", { query: words })
          : say("public.search.count_for", { count, words });
    const pages =
      total === undefined
        ? state.page + (more ? 1 : 0)
        : Math.max(
            1,
            Math.min(
              MAX_RESULTS_PAGE,
              Math.ceil(Math.min(total, MAX_FACET_HITS) / RESULTS_PAGE_SIZE),
            ),
          );
    const pageHref = (n: number) => stateHref(withState(state, { page: n, view: state.view }));
    const nothing = entries.length === 0 && state.page === 1;
    const list = nothing
      ? noResultsHtml(results, language)
      : entries.length === 0
        ? html`<p class="muted" role="status">${say("public.portal.no_more")}</p>`
        : view === "research"
          ? researchTable(entries, language)
          : html`<nav aria-label="${say("public.search.results")}">${draw.cards(entries)}</nav>`;
    const head = html`<div class="results-head">
        <h2 id="results-heading">
          ${heading}${state.page > 1 ? say("public.search.page_suffix", { page: state.page }) : ""}
        </h2>
        ${viewSwitch(state, view, say)}
      </div>
      ${changeLine(results, say)}`;
    const chips = chipsHtml(results, view, language);
    const tuning = nothing ? "" : fineTuning(state, say);
    const numbers = nothing ? "" : draw.pageNumbers(state.page, pages, pageHref);
    const top = html`${head} ${chips} ${tuning}`;
    Object.assign(pieces, {
      heading: head,
      filters: chips,
      advanced: tuning,
      results: html`${groups} ${list}`,
      page_numbers: numbers,
    });
    if (view === "research") {
      const sidebar = researchSidebar(results, language);
      const tools = nothing
        ? ""
        : html`<div class="research-tools">
            ${sortControl(state, results.sortFields ?? [], say)}
            <a
              class="csv-link"
              href="${stateHref(withState(state, { page: state.page, view: "research" }), "csv")}"
              >${say("public.search.csv")}</a
            >
          </div>`;
      body = html`${top} ${groups}
        <div class="research">
          ${sidebar}
          <div class="research-results">${tools} ${list} ${numbers}</div>
        </div>`;
      Object.assign(pieces, { sidebar, sort: tools });
    } else {
      // S-214: the Browse view offers the sort only when the site has a sortable field
      // (its fixed sorts stay the Research view's, as S-203 drew it).
      const sortFields = results.sortFields ?? [];
      const browseSort =
        nothing || sortFields.length === 0 ? "" : sortControl(state, sortFields, say);
      const quick = nothing ? "" : quickChips(results, language);
      const explore = nothing ? "" : keepExploring(results, language);
      body = html`${top} ${groups} ${quick} ${browseSort} ${list} ${numbers} ${explore}`;
      Object.assign(pieces, { filters: html`${chips} ${quick}`, sort: browseSort, explore });
    }
  }
  const words = state.q.trim();
  const title =
    results === undefined
      ? say("public.search.submit")
      : words === ""
        ? say("public.search.results_title")
        : say("public.search.title_query", { query: words });
  return pageReply(
    200,
    draw.layout({
      title,
      main: html`${
          arranged === undefined
            ? html`<h1>${say("public.search.submit")}</h1>
                ${form} ${body}`
            : arranged.draw("arrangedSearch", pieces)
        }
        <script src="${draw.scriptSrc}"></script>`,
    }),
    { script: true },
  );
}

/** One CSV cell: quoted, inner quotes doubled, and a leading = + - @ tab or CR made text. */
export function csvCell(value: string | undefined): string {
  let text = (value ?? "").replace(/\r\n|\r|\n/g, " ");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** The CSV of a results page (S-203 part 1): the public fields the table shows, and each record's address. */
export function resultsCsv(
  origin: string,
  entries: readonly ResultEntry[],
  language?: string,
): string {
  const say = sayIn(language);
  const head = [
    say("public.search.part.title"),
    say("public.search.type"),
    say("public.item.date"),
    say("public.item.place"),
    say("public.search.part.identifier"),
    say("public.search.collection"),
    say("public.search.address"),
  ];
  const rows = entries.map((e) =>
    [
      e.title,
      e.type === undefined ? undefined : valueLabel("type", e.type, language),
      e.date === undefined ? undefined : dateWords(e.date, language),
      e.place,
      e.identifier,
      e.collection,
      `${origin}/records/${e.id}`,
    ]
      .map(csvCell)
      .join(","),
  );
  // The mark at the start tells Excel the letters are UTF-8, so "José" stays José (S-1582).
  return `\uFEFF${[head.map(csvCell).join(","), ...rows].join("\r\n")}\r\n`;
}

/** The edit distance between two short words, or `max + 1` once it passes `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min((prev[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
      row.push(v);
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length] ?? max + 1;
}

/**
 * The search with each word the site doesn't hold replaced by the closest
 * one it does (one letter off for short words, two for longer), the
 * commonest winning ties; undefined when nothing changes. `siteWords` are
 * the site's public words (`wordsOfSite`), commonest first.
 */
export function spellingSuggestion(
  typed: string,
  siteWords: readonly FacetCount[],
): string | undefined {
  const known = new Set(siteWords.map((w) => w.value));
  const changes = { count: 0 };
  const out = typed
    .trim()
    .split(/\s+/)
    .map((word, place) => {
      // Only so many are looked up; the rest stay as they were typed.
      if (place >= 12) return word;
      // The site's words have no accents (S-1433), so neither has this one here.
      const lower = word
        .normalize("NFKD")
        .replace(/\p{M}+/gu, "")
        .toLowerCase();
      if (!/^\p{L}{3,30}$/u.test(lower) || known.has(lower)) return word;
      const max = lower.length < 5 ? 1 : 2;
      let best: string | undefined;
      let bestD = max + 1;
      for (const w of siteWords) {
        const d = distance(lower, w.value, max);
        if (d < bestD) {
          bestD = d;
          best = w.value;
          if (d === 1) break;
        }
      }
      if (best === undefined) return word;
      changes.count += 1;
      return best;
    });
  return changes.count > 0 ? out.join(" ") : undefined;
}

/** The longest search address the view switch carries back (`RETURN_PATH_MAX`). */
export const SEARCH_RETURN_MAX = 2048;

/** The view switch's address: it keeps the choice, then goes back to the search. */
export const SEARCH_VIEW_PATH = "/site/search-view";

/** How long the remembered search view is kept: 180 days. */
export const SEARCH_VIEW_SECONDS = 180 * 24 * 60 * 60;

/**
 * A small cache of the search page's reads (S-203): counts, facets and the
 * site's words, kept `ttlMs` (two minutes) and at most `max` entries, the
 * oldest dropped first. A read that fails is not kept. Values are public
 * counts and words only, keyed by site and address.
 */
export class SearchCache {
  private readonly entries = new Map<string, { at: number; value: Promise<unknown> }>();
  constructor(
    private readonly clock: () => number = Date.now,
    private readonly ttlMs = 120_000,
    private readonly max = 500,
  ) {}

  get<T>(key: string, load: () => Promise<T>): Promise<T> {
    const now = this.clock();
    const hit = this.entries.get(key);
    if (hit !== undefined && now - hit.at < this.ttlMs) return hit.value as Promise<T>;
    this.entries.delete(key);
    const value = load();
    this.entries.set(key, { at: now, value });
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    while (this.entries.size > this.max) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return value;
  }
}
