/**
 * "Advanced design" for a site's page builder (T-131f, D-247; migration
 * 0510). One boolean per site: off unless a system manager turned it on (a
 * site with no row has it off). Every change raises the version and is
 * logged (`site_advanced_design_events`, the audit trail's
 * `site_advanced_design`). Nothing here decides who may change it: the
 * service does (system managers only).
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isSiteId,
  issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0510's tables (D-067 allow-list, roles.ts). */
export const SITE_ADVANCED_DESIGN_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made at the first change, then changed; never deleted.
    site_advanced_designs: Object.freeze(["INSERT", "UPDATE"]),
    // The change log: insert only.
    site_advanced_design_events: Object.freeze(["INSERT"]),
  });

/** A site's setting and the version an edit starts from (0: never changed, so off). */
export interface StoredAdvancedDesign {
  readonly enabled: boolean;
  readonly version: number;
}

/** The site's setting, or `undefined` for a site that isn't the organization's. */
export async function readAdvancedDesign(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<StoredAdvancedDesign | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  const [row] = await db.rows<{ enabled: boolean | null; version: number | null }>(sql`
    SELECT c.enabled, c.version
    FROM public.sites s
    LEFT JOIN public.site_advanced_designs c
      ON c.organization_id = s.organization_id AND c.site_id = s.id
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({ enabled: row.enabled === true, version: row.version ?? 0 });
}

/**
 * Stores the setting (already permitted by the caller) if it is still at
 * `expectedVersion` (0: never changed); `version_conflict` otherwise. Logs
 * the change. Run it in the caller's transaction.
 */
export async function writeAdvancedDesign(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  enabled: boolean,
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<StoredAdvancedDesign>> {
  const [row] =
    expectedVersion === 0
      ? await tx.rows<{ version: number }>(sql`
          INSERT INTO public.site_advanced_designs (organization_id, site_id, enabled, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${enabled}, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await tx.rows<{ version: number }>(sql`
          UPDATE public.site_advanced_designs
          SET enabled = ${enabled}, version = version + 1, changed_by = ${changedBy}::uuid,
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
          "The site's Advanced design setting was changed by someone else meanwhile. Read it again.",
        ),
      ],
    };
  }
  await tx.execute(sql`
    INSERT INTO public.site_advanced_design_events
      (organization_id, id, actor_id, site_id, enabled, version)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${changedBy}::uuid, ${siteId}::uuid,
            ${enabled}, ${row.version})`);
  return { ok: true, value: Object.freeze({ enabled, version: row.version }) };
}
