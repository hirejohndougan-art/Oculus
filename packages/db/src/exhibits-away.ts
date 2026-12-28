/**
 * Exhibits that are off the site and kept: past ones, and those in the Trash
 * until they are erased (S-2940, D-1410; migration 1410). Their pages stay
 * in `site_page_parts` as drafts, so nothing here holds or shows what they
 * say. Loaded on demand. Nothing here decides who may do what: the service
 * does, in the same transaction.
 */
import { isOrganizationId, isSiteId, type OrganizationId, type SiteId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { publicRead } from "./public-look.js";
import { sql } from "./sql.js";

/** How long an exhibit stays in the Trash. */
export const TRASH_DAYS = 30;

export type AwayPlace = "past" | "trash";

export interface ExhibitAway {
  readonly place: AwayPlace;
  /** It had been on the site. */
  readonly wasLive: boolean;
  /** Who moved it; left out when its last day on view was over. */
  readonly by?: string;
  readonly at: string;
  /** When one in the Trash is erased for good. */
  readonly eraseAt?: string;
}

/** Where the exhibit is kept, or undefined while it is on the site or a draft. */
export async function readExhibitAway(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
): Promise<ExhibitAway | undefined> {
  const [row] = await db.rows<{
    place: AwayPlace;
    wasLive: boolean;
    by: string | null;
    at: string;
    eraseAt: string | null;
  }>(sql`
    SELECT a.place, a.was_live AS "wasLive", u.display_name AS by,
           to_char(a.put_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at,
           to_char(a.erase_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "eraseAt"
    FROM public.site_exhibits_put_away a LEFT JOIN public.users u ON u.id = a.put_by
    WHERE a.organization_id = ${organizationId}::uuid AND a.site_id = ${siteId}::uuid
      AND a.exhibit_id = ${exhibitId}::uuid`);
  if (row === undefined) return undefined;
  const { place, wasLive, by, at, eraseAt } = row;
  return Object.freeze({
    place,
    wasLive,
    at,
    ...(by === null ? {} : { by }),
    ...(eraseAt === null ? {} : { eraseAt }),
  });
}

/**
 * Puts an exhibit away. `addresses`: where visitors found its pages; one
 * that was away already keeps those it had, and that it was on the site.
 */
export async function putExhibitAway(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
  how: {
    readonly place: AwayPlace;
    readonly addresses: readonly string[];
    readonly wasLive: boolean;
    readonly by: string | null;
  },
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.site_exhibits_put_away AS a
      (organization_id, site_id, exhibit_id, place, addresses, was_live, put_by, erase_at)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${exhibitId}::uuid, ${how.place},
            ${[...how.addresses]}::text[], ${how.wasLive}, ${how.by}::uuid,
            CASE WHEN ${how.place} = 'trash'
                 THEN clock_timestamp() + make_interval(days => ${TRASH_DAYS}::integer) END)
    ON CONFLICT (organization_id, site_id, exhibit_id) DO UPDATE
      SET place = EXCLUDED.place, was_live = a.was_live OR EXCLUDED.was_live,
          addresses = CASE WHEN EXCLUDED.was_live THEN EXCLUDED.addresses ELSE a.addresses END,
          put_by = EXCLUDED.put_by, put_at = clock_timestamp(), erase_at = EXCLUDED.erase_at`);
}

/** Takes one that had been on the site from the Trash to the past ones. */
export async function trashToPast(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
  by: string,
): Promise<void> {
  await tx.execute(sql`
    UPDATE public.site_exhibits_put_away
    SET place = 'past', erase_at = NULL, put_by = ${by}::uuid, put_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND exhibit_id = ${exhibitId}::uuid AND was_live`);
}

/** It is on the site or a draft again. */
export async function takeExhibitBack(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.site_exhibits_put_away
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND exhibit_id = ${exhibitId}::uuid`);
}

/** Of these parts, the first that is an exhibit in the Trash or a page of one, with the exhibit's name. */
export async function partInTrash(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
): Promise<{ readonly id: string; readonly exhibit: string } | undefined> {
  if (ids.length === 0) return undefined;
  const wanted = [...ids];
  const [row] = await db.rows<{ id: string; exhibit: string }>(sql`
    SELECT coalesce(x.page_id, a.exhibit_id)::text AS id, coalesce(e.next_name, '') AS exhibit
    FROM public.site_exhibits_put_away a
    JOIN public.site_page_parts e
      ON e.organization_id = a.organization_id AND e.site_id = a.site_id AND e.id = a.exhibit_id
    LEFT JOIN public.site_exhibit_pages x
      ON x.organization_id = a.organization_id AND x.site_id = a.site_id
     AND x.exhibit_id = a.exhibit_id AND x.page_id = ANY (${wanted}::uuid[])
    WHERE a.organization_id = ${organizationId}::uuid AND a.site_id = ${siteId}::uuid
      AND a.place = 'trash' AND (a.exhibit_id = ANY (${wanted}::uuid[]) OR x.page_id IS NOT NULL)
    LIMIT 1`);
  return row;
}

/** Whether a day (`YYYY-MM-DD`) is over, by the organization's own days. */
export async function dayIsOver(
  db: Queryable,
  organizationId: OrganizationId,
  day: string,
): Promise<boolean> {
  const [row] = await db.rows<{ over: boolean }>(sql`
    SELECT ${day} < to_char(now() AT TIME ZONE o.time_zone, 'YYYY-MM-DD') AS over
    FROM public.organizations o WHERE o.id = ${organizationId}::uuid`);
  return row?.over === true;
}

/** Of these pages, where visitors find each. */
export async function liveAddresses(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  pageIds: readonly string[],
): Promise<readonly string[]> {
  if (pageIds.length === 0) return [];
  const rows = await db.rows<{ address: string }>(sql`
    SELECT live_address AS address FROM public.site_page_parts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ANY (${[...pageIds]}::uuid[]) AND live_address IS NOT NULL
    ORDER BY 1`);
  return rows.map((r) => r.address);
}

/** An exhibit the background job has something to do with. */
export interface DueExhibit {
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  readonly id: string;
  /** Whoever published it, or put it in the Trash. */
  readonly by: string;
}

/** Live exhibits whose last day on view is over, by each organization's own days. */
export async function endedExhibits(db: Queryable, limit: number): Promise<readonly DueExhibit[]> {
  return db.rows<DueExhibit & Record<string, unknown>>(sql`
    SELECT e.organization_id::text AS "organizationId", e.site_id::text AS "siteId",
           e.id::text AS id, e.live_changed_by::text AS by
    FROM public.site_page_parts e JOIN public.organizations o ON o.id = e.organization_id
    WHERE e.kind = 'exhibit' AND e.live IS NOT NULL
      AND e.live ->> 'closesOn' < to_char(now() AT TIME ZONE o.time_zone, 'YYYY-MM-DD')
    ORDER BY e.live ->> 'closesOn', e.id LIMIT ${limit}`);
}

/** Exhibits that have been in the Trash for their thirty days. */
export async function trashDue(db: Queryable, limit: number): Promise<readonly DueExhibit[]> {
  return db.rows<DueExhibit & Record<string, unknown>>(sql`
    SELECT organization_id::text AS "organizationId", site_id::text AS "siteId",
           exhibit_id::text AS id, put_by::text AS by
    FROM public.site_exhibits_put_away
    WHERE place = 'trash' AND erase_at <= now() AND put_by IS NOT NULL
    ORDER BY erase_at, exhibit_id LIMIT ${limit}`);
}

/** Whether an exhibit that has closed had a page at this address; nothing else of it is told. */
export async function readPublicExhibitClosed(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  address: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || address.length > 200) return false;
  return publicRead(db, options, async (tx) => {
    const [row] = await tx.rows<{ closed: boolean }>(sql`
      SELECT public.public_exhibit_closed(${organizationId}::uuid, ${siteId}::uuid,
                                          ${address}) AS closed`);
    return row?.closed === true;
  });
}
