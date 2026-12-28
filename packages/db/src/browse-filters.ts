/**
 * Browse's filters (S-1060, D-1147): which records on the site have a type,
 * a decade and a subject, and what there is to choose from. The values are
 * the public search's (`public_search_documents`: public output only), but
 * that table is as of the last background pass, and a list of values has no
 * reader to check each record again, so this asks the records themselves:
 * one withdrawn, moved, marked or held back since the pass has no value, no
 * count and no place in the pages from that moment. Loaded with
 * `import("@oculus/db/browse-filters")` where used, never at start-up.
 *
 * Search's lists and counts leave out the same records (S-1270):
 * `notPublicNow` names them, for `public-search.ts`'s reads. The Subjects
 * page's counts are put right by `subjectsNow` (S-1310).
 */
import { createHash } from "node:crypto";
import { isOrganizationId, isSiteId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { MAX_SHOWN_OFFSET, NOT_AN_ITEM } from "./oai.js";
import {
  MAX_DECADES_SHOWN,
  MAX_FACET_VALUES,
  isFacetValue,
  isSearchFilters,
  type FacetCount,
  type NotPublicNow,
  type PublicSearchFilters,
} from "./public-search.js";
import { sql, type Sql } from "./sql.js";

/** What Browse can be narrowed by: one value of each at most. */
export type BrowseFilters = Pick<PublicSearchFilters, "type" | "decade" | "subject">;

/** The most types and subjects offered; the Subjects page lists every subject. */
export const BROWSE_VALUES_SHOWN = 30;

export interface BrowseFound {
  /** The page's items, those with a picture first and then newest change first (S-2930), to be read again through the public reader. */
  readonly ids: readonly string[];
  /** How many there are, counted to `MAX_SHOWN_OFFSET` + 1. */
  readonly total: number;
  /**
   * What each filter offers, with the other two as chosen, so another value
   * of one already chosen can be picked in its place. Types and subjects by
   * how many records have them, decades earliest first.
   */
  readonly types: readonly FacetCount[];
  readonly decades: readonly FacetCount[];
  readonly subjects: readonly FacetCount[];
}

function has(filters: BrowseFilters, except?: keyof BrowseFilters): Sql {
  const { type, decade, subject } = filters;
  return sql`true
    ${type === undefined || except === "type" ? sql`` : sql`AND b.types @> ARRAY[${type}::text]`}
    ${decade === undefined || except === "decade" ? sql`` : sql`AND b.decades @> ARRAY[${decade}::integer]`}
    ${subject === undefined || except === "subject" ? sql`` : sql`AND b.subjects @> ARRAY[${subject}::text]`}`;
}

/**
 * The records `filters` leaves, a page at a time, and what else could be
 * chosen: one statement, so the counts and the list are of the same moment.
 * `limit` 0 reads only the choices (Browse with nothing chosen, whose list
 * is read as ever). The caller checks what a visitor typed; malformed
 * arguments throw a `TypeError`.
 */
export async function browseFiltered(
  db: Database,
  organizationId: string,
  siteId: string,
  filters: BrowseFilters,
  options: { readonly offset?: number; readonly limit: number; readonly timeLimitMs?: number },
): Promise<BrowseFound> {
  const { offset = 0, limit, timeLimitMs = 5_000 } = options;
  const whole = (n: number, most: number, least = 0) =>
    Number.isInteger(n) && n >= least && n <= most;
  if (
    !isOrganizationId(organizationId) ||
    !isSiteId(siteId) ||
    !isSearchFilters(filters) ||
    !whole(offset, MAX_SHOWN_OFFSET) ||
    !whole(limit, 100) ||
    !whole(timeLimitMs, 60_000, 1)
  ) {
    throw new TypeError("invalid browse arguments");
  }
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    return read(tx, organizationId, siteId, filters, offset, limit);
  });
}

/**
 * What `PUBLIC_NOW` asks of, and it, for a sitemap's records (S-1420): the
 * same rule as Browse's, so the two never disagree, and thousands of records
 * are asked about in one piece of work.
 */
export function publicNow(organizationId: string): { readonly from: Sql; readonly rule: Sql } {
  return { from: hiding(organizationId), rule: PUBLIC_NOW };
}

/** What holds a record back whatever state it is stored in, by ID: `held` and `guarded`, for `PUBLIC_NOW`. */
function hiding(organizationId: string): Sql {
  return sql`held(id) AS (
      -- What an accession holds back today, and all below it (D-114), as
      -- access-holds.ts reads it: the public reader refuses these at once,
      -- whatever state they are stored in.
      SELECT ar.record_id
      FROM public.accession_records ar
      JOIN public.accessions a
        ON a.organization_id = ar.organization_id AND a.id = ar.accession_id
      WHERE a.organization_id = ${organizationId}::uuid
        AND (a.deed_status IN ('missing', 'sent')
             OR (a.access_restriction IS NOT NULL
                 AND (a.access_restriction ->> 'kind' IS DISTINCT FROM 'closed_until'
                      OR (a.access_restriction ->> 'until') IS NULL
                      OR (a.access_restriction ->> 'until') COLLATE "C"
                         > coalesce(public.organization_local_day(${organizationId}::uuid), '') COLLATE "C")))
      UNION
      SELECT r.id FROM public.records r JOIN held ON r.organization_id = ${organizationId}::uuid
        AND (r.parent_id = held.id OR r.represents_id = held.id)
    ),
    -- What a protocol or the NAGPRA mark may hide, and all below it.
    guarded(id) AS (
      SELECT x.record_id
      FROM public.record_protocols x
      JOIN public.cultural_protocols c
        ON c.organization_id = x.organization_id AND c.id = x.protocol_id
      WHERE x.organization_id = ${organizationId}::uuid
        AND (c.access <> 'open' OR c.season_from IS NOT NULL)
      UNION
      SELECT m.record_id FROM public.record_nagpra_marks m
      WHERE m.organization_id = ${organizationId}::uuid
      UNION
      SELECT r.id FROM public.records r JOIN guarded ON r.organization_id = ${organizationId}::uuid
        AND (r.parent_id = guarded.id OR r.represents_id = guarded.id)
    )`;
}

/**
 * Whether the record `r` is public now on the site of its row `d` in the
 * search index, as its own page would answer.
 */
const PUBLIC_NOW = sql`r.workflow_state = 'published'
        AND r.id NOT IN (SELECT held.id FROM held)
        -- record_public_on_site decides, but costs half a millisecond a
        -- record: a published one on this site (or shown on it, T-122) that
        -- nothing can hide is what it always says yes to, so it isn't asked.
        AND CASE
          WHEN r.id NOT IN (SELECT guarded.id FROM guarded)
               AND (r.site_id = d.site_id
                    OR EXISTS (SELECT 1 FROM public.record_site_showings w
                               WHERE w.organization_id = r.organization_id AND w.record_id = r.id
                                 AND w.site_id = d.site_id AND w.home_site_id = r.site_id))
          THEN true
          ELSE public.record_public_on_site(r, d.site_id)
        END`;

async function read(
  db: Queryable,
  organizationId: string,
  siteId: string,
  filters: BrowseFilters,
  offset: number,
  limit: number,
): Promise<BrowseFound> {
  const rows = await db.rows<{ facet: string; value: string; count: string }>(sql`
    WITH RECURSIVE ${hiding(organizationId)},
    b AS MATERIALIZED (
      SELECT d.record_id, s.stamp, d.has_image, d.types, d.decades, d.subjects
      FROM public.public_search_documents d
      JOIN public.oai_datestamps s
        ON s.organization_id = d.organization_id AND s.site_id = d.site_id
       AND s.record_id = d.record_id AND NOT s.deleted
      JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND ${PUBLIC_NOW}
        -- Items only (S-2930).
        AND NOT ${NOT_AN_ITEM}
        -- A scan is on its item's page, not a card of its own (S-182), as Browse lists.
        AND NOT (r.kind = 'digital_asset' AND EXISTS (
          SELECT 1 FROM public.records p
          WHERE p.organization_id = r.organization_id AND p.id = r.represents_id
            AND p.workflow_state = 'published' AND p.site_id = d.site_id))
    ),
    counted AS (
      SELECT 'types' AS facet, v AS value, count(*) AS n
      FROM b, unnest(b.types) AS v WHERE ${has(filters, "type")} GROUP BY v
      UNION ALL
      SELECT 'subjects', v, count(*)
      FROM b, unnest(b.subjects) AS v WHERE ${has(filters, "subject")} GROUP BY v
      UNION ALL
      SELECT 'decades', v::text, count(*)
      FROM b, unnest(b.decades) AS v WHERE ${has(filters, "decade")} GROUP BY v
    ),
    ranked AS (
      SELECT facet, value, n,
             row_number() OVER (PARTITION BY facet ORDER BY n DESC, value) AS place
      FROM counted
    ),
    page AS (
      SELECT b.record_id, row_number() OVER (ORDER BY b.has_image DESC, b.stamp DESC, b.record_id DESC) AS place
      FROM b WHERE ${limit === 0 ? sql`false` : has(filters)}
      ORDER BY b.has_image DESC, b.stamp DESC, b.record_id DESC
      LIMIT ${limit} OFFSET ${offset}
    )
    SELECT 'page' AS facet, record_id::text AS value, place::text AS count, place FROM page
    UNION ALL
    SELECT 'total', '', least(count(*), ${MAX_SHOWN_OFFSET + 1})::text, 0
    FROM b WHERE ${limit === 0 ? sql`false` : has(filters)}
    UNION ALL
    SELECT facet, value, n::text, CASE WHEN facet = 'decades' THEN value::bigint ELSE place END
    FROM ranked
    WHERE place <= CASE WHEN facet = 'decades' THEN ${MAX_DECADES_SHOWN}::bigint
                        ELSE ${BROWSE_VALUES_SHOWN}::bigint END
    ORDER BY facet, place`);
  const of = (facet: string): readonly FacetCount[] =>
    Object.freeze(
      rows
        .filter((r) => r.facet === facet)
        .map((r) => Object.freeze({ value: r.value, count: Number(r.count) })),
    );
  return Object.freeze({
    ids: Object.freeze(of("page").map((r) => r.value)),
    total: of("total")[0]?.count ?? 0,
    types: of("types"),
    decades: of("decades"),
    subjects: of("subjects"),
  });
}

/**
 * The records in the site's search index that aren't public there now
 * (S-1270): withdrawn, deleted, moved, marked or held back since the last
 * background pass, by Browse's own rule. Read at each request, then given to
 * `public-search.ts`'s lists and counts, which leave them out. `stamp`
 * changes with them and with every pass that writes the index, so an answer
 * kept under it is never one that counted a record hidden since.
 */
export async function notPublicNow(
  db: Database,
  organizationId: string,
  siteId: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<NotPublicNow> {
  const { timeLimitMs = 5_000 } = options;
  if (
    !isOrganizationId(organizationId) ||
    !isSiteId(siteId) ||
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > 60_000
  ) {
    throw new TypeError("invalid search arguments");
  }
  const [row] = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    return tx.rows<{ written: string; ids: string[]; titles: string[] }>(sql`
      WITH RECURSIVE ${hiding(organizationId)},
      b AS MATERIALIZED (
        SELECT d.record_id, d.sort_title, d.xmin::text::bigint AS written,
               r.id IS NOT NULL AND ${PUBLIC_NOW} AS shown
        FROM public.public_search_documents d
        LEFT JOIN public.records r
          ON r.organization_id = d.organization_id AND r.id = d.record_id
        WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      )
      SELECT concat_ws(':', count(*), sum(b.written)) AS written,
             coalesce(array_agg(b.record_id::text ORDER BY b.record_id)
                        FILTER (WHERE b.shown IS NOT TRUE), '{}') AS ids,
             -- What the records under a hidden one still name as their
             -- collection (S-433), unless one still shown has that title.
             ARRAY(SELECT x.sort_title FROM b x
                   WHERE x.shown IS NOT TRUE AND x.sort_title IS NOT NULL
                     AND EXISTS (SELECT 1 FROM public.records c
                                 WHERE c.organization_id = ${organizationId}::uuid
                                   AND c.parent_id = x.record_id)
                   EXCEPT
                   SELECT x.sort_title FROM b x WHERE x.shown) AS titles
      FROM b`);
  });
  const ids = Object.freeze(row?.ids ?? []);
  const collections = Object.freeze(row?.titles ?? []);
  return Object.freeze({
    ids,
    collections,
    stamp: createHash("sha256")
      .update(JSON.stringify([row?.written, ids, collections]))
      .digest("hex")
      .slice(0, 16),
  });
}

/** What the site's search index says of its subjects at this moment (S-1310). */
export interface SubjectsNow {
  /** How many of the index's records are public now. */
  readonly records: number;
  /** Whether the index still has a record that isn't. */
  readonly gone: boolean;
  /** Whether a record has as many subjects as the index keeps, so may have more it doesn't. */
  readonly full: boolean;
  /** How many records public now have each subject; one only others have isn't here. */
  readonly subjects: ReadonlyMap<string, number>;
}

/** Reads `SubjectsNow`, by Browse's own rule of what is public now. */
export async function subjectsNow(
  db: Database,
  organizationId: string,
  siteId: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<SubjectsNow> {
  const { timeLimitMs = 5_000 } = options;
  if (
    !isOrganizationId(organizationId) ||
    !isSiteId(siteId) ||
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > 60_000
  ) {
    throw new TypeError("invalid subject arguments");
  }
  const rows = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    return tx.rows<{ value: string | null; n: string; gone: boolean; full: boolean }>(sql`
      WITH RECURSIVE ${hiding(organizationId)},
      b AS MATERIALIZED (
        SELECT d.subjects, (r.id IS NOT NULL AND ${PUBLIC_NOW}) IS TRUE AS shown
        FROM public.public_search_documents d
        LEFT JOIN public.records r
          ON r.organization_id = d.organization_id AND r.id = d.record_id
        WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      )
      SELECT NULL AS value, count(*) FILTER (WHERE b.shown)::text AS n,
             coalesce(bool_or(NOT b.shown), false) AS gone,
             coalesce(bool_or(cardinality(b.subjects) >= ${MAX_FACET_VALUES}::integer), false) AS full
      FROM b
      UNION ALL
      SELECT v, count(*)::text, false, false
      FROM b, unnest(b.subjects) AS v WHERE b.shown GROUP BY v`);
  });
  const all = rows.find((r) => r.value === null);
  return Object.freeze({
    records: Number(all?.n ?? "0"),
    gone: all?.gone === true,
    full: all?.full === true,
    subjects: new Map(
      rows.flatMap((r) => (r.value === null ? [] : [[r.value, Number(r.n)] as const])),
    ),
  });
}

/**
 * The last pass's Subjects counts, put right by what is public now (S-1310):
 * a subject no record public now has is left out, and none counts more
 * records than have it now. The counts don't say which records they are of,
 * so once one is no longer public (still in the index, or already taken out
 * of it) a subject shown under two labels, or one the index can't hold,
 * counts for less, never more, until the next pass. With none gone they come
 * back as they were.
 */
export function countsNow<T extends { readonly label: string; readonly records: number }>(
  counted: { readonly counts: readonly T[]; readonly recordsCounted: number },
  now: SubjectsNow,
): { readonly counts: readonly T[]; readonly recordsCounted: number } {
  const same = !now.gone && now.records >= counted.recordsCounted;
  const counts = counted.counts.flatMap((count) => {
    const records = now.subjects.get(count.label);
    if (records === undefined) {
      return same && (now.full || !isFacetValue(count.label)) ? [count] : [];
    }
    return [same || records >= count.records ? count : { ...count, records }];
  });
  return {
    counts: same ? counts : counts.sort((a, b) => b.records - a.records),
    recordsCounted: Math.min(counted.recordsCounted, now.records),
  };
}
