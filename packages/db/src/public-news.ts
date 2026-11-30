/**
 * A site's published news posts and events, read through the public reader
 * only (T-088j2, D-176; migration 0114). Documents come back as stored: the
 * caller checks each with core before drawing it. Drafts never come back.
 */
import {
  isNewsSlug,
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";
import { MAX_PUBLIC_READ_TIME_LIMIT_MS, PUBLIC_READ_TIME_LIMIT_MS } from "./workflow.js";

/** The most a public list shows on one page. */
export const PUBLIC_NEWS_PAGE = 20;

export interface PublicNewsPage {
  readonly posts: readonly unknown[];
  readonly more: boolean;
}

export interface PublicEvent {
  readonly id: string;
  readonly document: unknown;
}

export interface PublicEventsPage {
  readonly events: readonly PublicEvent[];
  readonly more: boolean;
  /** The organization's time zone (0029), to show times in. */
  readonly timeZone: string;
}

export interface PublicEventRead extends PublicEvent {
  readonly timeZone: string;
}

async function readOnly<T>(
  db: Database,
  timeLimitMs: number | undefined,
  work: (tx: Queryable) => Promise<T>,
): Promise<T> {
  const limit = timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PUBLIC_READ_TIME_LIMIT_MS) {
    throw new RangeError("Not a time limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limit)}, true)`,
    );
    return work(tx);
  });
}

const objectOf = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const zoneOf = (value: unknown): string => (typeof value === "string" ? value : "UTC");

/** One page (1-based) of the site's published posts, newest first. */
export async function readPublicNews(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  page: number,
  options: { readonly timeLimitMs?: number } = {},
): Promise<PublicNewsPage | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  if (!Number.isSafeInteger(page) || page < 1) return undefined;
  return readOnly(db, options.timeLimitMs, async (tx) => {
    const [row] = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_news(${organizationId}::uuid, ${siteId}::uuid,
        ${(page - 1) * PUBLIC_NEWS_PAGE}::integer, ${PUBLIC_NEWS_PAGE}::integer) AS found`);
    const found = objectOf(row?.found);
    if (found === undefined) return undefined;
    return Object.freeze({
      posts: Object.freeze(Array.isArray(found.posts) ? [...(found.posts as unknown[])] : []),
      more: found.more === true,
    });
  });
}

/** The published post at `slug`, as stored, or undefined. */
export async function readPublicNewsPost(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  slug: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<unknown> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isNewsSlug(slug)) {
    return undefined;
  }
  return readOnly(db, options.timeLimitMs, async (tx) => {
    const [row] = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_news_post(${organizationId}::uuid, ${siteId}::uuid, ${slug})
        AS found`);
    return row?.found ?? undefined;
  });
}

/** One page (1-based) of the site's published events not over at `now`, soonest first. */
export async function readPublicEvents(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  now: Date,
  page: number,
  options: { readonly timeLimitMs?: number } = {},
): Promise<PublicEventsPage | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  if (!Number.isSafeInteger(page) || page < 1 || Number.isNaN(now.getTime())) return undefined;
  return readOnly(db, options.timeLimitMs, async (tx) => {
    const [row] = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_events(${organizationId}::uuid, ${siteId}::uuid,
        ${now.toISOString()}::timestamptz, ${(page - 1) * PUBLIC_NEWS_PAGE}::integer,
        ${PUBLIC_NEWS_PAGE}::integer) AS found`);
    const found = objectOf(row?.found);
    if (found === undefined) return undefined;
    const events: PublicEvent[] = [];
    for (const item of Array.isArray(found.events) ? (found.events as unknown[]) : []) {
      const e = objectOf(item);
      if (e !== undefined && typeof e.id === "string") {
        events.push(Object.freeze({ id: e.id, document: e.document }));
      }
    }
    return Object.freeze({
      events: Object.freeze(events),
      more: found.more === true,
      timeZone: zoneOf(found.timeZone),
    });
  });
}

/** The published event with this ID, as stored, or undefined. */
export async function readPublicEvent(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<PublicEventRead | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(id)) {
    return undefined;
  }
  return readOnly(db, options.timeLimitMs, async (tx) => {
    const [row] = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_event(${organizationId}::uuid, ${siteId}::uuid, ${id}::uuid)
        AS found`);
    const found = objectOf(row?.found);
    if (found === undefined || typeof found.id !== "string") return undefined;
    return Object.freeze({
      id: found.id,
      document: found.document,
      timeZone: zoneOf(found.timeZone),
    });
  });
}
