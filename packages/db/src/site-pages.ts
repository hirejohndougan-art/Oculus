/**
 * A site's live pages (T-084d1, D-161; migration 0158). Reads return the
 * stored JSON as it is; the service checks it with core
 * (`validateSitePages`) before writing and again when reading. Drafts are
 * site-designs.ts's (part `pages`). Nothing here decides who may do what.
 */
import {
  isOrganizationId,
  isSiteId,
  issue,
  type OrganizationId,
  type SiteId,
  type SitePages,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0158's table (D-067 allow-list, roles.ts), and on 0851's. */
export const SITE_PAGE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made at the first publish, then changed; never deleted.
    site_pages: Object.freeze(["INSERT", "UPDATE"]),
    // The marks of what passed the checks (S-551, 0851): replaced, never deleted.
    site_checks: Object.freeze(["INSERT", "UPDATE"]),
  });

/** A site's pages as stored, and the version an edit starts from (0: none yet). */
export interface StoredSitePages {
  readonly pages: unknown;
  readonly version: number;
}

/** The site's live pages (`{ pages: undefined, version: 0 }` before any); `lock`: FOR UPDATE. */
export async function readSitePages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly lock?: boolean } = {},
): Promise<StoredSitePages> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
    return { pages: undefined, version: 0 };
  }
  const [row] = await db.rows<{ pages: unknown; version: number }>(
    options.lock === true
      ? sql`SELECT pages, version FROM public.site_pages
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            FOR UPDATE`
      : sql`SELECT pages, version FROM public.site_pages
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`,
  );
  return Object.freeze({ pages: row?.pages, version: row?.version ?? 0 });
}

/**
 * Stores the site's pages (already checked) if still at `expectedVersion`
 * (0: none yet); `version_conflict` otherwise. Returns the new version.
 */
export async function writeSitePages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  pages: SitePages,
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<{ readonly version: number }>> {
  const json = JSON.stringify(pages);
  const [row] =
    expectedVersion === 0
      ? await db.rows<{ version: number }>(sql`
          INSERT INTO public.site_pages (organization_id, site_id, pages, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${json}::jsonb, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await db.rows<{ version: number }>(sql`
          UPDATE public.site_pages
          SET pages = ${json}::jsonb, version = version + 1, changed_by = ${changedBy}::uuid,
              changed_at = clock_timestamp()
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND version = ${expectedVersion}
          RETURNING version`);
  if (row === undefined) {
    return {
      ok: false,
      issues: [
        issue(
          ["expectedVersion"],
          "version_conflict",
          "The site's pages were changed by someone else meanwhile. Read them again.",
        ),
      ],
    };
  }
  return { ok: true, value: Object.freeze({ version: row.version }) };
}
