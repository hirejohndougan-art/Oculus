/**
 * Scheduled fixity checks' tables (T-144b2, D-544; migration 0544, built as 0535): each
 * stored content's last check, every failure, and a check in progress. The
 * background job's fixity pass asks for the contents due
 * (`contentsDueForFixity`), saves how far a large one got
 * (`saveFixityProgress`) and what each check found (`saveFixityCheck`); the
 * Fixity report reads the counts and the failing contents. Loaded through
 * `@oculus/db/on-demand`, never at start-up.
 *
 * **Which contents.** Every content still held by any kind of file that keeps
 * one in the store (the `fixity_contents` view, 0544: record files,
 * accession files, site logos and media, deed form files, kept EAD
 * originals) or by a preservation copy (T-144b4, D-546; `FIXITY_CONTENTS`),
 * each once.
 *
 * **When a content is due.** The SHA-256 made at upload is its first check
 * (M-002), and so is each later attach of the same bytes (the store hashes
 * the copy it finds). A content whose last check (or attach) is older than
 * `FIXITY_DUE_DAYS` is due, the oldest first, so the pass, limited in time,
 * reaches every content before `FIXITY_CYCLE_DAYS` (John's answer 4: 90
 * days); past that it is overdue. A content whose last check failed is
 * checked again after `FIXITY_RETRY_DAYS`, so a copy put back from a backup
 * is seen right again, and each failure is kept (John's answer 3). A check
 * in progress is finished first.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A full pass over every content within this many days (John's answer 4). */
export const FIXITY_CYCLE_DAYS = 90;
/** A content is due this many days after its last check: a week to spare. */
export const FIXITY_DUE_DAYS = 83;
/** A content whose last check failed is checked again after this many days. */
export const FIXITY_RETRY_DAYS = 7;
/** The most contents one call hands out. */
export const MAX_FIXITY_BATCH = 500;
/** The most failing contents the report lists by name. */
export const MAX_FIXITY_LIST = 200;

export type FixityOutcome = "ok" | "mismatch" | "missing" | "unreadable";
export type FixityFailure = Exclude<FixityOutcome, "ok">;

type Timeable = Queryable & Partial<Pick<Database, "transaction">>;

const STAMP = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const DUE = sql`make_interval(days => ${FIXITY_DUE_DAYS})`;
const RETRY = sql`make_interval(days => ${FIXITY_RETRY_DAYS})`;
const CYCLE = sql`make_interval(days => ${FIXITY_CYCLE_DAYS})`;

/** The holders `FIXITY_CONTENTS` adds to the view (api/stored-content-kinds.test.ts checks every holder is read). */
export const FIXITY_HOLDERS_BESIDE_VIEW: readonly string[] = Object.freeze(["preservation_copies"]);

/**
 * Every content to check: the `fixity_contents` view (0544) and the
 * preservation copies (T-144b4, D-546; migration 0537) that no other kind
 * of file holds, with the same columns. Written here rather than in the
 * view because 0537 is numbered in N17's range, below 0544, until the merge
 * train renumbers it: a migration that sorts first can't rewrite a view
 * made after it (D-546). A copy is held from when it was made.
 */
const FIXITY_CONTENTS = sql`(
      SELECT v.organization_id, v.sha256, v.byte_size, v.stored_at, v.outcome, v.checked_at,
             v.good_at
      FROM public.fixity_contents v
      UNION ALL
      SELECT q.organization_id, q.sha256, q.byte_size, q.made_at,
             CASE WHEN x.checked_at > q.made_at THEN x.outcome END,
             CASE WHEN x.checked_at > q.made_at THEN x.checked_at END,
             greatest(x.last_ok_at, q.made_at)
      FROM public.preservation_copies q
      LEFT JOIN public.file_fixity x
        ON x.organization_id = q.organization_id AND x.sha256 = q.sha256
       AND x.location = 'primary'
      WHERE q.source_sha256 = (SELECT min(q2.source_sha256) FROM public.preservation_copies q2
                               WHERE q2.organization_id = q.organization_id
                                 AND q2.sha256 = q.sha256)
        AND (SELECT count(*) FROM public.stored_contents s
             WHERE s.organization_id = q.organization_id AND s.sha256 = q.sha256)
          = (SELECT count(*) FROM public.preservation_copies q3
             WHERE q3.organization_id = q.organization_id AND q3.sha256 = q.sha256))`;

/** "Now", or the time given (tests look ahead past the cycle). */
function asOfSql(asOf: Date | undefined) {
  return asOf === undefined ? sql`clock_timestamp()` : sql`${asOf.toISOString()}::timestamptz`;
}

/**
 * Runs `work` with each statement's time limited to `timeoutMs` (what is
 * left of a pass), in its own transaction; with no limit, as is.
 */
async function timed<T>(
  db: Timeable,
  timeoutMs: number | undefined,
  work: (tx: Queryable) => Promise<T>,
): Promise<T> {
  if (timeoutMs === undefined || db.transaction === undefined) return work(db);
  const ms = Math.max(1, Math.trunc(timeoutMs));
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('statement_timeout', ${String(ms)}, true)`);
    return work(tx);
  });
}

/** A check left part-way by an earlier pass. */
export interface FixityProgress {
  /** Bytes hashed so far (whole 64-byte blocks). */
  readonly doneBytes: number;
  /** SHA-256's eight working words at that point, 64 hex digits. */
  readonly hashState: string;
  /** The copy's time and size when the check began (`<mtimeNs>:<size>`). */
  readonly copyStamp: string;
}

/** A content due for a check. */
export interface ContentDueForFixity {
  readonly organizationId: OrganizationId;
  readonly sha256: string;
  readonly bytes: number;
  /** A check in progress, or null. */
  readonly progress: FixityProgress | null;
}

/** When contents are judged due, and how long the query may take. */
export interface FixityQueryOptions {
  /** Tests only: judge as of this time. */
  readonly asOf?: Date;
  /** The statement's time limit, in milliseconds. */
  readonly timeoutMs?: number;
}

/**
 * The contents still held that are due, at most `limit`: checks in progress
 * first, then failing contents a week after their last check and the
 * others `FIXITY_DUE_DAYS` after they were last known right, the oldest
 * first.
 */
export async function contentsDueForFixity(
  db: Timeable,
  limit: number,
  options: FixityQueryOptions = {},
): Promise<readonly ContentDueForFixity[]> {
  const n = Math.max(1, Math.min(MAX_FIXITY_BATCH, Math.trunc(limit)));
  const at = asOfSql(options.asOf);
  const rows = await timed(db, options.timeoutMs, (tx) =>
    tx.rows<{
      organization_id: string;
      sha256: string;
      byte_size: string | number;
      done_bytes: string | number | null;
      hash_state: string | null;
      copy_stamp: string | null;
    }>(sql`
      SELECT c.organization_id::text AS organization_id, c.sha256, c.byte_size,
             p.done_bytes, p.hash_state, p.copy_stamp
      FROM ${FIXITY_CONTENTS} c
      LEFT JOIN public.file_fixity_progress p
        ON p.organization_id = c.organization_id AND p.sha256 = c.sha256
       AND p.location = 'primary'
      WHERE p.organization_id IS NOT NULL
         OR (coalesce(c.outcome, 'ok') = 'ok' AND c.good_at < ${at} - ${DUE})
         OR (c.outcome <> 'ok' AND c.checked_at < ${at} - ${RETRY})
      ORDER BY (p.organization_id IS NULL),
               CASE WHEN c.outcome <> 'ok' THEN c.checked_at ELSE c.good_at END,
               c.organization_id, c.sha256
      LIMIT ${n}`),
  );
  const out: ContentDueForFixity[] = [];
  for (const row of rows) {
    if (!isOrganizationId(row.organization_id)) continue;
    out.push(
      Object.freeze({
        organizationId: row.organization_id,
        sha256: row.sha256,
        bytes: Number(row.byte_size),
        progress:
          row.done_bytes === null || row.hash_state === null || row.copy_stamp === null
            ? null
            : Object.freeze({
                doneBytes: Number(row.done_bytes),
                hashState: row.hash_state,
                copyStamp: row.copy_stamp,
              }),
      }),
    );
  }
  return Object.freeze(out);
}

/** Saves how far a check got (whole blocks only), to go on in the next pass. */
export async function saveFixityProgress(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
  progress: FixityProgress,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.file_fixity_progress AS p
      (organization_id, sha256, location, done_bytes, hash_state, copy_stamp)
    VALUES (${organizationId}::uuid, ${sha256}, 'primary', ${progress.doneBytes},
            ${progress.hashState}, ${progress.copyStamp})
    ON CONFLICT (organization_id, sha256, location) DO UPDATE SET
      done_bytes = EXCLUDED.done_bytes, hash_state = EXCLUDED.hash_state,
      copy_stamp = EXCLUDED.copy_stamp, updated_at = clock_timestamp()`);
}

/** Drops a check in progress (the copy changed since it began: it starts again). */
export async function dropFixityProgress(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.file_fixity_progress
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
      AND location = 'primary'`);
}

/** Drops the checks in progress of contents no longer held (purged since). */
export async function dropOrphanFixityProgress(db: Queryable): Promise<number> {
  return db.execute(sql`
    DELETE FROM public.file_fixity_progress p
    WHERE NOT public.stored_content_kept(p.organization_id, p.sha256)`);
}

/** Whether any file still holds the content (a purge may have taken it since it was handed out). */
export async function contentStillStored(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<boolean> {
  const rows = await db.rows<{ kept: boolean }>(sql`
    SELECT public.stored_content_kept(${organizationId}::uuid, ${sha256}) AS kept`);
  return rows[0]?.kept === true;
}

/** What a failed check found: the copy's size, and its SHA-256 when it was read whole. */
export interface FixityFound {
  readonly sha256: string | null;
  readonly bytes: number;
}

/**
 * Saves a finished check: the content's last check, a failure row when it
 * failed, and no check in progress any more. One transaction.
 */
export async function saveFixityCheck(
  db: Timeable,
  organizationId: OrganizationId,
  sha256: string,
  outcome: FixityOutcome,
  found?: FixityFound,
): Promise<void> {
  const work = async (tx: Queryable): Promise<void> => {
    await tx.execute(sql`
      INSERT INTO public.file_fixity AS x (organization_id, sha256, location, outcome)
      VALUES (${organizationId}::uuid, ${sha256}, 'primary', ${outcome})
      ON CONFLICT (organization_id, sha256, location) DO UPDATE SET outcome = EXCLUDED.outcome`);
    if (outcome !== "ok") {
      const mismatch = outcome === "mismatch" && found !== undefined;
      await tx.execute(sql`
        INSERT INTO public.file_fixity_failures
          (organization_id, sha256, location, outcome, found_sha256, found_bytes)
        VALUES (${organizationId}::uuid, ${sha256}, 'primary', ${outcome},
                ${mismatch ? found.sha256 : null}, ${mismatch ? found.bytes : null})`);
    }
    await tx.execute(sql`
      DELETE FROM public.file_fixity_progress
      WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
        AND location = 'primary'`);
  };
  if (db.transaction !== undefined) await db.transaction(work);
  else await work(db);
}

/**
 * How many contents, in every organization, are overdue: not known right
 * (by a check or an attach) within the cycle, leaving out those whose last
 * check failed (they are failing, not late).
 */
export async function overdueFixityCount(
  db: Timeable,
  options: FixityQueryOptions = {},
): Promise<number> {
  const at = asOfSql(options.asOf);
  const rows = await timed(db, options.timeoutMs, (tx) =>
    tx.rows<{ n: string | number }>(sql`
      SELECT count(*) AS n FROM ${FIXITY_CONTENTS} c
      WHERE coalesce(c.outcome, 'ok') = 'ok' AND c.good_at < ${at} - ${CYCLE}`),
  );
  return Number(rows[0]?.n ?? 0);
}

/** The Fixity report's totals for one organization. */
export interface FixitySummary {
  /** Contents still held (each once). */
  readonly contents: number;
  /** Of those, known right within the cycle (by a check, an upload or an attach). */
  readonly current: number;
  /** Not checked since their last upload or attach (its hash is their only check). */
  readonly neverChecked: number;
  /** Not failing, but last known right longer ago than the cycle. */
  readonly overdue: number;
  /** Whose last check failed. */
  readonly failing: number;
  /** When the most recent check ended, or null. */
  readonly lastCheckedAt: string | null;
  /** The cycle, in days. */
  readonly cycleDays: number;
}

export async function fixitySummary(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<FixitySummary> {
  const rows = await db.rows<{
    contents: string | number;
    current: string | number;
    never: string | number;
    overdue: string | number;
    failing: string | number;
    last: string | null;
  }>(sql`
    SELECT count(*) AS contents,
           count(*) FILTER (WHERE coalesce(c.outcome, 'ok') = 'ok'
                              AND c.good_at >= clock_timestamp() - ${CYCLE}) AS current,
           count(*) FILTER (WHERE c.outcome IS NULL) AS never,
           count(*) FILTER (WHERE coalesce(c.outcome, 'ok') = 'ok'
                              AND c.good_at < clock_timestamp() - ${CYCLE}) AS overdue,
           count(*) FILTER (WHERE c.outcome <> 'ok') AS failing,
           (SELECT to_char(max(checked_at) AT TIME ZONE 'UTC', ${STAMP})
            FROM public.file_fixity
            WHERE organization_id = ${organizationId}::uuid AND location = 'primary') AS last
    FROM ${FIXITY_CONTENTS} c
    WHERE c.organization_id = ${organizationId}::uuid`);
  const r = rows[0];
  return Object.freeze({
    contents: Number(r?.contents ?? 0),
    current: Number(r?.current ?? 0),
    neverChecked: Number(r?.never ?? 0),
    overdue: Number(r?.overdue ?? 0),
    failing: Number(r?.failing ?? 0),
    lastCheckedAt: r?.last ?? null,
    cycleDays: FIXITY_CYCLE_DAYS,
  });
}

/** A content whose last check failed, with one file naming it when a record holds it. */
export interface FailingContent {
  readonly sha256: string;
  readonly outcome: FixityFailure;
  readonly bytes: number;
  readonly checkedAt: string;
  /** The last check, upload or attach that found it right. */
  readonly lastOkAt: string;
  /** How many failed checks are kept for it. */
  readonly failures: number;
  /** At the last failure: the size found, and the SHA-256 when it was read whole. */
  readonly foundSha256: string | null;
  readonly foundBytes: number | null;
  /** One record file holding it (the oldest), or null when only another kind of file does. */
  readonly recordId: string | null;
  /** The record's home site, or null. */
  readonly siteId: string | null;
  readonly fileId: string | null;
  readonly fileName: string | null;
  /** How many record files hold it. */
  readonly files: number;
}

/** The contents still held whose last check failed, most recent first, at most `MAX_FIXITY_LIST`. */
export async function failingContents(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly FailingContent[]> {
  const rows = await db.rows<{
    sha256: string;
    outcome: FixityFailure;
    byte_size: string | number;
    checked_at: string;
    good_at: string;
    failures: string | number;
    found_sha256: string | null;
    found_bytes: string | number | null;
    record_id: string | null;
    site_id: string | null;
    file_id: string | null;
    original_name: string | null;
    files: string | number;
  }>(sql`
    WITH listed AS (
      -- The 200 first, before any per-row work.
      SELECT c.organization_id, c.sha256, c.outcome, c.checked_at, c.good_at, c.byte_size
      FROM ${FIXITY_CONTENTS} c
      WHERE c.organization_id = ${organizationId}::uuid AND c.outcome <> 'ok'
      ORDER BY c.checked_at DESC, c.sha256
      LIMIT ${MAX_FIXITY_LIST})
    SELECT x.sha256, x.outcome, x.byte_size,
           to_char(x.checked_at AT TIME ZONE 'UTC', ${STAMP}) AS checked_at,
           to_char(x.good_at AT TIME ZONE 'UTC', ${STAMP}) AS good_at,
           (SELECT count(*) FROM public.file_fixity_failures ff
            WHERE ff.organization_id = x.organization_id AND ff.sha256 = x.sha256
              AND ff.location = 'primary') AS failures,
           last.found_sha256, last.found_bytes,
           one.record_id::text AS record_id, r.site_id::text AS site_id,
           one.id::text AS file_id, one.original_name,
           (SELECT count(*) FROM public.stored_files f
            WHERE f.organization_id = x.organization_id AND f.sha256 = x.sha256) AS files
    FROM listed x
    LEFT JOIN LATERAL (
      SELECT f.id, f.record_id, f.original_name FROM public.stored_files f
      WHERE f.organization_id = x.organization_id AND f.sha256 = x.sha256
      ORDER BY f.created_at, f.id LIMIT 1) one ON true
    LEFT JOIN LATERAL (
      SELECT ff.found_sha256, ff.found_bytes FROM public.file_fixity_failures ff
      WHERE ff.organization_id = x.organization_id AND ff.sha256 = x.sha256
        AND ff.location = 'primary'
      ORDER BY ff.id DESC LIMIT 1) last ON true
    LEFT JOIN public.records r ON r.organization_id = x.organization_id AND r.id = one.record_id
    ORDER BY x.checked_at DESC, x.sha256`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        sha256: r.sha256,
        outcome: r.outcome,
        bytes: Number(r.byte_size),
        checkedAt: r.checked_at,
        lastOkAt: r.good_at,
        failures: Number(r.failures),
        foundSha256: r.found_sha256,
        foundBytes: r.found_bytes === null ? null : Number(r.found_bytes),
        recordId: r.record_id,
        siteId: r.site_id,
        fileId: r.file_id,
        fileName: r.original_name,
        files: Number(r.files),
      }),
    ),
  );
}
