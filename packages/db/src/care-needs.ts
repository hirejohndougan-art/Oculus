/**
 * What records need, and their next condition checks, in storage (S-632,
 * D-671; migration 0681). Nothing here decides who may do what: the service
 * does. Every read names one organization. Loaded through
 * `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import { CARE_SOON_DAYS, type CareNeeds } from "@oculus/core/care-tasks";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most planned checks one listing reads, the soonest first. */
export const MAX_PLANNED_CHECKS = 2_000;
/** The most versions one record's change log reads, the newest first. */
export const MAX_CARE_NEEDS_VERSIONS = 200;

export interface StoredCareNeeds extends CareNeeds {
  readonly version: number;
  readonly savedBy: string;
  readonly savedAt: string;
}

interface Row {
  version: number;
  hazards: string;
  handling: string;
  packing: string;
  storage: string;
  display: string;
  next_check_on: string | null;
  saved_by: string;
  saved_at: string;
}

/** Every saved version of what a record needs, the newest (the current one) first. */
export async function readCareNeeds(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<readonly StoredCareNeeds[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT n.version, n.hazards, n.handling, n.packing, n.storage, n.display,
      to_char(n.next_check_on, 'YYYY-MM-DD') AS next_check_on, u.display_name AS saved_by,
      to_char(n.saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.record_care_needs n JOIN public.users u ON u.id = n.saved_by
    WHERE n.organization_id = ${organizationId}::uuid AND n.record_id = ${recordId}::uuid
    ORDER BY n.version DESC
    LIMIT ${MAX_CARE_NEEDS_VERSIONS}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        version: r.version,
        hazards: r.hazards,
        handling: r.handling,
        packing: r.packing,
        storage: r.storage,
        display: r.display,
        nextCheckOn: r.next_check_on,
        savedBy: r.saved_by,
        savedAt: r.saved_at,
      }),
    ),
  );
}

/** Saves the next version; false when someone saved that version first. */
export async function insertCareNeeds(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
  version: number,
  needs: CareNeeds,
  actor: string,
): Promise<boolean> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const rows = await db.rows(sql`
    INSERT INTO public.record_care_needs (organization_id, record_id, version, hazards, handling,
      packing, storage, display, next_check_on, saved_by)
    VALUES (${organizationId}::uuid, ${recordId}::uuid, ${version}::integer, ${needs.hazards},
      ${needs.handling}, ${needs.packing}, ${needs.storage}, ${needs.display},
      ${needs.nextCheckOn}::date, ${actor}::uuid)
    ON CONFLICT DO NOTHING
    RETURNING version`);
  return rows.length === 1;
}

/** The day of a record's latest condition check, or null. */
export async function lastConditionCheckOn(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<string | null> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return null;
  const [row] = await db.rows<{ on: string | null }>(sql`
    SELECT max(definition ->> 'checkedOn') AS on FROM public.condition_checks
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  return row?.on ?? null;
}

export interface PlannedCheck {
  readonly recordId: string;
  readonly title: string;
  readonly siteId: string | null;
  readonly nextCheckOn: string;
  readonly lastCheckOn: string | null;
}

/**
 * The records whose planned condition check hasn't been made, the soonest
 * first: of `sites`, planned on or before `dueBy` when given, or only
 * `recordIds`. A check made within two weeks before the planned day, or
 * after it, is the planned one (core's `checkCountsFrom`).
 */
export async function listPlannedChecks(
  db: Queryable,
  organizationId: OrganizationId,
  filter: {
    readonly sites: "all" | readonly string[];
    readonly dueBy?: string;
    readonly recordIds?: readonly string[];
  },
): Promise<readonly PlannedCheck[]> {
  const { sites, dueBy, recordIds } = filter;
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  if (sites !== "all" && (sites.length === 0 || !sites.every((s) => isRecordId(s)))) {
    return Object.freeze([]);
  }
  const rows = await db.rows<{
    record_id: string;
    title: string;
    site_id: string | null;
    next_check_on: string;
    last_check_on: string | null;
  }>(sql`
    SELECT n.record_id::text AS record_id, r.title, r.site_id::text AS site_id,
      to_char(n.next_check_on, 'YYYY-MM-DD') AS next_check_on, c.last_check_on
    FROM (
      SELECT DISTINCT ON (record_id) record_id, next_check_on
      FROM public.record_care_needs
      WHERE organization_id = ${organizationId}::uuid
        AND (${recordIds === undefined}::boolean
             OR record_id = ANY (${[...(recordIds ?? [])].filter((i) => isRecordId(i))}::uuid[]))
      ORDER BY record_id, version DESC) n
    JOIN public.records r ON r.organization_id = ${organizationId}::uuid AND r.id = n.record_id
    LEFT JOIN LATERAL (
      SELECT max(k.definition ->> 'checkedOn') AS last_check_on FROM public.condition_checks k
      WHERE k.organization_id = ${organizationId}::uuid AND k.record_id = n.record_id) c ON true
    WHERE n.next_check_on IS NOT NULL
      AND (${sites === "all"}::boolean
           OR r.site_id = ANY (${sites === "all" ? [] : [...sites]}::uuid[]))
      AND (${dueBy ?? null}::date IS NULL OR n.next_check_on <= ${dueBy ?? null}::date)
      AND (c.last_check_on IS NULL
           OR c.last_check_on < to_char(n.next_check_on - ${CARE_SOON_DAYS}::integer, 'YYYY-MM-DD'))
    ORDER BY n.next_check_on, r.title, n.record_id
    LIMIT ${MAX_PLANNED_CHECKS}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.record_id,
        title: r.title,
        siteId: r.site_id,
        nextCheckOn: r.next_check_on,
        lastCheckOn: r.last_check_on,
      }),
    ),
  );
}
