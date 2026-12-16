/**
 * A public site's languages (T-139a4b, D-611; migration 0592): which
 * languages it offers its visitors, in the switcher's order, and its
 * default. A site with no row offers English alone (version 0). Every
 * change raises the version and is logged (`site_language_events`, the
 * audit trail's `site_languages`). The public host reads it through
 * `public_site_languages` with the rest of the site's look
 * (`readPublicSiteLook`). Which languages may be kept is core's
 * (`validateSiteLanguages`); who may change it is the service's
 * (`site.settings`). Loaded through `@oculus/db/on-demand`, never at
 * one-request start-up; the writer's grants are in roles.ts (D-418).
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

/** A site's languages and the version an edit starts from (0: never changed, English alone). */
export interface StoredSiteLanguages {
  readonly offered: readonly string[];
  readonly default: string;
  readonly version: number;
}

/** The site's setting, or `undefined` for a site that isn't the organization's. */
export async function readSiteLanguages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<StoredSiteLanguages | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  const [row] = await db.rows<{
    offered: string[] | null;
    default_language: string | null;
    version: number | null;
  }>(sql`
    SELECT l.offered, l.default_language, l.version
    FROM public.sites s
    LEFT JOIN public.site_languages l
      ON l.organization_id = s.organization_id AND l.site_id = s.id
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid`);
  if (row === undefined) return undefined;
  if (row.offered === null || row.default_language === null || row.version === null) {
    return Object.freeze({ offered: Object.freeze(["en"]), default: "en", version: 0 });
  }
  return Object.freeze({
    offered: Object.freeze([...row.offered]),
    default: row.default_language,
    version: row.version,
  });
}

/**
 * Stores the setting (already checked and permitted by the caller) if it is
 * still at `expectedVersion` (0: never changed); `version_conflict`
 * otherwise. Logs the change. Run it in the caller's transaction.
 */
export async function writeSiteLanguages(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  languages: { readonly offered: readonly string[]; readonly default: string },
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<StoredSiteLanguages>> {
  const offered = [...languages.offered];
  const [row] =
    expectedVersion === 0
      ? await tx.rows<{ version: number }>(sql`
          INSERT INTO public.site_languages
            (organization_id, site_id, offered, default_language, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${offered}::text[],
                  ${languages.default}, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await tx.rows<{ version: number }>(sql`
          UPDATE public.site_languages
          SET offered = ${offered}::text[], default_language = ${languages.default},
              version = version + 1, changed_by = ${changedBy}::uuid,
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
          "The site's languages were changed by someone else meanwhile. Read them again.",
        ),
      ],
    };
  }
  await tx.execute(sql`
    INSERT INTO public.site_language_events
      (organization_id, id, actor_id, site_id, offered, default_language, version)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${changedBy}::uuid, ${siteId}::uuid,
            ${offered}::text[], ${languages.default}, ${row.version})`);
  return {
    ok: true,
    value: Object.freeze({
      offered: Object.freeze(offered),
      default: languages.default,
      version: row.version,
    }),
  };
}
