/**
 * The sites organizations put in the install's portal (T-161, D-489;
 * migration 0495). Loaded on demand (`@oculus/db/on-demand`). Staff only.
 */
import { isOrganizationId, isSiteId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** One of an organization's sites as its portal choice shows it. */
export interface PortalSiteChoice {
  readonly siteId: string;
  readonly name: string;
  readonly inPortal: boolean;
  readonly joinedAt: string | null;
}

/** A site in the portal, with what the portal says of it (its holding institution). */
export interface PortalMember {
  readonly organizationId: string;
  readonly organizationName: string;
  readonly siteId: string;
  readonly siteName: string;
}

/** The organization's sites, by name, and which are in the portal. */
export async function portalChoices(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly PortalSiteChoice[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<PortalSiteChoice>(sql`
    SELECT s.id::text AS "siteId", s.name, p.site_id IS NOT NULL AS "inPortal",
           to_char(p.joined_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "joinedAt"
    FROM public.sites s
    LEFT JOIN public.portal_sites p ON p.organization_id = s.organization_id AND p.site_id = s.id
    WHERE s.organization_id = ${organizationId}::uuid
    ORDER BY s.name COLLATE "C", s.id`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}

/** Puts the site in the portal; false when it already was (or isn't the organization's). */
export async function joinPortal(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  userId: string,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return false;
  return (
    (await db.execute(sql`
      INSERT INTO public.portal_sites (organization_id, site_id, joined_by)
      SELECT s.organization_id, s.id, ${userId}::uuid FROM public.sites s
      WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid
      ON CONFLICT (organization_id, site_id) DO NOTHING`)) === 1
  );
}

/** Takes the site out of the portal; false when it wasn't in it. */
export async function leavePortal(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return false;
  return (
    (await db.execute(sql`
      DELETE FROM public.portal_sites
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`)) === 1
  );
}

/** Every site in the portal, of every organization, with the names the portal shows. */
export async function portalMembers(db: Queryable): Promise<readonly PortalMember[]> {
  const rows = await db.rows<PortalMember>(sql`
    SELECT o.id::text AS "organizationId", o.name AS "organizationName",
           s.id::text AS "siteId", s.name AS "siteName"
    FROM public.portal_sites p
    JOIN public.organizations o ON o.id = p.organization_id
    JOIN public.sites s ON s.organization_id = p.organization_id AND s.id = p.site_id
    ORDER BY o.name COLLATE "C", s.name COLLATE "C", s.id`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}
