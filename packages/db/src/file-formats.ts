/**
 * Format identification's table (T-144b1, D-543; migration 0534): one
 * result per stored content. The background job's format pass reads the
 * contents waiting (`contentsToIdentify`) and saves what it found
 * (`saveFileFormat`); the Formats report reads the counts and the contents
 * at risk. Loaded through `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The risk classes, as core's file-formats.ts names them (kept here so start-up needn't load it). */
type Risk = "preferred" | "acceptable" | "at_risk" | "unidentified";

/** A content waiting to be identified. */
export interface ContentToIdentify {
  readonly organizationId: OrganizationId;
  readonly sha256: string;
  readonly bytes: number;
  /** The "identify again" request this pass answers, or null for a content never identified. */
  readonly requestedAt: string | null;
}

/** What an identifier found, as saved. */
export interface SavedFileFormat {
  readonly puid: string | null;
  readonly name: string;
  readonly version: string | null;
  readonly mediaType: string;
  readonly risk: Risk;
  readonly identifier: string;
}

/** The most contents one call hands out. */
export const MAX_IDENTIFY_BATCH = 500;
/** The most contents the report lists by name. */
export const MAX_FORMAT_LIST = 200;

const STAMP = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

/**
 * Not waiting for or kept from a virus scan, and not a copy waiting to be
 * tried again: for the stored file `f` and the result `ff`.
 */
const READABLE_FILE = sql`
    NOT EXISTS (SELECT 1 FROM public.file_scans fs
                WHERE fs.organization_id = f.organization_id AND fs.sha256 = f.sha256
                  AND NOT (fs.state = 'clean' AND fs.released_at IS NULL))
    AND NOT EXISTS (SELECT 1 FROM public.file_format_waits fw
                    WHERE fw.organization_id = f.organization_id AND fw.sha256 = f.sha256
                      AND fw.retry_at > clock_timestamp())`;
const READABLE_RESULT = sql`
    NOT EXISTS (SELECT 1 FROM public.file_scans fs
                WHERE fs.organization_id = ff.organization_id AND fs.sha256 = ff.sha256
                  AND NOT (fs.state = 'clean' AND fs.released_at IS NULL))
    AND NOT EXISTS (SELECT 1 FROM public.file_format_waits fw
                    WHERE fw.organization_id = ff.organization_id AND fw.sha256 = ff.sha256
                      AND fw.retry_at > clock_timestamp())`;

/**
 * Contents with no result first, then those asked to be identified again,
 * then those identified by an older built-in table than `current` (its
 * identifier, core's BUILT_IN_IDENTIFIER), at most `limit`. Never one a
 * virus scan hasn't found clean while scanning is on (pending, failed,
 * infected, released and not yet clean), as the OCR pass: their bytes wait
 * for the scanner. Never one whose copy couldn't be read, until its time
 * to try again (`noteUnreadableContent`).
 */
export async function contentsToIdentify(
  db: Queryable,
  limit: number,
  current: string,
): Promise<readonly ContentToIdentify[]> {
  const n = Math.max(1, Math.min(MAX_IDENTIFY_BATCH, Math.trunc(limit)));
  const rows = await db.rows<{
    organization_id: string;
    sha256: string;
    byte_size: string | number;
    requested_at: string | null;
  }>(sql`
    WITH waiting AS (
      (SELECT DISTINCT ON (f.organization_id, f.sha256)
              f.organization_id, f.sha256, f.byte_size, NULL::text AS requested_at, 0 AS rank
       FROM public.stored_files f
       WHERE NOT EXISTS (SELECT 1 FROM public.file_formats ff
                         WHERE ff.organization_id = f.organization_id AND ff.sha256 = f.sha256)
         AND ${READABLE_FILE}
       ORDER BY f.organization_id, f.sha256
       LIMIT ${n})
      UNION ALL
      (SELECT ff.organization_id, ff.sha256, sf.byte_size,
              to_char(ff.requested_at AT TIME ZONE 'UTC', ${STAMP}), 1
       FROM public.file_formats ff
       CROSS JOIN LATERAL (SELECT f.byte_size FROM public.stored_files f
                           WHERE f.organization_id = ff.organization_id AND f.sha256 = ff.sha256
                           LIMIT 1) sf
       WHERE ff.requested_at IS NOT NULL
         AND ${READABLE_RESULT}
       ORDER BY ff.requested_at
       LIMIT ${n})
      UNION ALL
      (SELECT ff.organization_id, ff.sha256, sf.byte_size, NULL::text, 2
       FROM public.file_formats ff
       CROSS JOIN LATERAL (SELECT f.byte_size FROM public.stored_files f
                           WHERE f.organization_id = ff.organization_id AND f.sha256 = ff.sha256
                           LIMIT 1) sf
       WHERE ff.requested_at IS NULL
         AND ff.identifier LIKE 'oculus-signatures %' AND ff.identifier <> ${current}
         AND ${READABLE_RESULT}
       LIMIT ${n})
    )
    SELECT w.organization_id::text AS organization_id, w.sha256, w.byte_size, w.requested_at
    FROM waiting w
    ORDER BY w.rank
    LIMIT ${n}`);
  const out: ContentToIdentify[] = [];
  for (const row of rows) {
    if (!isOrganizationId(row.organization_id)) continue;
    out.push(
      Object.freeze({
        organizationId: row.organization_id,
        sha256: row.sha256,
        bytes: Number(row.byte_size),
        requestedAt: row.requested_at,
      }),
    );
  }
  return Object.freeze(out);
}

/**
 * Notes that a content's copy couldn't be read: it is tried again after an
 * hour, then two, doubling to a week.
 */
export async function noteUnreadableContent(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.file_format_waits AS fw (organization_id, sha256, attempts, retry_at)
    VALUES (${organizationId}::uuid, ${sha256}, 1, clock_timestamp() + interval '1 hour')
    ON CONFLICT (organization_id, sha256) DO UPDATE SET
      attempts = least(fw.attempts + 1, 1000000),
      retry_at = clock_timestamp()
        + least(interval '7 days', interval '1 hour' * power(2, least(fw.attempts, 8)))`);
}

/**
 * Saves a result for a content (a first one, or a new reading). A request
 * to identify it again is cleared only if it is the one the pass answered
 * (`requestedAt` as handed out): a later request stays.
 */
export async function saveFileFormat(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
  found: SavedFileFormat,
  requestedAt: string | null,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.file_formats AS ff
      (organization_id, sha256, puid, name, version, media_type, risk, identifier)
    VALUES (${organizationId}::uuid, ${sha256}, ${found.puid}, ${found.name}, ${found.version},
            ${found.mediaType}, ${found.risk}, ${found.identifier})
    ON CONFLICT (organization_id, sha256) DO UPDATE SET
      puid = EXCLUDED.puid, name = EXCLUDED.name, version = EXCLUDED.version,
      media_type = EXCLUDED.media_type, risk = EXCLUDED.risk, identifier = EXCLUDED.identifier,
      -- Moved so the guard stamps a new reading even when nothing changed.
      identified_at = ff.identified_at - interval '1 microsecond',
      requested_at = CASE
        WHEN to_char(ff.requested_at AT TIME ZONE 'UTC', ${STAMP}) = ${requestedAt}::text THEN NULL
        ELSE ff.requested_at END`);
  await db.execute(sql`
    DELETE FROM public.file_format_waits
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}`);
}

/**
 * Asks for every content of the organization to be identified again (after
 * Siegfried was installed, say). Returns how many were asked.
 */
export async function requestFormatIdentification(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<number> {
  const rows = await db.rows<{ n: string | number }>(sql`
    WITH asked AS (
      UPDATE public.file_formats SET requested_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND requested_at IS NULL
        AND EXISTS (SELECT 1 FROM public.stored_files f
                    WHERE f.organization_id = file_formats.organization_id
                      AND f.sha256 = file_formats.sha256)
      RETURNING 1)
    SELECT count(*) AS n FROM asked`);
  return Number(rows[0]?.n ?? 0);
}

/** One line of the Formats report. */
export interface FormatCount {
  readonly puid: string | null;
  readonly name: string;
  readonly version: string | null;
  readonly risk: Risk;
  /** Contents (each stored once) of this format. */
  readonly contents: number;
  readonly bytes: number;
}

/** The report's totals: counts by format, and contents not identified yet. */
export interface FormatSummary {
  readonly formats: readonly FormatCount[];
  /** Contents stored with no result yet (waiting for the pass or their virus scan). */
  readonly waiting: number;
  /** When the most recent result was saved, or null. */
  readonly lastIdentifiedAt: string | null;
}

/** Counts by format over the organization's contents that are still stored. */
export async function formatSummary(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<FormatSummary> {
  const rows = await db.rows<{
    puid: string | null;
    name: string;
    version: string | null;
    risk: Risk;
    contents: string | number;
    bytes: string | number;
  }>(sql`
    WITH contents AS (
      SELECT DISTINCT f.sha256, f.byte_size
      FROM public.stored_files f
      WHERE f.organization_id = ${organizationId}::uuid)
    SELECT ff.puid, ff.name, ff.version, ff.risk, count(*) AS contents,
           coalesce(sum(c.byte_size), 0) AS bytes
    FROM contents c
    JOIN public.file_formats ff ON ff.organization_id = ${organizationId}::uuid AND ff.sha256 = c.sha256
    GROUP BY ff.puid, ff.name, ff.version, ff.risk
    ORDER BY CASE ff.risk WHEN 'unidentified' THEN 0 WHEN 'at_risk' THEN 1
                          WHEN 'acceptable' THEN 2 ELSE 3 END,
             count(*) DESC, ff.name, ff.version NULLS FIRST
    LIMIT 1000`);
  const extra = await db.rows<{ waiting: string | number; last: string | null }>(sql`
    SELECT
      (SELECT count(DISTINCT f.sha256) FROM public.stored_files f
       WHERE f.organization_id = ${organizationId}::uuid
         AND NOT EXISTS (SELECT 1 FROM public.file_formats ff
                         WHERE ff.organization_id = f.organization_id AND ff.sha256 = f.sha256))
        AS waiting,
      (SELECT to_char(max(identified_at) AT TIME ZONE 'UTC', ${STAMP})
       FROM public.file_formats WHERE organization_id = ${organizationId}::uuid) AS last`);
  return Object.freeze({
    formats: Object.freeze(
      rows.map((r) =>
        Object.freeze({
          puid: r.puid,
          name: r.name,
          version: r.version,
          risk: r.risk,
          contents: Number(r.contents),
          bytes: Number(r.bytes),
        }),
      ),
    ),
    waiting: Number(extra[0]?.waiting ?? 0),
    lastIdentifiedAt: extra[0]?.last ?? null,
  });
}

/** A content whose format is at risk or not identified, with one file naming it. */
export interface ContentAtRisk {
  readonly sha256: string;
  readonly puid: string | null;
  readonly name: string;
  readonly version: string | null;
  readonly risk: Risk;
  readonly bytes: number;
  /** One file holding it (the oldest): its record and name. */
  readonly recordId: string;
  /** The record's home site, or null when it has none. */
  readonly siteId: string | null;
  readonly fileId: string;
  readonly fileName: string;
  /** How many files hold it. */
  readonly files: number;
  readonly identifiedAt: string;
}

/** Contents at risk or not identified, unidentified first, at most `MAX_FORMAT_LIST`. */
export async function contentsAtRisk(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly ContentAtRisk[]> {
  const rows = await db.rows<{
    sha256: string;
    puid: string | null;
    name: string;
    version: string | null;
    risk: Risk;
    byte_size: string | number;
    record_id: string;
    site_id: string | null;
    file_id: string;
    original_name: string;
    files: string | number;
    identified_at: string;
  }>(sql`
    WITH listed AS (
      -- The 200 first, before any per-row work (independent review).
      SELECT ff.organization_id, ff.sha256, ff.puid, ff.name, ff.version, ff.risk,
             ff.identified_at
      FROM public.file_formats ff
      WHERE ff.organization_id = ${organizationId}::uuid AND ff.risk IN ('unidentified', 'at_risk')
        AND EXISTS (SELECT 1 FROM public.stored_files f
                    WHERE f.organization_id = ff.organization_id AND f.sha256 = ff.sha256)
      ORDER BY ff.risk DESC, ff.name, ff.sha256
      LIMIT ${MAX_FORMAT_LIST})
    SELECT ff.sha256, ff.puid, ff.name, ff.version, ff.risk, one.byte_size,
           one.record_id::text AS record_id, r.site_id::text AS site_id,
           one.id::text AS file_id, one.original_name,
           (SELECT count(*) FROM public.stored_files f
            WHERE f.organization_id = ff.organization_id AND f.sha256 = ff.sha256) AS files,
           to_char(ff.identified_at AT TIME ZONE 'UTC', ${STAMP}) AS identified_at
    FROM listed ff
    CROSS JOIN LATERAL (
      SELECT f.id, f.record_id, f.original_name, f.byte_size FROM public.stored_files f
      WHERE f.organization_id = ff.organization_id AND f.sha256 = ff.sha256
      ORDER BY f.created_at, f.id LIMIT 1) one
    LEFT JOIN public.records r ON r.organization_id = ff.organization_id AND r.id = one.record_id
    ORDER BY ff.risk DESC, ff.name, ff.sha256`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        sha256: r.sha256,
        puid: r.puid,
        name: r.name,
        version: r.version,
        risk: r.risk,
        bytes: Number(r.byte_size),
        recordId: r.record_id,
        siteId: r.site_id,
        fileId: r.file_id,
        fileName: r.original_name,
        files: Number(r.files),
        identifiedAt: r.identified_at,
      }),
    ),
  );
}
