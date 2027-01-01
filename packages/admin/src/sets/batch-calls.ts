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
 * are final (`not_reached` only when it is given up on) as soon as they are
 * in, so a call that fails later loses nothing already done. Returns the final results;
 * an item still not reached when a call reaches none of its items (never
 * expected) is returned as it was said, so the loop always ends. One that
 * says how many of its photos were done (`media`) was part done: it goes on.
 */
export async function sendInCalls<
  Item extends { readonly id: string },
  Result extends { readonly id: string; readonly outcome: string; readonly media?: number },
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
    const partly = results.some((r) => r.outcome === "not_reached" && (r.media ?? 0) > 0);
    if (unreached.size > 0 && done.length === 0 && !partly) {
      // Nothing moved: say so instead of asking again for ever.
      const never = results.filter((r) => r.outcome === "not_reached");
      final.push(...never);
      onResults?.(never);
      pending = rest;
      continue;
    }
    pending = [...chunk.filter((i) => unreached.has(i.id)), ...rest];
  }
  return final;
}

/** What takes one record of a batch edit back: the version before and after, or the proposal made. */
export type UndoStep =
  | { readonly id: string; readonly from: number; readonly to: number }
  | { readonly id: string; readonly changeId: string };

/** One change made across the set, a page of it or more, and what takes it back. */
export interface UndoBatch {
  /** The edit as it was sent: another page of the same one joins it. */
  readonly edit: string;
  readonly field: string;
  readonly steps: readonly UndoStep[];
}

/**
 * The changes that can be taken back, the last first to go, with `steps`
 * done (S-1435). Each change is a batch of its own: an undo names a record
 * once, so two changes of one record can't go in one, and the later has to
 * be taken back before the earlier.
 */
export function withSteps(
  batches: readonly UndoBatch[],
  edit: { readonly edit: string; readonly field: string },
  steps: readonly UndoStep[],
): readonly UndoBatch[] {
  if (steps.length === 0) return batches;
  const last = batches.at(-1);
  const ids = new Set(steps.map((s) => s.id));
  return last?.edit === edit.edit && !last.steps.some((s) => ids.has(s.id))
    ? [...batches.slice(0, -1), { ...last, steps: [...last.steps, ...steps] }]
    : [...batches, { ...edit, steps }];
}

/** Refusals no later undo gets past. */
const OVER: ReadonlySet<string> = new Set(["version_conflict", "no_changes"]);

/**
 * The batches after these results of undoing the last: what was taken back
 * goes from it, and an earlier change of a record put back now starts from
 * the version that wrote. One saved since by someone else, or as it
 * was already, can't be taken back any more: it goes too, so it doesn't stand
 * before earlier changes.
 */
export function afterUndo(
  batches: readonly UndoBatch[],
  results: readonly {
    readonly id: string;
    readonly outcome: string;
    readonly issues?: readonly { readonly code: string }[];
  }[],
): readonly UndoBatch[] {
  const last = batches.at(-1);
  if (last === undefined) return batches;
  const by = new Map(results.map((r) => [r.id, r]));
  const written = new Map<string, readonly [number, number]>();
  const steps = last.steps.filter((s) => {
    const r = by.get(s.id);
    if (r === undefined) return true;
    if (r.outcome === "restored" && "to" in s) written.set(s.id, [s.from, s.to + 1]);
    return (
      r.outcome === "not_reached" ||
      (r.outcome === "refused" && r.issues?.some((i) => OVER.has(i.code)) !== true)
    );
  });
  const earlier = batches.slice(0, -1).map((b) => ({
    ...b,
    steps: b.steps.map((s) => {
      const now = written.get(s.id);
      return now !== undefined && "to" in s && s.to === now[0] ? { ...s, to: now[1] } : s;
    }),
  }));
  return steps.length === 0 ? earlier : [...earlier, { ...last, steps }];
}
