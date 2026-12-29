/**
 * The background job's fixity pass (T-144b2, D-544): reads each stored
 * content again and compares its SHA-256 with the one made at upload, the
 * contents due first (a check in progress, then the oldest), for at most
 * `FIXITY_PASS_MS` per pass (John's answer 4: 20 seconds a cron run, every
 * content within 90 days). Never in a web request: the cron run in
 * one-request mode, a timer on a server that stays up (a shorter budget
 * there: the hash runs on the event loop visitors share). Loaded only then
 * (S-188's start-up budget).
 *
 * **What is due** comes from a kept queue (S-537, D-780): each content's next
 * check is saved when one ends, and the pass first takes in files attached
 * and removed since, so a batch is an index scan at any size.
 *
 * **Keeping to its time.** Every query runs with a statement time limit of
 * what is left; a due query cut off that way goes on the Problems list
 * ("queue too slow"). Every call on the store (a look-up, each chunk read)
 * is raced against the reading time or `STALL_MS`, whichever is longer: a
 * copy that doesn't answer is saved as `unreadable` (checked again in a
 * week, so it never holds the queue) and ends the pass, its stream
 * destroyed and the stalled call left behind. The last `COUNT_RESERVE_MS`
 * are kept for the overdue count and that wait (a fifth of a short budget).
 *
 * **Large copies.** The hash (fixity-sha256.ts) is saved where the pass
 * stops and taken up by the next, with the copy's time and size: a copy
 * whose time or size changed since (or while it was read) starts again, and
 * nothing is concluded from it until it is read unchanged.
 *
 * **A failure** is saved as the content's last check and as a failure row,
 * and goes on the Problems list (one entry per kind and organization,
 * counted; Settings › Fixity checks names the files):
 * - `missing`: no copy where it should be;
 * - `mismatch`: a copy whose size differs (`found_bytes`), or whose bytes,
 *   read whole, hash to something else (`found_sha256`);
 * - `unreadable`: anything else that keeps it from being read (another
 *   owner, a second link, a read error), after one more try a moment later.
 * The copy is never touched: repair is a person's job, from a copy known to
 * be good. A content a purge took since it was handed out is not a failure.
 * Contents overdue (not failing, but not known right within the cycle) go
 * on the Problems list too, when a pass couldn't reach them all.
 *
 * **The second location** (T-144b7, D-549): with one set (`second`), its
 * copies are due on the same cycle and checked the same way, in one queue
 * with the files folder's, the oldest first. When either copy fails, the
 * other is checked at once, so the Problems list can say which copy is
 * good: "a good copy is in the second location", "the files folder's copy
 * is good", "no good copy found", or "the other copy is still being
 * checked". Nothing is repaired automatically: a second copy found missing
 * is made again by the copy pass, from a files folder copy not known to be
 * wrong and verified as it is written.
 */
import { lstat } from "node:fs/promises";
import type { Readable } from "node:stream";
import type { Database } from "@oculus/db";
import type { FileStore } from "@oculus/service";
import { ResumableSha256 } from "./fixity-sha256.js";

/** How long one pass may spend (John's answer 4). */
export const FIXITY_PASS_MS = 20_000;
/** On a server that stays up: the hash shares the event loop with visitors. */
export const FIXITY_PASS_ALWAYS_ON_MS = 5_000;
/** How many contents are asked for at a time. */
export const FIXITY_BATCH = 200;
/** Kept from the budget for the overdue count, and for a stalled call's wait. */
const COUNT_RESERVE_MS = 3_000;
/** The part of a short budget (a server that stays up) kept for it instead (S-1880). */
const SHORT_RESERVE = 0.2;
/** A call on the store that doesn't answer for this long has stalled. */
const STALL_MS = 3_000;
/** How long before an unreadable copy is tried once more. */
const RETRY_AFTER_MS = 500;

/** What the pass puts on the Problems list (the recorder's report). */
export interface FixityProblem {
  readonly source: "check";
  readonly place: string;
  readonly errorName: string;
  readonly errorCode: string;
}

/** What the pass reads a copy through (the file store, or the second location's). */
export type FixityStore = Pick<FileStore, "copyStamp" | "openContent"> & {
  /** A folder's: where the copy is (for saying why it couldn't be opened). */
  readonly pathFor?: FileStore["pathFor"];
  /** A bucket's (S-542b2): why the copy couldn't be opened, asked of the bucket. */
  readonly whyNot?: (
    organizationId: never,
    sha256: string,
  ) => Promise<{ readonly outcome: Failure; readonly found?: { sha256: null; bytes: number } }>;
  /**
   * A bucket's (S-542b2, D-544's note): the SHA-256 the service keeps for
   * the whole copy, when it offers one, so it is checked without reading it.
   */
  readonly keptSha256?: (
    organizationId: never,
    sha256: string,
  ) => Promise<{ readonly sha256: string; readonly bytes: number } | undefined>;
};

type Location = "primary" | "second";

export interface FixityPassOptions {
  readonly db: Database;
  readonly store: FixityStore;
  /** The second location (T-144b7), when one is set and usable: its copies are checked too. */
  readonly second?: FixityStore;
  /** Stops between chunks when aborted (the job closing), saving how far it got. */
  readonly signal?: AbortSignal;
  /** How long the pass may spend (default and most `FIXITY_PASS_MS`). */
  readonly budgetMs?: number;
  /** The Problems list. */
  readonly report?: (problem: FixityProblem, times: number) => void;
  /** Tests only: the clock, in milliseconds. */
  readonly now?: () => number;
  /** Tests only: which contents are due is judged as of this time. */
  readonly asOf?: Date;
}

export interface FixityPassResult {
  /** Contents checked to their end and found right. */
  readonly ok: number;
  /** Contents checked and found wrong, gone or unreadable. */
  readonly failed: number;
  /** Contents left part-way, to go on next pass. */
  readonly paused: number;
  /** Bytes read. */
  readonly bytesRead: number;
}

interface Content {
  readonly organizationId: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly location: Location;
  readonly progress: {
    readonly doneBytes: number;
    readonly hashState: string;
    readonly copyStamp: string;
  } | null;
}

type Failure = "mismatch" | "missing" | "unreadable";
type Outcome = "ok" | Failure | "paused" | "again" | "gone" | "stalled";

/** The pass's clock and limits, shared by its steps. */
interface Clock {
  readonly now: () => number;
  /** When reading stops. */
  readonly readUntil: number;
  /** When the pass ends (the overdue count included). */
  readonly deadline: number;
  readonly signal: AbortSignal | undefined;
}

/** Thrown when a call on the store outlives the reading time. */
class Stalled extends Error {}

/** Checks the contents due, until the budget is spent (T-144b2). */
export async function checkFixity(options: FixityPassOptions): Promise<FixityPassResult> {
  const { db } = options;
  const now = options.now ?? Date.now;
  const budget = Math.max(0, Math.min(FIXITY_PASS_MS, options.budgetMs ?? FIXITY_PASS_MS));
  const deadline = now() + budget;
  const clock: Clock = {
    now,
    deadline,
    // A pass that reads to its last moment could never say that files are overdue.
    readUntil:
      deadline - (budget > 2 * COUNT_RESERVE_MS ? COUNT_RESERVE_MS : budget * SHORT_RESERVE),
    signal: options.signal,
  };
  const asOf = options.asOf === undefined ? {} : { asOf: options.asOf };
  const { contentsDueForFixity, dropOrphanFixityProgress, overdueFixityCount } =
    await import("@oculus/db/on-demand");
  const totals = { ok: 0, failed: 0, paused: 0, bytesRead: 0 };
  const failures = new Map<string, number>();
  let outOfTime: boolean;
  let slowQueue = false;
  let swept = false;
  // A content handed out again in the same pass (one that changed while it
  // was read) waits for the next pass.
  const seen = new Set<string>();
  try {
    outer: for (;;) {
      if (overTime(clock)) {
        outOfTime = true;
        break;
      }
      const limit = Math.min(500, FIXITY_BATCH + seen.size);
      const batch = await contentsDueForFixity(db, limit, {
        ...asOf,
        timeoutMs: left(clock),
        second: options.second !== undefined,
        // Files attached and removed since are taken in with the first batch (S-537).
        ...(swept ? { sweepMs: 0 } : {}),
      });
      swept = true;
      const fresh = batch.filter((c) => !seen.has(key(c)));
      if (fresh.length === 0) {
        outOfTime = batch.length >= limit;
        break;
      }
      for (const content of fresh) {
        if (overTime(clock)) {
          outOfTime = true;
          break outer;
        }
        seen.add(key(content));
        let outcome = await checkOne(options, clock, content, totals);
        if (outcome === "unreadable") {
          // Once more, a moment later: a busy host's passing error isn't a failure.
          await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
          if (overTime(clock)) {
            outOfTime = true;
            break outer;
          }
          outcome = await checkOne(options, clock, content, totals, true);
        }
        if (outcome === "paused") {
          totals.paused++;
          outOfTime = true;
          break outer;
        }
        if (outcome === "stalled") {
          // Saved as unreadable; a stalled call holds one of Node's file
          // threads, so the pass goes no further (nor reads the other copy).
          totals.failed++;
          // The other copy isn't read after a stall: only whether there is one is said.
          let good: GoodCopy = "";
          if (options.second !== undefined) {
            const { secondCopyRecorded } = await import("@oculus/db/on-demand");
            good =
              content.location === "second" ||
              (await secondCopyRecorded(db, content.organizationId, content.sha256))
                ? "stalled"
                : "none";
          }
          const k = failureKey("unreadable", content, good);
          failures.set(k, (failures.get(k) ?? 0) + 1);
          outOfTime = true;
          break outer;
        }
        if (outcome === "ok") totals.ok++;
        else if (outcome === "mismatch" || outcome === "missing" || outcome === "unreadable") {
          totals.failed++;
          // With a second location, the other copy is read at once, so the
          // Problems list can say which one is good.
          const good =
            options.second === undefined
              ? ""
              : await otherCopy(options, clock, content, totals, seen);
          const k = failureKey(outcome, content, good);
          failures.set(k, (failures.get(k) ?? 0) + 1);
          if (good === "stalled") {
            outOfTime = true;
            break outer;
          }
        }
      }
    }
  } catch (error) {
    // The due query cut off at the reading time's end: nothing could be
    // checked this pass, so it is said.
    if (!isTimeout(error)) throw error;
    outOfTime = true;
    slowQueue = true;
  }
  if (slowQueue) {
    options.report?.(
      {
        source: "check",
        place: "fixity: queue too slow",
        errorName: "warning",
        errorCode: "fixity_queue_slow",
      },
      1,
    );
  }
  for (const [k, times] of failures) {
    const [outcome = "unreadable", org = "", location = "primary", good = ""] = k.split("|");
    const words = PROBLEM_WORDS[outcome as Failure];
    const where = location === "second" ? "second location: " : "";
    const which = good in GOOD_COPY_WORDS ? GOOD_COPY_WORDS[good as GoodCopy] : "";
    options.report?.(
      {
        source: "check",
        place: `fixity: ${where}${words}: ${org}${which}`,
        errorName: "failed",
        errorCode: `fixity_${location === "second" ? "second_" : ""}${outcome}`,
      },
      times,
    );
  }
  if (!stopped(options.signal)) {
    try {
      // Checks in progress of contents purged since (a small table).
      if (!outOfTime) await dropOrphanFixityProgress(db);
      // Only a pass that ran out of time can leave contents overdue: one
      // that emptied the queue checked every content due.
      const remaining = clock.deadline - now();
      if (outOfTime && options.report !== undefined && remaining > 0) {
        const overdue = await overdueFixityCount(db, {
          ...asOf,
          timeoutMs: remaining,
          second: options.second !== undefined,
        });
        if (overdue > 0) {
          options.report(
            {
              source: "check",
              place: "fixity: overdue",
              errorName: "warning",
              errorCode: "fixity_overdue",
            },
            1,
          );
        }
      }
    } catch (error) {
      if (!isTimeout(error)) throw error;
    }
  }
  return totals;
}

const PROBLEM_WORDS: Readonly<Record<Failure, string>> = {
  mismatch: "copy changed",
  missing: "copy missing",
  unreadable: "copy unreadable",
};

/** Which copy was found good when the other failed (T-144b7); "" with no second location. */
type GoodCopy = "" | "primary" | "second" | "none" | "unknown" | "stalled";

const GOOD_COPY_WORDS: Readonly<Record<GoodCopy, string>> = {
  "": "",
  primary: "; the files folder's copy was found unchanged",
  second: "; the second location's copy was found unchanged",
  none: "; no good copy found",
  unknown: "; the other copy is still being checked",
  stalled: "; the other copy wasn't checked this run",
};

function failureKey(outcome: Failure, content: Content, good: GoodCopy): string {
  return `${outcome}|${content.organizationId}|${content.location}|${good}`;
}

function key(c: { organizationId: string; sha256: string; location: Location }): string {
  return `${c.organizationId}/${c.sha256}/${c.location}`;
}

/**
 * After one copy failed: checks the other copy now and says which is good.
 * The second location's copy is read only when it is recorded as made (a
 * content never copied there has none to read: "none").
 */
async function otherCopy(
  options: FixityPassOptions,
  clock: Clock,
  failed: Content,
  totals: { bytesRead: number },
  seen: Set<string>,
): Promise<GoodCopy> {
  const location: Location = failed.location === "primary" ? "second" : "primary";
  const other: Content = { ...failed, location, progress: null };
  if (location === "second") {
    const { secondCopyRecorded } = await import("@oculus/db/on-demand");
    if (!(await secondCopyRecorded(options.db, failed.organizationId as never, failed.sha256))) {
      return "none";
    }
  }
  if (overTime(clock)) return "stalled";
  seen.add(key(other));
  let outcome = await checkOne(options, clock, other, totals);
  if (outcome === "unreadable") {
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    if (overTime(clock)) return "stalled";
    outcome = await checkOne(options, clock, other, totals, true);
  }
  if (outcome === "ok") return location;
  if (outcome === "mismatch" || outcome === "missing" || outcome === "unreadable") return "none";
  if (outcome === "stalled") return "stalled";
  return "unknown";
}

function stopped(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function overTime(clock: Clock): boolean {
  return stopped(clock.signal) || clock.now() >= clock.readUntil;
}

/** Milliseconds left for reading, at least one. */
function left(clock: Clock): number {
  return Math.max(1, clock.readUntil - clock.now());
}

/** PostgreSQL's "canceling statement due to statement timeout". */
function isTimeout(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "57014";
}

/** `work`, or `Stalled` once it has waited past the reading time and `STALL_MS` (the call is left behind). */
async function within<T>(clock: Clock, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => {
        reject(new Stalled("The store didn't answer in time."));
      },
      Math.max(STALL_MS, left(clock)),
    );
  });
  work.catch(() => undefined);
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One content: "ok", a failure saved ("unreadable" is saved only on the
 * `last` try), "paused" (progress saved), "again" (the copy changed while it
 * was checked: from its start next time), "gone" (a purge took it: nothing
 * saved) or "stalled" (the store didn't answer in time: saved as unreadable).
 */
async function checkOne(
  options: FixityPassOptions,
  clock: Clock,
  content: Content,
  totals: { bytesRead: number },
  last = false,
): Promise<Outcome> {
  const { db } = options;
  const { location } = content;
  const store = location === "second" ? options.second : options.store;
  if (store === undefined) return "gone";
  const {
    contentStillStored,
    dropFixityDue,
    dropFixityProgress,
    saveFixityCheck,
    saveFixityProgress,
  } = await import("@oculus/db/on-demand");
  const org = content.organizationId as never;
  const fail = async (
    outcome: Failure,
    found?: { sha256: string | null; bytes: number },
    now = last,
  ): Promise<Outcome> => {
    if (outcome === "unreadable" && !now) return outcome;
    // A purge may have taken the content since it was handed out.
    if (!(await contentStillStored(db, org, content.sha256))) {
      await dropFixityProgress(db, org, content.sha256, location);
      await dropFixityDue(db, org, content.sha256);
      return "gone";
    }
    await saveFixityCheck(db, org, content.sha256, outcome, found, location);
    return outcome;
  };

  try {
    // A bucket that keeps the whole copy's SHA-256 is asked for it, never
    // read (S-542b2): the service checked those bytes when they arrived.
    if (store.keptSha256 !== undefined) {
      const kept = await within(
        clock,
        store.keptSha256(org, content.sha256).catch(() => undefined),
      );
      if (kept !== undefined) {
        if (kept.sha256 === content.sha256 && kept.bytes === content.bytes) {
          await saveFixityCheck(db, org, content.sha256, "ok", undefined, location);
          return "ok";
        }
        return await fail("mismatch", { sha256: kept.sha256, bytes: kept.bytes });
      }
    }
    const stamp = await within(
      clock,
      store.copyStamp(org, content.sha256).catch(() => undefined),
    );
    const opener = await within(
      clock,
      store.openContent(org, content.sha256, content.bytes).catch(() => undefined),
    );
    if (opener === undefined || stamp === undefined) {
      const why = await within(clock, whyNotOpened(store, org, content));
      return await fail(why.outcome, why.found);
    }
    const copyStamp = `${String(stamp.mtimeNs)}:${String(stamp.size)}`;
    // A check in progress is taken up only on the same copy (time and size).
    let hash = new ResumableSha256();
    const saved = content.progress;
    if (saved !== null && saved.copyStamp === copyStamp && saved.doneBytes <= content.bytes) {
      try {
        hash = new ResumableSha256({ doneBytes: saved.doneBytes, state: saved.hashState });
      } catch {
        // Not a state it could have saved: from the start.
      }
    }
    if (hash.length < content.bytes) {
      const read = await readInto(
        clock,
        opener({ start: hash.length, end: content.bytes - 1 }),
        hash,
        content.bytes,
        totals,
      );
      if (read === "failed") return await fail("unreadable");
      if (read === "stalled") throw new Stalled("A read stalled.");
      if (read === "paused") {
        const point = hash.snapshot();
        if (point.doneBytes > 0) {
          await saveFixityProgress(
            db,
            org,
            content.sha256,
            { doneBytes: point.doneBytes, hashState: point.state, copyStamp },
            location,
          );
        }
        return "paused";
      }
    }
    // The copy changed while it was read, or since a resumed check began:
    // nothing is believed, and it is read again from its start.
    const after = await within(
      clock,
      store.copyStamp(org, content.sha256).catch(() => undefined),
    );
    const unchanged =
      after !== undefined && `${String(after.mtimeNs)}:${String(after.size)}` === copyStamp;
    if (!unchanged || hash.length !== content.bytes) {
      await dropFixityProgress(db, org, content.sha256, location);
      if (after === undefined) {
        const why = await within(clock, whyNotOpened(store, org, content));
        return await fail(why.outcome, why.found);
      }
      return "again";
    }
    const found = hash.hex();
    if (found === content.sha256) {
      await saveFixityCheck(db, org, content.sha256, "ok", undefined, location);
      return "ok";
    }
    return await fail("mismatch", { sha256: found, bytes: content.bytes });
  } catch (error) {
    if (!(error instanceof Stalled)) throw error;
    // Saved at once: retried, it would stall again and hold another thread.
    const saved = await fail("unreadable", undefined, true);
    return saved === "gone" ? "gone" : "stalled";
  }
}

/**
 * Reads `stream` into `hash` until its end, the reading time's end or the
 * signal: "done", "paused" (stopped early), "failed" (a read error) or
 * "stalled" (a chunk that didn't come in time). The stream is destroyed.
 */
async function readInto(
  clock: Clock,
  stream: Readable,
  hash: ResumableSha256,
  end: number,
  totals: { bytesRead: number },
): Promise<"done" | "paused" | "failed" | "stalled"> {
  const chunks = stream[Symbol.asyncIterator]() as AsyncIterator<Uint8Array>;
  try {
    for (;;) {
      let next: IteratorResult<Uint8Array>;
      try {
        next = await within(clock, chunks.next());
      } catch (error) {
        return error instanceof Stalled ? "stalled" : "failed";
      }
      if (next.done === true) return "done";
      hash.update(next.value);
      totals.bytesRead += next.value.length;
      if (hash.length >= end) return "done";
      if (overTime(clock)) return "paused";
    }
  } finally {
    stream.destroy();
  }
}

/** Why a copy couldn't be opened: gone, another size, or there but not readable as ours. */
async function whyNotOpened(
  store: FixityStore,
  org: never,
  content: Content,
): Promise<{ outcome: Failure; found?: { sha256: null; bytes: number } }> {
  if (store.whyNot !== undefined) return store.whyNot(org, content.sha256);
  if (store.pathFor === undefined) return { outcome: "unreadable" };
  try {
    const info = await lstat(store.pathFor(org, content.sha256));
    if (info.isFile() && info.size !== content.bytes) {
      return { outcome: "mismatch", found: { sha256: null, bytes: info.size } };
    }
    return { outcome: "unreadable" };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { outcome: code === "ENOENT" || code === "ENOTDIR" ? "missing" : "unreadable" };
  }
}
