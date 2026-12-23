/**
 * Rights records in storage (S-629, D-710; migration 0720). Nothing here
 * decides who may do what: the service does. Every read names one
 * organization. Loaded through `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { RightsRecord } from "@oculus/core/rights-records";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most rights records one listing reads, the soonest to end first. */
export const MAX_RIGHTS_LISTED = 1_000;
/** The most versions of one read, the newest first. */
export const MAX_RIGHTS_VERSIONS = 500;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export interface StoredRightsRecord {
  readonly id: string;
  readonly siteId: string;
  readonly version: number;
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

const COLUMNS = sql`r.id::text AS id, r.site_id::text AS site_id, r.version, r.definition,
  u.display_name AS saved_by, to_char(r.recorded_at AT TIME ZONE 'UTC', ${ISO}) AS saved_at`;

const stored = (r: Row): StoredRightsRecord =>
  Object.freeze({
    id: r.id,
    siteId: r.site_id,
    version: r.version,
    definition: r.definition,
    savedBy: r.saved_by,
    savedAt: r.saved_at,
  });

/** Saves a rights record's next version with the records it names; false when someone saved it first. */
export async function insertRightsRecord(
  db: Queryable,
  organizationId: OrganizationId,
  rights: {
    readonly id: string;
    readonly siteId: string;
    readonly version: number;
    readonly definition: RightsRecord;
  },
  actor: string,
): Promise<boolean> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  // One save of a rights record at a time, so the version read is the last one.
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${rights.id}::text, 720))`);
  const [last] = await db.rows<{ version: number }>(sql`
    SELECT coalesce(max(version), 0) AS version FROM public.rights_records
    WHERE organization_id = ${organizationId}::uuid AND id = ${rights.id}::uuid`);
  if (last?.version !== rights.version - 1) return false;
  await db.execute(sql`
    INSERT INTO public.rights_records
      (organization_id, id, version, site_id, party_id, definition, recorded_by)
    VALUES (${organizationId}::uuid, ${rights.id}::uuid, ${rights.version}::integer,
      ${rights.siteId}::uuid, ${rights.definition.partyId}::uuid,
      ${JSON.stringify(rights.definition)}::jsonb, ${actor}::uuid)`);
  await db.execute(sql`
    INSERT INTO public.rights_record_objects (organization_id, rights_id, version, record_id)
    SELECT ${organizationId}::uuid, ${rights.id}::uuid, ${rights.version}::integer, o
    FROM unnest(${[...rights.definition.objects]}::uuid[]) AS o`);
  return true;
}

/** A rights record's saved versions, the newest (the record) first; none when there is no such one. */
export async function readRightsVersions(
  db: Queryable,
  organizationId: OrganizationId,
  rightsId: string,
): Promise<readonly StoredRightsRecord[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(rightsId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.rights_records r JOIN public.users u ON u.id = r.recorded_by
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${rightsId}::uuid
    ORDER BY r.version DESC LIMIT ${MAX_RIGHTS_VERSIONS}::integer`);
  return Object.freeze(rows.map(stored));
}

/**
 * Rights records as they now stand, of `sites`, naming any of `recordIds` now, or of
 * `ids`: the soonest to end first, those with no end last. `active`: only
 * those in force with a last day (what reminders look at).
 */
export async function listRightsRecords(
  db: Queryable,
  organizationId: OrganizationId,
  filter: {
    readonly sites: "all" | readonly string[];
    readonly recordIds?: readonly string[];
    readonly ids?: readonly string[];
    readonly active?: boolean;
  },
): Promise<readonly StoredRightsRecord[]> {
  const { sites, recordIds } = filter;
  const ids = filter.ids?.filter((i) => isRecordId(i));
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  if (sites !== "all" && (sites.length === 0 || !sites.every((s) => isRecordId(s)))) {
    return Object.freeze([]);
  }
  if (recordIds !== undefined && !recordIds.every((r) => isRecordId(r))) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS}
    FROM (
      SELECT DISTINCT ON (id) * FROM public.rights_records
      WHERE organization_id = ${organizationId}::uuid
        AND (${sites === "all"}::boolean
             OR site_id = ANY (${sites === "all" ? [] : [...sites]}::uuid[]))
        AND (${ids === undefined}::boolean OR id = ANY (${[...(ids ?? [])]}::uuid[]))
      ORDER BY id, version DESC) r
    JOIN public.users u ON u.id = r.recorded_by
    WHERE (${recordIds === undefined}::boolean OR EXISTS (
        SELECT 1 FROM public.rights_record_objects o
        WHERE o.organization_id = r.organization_id AND o.rights_id = r.id
          AND o.version = r.version AND o.record_id = ANY (${[...(recordIds ?? [])]}::uuid[])))
      AND (${filter.active !== true}::boolean
           OR (r.definition ->> 'status' = 'active' AND r.definition ->> 'endsOn' IS NOT NULL))
    ORDER BY r.definition ->> 'endsOn' NULLS LAST, r.id
    LIMIT ${MAX_RIGHTS_LISTED}::integer`);
  return Object.freeze(rows.map(stored));
}
