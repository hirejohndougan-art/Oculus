/**
 * Sending a batch in calls as big as the server's limit (S-425, S-424): the
 * server says how many records a call may take (`limit` in a preview), a
 * call that runs out of time answers the records it didn't reach
 * (`not_reached`), and those are sent again in the next call. The first
 * record of a call always runs, so every round makes progress.
 */

/** The size of a call before a preview has told the screen the server's limit. */
export const DEFAULT_CALL_SIZE = 25;

/** The most a call may carry, whatever a reply says. */
export const MAX_CALL_SIZE = 200;

/** A call size from a preview's `limit`: a whole number from 1 to 200, else the default. */
export function callSizeOf(limit: unknown): number {
  return typeof limit === "number" && Number.isInteger(limit) && limit >= 1
    ? Math.min(limit, MAX_CALL_SIZE)
    : DEFAULT_CALL_SIZE;
}

/**
 * Sends `items` in calls of at most `size`, sending again each item whose
 * result says it wasn't reached. `onResults` gets each call's results that
 * are final (everything but `not_reached`) as soon as they are in, so a call
 * that fails later loses nothing already done. Returns the final results;
 * an item still not reached when a call reaches none of its items (never
 * expected) is returned as it was said, so the loop always ends.
 */
export async function sendInCalls<
  Item extends { readonly id: string },
  Result extends { readonly id: string; readonly outcome: string },
>(
  items: readonly Item[],
  size: number,
  send: (chunk: readonly Item[]) => Promise<readonly Result[]>,
  onResults?: (results: readonly Result[]) => void,
): Promise<Result[]> {
  const final: Result[] = [];
  let pending = [...items];
  while (pending.length > 0) {
    const chunk = pending.slice(0, size);
    const rest = pending.slice(chunk.length);
    const results = await send(chunk);
    const unreached = new Set(results.filter((r) => r.outcome === "not_reached").map((r) => r.id));
    const done = results.filter((r) => r.outcome !== "not_reached");
    final.push(...done);
    onResults?.(done);
    if (unreached.size > 0 && done.length === 0) {
      // Nothing moved: say so instead of asking again for ever.
      final.push(...results.filter((r) => r.outcome === "not_reached"));
      pending = rest;
      continue;
    }
    pending = [...chunk.filter((i) => unreached.has(i.id)), ...rest];
  }
  return final;
}
