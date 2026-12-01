/**
 * A site's live menus (T-084c, D-159; migration 0157). Reads return the
 * stored JSON as it is; the service checks it with core
 * (`validateSiteMenus`) before writing and again when reading. Drafts are
 * site-designs.ts's (part `menus`). Nothing here decides who may do what.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  issue,
  type OrganizationId,
  type SiteId,
  type SiteMenus,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0157's table (D-067 allow-list, roles.ts). */
export const SITE_MENU_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made at the first publish, then changed; never deleted.
    site_menus: Object.freeze(["INSERT", "UPDATE"]),
  });

/** A site's menus as stored, and the version an edit starts from (0: none yet). */
export interface StoredSiteMenus {
  readonly menus: unknown;
  readonly version: number;
}

/** The site's live menus (`{ menus: undefined, version: 0 }` before any); `lock`: FOR UPDATE. */
export async function readSiteMenus(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly lock?: boolean } = {},
): Promise<StoredSiteMenus> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
    return { menus: undefined, version: 0 };
  }
  const [row] = await db.rows<{ menus: unknown; version: number }>(
    options.lock === true
      ? sql`SELECT menus, version FROM public.site_menus
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            FOR UPDATE`
      : sql`SELECT menus, version FROM public.site_menus
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`,
  );
  return Object.freeze({ menus: row?.menus, version: row?.version ?? 0 });
}

/**
 * Stores the site's menus (already checked) if still at `expectedVersion`
 * (0: none yet); `version_conflict` otherwise. Returns the new version.
 */
export async function writeSiteMenus(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  menus: SiteMenus,
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<{ readonly version: number }>> {
  const json = JSON.stringify(menus);
  const [row] =
    expectedVersion === 0
      ? await db.rows<{ version: number }>(sql`
          INSERT INTO public.site_menus (organization_id, site_id, menus, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${json}::jsonb, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await db.rows<{ version: number }>(sql`
          UPDATE public.site_menus
          SET menus = ${json}::jsonb, version = version + 1, changed_by = ${changedBy}::uuid,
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
          "The site's menus were changed by someone else meanwhile. Read them again.",
        ),
      ],
    };
  }
  return { ok: true, value: Object.freeze({ version: row.version }) };
}

/** Which of `ids` are not records of the organization (to refuse a link to one). */
export async function recordsNotInOrganization(
  db: Queryable,
  organizationId: OrganizationId,
  ids: readonly string[],
): Promise<readonly string[]> {
  const valid = ids.filter((id) => isRecordId(id));
  if (valid.length === 0) return [...ids];
  const rows = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ANY (${valid}::uuid[])`);
  const found = new Set(rows.map((r) => r.id));
  return ids.filter((id) => !found.has(id));
}
