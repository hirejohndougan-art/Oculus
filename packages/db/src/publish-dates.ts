/**
 * The dates a site's design, or one exhibit, is to be published on by itself
 * (T-207m, D-1081; migration 1116). `owner` is the site's own ID, or an
 * exhibit's. Loaded on demand; the caller has checked who asks.
 */
import { randomUUID } from "node:crypto";
import type { OrganizationId, SiteId, UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The furthest ahead a date may be. */
export const MAX_PUBLISH_DAYS_AHEAD = 366;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
/** A day and time on the organization's clocks, as a date and time field has it. */
const LOCAL = 'YYYY-MM-DD"T"HH24:MI';

/** A date that waits, or that came and couldn't be kept. */
export interface PublishDate {
  readonly id: string;
  readonly state: "waiting" | "failed";
  /** On the organization's clocks, `YYYY-MM-DDTHH:MM`. */
  readonly local: string;
  readonly at: string;
  readonly by: string;
  /** The draft it was set for. */
  readonly tag: string;
  readonly reason?: string;
}

/** The organization's clocks now, and its owner's open date. */
export interface PublishClock {
  readonly timeZone: string;
  readonly now: string;
  readonly date?: PublishDate;
}

export async function readPublishDate(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  owner: string,
): Promise<PublishClock> {
  const [row] = await db.rows<{
    zone: string;
    now: string;
    id: string | null;
    state: PublishDate["state"];
    local: string;
    at: string;
    by: string;
    tag: string;
    reason: string | null;
  }>(sql`
    SELECT o.time_zone AS zone, to_char(now() AT TIME ZONE o.time_zone, ${LOCAL}) AS now,
           d.id::text AS id, d.state, d.tag, d.reason, u.display_name AS by,
           to_char(d.publish_at AT TIME ZONE o.time_zone, ${LOCAL}) AS local,
           to_char(d.publish_at AT TIME ZONE 'UTC', ${ISO}) AS at
    FROM public.organizations o
    LEFT JOIN public.site_publish_dates d
      ON d.organization_id = o.id AND d.site_id = ${siteId}::uuid AND d.owner_id = ${owner}::uuid
     AND d.state IN ('waiting', 'failed')
    LEFT JOIN public.users u ON u.id = d.set_by
    WHERE o.id = ${organizationId}::uuid`);
  if (row === undefined) throw new Error("An organization has no time zone.");
  const { zone, now, id, reason, state, local, at, by, tag } = row;
  return Object.freeze({
    timeZone: zone,
    now,
    ...(id === null
      ? {}
      : {
          date: Object.freeze({
            id,
            state,
            local,
            at,
            by,
            tag,
            ...(reason === null ? {} : { reason }),
          }),
        }),
  });
}

/** Ends the owner's open date, if it has one: another was set, or a person published or threw away the draft. */
export async function cancelPublishDate(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  owner: string,
): Promise<void> {
  await tx.execute(sql`
    UPDATE public.site_publish_dates
    SET state = 'cancelled', ended_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND owner_id = ${owner}::uuid AND state IN ('waiting', 'failed')`);
}

/**
 * Sets the owner's date, in place of any other; `local` on the
 * organization's clocks, checked by the caller to be written as one. False
 * when it isn't still to come, or is too far ahead.
 */
export async function setPublishDate(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  owner: string,
  date: {
    readonly local: string;
    readonly tag: string;
    readonly confirmed: readonly object[];
    readonly by: UserId;
  },
): Promise<boolean> {
  await cancelPublishDate(tx, organizationId, siteId, owner);
  const rows = await tx.rows(sql`
    INSERT INTO public.site_publish_dates
      (organization_id, site_id, id, owner_id, publish_at, tag, confirmed, set_by)
    SELECT o.id, ${siteId}::uuid, ${randomUUID()}::uuid, ${owner}::uuid, d.at, ${date.tag},
           ${JSON.stringify(date.confirmed)}::jsonb, ${date.by}::uuid
    FROM public.organizations o
    CROSS JOIN LATERAL (SELECT ${date.local}::timestamp AT TIME ZONE o.time_zone AS at) d
    WHERE o.id = ${organizationId}::uuid AND d.at > now()
      AND d.at <= now() + make_interval(days => ${MAX_PUBLISH_DAYS_AHEAD}::integer)
    RETURNING 1`);
  return rows.length > 0;
}

/** A date that has come. */
export interface DuePublishDate {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  readonly owner: string;
  readonly tag: string;
  readonly confirmed: unknown;
  /** Whoever set it: it is published as them, if they still may. */
  readonly by: UserId;
  /** It came more than an hour ago. */
  readonly late: boolean;
}

/** The dates that have come, the earliest first. */
export async function duePublishDates(
  db: Queryable,
  limit: number,
): Promise<readonly DuePublishDate[]> {
  return db.rows<DuePublishDate & Record<string, unknown>>(sql`
    SELECT id::text AS id, organization_id::text AS "organizationId", site_id::text AS "siteId",
           owner_id::text AS owner, tag, confirmed, set_by::text AS by,
           publish_at < now() - interval '1 hour' AS late
    FROM public.site_publish_dates
    WHERE state = 'waiting' AND publish_at <= now()
    ORDER BY publish_at, id LIMIT ${limit}`);
}

/** Marks a date that has come as kept, in the publish's own transaction; false when it no longer waits. */
export async function keepPublishDate(tx: Queryable, id: string): Promise<boolean> {
  const rows = await tx.rows(sql`
    UPDATE public.site_publish_dates SET state = 'published', ended_at = clock_timestamp()
    WHERE id = ${id}::uuid AND state = 'waiting' AND publish_at <= now() RETURNING 1`);
  return rows.length > 0;
}

/** The site's dates still waiting: the site's own, and its exhibits'. */
export async function waitingPublishDates(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly { readonly id: string; readonly owner: string; readonly tag: string }[]> {
  return tx.rows<{ id: string; owner: string; tag: string }>(sql`
    SELECT id::text AS id, owner_id::text AS owner, tag FROM public.site_publish_dates
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND state = 'waiting'
    ORDER BY id FOR UPDATE`);
}

/** Puts a waiting date in its own place for the draft as it is now, all else the same: only its format changed. */
export async function movePublishDate(tx: Queryable, id: string, tag: string): Promise<void> {
  // A date never changes, so the old row ends and another takes over.
  const rows = await tx.rows(sql`
    UPDATE public.site_publish_dates SET state = 'cancelled', ended_at = clock_timestamp()
    WHERE id = ${id}::uuid AND state = 'waiting' RETURNING 1`);
  if (rows.length === 0) return;
  await tx.execute(sql`
    INSERT INTO public.site_publish_dates
      (organization_id, site_id, id, owner_id, publish_at, tag, confirmed, set_by)
    SELECT organization_id, site_id, ${randomUUID()}::uuid, owner_id, publish_at, ${tag},
           confirmed, set_by
    FROM public.site_publish_dates WHERE id = ${id}::uuid`);
}

/** Marks a date that has come as not kept, and why; false when it no longer waits. */
export async function missPublishDate(db: Queryable, id: string, reason: string): Promise<boolean> {
  const rows = await db.rows(sql`
    UPDATE public.site_publish_dates
    SET state = 'failed', ended_at = clock_timestamp(), reason = ${reason.slice(0, 2000) || "?"}
    WHERE id = ${id}::uuid AND state = 'waiting' RETURNING 1`);
  return rows.length > 0;
}

/** What the bell says of a site's dates. */
export interface PublishDateNews {
  readonly id: string;
  readonly siteId: SiteId;
  /** Left out for the site's own design. */
  readonly exhibitId?: string;
  /** The exhibit's title, or the site's name. */
  readonly name: string;
  readonly at: string;
  /** `changed`: it waits, but its draft was changed since it was set. */
  readonly what: "published" | "failed" | "changed";
}

/** What became of these sites' dates in the last `days` days, and which won't be kept as they are. */
export async function publishDateNews(
  db: Queryable,
  organizationId: OrganizationId,
  sites: readonly SiteId[],
  options: { readonly days: number; readonly limit: number },
): Promise<readonly PublishDateNews[]> {
  if (sites.length === 0) return [];
  const rows = await db.rows<{
    id: string;
    site: string;
    exhibit: string | null;
    name: string | null;
    at: string;
    what: PublishDateNews["what"];
  }>(sql`
    SELECT d.id::text AS id, d.site_id::text AS site, e.id::text AS exhibit,
           coalesce(e.next_name, s.name) AS name, n.what,
           to_char(n.at AT TIME ZONE 'UTC', ${ISO}) AS at
    FROM public.site_publish_dates d
    JOIN public.sites s ON s.organization_id = d.organization_id AND s.id = d.site_id
    LEFT JOIN public.site_page_parts e
      ON e.organization_id = d.organization_id AND e.site_id = d.site_id AND e.id = d.owner_id
     AND e.kind = 'exhibit'
    CROSS JOIN LATERAL (
      SELECT d.state AS what, d.ended_at AS at
      WHERE d.state = 'failed'
         OR (d.state = 'published'
             AND d.ended_at > now() - make_interval(days => ${options.days}::integer))
      UNION ALL
      SELECT 'changed', c.at
      FROM (
        SELECT max(c.changed_at) AS at FROM (
          SELECT p.changed_at FROM public.site_page_parts p
          WHERE p.organization_id = d.organization_id AND p.site_id = d.site_id
            AND e.id IS NOT NULL
            AND (p.id = e.id OR p.id IN (
              SELECT x.page_id FROM public.site_exhibit_pages x
              WHERE x.organization_id = d.organization_id AND x.site_id = d.site_id
                AND x.exhibit_id = e.id))
          UNION ALL
          SELECT f.changed_at FROM public.site_design_drafts f
          WHERE e.id IS NULL AND f.organization_id = d.organization_id AND f.site_id = d.site_id
        ) c) c
      WHERE d.state = 'waiting' AND c.at > d.set_at) n
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ANY (${[...sites]}::uuid[])
      -- An exhibit since thrown away has no news.
      AND (d.owner_id = d.site_id OR e.id IS NOT NULL)
    ORDER BY n.at DESC, d.id LIMIT ${options.limit}`);
  return rows.map((r) =>
    Object.freeze({
      id: r.id,
      siteId: r.site as SiteId,
      ...(r.exhibit === null ? {} : { exhibitId: r.exhibit }),
      name: r.name ?? "",
      at: r.at,
      what: r.what,
    }),
  );
}
