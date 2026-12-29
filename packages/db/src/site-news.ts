/**
 * A site's news posts and events (T-088j1, D-176; migration 0241). Reads
 * return the stored document as it is; the service checks it with core
 * (`validateNewsPost`, `validateSiteEvent`) before writing and again when
 * reading. Nothing here decides who may do what. Every query names one
 * organization and site (D-019).
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  issue,
  type NewsPost,
  type OrganizationId,
  type SiteEvent,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0241's tables (D-067 allow-list, roles.ts). */
export const SITE_NEWS_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    site_news_posts: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    site_events: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  });

/** The most posts, or events, a site's list reads at once. */
export const SITE_NEWS_LIST_LIMIT = 500;

export type NewsState = "draft" | "published";
export type NewsKind = "news" | "event";

/** A post or event as stored: its document unchecked. */
export interface StoredNewsItem {
  readonly id: string;
  readonly siteId: SiteId;
  readonly state: NewsState;
  readonly document: unknown;
  /** Events only: where an imported copy came from (T-088j3); `null` otherwise. */
  readonly importedFrom: unknown;
  readonly version: number;
  readonly changedAt: string;
  readonly createdAt: string;
}

interface Row {
  id: string;
  site_id: string;
  state: string;
  document: unknown;
  imported_from: unknown;
  version: number;
  changed_at: string;
  created_at: string;
}

function fromRow(row: Row): StoredNewsItem {
  if (!isSiteId(row.site_id) || (row.state !== "draft" && row.state !== "published")) {
    throw new Error("A news or event row doesn't read as one.");
  }
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    state: row.state,
    document: row.document,
    importedFrom: row.imported_from ?? null,
    version: row.version,
    changedAt: row.changed_at,
    createdAt: row.created_at,
  });
}

function check(organizationId: unknown, siteId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isSiteId(siteId)) throw new TypeError("Not a site ID.");
}

const NEWS_COLUMNS = sql`id::text AS id, site_id::text AS site_id, state, document,
  NULL::jsonb AS imported_from, version,
  to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS changed_at,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;
const EVENT_COLUMNS = sql`id::text AS id, site_id::text AS site_id, state, document,
  imported_from, version,
  to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS changed_at,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;

/**
 * The site's posts (newest date first) or events (soonest first), at most
 * the list limit: the newest posts, and the latest-starting events.
 */
export async function listNewsItems(
  db: Queryable,
  kind: NewsKind,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly StoredNewsItem[]> {
  check(organizationId, siteId);
  const rows =
    kind === "news"
      ? await db.rows<Row>(sql`
          SELECT ${NEWS_COLUMNS} FROM public.site_news_posts
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
          ORDER BY dated DESC, created_at DESC, id
          LIMIT ${SITE_NEWS_LIST_LIMIT}::integer`)
      : // The latest-starting events (S-177): past the limit the oldest are
        // left out, never the upcoming ones staff must still edit; then
        // shown soonest first.
        await db.rows<Row>(sql`
          SELECT ${EVENT_COLUMNS} FROM (
            SELECT * FROM public.site_events
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            ORDER BY starts_at DESC, id DESC
            LIMIT ${SITE_NEWS_LIST_LIMIT}::integer
          ) AS site_events
          ORDER BY starts_at, id`);
  return Object.freeze(rows.map(fromRow));
}

/** One post or event of the site (`lock`: the row, for a change in this transaction). */
export async function readNewsItem(
  db: Queryable,
  kind: NewsKind,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredNewsItem | undefined> {
  check(organizationId, siteId);
  if (!isRecordId(id)) return undefined;
  const lock = options.lock === true ? sql`FOR UPDATE` : sql``;
  const rows =
    kind === "news"
      ? await db.rows<Row>(sql`
          SELECT ${NEWS_COLUMNS} FROM public.site_news_posts
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND id = ${id}::uuid ${lock}`)
      : await db.rows<Row>(sql`
          SELECT ${EVENT_COLUMNS} FROM public.site_events
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND id = ${id}::uuid ${lock}`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

const SLUG_TAKEN = (): Validated<never> => ({
  ok: false,
  issues: [
    issue(
      ["slug"],
      "slug_taken",
      "Another news post on this site has this address. Choose another.",
    ),
  ],
});
const CONFLICT = (): Validated<never> => ({
  ok: false,
  issues: [
    issue(
      ["expectedVersion"],
      "version_conflict",
      "It was changed by someone else meanwhile. Read it again.",
    ),
  ],
});

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505"
  );
}

/**
 * Writes a checked news post: a new one (`expectedVersion` 0, with its new
 * `id`) or the next version of one. `slug_taken` when another post of the
 * site has its address; `version_conflict` when it changed meanwhile.
 */
export async function writeNewsPost(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  post: NewsPost,
  state: NewsState,
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<StoredNewsItem>> {
  check(organizationId, siteId);
  if (!isRecordId(id)) throw new TypeError("Not an ID.");
  const json = JSON.stringify(post);
  const [taken] = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.site_news_posts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND slug = ${post.slug} AND id <> ${id}::uuid`);
  if (taken !== undefined) return SLUG_TAKEN();
  try {
    const rows =
      expectedVersion === 0
        ? await db.rows<{ id: string }>(sql`
            INSERT INTO public.site_news_posts
              (organization_id, site_id, id, slug, dated, state, document, version, changed_by)
            VALUES (${organizationId}::uuid, ${siteId}::uuid, ${id}::uuid, ${post.slug},
              ${post.date}::date, ${state}, ${json}::jsonb, 1, ${changedBy}::uuid)
            RETURNING id::text AS id`)
        : await db.rows<{ id: string }>(sql`
            UPDATE public.site_news_posts
            SET slug = ${post.slug}, dated = ${post.date}::date, state = ${state},
                document = ${json}::jsonb, version = version + 1,
                changed_by = ${changedBy}::uuid, changed_at = clock_timestamp()
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
              AND id = ${id}::uuid AND version = ${expectedVersion}
            RETURNING id::text AS id`);
    if (rows.length === 0) return CONFLICT();
    const stored = await readNewsItem(db, "news", organizationId, siteId, id);
    if (stored === undefined) throw new Error("The post wasn't stored.");
    return { ok: true as const, value: stored };
  } catch (error) {
    // Two saves taking one address at once: the database's unique rule decides.
    if (isUniqueViolation(error)) return SLUG_TAKEN();
    throw error;
  }
}

/**
 * Writes a checked event: a new one (`expectedVersion` 0, with its new `id`
 * and, for an import, where it came from) or the next version of one.
 */
export async function writeSiteEvent(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  event: SiteEvent,
  state: NewsState,
  expectedVersion: number,
  changedBy: UserId,
  importedFrom: Readonly<Record<string, string>> | null = null,
): Promise<Validated<StoredNewsItem>> {
  check(organizationId, siteId);
  if (!isRecordId(id)) throw new TypeError("Not an ID.");
  const json = JSON.stringify(event);
  const from = importedFrom === null ? null : JSON.stringify(importedFrom);
  const rows =
    expectedVersion === 0
      ? await db.rows<{ id: string }>(sql`
          INSERT INTO public.site_events (organization_id, site_id, id, starts_at, ends_at, state,
            document, imported_from, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${id}::uuid,
            ${event.startsAt}::timestamptz, ${event.endsAt}::timestamptz, ${state},
            ${json}::jsonb, ${from}::jsonb, 1, ${changedBy}::uuid)
          RETURNING id::text AS id`)
      : await db.rows<{ id: string }>(sql`
          UPDATE public.site_events
          SET starts_at = ${event.startsAt}::timestamptz, ends_at = ${event.endsAt}::timestamptz,
              state = ${state}, document = ${json}::jsonb, version = version + 1,
              changed_by = ${changedBy}::uuid, changed_at = clock_timestamp()
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND id = ${id}::uuid AND version = ${expectedVersion}
          RETURNING id::text AS id`);
  if (rows.length === 0) return CONFLICT();
  const stored = await readNewsItem(db, "event", organizationId, siteId, id);
  if (stored === undefined) throw new Error("The event wasn't stored.");
  return { ok: true, value: stored };
}

/** Deletes a post or event if still at `expectedVersion`; `false` when it wasn't there at that version. */
export async function deleteNewsItem(
  db: Queryable,
  kind: NewsKind,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  expectedVersion: number,
): Promise<boolean> {
  check(organizationId, siteId);
  if (!isRecordId(id)) return false;
  const deleted =
    kind === "news"
      ? await db.execute(sql`
          DELETE FROM public.site_news_posts
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND id = ${id}::uuid AND version = ${expectedVersion}`)
      : await db.execute(sql`
          DELETE FROM public.site_events
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND id = ${id}::uuid AND version = ${expectedVersion}`);
  return deleted > 0;
}

/**
 * A published event of another site, as the import list shows it
 * (T-088j3, D-178, D-028): its content and the names of the site and
 * organization it belongs to. Nothing else of the other organization: not
 * who wrote it, not when, not its version, not where it was itself
 * imported from.
 */
export interface ImportableEvent {
  readonly id: string;
  readonly siteId: SiteId;
  readonly siteName: string;
  readonly organizationName: string;
  /** Unchecked: the caller checks it with core. */
  readonly document: unknown;
}

/** Whether the event's site hides its Events page, so visitors see none of its events (S-1927). */
const EVENTS_HIDDEN = sql`EXISTS (
  SELECT 1 FROM public.site_pages h
  WHERE h.organization_id = e.organization_id AND h.site_id = e.site_id
    AND h.pages -> 'hidden' ? 'events')`;

/** The most events the import list reads at once. */
export const IMPORTABLE_EVENTS_LIMIT = 200;

interface ImportableRow {
  id: string;
  site_id: string;
  site_name: string;
  organization_name: string;
  document: unknown;
}

function importableOf(row: ImportableRow): ImportableEvent {
  if (!isSiteId(row.site_id)) throw new Error("An event's site doesn't read as one.");
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    siteName: row.site_name,
    organizationName: row.organization_name,
    document: row.document,
  });
}

/**
 * The one read across organizations (D-028, D-178): published events of
 * every site on the install but `siteId` of `organizationId` (the importing
 * site), that haven't ended, soonest first, at most `IMPORTABLE_EVENTS_LIMIT`.
 * Drafts never; only the columns `ImportableEvent` names. Sites whose public
 * access is `password` or `restricted` aren't public (T-080f2), so their
 * events stay out (S-078, D-028: only what is public); a site never given a
 * setting is open. So do those of a site that hides its Events page.
 */
export async function listImportableEvents(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<ImportableEvent[]> {
  check(organizationId, siteId);
  const rows = await db.rows<ImportableRow>(sql`
    SELECT e.id::text AS id, e.site_id::text AS site_id, s.name AS site_name,
           o.name AS organization_name, e.document
    FROM public.site_events e
    JOIN public.sites s ON s.organization_id = e.organization_id AND s.id = e.site_id
    JOIN public.organizations o ON o.id = e.organization_id
    LEFT JOIN public.site_public_access a
      ON a.organization_id = e.organization_id AND a.site_id = e.site_id
    WHERE e.state = 'published' AND e.ends_at > clock_timestamp()
      AND (a.access IS NULL OR a.access = 'open')
      AND NOT ${EVENTS_HIDDEN}
      AND NOT (e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid)
    ORDER BY e.starts_at, e.id
    LIMIT ${IMPORTABLE_EVENTS_LIMIT}`);
  return rows.map(importableOf);
}

/**
 * One event `listImportableEvents` would offer the importing site: by its
 * site and ID, published, not ended, not the importing site's own, and from
 * a site that is open to the public (S-078) and shows its events; else undefined.
 */
export async function readImportableEvent(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  sourceSiteId: SiteId,
  eventId: string,
): Promise<ImportableEvent | undefined> {
  check(organizationId, siteId);
  if (!isSiteId(sourceSiteId) || !isRecordId(eventId)) return undefined;
  const [row] = await db.rows<ImportableRow>(sql`
    SELECT e.id::text AS id, e.site_id::text AS site_id, s.name AS site_name,
           o.name AS organization_name, e.document
    FROM public.site_events e
    JOIN public.sites s ON s.organization_id = e.organization_id AND s.id = e.site_id
    JOIN public.organizations o ON o.id = e.organization_id
    LEFT JOIN public.site_public_access a
      ON a.organization_id = e.organization_id AND a.site_id = e.site_id
    WHERE e.site_id = ${sourceSiteId}::uuid AND e.id = ${eventId}::uuid
      AND e.state = 'published' AND e.ends_at > clock_timestamp()
      AND (a.access IS NULL OR a.access = 'open')
      AND NOT ${EVENTS_HIDDEN}
      AND NOT (e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid)`);
  return row === undefined ? undefined : importableOf(row);
}
