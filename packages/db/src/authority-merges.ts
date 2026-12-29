/**
 * Merges of authorities, kept for undo (T-138d1, D-315; migration 0326).
 * The service decides who may merge and writes the records; this module
 * finds every record of the organization that links to an authority, and
 * keeps and reads the merge rows. STAFF ONLY.
 */
import {
  isOrganizationId,
  isRecordId,
  type OrganizationId,
  type RecordId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export { AUTHORITY_MERGE_TABLE_PRIVILEGES } from "./roles.js";

/** The most records a merge moves links on; more is refused (too much for one request). */
export const MAX_MERGE_LINKERS = 500;

/**
 * Every record of the organization, on any site, whose fields link to
 * `recordId` (a `record_link` or a place's `recordId`), but `except`, by ID; at most
 * `MAX_MERGE_LINKERS + 1`, so the caller can tell there are too many.
 * Locks nothing; the service locks each record as it writes it.
 */
export async function recordsLinkingAnywhere(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  except?: RecordId,
): Promise<readonly RecordId[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isRecordId(recordId)) throw new TypeError("Not a record ID.");
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id <> ${recordId}::uuid
      AND (${except ?? null}::uuid IS NULL OR r.id <> ${except ?? null}::uuid)
      AND jsonb_path_exists(r.fields, '$.** ? (@.recordId == $id)',
                            jsonb_build_object('id', ${recordId}::text))
    ORDER BY r.id
    LIMIT ${MAX_MERGE_LINKERS + 1}::integer`);
  return Object.freeze(
    rows.map((r) => {
      if (!isRecordId(r.id)) throw new Error("A stored record ID doesn't read as one.");
      return r.id;
    }),
  );
}

/**
 * Whether an exhibition names `recordId` as a curator (S-275). Exhibitions
 * keep their curators by record ID in their own table (D-316), not as links
 * in fields, so a merge can't move them: the service refuses while one is
 * named. Locks the record's row FOR UPDATE, so no exhibition can name it
 * until the transaction ends. Names no exhibition.
 */
export async function namedAsCurator(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<boolean> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isRecordId(recordId)) throw new TypeError("Not a record ID.");
  // The record's row FOR UPDATE first: an exhibition naming it as a curator
  // takes a KEY SHARE lock on it (the foreign key), so none can be saved
  // naming it until the merge ends.
  await db.rows(sql`
    SELECT 1 FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ${recordId}::uuid
    FOR UPDATE`);
  const rows = await db.rows<{ one: number }>(sql`
    SELECT 1 AS one FROM public.exhibition_records
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
      AND role = 'curator'
    LIMIT 1`);
  return rows.length > 0;
}

/**
 * Whether anything other than a record's fields names `recordId` by its ID
 * (S-341): a loan's other party, an accession's source, a donor's contact
 * details, a condition check's checker, a scan of it, a membership, gift,
 * pledge, volunteer or volunteer hours (their person, or the event they
 * were logged for), a collection event's person, a storage place's holder,
 * an intake's owner or depositor, an exit's recipient or authoriser, a
 * deaccession's recipient, a use of the collection's people (S-616), a
 * rights record's party, a request for copies' requester, a copy's maker, or
 * a person tagged in a photo (S-1671). These keep their agent by ID in their own
 * tables, not as links in fields, so a merge can't move them: the service
 * refuses while one does, as for exhibition curators (S-275). Call after
 * `namedAsCurator`, which locks the record's row FOR UPDATE: each of these
 * but the deaccession's recipient holds a foreign key to it (KEY SHARE), so
 * none can be saved naming it until the merge ends; the service checks
 * again after the records are written. Names nothing it found.
 */
export async function namedOutsideFields(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<boolean> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isRecordId(recordId)) throw new TypeError("Not a record ID.");
  const org = organizationId;
  const id = recordId;
  const rows = await db.rows<{ named: boolean }>(sql`
    SELECT (
      EXISTS (SELECT 1 FROM public.loans
              WHERE organization_id = ${org}::uuid AND agent_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.accessions
                 WHERE organization_id = ${org}::uuid AND source_agent_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.memberships
                 WHERE organization_id = ${org}::uuid AND agent_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.gifts
                 WHERE organization_id = ${org}::uuid AND agent_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.pledges
                 WHERE organization_id = ${org}::uuid AND agent_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.volunteers
                 WHERE organization_id = ${org}::uuid AND agent_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.volunteer_hours
                 WHERE organization_id = ${org}::uuid
                   AND (agent_id = ${id}::uuid OR event_id = ${id}::uuid))
      OR EXISTS (SELECT 1 FROM public.collection_events
                 WHERE organization_id = ${org}::uuid AND agent_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.storage_locations
                 WHERE organization_id = ${org}::uuid AND agent_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.intake_records
                 WHERE organization_id = ${org}::uuid AND record_id = ${id}::uuid
                   AND role <> 'object')
      OR EXISTS (SELECT 1 FROM public.exit_records
                 WHERE organization_id = ${org}::uuid AND record_id = ${id}::uuid
                   AND role <> 'object')
      OR EXISTS (SELECT 1 FROM public.donor_contacts
                 WHERE organization_id = ${org}::uuid AND agent_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.condition_checks
                 WHERE organization_id = ${org}::uuid AND checker_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.records
                 WHERE organization_id = ${org}::uuid AND represents_id = ${id}::uuid)
      OR EXISTS (SELECT 1 FROM public.deaccessions
                 WHERE organization_id = ${org}::uuid
                   AND definition #>> '{disposal,recipientId}' = ${id}::text)
      OR EXISTS (SELECT 1 FROM public.collection_uses
                 WHERE organization_id = ${org}::uuid AND ${id}::uuid = ANY (people))
      -- Rights records, requests for copies and copies' own details keep every
      -- version: only the one in force counts (S-1951). Changing it to name
      -- the kept record is what the refusal asks for, and an older version
      -- stays true, as the merged record stays.
      OR EXISTS (SELECT 1 FROM public.rights_records v
                 WHERE v.organization_id = ${org}::uuid AND v.party_id = ${id}::uuid
                   AND NOT EXISTS (SELECT 1 FROM public.rights_records n
                                   WHERE n.organization_id = v.organization_id AND n.id = v.id
                                     AND n.version > v.version))
      OR EXISTS (SELECT 1 FROM public.reproduction_request_records v
                 WHERE v.organization_id = ${org}::uuid AND v.record_id = ${id}::uuid
                   AND NOT EXISTS (SELECT 1 FROM public.reproduction_requests n
                                   WHERE n.organization_id = v.organization_id
                                     AND n.id = v.request_id AND n.version > v.version))
      OR EXISTS (SELECT 1 FROM public.reproduction_details v
                 WHERE v.organization_id = ${org}::uuid
                   AND v.definition ->> 'makerId' = ${id}::text
                   AND NOT EXISTS (SELECT 1 FROM public.reproduction_details n
                                   WHERE n.organization_id = v.organization_id
                                     AND n.record_id = v.record_id AND n.version > v.version))
      OR EXISTS (SELECT 1 FROM public.photo_tags
                 WHERE organization_id = ${org}::uuid AND person_id = ${id}::uuid)
    ) AS named`);
  return rows[0]?.named === true;
}

export interface MergeChange {
  readonly recordId: RecordId;
  /** The version the merge wrote. */
  readonly version: number;
}

export interface StoredMerge {
  readonly id: string;
  readonly keptId: RecordId;
  readonly mergedId: RecordId;
  readonly mergedBy: string;
  readonly mergedAt: string;
  readonly changes: readonly MergeChange[];
  readonly undoneAt: string | null;
}

export async function insertMerge(
  db: Queryable,
  merge: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly keptId: RecordId;
    readonly mergedId: RecordId;
    readonly mergedBy: UserId;
    readonly changes: readonly MergeChange[];
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.authority_merges
      (organization_id, id, kept_id, merged_id, merged_by, changes)
    VALUES (${merge.organizationId}::uuid, ${merge.id}::uuid, ${merge.keptId}::uuid,
            ${merge.mergedId}::uuid, ${merge.mergedBy}::uuid,
            ${JSON.stringify(merge.changes)}::jsonb)`);
}

function readChanges(value: unknown): MergeChange[] {
  if (!Array.isArray(value)) throw new Error("A stored merge doesn't read as one.");
  return value.map((c: unknown) => {
    const o = c as { recordId?: unknown; version?: unknown };
    if (!isRecordId(o.recordId) || typeof o.version !== "number" || !Number.isInteger(o.version)) {
      throw new Error("A stored merge doesn't read as one.");
    }
    return Object.freeze({ recordId: o.recordId, version: o.version });
  });
}

/** One merge of the organization, locked FOR UPDATE when asked (an undo). */
export async function readMerge(
  db: Queryable,
  organizationId: OrganizationId,
  mergeId: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredMerge | undefined> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(mergeId)) {
    return undefined;
  }
  const [row] = await db.rows<{
    id: string;
    kept_id: string;
    merged_id: string;
    merged_by: string;
    merged_at: string;
    changes: unknown;
    undone_at: string | null;
  }>(
    options.lock === true
      ? sql`SELECT id::text, kept_id::text, merged_id::text, merged_by::text, to_char(merged_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS merged_at, changes, to_char(undone_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS undone_at
            FROM public.authority_merges
            WHERE organization_id = ${organizationId}::uuid AND id = ${mergeId}::uuid FOR UPDATE`
      : sql`SELECT id::text, kept_id::text, merged_id::text, merged_by::text, to_char(merged_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS merged_at, changes, to_char(undone_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS undone_at
            FROM public.authority_merges
            WHERE organization_id = ${organizationId}::uuid AND id = ${mergeId}::uuid`,
  );
  if (row === undefined) return undefined;
  if (!isRecordId(row.kept_id) || !isRecordId(row.merged_id)) {
    throw new Error("A stored merge doesn't read as one.");
  }
  return Object.freeze({
    id: row.id,
    keptId: row.kept_id,
    mergedId: row.merged_id,
    mergedBy: row.merged_by,
    mergedAt: row.merged_at,
    changes: Object.freeze(readChanges(row.changes)),
    undoneAt: row.undone_at,
  });
}

export async function markMergeUndone(
  db: Queryable,
  organizationId: OrganizationId,
  mergeId: string,
  undoneBy: UserId,
): Promise<void> {
  await db.execute(sql`
    UPDATE public.authority_merges SET undone_by = ${undoneBy}::uuid, undone_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${mergeId}::uuid AND undone_at IS NULL`);
}
