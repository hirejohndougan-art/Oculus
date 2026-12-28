/**
 * Which of the organization's site pages, global blocks and exhibits name a
 * record (T-207i), and which exhibits visitors see name one they no longer
 * can. Read through the ID indexes of `site_page_parts` (D-1030), so no
 * page is read whole. Loaded on demand (S-188's start-up budget).
 *
 * Nothing here decides who may be told what: the service does.
 */
import type { OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import type { PartKind } from "./site-page-parts.js";
import { sql } from "./sql.js";

/** One place a record is used: a page, a global block, or an exhibit's own header or menus. */
export interface RecordPageUse {
  readonly recordId: string;
  readonly siteId: string;
  readonly siteName: string;
  readonly id: string;
  readonly kind: PartKind;
  /** Visitors see it there now, and what the place is called there. */
  readonly live: boolean;
  readonly liveName: string | null;
  /** It would be there with everything published, and what the place would be called. */
  readonly next: boolean;
  readonly nextName: string | null;
  /** The exhibit it is in, live and as it would be. */
  readonly liveExhibit: { readonly id: string; readonly name: string } | null;
  readonly nextExhibit: { readonly id: string; readonly name: string } | null;
}

/** The most uses one read lists. */
export const MAX_PAGE_USES = 500;
/** The same for one site's, asked about all of its pictures at once (S-2810). */
export const MAX_SITE_USES = 5000;

/** Where these records are used, live or drafted, on every site of the organization, or on `siteId` alone. */
export async function pageUsesOfRecords(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
  siteId?: string,
): Promise<readonly RecordPageUse[]> {
  if (recordIds.length === 0) return [];
  const wanted = sql`${[...recordIds]}::uuid[]`;
  const exhibit = (live: boolean) => sql`(
    SELECT jsonb_build_object('id', e.id, 'name',
             coalesce(CASE WHEN ${live} THEN e.live_name ELSE e.next_name END, ''))
    FROM public.site_page_parts e
    WHERE e.organization_id = p.organization_id AND e.site_id = p.site_id
      AND e.id = CASE WHEN p.kind = 'exhibit' THEN p.id ELSE (
        SELECT x.exhibit_id FROM public.site_exhibit_pages x
        WHERE x.organization_id = p.organization_id AND x.site_id = p.site_id
          AND x.live = ${live} AND x.page_id = p.id) END)`;
  return db.rows<RecordPageUse & Record<string, unknown>>(sql`
    SELECT w.id::text AS "recordId", p.site_id::text AS "siteId", s.name AS "siteName",
           p.id::text AS id, p.kind,
           coalesce(p.live_refs @> ARRAY[w.id], false) AS live, p.live_name AS "liveName",
           coalesce(p.next_refs @> ARRAY[w.id], false) AS next, p.next_name AS "nextName",
           ${exhibit(true)} AS "liveExhibit", ${exhibit(false)} AS "nextExhibit"
    FROM (
      SELECT * FROM public.site_page_parts
      WHERE organization_id = ${organizationId}::uuid AND live_refs && ${wanted}
      UNION
      SELECT * FROM public.site_page_parts
      WHERE organization_id = ${organizationId}::uuid AND next_refs && ${wanted}) p
    JOIN public.sites s ON s.organization_id = p.organization_id AND s.id = p.site_id
    CROSS JOIN LATERAL unnest(${wanted}) AS w(id)
    WHERE (p.live_refs @> ARRAY[w.id] OR p.next_refs @> ARRAY[w.id])
      -- One in the Trash uses nothing: it can't be opened (S-2940).
      AND NOT EXISTS (
        SELECT 1 FROM public.site_exhibits_put_away a
        WHERE a.organization_id = p.organization_id AND a.site_id = p.site_id
          AND a.place = 'trash'
          AND a.exhibit_id = coalesce((
            SELECT x.exhibit_id FROM public.site_exhibit_pages x
            WHERE x.organization_id = p.organization_id AND x.site_id = p.site_id
              AND NOT x.live AND x.page_id = p.id), p.id))
      AND (${siteId === undefined} OR p.site_id = ${siteId ?? null}::uuid)
    ORDER BY w.id, s.name, p.site_id, p.kind, coalesce(p.live_position, p.next_position), p.id
    LIMIT ${siteId === undefined ? MAX_PAGE_USES : MAX_SITE_USES}`);
}

/** An item an exhibit still names and visitors can no longer see. */
export interface GoneExhibitItem {
  readonly siteId: string;
  readonly exhibitId: string;
  readonly exhibitName: string;
  readonly recordId: string;
  /** The page or header that names it, by its live name. */
  readonly placeId: string;
  readonly placeKind: PartKind;
  readonly placeName: string;
  readonly deleted: boolean;
  /** When it went, as ISO. */
  readonly at: string;
}

/** The most gone items one read lists. */
export const MAX_GONE_ITEMS = 500;

/**
 * What the published exhibits of these sites (`exhibitIds`: only those)
 * name and visitors can't see any more: a record that was published once
 * and isn't public on the site now, or was deleted. One the design's draft
 * no longer names is left out: someone has dealt with it, and only has to
 * publish the exhibit. One never published was never there to leave.
 */
export async function goneExhibitItems(
  db: Queryable,
  organizationId: OrganizationId,
  siteIds: readonly string[] | "all",
  exhibitIds?: readonly string[],
): Promise<readonly GoneExhibitItem[]> {
  if (siteIds !== "all" && siteIds.length === 0) return [];
  return db.rows<GoneExhibitItem & Record<string, unknown>>(sql`
    WITH places AS (
      SELECT e.site_id, e.id AS exhibit_id, coalesce(e.live_name, '') AS exhibit_name,
             p.id, p.kind, coalesce(p.live_name, '') AS name, p.live_refs, p.next_refs,
             coalesce(x.position, -1) AS place
      FROM public.site_page_parts e
      LEFT JOIN public.site_exhibit_pages x
        ON x.organization_id = e.organization_id AND x.site_id = e.site_id AND x.live
       AND x.exhibit_id = e.id
      JOIN public.site_page_parts p
        ON p.organization_id = e.organization_id AND p.site_id = e.site_id
       AND p.id IN (x.page_id, e.id)
      WHERE e.organization_id = ${organizationId}::uuid AND e.kind = 'exhibit'
        AND e.live IS NOT NULL AND p.live IS NOT NULL
        AND (${siteIds === "all"} OR e.site_id = ANY (${siteIds === "all" ? [] : [...siteIds]}::uuid[]))
        AND (${exhibitIds === undefined} OR e.id = ANY (${[...(exhibitIds ?? [])]}::uuid[]))
    ), named AS (
      SELECT p.site_id, p.exhibit_id, p.exhibit_name, p.id, p.kind, p.name,
             min(p.place) AS place, i.id AS record_id
      FROM places p CROSS JOIN LATERAL unnest(p.live_refs) AS i(id)
      WHERE i.id = ANY (p.next_refs)
      GROUP BY 1, 2, 3, 4, 5, 6, i.id
    )
    SELECT n.site_id::text AS "siteId", n.exhibit_id::text AS "exhibitId",
           n.exhibit_name AS "exhibitName", n.record_id::text AS "recordId",
           n.id::text AS "placeId", n.kind AS "placeKind", n.name AS "placeName",
           r.id IS NULL AS deleted,
           to_char(coalesce(went.at, r.updated_at, now()) AT TIME ZONE 'UTC',
                   'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM named n
    LEFT JOIN public.records r
      ON r.organization_id = ${organizationId}::uuid AND r.id = n.record_id
    -- When it last left the public: a withdrawal or a deletion.
    LEFT JOIN LATERAL (
      SELECT max(v.recorded_at) AS at FROM public.record_versions v
      WHERE v.organization_id = ${organizationId}::uuid AND v.record_id = n.record_id
        AND v.action IN ('withdraw', 'delete')) went ON true
    -- Public on its own site, another of the organization's, it still shows (T-207j).
    WHERE (r.id IS NULL
           OR NOT (public.record_public_on_site(r, n.site_id)
                   OR (r.site_id IS NOT NULL AND public.record_public_on_site(r, r.site_id))))
      AND EXISTS (SELECT 1 FROM public.record_versions v
                  WHERE v.organization_id = ${organizationId}::uuid AND v.record_id = n.record_id
                    AND v.action = 'publish')
    ORDER BY n.exhibit_name, n.exhibit_id, n.place, n.id, n.record_id
    LIMIT ${MAX_GONE_ITEMS}`);
}
