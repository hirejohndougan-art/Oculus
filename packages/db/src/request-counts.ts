/**
 * Request counts kept in the database (T-111b, D-236; migration 0272): the
 * per-address limits that must hold across requests when each request is
 * its own process (one-request mode, SH-1). A fixed window per bucket and
 * key: `takeRequestCount` counts one request and says whether it is within
 * `limit` (the same rule as rate-limit.ts's: the first `limit` requests of a
 * window pass, later ones are refused and not counted further), and
 * `requestCountAtLimit` asks without counting. One statement each, so two
 * requests at once can't both take the last place. The clock is read when
 * the row is written (`clock_timestamp()`, not the transaction's start), so
 * a request that waited on another's row never sees that row's window as
 * ahead of it and restarts it. Keys are stored as SHA-256 hashes, never the
 * address.
 */
import { createHash } from "node:crypto";
import { deleteInBatches, type CleanupBatches } from "./batched-delete.js";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export const REQUEST_COUNT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    request_counts: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  });

const BUCKET = /^[a-z][A-Za-z]{1,39}$/;

function stored(bucket: string, key: string): string {
  if (!BUCKET.test(bucket)) throw new RangeError("bad bucket name");
  return createHash("sha256").update(`${bucket}\u0000${key}`).digest("hex");
}

function checkWindow(limit: number, windowSeconds: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1_000_000) {
    throw new RangeError("limit must be a whole number from 1 to 1,000,000");
  }
  if (!Number.isInteger(windowSeconds) || windowSeconds < 1 || windowSeconds > 7 * 86_400) {
    throw new RangeError("windowSeconds must be a whole number from 1 to 604,800");
  }
}

/** Counts one request; true when it is within `limit` for its window. */
export async function takeRequestCount(
  db: Queryable,
  bucket: string,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  checkWindow(limit, windowSeconds);
  const rows = await db.rows<{ count: number }>(sql`
    INSERT INTO public.request_counts AS c (bucket, key, window_start, count)
    VALUES (${bucket}, ${stored(bucket, key)}, clock_timestamp(), 1)
    ON CONFLICT (bucket, key) DO UPDATE SET
      window_start = CASE
        WHEN c.window_start <= clock_timestamp() - make_interval(secs => ${windowSeconds})
          OR c.window_start > clock_timestamp() THEN clock_timestamp()
        ELSE c.window_start END,
      count = CASE
        WHEN c.window_start <= clock_timestamp() - make_interval(secs => ${windowSeconds})
          OR c.window_start > clock_timestamp() THEN 1
        ELSE LEAST(c.count + 1, ${limit + 1}::integer) END
    RETURNING count`);
  return (rows[0]?.count ?? limit + 1) <= limit;
}

/** Whether `key` has used up `limit` in its current window, counting nothing. */
export async function requestCountAtLimit(
  db: Queryable,
  bucket: string,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  checkWindow(limit, windowSeconds);
  const rows = await db.rows<{ at: boolean }>(sql`
    SELECT c.count >= ${limit} AS at FROM public.request_counts c
    WHERE c.bucket = ${bucket} AND c.key = ${stored(bucket, key)}
      AND c.window_start > clock_timestamp() - make_interval(secs => ${windowSeconds})
      AND c.window_start <= clock_timestamp()`);
  return rows[0]?.at === true;
}

/** Deletes windows that started more than two days ago (the cleanup). */
export async function deleteOldRequestCounts(
  db: Queryable,
  batches: CleanupBatches = {},
): Promise<number> {
  const old = sql`c.window_start < now() - interval '2 days'`;
  // In batches (S-170); the condition again outside the subquery, so a
  // window restarted while this waited for it is kept (batched-delete.ts).
  return deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.request_counts c
      WHERE (c.bucket, c.key) IN (
          SELECT c.bucket, c.key FROM public.request_counts c WHERE ${old} LIMIT ${limit})
        AND ${old}`,
    batches,
  );
}
