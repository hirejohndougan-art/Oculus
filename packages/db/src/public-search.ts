/**
 * The public search index (T-080d2, D-153; facets T-080d3, D-155): the
 * words of what each public site shows, and the values it can be narrowed
 * by, and nothing a staff-only field holds.
 *
 * - **Written** by the server's background pass, from the same snapshot it
 *   counts subjects and stamps OAI-PMH datestamps from
 *   (`publicTermCountsForStaff`'s `searchDocuments`: each shown record's
 *   public Dublin Core, through `publicSearchDocument`).
 *   `writePublicSearchDocuments` replaces the site's whole set: a record no
 *   longer shown loses its row.
 * - **Read** on the staff connection by the public search page: record IDs
 *   only (`searchShownOnSite`), each read again through the public reader
 *   before it is shown, as the browse page does; and the facet counts
 *   (`facetsOfSearch`), which are values that were public at the last pass.
 *   Given `gone` (S-1270: `notPublicNow` of browse-filters.ts), every read
 *   here leaves out the records that stopped being public since.
 *
 * Words are PostgreSQL's `simple` configuration (lower-cased, no stemming
 * and no stop words): the same in every language a site's records are in.
 * Accents are folded on both sides by 0007's `search_fold`, as in staff
 * search (S-1433): "Jose" finds "José", and "José" finds "Jose".
 * The query is `websearch_to_tsquery`, which never fails on what a visitor
 * types (quotes for a phrase, `or`, `-` to leave a word out). An empty query
 * with a facet chosen lists everything with that value.
 */
import { isOrganizationId, isRecordId, isSiteId, type PublicOutput } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { visitorSessionHash } from "./client.js";
import { sql, type Sql } from "./sql.js";

/** The longest search a visitor may send, in characters. */
export const MAX_PUBLIC_SEARCH_QUERY = 200;
/** The furthest into a site's hits a search may page. */
export const MAX_PUBLIC_SEARCH_OFFSET = 1_000;
/** The most public text one record puts in the public search index. */
export const MAX_PUBLIC_SEARCH_TEXT = 100_000;
/** The most published page text (T-117e) one record adds to it, besides. */
export const MAX_PUBLIC_PAGE_TEXT = 100_000;
/** The most values of one facet a record keeps (the rest are left out). */
export const MAX_FACET_VALUES = 50;
/** The longest facet value kept (a longer one is left out, never cut). */
export const MAX_FACET_VALUE = 200;
/** The most records one search finds by a community record's words (T-174). */
export const MAX_DESCRIBED = 1_000;
/** How many hits the facet counts look at, at most. */
export const MAX_FACET_HITS = 5_000;
/** How many values of each facet are counted and shown. */
export const FACET_VALUES_SHOWN = 10;
/** Rows written per statement while a site's set is replaced. */
const WRITE_CHUNK = 200;

/** What one shown record puts in the index: its public words and facet values. */
export interface PublicSearchDocument {
  readonly text: string;
  /** Its public `type` values. */
  readonly types: readonly string[];
  /** Its public `subject` values. */
  readonly subjects: readonly string[];
  /** The decades (1950, 1960 …) of the years and decades in its public `date`, `created` and `temporal` values. */
  readonly decades: readonly number[];
  /** Its public `spatial` and `coverage` values (S-203). */
  readonly places?: readonly string[];
  /** Its public `isPartOf` values (S-203). */
  readonly collections?: readonly string[];
  /** Whether the site serves a picture of it (S-203): set by the background pass. */
  readonly hasImage?: boolean;
  /** Its first public title and identifier, lower-cased and cut, for sorting (S-203). */
  readonly sortTitle?: string;
  readonly sortIdentifier?: string;
  /** The earliest and latest years in its public dates (S-203), for sorting and From/To. */
  readonly yearFrom?: number;
  readonly yearTo?: number;
  /** The words of each part a search can look in (S-203's "Look in"). */
  readonly parts?: Readonly<Partial<Record<SearchPart, string>>>;
  /**
   * S-214: for each sortable public date field the site's output shows, by
   * field key, the EDTF sort key of the record's earliest value (at most
   * `MAX_SORT_FIELDS`).
   */
  readonly sortFields?: Readonly<Record<string, number>>;
  /** Its first public title as written, when the index can hold it (S-2900). */
  readonly heading?: string;
  /** The records its public output links to (S-2900): `linkedRecords`, by the background pass. */
  readonly names?: readonly string[];
}

/** The most records one record's row says it links to (S-2900). */
export const MAX_LINKED_RECORDS = 200;

/**
 * The records under `baseUrl` that a record's public output links to, itself
 * left out: what its page's readers can follow, so never a link kept in a
 * staff-only field.
 */
export function linkedRecords(
  output: { readonly dublinCore: unknown; readonly jsonLd: unknown },
  baseUrl: string,
  own: string,
): readonly string[] {
  const text = JSON.stringify([output.dublinCore, output.jsonLd]);
  const start = JSON.stringify(baseUrl).slice(1, -1);
  const out = new Set<string>();
  for (let at = text.indexOf(start); at !== -1; at = text.indexOf(start, at + 1)) {
    const id = text.slice(at + start.length, at + start.length + 36);
    if (id !== own && isRecordId(id)) out.add(id);
    if (out.size >= MAX_LINKED_RECORDS) break;
  }
  return Object.freeze([...out]);
}

/** The most sortable fields one record keeps a sort key for (S-214; 0309's note). */
export const MAX_SORT_FIELDS = 10;
/** A template field's key (core's FIELD_KEY rule). */
const SORT_FIELD_KEY = /^[a-z][a-z0-9_]{0,63}$/;

/** Whether `value` is a field key a sort may name (S-214). */
export function isSortFieldKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    SORT_FIELD_KEY.test(value) &&
    value !== "constructor" &&
    value !== "prototype"
  );
}

/** A sort by one template field's sort keys (S-214), earliest or latest first. */
export interface FieldSort {
  readonly field: string;
  readonly descending: boolean;
}

/** The parts of the public output a search can look in alone (S-203). */
export const SEARCH_PARTS = ["title", "description", "creator", "subject", "identifier"] as const;
export type SearchPart = (typeof SEARCH_PARTS)[number];

/** Which public Dublin Core terms each part holds. */
const PART_TERMS: Readonly<Record<SearchPart, readonly string[]>> = Object.freeze({
  title: ["title", "alternative"],
  description: ["description", "abstract"],
  creator: ["creator", "contributor"],
  subject: ["subject"],
  identifier: ["identifier"],
});

/** The most text one part of a record keeps, in characters. */
const MAX_PART_TEXT = 20_000;
/** The longest sort key kept, in characters (cut, not refused). */
export const MAX_SORT_KEY = 200;

/** How a search's hits are ordered (S-203). */
export const SEARCH_SORTS = ["relevance", "date", "date_desc", "title", "identifier"] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

/** A search's narrowing: at most one value of each facet. */
export interface PublicSearchFilters {
  readonly type?: string;
  readonly subject?: string;
  readonly decade?: number;
  /** S-203: a place, a collection, only records with a picture, and a span of years. */
  readonly place?: string;
  readonly collection?: string;
  readonly image?: true;
  readonly from?: number;
  readonly to?: number;
  /** T-192c: range filters on sortable fields' sort keys, by field key (at most `MAX_RANGE_FIELDS`). */
  readonly ranges?: Readonly<Record<string, FieldRange>>;
}

/** The most fields one search may limit by range. */
export const MAX_RANGE_FIELDS = 3;
/** The units a range's bounds are in (T-192c): a number or measurement to a thousandth, seconds, an EDTF date key. */
export const RANGE_UNITS = ["number", "duration", "date"] as const;
export type RangeUnit = (typeof RANGE_UNITS)[number];
/** The largest sort key a range bound may be (D-377: keys are safe integers, numbers at most 10^15). */
export const MAX_RANGE_BOUND = 1_000_000_000_000_000;

/** A range on one field's sort key, in key units; at least one bound, min at most max. */
export interface FieldRange {
  readonly unit: RangeUnit;
  readonly min?: number;
  readonly max?: number;
}

function isRangeBound(value: unknown): value is number {
  return Number.isSafeInteger(value) && Math.abs(value as number) <= MAX_RANGE_BOUND;
}

/** Whether `ranges` is a well-formed set of field ranges (T-192c). */
export function isFieldRanges(ranges: unknown): ranges is Readonly<Record<string, FieldRange>> {
  if (typeof ranges !== "object" || ranges === null || Array.isArray(ranges)) return false;
  const entries = Object.entries(ranges);
  if (entries.length === 0 || entries.length > MAX_RANGE_FIELDS) return false;
  for (const [key, range] of entries) {
    if (!isSortFieldKey(key) || typeof range !== "object" || range === null) return false;
    const r = range as Record<string, unknown>;
    if (Object.keys(r).some((k) => k !== "unit" && k !== "min" && k !== "max")) return false;
    if (!(RANGE_UNITS as readonly unknown[]).includes(r.unit)) return false;
    if (r.min === undefined && r.max === undefined) return false;
    if (r.min !== undefined && !isRangeBound(r.min)) return false;
    if (r.max !== undefined && !isRangeBound(r.max)) return false;
    if (typeof r.min === "number" && typeof r.max === "number" && r.max < r.min) return false;
  }
  return true;
}

/** One facet value and how many hits have it. */
export interface FacetCount {
  readonly value: string;
  readonly count: number;
}

/** The counts of each facet's commonest values among a search's hits. */
export interface SearchFacets {
  readonly types: readonly FacetCount[];
  readonly subjects: readonly FacetCount[];
  readonly decades: readonly FacetCount[];
  /** S-203: places and collections, and how many hits have a picture. */
  readonly places?: readonly FacetCount[];
  readonly collections?: readonly FacetCount[];
  readonly images?: number;
}

/** The site's records in the index that aren't public now (S-1270): `notPublicNow` of browse-filters.ts. */
export interface NotPublicNow {
  readonly ids: readonly string[];
  /** Sort titles of those with records under them: collections no longer to be named. */
  readonly collections: readonly string[];
  /** Another whenever these, or the index itself, changed: part of a kept answer's key. */
  readonly stamp: string;
}

/**
 * The type every record of kind "object" goes out with (core's `TYPE_FOR`),
 * whatever it was catalogued as.
 */
const GENERAL_TYPE = "http://purl.org/dc/dcmitype/PhysicalObject";

/**
 * The types a visitor is shown for a record (S-3600), of its public `type`
 * values in their order: the catalogued ones, and "Physical object" only when
 * there is no other. Its label is the first. For what people read only: the
 * machine-readable forms and the search index keep every type, so a link that
 * narrows by the general one still finds its records.
 */
export function typesShown(types: readonly string[]): readonly string[] {
  const catalogued = types.filter((t) => t !== GENERAL_TYPE && t.trim() !== "");
  return catalogued.length > 0 ? catalogued : types;
}

/** `typesShown` of a column of the search index, for lists and counts of types. */
export function typesShownOf(types: Sql): Sql {
  return sql`CASE WHEN pg_catalog.cardinality(${types}) > 1
    THEN pg_catalog.array_remove(${types}, ${GENERAL_TYPE}::text) ELSE ${types} END`;
}

function bad(): never {
  throw new TypeError("invalid public search arguments");
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Whether `value` can be a facet value: kept, not too long, no control character. */
export function isFacetValue(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value.length <= MAX_FACET_VALUE &&
    !CONTROL.test(value)
  );
}

/** One "+ Add a condition" row (S-203): plain words joined to the search by AND, OR or NOT. */
export interface SearchCondition {
  readonly op: "and" | "or" | "not";
  readonly words: string;
}

/** The most condition rows a search may have. */
export const MAX_SEARCH_CONDITIONS = 4;

/**
 * A search's words (S-203): what was typed (web search syntax, or one exact
 * phrase), then each condition in order, grouped left to right: with words
 * A and conditions OR B, AND C, the search is ((A or B) and C).
 */
export interface SearchWords {
  readonly words: string;
  readonly exact?: boolean;
  readonly conditions?: readonly SearchCondition[];
}

/** A search as text (web search syntax, as before S-203) or as `SearchWords`. */
export type SearchQuery = string | SearchWords;

function wordsOf(query: SearchQuery): SearchWords {
  return typeof query === "string" ? { words: query } : query;
}

/** Whether the query holds any words at all (else only the facets narrow it). */
export function hasWords(query: SearchQuery): boolean {
  const q = wordsOf(query);
  return q.words.trim() !== "" || (q.conditions ?? []).some((c) => c.words.trim() !== "");
}

function checkQuery(query: unknown): void {
  if (typeof query === "string") {
    if (query.length > MAX_PUBLIC_SEARCH_QUERY) bad();
    return;
  }
  if (typeof query !== "object" || query === null) bad();
  const q = query as Record<string, unknown>;
  if (typeof q.words !== "string" || q.words.length > MAX_PUBLIC_SEARCH_QUERY) bad();
  if (q.exact !== undefined && typeof q.exact !== "boolean") bad();
  if (q.conditions !== undefined) {
    if (!Array.isArray(q.conditions) || q.conditions.length > MAX_SEARCH_CONDITIONS) bad();
    for (const c of q.conditions as unknown[]) {
      const cond = c as Record<string, unknown> | null;
      if (typeof cond !== "object" || cond === null) bad();
      if (cond.op !== "and" && cond.op !== "or" && cond.op !== "not") bad();
      if (typeof cond.words !== "string" || cond.words.length > MAX_PUBLIC_SEARCH_QUERY) bad();
    }
  }
}

/** What a search's words ask of the index, checked; none when there are no words (T-218). */
export function searchTerms(query: SearchQuery): Sql | undefined {
  checkQuery(query);
  return tsQueryOf(query);
}

/**
 * The query as one tsquery expression, or undefined when it holds no words.
 * Folded as the index is (S-1433): staff search's own rule, so accents don't
 * matter on either side. `asTyped` is for words stored unfolded.
 */
function tsQueryOf(query: SearchQuery, asTyped = false): Sql | undefined {
  const q = wordsOf(query);
  const words = (text: string) =>
    asTyped ? sql`${text}::text` : sql`public.search_fold(${text}::text)`;
  const web = (text: string) =>
    sql`pg_catalog.websearch_to_tsquery('pg_catalog.simple'::regconfig, ${words(text)})`;
  let expr: Sql | undefined =
    q.words.trim() === ""
      ? undefined
      : q.exact === true
        ? sql`pg_catalog.phraseto_tsquery('pg_catalog.simple'::regconfig, ${words(q.words)})`
        : web(q.words);
  for (const c of q.conditions ?? []) {
    if (c.words.trim() === "") continue;
    const e = web(c.words);
    if (expr === undefined) expr = c.op === "not" ? sql`(!! ${e})` : e;
    else if (c.op === "and") expr = sql`(${expr} && ${e})`;
    else if (c.op === "or") expr = sql`(${expr} || ${e})`;
    else expr = sql`(${expr} && !! ${e})`;
  }
  return expr;
}

/** Whether `value` is a year a search can be narrowed to (0 to 9999). */
export function isSearchYear(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 9999;
}

/** Whether `value` is a decade a search can be narrowed to (0 to 9990). */
export function isDecade(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= 9990 &&
    (value as number) % 10 === 0
  );
}

function facetValues(values: readonly string[] | undefined): string[] {
  const kept = new Set<string>();
  for (const value of values ?? []) {
    if (kept.size >= MAX_FACET_VALUES) break;
    if (isFacetValue(value)) kept.add(value);
  }
  return [...kept];
}

/** A year in a public date, or the years a date with unknown digits could mean. */
interface YearSpan {
  readonly from: number;
  readonly to: number;
}

/**
 * Every year standing alone in a value ("1952", "c. 1950-1959"), and EDTF's
 * decades and centuries ("195X", "19XX", S-1560: how "1950s" is written). A
 * year before year 0 ("-0500") has no place in a search by year.
 */
const YEARS = /(?<![0-9X])(?<!(?:^|[/,[{.])-)(?:([0-9]{4})|([0-9]{3})X|([0-9]{2})XX)(?![0-9X])/g;

/** The years in `values`, at most `MAX_FACET_VALUES` × 4 and one value's more. */
function yearsOf(values: readonly string[]): YearSpan[] {
  const years: YearSpan[] = [];
  for (const value of values) {
    if (years.length >= MAX_FACET_VALUES * 4) break;
    for (const [, year, decade, century] of value.matchAll(YEARS)) {
      const wide = year !== undefined ? 1 : decade !== undefined ? 10 : 100;
      const from = Number(year ?? decade ?? century) * wide;
      years.push({ from, to: from + wide - 1 });
    }
  }
  return years;
}

function sortKey(value: string | undefined): string | undefined {
  const key = value?.trim().replace(/\s+/g, " ").toLowerCase().slice(0, MAX_SORT_KEY);
  return key === undefined || key === "" ? undefined : key;
}

/**
 * What a record's public Dublin Core puts in the index: every value as
 * words (at most `MAX_PUBLIC_SEARCH_TEXT` characters), its type, subject,
 * date-decade, place and collection facets, its sort keys and the words of
 * each part a search can look in (S-203). Only the public output goes in:
 * the caller passes nothing else. `hasImage` is the background pass's
 * finding that the site serves a picture of the record.
 */
export function publicSearchDocument(
  dublinCore: Readonly<Record<string, readonly string[]>>,
  options: {
    readonly hasImage?: boolean;
    /** S-214: sort keys of the sortable fields the public output shows (the caller's). */
    readonly sortFields?: Readonly<Record<string, number>>;
    /**
     * T-117e (D-402): the text of its pages staff marked public, of files
     * the site serves (the caller's, through `public_page_texts`).
     */
    readonly pageText?: string;
    /**
     * S-433: the titles of the units above it that the site shows (its
     * fonds, series, file; nearest first), so `/search?collection=` finds
     * everything within one collection. Added to its collections after its
     * own `isPartOf`.
     */
    readonly ancestors?: readonly string[];
    /** A place record: what it is part of is a larger place, never a collection (T-210a). */
    readonly place?: boolean;
    /**
     * S-468: the output's values in other languages, so a search finds the
     * record in any of them. Words only: never a facet or a sort key.
     */
    readonly translations?: PublicOutput["translations"] | undefined;
    /** The records its public output links to (S-2900). */
    readonly names?: readonly string[];
  } = {},
): PublicSearchDocument {
  const of = (term: string): readonly string[] => {
    const values: unknown = Object.hasOwn(dublinCore, term) ? dublinCore[term] : undefined;
    return Array.isArray(values) ? values.filter((v): v is string => typeof v === "string") : [];
  };
  const years = yearsOf([...of("date"), ...of("created"), ...of("temporal")]);
  const decades = new Set<number>();
  for (const { from, to } of years) {
    if (decades.size >= MAX_FACET_VALUES) break;
    // A century says no decade.
    if (to - from < 10) decades.add(Math.floor(from / 10) * 10);
  }
  const others = (options.translations ?? []).filter((t) => "term" in t);
  const inAnyLanguage = (term: string): readonly string[] => [
    ...of(term),
    ...others.filter((t) => t.term === term).map((t) => t.text),
  ];
  const parts = Object.fromEntries(
    SEARCH_PARTS.map((part) => [
      part,
      PART_TERMS[part].flatMap(inAnyLanguage).join("\n").slice(0, MAX_PART_TEXT),
    ]),
  ) as Record<SearchPart, string>;
  const sortTitle = sortKey(of("title")[0]);
  const heading = facetValues(of("title").slice(0, 1))[0];
  // The record's own number, not the page address Dublin Core also carries (S-183).
  const sortIdentifier = sortKey(of("identifier").find((v) => !/^https?:\/\//i.test(v)));
  return Object.freeze({
    text:
      [...Object.values(dublinCore).flat(), ...others.map((t) => t.text)]
        .join("\n")
        .slice(0, MAX_PUBLIC_SEARCH_TEXT) +
      (options.pageText === undefined || options.pageText === ""
        ? ""
        : `\n${options.pageText.slice(0, MAX_PUBLIC_PAGE_TEXT)}`),
    types: Object.freeze(facetValues(of("type"))),
    subjects: Object.freeze(facetValues(of("subject"))),
    decades: Object.freeze([...decades].slice(0, MAX_FACET_VALUES).sort((a, b) => a - b)),
    places: Object.freeze(facetValues([...of("spatial"), ...of("coverage")])),
    collections: Object.freeze(
      facetValues([
        ...(options.place === true ? [] : of("isPartOf")),
        ...(options.ancestors ?? []),
      ]),
    ),
    hasImage: options.hasImage === true,
    ...(heading === undefined ? {} : { heading }),
    ...(options.names === undefined || options.names.length === 0 ? {} : { names: options.names }),
    ...(sortTitle === undefined ? {} : { sortTitle }),
    ...(sortIdentifier === undefined ? {} : { sortIdentifier }),
    ...(years.length === 0
      ? {}
      : {
          yearFrom: Math.min(...years.map((y) => y.from)),
          yearTo: Math.max(...years.map((y) => y.to)),
        }),
    parts: Object.freeze(parts),
    ...(options.sortFields === undefined || Object.keys(options.sortFields).length === 0
      ? {}
      : { sortFields: Object.freeze({ ...options.sortFields }) }),
  });
}

/**
 * Replaces the site's search documents with `documents` (record ID to what
 * it puts in the index): a changed one is written again, one no longer
 * there is deleted. One transaction, one writer per site at a time. Returns
 * how many rows moved.
 */
export async function writePublicSearchDocuments(
  db: Database,
  organizationId: string,
  siteId: string,
  documents: ReadonlyMap<string, PublicSearchDocument>,
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const allIds: string[] = [];
  const allRows: PublicSearchDocument[] = [];
  for (const [id, doc] of documents) {
    if (!isRecordId(id) || typeof doc.text !== "string") bad();
    if (doc.types.length > MAX_FACET_VALUES || !doc.types.every(isFacetValue)) bad();
    if (doc.subjects.length > MAX_FACET_VALUES || !doc.subjects.every(isFacetValue)) bad();
    if (doc.decades.length > MAX_FACET_VALUES || !doc.decades.every(isDecade)) bad();
    const places = doc.places ?? [];
    const collections = doc.collections ?? [];
    if (places.length > MAX_FACET_VALUES || !places.every(isFacetValue)) bad();
    if (collections.length > MAX_FACET_VALUES || !collections.every(isFacetValue)) bad();
    if (doc.hasImage !== undefined && typeof doc.hasImage !== "boolean") bad();
    if (doc.heading !== undefined && !isFacetValue(doc.heading)) bad();
    const names = doc.names ?? [];
    if (names.length > MAX_LINKED_RECORDS || !names.every((n) => isRecordId(n))) bad();
    for (const key of [doc.sortTitle, doc.sortIdentifier]) {
      if (key !== undefined && (typeof key !== "string" || key.length > MAX_SORT_KEY)) bad();
    }
    if ((doc.yearFrom === undefined) !== (doc.yearTo === undefined)) bad();
    if (doc.yearFrom !== undefined) {
      if (!isSearchYear(doc.yearFrom) || !isSearchYear(doc.yearTo)) bad();
      if ((doc.yearTo ?? -1) < doc.yearFrom) bad();
    }
    for (const part of SEARCH_PARTS) {
      const text = doc.parts?.[part] ?? "";
      if (typeof text !== "string" || text.length > MAX_PART_TEXT) bad();
    }
    if (doc.sortFields !== undefined) {
      const entries = Object.entries(doc.sortFields);
      if (entries.length > MAX_SORT_FIELDS) bad();
      for (const [key, value] of entries) {
        if (!isSortFieldKey(key) || !Number.isSafeInteger(value)) bad();
      }
    }
    allIds.push(id);
    allRows.push(doc);
  }
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('lock_timeout', '30000', true),
                 pg_catalog.set_config('statement_timeout', '120000', true)`,
    );
    await tx.execute(
      sql`SELECT pg_catalog.pg_advisory_xact_lock(hashtextextended(${`search:${siteId}`}, 0))`,
    );
    // A record a protocol hid since the pass's snapshot stays out (T-172b,
    // D-506): not written, and taken out below if it is still there.
    const hidden = await protocolHiddenAmong(tx, organizationId, allIds);
    const ids = allIds.filter((id) => !hidden.has(id));
    const rows = allRows.filter((_, i) => !hidden.has(allIds[i] ?? ""));
    let moved = 0;
    for (let i = 0; i < ids.length; i += WRITE_CHUNK) {
      moved += await upsert(
        tx,
        organizationId,
        siteId,
        ids.slice(i, i + WRITE_CHUNK),
        rows.slice(i, i + WRITE_CHUNK),
      );
    }
    moved += await tx.execute(sql`
      DELETE FROM public.public_search_documents d
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT (d.record_id = ANY (${ids}::uuid[]))`);
    return moved;
  });
}

async function upsert(
  tx: Queryable,
  organizationId: string,
  siteId: string,
  ids: readonly string[],
  docs: readonly PublicSearchDocument[],
): Promise<number> {
  // Arrays of arrays can't go through unnest as ragged rows: each record's
  // facet values go as one JSON array, unpacked in the statement.
  const texts = docs.map((d) => d.text);
  const json = (pick: (d: PublicSearchDocument) => readonly unknown[]) =>
    docs.map((d) => JSON.stringify(pick(d)));
  const part = (name: SearchPart) => docs.map((d) => d.parts?.[name] ?? "");
  return tx.execute(sql`
    INSERT INTO public.public_search_documents AS d
      (organization_id, site_id, record_id, document, types, subjects, decades,
       places, collections, has_image, sort_title, sort_identifier, year_from, year_to,
       title_words, description_words, creator_words, subject_words, identifier_words,
       sort_fields, heading, names)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, i.record_id,
           pg_catalog.to_tsvector('pg_catalog.simple'::regconfig, public.search_fold(i.words)),
           ARRAY(SELECT jsonb_array_elements_text(i.types)),
           ARRAY(SELECT jsonb_array_elements_text(i.subjects)),
           ARRAY(SELECT jsonb_array_elements_text(i.decades)::integer),
           ARRAY(SELECT jsonb_array_elements_text(i.places)),
           ARRAY(SELECT jsonb_array_elements_text(i.collections)),
           i.has_image, i.sort_title, i.sort_identifier, i.year_from, i.year_to,
           pg_catalog.to_tsvector('pg_catalog.simple'::regconfig, public.search_fold(i.title_words)),
           pg_catalog.to_tsvector('pg_catalog.simple'::regconfig, public.search_fold(i.description_words)),
           pg_catalog.to_tsvector('pg_catalog.simple'::regconfig, public.search_fold(i.creator_words)),
           pg_catalog.to_tsvector('pg_catalog.simple'::regconfig, public.search_fold(i.subject_words)),
           pg_catalog.to_tsvector('pg_catalog.simple'::regconfig, public.search_fold(i.identifier_words)),
           i.sort_fields, i.heading, ARRAY(SELECT jsonb_array_elements_text(i.names)::uuid)
    FROM unnest(${ids}::uuid[], ${texts}::text[], ${json((d) => d.types)}::jsonb[],
                ${json((d) => d.subjects)}::jsonb[], ${json((d) => d.decades)}::jsonb[],
                ${json((d) => d.places ?? [])}::jsonb[],
                ${json((d) => d.collections ?? [])}::jsonb[],
                ${docs.map((d) => d.hasImage === true)}::boolean[],
                ${docs.map((d) => d.sortTitle ?? null)}::text[],
                ${docs.map((d) => d.sortIdentifier ?? null)}::text[],
                ${docs.map((d) => d.yearFrom ?? null)}::integer[],
                ${docs.map((d) => d.yearTo ?? null)}::integer[],
                ${part("title")}::text[], ${part("description")}::text[],
                ${part("creator")}::text[], ${part("subject")}::text[],
                ${part("identifier")}::text[],
                ${docs.map((d) => JSON.stringify(d.sortFields ?? {}))}::jsonb[],
                ${docs.map((d) => d.heading ?? null)}::text[],
                ${json((d) => d.names ?? [])}::jsonb[])
      AS i(record_id, words, types, subjects, decades, places, collections, has_image,
           sort_title, sort_identifier, year_from, year_to, title_words, description_words,
           creator_words, subject_words, identifier_words, sort_fields, heading, names)
    ON CONFLICT (organization_id, site_id, record_id) DO UPDATE
      SET document = EXCLUDED.document, types = EXCLUDED.types,
          subjects = EXCLUDED.subjects, decades = EXCLUDED.decades,
          places = EXCLUDED.places, collections = EXCLUDED.collections,
          has_image = EXCLUDED.has_image, sort_title = EXCLUDED.sort_title,
          sort_identifier = EXCLUDED.sort_identifier, year_from = EXCLUDED.year_from,
          year_to = EXCLUDED.year_to, title_words = EXCLUDED.title_words,
          description_words = EXCLUDED.description_words,
          creator_words = EXCLUDED.creator_words, subject_words = EXCLUDED.subject_words,
          identifier_words = EXCLUDED.identifier_words, sort_fields = EXCLUDED.sort_fields,
          heading = EXCLUDED.heading, names = EXCLUDED.names
      WHERE (d.document, d.types, d.subjects, d.decades, d.places, d.collections, d.has_image,
             d.sort_title, d.sort_identifier, d.year_from, d.year_to, d.title_words,
             d.description_words, d.creator_words, d.subject_words, d.identifier_words,
             d.sort_fields, d.heading, d.names)
        IS DISTINCT FROM (EXCLUDED.document, EXCLUDED.types, EXCLUDED.subjects,
             EXCLUDED.decades, EXCLUDED.places, EXCLUDED.collections, EXCLUDED.has_image,
             EXCLUDED.sort_title, EXCLUDED.sort_identifier, EXCLUDED.year_from,
             EXCLUDED.year_to, EXCLUDED.title_words, EXCLUDED.description_words,
             EXCLUDED.creator_words, EXCLUDED.subject_words, EXCLUDED.identifier_words,
             EXCLUDED.sort_fields, EXCLUDED.heading, EXCLUDED.names)`);
}

function checkSearch(
  organizationId: string,
  siteId: string,
  query: SearchQuery,
  filters: PublicSearchFilters,
  timeLimitMs: number | undefined,
): number {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  checkQuery(query);
  if (!isSearchFilters(filters)) bad();
  // Nothing typed and nothing chosen is no search.
  if (!hasWords(query) && !hasFilters(filters)) bad();
  const limitMs = timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  return limitMs;
}

/** Whether `filters` is a well-formed narrowing (each value one the index could hold). */
export function isSearchFilters(filters: unknown): filters is PublicSearchFilters {
  if (typeof filters !== "object" || filters === null) return false;
  const f = filters as Record<string, unknown>;
  for (const key of Object.keys(f)) {
    if (!FILTER_KEYS.has(key)) return false;
  }
  for (const key of ["type", "subject", "place", "collection"]) {
    if (f[key] !== undefined && !isFacetValue(f[key])) return false;
  }
  if (f.decade !== undefined && !isDecade(f.decade)) return false;
  if (f.image !== undefined && f.image !== true) return false;
  if (f.from !== undefined && !isSearchYear(f.from)) return false;
  if (f.to !== undefined && !isSearchYear(f.to)) return false;
  if (typeof f.from === "number" && typeof f.to === "number" && f.to < f.from) return false;
  if (f.ranges !== undefined && !isFieldRanges(f.ranges)) return false;
  return true;
}

const FILTER_KEYS: ReadonlySet<string> = new Set([
  "type",
  "subject",
  "decade",
  "place",
  "collection",
  "image",
  "from",
  "to",
  "ranges",
]);

/** Whether anything narrows the search. */
export function hasFilters(filters: PublicSearchFilters): boolean {
  return Object.values(filters).some((v) => v !== undefined);
}

const PART_COLUMNS: Readonly<Record<SearchPart, Sql>> = Object.freeze({
  title: sql`d.title_words`,
  description: sql`d.description_words`,
  creator: sql`d.creator_words`,
  subject: sql`d.subject_words`,
  identifier: sql`d.identifier_words`,
});

/** The index's rows `d` but the records that aren't public now (S-1270). */
function stillShown(gone: NotPublicNow | undefined): Sql {
  if (gone === undefined || gone.ids.length === 0) return sql``;
  return sql`AND NOT EXISTS (SELECT 1 FROM unnest(${[...gone.ids]}::uuid[]) AS g(id) WHERE g.id = d.record_id)`;
}

/** Whether `value` names a collection that isn't public now (S-1270). */
function isGoneCollection(value: string, gone: NotPublicNow | undefined): boolean {
  if (gone === undefined || gone.collections.length === 0) return false;
  return gone.collections.includes(sortKey(value) ?? "");
}

/**
 * The hits' condition: the site, the words (when any were typed; in one
 * part only when `part` is given, S-203) and each facet chosen. `described`
 * are the records found by a community record's words instead (T-174).
 */
function hitsWhere(
  organizationId: string,
  siteId: string,
  query: SearchQuery,
  filters: PublicSearchFilters,
  part?: SearchPart,
  described: readonly string[] = [],
  gone?: NotPublicNow,
): Sql {
  const { type, subject, decade, place, collection, image, from, to, ranges } = filters;
  const words = tsQueryOf(query);
  // T-192c: each range on a field's sort key (a record without the key is out).
  let rangeSql = sql``;
  for (const [field, range] of Object.entries(ranges ?? {})) {
    const key = sql`((d.sort_fields ->> ${field}::text)::bigint)`;
    rangeSql = sql`${rangeSql}
    ${range.min === undefined ? sql`` : sql`AND ${key} >= ${String(range.min)}::bigint`}
    ${range.max === undefined ? sql`` : sql`AND ${key} <= ${String(range.max)}::bigint`}`;
  }
  return sql`d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
    ${words === undefined ? sql`` : sql`AND (d.document @@ ${words}${part !== undefined || described.length === 0 ? sql`` : sql` OR d.record_id = ANY (${[...described]}::uuid[])`})`}
    ${words === undefined || part === undefined ? sql`` : sql`AND ${PART_COLUMNS[part]} @@ ${words}`}
    ${type === undefined ? sql`` : sql`AND d.types @> ARRAY[${type}::text]`}
    ${subject === undefined ? sql`` : sql`AND d.subjects @> ARRAY[${subject}::text]`}
    ${decade === undefined ? sql`` : sql`AND d.decades @> ARRAY[${decade}::integer]`}
    ${place === undefined ? sql`` : sql`AND d.places @> ARRAY[${place}::text]`}
    ${collection === undefined ? sql`` : sql`AND d.collections @> ARRAY[${collection}::text]`}
    ${collection !== undefined && isGoneCollection(collection, gone) ? sql`AND false` : sql``}
    ${image === true ? sql`AND d.has_image` : sql``}
    ${from === undefined ? sql`` : sql`AND d.year_to >= ${from}::integer`}
    ${to === undefined ? sql`` : sql`AND d.year_from <= ${to}::integer`}
    ${rangeSql}
    ${stillShown(gone)}`;
}

function checkDescribed(described: unknown): readonly string[] {
  if (described === undefined) return [];
  if (!Array.isArray(described) || described.length > MAX_DESCRIBED || !described.every(isRecordId))
    bad();
  return described;
}

/**
 * The records with a community record the public may read now that has the
 * words (T-174, D-661), by ID: asked of the table itself at every search,
 * by the same rule the item page shows it (0810's `community_record_shown`),
 * and never copied to the search documents, so one withdrawn or hidden is
 * out of the search at once. A caller that keeps an answer keeps it by this
 * list too, or the kept answer would tell of one hidden since. Given back
 * as `described`: the hits are still only records the site itself showed at
 * the last pass. A search leaving words out ("not") finds nothing here: a
 * description without the word would bring back a record that has it.
 *
 * `visitorSession` is the asking visitor's own token (their cookie's), for
 * this read alone (S-658): the database checks it and finds by what their
 * groups may read too. Without one, as for anyone. The IDs are then that
 * visitor's: never keep them for anyone else.
 */
export async function recordsDescribedWith(
  db: Database,
  organizationId: string,
  siteId: string,
  query: SearchQuery,
  options: { readonly timeLimitMs?: number; readonly visitorSession?: string } = {},
): Promise<readonly string[]> {
  if (!hasWords(query)) return [];
  const limitMs = checkSearch(organizationId, siteId, query, {}, options.timeLimitMs);
  // A community record's words are stored as they were written (0810).
  const words = tsQueryOf(query, true);
  if (words === undefined) return [];
  const session = visitorSessionHash(options.visitorSession);
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    if (session !== undefined) {
      await tx.execute(
        sql`SELECT pg_catalog.set_config('oculus.visitor_session', ${session}, true)`,
      );
    }
    const rows = await tx.rows<{ id: string }>(sql`
      SELECT DISTINCT c.record_id::text AS id FROM public.community_records c
      WHERE c.organization_id = ${organizationId}::uuid AND c.state = 'published'
        AND c.words @@ ${words} AND pg_catalog.strpos((${words})::text, '!') = 0
        AND public.community_record_shown(c)
      ORDER BY id
      LIMIT ${MAX_DESCRIBED}`);
    return rows.map((r) => r.id);
  });
}

function checkPart(part: unknown): asserts part is SearchPart | undefined {
  if (part !== undefined && !(SEARCH_PARTS as readonly unknown[]).includes(part)) bad();
}

/**
 * Up to `limit` (1 to 100) IDs of records the site showed at the last pass
 * whose public words match `query` and that have every facet value in
 * `filters`, best match first (ties by ID; by ID alone when nothing was
 * typed), skipping `offset` (0 to `MAX_PUBLIC_SEARCH_OFFSET`). A query with
 * no words in it matches nothing. Throws `TypeError` on malformed arguments
 * (the page checks its own first); the read is bounded by `timeLimitMs`
 * (default 10 000).
 */
export async function searchShownOnSite(
  db: Database,
  organizationId: string,
  siteId: string,
  query: SearchQuery,
  options: {
    readonly limit: number;
    readonly offset: number;
    readonly filters?: PublicSearchFilters;
    /** Look in one part only (S-203). */
    readonly part?: SearchPart;
    /** Records found by a community record's words (`recordsDescribedWith`, T-174). */
    readonly described?: readonly string[];
    readonly gone?: NotPublicNow;
    /** The order (S-203); relevance by default. */
    readonly sort?: SearchSort;
    /** S-214: by a sortable field's keys instead (records without one last). */
    readonly fieldSort?: FieldSort;
    readonly timeLimitMs?: number;
  },
): Promise<string[]> {
  const filters = options.filters ?? {};
  const limitMs = checkSearch(organizationId, siteId, query, filters, options.timeLimitMs);
  checkPart(options.part);
  const sort = options.sort ?? "relevance";
  if (!(SEARCH_SORTS as readonly unknown[]).includes(sort)) bad();
  const { limit, offset } = options;
  const words = tsQueryOf(query);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_PUBLIC_SEARCH_OFFSET) bad();
  const fieldSort = options.fieldSort;
  if (
    fieldSort !== undefined &&
    (!isSortFieldKey(fieldSort.field) || typeof fieldSort.descending !== "boolean")
  ) {
    bad();
  }
  const fieldKey = sql`((d.sort_fields ->> ${fieldSort?.field ?? ""}::text)::bigint)`;
  const order =
    fieldSort !== undefined
      ? fieldSort.descending
        ? sql`${fieldKey} DESC NULLS LAST, d.record_id`
        : sql`${fieldKey} ASC NULLS LAST, d.record_id`
      : sort === "date"
        ? sql`d.year_from ASC NULLS LAST, d.year_to ASC NULLS LAST, d.record_id`
        : sort === "date_desc"
          ? sql`d.year_to DESC NULLS LAST, d.year_from DESC NULLS LAST, d.record_id`
          : sort === "title"
            ? sql`d.sort_title ASC NULLS LAST, d.record_id`
            : sort === "identifier"
              ? sql`d.sort_identifier ASC NULLS LAST, d.record_id`
              : words === undefined
                ? sql`d.record_id`
                : sql`pg_catalog.ts_rank(d.document, ${words}) DESC, d.record_id`;
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ id: string }>(sql`
      SELECT d.record_id::text AS id
      FROM public.public_search_documents d
      WHERE ${hitsWhere(organizationId, siteId, query, filters, options.part, checkDescribed(options.described), options.gone)}
      ORDER BY ${order}
      LIMIT ${limit} OFFSET ${offset}`);
    return rows.map((row) => row.id);
  });
}

/**
 * The `FACET_VALUES_SHOWN` commonest values of each facet among the
 * search's hits (at most `MAX_FACET_HITS` of them), most first (ties by
 * value). Counts of values public at the last pass (D-106's rule for public
 * counts): never a staff-only value, and no ID. Same checks and bound as
 * `searchShownOnSite`.
 */
export async function facetsOfSearch(
  db: Database,
  organizationId: string,
  siteId: string,
  query: SearchQuery,
  options: {
    readonly filters?: PublicSearchFilters;
    readonly part?: SearchPart;
    /** As `searchShownOnSite`'s (T-174). */
    readonly described?: readonly string[];
    readonly gone?: NotPublicNow;
    readonly timeLimitMs?: number;
  } = {},
): Promise<SearchFacets> {
  const filters = options.filters ?? {};
  const limitMs = checkSearch(organizationId, siteId, query, filters, options.timeLimitMs);
  checkPart(options.part);
  return facetCounts(
    db,
    hitsWhere(
      organizationId,
      siteId,
      query,
      filters,
      options.part,
      checkDescribed(options.described),
      options.gone,
    ),
    limitMs,
    options.gone,
  );
}

/**
 * How many records the site showed at the last pass match the search (S-203:
 * the Research view's totals and each chip's "without" count), counted to
 * `MAX_FACET_HITS` + 1 at most: a caller shows more than `MAX_FACET_HITS` as
 * "5,000 or more". A count of public rows only, as the facets (D-155). Same
 * checks and bound as `searchShownOnSite`.
 */
export async function countSearch(
  db: Database,
  organizationId: string,
  siteId: string,
  query: SearchQuery,
  options: {
    readonly filters?: PublicSearchFilters;
    readonly part?: SearchPart;
    /** As `searchShownOnSite`'s (T-174). */
    readonly described?: readonly string[];
    readonly gone?: NotPublicNow;
    readonly timeLimitMs?: number;
  } = {},
): Promise<number> {
  const filters = options.filters ?? {};
  const limitMs = checkSearch(organizationId, siteId, query, filters, options.timeLimitMs);
  checkPart(options.part);
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ n: string }>(sql`
      SELECT count(*)::text AS n FROM (
        SELECT 1 FROM public.public_search_documents d
        WHERE ${hitsWhere(organizationId, siteId, query, filters, options.part, checkDescribed(options.described), options.gone)}
        LIMIT ${MAX_FACET_HITS + 1}) t`);
    return Number(rows[0]?.n ?? "0");
  });
}

/** The most words `wordsOfSite` gives. */
export const MAX_SITE_WORDS = 5_000;

/**
 * The words in what the site showed at the last pass (S-203's spelling
 * suggestion on the no-results page), the ones in most records first (at most
 * `MAX_SITE_WORDS`, letters only, 3 to 30 of them), from at most
 * `MAX_FACET_HITS` of its rows (S-188). Public words only: the
 * index holds nothing else (D-153).
 */
export async function wordsOfSite(
  db: Database,
  organizationId: string,
  siteId: string,
  options: { readonly gone?: NotPublicNow; readonly timeLimitMs?: number } = {},
): Promise<readonly FacetCount[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const limitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    // ts_stat takes the statement as text: the two IDs (checked above) go in
    // as quoted literals by format(%L), never as typed text.
    const rows = await tx.rows<{ value: string; count: string }>(sql`
      SELECT s.word AS value, s.ndoc::text AS count
      FROM pg_catalog.ts_stat(pg_catalog.format(
        'SELECT document FROM public.public_search_documents WHERE organization_id = %L::uuid AND site_id = %L::uuid AND record_id <> ALL (%L::uuid[]) LIMIT %s',
        ${organizationId}::text, ${siteId}::text, ${[...(options.gone?.ids ?? [])]}::uuid[]::text, ${MAX_FACET_HITS}::integer)) AS s
      WHERE s.word ~ '^[[:alpha:]]{3,30}$'
      ORDER BY s.ndoc DESC, s.word
      LIMIT ${MAX_SITE_WORDS}`);
    return Object.freeze(
      rows.map((r) => Object.freeze({ value: r.value, count: Number(r.count) })),
    );
  });
}

/**
 * The `FACET_VALUES_SHOWN` commonest values of each facet among everything
 * the site showed at the last pass (at most `MAX_FACET_HITS` records), for
 * a page's browse block (T-085b): `facetsOfSearch` with nothing typed and
 * nothing chosen. Same rules: public values only, no ID.
 */
export async function facetsOfSite(
  db: Database,
  organizationId: string,
  siteId: string,
  options: { readonly gone?: NotPublicNow; readonly timeLimitMs?: number } = {},
): Promise<SearchFacets> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const limitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  return facetCounts(
    db,
    hitsWhere(organizationId, siteId, "", {}, undefined, [], options.gone),
    limitMs,
    options.gone,
  );
}

/** The most decades `decadesOfSite` gives. */
export const MAX_DECADES_SHOWN = 60;

/**
 * Every decade among what the site showed at the last pass (at most
 * `MAX_FACET_HITS` records, `MAX_DECADES_SHOWN` decades), earliest first,
 * with how many records have it: a page's decade bar (T-086a). Public values
 * only, as the facets (D-155).
 */
export async function decadesOfSite(
  db: Database,
  organizationId: string,
  siteId: string,
  options: { readonly gone?: NotPublicNow; readonly timeLimitMs?: number } = {},
): Promise<readonly FacetCount[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const limitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ value: string; count: string }>(sql`
      WITH hits AS (
        SELECT d.decades FROM public.public_search_documents d
        WHERE ${hitsWhere(organizationId, siteId, "", {}, undefined, [], options.gone)}
        LIMIT ${MAX_FACET_HITS}
      )
      SELECT v::text AS value, count(*)::text AS count
      FROM hits, unnest(hits.decades) AS v
      GROUP BY v ORDER BY v
      LIMIT ${MAX_DECADES_SHOWN}`);
    return Object.freeze(
      rows.map((r) => Object.freeze({ value: r.value, count: Number(r.count) })),
    );
  });
}

/** The facets `facetChoices` can list. */
export type ChoiceFacet = "types" | "subjects" | "decades" | "places" | "collections";

/** The most values `facetChoices` gives. */
export const MAX_FACET_CHOICES = 60;

/**
 * Values of one facet among what the site showed at the last pass (at most
 * `MAX_FACET_HITS` records), for the advanced search's type-ahead (S-196):
 * those holding `typed` (any case; every value when it is empty), the ones
 * starting with it first, then the commonest, then by value. Decades come
 * earliest first. Public values only, as the facets (D-155).
 */
export async function facetChoices(
  db: Database,
  organizationId: string,
  siteId: string,
  facet: ChoiceFacet,
  typed: string,
  options: {
    readonly limit?: number;
    readonly gone?: NotPublicNow;
    readonly timeLimitMs?: number;
  } = {},
): Promise<readonly FacetCount[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  if (!["types", "subjects", "decades", "places", "collections"].includes(facet)) bad();
  if (typeof typed !== "string" || typed.length > MAX_FACET_VALUE || CONTROL.test(typed)) bad();
  const limit = options.limit ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_FACET_CHOICES) bad();
  const limitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  const column =
    facet === "types"
      ? typesShownOf(sql`d.types`)
      : facet === "subjects"
        ? sql`d.subjects`
        : facet === "places"
          ? sql`d.places`
          : facet === "collections"
            ? sql`d.collections`
            : sql`d.decades`;
  const words = typed.trim().toLowerCase();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ value: string; count: string }>(sql`
      WITH hits AS (
        SELECT ${column} AS vs FROM public.public_search_documents d
        WHERE ${hitsWhere(organizationId, siteId, "", {}, undefined, [], options.gone)}
        LIMIT ${MAX_FACET_HITS}
      ),
      counted AS (
        SELECT v::text AS value, count(*) AS n FROM hits, unnest(hits.vs) AS v GROUP BY v
      )
      SELECT value, n::text AS count FROM counted
      ${words === "" ? sql`` : sql`WHERE pg_catalog.strpos(pg_catalog.lower(value), ${words}) > 0`}
      ORDER BY ${
        facet === "decades"
          ? sql`value::integer`
          : words === ""
            ? sql`n DESC, value`
            : sql`(pg_catalog.strpos(pg_catalog.lower(value), ${words}) = 1) DESC, n DESC, value`
      }
      LIMIT ${limit}`);
    return Object.freeze(
      rows.map((r) => Object.freeze({ value: r.value, count: Number(r.count) })),
    );
  });
}

async function facetCounts(
  db: Database,
  where: Sql,
  limitMs: number,
  gone: NotPublicNow | undefined,
): Promise<SearchFacets> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ facet: string; value: string; count: string }>(sql`
      WITH hits AS (
        SELECT ${typesShownOf(sql`d.types`)} AS types, d.subjects, d.decades, d.places,
               d.collections, d.has_image
        FROM public.public_search_documents d
        WHERE ${where}
        LIMIT ${MAX_FACET_HITS}
      ),
      counted AS (
        SELECT 'types' AS facet, v AS value, count(*) AS n FROM hits, unnest(hits.types) AS v GROUP BY v
        UNION ALL
        SELECT 'subjects', v, count(*) FROM hits, unnest(hits.subjects) AS v GROUP BY v
        UNION ALL
        SELECT 'decades', v::text, count(*) FROM hits, unnest(hits.decades) AS v GROUP BY v
        UNION ALL
        SELECT 'places', v, count(*) FROM hits, unnest(hits.places) AS v GROUP BY v
        UNION ALL
        SELECT 'collections', v, count(*) FROM hits, unnest(hits.collections) AS v GROUP BY v
        UNION ALL
        SELECT 'images', 'yes', count(*) FROM hits WHERE hits.has_image HAVING count(*) > 0
      ),
      ranked AS (
        SELECT facet, value, n,
               row_number() OVER (PARTITION BY facet ORDER BY n DESC, value) AS place
        FROM counted
      )
      SELECT facet, value, n::text AS count FROM ranked
      -- Decades all (to MAX_DECADES_SHOWN): the Research view's date bars (S-203).
      WHERE place <= CASE WHEN facet = 'decades' THEN ${MAX_DECADES_SHOWN}::bigint
                          -- A few more, for those left out below.
                          WHEN facet = 'collections'
                            THEN ${FACET_VALUES_SHOWN + Math.min(gone?.collections.length ?? 0, 100)}::bigint
                          ELSE ${FACET_VALUES_SHOWN}::bigint END
      ORDER BY facet, place`);
    const of = (facet: string): FacetCount[] =>
      rows
        .filter((r) => r.facet === facet)
        .map((r) => Object.freeze({ value: r.value, count: Number(r.count) }));
    return Object.freeze({
      types: Object.freeze(of("types")),
      subjects: Object.freeze(of("subjects")),
      decades: Object.freeze(of("decades")),
      places: Object.freeze(of("places")),
      collections: Object.freeze(
        of("collections")
          .filter((c) => !isGoneCollection(c.value, gone))
          .slice(0, FACET_VALUES_SHOWN),
      ),
      images: of("images")[0]?.count ?? 0,
    });
  });
}

/** A sort a site's search offers by a template's sortable field (S-214). */
export interface SortableField {
  readonly key: string;
  readonly label: string;
  /** Left out for a date; "number", "measurement" or "duration" are put low to high (T-192c). */
  readonly kind?: "number" | "measurement" | "duration";
}

/** The most sortable fields a search offers (S-214). */
export const MAX_SORT_CHOICES = 10;

/**
 * The site's sortable fields (S-214, D-304): each public `date`, `number`, `measurement` or `duration` field a
 * current template of the organization marks `sortable` and for which the
 * site's public index holds at least one sort key (so one its public output
 * shows), by key (the first label by
 * template key when two templates share one), at most `MAX_SORT_CHOICES`.
 * Only the key and label of a public field: never a value, never a
 * staff-only field (core refuses `sortable` on one; checked here again).
 */
export async function sortableFieldsOf(
  db: Queryable,
  organizationId: string,
  siteId: string,
): Promise<readonly SortableField[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const rows = await db.rows<{ key: string; label: string; kind: string }>(sql`
    SELECT DISTINCT ON (f.field ->> 'key') f.field ->> 'key' AS key, f.field ->> 'label' AS label,
           f.field ->> 'kind' AS kind
    FROM (
      SELECT DISTINCT ON (v.key) v.key, v.definition
      FROM public.template_versions v
      WHERE v.organization_id = ${organizationId}::uuid
      ORDER BY v.key, v.version DESC
    ) t
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE WHEN pg_catalog.jsonb_typeof(t.definition -> 'fields') = 'array'
           THEN t.definition -> 'fields' ELSE '[]'::jsonb END) AS f(field)
    WHERE f.field ->> 'sortable' = 'true'
      AND f.field ->> 'kind' IN ('date', 'number', 'measurement', 'duration')
      AND f.field ->> 'visibility' = 'public'
      -- Only a field this site's index holds keys for: one its public output
      -- shows (mapped, not hidden on the site), so no other label is offered.
      AND EXISTS (
        SELECT 1 FROM public.public_search_documents d
        WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
          AND d.sort_fields ? (f.field ->> 'key'))
    ORDER BY f.field ->> 'key', t.key
    LIMIT ${MAX_SORT_CHOICES}`);
  return Object.freeze(
    rows
      .filter(
        (r) =>
          isSortFieldKey(r.key) &&
          typeof r.label === "string" &&
          r.label.trim() !== "" &&
          r.label.length <= 200,
      )
      .map((r) =>
        Object.freeze({
          key: r.key,
          label: r.label.trim(),
          ...(r.kind === "number" || r.kind === "measurement" || r.kind === "duration"
            ? { kind: r.kind }
            : {}),
        }),
      ),
  );
}

/** A portal search's candidate (T-161, D-489): a record and the member site it shows on. */
export interface PortalCandidate {
  readonly organizationId: string;
  readonly siteId: string;
  readonly recordId: string;
}

/**
 * Up to `limit` (1 to 100) candidates for the install's portal (T-161,
 * D-489): records the sites in the portal (`portal_sites`) showed at the
 * last pass whose public words match `query`, best match first (ties by
 * record and site); with no words, by title. Skipping `offset` (0 to
 * `MAX_PUBLIC_SEARCH_OFFSET`). Candidates only, read on the staff
 * connection as a site's search is: the caller reads every one again
 * through the public reader, for its own site, before showing anything.
 */
export async function searchPortal(
  db: Database,
  query: SearchQuery,
  options: { readonly limit: number; readonly offset: number; readonly timeLimitMs?: number },
): Promise<PortalCandidate[]> {
  checkQuery(query);
  const { limit, offset } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_PUBLIC_SEARCH_OFFSET) bad();
  const limitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  const words = tsQueryOf(query);
  const order =
    words === undefined
      ? sql`d.sort_title ASC NULLS LAST, d.record_id, d.site_id`
      : sql`pg_catalog.ts_rank(d.document, ${words}) DESC, d.record_id, d.site_id`;
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ org: string; site: string; id: string }>(sql`
      SELECT d.organization_id::text AS org, d.site_id::text AS site, d.record_id::text AS id
      FROM public.public_search_documents d
      JOIN public.portal_sites p
        ON p.organization_id = d.organization_id AND p.site_id = d.site_id
      ${words === undefined ? sql`` : sql`WHERE d.document @@ ${words}`}
      ORDER BY ${order}
      LIMIT ${limit} OFFSET ${offset}`);
    return rows.map((r) => ({ organizationId: r.org, siteId: r.site, recordId: r.id }));
  });
}

/**
 * Which of these records a protocol or the NAGPRA mark (T-171b1, D-602) hides now (T-172b, D-506), read at
 * write time by the background pass's writers: a record hidden after the
 * pass took its snapshot is left out of what it writes back, so the pass
 * never puts back what 0556's triggers just took out. One short probe when
 * the organization has no protocol that can hide.
 */
export async function protocolHiddenAmong(
  db: Queryable,
  organizationId: string,
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
  if (ids.length === 0) return new Set();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ANY (${[...ids]}::uuid[])
      AND ((EXISTS (SELECT 1 FROM public.record_protocols x
                    JOIN public.cultural_protocols c
                      ON c.organization_id = x.organization_id AND c.id = x.protocol_id
                    WHERE x.organization_id = ${organizationId}::uuid
                      AND (c.access <> 'open' OR c.season_from IS NOT NULL))
            AND public.record_protocol_hides(r))
           -- Or the NAGPRA mark keeps it (or the record it shows) from the public (T-171b1).
           OR public.record_nagpra_hides(r))`);
  return new Set(rows.map((r) => r.id));
}
