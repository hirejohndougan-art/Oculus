/**
 * The preservation jobs' schedule (S-597, D-784; migration 0793): within how
 * many days every stored file is read again, and how long each run may spend
 * on files still to do and on copies elsewhere. One for the install: every
 * organization shares its background job. No row is the defaults. Loaded on
 * demand, never at start-up.
 */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export const PACES = ["slow", "normal", "fast"] as const;
export type Pace = (typeof PACES)[number];
export const isPace = (value: unknown): value is Pace => PACES.some((p) => p === value);

/** The fixity cycle's default (John's answer 4, D-544), least and most, in days. */
export const DEFAULT_FIXITY_DAYS = 90;
export const MIN_FIXITY_DAYS = 30;
export const MAX_FIXITY_DAYS = 365;

/** The cycle in days, for a query that needs it. */
export const FIXITY_DAYS = sql`coalesce(
  (SELECT ps.fixity_days FROM public.preservation_schedule ps), ${DEFAULT_FIXITY_DAYS}::integer)`;

export interface PreservationSchedule {
  readonly fixityDays: number;
  /** Formats, technical details and preservation copies of files still to do. */
  readonly backfillPace: Pace;
  /** Off-site copies and the second location's. */
  readonly copyPace: Pace;
  /** 0 when never saved. */
  readonly version: number;
}

const DEFAULTS: PreservationSchedule = Object.freeze({
  fixityDays: DEFAULT_FIXITY_DAYS,
  backfillPace: "normal",
  copyPace: "normal",
  version: 0,
});

export async function readPreservationSchedule(q: Queryable): Promise<PreservationSchedule> {
  const [row] = await q.rows<{
    fixity_days: number;
    backfill_pace: Pace;
    copy_pace: Pace;
    version: number;
  }>(sql`
    SELECT fixity_days, backfill_pace, copy_pace, version FROM public.preservation_schedule`);
  if (row === undefined) return DEFAULTS;
  return Object.freeze({
    fixityDays: row.fixity_days,
    backfillPace: row.backfill_pace,
    copyPace: row.copy_pace,
    version: row.version,
  });
}

/** Saves it when `version` is the one saved now (0: never saved); "conflict" otherwise. */
export async function writePreservationSchedule(
  q: Queryable,
  schedule: Omit<PreservationSchedule, "version">,
  version: number,
  actor: string,
): Promise<PreservationSchedule | "conflict"> {
  const { fixityDays, backfillPace, copyPace } = schedule;
  const changed =
    version === 0
      ? await q.execute(sql`
          INSERT INTO public.preservation_schedule
            (id, fixity_days, backfill_pace, copy_pace, version, changed_by)
          VALUES (1, ${fixityDays}, ${backfillPace}, ${copyPace}, 1, ${actor})
          ON CONFLICT (id) DO NOTHING`)
      : await q.execute(sql`
          UPDATE public.preservation_schedule
          SET fixity_days = ${fixityDays}, backfill_pace = ${backfillPace},
              copy_pace = ${copyPace}, version = version + 1, changed_by = ${actor},
              changed_at = clock_timestamp()
          WHERE id = 1 AND version = ${version}`);
  return changed === 1 ? readPreservationSchedule(q) : "conflict";
}

/** The least a slowed pass is given: some start nothing in their last three seconds. */
const LEAST_MS = 4_000;

/** How long a pass may spend at a pace, from what it usually spends. */
export function paced(usualMs: number, pace: Pace): number {
  if (pace === "fast") return usualMs * 2;
  return pace === "slow" ? Math.min(usualMs, Math.max(LEAST_MS, usualMs * 0.4)) : usualMs;
}
