/**
 * Stored collection assessments (T-134, D-405): the rows of
 * `0432_collection_assessments.sql`. Core checks every assessment
 * (`@oculus/core/assessments`); who may do what is the service's
 * (packages/service `assessments.ts`). Insert only; every read names one
 * organization. Loaded on demand (`@oculus/db/on-demand`, S-188's start-up
 * budget).
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, type OrganizationId, type SiteId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most assessments one target's history reads (the newest). */
export const MAX_TARGET_ASSESSMENTS = 500;
/** The most targets one site report reads (each its current assessment). */
export const MAX_REPORT_TARGETS = 5_000;

export interface StoredAssessment {
  readonly definition: unknown;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

interface Row {
  definition: unknown;
  recorded_by: string;
  recorded_at: string;
}

const COLUMNS = sql`definition, recorded_by::text AS recorded_by,
  to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at`;

function stored(row: Row): StoredAssessment {
  return Object.freeze({
    definition: row.definition,
    recordedBy: row.recorded_by,
    recordedAt: row.recorded_at,
  });
}

/**
 * Writes one assessment (already checked by core, its target by the
 * service); a target deleted meanwhile is `missing_target`.
 */
export async function insertAssessment(
  db: Queryable,
  assessment: { readonly id: string; readonly organizationId: string },
  userId: string,
): Promise<
  | { readonly ok: true; readonly value: StoredAssessment }
  | { readonly ok: false; readonly code: "missing_target" }
> {
  try {
    const [row] = await db.rows<Row>(sql`
      INSERT INTO public.collection_assessments (organization_id, id, definition, recorded_by)
      VALUES (${assessment.organizationId}::uuid, ${assessment.id}::uuid,
              ${JSON.stringify(assessment)}::jsonb, ${userId}::uuid)
      RETURNING ${COLUMNS}`);
    if (row === undefined) throw new Error("the assessment was not saved");
    return { ok: true, value: stored(row) };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "23503"
    ) {
      return { ok: false, code: "missing_target" };
    }
    throw error;
  }
}

/** A target's assessments, the most recent first (at most `MAX_TARGET_ASSESSMENTS`). */
export async function readAssessments(
  db: Queryable,
  organizationId: OrganizationId,
  target: { readonly recordId: string } | { readonly containerId: string },
): Promise<readonly StoredAssessment[]> {
  const id = "recordId" in target ? target.recordId : target.containerId;
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return Object.freeze([]);
  const where =
    "recordId" in target ? sql`record_id = ${id}::uuid` : sql`location_id = ${id}::uuid`;
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.collection_assessments
    WHERE organization_id = ${organizationId}::uuid AND ${where}
    ORDER BY definition ->> 'on' DESC, recorded_at DESC, id
    LIMIT ${MAX_TARGET_ASSESSMENTS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** Whether a storage location is one of the organization's containers. */
export async function isContainer(
  db: Queryable,
  organizationId: OrganizationId,
  locationId: string,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(locationId)) return false;
  const [row] = await db.rows<{ found: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM public.storage_locations
      WHERE organization_id = ${organizationId}::uuid AND id = ${locationId}::uuid
        AND definition ->> 'container' = 'true') AS found`);
  return row?.found === true;
}

/** One record's current assessment for the site report. */
export interface CurrentAssessmentRow {
  readonly recordId: string;
  readonly title: string;
  readonly definition: unknown;
}

/**
 * The current (newest) assessment of every record whose home site is
 * `siteId`, at most `MAX_REPORT_TARGETS` (`more` says there were others),
 * by title. The caller has checked the person may view the site's whole
 * catalog. STAFF ONLY.
 */
export async function readSiteCurrentAssessments(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<{ readonly rows: readonly CurrentAssessmentRow[]; readonly more: boolean }> {
  if (!isOrganizationId(organizationId) || !isRecordId(siteId)) {
    return Object.freeze({ rows: Object.freeze([]), more: false });
  }
  // From the assessments, not the site's records: a site with many
  // records and few assessments reads only the assessed ones.
  const rows = await db.rows<{ record_id: string; title: string | null; definition: unknown }>(sql`
    SELECT record_id, title, definition FROM (
      SELECT DISTINCT ON (a.record_id) a.record_id::text AS record_id, r.title, a.definition
      FROM public.collection_assessments a
      JOIN public.records r ON r.organization_id = a.organization_id AND r.id = a.record_id
      WHERE a.organization_id = ${organizationId}::uuid AND a.record_id IS NOT NULL
        AND r.site_id = ${siteId}::uuid
      ORDER BY a.record_id, a.definition ->> 'on' DESC, a.recorded_at DESC, a.id) latest
    ORDER BY title, record_id
    LIMIT ${MAX_REPORT_TARGETS + 1}::integer`);
  return Object.freeze({
    rows: Object.freeze(
      rows
        .slice(0, MAX_REPORT_TARGETS)
        .map((r) =>
          Object.freeze({ recordId: r.record_id, title: r.title ?? "", definition: r.definition }),
        ),
    ),
    more: rows.length > MAX_REPORT_TARGETS,
  });
}
