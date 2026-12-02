/**
 * Which rights statements and licenses a site offers in the record editor
 * (T-112, D-223; migration 0270). One list per site: the canonical URIs its
 * editors aren't offered (a site with no row hides none). Every change
 * raises the version and is logged (`site_rights_choice_events`, the audit
 * trail's `site_rights_choices`). Nothing here decides who may change it or
 * which URIs are accepted: the service does.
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

/** The writer's grants on 0270's tables (D-067 allow-list, roles.ts). */
export const SITE_RIGHTS_CHOICE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made at the first change, then changed; never deleted.
    site_rights_choices: Object.freeze(["INSERT", "UPDATE"]),
    // The change log: insert only.
    site_rights_choice_events: Object.freeze(["INSERT"]),
  });

/** A site's hidden rights and the version an edit starts from (0: never changed, none hidden). */
export interface StoredRightsChoices {
  readonly hidden: readonly string[];
  readonly version: number;
}

/** The site's setting, or `undefined` for a site that isn't the organization's. */
export async function readRightsChoices(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<StoredRightsChoices | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  const [row] = await db.rows<{ hidden: string[] | null; version: number | null }>(sql`
    SELECT c.hidden, c.version
    FROM public.sites s
    LEFT JOIN public.site_rights_choices c
      ON c.organization_id = s.organization_id AND c.site_id = s.id
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({
    hidden: Object.freeze([...(row.hidden ?? [])]),
    version: row.version ?? 0,
  });
}

/**
 * Stores the hidden list (already checked and permitted by the caller) if
 * the setting is still at `expectedVersion` (0: never changed);
 * `version_conflict` otherwise. Logs the change. Run it in the caller's
 * transaction.
 */
export async function writeRightsChoices(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  hidden: readonly string[],
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<StoredRightsChoices>> {
  const list = [...hidden];
  const [row] =
    expectedVersion === 0
      ? await tx.rows<{ version: number }>(sql`
          INSERT INTO public.site_rights_choices (organization_id, site_id, hidden, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${list}::text[], 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await tx.rows<{ version: number }>(sql`
          UPDATE public.site_rights_choices
          SET hidden = ${list}::text[], version = version + 1, changed_by = ${changedBy}::uuid,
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
          "The site's rights choices were changed by someone else meanwhile. Read them again.",
        ),
      ],
    };
  }
  await tx.execute(sql`
    INSERT INTO public.site_rights_choice_events
      (organization_id, id, actor_id, site_id, hidden, version)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${changedBy}::uuid, ${siteId}::uuid,
            ${list}::text[], ${row.version})`);
  return {
    ok: true,
    value: Object.freeze({ hidden: Object.freeze(list), version: row.version }),
  };
}
