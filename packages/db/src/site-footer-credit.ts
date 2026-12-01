/**
 * "Powered by Oculus" in a public site's footer (T-108, D-218; migration
 * 0267). One boolean per site: shown unless the site turned it off (a site
 * with no row shows it). Every change raises the version and is logged
 * (`site_footer_credit_events`, the audit trail's `site_footer_credit`).
 * The public host reads it through `public_site_footer_credit` with the rest
 * of the site's look (`readPublicSiteLook`). Nothing here decides who may
 * change it: the service does (`site.settings`).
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

/** The writer's grants on 0267's tables (D-067 allow-list, roles.ts). */
export const SITE_FOOTER_CREDIT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made at the first change, then changed; never deleted.
    site_footer_credits: Object.freeze(["INSERT", "UPDATE"]),
    // The change log: insert only.
    site_footer_credit_events: Object.freeze(["INSERT"]),
  });

/** A site's setting and the version an edit starts from (0: never changed, so shown). */
export interface StoredFooterCredit {
  readonly shown: boolean;
  readonly version: number;
}

/** The site's setting, or `undefined` for a site that isn't the organization's. */
export async function readFooterCredit(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<StoredFooterCredit | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  const [row] = await db.rows<{ shown: boolean | null; version: number | null }>(sql`
    SELECT c.shown, c.version
    FROM public.sites s
    LEFT JOIN public.site_footer_credits c
      ON c.organization_id = s.organization_id AND c.site_id = s.id
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({ shown: row.shown !== false, version: row.version ?? 0 });
}

/**
 * Stores the setting (already permitted by the caller) if it is still at
 * `expectedVersion` (0: never changed); `version_conflict` otherwise. Logs
 * the change. Run it in the caller's transaction.
 */
export async function writeFooterCredit(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  shown: boolean,
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<StoredFooterCredit>> {
  const [row] =
    expectedVersion === 0
      ? await tx.rows<{ version: number }>(sql`
          INSERT INTO public.site_footer_credits (organization_id, site_id, shown, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${shown}, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await tx.rows<{ version: number }>(sql`
          UPDATE public.site_footer_credits
          SET shown = ${shown}, version = version + 1, changed_by = ${changedBy}::uuid,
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
          "The site's footer setting was changed by someone else meanwhile. Read it again.",
        ),
      ],
    };
  }
  await tx.execute(sql`
    INSERT INTO public.site_footer_credit_events
      (organization_id, id, actor_id, site_id, shown, version)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${changedBy}::uuid, ${siteId}::uuid,
            ${shown}, ${row.version})`);
  return { ok: true, value: Object.freeze({ shown, version: row.version }) };
}
