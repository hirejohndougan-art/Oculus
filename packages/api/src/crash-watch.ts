/**
 * Crashes Oculus couldn't record itself (S-952, D-940), found by the next
 * cron run and put in the Problems list. A process the host ends for memory
 * says nothing to the database: only a log file shows it.
 *
 * - **The background jobs:** a run leaves `~/.oculus-cron-run` (its process
 *   ID, when it began and how long the log was) and takes it away when it
 *   ends, well or not. One still there whose process is gone died partway.
 * - **Pages:** index.php writes "Oculus gave no answer" with the time; those
 *   since the last run began are counted.
 *
 * Only code names and counts are kept, never a line of a log. Best effort:
 * nothing here ever stops the run. Loaded only by the cron run.
 */
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { recordProblem, type Queryable } from "@oculus/db";
import { readFileEnd, SERVER_LOGS, serverLogFile, trimLog } from "./server-logs.js";

type Env = Readonly<Record<string, string | undefined>>;

export const CRON_RUN_FILE = ".oculus-cron-run";
/** A run older than this is over, whatever has its process ID now. */
const RUN_IS_OVER_MS = 2 * 60 * 60 * 1000;
/** The furthest back pages' failures are counted. */
const PAGES_BACK_MS = 24 * 60 * 60 * 1000;
const TAIL_BYTES = 256 * 1024;
const OUT_OF_MEMORY = /out of memory|cannot allocate memory|Allocation failed/iu;
const NO_ANSWER =
  /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)) index\.php: Oculus gave no answer \(exit status (-?\d{1,3})\b/u;

interface Run {
  readonly pid: number;
  readonly startedAt: number;
  readonly logBytes: number;
}

function readRun(path: string): Run | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof value !== "object" || value === null) return undefined;
    const { pid, startedAt, logBytes } = value as Record<string, unknown>;
    if (!Number.isSafeInteger(pid) || !Number.isSafeInteger(startedAt)) return undefined;
    return {
      pid: pid as number,
      startedAt: startedAt as number,
      logBytes: Number.isSafeInteger(logBytes) ? (logBytes as number) : 0,
    };
  } catch {
    return undefined;
  }
}

function alive(pid: number): boolean {
  if (pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // No such process, or someone else's now has the ID: ours is gone.
    return false;
  }
}

/** Failures of pages since `since`, counted by exit status. */
export function pageFailures(text: string, since: number): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const line of text.split("\n")) {
    const found = NO_ANSWER.exec(line);
    if (found === null || Date.parse(found[1] ?? "") < since) continue;
    const status = `exit_${found[2] ?? ""}`;
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return counts;
}

/**
 * Records what died since the last run and marks this one as begun; the
 * answer takes the mark away again. `lastRunAt`: when the last run began.
 */
export async function watchForCrashes(
  db: Queryable,
  env: Env,
  options: {
    readonly lastRunAt?: number | undefined;
    readonly now?: number;
    readonly pid?: number;
  } = {},
): Promise<() => void> {
  const nothing = (): void => undefined;
  const home = env.HOME?.trim() ?? "";
  if (!isAbsolute(home)) return nothing;
  const now = options.now ?? Date.now();
  const pid = options.pid ?? process.pid;
  const mark = join(home, CRON_RUN_FILE);
  try {
    // Pages first: each run looks only at what came since the one before, so
    // a run that leaves early below would lose these for good (S-1541).
    if (options.lastRunAt !== undefined) {
      const pagesLog = serverLogFile(env, "pages");
      const said = pagesLog === undefined ? undefined : await readFileEnd(pagesLog, TAIL_BYTES);
      const since = Math.max(options.lastRunAt, now - PAGES_BACK_MS);
      for (const [errorCode, times] of pageFailures(said?.text ?? "", since)) {
        await recordProblem(
          db,
          { source: "request", place: "index.php: no answer", errorName: "NoAnswer", errorCode },
          times,
        );
      }
    }
    const jobsLog = serverLogFile(env, "jobs");
    const before = readRun(mark);
    if (before !== undefined && before.pid !== pid) {
      // Another run still at work (a long backup): it keeps its mark.
      if (now - before.startedAt < RUN_IS_OVER_MS && alive(before.pid)) return nothing;
      const said =
        jobsLog === undefined ? undefined : await readFileEnd(jobsLog, TAIL_BYTES, before.logBytes);
      await recordProblem(db, {
        source: "job",
        place: "background jobs stopped partway",
        errorName: "JobsDied",
        errorCode: OUT_OF_MEMORY.test(said?.text ?? "") ? "out_of_memory" : "unknown",
      });
    }
    // Read by now, and this run's own part is measured after it (S-3840).
    for (const log of SERVER_LOGS) {
      const path = serverLogFile(env, log);
      if (path !== undefined) await trimLog(path);
    }
    let logBytes = 0;
    try {
      if (jobsLog !== undefined) logBytes = lstatSync(jobsLog).size;
    } catch {
      // No log yet.
    }
    // Written beside it and moved into place, so a link there is replaced, never followed.
    const next = `${mark}.${String(pid)}`;
    rmSync(next, { force: true });
    writeFileSync(next, JSON.stringify({ pid, startedAt: now, logBytes }), {
      mode: 0o600,
      flag: "wx",
    });
    renameSync(next, mark);
    return () => {
      try {
        if (readRun(mark)?.pid === pid) rmSync(mark, { force: true });
      } catch {
        // The next run finds this process gone, which is only a false alarm.
      }
    };
  } catch {
    return nothing;
  }
}
