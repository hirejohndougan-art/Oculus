/**
 * A site's pages, global blocks and exhibits read as one document (T-084d1,
 * D-161), put together from their rows (T-208a, D-1030; migration 1040).
 * For what must see all of them at once; a save, a publish and a visit read
 * only the rows they are about (site-page-parts.ts, loaded on demand).
 * Nothing here decides who may do what.
 */
import {
  isOrganizationId,
  isSiteId,
  type OrganizationId,
  type SiteId,
  type SitePages,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0158's, 1040's and 1507's tables (D-067 allow-list, roles.ts), and on 0851's. */
export const SITE_PAGE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made at the first publish, then changed; never deleted.
    site_pages: Object.freeze(["INSERT", "UPDATE"]),
    // A page goes when it is taken off the site; its published versions stay in site_page_revisions.
    site_page_parts: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The last version of each one deleted, kept by 1507's trigger (S-1938).
    site_page_part_versions: Object.freeze(["INSERT", "UPDATE"]),
    site_exhibit_pages: Object.freeze(["INSERT", "DELETE"]),
    // Who may edit one exhibit, and where its review stands (T-207f, 1071).
    site_exhibit_editors: Object.freeze(["INSERT", "DELETE"]),
    site_exhibit_reviews: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The marks of what passed the checks (S-551, 0851): replaced, never deleted.
    site_checks: Object.freeze(["INSERT", "UPDATE"]),
  });

/** A site's pages as stored, and the version an edit starts from (0: none yet). */
export interface StoredSitePages {
  readonly pages: unknown;
  readonly version: number;
}

/**
 * The site's live pages, whole; `lock`: FOR UPDATE. `pages` is undefined
 * before any; version 0 until its own are published, though an exhibit may
 * be live before them (T-207b).
 */
export async function readSitePages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly lock?: boolean } = {},
): Promise<StoredSitePages> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
    return { pages: undefined, version: 0 };
  }
  // The lock first, then the rows: what a publish that held it wrote is seen.
  const [row] = await db.rows<{ version: number }>(
    options.lock === true
      ? sql`SELECT version FROM public.site_pages
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            FOR UPDATE`
      : sql`SELECT version FROM public.site_pages
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`,
  );
  const [whole] = await db.rows<{ pages: unknown }>(sql`
    SELECT public.site_pages_whole(${organizationId}::uuid, ${siteId}::uuid, true) AS pages
    WHERE ${row !== undefined} OR EXISTS (
      SELECT 1 FROM public.site_page_parts
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND live IS NOT NULL)`);
  return Object.freeze({ pages: whole?.pages, version: row?.version ?? 0 });
}

/** The site's pages as they would be with everything published, whole: the draft's, else the live ones. */
export async function readNextSitePages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<unknown> {
  const [row] = await db.rows<{ pages: unknown }>(sql`
    SELECT public.site_pages_whole(${organizationId}::uuid, ${siteId}::uuid, false) AS pages`);
  return row?.pages;
}

/** The part of the pages' draft that is no row of its own: which standard pages it hides. */
export function pagesDraftDocument(pages: Pick<SitePages, "hidden">): object {
  return pages.hidden === undefined ? {} : { hidden: pages.hidden };
}
