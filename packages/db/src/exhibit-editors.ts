/**
 * Who may edit one exhibit and nothing else, and where its review stands
 * (T-207f, D-1061; migration 1071). What a person holds is read with their
 * access (permissions.ts, `Access.exhibits`). Nothing here decides who may
 * do what: the service does (exhibit-editors.ts there).
 */
import type { OrganizationId, SiteId, UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { readPublicAccess } from "./site-public-access.js";
import { sql } from "./sql.js";

/** Someone who may edit an exhibit. */
export interface ExhibitEditor {
  readonly userId: UserId;
  readonly displayName: string;
}

export async function listExhibitEditors(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
): Promise<readonly ExhibitEditor[]> {
  const rows = await db.rows<{ id: string; name: string }>(sql`
    SELECT u.id::text AS id, u.display_name AS name
    FROM public.site_exhibit_editors e JOIN public.users u ON u.id = e.user_id
    WHERE e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid
      AND e.exhibit_id = ${exhibitId}::uuid
    ORDER BY lower(u.display_name), u.id`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ userId: r.id as UserId, displayName: r.name })),
  );
}

/** Gives a member the exhibit; false when they have it already. */
export async function addExhibitEditor(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
  userId: UserId,
  by: UserId,
): Promise<boolean> {
  const rows = await tx.rows(sql`
    INSERT INTO public.site_exhibit_editors
      (organization_id, site_id, exhibit_id, user_id, granted_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${exhibitId}::uuid, ${userId}::uuid,
            ${by}::uuid)
    ON CONFLICT DO NOTHING RETURNING 1`);
  return rows.length > 0;
}

/** Takes it from them; false when they didn't have it. */
export async function removeExhibitEditor(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
  userId: UserId,
): Promise<boolean> {
  const rows = await tx.rows(sql`
    DELETE FROM public.site_exhibit_editors
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND exhibit_id = ${exhibitId}::uuid AND user_id = ${userId}::uuid
    RETURNING 1`);
  return rows.length > 0;
}

/** Where an exhibit's review stands. */
export interface ExhibitReview {
  readonly state: "sent" | "returned";
  /** Who sent it, or sent it back. */
  readonly by: string;
  readonly at: string;
  readonly note?: string;
  readonly tag: string;
}

export async function readExhibitReview(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
): Promise<ExhibitReview | undefined> {
  const [row] = await db.rows<{
    state: ExhibitReview["state"];
    by: string;
    at: string;
    note: string | null;
    tag: string;
  }>(sql`
    SELECT r.state, u.display_name AS by, r.note, r.tag,
           to_char(r.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM public.site_exhibit_reviews r JOIN public.users u ON u.id = r.by_user
    WHERE r.organization_id = ${organizationId}::uuid AND r.site_id = ${siteId}::uuid
      AND r.exhibit_id = ${exhibitId}::uuid`);
  if (row === undefined) return undefined;
  const { note, ...rest } = row;
  return Object.freeze({ ...rest, ...(note === null ? {} : { note }) });
}

export async function writeExhibitReview(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
  review: {
    readonly state: ExhibitReview["state"];
    readonly by: UserId;
    readonly note: string | undefined;
    readonly tag: string;
  },
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.site_exhibit_reviews
      (organization_id, site_id, exhibit_id, state, by_user, note, tag)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${exhibitId}::uuid, ${review.state},
            ${review.by}::uuid, ${review.note ?? null}::text, ${review.tag})
    ON CONFLICT (organization_id, site_id, exhibit_id) DO UPDATE
      SET state = EXCLUDED.state, by_user = EXCLUDED.by_user, at = clock_timestamp(),
          note = EXCLUDED.note, tag = EXCLUDED.tag`);
}

/** What each of the site's exhibits in review was when it was sent, or sent back. */
export async function reviewTags(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly { readonly owner: string; readonly tag: string }[]> {
  return tx.rows<{ owner: string; tag: string }>(sql`
    SELECT exhibit_id::text AS owner, tag FROM public.site_exhibit_reviews
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
    ORDER BY exhibit_id FOR UPDATE`);
}

/** Keeps a review for the exhibit as it is now, all else the same: only its format changed. */
export async function moveReviewTag(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
  tag: string,
): Promise<void> {
  await tx.execute(sql`
    UPDATE public.site_exhibit_reviews SET tag = ${tag}
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND exhibit_id = ${exhibitId}::uuid`);
}

/** The review is over: the exhibit was published, or its draft thrown away. */
export async function endExhibitReview(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.site_exhibit_reviews
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND exhibit_id = ${exhibitId}::uuid`);
}

/** An exhibit whose review waits for someone, for the bell. */
export interface WaitingExhibit {
  readonly siteId: SiteId;
  readonly exhibitId: string;
  readonly name: string;
  readonly at: string;
}

/** The exhibits in this state: of these sites, or among these exhibits; the oldest first. */
export async function exhibitsInReview(
  db: Queryable,
  organizationId: OrganizationId,
  state: ExhibitReview["state"],
  where: { readonly sites: readonly SiteId[] } | { readonly exhibits: readonly string[] },
  limit: number,
): Promise<readonly WaitingExhibit[]> {
  const rows = await db.rows<{ site: string; id: string; name: string | null; at: string }>(sql`
    SELECT r.site_id::text AS site, r.exhibit_id::text AS id, p.next_name AS name,
           to_char(r.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM public.site_exhibit_reviews r
    JOIN public.site_page_parts p
      ON p.organization_id = r.organization_id AND p.site_id = r.site_id AND p.id = r.exhibit_id
    WHERE r.organization_id = ${organizationId}::uuid AND r.state = ${state}
      AND ${
        "sites" in where
          ? sql`r.site_id = ANY (${[...where.sites]}::uuid[])`
          : sql`r.exhibit_id = ANY (${[...where.exhibits]}::uuid[])`
      }
    ORDER BY r.at, r.exhibit_id LIMIT ${limit}`);
  return rows.map((r) =>
    Object.freeze({ siteId: r.site as SiteId, exhibitId: r.id, name: r.name ?? "", at: r.at }),
  );
}

/** Which of these IDs visitors of the site can see already: its live pages and global blocks, and records public on it. */
export async function shownOnSite(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT p.id::text AS id FROM public.site_page_parts p
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.kind IN ('page', 'global') AND p.live IS NOT NULL AND p.id = ANY (${[...ids]}::uuid[])
    UNION
    SELECT r.id::text FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ANY (${[...ids]}::uuid[])
      AND public.record_public_on_site(r, ${siteId}::uuid)`);
  return new Set(rows.map((r) => r.id));
}

/**
 * Of these IDs, the records of the organization's other sites that visitors
 * see there now (S-1090): public on their own home site, by that site's
 * rules, while that site is open to everyone (never behind a password or
 * restricted). An exhibit may use them (T-207j).
 */
export async function shownElsewhere(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.rows<{ id: string; site: string }>(sql`
    SELECT r.id::text AS id, r.site_id::text AS site FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ANY (${[...ids]}::uuid[])
      AND r.site_id IS NOT NULL AND r.site_id <> ${siteId}::uuid
      AND public.record_public_on_site(r, r.site_id)`);
  const open = new Set<string>();
  for (const site of new Set(rows.map((r) => r.site))) {
    const access = await readPublicAccess(db, organizationId, site as SiteId);
    if (access?.effective === "open") open.add(site);
  }
  return new Set(rows.flatMap((r) => (open.has(r.site) ? [r.id] : [])));
}
