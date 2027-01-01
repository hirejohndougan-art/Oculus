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
 * the cycle less a week is due, the oldest first, so the pass, limited in
 * time, reaches every content before the cycle ends (90 days, John's answer
 * 4, unless a system manager saved another; S-597); past that it is overdue. A content whose last check failed is
 * checked again after `FIXITY_RETRY_DAYS`, so a copy put back from a backup
 * is seen right again, and each failure is kept (John's answer 3). A check
 * in progress is finished first.
 *
 * **The second location** (T-144b7, D-549). When the operator names one
 * (`OCULUS_SECOND_COPY_DIR`), the background job's copy pass puts a copy of
 * each content there (`contentsNeedingSecondCopy`), verified as it is
 * written, and saves it as the content's first `second` check; from then
 * on the fixity pass checks that copy on the same cycle as the files
 * folder's (`contentsDueForFixity` with `second`). A content whose second
 * copy was found missing is copied again; one found changed or unreadable
 * is left for a person (never repaired automatically). Copies of contents
 * no longer held are removed by the copy pass (`secondCopiesToRemove`,
 * `markSecondCopyRemoved`): a deleted file doesn't live on there.
 *
 * **The queue** (S-537, D-780; migration 0857). When each copy is next due is
 * kept in `file_fixity_due`, indexed, so a batch is an index scan however
 * many contents there are. A finished check or copy writes its content's row
 * at once (`refreshFixityDue`); files attached, attached again or removed
 * are taken in by the sweep (`sweepFixityDue`), which each pass runs first:
 * short statements over the contents by SHA-256, going on in the next pass
 * where it stopped. The table is only ever worked out from the view and
 * `file_fixity`, so a row that is wrong or gone is put right by the sweep.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { FIXITY_DAYS } from "./preservation-schedule.js";
import { sql, type Sql } from "./sql.js";

/**
 * A content is due this many days before the cycle ends: a week to spare.
 * The cycle is a system manager's setting (S-597; John's answer 4: 90 days
 * unless one is saved).
 */
export const FIXITY_SPARE_DAYS = 7;
/** A content whose last check failed is checked again after this many days. */
export const FIXITY_RETRY_DAYS = 7;
/** The most contents one call hands out. */
export const MAX_FIXITY_BATCH = 500;
/** The longest a pass spends taking new and removed files into the queue (S-537). */
export const FIXITY_SWEEP_MS = 2_000;
/** About how many contents one statement of the sweep goes over. */
const SWEEP_SLICE = 2_000;
/** The most failing contents the report lists by name. */
export const MAX_FIXITY_LIST = 200;

export type FixityOutcome = "ok" | "mismatch" | "missing" | "unreadable";
/** Which copy a check read: the files folder's, or the second location's (T-144b7). */
export type FixityLocation = "primary" | "second";
export type FixityFailure = Exclude<FixityOutcome, "ok">;

type Timeable = Queryable & Partial<Pick<Database, "transaction">>;

// Given to to_char as a value, so with no quotes round it: with them the times
// came back quoted, and the screens could show no day (S-3710).
const STAMP = `YYYY-MM-DD"T"HH24:MI:SS.US"Z"`;
const DUE = sql`make_interval(days => ${FIXITY_DAYS} - ${FIXITY_SPARE_DAYS})`;
const RETRY = sql`make_interval(days => ${FIXITY_RETRY_DAYS})`;
const CYCLE = sql`make_interval(days => ${FIXITY_DAYS})`;

/** The holders `FIXITY_CONTENTS` adds to the view (api/stored-content-kinds.test.ts checks every holder is read). */
export const FIXITY_HOLDERS_BESIDE_VIEW: readonly string[] = Object.freeze(["preservation_copies"]);

/**
 * Every content to check: the `fixity_contents` view (0544) and the
 * preservation copies (T-144b4, D-546; migration 0574) that no other kind
 * of file holds, with the same columns. Written here rather than in the
 * view because 0574 is numbered in N17's range, below 0544, until the merge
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
  /** Which copy is due: the files folder's, or the second location's. */
  readonly location: FixityLocation;
  /** A check in progress, or null. */
  readonly progress: FixityProgress | null;
}

/** When contents are judged due, and how long the query may take. */
export interface FixityQueryOptions {
  /** Tests only: judge as of this time. */
  readonly asOf?: Date;
  /** The statement's time limit, in milliseconds. */
  readonly timeoutMs?: number;
  /**
   * Also the second location's copies (T-144b7): only when one is set and
   * usable, so a pass with none never hands one out.
   */
  readonly second?: boolean;
  /**
   * How long to take new and removed files into the queue first (S-537;
   * `FIXITY_SWEEP_MS` when not given, 0 for not at all: a pass asks for it
   * with its first batch only).
   */
  readonly sweepMs?: number;
}

/**
 * The queue's rows as they should be for the contents `where` picks (a
 * condition on `c0`, a row of `FIXITY_CONTENTS`), written where they differ;
 * the rows `queued` picks (a condition on `d`) whose content no file holds
 * any more are dropped. One statement, so one snapshot.
 */
function writeFixityDue(where: Sql, queued: Sql, second: boolean): Sql {
  const secondRows = second
    ? sql`
        UNION ALL
        SELECT c.organization_id, c.sha256, 'second', c.byte_size, c.stored_at,
               -- A copy made since the content was last stored (or found
               -- changed or unreadable, a person's to look at) is checked on
               -- the same cycle; one that is missing waits for the copy pass.
               CASE WHEN x.outcome = 'ok' AND x.checked_at > c.stored_at
                      THEN coalesce(x.last_ok_at, x.checked_at) + ${DUE}
                    WHEN x.outcome IN ('mismatch', 'unreadable') THEN x.checked_at + ${RETRY} END,
               coalesce(x.outcome IN ('mismatch', 'unreadable'), false),
               -- Copied only from a files folder copy not known to be wrong,
               -- and never over a second copy found changed or unreadable
               -- (no repair).
               coalesce(c.outcome, 'ok') = 'ok'
                 AND coalesce(x.outcome, 'missing') NOT IN ('mismatch', 'unreadable')
                 AND (x.organization_id IS NULL OR x.checked_at <= c.stored_at
                      OR x.outcome = 'missing')
        FROM c
        LEFT JOIN public.file_fixity x
          ON x.organization_id = c.organization_id AND x.sha256 = c.sha256
         AND x.location = 'second'`
    : sql``;
  return sql`
    WITH c AS MATERIALIZED (SELECT c0.* FROM ${FIXITY_CONTENTS} c0 WHERE ${where}),
    wanted (organization_id, sha256, location, byte_size, stored_at, due_at, failing, copy_needed)
    AS (
      SELECT c.organization_id, c.sha256, 'primary', c.byte_size, c.stored_at,
             CASE WHEN coalesce(c.outcome, 'ok') = 'ok' THEN c.good_at + ${DUE}
                  ELSE c.checked_at + ${RETRY} END,
             coalesce(c.outcome, 'ok') <> 'ok', false
      FROM c${secondRows}),
    dropped AS (
      DELETE FROM public.file_fixity_due d
      WHERE ${queued}
        AND NOT EXISTS (SELECT 1 FROM c WHERE c.organization_id = d.organization_id
                          AND c.sha256 = d.sha256))
    INSERT INTO public.file_fixity_due AS q
      (organization_id, sha256, location, byte_size, stored_at, due_at, failing, copy_needed)
    SELECT w.* FROM wanted w ORDER BY w.organization_id, w.sha256, w.location
    ON CONFLICT (organization_id, sha256, location) DO UPDATE SET
      byte_size = EXCLUDED.byte_size, stored_at = EXCLUDED.stored_at, due_at = EXCLUDED.due_at,
      failing = EXCLUDED.failing, copy_needed = EXCLUDED.copy_needed
    WHERE (q.byte_size, q.stored_at, q.due_at, q.failing, q.copy_needed)
      IS DISTINCT FROM (EXCLUDED.byte_size, EXCLUDED.stored_at, EXCLUDED.due_at,
                        EXCLUDED.failing, EXCLUDED.copy_needed)`;
}

/**
 * Works out one content's place in the queue again, after a check or a copy
 * of it was saved (in the same transaction). Its second copy's too, whether
 * or not one is set now: a pass with none never asks for those.
 */
async function refreshFixityDue(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<void> {
  await db.execute(
    writeFixityDue(
      sql`c0.organization_id = ${organizationId}::uuid AND c0.sha256 = ${sha256}`,
      sql`d.organization_id = ${organizationId}::uuid AND d.sha256 = ${sha256}`,
      true,
    ),
  );
}

/** The next boundary after `from`, for slices named by `digits` hex digits; null at the end. */
function sliceEnd(from: string, digits: number): string | null {
  if (digits === 0) return null;
  const at = Number.parseInt(from.slice(0, digits).padEnd(digits, "0"), 16) + 1;
  return at >= 16 ** digits ? null : at.toString(16).padStart(digits, "0");
}

/**
 * Takes files attached, attached again and removed into the queue (S-537):
 * organization by organization, the one left part-way or swept longest ago
 * first, for at most `budgetMs`, each once. Every slice is a transaction of
 * its own that keeps how far it got; an organization another server is
 * sweeping now is left to it. True when this call went over every
 * organization from its start to its end.
 */
export async function sweepFixityDue(
  db: Database,
  options: {
    readonly budgetMs?: number;
    readonly timeoutMs?: number;
    readonly second?: boolean;
    /** Tests only: contents per slice. */
    readonly slice?: number;
  } = {},
): Promise<boolean> {
  const until = Date.now() + Math.max(0, options.budgetMs ?? FIXITY_SWEEP_MS);
  const stopBy = options.timeoutMs === undefined ? undefined : Date.now() + options.timeoutMs;
  const left = (): number | undefined =>
    stopBy === undefined ? undefined : Math.max(1, stopBy - Date.now());
  const slice = Math.max(1, options.slice ?? SWEEP_SLICE);
  const organizations = await timed(db, left(), async (tx) => {
    await tx.execute(sql`
      INSERT INTO public.file_fixity_sweeps (organization_id)
      SELECT o.id FROM public.organizations o
      WHERE NOT EXISTS (SELECT 1 FROM public.file_fixity_sweeps s WHERE s.organization_id = o.id)
      ON CONFLICT (organization_id) DO NOTHING`);
    return tx.rows<{ id: string }>(sql`
      SELECT s.organization_id::text AS id FROM public.file_fixity_sweeps s
      ORDER BY (s.next_from = ''), s.swept_at NULLS FIRST, s.organization_id`);
  });
  let whole = true;
  for (const { id } of organizations) {
    if (Date.now() >= until) return false;
    // About how many contents it has, for the size of the slices.
    const counted = await timed(db, left(), (tx) =>
      tx.rows<{ n: string | number }>(sql`
        SELECT greatest(
          (SELECT count(*) FROM public.stored_files f WHERE f.organization_id = ${id}::uuid),
          (SELECT count(*) FROM public.file_fixity_due d
           WHERE d.organization_id = ${id}::uuid AND d.location = 'primary')) AS n`),
    );
    const n = Number(counted[0]?.n ?? 0);
    let digits = 0;
    while (digits < 5 && n / 16 ** digits > slice) digits++;
    let first = true;
    for (;;) {
      const done = await timed(db, left(), async (tx) => {
        const at = await tx.rows<{ next_from: string }>(sql`
          SELECT next_from FROM public.file_fixity_sweeps
          WHERE organization_id = ${id}::uuid FOR UPDATE SKIP LOCKED`);
        const from = at[0]?.next_from;
        if (from === undefined) {
          whole = false;
          return true;
        }
        if (first && from !== "") whole = false;
        first = false;
        const to = sliceEnd(from, digits);
        const range = (sha: Sql): Sql =>
          sql`${sha} >= ${from}${to === null ? sql`` : sql` AND ${sha} < ${to}`}`;
        await tx.execute(
          writeFixityDue(
            sql`c0.organization_id = ${id}::uuid AND ${range(sql`c0.sha256`)}`,
            sql`d.organization_id = ${id}::uuid AND ${range(sql`d.sha256`)}`,
            options.second === true,
          ),
        );
        await tx.execute(sql`
          UPDATE public.file_fixity_sweeps
          SET next_from = ${to ?? ""},
              swept_at = ${to === null ? sql`clock_timestamp()` : sql`swept_at`}
          WHERE organization_id = ${id}::uuid`);
        return to === null;
      });
      if (done) break;
      if (Date.now() >= until) return false;
    }
  }
  return whole;
}

/** Sweeps before a pass's first batch, for at most a third of the time it has. */
async function sweepFirst(
  db: Timeable,
  options: FixityQueryOptions,
  second: boolean,
): Promise<void> {
  const sweepMs = Math.min(options.sweepMs ?? FIXITY_SWEEP_MS, (options.timeoutMs ?? Infinity) / 3);
  // Within a caller's own transaction there is no slice to commit.
  if (sweepMs <= 0 || db.transaction === undefined) return;
  await sweepFixityDue(db as Database, {
    budgetMs: sweepMs,
    second,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
}

/**
 * The contents still held that are due, at most `limit`: checks in progress
 * first, then the others by when they fell due, the oldest first: a failing
 * content a week after its last check, any other a week before the cycle ends
 * after it was last known right.
 */
export async function contentsDueForFixity(
  db: Timeable,
  limit: number,
  options: FixityQueryOptions = {},
): Promise<readonly ContentDueForFixity[]> {
  const n = Math.max(1, Math.min(MAX_FIXITY_BATCH, Math.trunc(limit)));
  const at = asOfSql(options.asOf);
  const started = Date.now();
  await sweepFirst(db, options, options.second === true);
  const timeoutMs =
    options.timeoutMs === undefined ? undefined : options.timeoutMs - (Date.now() - started);
  // Each location's own index scan, then the first of both.
  const due = (location: FixityLocation) => sql`
        (SELECT d.organization_id, d.sha256, d.location, d.byte_size, d.due_at
         FROM public.file_fixity_due d
         WHERE d.location = ${location} AND d.due_at < ${at}
         ORDER BY d.due_at, d.organization_id, d.sha256
         LIMIT ${n})`;
  const second = options.second === true;
  const rows = await timed(db, timeoutMs, (tx) =>
    tx.rows<{
      organization_id: string;
      sha256: string;
      byte_size: string | number;
      location: string;
      done_bytes: string | number | null;
      hash_state: string | null;
      copy_stamp: string | null;
    }>(sql`
      WITH started AS (
        SELECT d.organization_id, d.sha256, d.location, d.byte_size, d.due_at
        FROM public.file_fixity_progress p
        JOIN public.file_fixity_due d
          ON d.organization_id = p.organization_id AND d.sha256 = p.sha256
         AND d.location = p.location
        WHERE ${second ? sql`true` : sql`p.location = 'primary'`}
        ORDER BY d.due_at, d.organization_id, d.sha256
        LIMIT ${n}),
      next AS (
        SELECT * FROM started
        UNION
        SELECT * FROM (${due("primary")}${second ? sql` UNION ALL ${due("second")}` : sql``}) o)
      SELECT x.organization_id::text AS organization_id, x.sha256, x.byte_size, x.location,
             p.done_bytes, p.hash_state, p.copy_stamp
      FROM next x
      LEFT JOIN public.file_fixity_progress p
        ON p.organization_id = x.organization_id AND p.sha256 = x.sha256
       AND p.location = x.location
      ORDER BY (p.organization_id IS NULL), x.due_at, x.organization_id, x.sha256, x.location
      LIMIT ${n}`),
  );
  const out: ContentDueForFixity[] = [];
  for (const row of rows) {
    if (!isOrganizationId(row.organization_id)) continue;
    const location: FixityLocation | undefined =
      row.location === "primary" || row.location === "second" ? row.location : undefined;
    if (location === undefined) continue;
    out.push(
      Object.freeze({
        organizationId: row.organization_id,
        sha256: row.sha256,
        bytes: Number(row.byte_size),
        location,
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
  location: FixityLocation = "primary",
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.file_fixity_progress AS p
      (organization_id, sha256, location, done_bytes, hash_state, copy_stamp)
    VALUES (${organizationId}::uuid, ${sha256}, ${location}, ${progress.doneBytes},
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
  location: FixityLocation = "primary",
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.file_fixity_progress
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
      AND location = ${location}`);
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
  location: FixityLocation = "primary",
): Promise<void> {
  const work = async (tx: Queryable): Promise<void> => {
    await tx.execute(sql`
      INSERT INTO public.file_fixity AS x (organization_id, sha256, location, outcome)
      VALUES (${organizationId}::uuid, ${sha256}, ${location}, ${outcome})
      ON CONFLICT (organization_id, sha256, location) DO UPDATE SET outcome = EXCLUDED.outcome`);
    if (outcome !== "ok") {
      const mismatch = outcome === "mismatch" && found !== undefined;
      await tx.execute(sql`
        INSERT INTO public.file_fixity_failures
          (organization_id, sha256, location, outcome, found_sha256, found_bytes)
        VALUES (${organizationId}::uuid, ${sha256}, ${location}, ${outcome},
                ${mismatch ? found.sha256 : null}, ${mismatch ? found.bytes : null})`);
    }
    await tx.execute(sql`
      DELETE FROM public.file_fixity_progress
      WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
        AND location = ${location}`);
    await refreshFixityDue(tx, organizationId, sha256);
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
  // Due a week before the cycle ends, so overdue a week after that. The second location's copies too, when it
  // is checked (T-144b7).
  const late = sql`${at} - make_interval(days => ${FIXITY_SPARE_DAYS})`;
  const locations = options.second === true ? ["primary", "second"] : ["primary"];
  const rows = await timed(db, options.timeoutMs, (tx) =>
    tx.rows<{ n: string | number }>(sql`
      SELECT count(*) AS n FROM public.file_fixity_due d
      WHERE d.location = ANY(${locations}::text[]) AND d.due_at < ${late} AND NOT d.failing`),
  );
  return Number(rows[0]?.n ?? 0);
}

/** A content to copy to the second location (T-144b7). */
export interface ContentForSecondCopy {
  readonly organizationId: OrganizationId;
  readonly sha256: string;
  readonly bytes: number;
}

/**
 * The contents still held with no copy in the second location since they
 * were last stored (never copied, copied before a later upload, or found
 * missing there since), at most `limit`, the smallest first (one large
 * file never holds up the rest), then the oldest. A content whose
 * files folder copy failed its last check is left out: a copy is only made
 * from one not known to be wrong (and is verified as it is written).
 */
export async function contentsNeedingSecondCopy(
  db: Timeable,
  limit: number,
  options: Pick<FixityQueryOptions, "timeoutMs" | "sweepMs"> & {
    /**
     * Only those after this one in the order (S-541: the pass asks batch
     * after batch without sorting the ones it has seen again).
     */
    readonly after?: ContentForSecondCopy & { readonly storedAt: string };
  } = {},
): Promise<readonly (ContentForSecondCopy & { readonly storedAt: string })[]> {
  const n = Math.max(1, Math.min(MAX_FIXITY_BATCH, Math.trunc(limit)));
  const a = options.after;
  const started = Date.now();
  if (a === undefined) await sweepFirst(db, options, true);
  const timeoutMs =
    options.timeoutMs === undefined ? undefined : options.timeoutMs - (Date.now() - started);
  const after =
    a === undefined
      ? sql``
      : sql`AND (d.byte_size, d.stored_at, d.organization_id, d.sha256)
                > (${a.bytes}::bigint, ${a.storedAt}::timestamptz, ${a.organizationId}::uuid, ${a.sha256})`;
  const rows = await timed(db, timeoutMs, (tx) =>
    tx.rows<{
      organization_id: string;
      sha256: string;
      byte_size: string | number;
      stored_at: string;
    }>(sql`
      SELECT d.organization_id::text AS organization_id, d.sha256, d.byte_size,
             d.stored_at::text AS stored_at
      FROM public.file_fixity_due d
      WHERE d.location = 'second' AND d.copy_needed
        ${after}
      ORDER BY d.byte_size, d.stored_at, d.organization_id, d.sha256
      LIMIT ${n}`),
  );
  const out: (ContentForSecondCopy & { readonly storedAt: string })[] = [];
  for (const row of rows) {
    if (!isOrganizationId(row.organization_id)) continue;
    out.push(
      Object.freeze({
        organizationId: row.organization_id,
        sha256: row.sha256,
        bytes: Number(row.byte_size),
        storedAt: row.stored_at,
      }),
    );
  }
  return Object.freeze(out);
}

/**
 * The second location's copies whose files folder copy the purge has
 * deleted for good (its `deleted` step, after the week's grace and the day
 * in the trash, S-052) and that no file holds, at most `limit`: the copy
 * pass removes each and marks it removed. The second location never lets go
 * of a file sooner than the files folder does (independent review).
 */
export async function secondCopiesToRemove(
  db: Timeable,
  limit: number,
  options: Pick<FixityQueryOptions, "timeoutMs"> = {},
): Promise<readonly Omit<ContentForSecondCopy, "bytes">[]> {
  const n = Math.max(1, Math.min(MAX_FIXITY_BATCH, Math.trunc(limit)));
  const rows = await timed(db, options.timeoutMs, (tx) =>
    tx.rows<{ organization_id: string; sha256: string }>(sql`
      SELECT x.organization_id::text AS organization_id, x.sha256
      FROM public.file_fixity x
      WHERE x.location = 'second' AND x.outcome <> 'missing'
        AND EXISTS (SELECT 1 FROM public.file_purge_steps p
                    WHERE p.organization_id = x.organization_id AND p.sha256 = x.sha256
                      AND p.kind = 'deleted' AND p.occurred_at > x.checked_at)
        AND NOT public.stored_content_kept(x.organization_id, x.sha256)
      ORDER BY x.checked_at, x.organization_id, x.sha256
      LIMIT ${n}`),
  );
  return Object.freeze(
    rows
      .filter((r) => isOrganizationId(r.organization_id))
      .map((r) =>
        Object.freeze({ organizationId: r.organization_id as OrganizationId, sha256: r.sha256 }),
      ),
  );
}

/**
 * Marks a content's second copy as gone, after the copy pass removed it (no
 * failure row: nothing went wrong), only while no file holds the content.
 * False when one does again (an upload since): the copy is kept.
 */
export async function markSecondCopyRemoved(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<boolean> {
  const n = await db.execute(sql`
    UPDATE public.file_fixity SET outcome = 'missing'
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
      AND location = 'second'
      AND NOT public.stored_content_kept(${organizationId}::uuid, ${sha256})`);
  if (n > 0) await refreshFixityDue(db, organizationId, sha256);
  return n > 0;
}

/** Takes a content no file holds any more out of the queue at once (the sweep would, later). */
export async function dropFixityDue(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.file_fixity_due
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
      AND NOT public.stored_content_kept(${organizationId}::uuid, ${sha256})`);
}

/** A content's two copies as last checked, for putting a damaged one back (S-542, D-623). */
export interface FixityRepairState {
  /** The content's size. */
  readonly bytes: number;
  /** The files folder's copy since it was last stored: null when not checked since (taken as right). */
  readonly primary: FixityOutcome | null;
  /** The second location's copy: null when none was ever made or checked since it was stored. */
  readonly second: FixityOutcome | null;
}

/**
 * The content's copies as last checked (S-542), as the Fixity report lists
 * them; undefined when no file holds the content.
 */
export async function fixityRepairState(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<FixityRepairState | undefined> {
  const rows = await db.rows<{
    byte_size: string | number;
    p_outcome: FixityOutcome | null;
    s_outcome: FixityOutcome | null;
  }>(sql`
    SELECT c.byte_size, c.outcome AS p_outcome,
           CASE WHEN x.checked_at > c.stored_at OR x.outcome IN ('mismatch', 'unreadable')
                THEN x.outcome END AS s_outcome
    FROM ${FIXITY_CONTENTS} c
    LEFT JOIN public.file_fixity x
      ON x.organization_id = c.organization_id AND x.sha256 = c.sha256 AND x.location = 'second'
    WHERE c.organization_id = ${organizationId}::uuid AND c.sha256 = ${sha256}
      AND public.stored_content_kept(c.organization_id, c.sha256)
    LIMIT 1`);
  const row = rows[0];
  if (row === undefined) return undefined;
  return Object.freeze({
    bytes: Number(row.byte_size),
    primary: row.p_outcome,
    second: row.s_outcome,
  });
}

/**
 * Records a damaged copy put back from the other copy by a person (S-542,
 * D-623) in the content's preservation history: a PREMIS `replication`
 * (an exact copy made from the copy read again and found right), with who.
 */
export async function insertRepairEvent(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
  agent: string,
  note: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.file_preservation_events
      (organization_id, sha256, event_type, outcome, agent, note)
    VALUES (${organizationId}::uuid, ${sha256}, 'replication', 'success', ${agent.slice(0, 120)},
            ${note.slice(0, 500)})`);
}

/** How far a large second copy made in parts got (S-541, D-619). */
export interface SecondCopyProgress {
  /** Bytes copied and read back so far (whole 64-byte blocks; 0: nothing kept). */
  readonly doneBytes: number;
  /** SHA-256's state after `doneBytes`, or null with none. */
  readonly hashState: string | null;
  /** The partial file's stamp after the last part, or null with none. */
  readonly partStamp: string | null;
}

/**
 * Claims a content's copy in parts for one run (S-541): its row made if
 * there is none, taken when no other run's claim holds (`leaseMs`). The
 * progress so far, or null when another run holds it now.
 */
export async function claimSecondCopyProgress(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
  token: string,
  leaseMs: number,
): Promise<SecondCopyProgress | null> {
  const lease = `${String(Math.max(1, Math.trunc(leaseMs)))} milliseconds`;
  const rows = await db.rows<{
    done_bytes: string | number;
    hash_state: string | null;
    part_stamp: string | null;
  }>(sql`
    INSERT INTO public.second_copy_progress AS p
      (organization_id, sha256, claim_token, claimed_until)
    VALUES (${organizationId}::uuid, ${sha256}, ${token}::uuid,
            clock_timestamp() + ${lease}::interval)
    ON CONFLICT (organization_id, sha256) DO UPDATE
      SET claim_token = EXCLUDED.claim_token, claimed_until = EXCLUDED.claimed_until
      WHERE p.claimed_until < clock_timestamp()
    RETURNING done_bytes, hash_state, part_stamp`);
  const row = rows[0];
  if (row === undefined) return null;
  return Object.freeze({
    doneBytes: Number(row.done_bytes),
    hashState: row.hash_state,
    partStamp: row.part_stamp,
  });
}

/**
 * Saves how far the copy got and lets the claim go (S-541), only by the
 * run that holds it. False when the claim was lost (another run took it
 * after the lease ran out): the caller keeps nothing of its part.
 */
export async function saveSecondCopyProgress(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
  token: string,
  progress: { readonly doneBytes: number; readonly hashState: string; readonly partStamp: string },
): Promise<boolean> {
  const n = await db.execute(sql`
    UPDATE public.second_copy_progress
    SET done_bytes = ${progress.doneBytes}, hash_state = ${progress.hashState},
        part_stamp = ${progress.partStamp}, claim_token = NULL,
        claimed_until = '-infinity', updated_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
      AND claim_token = ${token}::uuid`);
  return n > 0;
}

/**
 * Drops a copy in parts' row (S-541): made, started again, or given up.
 * With a token, only while that run holds it.
 */
export async function dropSecondCopyProgress(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
  token?: string,
): Promise<boolean> {
  const n = await db.execute(sql`
    DELETE FROM public.second_copy_progress
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
      ${token === undefined ? sql`` : sql`AND claim_token = ${token}::uuid`}`);
  return n > 0;
}

/**
 * The copies in parts whose content is no longer held, or that no run holds
 * and whose content needs no copy any more (made since by another way), at
 * most `limit`, their rows dropped: the caller removes their partial files.
 */
export async function dropOrphanSecondCopyProgress(
  db: Queryable,
  limit = 100,
): Promise<readonly Omit<ContentForSecondCopy, "bytes">[]> {
  const n = Math.max(1, Math.min(MAX_FIXITY_BATCH, Math.trunc(limit)));
  const rows = await db.rows<{ organization_id: string; sha256: string }>(sql`
    DELETE FROM public.second_copy_progress p
    WHERE (p.organization_id, p.sha256) IN (
      SELECT q.organization_id, q.sha256 FROM public.second_copy_progress q
      WHERE q.claimed_until < clock_timestamp()
        AND (NOT public.stored_content_kept(q.organization_id, q.sha256)
             OR EXISTS (SELECT 1 FROM public.file_fixity x
                        WHERE x.organization_id = q.organization_id AND x.sha256 = q.sha256
                          AND x.location = 'second' AND x.outcome <> 'missing'
                          AND x.checked_at > q.updated_at))
      LIMIT ${n})
    RETURNING p.organization_id::text AS organization_id, p.sha256`);
  return Object.freeze(
    rows
      .filter((r) => isOrganizationId(r.organization_id))
      .map((r) =>
        Object.freeze({ organizationId: r.organization_id as OrganizationId, sha256: r.sha256 }),
      ),
  );
}

/**
 * Whether any copy is recorded as in the second location now: a folder
 * with none of Oculus's marks while some are is a disk not mounted, never
 * an empty folder to fill again (D-549).
 */
export async function anySecondCopies(db: Queryable): Promise<boolean> {
  const rows = await db.rows<{ any: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.file_fixity
                   WHERE location = 'second' AND outcome <> 'missing') AS any`);
  return rows[0]?.any === true;
}

/** Whether a copy of the content is recorded as in the second location (not found missing or removed since). */
export async function secondCopyRecorded(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<boolean> {
  const rows = await db.rows<{ any: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.file_fixity
                   WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
                     AND location = 'second' AND outcome <> 'missing') AS any`);
  return rows[0]?.any === true;
}

/** Records a copy made in the second location in the content's preservation history (PREMIS "replication", D-545). */
export async function insertReplicationEvent(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
  note: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.file_preservation_events
      (organization_id, sha256, event_type, outcome, agent, note)
    VALUES (${organizationId}::uuid, ${sha256}, 'replication', 'success', 'system:second-copy',
            ${note.slice(0, 500)})`);
}

/** The second location's totals for one organization (T-144b7). */
export interface SecondCopySummary {
  /** Contents with a copy there found right since they were last stored. */
  readonly copied: number;
  /** Contents waiting for a copy (never copied, stored again since, or found missing there), whose files folder copy isn't failing. */
  readonly waiting: number;
  /** Contents whose copy there was last found changed or unreadable. */
  readonly failing: number;
  /** When a copy there was last checked or made, or null. */
  readonly lastCheckedAt: string | null;
}

export async function secondCopySummary(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<SecondCopySummary> {
  const rows = await db.rows<{
    copied: string | number;
    waiting: string | number;
    failing: string | number;
    last: string | null;
  }>(sql`
    SELECT count(*) FILTER (WHERE x.checked_at > c.stored_at AND x.outcome = 'ok') AS copied,
           count(*) FILTER (WHERE coalesce(c.outcome, 'ok') = 'ok'
                              AND coalesce(x.outcome, 'ok') NOT IN ('mismatch', 'unreadable')
                              AND (x.organization_id IS NULL OR x.checked_at <= c.stored_at
                                   OR x.outcome = 'missing')) AS waiting,
           count(*) FILTER (WHERE x.outcome IN ('mismatch', 'unreadable')) AS failing,
           (SELECT to_char(max(checked_at) AT TIME ZONE 'UTC', ${STAMP})
            FROM public.file_fixity
            WHERE organization_id = ${organizationId}::uuid AND location = 'second') AS last
    FROM ${FIXITY_CONTENTS} c
    LEFT JOIN public.file_fixity x
      ON x.organization_id = c.organization_id AND x.sha256 = c.sha256
     AND x.location = 'second'
    WHERE c.organization_id = ${organizationId}::uuid`);
  const r = rows[0];
  return Object.freeze({
    copied: Number(r?.copied ?? 0),
    waiting: Number(r?.waiting ?? 0),
    failing: Number(r?.failing ?? 0),
    lastCheckedAt: r?.last ?? null,
  });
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
    cycle_days: number;
  }>(sql`
    SELECT count(*) AS contents, ${FIXITY_DAYS} AS cycle_days,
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
    cycleDays: r?.cycle_days ?? 0,
  });
}

/** A copy whose last check failed, with one file naming it when a record holds it. */
export interface FailingContent {
  readonly sha256: string;
  /** Which copy failed: the files folder's, or the second location's (T-144b7). */
  readonly location: FixityLocation;
  readonly outcome: FixityFailure;
  readonly bytes: number;
  readonly checkedAt: string;
  /** The last check, upload or attach that found it right. */
  readonly lastOkAt: string;
  /** How many failed checks of this copy are kept. */
  readonly failures: number;
  /** At the last failure: the size found, and the SHA-256 when it was read whole. */
  readonly foundSha256: string | null;
  readonly foundBytes: number | null;
  /**
   * The other copy (T-144b7), as last checked: `ok` when it was last found
   * right, a failure when it wasn't, null when there is none to speak of
   * (no second location copy, or not checked since it was stored).
   */
  readonly otherOutcome: FixityOutcome | null;
  /** When the other copy was last found right, or null. */
  readonly otherOkAt: string | null;
  /** One record file holding it (the oldest), or null when only another kind of file does. */
  readonly recordId: string | null;
  /** The record's home site, or null. */
  readonly siteId: string | null;
  readonly fileId: string | null;
  readonly fileName: string | null;
  /** How many record files hold it. */
  readonly files: number;
}

/**
 * The copies of contents still held whose last check failed, in the files
 * folder or the second location, most recent first, at most
 * `MAX_FIXITY_LIST`, each with what the other copy was last found to be.
 */
export async function failingContents(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly FailingContent[]> {
  const rows = await db.rows<{
    sha256: string;
    location: FixityLocation;
    outcome: FixityFailure;
    byte_size: string | number;
    checked_at: string;
    good_at: string;
    failures: string | number;
    found_sha256: string | null;
    found_bytes: string | number | null;
    other_outcome: FixityOutcome | null;
    other_ok_at: string | null;
    record_id: string | null;
    site_id: string | null;
    file_id: string | null;
    original_name: string | null;
    files: string | number;
  }>(sql`
    WITH c AS (SELECT * FROM ${FIXITY_CONTENTS} c0 WHERE c0.organization_id = ${organizationId}::uuid),
    both_copies AS (
      SELECT c.organization_id, c.sha256, c.byte_size, c.stored_at,
             c.outcome AS p_outcome, c.checked_at AS p_checked_at, c.good_at AS p_good_at,
             CASE WHEN x.checked_at > c.stored_at OR x.outcome IN ('mismatch', 'unreadable')
                  THEN x.outcome END AS s_outcome,
             CASE WHEN x.checked_at > c.stored_at OR x.outcome IN ('mismatch', 'unreadable')
                  THEN x.checked_at END AS s_checked_at,
             CASE WHEN x.checked_at > c.stored_at OR x.outcome IN ('mismatch', 'unreadable')
                  THEN x.last_ok_at END AS s_good_at
      FROM c
      LEFT JOIN public.file_fixity x
        ON x.organization_id = c.organization_id AND x.sha256 = c.sha256
       AND x.location = 'second'),
    listed AS (
      -- The 200 first, before any per-row work.
      SELECT * FROM (
        SELECT b.organization_id, b.sha256, 'primary' AS location, b.p_outcome AS outcome,
               b.p_checked_at AS checked_at, b.p_good_at AS good_at, b.byte_size,
               b.s_outcome AS other_outcome, b.s_good_at AS other_ok_at
        FROM both_copies b WHERE b.p_outcome <> 'ok'
        UNION ALL
        SELECT b.organization_id, b.sha256, 'second', b.s_outcome, b.s_checked_at,
               coalesce(b.s_good_at, b.stored_at), b.byte_size,
               coalesce(b.p_outcome, 'ok'), b.p_good_at
        FROM both_copies b WHERE b.s_outcome <> 'ok') u
      ORDER BY u.checked_at DESC, u.sha256, u.location
      LIMIT ${MAX_FIXITY_LIST})
    SELECT x.sha256, x.location, x.outcome, x.byte_size,
           to_char(x.checked_at AT TIME ZONE 'UTC', ${STAMP}) AS checked_at,
           to_char(x.good_at AT TIME ZONE 'UTC', ${STAMP}) AS good_at,
           (SELECT count(*) FROM public.file_fixity_failures ff
            WHERE ff.organization_id = x.organization_id AND ff.sha256 = x.sha256
              AND ff.location = x.location) AS failures,
           last.found_sha256, last.found_bytes,
           x.other_outcome,
           to_char(x.other_ok_at AT TIME ZONE 'UTC', ${STAMP}) AS other_ok_at,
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
        AND ff.location = x.location
      ORDER BY ff.id DESC LIMIT 1) last ON true
    LEFT JOIN public.records r ON r.organization_id = x.organization_id AND r.id = one.record_id
    ORDER BY x.checked_at DESC, x.sha256, x.location`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        sha256: r.sha256,
        location: r.location,
        outcome: r.outcome,
        bytes: Number(r.byte_size),
        checkedAt: r.checked_at,
        lastOkAt: r.good_at,
        failures: Number(r.failures),
        foundSha256: r.found_sha256,
        foundBytes: r.found_bytes === null ? null : Number(r.found_bytes),
        otherOutcome: r.other_outcome,
        otherOkAt: r.other_ok_at,
        recordId: r.record_id,
        siteId: r.site_id,
        fileId: r.file_id,
        fileName: r.original_name,
        files: Number(r.files),
      }),
    ),
  );
}
