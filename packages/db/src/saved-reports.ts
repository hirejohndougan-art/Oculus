/**
 * Saved reports (T-143b, D-326; migration 0327). The service checks the
 * definition and who may; this module stores and reads rows. A report with no
 * owner is the organization's own (S-489, D-643; migration 0635). STAFF ONLY.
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

export { SAVED_REPORT_TABLE_PRIVILEGES } from "./roles.js";

/** At most this many saved reports are listed for one person, the organization's own first. */
export const MAX_LISTED_REPORTS = 700;
/** At most this many reports one person keeps (fewer than are listed). */
export const MAX_OWN_REPORTS = 200;
/** At most this many reports belong to the organization (S-489). */
export const MAX_ORGANIZATION_REPORTS = 200;

/** How many reports the person owns in the organization (`null`: how many are the organization's own). */
export async function countOwnReports(
  db: Queryable,
  organizationId: OrganizationId,
  ownerId: UserId | null,
): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.saved_reports
    WHERE organization_id = ${organizationId}::uuid
      AND owner_id IS NOT DISTINCT FROM ${ownerId}::uuid`);
  return row?.n ?? 0;
}

export interface StoredReport {
  readonly id: string;
  /** Whose it is; `null`: the organization's own (S-489). */
  readonly ownerId: string | null;
  readonly sharedSiteId: string | null;
  /** The collection profile's ready-made report it was added as (S-489), or `null`. */
  readonly starterKey: string | null;
  readonly name: string;
  readonly definition: unknown;
  readonly version: number;
  readonly updatedAt: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface Row {
  id: string;
  owner_id: string | null;
  shared_site_id: string | null;
  starter_key: string | null;
  name: string;
  definition: unknown;
  version: number;
  updated_at: string;
}

function stored(row: Row): StoredReport {
  return Object.freeze({
    id: row.id,
    ownerId: row.owner_id,
    sharedSiteId: row.shared_site_id,
    starterKey: row.starter_key,
    name: row.name,
    definition: row.definition,
    version: row.version,
    updatedAt: row.updated_at,
  });
}

const COLUMNS = sql`id::text, owner_id::text, shared_site_id::text, starter_key, name, definition, version,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

/**
 * The organization's own reports, then the person's and those shared with any
 * of `sites` (`"all"`: every site), each by name.
 */
export async function listSavedReports(
  db: Queryable,
  organizationId: OrganizationId,
  ownerId: UserId,
  sites: "all" | readonly SiteId[],
): Promise<readonly StoredReport[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (sites !== "all" && !sites.every((s) => isSiteId(s))) {
    throw new TypeError("Not a list of site IDs.");
  }
  const all = sites === "all";
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.saved_reports
    WHERE organization_id = ${organizationId}::uuid
      AND (owner_id IS NULL OR owner_id = ${ownerId}::uuid
           OR (shared_site_id IS NOT NULL
               AND (${all}::boolean OR shared_site_id = ANY(${all ? [] : [...sites]}::uuid[]))))
    ORDER BY (owner_id IS NOT NULL), lower(name), name, id
    LIMIT ${MAX_LISTED_REPORTS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** One report of the organization, locked FOR UPDATE when asked. */
export async function readSavedReport(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredReport | undefined> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!UUID.test(id)) return undefined;
  const [row] = await db.rows<Row>(
    options.lock === true
      ? sql`SELECT ${COLUMNS} FROM public.saved_reports
            WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`
      : sql`SELECT ${COLUMNS} FROM public.saved_reports
            WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`,
  );
  return row === undefined ? undefined : stored(row);
}

/** Whether the organization has the profile's ready-made report `starterKey`, whatever its name now (S-489). */
export async function hasStarterReport(
  db: Queryable,
  organizationId: OrganizationId,
  starterKey: string,
): Promise<boolean> {
  const rows = await db.rows(sql`
    SELECT 1 FROM public.saved_reports
    WHERE organization_id = ${organizationId}::uuid AND starter_key = ${starterKey}`);
  return rows.length > 0;
}

export async function insertSavedReport(
  db: Queryable,
  report: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly ownerId: UserId | null;
    readonly sharedSiteId: SiteId | null;
    /** Only for the organization's own report (S-489). */
    readonly starterKey?: string;
    readonly name: string;
    readonly definition: unknown;
  },
): Promise<StoredReport | undefined> {
  const [row] = await db.rows<Row>(sql`
    INSERT INTO public.saved_reports
      (organization_id, id, owner_id, shared_site_id, starter_key, name, definition, version)
    VALUES (${report.organizationId}::uuid, ${report.id}::uuid, ${report.ownerId}::uuid,
            ${report.sharedSiteId}::uuid, ${report.starterKey ?? null}::text, ${report.name},
            ${JSON.stringify(report.definition)}::jsonb, 1)
    ON CONFLICT DO NOTHING
    RETURNING ${COLUMNS}`);
  // Another save of the same new ID (or starter report) got there first: the caller says so.
  return row === undefined ? undefined : stored(row);
}

export async function updateSavedReport(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  change: {
    readonly sharedSiteId: SiteId | null;
    readonly name: string;
    readonly definition: unknown;
    readonly version: number;
  },
): Promise<StoredReport> {
  const [row] = await db.rows<Row>(sql`
    UPDATE public.saved_reports
    SET shared_site_id = ${change.sharedSiteId}::uuid, name = ${change.name},
        definition = ${JSON.stringify(change.definition)}::jsonb,
        version = ${change.version + 1}::integer, updated_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND version = ${change.version}::integer
    RETURNING ${COLUMNS}`);
  if (row === undefined) throw new Error("The report wasn't saved.");
  return stored(row);
}

export async function deleteSavedReport(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.saved_reports
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
}
