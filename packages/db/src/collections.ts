/**
 * The Collections screen's reads (S-310): archival units on the sites a
 * person sees, a page at a time, with their level, primary identifier,
 * workflow state and how much is filed below them.
 *
 * STAFF ONLY: titles and states of unpublished records. The service decides
 * which sites are read (as the items list, D-074, D-079); nothing here
 * checks a person.
 *
 * Light on a shared host (S-188): every read is one statement over the
 * `records_parent` index (a unit's parts, the walks) or `records_top_units`
 * (migration 0360: a site's units filed in nothing), a page at most
 * `MAX_COLLECTION_PAGE` rows, and what is counted below each unit stops
 * at `MAX_COUNTED_BELOW` units (the reply says so), so no page walks a
 * whole archive. The walk below a unit follows only units on the sites
 * given and stops at `MAX_ARRANGEMENT_DEPTH`.
 */
import {
  MAX_ARRANGEMENT_DEPTH,
  isOrganizationId,
  isRecordId,
  isSiteId,
  isWorkflowState,
  type ArchivalLevel,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type WorkflowState,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most units one page lists. */
export const MAX_COLLECTION_PAGE = 50;
/** The most units counted below one listed unit; past it the count reads "2,000 or more". */
export const MAX_COUNTED_BELOW = 2000;
/**
 * A unit with more parts than this is put in title order, not identifier
 * order (S-315): the identifier is read for every part before a page is cut.
 */
export const MAX_IDENTIFIER_SORTED_PARTS = 5000;
/** The furthest a page may start. */
export const MAX_COLLECTION_OFFSET = 100_000;

const LEVELS: ReadonlySet<string> = new Set(["fonds", "series", "collection", "file", "item"]);

export type CollectionSites = "all" | readonly SiteId[];

export interface CollectionUnitRow {
  readonly recordId: RecordId;
  readonly title: string;
  readonly level: ArchivalLevel;
  /** Its primary current identifier, if it has one. */
  readonly identifier: string | null;
  readonly siteId: SiteId | null;
  readonly parentId: RecordId | null;
  /**
   * Listed at the top level though filed in a unit on a site the person
   * doesn't see (S-315): the screen says its parent isn't shown.
   */
  readonly parentHidden?: true;
  readonly state: WorkflowState;
  readonly version: number;
  /**
   * Units filed directly in it (on the sites given), counted to
   * `MAX_COUNTED_BELOW` + 1: more than `MAX_COUNTED_BELOW` means "more than
   * that many".
   */
  readonly parts: number;
  /**
   * Everything below it (on the sites given), when asked for (`deep`):
   * `units` (fonds, series, collections, files) and `items` (item-level
   * units and the objects filed in them, D-373) among the
   * first `MAX_COUNTED_BELOW` + 1 walked; `capped` when there were more than
   * `MAX_COUNTED_BELOW` (the screen then says "more than 2,000").
   */
  readonly below?: { readonly units: number; readonly items: number; readonly capped: boolean };
}

export interface CollectionUnitPage {
  readonly units: readonly CollectionUnitRow[];
  /** Present when there are more: the offset of the next page. */
  readonly next?: number;
  /** `"title"` when a unit's parts were put in title order, not identifier order (S-315). */
  readonly sortedBy?: "title";
}

export interface CollectionUnitQuery {
  /**
   * Whose units: `null` for units filed under nothing (top level), a unit's
   * ID for the units filed directly in it, `"any"` for units anywhere.
   */
  readonly parent: RecordId | null | "any";
  /** Only this unit (its own row, for its page). */
  readonly self?: RecordId;
  /** Leave out items, which hold nothing (the move picker's targets). */
  readonly noItems?: boolean;
  /** Folded ASCII words, each of which must begin a word of the title (as authorities, S-241). */
  readonly words?: readonly string[];
  readonly offset: number;
  readonly limit: number;
  /** Count everything below each unit, not only its own parts. */
  readonly deep?: boolean;
}

function checkSites(sites: CollectionSites): boolean {
  return sites === "all" || (Array.isArray(sites) && sites.every((s) => isSiteId(s)));
}

interface UnitSqlRow {
  id: string;
  title: string;
  level: string;
  identifier: string | null;
  site_id: string | null;
  parent_id: string | null;
  workflow_state: string;
  version: number;
  parts: number;
  units: number | null;
  items: number | null;
  capped: boolean | null;
  parent_hidden: boolean;
  many: boolean;
}

function unitRow(row: UnitSqlRow, deep: boolean): CollectionUnitRow {
  if (
    !isRecordId(row.id) ||
    !LEVELS.has(row.level) ||
    !isWorkflowState(row.workflow_state) ||
    (row.parent_id !== null && !isRecordId(row.parent_id)) ||
    (row.site_id !== null && !isSiteId(row.site_id))
  ) {
    throw new Error("A stored record row doesn't read as an archival unit.");
  }
  return Object.freeze({
    recordId: row.id,
    title: row.title,
    level: row.level as ArchivalLevel,
    identifier: row.identifier,
    siteId: row.site_id,
    parentId: row.parent_id,
    ...(row.parent_hidden ? { parentHidden: true as const } : {}),
    state: row.workflow_state,
    version: row.version,
    parts: row.parts,
    ...(deep
      ? {
          below: Object.freeze({
            units: row.units ?? 0,
            items: row.items ?? 0,
            capped: row.capped ?? false,
          }),
        }
      : {}),
  });
}

/**
 * STAFF ONLY: a page of archival units on `sites` (see
 * `CollectionUnitQuery`), top level and "any" by title, a unit's parts by
 * identifier and then title. Throws on malformed input (the service checks
 * it first). Run under the caller's statement time limit.
 */
export async function readCollectionUnits(
  db: Queryable,
  organizationId: OrganizationId,
  sites: CollectionSites,
  query: CollectionUnitQuery,
): Promise<CollectionUnitPage> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!checkSites(sites)) throw new TypeError('sites is "all" or a list of site IDs.');
  const { parent, offset, limit } = query;
  const words = query.words ?? [];
  if (parent !== null && parent !== "any" && !isRecordId(parent)) {
    throw new TypeError("parent is null, a record ID or any.");
  }
  if (query.self !== undefined && !isRecordId(query.self)) throw new TypeError("Not a record ID.");
  const selfId = query.self ?? null;
  const noItems = query.noItems === true;
  if (words.length > 20 || !words.every((w) => /^[a-z0-9]{1,100}$/.test(w))) {
    throw new TypeError("Not a list of folded words.");
  }
  if (
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > MAX_COLLECTION_OFFSET ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_COLLECTION_PAGE
  ) {
    throw new TypeError("Not a page.");
  }
  const deep = query.deep === true;
  const all = sites === "all";
  const siteList = all ? [] : [...sites];
  const anyWords = words.length > 0;
  const top = parent === null;
  const everywhere = parent === "any";
  const parentId = top || everywhere ? null : parent;
  const byTitle = top || everywhere;
  // Written out, not a parameter, so the planner takes `records_top_units`
  // (migration 0360) for the top level and `records_parent` for a unit's parts.
  // On a restricted list the top level also takes units filed in a unit the
  // person doesn't see (S-315); for everyone else it stays the one index probe.
  const where = top
    ? all
      ? sql`AND r.parent_id IS NULL`
      : sql`AND (r.parent_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM public.records hp
          WHERE hp.organization_id = r.organization_id AND hp.id = r.parent_id
            AND hp.site_id = ANY(${siteList}::uuid[])))`
    : parentId === null
      ? sql`AND TRUE`
      : sql`AND r.parent_id = ${parentId}::uuid`;
  // Top level and "any" by title; a unit's parts by identifier, then title.
  // A unit with very many parts is put in title order (S-315).
  let many = false;
  if (parentId !== null) {
    const probe = await db.rows<{ n: number }>(sql`
      SELECT count(*)::integer AS n FROM (
        SELECT 1 FROM public.records c
        WHERE c.organization_id = ${organizationId}::uuid AND c.parent_id = ${parentId}::uuid
          AND c.kind = 'archival_unit'
          AND (${all}::boolean OR c.site_id = ANY(${siteList}::uuid[]))
        LIMIT ${MAX_IDENTIFIER_SORTED_PARTS + 1}::integer) AS probe`);
    many = (probe[0]?.n ?? 0) > MAX_IDENTIFIER_SORTED_PARTS;
  }
  const order =
    byTitle || many
      ? sql`lower(title), title, id`
      : sql`identifier IS NULL, lower(identifier), lower(title), title, id`;
  // On the big path the identifier is read after the page is cut, not before.
  const identifierSql = many
    ? sql`NULL::text`
    : sql`(SELECT i.value FROM public.record_identifiers i
              WHERE i.organization_id = r.organization_id AND i.record_id = r.id AND i.is_primary
              ORDER BY i.position LIMIT 1)`;
  const rows = await db.rows<UnitSqlRow>(sql`
    WITH matched AS (
      SELECT r.id, r.title, r.level, r.site_id, r.parent_id, r.workflow_state, r.version,
             ${identifierSql} AS identifier,
             (r.parent_id IS NOT NULL AND ${top && !all}::boolean AND NOT EXISTS (
               SELECT 1 FROM public.records hp
               WHERE hp.organization_id = r.organization_id AND hp.id = r.parent_id
                 AND hp.site_id = ANY(${siteList}::uuid[]))) AS parent_hidden
      FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid
        AND r.kind = 'archival_unit'
        AND (${all}::boolean OR r.site_id = ANY(${siteList}::uuid[]))
        ${where}
        AND (NOT ${noItems}::boolean OR r.level <> 'item')
        AND (${selfId}::uuid IS NULL OR r.id = ${selfId}::uuid)
        AND (NOT ${anyWords}::boolean OR NOT EXISTS (
          SELECT 1 FROM unnest(${[...words]}::text[]) AS w
          WHERE ' ' || regexp_replace(
                  lower(regexp_replace(normalize(r.title, NFKD), '[\u0300-\u036f]', '', 'g')),
                  '[^[:alnum:]]+', ' ', 'g')
                NOT LIKE '% ' || w || '%'))
    ),
    page AS (
      SELECT * FROM matched ORDER BY ${order}
      OFFSET ${offset}::integer
      LIMIT ${limit + 1}::integer
    )
    SELECT p.id::text AS id, p.title, p.level,
           CASE WHEN ${many}::boolean THEN
             (SELECT i.value FROM public.record_identifiers i
              WHERE i.organization_id = ${organizationId}::uuid AND i.record_id = p.id AND i.is_primary
              ORDER BY i.position LIMIT 1)
           ELSE p.identifier END AS identifier,
           p.parent_hidden, ${many}::boolean AS many, p.site_id::text AS site_id,
           p.parent_id::text AS parent_id, p.workflow_state, p.version,
           (SELECT count(*)::integer FROM (
              SELECT 1 FROM public.records c
              WHERE c.organization_id = ${organizationId}::uuid AND c.parent_id = p.id
                AND c.kind = 'archival_unit'
                AND (${all}::boolean OR c.site_id = ANY(${siteList}::uuid[]))
              LIMIT ${MAX_COUNTED_BELOW + 1}::integer) AS direct) AS parts,
           d.units, d.items, d.capped
    FROM page p
    LEFT JOIN LATERAL (
      -- Units and the items (objects) filed in them (S-373b, D-373); an
      -- object holds nothing, so the walk goes on only from units.
      WITH RECURSIVE below(id, kind, level, depth) AS (
        SELECT c.id, c.kind, c.level, 1
        FROM public.records c
        WHERE c.organization_id = ${organizationId}::uuid AND c.parent_id = p.id
          AND c.kind IN ('archival_unit', 'object')
          AND (${all}::boolean OR c.site_id = ANY(${siteList}::uuid[]))
        UNION ALL
        SELECT c.id, c.kind, c.level, b.depth + 1
        FROM below b
        JOIN public.records c
          ON c.organization_id = ${organizationId}::uuid AND c.parent_id = b.id
        WHERE b.kind = 'archival_unit' AND c.kind IN ('archival_unit', 'object')
          AND (${all}::boolean OR c.site_id = ANY(${siteList}::uuid[]))
          AND b.depth < ${MAX_ARRANGEMENT_DEPTH}::integer
      ),
      -- At most one record more than the cap is walked at all.
      limited AS (SELECT kind, level FROM below LIMIT ${MAX_COUNTED_BELOW + 1}::integer)
      SELECT (count(*) FILTER (WHERE kind = 'archival_unit' AND level <> 'item'))::integer AS units,
             (count(*) FILTER (WHERE kind = 'object' OR level = 'item'))::integer AS items,
             count(*) > ${MAX_COUNTED_BELOW}::integer AS capped
      FROM limited
    ) d ON ${deep}::boolean
    ORDER BY ${order}`);
  const more = rows.length > limit;
  const units = rows.slice(0, limit).map((row) => unitRow(row, deep));
  return Object.freeze({
    units: Object.freeze(units),
    ...(more && offset + limit <= MAX_COLLECTION_OFFSET ? { next: offset + limit } : {}),
    ...(many ? { sortedBy: "title" as const } : {}),
  });
}

/** One unit above another, for a path ("Fonds › Series › here"). */
export interface CollectionPathStep {
  readonly recordId: RecordId;
  readonly title: string;
  readonly level: ArchivalLevel;
}

/**
 * STAFF ONLY: the units above `recordId`, top first, as far up as they are
 * on `sites` (the walk stops at the first unit that isn't: the person
 * doesn't see past it). At most `MAX_ARRANGEMENT_DEPTH`.
 */
export async function readCollectionPath(
  db: Queryable,
  organizationId: OrganizationId,
  sites: CollectionSites,
  recordId: RecordId,
): Promise<readonly CollectionPathStep[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    throw new TypeError("Not an organization or record ID.");
  }
  if (!checkSites(sites)) throw new TypeError('sites is "all" or a list of site IDs.');
  const all = sites === "all";
  const siteList = all ? [] : [...sites];
  const rows = await db.rows<{ id: string; title: string; level: string; depth: number }>(sql`
    WITH RECURSIVE up(id, title, level, parent_id, depth) AS (
      SELECT p.id, p.title, p.level, p.parent_id, 1
      FROM public.records r
      JOIN public.records p ON p.organization_id = r.organization_id AND p.id = r.parent_id
      WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid
        AND p.kind = 'archival_unit'
        AND (${all}::boolean OR p.site_id = ANY(${siteList}::uuid[]))
      UNION ALL
      SELECT p.id, p.title, p.level, p.parent_id, up.depth + 1
      FROM up
      JOIN public.records p ON p.organization_id = ${organizationId}::uuid AND p.id = up.parent_id
      WHERE p.kind = 'archival_unit'
        AND (${all}::boolean OR p.site_id = ANY(${siteList}::uuid[]))
        AND up.depth < ${MAX_ARRANGEMENT_DEPTH}::integer
    )
    SELECT id::text AS id, title, level, depth FROM up ORDER BY depth DESC`);
  return Object.freeze(
    rows
      .filter((r) => isRecordId(r.id) && LEVELS.has(r.level))
      .map((r) =>
        Object.freeze({
          recordId: r.id as RecordId,
          title: r.title,
          level: r.level as ArchivalLevel,
        }),
      ),
  );
}
