/**
 * Every version of a header and its menus that visitors saw (T-209b,
 * D-1093; migration 1100): the site's own, or one exhibit's. Written when
 * something is published, in its transaction; read by staff only. Reads
 * return what is stored as it is: the service checks it with core. Loaded on
 * demand (S-188's start-up budget). Nothing here decides who may do what.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** How many versions one list gives. */
export const HEADER_VERSIONS_AT_ONCE = 50;

/** One version as listed. */
export interface HeaderVersionEntry {
  readonly version: number;
  readonly publishedBy: UserId;
  /** Their name now. */
  readonly publishedByName: string;
  readonly publishedAt: string;
}

const owns = (org: OrganizationId, site: SiteId, owner: string): boolean =>
  isOrganizationId(org) && isSiteId(site) && (owner === site || isRecordId(owner));

/**
 * Keeps what is live of the owner's header and menus as its next version,
 * when that differs from its newest one. Run it in the publishing
 * transaction, after what it published is written: two at once would clash
 * on the version's number, and one of them would be refused.
 */
export async function keepHeaderVersion(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  /** The site's ID for its own, or an exhibit's. */
  owner: string,
  by: UserId,
): Promise<boolean> {
  if (!owns(org, site, owner)) return false;
  const kept = await tx.execute(sql`
    INSERT INTO public.site_header_versions
      (organization_id, site_id, owner_id, version, document, published_by)
    SELECT ${org}::uuid, ${site}::uuid, ${owner}::uuid, coalesce(newest.version, 0) + 1,
           l.document, ${by}::uuid
    FROM public.site_live_header(${org}::uuid, ${site}::uuid, ${owner}::uuid) l
    LEFT JOIN LATERAL (
      SELECT v.version, v.document FROM public.site_header_versions v
      WHERE v.organization_id = ${org}::uuid AND v.site_id = ${site}::uuid
        AND v.owner_id = ${owner}::uuid
      ORDER BY v.version DESC LIMIT 1) newest ON true
    WHERE newest.document IS DISTINCT FROM l.document`);
  return kept > 0;
}

/** An owner's versions, newest first, those before `before` when it is given. */
export async function listHeaderVersions(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
  owner: string,
  before?: number,
): Promise<{ readonly versions: readonly HeaderVersionEntry[]; readonly total: number }> {
  if (!owns(org, site, owner)) return { versions: [], total: 0 };
  const rows = await db.rows<{
    version: number;
    published_by: UserId;
    name: string;
    published_at: string;
    total: number;
  }>(sql`
    SELECT v.version, v.published_by::text AS published_by,
           u.display_name AS name,
           to_char(v.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
             AS published_at,
           (SELECT count(*)::int FROM public.site_header_versions c
            WHERE c.organization_id = ${org}::uuid AND c.site_id = ${site}::uuid
              AND c.owner_id = ${owner}::uuid) AS total
    FROM public.site_header_versions v
    JOIN public.users u ON u.id = v.published_by
    WHERE v.organization_id = ${org}::uuid AND v.site_id = ${site}::uuid
      AND v.owner_id = ${owner}::uuid
      AND (${before ?? null}::int IS NULL OR v.version < ${before ?? null}::int)
    ORDER BY v.version DESC LIMIT ${HEADER_VERSIONS_AT_ONCE}`);
  return {
    versions: rows.map((r) =>
      Object.freeze({
        version: r.version,
        publishedBy: r.published_by,
        publishedByName: r.name,
        publishedAt: r.published_at,
      }),
    ),
    total: rows[0]?.total ?? 0,
  };
}

/** One version's stored document (unchecked), or undefined. */
export async function readHeaderVersion(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
  owner: string,
  version: number,
): Promise<unknown> {
  if (!owns(org, site, owner) || !Number.isInteger(version) || version < 1) return undefined;
  if (version > 2_147_483_647) return undefined;
  const [row] = await db.rows<{ document: unknown }>(sql`
    SELECT document FROM public.site_header_versions
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
      AND owner_id = ${owner}::uuid AND version = ${version}`);
  return row?.document;
}
