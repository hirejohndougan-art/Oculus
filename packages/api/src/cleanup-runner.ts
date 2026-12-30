/**
 * Runs `runCleanup` (sessions.ts) in the admin's process (S-063): ended
 * sessions, old sign-in and wrong-code counters and old reset links are
 * deleted, and S-045's alerts for wrong codes an hour old are written. Before
 * this only `npm run db:cleanup` ran it, which nothing scheduled, so on the
 * desktop those tables only grew and the S-045 alerts were never written
 * (Phase 2 data review, M3). `npm run db:cleanup` still works, for a server
 * that wants it on its own schedule; running both is harmless.
 *
 * First run `CLEANUP_FIRST_AFTER_MS` after the start (a start isn't slowed,
 * and a test server that lives a few seconds never runs it), then every
 * `CLEANUP_EVERY_MS`. A tick that finds the last run still going is skipped,
 * never queued, so a slow database never piles runs up. The timer doesn't
 * keep the process alive. Failures are logged by class and SQLSTATE only
 * (`redactedError`); the next tick tries again.
 */
import { runCleanup, type Queryable } from "@oculus/db";
import { redactedError, type ApiLogRecord } from "./staff-api.js";

/** The first run, after the start. */
export const CLEANUP_FIRST_AFTER_MS = 5 * 60_000;
/** Then this often. Lookups refuse ended sessions whether or not it has run. */
export const CLEANUP_EVERY_MS = 60 * 60_000;

export interface CleanupRunner {
  /** Runs once now, or waits for the run in progress. */
  runNow(): Promise<void>;
  /** Stops the timers and waits for a run in progress. */
  stop(): Promise<void>;
}

export interface CleanupRunnerOptions {
  readonly db: Queryable;
  readonly log: (record: ApiLogRecord) => void;
  /** Default `CLEANUP_EVERY_MS`. */
  readonly intervalMs?: number;
  /** Default `CLEANUP_FIRST_AFTER_MS`. */
  readonly firstAfterMs?: number;
  /** The cleanup itself (tests); default `runCleanup`. */
  readonly clean?: typeof runCleanup;
  /**
   * The reading room's forgetting pass (T-198d, D-364): visits and finished
   * checkouts past each organization's period become counts without names.
   * Default: the real one when `clean` is the default too (a test giving
   * its own cleanup gives this too, or none runs). Loaded on first use, so
   * one-request start-up loads no module more (D-273).
   */
  readonly forget?: (db: Queryable) => Promise<unknown>;
}

/** Core's `ITEM_MESSAGE_JUNK_DAYS`, kept here so start-up loads no module more. */
const JUNK_DAYS = 30;

async function forgetReadingRoomNames(db: Queryable): Promise<unknown> {
  const { forgetOldReadingRoomNames } = await import("@oculus/db/researchers");
  await forgetOldReadingRoomNames(db);
  // What has been in Junk for 30 days (S-3360).
  const { eraseOldItemMessageJunk } = await import("@oculus/db/on-demand");
  await eraseOldItemMessageJunk(db, JUNK_DAYS);
  // What sites counted of their visitors, past the time each keeps it (T-203).
  const { forgetOldInsights } = await import("@oculus/db/insights");
  return forgetOldInsights(db);
}

export function startCleanup(options: CleanupRunnerOptions): CleanupRunner {
  const { db, log } = options;
  const clean = options.clean ?? runCleanup;
  const forget =
    options.forget ?? (options.clean === undefined ? forgetReadingRoomNames : undefined);
  const intervalMs = options.intervalMs ?? CLEANUP_EVERY_MS;
  const firstAfterMs = options.firstAfterMs ?? CLEANUP_FIRST_AFTER_MS;
  // A zero or odd interval would run it back to back against the database.
  for (const [name, value] of [
    ["intervalMs", intervalMs],
    ["firstAfterMs", firstAfterMs],
  ] as const) {
    if (!Number.isInteger(value) || value < 10 || value > 2_147_483_647) {
      throw new RangeError(`${name} must be a whole number of milliseconds from 10 to 2147483647.`);
    }
  }
  let running: Promise<void> | undefined;
  let stopped = false;
  const record = (r: ApiLogRecord): void => {
    try {
      log(r);
    } catch {
      // Logging can't stop the runner.
    }
  };
  const once = async (): Promise<void> => {
    try {
      // A stop ends the run between batches (S-220); a table that reaches its
      // cap says a backlog remains, for the next run (an hour later).
      const done = await clean(db, {
        shouldStop: () => stopped,
        onCapped: ({ batches }) => {
          record({ event: "cleanup_backlog", code: String(batches) });
        },
      });
      const total =
        done.sessions +
        done.signInThrottles +
        done.secondStepThrottles +
        done.secondStepAlerts +
        done.passwordResets +
        done.visitorUnlocks +
        (done.finalDeletions ?? 0);
      if (total > 0) record({ event: "cleanup", code: String(total) });
    } catch (error) {
      record({ event: "service_error", operation: "cleanup", ...redactedError(error) });
    }
    if (forget === undefined) return;
    try {
      await forget(db);
    } catch (error) {
      record({ event: "service_error", operation: "reading_room_forget", ...redactedError(error) });
    }
  };
  /** Starts a run unless one is going; either way, the run going now. */
  const start = (): Promise<void> => {
    running ??= once().finally(() => {
      running = undefined;
    });
    return running;
  };
  let interval: ReturnType<typeof setInterval> | undefined;
  const first = setTimeout(() => {
    if (stopped) return;
    void start();
    interval = setInterval(() => {
      if (!stopped) void start();
    }, intervalMs);
    interval.unref();
  }, firstAfterMs);
  first.unref();
  return {
    runNow: () => (stopped ? Promise.resolve() : start()),
    async stop() {
      stopped = true;
      clearTimeout(first);
      if (interval !== undefined) clearInterval(interval);
      await running;
    },
  };
}
