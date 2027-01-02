/**
 * Usage statistics (T-151, D-631): counters per site, day, kind and subject
 * (0622), added in batches by the public server and read by the Statistics
 * screen. No visitor is identified; see the migration.
 */
import type { OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export type UsageKind =
  "view" | "download" | "search" | "search_empty" | "referrer" | "scan" | "page" | "missed";
export const USAGE_KINDS: readonly UsageKind[] = Object.freeze([
  "view",
  "download",
  "search",
  "search_empty",
  "referrer",
  // A label's QR code opened (T-166, 0624): the record ID as subject.
  "scan",
  // The home page, browse and the site's own pages (S-626, 0816): the page's
  // address, without its query, as subject.
  "page",
  // An address nothing answered (S-2860, 1401), without its query.
  "missed",
]);
/** The most different missed addresses one site's day keeps: anyone can make one up. */
export const MAX_MISSED_A_DAY = 500;

export interface UsageCount {
  readonly organizationId: string;
  readonly siteId: string;
  /** `YYYY-MM-DD`, in UTC. */
  readonly day: string;
  readonly kind: UsageKind;
  readonly subject: string;
  readonly count: number;
}

/** The most rows one statement adds. */
export const MAX_USAGE_BATCH = 5000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A subject that names a record, as its ID: the records' own key is used to
 * find its title, not a read of every record there is (S-1540). Words that
 * aren't an ID name none.
 */
const SUBJECT_ID = sql`CASE WHEN u.subject ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                       THEN u.subject::uuid END`;

/**
 * The rows with each counter once, its counts added up: one statement can't
 * add to the same counter twice. Two that differ here can be one to the
 * database, which stores half a character (words cut at their limit) as the
 * same mark (S-1540).
 */
function eachCounterOnce(rows: readonly UsageCount[]): UsageCount[] {
  const once = new Map<string, UsageCount>();
  for (const row of rows) {
    const subject = Buffer.from(row.subject, "utf8").toString("utf8");
    const key = JSON.stringify([row.organizationId, row.siteId, row.day, row.kind, subject]);
    const held = once.get(key);
    once.set(key, { ...row, subject, count: row.count + (held?.count ?? 0) });
  }
  return [...once.values()];
}

/**
 * Adds counts in one statement per `MAX_USAGE_BATCH` rows (each counter's
 * row added to, or made). Rows that aren't well formed are dropped.
 */
export async function addUsageCounts(db: Queryable, rows: readonly UsageCount[]): Promise<number> {
  const good = eachCounterOnce(
    rows.filter(
      (r) =>
        UUID.test(r.organizationId) &&
        UUID.test(r.siteId) &&
        DAY.test(r.day) &&
        (USAGE_KINDS as readonly string[]).includes(r.kind) &&
        r.subject.length <= 200 &&
        !/[\p{Cc}]/u.test(r.subject) &&
        Number.isSafeInteger(r.count) &&
        r.count > 0,
    ),
  );
  let added = 0;
  for (let at = 0; at < good.length; at += MAX_USAGE_BATCH) {
    const part = good.slice(at, at + MAX_USAGE_BATCH);
    added += await db.execute(sql`
      INSERT INTO public.usage_counts AS u (organization_id, site_id, day, kind, subject, count)
      SELECT o, s, d, k, j, c FROM unnest(
        ${part.map((r) => r.organizationId)}::uuid[],
        ${part.map((r) => r.siteId)}::uuid[],
        ${part.map((r) => r.day)}::date[],
        ${part.map((r) => r.kind)}::text[],
        ${part.map((r) => r.subject)}::text[],
        ${part.map((r) => r.count)}::bigint[]
      ) AS x(o, s, d, k, j, c)
      -- Counters of a site removed meanwhile are dropped, never an error.
      WHERE EXISTS (SELECT 1 FROM public.sites t WHERE t.organization_id = x.o AND t.id = x.s)
        AND (x.k <> 'missed'
             OR EXISTS (SELECT 1 FROM public.usage_counts h
                        WHERE h.organization_id = x.o AND h.site_id = x.s AND h.day = x.d
                          AND h.kind = 'missed' AND h.subject = x.j)
             OR (SELECT count(*) FROM public.usage_counts h
                 WHERE h.organization_id = x.o AND h.site_id = x.s AND h.day = x.d
                   AND h.kind = 'missed') < ${MAX_MISSED_A_DAY})
      ON CONFLICT (organization_id, site_id, day, kind, subject)
      DO UPDATE SET count = u.count + EXCLUDED.count`);
  }
  return added;
}

export type UsageUnit = "day" | "month" | "year";

export interface UsageReport {
  /** Each period with something counted, oldest first: `YYYY-MM-DD` (its first day). */
  readonly periods: readonly {
    readonly period: string;
    readonly views: number;
    readonly downloads: number;
    readonly searches: number;
    readonly emptySearches: number;
    readonly scans: number;
    readonly pages: number;
  }[];
  readonly totals: {
    readonly views: number;
    readonly downloads: number;
    readonly searches: number;
    readonly emptySearches: number;
    readonly scans: number;
    readonly pages: number;
  };
  /** The most viewed pages that aren't an item's (S-626): the title of the live page there now, if any. */
  readonly topPages: readonly {
    readonly address: string;
    readonly title: string | null;
    readonly count: number;
  }[];
  /** The most viewed items, with their titles now (an item deleted since: null). */
  readonly topItems: readonly Top[];
  readonly topDownloads: readonly Top[];
  /** The labels scanned most (T-166): a title only for a record of this site, else null. */
  readonly topScans: readonly Top[];
  readonly topSearches: readonly { readonly words: string; readonly count: number }[];
  readonly emptySearches: readonly { readonly words: string; readonly count: number }[];
  readonly referrers: readonly { readonly host: string; readonly count: number }[];
}

interface Top {
  readonly recordId: string;
  readonly title: string | null;
  /** For a code of one of the site's pages or exhibits (T-207r): where it is, "" while it isn't published. */
  readonly address?: string;
  readonly count: number;
}

/** How many of each list the report gives. */
export const USAGE_TOP = 25;

/** One site's counts between two days (both included), by `unit`. */
export async function usageReport(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  from: string,
  to: string,
  unit: UsageUnit,
): Promise<UsageReport> {
  const trunc = unit === "day" ? "day" : unit === "month" ? "month" : "year";
  const where = sql`organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
    AND day BETWEEN ${from}::date AND ${to}::date`;
  const periods = await db.rows<{ period: string; kind: UsageKind; n: string }>(sql`
    SELECT to_char(date_trunc(${trunc}, day), 'YYYY-MM-DD') AS period, kind, sum(count)::text AS n
    FROM public.usage_counts
    WHERE ${where} AND kind IN ('view', 'download', 'search', 'search_empty', 'scan', 'page')
    GROUP BY 1, 2 ORDER BY 1`);
  const byPeriod = new Map<
    string,
    {
      views: number;
      downloads: number;
      searches: number;
      emptySearches: number;
      scans: number;
      pages: number;
    }
  >();
  const field = {
    view: "views",
    download: "downloads",
    search: "searches",
    search_empty: "emptySearches",
    scan: "scans",
    page: "pages",
  } as const;
  const totals = { views: 0, downloads: 0, searches: 0, emptySearches: 0, scans: 0, pages: 0 };
  for (const row of periods) {
    if (row.kind === "referrer" || row.kind === "missed") continue;
    const entry = byPeriod.get(row.period) ?? {
      views: 0,
      downloads: 0,
      searches: 0,
      emptySearches: 0,
      scans: 0,
      pages: 0,
    };
    entry[field[row.kind]] += Number(row.n);
    totals[field[row.kind]] += Number(row.n);
    byPeriod.set(row.period, entry);
  }
  const top = (kind: UsageKind) =>
    db.rows<{ subject: string; n: string; title: string | null }>(sql`
      SELECT u.subject, u.n::text AS n, r.title
      FROM (SELECT subject, sum(count) AS n FROM public.usage_counts
            WHERE ${where} AND kind = ${kind}
            GROUP BY subject ORDER BY 2 DESC, 1 LIMIT ${USAGE_TOP}) u
      LEFT JOIN public.records r
        ON r.organization_id = ${organizationId}::uuid AND r.id = ${SUBJECT_ID}
      ORDER BY u.n DESC, u.subject`);
  // A scan's subject is any record ID a visitor typed after /r/, so its
  // title is read only for a record of this site: no other site's is shown.
  // A sign's code names a page or an exhibit of this site (T-207r), by the
  // words it has now, or had while visitors could see it.
  const topScans = () =>
    db.rows<{ subject: string; n: string; title: string | null; address: string | null }>(sql`
      SELECT u.subject, u.n::text AS n, coalesce(r.title, p.live_name, p.next_name) AS title,
             CASE WHEN p.id IS NULL THEN NULL
                  ELSE coalesce(p.live_address, (
                    SELECT c.live_address FROM public.site_exhibit_pages x
                    JOIN public.site_page_parts c
                      ON c.organization_id = x.organization_id AND c.site_id = x.site_id
                     AND c.id = x.page_id
                    WHERE x.organization_id = p.organization_id AND x.site_id = p.site_id
                      AND x.live AND x.position = 0 AND x.exhibit_id = p.id), '') END AS address
      FROM (SELECT subject, sum(count) AS n FROM public.usage_counts
            WHERE ${where} AND kind = 'scan'
            GROUP BY subject ORDER BY 2 DESC, 1 LIMIT ${USAGE_TOP}) u
      LEFT JOIN public.records r
        ON r.organization_id = ${organizationId}::uuid AND r.id = ${SUBJECT_ID}
       AND r.site_id = ${siteId}::uuid
      LEFT JOIN public.site_page_parts p
        ON p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
       AND p.id::text = u.subject AND p.kind IN ('page', 'exhibit')
      ORDER BY u.n DESC, u.subject`);
  // Titles from the site's live pages (a draft's is never read).
  const topPages = () =>
    db.rows<{ subject: string; n: string; title: string | null }>(sql`
      SELECT u.subject, u.n::text AS n,
             (SELECT p.live_name FROM public.site_page_parts p
              WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
                AND p.live_address = u.subject) AS title
      FROM (SELECT subject, sum(count) AS n FROM public.usage_counts
            WHERE ${where} AND kind = 'page'
            GROUP BY subject ORDER BY 2 DESC, 1 LIMIT ${USAGE_TOP}) u
      ORDER BY u.n DESC, u.subject`);
  // One after another: `db` may be a transaction, one connection, which the
  // driver stops taking several questions at once on (S-3840).
  const items = await top("view");
  const downloads = await top("download");
  const searches = await top("search");
  const empty = await top("search_empty");
  const referrers = await top("referrer");
  const scans = await topScans();
  const pages = await topPages();
  const asTop = (rows: typeof items): Top[] =>
    rows.map((r) => ({ recordId: r.subject, title: r.title, count: Number(r.n) }));
  return {
    periods: [...byPeriod.entries()].map(([period, v]) => ({ period, ...v })),
    totals,
    topPages: pages.map((r) => ({ address: r.subject, title: r.title, count: Number(r.n) })),
    topItems: asTop(items),
    topDownloads: asTop(downloads),
    topScans: scans.map((r) => ({
      recordId: r.subject,
      title: r.title,
      ...(r.address === null ? {} : { address: r.address }),
      count: Number(r.n),
    })),
    topSearches: searches.map((r) => ({ words: r.subject, count: Number(r.n) })),
    emptySearches: empty.map((r) => ({ words: r.subject, count: Number(r.n) })),
    referrers: referrers.map((r) => ({ host: r.subject, count: Number(r.n) })),
  };
}

/** How far back missed addresses are listed, and how many at most. */
export const MISSED_DAYS = 30;
export const MISSED_LISTED = 50;

export interface MissedAddress {
  readonly address: string;
  /** How many times in the last `MISSED_DAYS` days: times, never people. */
  readonly count: number;
}

/**
 * Addresses tried on a site that found nothing (S-2860), most tried first:
 * not those sent on since, answered by a page of the site now, or ignored.
 */
export async function listMissedAddresses(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<readonly MissedAddress[]> {
  const rows = await db.rows<{ address: string; n: string }>(sql`
    SELECT u.subject AS address, sum(u.count)::text AS n
    FROM public.usage_counts u
    WHERE u.organization_id = ${organizationId}::uuid AND u.site_id = ${siteId}::uuid
      AND u.kind = 'missed' AND u.day > (now() AT TIME ZONE 'UTC')::date - ${MISSED_DAYS}::integer
      AND NOT EXISTS (SELECT 1 FROM public.site_redirects r
                      WHERE r.organization_id = u.organization_id AND r.site_id = u.site_id
                        AND r.from_path = u.subject)
      AND NOT EXISTS (SELECT 1 FROM public.site_page_parts p
                      WHERE p.organization_id = u.organization_id AND p.site_id = u.site_id
                        AND p.live_address = u.subject)
      AND NOT EXISTS (SELECT 1 FROM public.site_ignored_addresses i
                      WHERE i.organization_id = u.organization_id AND i.site_id = u.site_id
                        AND i.address = u.subject)
    GROUP BY u.subject ORDER BY sum(u.count) DESC, u.subject LIMIT ${MISSED_LISTED}`);
  return rows.map((r) => ({ address: r.address, count: Number(r.n) }));
}

/** Leaves one out of that list from now on, or puts it back. */
export async function ignoreMissedAddress(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  address: string,
  ignore: boolean,
): Promise<void> {
  await db.execute(
    ignore
      ? sql`
        INSERT INTO public.site_ignored_addresses (organization_id, site_id, address)
        VALUES (${organizationId}::uuid, ${siteId}::uuid, ${address})
        ON CONFLICT DO NOTHING`
      : sql`
        DELETE FROM public.site_ignored_addresses
        WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
          AND address = ${address}`,
  );
}
