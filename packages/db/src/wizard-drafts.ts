/**
 * Unfinished wizards (T-179, D-385): the rows of `0416_wizard_drafts.sql`.
 * Core checks a draft's wizard, label and contents (wizard-drafts.ts); who
 * may keep one is the service's (wizard-drafts.ts there): every read and
 * write here names the owner, so one person's drafts never reach another.
 * Loaded on demand.
 *
 * STAFF ONLY.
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

/** At most this many drafts are listed for one person on one site. */
export const MAX_LISTED_WIZARD_DRAFTS = 100;

export interface StoredWizardDraft {
  readonly id: string;
  readonly siteId: string;
  readonly wizard: string;
  readonly label: string;
  readonly contents: unknown;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface Row {
  id: string;
  site_id: string;
  wizard: string;
  label: string;
  contents: unknown;
  version: number;
  created_at: string;
  updated_at: string;
}

function stored(row: Row): StoredWizardDraft {
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    wizard: row.wizard,
    label: row.label,
    contents: row.contents,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

const COLUMNS = sql`id::text, site_id::text, wizard, label, contents, version,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

function checkIds(organizationId: OrganizationId, siteId?: SiteId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (siteId !== undefined && !isSiteId(siteId)) throw new TypeError("Not a site ID.");
}

/** How many drafts the person keeps on one site. */
export async function countOwnWizardDrafts(
  db: Queryable,
  organizationId: OrganizationId,
  ownerId: UserId,
  siteId: SiteId,
): Promise<number> {
  checkIds(organizationId, siteId);
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.wizard_drafts
    WHERE organization_id = ${organizationId}::uuid AND owner_id = ${ownerId}::uuid
      AND site_id = ${siteId}::uuid`);
  return row?.n ?? 0;
}

/**
 * The person's own drafts on one site, newest first, without their contents
 * (a list shows labels only).
 */
export async function listWizardDrafts(
  db: Queryable,
  organizationId: OrganizationId,
  ownerId: UserId,
  siteId: SiteId,
): Promise<readonly StoredWizardDraft[]> {
  checkIds(organizationId, siteId);
  const rows = await db.rows<Row>(sql`
    SELECT id::text, site_id::text, wizard, label, NULL::jsonb AS contents, version,
      to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
      to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at
    FROM public.wizard_drafts
    WHERE organization_id = ${organizationId}::uuid AND owner_id = ${ownerId}::uuid
      AND site_id = ${siteId}::uuid
    ORDER BY updated_at DESC, id
    LIMIT ${MAX_LISTED_WIZARD_DRAFTS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** One of the person's own drafts on one site, locked FOR UPDATE when asked. */
export async function readWizardDraft(
  db: Queryable,
  key: {
    readonly organizationId: OrganizationId;
    readonly ownerId: UserId;
    readonly siteId: SiteId;
    readonly id: string;
  },
  options: { readonly lock?: boolean } = {},
): Promise<StoredWizardDraft | undefined> {
  checkIds(key.organizationId, key.siteId);
  if (!UUID.test(key.id)) return undefined;
  const where = sql`organization_id = ${key.organizationId}::uuid AND id = ${key.id}::uuid
    AND owner_id = ${key.ownerId}::uuid AND site_id = ${key.siteId}::uuid`;
  const [row] = await db.rows<Row>(
    options.lock === true
      ? sql`SELECT ${COLUMNS} FROM public.wizard_drafts WHERE ${where} FOR UPDATE`
      : sql`SELECT ${COLUMNS} FROM public.wizard_drafts WHERE ${where}`,
  );
  return row === undefined ? undefined : stored(row);
}

/** Whether any draft of the organization has this ID (whoever owns it). */
export async function wizardDraftIdTaken(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<boolean> {
  checkIds(organizationId);
  if (!UUID.test(id)) return false;
  const rows = await db.rows<{ one: number }>(sql`
    SELECT 1 AS one FROM public.wizard_drafts
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
  return rows.length > 0;
}

export async function insertWizardDraft(
  db: Queryable,
  draft: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly ownerId: UserId;
    readonly siteId: SiteId;
    readonly wizard: string;
    readonly label: string;
    readonly contents: unknown;
  },
): Promise<StoredWizardDraft | undefined> {
  checkIds(draft.organizationId, draft.siteId);
  const [row] = await db.rows<Row>(sql`
    INSERT INTO public.wizard_drafts
      (organization_id, id, owner_id, site_id, wizard, label, contents, version)
    VALUES (${draft.organizationId}::uuid, ${draft.id}::uuid, ${draft.ownerId}::uuid,
            ${draft.siteId}::uuid, ${draft.wizard}, ${draft.label},
            ${JSON.stringify(draft.contents)}::jsonb, 1)
    ON CONFLICT (organization_id, id) DO NOTHING
    RETURNING ${COLUMNS}`);
  // Another save of the same new ID got there first: the caller says so.
  return row === undefined ? undefined : stored(row);
}

export async function updateWizardDraft(
  db: Queryable,
  key: {
    readonly organizationId: OrganizationId;
    readonly ownerId: UserId;
    readonly siteId: SiteId;
    readonly id: string;
  },
  change: { readonly label: string; readonly contents: unknown; readonly version: number },
): Promise<StoredWizardDraft | undefined> {
  checkIds(key.organizationId, key.siteId);
  const [row] = await db.rows<Row>(sql`
    UPDATE public.wizard_drafts
    SET label = ${change.label}, contents = ${JSON.stringify(change.contents)}::jsonb,
        version = ${change.version + 1}::integer
    WHERE organization_id = ${key.organizationId}::uuid AND id = ${key.id}::uuid
      AND owner_id = ${key.ownerId}::uuid AND site_id = ${key.siteId}::uuid
      AND version = ${change.version}::integer
    RETURNING ${COLUMNS}`);
  return row === undefined ? undefined : stored(row);
}

export async function deleteWizardDraft(
  db: Queryable,
  key: {
    readonly organizationId: OrganizationId;
    readonly ownerId: UserId;
    readonly siteId: SiteId;
    readonly id: string;
  },
): Promise<void> {
  checkIds(key.organizationId, key.siteId);
  if (!UUID.test(key.id)) return;
  await db.execute(sql`
    DELETE FROM public.wizard_drafts
    WHERE organization_id = ${key.organizationId}::uuid AND id = ${key.id}::uuid
      AND owner_id = ${key.ownerId}::uuid AND site_id = ${key.siteId}::uuid`);
}
