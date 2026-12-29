/**
 * Saved sets of records (T-147a, D-353): the rows of `0390_record_sets.sql`,
 * kept as saved reports are (saved-reports.ts). Core checks a set's name and
 * contents (record-sets.ts); who sees and changes one is the service's
 * (record-sets.ts there). `viewableSetRecords` reads a set's records on the
 * sites the reader sees whole. Loaded on demand.
 *
 * STAFF ONLY.
 */
import {
  isOrganizationId,
  isSiteId,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** At most this many sets are listed for one person. */
export const MAX_LISTED_SETS = 500;
/** How many sets the person owns in the organization. */
export async function countOwnSets(
  db: Queryable,
  organizationId: OrganizationId,
  ownerId: UserId,
): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.record_sets
    WHERE organization_id = ${organizationId}::uuid AND owner_id = ${ownerId}::uuid`);
  return row?.n ?? 0;
}

export interface StoredRecordSet {
  readonly id: string;
  readonly ownerId: string;
  readonly sharedSiteId: string | null;
  readonly name: string;
  readonly definition: unknown;
  readonly version: number;
  readonly updatedAt: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface Row {
  id: string;
  owner_id: string;
  shared_site_id: string | null;
  name: string;
  definition: unknown;
  version: number;
  updated_at: string;
}

function stored(row: Row): StoredRecordSet {
  return Object.freeze({
    id: row.id,
    ownerId: row.owner_id,
    sharedSiteId: row.shared_site_id,
    name: row.name,
    definition: row.definition,
    version: row.version,
    updatedAt: row.updated_at,
  });
}

/** A set as listed: how many records it holds, never which (S-1998). */
export interface ListedRecordSet extends Omit<StoredRecordSet, "definition"> {
  readonly size: number;
}

const COLUMNS = sql`id::text, owner_id::text, shared_site_id::text, name, definition, version,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

/**
 * The person's own sets, and those shared with any of `sites` (`"all"`:
 * every site), by name. Their records are counted by the database, not read:
 * hundreds of sets of thousands of records are many megabytes (S-1998).
 */
export async function listRecordSets(
  db: Queryable,
  organizationId: OrganizationId,
  ownerId: UserId,
  sites: "all" | readonly SiteId[],
): Promise<readonly ListedRecordSet[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (sites !== "all" && !sites.every((s) => isSiteId(s))) {
    throw new TypeError("Not a list of site IDs.");
  }
  const all = sites === "all";
  const rows = await db.rows<Omit<Row, "definition"> & { size: number }>(sql`
    SELECT id::text, owner_id::text, shared_site_id::text, name, version,
           CASE WHEN jsonb_typeof(definition -> 'recordIds') = 'array'
                THEN jsonb_array_length(definition -> 'recordIds') ELSE 0 END AS size,
           to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at
    FROM public.record_sets
    WHERE organization_id = ${organizationId}::uuid
      AND (owner_id = ${ownerId}::uuid
           OR (shared_site_id IS NOT NULL
               AND (${all}::boolean OR shared_site_id = ANY(${all ? [] : [...sites]}::uuid[]))))
    ORDER BY lower(name), name, id
    LIMIT ${MAX_LISTED_SETS}::integer`);
  return Object.freeze(
    rows.map((row) =>
      Object.freeze({
        id: row.id,
        ownerId: row.owner_id,
        sharedSiteId: row.shared_site_id,
        name: row.name,
        size: row.size,
        version: row.version,
        updatedAt: row.updated_at,
      }),
    ),
  );
}

/** One set of the organization, locked FOR UPDATE when asked. */
export async function readRecordSet(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredRecordSet | undefined> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!UUID.test(id)) return undefined;
  const [row] = await db.rows<Row>(
    options.lock === true
      ? sql`SELECT ${COLUMNS} FROM public.record_sets
            WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`
      : sql`SELECT ${COLUMNS} FROM public.record_sets
            WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`,
  );
  return row === undefined ? undefined : stored(row);
}

export async function insertRecordSet(
  db: Queryable,
  report: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly ownerId: UserId;
    readonly sharedSiteId: SiteId | null;
    readonly name: string;
    readonly definition: unknown;
  },
): Promise<StoredRecordSet | undefined> {
  const [row] = await db.rows<Row>(sql`
    INSERT INTO public.record_sets
      (organization_id, id, owner_id, shared_site_id, name, definition, version)
    VALUES (${report.organizationId}::uuid, ${report.id}::uuid, ${report.ownerId}::uuid,
            ${report.sharedSiteId}::uuid, ${report.name}, ${JSON.stringify(report.definition)}::jsonb, 1)
    ON CONFLICT (organization_id, id) DO NOTHING
    RETURNING ${COLUMNS}`);
  // Another save of the same new ID got there first: the caller says so.
  return row === undefined ? undefined : stored(row);
}

export async function updateRecordSet(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  change: {
    readonly sharedSiteId: SiteId | null;
    readonly name: string;
    readonly definition: unknown;
    readonly version: number;
  },
): Promise<StoredRecordSet> {
  const [row] = await db.rows<Row>(sql`
    UPDATE public.record_sets
    SET shared_site_id = ${change.sharedSiteId}::uuid, name = ${change.name},
        definition = ${JSON.stringify(change.definition)}::jsonb,
        version = ${change.version + 1}::integer, updated_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND version = ${change.version}::integer
    RETURNING ${COLUMNS}`);
  if (row === undefined) throw new Error("The set wasn't saved.");
  return stored(row);
}

export async function deleteRecordSet(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.record_sets
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
}

/** How many of `recordIds` are no record of the organization's any more (S-1436). */
export async function countGoneRecords(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
): Promise<number> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  const ids = recordIds.filter((id) => UUID.test(id)).slice(0, 5_000);
  if (ids.length === 0) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM unnest(${ids}::uuid[]) AS wanted(id)
    WHERE NOT EXISTS (SELECT 1 FROM public.records r
                      WHERE r.organization_id = ${organizationId}::uuid AND r.id = wanted.id)`);
  return row?.n ?? 0;
}

/**
 * Which of `recordIds` (at most 5,000) are records of the organization on
 * `sites` (the sites the reader sees whole), with their kind and title, in
 * the set's order. STAFF ONLY: titles of unpublished records.
 */
export async function viewableSetRecords(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
  sites: "all" | readonly SiteId[],
): Promise<readonly { readonly id: string; readonly kind: string; readonly title: string }[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  const ids = recordIds.filter((id) => UUID.test(id)).slice(0, 5_000);
  if (ids.length === 0) return Object.freeze([]);
  const all = sites === "all";
  const rows = await db.rows<{ id: string; kind: string; title: string }>(sql`
    SELECT r.id::text AS id, r.kind, r.title
    FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS wanted(id, n)
    JOIN public.records r ON r.organization_id = ${organizationId}::uuid AND r.id = wanted.id
    WHERE r.site_id IS NOT NULL
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
    ORDER BY wanted.n`);
  return Object.freeze(rows.map((r) => Object.freeze({ id: r.id, kind: r.kind, title: r.title })));
}
