/**
 * Each person's profile for the people they work with, in storage (S-3170,
 * D-1500; migration 1500). STAFF ONLY, and whole: what a contact's owner
 * keeps for system managers is in it, so the service takes that out before
 * anyone else sees it. Loaded through `@oculus/db/on-demand`.
 */
import {
  isOrganizationId,
  isUserId,
  validateDisplayName,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { StaffProfile } from "@oculus/core/staff-profile";
import type { Queryable } from "./client.js";
import { MAX_MEMBERS } from "./people.js";
import { sql } from "./sql.js";

export type StaffProfileAction = "changed" | "renamed" | "photo" | "photo_removed";

export interface StoredStaffProfile {
  /** False when they only said "later". */
  readonly filled: boolean;
  readonly details: unknown;
  readonly photoMark: string | null;
  readonly version: number;
}

function check(organizationId: OrganizationId, userId: string): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isUserId(userId)) throw new TypeError("Not a person.");
}

/** Held while one person's profile changes. */
export async function lockStaffProfile(
  tx: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<void> {
  check(organizationId, userId);
  await tx.rows(sql`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`staff-profile:${organizationId}:${userId}`}, 0))::text`);
}

export async function readStaffProfile(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<StoredStaffProfile | undefined> {
  check(organizationId, userId);
  const [row] = await db.rows<{
    filled: boolean;
    details: unknown;
    photo_mark: string | null;
    version: number;
  }>(sql`
    SELECT filled, details, photo_mark::text AS photo_mark, version
    FROM public.staff_profiles
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid`);
  return row === undefined
    ? undefined
    : Object.freeze({
        filled: row.filled,
        details: row.details,
        photoMark: row.photo_mark,
        version: row.version,
      });
}

/** Saves a profile's words, keeping its photo. Hold `lockStaffProfile`. */
export async function saveStaffProfile(
  tx: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  profile: StaffProfile,
  filled: boolean,
  actor: UserId,
): Promise<void> {
  check(organizationId, userId);
  await tx.execute(sql`
    INSERT INTO public.staff_profiles
      (organization_id, user_id, filled, details, version, changed_by)
    VALUES (${organizationId}::uuid, ${userId}::uuid, ${filled}::boolean,
      ${JSON.stringify(profile)}::jsonb, 1, ${actor}::uuid)
    ON CONFLICT (organization_id, user_id) DO UPDATE
    SET filled = staff_profiles.filled OR excluded.filled, details = excluded.details,
        version = staff_profiles.version + 1, changed_by = excluded.changed_by,
        changed_at = clock_timestamp()`);
}

/** Puts a photo on a profile, or takes it off (null). Hold `lockStaffProfile`. */
export async function saveStaffPhoto(
  tx: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  photo: { readonly bytes: Uint8Array; readonly mark: string } | null,
  empty: StaffProfile,
  actor: UserId,
): Promise<void> {
  check(organizationId, userId);
  const bytes = photo === null ? null : Buffer.from(photo.bytes).toString("base64");
  await tx.execute(sql`
    INSERT INTO public.staff_profiles
      (organization_id, user_id, filled, details, photo, photo_mark, version, changed_by)
    VALUES (${organizationId}::uuid, ${userId}::uuid, ${photo !== null}::boolean,
      ${JSON.stringify(empty)}::jsonb, decode(${bytes}::text, 'base64'),
      ${photo?.mark ?? null}::uuid, 1, ${actor}::uuid)
    ON CONFLICT (organization_id, user_id) DO UPDATE
    SET filled = staff_profiles.filled OR excluded.filled, photo = excluded.photo,
        photo_mark = excluded.photo_mark, version = staff_profiles.version + 1,
        changed_by = excluded.changed_by, changed_at = clock_timestamp()`);
}

export async function readStaffPhoto(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<{ readonly bytes: Uint8Array; readonly mark: string } | undefined> {
  check(organizationId, userId);
  const [row] = await db.rows<{ photo: string; mark: string }>(sql`
    SELECT encode(photo, 'base64') AS photo, photo_mark::text AS mark
    FROM public.staff_profiles
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
      AND photo IS NOT NULL`);
  return row === undefined
    ? undefined
    : { bytes: new Uint8Array(Buffer.from(row.photo, "base64")), mark: row.mark };
}

/** Changes the name an account goes by everywhere; false when there is no such account. */
export async function renamePerson(tx: Queryable, userId: UserId, name: string): Promise<boolean> {
  if (!isUserId(userId) || validateDisplayName(name) === undefined) {
    throw new TypeError("Not a person's name.");
  }
  return (
    (await tx.execute(sql`
      UPDATE public.users SET display_name = ${name}
      WHERE id = ${userId}::uuid AND disabled_at IS NULL`)) === 1
  );
}

export async function insertStaffProfileEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  event: { readonly action: StaffProfileAction; readonly formerName?: string },
  actor: UserId,
): Promise<void> {
  check(organizationId, userId);
  await tx.execute(sql`
    INSERT INTO public.staff_profile_events
      (organization_id, user_id, action, former_name, actor_id)
    VALUES (${organizationId}::uuid, ${userId}::uuid, ${event.action},
      ${event.formerName ?? ""}, ${actor}::uuid)`);
}

export interface DirectoryRow {
  readonly userId: UserId;
  readonly displayName: string;
  readonly systemManager: boolean;
  readonly details: unknown;
  readonly photoMark: string | null;
  /** Their roles, each on one site or on every site (`siteId` null). */
  readonly roles: readonly { readonly role: string; readonly siteId: SiteId | null }[];
}

/**
 * Everyone who can sign in to the organization, by name, with what they
 * wrote and their roles; an account that is turned off is left out. One
 * person with `userId`.
 */
export async function listStaffDirectory(
  db: Queryable,
  organizationId: OrganizationId,
  only: { readonly userId?: UserId } = {},
): Promise<{ readonly people: readonly DirectoryRow[]; readonly truncated: boolean }> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  const one = only.userId ?? null;
  const rows = await db.rows<{
    id: UserId;
    display_name: string;
    system_admin: boolean;
    details: unknown;
    photo_mark: string | null;
    roles: { role: string; siteId: SiteId | null }[];
  }>(sql`
    SELECT u.id::text AS id, u.display_name, u.system_admin, p.details,
      p.photo_mark::text AS photo_mark,
      coalesce((
        SELECT jsonb_agg(DISTINCT jsonb_build_object('role', g.role, 'siteId', g.site_id))
        FROM public.role_assignments g
        WHERE g.organization_id = ${organizationId}::uuid AND g.user_id = u.id), '[]'::jsonb) AS roles
    FROM public.users u
    LEFT JOIN public.staff_profiles p
      ON p.organization_id = ${organizationId}::uuid AND p.user_id = u.id
    WHERE u.disabled_at IS NULL
      AND (${one}::uuid IS NULL OR u.id = ${one}::uuid)
      AND (u.system_admin OR EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.organization_id = ${organizationId}::uuid AND m.user_id = u.id))
    ORDER BY lower(u.display_name), u.id
    LIMIT ${MAX_MEMBERS + 1}`);
  return Object.freeze({
    people: Object.freeze(
      rows.slice(0, MAX_MEMBERS).map((r) =>
        Object.freeze({
          userId: r.id,
          displayName: r.display_name,
          systemManager: r.system_admin,
          details: r.details,
          photoMark: r.photo_mark,
          roles: Object.freeze(r.roles.map((g) => Object.freeze({ ...g }))),
        }),
      ),
    ),
    truncated: rows.length > MAX_MEMBERS,
  });
}
