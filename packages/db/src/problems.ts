/**
 * Problems Oculus finds in itself (T-107d, D-212; migration 0262): one row
 * per fingerprint, counted each time it happens again. Install-wide; only
 * system managers read and change them (the service checks).
 *
 * `recordProblem` takes only what the recorder (packages/api problems.ts)
 * has already reduced to code names and code locations; it checks each
 * part's shape again and drops what doesn't fit, so nothing private can be
 * stored even by a careless caller.
 */
import { createHash } from "node:crypto";
import type { UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export const PROBLEM_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  system_problems: Object.freeze(["INSERT", "UPDATE"]),
});

export const PROBLEM_SOURCES = ["server", "request", "admin", "job", "check"] as const;
export type ProblemSource = (typeof PROBLEM_SOURCES)[number];
export const PROBLEM_STATES = ["open", "diagnosed", "fixed", "ignored"] as const;
export type ProblemState = (typeof PROBLEM_STATES)[number];

/**
 * The most problems kept. Past it a new kind takes the place of the one not
 * seen for longest among those fixed, or else of any not seen for
 * `FORGET_AFTER_DAYS` (S-1541): every version of Oculus moves its lines, so
 * the same faults come back as new kinds, and a full list told of nothing
 * new. With none to give way it is not stored (known ones still count).
 */
export const MAX_PROBLEMS = 2000;
const FORGET_AFTER_DAYS = 90;

const PLACE = /^[A-Za-z0-9_./:@ -]{1,200}$/;
const NAME = /^[A-Za-z0-9_.-]{1,80}$/;
const FRAME = /^[A-Za-z0-9_./@-]{1,200}:\d{1,7}(:\d{1,7})?$/;
const VERSION = /^[A-Za-z0-9.+-]{1,40}$/;

/** A problem as the recorder reports it. */
export interface ProblemReport {
  readonly source: ProblemSource;
  readonly place: string;
  readonly errorName?: string | undefined;
  readonly errorCode?: string | undefined;
  readonly frames?: readonly string[] | undefined;
  readonly version?: string | undefined;
}

/** A report with every part checked; `undefined` when its place doesn't fit. */
export interface CleanProblem {
  readonly source: ProblemSource;
  readonly place: string;
  readonly errorName: string;
  readonly errorCode: string;
  readonly frames: readonly string[];
  readonly version: string;
}

export function cleanProblem(report: ProblemReport): CleanProblem | undefined {
  if (!(PROBLEM_SOURCES as readonly string[]).includes(report.source)) return undefined;
  if (!PLACE.test(report.place)) return undefined;
  return {
    source: report.source,
    place: report.place,
    errorName:
      report.errorName !== undefined && NAME.test(report.errorName) ? report.errorName : "",
    errorCode:
      report.errorCode !== undefined && NAME.test(report.errorCode) ? report.errorCode : "",
    frames: (report.frames ?? []).filter((f) => FRAME.test(f)).slice(0, 8),
    version: report.version !== undefined && VERSION.test(report.version) ? report.version : "",
  };
}

/** The fingerprint: the same place, error and top frame are the same problem. */
export function problemFingerprint(report: CleanProblem): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        report.source,
        report.place,
        report.errorName,
        report.errorCode,
        report.frames[0] ?? "",
      ]),
    )
    .digest("hex");
}

/**
 * Records one occurrence (`times` of them, for a recorder that batched):
 * a new row, or the count and last time of the known one. A fixed problem
 * that happens again opens again. Returns `false` when it was not stored
 * (a report that doesn't fit, or the table full of kinds still current).
 */
export async function recordProblem(
  db: Queryable,
  report: ProblemReport,
  times = 1,
  /** The most kept (tests). */
  most = MAX_PROBLEMS,
): Promise<boolean> {
  const clean = cleanProblem(report);
  if (clean === undefined) return false;
  const count = Math.max(1, Math.min(Math.floor(times), 1_000_000));
  const fingerprint = problemFingerprint(clean);
  const updated = await db.rows<{ id: string }>(sql`
    UPDATE public.system_problems
    SET occurrences = occurrences + ${count}, last_seen = clock_timestamp(),
        oculus_version = coalesce(nullif(${clean.version}, ''), oculus_version),
        state = CASE WHEN state = 'fixed' THEN 'open' ELSE state END,
        version = version + 1
    WHERE fingerprint = ${fingerprint}
    RETURNING id::text AS id`);
  if (updated.length > 0) return true;
  const inserted = await db.rows<{ id: string }>(sql`
    INSERT INTO public.system_problems
      (fingerprint, source, place, error_name, error_code, frames, oculus_version, occurrences)
    SELECT ${fingerprint}, ${clean.source}, ${clean.place}, nullif(${clean.errorName}, ''),
           nullif(${clean.errorCode}, ''), ${clean.frames}::text[], nullif(${clean.version}, ''),
           ${count}
    WHERE (SELECT count(*) FROM public.system_problems) < ${most}
    ON CONFLICT (fingerprint) DO UPDATE
      SET occurrences = public.system_problems.occurrences + EXCLUDED.occurrences,
          last_seen = clock_timestamp(), version = public.system_problems.version + 1
    RETURNING id::text AS id`);
  if (inserted.length > 0) return true;
  // Full: an old one's row becomes this one's, under an ID of its own, so a
  // link to the old one finds nothing rather than another problem.
  const replaced = await db.rows<{ id: string }>(sql`
    UPDATE public.system_problems
    SET id = gen_random_uuid(), fingerprint = ${fingerprint}, source = ${clean.source},
        place = ${clean.place}, error_name = nullif(${clean.errorName}, ''),
        error_code = nullif(${clean.errorCode}, ''), frames = ${clean.frames}::text[],
        oculus_version = nullif(${clean.version}, ''), occurrences = ${count},
        first_seen = clock_timestamp(), last_seen = clock_timestamp(), state = 'open',
        note = NULL, changed_by = NULL, changed_at = NULL, version = 1
    WHERE id = (
      SELECT id FROM public.system_problems
      WHERE state = 'fixed'
         OR last_seen < clock_timestamp() - make_interval(days => ${FORGET_AFTER_DAYS})
      ORDER BY state = 'fixed' DESC, last_seen, id
      LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id::text AS id`);
  return replaced.length > 0;
}

/** A problem as listed. */
export interface Problem {
  readonly id: string;
  readonly source: ProblemSource;
  readonly place: string;
  readonly errorName: string | null;
  readonly errorCode: string | null;
  readonly frames: readonly string[];
  readonly oculusVersion: string | null;
  readonly occurrences: number;
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly state: ProblemState;
  readonly note: string | null;
  readonly changedBy: string | null;
  readonly changedAt: string | null;
  readonly version: number;
}

interface Row {
  id: string;
  source: ProblemSource;
  place: string;
  error_name: string | null;
  error_code: string | null;
  frames: string[];
  oculus_version: string | null;
  occurrences: string;
  first_seen: string;
  last_seen: string;
  state: ProblemState;
  note: string | null;
  changed_by: string | null;
  changed_at: string | null;
  version: number;
}

const COLUMNS = sql`
  id::text AS id, source, place, error_name, error_code, frames, oculus_version,
  occurrences::text AS occurrences,
  to_char(first_seen AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS first_seen,
  to_char(last_seen AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS last_seen,
  state, note, changed_by::text AS changed_by,
  to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS changed_at, version`;

function fromRow(r: Row): Problem {
  return Object.freeze({
    id: r.id,
    source: r.source,
    place: r.place,
    errorName: r.error_name,
    errorCode: r.error_code,
    frames: Object.freeze([...r.frames]),
    oculusVersion: r.oculus_version,
    occurrences: Number(r.occurrences),
    firstSeen: r.first_seen,
    lastSeen: r.last_seen,
    state: r.state,
    note: r.note,
    changedBy: r.changed_by,
    changedAt: r.changed_at,
    version: r.version,
  });
}

/** Problems, most recently seen first; one state, or every state but `ignored` by default. */
export async function listProblems(
  db: Queryable,
  options: { readonly state?: ProblemState | "all"; readonly limit?: number } = {},
): Promise<readonly Problem[]> {
  const limit = Math.max(1, Math.min(options.limit ?? 200, 500));
  const state = options.state ?? null;
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.system_problems
    WHERE CASE WHEN ${state}::text IS NULL THEN state <> 'ignored'
               WHEN ${state}::text = 'all' THEN true
               ELSE state = ${state}::text END
    ORDER BY last_seen DESC, id
    LIMIT ${limit}`);
  return rows.map(fromRow);
}

export async function readProblem(db: Queryable, id: string): Promise<Problem | undefined> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return undefined;
  const [row] = await db.rows<Row>(
    sql`SELECT ${COLUMNS} FROM public.system_problems WHERE id = ${id}::uuid`,
  );
  return row === undefined ? undefined : fromRow(row);
}

/**
 * Sets a problem's state and note at `expectedVersion`; `version_conflict`
 * when it changed since (it happened again, or someone else changed it).
 */
export async function changeProblem(
  db: Queryable,
  id: string,
  change: { readonly state: ProblemState; readonly note: string | null },
  expectedVersion: number,
  changedBy: UserId,
): Promise<
  { ok: true; value: Problem } | { ok: false; code: "unknown_problem" | "version_conflict" }
> {
  const found = await readProblem(db, id);
  if (found === undefined) return { ok: false, code: "unknown_problem" };
  const rows = await db.rows<Row>(sql`
    UPDATE public.system_problems
    SET state = ${change.state}, note = ${change.note}, changed_by = ${changedBy}::uuid,
        changed_at = clock_timestamp(), version = version + 1
    WHERE id = ${id}::uuid AND version = ${expectedVersion}
    RETURNING ${COLUMNS}`);
  const row = rows[0];
  return row === undefined
    ? { ok: false, code: "version_conflict" }
    : { ok: true, value: fromRow(row) };
}
