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
import { publishedOn } from "./oai.js";
import { sql } from "./sql.js";

/** The most scans one item's page lists. */
export const MAX_ITEM_SCANS = 50;

function bad(): never {
  throw new RangeError("Not an organization, site or record ID.");
}

/**
 * The published digital assets on the site that represent `recordId`, in
 * the order staff set (S-878, D-950: `scan_order`, which the Omeka import
 * fills with Omeka's), then the rest in title order (so "-1" to "-6" read
 * in order), then by when they were made.
 * "On the site" is `record_public_on_site`: the site's own scans, and since
 * S-230 (D-486) the scans that ride along with an item shown there from
 * another site of the organization (or a scan shown there itself).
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
    LEFT JOIN public.scan_order o
      ON o.organization_id = r.organization_id AND o.scan_id = r.id
         AND o.item_id = r.represents_id
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.represents_id = ${recordId}::uuid
      AND r.kind = 'digital_asset'
      AND public.record_public_on_site(r, ${siteId}::uuid)
    ORDER BY o.position NULLS LAST, r.title COLLATE "C", r.created_at, r.id
    LIMIT ${limit}`);
  return rows.map((row) => row.id).filter((id): id is RecordId => isRecordId(id));
}

/**
 * The first published scan of each of several records (S-427), in one
 * query: what `listScanCandidates` lists first for each, for a page of a
 * unit's parts. Candidates only, as there: the caller reads each through the
 * public reader before showing anything of it.
 */
export async function listFirstScanCandidates(
  db: Queryable,
  organizationId: string,
  siteId: string,
  recordIds: readonly string[],
): Promise<Map<RecordId, RecordId>> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const wanted = [...new Set(recordIds.filter((id) => isRecordId(id)))];
  if (wanted.length === 0 || wanted.length > 200) return new Map();
  const rows = await db.rows<{ of: string; id: string }>(sql`
    SELECT DISTINCT ON (r.represents_id) r.represents_id::text AS of, r.id::text AS id
    FROM public.records r
    LEFT JOIN public.scan_order o
      ON o.organization_id = r.organization_id AND o.scan_id = r.id
         AND o.item_id = r.represents_id
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.represents_id = ANY(${wanted}::uuid[])
      AND r.kind = 'digital_asset'
      AND public.record_public_on_site(r, ${siteId}::uuid)
    ORDER BY r.represents_id, o.position NULLS LAST, r.title COLLATE "C", r.created_at, r.id`);
  const found = new Map<RecordId, RecordId>();
  for (const row of rows) {
    if (isRecordId(row.of) && isRecordId(row.id)) found.set(row.of, row.id);
  }
  return found;
}

/** The record a digital asset represents, when it is published on the site, or shown there (S-1561). */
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
      AND ${publishedOn(sql`${siteId}::uuid`)}`);
  const id = rows[0]?.id;
  return id !== undefined && isRecordId(id) ? id : undefined;
}

/** The most collections a Collections block lists (S-370). */
export const MAX_SITE_COLLECTIONS = 150;
/** The most records below a collection looked at for its card's picture (S-370). */
export const MAX_COLLECTION_PICTURE_TRIES = 3;

/**
 * The site's published top-level collections and fonds (S-370: the
 * Collections block), by title: archival units at level `collection` or
 * `fonds`, filed in nothing, published on the site. Candidates only, as
 * the rest of this file: the public page reads each through the public
 * reader before showing it.
 */
export async function listTopCollectionCandidates(
  db: Queryable,
  organizationId: string,
  siteId: string,
  limit: number = MAX_SITE_COLLECTIONS,
): Promise<RecordId[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SITE_COLLECTIONS) bad();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.site_id = ${siteId}::uuid
      AND r.kind = 'archival_unit'
      AND r.parent_id IS NULL
      AND r.level IN ('collection', 'fonds')
      AND r.workflow_state = 'published'
    ORDER BY lower(r.title), r.title, r.id
    LIMIT ${limit}`);
  return rows.map((row) => row.id).filter((id): id is RecordId => isRecordId(id));
}

/** The most people, groups and places whose names an exhibit's text is searched for (S-2450). */
export const MAX_SITE_NAMES = 5_000;

/**
 * The people, groups and places published on the site, by the names the
 * catalog gives them (S-2450). Candidates only, as the rest of this file:
 * the public page asks the public reader about each before it names one.
 */
export async function listNamedCandidates(
  db: Queryable,
  organizationId: string,
  siteId: string,
): Promise<
  readonly {
    readonly id: string;
    readonly kind: string;
    readonly title: string;
    readonly agentType: string | null;
  }[]
> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  return db.rows(sql`
    SELECT r.id::text AS id, r.kind::text AS kind, r.title, r.agent_type::text AS "agentType"
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.site_id = ${siteId}::uuid
      AND r.kind IN ('agent', 'place')
      AND r.workflow_state = 'published'
    ORDER BY r.id
    LIMIT ${MAX_SITE_NAMES}`);
}

/**
 * A few published records filed directly in `recordId` on the site, by
 * title (S-370): where a collection's card looks for a picture when the
 * collection has none of its own. Candidates only.
 */
export async function listCollectionPictureCandidates(
  db: Queryable,
  organizationId: string,
  siteId: string,
  recordId: string,
  limit: number = MAX_COLLECTION_PICTURE_TRIES,
): Promise<RecordId[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) bad();
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COLLECTION_PICTURE_TRIES) bad();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.parent_id = ${recordId}::uuid
      AND r.site_id = ${siteId}::uuid
      AND r.workflow_state = 'published'
    ORDER BY lower(r.title), r.title, r.id
    LIMIT ${limit}`);
  return rows.map((row) => row.id).filter((id): id is RecordId => isRecordId(id));
}
