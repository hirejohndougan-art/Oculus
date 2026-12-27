/**
 * When the host's cron last ran Oculus's background jobs (T-111e, D-242;
 * migration 0275). `cgi-cron.js` records each run's start and end; the host
 * check reads them and warns when cron hasn't run for longer than it should
 * (the health screen and the Problems list). One row, install-wide; times
 * are the database's own clock.
 */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export const CRON_RUN_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> = Object.freeze(
  {
    cron_runs: Object.freeze(["INSERT", "UPDATE"]),
  },
);

/** `unsent_mail` (S-1412): here, so that start-up needn't load unsent-mail.ts. */
export const UNSENT_MAIL_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    unsent_mail: Object.freeze(["INSERT", "DELETE"]),
  });

export type CronOutcome = "ok" | "failed";

/** What is known about cron's runs. */
export interface CronRuns {
  /** Seconds since the last run started (by the database's clock). */
  readonly sinceStartSeconds: number;
  /** Seconds since the last run that reached its end finished; none yet: undefined. */
  readonly sinceFinishSeconds?: number;
  /** How the last run that reached its end ended. */
  readonly outcome?: CronOutcome;
  /** Runs started since the first. */
  readonly runs: number;
}

/** A cron run has started. */
export async function recordCronStart(db: Queryable): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.cron_runs (id, started_at) VALUES (1, clock_timestamp())
    ON CONFLICT (id) DO UPDATE
      SET started_at = clock_timestamp(),
        runs = LEAST(public.cron_runs.runs + 1, 9000000000000000000)`);
}

/** A cron run reached its end, well or not. */
export async function recordCronEnd(db: Queryable, outcome: CronOutcome): Promise<void> {
  await db.execute(sql`
    UPDATE public.cron_runs SET finished_at = clock_timestamp(), outcome = ${outcome}
    WHERE id = 1`);
}

/** Cron's runs, or undefined when it has never run. */
export async function readCronRuns(db: Queryable): Promise<CronRuns | undefined> {
  const rows = await db.rows<{
    since_start: string;
    since_finish: string | null;
    outcome: CronOutcome | null;
    runs: string;
  }>(sql`
    SELECT
      GREATEST(0, floor(extract(epoch FROM clock_timestamp() - started_at)))::text AS since_start,
      -- GREATEST skips a NULL, so a run that never finished is asked first.
      CASE WHEN finished_at IS NOT NULL
        THEN GREATEST(0, floor(extract(epoch FROM clock_timestamp() - finished_at)))::text
      END AS since_finish,
      outcome, runs::text AS runs
    FROM public.cron_runs WHERE id = 1`);
  const r = rows[0];
  if (r === undefined) return undefined;
  return {
    sinceStartSeconds: Number(r.since_start),
    ...(r.since_finish === null ? {} : { sinceFinishSeconds: Number(r.since_finish) }),
    ...(r.outcome === null ? {} : { outcome: r.outcome }),
    runs: Number(r.runs),
  };
}
