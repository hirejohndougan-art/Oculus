/**
 * The people a site names in public, in storage (T-201, D-730; migration
 * 0740). Nothing here decides who may do what: the service does. Every read
 * names one organization and one site. Loaded through `@oculus/db/on-demand`,
 * never at start-up.
 *
 * All but `readPublicPersonnel` is STAFF ONLY: a stored profile holds what
 * its person has not turned on.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import type { PersonnelProfile, PersonnelType } from "@oculus/core/personnel";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export type PersonnelAction =
  "marked" | "changed" | "listed" | "unlisted" | "unmarked" | "groups" | "order";

export interface StoredPersonnelProfile {
  readonly id: string;
  readonly slug: string;
  readonly type: string;
  /** Whose account it is, or null; and that account's name now. */
  readonly userId: string | null;
  readonly userName: string | null;
  readonly listed: boolean;
  readonly details: unknown;
  readonly version: number;
}

function check(organizationId: OrganizationId, siteId: SiteId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isSiteId(siteId)) throw new TypeError("Not a site ID.");
}

/** Held while a site's people or groups change, so addresses and order are worked out once at a time. */
export async function lockSitePersonnel(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<void> {
  check(organizationId, siteId);
  await tx.rows(sql`
    SELECT pg_advisory_xact_lock(hashtextextended(${`personnel:${organizationId}:${siteId}`}, 0))::text`);
}

/** The site's groups as stored; `version` 0 and no types while it has the ones it began with. */
export async function readPersonnelTypes(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<{ readonly types: unknown; readonly version: number }> {
  check(organizationId, siteId);
  const [row] = await db.rows<{ types: unknown; version: number }>(sql`
    SELECT types, version FROM public.personnel_types
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return Object.freeze(row === undefined ? { types: null, version: 0 } : { ...row });
}

/** Saves the site's groups as the next version. Hold `lockSitePersonnel`. */
export async function writePersonnelTypes(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  types: readonly PersonnelType[],
  actor: string,
): Promise<void> {
  check(organizationId, siteId);
  if (!isUserId(actor)) throw new TypeError("Not a person.");
  await tx.execute(sql`
    INSERT INTO public.personnel_types (organization_id, site_id, types, version, changed_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${JSON.stringify(types)}::jsonb, 1,
      ${actor}::uuid)
    ON CONFLICT (organization_id, site_id) DO UPDATE
    SET types = excluded.types, version = personnel_types.version + 1,
        changed_by = excluded.changed_by, changed_at = clock_timestamp()`);
}

/** A site's profiles in their order (`userId`: only the one linked to that account). */
export async function listPersonnelProfiles(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  only: { readonly userId?: string } = {},
): Promise<readonly StoredPersonnelProfile[]> {
  check(organizationId, siteId);
  const whose = only.userId ?? null;
  if (whose !== null && !isUserId(whose)) return Object.freeze([]);
  const rows = await db.rows<{
    id: string;
    slug: string;
    type_key: string;
    user_id: string | null;
    user_name: string | null;
    listed: boolean;
    details: unknown;
    version: number;
  }>(sql`
    SELECT p.id::text AS id, p.slug, p.type_key, p.user_id::text AS user_id,
      u.display_name AS user_name, p.listed, p.details, p.version
    FROM public.personnel_profiles p LEFT JOIN public.users u ON u.id = p.user_id
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND (${whose}::uuid IS NULL OR p.user_id = ${whose}::uuid)
    ORDER BY p.position, p.slug`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        slug: r.slug,
        type: r.type_key,
        userId: r.user_id,
        userName: r.user_name,
        listed: r.listed,
        details: r.details,
        version: r.version,
      }),
    ),
  );
}

/** The organization's sites that have a profile linked to this account, by name. */
export async function sitesWithProfileOf(
  db: Queryable,
  organizationId: OrganizationId,
  userId: string,
): Promise<readonly SiteId[]> {
  if (!isOrganizationId(organizationId) || !isUserId(userId)) return Object.freeze([]);
  const rows = await db.rows<{ id: string }>(sql`
    SELECT s.id::text AS id
    FROM public.personnel_profiles p
    JOIN public.sites s ON s.organization_id = p.organization_id AND s.id = p.site_id
    WHERE p.organization_id = ${organizationId}::uuid AND p.user_id = ${userId}::uuid
    ORDER BY s.name, s.id`);
  return Object.freeze(rows.map((r) => r.id).filter(isSiteId));
}

/** Adds a profile, last in the site's order. Hold `lockSitePersonnel`. */
export async function insertPersonnelProfile(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  profile: {
    readonly id: string;
    readonly slug: string;
    readonly type: string;
    readonly userId: string | null;
    readonly listed: boolean;
    readonly details: PersonnelProfile;
  },
  actor: string,
): Promise<void> {
  check(organizationId, siteId);
  if (!isUserId(actor) || !isRecordId(profile.id)) throw new TypeError("Not an ID.");
  await tx.execute(sql`
    INSERT INTO public.personnel_profiles
      (organization_id, site_id, id, slug, type_key, user_id, listed, position, details, version,
       changed_by)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, ${profile.id}::uuid, ${profile.slug},
      ${profile.type}, ${profile.userId}::uuid, ${profile.listed}::boolean,
      coalesce(max(q.position) + 1, 0), ${JSON.stringify(profile.details)}::jsonb, 1, ${actor}::uuid
    FROM public.personnel_profiles q
    WHERE q.organization_id = ${organizationId}::uuid AND q.site_id = ${siteId}::uuid`);
}

/** Saves a profile's next version; false when it isn't at `expectedVersion`. */
export async function updatePersonnelProfile(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  profile: {
    readonly id: string;
    readonly slug: string;
    readonly type: string;
    readonly userId: string | null;
    readonly listed: boolean;
    readonly details: PersonnelProfile;
  },
  expectedVersion: number,
  actor: string,
): Promise<boolean> {
  check(organizationId, siteId);
  if (!isUserId(actor)) throw new TypeError("Not an ID.");
  const changed = await tx.execute(sql`
    UPDATE public.personnel_profiles
    SET slug = ${profile.slug}, type_key = ${profile.type}, user_id = ${profile.userId}::uuid,
        listed = ${profile.listed}::boolean, details = ${JSON.stringify(profile.details)}::jsonb,
        version = version + 1, changed_by = ${actor}::uuid, changed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${profile.id}::uuid AND version = ${expectedVersion}::integer`);
  return changed === 1;
}

/** Takes someone off the site for good; false when the profile isn't at `expectedVersion`. */
export async function deletePersonnelProfile(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  expectedVersion: number,
): Promise<boolean> {
  check(organizationId, siteId);
  const gone = await tx.execute(sql`
    DELETE FROM public.personnel_profiles
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid AND version = ${expectedVersion}::integer`);
  return gone === 1;
}

/** Puts a site's profiles in the order given (every one of them). Hold `lockSitePersonnel`. */
export async function orderPersonnelProfiles(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
): Promise<void> {
  check(organizationId, siteId);
  await tx.execute(sql`
    UPDATE public.personnel_profiles p SET position = o.n - 1
    FROM unnest(${[...ids]}::uuid[]) WITH ORDINALITY AS o (id, n)
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.id = o.id AND p.position <> o.n - 1`);
}

/** Writes the change log. */
export async function insertPersonnelEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  event: {
    readonly action: PersonnelAction;
    readonly profileId: string | null;
    readonly name: string;
  },
  actor: string,
): Promise<void> {
  check(organizationId, siteId);
  await tx.execute(sql`
    INSERT INTO public.personnel_events (organization_id, site_id, profile_id, action, name, actor_id)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${event.profileId}::uuid, ${event.action},
      ${event.name}, ${actor}::uuid)`);
}

/**
 * The site's people for its public pages: listed ones, and of each only the
 * fields turned on, worked out in the database (0740). The caller checks it
 * with core's `publicPeopleOf` before drawing it.
 */
export async function readPublicPersonnel(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<unknown> {
  check(organizationId, siteId);
  const [row] = await tx.rows<{ found: unknown }>(sql`
    SELECT public.public_site_personnel(${organizationId}::uuid, ${siteId}::uuid) AS found`);
  return row?.found ?? null;
}
