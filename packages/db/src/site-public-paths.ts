/**
 * Each site's public path name (S-197, D-283; migration 0292): the name a
 * site is served under on shared hosting, `<admin origin>/<name>/` (D-230).
 * The service checks the name with core (`pathSiteNameIssue`) and decides
 * who may change it (system managers, D-087); this file only stores and
 * reads.
 *
 * - `readSitePublicPath`: a site's current name, or `null`.
 * - `writeSitePublicPath`: gives a site a name (or takes it away with
 *   `null`). The old current name stays as a former name, so links to it
 *   are sent on; a name another site holds now is refused (`public_path_taken`);
 *   one another site held before is taken over (its redirect ends).
 * - `listStoredPathSites`: every name, current and former, for the
 *   one-request front (cgi.ts, cgi-cron.ts) to serve and redirect.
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

/** The writer's grants on 0292's tables (D-067 allow-list, roles.ts). */
export const SITE_PUBLIC_PATH_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // A name is made, turned into a former name, taken over or removed.
    site_public_paths: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The change log: insert only.
    site_public_path_events: Object.freeze(["INSERT"]),
  });

/** At most this many names are read for the front (current and former). */
export const MAX_STORED_PATH_SITES = 1000;

/** One stored name, as the one-request front reads it. */
export interface StoredPathSite {
  readonly name: string;
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  /** The site's address now; a former name only redirects. */
  readonly current: boolean;
}

/** The site's current public path name, or `null` (also for a site that isn't the organization's). */
export async function readSitePublicPath(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<string | null> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return null;
  const [row] = await db.rows<{ name: string }>(sql`
    SELECT name FROM public.site_public_paths
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND current`);
  return row?.name ?? null;
}

/**
 * Gives the organization's site the (already checked) name, or takes its
 * address away (`null`), logging the change. Run it in the caller's
 * transaction. `unknown_site` for a site that isn't the organization's;
 * `public_path_taken` when another site's address is that name now.
 */
export async function writeSitePublicPath(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  name: string | null,
  changedBy: UserId,
): Promise<Validated<{ readonly name: string | null }>> {
  // The site row locked first, so two changes to one site run one at a time.
  const [site] = await tx.rows(sql`
    SELECT 1 FROM public.sites
    WHERE organization_id = ${organizationId}::uuid AND id = ${siteId}::uuid
    FOR UPDATE`);
  if (site === undefined) {
    return { ok: false, issues: [issue(["siteId"], "unknown_site", "There is no such site.")] };
  }
  if (name !== null) {
    const [holder] = await tx.rows<{ organization_id: string; site_id: string; current: boolean }>(
      sql`
        SELECT organization_id::text AS organization_id, site_id::text AS site_id, current
        FROM public.site_public_paths WHERE name = ${name}
        FOR UPDATE`,
    );
    const mine = holder?.organization_id === organizationId && holder.site_id === siteId;
    if (holder !== undefined && !mine && holder.current) {
      return {
        ok: false,
        issues: [
          issue(
            ["publicPath"],
            "public_path_taken",
            `Another site's public address is already "${name}". Choose another name.`,
          ),
        ],
      };
    }
    if (mine && holder.current) return { ok: true, value: Object.freeze({ name }) };
    // Another site's former name: its redirect ends, the name moves here.
    if (holder !== undefined && !mine) {
      await tx.execute(sql`DELETE FROM public.site_public_paths WHERE name = ${name}`);
    }
  }
  // The address now becomes a former name (old links are sent on), unless
  // the site is losing its address: then nothing is left to send them to.
  if (name === null) {
    await tx.execute(sql`
      DELETE FROM public.site_public_paths
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  } else {
    await tx.execute(sql`
      UPDATE public.site_public_paths
      SET current = false, changed_by = ${changedBy}::uuid, changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND current`);
    // Only this site's own former name is made current again; a name
    // another site took meanwhile (two changes at once) is refused, and the
    // caller's transaction rolls back, never a silent loss of the address.
    const made = await tx.rows(sql`
      INSERT INTO public.site_public_paths (name, organization_id, site_id, current, changed_by)
      VALUES (${name}, ${organizationId}::uuid, ${siteId}::uuid, true, ${changedBy}::uuid)
      ON CONFLICT (name) DO UPDATE
        SET current = true, changed_by = EXCLUDED.changed_by, changed_at = clock_timestamp()
        WHERE site_public_paths.organization_id = EXCLUDED.organization_id
          AND site_public_paths.site_id = EXCLUDED.site_id
      RETURNING 1`);
    if (made.length === 0) {
      return {
        ok: false,
        issues: [
          issue(
            ["publicPath"],
            "public_path_taken",
            `Another site's public address is already "${name}". Choose another name.`,
          ),
        ],
      };
    }
  }
  await tx.execute(sql`
    INSERT INTO public.site_public_path_events (organization_id, id, actor_id, site_id, name)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${changedBy}::uuid,
            ${siteId}::uuid, ${name})`);
  return { ok: true, value: Object.freeze({ name }) };
}

/**
 * Every stored name, current ones first, then by name: what the one-request
 * front serves (current) and sends on (former). At most
 * `MAX_STORED_PATH_SITES`.
 */
export async function listStoredPathSites(db: Queryable): Promise<readonly StoredPathSite[]> {
  const rows = await db.rows<{
    name: string;
    organization_id: string;
    site_id: string;
    current: boolean;
  }>(sql`
    SELECT name, organization_id::text AS organization_id, site_id::text AS site_id, current
    FROM public.site_public_paths p
    -- A site ID in two organizations is never served by guess (D-060):
    -- the server would refuse to start with it listed.
    WHERE NOT EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = p.site_id AND s.organization_id <> p.organization_id)
    ORDER BY current DESC, name COLLATE "C"
    LIMIT ${MAX_STORED_PATH_SITES}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        name: r.name,
        organizationId: r.organization_id as OrganizationId,
        siteId: r.site_id as SiteId,
        current: r.current,
      }),
    ),
  );
}

/** Every stored name, current or former, with no cap: what a suggested name must avoid. */
export async function storedPathSiteNames(db: Queryable): Promise<ReadonlySet<string>> {
  const rows = await db.rows<{ name: string }>(sql`SELECT name FROM public.site_public_paths`);
  return new Set(rows.map((r) => r.name));
}
