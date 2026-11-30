/**
 * A site's live header and footer (T-084f1, D-161; migration 0102). Reads return the
 * stored JSON as it is; the service checks it with core
 * (`validateSiteHeaderFooter`) before writing and again when reading. Drafts are
 * site-designs.ts's (part `header_footer`). Nothing here decides who may do what.
 */
import {
  isOrganizationId,
  isSiteId,
  issue,
  type OrganizationId,
  type SiteId,
  type SiteHeaderFooter,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0102's table (D-067 allow-list, roles.ts). */
export const SITE_HEADER_FOOTER_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made at the first publish, then changed; never deleted.
    site_header_footers: Object.freeze(["INSERT", "UPDATE"]),
  });

/** A site's header and footer as stored, and the version an edit starts from (0: none yet). */
export interface StoredSiteHeaderFooter {
  readonly document: unknown;
  readonly version: number;
}

/** The site's live header and footer (`{ document: undefined, version: 0 }` before any); `lock`: FOR UPDATE. */
export async function readSiteHeaderFooter(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly lock?: boolean } = {},
): Promise<StoredSiteHeaderFooter> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
    return { document: undefined, version: 0 };
  }
  const [row] = await db.rows<{ document: unknown; version: number }>(
    options.lock === true
      ? sql`SELECT document, version FROM public.site_header_footers
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            FOR UPDATE`
      : sql`SELECT document, version FROM public.site_header_footers
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`,
  );
  return Object.freeze({ document: row?.document, version: row?.version ?? 0 });
}

/**
 * Stores the site's header and footer (already checked) if still at `expectedVersion`
 * (0: none yet); `version_conflict` otherwise. Returns the new version.
 */
export async function writeSiteHeaderFooter(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  document: SiteHeaderFooter,
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<{ readonly version: number }>> {
  const json = JSON.stringify(document);
  const [row] =
    expectedVersion === 0
      ? await db.rows<{ version: number }>(sql`
          INSERT INTO public.site_header_footers (organization_id, site_id, document, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${json}::jsonb, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await db.rows<{ version: number }>(sql`
          UPDATE public.site_header_footers
          SET document = ${json}::jsonb, version = version + 1, changed_by = ${changedBy}::uuid,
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
          "The site's header and footer were changed by someone else meanwhile. Read them again.",
        ),
      ],
    };
  }
  return { ok: true, value: Object.freeze({ version: row.version }) };
}
