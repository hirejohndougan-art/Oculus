/**
 * A site's search and sharing settings (T-088c1, D-169; migration 0234).
 * Reads return the stored JSON as it is; the service checks it with core
 * (`validateSiteSearchSettings`) before writing and again when reading.
 * The public host reads them through `public_site_search` (T-088c2,
 * `readPublicSiteSearch`). Nothing here decides who may do what.
 */
import {
  isOrganizationId,
  isSiteId,
  issue,
  type OrganizationId,
  type SiteSearchSettings,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0234's table (D-067 allow-list, roles.ts). */
export const SITE_SEARCH_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made at the first save, then changed; never deleted.
    site_search_settings: Object.freeze(["INSERT", "UPDATE"]),
  });

/** A site's search settings as stored, and the version an edit starts from (0: none yet). */
export interface StoredSiteSearch {
  readonly document: unknown;
  readonly version: number;
}

/** The site's search settings (`{ document: undefined, version: 0 }` before any); `lock`: FOR UPDATE. */
export async function readSiteSearch(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly lock?: boolean } = {},
): Promise<StoredSiteSearch> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
    return { document: undefined, version: 0 };
  }
  const [row] = await db.rows<{ document: unknown; version: number }>(
    options.lock === true
      ? sql`SELECT document, version FROM public.site_search_settings
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            FOR UPDATE`
      : sql`SELECT document, version FROM public.site_search_settings
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`,
  );
  return Object.freeze({ document: row?.document, version: row?.version ?? 0 });
}

/**
 * Stores the site's search settings (already checked) if still at
 * `expectedVersion` (0: none yet); `version_conflict` otherwise. Returns
 * the new version.
 */
export async function writeSiteSearch(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  settings: SiteSearchSettings,
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<{ readonly version: number }>> {
  const json = JSON.stringify(settings);
  const [row] =
    expectedVersion === 0
      ? await db.rows<{ version: number }>(sql`
          INSERT INTO public.site_search_settings
            (organization_id, site_id, document, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${json}::jsonb, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await db.rows<{ version: number }>(sql`
          UPDATE public.site_search_settings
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
          "The site's search settings were changed by someone else meanwhile. Read them again.",
        ),
      ],
    };
  }
  return { ok: true, value: Object.freeze({ version: row.version }) };
}

/**
 * The site's search settings as the public host reads them (T-088c2),
 * through the public reader's function (D-080): the stored object, or
 * undefined before any were saved. Unchecked: the caller checks it with core.
 */
export async function readPublicSiteSearch(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<unknown> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  const [row] = await db.rows<{ settings: unknown }>(
    sql`SELECT public.public_site_search(${organizationId}::uuid, ${siteId}::uuid) AS settings`,
  );
  return row?.settings ?? undefined;
}

/**
 * The websites a site lets frame its embed pages (T-167, D-493), as the
 * public host reads them, through the public reader's function (D-080):
 * the stored list, `[]` when none. Unchecked: the caller checks each entry
 * with core's `embedOriginOf`.
 */
export async function readPublicSiteEmbedOrigins(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<unknown> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return [];
  const [row] = await db.rows<{ origins: unknown }>(
    sql`SELECT public.public_site_embed_origins(${organizationId}::uuid, ${siteId}::uuid) AS origins`,
  );
  return row?.origins ?? [];
}
