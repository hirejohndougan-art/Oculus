/**
 * Which scans (digital assets) belong to an item, and which item a scan
 * belongs to, for the public pages (S-182, T-119): an object's or archival
 * unit's page shows its scans' pictures, and a scan's page names its item.
 *
 * These run on the server's **staff** connection, as the browse list and
 * OAI-PMH's lists do (D-095, D-105): they only list candidate IDs. Nothing
 * here leaves the server as it is: the public routes read every candidate
 * again through the public reader (`public_record_files`,
 * `readPublicRecord`) and show only what comes back, so a scan or item that
 * public output holds back is never shown or named.
 */
import { isOrganizationId, isRecordId, isSiteId, type RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most scans one item's page lists. */
export const MAX_ITEM_SCANS = 50;

function bad(): never {
  throw new RangeError("Not an organization, site or record ID.");
}

/**
 * The published digital assets on the site that represent `recordId`, in
 * title order (so "-1" to "-6" read in order), then by when they were made.
 */
export async function listScanCandidates(
  db: Queryable,
  organizationId: string,
  siteId: string,
  recordId: string,
  limit: number = MAX_ITEM_SCANS,
): Promise<RecordId[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) bad();
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ITEM_SCANS) bad();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.represents_id = ${recordId}::uuid
      AND r.kind = 'digital_asset'
      AND r.workflow_state = 'published'
      AND r.site_id = ${siteId}::uuid
    ORDER BY r.title COLLATE "C", r.created_at, r.id
    LIMIT ${limit}`);
  return rows.map((row) => row.id).filter((id): id is RecordId => isRecordId(id));
}

/** The record a digital asset represents, when it is published on the same site. */
export async function representedCandidate(
  db: Queryable,
  organizationId: string,
  siteId: string,
  recordId: string,
): Promise<RecordId | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) bad();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT p.id::text AS id
    FROM public.records r
    JOIN public.records p ON p.organization_id = r.organization_id AND p.id = r.represents_id
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.id = ${recordId}::uuid
      AND r.kind = 'digital_asset'
      AND p.workflow_state = 'published'
      AND p.site_id = ${siteId}::uuid`);
  const id = rows[0]?.id;
  return id !== undefined && isRecordId(id) ? id : undefined;
}
