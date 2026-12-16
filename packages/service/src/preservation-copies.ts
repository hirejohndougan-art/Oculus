/**
 * Preservation copies (T-144b4, D-546): the background pass that makes a
 * baseline TIFF of each record file whose image format the format pass
 * found at risk (John's answer 5), and lets go of copies whose original no
 * record file holds any more; and the copy's details and download for
 * staff who may see the original. Loaded on first use (S-188).
 *
 * **The pass** runs in the background job only, for at most its budget
 * (`COPY_PASS_MS` a cron run), never starting a copy in its last three
 * seconds. Each original is read whole (at most `COPY_LIMITS.maxSourceBytes`)
 * only once its virus scan found it clean while scanning is on, decoded
 * by Oculus's own readers (preservation-images.ts), written as a baseline
 * TIFF, and placed in the files store exactly as every other kind of file
 * is: the intent logged first (`placing`), the copy placed under the
 * organization's file lock after the quota is checked, then `attached`,
 * the copy queued for its own virus scan, and a PREMIS "migration" event
 * in the original's history (D-545) naming the copy. The original is
 * never changed. An original that can't be copied waits
 * (`preservation_copy_waits`) with why, so it never holds up the queue.
 *
 * **Who.** The pass runs as `system:preservation-copies`, which holds no
 * role; only it may make or let go of copies. A copy is read by whoever may
 * list the original record file's files (the same check as `listFiles`),
 * under the same virus-scan rule as any file (D-113).
 *
 * STAFF ONLY: a copy is never a record file, so never public.
 */
import { isRecordId, issue, type OrganizationId, type RecordId } from "@oculus/core";
import {
  insertSystemEvent,
  lockOrganizationFiles,
  organizationFileBytes,
  organizationHasContent,
  queueScan,
  scanState,
  storedFileById,
  type Database,
} from "@oculus/db";
import {
  clearPreservationCopyWait,
  contentsToCopy,
  deletePreservationCopy,
  dropGoneCopyWaits,
  insertMigrationEvent,
  insertPreservationCopy,
  insertPreservationCopyEvent,
  notePreservationCopyWait,
  orphanedPreservationCopies,
  readPreservationCopy,
  recordFilesHold,
  type ContentToCopy,
  type PreservationCopy,
  type PreservationCopyWaitReason,
} from "@oculus/db/on-demand";
import { nagpraKeepsFiles, nagpraKept, nagpraViewer } from "./access.js";
import type { Runner } from "./admin.js";
import type { ContentOpener, FileStore, ReceivedFile } from "./file-store.js";
import type { FileScanQueue } from "./file-scans.js";
import { scanRefusalFor, scanStalled, shownScanState, type PlaceCheck } from "./files.js";
import {
  COPYABLE_TYPES,
  COPY_LIMITS,
  PRESERVATION_COPIER,
  baselineTiff,
  decodeForCopy,
} from "./preservation-images.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The job the pass runs as (D-063's `system:` actors). */
export const PRESERVATION_COPY_ACTOR = "system:preservation-copies";

/** How long one pass may spend in a cron run. */
export const COPY_PASS_MS = 10_000;
/** No copy is started with less than this left of the pass. */
const MIN_LEFT_MS = 3_000;
/** Originals asked for at a time. */
const BATCH = 20;
/** Copies let go of at a time. */
const RELEASE_BATCH = 50;

export interface CopyPassOptions {
  /** Stops between originals when aborted (the job closing). */
  readonly signal?: AbortSignal;
  /** How long the pass may spend (default `COPY_PASS_MS`). */
  readonly budgetMs?: number;
  /** Tests only: the clock, in milliseconds. */
  readonly now?: () => number;
  /** Tests only: smaller limits. */
  readonly limits?: { readonly maxPixels: number; readonly maxSide: number };
}

export interface CopyPassResult {
  /** Copies made and placed. */
  readonly made: number;
  /** Originals left waiting, by why. */
  readonly waiting: number;
  /** Copies let go of (their original is no longer a record file's). */
  readonly released: number;
}

/** A copy's details, for the file's panel. */
export interface PreservationCopyView {
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: "image/tiff";
  readonly width: number;
  readonly height: number;
  readonly madeWith: string;
  readonly madeAt: string;
}

export interface PreservationCopyOperations {
  /** One pass of the background job (no context: it runs as `PRESERVATION_COPY_ACTOR`). */
  makePreservationCopies(options?: CopyPassOptions): Promise<CopyPassResult>;
  /** The preservation copy of a record file, if it has one. */
  preservationCopy(
    context: unknown,
    recordId: RecordId,
    fileId: string,
  ): Promise<ServiceResult<PreservationCopyView | null>>;
  /** A record file's preservation copy, to download. */
  preservationCopyContent(
    context: unknown,
    recordId: RecordId,
    fileId: string,
  ): Promise<
    ServiceResult<{
      readonly copy: PreservationCopyView;
      readonly fileName: string;
      readonly open: ContentOpener;
    }>
  >;
}

const NO_FILE = (): ServiceRefusal => ({
  ok: false,
  issues: [issue(["fileId"], "unknown_file", "The record has no such file.")],
});
const NO_COPY = (): ServiceRefusal => ({
  ok: false,
  issues: [issue(["fileId"], "no_preservation_copy", "This file has no preservation copy.")],
});
const NO_STORE = (): ServiceRefusal => ({
  ok: false,
  issues: [issue(["files"], "files_not_configured", "File storage is not set up on this server.")],
});
const MISSING = (): ServiceRefusal => ({
  ok: false,
  issues: [issue(["files"], "internal_error", "The file's stored copy can't be read.")],
});

function view(copy: PreservationCopy): PreservationCopyView {
  return Object.freeze({
    sha256: copy.sha256,
    size: copy.size,
    mediaType: copy.mediaType,
    width: copy.width,
    height: copy.height,
    madeWith: copy.madeWith,
    madeAt: copy.madeAt,
  });
}

/** The copy's download name: the original's, with `.preservation.tif`. */
export function copyFileName(original: string): string {
  const dot = original.lastIndexOf(".");
  const stem = (dot > 0 ? original.slice(0, dot) : original).slice(0, 200);
  return `${stem}.preservation.tif`;
}

export function preservationCopyOperations(
  db: Database,
  run: Runner,
  mayChange: PlaceCheck,
  store: FileStore | undefined,
  scans: FileScanQueue | undefined,
  warn: (code: string) => void = () => undefined,
): PreservationCopyOperations {
  const scanning = scans !== undefined && store !== undefined;
  const untouchable = (touched: "touched" | "missing" | "unchanged"): boolean => {
    if (touched !== "unchanged") return false;
    warn("copy_time_unchanged");
    return true;
  };

  /** The record file the person may see, and its copy. */
  const found = (operation: string, context: unknown, recordId: RecordId, fileId: string) =>
    run(
      operation,
      context,
      async (
        tx,
        who,
      ): Promise<
        ServiceResult<{
          readonly copy: PreservationCopy | undefined;
          readonly name: string;
          readonly organizationId: OrganizationId;
          readonly scanned: ServiceRefusal | undefined;
          readonly kept: boolean;
        }>
      > => {
        if (!isRecordId(recordId)) {
          return {
            ok: false,
            issues: [
              issue(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID."),
            ],
          };
        }
        const allowed = await mayChange(tx, who, recordId, "share", []);
        if (!allowed.ok) return allowed;
        const file = await storedFileById(tx, who.organizationId, recordId, fileId);
        if (file === undefined) return NO_FILE();
        // A marked record's copies are read only with `nagpra.view`
        // (T-171b3b, D-605); what the copy is stays listed.
        const kept = await nagpraKeepsFiles(
          tx,
          who.organizationId,
          recordId,
          nagpraViewer(allowed.checker, recordId, allowed.place),
        );
        const copy = await readPreservationCopy(tx, who.organizationId, file.sha256);
        let scanned: ServiceRefusal | undefined;
        if (copy !== undefined) {
          // Nothing made from an original that may not be read is read
          // either (a rescan that quarantines it, say: independent review).
          const original = await scanState(tx, who.organizationId, file.sha256);
          scanned = scanRefusalFor(
            shownScanState(
              scanning,
              original,
              scans === undefined ? undefined : { bytes: file.size, scanLimit: scans.maxBytes },
            ),
            scanStalled(scanning, original),
          );
        }
        if (copy !== undefined && scanned === undefined) {
          // The copy's own scan decides whether it is read (D-113).
          const stored = await scanState(tx, who.organizationId, copy.sha256);
          scanned = scanRefusalFor(
            shownScanState(
              scanning,
              stored,
              scans === undefined ? undefined : { bytes: copy.size, scanLimit: scans.maxBytes },
            ),
            scanStalled(scanning, stored),
          );
        }
        return {
          ok: true,
          value: { copy, name: file.name, organizationId: who.organizationId, scanned, kept },
        };
      },
    );

  /** Places one copy for its original; a refusal names why it waits. */
  async function place(
    content: ContentToCopy,
    received: ReceivedFile,
    size: { readonly width: number; readonly height: number },
    note: string,
  ): Promise<"made" | PreservationCopyWaitReason | "gone"> {
    if (store === undefined) return "unreadable";
    const context = { organizationId: content.organizationId, actor: PRESERVATION_COPY_ACTOR };
    const event = {
      sourceSha256: content.sha256,
      sha256: received.sha256,
      size: received.size,
    };
    // The intent, committed before any copy is placed, as every attach's.
    const intent = await run("preservationCopyIntent", context, async (tx, who) => {
      const touched = await store.touch(who.organizationId, received.sha256);
      await insertPreservationCopyEvent(
        tx,
        who.organizationId,
        "placing",
        event,
        who.actor,
        undefined,
        untouchable(touched),
      );
      return { ok: true, value: true };
    });
    if (!intent.ok) throw new Error("The copy's intent wasn't saved.");
    const prior = await store.inspect(received).catch(() => undefined);
    const placed = await run(
      "placePreservationCopy",
      context,
      async (tx, who): Promise<ServiceResult<"made" | "no_room" | "gone">> => {
        await lockOrganizationFiles(tx, who.organizationId);
        if (!(await recordFilesHold(tx, who.organizationId, content.sha256))) {
          return { ok: true, value: "gone" };
        }
        if ((await readPreservationCopy(tx, who.organizationId, content.sha256)) !== undefined) {
          return { ok: true, value: "made" };
        }
        if (await store.lowOnSpace(received.size)) return { ok: true, value: "no_room" };
        const back = await store.restoreFromTrash(who.organizationId, received.sha256);
        if (back !== "none") {
          await insertSystemEvent(tx, {
            actorId: null,
            kind: "files_restored",
            files: 1,
            bytes: received.size,
          });
        }
        if (!(await organizationHasContent(tx, who.organizationId, received.sha256))) {
          const used = await organizationFileBytes(tx, who.organizationId);
          if (used + received.size > store.maxOrganizationBytes) {
            return { ok: true, value: "no_room" };
          }
        }
        await insertPreservationCopy(tx, {
          organizationId: who.organizationId,
          sourceSha256: content.sha256,
          sha256: received.sha256,
          size: received.size,
          width: size.width,
          height: size.height,
          madeWith: PRESERVATION_COPIER,
          madeBy: who.actor,
        });
        if (scanning) await queueScan(tx, who.organizationId, received.sha256);
        await store.place(received, prior);
        const touched = await store.touch(who.organizationId, received.sha256);
        await insertPreservationCopyEvent(
          tx,
          who.organizationId,
          "attached",
          event,
          who.actor,
          undefined,
          untouchable(touched),
        );
        await insertMigrationEvent(
          tx,
          who.organizationId,
          content.sha256,
          received.sha256,
          PRESERVATION_COPIER,
          note,
        );
        await clearPreservationCopyWait(tx, who.organizationId, content.sha256);
        return { ok: true, value: "made" };
      },
    );
    if (!placed.ok)
      throw new Error(`The copy wasn't placed: ${placed.issues.map((i) => i.code).join(", ")}`);
    return placed.value;
  }

  /** Lets go of copies whose original no record file holds; returns how many. */
  async function release(): Promise<number> {
    if (store === undefined) return 0;
    let released = 0;
    for (const copy of await orphanedPreservationCopies(db, RELEASE_BATCH)) {
      const context = { organizationId: copy.organizationId, actor: PRESERVATION_COPY_ACTOR };
      const done = await run("releasePreservationCopy", context, async (tx, who) => {
        await lockOrganizationFiles(tx, who.organizationId);
        // Asked again under the lock: the original may have come back.
        if (await recordFilesHold(tx, who.organizationId, copy.sourceSha256)) {
          return { ok: true, value: false };
        }
        const gone = await deletePreservationCopy(tx, who.organizationId, copy.sourceSha256);
        if (gone === undefined) return { ok: true, value: false };
        const stamp = await store.copyStamp(who.organizationId, gone.sha256);
        const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
        await insertPreservationCopyEvent(
          tx,
          who.organizationId,
          "removed",
          { sourceSha256: gone.sourceSha256, sha256: gone.sha256, size: gone.size },
          who.actor,
          mtime,
        );
        return { ok: true, value: true };
      });
      if (done.ok && done.value) released++;
    }
    return released;
  }

  /** Reads, converts and places one original's copy; says why when it can't. */
  async function copyOne(
    content: ContentToCopy,
    limits: { readonly maxPixels: number; readonly maxSide: number },
  ): Promise<"made" | "gone" | PreservationCopyWaitReason> {
    if (store === undefined) return "unreadable";
    if (!COPYABLE_TYPES.has(content.mediaType)) return "unsupported";
    if (content.bytes > COPY_LIMITS.maxSourceBytes) return "too_large";
    const bytes = await store
      .readContent(content.organizationId, content.sha256, content.bytes, content.bytes)
      .catch(() => undefined);
    if (bytes?.length !== content.bytes) return "unreadable";
    const decoded = decodeForCopy(bytes, content.mediaType, limits);
    if (!decoded.ok) return decoded.reason;
    const tiff = baselineTiff(decoded.image);
    // A copy the virus scanner couldn't take could never be read (D-113):
    // not made, rather than kept and counted unreadable.
    if (scanning && tiff.length > scans.maxBytes) return "too_large";
    const received = await store.receive(
      content.organizationId,
      (async function* () {
        await Promise.resolve();
        yield tiff;
      })(),
      { declaredBytes: tiff.length },
    );
    // The store's caps and the disk change: tried again later.
    if (!received.ok) return "no_room";
    try {
      const { width, height, channels, leftOut } = decoded.image;
      const kind = channels >= 3 ? "colour" : "greyscale";
      const alpha = channels === 2 || channels === 4 ? " with transparency" : "";
      const left =
        leftOut === undefined || leftOut.length === 0
          ? ""
          : ` Not in the copy: ${leftOut.join("; ")}.`;
      const note = `Baseline TIFF 6.0, uncompressed, ${String(width)} × ${String(height)}, 8-bit ${kind}${alpha}, from the ${decoded.from} original.${left}`;
      return await place(content, received.file, { width, height }, note);
    } finally {
      await store.discard(received.file).catch(() => undefined);
    }
  }

  return {
    async makePreservationCopies(options = {}) {
      const now = options.now ?? Date.now;
      const deadline = now() + Math.max(0, options.budgetMs ?? COPY_PASS_MS);
      const stopped = (): boolean => options.signal?.aborted === true;
      if (store === undefined) return { made: 0, waiting: 0, released: 0 };
      const limits = options.limits ?? COPY_LIMITS;
      let made = 0;
      let waiting = 0;
      const released = await release();
      await dropGoneCopyWaits(db, RELEASE_BATCH);
      const wait = async (content: ContentToCopy, reason: PreservationCopyWaitReason) => {
        await notePreservationCopyWait(
          db,
          content.organizationId,
          content.sha256,
          reason,
          PRESERVATION_COPIER,
        );
        waiting++;
      };
      outer: for (;;) {
        if (stopped() || deadline - now() < MIN_LEFT_MS) break;
        const batch = await contentsToCopy(db, BATCH, PRESERVATION_COPIER);
        if (batch.length === 0) break;
        for (const content of batch) {
          if (stopped() || deadline - now() < MIN_LEFT_MS) break outer;
          try {
            const outcome = await copyOne(content, limits);
            if (outcome === "made") made++;
            else if (outcome !== "gone") await wait(content, outcome);
          } catch {
            // One original that fails in an unforeseen way never stops the
            // queue: it waits (an hour, doubling to a week), and the error
            // is reported by its code only (independent review).
            warn("preservation_copy_failed");
            await wait(content, "unreadable").catch(() => undefined);
          }
        }
      }
      if (made > 0) scans?.kick();
      return { made, waiting, released };
    },

    async preservationCopy(context, recordId, fileId) {
      const result = await found("preservationCopy", context, recordId, fileId);
      if (!result.ok) return result;
      const { copy } = result.value;
      return { ok: true, value: copy === undefined ? null : view(copy) };
    },

    async preservationCopyContent(context, recordId, fileId) {
      if (store === undefined) return NO_STORE();
      const result = await found("preservationCopyContent", context, recordId, fileId);
      if (!result.ok) return result;
      const { copy, name, organizationId, scanned, kept } = result.value;
      if (kept) return nagpraKept();
      if (copy === undefined) return NO_COPY();
      if (scanned !== undefined) return scanned;
      const open = await store.openContent(organizationId, copy.sha256, copy.size);
      if (open === undefined) return MISSING();
      return {
        ok: true,
        value: Object.freeze({ copy: view(copy), fileName: copyFileName(name), open }),
      };
    },
  };
}
