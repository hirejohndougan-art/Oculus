/**
 * The background job's second-copy pass (T-144b7, D-549): keeps a copy of
 * every stored content in the second storage location the operator named
 * (`OCULUS_SECOND_COPY_DIR`, second-location.ts), starting copies for at
 * most `SECOND_COPY_PASS_MS` a cron run (3 seconds on a server that stays
 * up). Never in a web request; loaded only when it runs (S-188).
 *
 * **Copying.** Each content still held with no copy there since it was
 * last stored (never copied, stored again since, or found missing there by
 * the fixity pass) is read from the files folder and written into the
 * second location through the file store's own code (a temporary file,
 * hashed while written, fsynced and read back, then linked into place, no
 * link followed), the smallest first, so one large file never holds up the
 * rest. Only a files folder copy not known to be wrong is copied, and only
 * bytes whose SHA-256 is the content's are placed: a read that hashes to
 * something else is the files folder's copy found changed, saved as that
 * copy's failed check and listed. A copy made is saved as the second
 * copy's first check and as a PREMIS `replication` event.
 *
 * **Never a repair.** A second copy found changed or unreadable is never
 * queued again, and a copy found at the content's place that isn't the
 * content is never replaced: both are left for a person and listed. A copy
 * found missing is made again (it is Oculus's own copy, made from the files
 * folder's).
 *
 * **Removing.** A second copy is removed only after the purge deleted the
 * files folder's copy for good (its `deleted` step, after the week's grace
 * and the day in the trash), and while no file holds the content: the
 * second location never lets go of a file sooner than the files folder
 * does. Marked first; only a plain file of ours, reached through real
 * folders of ours, is removed.
 *
 * **Keeping to its time, and a hung disk.** Copies start until the budget
 * is spent. A copy is stopped when no bytes move for `STALL_MS`, or past
 * `maxCopyMs` (on cron, within its run: a file too large for one run waits
 * for resumable copies, S-541); a copy whose stop isn't answered (a hung
 * mount) is abandoned, never awaited, and the pass ends, so the job never
 * hangs on it. The disk's free-space floor (the file store's) stops the
 * pass with "second location: disk full". Temporary files a killed run
 * left are swept.
 */
import { lstat, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { Database } from "@oculus/db";
import { MAX_CAP_BYTES, openFileStore, type FileStore } from "@oculus/service";
import { SECOND_LOCATION_WORDS, secondLocation, secondLocationDir } from "./second-location.js";

type Env = Readonly<Record<string, string | undefined>>;

/** How long one pass may spend starting copies (a cron run). */
export const SECOND_COPY_PASS_MS = 10_000;
/** On a server that stays up: the hash shares the event loop with visitors. */
export const SECOND_COPY_PASS_ALWAYS_ON_MS = 3_000;
/** How long past the budget a copy may run in a cron run (which ends after 50 seconds). */
export const CRON_COPY_OVERRUN_MS = 20_000;
/** The longest one copy may take on a server that stays up. */
export const ALWAYS_ON_COPY_MS = 15 * 60_000;
/** A copy with no bytes moving for this long has stalled. */
export const STALL_MS = 30_000;
/** How long a stopped copy may take to let go before it is abandoned. */
const LET_GO_MS = 5_000;
/** Temporary files older than this in the second location are a killed run's. */
const STALE_PART_MS = 6 * 60 * 60_000;
/** How many contents are asked for at a time. */
const BATCH = 100;
/** How many removed contents' copies are taken at a time. */
const REMOVE_BATCH = 100;

/** What the pass puts on the Problems list. */
export interface SecondCopyProblem {
  readonly source: "check";
  readonly place: string;
  readonly errorName: string;
  readonly errorCode: string;
}

export interface SecondCopyPassOptions {
  readonly db: Database;
  /** The files folder. */
  readonly store: FileStore;
  readonly env: Env;
  /** Oculus's own code folder (the working folder by default). */
  readonly appDir?: string;
  /** The files folder's install ID, once bound: without it, nothing is copied. */
  readonly installId: string | undefined;
  readonly signal?: AbortSignal;
  /** How long the pass may spend starting copies (default and most `SECOND_COPY_PASS_MS`). */
  readonly budgetMs?: number;
  /** The longest one copy may take (default: the budget and `CRON_COPY_OVERRUN_MS`). */
  readonly maxCopyMs?: number;
  readonly report?: (problem: SecondCopyProblem) => void;
  /** Tests only: the clock, in milliseconds. */
  readonly now?: () => number;
  /** Tests only: how long no bytes may move. */
  readonly stallMs?: number;
  /** Tests only: the second location's store (default: opened on the folder). */
  readonly openSecond?: (dir: string) => Promise<FileStore>;
}

export interface SecondCopyPassResult {
  /** Copies made (or found already there, the same bytes) and saved. */
  readonly copied: number;
  /** Copies of contents no longer held removed. */
  readonly removed: number;
  /** Contents that couldn't be copied this pass. */
  readonly failed: number;
}

/** The second location as a file store, with no cap but the disk's free-space floor. */
export async function openSecondStore(dir: string): Promise<FileStore> {
  return openFileStore({ dir, maxFileBytes: MAX_CAP_BYTES, maxOrganizationBytes: MAX_CAP_BYTES });
}

/**
 * The second location's store for the fixity pass: only once it is ready
 * and marked as this install's (the copy pass reports any problem).
 * Undefined, never an error, when it can't be used: the files folder's
 * checks go on without it.
 */
export async function secondStoreForChecks(
  db: Database,
  env: Env,
  installId: string | undefined,
  appDir?: string,
): Promise<FileStore | undefined> {
  if (secondLocationDir(env) === undefined || installId === undefined) return undefined;
  try {
    const { anySecondCopies } = await import("@oculus/db/on-demand");
    const place = await secondLocation(env, {
      ...(appDir === undefined ? {} : { appDir }),
      installId,
      hasCopies: await anySecondCopies(db),
    });
    if (place.state !== "ready" || !place.marked) return undefined;
    return await openSecondStore(place.dir);
  } catch {
    return undefined;
  }
}

/**
 * Whether each folder on the way from `root` to the content's file is a
 * real folder of ours (never a link), so a removal can't reach outside.
 */
async function plainFoldersTo(root: string, organizationId: string, sha256: string) {
  let path = root;
  for (const part of [organizationId, "sha256", sha256.slice(0, 2)]) {
    path = join(path, part);
    const info = await lstat(path).catch(() => undefined);
    if (!info?.isDirectory()) return false;
    if (typeof process.getuid === "function" && info.uid !== process.getuid()) return false;
  }
  return true;
}

type CopyOutcome =
  | "copied"
  | "not_held"
  | "source_gone"
  | "source_changed"
  | "occupied"
  | "disk_full"
  | "refused"
  | "write_failed"
  | "too_slow"
  | "stalled";

/** Copies what is waiting into the second location, and removes what the purge deleted. */
export async function copyToSecondLocation(
  options: SecondCopyPassOptions,
): Promise<SecondCopyPassResult> {
  const totals = { copied: 0, removed: 0, failed: 0 };
  if (secondLocationDir(options.env) === undefined) return totals;
  if (options.installId === undefined) return totals;
  const { db } = options;
  const now = options.now ?? Date.now;
  const budget = Math.max(
    0,
    Math.min(SECOND_COPY_PASS_MS, options.budgetMs ?? SECOND_COPY_PASS_MS),
  );
  const deadline = now() + budget;
  const maxCopyMs =
    options.maxCopyMs ??
    (options.budgetMs === undefined ? budget + CRON_COPY_OVERRUN_MS : ALWAYS_ON_COPY_MS);
  const stallMs = options.stallMs ?? STALL_MS;
  const report = (place: string, errorCode: string, errorName = "failed"): void => {
    options.report?.({ source: "check", place, errorName, errorCode });
  };
  const {
    anySecondCopies,
    contentStillStored,
    contentsNeedingSecondCopy,
    insertReplicationEvent,
    markSecondCopyRemoved,
    saveFixityCheck,
    secondCopiesToRemove,
  } = await import("@oculus/db/on-demand");

  const place = await secondLocation(options.env, {
    ...(options.appDir === undefined ? {} : { appDir: options.appDir }),
    installId: options.installId,
    claim: true,
    hasCopies: await anySecondCopies(db),
  });
  if (place.state === "not_set") return totals;
  if (place.state === "problem") {
    report(
      `second location: ${SECOND_LOCATION_WORDS[place.problem]}`,
      `second_copy_${place.problem}`,
    );
    return totals;
  }
  if (!place.marked) return totals;
  const second = await (options.openSecond ?? openSecondStore)(place.dir);
  const stopped = (): boolean => options.signal?.aborted === true;
  const overTime = (): boolean => stopped() || now() >= deadline;
  const timeoutMs = (): number => Math.max(1, deadline - now());
  const isTimeout = (error: unknown): boolean =>
    (error as { code?: unknown } | null)?.code === "57014";

  // Removed contents first: a copy the purge deleted goes before new ones come.
  try {
    for (;;) {
      if (overTime()) break;
      const gone = await secondCopiesToRemove(db, REMOVE_BATCH, { timeoutMs: timeoutMs() });
      if (gone.length === 0) break;
      for (const g of gone) {
        if (overTime()) break;
        const path = second.pathFor(g.organizationId, g.sha256);
        // Only through real folders of ours; anything else is left and said.
        if (!(await plainFoldersTo(place.dir, g.organizationId, g.sha256))) {
          const parent = await lstat(join(place.dir, g.organizationId)).catch(() => undefined);
          if (parent !== undefined) {
            report(
              "second location: a removed file's copy isn't in a plain folder",
              "second_copy_odd",
            );
            continue;
          }
        }
        // Marked first, only while nothing holds the content: an upload
        // meanwhile keeps the copy.
        if (!(await markSecondCopyRemoved(db, g.organizationId, g.sha256))) continue;
        try {
          const info = await lstat(path);
          if (info.isFile() && info.nlink === 1) await unlink(path);
          else
            report("second location: a removed file's copy isn't a plain file", "second_copy_odd");
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            report(
              "second location: a removed file's copy couldn't be deleted",
              "second_copy_delete",
            );
          }
        }
        totals.removed++;
      }
      if (gone.length < REMOVE_BATCH) break;
    }
  } catch (error) {
    if (!isTimeout(error)) throw error;
  }

  /** One copy, from the files folder into the second location. */
  const copyOne = async (
    content: { organizationId: string; sha256: string; bytes: number },
    stop: AbortController,
    moved: { bytes: number; readDoneAt?: number },
  ): Promise<CopyOutcome> => {
    const org = content.organizationId as never;
    const opener = await options.store.openContent(org, content.sha256, content.bytes);
    // Gone or not right in the files folder: the fixity pass says which.
    if (opener === undefined) return "source_gone";
    const source = opener();
    // The stop's error reaches the reader below; nothing else listens.
    source.on("error", () => undefined);
    const onStop = (): void => {
      source.destroy(new Error("stopped"));
    };
    stop.signal.addEventListener("abort", onStop, { once: true });
    async function* counted(): AsyncIterable<Uint8Array> {
      for await (const chunk of source as AsyncIterable<Uint8Array>) {
        moved.bytes += chunk.length;
        yield chunk;
      }
      // The store now fsyncs and reads the copy back whole: no bytes are
      // counted, so the watch gives that its own time, by the size.
      moved.readDoneAt = now();
    }
    let received;
    try {
      received = await second.receive(org, counted(), {
        declaredBytes: content.bytes,
        signal: stop.signal,
      });
    } catch {
      return stop.signal.aborted ? "too_slow" : "write_failed";
    } finally {
      stop.signal.removeEventListener("abort", onStop);
      source.destroy();
    }
    if (!received.ok) return received.code === "disk_full" ? "disk_full" : "refused";
    const file = received.file;
    if (stop.signal.aborted) {
      // Stopped while it ended: nothing is concluded from it.
      await second.discard(file);
      return "too_slow";
    }
    if (file.sha256 !== content.sha256 || file.size !== content.bytes) {
      // The files folder's copy didn't read back as the content: its failed
      // check, never a copy made from it.
      await second.discard(file);
      if (await contentStillStored(db, org, content.sha256)) {
        await saveFixityCheck(db, org, content.sha256, "mismatch", {
          sha256: file.size === content.bytes ? file.sha256 : null,
          bytes: file.size,
        });
      }
      return "source_changed";
    }
    try {
      const prior = await second.inspect(file);
      if (prior !== undefined && !prior.same) {
        // Something else is at the content's place there: never replaced.
        await second.discard(file);
        return "occupied";
      }
      await second.place(file, prior);
    } catch {
      await second.discard(file);
      return "write_failed";
    }
    if (!(await contentStillStored(db, org, content.sha256))) {
      // A purge took it meanwhile (it can't have: the purge waits a week),
      // or it was never held: the copy goes.
      if (await plainFoldersTo(place.dir, content.organizationId, content.sha256)) {
        await unlink(second.pathFor(org, content.sha256)).catch(() => undefined);
      }
      return "not_held";
    }
    await saveFixityCheck(db, org, content.sha256, "ok", undefined, "second");
    await insertReplicationEvent(
      db,
      org,
      content.sha256,
      "Copied to the second storage location; the copy's SHA-256 matched.",
    );
    return "copied";
  };

  const seen = new Set<string>();
  /** Set when the disk stopped answering or refused a write: nothing more is asked of it this pass. */
  let troubled = false;
  try {
    outer: for (;;) {
      if (overTime()) break;
      const batch = await contentsNeedingSecondCopy(db, BATCH + seen.size, {
        timeoutMs: timeoutMs(),
      });
      const fresh = batch.filter((c) => !seen.has(`${c.organizationId}/${c.sha256}`));
      if (fresh.length === 0) break;
      for (const content of fresh) {
        if (overTime()) break outer;
        seen.add(`${content.organizationId}/${content.sha256}`);
        const stop = new AbortController();
        const moved: { bytes: number; readDoneAt?: number } = { bytes: 0 };
        const onAbort = (): void => {
          stop.abort();
        };
        options.signal?.addEventListener("abort", onAbort, { once: true });
        const started = now();
        let lastMoved = -1;
        let lastMoveAt = started;
        let abandon: (() => void) | undefined;
        const abandoned = new Promise<"stalled">((resolveAbandoned) => {
          abandon = () => {
            resolveAbandoned("stalled");
          };
        });
        let letGo: NodeJS.Timeout | undefined;
        // Watches the copy: stopped when no bytes move or it runs too long;
        // abandoned when even the stop isn't answered (a hung mount).
        const watch = setInterval(
          () => {
            const t = now();
            if (moved.bytes !== lastMoved) {
              lastMoved = moved.bytes;
              lastMoveAt = t;
            }
            // After the last byte read: the fsync and the read-back, given
            // the stall time and two seconds a 10 MB more (at least 5 MB/s).
            const quiet =
              moved.readDoneAt === undefined
                ? t - lastMoveAt >= stallMs
                : t - moved.readDoneAt >= stallMs + (content.bytes / (10 * 1024 * 1024)) * 2_000;
            if (!stop.signal.aborted && (quiet || t - started >= maxCopyMs)) {
              stop.abort();
              letGo = setTimeout(() => abandon?.(), LET_GO_MS);
            }
          },
          Math.min(1_000, Math.max(10, Math.floor(stallMs / 4))),
        );
        const job = copyOne(content, stop, moved).catch((): CopyOutcome => "write_failed");
        let outcome: CopyOutcome;
        try {
          outcome = await Promise.race([job, abandoned]);
        } finally {
          clearInterval(watch);
          clearTimeout(letGo);
          options.signal?.removeEventListener("abort", onAbort);
        }
        if (outcome === "copied") {
          totals.copied++;
          continue;
        }
        if (outcome === "not_held") continue;
        totals.failed++;
        if (stopped()) break outer;
        switch (outcome) {
          case "source_gone":
            continue;
          case "source_changed":
            report(`fixity: copy changed: ${content.organizationId}`, "fixity_mismatch");
            continue;
          case "occupied":
            report(
              "second location: another file is where a copy belongs; it is left as it is",
              "second_copy_occupied",
            );
            continue;
          case "refused":
            report("second location: a copy couldn't be written", "second_copy_refused");
            continue;
          case "disk_full":
            report("second location: disk full", "second_copy_disk_full");
            break outer;
          case "too_slow":
            // The smallest go first, so only this one and larger ones wait.
            report("second location: a file too large to copy within a run", "second_copy_slow");
            break outer;
          case "stalled":
            troubled = true;
            report("second location: a copy stopped answering", "second_copy_stalled");
            break outer;
          case "write_failed":
            troubled = true;
            report("second location: a copy couldn't be written", "second_copy_write");
            break outer;
        }
      }
    }
  } catch (error) {
    if (!isTimeout(error)) throw error;
  }
  // Temporary files a killed run left (never one being written: hours old).
  if (!stopped() && !troubled) {
    let timer: NodeJS.Timeout | undefined;
    const sweep = second.staleIncoming(STALE_PART_MS).catch(() => 0);
    // Never awaited past `LET_GO_MS`: a disk that stops answering now is left behind.
    await Promise.race([
      sweep,
      new Promise((resolveLate) => {
        timer = setTimeout(resolveLate, LET_GO_MS);
      }),
    ]);
    clearTimeout(timer);
  }
  return totals;
}
