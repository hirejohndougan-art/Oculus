/**
 * Links that open the online deed form for one donor (T-067d1, D-160): the
 * rows of `deed_form_links` (0207). STAFF ONLY: nothing public reads the
 * table; the public form finds a link only by its secret's hash, through
 * the service. The secret itself is never stored.
 */
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import type { DeedFormSource } from "./deed-submissions.js";
import { sql } from "./sql.js";

/** A link as staff see it (never its secret). */
export interface DeedFormLink {
  readonly id: string;
  readonly siteId: string;
  readonly templateId: string;
  readonly note: string | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly usedAt: string | null;
  readonly submissionId: string | null;
  readonly revokedAt: string | null;
  readonly revokedBy: string | null;
}

/** The writer's privileges (roles.ts): links made, then used or revoked once. */
export const DEED_FORM_LINK_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({ deed_form_links: Object.freeze(["INSERT", "UPDATE"]) });

/** The most links one organization lists at once (newest first). */
export const MAX_LISTED_DEED_FORM_LINKS = 500;

const HASH = /^[0-9a-f]{64}$/;
const STAMP = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

interface Row {
  id: string;
  site_id: string;
  template_id: string;
  note: string | null;
  created_by: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  submission_id: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
}

const COLUMNS = sql`
  l.id::text AS id, l.site_id::text AS site_id, l.template_id::text AS template_id, l.note,
  l.created_by::text AS created_by,
  to_char(l.created_at AT TIME ZONE 'UTC', ${STAMP}) AS created_at,
  to_char(l.expires_at AT TIME ZONE 'UTC', ${STAMP}) AS expires_at,
  to_char(l.used_at AT TIME ZONE 'UTC', ${STAMP}) AS used_at,
  l.submission_id::text AS submission_id,
  to_char(l.revoked_at AT TIME ZONE 'UTC', ${STAMP}) AS revoked_at,
  l.revoked_by::text AS revoked_by`;

function fromRow(row: Row): DeedFormLink {
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    templateId: row.template_id,
    note: row.note,
    createdBy: row.created_by,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    submissionId: row.submission_id,
    revokedAt: row.revoked_at,
    revokedBy: row.revoked_by,
  });
}

function checkOrganization(organizationId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** Inserts a new, open link. The service has checked the person, the site and the template. */
export async function insertDeedFormLink(
  tx: Queryable,
  link: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly siteId: string;
    readonly templateId: string;
    readonly tokenHash: string;
    readonly note: string | null;
    readonly createdBy: string;
    readonly lifetimeDays: number;
  },
): Promise<DeedFormLink> {
  checkOrganization(link.organizationId);
  if (!isRecordId(link.id) || !isRecordId(link.siteId) || !isRecordId(link.templateId)) {
    throw new TypeError("Not an ID.");
  }
  if (!HASH.test(link.tokenHash)) throw new TypeError("Not a token hash.");
  if (!isUserId(link.createdBy)) throw new TypeError("Not a user.");
  if (!Number.isInteger(link.lifetimeDays) || link.lifetimeDays < 1 || link.lifetimeDays > 30) {
    throw new TypeError("Not a lifetime.");
  }
  const rows = await tx.rows<Row>(sql`
    INSERT INTO public.deed_form_links AS l (organization_id, id, site_id, template_id,
      token_hash, note, created_by, created_at, expires_at)
    VALUES (${link.organizationId}::uuid, ${link.id}::uuid, ${link.siteId}::uuid,
      ${link.templateId}::uuid, ${link.tokenHash}, ${link.note}, ${link.createdBy}::uuid,
      date_trunc('milliseconds', clock_timestamp()),
      date_trunc('milliseconds', clock_timestamp()) + make_interval(days => ${link.lifetimeDays}::integer))
    RETURNING ${COLUMNS}`);
  const row = rows[0];
  if (row === undefined) throw new Error("The link wasn't inserted.");
  return fromRow(row);
}

/** STAFF ONLY: the organization's links, newest first. */
export async function listDeedFormLinks(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly DeedFormLink[]> {
  checkOrganization(organizationId);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.deed_form_links l
    WHERE l.organization_id = ${organizationId}::uuid
    ORDER BY l.created_at DESC, l.id
    LIMIT ${MAX_LISTED_DEED_FORM_LINKS}::integer`);
  return Object.freeze(rows.map(fromRow));
}

/** STAFF ONLY: one link by its ID. */
export async function readDeedFormLink(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
): Promise<DeedFormLink | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(linkId)) return undefined;
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.deed_form_links l
    WHERE l.organization_id = ${organizationId}::uuid AND l.id = ${linkId}::uuid`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/** Revokes an open link: the link if it was open (unused, unrevoked), else `undefined`. */
export async function revokeDeedFormLink(
  tx: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  by: string,
): Promise<DeedFormLink | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(linkId) || !isUserId(by)) return undefined;
  const rows = await tx.rows<Row>(sql`
    UPDATE public.deed_form_links AS l
    SET revoked_at = date_trunc('milliseconds', clock_timestamp()), revoked_by = ${by}::uuid
    WHERE l.organization_id = ${organizationId}::uuid AND l.id = ${linkId}::uuid
      AND l.used_at IS NULL AND l.revoked_at IS NULL
    RETURNING ${COLUMNS}`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/** What the linked form needs: the form's source, as `readDeedFormSource`'s, and the link. */
export interface LinkedDeedFormSource extends DeedFormSource {
  readonly linkId: string;
}

/**
 * The form an open link opens on this site: open (unused, unrevoked,
 * unexpired by the database's clock), made for this site, its template
 * approved and not retired. `lock` takes the link's row lock (to use it).
 */
export async function readLinkedDeedFormSource(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  tokenHash: string,
  lock = false,
): Promise<LinkedDeedFormSource | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(siteId) || !HASH.test(tokenHash)) {
    return undefined;
  }
  const [row] = await db.rows<{
    link_id: string;
    template_id: string;
    approved_version: number;
    definition: unknown;
    organization_name: string;
    site_name: string;
  }>(sql`
    SELECT l.id::text AS link_id, t.id::text AS template_id, t.approved_version, v.definition,
           o.name AS organization_name, s.name AS site_name
    FROM public.deed_form_links l
    JOIN public.deed_templates t ON t.organization_id = l.organization_id AND t.id = l.template_id
    JOIN public.deed_template_versions v
      ON v.organization_id = t.organization_id AND v.template_id = t.id
     AND v.version = t.approved_version
    JOIN public.organizations o ON o.id = l.organization_id
    JOIN public.sites s ON s.organization_id = l.organization_id AND s.id = l.site_id
    WHERE l.organization_id = ${organizationId}::uuid AND l.site_id = ${siteId}::uuid
      AND l.token_hash = ${tokenHash}
      AND l.used_at IS NULL AND l.revoked_at IS NULL AND l.expires_at > clock_timestamp()
      AND t.status = 'approved'
    ${lock ? sql`FOR UPDATE OF l` : sql``}`);
  if (row === undefined) return undefined;
  return Object.freeze({
    linkId: row.link_id,
    templateId: row.template_id,
    approvedVersion: row.approved_version,
    definition: row.definition,
    organizationName: row.organization_name,
    siteName: row.site_name,
  });
}

/** Marks an open link used by the signed form it became: `true` if it was open. */
export async function useDeedFormLink(
  tx: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  submissionId: string,
): Promise<boolean> {
  checkOrganization(organizationId);
  if (!isRecordId(linkId) || !isRecordId(submissionId)) return false;
  const changed = await tx.execute(sql`
    UPDATE public.deed_form_links
    SET used_at = date_trunc('milliseconds', clock_timestamp()),
        submission_id = ${submissionId}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${linkId}::uuid
      AND used_at IS NULL AND revoked_at IS NULL AND expires_at > clock_timestamp()`);
  return changed > 0;
}
