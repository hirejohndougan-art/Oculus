/**
 * Saved reports (T-143b, D-326; migration 0327). The service checks the
 * definition and who may; this module stores and reads rows. STAFF ONLY.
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

/** The writer's privileges here (roles.ts). */
export const SAVED_REPORT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    saved_reports: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  });

/** At most this many saved reports are listed for one person. */
export const MAX_LISTED_REPORTS = 500;
/** At most this many reports one person keeps (fewer than are listed). */
export const MAX_OWN_REPORTS = 200;

/** How many reports the person owns in the organization. */
export async function countOwnReports(
  db: Queryable,
  organizationId: OrganizationId,
  ownerId: UserId,
): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.saved_reports
    WHERE organization_id = ${organizationId}::uuid AND owner_id = ${ownerId}::uuid`);
  return row?.n ?? 0;
}

export interface StoredReport {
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

function stored(row: Row): StoredReport {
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

const COLUMNS = sql`id::text, owner_id::text, shared_site_id::text, name, definition, version,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

/** The person's own reports, and those shared with any of `sites` (`"all"`: every site), by name. */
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
      AND (owner_id = ${ownerId}::uuid
           OR (shared_site_id IS NOT NULL
               AND (${all}::boolean OR shared_site_id = ANY(${all ? [] : [...sites]}::uuid[]))))
    ORDER BY lower(name), name, id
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

export async function insertSavedReport(
  db: Queryable,
  report: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly ownerId: UserId;
    readonly sharedSiteId: SiteId | null;
    readonly name: string;
    readonly definition: unknown;
  },
): Promise<StoredReport | undefined> {
  const [row] = await db.rows<Row>(sql`
    INSERT INTO public.saved_reports
      (organization_id, id, owner_id, shared_site_id, name, definition, version)
    VALUES (${report.organizationId}::uuid, ${report.id}::uuid, ${report.ownerId}::uuid,
            ${report.sharedSiteId}::uuid, ${report.name}, ${JSON.stringify(report.definition)}::jsonb, 1)
    ON CONFLICT (organization_id, id) DO NOTHING
    RETURNING ${COLUMNS}`);
  // Another save of the same new ID got there first: the caller says so.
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
