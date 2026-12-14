/**
 * Revisions of builder pages (T-131c2, D-247; migration 0512): each
 * builder page's layout as published, numbered per page, the last
 * `MAX_PAGE_REVISIONS` kept; and the log of restoring one into the pages'
 * draft. Reads return the stored layout as it is; the service checks it
 * with core. Nothing here decides who may do what: the service does.
 */
import { randomUUID } from "node:crypto";
import {
  MAX_PAGE_REVISIONS,
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type PageLayout,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0512's tables (D-067 allow-list, roles.ts). */
export const SITE_PAGE_REVISION_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Written at publish; the oldest deleted past the limit.
    site_page_revisions: Object.freeze(["INSERT", "DELETE"]),
    // The change log: insert only.
    site_page_revision_events: Object.freeze(["INSERT"]),
  });

/** One revision as listed (without its layout). */
export interface PageRevisionEntry {
  readonly revision: number;
  readonly title: string;
  readonly publishedBy: UserId;
  readonly publishedAt: string;
}

/** One revision with its stored layout (unchecked). */
export interface StoredPageRevision extends PageRevisionEntry {
  readonly layout: unknown;
}

/**
 * Keeps a revision of each page given (already checked builder pages),
 * numbered after the page's newest, and deletes all but the newest
 * `MAX_PAGE_REVISIONS` of each. Run it in the publishing transaction, which
 * holds the site's live pages row locked, so two publishes of one site never
 * number a page's revisions at once (and a clash would fail on the key).
 */
export async function insertPageRevisions(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  pages: readonly { readonly id: string; readonly title: string; readonly layout: PageLayout }[],
  publishedBy: UserId,
): Promise<void> {
  for (const page of pages) {
    await tx.execute(sql`
      INSERT INTO public.site_page_revisions
        (organization_id, site_id, page_id, revision, title, layout, published_by)
      SELECT ${organizationId}::uuid, ${siteId}::uuid, ${page.id}::uuid,
             coalesce(max(r.revision), 0) + 1, ${page.title}, ${JSON.stringify(page.layout)}::jsonb,
             ${publishedBy}::uuid
      FROM (SELECT revision FROM public.site_page_revisions
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
              AND page_id = ${page.id}::uuid) r`);
    await tx.execute(sql`
      DELETE FROM public.site_page_revisions
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND page_id = ${page.id}::uuid
        AND revision <= (
          SELECT max(revision) - ${MAX_PAGE_REVISIONS} FROM public.site_page_revisions
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND page_id = ${page.id}::uuid)`);
  }
}

/** A page's revisions, newest first. */
export async function listPageRevisions(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  pageId: string,
): Promise<readonly PageRevisionEntry[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(pageId)) return [];
  const rows = await db.rows<{
    revision: number;
    title: string;
    published_by: UserId;
    published_at: string;
  }>(sql`
    SELECT revision, title, published_by::text AS published_by,
           to_char(published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS published_at
    FROM public.site_page_revisions
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND page_id = ${pageId}::uuid
    ORDER BY revision DESC`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        revision: r.revision,
        title: r.title,
        publishedBy: r.published_by,
        publishedAt: r.published_at,
      }),
    ),
  );
}

/** One revision of a page, or undefined. */
export async function readPageRevision(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  pageId: string,
  revision: number,
): Promise<StoredPageRevision | undefined> {
  if (
    !isOrganizationId(organizationId) ||
    !isSiteId(siteId) ||
    !isRecordId(pageId) ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  ) {
    return undefined;
  }
  const [row] = await db.rows<{
    revision: number;
    title: string;
    layout: unknown;
    published_by: UserId;
    published_at: string;
  }>(sql`
    SELECT revision, title, layout, published_by::text AS published_by,
           to_char(published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS published_at
    FROM public.site_page_revisions
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND page_id = ${pageId}::uuid AND revision = ${revision}`);
  if (row === undefined) return undefined;
  return Object.freeze({
    revision: row.revision,
    title: row.title,
    layout: row.layout,
    publishedBy: row.published_by,
    publishedAt: row.published_at,
  });
}

/** Logs a restore of `revision` of a page into the pages' draft. */
export async function insertPageRevisionRestore(
  tx: Queryable,
  event: {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly pageId: string;
    readonly revision: number;
    readonly actorId: UserId;
  },
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.site_page_revision_events
      (organization_id, id, actor_id, site_id, page_id, revision, action)
    VALUES (${event.organizationId}::uuid, ${randomUUID()}::uuid, ${event.actorId}::uuid,
            ${event.siteId}::uuid, ${event.pageId}::uuid, ${event.revision}, 'restored')`);
}
