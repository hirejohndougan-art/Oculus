/**
 * Files attached to digital assets (M-002, D-086): the service's side.
 *
 * - `mayAttachFile` is asked **before** a byte of the upload is read: the
 *   person may edit the asset (`records.edit`, or `media.attach` for a
 *   Scanner, D-072, the same rule as editing it), it is a digital asset, it
 *   is still at the version they saw (`If-Match`), and the upload's declared
 *   size fits the organization's total. A record that doesn't exist and one
 *   the person can't see are the same `unknown_record`; whether it is an
 *   asset is said only once they can see it.
 * - `attachFile` runs in one transaction after the bytes are received and
 *   checked (`file-store.ts`): the same checks again under the record's
 *   row lock (`FOR SHARE`: the asset can't move, change or be deleted until
 *   COMMIT), then the organization's file lock (`lockOrganizationFiles`),
 *   then the organization's total counting each content once, then the row,
 *   then the copy on disk is placed, last, so a refusal leaves nothing on
 *   disk but what an earlier upload already put there. The media type is
 *   sniffed here from the bytes (core `sniffMediaType`); the client's claim
 *   is kept beside it as a hint. The temporary file is always removed.
 *   The same content attached to the same asset again is the row already
 *   there (`created: false`).
 * - `listFiles` needs `records.view` where the asset is, like reading it.
 * - Reading a file (M-003, D-097): `fileContent` (its bytes, to download,
 *   or to view when the sniffed type is a plain image of a size a browser
 *   can show) and `fileThumbnail` (a JPEG made here, cached on disk) need
 *   the same `records.view`. A file the asset doesn't have (another
 *   asset's, another organization's, a malformed ID) is `unknown_file`,
 *   which the API answers exactly as a missing record. Only the sniffed
 *   type decides anything; the claimed type and the name never do.
 *
 * Attaching a file doesn't change the asset's record or its version: the
 * files are their own rows (0038). `If-Match` only makes sure the person
 * attached to the asset as they last saw it.
 *
 * Behind the approval step (S-082, D-181, migration 0144): while the step
 * is on, a file attached to a published asset is **held** (the database
 * writes the hold with the file's row, and the public sites don't list the
 * file until someone who may publish the asset approves it), and taking a
 * public file off a published asset is asked for and happens when it is
 * approved. `approveFileHold` and `rejectFileHold` need the publish
 * permission for the asset (`mayPublish`, the service's
 * `mayChangePublicOutput`); `withdrawFileHold` is the asker's own. Rejecting
 * or withdrawing a held attach takes the file off the asset. A hold made
 * while the step was on waits for its decision even if the step is turned
 * off meanwhile. Locks, always in this order: the record's row, the
 * organization's file lock, then the hold's row.
 */
import { createHash, randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  cleanFileName,
  DEED_FORM_LIMITS,
  validateDeedTemplate,
  isClaimedMediaType,
  isRecordId,
  isSha256Hex,
  issue,
  sniffMediaType,
  type OrganizationId,
  type Permission,
  type RecordId,
  isUserId,
  type UserId,
} from "@oculus/core";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import {
  approvalRequired,
  decideFileHold,
  MAX_FILE_HOLD_LIST,
  accessionFileById,
  accessionsProducing,
  countAccessionFiles,
  deleteAccessionFile,
  findAccessionFile,
  insertAccessionFile,
  insertAccessionFileEvent,
  listAccessionFiles as listStoredAccessionFiles,
  MAX_ACCESSION_FILES,
  readAccession as readStoredAccession,
  readDeedEvents,
  readDeedSigning,
  type AccessionFile,
  type DeedEvent,
  DEED_FORM_FILE_MAX_BYTES,
  DEED_FORM_FILE_TYPES,
  deleteHeldDeedFormFile,
  insertDeedFormFile,
  insertDeedFormFileEvent,
  isFormKey,
  listExpiredDeedFormFiles,
  listHeldDeedFormFiles,
  listSubmissionFiles,
  readDeedFormSource,
  readLinkedDeedFormSource,
  submissionFileById,
  type DeedFormFile,
  deleteStoredFile,
  insertFileRemovalHold,
  listWaitingFileHolds,
  readFileHold,
  readWorkflowState,
  waitingFileHold,
  waitingFileHoldsOf,
  sessionIsUsable,
  existingOrganizations,
  findStoredFile,
  findStoredFileById,
  insertFileStoreBinding,
  insertStoredFileEvent,
  insertSystemEvent,
  databaseIdentity,
  identityKnown,
  fileStoreEpochBefore,
  readFileStoreLease,
  lockFileStoreLease,
  insertFileStoreEpoch,
  queueScan,
  isReleaseReason,
  isScanSignature,
  listQuarantined,
  namedContentSize,
  releaseQuarantine,
  rescanContents,
  scanCounts,
  scanState,
  scanStates,
  type QuarantinedContent,
  type ScanCounts,
  type StoredScan,
  readFileStoreBinding,
  insertStoredFile,
  countStoredFiles,
  listStoredFiles,
  MAX_FILES_PER_LIST,
  lockOrganizationFiles,
  organizationFileBytes,
  organizationHasContent,
  storedFileById,
  readImageAdjustments,
  versionConflict,
  type Database,
  type FileHold,
  type Queryable,
  type RecordPlace,
  type StoredFile,
  type WaitingFileHold,
} from "@oculus/db";
import {
  editPermissions,
  nagpraKeepsFiles,
  nagpraKept,
  nagpraViewer,
  notPermitted,
  readAccess,
  RecordAccess,
  type Refusal,
} from "./access.js";
import type { Runner } from "./admin.js";
import type { NagpraConsultationFile, ReturnableFile } from "@oculus/db/on-demand";
import { accessionConnected, donorSites, holdsDonorPermission } from "./accessions.js";
import { DEED_FORM_ACTOR, isLinkToken, linkTokenHash } from "./deed-submissions.js";
import {
  LeaseLockBusy,
  thumbnailAdjustKeyOf,
  type ContentOpener,
  type CopyStamp,
  type FileStore,
  type ReceivedFile,
  type StoreMarker,
} from "./file-store.js";
import {
  restoreAllTrash,
  runFilePurge,
  type PurgeOptions,
  type PurgeProblem,
  type PurgeResult,
} from "./file-purge.js";
import type { FileScanQueue, ScanPass } from "./file-scans.js";
import { closeSync } from "node:fs";
import {
  THUMBNAIL_BOXES,
  THUMBNAIL_LIMITS,
  THUMBNAIL_TYPES,
  VIEW_LIMITS,
  VIEW_TYPES,
  THUMBNAIL_HEADER_BYTES,
  THUMBNAIL_SOURCE_MAX_BYTES,
  precheckThumbnail,
  viewDimensions,
  withinLimits,
  type ThumbnailSize,
} from "./thumbnail-worker.js";
import { createThumbnailRenderer, type ThumbnailRenderer } from "./thumbnails.js";
import type { ServiceContext, ServiceRefusal, ServiceResult } from "./service.js";

export interface AttachCheck {
  /** The expected version of the asset (`If-Match`). */
  readonly expectedVersion: number;
  /** The upload's declared size in bytes, when the client said it. */
  readonly declaredBytes?: number;
}

export interface AttachOptions {
  readonly expectedVersion: number;
  /** The file's name as the client gave it (core `cleanFileName` is applied). */
  readonly name: string;
  /** The media type the client claimed, if any: a hint only. */
  readonly claimedType?: string;
  /**
   * The uploader's session (S-060b): when given, the attach is refused
   * (`no_session`) unless that session is still a usable full session of
   * the actor, checked by its ID in each of the attach's transactions (and
   * kept in use, as a request would). An upload can run for a long time; a
   * session ended, an account disabled or a membership removed meanwhile
   * stops it here. The staff API always gives it.
   */
  readonly sessionId?: string;
}

export interface AttachedFile {
  readonly file: StoredFile;
  /** False when the asset already held this content (nothing new was stored). */
  readonly created: boolean;
  /**
   * True when the file waits for approval before the public sites show it
   * (S-082, D-181: the asset is published and the approval step is on).
   */
  readonly held: boolean;
}

/** What `removeFile` did: took the file off, or asked a reviewer to (S-082). */
export type RemovedFile =
  { readonly removed: true } | { readonly removed: false; readonly hold: FileHold };

/** A file's waiting change, as the asset's file list shows it. */
/** A file a restored record may take back (S-582): the removed row's ID, name, size and type. */
export interface ReturnableFileView {
  readonly fileId: string;
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
  readonly removedAt: string;
}

/** What `returnRemovedFiles` did. */
export interface ReturnedFiles {
  readonly returned: readonly {
    readonly fileId: string;
    readonly file: StoredFile;
    /** Waiting for approval before the public sites show it (S-082). */
    readonly held: boolean;
  }[];
  /** Asked for, but its copy is gone (or it is no longer offered). */
  readonly gone: readonly string[];
}

export interface ListedFileHold {
  readonly id: string;
  readonly change: FileHold["change"];
  readonly proposedBy: string;
  readonly proposedAt: string;
  /** Whether the person reading asked for it (they may withdraw it). */
  readonly own: boolean;
  /** Whether the person reading may approve or reject it. */
  readonly mayDecide: boolean;
  /**
   * Whether the person reading may remove the file at once (S-112 item 4):
   * a waiting upload was never public, so removing it ends its hold;
   * `records.edit` at the asset removes anyone's, a Scanner only their own.
   * False for a waiting removal.
   */
  readonly mayRemove: boolean;
}

/** One page of the waiting file changes (S-112, as the proposals list pages, S-086 item 2). */
export interface FileHoldPage {
  readonly holds: readonly (WaitingFileHold & {
    readonly own: boolean;
    readonly mayDecide: boolean;
  })[];
  /** The last hold read: ask again with it as `after` for more; null when the list is done. */
  readonly next: string | null;
}

/** The most waiting file changes one page shows. */
export const FILE_HOLD_PAGE = 50;
/** The most batches of `MAX_FILE_HOLD_LIST` holds one page reads. */
const FILE_HOLD_BATCHES_READ = 5;

/** What a decision on a held file change answers. */
export interface DecidedFileHold {
  readonly hold: FileHold;
  /** Whether the file is still on its asset after the decision. */
  readonly fileKept: boolean;
}

export type { FileHold, WaitingFileHold };

export interface RemoveFileOptions {
  /** The asset's version (`If-Match`). */
  readonly expectedVersion: number;
}

/** What a sweep removed. */
export interface FileSweep {
  /** Temporary files older than an upload may take (a crash, a stuck upload). */
  readonly incoming: number;
  /**
   * Stored copies no row names any more and not removed within the grace
   * period (removed files, a failed COMMIT).
   */
  readonly contents: number;
  /** Entries at content paths that aren't regular files: left alone, to be looked at. */
  readonly skipped: number;
  /**
   * Copies no row names that this database has no record of at all (another
   * install's, or files attached after this database was copied): kept.
   */
  readonly unknown: number;
  /** Organizations (or the temporary files) whose sweep failed; the others went on. */
  readonly failed: number;
  /** True when the folder isn't bound to this database: nothing was swept. */
  readonly unbound: boolean;
  /**
   * Why a bound store wasn't swept: the marker is gone or names another
   * install (`marker_changed`), or names another database, as after a
   * restore or a copy (`database_changed`).
   */
  readonly halted?: "marker_changed" | "database_changed";
}

/**
 * A file's virus scan as the admin shows it (S-040, D-113): its content's
 * stored state; `not_scanned` when no scanner is set up (and it isn't clean
 * or infected); with a scanner, `not_yet_scanned` for content stored before
 * scanning was turned on and not scanned yet (served meanwhile), and
 * `too_large_to_scan` for such content, or a clean one, larger than the
 * scanner takes (served, never scanned: D-113).
 */
export type FileScanState =
  | "pending"
  | "not_yet_scanned"
  | "too_large_to_scan"
  | "clean"
  | "infected"
  | "failed"
  | "not_scanned";

/** A file as `listFiles` lists it: the row and its content's scan. */
export type ListedFile = StoredFile & {
  readonly scan: FileScanState;
  /** Whether a scan of it is queued to run (again) by itself: worth asking again later. */
  readonly scanQueued: boolean;
  /** Its change waiting for approval, if one does (S-082, D-181). */
  readonly hold?: ListedFileHold;
  /** See `scanStalled`: nothing here will scan it, so asking again later is no use. */
  readonly scanStalled: boolean;
  /**
   * Its content kept from the person under the NAGPRA mark (T-171b3b,
   * D-605): listed, but every read of it refused (`nagpra_restricted`).
   */
  readonly nagpraKept?: true;
};

/** Virus scanning as System settings shows it, for the session's organization. */
export interface FileScanStatus {
  /** Whether a scanner is set up on this server. */
  readonly scanning: boolean;
  readonly counts: ScanCounts;
}

/** A false positive to release (S-040a, D-124). */
export interface QuarantineRelease {
  /** The content's SHA-256. */
  readonly sha256: unknown;
  /** The signature the system manager saw (a newer verdict isn't released). */
  readonly signature: unknown;
  /** Why it is a false positive: kept in `file_scan_events`. */
  readonly reason: unknown;
}

/**
 * Whether a content waits for a scan that this server will never run
 * (S-084): released from quarantine, not found clean since, and no scanner
 * set up here. It is refused like any released content (`shownScanState`
 * answers `pending` or `failed`), but nothing is scanning it, so the list
 * says so and isn't worth reading again on a timer.
 */
export function scanStalled(scanning: boolean, stored: StoredScan | undefined): boolean {
  return (
    !scanning &&
    stored?.released === true &&
    stored.state !== "clean" &&
    stored.state !== "infected"
  );
}

/** The scan state shown for a content's stored result. */
export function shownScanState(
  scanning: boolean,
  stored: StoredScan | undefined,
  /** The file's size and the scanner's limit: a clean file larger than it is too large to scan. */
  size?: { readonly bytes: number; readonly scanLimit: number },
): FileScanState {
  if (stored?.state === "infected") return "infected";
  if (
    scanning &&
    stored !== undefined &&
    (stored.state === "clean" || stored.state === "unscanned") &&
    ((stored.failure === "too_large" && stored.nextAttemptAt === null) ||
      (stored.state === "clean" && size !== undefined && size.bytes > size.scanLimit))
  ) {
    return "too_large_to_scan";
  }
  if (stored?.state === "clean") return "clean";
  // Released from quarantine and not found clean since (S-040a): never
  // read, also with no scanner, where pending and failed are otherwise
  // "not scanned" and served.
  if (stored?.released === true) return stored.state === "failed" ? "failed" : "pending";
  if (!scanning) return "not_scanned";
  // No row: stored before scanning was on (every upload with it on makes one).
  if (stored === undefined || stored.state === "unscanned") return "not_yet_scanned";
  return stored.state;
}

/** Why a file is read: to download it (any type), or to show it in the browser. */
export type FileUse = "download" | "view";

/**
 * Why a record's file is read: `FileUse`, or to play a recording in the
 * browser (T-141a, D-356), only one of `PLAY_TYPES`.
 */
export type RecordFileUse = FileUse | "play";

/**
 * The recordings a browser plays itself (T-141a, D-356), by sniffed type:
 * MP3, M4A and MP4, WebM (sniffed as `video/webm`, audio-only too), WAV
 * and FLAC. Nothing is converted on the
 * server; whether the codecs inside play everywhere is T-141b's check. Ogg
 * is sniffed as `application/ogg` (audio or video can't be told from its
 * first bytes), so it waits for T-141b's reader too.
 */
export const PLAY_TYPES: ReadonlySet<string> = new Set([
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/flac",
  "video/mp4",
  "video/webm",
]);

export interface FileContent {
  readonly file: StoredFile;
  /**
   * Opens a stream of the stored copy, or of one slice of it for a played
   * recording's byte range (T-141a); called only when the reply goes out.
   */
  readonly open: ContentOpener;
}

/** The largest file a thumbnail is made from (100 MiB): the decoder process reads it whole. */
export const MAX_THUMBNAIL_SOURCE_BYTES = THUMBNAIL_SOURCE_MAX_BYTES;

/**
 * The cache "size" a capped public copy is kept under, beside the
 * thumbnails (T-158c): `cap` and the largest side, so one content has a copy
 * per cap (and per recipe, by the thumbnail key).
 */
export function cappedCopySize(largestSide: number): string {
  return `cap${String(largestSide)}`;
}

/** The largest side a capped copy's cache size names (T-158c); `undefined` for any other. */
export function cappedCopySide(size: string): number | undefined {
  const match = /^cap([0-9]{3,5})$/.exec(size);
  if (match === null) return undefined;
  const side = Number(match[1]);
  return side >= 200 && side <= 30_000 ? side : undefined;
}

/** How much of a file's start is read to find an image's size before showing it (1 MiB). */
export const VIEW_HEADER_BYTES = 1024 * 1024;

/** The largest GIF shown inline (16 MiB): read whole to find every frame's extent. */
export const VIEW_GIF_BYTES = 16 * 1024 * 1024;

/**
 * Server-side thumbnails are on (T-072, D-097): every decode runs in a
 * child process with a hard memory cap (thumbnails.ts). Turned off,
 * `fileThumbnail` answers `no_thumbnail` for every file and no decoder
 * process is ever started.
 */
export const THUMBNAILS_ENABLED = true;

/** How long a thumbnail that took too long is left before it is tried again (24 hours). */
export const THUMBNAIL_RETRY_MS = 24 * 3600 * 1000;

/** Thumbnails made at once (each holds its file and its decode's memory). */
export const THUMBNAILS_AT_ONCE = 2;

/** Thumbnails an organization may have made (not from the cache) per minute. */
export const THUMBNAILS_PER_MINUTE = 6;

/**
 * Thumbnails one organization may have made in a row while another was
 * turned away for want of a slot (review 2 of T-072: round the
 * organizations), and how long such a turning away counts.
 */
export const THUMBNAILS_IN_A_ROW = 3;
const WAITING_MS = 30_000;

export interface ThumbnailOptions {
  /** Only from the cache (HEAD): `not_cached` when nothing is cached. */
  readonly cacheOnly?: boolean;
  /**
   * A recipe to show in place of the file's own (S-437c): the adjustment
   * screen's preview before saving. Cached under its own key like any
   * recipe's, so saving it then shows the same thumbnail at once. The
   * caller checks the person may adjust the file.
   */
  readonly preview?: ImageAdjustment;
}

export type { PurgeProblem };

/**
 * Why a bound folder isn't fully this database's (`bindFileStore`): another
 * database moved its lease, or this one was restored or copied
 * (`files_shared_or_restored`); the epoch is ours but the marker names
 * another identity (`files_identity_changed`: a pg_upgrade, a move, or a
 * logical copy: only an adopt goes on); this role can't read the cluster's
 * identity (`files_identity_unknown`: the purge never runs); or another
 * server held the lease lock (`files_lease_busy`: the hourly renewal tries
 * again).
 */
export type FileStoreWarning =
  | "files_shared_or_restored"
  | "files_identity_changed"
  | "files_identity_unknown"
  | "files_lease_busy";

/** Why the files folder can't be used with this database (`bindFileStore`). */
export type FileStoreProblem = "no_store" | "other_install" | "marker_missing" | "not_empty";

/** The largest side of `fileLargeImage`, in pixels. */
export const LARGE_IMAGE_SIDE = 2_000;

export interface FileOperations {
  /** Asked before an upload is read; see the module header. */
  mayAttachFile(
    context: ServiceContext,
    recordId: RecordId,
    check: AttachCheck,
  ): Promise<ServiceResult<{ readonly maxFileBytes: number; readonly usedBytes: number }>>;
  /** Attaches received bytes to the asset; always discards the temporary file. */
  attachFile(
    context: ServiceContext,
    recordId: RecordId,
    received: ReceivedFile,
    options: AttachOptions,
  ): Promise<ServiceResult<AttachedFile>>;
  /**
   * Removes one file from an asset: the same rule as attaching (the edit
   * permission where the asset is, `If-Match`). The copy on disk stays;
   * the removal logs its time, and only the purge may free it later (S-052).
   * While the approval step is on, a public file of a published asset isn't
   * removed: the removal is asked for (`removed: false`, with its hold) and
   * happens when approved; `already_pending` if one already waits (S-082).
   * A file whose own attach still waits was never public and is removed at
   * once (its hold ends `withdrawn`).
   */
  removeFile(
    context: ServiceContext,
    recordId: RecordId,
    fileId: string,
    options: RemoveFileOptions,
  ): Promise<ServiceResult<RemovedFile>>;
  /**
   * The files a restored record may take back (S-582, D-591): removed from
   * it in the days before the deletion its restore undid, their copies not
   * purged. For those who may attach files to it.
   */
  listReturnableFiles(
    context: ServiceContext,
    recordId: RecordId,
  ): Promise<ServiceResult<readonly ReturnableFileView[]>>;
  /**
   * Attaches again some of those files (by the removed row's ID), from their
   * copies still on disk (one in the trash put back first), as the person
   * attaching them, at `expectedVersion` of the asset: each with its old
   * name and type, scanned as any attach, counted against the
   * organization's total. A copy found gone is reported in `gone`.
   */
  returnRemovedFiles(
    context: ServiceContext,
    recordId: RecordId,
    options: { readonly fileIds: unknown; readonly expectedVersion: number },
  ): Promise<ServiceResult<ReturnedFiles>>;
  /**
   * The organization's waiting file changes (S-082, D-181) on assets the
   * person may edit or publish, oldest first, each with whether they may
   * decide it.
   */
  listFileHolds(
    context: ServiceContext,
    options?: { readonly after?: unknown },
  ): Promise<ServiceResult<FileHoldPage>>;
  /**
   * Approves a waiting file change: a held attach becomes public (once it
   * scans clean), a held removal takes the file off its asset. Needs the
   * publish permission for the asset. `unknown_hold` for one that doesn't
   * exist or whose asset the person can't see; `not_pending` once decided.
   */
  approveFileHold(context: ServiceContext, holdId: string): Promise<ServiceResult<DecidedFileHold>>;
  /**
   * Rejects a waiting file change (the publish permission): a held attach
   * is taken off the asset, a held removal leaves the file where it is.
   */
  rejectFileHold(context: ServiceContext, holdId: string): Promise<ServiceResult<DecidedFileHold>>;
  /** Takes back one's own waiting file change, as a rejection would end it. */
  withdrawFileHold(
    context: ServiceContext,
    holdId: string,
  ): Promise<ServiceResult<DecidedFileHold>>;
  /**
   * A job, not a person's operation (no context): removes temporary files
   * older than `incomingMaxAgeMs` in this database's organizations; never a
   * stored copy, and never the purge's trash. Run at startup and on a timer.
   */
  sweepFiles(incomingMaxAgeMs: number): Promise<FileSweep>;
  /**
   * One file's bytes (M-003): to download, for anyone who may view the
   * asset; to view, only a JPEG, PNG, GIF or WebP (sniffed) whose header
   * gives a size within `VIEW_LIMITS` (else `not_viewable`); to play, only
   * one of `PLAY_TYPES` (sniffed; else `not_playable`, T-141a).
   */
  fileContent(
    context: ServiceContext,
    recordId: RecordId,
    fileId: string,
    use: RecordFileUse,
  ): Promise<ServiceResult<FileContent>>;
  /**
   * A thumbnail of one file (M-003): JPEG bytes fitting the size's box,
   * from the cache or made now. `no_thumbnail` for a file it can't or won't
   * be made of (not a JPEG, PNG or GIF, too large, broken, a bomb); `busy`
   * when too many are being made.
   */
  fileThumbnail(
    context: ServiceContext,
    recordId: RecordId,
    fileId: string,
    size: ThumbnailSize,
    options?: ThumbnailOptions,
  ): Promise<ServiceResult<{ readonly jpeg: Uint8Array }>>;
  /**
   * One image file made again as a JPEG of at most `LARGE_IMAGE_SIDE` pixels
   * a side (T-176b2), for a reader outside Oculus: enough to study, and
   * without what the original carries inside it (the camera, the place, the
   * day). The same checks as any read; the decoder's own queue and limits.
   * `side`: another largest side (T-217: handwriting is sent out larger).
   */
  fileLargeImage(
    context: ServiceContext,
    recordId: RecordId,
    fileId: string,
    side?: number,
  ): Promise<ServiceResult<{ readonly jpeg: Uint8Array }>>;
  /**
   * Ties the files folder to this database (review B1): the first time, an
   * empty folder gets a new install ID, in the database and in the folder's
   * marker file; afterwards the two must agree. Refused for a folder with
   * another install's marker, a folder without the marker this database
   * expects, and a folder with anything in it but no marker. Until it
   * succeeds the sweep deletes nothing.
   *
   * `renewAfterMs`: leave the lease as it is when it was moved on less than
   * this long ago (S-1442, for a process that answers one request), or when
   * the folder is known already to be shared; then `current`.
   */
  bindFileStore(options?: {
    readonly renewAfterMs?: number;
  }): Promise<
    | { readonly ok: true; readonly warning?: FileStoreWarning; readonly current?: true }
    | { readonly ok: false; readonly problem: FileStoreProblem }
  >;
  /**
   * Moves the folder's lease on (the admin server calls it every hour):
   * `false` when the folder's epoch isn't this database's any more, which
   * also leaves the marker naming an epoch no database holds.
   */
  renewFileLease(): Promise<boolean>;
  /**
   * The purge of removed files (S-052, file-purge.ts): one step of it under
   * the folder's lease, or with `apply: false` a dry run that changes
   * nothing. Not a person's operation: the caller checks who may (system
   * managers, with a recent sign-in, from the admin; the operator on the
   * command line).
   */
  purgeFiles(options: PurgeOptions): Promise<PurgeResult>;
  /**
   * `npm run files:adopt`: makes this database the folder's own again after
   * a restore or a copy: a new epoch, this database's identity in the
   * marker, and a `since` before which every file event counts as unknown
   * to a later purge. Deletes nothing and enables nothing that deletes.
   * Refused while the marker has changed within `ADOPT_QUIET_MS` (another
   * database still uses the folder).
   */
  adoptFileStore(options?: {
    /**
     * Only a folder whose marker names this same database, marked as shared
     * or not (S-3374): `identity_changed` otherwise, since this may be a copy
     * of the one that uses it. The admin's button and the background job ask
     * for this; the command on the server doesn't.
     */
    readonly sameDatabase?: boolean;
  }): Promise<
    | { readonly ok: true }
    | {
        readonly ok: false;
        readonly problem:
          "no_store" | "marker_missing" | "other_install" | "identity_changed" | "epoch_moving";
      }
  >;
  /**
   * The background job's own adopt (S-3374), for a folder marked as shared:
   * only when the mark was put on this same database's marker, the marker has
   * stood still as `adoptFileStore` asks, and nothing was adopted in the last
   * `REPAIR_AGAIN_MS`. A folder really shared is marked again by the other
   * database's next renewal, and then waits for a person. Deletes nothing.
   * `true` when it made the folder this database's own again.
   */
  repairFileStore(): Promise<boolean>;
  /** The asset's files (name, size, sniffed type, who and when, and each one's virus scan). */
  listFiles(
    context: ServiceContext,
    recordId: RecordId,
  ): Promise<ServiceResult<readonly ListedFile[]>>;
  /**
   * Virus scanning for System settings (S-040): whether a scanner is set
   * up, and the organization's contents by scan state. System managers only.
   */
  fileScanStatus(context: ServiceContext): Promise<ServiceResult<FileScanStatus>>;
  /**
   * Scans every clean and failed content of the organization again (after
   * the scanner's signatures were updated, say); infected ones stay
   * quarantined. System managers only; `scanning_off` without a scanner.
   */
  rescanFiles(context: ServiceContext): Promise<ServiceResult<{ readonly queued: number }>>;
  /**
   * The organization's quarantined contents, newest first, with the files
   * holding each (S-040a). System managers only.
   */
  listQuarantinedFiles(
    context: ServiceContext,
  ): Promise<ServiceResult<readonly QuarantinedContent[]>>;
  /**
   * Releases a quarantined content the scanner wrongly flagged (S-040a,
   * D-124): logged with the reason and who, then scanned afresh (not served
   * until clean; quarantined again if the scanner still finds something).
   * System managers only (the route asks for a recent sign-in);
   * `scanning_off` without a scanner, `not_quarantined` when it isn't (or
   * no longer) quarantined, `scan_changed` when the verdict isn't the one
   * the caller saw.
   */
  releaseQuarantinedFile(
    context: ServiceContext,
    release: QuarantineRelease,
  ): Promise<ServiceResult<{ readonly released: true }>>;
  /**
   * A job (no context): queues contents without a scan result and scans
   * what is due; resolves when the queue is idle. Nothing without a scanner.
   */
  scanQueuedFiles(): Promise<ScanPass>;
  /** Stops the scan queue (the server is closing), waiting for scans running now. */
  stopFileScans(): Promise<void>;
  /**
   * The largest upload taken (bytes): the store's cap, and while scanning
   * is on no more than the scanner takes. `undefined` without a store.
   */
  fileUploadLimit(): number | undefined;
  /**
   * Deed scans (T-066a, D-130): asked before an upload to an accession is
   * read. `donors.edit` for the organization's accessions (accessions.ts's
   * rule), the accession the organization's, the declared size within the
   * caps. Another organization's accession is `unknown_accession`.
   */
  mayAttachAccessionFile(
    context: ServiceContext,
    accessionId: string,
    check: { readonly declaredBytes?: number },
  ): Promise<ServiceResult<{ readonly maxFileBytes: number; readonly usedBytes: number }>>;
  /**
   * Attaches received bytes to an accession (a scanned deed, extra pages,
   * a letter): the same steps as `attachFile`, with the same file lock,
   * quota, virus scan and purge rules. It changes neither the accession nor
   * its deed status, and publishes nothing. Always discards the temporary file.
   */
  attachAccessionFile(
    context: ServiceContext,
    accessionId: string,
    received: ReceivedFile,
    options: {
      readonly name: string;
      readonly claimedType?: string;
      /** The uploader's session: refused `no_session` once it has ended (S-1680). */
      readonly sessionId?: string;
    },
  ): Promise<ServiceResult<{ readonly file: AccessionFile; readonly created: boolean }>>;
  /** Removes one file from an accession (`donors.edit`); the copy stays for the purge. */
  removeAccessionFile(
    context: ServiceContext,
    accessionId: string,
    fileId: string,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /** The accession's files, each with its virus scan (`donors.view`). */
  listAccessionFiles(
    context: ServiceContext,
    accessionId: string,
  ): Promise<ServiceResult<readonly ListedAccessionFile[]>>;
  /** One accession file's bytes, as `fileContent` (`donors.view`). */
  accessionFileContent(
    context: ServiceContext,
    accessionId: string,
    fileId: string,
    use: FileUse,
  ): Promise<ServiceResult<AccessionFileContent>>;
  /**
   * The item's "Deed of gift" panel: the accession that produced the
   * record, its deed status and its files. Only for someone who may read
   * the record and holds `donors.view`; `not_permitted` otherwise, and
   * `{ accession: null }` for a record no accession produced.
   */
  deedOfGift(context: ServiceContext, recordId: RecordId): Promise<ServiceResult<DeedOfGiftPanel>>;
  /**
   * The accession's deed changes from the change log (T-066c, D-134): each
   * status or signing-date change, who recorded it and when (`donors.view`).
   */
  deedHistory(
    context: ServiceContext,
    accessionId: string,
  ): Promise<ServiceResult<readonly DeedEvent[]>>;
  /**
   * The public deed form's files (T-067c2c1, D-158), as `system:deed-form`
   * only: whether one more file may be sent for this opening of the form
   * (`form.formKey`, its seal's SHA-256) to this file block, within the
   * per-form limits and the caps, and the largest it may be.
   */
  mayAddDeedFormFile(
    context: ServiceContext,
    form: DeedFormFileTarget,
    check: { readonly declaredBytes?: number },
  ): Promise<ServiceResult<{ readonly maxFileBytes: number; readonly usedBytes: number }>>;
  /**
   * Holds received bytes for the form as a donor's file: the same file
   * lock, quota, virus scan and purge rules as `attachAccessionFile`, and
   * only photos, PDFs and plain text (sniffed, D-158). The same content sent
   * twice to one block of one form is held once. Always discards the
   * temporary file.
   */
  addDeedFormFile(
    context: ServiceContext,
    form: DeedFormFileTarget,
    received: ReceivedFile,
    options: {
      readonly name: string;
      readonly claimedType?: string;
      readonly clientAddress?: string;
    },
  ): Promise<ServiceResult<{ readonly file: HeldDeedFormFile; readonly created: boolean }>>;
  /** The files held for this opening of a form (as `system:deed-form`), to show the donor. */
  heldDeedFormFiles(
    context: ServiceContext,
    formKey: string,
  ): Promise<ServiceResult<readonly HeldDeedFormFile[]>>;
  /** Takes one held file off a form before it is sent (as `system:deed-form`). */
  removeDeedFormFile(
    context: ServiceContext,
    formKey: string,
    fileId: string,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /**
   * Deletes held files whose form ran out unsent (older than
   * `DEED_FORM_FILE_HOLD_MS`), across organizations, each logged as removed
   * for the purge. Returns how many went.
   */
  expireDeedFormFiles(): Promise<number>;
  /** STAFF ONLY: the files sent with a signed form, each with its virus scan (`donors.view`). */
  listDeedSubmissionFiles(
    context: ServiceContext,
    submissionId: string,
  ): Promise<ServiceResult<readonly ListedDeedFormFile[]>>;
  /** STAFF ONLY: one of them, as `accessionFileContent` (`donors.view`). */
  deedSubmissionFileContent(
    context: ServiceContext,
    submissionId: string,
    fileId: string,
    use: FileUse,
  ): Promise<ServiceResult<{ readonly file: DeedFormFile; readonly open: () => Readable }>>;
  /**
   * NAGPRA consultation letters and files (T-171d2, D-635): asked before an
   * upload to a consultation is read. `nagpra.edit` for the document's site
   * (nagpra-documents.ts's rule), the tools on, within the caps.
   */
  mayAttachNagpraConsultationFile(
    context: ServiceContext,
    documentId: string,
    consultationId: string,
    check: { readonly declaredBytes?: number },
  ): Promise<ServiceResult<{ readonly maxFileBytes: number; readonly usedBytes: number }>>;
  /**
   * Keeps received bytes with a consultation (a letter, a proof of receipt,
   * an answer): the same file lock, quota, virus scan and purge rules as
   * `attachAccessionFile`; logged on the document. Always discards the
   * temporary file.
   */
  attachNagpraConsultationFile(
    context: ServiceContext,
    documentId: string,
    consultationId: string,
    received: ReceivedFile,
    options: {
      readonly name: string;
      readonly claimedType?: string;
      /** The uploader's session: refused `no_session` once it has ended (S-1680). */
      readonly sessionId?: string;
    },
  ): Promise<ServiceResult<{ readonly file: NagpraConsultationFile; readonly created: boolean }>>;
  /** Takes one file off a consultation (`nagpra.edit`); the copy stays for the purge. */
  removeNagpraConsultationFile(
    context: ServiceContext,
    documentId: string,
    consultationId: string,
    fileId: string,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /** STAFF ONLY: one consultation file's bytes, as `accessionFileContent` (`nagpra.view`). */
  nagpraConsultationFileContent(
    context: ServiceContext,
    documentId: string,
    consultationId: string,
    fileId: string,
    use: FileUse,
  ): Promise<
    ServiceResult<{ readonly file: NagpraConsultationFile; readonly open: () => Readable }>
  >;
}

/** Which form, and which of its file blocks, a donor's file is sent to. */
export interface DeedFormFileTarget {
  readonly siteId: string;
  readonly templateId: string;
  /** The SHA-256 of the form page's seal (one opening of the form). */
  readonly formKey: string;
  readonly blockId: string;
  /** A donor's link's secret, when the form was opened from one (T-067d1, D-160). */
  readonly link?: string;
}

/** A held file as the donor sees it again: its name, size and type, nothing else. */
export interface HeldDeedFormFile {
  readonly id: string;
  readonly blockId: string;
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
}

/** A donor's file as staff see it, with its virus scan. */
export type ListedDeedFormFile = DeedFormFile & {
  readonly scan: FileScanState;
  readonly scanQueued: boolean;
  readonly scanStalled: boolean;
};

/** At most this many files one opening of the form holds (D-158; core's per-block limit too). */
export const DEED_FORM_FILES_PER_FORM = 20;
/** At most this many bytes one opening of the form holds (D-158): 100 MiB. */
export const DEED_FORM_BYTES_PER_FORM = 100 * 1024 * 1024;
/** How long a held file waits for its form: the seal's life and an hour more (D-150, D-158). */
export const DEED_FORM_FILE_HOLD_MS = (DEED_FORM_LIMITS.maxFillHours + 1) * 3_600_000;

/** An accession's file as listed, with its virus scan. */
export type ListedAccessionFile = AccessionFile & {
  readonly scan: FileScanState;
  readonly scanQueued: boolean;
  readonly scanStalled: boolean;
};

export interface AccessionFileContent {
  readonly file: AccessionFile;
  readonly open: () => Readable;
}

/** What the item's "Deed of gift" panel shows (T-066a). */
export interface DeedOfGiftPanel {
  readonly accession: {
    readonly id: string;
    /** core's `DeedStatus`, as the accession holds it; null when it has none. */
    readonly deedStatus: string | null;
    /**
     * While the deed is signed: the day it was signed (if given), and who
     * recorded it as signed and when (T-066c), from the change log.
     */
    readonly signing: {
      readonly signedOn: string | null;
      readonly recordedBy: string;
      readonly recordedByName: string | null;
      readonly recordedAt: string;
    } | null;
    readonly files: readonly ListedAccessionFile[];
  } | null;
}

function listedHold(
  hold: FileHold | undefined,
  actor: string,
  mayDecide: boolean,
  mayEdit: boolean,
): { readonly hold?: ListedFileHold } {
  if (hold === undefined) return {};
  const own = hold.proposedBy === actor;
  return {
    hold: Object.freeze({
      id: hold.id,
      change: hold.change,
      proposedBy: hold.proposedBy,
      proposedAt: hold.proposedAt,
      own,
      mayDecide,
      mayRemove: hold.change === "attach" && (mayEdit || own),
    }),
  };
}

/**
 * Whether a file in this scan state may be read (D-113): with a scanner,
 * only `clean`; without one, anything but `infected`, which is never read.
 * One rule for every kind of stored file: an asset's, and an EAD import's
 * original kept in the files store (S-075). `path` is where the refusal
 * points.
 */
export function scanRefusalFor(
  state: FileScanState,
  stalled = false,
  path: (string | number)[] = ["fileId"],
): ServiceRefusal | undefined {
  // Released from quarantine, with no scanner here to scan it afresh
  // (S-084): the same codes, said as it is (nothing is scanning it).
  if (stalled && (state === "pending" || state === "failed")) {
    return refusal(
      [...path],
      state === "failed" ? "scan_failed" : "scan_pending",
      "This file was released from quarantine and hasn't been scanned since. No virus scanner is set up on this server, so it can't be opened until one is and finds it clean.",
    );
  }
  switch (state) {
    // Stored before scanning was on (not_yet_scanned): served until its
    // first scan (D-113).
    // too_large_to_scan: stored before scanning was on, or clean before
    // the scanner's limit was lowered: served, never scanned (D-113).
    case "clean":
    case "not_scanned":
    case "not_yet_scanned":
    case "too_large_to_scan":
      return undefined;
    case "infected":
      return refusal(
        [...path],
        "quarantined",
        "A virus was found in this file. It is quarantined and can't be opened.",
      );
    case "failed":
      return refusal(
        [...path],
        "scan_failed",
        "This file couldn't be scanned for viruses yet, so it can't be opened. It is tried again.",
      );
    default:
      return refusal(
        [...path],
        "scan_pending",
        "This file is being scanned for viruses. Try again in a moment.",
      );
  }
}

/** service.ts's `mayChange`: access, the row locked, the place checked. */
export type PlaceCheck = (
  tx: Queryable,
  who: { readonly organizationId: OrganizationId; readonly actor: string },
  recordId: RecordId,
  rowLock: "no_key_update" | "update" | "share",
  all: readonly Permission[],
  any?: (kind: string) => readonly Permission[],
) => Promise<
  { readonly ok: true; readonly place: RecordPlace; readonly checker: RecordAccess } | Refusal
>;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NO_STORE = refusal(["files"], "files_unavailable", "Files can't be stored on this server.");

/** How often a running server moves the folder's lease on: hourly (D-086). */
export const FILE_LEASE_RENEW_MS = 60 * 60_000;

/**
 * How long the marker must have stood still before `adoptFileStore`: three
 * renewals, so a server still using the folder has surely shown itself.
 */
export const ADOPT_QUIET_MS = 3 * FILE_LEASE_RENEW_MS;

/** After an adopt, how long until `repairFileStore` may do another: a second one needs a person. */
export const REPAIR_AGAIN_MS = 30 * 24 * 60 * 60_000;

/** A marker, waiting briefly while another server is writing one (its temporary file exists). */
async function markerSettled(store: FileStore): Promise<StoreMarker | undefined> {
  for (let i = 0; i < 30; i++) {
    const marker = await store.readMarker();
    if (marker !== undefined || !(await store.markerInProgress())) return marker;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return store.readMarker();
}

/** `read`'s first defined answer within about three seconds, or `undefined`. */
async function waitFor<T>(read: () => Promise<T | undefined>): Promise<T | undefined> {
  for (let i = 0; i < 30; i++) {
    const value = await read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return undefined;
}

/** What a renewal found (`renewLease`). */
type LeaseState = "held" | "identity_changed" | "identity_unknown" | "shared";

const LEASE_WARNINGS: Readonly<Record<Exclude<LeaseState, "held">, FileStoreWarning>> = {
  identity_changed: "files_identity_changed",
  identity_unknown: "files_identity_unknown",
  shared: "files_shared_or_restored",
};

export function fileOperations(
  db: Database,
  run: Runner,
  mayChange: PlaceCheck,
  store: FileStore | undefined,
  clock: () => Date,
  thumbnails?: ThumbnailRenderer,
  thumbnailLimits: {
    readonly atOnce?: number;
    readonly perMinute?: number;
    readonly inARow?: number;
  } = {},
  thumbnailsEnabled: boolean = THUMBNAILS_ENABLED,
  scans?: FileScanQueue,
  /** Where a warning goes (the service's `onError`): a code, never a path or name. */
  warn: (code: string) => void = () => undefined,
  /**
   * Who may change what the public sees of a record (the service's
   * `mayChangePublicOutput` for a publish): `undefined` when the actor may.
   * It looks the record up and locks its row itself, so it is asked before
   * any other lock. Without it nobody may decide a held file change.
   */
  mayPublish: (
    tx: Queryable,
    who: Parameters<PlaceCheck>[1],
    recordId: RecordId,
  ) => Promise<ServiceRefusal | undefined> = () =>
    Promise.resolve(refusal([], "not_permitted", "You don't have permission to do this.")),
): FileOperations {
  const scanning = scans !== undefined && store !== undefined;
  /** The largest upload taken: the store's cap, and the scanner's while scanning is on. */
  const uploadLimit = (): number | undefined =>
    store === undefined
      ? undefined
      : scanning
        ? Math.min(store.maxFileBytes, scans.maxBytes)
        : store.maxFileBytes;
  /** An upload the scanner couldn't take (S-040 review S1): refused before it is kept. */
  const tooLargeToScan = (): ServiceRefusal =>
    refusal(
      ["files"],
      "too_large_to_scan",
      "The file is larger than the virus scanner takes, so it couldn't be scanned or downloaded.",
    );
  /**
   * A touch the file system wouldn't let change the copy's time: the attach
   * still succeeds, the event says so (the purge then never takes the
   * content), and a warning is logged.
   */
  const untouchable = (touched: "touched" | "missing" | "unchanged"): boolean => {
    if (touched !== "unchanged") return false;
    warn("copy_time_unchanged");
    return true;
  };
  /** A `user:<id>` actor's user ID, for the change log; null for any other. */
  const userOf = (actor: string): UserId | null =>
    actor.startsWith("user:") && isUserId(actor.slice(5)) ? (actor.slice(5) as UserId) : null;
  const atOnce = thumbnailLimits.atOnce ?? THUMBNAILS_AT_ONCE;
  const perMinute = thumbnailLimits.perMinute ?? THUMBNAILS_PER_MINUTE;
  let renderer = thumbnails;
  /** Thumbnails being made now, by organization, content and size: asked twice, made once. */
  const making = new Map<string, Promise<ServiceResult<{ readonly jpeg: Uint8Array }>>>();
  /** Thumbnails being made now (all organizations), and the organizations making one. */
  let makingNow = 0;
  const makingFor = new Set<string>();
  /** Organizations turned away for want of a slot, and when; the one served last, and how often. */
  const waiting = new Map<string, number>();
  let streakFor: string | undefined;
  let streak = 0;
  const inARow = thumbnailLimits.inARow ?? THUMBNAILS_IN_A_ROW;
  /** Each organization's thumbnails made in the current minute (a fixed window). */
  const budgets = new Map<string, { minute: number; used: number }>();
  const takeBudget = (organizationId: string): boolean => {
    const minute = Math.floor(clock().getTime() / 60_000);
    const entry = budgets.get(organizationId);
    if (entry?.minute !== minute) {
      if (budgets.size > 10_000) budgets.clear();
      budgets.set(organizationId, { minute, used: 1 });
      return true;
    }
    if (entry.used >= perMinute) return false;
    entry.used++;
    return true;
  };
  const busy = (): ServiceRefusal =>
    refusal(["files"], "busy", "Too many thumbnails are being made. Try again.");

  /** The file as the person may read it: the asset visible to them, the file its own. */
  async function readable(
    context: ServiceContext,
    operation: string,
    recordId: RecordId,
    fileId: string,
  ): Promise<
    ServiceResult<{
      readonly file: StoredFile;
      readonly organizationId: OrganizationId;
      /** The file's recipe (S-437b3, D-430), read for its thumbnails only. */
      readonly adjust?: ImageAdjustment;
    }>
  > {
    return run(operation, context, async (tx, who) => {
      if (!isRecordId(recordId)) {
        return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
      }
      const allowed = await mayChange(tx, who, recordId, "share", []);
      if (!allowed.ok) return allowed;
      const file = await storedFileById(tx, who.organizationId, recordId, fileId);
      if (file === undefined) {
        return refusal(["fileId"], "unknown_file", "The record has no such file.");
      }
      // A marked record's files, only for `nagpra.view` (T-171b3b, D-605).
      if (
        await nagpraKeepsFiles(
          tx,
          who.organizationId,
          recordId,
          nagpraViewer(allowed.checker, recordId, allowed.place),
        )
      ) {
        return nagpraKept();
      }
      // Only after the person may see the file: its scan (S-040, D-113).
      const stored = await scanState(tx, who.organizationId, file.sha256);
      const unscanned = scanRefusal(
        shownScanState(
          scanning,
          stored,
          scans === undefined ? undefined : { bytes: file.size, scanLimit: scans.maxBytes },
        ),
        scanStalled(scanning, stored),
      );
      if (unscanned !== undefined) return unscanned;
      const adjust =
        operation === "fileThumbnail"
          ? (await readImageAdjustments(tx, who.organizationId, recordId)).get(file.id)?.adjust
          : undefined;
      return {
        ok: true,
        value: {
          file,
          organizationId: who.organizationId,
          ...(adjust === undefined ? {} : { adjust }),
        },
      };
    });
  }

  const scanRefusal = scanRefusalFor;

  const missingCopy = (): ServiceRefusal =>
    refusal(["files"], "internal_error", "The file's stored copy can't be read.");
  const noThumbnail = (): ServiceRefusal =>
    refusal(["fileId"], "no_thumbnail", "No thumbnail can be made of this file.");
  const notHere = (): ServiceRefusal =>
    refusal(
      ["fileId"],
      "thumbnail_not_here",
      "This image is too large to preview on this host (T-111f).",
    );
  /**
   * The asset as the person may attach to it, under its row lock: visible,
   * editable by them, a digital asset, at the version they saw.
   */
  async function attachable(
    tx: Queryable,
    who: Parameters<PlaceCheck>[1],
    recordId: RecordId,
    expectedVersion: number,
  ): Promise<ServiceRefusal | undefined> {
    const checked = await placeFor(tx, who, recordId, expectedVersion);
    return checked.ok ? undefined : checked;
  }

  /**
   * The files a restored asset may take back (S-582), each with the ID it
   * would be attached under: without `records.edit` (a Scanner, who has
   * `media.attach` alone) only those the person attached themselves, as
   * `removeFile` lets them remove only those (review).
   */
  async function returnable(
    tx: Queryable,
    who: Parameters<PlaceCheck>[1],
    recordId: RecordId,
    allowed: { readonly place: RecordPlace; readonly checker: RecordAccess },
  ): Promise<readonly ReturnableFile[]> {
    const { returnableFiles } = await import("@oculus/db/on-demand");
    const files = await returnableFiles(tx, who.organizationId, recordId);
    const editor = await showsEdit(allowed, recordId);
    return files.filter((f) => editor || f.createdBy === who.actor);
  }

  /** The SHA-256 of a stored copy of `size` bytes, or undefined when it can't be read whole. */
  async function hashOfCopy(
    organizationId: OrganizationId,
    sha256: string,
    size: number,
  ): Promise<string | undefined> {
    if (store === undefined) return undefined;
    const opener = await store.openContent(organizationId, sha256, size).catch(() => undefined);
    if (opener === undefined) return undefined;
    try {
      const hash = createHash("sha256");
      for await (const chunk of opener()) hash.update(chunk as Uint8Array);
      return hash.digest("hex");
    } catch {
      return undefined;
    }
  }

  /**
   * `too_many_files` when `more` files would be more than the asset lists
   * (S-1713): a file past the list could be neither seen nor removed.
   * Counted under the organization's file lock before a row is added.
   */
  async function fullAsset(
    tx: Queryable,
    organizationId: OrganizationId,
    recordId: RecordId,
    more = 1,
  ): Promise<ServiceRefusal | undefined> {
    if ((await countStoredFiles(tx, organizationId, recordId)) + more <= MAX_FILES_PER_LIST) {
      return undefined;
    }
    return refusal(
      ["files"],
      "too_many_files",
      `One digital item keeps at most ${MAX_FILES_PER_LIST.toLocaleString("en-US")} files. Put the rest on another one.`,
    );
  }

  /** `attachable`, answering the place and checker when allowed. */
  async function placeFor(
    tx: Queryable,
    who: Parameters<PlaceCheck>[1],
    recordId: RecordId,
    expectedVersion: number,
  ): Promise<
    | { readonly ok: true; readonly place: RecordPlace; readonly checker: RecordAccess }
    | ServiceRefusal
  > {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    if (
      !Number.isInteger(expectedVersion) ||
      expectedVersion < 1 ||
      expectedVersion >= 2 ** 31 - 1
    ) {
      return refusal(["options", "expectedVersion"], "invalid_version", "Not a version number.");
    }
    // The edit rule (records.edit, or media.attach for an asset), checked
    // where the record is, under a FOR SHARE row lock until COMMIT.
    const allowed = await mayChange(tx, who, recordId, "share", [], editPermissions);
    if (!allowed.ok) return allowed;
    if (allowed.place.kind !== "digital_asset") {
      return refusal(["recordId"], "not_an_asset", "Files are attached to digital assets only.");
    }
    if (allowed.place.version !== expectedVersion) {
      const conflict = await versionConflict(tx, who.organizationId, recordId, expectedVersion);
      return {
        ok: false,
        issues: [
          issue(
            ["options", "expectedVersion"],
            "version_conflict",
            `The record was saved by someone else since version ${String(expectedVersion)}; it is now at version ${String(allowed.place.version)}. Read it again.`,
          ),
        ],
        ...(conflict === undefined ? {} : { conflict }),
      };
    }
    return allowed;
  }

  // ---- Deed scans kept with their accession (T-066a, D-130) ----

  const unknownAccession = (): ServiceRefusal =>
    refusal(["accessionId"], "unknown_accession", "There is no such accession here.");
  const unknownAccessionFile = (): ServiceRefusal =>
    refusal(["fileId"], "unknown_file", "The accession has no such file.");
  // NAGPRA consultation letters and files (T-171d2).
  const unknownConsultationFile = (): ServiceRefusal =>
    refusal(["fileId"], "unknown_file", "The consultation has no such file.");
  const tooManyConsultationFiles = (max: number): ServiceRefusal =>
    refusal(["files"], "too_many_files", `A consultation keeps at most ${String(max)} files.`);

  /**
   * The person may work with this accession (`permission`, the donor
   * register's rule, D-148: a system manager, or a whole-catalog grant
   * holding it on a site the accession is connected to) and the accession is
   * the organization's. Checked in
   * this order, so someone without the permission learns nothing of which
   * accessions exist; another organization's is the same `unknown_accession`
   * as a missing or malformed one. For `donors.edit` (an upload or a
   * removal) the accession's row is held `FOR SHARE` until the transaction
   * ends (S-095a), so a save that disconnects it from the person's sites
   * can't land while the change waits on the file lock. Accession saves
   * take only that row (`FOR UPDATE`) and never the file lock, so the
   * order can't deadlock.
   */
  async function accessionAllowed(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    accessionId: string,
    permission: "donors.view" | "donors.edit",
  ): Promise<ServiceRefusal | undefined> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!holdsDonorPermission(access.value, permission)) return notPermitted();
    if (!isRecordId(accessionId)) return unknownAccession();
    const stored = await readStoredAccession(
      tx,
      who.organizationId,
      accessionId,
      permission === "donors.edit" ? { lock: "share" } : {},
    );
    if (stored === undefined) return unknownAccession();
    // Only an accession connected to the person's sites (S-059b, D-148;
    // John, Q-13: deed scans follow the donor register's rule).
    const sites = donorSites(access.value, permission);
    if (!(await accessionConnected(tx, who.organizationId, sites, stored.definition))) {
      return unknownAccession();
    }
    return undefined;
  }

  /**
   * The public form's file target, as `system:deed-form` only (T-067c2c1):
   * an approved, offered, online form (as `submitDeedForm` takes) and one of
   * its file blocks a donor sees; `undefined` when it may be sent to.
   */
  async function deedFormTarget(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    form: DeedFormFileTarget,
  ): Promise<ServiceRefusal | undefined> {
    if (who.actor !== DEED_FORM_ACTOR) return notPermitted();
    // Checked as it comes, whatever the type says: the route builds it from a request.
    if (!isFormKey((form as Partial<DeedFormFileTarget> | null)?.formKey)) {
      return refusal(["formKey"], "invalid_form", "This form can't take files.");
    }
    const notOffered = refusal(
      ["templateId"],
      "unknown_deed_template",
      "This form isn't offered here.",
    );
    if (!isRecordId(form.siteId) || !isRecordId(form.templateId)) return notOffered;
    // A form opened from a donor's link takes files for the link's template (D-160).
    const source =
      form.link === undefined
        ? await readDeedFormSource(tx, who.organizationId, form.siteId as never, form.templateId)
        : isLinkToken(form.link)
          ? await readLinkedDeedFormSource(
              tx,
              who.organizationId,
              form.siteId,
              linkTokenHash(form.link),
            )
          : undefined;
    if (source?.templateId !== form.templateId) return notOffered;
    const template = validateDeedTemplate(source.definition);
    if (!template.ok || template.value.paperOnly === true) return notOffered;
    const block = template.value.sections
      .filter((section) => section.staffOnly !== true)
      .flatMap((section) => section.blocks)
      .find((b) => b.id === form.blockId && b.type === "file");
    if (block === undefined) {
      return refusal(["blockId"], "unknown_block", "This form asks for no such file.");
    }
    return undefined;
  }

  /** Whether one more file of `bytes` fits the form's held files (D-158). */
  function heldFormRoom(
    count: number,
    heldBytes: number,
    bytes: number,
  ): ServiceRefusal | undefined {
    if (count >= DEED_FORM_FILES_PER_FORM) {
      return refusal(
        ["files"],
        "too_many_files",
        `A form takes at most ${String(DEED_FORM_FILES_PER_FORM)} files.`,
      );
    }
    if (heldBytes + bytes > DEED_FORM_BYTES_PER_FORM) {
      return refusal(
        ["files"],
        "form_files_too_large",
        "The files sent with one form can be 100 MB in all.",
      );
    }
    return undefined;
  }

  function donorFileTooLarge(): ServiceRefusal {
    return refusal(["files"], "file_too_large", "Each file can be at most 25 MB.");
  }

  function heldView(file: DeedFormFile): HeldDeedFormFile {
    return Object.freeze({
      id: file.id,
      blockId: file.blockId,
      name: file.name,
      size: file.size,
      mediaType: file.mediaType,
    });
  }

  /** A held file gone: logged as removed with the copy's time, for the purge (S-052). */
  async function logDonorFileRemoved(
    tx: Queryable,
    organizationId: OrganizationId,
    file: DeedFormFile,
    actor: string,
  ): Promise<void> {
    const stamp = await store?.copyStamp(organizationId, file.sha256);
    const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
    await insertDeedFormFileEvent(tx, organizationId, "removed", file, actor, mtime);
  }

  /** Staff who may see donors (`donors.view`, D-036). */
  async function donorStaff(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
  ): Promise<ServiceRefusal | undefined> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!holdsDonorPermission(access.value, "donors.view")) return notPermitted();
    return undefined;
  }

  /** Lists files with their scans, as `listFiles` does. */
  async function withScans<F extends { readonly sha256: string; readonly size: number }>(
    tx: Queryable,
    organizationId: OrganizationId,
    files: readonly F[],
  ): Promise<
    readonly (F & {
      readonly scan: FileScanState;
      readonly scanQueued: boolean;
      readonly scanStalled: boolean;
    })[]
  > {
    const results = await scanStates(
      tx,
      organizationId,
      files.map((f) => f.sha256),
    );
    return Object.freeze(
      files.map((f) => {
        const stored = results.get(f.sha256);
        return Object.freeze({
          ...f,
          scan: shownScanState(
            scanning,
            stored,
            scans === undefined ? undefined : { bytes: f.size, scanLimit: scans.maxBytes },
          ),
          scanQueued: scanning && stored?.nextAttemptAt !== null,
          scanStalled: scanStalled(scanning, stored),
        });
      }),
    );
  }

  /** The binding row and the first epoch, together. */
  async function firstBinding(storeId: string, epoch: string, identity: string): Promise<string> {
    return db.transaction(async (tx) => {
      await lockFileStoreLease(tx);
      const held = await insertFileStoreBinding(tx, storeId);
      if (held === storeId && (await readFileStoreLease(tx)) === undefined) {
        await insertFileStoreEpoch(tx, epoch, "bind", identity);
      }
      return held;
    });
  }

  /** A marker poisoned by a lease found moved: its database line says so. */
  const POISONED = "poisoned:";

  /**
   * The lease (D-086, fourth review; S-052 second review). Under the
   * folder's lease lock: if the marker's epoch is this database's current
   * one and it names this database's identity, a new epoch is committed
   * here and then put in the marker: `held` (or `identity_unknown` when the
   * identity is only `-:<oid>`: the purge never runs). If it names another
   * identity, nothing is written: `identity_changed`. Otherwise (another
   * database uses the folder, or this one was restored or copied) nothing
   * here changes, and the marker is poisoned once (an epoch no database
   * holds, its database line `poisoned:…`), never again while it stays so,
   * so an adopt can find it quiet; everything in the trash goes back;
   * `shared`. A mismatch is looked at again twice a second apart first.
   * Errors reading the marker or the database are thrown, never taken as a
   * mismatch.
   */
  async function renewLease(): Promise<LeaseState> {
    if (store === undefined) return "shared";
    const bound = store.boundTo();
    if (bound === undefined) return "shared";
    const identity = await databaseIdentity(db);
    for (let attempt = 0; attempt < 3; attempt++) {
      const epoch = randomUUID();
      const renewed = await store.withLeaseLock(async (held) => {
        // Still this holder's (not paused past it) before anything is written.
        if (!(await held())) throw new LeaseLockBusy();
        const moved = await db.transaction(async (tx) => {
          await lockFileStoreLease(tx);
          const marker = await store.readMarker();
          const lease = await readFileStoreLease(tx);
          if (marker?.storeId !== bound || lease === undefined) return undefined;
          // A renewal of ours the host ended between its two writes (S-3374):
          // the marker still names this database and the epoch right before
          // ours, which no other database could have left there.
          const cutOff =
            lease.kind === "renew" &&
            marker.database === identity &&
            marker.epoch !== undefined &&
            marker.epoch === (await fileStoreEpochBefore(tx, lease.epoch));
          if (marker.epoch !== lease.epoch && !cutOff) return undefined;
          // The epoch is ours but the marker names another identity (this
          // database after a pg_upgrade or a dump-and-restore, or a copy of the
          // one that uses the folder): nothing is written, so a copy that
          // starts takes nothing from the folder's owner, until an operator
          // adopts the folder (S-052 second and fourth reviews).
          if (marker.database !== identity) return "identity_changed" as const;
          await insertFileStoreEpoch(tx, epoch, "renew", identity);
          return "moved" as const;
        });
        if (moved === undefined || moved === "identity_changed") return moved;
        // (Committed, but not held any more: the marker is left as it is,
        // and the next renewal finds the two apart, the safe way.)
        if (!(await held())) throw new LeaseLockBusy();
        await store.replaceMarker({ storeId: bound, database: identity, epoch });
        return identityKnown(identity) ? ("held" as const) : ("identity_unknown" as const);
      });
      if (renewed !== undefined) return renewed;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    await store.withLeaseLock(async (held) => {
      const marker = await store.readMarker();
      if (!(await held())) throw new LeaseLockBusy();
      if (marker?.storeId === bound && marker.database?.startsWith(POISONED) !== true) {
        await store.replaceMarker({
          storeId: bound,
          database: `${POISONED}${marker.database ?? identity}`.slice(0, 100),
          epoch: randomUUID(),
        });
      }
    });
    // Neither side may purge now: whatever a purge put in the trash goes
    // back (S-052).
    await restoreAllTrash(db, store).catch(() => undefined);
    return "shared";
  }

  const adoptFileStore: FileOperations["adoptFileStore"] = async (options = {}) => {
    if (store === undefined) return { ok: false, problem: "no_store" };
    const held = await readFileStoreBinding(db);
    const marker = await store.readMarker();
    if (marker === undefined) return { ok: false, problem: "marker_missing" };
    if (held === undefined || marker.storeId !== held)
      return { ok: false, problem: "other_install" };
    const identity = await databaseIdentity(db);
    if (
      options.sameDatabase === true &&
      marker.database !== identity &&
      marker.database !== `${POISONED}${identity}`.slice(0, 100)
    ) {
      return { ok: false, problem: "identity_changed" };
    }
    // Another database still moving the epoch: not now. This is also the
    // only way on after a pg_upgrade or any other identity change (S-052
    // fourth review): the marker must have stood still for three hours.
    const age = await store.markerAge();
    if (age === undefined || age < ADOPT_QUIET_MS) return { ok: false, problem: "epoch_moving" };
    const epoch = randomUUID();
    const adopted = await store.withLeaseLock(async (stillHeld) => {
      // Looked at again inside the lock: nothing may have moved the marker
      // since (fifth review).
      const quiet = await store.markerAge();
      if (quiet === undefined || quiet < ADOPT_QUIET_MS || !(await stillHeld())) return false;
      await db.transaction(async (tx) => {
        await lockFileStoreLease(tx);
        await insertFileStoreEpoch(tx, epoch, "adopt", identity);
      });
      if (!(await stillHeld())) return false;
      await store.replaceMarker({ storeId: held, database: identity, epoch });
      return true;
    });
    if (!adopted) return { ok: false, problem: "epoch_moving" };
    store.bind(held);
    return { ok: true };
  };

  function diskFull(): ServiceRefusal {
    return refusal(["files"], "disk_full", "The server is running out of disk space for files.");
  }

  function overQuota(): ServiceRefusal {
    return refusal(
      ["files"],
      "quota_exceeded",
      "This organization has used all the space it may use for files.",
    );
  }

  const unknownHold = (): ServiceRefusal =>
    refusal(["holdId"], "unknown_hold", "No such file change is waiting.");
  const holdDecided = (): ServiceRefusal =>
    refusal(["holdId"], "not_pending", "This file change was already decided.");

  /** The refusal while someone checks a draft of the file's handwriting: it wouldn't come back with it (S-1707). */
  async function handwritingWaits(
    tx: Queryable,
    organizationId: OrganizationId,
    field: "fileId" | "holdId",
    fileId: string,
  ): Promise<ServiceRefusal | undefined> {
    const { handwritingDrafts } = await import("@oculus/db/on-demand");
    if ((await handwritingDrafts(tx, organizationId, [fileId])) === 0) return undefined;
    const { HANDWRITING_WAITS } = await import("./record-deletion.js");
    return refusal([field], "waiting_handwriting", HANDWRITING_WAITS);
  }

  /**
   * Takes a file off its asset, logged with the copy's own time (S-052):
   * the purge takes the copy only while its time is still this one. A time
   * before 1970 is logged as none: the removal still works, and that copy
   * is never purged. `false` if the row wasn't there. What volunteers, staff
   * and machines added to it is kept while it can be taken back (S-1010).
   */
  async function takeOff(
    tx: Queryable,
    who: Parameters<PlaceCheck>[1],
    recordId: RecordId,
    file: StoredFile,
  ): Promise<boolean> {
    const { keepFileParts } = await import("@oculus/db/on-demand");
    await keepFileParts(tx, who.organizationId, [file.id]);
    if (!(await deleteStoredFile(tx, who.organizationId, recordId, file.id))) return false;
    const stamp = await store?.copyStamp(who.organizationId, file.sha256);
    const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
    await insertStoredFileEvent(tx, who.organizationId, "removed", file, who.actor, mtime);
    return true;
  }

  /**
   * A decision on a waiting file change (S-082, D-181). `access` is asked
   * first and takes the record's row lock; then the organization's file
   * lock, then the hold's row, the order `removeFile` takes them in.
   */
  async function decideHold(
    operation: string,
    context: ServiceContext,
    holdId: string,
    state: "approved" | "rejected" | "withdrawn",
    access: (
      tx: Queryable,
      who: Parameters<PlaceCheck>[1],
      hold: FileHold,
    ) => Promise<ServiceRefusal | undefined>,
  ): Promise<ServiceResult<DecidedFileHold>> {
    return run(operation, context, async (tx, who): Promise<ServiceResult<DecidedFileHold>> => {
      const found = await readFileHold(tx, who.organizationId, holdId);
      if (found === undefined) return unknownHold();
      const recordId = found.recordId as RecordId;
      const refused = await access(tx, who, found);
      if (refused) return refused;
      await lockOrganizationFiles(tx, who.organizationId);
      const hold = await readFileHold(tx, who.organizationId, holdId, { lock: true });
      if (hold === undefined) return unknownHold();
      if (hold.state !== "pending") return holdDecided();
      const file = await findStoredFileById(tx, who.organizationId, recordId, hold.fileId);
      // A held attach that isn't approved takes its file off the asset; an
      // approved removal does what was asked. Anything else leaves the file.
      const remove = hold.change === "attach" ? state !== "approved" : state === "approved";
      // The file is gone already (taken off some other way): an approval
      // has nothing to make public or to remove. A rejection or withdrawal
      // still ends the hold.
      if (file === undefined && state === "approved") {
        return refusal(["holdId"], "unknown_file", "The record no longer has this file.");
      }
      if (remove && file !== undefined) {
        // A held attach was never public, and goes with whatever was made of it.
        const checking =
          hold.change === "remove"
            ? await handwritingWaits(tx, who.organizationId, "holdId", file.id)
            : undefined;
        if (checking) return checking;
        await takeOff(tx, who, recordId, file);
      }
      if (
        !(await decideFileHold(tx, who.organizationId, hold.id, { state, decidedBy: who.actor }))
      ) {
        return holdDecided();
      }
      const after = await readFileHold(tx, who.organizationId, hold.id);
      if (after === undefined) return unknownHold();
      return {
        ok: true,
        value: Object.freeze({ hold: after, fileKept: file !== undefined && !remove }),
      };
    });
  }

  /** Approving or rejecting: the publish permission for the hold's asset. */
  async function mayDecideHold(
    tx: Queryable,
    who: Parameters<PlaceCheck>[1],
    hold: FileHold,
  ): Promise<ServiceRefusal | undefined> {
    const denied = await mayPublish(tx, who, hold.recordId as RecordId);
    if (denied === undefined) return undefined;
    // A record the person can't see (or that is gone) hides its holds too.
    return denied.issues.some((i) => i.code === "unknown_record") ? unknownHold() : denied;
  }

  /**
   * Whether a list shows the person the approve and reject buttons: the
   * publish permission where the asset is, by the roles, read from the
   * check the list already made (no further lock; `mayPublish` would raise
   * the list's shared row lock). The decision itself asks `mayPublish`.
   */
  async function showsDecision(
    allowed: { readonly place: RecordPlace; readonly checker: RecordAccess },
    recordId: RecordId,
  ): Promise<boolean> {
    const place = allowed.place;
    const target = await allowed.checker.target({
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    });
    return allowed.checker.allows(["records.publish"], target);
  }

  /** As `showsDecision`, for `records.edit` (removing anyone's file, S-112 item 4). */
  async function showsEdit(
    allowed: { readonly place: RecordPlace; readonly checker: RecordAccess },
    recordId: RecordId,
  ): Promise<boolean> {
    const place = allowed.place;
    const target = await allowed.checker.target({
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    });
    return allowed.checker.allows(["records.edit"], target);
  }

  return {
    async mayAttachFile(context, recordId, check) {
      return run("mayAttachFile", context, async (tx, who) => {
        if (store === undefined) return NO_STORE;
        const refused = await attachable(tx, who, recordId, check.expectedVersion);
        if (refused) return refused;
        const full = await fullAsset(tx, who.organizationId, recordId);
        if (full) return full;
        const declared = check.declaredBytes;
        // A first look without the lock; the upload counts as it streams,
        // and attachFile counts again under the lock.
        const used = await organizationFileBytes(tx, who.organizationId);
        if (declared !== undefined) {
          if (declared > store.maxFileBytes) {
            return refusal(
              ["files"],
              "file_too_large",
              "The file is larger than the server takes.",
            );
          }
          if (scanning && declared > scans.maxBytes) return tooLargeToScan();
          if (used + declared > store.maxOrganizationBytes) return overQuota();
        }
        if (await store.lowOnSpace(declared ?? 0)) return diskFull();
        return {
          ok: true,
          value: Object.freeze({
            maxFileBytes: uploadLimit() ?? store.maxFileBytes,
            usedBytes: used,
          }),
        };
      });
    },

    async attachFile(context, recordId, received, options) {
      try {
        // The attach intent, committed on its own before any copy is
        // placed (deny-by-default sweep, third review): if the attach then
        // fails after placing its copy, this database knows it put it there
        // and the sweep may take it after a day; without the intent the
        // copy would be "unknown" and kept for ever.
        const fileId = randomUUID();
        // Without a declared length, the size is known only now.
        if (scanning && received.size > scans.maxBytes) return tooLargeToScan();
        const intent = await run(
          "attachIntent",
          context,
          async (tx, who): Promise<ServiceResult<true>> => {
            if (store === undefined) return NO_STORE;
            if (received.organizationId !== who.organizationId) {
              return refusal(
                ["files"],
                "wrong_organization",
                "The file was received for another organization.",
              );
            }
            const refused = await attachable(tx, who, recordId, options.expectedVersion);
            if (refused) return refused;
            // After `attachable`, which holds the person's row (S-060's review).
            const ended = await stillSignedIn(tx, who, options.sessionId);
            if (ended) return ended;
            // A copy already there shows its last use in its own times (by
            // the file system's clock): the purge relies on it (S-052).
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertStoredFileEvent(
              tx,
              who.organizationId,
              "placing",
              { id: fileId, recordId, sha256: received.sha256, size: received.size },
              who.actor,
              undefined,
              untouchable(touched),
            );
            return { ok: true, value: true };
          },
        );
        if (!intent.ok) return intent;
        // What is at the content path, hashed before any lock is taken: the
        // attach's `place` only checks it is still the same (no hashing
        // under the file lock, S-052 second review).
        const prior = await store?.inspect(received).catch(() => undefined);
        const attached = await run(
          "attachFile",
          context,
          async (tx, who): Promise<ServiceResult<AttachedFile>> => {
            if (store === undefined) return NO_STORE;
            if (received.organizationId !== who.organizationId) {
              return refusal(
                ["files"],
                "wrong_organization",
                "The file was received for another organization.",
              );
            }
            const name = cleanFileName(options.name);
            if (name === undefined) {
              return refusal(
                ["name"],
                "invalid_file_name",
                "The file name can't be kept as it is.",
              );
            }
            const claimed =
              options.claimedType === undefined ? null : options.claimedType.toLowerCase();
            if (claimed !== null && !isClaimedMediaType(claimed)) {
              return refusal(["claimedType"], "invalid_media_type", "Not a media type.");
            }
            const refused = await attachable(tx, who, recordId, options.expectedVersion);
            if (refused) return refused;
            // After `attachable`, which holds the person's row (S-060's review).
            const ended = await stillSignedIn(tx, who, options.sessionId);
            if (ended) return ended;
            await lockOrganizationFiles(tx, who.organizationId);
            // A copy the purge moved to the trash comes back first (S-052),
            // in the change log.
            const back = await store.restoreFromTrash(who.organizationId, received.sha256);
            if (back !== "none") {
              await insertSystemEvent(tx, {
                actorId: userOf(who.actor),
                kind: "files_restored",
                files: 1,
                bytes: received.size,
              });
            }
            const existing = await findStoredFile(
              tx,
              who.organizationId,
              recordId,
              received.sha256,
            );
            if (existing !== undefined) {
              // The copy on disk was placed when that row was made; touched,
              // as every attach touches it. If it is missing (or isn't a
              // plain copy of ours), the bytes just received put it back
              // (review B2).
              let touched = await store.touch(who.organizationId, received.sha256);
              if (touched === "missing") {
                await store.place(received, prior);
                touched = await store.touch(who.organizationId, received.sha256);
              }
              if (untouchable(touched)) {
                // Recorded, so the purge never takes this content.
                await insertStoredFileEvent(
                  tx,
                  who.organizationId,
                  "placing",
                  { id: fileId, recordId, sha256: received.sha256, size: received.size },
                  who.actor,
                  undefined,
                  true,
                );
              }
              // Its scan queued as any upload's (S-040: an unscanned content
              // uploaded again waits for its scan).
              if (scanning) await queueScan(tx, who.organizationId, received.sha256);
              const waiting = await waitingFileHold(tx, who.organizationId, existing.id);
              return {
                ok: true,
                value: Object.freeze({
                  file: existing,
                  created: false,
                  held: waiting?.change === "attach",
                }),
              };
            }
            const full = await fullAsset(tx, who.organizationId, recordId);
            if (full) return full;
            if (!(await organizationHasContent(tx, who.organizationId, received.sha256))) {
              const used = await organizationFileBytes(tx, who.organizationId);
              if (used + received.size > store.maxOrganizationBytes) return overQuota();
            }
            const now = clock();
            const file = await insertStoredFile(tx, {
              organizationId: who.organizationId,
              id: fileId,
              recordId,
              sha256: received.sha256,
              size: received.size,
              mediaType: sniffMediaType(received.head),
              claimedType: claimed,
              name,
              createdBy: who.actor,
              createdAt: new Date(Math.floor(now.getTime())),
            });
            // Its scan queued with the row (S-040): content already known
            // keeps its result, so infected bytes stay quarantined.
            if (scanning) await queueScan(tx, who.organizationId, received.sha256);
            // Last, still under the file lock: the bytes at their content path.
            await store.place(received, prior);
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertStoredFileEvent(
              tx,
              who.organizationId,
              "attached",
              file,
              who.actor,
              undefined,
              untouchable(touched),
            );
            // Whether the database held it (0144's trigger: the asset is
            // published and the approval step is on).
            const held = (await waitingFileHold(tx, who.organizationId, file.id)) !== undefined;
            return { ok: true, value: Object.freeze({ file, created: true, held }) };
          },
        );
        // Scanned after COMMIT, in the background: the upload doesn't wait.
        if (attached.ok) scans?.kick();
        return attached;
      } finally {
        await store?.discard(received).catch(() => undefined);
      }
    },

    async removeFile(context, recordId, fileId, options) {
      return run("removeFile", context, async (tx, who): Promise<ServiceResult<RemovedFile>> => {
        const allowed = await placeFor(tx, who, recordId, options.expectedVersion);
        if (!allowed.ok) return allowed;
        await lockOrganizationFiles(tx, who.organizationId);
        const file = await findStoredFileById(tx, who.organizationId, recordId, fileId);
        if (file === undefined) {
          return refusal(["fileId"], "unknown_file", "The record has no such file.");
        }
        // records.edit removes any file; a Scanner (media.attach alone)
        // only the files they attached themselves.
        const place = allowed.place;
        const target = await allowed.checker.target({
          kind: place.kind,
          id: recordId,
          parentId: place.parentId,
          represents: place.represents,
          siteId: place.siteId,
        });
        if (!allowed.checker.allows(["records.edit"], target) && file.createdBy !== who.actor) {
          return notPermitted();
        }
        const checking = await handwritingWaits(tx, who.organizationId, "fileId", fileId);
        if (checking) return checking;
        // The approval step (S-082, D-181), under the record's row lock
        // and the file lock. A removal is reviewed while the asset is
        // published and the step is on (the record's row is locked, so it
        // isn't published meanwhile; `approvalRequired` holds the setting
        // still until COMMIT), unless the file's own attach still waits:
        // that one was never public.
        const waiting = await waitingFileHold(tx, who.organizationId, fileId, { lock: true });
        if (waiting?.change !== "attach") {
          const state = await readWorkflowState(tx, who.organizationId, recordId);
          if (state?.state === "published" && (await approvalRequired(tx, who.organizationId))) {
            const hold =
              waiting !== undefined
                ? undefined
                : await insertFileRemovalHold(tx, {
                    organizationId: who.organizationId,
                    id: randomUUID(),
                    recordId,
                    fileId,
                    proposedBy: who.actor,
                  });
            if (hold === undefined) {
              return refusal(
                ["fileId"],
                "already_pending",
                "Removing this file is already waiting for review.",
              );
            }
            return { ok: true, value: Object.freeze({ removed: false as const, hold }) };
          }
          // Nothing is reviewed any more (the asset was withdrawn or the
          // step turned off): a removal asked for earlier doesn't stand in
          // the way; it ends with this one (the review's finding).
        }
        if (!(await takeOff(tx, who, recordId, file))) {
          return refusal(["fileId"], "unknown_file", "The record has no such file.");
        }
        // Taken off at once: whatever still waited for this file ends here.
        if (waiting !== undefined) {
          await decideFileHold(tx, who.organizationId, waiting.id, {
            state: "withdrawn",
            decidedBy: who.actor,
          });
        }
        return { ok: true, value: Object.freeze({ removed: true as const }) };
      });
    },

    async listReturnableFiles(context, recordId) {
      return run(
        "listReturnableFiles",
        context,
        async (tx, who): Promise<ServiceResult<readonly ReturnableFileView[]>> => {
          if (!isRecordId(recordId)) {
            return refusal(
              ["recordId"],
              "invalid_id",
              "A record ID is a lowercase version 4 UUID.",
            );
          }
          // The attach rule (records.edit, or media.attach for an asset).
          const allowed = await mayChange(tx, who, recordId, "share", [], editPermissions);
          if (!allowed.ok) return allowed;
          if (allowed.place.kind !== "digital_asset") return { ok: true, value: Object.freeze([]) };
          const files = await returnable(tx, who, recordId, allowed);
          return {
            ok: true,
            value: Object.freeze(
              files.map((f) =>
                Object.freeze({
                  fileId: f.fileId,
                  name: f.name,
                  size: f.size,
                  mediaType: f.mediaType,
                  removedAt: f.removedAt,
                }),
              ),
            ),
          };
        },
      );
    },

    async returnRemovedFiles(context, recordId, options) {
      const { MAX_RETURNABLE_FILES, putFilePartsBack } = await import("@oculus/db/on-demand");
      const { fileIds } = options;
      if (
        !Array.isArray(fileIds) ||
        fileIds.length === 0 ||
        fileIds.length > MAX_RETURNABLE_FILES ||
        !fileIds.every((id) => typeof id === "string" && isRecordId(id))
      ) {
        return refusal(
          ["fileIds"],
          "invalid_files",
          `Name 1 to ${String(MAX_RETURNABLE_FILES)} files offered back, by their IDs.`,
        );
      }
      const wanted = [...new Set(fileIds as string[])];
      // 1. The intent, committed on its own before any copy is moved or
      // touched (as an attach's, review): each file's `placing` event, so
      // the purge no longer takes the content whatever happens next, and a
      // first look at the organization's total for the whole set.
      const intent = await run(
        "returnIntent",
        context,
        async (
          tx,
          who,
        ): Promise<
          ServiceResult<{
            readonly org: OrganizationId;
            readonly files: ReadonlyMap<string, ReturnableFile & { readonly newId: string }>;
          }>
        > => {
          if (store === undefined) return NO_STORE;
          const allowed = await placeFor(tx, who, recordId, options.expectedVersion);
          if (!allowed.ok) return allowed;
          const offered = await returnable(tx, who, recordId, allowed);
          const chosen = offered
            .filter((f) => wanted.includes(f.fileId))
            .map((f) => Object.freeze({ ...f, newId: randomUUID() }));
          const extra = chosen.reduce((sum, f) => sum + f.size, 0);
          if (
            (await organizationFileBytes(tx, who.organizationId)) + extra >
            store.maxOrganizationBytes
          ) {
            return overQuota();
          }
          for (const f of chosen) {
            await insertStoredFileEvent(
              tx,
              who.organizationId,
              "placing",
              { id: f.newId, recordId, sha256: f.sha256, size: f.size },
              who.actor,
            );
          }
          return {
            ok: true,
            value: { org: who.organizationId, files: new Map(chosen.map((f) => [f.fileId, f])) },
          };
        },
      );
      if (!intent.ok) return intent;
      if (store === undefined) return NO_STORE;
      // 2. A trashed copy put back (under the file lock, as an attach does).
      const fromTrash = await run("returnFromTrash", context, async (tx, who) => {
        await lockOrganizationFiles(tx, who.organizationId);
        for (const f of intent.value.files.values()) {
          const back = await store.restoreFromTrash(who.organizationId, f.sha256);
          if (back !== "none") {
            await insertSystemEvent(tx, {
              actorId: userOf(who.actor),
              kind: "files_restored",
              files: 1,
              bytes: f.size,
            });
          }
        }
        return { ok: true as const, value: true };
      });
      if (!fromTrash.ok) return fromTrash;
      // 3. Each copy hashed, outside any lock (no hashing under the file
      // lock, S-052 second review): only bytes that are the content named
      // come back; its stamp, to check nothing changed it meanwhile.
      const checked = new Map<string, CopyStamp>();
      const org = intent.value.org;
      for (const f of intent.value.files.values()) {
        const stamp = await store.copyStamp(org, f.sha256).catch(() => undefined);
        if (stamp?.size !== f.size) continue;
        if ((await hashOfCopy(org, f.sha256, f.size)) !== f.sha256) continue;
        checked.set(f.fileId, stamp);
      }
      // 4. Attached, under the file lock, at the asset's version.
      const done = await run(
        "returnRemovedFiles",
        context,
        async (tx, who): Promise<ServiceResult<ReturnedFiles>> => {
          const allowed = await placeFor(tx, who, recordId, options.expectedVersion);
          if (!allowed.ok) return allowed;
          await lockOrganizationFiles(tx, who.organizationId);
          // Read again under the lock: what is offered now.
          const offered = new Map(
            (await returnable(tx, who, recordId, allowed)).map((f) => [f.fileId, f]),
          );
          const full = await fullAsset(tx, who.organizationId, recordId, wanted.length);
          if (full) return full;
          const returned: { fileId: string; file: StoredFile; held: boolean }[] = [];
          const gone: string[] = [];
          for (const fileId of wanted) {
            const was = offered.get(fileId);
            const stamp = checked.get(fileId);
            const now = await store.copyStamp(who.organizationId, was?.sha256 ?? "0".repeat(64));
            if (
              was === undefined ||
              stamp === undefined ||
              now?.size !== stamp.size ||
              now.mtimeNs !== stamp.mtimeNs
            ) {
              gone.push(fileId);
              continue;
            }
            // Touched, as every attach touches it (the purge relies on it).
            const touched = await store.touch(who.organizationId, was.sha256);
            if (touched === "missing") {
              gone.push(fileId);
              continue;
            }
            if (!(await organizationHasContent(tx, who.organizationId, was.sha256))) {
              const used = await organizationFileBytes(tx, who.organizationId);
              if (used + was.size > store.maxOrganizationBytes) return overQuota();
            }
            const file = await insertStoredFile(tx, {
              organizationId: who.organizationId,
              id: intent.value.files.get(fileId)?.newId ?? randomUUID(),
              recordId,
              sha256: was.sha256,
              size: was.size,
              mediaType: was.mediaType,
              claimedType: was.claimedType,
              name: was.name,
              createdBy: who.actor,
              createdAt: new Date(Math.floor(clock().getTime())),
            });
            // Its scan queued as any attach's (S-040): known content keeps its result.
            if (scanning) await queueScan(tx, who.organizationId, was.sha256);
            await insertStoredFileEvent(
              tx,
              who.organizationId,
              "attached",
              file,
              who.actor,
              undefined,
              untouchable(touched),
            );
            // With what was typed up, tagged and read on it (S-1010).
            await putFilePartsBack(tx, who.organizationId, fileId, file.id);
            // Held while the approval step reviews files of a published asset (0144).
            const held = (await waitingFileHold(tx, who.organizationId, file.id)) !== undefined;
            returned.push({ fileId, file, held });
          }
          return {
            ok: true,
            value: Object.freeze({
              returned: Object.freeze(returned.map((r) => Object.freeze(r))),
              gone: Object.freeze(gone),
            }),
          };
        },
      );
      if (done.ok && done.value.returned.length > 0) scans?.kick();
      return done;
    },

    async listFileHolds(context, listOptions = {}) {
      return run(
        "listFileHolds",
        context,
        async (tx, who): Promise<ServiceResult<FileHoldPage>> => {
          const after = (listOptions as { readonly after?: unknown } | null)?.after;
          if (after !== undefined && (typeof after !== "string" || !isRecordId(after))) {
            return refusal(
              ["after"],
              "invalid_after",
              "`after` is a hold ID from the page before.",
            );
          }
          const access = await readAccess(tx, who.organizationId, who.actor);
          if (!access.ok) return access;
          const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
          // Before any record's place is read (D-065's lock order).
          await checker.settle();
          // S-112 item 2, as the proposals list since S-086 item 2: read the
          // waiting holds a batch at a time after the cursor and keep the ones
          // on assets the person may edit or publish (D-140's readers), each
          // batch checked in one statement with no record row locked, until
          // a page is full or the reading stops; `next` goes on where it
          // stopped. A decision checks again under the locks.
          const shown: (WaitingFileHold & {
            readonly own: boolean;
            readonly mayDecide: boolean;
          })[] = [];
          let cursor: string | undefined = after;
          let next: string | null = null;
          for (let batch = 0; batch < FILE_HOLD_BATCHES_READ; batch += 1) {
            const read = await listWaitingFileHolds(tx, who.organizationId, {
              ...(cursor === undefined ? {} : { after: cursor }),
            });
            const ids = [...new Set(read.map((hold) => hold.recordId as RecordId))];
            const visible = await checker.allowedAmongUnlocked(ids, [], (kind) => [
              ...editPermissions(kind),
              "records.publish",
            ]);
            // Approve and Reject are offered by the roles (the decision itself
            // asks `mayChangePublicOutput`, as before).
            const deciders = await checker.allowedAmongUnlocked(
              ids.filter((id) => visible.has(id)),
              ["records.publish"],
            );
            let full = false;
            for (const hold of read) {
              cursor = hold.id;
              const recordId = hold.recordId as RecordId;
              if (!visible.has(recordId)) continue;
              shown.push(
                Object.freeze({
                  ...hold,
                  own: hold.proposedBy === who.actor,
                  mayDecide: deciders.has(recordId),
                }),
              );
              if (shown.length === FILE_HOLD_PAGE) {
                full = true;
                break;
              }
            }
            // More may follow a full page, or a batch that wasn't the list's last.
            next = full || read.length === MAX_FILE_HOLD_LIST ? (cursor ?? null) : null;
            if (full || read.length < MAX_FILE_HOLD_LIST) break;
          }
          return { ok: true, value: Object.freeze({ holds: Object.freeze(shown), next }) };
        },
      );
    },

    async approveFileHold(context, holdId) {
      return decideHold("approveFileHold", context, holdId, "approved", mayDecideHold);
    },

    async rejectFileHold(context, holdId) {
      return decideHold("rejectFileHold", context, holdId, "rejected", mayDecideHold);
    },

    async withdrawFileHold(context, holdId) {
      return decideHold("withdrawFileHold", context, holdId, "withdrawn", async (tx, who, hold) => {
        // The asset must still be one the person can see; then only the
        // person who asked takes it back.
        const seen = await mayChange(tx, who, hold.recordId as RecordId, "share", []);
        if (!seen.ok) return unknownHold();
        return hold.proposedBy === who.actor ? undefined : notPermitted();
      });
    },

    async bindFileStore(options = {}) {
      if (store === undefined) return { ok: false, problem: "no_store" };
      const identity = await databaseIdentity(db);
      let held = await readFileStoreBinding(db);
      let marker = await markerSettled(store);
      if (held === undefined && marker === undefined) {
        // This database has never used a files folder: an empty one gets a
        // new install ID and a first epoch, marker first (so a crash leaves
        // a marker this database can still adopt, below), then the rows.
        if (!(await store.isEmpty())) return { ok: false, problem: "not_empty" };
        const fresh = { storeId: randomUUID(), database: identity, epoch: randomUUID() };
        let wrote = false;
        try {
          await store.writeMarker(fresh);
          wrote = true;
        } catch {
          // Another server of this database (or another install) wrote one
          // first: decided below from what it wrote.
        }
        if (wrote) {
          held = await firstBinding(fresh.storeId, fresh.epoch, identity);
          marker = fresh;
        } else {
          marker = await markerSettled(store);
        }
      }
      if (held === undefined && marker !== undefined) {
        // A marker without this database's row: another server of this
        // database between its two steps, a crash between them (the marker
        // names this database), or another install's folder.
        held = await waitFor(() => readFileStoreBinding(db));
        // Only with a readable system identifier: `-:<oid>` alone could be
        // another cluster's database with the same OID (fifth review).
        if (
          held === undefined &&
          !identity.startsWith("-:") &&
          marker.database === identity &&
          marker.epoch !== undefined
        ) {
          held = await firstBinding(marker.storeId, marker.epoch, identity);
        }
      }
      if (held === undefined) return { ok: false, problem: "other_install" };
      if (marker === undefined) return { ok: false, problem: "marker_missing" };
      if (marker.storeId !== held) return { ok: false, problem: "other_install" };
      store.bind(held);
      // The lease: a new epoch now, if the folder's still matches ours. A
      // lease lock another server holds doesn't stop the start: the hourly
      // renewal tries again.
      if (options.renewAfterMs !== undefined) {
        if (marker.database?.startsWith(POISONED) === true) {
          return { ok: true, warning: LEASE_WARNINGS.shared, current: true };
        }
        const lease = await readFileStoreLease(db);
        if (lease !== undefined && lease.ageMs >= 0 && lease.ageMs < options.renewAfterMs) {
          return { ok: true, current: true };
        }
      }
      let state: LeaseState;
      try {
        state = await renewLease();
      } catch (error) {
        if (error instanceof LeaseLockBusy) return { ok: true, warning: "files_lease_busy" };
        throw error;
      }
      return state === "held" ? { ok: true } : { ok: true, warning: LEASE_WARNINGS[state] };
    },

    async renewFileLease() {
      if (store?.boundTo() === undefined) return false;
      return (await renewLease()) !== "shared";
    },

    async sweepFiles(incomingMaxAgeMs) {
      const none: FileSweep = {
        incoming: 0,
        contents: 0,
        skipped: 0,
        unknown: 0,
        failed: 0,
        unbound: false,
      };
      if (store === undefined) return none;
      const bound = store.boundTo();
      if (bound === undefined || bound !== (await readFileStoreBinding(db))) {
        return { ...none, unbound: true };
      }
      // Never a stored copy and never the purge's trash: only temporary
      // uploads, in this database's organizations' folders only.
      const onDisk = await store.organizations();
      const known = await existingOrganizations(db, onDisk);
      const ours = onDisk.filter((id) => known.has(id));
      let failed = 0;
      let incoming = 0;
      try {
        incoming = await store.staleIncoming(incomingMaxAgeMs, ours);
      } catch {
        failed++;
      }
      return Object.freeze({
        incoming,
        contents: 0,
        skipped: 0,
        unknown: 0,
        failed,
        unbound: false,
      });
    },

    async purgeFiles(options) {
      // A copy of this database with the folder's epoch: poisoned, and the
      // trash put back, as a renewal would (review B1a).
      return runFilePurge(db, store, options);
    },

    async repairFileStore() {
      const marker = await store?.readMarker();
      if (marker?.database?.startsWith(POISONED) !== true) return false;
      const lease = await readFileStoreLease(db);
      if (lease === undefined) return false;
      if (lease.since !== null && clock().getTime() - Date.parse(lease.since) < REPAIR_AGAIN_MS) {
        return false;
      }
      return (await adoptFileStore({ sameDatabase: true })).ok;
    },

    adoptFileStore,

    async fileContent(context, recordId, fileId, use) {
      if (store === undefined) return NO_STORE;
      // Checked as data too: a caller in plain JavaScript could send anything.
      if (!(["download", "view", "play"] as unknown[]).includes(use)) {
        return refusal(["use"], "invalid_use", "A file is read to download, view or play.");
      }
      const found = await readable(context, "fileContent", recordId, fileId);
      if (!found.ok) return found;
      const { file, organizationId } = found.value;
      // A recording is played only by its sniffed type (D-086, T-141a).
      if (use === "play" && !PLAY_TYPES.has(file.mediaType)) {
        return refusal(["fileId"], "not_playable", "This file can only be downloaded.");
      }
      if (use === "view") {
        // Only the sniffed type decides (D-086), and the header's size must
        // be one a browser can show without a decompression bomb.
        if (!VIEW_TYPES.has(file.mediaType)) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
        // A GIF draws every frame: its whole block structure is walked, so
        // only GIFs up to VIEW_GIF_BYTES are shown.
        const gif = file.mediaType === "image/gif";
        if (gif && file.size > VIEW_GIF_BYTES) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
        const head = await store.readContent(
          organizationId,
          file.sha256,
          file.size,
          gif ? VIEW_GIF_BYTES : VIEW_HEADER_BYTES,
        );
        if (head === undefined) return missingCopy();
        if (!withinLimits(viewDimensions(file.mediaType, head, file.size), VIEW_LIMITS)) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
      }
      const open = await store.openContent(organizationId, file.sha256, file.size);
      if (open === undefined) return missingCopy();
      return { ok: true, value: Object.freeze({ file, open }) };
    },

    async fileLargeImage(context, recordId, fileId, side = LARGE_IMAGE_SIDE) {
      if (store === undefined) return NO_STORE;
      // As a thumbnail's read, so the file's adjustments come with it.
      const found = await readable(context, "fileThumbnail", recordId, fileId);
      if (!found.ok) return found;
      const { file, organizationId, adjust } = found.value;
      if (!thumbnailsEnabled || !THUMBNAIL_TYPES.has(file.mediaType)) return noThumbnail();
      renderer ??= createThumbnailRenderer();
      const { iiifImage } = await import("./iiif-images.js");
      const made = await iiifImage(
        store,
        renderer,
        {
          organizationId,
          sha256: file.sha256,
          size: file.size,
          mediaType: file.mediaType,
          largestSide: side,
          ...(adjust === undefined ? {} : { adjust }),
        },
        { region: "full", size: "max", rotation: "0", quality: "default", format: "jpg" },
      );
      if (made.ok) return { ok: true, value: { jpeg: made.value.jpeg } };
      return made.problem === "busy" ? busy() : noThumbnail();
    },

    async fileThumbnail(context, recordId, fileId, size, options = {}) {
      if (store === undefined) return NO_STORE;
      const box = Object.hasOwn(THUMBNAIL_BOXES, size) ? THUMBNAIL_BOXES[size] : undefined;
      if (box === undefined) {
        return refusal(["size"], "invalid_size", "A thumbnail is small or medium.");
      }
      const found = await readable(context, "fileThumbnail", recordId, fileId);
      if (!found.ok) return found;
      const { file, organizationId } = found.value;
      const adjust = options.preview ?? found.value.adjust;
      // Named with the file's recipe (S-437b3): a changed recipe never meets an old thumbnail.
      const adjustKey = await thumbnailAdjustKeyOf(adjust);
      // Turned off (D-097): every file, after the same checks as any read
      // (so a hidden file is still the same 404), has no thumbnail, and
      // nothing is read, cached or decoded.
      if (!thumbnailsEnabled) return noThumbnail();
      if (!THUMBNAIL_TYPES.has(file.mediaType) || file.size > MAX_THUMBNAIL_SOURCE_BYTES) {
        return noThumbnail();
      }
      // Cached per organization and content: never another organization's.
      // The cache is a help, never a need: trouble with it is a miss.
      const cached = await store
        .readThumbnail(organizationId, file.sha256, size, adjustKey)
        .catch(() => undefined);
      if (cached instanceof Uint8Array) return { ok: true, value: { jpeg: cached } };
      if (cached === "none") return noThumbnail();
      if (cached !== undefined && clock().getTime() - cached.timedOutAt < THUMBNAIL_RETRY_MS) {
        // Too large to make in process (T-111f): the wait is for a host that
        // can do more. Said only for that marker (S-172): a decoder
        // process's real timeout, cached before a move in process, is not
        // "too large to preview on this host".
        return cached.notHere === true ? notHere() : noThumbnail();
      }
      if (options.cacheOnly === true) {
        return refusal(["fileId"], "not_cached", "No thumbnail is cached for this file.");
      }
      const key = `${organizationId}/${file.sha256}/${size}/${adjustKey}`;
      const already = making.get(key);
      if (already !== undefined) return already;
      // A slot and the organization's budget before a byte is read (review
      // B3 and item 1): a few at once, a few a minute, then 503 busy.
      // One at a time per organization, so one can't fill every slot (review).
      // And round the organizations (review 2): one that has had
      // THUMBNAILS_IN_A_ROW in a row waits while another was turned away
      // for want of a slot in the last WAITING_MS.
      const now = clock().getTime();
      for (const [org, at] of waiting) if (now - at > WAITING_MS) waiting.delete(org);
      const othersWaiting = [...waiting.keys()].some((org) => org !== organizationId);
      const ownTurnUsed = streakFor === organizationId && streak >= inARow && othersWaiting;
      if (makingFor.has(organizationId)) return busy();
      if (makingNow >= atOnce || ownTurnUsed) {
        if (waiting.size > 10_000) waiting.clear();
        waiting.set(organizationId, now);
        return busy();
      }
      if (!takeBudget(organizationId)) return busy();
      waiting.delete(organizationId);
      if (streakFor === organizationId) {
        streak++;
      } else {
        streakFor = organizationId;
        streak = 1;
      }
      makingNow++;
      makingFor.add(organizationId);
      // Only while the copy is still there: the sweep removes a content's
      // thumbnails when it removes its copy, and never otherwise.
      const remember = async (
        what: Uint8Array | "none" | "timeout" | "not_here",
      ): Promise<void> => {
        const still = await store.readContent(organizationId, file.sha256, file.size, 0);
        if (still === undefined) return;
        // Not when the disk is down to the uploads' reserve (S-079b): it is made again later.
        const bytes = typeof what === "string" ? 0 : what.byteLength;
        if (await store.lowOnSpace(bytes).catch(() => true)) return;
        await store
          .writeThumbnail(organizationId, file.sha256, size, what, adjustKey)
          .catch(() => undefined);
      };
      const made = (async (): Promise<ServiceResult<{ readonly jpeg: Uint8Array }>> => {
        // Only the header is read here (review of T-072, B2: walking a whole
        // file on the server's event loop is a bomb of its own); the
        // decoder process walks, plans and decodes the file itself.
        const head = await store.readContent(
          organizationId,
          file.sha256,
          file.size,
          THUMBNAIL_HEADER_BYTES,
        );
        if (head === undefined) return missingCopy();
        try {
          precheckThumbnail(file.mediaType, head, THUMBNAIL_LIMITS);
        } catch {
          await remember("none");
          return noThumbnail();
        }
        const fd = await store.openContentDescriptor(organizationId, file.sha256, file.size);
        if (fd === undefined) return missingCopy();
        renderer ??= createThumbnailRenderer();
        // Loaded only when a thumbnail is made (never at start-up).
        const { renderAdjustedThumbnail } = await import("./adjusted-thumbnails.js");
        let result: Awaited<ReturnType<typeof renderAdjustedThumbnail>>;
        try {
          result = await renderAdjustedThumbnail({
            renderer,
            store,
            organizationId,
            sha256: file.sha256,
            bytes: file.size,
            mediaType: file.mediaType,
            fd,
            box,
            adjust,
          });
        } catch {
          result = { ok: false, code: "failed" };
        } finally {
          // Closed whatever happened (review 2, B1).
          closeSync(fd);
        }
        if (result.ok) {
          await remember(result.jpeg);
          return { ok: true, value: { jpeg: result.jpeg } };
        }
        switch (result.code) {
          case "busy":
            return busy();
          case "bad_adjustment":
            // A crop that doesn't fit this file (D-430): no thumbnail, and
            // nothing remembered (the markers are the content's).
            return noThumbnail();
          case "refused":
          case "killed":
            // The decoder's own refusal, or a decode killed past the memory
            // cap (T-072): the same every time, so remembered and never
            // tried again.
            await remember("none");
            return noThumbnail();
          case "not_here":
            // Made in process (T-111f) and too large for the smaller limits
            // there, or a WebP: a placeholder saying so. Remembered for a
            // while only, so a host that allows a decoder process later
            // (a plan upgrade, a move) gets its thumbnail.
            await remember("not_here");
            return notHere();
          case "timeout":
          case "lost":
            // Remembered for a while (THUMBNAIL_RETRY_MS), so it can't keep
            // the decoder busy by being asked for again and again; a kill
            // nothing confirmed as the memory cap is treated so too (review 2).
            await remember("timeout");
            return noThumbnail();
          default:
            // Out of memory or a crash: says nothing about the file.
            return refusal(["files"], "internal_error", "The thumbnail couldn't be made.");
        }
      })().catch(
        // Anything thrown on the way (the cache, the copy): a plain 500, never a stuck slot.
        (): ServiceResult<{ readonly jpeg: Uint8Array }> =>
          refusal(["files"], "internal_error", "The thumbnail couldn't be made."),
      );
      making.set(key, made);
      try {
        return await made;
      } finally {
        // Released whatever happened (review 2, B1).
        making.delete(key);
        makingNow--;
        makingFor.delete(organizationId);
      }
    },

    async listFiles(context, recordId) {
      return run("listFiles", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const allowed = await mayChange(tx, who, recordId, "share", []);
        if (!allowed.ok) return allowed;
        const files = await listStoredFiles(tx, who.organizationId, recordId);
        // Listed, but each marked as kept (T-171b3b, D-605): the screens show
        // no thumbnail, viewer, player, text or download for it.
        const kept =
          files.length > 0 &&
          (await nagpraKeepsFiles(
            tx,
            who.organizationId,
            recordId,
            nagpraViewer(allowed.checker, recordId, allowed.place),
          ));
        const waiting = new Map(
          (await waitingFileHoldsOf(tx, who.organizationId, recordId)).map((h) => [h.fileId, h]),
        );
        const mayDecide = waiting.size > 0 && (await showsDecision(allowed, recordId));
        const mayEdit = waiting.size > 0 && (await showsEdit(allowed, recordId));
        const results = await scanStates(
          tx,
          who.organizationId,
          files.map((f) => f.sha256),
        );
        const listed: readonly ListedFile[] = Object.freeze(
          files.map((f) => {
            const stored = results.get(f.sha256);
            return Object.freeze({
              ...f,
              scan: shownScanState(
                scanning,
                stored,
                scans === undefined ? undefined : { bytes: f.size, scanLimit: scans.maxBytes },
              ),
              // No row yet: the next pass queues it.
              scanQueued: scanning && stored?.nextAttemptAt !== null,
              ...listedHold(waiting.get(f.id), who.actor, mayDecide, mayEdit),
              scanStalled: scanStalled(scanning, stored),
              ...(kept ? { nagpraKept: true as const } : {}),
            });
          }),
        );
        return { ok: true, value: listed };
      });
    },

    async mayAttachAccessionFile(context, accessionId, check) {
      return run("mayAttachAccessionFile", context, async (tx, who) => {
        if (store === undefined) return NO_STORE;
        const refused = await accessionAllowed(tx, who, accessionId, "donors.edit");
        if (refused) return refused;
        if (
          (await countAccessionFiles(tx, who.organizationId, accessionId)) >= MAX_ACCESSION_FILES
        ) {
          return refusal(
            ["files"],
            "too_many_files",
            `An accession keeps at most ${String(MAX_ACCESSION_FILES)} files.`,
          );
        }
        const declared = check.declaredBytes;
        const used = await organizationFileBytes(tx, who.organizationId);
        if (declared !== undefined) {
          if (declared > store.maxFileBytes) {
            return refusal(
              ["files"],
              "file_too_large",
              "The file is larger than the server takes.",
            );
          }
          if (scanning && declared > scans.maxBytes) return tooLargeToScan();
          if (used + declared > store.maxOrganizationBytes) return overQuota();
        }
        if (await store.lowOnSpace(declared ?? 0)) return diskFull();
        return {
          ok: true,
          value: Object.freeze({
            maxFileBytes: uploadLimit() ?? store.maxFileBytes,
            usedBytes: used,
          }),
        };
      });
    },

    async attachAccessionFile(context, accessionId, received, options) {
      try {
        const fileId = randomUUID();
        if (scanning && received.size > scans.maxBytes) return tooLargeToScan();
        // The intent, committed before any copy is placed, as attachFile's.
        const intent = await run(
          "accessionAttachIntent",
          context,
          async (tx, who): Promise<ServiceResult<true>> => {
            if (store === undefined) return NO_STORE;
            if (received.organizationId !== who.organizationId) {
              return refusal(
                ["files"],
                "wrong_organization",
                "The file was received for another organization.",
              );
            }
            const refused = await accessionAllowed(tx, who, accessionId, "donors.edit");
            if (refused) return refused;
            const ended = await stillSignedIn(tx, who, options.sessionId);
            if (ended) return ended;
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertAccessionFileEvent(
              tx,
              who.organizationId,
              "placing",
              { id: fileId, accessionId, sha256: received.sha256, size: received.size },
              who.actor,
              undefined,
              untouchable(touched),
            );
            return { ok: true, value: true };
          },
        );
        if (!intent.ok) return intent;
        const prior = await store?.inspect(received).catch(() => undefined);
        const attached = await run(
          "attachAccessionFile",
          context,
          async (
            tx,
            who,
          ): Promise<
            ServiceResult<{ readonly file: AccessionFile; readonly created: boolean }>
          > => {
            if (store === undefined) return NO_STORE;
            if (received.organizationId !== who.organizationId) {
              return refusal(
                ["files"],
                "wrong_organization",
                "The file was received for another organization.",
              );
            }
            const name = cleanFileName(options.name);
            if (name === undefined) {
              return refusal(
                ["name"],
                "invalid_file_name",
                "The file name can't be kept as it is.",
              );
            }
            const claimed =
              options.claimedType === undefined ? null : options.claimedType.toLowerCase();
            if (claimed !== null && !isClaimedMediaType(claimed)) {
              return refusal(["claimedType"], "invalid_media_type", "Not a media type.");
            }
            const refused = await accessionAllowed(tx, who, accessionId, "donors.edit");
            if (refused) return refused;
            const ended = await stillSignedIn(tx, who, options.sessionId);
            if (ended) return ended;
            await lockOrganizationFiles(tx, who.organizationId);
            const back = await store.restoreFromTrash(who.organizationId, received.sha256);
            if (back !== "none") {
              await insertSystemEvent(tx, {
                actorId: userOf(who.actor),
                kind: "files_restored",
                files: 1,
                bytes: received.size,
              });
            }
            const existing = await findAccessionFile(
              tx,
              who.organizationId,
              accessionId,
              received.sha256,
            );
            if (existing !== undefined) {
              let touched = await store.touch(who.organizationId, received.sha256);
              if (touched === "missing") {
                await store.place(received, prior);
                touched = await store.touch(who.organizationId, received.sha256);
              }
              if (untouchable(touched)) {
                await insertAccessionFileEvent(
                  tx,
                  who.organizationId,
                  "placing",
                  { id: fileId, accessionId, sha256: received.sha256, size: received.size },
                  who.actor,
                  undefined,
                  true,
                );
              }
              if (scanning) await queueScan(tx, who.organizationId, received.sha256);
              return { ok: true, value: Object.freeze({ file: existing, created: false }) };
            }
            // Counted again under the file lock: two uploads at once can't both pass.
            if (
              (await countAccessionFiles(tx, who.organizationId, accessionId)) >=
              MAX_ACCESSION_FILES
            ) {
              return refusal(
                ["files"],
                "too_many_files",
                `An accession keeps at most ${String(MAX_ACCESSION_FILES)} files.`,
              );
            }
            if (!(await organizationHasContent(tx, who.organizationId, received.sha256))) {
              const used = await organizationFileBytes(tx, who.organizationId);
              if (used + received.size > store.maxOrganizationBytes) return overQuota();
            }
            const file = await insertAccessionFile(tx, {
              organizationId: who.organizationId,
              id: fileId,
              accessionId,
              sha256: received.sha256,
              size: received.size,
              mediaType: sniffMediaType(received.head),
              claimedType: claimed,
              name,
              createdBy: who.actor,
              createdAt: new Date(Math.floor(clock().getTime())),
            });
            if (scanning) await queueScan(tx, who.organizationId, received.sha256);
            await store.place(received, prior);
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertAccessionFileEvent(
              tx,
              who.organizationId,
              "attached",
              file,
              who.actor,
              undefined,
              untouchable(touched),
            );
            return { ok: true, value: Object.freeze({ file, created: true }) };
          },
        );
        if (attached.ok) scans?.kick();
        return attached;
      } finally {
        await store?.discard(received).catch(() => undefined);
      }
    },

    async removeAccessionFile(context, accessionId, fileId) {
      return run(
        "removeAccessionFile",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true }>> => {
          const refused = await accessionAllowed(tx, who, accessionId, "donors.edit");
          if (refused) return refused;
          await lockOrganizationFiles(tx, who.organizationId);
          const file = await accessionFileById(tx, who.organizationId, accessionId, fileId);
          if (file === undefined) return unknownAccessionFile();
          if (!(await deleteAccessionFile(tx, who.organizationId, accessionId, fileId))) {
            return unknownAccessionFile();
          }
          const stamp = await store?.copyStamp(who.organizationId, file.sha256);
          const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
          await insertAccessionFileEvent(tx, who.organizationId, "removed", file, who.actor, mtime);
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },

    async listAccessionFiles(context, accessionId) {
      return run("listAccessionFiles", context, async (tx, who) => {
        const refused = await accessionAllowed(tx, who, accessionId, "donors.view");
        if (refused) return refused;
        const files = await listStoredAccessionFiles(tx, who.organizationId, accessionId);
        return { ok: true, value: await withScans(tx, who.organizationId, files) };
      });
    },

    async accessionFileContent(context, accessionId, fileId, use) {
      if (store === undefined) return NO_STORE;
      if (!(["download", "view"] as unknown[]).includes(use)) {
        return refusal(["use"], "invalid_use", "A file is read to download or to view.");
      }
      const found = await run(
        "accessionFileContent",
        context,
        async (
          tx,
          who,
        ): Promise<
          ServiceResult<{ readonly file: AccessionFile; readonly organizationId: OrganizationId }>
        > => {
          const refused = await accessionAllowed(tx, who, accessionId, "donors.view");
          if (refused) return refused;
          const file = await accessionFileById(tx, who.organizationId, accessionId, fileId);
          if (file === undefined) return unknownAccessionFile();
          // Only after the person may see the file: its scan (S-040, D-113).
          const stored = await scanState(tx, who.organizationId, file.sha256);
          const unscanned = scanRefusal(
            shownScanState(
              scanning,
              stored,
              scans === undefined ? undefined : { bytes: file.size, scanLimit: scans.maxBytes },
            ),
            scanStalled(scanning, stored),
          );
          if (unscanned !== undefined) return unscanned;
          return { ok: true, value: { file, organizationId: who.organizationId } };
        },
      );
      if (!found.ok) return found;
      const { file, organizationId } = found.value;
      if (use === "view") {
        if (!VIEW_TYPES.has(file.mediaType)) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
        const gif = file.mediaType === "image/gif";
        if (gif && file.size > VIEW_GIF_BYTES) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
        const head = await store.readContent(
          organizationId,
          file.sha256,
          file.size,
          gif ? VIEW_GIF_BYTES : VIEW_HEADER_BYTES,
        );
        if (head === undefined) return missingCopy();
        if (!withinLimits(viewDimensions(file.mediaType, head, file.size), VIEW_LIMITS)) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
      }
      const open = await store.openContent(organizationId, file.sha256, file.size);
      if (open === undefined) return missingCopy();
      return { ok: true, value: Object.freeze({ file, open }) };
    },

    async mayAttachNagpraConsultationFile(context, documentId, consultationId, check) {
      const { reachNagpraConsultation } = await import("./nagpra-documents.js");
      const { MAX_NAGPRA_CONSULTATION_FILES, countNagpraConsultationFiles } =
        await import("@oculus/db/on-demand");
      return run("mayAttachNagpraConsultationFile", context, async (tx, who) => {
        if (store === undefined) return NO_STORE;
        const got = await reachNagpraConsultation(tx, who, documentId, consultationId, "write");
        if (!got.ok) return got;
        if (
          (await countNagpraConsultationFiles(tx, who.organizationId, got.consultation.id)) >=
          MAX_NAGPRA_CONSULTATION_FILES
        ) {
          return tooManyConsultationFiles(MAX_NAGPRA_CONSULTATION_FILES);
        }
        const declared = check.declaredBytes;
        const used = await organizationFileBytes(tx, who.organizationId);
        if (declared !== undefined) {
          if (declared > store.maxFileBytes) {
            return refusal(
              ["files"],
              "file_too_large",
              "The file is larger than the server takes.",
            );
          }
          if (scanning && declared > scans.maxBytes) return tooLargeToScan();
          if (used + declared > store.maxOrganizationBytes) return overQuota();
        }
        if (await store.lowOnSpace(declared ?? 0)) return diskFull();
        return {
          ok: true,
          value: Object.freeze({
            maxFileBytes: uploadLimit() ?? store.maxFileBytes,
            usedBytes: used,
          }),
        };
      });
    },

    async attachNagpraConsultationFile(context, documentId, consultationId, received, options) {
      try {
        const { reachNagpraConsultation } = await import("./nagpra-documents.js");
        const db = await import("@oculus/db/on-demand");
        const fileId = randomUUID();
        if (scanning && received.size > scans.maxBytes) return tooLargeToScan();
        const wrongOrganization = (): ServiceRefusal =>
          refusal(
            ["files"],
            "wrong_organization",
            "The file was received for another organization.",
          );
        // The intent, committed before any copy is placed, as attachFile's.
        const intent = await run(
          "nagpraConsultationAttachIntent",
          context,
          async (tx, who): Promise<ServiceResult<true>> => {
            if (store === undefined) return NO_STORE;
            if (received.organizationId !== who.organizationId) return wrongOrganization();
            const got = await reachNagpraConsultation(tx, who, documentId, consultationId, "write");
            if (!got.ok) return got;
            const ended = await stillSignedIn(tx, who, options.sessionId);
            if (ended) return ended;
            const touched = await store.touch(who.organizationId, received.sha256);
            await db.insertNagpraConsultationFileEvent(
              tx,
              who.organizationId,
              "placing",
              {
                id: fileId,
                consultationId: got.consultation.id,
                sha256: received.sha256,
                size: received.size,
              },
              who.actor,
              undefined,
              untouchable(touched),
            );
            return { ok: true, value: true };
          },
        );
        if (!intent.ok) return intent;
        const prior = await store?.inspect(received).catch(() => undefined);
        const attached = await run(
          "attachNagpraConsultationFile",
          context,
          async (
            tx,
            who,
          ): Promise<
            ServiceResult<{ readonly file: NagpraConsultationFile; readonly created: boolean }>
          > => {
            if (store === undefined) return NO_STORE;
            if (received.organizationId !== who.organizationId) return wrongOrganization();
            const name = cleanFileName(options.name);
            if (name === undefined || !db.isNagpraConsultationFileName(name)) {
              return refusal(
                ["name"],
                "invalid_file_name",
                "The file name can't be kept as it is.",
              );
            }
            const claimed =
              options.claimedType === undefined ? null : options.claimedType.toLowerCase();
            if (claimed !== null && !isClaimedMediaType(claimed)) {
              return refusal(["claimedType"], "invalid_media_type", "Not a media type.");
            }
            const got = await reachNagpraConsultation(tx, who, documentId, consultationId, "write");
            if (!got.ok) return got;
            const ended = await stillSignedIn(tx, who, options.sessionId);
            if (ended) return ended;
            const consultation = got.consultation.id;
            await lockOrganizationFiles(tx, who.organizationId);
            const back = await store.restoreFromTrash(who.organizationId, received.sha256);
            if (back !== "none") {
              await insertSystemEvent(tx, {
                actorId: userOf(who.actor),
                kind: "files_restored",
                files: 1,
                bytes: received.size,
              });
            }
            const existing = await db.findNagpraConsultationFile(
              tx,
              who.organizationId,
              consultation,
              received.sha256,
            );
            if (existing !== undefined) {
              let touched = await store.touch(who.organizationId, received.sha256);
              if (touched === "missing") {
                await store.place(received, prior);
                touched = await store.touch(who.organizationId, received.sha256);
              }
              if (untouchable(touched)) {
                await db.insertNagpraConsultationFileEvent(
                  tx,
                  who.organizationId,
                  "placing",
                  {
                    id: fileId,
                    consultationId: consultation,
                    sha256: received.sha256,
                    size: received.size,
                  },
                  who.actor,
                  undefined,
                  true,
                );
              }
              if (scanning) await queueScan(tx, who.organizationId, received.sha256);
              return { ok: true, value: Object.freeze({ file: existing, created: false }) };
            }
            // Counted again under the file lock: two uploads at once can't both pass.
            if (
              (await db.countNagpraConsultationFiles(tx, who.organizationId, consultation)) >=
              db.MAX_NAGPRA_CONSULTATION_FILES
            ) {
              return tooManyConsultationFiles(db.MAX_NAGPRA_CONSULTATION_FILES);
            }
            if (!(await organizationHasContent(tx, who.organizationId, received.sha256))) {
              const used = await organizationFileBytes(tx, who.organizationId);
              if (used + received.size > store.maxOrganizationBytes) return overQuota();
            }
            const file = await db.insertNagpraConsultationFile(
              tx,
              who.organizationId,
              {
                id: fileId,
                consultationId: consultation,
                sha256: received.sha256,
                size: received.size,
                mediaType: sniffMediaType(received.head),
                claimedType: claimed,
                name,
              },
              got.userId,
            );
            if (scanning) await queueScan(tx, who.organizationId, received.sha256);
            await store.place(received, prior);
            const touched = await store.touch(who.organizationId, received.sha256);
            await db.insertNagpraConsultationFileEvent(
              tx,
              who.organizationId,
              "attached",
              file,
              who.actor,
              undefined,
              untouchable(touched),
            );
            // The name is not logged (it can name people): the file's ID and size.
            await db.logNagpraDocumentEvent(
              tx,
              who.organizationId,
              got.doc.id,
              "consultation_file_added",
              { consultationId: consultation, fileId: file.id, size: file.size },
              got.userId,
            );
            return { ok: true, value: Object.freeze({ file, created: true }) };
          },
        );
        if (attached.ok) scans?.kick();
        return attached;
      } finally {
        await store?.discard(received).catch(() => undefined);
      }
    },

    async removeNagpraConsultationFile(context, documentId, consultationId, fileId) {
      const { reachNagpraConsultation } = await import("./nagpra-documents.js");
      const db = await import("@oculus/db/on-demand");
      return run(
        "removeNagpraConsultationFile",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true }>> => {
          const got = await reachNagpraConsultation(tx, who, documentId, consultationId, "write");
          if (!got.ok) return got;
          const consultation = got.consultation.id;
          await lockOrganizationFiles(tx, who.organizationId);
          const file = await db.readNagpraConsultationFile(
            tx,
            who.organizationId,
            consultation,
            fileId,
          );
          if (
            file === undefined ||
            !(await db.deleteNagpraConsultationFile(tx, who.organizationId, consultation, file.id))
          ) {
            return unknownConsultationFile();
          }
          const stamp = await store?.copyStamp(who.organizationId, file.sha256);
          const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
          await db.insertNagpraConsultationFileEvent(
            tx,
            who.organizationId,
            "removed",
            file,
            who.actor,
            mtime,
          );
          await db.logNagpraDocumentEvent(
            tx,
            who.organizationId,
            got.doc.id,
            "consultation_file_removed",
            { consultationId: consultation, fileId: file.id, size: file.size },
            got.userId,
          );
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },

    async nagpraConsultationFileContent(context, documentId, consultationId, fileId, use) {
      if (store === undefined) return NO_STORE;
      if (!(["download", "view"] as unknown[]).includes(use)) {
        return refusal(["use"], "invalid_use", "A file is read to download or to view.");
      }
      const { reachNagpraConsultation } = await import("./nagpra-documents.js");
      const { readNagpraConsultationFile } = await import("@oculus/db/on-demand");
      const found = await run(
        "nagpraConsultationFileContent",
        context,
        async (
          tx,
          who,
        ): Promise<
          ServiceResult<{
            readonly file: NagpraConsultationFile;
            readonly organizationId: OrganizationId;
          }>
        > => {
          const got = await reachNagpraConsultation(tx, who, documentId, consultationId, "read");
          if (!got.ok) return got;
          const file = await readNagpraConsultationFile(
            tx,
            who.organizationId,
            got.consultation.id,
            fileId,
          );
          if (file === undefined) return unknownConsultationFile();
          // Only after the person may see the file: its scan (S-040, D-113).
          const stored = await scanState(tx, who.organizationId, file.sha256);
          const unscanned = scanRefusal(
            shownScanState(
              scanning,
              stored,
              scans === undefined ? undefined : { bytes: file.size, scanLimit: scans.maxBytes },
            ),
            scanStalled(scanning, stored),
          );
          if (unscanned !== undefined) return unscanned;
          return { ok: true, value: { file, organizationId: who.organizationId } };
        },
      );
      if (!found.ok) return found;
      const { file, organizationId } = found.value;
      if (use === "view") {
        if (!VIEW_TYPES.has(file.mediaType)) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
        const gif = file.mediaType === "image/gif";
        if (gif && file.size > VIEW_GIF_BYTES) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
        const head = await store.readContent(
          organizationId,
          file.sha256,
          file.size,
          gif ? VIEW_GIF_BYTES : VIEW_HEADER_BYTES,
        );
        if (head === undefined) return missingCopy();
        if (!withinLimits(viewDimensions(file.mediaType, head, file.size), VIEW_LIMITS)) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
      }
      const open = await store.openContent(organizationId, file.sha256, file.size);
      if (open === undefined) return missingCopy();
      return { ok: true, value: Object.freeze({ file, open }) };
    },

    async mayAddDeedFormFile(context, form, check) {
      return run("mayAddDeedFormFile", context, async (tx, who) => {
        if (store === undefined) return NO_STORE;
        const refused = await deedFormTarget(tx, who, form);
        if (refused) return refused;
        const held = await listHeldDeedFormFiles(tx, who.organizationId, form.formKey);
        const heldBytes = held.reduce((sum, f) => sum + f.size, 0);
        const room = heldFormRoom(held.length, heldBytes, check.declaredBytes ?? 0);
        if (room) return room;
        const cap = Math.min(
          uploadLimit() ?? store.maxFileBytes,
          DEED_FORM_FILE_MAX_BYTES,
          DEED_FORM_BYTES_PER_FORM - heldBytes,
        );
        const declared = check.declaredBytes;
        const used = await organizationFileBytes(tx, who.organizationId);
        if (declared !== undefined) {
          if (declared > cap) return donorFileTooLarge();
          if (used + declared > store.maxOrganizationBytes) return overQuota();
        }
        if (await store.lowOnSpace(declared ?? 0)) return diskFull();
        return { ok: true, value: Object.freeze({ maxFileBytes: cap, usedBytes: used }) };
      });
    },

    async addDeedFormFile(context, form, received, options) {
      try {
        const fileId = randomUUID();
        if (received.size > DEED_FORM_FILE_MAX_BYTES) return donorFileTooLarge();
        if (scanning && received.size > scans.maxBytes) return tooLargeToScan();
        const mediaType = sniffMediaType(received.head);
        if (!DEED_FORM_FILE_TYPES.has(mediaType)) {
          return refusal(
            ["files"],
            "file_type_not_accepted",
            "Only photos (JPEG, PNG, GIF, WebP, HEIC, AVIF, TIFF), PDFs and plain-text lists can be sent.",
          );
        }
        // The intent, committed before any copy is placed, as attachAccessionFile's.
        const intent = await run(
          "deedFormFileIntent",
          context,
          async (tx, who): Promise<ServiceResult<true>> => {
            if (store === undefined) return NO_STORE;
            if (received.organizationId !== who.organizationId) {
              return refusal(
                ["files"],
                "wrong_organization",
                "The file was received for another organization.",
              );
            }
            const refused = await deedFormTarget(tx, who, form);
            if (refused) return refused;
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertDeedFormFileEvent(
              tx,
              who.organizationId,
              "placing",
              { id: fileId, sha256: received.sha256, size: received.size },
              who.actor,
              undefined,
              untouchable(touched),
            );
            return { ok: true, value: true };
          },
        );
        if (!intent.ok) return intent;
        const prior = await store?.inspect(received).catch(() => undefined);
        const added = await run(
          "addDeedFormFile",
          context,
          async (
            tx,
            who,
          ): Promise<
            ServiceResult<{ readonly file: HeldDeedFormFile; readonly created: boolean }>
          > => {
            if (store === undefined) return NO_STORE;
            if (received.organizationId !== who.organizationId) {
              return refusal(
                ["files"],
                "wrong_organization",
                "The file was received for another organization.",
              );
            }
            const name = cleanFileName(options.name);
            if (name === undefined) {
              return refusal(
                ["name"],
                "invalid_file_name",
                "The file name can't be kept as it is.",
              );
            }
            const claimed =
              options.claimedType === undefined ? null : options.claimedType.toLowerCase();
            if (claimed !== null && !isClaimedMediaType(claimed)) {
              return refusal(["claimedType"], "invalid_media_type", "Not a media type.");
            }
            const refused = await deedFormTarget(tx, who, form);
            if (refused) return refused;
            await lockOrganizationFiles(tx, who.organizationId);
            const back = await store.restoreFromTrash(who.organizationId, received.sha256);
            if (back !== "none") {
              await insertSystemEvent(tx, {
                actorId: null,
                kind: "files_restored",
                files: 1,
                bytes: received.size,
              });
            }
            // Counted again under the file lock: two uploads at once can't both pass.
            const held = await listHeldDeedFormFiles(tx, who.organizationId, form.formKey);
            const same = held.find(
              (f) => f.blockId === form.blockId && f.sha256 === received.sha256,
            );
            if (same !== undefined) {
              let touched = await store.touch(who.organizationId, received.sha256);
              if (touched === "missing") {
                await store.place(received, prior);
                touched = await store.touch(who.organizationId, received.sha256);
              }
              if (untouchable(touched)) {
                await insertDeedFormFileEvent(
                  tx,
                  who.organizationId,
                  "placing",
                  { id: fileId, sha256: received.sha256, size: received.size },
                  who.actor,
                  undefined,
                  true,
                );
              }
              if (scanning) await queueScan(tx, who.organizationId, received.sha256);
              return { ok: true, value: Object.freeze({ file: heldView(same), created: false }) };
            }
            const room = heldFormRoom(
              held.length,
              held.reduce((sum, f) => sum + f.size, 0),
              received.size,
            );
            if (room) return room;
            if (!(await organizationHasContent(tx, who.organizationId, received.sha256))) {
              const used = await organizationFileBytes(tx, who.organizationId);
              if (used + received.size > store.maxOrganizationBytes) return overQuota();
            }
            const address = options.clientAddress?.slice(0, 64);
            const file = await insertDeedFormFile(tx, {
              organizationId: who.organizationId,
              id: fileId,
              siteId: form.siteId,
              templateId: form.templateId,
              blockId: form.blockId,
              formKey: form.formKey,
              sha256: received.sha256,
              size: received.size,
              mediaType,
              claimedType: claimed,
              name,
              clientAddress: address === undefined || address === "" ? null : address,
              createdAt: new Date(Math.floor(clock().getTime())),
            });
            if (scanning) await queueScan(tx, who.organizationId, received.sha256);
            await store.place(received, prior);
            const touched = await store.touch(who.organizationId, received.sha256);
            await insertDeedFormFileEvent(
              tx,
              who.organizationId,
              "attached",
              file,
              who.actor,
              undefined,
              untouchable(touched),
            );
            return { ok: true, value: Object.freeze({ file: heldView(file), created: true }) };
          },
        );
        if (added.ok) scans?.kick();
        return added;
      } finally {
        await store?.discard(received).catch(() => undefined);
      }
    },

    async heldDeedFormFiles(context, formKey) {
      return run("heldDeedFormFiles", context, async (tx, who) => {
        if (who.actor !== DEED_FORM_ACTOR) return notPermitted();
        if (!isFormKey(formKey)) return { ok: true, value: Object.freeze([]) };
        const held = await listHeldDeedFormFiles(tx, who.organizationId, formKey);
        return { ok: true, value: Object.freeze(held.map(heldView)) };
      });
    },

    async removeDeedFormFile(context, formKey, fileId) {
      return run(
        "removeDeedFormFile",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true }>> => {
          if (who.actor !== DEED_FORM_ACTOR) return notPermitted();
          await lockOrganizationFiles(tx, who.organizationId);
          const file = await deleteHeldDeedFormFile(tx, who.organizationId, formKey, fileId);
          if (file === undefined) {
            return refusal(["fileId"], "unknown_file", "This form holds no such file.");
          }
          await logDonorFileRemoved(tx, who.organizationId, file, who.actor);
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },

    async expireDeedFormFiles() {
      const before = new Date(clock().getTime() - DEED_FORM_FILE_HOLD_MS);
      let expired = 0;
      // A batch at a time; each file in its own transaction under its organization's file lock.
      for (let round = 0; round < 20; round++) {
        const due = await listExpiredDeedFormFiles(db, before, 500);
        if (due.length === 0) break;
        for (const file of due) {
          const gone = await db.transaction(async (tx) => {
            await lockOrganizationFiles(tx, file.organizationId);
            const deleted = await deleteHeldDeedFormFile(
              tx,
              file.organizationId,
              file.formKey,
              file.id,
            );
            if (deleted === undefined) return false;
            await logDonorFileRemoved(tx, file.organizationId, deleted, DEED_FORM_ACTOR);
            return true;
          });
          if (gone) expired++;
        }
        if (due.length < 500) break;
      }
      return expired;
    },

    async listDeedSubmissionFiles(context, submissionId) {
      return run("listDeedSubmissionFiles", context, async (tx, who) => {
        const refused = await donorStaff(tx, who);
        if (refused) return refused;
        const files = await listSubmissionFiles(tx, who.organizationId, submissionId);
        return { ok: true, value: await withScans(tx, who.organizationId, files) };
      });
    },

    async deedSubmissionFileContent(context, submissionId, fileId, use) {
      if (store === undefined) return NO_STORE;
      if (!(["download", "view"] as unknown[]).includes(use)) {
        return refusal(["use"], "invalid_use", "A file is read to download or to view.");
      }
      const found = await run(
        "deedSubmissionFileContent",
        context,
        async (
          tx,
          who,
        ): Promise<
          ServiceResult<{ readonly file: DeedFormFile; readonly organizationId: OrganizationId }>
        > => {
          const refused = await donorStaff(tx, who);
          if (refused) return refused;
          const file = await submissionFileById(tx, who.organizationId, submissionId, fileId);
          if (file === undefined) {
            return refusal(["fileId"], "unknown_file", "The signed form has no such file.");
          }
          // Only after the person may see the file: its scan (S-040, D-113).
          const unscanned = scanRefusal(
            shownScanState(
              scanning,
              await scanState(tx, who.organizationId, file.sha256),
              scans === undefined ? undefined : { bytes: file.size, scanLimit: scans.maxBytes },
            ),
          );
          if (unscanned !== undefined) return unscanned;
          return { ok: true, value: { file, organizationId: who.organizationId } };
        },
      );
      if (!found.ok) return found;
      const { file, organizationId } = found.value;
      if (use === "view") {
        // Shown in the browser only as accession files are: a plain image or PDF within limits.
        if (!VIEW_TYPES.has(file.mediaType)) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
        const gif = file.mediaType === "image/gif";
        if (gif && file.size > VIEW_GIF_BYTES) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
        const head = await store.readContent(
          organizationId,
          file.sha256,
          file.size,
          gif ? VIEW_GIF_BYTES : VIEW_HEADER_BYTES,
        );
        if (head === undefined) return missingCopy();
        if (!withinLimits(viewDimensions(file.mediaType, head, file.size), VIEW_LIMITS)) {
          return refusal(["fileId"], "not_viewable", "This file can only be downloaded.");
        }
      }
      const open = await store.openContent(organizationId, file.sha256, file.size);
      if (open === undefined) return missingCopy();
      return { ok: true, value: Object.freeze({ file, open }) };
    },

    async deedOfGift(context, recordId) {
      return run(
        "deedOfGift",
        context,
        async (tx, who): Promise<ServiceResult<DeedOfGiftPanel>> => {
          if (!isRecordId(recordId)) {
            return refusal(
              ["recordId"],
              "invalid_id",
              "A record ID is a lowercase version 4 UUID.",
            );
          }
          // The record as the person may read it (another organization's,
          // or one they can't see, is the usual unknown_record) ...
          const readableRecord = await mayChange(tx, who, recordId, "share", []);
          if (!readableRecord.ok) return readableRecord;
          // ... and the deed only for people who work with donors (D-036).
          const access = await readAccess(tx, who.organizationId, who.actor);
          if (!access.ok) return access;
          if (!holdsDonorPermission(access.value, "donors.view")) return notPermitted();
          // The oldest producing accession the person may see: one
          // connected to their donor sites (S-059b, D-148). One they may not
          // see is passed over, and with none the panel answers as for a
          // record no accession produced, so it never tells them one exists
          // (S-095a).
          let producing:
            { readonly accessionId: string; readonly deedStatus: string | null } | undefined;
          const sites = donorSites(access.value, "donors.view");
          for (const stored of await accessionsProducing(tx, who.organizationId, recordId)) {
            const definition = stored.definition as { id?: unknown; deedStatus?: unknown };
            if (typeof definition.id !== "string") continue;
            if (await accessionConnected(tx, who.organizationId, sites, stored.definition)) {
              producing = {
                accessionId: definition.id,
                deedStatus:
                  typeof definition.deedStatus === "string" ? definition.deedStatus : null,
              };
              break;
            }
          }
          if (producing === undefined) {
            const none: DeedOfGiftPanel = { accession: null };
            return { ok: true, value: Object.freeze(none) };
          }
          const files = await listStoredAccessionFiles(
            tx,
            who.organizationId,
            producing.accessionId,
          );
          // The change that made it signed: the newest change to `signed`;
          // a later change of only the signing day keeps it signed. The day
          // is the one the newest change gives: none once it was taken off,
          // never an earlier one (Stage 2 review). Read from the whole log,
          // so 200 later day-only corrections can't hide it (R1 review).
          let signing: NonNullable<DeedOfGiftPanel["accession"]>["signing"] = null;
          if (producing.deedStatus === "signed") {
            signing =
              (await readDeedSigning(tx, who.organizationId, producing.accessionId)) ?? null;
          }
          return {
            ok: true,
            value: Object.freeze({
              accession: Object.freeze({
                id: producing.accessionId,
                deedStatus: producing.deedStatus,
                signing,
                files: await withScans(tx, who.organizationId, files),
              }),
            }),
          };
        },
      );
    },

    async deedHistory(context, accessionId) {
      return run("deedHistory", context, async (tx, who) => {
        const refused = await accessionAllowed(tx, who, accessionId, "donors.view");
        if (refused) return refused;
        return { ok: true, value: await readDeedEvents(tx, who.organizationId, accessionId) };
      });
    },

    fileUploadLimit() {
      return uploadLimit();
    },

    async fileScanStatus(context) {
      return run("fileScanStatus", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return notPermitted();
        const counts = await scanCounts(
          tx,
          who.organizationId,
          scanning ? scans.maxBytes : undefined,
        );
        return { ok: true, value: Object.freeze({ scanning, counts }) };
      });
    },

    async rescanFiles(context) {
      const result = await run(
        "rescanFiles",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly queued: number }>> => {
          const access = await readAccess(tx, who.organizationId, who.actor);
          if (!access.ok) return access;
          if (!access.value.systemManager) return notPermitted();
          if (!scanning) {
            return refusal(
              ["files"],
              "scanning_off",
              "No virus scanner is set up on this server, so nothing can be scanned.",
            );
          }
          const queued = await rescanContents(tx, who.organizationId, who.actor);
          return { ok: true, value: Object.freeze({ queued }) };
        },
      );
      if (result.ok) scans?.kick();
      return result;
    },

    async listQuarantinedFiles(context) {
      return run("listQuarantinedFiles", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return notPermitted();
        return { ok: true, value: await listQuarantined(tx, who.organizationId) };
      });
    },

    async releaseQuarantinedFile(context, release) {
      const result = await run(
        "releaseQuarantinedFile",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly released: true }>> => {
          const access = await readAccess(tx, who.organizationId, who.actor);
          if (!access.ok) return access;
          if (!access.value.systemManager) return notPermitted();
          const { sha256, signature } = release;
          const reason =
            typeof release.reason === "string" ? release.reason.trim() : release.reason;
          if (!isSha256Hex(sha256)) {
            return refusal(["sha256"], "invalid", "Not a file's SHA-256.");
          }
          if (!isScanSignature(signature)) {
            return refusal(["signature"], "invalid", "Not a virus scanner's signature name.");
          }
          if (!isReleaseReason(reason)) {
            return refusal(
              ["reason"],
              "invalid",
              "Say why this is a false positive, in at most 1,000 characters on one line.",
            );
          }
          // Without a scanner a released file would be served unscanned.
          if (!scanning) {
            return refusal(
              ["files"],
              "scanning_off",
              "No virus scanner is set up on this server, so a released file couldn't be scanned again.",
            );
          }
          // A content nothing stored names (no catalog file, deed scan,
          // logo or other kind in stored_contents, S-111) is never scanned
          // again (the queue takes named contents only) and, once out of
          // quarantine, is the purge's to delete: nothing to release. One larger than
          // the scanner takes could never be found clean.
          // Under the organization's file lock, as removing a file is: the
          // last file naming the content can't go between this check and
          // the release (S-084).
          await lockOrganizationFiles(tx, who.organizationId);
          const size = await namedContentSize(tx, who.organizationId, sha256);
          if (size === undefined) {
            return refusal(["sha256"], "not_quarantined", "This file isn't quarantined.");
          }
          if (size > scans.maxBytes) return tooLargeToScan();
          const outcome = await releaseQuarantine(
            tx,
            who.organizationId,
            sha256,
            signature,
            who.actor,
            reason,
          );
          if (outcome === "not_quarantined") {
            return refusal(["sha256"], "not_quarantined", "This file isn't quarantined.");
          }
          if (outcome === "changed") {
            return refusal(
              ["signature"],
              "scan_changed",
              "The scanner found something else in this file since the page was loaded.",
            );
          }
          return { ok: true, value: Object.freeze({ released: true as const }) };
        },
      );
      if (result.ok) scans?.kick();
      return result;
    },

    async scanQueuedFiles() {
      if (scans === undefined || store === undefined) {
        return Object.freeze({ queued: 0, clean: 0, infected: 0, failed: 0 });
      }
      return scans.runOnce();
    },

    async stopFileScans() {
      await scans?.stop();
    },
  };
}

/**
 * `no_session` unless `sessionId` is a usable full session of the actor
 * (S-060b). Read only, and called once the transaction holds the person's
 * row, so the session's own row is never locked here (S-060's review; the
 * API's watch is what keeps the session in use during a transfer). No
 * session (a job, a test): nothing to check.
 */
export async function stillSignedIn(
  tx: Queryable,
  who: { readonly actor: string },
  sessionId: string | undefined,
): Promise<ServiceRefusal | undefined> {
  if (sessionId === undefined) return undefined;
  const user = who.actor.startsWith("user:") ? who.actor.slice(5) : undefined;
  if (user === undefined || !(await sessionIsUsable(tx, sessionId, user))) {
    return refusal([], "no_session", "Sign in again.");
  }
  return undefined;
}
