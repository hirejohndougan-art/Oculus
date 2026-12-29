/**
 * Visitor analytics and heatmaps (T-203, D-970; 0980): a site's settings, the
 * Google Analytics ID every site shares, what a page's visit adds, and the
 * report. Nothing here holds a name, an address or a user agent: a visitor is
 * a keyed hash, made by the caller, of a random ID in that site's cookie.
 */
import type { OrganizationId, SiteId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";

/** What a counted click opened, or `view` and `form`. */
export type InsightKind = "view" | "page" | "button" | "file" | "out" | "email" | "phone" | "form";
export const CLICK_KINDS = ["page", "button", "file", "out", "email", "phone"] as const;
/** Computer, tablet, phone: a device's number is its place here. */
export const INSIGHT_DEVICES = ["desktop", "tablet", "phone"] as const;
/** How long a site may keep what it counted, in days. */
export const INSIGHT_KEEP_DAYS = [90, 180, 400, 800] as const;
/** Each part of a page is divided into this many spots across and down. */
export const SPOT_GRID = 40;
/** The most rows a day, a site: past them, only rows already there are added to. */
export const MAX_VISITORS_A_DAY = 50_000;
export const MAX_COUNTS_A_DAY = 10_000;
/** The most spots of one layout of a page on one device. */
export const MAX_SPOTS = 6000;
/**
 * The most spots of all a site's maps. A search's page has as many layouts as
 * it has answers, so a limit for each layout alone never stops the table;
 * past this, a new spot waits until old ones are forgotten.
 */
export const MAX_SITE_SPOTS = 200_000;

export interface InsightSettings {
  readonly counting: boolean;
  readonly heatmaps: boolean;
  readonly notice: "notice" | "ask";
  readonly words: string | null;
  readonly keepDays: number;
  readonly googleId: string | null;
}

/** A site that has never been asked: nothing is counted. */
export const DEFAULT_INSIGHTS: InsightSettings = Object.freeze({
  counting: false,
  heatmaps: true,
  notice: "notice",
  words: null,
  keepDays: 400,
  googleId: null,
});

export async function readInsightSettings(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<InsightSettings> {
  const [row] = await db.rows<InsightSettings>(sql`
    SELECT counting, heatmaps, notice, words, keep_days AS "keepDays", google_id AS "googleId"
    FROM public.site_insights
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return row ?? DEFAULT_INSIGHTS;
}

export async function writeInsightSettings(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  settings: InsightSettings,
  actor: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.site_insights
      (organization_id, site_id, counting, heatmaps, notice, words, keep_days, google_id, changed_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${settings.counting}, ${settings.heatmaps},
            ${settings.notice}, ${settings.words}, ${settings.keepDays}, ${settings.googleId},
            ${actor}::uuid)
    ON CONFLICT (organization_id, site_id) DO UPDATE
      SET counting = EXCLUDED.counting, heatmaps = EXCLUDED.heatmaps, notice = EXCLUDED.notice,
          words = EXCLUDED.words, keep_days = EXCLUDED.keep_days, google_id = EXCLUDED.google_id,
          changed_by = EXCLUDED.changed_by, changed_at = clock_timestamp()`);
}

/** The measurement ID every site of the organization shares, if any. */
export async function readSharedGoogleId(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<string | null> {
  const [row] = await db.rows<{ id: string | null }>(sql`
    SELECT google_id AS id FROM public.organization_google_analytics
    WHERE organization_id = ${organizationId}::uuid`);
  return row?.id ?? null;
}

export async function writeSharedGoogleId(
  db: Queryable,
  organizationId: OrganizationId,
  googleId: string | null,
  actor: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.organization_google_analytics (organization_id, google_id, changed_by)
    VALUES (${organizationId}::uuid, ${googleId}, ${actor}::uuid)
    ON CONFLICT (organization_id) DO UPDATE
      SET google_id = EXCLUDED.google_id, changed_by = EXCLUDED.changed_by,
          changed_at = clock_timestamp()`);
}

/** What one message from a page adds, already checked by the caller. */
export interface InsightVisit {
  readonly organizationId: string;
  readonly siteId: string;
  /** `YYYY-MM-DD`, in UTC. */
  readonly day: string;
  readonly page: string;
  readonly layout: string;
  readonly device: 0 | 1 | 2;
  /** The page was opened (its first message only). */
  readonly view?: {
    /** The visitor's hash; left out when their browser keeps no cookie. */
    readonly visitor?: string;
    readonly isNew: boolean;
    readonly source: string;
    readonly campaign: string;
  };
  readonly clicks: readonly {
    readonly kind: InsightKind;
    readonly target: string;
    readonly label: string;
  }[];
  readonly spots: readonly { readonly part: string; readonly x: number; readonly y: number }[];
}

/** The same rows added up, so one statement never names a row twice. */
function tally<T>(rows: readonly T[], key: (row: T) => string): { row: T; n: number }[] {
  const out = new Map<string, { row: T; n: number }>();
  for (const row of rows) {
    const k = key(row);
    const held = out.get(k);
    if (held === undefined) out.set(k, { row, n: 1 });
    else held.n += 1;
  }
  return [...out.values()];
}

/** Adds one page's message, in one transaction. */
export async function addInsights(db: Database, visit: InsightVisit): Promise<void> {
  const { organizationId: org, siteId: site, day, page, view } = visit;
  await db.transaction(async (tx) => {
    if (view?.visitor !== undefined) {
      const added = await tx.execute(sql`
        UPDATE public.insight_visits SET views = views + 1
        WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
          AND day = ${day}::date AND visitor = ${view.visitor}`);
      if (added === 0) {
        await tx.execute(sql`
          INSERT INTO public.insight_visits AS v
            (organization_id, site_id, day, visitor, is_new, device, source, campaign, entry, views)
          SELECT ${org}::uuid, ${site}::uuid, ${day}::date, ${view.visitor}, ${view.isNew},
                 ${visit.device}, ${view.source}, ${view.campaign}, ${page}, 1
          WHERE (SELECT count(*) FROM public.insight_visits
                 WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
                   AND day = ${day}::date) < ${MAX_VISITORS_A_DAY}
          ON CONFLICT (organization_id, site_id, day, visitor) DO UPDATE SET views = v.views + 1`);
      }
    }
    const counted = tally(
      [
        ...(view === undefined ? [] : [{ kind: "view" as InsightKind, target: "", label: "" }]),
        ...visit.clicks,
      ],
      (c) => `${c.kind}\u0000${c.target}`,
    );
    if (counted.length > 0) {
      await tx.execute(sql`
        INSERT INTO public.insight_counts AS c
          (organization_id, site_id, day, kind, page, target, label, count)
        SELECT ${org}::uuid, ${site}::uuid, ${day}::date, x.kind, ${page}, x.target, x.label, x.n
        FROM unnest(${counted.map((c) => c.row.kind)}::text[],
                    ${counted.map((c) => c.row.target)}::text[],
                    ${counted.map((c) => c.row.label)}::text[],
                    ${counted.map((c) => c.n)}::integer[]) AS x(kind, target, label, n)
        WHERE EXISTS (SELECT 1 FROM public.insight_counts o
                      WHERE o.organization_id = ${org}::uuid AND o.site_id = ${site}::uuid
                        AND o.day = ${day}::date AND o.kind = x.kind AND o.page = ${page}
                        AND o.target = x.target)
           OR (SELECT count(*) FROM public.insight_counts
               WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
                 AND day = ${day}::date) < ${MAX_COUNTS_A_DAY}
        -- One order for every writer, so two never wait on each other.
        ORDER BY x.kind, x.target
        ON CONFLICT (organization_id, site_id, day, kind, page, target)
        DO UPDATE SET count = c.count + EXCLUDED.count`);
    }
    const spots = tally(visit.spots, (s) => `${s.part}\u0000${String(s.x)}\u0000${String(s.y)}`);
    if (spots.length > 0) {
      await tx.execute(sql`
        INSERT INTO public.insight_spots AS s
          (organization_id, site_id, page, layout, device, part, x, y, count, last_day)
        SELECT ${org}::uuid, ${site}::uuid, ${page}, ${visit.layout}, ${visit.device},
               k.part, k.x, k.y, k.n, ${day}::date
        FROM unnest(${spots.map((s) => s.row.part)}::text[],
                    ${spots.map((s) => s.row.x)}::smallint[],
                    ${spots.map((s) => s.row.y)}::smallint[],
                    ${spots.map((s) => s.n)}::integer[]) AS k(part, x, y, n)
        WHERE EXISTS (SELECT 1 FROM public.insight_spots o
                      WHERE o.organization_id = ${org}::uuid AND o.site_id = ${site}::uuid
                        AND o.page = ${page} AND o.layout = ${visit.layout}
                        AND o.device = ${visit.device} AND o.part = k.part
                        AND o.x = k.x AND o.y = k.y)
           OR ((k.part = 'scroll'
                OR (SELECT count(*) FROM public.insight_spots
                    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
                      AND page = ${page} AND layout = ${visit.layout}
                      AND device = ${visit.device}) < ${MAX_SPOTS})
               AND (SELECT count(*) FROM public.insight_spots
                    WHERE organization_id = ${org}::uuid
                      AND site_id = ${site}::uuid) < ${MAX_SITE_SPOTS})
        ORDER BY k.part, k.x, k.y
        ON CONFLICT (organization_id, site_id, page, layout, device, part, x, y)
        DO UPDATE SET count = s.count + EXCLUDED.count, last_day = EXCLUDED.last_day`);
    }
  });
}

export interface InsightTotals {
  readonly visitors: number;
  readonly returning: number;
  readonly views: number;
  readonly clicks: number;
  readonly forms: number;
}

export interface InsightReport {
  readonly totals: InsightTotals;
  /** The same number of days just before. */
  readonly previous: InsightTotals;
  /** Every day asked for, oldest first, days with nothing included. */
  readonly daily: readonly {
    readonly day: string;
    readonly visitors: number;
    readonly views: number;
  }[];
  readonly pages: readonly {
    readonly address: string;
    readonly title: string | null;
    readonly count: number;
  }[];
  readonly links: readonly {
    readonly kind: InsightKind;
    readonly target: string;
    readonly label: string;
    readonly count: number;
  }[];
  readonly forms: readonly { readonly address: string; readonly count: number }[];
  /** Visits (a visitor's day) by where they came from; "" for an address typed, a bookmark or an app. */
  readonly sources: readonly { readonly source: string; readonly count: number }[];
  readonly campaigns: readonly {
    readonly campaign: string;
    readonly source: string;
    readonly count: number;
  }[];
  readonly devices: readonly { readonly device: string; readonly count: number }[];
}

const TOP = 25;

async function totalsOf(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
  from: string,
  to: string,
): Promise<InsightTotals> {
  const [people] = await db.rows<{ visitors: number; returning: number }>(sql`
    SELECT count(DISTINCT visitor)::integer AS visitors,
           (count(DISTINCT visitor) FILTER (WHERE NOT is_new))::integer AS returning
    FROM public.insight_visits
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
      AND day BETWEEN ${from}::date AND ${to}::date`);
  const [counts] = await db.rows<{ views: string; clicks: string; forms: string }>(sql`
    SELECT coalesce(sum(count) FILTER (WHERE kind = 'view'), 0)::text AS views,
           coalesce(sum(count) FILTER (WHERE kind NOT IN ('view', 'form')), 0)::text AS clicks,
           coalesce(sum(count) FILTER (WHERE kind = 'form'), 0)::text AS forms
    FROM public.insight_counts
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
      AND day BETWEEN ${from}::date AND ${to}::date`);
  return {
    visitors: people?.visitors ?? 0,
    returning: people?.returning ?? 0,
    views: Number(counts?.views ?? 0),
    clicks: Number(counts?.clicks ?? 0),
    forms: Number(counts?.forms ?? 0),
  };
}

const plusDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** One site's visitors between two days (both included). */
export async function insightReport(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
  from: string,
  to: string,
): Promise<InsightReport> {
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  const span = sql`organization_id = ${org}::uuid AND site_id = ${site}::uuid
    AND day BETWEEN ${from}::date AND ${to}::date`;
  const totals = await totalsOf(db, org, site, from, to);
  const previous = await totalsOf(db, org, site, plusDays(from, -days), plusDays(from, -1));
  const daily = await db.rows<{ day: string; visitors: number; views: number }>(sql`
    SELECT to_char(d, 'YYYY-MM-DD') AS day, coalesce(v.n, 0)::integer AS visitors,
           coalesce(c.n, 0)::integer AS views
    FROM generate_series(${from}::date::timestamp, ${to}::date::timestamp, interval '1 day') AS d
    LEFT JOIN (SELECT day, count(*) AS n FROM public.insight_visits WHERE ${span} GROUP BY day) v
      ON v.day = d::date
    LEFT JOIN (SELECT day, sum(count) AS n FROM public.insight_counts
               WHERE ${span} AND kind = 'view' GROUP BY day) c ON c.day = d::date
    ORDER BY d`);
  const pages = await insightPages(
    db,
    org,
    site,
    sql`
    SELECT page, sum(count) AS n FROM public.insight_counts
    WHERE ${span} AND kind = 'view' GROUP BY page ORDER BY 2 DESC, 1 LIMIT ${TOP}`,
  );
  const links = await db.rows<{ kind: InsightKind; target: string; label: string; count: number }>(
    sql`
    SELECT kind, target, max(label) AS label, sum(count)::integer AS count
    FROM public.insight_counts WHERE ${span} AND kind NOT IN ('view', 'form')
    GROUP BY kind, target ORDER BY 4 DESC, 2 LIMIT ${TOP}`,
  );
  const forms = await db.rows<{ address: string; count: number }>(sql`
    SELECT target AS address, sum(count)::integer AS count
    FROM public.insight_counts WHERE ${span} AND kind = 'form'
    GROUP BY target ORDER BY 2 DESC, 1 LIMIT ${TOP}`);
  const sources = await db.rows<{ source: string; count: number }>(sql`
    SELECT source, count(*)::integer AS count FROM public.insight_visits WHERE ${span}
    GROUP BY source ORDER BY 2 DESC, 1 LIMIT ${TOP}`);
  const campaigns = await db.rows<{ campaign: string; source: string; count: number }>(sql`
    SELECT campaign, source, count(*)::integer AS count FROM public.insight_visits
    WHERE ${span} AND campaign <> ''
    GROUP BY campaign, source ORDER BY 3 DESC, 1, 2 LIMIT ${TOP}`);
  const devices = await db.rows<{ device: number; count: number }>(sql`
    SELECT device, count(*)::integer AS count FROM public.insight_visits WHERE ${span}
    GROUP BY device ORDER BY 2 DESC, 1`);
  return {
    totals,
    previous,
    daily,
    pages,
    links,
    forms,
    sources,
    campaigns,
    devices: devices.map((d) => ({
      device: INSIGHT_DEVICES[d.device] ?? "desktop",
      count: d.count,
    })),
  };
}

/** A record's page address, as the pages count it. */
const RECORD_PAGE = "^/records/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$";

/** Pages with their titles now: the site's own live page there, or its record's while visitors can see it. */
async function insightPages(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
  counted: ReturnType<typeof sql>,
): Promise<{ address: string; title: string | null; count: number }[]> {
  return db.rows(sql`
    SELECT u.page AS address, u.n::integer AS count,
           coalesce(
             (SELECT p.live_name FROM public.site_page_parts p
              WHERE p.organization_id = ${org}::uuid AND p.site_id = ${site}::uuid
                AND p.live_address = u.page),
             -- By its ID, so only that record is read (S-1562), whichever site it is kept on.
             (SELECT r.title FROM public.records r
              WHERE r.organization_id = ${org}::uuid
                AND r.id = CASE WHEN u.page ~ ${RECORD_PAGE} THEN substr(u.page, 10)::uuid END
                AND public.record_public_on_site(r, ${site}::uuid))) AS title
    FROM (${counted}) u
    ORDER BY u.n DESC, u.page`);
}

export interface HeatmapPage {
  readonly address: string;
  readonly title: string | null;
  readonly count: number;
}

/** The pages with clicks on a map, most clicked first. */
export function heatmapPages(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
): Promise<readonly HeatmapPage[]> {
  return insightPages(
    db,
    org,
    site,
    sql`
    SELECT page, sum(count) AS n FROM public.insight_spots
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid AND part <> 'scroll'
    GROUP BY page ORDER BY 2 DESC, 1 LIMIT 200`,
  );
}

export interface Heatmap {
  /** The layout the clicks are of: the one asked for, or the last one clicked when it has none. */
  readonly layout: string | null;
  readonly clicks: number;
  /** Part of the page, across, down (0 to 39), clicks. */
  readonly spots: readonly (readonly [string, number, number, number])[];
  /** How many views got at least 10%, 20% … 100% of the way down. */
  readonly scroll: readonly number[];
}

/** One page's clicks on one kind of device. */
export async function heatmapOf(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
  page: string,
  device: 0 | 1 | 2,
  layout?: string,
): Promise<Heatmap> {
  const [chosen] = await db.rows<{ layout: string }>(sql`
    SELECT layout FROM public.insight_spots
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid AND page = ${page}
      AND device = ${device}
    GROUP BY layout
    ORDER BY (layout = ${layout ?? ""}) DESC, max(last_day) DESC, sum(count) DESC, layout LIMIT 1`);
  const scroll = new Array<number>(10).fill(0);
  if (chosen === undefined) return { layout: null, clicks: 0, spots: [], scroll };
  const rows = await db.rows<{ part: string; x: number; y: number; count: number }>(sql`
    SELECT part, x, y, count FROM public.insight_spots
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid AND page = ${page}
      AND device = ${device} AND layout = ${chosen.layout}
    ORDER BY count DESC, part, x, y`);
  const spots: (readonly [string, number, number, number])[] = [];
  let clicks = 0;
  for (const row of rows) {
    if (row.part === "scroll") {
      for (let i = 0; i < Math.min(10, row.y); i += 1) scroll[i] = (scroll[i] ?? 0) + row.count;
    } else {
      clicks += row.count;
      spots.push([row.part, row.x, row.y, row.count]);
    }
  }
  return { layout: chosen.layout, clicks, spots, scroll };
}

/** Deletes everything counted for a site; its settings stay. */
export async function eraseInsights(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
): Promise<void> {
  const here = sql`organization_id = ${org}::uuid AND site_id = ${site}::uuid`;
  await db.execute(sql`DELETE FROM public.insight_visits WHERE ${here}`);
  await db.execute(sql`DELETE FROM public.insight_counts WHERE ${here}`);
  await db.execute(sql`DELETE FROM public.insight_spots WHERE ${here}`);
}

/** Deletes what is older than each site keeps, whether it still counts or not. */
export async function forgetOldInsights(db: Queryable): Promise<number> {
  const old = sql`(clock_timestamp() AT TIME ZONE 'UTC')::date - i.keep_days`;
  const visits = await db.execute(sql`
    DELETE FROM public.insight_visits t USING public.site_insights i
    WHERE t.organization_id = i.organization_id AND t.site_id = i.site_id AND t.day < ${old}`);
  const counts = await db.execute(sql`
    DELETE FROM public.insight_counts t USING public.site_insights i
    WHERE t.organization_id = i.organization_id AND t.site_id = i.site_id AND t.day < ${old}`);
  const spots = await db.execute(sql`
    DELETE FROM public.insight_spots t USING public.site_insights i
    WHERE t.organization_id = i.organization_id AND t.site_id = i.site_id AND t.last_day < ${old}`);
  return visits + counts + spots;
}
