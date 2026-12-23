/**
 * Preservation and access copies (T-144b4, D-546; S-592, D-772): the
 * background pass that makes the copies each format's rule asks for (with no
 * rule, a baseline TIFF of an image whose format counts as at risk, John's
 * answer 5), and lets go of copies whose original no record file holds any
 * more; and a copy's details and download for staff who may see the
 * original. Loaded on first use (S-188). How one copy is made is
 * normalize.ts's.
 *
 * **The pass** runs in the background job only, for at most its budget
 * (`COPY_PASS_MS` a cron run), never starting a copy in its last three
 * seconds. Each original is read whole (at most `COPY_LIMITS.maxSourceBytes`)
 * only once its virus scan found it clean while scanning is on, converted,
 * and placed in the files store exactly as every other kind of file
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
  type Queryable,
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
import {
  COPY_TARGETS,
  type ConversionTools,
  type CopyRole,
  type CopyTarget,
} from "@oculus/core/normalization";
import { nagpraKeepsFiles, nagpraKept, nagpraViewer } from "./access.js";
import type { Runner } from "./admin.js";
import type { ContentOpener, FileStore, ReceivedFile } from "./file-store.js";
import type { FileScanQueue } from "./file-scans.js";
import { scanRefusalFor, scanStalled, shownScanState, type PlaceCheck } from "./files.js";
import { normalizer, type MadeCopy, type NormalizeOptions } from "./normalize.js";
import { PRESERVATION_COPIER } from "./preservation-images.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { createThumbnailRenderer, type ThumbnailRenderer } from "./thumbnails.js";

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
  /** The operator's programs (S-592); none by default. */
  readonly tools?: ConversionTools;
  /** The server's environment: only its `PATH` reaches a program. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /**
   * The cron run: a conversion started is finished when the job closes (it
   * has its own time limit), so a document that takes longer than the run
   * isn't started again and again.
   */
  readonly finishStarted?: boolean;
  /** Tests only: a program's run. */
  readonly run?: NormalizeOptions["run"];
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
  readonly mediaType: string;
  /** Pixels; null for a document. */
  readonly width: number | null;
  readonly height: number | null;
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
  /** A record file's preservation copy, or its access copy (S-592), to download. */
  preservationCopyContent(
    context: unknown,
    recordId: RecordId,
    fileId: string,
    role?: CopyRole,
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

/**
 * What this server can convert with, as the waits remember it: Oculus's own
 * copier, and the programs set up. A newer copier, or a program added, tries
 * again what couldn't be copied before.
 */
export function copierKey(tools: ConversionTools): string {
  return [PRESERVATION_COPIER, ...Object.keys(tools).sort()].join(" + ");
}

/** The copy's download name: the original's, with `.preservation.tif`, `.access.jpg`… */
export function copyFileName(
  original: string,
  role: CopyRole = "preservation",
  mediaType = "image/tiff",
): string {
  const kind = Object.values(COPY_TARGETS).find((t) => t.mediaType === mediaType);
  const dot = original.lastIndexOf(".");
  const stem = (dot > 0 ? original.slice(0, dot) : original).slice(0, 200);
  return `${stem}.${role}.${kind?.extension ?? "tif"}`;
}

export function preservationCopyOperations(
  db: Database,
  run: Runner,
  mayChange: PlaceCheck,
  store: FileStore | undefined,
  scans: FileScanQueue | undefined,
  warn: (code: string) => void = () => undefined,
  thumbnails?: ThumbnailRenderer,
): PreservationCopyOperations {
  const scanning = scans !== undefined && store !== undefined;
  const untouchable = (touched: "touched" | "missing" | "unchanged"): boolean => {
    if (touched !== "unchanged") return false;
    warn("copy_time_unchanged");
    return true;
  };

  /** The record file the person may see, and its copy. */
  const found = (
    operation: string,
    context: unknown,
    recordId: RecordId,
    fileId: string,
    role: CopyRole = "preservation",
  ) =>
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
        const copy = await readPreservationCopy(tx, who.organizationId, file.sha256, role);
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
    made: Extract<MadeCopy, { readonly ok: true }>,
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
        const { mediaType } = COPY_TARGETS[content.target];
        const before = await readPreservationCopy(
          tx,
          who.organizationId,
          content.sha256,
          content.role,
        );
        if (before?.mediaType === mediaType) return { ok: true, value: "made" };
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
        // The rule asks for another kind now: the copy it asked for before goes.
        if (before !== undefined) await letGo(tx, who, content.sha256, content.role);
        await insertPreservationCopy(tx, {
          organizationId: who.organizationId,
          sourceSha256: content.sha256,
          role: content.role,
          sha256: received.sha256,
          size: received.size,
          mediaType,
          width: made.width,
          height: made.height,
          madeWith: made.madeWith,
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
          made.madeWith,
          made.note,
        );
        await clearPreservationCopyWait(tx, who.organizationId, content.sha256, content.role);
        return { ok: true, value: "made" };
      },
    );
    if (!placed.ok)
      throw new Error(`The copy wasn't placed: ${placed.issues.map((i) => i.code).join(", ")}`);
    return placed.value;
  }

  /** Deletes a copy's row and logs it, under the file lock the caller holds; whether there was one. */
  async function letGo(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    sourceSha256: string,
    role: CopyRole,
  ): Promise<boolean> {
    const gone = await deletePreservationCopy(tx, who.organizationId, sourceSha256, role);
    if (gone === undefined || store === undefined) return false;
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
    return true;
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
        return { ok: true, value: await letGo(tx, who, copy.sourceSha256, copy.role) };
      });
      if (done.ok && done.value) released++;
    }
    return released;
  }

  /** Converts one original and places its copy; says why when it can't. */
  async function copyOne(
    content: ContentToCopy,
    make: (content: ContentToCopy, target: CopyTarget) => Promise<MadeCopy>,
  ): Promise<"made" | "gone" | "stopped" | PreservationCopyWaitReason> {
    if (store === undefined) return "unreadable";
    const made = await make(content, content.target);
    if (!made.ok) return made.reason;
    // A copy the virus scanner couldn't take could never be read (D-113):
    // not made, rather than kept and counted unreadable.
    if (scanning && made.bytes.length > scans.maxBytes) return "too_large";
    const received = await store.receive(
      content.organizationId,
      (async function* () {
        await Promise.resolve();
        yield made.bytes;
      })(),
      { declaredBytes: made.bytes.length },
    );
    // The store's caps and the disk change: tried again later.
    if (!received.ok) return "no_room";
    try {
      // A program's answer that is the original itself is no copy.
      if (received.file.sha256 === content.sha256) return "unsupported";
      return await place(content, received.file, made);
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
      const tools = options.tools ?? {};
      const copier = copierKey(tools);
      const own = thumbnails === undefined ? createThumbnailRenderer() : undefined;
      const renderer = thumbnails ?? own;
      const make = normalizer({
        store,
        tools,
        env: options.env ?? {},
        ...(renderer === undefined ? {} : { renderer }),
        ...(options.limits === undefined ? {} : { limits: options.limits }),
        ...(options.signal === undefined || options.finishStarted === true
          ? {}
          : { signal: options.signal }),
        ...(options.run === undefined ? {} : { run: options.run }),
      });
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
          copier,
          content,
        );
        waiting++;
      };
      outer: for (;;) {
        if (stopped() || deadline - now() < MIN_LEFT_MS) break;
        const batch = await contentsToCopy(db, BATCH, copier);
        if (batch.length === 0) break;
        for (const content of batch) {
          if (stopped() || deadline - now() < MIN_LEFT_MS) break outer;
          try {
            const outcome = await copyOne(content, make);
            if (outcome === "made") made++;
            else if (outcome === "stopped") break outer;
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
      await own?.close();
      if (made > 0) scans?.kick();
      return { made, waiting, released };
    },

    async preservationCopy(context, recordId, fileId) {
      const result = await found("preservationCopy", context, recordId, fileId);
      if (!result.ok) return result;
      const { copy } = result.value;
      return { ok: true, value: copy === undefined ? null : view(copy) };
    },

    async preservationCopyContent(context, recordId, fileId, role = "preservation") {
      if (store === undefined) return NO_STORE();
      const result = await found("preservationCopyContent", context, recordId, fileId, role);
      if (!result.ok) return result;
      const { copy, name, organizationId, scanned, kept } = result.value;
      if (kept) return nagpraKept();
      if (copy === undefined) return NO_COPY();
      if (scanned !== undefined) return scanned;
      const open = await store.openContent(organizationId, copy.sha256, copy.size);
      if (open === undefined) return MISSING();
      return {
        ok: true,
        value: Object.freeze({
          copy: view(copy),
          fileName: copyFileName(name, copy.role, copy.mediaType),
          open,
        }),
      };
    },
  };
}
