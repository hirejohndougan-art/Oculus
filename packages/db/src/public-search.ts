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
 *   (`facetsOfSearch`), which are values that were public at the last pass,
 *   as the Subjects page's counts are (D-106).
 *
 * Words are PostgreSQL's `simple` configuration (lower-cased, no stemming
 * and no stop words): the same in every language a site's records are in.
 * The query is `websearch_to_tsquery`, which never fails on what a visitor
 * types (quotes for a phrase, `or`, `-` to leave a word out). An empty query
 * with a facet chosen lists everything with that value.
 */
import { isOrganizationId, isRecordId, isSiteId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql, type Sql } from "./sql.js";

/** The longest search a visitor may send, in characters. */
export const MAX_PUBLIC_SEARCH_QUERY = 200;
/** The furthest into a site's hits a search may page. */
export const MAX_PUBLIC_SEARCH_OFFSET = 1_000;
/** The most public text one record puts in the public search index. */
export const MAX_PUBLIC_SEARCH_TEXT = 100_000;
/** The most values of one facet a record keeps (the rest are left out). */
export const MAX_FACET_VALUES = 50;
/** The longest facet value kept (a longer one is left out, never cut). */
export const MAX_FACET_VALUE = 200;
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
  /** The decades (1950, 1960 …) of the years in its public `date` values. */
  readonly decades: readonly number[];
}

/** A search's narrowing: at most one value of each facet. */
export interface PublicSearchFilters {
  readonly type?: string;
  readonly subject?: string;
  readonly decade?: number;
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

/**
 * What a record's public Dublin Core puts in the index: every value as
 * words (at most `MAX_PUBLIC_SEARCH_TEXT` characters), and its type, subject
 * and date-decade facets. Only the public output goes in: the caller passes
 * nothing else.
 */
export function publicSearchDocument(
  dublinCore: Readonly<Record<string, readonly string[]>>,
): PublicSearchDocument {
  const decades = new Set<number>();
  for (const value of dublinCore.date ?? []) {
    if (decades.size >= MAX_FACET_VALUES) break;
    // Every four-digit year standing alone in the value ("1952", "c. 1950-1959").
    for (const m of value.matchAll(/(?<![0-9])([0-9]{4})(?![0-9])/g)) {
      decades.add(Math.floor(Number(m[1]) / 10) * 10);
    }
  }
  return Object.freeze({
    text: Object.values(dublinCore).flat().join("\n").slice(0, MAX_PUBLIC_SEARCH_TEXT),
    types: Object.freeze(facetValues(dublinCore.type)),
    subjects: Object.freeze(facetValues(dublinCore.subject)),
    decades: Object.freeze([...decades].slice(0, MAX_FACET_VALUES).sort((a, b) => a - b)),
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
  const ids: string[] = [];
  const rows: PublicSearchDocument[] = [];
  for (const [id, doc] of documents) {
    if (!isRecordId(id) || typeof doc.text !== "string") bad();
    if (doc.types.length > MAX_FACET_VALUES || !doc.types.every(isFacetValue)) bad();
    if (doc.subjects.length > MAX_FACET_VALUES || !doc.subjects.every(isFacetValue)) bad();
    if (doc.decades.length > MAX_FACET_VALUES || !doc.decades.every(isDecade)) bad();
    ids.push(id);
    rows.push(doc);
  }
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('lock_timeout', '30000', true),
                 pg_catalog.set_config('statement_timeout', '120000', true)`,
    );
    await tx.execute(
      sql`SELECT pg_catalog.pg_advisory_xact_lock(hashtextextended(${`search:${siteId}`}, 0))`,
    );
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
  const types = docs.map((d) => JSON.stringify(d.types));
  const subjects = docs.map((d) => JSON.stringify(d.subjects));
  const decades = docs.map((d) => JSON.stringify(d.decades));
  return tx.execute(sql`
    INSERT INTO public.public_search_documents AS d
      (organization_id, site_id, record_id, document, types, subjects, decades)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, i.record_id,
           pg_catalog.to_tsvector('pg_catalog.simple'::regconfig, i.words),
           ARRAY(SELECT jsonb_array_elements_text(i.types)),
           ARRAY(SELECT jsonb_array_elements_text(i.subjects)),
           ARRAY(SELECT jsonb_array_elements_text(i.decades)::integer)
    FROM unnest(${ids}::uuid[], ${texts}::text[], ${types}::jsonb[], ${subjects}::jsonb[],
                ${decades}::jsonb[]) AS i(record_id, words, types, subjects, decades)
    ON CONFLICT (organization_id, site_id, record_id) DO UPDATE
      SET document = EXCLUDED.document, types = EXCLUDED.types,
          subjects = EXCLUDED.subjects, decades = EXCLUDED.decades
      WHERE (d.document, d.types, d.subjects, d.decades)
        IS DISTINCT FROM (EXCLUDED.document, EXCLUDED.types, EXCLUDED.subjects, EXCLUDED.decades)`);
}

function checkSearch(
  organizationId: string,
  siteId: string,
  query: string,
  filters: PublicSearchFilters,
  timeLimitMs: number | undefined,
): number {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  if (typeof query !== "string" || query.length > MAX_PUBLIC_SEARCH_QUERY) bad();
  const { type, subject, decade } = filters;
  if (type !== undefined && !isFacetValue(type)) bad();
  if (subject !== undefined && !isFacetValue(subject)) bad();
  if (decade !== undefined && !isDecade(decade)) bad();
  // Nothing typed and nothing chosen is no search.
  if (query.trim() === "" && type === undefined && subject === undefined && decade === undefined) {
    bad();
  }
  const limitMs = timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  return limitMs;
}

/** The hits' condition: the site, the words (when any were typed) and each facet chosen. */
function hitsWhere(
  organizationId: string,
  siteId: string,
  query: string,
  filters: PublicSearchFilters,
): Sql {
  const { type, subject, decade } = filters;
  return sql`d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
    ${
      query.trim() === ""
        ? sql``
        : sql`AND d.document @@ pg_catalog.websearch_to_tsquery('pg_catalog.simple'::regconfig, ${query})`
    }
    ${type === undefined ? sql`` : sql`AND d.types @> ARRAY[${type}::text]`}
    ${subject === undefined ? sql`` : sql`AND d.subjects @> ARRAY[${subject}::text]`}
    ${decade === undefined ? sql`` : sql`AND d.decades @> ARRAY[${decade}::integer]`}`;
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
  query: string,
  options: {
    readonly limit: number;
    readonly offset: number;
    readonly filters?: PublicSearchFilters;
    readonly timeLimitMs?: number;
  },
): Promise<string[]> {
  const filters = options.filters ?? {};
  const limitMs = checkSearch(organizationId, siteId, query, filters, options.timeLimitMs);
  const { limit, offset } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_PUBLIC_SEARCH_OFFSET) bad();
  const order =
    query.trim() === ""
      ? sql`d.record_id`
      : sql`pg_catalog.ts_rank(d.document,
              pg_catalog.websearch_to_tsquery('pg_catalog.simple'::regconfig, ${query})) DESC,
            d.record_id`;
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ id: string }>(sql`
      SELECT d.record_id::text AS id
      FROM public.public_search_documents d
      WHERE ${hitsWhere(organizationId, siteId, query, filters)}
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
  query: string,
  options: { readonly filters?: PublicSearchFilters; readonly timeLimitMs?: number } = {},
): Promise<SearchFacets> {
  const filters = options.filters ?? {};
  const limitMs = checkSearch(organizationId, siteId, query, filters, options.timeLimitMs);
  return facetCounts(db, hitsWhere(organizationId, siteId, query, filters), limitMs);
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
  options: { readonly timeLimitMs?: number } = {},
): Promise<SearchFacets> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const limitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  return facetCounts(db, hitsWhere(organizationId, siteId, "", {}), limitMs);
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
  options: { readonly timeLimitMs?: number } = {},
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
        WHERE ${hitsWhere(organizationId, siteId, "", {})}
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
export type ChoiceFacet = "types" | "subjects" | "decades";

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
  options: { readonly limit?: number; readonly timeLimitMs?: number } = {},
): Promise<readonly FacetCount[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  if (!["types", "subjects", "decades"].includes(facet)) bad();
  if (typeof typed !== "string" || typed.length > MAX_FACET_VALUE || CONTROL.test(typed)) bad();
  const limit = options.limit ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_FACET_CHOICES) bad();
  const limitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  const column =
    facet === "types" ? sql`d.types` : facet === "subjects" ? sql`d.subjects` : sql`d.decades`;
  const words = typed.trim().toLowerCase();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ value: string; count: string }>(sql`
      WITH hits AS (
        SELECT ${column} AS vs FROM public.public_search_documents d
        WHERE ${hitsWhere(organizationId, siteId, "", {})}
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

async function facetCounts(db: Database, where: Sql, limitMs: number): Promise<SearchFacets> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ facet: string; value: string; count: string }>(sql`
      WITH hits AS (
        SELECT d.types, d.subjects, d.decades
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
      ),
      ranked AS (
        SELECT facet, value, n,
               row_number() OVER (PARTITION BY facet ORDER BY n DESC, value) AS place
        FROM counted
      )
      SELECT facet, value, n::text AS count FROM ranked
      WHERE place <= ${FACET_VALUES_SHOWN}
      ORDER BY facet, place`);
    const of = (facet: string): FacetCount[] =>
      rows
        .filter((r) => r.facet === facet)
        .map((r) => Object.freeze({ value: r.value, count: Number(r.count) }));
    return Object.freeze({
      types: Object.freeze(of("types")),
      subjects: Object.freeze(of("subjects")),
      decades: Object.freeze(of("decades")),
    });
  });
}
