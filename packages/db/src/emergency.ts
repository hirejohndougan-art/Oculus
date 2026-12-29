/**
 * Emergency plans and salvage priorities in storage (S-627, D-672; migration
 * 0682). Nothing here decides who may do what: the service does. Every read
 * names one organization. Loaded through `@oculus/db/on-demand`, never at
 * start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { EmergencyPlan, Salvage, SalvagePriority } from "@oculus/core/emergency";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most records one salvage list reads, the most urgent first. */
export const MAX_SALVAGE_RECORDS = 5_000;
/** The most versions of a plan one reading lists, the newest first. */
export const MAX_PLAN_VERSIONS = 200;

export interface StoredPlan {
  /** What it says; null for a version that isn't the newest. */
  readonly definition: unknown;
  readonly version: number;
  /** The name of who saved it. */
  readonly savedBy: string;
  readonly savedAt: string;
}

/**
 * A site's saved plans, the newest (the plan) first, and only that one with
 * what it says (S-1977): the rest are read for who saved them and when.
 */
export async function readEmergencyPlans(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<readonly StoredPlan[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(siteId)) return Object.freeze([]);
  const rows = await db.rows<{
    definition: unknown;
    version: number;
    saved_by: string;
    saved_at: string;
  }>(sql`
    SELECT CASE WHEN p.version = max(p.version) OVER () THEN p.definition END AS definition,
      p.version, u.display_name AS saved_by,
      to_char(p.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.emergency_plans p JOIN public.users u ON u.id = p.recorded_by
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
    ORDER BY p.version DESC LIMIT ${MAX_PLAN_VERSIONS}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        definition: r.definition,
        version: r.version,
        savedBy: r.saved_by,
        savedAt: r.saved_at,
      }),
    ),
  );
}

/** Saves the plan's next version; false when someone saved that version first. */
export async function insertEmergencyPlan(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  version: number,
  plan: EmergencyPlan,
  actor: string,
): Promise<boolean> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const rows = await db.rows(sql`
    INSERT INTO public.emergency_plans (organization_id, site_id, version, definition, recorded_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${version}::integer,
      ${JSON.stringify(plan)}::jsonb, ${actor}::uuid)
    ON CONFLICT DO NOTHING
    RETURNING version`);
  return rows.length === 1;
}

/** What a priority is on. */
export type SalvageTarget = { readonly recordId: string } | { readonly locationId: string };

/** One record's or place's salvage priority; none is `{ priority: null, note: "" }`. */
export async function readSalvage(
  db: Queryable,
  organizationId: OrganizationId,
  target: SalvageTarget,
): Promise<Salvage> {
  const id = "recordId" in target ? target.recordId : target.locationId;
  const none = Object.freeze({ priority: null, note: "" });
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return none;
  const [row] = await db.rows<{ priority: SalvagePriority; note: string }>(sql`
    SELECT priority, note FROM public.salvage_priorities
    WHERE organization_id = ${organizationId}::uuid AND target_id = ${id}::uuid`);
  return row === undefined ? none : Object.freeze({ priority: row.priority, note: row.note });
}

/** Sets a priority, or takes it away (`priority` null). */
export async function writeSalvage(
  db: Queryable,
  organizationId: OrganizationId,
  target: SalvageTarget,
  salvage: Salvage,
  actor: string,
): Promise<void> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const recordId = "recordId" in target ? target.recordId : null;
  const locationId = "locationId" in target ? target.locationId : null;
  if (salvage.priority === null) {
    await db.execute(sql`
      DELETE FROM public.salvage_priorities
      WHERE organization_id = ${organizationId}::uuid
        AND target_id = ${recordId ?? locationId}::uuid`);
    return;
  }
  await db.execute(sql`
    INSERT INTO public.salvage_priorities
      (organization_id, record_id, location_id, priority, note, set_by)
    VALUES (${organizationId}::uuid, ${recordId}::uuid, ${locationId}::uuid,
      ${salvage.priority}::smallint, ${salvage.note}, ${actor}::uuid)
    ON CONFLICT (organization_id, target_id) DO UPDATE
    SET priority = excluded.priority, note = excluded.note, set_by = excluded.set_by,
        set_at = clock_timestamp()`);
}

export interface SalvageRecord {
  readonly recordId: string;
  readonly title: string;
  readonly number: string;
  readonly priority: SalvagePriority;
  readonly note: string;
  readonly hazards: string;
  readonly handling: string;
}

/** A site's records with a salvage priority, the most urgent first. */
export async function listSalvageRecords(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<{ readonly records: readonly SalvageRecord[]; readonly more: boolean }> {
  if (!isOrganizationId(organizationId) || !isRecordId(siteId)) {
    return Object.freeze({ records: Object.freeze([]), more: false });
  }
  const rows = await db.rows<{
    record_id: string;
    title: string;
    number: string | null;
    priority: SalvagePriority;
    note: string;
    hazards: string | null;
    handling: string | null;
  }>(sql`
    SELECT r.id::text AS record_id, r.title, i.value AS number, s.priority, s.note,
      n.hazards, n.handling
    FROM public.salvage_priorities s
    JOIN public.records r ON r.organization_id = s.organization_id AND r.id = s.record_id
    LEFT JOIN public.record_identifiers i
      ON i.organization_id = r.organization_id AND i.record_id = r.id AND i.is_primary
    LEFT JOIN LATERAL (
      SELECT c.hazards, c.handling FROM public.record_care_needs c
      WHERE c.organization_id = r.organization_id AND c.record_id = r.id
      ORDER BY c.version DESC LIMIT 1) n ON true
    WHERE s.organization_id = ${organizationId}::uuid AND r.site_id = ${siteId}::uuid
    ORDER BY s.priority, r.title, r.id
    LIMIT ${MAX_SALVAGE_RECORDS + 1}::integer`);
  return Object.freeze({
    records: Object.freeze(
      rows.slice(0, MAX_SALVAGE_RECORDS).map((r) =>
        Object.freeze({
          recordId: r.record_id,
          title: r.title,
          number: r.number ?? "",
          priority: r.priority,
          note: r.note,
          hazards: r.hazards ?? "",
          handling: r.handling ?? "",
        }),
      ),
    ),
    more: rows.length > MAX_SALVAGE_RECORDS,
  });
}

/** Every storage place's priority in the organization, by place. */
export async function readPlaceSalvage(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<ReadonlyMap<string, Salvage>> {
  if (!isOrganizationId(organizationId)) return new Map();
  const rows = await db.rows<{ id: string; priority: SalvagePriority; note: string }>(sql`
    SELECT location_id::text AS id, priority, note FROM public.salvage_priorities
    WHERE organization_id = ${organizationId}::uuid AND location_id IS NOT NULL`);
  return new Map(rows.map((r) => [r.id, Object.freeze({ priority: r.priority, note: r.note })]));
}
