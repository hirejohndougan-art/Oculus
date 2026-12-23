/**
 * Stored files' technical metadata (S-591, D-771; migration 0781): one
 * structured result per content, filled by the background job's pass
 * (`contentsToDescribe`, `saveTechnicalMetadata`), read by a file's panel,
 * and dropped when no record file holds the content any more. Loaded
 * through `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { TechnicalMetadata } from "@oculus/core/technical-metadata";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A content waiting to have its technical metadata read. */
export interface ContentToDescribe {
  readonly organizationId: OrganizationId;
  readonly sha256: string;
  readonly bytes: number;
  /** As the format pass identified it. */
  readonly mediaType: string;
}

export const MAX_DESCRIBE_BATCH = 200;

/**
 * Contents identified and not yet read, then those read before one of
 * `tried` was there or as another format, at most `limit`. Never one a
 * virus scan hasn't found clean while scanning is on, nor one waiting to be
 * tried again, as the format pass.
 */
export async function contentsToDescribe(
  db: Queryable,
  limit: number,
  tried: readonly string[],
): Promise<readonly ContentToDescribe[]> {
  const n = Math.max(1, Math.min(MAX_DESCRIBE_BATCH, Math.trunc(limit)));
  const rows = await db.rows<{
    organization_id: string;
    sha256: string;
    media_type: string;
    byte_size: string | number;
  }>(sql`
    SELECT ff.organization_id::text AS organization_id, ff.sha256, ff.media_type, sf.byte_size
    FROM public.file_formats ff
    CROSS JOIN LATERAL (SELECT f.byte_size FROM public.stored_files f
                        WHERE f.organization_id = ff.organization_id AND f.sha256 = ff.sha256
                        LIMIT 1) sf
    LEFT JOIN public.file_technical_metadata t
      ON t.organization_id = ff.organization_id AND t.sha256 = ff.sha256
    WHERE (t.sha256 IS NULL OR NOT t.tried @> ${tried}::text[] OR t.media_type <> ff.media_type)
      AND NOT EXISTS (SELECT 1 FROM public.file_scans fs
                      WHERE fs.organization_id = ff.organization_id AND fs.sha256 = ff.sha256
                        AND NOT (fs.state = 'clean' AND fs.released_at IS NULL))
      AND NOT EXISTS (SELECT 1 FROM public.file_technical_waits w
                      WHERE w.organization_id = ff.organization_id AND w.sha256 = ff.sha256
                        AND w.retry_at > clock_timestamp())
    ORDER BY t.sha256 IS NOT NULL, ff.identified_at, ff.organization_id, ff.sha256
    LIMIT ${n}`);
  const out: ContentToDescribe[] = [];
  for (const row of rows) {
    if (!isOrganizationId(row.organization_id)) continue;
    out.push(
      Object.freeze({
        organizationId: row.organization_id,
        sha256: row.sha256,
        bytes: Number(row.byte_size),
        mediaType: row.media_type,
      }),
    );
  }
  return Object.freeze(out);
}

/** Saves what was read, over any earlier reading. */
export async function saveTechnicalMetadata(
  db: Queryable,
  content: ContentToDescribe,
  found: {
    readonly metadata: TechnicalMetadata;
    readonly readers: readonly string[];
    readonly tried: readonly string[];
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.file_technical_metadata
      (organization_id, sha256, media_type, metadata, readers, tried)
    VALUES (${content.organizationId}::uuid, ${content.sha256}, ${content.mediaType},
            ${JSON.stringify(found.metadata)}::jsonb, ${found.readers}::text[],
            ${found.tried}::text[])
    ON CONFLICT (organization_id, sha256) DO UPDATE SET
      media_type = EXCLUDED.media_type, metadata = EXCLUDED.metadata,
      readers = EXCLUDED.readers, tried = EXCLUDED.tried, read_at = clock_timestamp()`);
  await db.execute(sql`
    DELETE FROM public.file_technical_waits
    WHERE organization_id = ${content.organizationId}::uuid AND sha256 = ${content.sha256}`);
}

/** Notes that a content's copy couldn't be read: tried again in an hour, doubling to a week. */
export async function noteUndescribedContent(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.file_technical_waits AS w (organization_id, sha256, attempts, retry_at)
    VALUES (${organizationId}::uuid, ${sha256}, 1, clock_timestamp() + interval '1 hour')
    ON CONFLICT (organization_id, sha256) DO UPDATE SET
      attempts = least(w.attempts + 1, 1000000),
      retry_at = clock_timestamp()
        + least(interval '7 days', interval '1 hour' * power(2, least(w.attempts, 8)))`);
}

/** Drops the results and waits of contents no record file holds any more; returns how many. */
export async function dropGoneTechnicalMetadata(db: Queryable, limit: number): Promise<number> {
  const n = Math.max(1, Math.min(10_000, Math.trunc(limit)));
  const rows = await db.rows<{ n: string | number }>(sql`
    WITH waits AS (
      DELETE FROM public.file_technical_waits w
      WHERE NOT EXISTS (SELECT 1 FROM public.stored_files f
                        WHERE f.organization_id = w.organization_id AND f.sha256 = w.sha256)),
    gone AS (
      DELETE FROM public.file_technical_metadata t
      WHERE (t.organization_id, t.sha256) IN (
        SELECT t2.organization_id, t2.sha256 FROM public.file_technical_metadata t2
        WHERE NOT EXISTS (SELECT 1 FROM public.stored_files f
                          WHERE f.organization_id = t2.organization_id AND f.sha256 = t2.sha256)
        LIMIT ${n})
      RETURNING 1)
    SELECT count(*) AS n FROM gone`);
  return Number(rows[0]?.n ?? 0);
}

/** A content's technical metadata, as kept. */
export interface SavedTechnicalMetadata {
  readonly metadata: TechnicalMetadata;
  readonly readers: readonly string[];
  /** ISO 8601, UTC, microseconds. */
  readonly readAt: string;
}

export async function readTechnicalMetadata(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<SavedTechnicalMetadata | undefined> {
  const rows = await db.rows<{ metadata: TechnicalMetadata; readers: string[]; read_at: string }>(
    sql`
    SELECT metadata, readers,
           to_char(read_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS read_at
    FROM public.file_technical_metadata
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}`,
  );
  const row = rows[0];
  return row === undefined
    ? undefined
    : Object.freeze({ metadata: row.metadata, readers: row.readers, readAt: row.read_at });
}

/** The Formats report's line: contents read, waiting, and those some part of couldn't be read. */
export interface TechnicalSummary {
  readonly read: number;
  readonly waiting: number;
  readonly incomplete: number;
}

export async function technicalSummary(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<TechnicalSummary> {
  const rows = await db.rows<{
    read: string | number;
    waiting: string | number;
    incomplete: string | number;
  }>(sql`
    SELECT count(t.sha256) AS read, count(*) - count(t.sha256) AS waiting,
           count(*) FILTER (WHERE jsonb_array_length(t.metadata -> 'unread') > 0) AS incomplete
    FROM (SELECT DISTINCT f.sha256 FROM public.stored_files f
          WHERE f.organization_id = ${organizationId}::uuid) c
    LEFT JOIN public.file_technical_metadata t
      ON t.organization_id = ${organizationId}::uuid AND t.sha256 = c.sha256`);
  const row = rows[0];
  return Object.freeze({
    read: Number(row?.read ?? 0),
    waiting: Number(row?.waiting ?? 0),
    incomplete: Number(row?.incomplete ?? 0),
  });
}
