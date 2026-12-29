/**
 * Damage and loss incidents in storage (S-628, D-673; migration 0683).
 * Nothing here decides who may do what: the service does. Every read names
 * one organization. Loaded through `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { Incident } from "@oculus/core/incidents";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most incidents one listing reads, the latest first. */
export const MAX_INCIDENTS_LISTED = 1_000;
/** The most versions of one incident read, the newest first. */
export const MAX_INCIDENT_VERSIONS = 500;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export interface StoredIncident {
  readonly id: string;
  readonly siteId: string;
  readonly version: number;
  /** What it says; null for a version that isn't the newest (`readIncidentVersions`). */
  readonly definition: unknown;
  /** The name of who saved this version. */
  readonly savedBy: string;
  readonly savedAt: string;
}

interface Row {
  id: string;
  site_id: string;
  version: number;
  definition: unknown;
  saved_by: string;
  saved_at: string;
}

const COLUMNS = sql`i.id::text AS id, i.site_id::text AS site_id, i.version, u.display_name AS saved_by, to_char(i.recorded_at AT TIME ZONE 'UTC', ${ISO}) AS saved_at`;

const stored = (r: Row): StoredIncident =>
  Object.freeze({
    id: r.id,
    siteId: r.site_id,
    version: r.version,
    definition: r.definition,
    savedBy: r.saved_by,
    savedAt: r.saved_at,
  });

/** Saves an incident's next version with the records it names; false when someone saved it first. */
export async function insertIncident(
  db: Queryable,
  organizationId: OrganizationId,
  incident: {
    readonly id: string;
    readonly siteId: string;
    readonly version: number;
    readonly definition: Incident;
  },
  actor: string,
): Promise<boolean> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  // One save of an incident at a time, so the version read is the last one.
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${incident.id}::text, 683))`);
  const [last] = await db.rows<{ version: number }>(sql`
    SELECT coalesce(max(version), 0) AS version FROM public.incidents
    WHERE organization_id = ${organizationId}::uuid AND id = ${incident.id}::uuid`);
  if (last?.version !== incident.version - 1) return false;
  await db.execute(sql`
    INSERT INTO public.incidents (organization_id, id, version, site_id, definition, recorded_by)
    VALUES (${organizationId}::uuid, ${incident.id}::uuid, ${incident.version}::integer,
      ${incident.siteId}::uuid, ${JSON.stringify(incident.definition)}::jsonb, ${actor}::uuid)`);
  await db.execute(sql`
    INSERT INTO public.incident_objects (organization_id, incident_id, version, record_id)
    SELECT ${organizationId}::uuid, ${incident.id}::uuid, ${incident.version}::integer, o
    FROM unnest(${incident.definition.objects.map((o) => o.recordId)}::uuid[]) AS o`);
  return true;
}

/**
 * An incident's saved versions, the newest (the incident) first; none when
 * there is no such one. Only the newest comes with what it says: a change
 * log needs who and when, and hundreds of whole versions are megabytes (S-1977).
 */
export async function readIncidentVersions(
  db: Queryable,
  organizationId: OrganizationId,
  incidentId: string,
): Promise<readonly StoredIncident[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(incidentId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS},
      CASE WHEN i.version = max(i.version) OVER () THEN i.definition END AS definition
    FROM public.incidents i JOIN public.users u ON u.id = i.recorded_by
    WHERE i.organization_id = ${organizationId}::uuid AND i.id = ${incidentId}::uuid
    ORDER BY i.version DESC LIMIT ${MAX_INCIDENT_VERSIONS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** Incidents as they now stand, of `sites` or naming `recordId` now, the latest to happen first. */
export async function listIncidents(
  db: Queryable,
  organizationId: OrganizationId,
  filter: { readonly sites: "all" | readonly string[]; readonly recordId?: string },
): Promise<readonly StoredIncident[]> {
  const { sites, recordId } = filter;
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  if (sites !== "all" && (sites.length === 0 || !sites.every((s) => isRecordId(s)))) {
    return Object.freeze([]);
  }
  if (recordId !== undefined && !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS}, i.definition
    FROM (
      SELECT DISTINCT ON (id) * FROM public.incidents
      WHERE organization_id = ${organizationId}::uuid
        AND (${sites === "all"}::boolean
             OR site_id = ANY (${sites === "all" ? [] : [...sites]}::uuid[]))
      ORDER BY id, version DESC) i
    JOIN public.users u ON u.id = i.recorded_by
    WHERE ${recordId ?? null}::uuid IS NULL OR EXISTS (
      SELECT 1 FROM public.incident_objects o
      WHERE o.organization_id = i.organization_id AND o.incident_id = i.id
        AND o.version = i.version AND o.record_id = ${recordId ?? null}::uuid)
    ORDER BY i.definition ->> 'happenedOn' DESC, i.id
    LIMIT ${MAX_INCIDENTS_LISTED}::integer`);
  return Object.freeze(rows.map(stored));
}

export interface IncidentReportRow {
  readonly recordId: string;
  /** The condition check, as core wrote it (0119). */
  readonly check: unknown;
  readonly photos: readonly string[];
}

/** Ties a condition check made for an object of an incident to it, with its pictures. */
export async function insertIncidentReport(
  db: Queryable,
  organizationId: OrganizationId,
  report: {
    readonly incidentId: string;
    readonly conditionCheckId: string;
    readonly recordId: string;
    readonly photos: readonly string[];
  },
  actor: string,
): Promise<void> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    INSERT INTO public.incident_reports
      (organization_id, incident_id, condition_check_id, record_id, photos, recorded_by)
    VALUES (${organizationId}::uuid, ${report.incidentId}::uuid,
      ${report.conditionCheckId}::uuid, ${report.recordId}::uuid,
      ${[...report.photos]}::uuid[], ${actor}::uuid)`);
}

/** The condition reports made for an incident, in the order they were written. */
export async function readIncidentReports(
  db: Queryable,
  organizationId: OrganizationId,
  incidentId: string,
): Promise<readonly IncidentReportRow[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(incidentId)) return Object.freeze([]);
  const rows = await db.rows<{ record_id: string; check: unknown; photos: string[] }>(sql`
    SELECT p.record_id::text AS record_id, c.definition AS check, p.photos::text[] AS photos
    FROM public.incident_reports p
    JOIN public.condition_checks c
      ON c.organization_id = p.organization_id AND c.id = p.condition_check_id
    WHERE p.organization_id = ${organizationId}::uuid AND p.incident_id = ${incidentId}::uuid
    ORDER BY p.recorded_at, p.condition_check_id LIMIT 1000`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({ recordId: r.record_id, check: r.check, photos: Object.freeze(r.photos) }),
    ),
  );
}

export interface OpenLoanIn {
  readonly loanId: string;
  readonly number: string;
  readonly lender: string;
  /** Every record the loan names: who may be told of it is decided by them (D-196). */
  readonly recordIds: readonly string[];
}

/** The agreed loans in naming any of `recordIds`: whose things these are. */
export async function readLoansInOf(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
): Promise<readonly OpenLoanIn[]> {
  const ids = recordIds.filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || ids.length === 0) return Object.freeze([]);
  const rows = await db.rows<{ id: string; number: string; lender: string; records: string[] }>(sql`
    SELECT l.id::text AS id, l.definition ->> 'number' AS number, a.title AS lender,
      ARRAY(SELECT x.record_id::text FROM public.loan_records x
            WHERE x.organization_id = l.organization_id AND x.loan_id = l.id
            ORDER BY x.record_id) AS records
    FROM public.loans l
    JOIN public.records a ON a.organization_id = l.organization_id AND a.id = l.agent_id
    WHERE l.organization_id = ${organizationId}::uuid AND l.direction = 'in'
      AND l.definition ->> 'status' = 'agreed'
      AND EXISTS (SELECT 1 FROM public.loan_records r
                  WHERE r.organization_id = l.organization_id AND r.loan_id = l.id
                    AND r.record_id = ANY (${ids}::uuid[]))
    ORDER BY l.definition ->> 'number', l.id LIMIT 200`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({ loanId: r.id, number: r.number, lender: r.lender, recordIds: r.records }),
    ),
  );
}

/** What a description for the police is first filled from: a record's own fields and ID number. */
export async function readDescribedRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<
  { readonly title: string; readonly number: string; readonly fields: unknown } | undefined
> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return undefined;
  const [row] = await db.rows<{ title: string; number: string | null; fields: unknown }>(sql`
    SELECT r.title, i.value AS number, r.fields FROM public.records r
    LEFT JOIN public.record_identifiers i
      ON i.organization_id = r.organization_id AND i.record_id = r.id AND i.is_primary
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid`);
  return row === undefined
    ? undefined
    : Object.freeze({ title: row.title, number: row.number ?? "", fields: row.fields });
}
