/**
 * The cleanup's deletes in batches (S-170): a statement deletes at most
 * `CLEANUP_BATCH_ROWS` rows, and the next statement starts only after it has
 * ended. A long-running install's first cleanup may find a large backlog of
 * ended sessions, old counters and reset links; one statement for all of them
 * could pass the staff pool's 120 s statement limit (rolled back, and the
 * same again every hour, for ever) or hold their rows long enough that
 * sign-ins waiting on them meet the 10 s lock limit. Each batch is its own
 * statement on the caller's connection (the cleanup runs outside a
 * transaction), so its rows are let go when it ends.
 *
 * A table's cleanup stops at `CLEANUP_MAX_BATCHES` statements in one run;
 * what is left waits for the next run (an hour later), and `onCapped` says
 * so (S-220). `shouldStop` is asked before every statement, so closing the
 * server ends a run between batches instead of after the whole backlog. The statement each
 * batch runs is built by the caller and must repeat its condition outside
 * the `LIMIT` subquery: in READ COMMITTED, a row changed by someone else
 * while the delete waited for it is checked again against that outer
 * condition, so a counter a sign-in has just raised is never deleted.
 */
import type { Queryable } from "./client.js";
import type { Sql } from "./sql.js";

/** Rows one cleanup statement deletes at most (S-170). */
export const CLEANUP_BATCH_ROWS = 5_000;

/** Statements one table's cleanup runs at most in one run (S-170): 5 million rows by default. */
export const CLEANUP_MAX_BATCHES = 1_000;

/** How a cleanup deletes in batches; each left out keeps its default (tests use smaller ones). */
export interface CleanupBatches {
  /** Default `CLEANUP_BATCH_ROWS`; a whole number from 1 to 100,000. */
  readonly batchRows?: number;
  /** Default `CLEANUP_MAX_BATCHES`; a whole number from 1 to 100,000. */
  readonly maxBatches?: number;
  /** Asked before each statement; true ends the run there (S-220). Default: never. */
  readonly shouldStop?: () => boolean;
  /**
   * Called when a table's run ended at `maxBatches` with its last batch full,
   * so a backlog probably remains (S-220); `rows` is what the run deleted.
   */
  readonly onCapped?: (capped: { readonly rows: number; readonly batches: number }) => void;
}

/** `CleanupBatches` with the two numbers checked and filled in. */
export interface CheckedCleanupBatches extends CleanupBatches {
  readonly batchRows: number;
  readonly maxBatches: number;
}

function whole(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 100_000) {
    throw new RangeError(`${name} must be a whole number from 1 to 100000.`);
  }
  return value;
}

/** The checked batch settings. */
export function cleanupBatches(options: CleanupBatches = {}): CheckedCleanupBatches {
  return {
    ...options,
    batchRows: whole("batchRows", options.batchRows ?? CLEANUP_BATCH_ROWS),
    maxBatches: whole("maxBatches", options.maxBatches ?? CLEANUP_MAX_BATCHES),
  };
}

/**
 * Runs `statement(limit)` until it deletes fewer than `limit` rows (nothing
 * more is due, or the rest is held by someone else and waits for the next
 * run) or `maxBatches` statements have run. Returns how many rows went.
 */
export async function deleteInBatches(
  db: Queryable,
  statement: (limit: number) => Sql,
  options: CleanupBatches = {},
): Promise<number> {
  const { batchRows, maxBatches, shouldStop, onCapped } = cleanupBatches(options);
  let total = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    if (shouldStop?.() === true) break;
    const deleted = await db.execute(statement(batchRows));
    total += deleted;
    if (deleted < batchRows) break;
    if (batch === maxBatches - 1) {
      try {
        onCapped?.({ rows: total, batches: maxBatches });
      } catch {
        // Reporting can't stop the cleanup.
      }
    }
  }
  return total;
}
