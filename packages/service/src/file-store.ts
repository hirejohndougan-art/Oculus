/**
 * The file store on local disk (M-002, D-086): where uploaded bytes go.
 *
 * Layout under the configured folder (`OCULUS_FILES_DIR`, an absolute path
 * to an existing directory owned by the server's user and writable by it
 * alone):
 *
 *     <dir>/<organization id>/sha256/<first two hex digits>/<sha256>
 *     <dir>/<organization id>/incoming/<random>.part
 *
 * Every path is built from an organization ID (checked as a UUID) and a
 * SHA-256 this module computed itself, or a random name; **no part of a
 * path ever comes from a client** (a file's original name is metadata in
 * the database only). One copy per organization and content: two assets
 * holding the same bytes share it, and organizations never share one
 * (D-019). **No link is ever followed below the root**: every folder on the
 * way is checked with `lstat` (a real directory, ours, not writable by
 * group or others) before it is used, and files are opened `O_NOFOLLOW`.
 *
 * `receive` streams a body into a new temporary file (`O_EXCL`,
 * `O_NOFOLLOW`, mode 0600) while hashing and counting it. It stops as soon
 * as the per-file cap, the organization's total (what it stores plus every
 * upload of it in flight in this process) or the free-space floor would be
 * passed, removing the partial file before it returns; then it fsyncs, and
 * reads the file back to check the SHA-256 again. The result is an opaque
 * handle; its temporary path stays in this module.
 *
 * **In pieces** (S-3110): a file larger than the host lets through in one
 * request arrives as many (`beginPieces`, `addPiece`), each written at its
 * own place in `incoming/<random>-<size>.<person>.upload`, and is hashed
 * whole and handed over as any received file by `finishPieces`. The random
 * digits and size are the one part of a path a client sends back, checked to
 * be only that.
 *
 * `place` (called by the service inside the attach transaction, under the
 * organization's file lock) hard-links the temporary file to its content
 * path (or renames it there, on a file system without hard links), removes
 * the temporary name and fsyncs the folders, all before the lock is
 * released, so a stored copy has exactly one link. If the content is
 * already there it is kept only when it is a regular file with one link,
 * owned by us, of the same size and SHA-256 (hashed by `inspect` before the
 * lock, and still the same size, time and inode under it; nothing is hashed
 * under the lock, S-171); anything else is replaced in one step by rename.
 * Nothing is ever written in place. `discard` removes
 * the temporary file and releases its share of the organization's total.
 *
 * **The folder belongs to one install**: a marker file in its root
 * (`STORE_MARKER`) holds the install's ID, which the database holds too
 * (the service's `bindFileStore`), and the folder's lease epoch, which must
 * equal the database's current one. Servers note themselves in
 * `.oculus-servers` (`claimServer`), so a second database on this machine
 * can't use the folder at the same time.
 *
 * **Nothing automatic deletes a stored copy** (D-086, fourth review). The
 * automatic sweep (the service's `sweepFiles`) only removes temporary
 * uploads (`staleIncoming`: older than an upload may run, by the file
 * system's own clock, never one this process is still writing). Every
 * attach sets the stored copy's times to now by the file system's own clock
 * (`touch`), so its time shows its last use in any database.
 *
 * **The purge's trash** (S-052, D-086): the service's purge moves a copy
 * whose time is still the one logged with its removal into
 * `<organization>/trash/<sha256>/content` by one rename (`trashContent`,
 * step 1), with its thumbnails beside it and a `marked` file whose time is
 * the file system's at that moment; a later run deletes it from there
 * (`deleteTrashed`, step 2) only if its time is still the same. An upload of
 * the same content puts it back first (`restoreFromTrash`).
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import {
  close as closeDescriptor,
  closeSync,
  constants,
  createReadStream,
  fstat as statDescriptor,
  fstatSync,
  open as openDescriptor,
  openSync,
  read as readDescriptor,
  rmSync,
  type Mode,
  type OpenMode,
  type PathLike,
} from "node:fs";
import {
  link,
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  statfs,
  utimes,
  writeFile,
} from "node:fs/promises";
import { hostname } from "node:os";
import { isAbsolute, join } from "node:path";
import type { Readable } from "node:stream";
import { SNIFF_BYTES, isOrganizationId, isSha256Hex, type OrganizationId } from "@oculus/core";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import type { ImageWatermark } from "@oculus/core/image-rights";
import { RENDERING_VERSION } from "./thumbnail-worker.js";
import { LEASE_LOCK, LeaseLockBusy, hostKey, leaseGenerations, leaseLock } from "./lease-lock.js";

/** A thumbnail key's form: `""` (no recipe) or `k` and 24 hex digits (S-437b3). */
export const THUMBNAIL_ADJUST_KEY = /^(?:|k[0-9a-f]{24})$/;

/**
 * A recipe's thumbnail key (`thumbnailAdjustKey`, S-437b3); `""` for none.
 * The recipe's code is loaded only for a file that has one, never at
 * one-request start-up.
 */
export async function thumbnailAdjustKeyOf(
  adjust: ImageAdjustment | undefined,
  mark?: ThumbnailMark,
): Promise<string> {
  if (adjust === undefined && mark === undefined) return "";
  const { thumbnailAdjustKey } = await import("./adjusted-thumbnails.js");
  if (mark === undefined) return thumbnailAdjustKey(adjust);
  const { markKey } = await import("@oculus/core/watermark");
  return thumbnailAdjustKey(adjust, markKey(mark.text, mark.mark, mark.logo?.cells));
}

/**
 * A watermark drawn on a public thumbnail or capped copy (T-158d2): the
 * text (the public site's name) and the mark. Its key goes into the
 * thumbnail's name with the recipe's.
 */
export interface ThumbnailMark {
  readonly text: string;
  readonly mark: ImageWatermark;
  /**
   * A logo watermark's cells (T-158d2b2b2), when the mark is the logo's
   * and its cells are made: then the logo is drawn instead of the text.
   */
  readonly logo?: LogoMark;
}

/** A site logo's watermark cells (core's `logoCells`) and the logo's content they came from. */
export interface LogoMark {
  readonly sha256: string;
  readonly cells: readonly string[];
}

/**
 * The size folder a logo's watermark cells are kept in (T-158d2b2b2),
 * beside the thumbnails; a wanted note for this size asks for them.
 */
export const LOGO_CELLS_SIZE = "logo";

/** The longest watermark text a wanted note carries. */
const MAX_MARK_TEXT = 200;

/**
 * The name a remembered refusal is cached under (beside `<sha256>.`): `v2`
 * since T-074a decodes large JPEGs, so refusals the older decoder left
 * (`v1.none`) are tried again once.
 */
const REFUSAL_MARKER = "v2.none";
/**
 * A thumbnail's name ends in the version of how it was made (S-079b): one
 * made the old way (`.v1.jpg`, or an older version) is never read, made
 * again under the new name, and the old file goes with its copy.
 */
const THUMBNAIL_JPEG = `${RENDERING_VERSION}.jpg`;

export { LEASE_LOCK, LeaseLockBusy, leaseGenerations };

/** Bytes in a mebibyte. */
const MIB = 1024 * 1024;
/** The default largest file: 2 GiB (S-3110; larger ones arrive in pieces). */
export const DEFAULT_MAX_FILE_BYTES = 2048 * MIB;
/** The default total per organization: 20 GiB. */
export const DEFAULT_MAX_ORGANIZATION_BYTES = 20 * 1024 * MIB;
/** No cap may be set above this: 1 TiB (0038's column check). */
export const MAX_CAP_BYTES = 1024 * 1024 * MIB;
/** The default free-space floor: 5% of the disk or 2 GiB, whichever is smaller. */
export const DEFAULT_MIN_FREE_BYTES = 2 * 1024 * MIB;
export const DEFAULT_MIN_FREE_FRACTION = 0.05;
/** How often the free space is looked at again while a file streams in. */
const FREE_SPACE_EVERY = 64 * MIB;
/** A copy in parts' file nothing was added to for this long is swept (S-541). */
const STALE_PART_FILE_MS = 7 * 24 * 60 * 60_000;
/** An upload in pieces with no new piece for this long is swept (S-3110): two days to carry on. */
export const STALE_PIECES_MS = 2 * 24 * 60 * 60_000;
/** Uploads in pieces one person may have unfinished at once (S-3110). */
export const MAX_PIECES_PER_PERSON = 20;
/** `<random>-<size>`: what the browser is given. The owner's ID is added to it on disk. */
const PIECES_ID = /^[0-9a-f]{32}-([1-9][0-9]{0,15})$/;
const PIECES_FILE = /^[0-9a-f]{32}-([1-9][0-9]{0,15})\.([0-9a-f-]{36})\.upload$/;
const PERSON_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Bytes `start` to `end` of a stored copy, both counted from 0 and included (T-141a). */
export interface ContentSlice {
  readonly start: number;
  readonly end: number;
}

/** Opens a stream of a stored copy, or of one slice of it (T-141a). */
export type ContentOpener = (slice?: ContentSlice) => Readable;

export interface FileStoreOptions {
  /** An absolute path to an existing directory, ours and writable by us alone. */
  readonly dir: string;
  /** The largest file, in bytes (default 2 GiB). */
  readonly maxFileBytes?: number;
  /** The most an organization may store, each content once (default 20 GiB). */
  readonly maxOrganizationBytes?: number;
  /**
   * Uploads are refused when they would leave less than this free on the
   * disk (default: 5% of it or 2 GiB, whichever is smaller). 0 turns the
   * check off.
   */
  readonly minFreeBytes?: number;
  /** The free space on the disk (tests). Default: `statfs`. */
  readonly freeSpace?: (dir: string) => Promise<{ free: number; total: number }>;
  /** How often a held lease lock's time moves on (tests). Default 20 seconds. */
  readonly leaseLockBeatMs?: number;
}

/** A received file: what the service needs, and nothing that names a path. */
export interface ReceivedFile {
  readonly organizationId: OrganizationId;
  readonly sha256: string;
  readonly size: number;
  /** The first bytes (at most `SNIFF_BYTES`), for sniffing the media type. */
  readonly head: Uint8Array;
}

/** What `inspect` found at a content path, for `place` to check again under the lock. */
export interface PlaceCheck {
  readonly mtimeNs: bigint;
  readonly size: number;
  readonly ino: bigint;
  /** A plain copy of ours with one link holding exactly the received content. */
  readonly same: boolean;
}

/** A stored copy's time and size (`copyStamp`). */
export interface CopyStamp {
  readonly mtimeNs: bigint;
  readonly mtimeMs: number;
  readonly size: number;
}

/** One content in an organization's trash (`trashEntries`). */
export interface TrashEntry {
  readonly sha256: string;
  readonly size: number;
  /** The trashed copy's time (a rename keeps it); 0 when stuck. */
  readonly mtimeNs: bigint;
  /** When it was moved there, by the file system's clock (its `marked` file); NaN if unmarked. */
  readonly markedMs: number;
  /**
   * The trashed copy isn't a plain file of ours with one link (a second
   * hard link, another owner, a group- or world-writable mode, a link):
   * the purge never deletes, restores or records it, and reports it for a
   * person to look at.
   */
  readonly stuck: boolean;
}

export type ReceiveRefusal = "file_too_large" | "empty_file" | "quota_exceeded" | "disk_full";

export type ReceiveResult =
  | { readonly ok: true; readonly file: ReceivedFile }
  | { readonly ok: false; readonly code: ReceiveRefusal };

/** The marker file in the root that names the install the folder belongs to. */
export const STORE_MARKER = ".oculus-store-id";

/**
 * What the marker holds: the install's ID (line 1), the identity of the
 * database that last bound or adopted the folder (line 2, for people to
 * read; nothing is decided by it), and the folder's lease epoch (line 3,
 * which must equal the database's current epoch, D-086's fourth review).
 */
export interface StoreMarker {
  readonly storeId: string;
  readonly database?: string;
  readonly epoch?: string;
}

/** Where the servers using the folder note themselves (`claimServer`). */
const SERVERS_FOLDER = ".oculus-servers";
/** How often a running server moves its note's time on (5 minutes). */
const SERVER_NOTE_BEAT_MS = 5 * 60_000;
/** A note whose PID can't be checked is stale this long after its last move (30 minutes). */
const SERVER_NOTE_STALE_MS = 30 * 60_000;

const MARKER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MARKER_DATABASE = /^[0-9A-Za-z_.:-]{1,100}$/;

export interface ReceiveOptions {
  /** The declared length, if any: held against the free-space floor from the start. */
  readonly declaredBytes?: number;
  /** Aborts the upload (the partial file is removed). */
  readonly signal?: AbortSignal;
  /** What the organization stores now (each content once), for its total. */
  readonly usedBytes?: number;
  /**
   * A cap below the store's own (`maxFileBytes`), such as the virus
   * scanner's limit (S-040): passed, the upload stops there as
   * `file_too_large`. Never raises the store's cap.
   */
  readonly maxBytes?: number;
}

export interface FileStore {
  /** The folder itself (its `.oculus-fonts/` holds the printed forms' downloaded fonts, S-127d). */
  readonly dir?: string;
  readonly maxFileBytes: number;
  readonly maxOrganizationBytes: number;
  /**
   * Streams `chunks` into a temporary file; see the module header. Throws if
   * the stream fails (the client went away) or the signal fires, also after
   * removing the partial file.
   */
  receive(
    organizationId: OrganizationId,
    chunks: AsyncIterable<Uint8Array>,
    options?: ReceiveOptions,
  ): Promise<ReceiveResult>;
  /** Whether `extra` more bytes would leave the disk below the free-space floor. */
  lowOnSpace(extra: number): Promise<boolean>;
  /** The marker in the root, if there is one. */
  readMarker(): Promise<StoreMarker | undefined>;
  /** Writes the marker (only into a folder that has none). */
  writeMarker(marker: Required<StoreMarker>): Promise<void>;
  /** Replaces the marker in one step (a rename), fsynced. */
  replaceMarker(marker: Required<StoreMarker>): Promise<void>;
  /** Whether another server is writing the marker right now (its temporary file exists). */
  markerInProgress(): Promise<boolean>;
  /** Milliseconds since the marker last changed, by the file system's own clock. */
  markerAge(): Promise<number | undefined>;
  /**
   * Notes this server as using the folder for `key` (the database and where
   * it lives) until `release` or the process ends. The note is made first,
   * whole, under a name no other server uses, and the others are read
   * after: of two servers starting at once with different keys, at least
   * one sees the other, and is refused (often both are). Refused when
   * another live server on this machine uses the folder for another key:
   * two databases must never share one folder (D-086).
   */
  claimServer(
    key: string,
  ): Promise<{ readonly ok: true; release(): void } | { readonly ok: false }>;
  /** Whether the root holds anything at all. */
  isEmpty(): Promise<boolean>;
  /** Marks the store as checked against the database: the sweep may delete. */
  bind(storeId: string): void;
  /** The install ID the store was bound to, if it has been. */
  readonly boundTo: () => string | undefined;
  /**
   * Sets a stored copy's access and modification times to now by the file
   * system's own clock (every attach calls it): `missing` when there is no
   * plain copy of our own there (`place` replaces anything else);
   * `unchanged` when the file system wouldn't change its time (then the
   * purge must never take the content: the caller records so).
   */
  touch(
    organizationId: OrganizationId,
    sha256: string,
  ): Promise<"touched" | "missing" | "unchanged">;
  /**
   * What is at a received file's content path now, hashed (call it before
   * taking the organization's file lock, so nothing is hashed under it):
   * `place` then trusts that verdict only if the copy's size, time and inode
   * are still the same.
   */
  inspect(file: ReceivedFile): Promise<PlaceCheck | undefined>;
  /**
   * Puts the received bytes at their content path (see the module header).
   * Nothing is hashed (it runs under the organization's file lock, S-171):
   * with `prior` (from `inspect`), a copy there that still matches it (size,
   * time and inode) is kept if it was the same content; anything else, and
   * any copy there when there is no `prior`, is replaced by the received
   * bytes.
   */
  place(file: ReceivedFile, prior?: PlaceCheck): Promise<"stored" | "already_stored">;
  /** Removes the temporary file and releases its share; safe to call more than once. */
  discard(file: ReceivedFile): Promise<void>;
  /**
   * A copy written in parts across several runs (S-541: the second
   * location's files too large to copy in one): the content's own partial
   * file in the organization's incoming folder (`<sha256>.resume`). Its
   * stamp (modification time in nanoseconds and size, `"<ns>:<size>"`) when
   * it is a plain file of ours with one link; `undefined` otherwise.
   */
  partStamp(organizationId: OrganizationId, sha256: string): Promise<string | undefined>;
  /**
   * Writes `chunks` into the partial file from `fromBytes` (0 starts it
   * again; otherwise the file must be a plain file of ours holding at least
   * that many bytes, and anything past them is cut off first), fsyncs it,
   * then reads the bytes just written back and checks them against what was
   * written. Returns the file's new size and stamp. On a failed write, a
   * read-back that differs, a stop (`signal`) or a broken stream, the file
   * is cut back to `fromBytes` and the error thrown; `restart` when the file
   * isn't there as said (the caller starts again from 0); `disk_full` at the
   * free-space floor (cut back too).
   */
  appendPart(
    organizationId: OrganizationId,
    sha256: string,
    fromBytes: number,
    chunks: AsyncIterable<Uint8Array>,
    options?: { readonly signal?: AbortSignal; readonly declaredBytes?: number },
  ): Promise<
    | { readonly ok: true; readonly size: number; readonly stamp: string }
    | { readonly ok: false; readonly code: "restart" | "disk_full" }
  >;
  /**
   * Hands a finished partial file over as a received file (`place` and
   * `discard` take it), when it is a plain file of ours of exactly `size`
   * bytes. Its SHA-256 is the caller's to have checked (it hashed every
   * byte as it was written, and each part was read back): `sha256` is
   * taken as said. `undefined` when the file isn't right.
   */
  finishPart(
    organizationId: OrganizationId,
    sha256: string,
    size: number,
  ): Promise<ReceivedFile | undefined>;
  /** Removes a partial file; gone already is fine. */
  dropPart(organizationId: OrganizationId, sha256: string): Promise<void>;
  /**
   * An upload in pieces (S-3110): one file larger than the host lets through
   * in one request, sent as many. Its file is `incoming/<id>.<person>.upload`,
   * where `<id>` is random digits and the whole file's size, so only the
   * person who started it can reach it, and any process can carry it on.
   *
   * `beginPieces` starts one of `size` bytes, held against the
   * organization's total (`usedBytes`) with every other unfinished one.
   */
  beginPieces(
    organizationId: OrganizationId,
    person: string,
    size: number,
    usedBytes: number,
  ): Promise<
    | { readonly ok: true; readonly id: string }
    | {
        readonly ok: false;
        readonly code: "file_too_large" | "quota_exceeded" | "disk_full" | "too_many_uploads";
      }
  >;
  /** How many bytes have arrived, from the start without a gap; `undefined` for no such upload. */
  piecesReceived(
    organizationId: OrganizationId,
    person: string,
    id: string,
  ): Promise<number | undefined>;
  /**
   * Writes one piece at `at`, which may be no later than what has arrived
   * (`out_of_order`). Bytes are only ever written at their own place and
   * nothing is cut off, so a piece sent twice, or one arriving late beside
   * its own second try, leaves the same file. A broken stream keeps what
   * arrived and throws.
   */
  addPiece(
    organizationId: OrganizationId,
    person: string,
    id: string,
    at: number,
    chunks: AsyncIterable<Uint8Array>,
    options?: { readonly signal?: AbortSignal },
  ): Promise<
    | { readonly ok: true; readonly received: number }
    | {
        readonly ok: false;
        readonly code: "missing" | "out_of_order" | "file_too_large" | "disk_full";
        readonly received: number;
      }
  >;
  /**
   * Hands a whole one over as a received file (`place` and `discard` take
   * it), its SHA-256 read from the disk. It leaves its own name first, so of
   * two calls one gets it. `undefined` when it isn't there or isn't whole.
   */
  finishPieces(
    organizationId: OrganizationId,
    person: string,
    id: string,
  ): Promise<ReceivedFile | undefined>;
  /** Gives one up; gone already is fine. */
  dropPieces(organizationId: OrganizationId, person: string, id: string): Promise<void>;
  /** Where the content is stored (for reading in M-003 and in tests). */
  pathFor(organizationId: OrganizationId, sha256: string): string;
  /**
   * A stored copy, checked before anything is read (M-003): every folder on
   * the way a real directory of ours, the file a regular file of ours with
   * one link and exactly `size` bytes. Returns a function that opens a
   * stream of it (`O_NOFOLLOW`), or `undefined` when the copy is missing
   * or isn't what it should be. Given a slice (T-141a), the stream holds
   * just those bytes.
   */
  openContent(
    organizationId: OrganizationId,
    sha256: string,
    size: number,
  ): Promise<ContentOpener | undefined>;
  /**
   * A stored copy opened for reading (T-072: handed to the thumbnail
   * decoder process, which reads it itself), checked as `openContent`
   * checks it and again on the descriptor after opening (`O_NOFOLLOW`; a
   * regular file of ours, one link, exactly `size` bytes). The caller
   * closes it. `undefined` when it is missing or isn't right.
   */
  openContentDescriptor(
    organizationId: OrganizationId,
    sha256: string,
    size: number,
  ): Promise<number | undefined>;
  /**
   * Up to `maxBytes` of a stored copy from its start, checked as
   * `openContent` checks it; `undefined` when it is missing or isn't right.
   */
  readContent(
    organizationId: OrganizationId,
    sha256: string,
    size: number,
    maxBytes: number,
  ): Promise<Uint8Array | undefined>;
  /**
   * A cached thumbnail (M-003): its JPEG bytes, `"none"` when an earlier
   * attempt found it can't be made, or `undefined` when nothing is cached.
   * Kept per organization beside the copies (`thumbnails/<size>/<2
   * hex>/<sha256>.r1q80.jpg` (the rendering version) or `.v2.none`), checked as the copies are.
   */
  readThumbnail(
    organizationId: OrganizationId,
    sha256: string,
    size: string,
    /** The file's recipe's thumbnail key (S-437b3, `thumbnailAdjustKey`); `""` for none. */
    adjustKey?: string,
  ): Promise<
    Uint8Array | "none" | { readonly timedOutAt: number; readonly notHere?: true } | undefined
  >;
  /**
   * Whether a thumbnail's JPEG is cached (T-158c), without reading it: for
   * a page that only links to a capped public copy. Optional: a store
   * without it is read with `readThumbnail`.
   */
  hasThumbnail?(
    organizationId: OrganizationId,
    sha256: string,
    size: string,
    adjustKey?: string,
  ): Promise<boolean>;
  /**
   * Caches a thumbnail, `"none"` (the decoder refused it: never tried
   * again), `"timeout"` (too slow: tried again after a while) or
   * `"not_here"` (too large to make in process, T-111f: tried again after
   * a while, and said so meanwhile, S-172): written
   * to a temporary file, then renamed into place. Kept only while the
   * content's copy is in place: one written for a copy that has gone (to
   * the trash, say) is taken out again at once.
   */
  writeThumbnail(
    organizationId: OrganizationId,
    sha256: string,
    size: string,
    jpeg: Uint8Array | "none" | "timeout" | "not_here",
    /**
     * The recipe's thumbnail key (S-437b3): a JPEG is named with it; the
     * markers stay per content (what the decoder says of the file).
     */
    adjustKey?: string,
  ): Promise<void>;
  /**
   * A site logo's watermark cells (T-158d2b2b2), kept beside the
   * thumbnails (`thumbnails/logo/<2 hex>/<sha256>.cells1.txt`, named by the
   * logo's content: the same bytes give the same cells), checked again
   * when read (core's `isLogoCells`); `undefined` when none are kept.
   * Markers (refused, timed out) are `readThumbnail`'s, for the size
   * `LOGO_CELLS_SIZE`. Optional: a store without it never draws a logo.
   */
  readLogoCells?(
    organizationId: OrganizationId,
    sha256: string,
  ): Promise<readonly string[] | undefined>;
  /** Keeps a logo's cells (T-158d2b2b2): written to a temporary file, then renamed into place. */
  writeLogoCells?(
    organizationId: OrganizationId,
    sha256: string,
    cells: readonly string[],
  ): Promise<void>;
  /**
   * Notes that a thumbnail of `size` is wanted for a content (S-194): a
   * public card asked for one that isn't cached. Never decodes anything:
   * the background job makes it (`wantedThumbnails`). A small file beside
   * the thumbnails (`thumbnails/wanted/<2 hex>/<sha256>.<size>.want`,
   * holding the stored copy's media type and size), written once, kept
   * only while the copy is, and trashed with it.
   */
  wantThumbnail(
    organizationId: OrganizationId,
    sha256: string,
    size: string,
    copy: {
      readonly mediaType: string;
      readonly bytes: number;
      /** The file's recipe (S-437b3): the note carries it, named by its key. */
      readonly adjust?: ImageAdjustment | undefined;
      /** A watermark (T-158d2): the note carries it too, in the same key. */
      readonly mark?: ThumbnailMark | undefined;
    },
  ): Promise<void>;
  /** Up to `max` wanted thumbnails of an organization (S-194), by content, with their failed attempts. */
  wantedThumbnails(
    organizationId: OrganizationId,
    max: number,
  ): Promise<
    readonly {
      readonly sha256: string;
      readonly size: string;
      readonly mediaType: string;
      readonly bytes: number;
      readonly attempts: number;
      /** The recipe the thumbnail is wanted with (S-437b3), checked again. */
      readonly adjust?: ImageAdjustment;
      /** The watermark it is wanted with (T-158d2), checked again. */
      readonly mark?: ThumbnailMark;
    }[]
  >;
  /** Removes a note `wantThumbnail` left (S-194); gone already is fine. */
  dropWantedThumbnail(
    organizationId: OrganizationId,
    sha256: string,
    size: string,
    adjust?: ImageAdjustment,
    mark?: ThumbnailMark,
  ): Promise<void>;
  /**
   * Counts one failed attempt on a note (S-194), rewritten in place by a
   * rename; nothing when the note has gone.
   */
  failedWantedThumbnail(
    organizationId: OrganizationId,
    sha256: string,
    size: string,
    want: {
      readonly mediaType: string;
      readonly bytes: number;
      readonly attempts: number;
      readonly adjust?: ImageAdjustment | undefined;
      readonly mark?: ThumbnailMark | undefined;
    },
  ): Promise<void>;
  /**
   * A cached IIIF rendering (T-058c2): the JPEG of one listed tile or size
   * of a content, by `key` (32 hex digits, made by the caller from the
   * request's canonical form), or `undefined`. Kept per organization beside
   * the copies (`iiif/<2 hex>/<sha256>/<key>.jpg`), checked as thumbnails
   * are, and moved to the trash with the content.
   */
  readIiifImage(
    organizationId: OrganizationId,
    sha256: string,
    key: string,
  ): Promise<Uint8Array | undefined>;
  /** Caches a IIIF rendering: written to a temporary file, then renamed into place. */
  writeIiifImage(
    organizationId: OrganizationId,
    sha256: string,
    key: string,
    jpeg: Uint8Array,
  ): Promise<void>;
  /** The organizations with a folder here. */
  organizations(): Promise<readonly OrganizationId[]>;
  /** The contents stored for an organization (their hashes). */
  contents(organizationId: OrganizationId): Promise<readonly string[]>;
  /** The same, with how many entries at content paths aren't regular files (left alone). */
  listContents(
    organizationId: OrganizationId,
  ): Promise<{ readonly hashes: readonly string[]; readonly skipped: number }>;
  /**
   * The stored copy's modification time (nanoseconds and milliseconds, by
   * the file system) and size, when it is a plain copy of ours (every
   * folder on the way checked); `undefined` otherwise.
   */
  copyStamp(organizationId: OrganizationId, sha256: string): Promise<CopyStamp | undefined>;
  /** "Now" by the file system's own clock (a file written just now in the organization's folder). */
  fileSystemNow(organizationId: OrganizationId): Promise<number>;
  /**
   * Whether this file system keeps a modification time as it is set, to the
   * microsecond: a probe file is given a chosen sub-second time and read
   * back. The purge compares copies' times exactly, so it refuses to run
   * without this (S-052).
   */
  mtimeSelfTest(): Promise<boolean>;
  /**
   * Runs `work` holding the folder's lease lock (lease-lock.ts): a purge
   * step, a lease renewal, a bind, an adopt and an accept of any database
   * using the folder never run inside another's. `held()` reads the lock
   * again; a purge step checks it right before each rename or unlink.
   */
  withLeaseLock<T>(work: (held: () => Promise<boolean>) => Promise<T>): Promise<T>;
  /**
   * The purge's step 1 (call under the organization's file lock): moves the
   * copy into `trash/<sha256>/content` by one rename, its thumbnails beside
   * it, with a `marked` file stamped by the file system's clock, only if
   * the copy's time is still `mtimeNs`. `changed` (nothing moved) when it
   * isn't, or the copy isn't a plain one of ours; `missing` when none is there.
   */
  trashContent(
    organizationId: OrganizationId,
    sha256: string,
    mtimeNs: bigint,
  ): Promise<"trashed" | "changed" | "missing">;
  /** What is in the organization's trash: each content with its copy's time and its mark's. */
  trashEntries(organizationId: OrganizationId): Promise<readonly TrashEntry[]>;
  /**
   * Puts a trashed copy back at its content path (call under the
   * organization's file lock; an upload of the content and a purge that
   * finds it in use do): `restored`; `already_stored` when the same
   * content is there already (the trashed copy then goes); `none` when
   * nothing of it is in the trash, or it is stuck (`TrashEntry.stuck`: then
   * nothing is touched). Its thumbnails are deleted (made again).
   */
  restoreFromTrash(
    organizationId: OrganizationId,
    sha256: string,
  ): Promise<"restored" | "already_stored" | "none">;
  /**
   * The purge's step 2 (under the organization's file lock): deletes a
   * trashed copy, its thumbnails and its mark, only if the copy's time is
   * still `mtimeNs`; `changed` (nothing deleted) otherwise; `missing` when
   * it isn't in the trash.
   */
  deleteTrashed(
    organizationId: OrganizationId,
    sha256: string,
    mtimeNs: bigint,
  ): Promise<"deleted" | "changed" | "missing">;
  /** Deletes temporary files older than `maxAgeMs`; returns how many. */
  staleIncoming(maxAgeMs: number, organizations?: readonly string[]): Promise<number>;
}

function checkCap(name: string, value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_CAP_BYTES) {
    throw new RangeError(`${name} is a whole number of bytes from 1 to ${String(MAX_CAP_BYTES)}.`);
  }
  return value;
}

/** What `link` answers on a file system without hard links. */
const NO_LINKS: ReadonlySet<string> = new Set([
  "EPERM",
  "ENOTSUP",
  "EOPNOTSUPP",
  "ENOSYS",
  "EXDEV",
]);

const WINDOWS = process.platform === "win32";
const MY_UID = typeof process.getuid === "function" ? process.getuid() : undefined;

/** Ours (where uids exist) and not writable by group or others (where modes mean that). */
/** O_NONBLOCK where there is one (not on Windows, whatever the types say). */
const NONBLOCK = (constants as { O_NONBLOCK?: number }).O_NONBLOCK ?? 0;

/**
 * `fs.open` for a stored copy's read stream (S-101b): the open, then a check
 * that the descriptor is a plain file, both asynchronous. Anything else is
 * closed and refused before the stream reads a byte.
 */
function openPlainFile(
  path: PathLike,
  _flags: OpenMode | undefined,
  mode: Mode | undefined | null,
  callback: (error: NodeJS.ErrnoException | null, fd: number) => void,
): void {
  // The flags are fixed here, whatever the stream asks for. O_NOFOLLOW: no
  // link put in the copy's place is followed. O_NONBLOCK (review 3): a FIFO
  // or device renamed over the copy after the check can't hang the open or
  // the read; the reply fails before it starts instead.
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | NONBLOCK;
  openDescriptor(path, flags, mode, (opening, fd) => {
    if (opening !== null) {
      callback(opening, fd);
      return;
    }
    statDescriptor(fd, (checking, info) => {
      if (checking === null && info.isFile()) {
        callback(null, fd);
        return;
      }
      closeDescriptor(fd, () => {
        callback(checking ?? new Error("Not a plain file."), -1);
      });
    });
  });
}

function safeOwnership(info: { uid: number; mode: number }): boolean {
  if (WINDOWS) return true;
  if (MY_UID !== undefined && info.uid !== MY_UID) return false;
  return (info.mode & 0o022) === 0;
}

/** Writes all of `chunk` (a write may be short). */
async function writeAll(
  handle: Awaited<ReturnType<typeof open>>,
  chunk: Uint8Array,
): Promise<void> {
  let offset = 0;
  while (offset < chunk.byteLength) {
    const { bytesWritten } = await handle.write(chunk, offset, chunk.byteLength - offset);
    if (bytesWritten <= 0) throw new Error("A write to the file store made no progress.");
    offset += bytesWritten;
  }
}

/**
 * Fsyncs a directory, so a link or rename in it survives a crash. Windows
 * can't open a directory for this (and NTFS journals the change itself).
 */
async function syncDirectory(path: string): Promise<void> {
  if (WINDOWS) return;
  const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** The SHA-256 of a file's bytes, read without following a link. */
async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      hash.update(chunk as Buffer);
    }
  } finally {
    await handle.close();
  }
  return hash.digest("hex");
}

async function defaultFreeSpace(dir: string): Promise<{ free: number; total: number }> {
  const info = await statfs(dir);
  return { free: info.bavail * info.bsize, total: info.blocks * info.bsize };
}

/**
 * Opens the store. Refuses a relative path, a path that isn't an existing
 * directory, and one owned by someone else or writable by group or others,
 * so a misconfigured server never starts. The messages name no path.
 */
export async function openFileStore(options: FileStoreOptions): Promise<FileStore> {
  const root = options.dir;
  if (typeof root !== "string" || root === "" || !isAbsolute(root)) {
    throw new Error("The files folder must be an absolute path.");
  }
  const maxFileBytes = checkCap("maxFileBytes", options.maxFileBytes, DEFAULT_MAX_FILE_BYTES);
  const maxOrganizationBytes = checkCap(
    "maxOrganizationBytes",
    options.maxOrganizationBytes,
    DEFAULT_MAX_ORGANIZATION_BYTES,
  );
  const minFree = options.minFreeBytes;
  if (minFree !== undefined && (!Number.isSafeInteger(minFree) || minFree < 0)) {
    throw new RangeError("minFreeBytes is a whole number of bytes, 0 or more.");
  }
  const freeSpace = options.freeSpace ?? defaultFreeSpace;
  const info = await stat(root).catch(() => undefined);
  if (info?.isDirectory() !== true) {
    throw new Error("The files folder must be an existing directory.");
  }
  if (!safeOwnership(info)) {
    throw new Error(
      "The files folder must belong to the user Oculus runs as and be writable by it alone.",
    );
  }

  /** The temporary path of each received file, never handed out. */
  const temporary = new WeakMap<ReceivedFile, string>();
  /** Bytes each received file holds against its organization's total until discarded. */
  const reserved = new WeakMap<ReceivedFile, number>();
  /** Bytes of each organization's uploads in flight or waiting to be attached, in this process. */
  const inFlight = new Map<string, number>();

  const addInFlight = (organizationId: string, bytes: number): number => {
    const now = (inFlight.get(organizationId) ?? 0) + bytes;
    if (now <= 0) inFlight.delete(organizationId);
    else inFlight.set(organizationId, now);
    return now;
  };

  function organizationDir(organizationId: OrganizationId): string {
    if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
    return join(root, organizationId);
  }

  function pathFor(organizationId: OrganizationId, sha256: string): string {
    if (!isSha256Hex(sha256)) throw new TypeError("Not a SHA-256.");
    return join(organizationDir(organizationId), "sha256", sha256.slice(0, 2), sha256);
  }

  /**
   * The sizes thumbnails are cached for: a fixed word each, never a
   * client's text, or a capped public copy's `cap` and largest side (T-158c).
   */
  const THUMBNAIL_SIZE = /^(?:[a-z]{1,16}|cap[0-9]{3,5})$/;
  /** The folder beside the sizes that holds wanted thumbnails' notes (S-194). */
  const WANTED = "wanted";
  /** A wanted note's name: the content, the size, the recipe's thumbnail key (S-437b3) if any, `.want`. */
  const WANTED_NAME = /^([0-9a-f]{64})\.([a-z]{1,16}|cap[0-9]{3,5})(?:\.(k[0-9a-f]{24}))?\.want$/;
  /** A wanted note's media type: an image type's plain form. */
  const WANTED_TYPE = /^image\/[a-z0-9.+-]{1,40}$/;
  /**
   * A wanted note's largest size: a media type, a size and failed attempts,
   * a line each, and a recipe as JSON on a fourth (S-437b3).
   */
  const WANTED_MAX_BYTES = 2048;

  /** A wanted note's file name for a content, size and recipe's thumbnail key. */
  function wantedName(sha256: string, size: string, key: string): string {
    return `${sha256}.${size}${key === "" ? "" : `.${key}`}.want`;
  }

  /**
   * A wanted note's text: its lines, the recipe only when it changes
   * something (`recipeKey`), and a fifth line for a watermark (T-158d2).
   */
  function wantedText(
    mediaType: string,
    bytes: number,
    attempts: number,
    adjust: ImageAdjustment | undefined,
    recipeKey: string,
    mark?: ThumbnailMark,
  ): string {
    const head = `${mediaType}\n${String(bytes)}\n${String(attempts)}\n`;
    const recipe = recipeKey === "" ? "" : JSON.stringify(adjust);
    if (mark === undefined) return `${head}${recipe === "" ? "" : `${recipe}\n`}`;
    // A logo's cells aren't written in the note, only which logo they are
    // (T-158d2b2b2): they are read again from beside the thumbnails.
    const line =
      mark.logo === undefined
        ? { text: mark.text, mark: mark.mark }
        : { text: mark.text, mark: mark.mark, logo: mark.logo.sha256 };
    return `${head}${recipe}\n${JSON.stringify(line)}\n`;
  }

  /** A thumbnail's JPEG name for a content and recipe key (S-437b3). */
  function thumbnailJpegName(sha256: string, adjustKey: string): string {
    if (!THUMBNAIL_ADJUST_KEY.test(adjustKey)) throw new TypeError("Not a thumbnail key.");
    return adjustKey === ""
      ? `${sha256}.${THUMBNAIL_JPEG}`
      : `${sha256}.${adjustKey}.${THUMBNAIL_JPEG}`;
  }

  function thumbnailParts(organizationId: OrganizationId, sha256: string, size: string): string[] {
    organizationDir(organizationId);
    if (!isSha256Hex(sha256)) throw new TypeError("Not a SHA-256.");
    // The wanted notes' folder sits beside the sizes (S-194): never a size.
    if (!THUMBNAIL_SIZE.test(size) || size === WANTED) throw new TypeError("Not a thumbnail size.");
    return [organizationId, "thumbnails", size, sha256.slice(0, 2)];
  }

  /**
   * Checks each folder from the root down without making any: a real
   * directory, never a link, ours and writable by us alone. False when one
   * is missing or isn't.
   */
  async function existingFolder(...parts: string[]): Promise<string | undefined> {
    let path = root;
    for (const part of parts) {
      path = join(path, part);
      const folder = await lstat(path).catch(() => undefined);
      if (folder === undefined || !folder.isDirectory() || !safeOwnership(folder)) {
        return undefined;
      }
    }
    return path;
  }

  /** A regular file of ours with one link (and `size` bytes, when given), never a link. */
  async function plainFile(path: string, size?: number): Promise<boolean> {
    const info = await lstat(path).catch(() => undefined);
    return (
      info !== undefined &&
      info.isFile() &&
      info.nlink === 1 &&
      safeOwnership(info) &&
      (size === undefined || info.size === size)
    );
  }

  /** The stored copy's path once it has been checked, else `undefined`. */
  async function checkedContent(
    organizationId: OrganizationId,
    sha256: string,
    size: number,
  ): Promise<string | undefined> {
    const target = pathFor(organizationId, sha256);
    const folder = await existingFolder(organizationId, "sha256", sha256.slice(0, 2));
    if (folder === undefined) return undefined;
    return (await plainFile(target, size)) ? target : undefined;
  }

  /** Reads at most `maxBytes` from the start of a file, opened without following a link. */
  async function readStart(path: string, maxBytes: number): Promise<Uint8Array> {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new Error("Not a plain file.");
      const buffer = Buffer.alloc(Math.min(maxBytes, info.size));
      let filled = 0;
      while (filled < buffer.length) {
        const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, filled);
        if (bytesRead === 0) break;
        filled += bytesRead;
      }
      return buffer.subarray(0, filled);
    } finally {
      await handle.close();
    }
  }

  /** The largest cached thumbnail read back (a sanity bound; they are far smaller). */
  const MAX_THUMBNAIL_BYTES = 4 * MIB;
  /** The largest capped public copy read back (T-158c): a JPEG at the cap. */
  const MAX_CAPPED_COPY_BYTES = 32 * MIB;
  /** The most a cached thumbnail of `size` may hold. */
  const thumbnailMaxBytes = (size: string): number =>
    size.startsWith("cap") ? MAX_CAPPED_COPY_BYTES : MAX_THUMBNAIL_BYTES;
  /** The largest cached IIIF rendering read back (3,000 × 3,000 at most: far smaller as JPEG). */
  const MAX_IIIF_BYTES = 16 * MIB;
  /** A IIIF cache key: 32 hex digits, never a client's text. */
  const IIIF_KEY = /^[0-9a-f]{32}$/;

  function iiifParts(organizationId: OrganizationId, sha256: string, key: string): string[] {
    organizationDir(organizationId);
    if (!isSha256Hex(sha256)) throw new TypeError("Not a SHA-256.");
    if (!IIIF_KEY.test(key)) throw new TypeError("Not a IIIF cache key.");
    return [organizationId, "iiif", sha256.slice(0, 2), sha256];
  }

  /**
   * Makes (if needed) and checks each folder from the root down: a real
   * directory, never a link, ours and writable by us alone.
   */
  async function safeFolder(...parts: string[]): Promise<string> {
    let path = root;
    for (const part of parts) {
      path = join(path, part);
      await mkdir(path, { mode: 0o700 }).catch((error: unknown) => {
        if ((error as { code?: unknown }).code !== "EEXIST") throw error;
      });
      const folder = await lstat(path);
      if (!folder.isDirectory() || !safeOwnership(folder)) {
        throw new Error("A folder in the file store is not a plain folder of Oculus's own.");
      }
    }
    return path;
  }

  /** A copy in parts' file (S-541): `incoming/<sha256>.resume`, the folder checked. */
  async function partPath(organizationId: OrganizationId, sha256: string): Promise<string> {
    if (!isSha256Hex(sha256)) throw new TypeError("Not a SHA-256.");
    organizationDir(organizationId);
    return join(await safeFolder(organizationId, "incoming"), `${sha256}.resume`);
  }

  /** An upload in pieces' file and whole size (S-3110); `undefined` for an ID that isn't one. */
  async function piecesFile(
    organizationId: OrganizationId,
    person: string,
    id: string,
  ): Promise<{ readonly path: string; readonly size: number } | undefined> {
    const size = PIECES_ID.exec(id)?.[1];
    if (size === undefined || !PERSON_ID.test(person)) return undefined;
    organizationDir(organizationId);
    const incoming = await safeFolder(organizationId, "incoming");
    return { path: join(incoming, `${id}.${person}.upload`), size: Number(size) };
  }

  /** Writes a wanted note (S-194): a temporary file, then renamed into place. */
  async function writeWanted(
    organizationId: OrganizationId,
    sha256: string,
    name: string,
    wanted: readonly string[],
    text: string,
  ): Promise<void> {
    const folder = await safeFolder(...wanted);
    const incoming = await safeFolder(organizationId, "incoming");
    const temporaryPath = join(incoming, `${randomBytes(16).toString("hex")}.part`);
    const handle = await open(
      temporaryPath,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    let placed = false;
    try {
      try {
        await writeAll(handle, Buffer.from(text, "latin1"));
      } finally {
        await handle.close();
      }
      await rename(temporaryPath, join(folder, name));
      placed = true;
      // A copy trashed meanwhile: the note goes too, as a thumbnail does.
      if (await copyGone(organizationId, sha256)) await rm(join(folder, name), { force: true });
    } finally {
      if (!placed) await rm(temporaryPath, { force: true });
    }
  }

  /**
   * Bytes uploads in this process are still expected to write: a declared
   * length less what is written so far. Held against the floor, so many
   * uploads starting at once can't each see the same free space.
   */
  let pendingSpace = 0;
  /** Temporary files this process is writing (never swept). */
  const active = new Set<string>();
  /** The `.oculus-servers` notes this process holds (`claimServer`). */
  const claimed = new Set<string>();
  let boundTo: string | undefined;
  const lock = leaseLock({
    root,
    ...(options.leaseLockBeatMs === undefined ? {} : { beatMs: options.leaseLockBeatMs }),
  });

  async function lowOnSpace(extra: number): Promise<boolean> {
    if (minFree === 0) return false;
    const { free, total } = await freeSpace(root);
    const floor = minFree ?? Math.min(DEFAULT_MIN_FREE_BYTES, total * DEFAULT_MIN_FREE_FRACTION);
    return free - pendingSpace - extra < floor;
  }

  /** Writes the marker through a temporary file, fsynced, then linked or renamed into place. */
  async function writeMarkerFile(
    marker: Required<StoreMarker>,
    how: "link" | "rename",
  ): Promise<void> {
    if (
      !MARKER_ID.test(marker.storeId) ||
      !MARKER_DATABASE.test(marker.database) ||
      !MARKER_ID.test(marker.epoch)
    ) {
      throw new TypeError("Not a marker.");
    }
    const temp = join(root, `${STORE_MARKER}.${randomBytes(8).toString("hex")}`);
    const handle = await open(
      temp,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      await writeAll(
        handle,
        Buffer.from(`${marker.storeId}\n${marker.database}\n${marker.epoch}\n`, "utf8"),
      );
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      if (how === "link") await link(temp, join(root, STORE_MARKER));
      else await rename(temp, join(root, STORE_MARKER));
    } finally {
      await rm(temp, { force: true });
    }
    await syncDirectory(root);
  }

  /** "Now" by the file system's own clock: the time of a file written just now in `folder`. */
  async function fileSystemNow(folder: string): Promise<number> {
    const probe = join(folder, `.now-${randomBytes(8).toString("hex")}`);
    await writeFile(probe, "", { mode: 0o600, flag: "wx" });
    try {
      return (await lstat(probe)).mtimeMs;
    } finally {
      await rm(probe, { force: true });
    }
  }

  /** A plain file of ours with one link: its time and size (nanoseconds too). */
  async function stampOf(path: string): Promise<CopyStamp | undefined> {
    const info = await lstat(path, { bigint: true }).catch(() => undefined);
    if (
      info === undefined ||
      !info.isFile() ||
      info.nlink !== 1n ||
      !safeOwnership({ uid: Number(info.uid), mode: Number(info.mode) })
    ) {
      return undefined;
    }
    return Object.freeze({
      mtimeNs: info.mtimeNs,
      mtimeMs: Number(info.mtimeNs / 1000n) / 1000,
      size: Number(info.size),
    });
  }

  /**
   * Whether a content's copy is gone from its place (to the trash, say), for
   * a cache write deciding whether to take itself back out. Only "no such
   * file" counts: any other failure to look (permissions, the disk) says
   * nothing about the copy, and the cached file is left for the purge.
   */
  async function copyGone(organizationId: OrganizationId, sha256: string): Promise<boolean> {
    try {
      await lstat(pathFor(organizationId, sha256));
      return false;
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      return code === "ENOENT" || code === "ENOTDIR";
    }
  }

  /** A logo's cells' file name (T-158d2b2b2): `cells1`, the form's version. */
  const logoCellsName = (sha256: string): string => `${sha256}.cells1.txt`;
  /** The most a logo's cells' file holds: 49 rows of 193 cells and their line ends. */
  const MAX_LOGO_CELLS_BYTES = 49 * 194;

  /** A logo's cells kept beside the thumbnails (T-158d2b2b2), checked again; else `undefined`. */
  async function readLogoCells(
    organizationId: OrganizationId,
    sha256: string,
  ): Promise<readonly string[] | undefined> {
    const parts = thumbnailParts(organizationId, sha256, LOGO_CELLS_SIZE);
    const folder = await existingFolder(...parts);
    if (folder === undefined) return undefined;
    const path = join(folder, logoCellsName(sha256));
    if (!(await plainFile(path))) return undefined;
    const bytes = await readStart(path, MAX_LOGO_CELLS_BYTES + 1).catch(() => undefined);
    if (bytes === undefined || bytes.length > MAX_LOGO_CELLS_BYTES) return undefined;
    const cells = Buffer.from(bytes).toString("latin1").split("\n");
    if (cells.at(-1) === "") cells.pop();
    const { isLogoCells } = await import("@oculus/core/watermark");
    return isLogoCells(cells) ? Object.freeze(cells) : undefined;
  }

  /** Moves a content's cached IIIF renderings (T-058c2) into its trash folder. */
  async function moveIiifImages(
    organizationId: OrganizationId,
    sha256: string,
    bin: string,
  ): Promise<void> {
    const folder = await existingFolder(organizationId, "iiif", sha256.slice(0, 2), sha256);
    if (folder === undefined) return;
    // A late rendering may have taken itself out and removed the emptied
    // folder since it was found: then there is nothing to move.
    const entries = await readdir(folder, { withFileTypes: true }).catch((error: unknown) => {
      if ((error as { code?: unknown }).code === "ENOENT") return [];
      throw error;
    });
    for (const entry of entries) {
      if (!entry.isFile() || !/^[0-9a-f]{32}\.jpg$/.test(entry.name)) continue;
      try {
        await rename(join(folder, entry.name), join(bin, `iiif-${entry.name}`));
      } catch (error) {
        // A rendering placed after its copy left takes itself back out
        // (writeIiifImage): gone already is fine.
        if ((error as { code?: unknown }).code !== "ENOENT") throw error;
      }
    }
    // The emptied folder goes too, so a purged file's hash isn't left as a
    // folder name (Stage 2 review). One that isn't empty stays.
    await rmdir(folder).catch(() => undefined);
  }

  /** Moves a content's cached thumbnails (every size and version) into its trash folder. */
  async function moveThumbnails(
    organizationId: OrganizationId,
    sha256: string,
    bin: string,
  ): Promise<void> {
    const thumbnails = await existingFolder(organizationId, "thumbnails");
    if (thumbnails === undefined) return;
    for (const size of await readdir(thumbnails, { withFileTypes: true })) {
      if (!size.isDirectory() || !THUMBNAIL_SIZE.test(size.name)) continue;
      const folder = await existingFolder(
        organizationId,
        "thumbnails",
        size.name,
        sha256.slice(0, 2),
      );
      if (folder === undefined) continue;
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.startsWith(`${sha256}.`)) continue;
        const kind = entry.name.slice(sha256.length + 1);
        // `r1q80.jpg`, a marker, or `k<24 hex>.r1q80.jpg` for an adjusted picture (S-437b3).
        if (!/^[a-z0-9.]{1,48}$/.test(kind)) continue;
        try {
          await rename(join(folder, entry.name), join(bin, `thumbnail-${size.name}-${kind}`));
        } catch (error) {
          // A thumbnail placed after its copy left takes itself back out
          // (writeThumbnail, S-079a): gone already is fine.
          if ((error as { code?: unknown }).code !== "ENOENT") throw error;
        }
      }
    }
  }

  /** Deletes the regular files left in a content's trash folder, then the folder. */
  async function emptyBin(bin: string): Promise<void> {
    for (const entry of await readdir(bin, { withFileTypes: true })) {
      if (entry.isFile()) await rm(join(bin, entry.name), { force: true });
    }
    await rmdir(bin).catch(() => undefined);
    await syncDirectory(join(bin, "..")).catch(() => undefined);
  }

  const store: FileStore = {
    dir: root,
    maxFileBytes,
    maxOrganizationBytes,
    pathFor,
    lowOnSpace,
    boundTo: () => boundTo,

    bind(storeId) {
      if (!MARKER_ID.test(storeId)) {
        throw new TypeError("Not an install ID.");
      }
      boundTo = storeId;
    },

    async readMarker() {
      const path = join(root, STORE_MARKER);
      const info = await lstat(path).catch(() => undefined);
      if (info === undefined) return undefined;
      if (!info.isFile() || info.size > 300) {
        throw new Error("The files folder's marker isn't a marker file.");
      }
      const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      let text: string;
      try {
        text = await handle.readFile("utf8");
      } finally {
        await handle.close();
      }
      const [storeId = "", database = "", epoch = ""] = text.split("\n").map((line) => line.trim());
      if (
        !MARKER_ID.test(storeId) ||
        (database !== "" && !MARKER_DATABASE.test(database)) ||
        (epoch !== "" && !MARKER_ID.test(epoch))
      ) {
        throw new Error("The files folder's marker can't be read.");
      }
      return Object.freeze({
        storeId,
        ...(database === "" ? {} : { database }),
        ...(epoch === "" ? {} : { epoch }),
      });
    },

    async writeMarker(marker) {
      // Never over an existing marker: link fails if one appeared meanwhile.
      await writeMarkerFile(marker, "link");
    },

    async replaceMarker(marker) {
      await writeMarkerFile(marker, "rename");
    },

    async markerAge() {
      const info = await lstat(join(root, STORE_MARKER)).catch(() => undefined);
      if (info === undefined) return undefined;
      return Math.max(0, (await fileSystemNow(root)) - info.mtimeMs);
    },

    async claimServer(key) {
      if (!/^[\x21-\x7e]{1,300}$/.test(key)) throw new TypeError("Not a server key.");
      const folder = await safeFolder(SERVERS_FOLDER);
      const host = hostname()
        .replace(/[^A-Za-z0-9.-]/g, "_")
        .slice(0, 100);
      // Made first, whole: written under a temporary name, then linked (or
      // renamed) to a name of its own, so no one reads it half written.
      const name = `${host}-${String(process.pid)}-${randomBytes(8).toString("hex")}`;
      const mine = join(folder, name);
      const temp = join(folder, `.${name}.tmp`);
      // The key, then this host as a PID's meaning (lease-lock.ts `hostKey`).
      await writeFile(temp, `${key}\n${hostKey() ?? "-"}\n`, { mode: 0o600, flag: "wx" });
      try {
        await link(temp, mine);
      } catch (error) {
        if (!NO_LINKS.has(String((error as { code?: unknown }).code))) throw error;
        await rename(temp, mine);
      } finally {
        await rm(temp, { force: true });
      }
      // The note's time moves on while this server runs, so a note whose
      // process can't be checked (another PID namespace, or no host key) is
      // judged by its age.
      const beat = setInterval(() => {
        void fileSystemNow(folder)
          .then((now) => utimes(mine, now / 1000, now / 1000))
          .catch(() => undefined);
      }, SERVER_NOTE_BEAT_MS);
      beat.unref();
      const release = (): void => {
        clearInterval(beat);
        claimed.delete(name);
        try {
          rmSync(mine, { force: true });
        } catch {
          // Gone already.
        }
      };
      claimed.add(name);
      process.once("exit", release);
      const done = (): void => {
        process.removeListener("exit", release);
        release();
      };
      // Then the others.
      try {
        for (const entry of await readdir(folder, { withFileTypes: true })) {
          if (entry.name === name) continue;
          const match = /^(.+)-([0-9]{1,10})-[0-9a-f]{16}$/.exec(entry.name);
          if (!entry.isFile() || match?.[1] !== host) continue;
          const pid = Number(match[2]);
          const path = join(folder, entry.name);
          const text = await readFile(path, "utf8").catch(() => undefined);
          const [theirKey, theirHost] = (text ?? "").split("\n");
          const here = hostKey();
          let alive: boolean;
          if (here !== undefined && theirHost === here) {
            // The same host, boot and PID namespace: the PID says.
            if (pid === process.pid) {
              // This process's own notes are the ones it holds; any other is
              // left from a process that had this PID before.
              alive = claimed.has(entry.name);
            } else {
              alive = true;
              try {
                process.kill(pid, 0);
              } catch (error) {
                alive = (error as { code?: unknown }).code === "EPERM";
              }
            }
          } else {
            // Its PID can't be checked from here: only its age (S-052
            // third review, PID namespaces).
            const info = await lstat(path).catch(() => undefined);
            alive =
              info !== undefined &&
              Math.abs((await fileSystemNow(folder)) - info.mtimeMs) <= SERVER_NOTE_STALE_MS;
          }
          if (!alive) {
            await rm(path, { force: true });
            continue;
          }
          const theirs = text === undefined ? undefined : theirKey?.trim();
          // A note gone meanwhile was released; any other key refuses.
          if (theirs !== undefined && theirs !== key) {
            done();
            return { ok: false };
          }
        }
      } catch (error) {
        done();
        throw error;
      }
      return { ok: true, release: done };
    },

    async touch(organizationId, sha256) {
      const path = pathFor(organizationId, sha256);
      // Every folder on the way checked, as for `place`.
      await safeFolder(organizationId, "sha256", sha256.slice(0, 2));
      let handle: Awaited<ReturnType<typeof open>>;
      try {
        handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        // None there, or a link where a copy should be (`place` replaces it).
        if (code === "ENOENT" || code === "ELOOP" || code === "ENOTDIR") return "missing";
        throw error;
      }
      try {
        const info = await handle.stat();
        if (!info.isFile() || info.nlink !== 1 || !safeOwnership(info)) return "missing";
        const before = (await handle.stat({ bigint: true })).mtimeNs;
        const nowMs = await fileSystemNow(await safeFolder(organizationId, "incoming"));
        await handle.utimes(nowMs / 1000, nowMs / 1000);
        // The purge relies on every touch changing the time (S-052): if it
        // came out the same, the later of now and a millisecond after it.
        if ((await handle.stat({ bigint: true })).mtimeNs === before) {
          const later = Math.max(nowMs, Number(before / 1_000_000n) + 1) / 1000;
          await handle.utimes(later, later);
          if ((await handle.stat({ bigint: true })).mtimeNs === before) return "unchanged";
        }
        return "touched";
      } finally {
        await handle.close();
      }
    },

    async markerInProgress() {
      const entries = await readdir(root);
      return entries.some((name) => name.startsWith(`${STORE_MARKER}.`));
    },

    async isEmpty() {
      return (
        (await readdir(root)).filter(
          // The servers' notes, the lease lock's files, the file system
          // clock's probes (a crash can leave one; a lock holder tidies them)
          // and the downloaded fonts.
          (name) =>
            name !== SERVERS_FOLDER &&
            // Fonts downloaded for the printed forms (S-127d), not uploads.
            name !== ".oculus-fonts" &&
            !name.startsWith(".oculus-lease.") &&
            !/^\.(now|mtime)-[0-9a-f]{16}$/.test(name),
        ).length === 0
      );
    },

    async openContent(organizationId, sha256, size) {
      const path = await checkedContent(organizationId, sha256, size);
      if (path === undefined) return undefined;
      // Opened only when the reply goes out (file-replies.ts); O_NOFOLLOW
      // again at that moment, and the reply's exact length checks the rest.
      // The open and the check of what was opened run off the main thread
      // (S-101b): a storage mount that has stopped answering then holds one
      // of Node's file threads, not every request of the server, as a
      // synchronous open did. The stream reads nothing until both are done;
      // a failure is the stream's error before its first byte (the reply's
      // ordinary 500).
      return (slice?: ContentSlice) => {
        // A slice within the size checked above (T-141a); anything else is
        // a caller's bug, refused before anything is opened.
        if (
          slice !== undefined &&
          !(
            Number.isSafeInteger(slice.start) &&
            Number.isSafeInteger(slice.end) &&
            slice.start >= 0 &&
            slice.start <= slice.end &&
            slice.end < size
          )
        ) {
          throw new Error("a slice of a stored file lies within it");
        }
        return createReadStream(path, {
          autoClose: true,
          ...(slice === undefined ? {} : { start: slice.start, end: slice.end }),
          fs: { open: openPlainFile, read: readDescriptor, close: closeDescriptor },
        });
      };
    },

    async openContentDescriptor(organizationId, sha256, size) {
      const path = await checkedContent(organizationId, sha256, size);
      if (path === undefined) return undefined;
      let fd: number;
      try {
        // O_NONBLOCK: a FIFO or device swapped in after the check can't
        // hang the open (review 2); fstat refuses it before any read.
        fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | NONBLOCK);
      } catch {
        return undefined;
      }
      try {
        const info = fstatSync(fd);
        if (info.isFile() && info.nlink === 1 && info.size === size && safeOwnership(info)) {
          return fd;
        }
      } catch {
        // Closed below.
      }
      closeSync(fd);
      return undefined;
    },

    async readContent(organizationId, sha256, size, maxBytes) {
      const path = await checkedContent(organizationId, sha256, size);
      if (path === undefined) return undefined;
      return readStart(path, maxBytes).catch(() => undefined);
    },

    async readThumbnail(organizationId, sha256, size, adjustKey = "") {
      const parts = thumbnailParts(organizationId, sha256, size);
      const name = thumbnailJpegName(sha256, adjustKey);
      const folder = await existingFolder(...parts);
      if (folder === undefined) return undefined;
      const jpeg = join(folder, name);
      if (await plainFile(jpeg)) {
        const max = thumbnailMaxBytes(size);
        const bytes = await readStart(jpeg, max + 1).catch(() => undefined);
        // A JPEG of a sane size, or nothing (it is made again).
        if (
          bytes !== undefined &&
          bytes.length >= 4 &&
          bytes.length <= max &&
          bytes[0] === 0xff &&
          bytes[1] === 0xd8
        ) {
          return bytes;
        }
        return undefined;
      }
      // Refusals are remembered as `.v2.none` since T-074a: a `.v1.none`
      // was written by the decoder before it read large JPEGs, so it is
      // tried once more (and the old marker left to go with its copy).
      if (await plainFile(join(folder, `${sha256}.${REFUSAL_MARKER}`), 0)) return "none";
      // Too large to make in process (S-172): its own marker, so a real
      // timeout written before a move in process is never shown as this.
      // Whichever of the two was written last is the answer (independent
      // review: an old one must never hide a newer one's wait).
      const notHere = join(folder, `${sha256}.v1.nothere`);
      const timeout = join(folder, `${sha256}.v1.timeout`);
      const notHereAt = (await plainFile(notHere, 0)) ? (await lstat(notHere)).mtimeMs : undefined;
      const timeoutAt = (await plainFile(timeout, 0)) ? (await lstat(timeout)).mtimeMs : undefined;
      if (notHereAt !== undefined && (timeoutAt === undefined || notHereAt > timeoutAt)) {
        return { timedOutAt: notHereAt, notHere: true };
      }
      if (timeoutAt !== undefined) return { timedOutAt: timeoutAt };
      return undefined;
    },

    async hasThumbnail(organizationId, sha256, size, adjustKey = "") {
      const parts = thumbnailParts(organizationId, sha256, size);
      const name = thumbnailJpegName(sha256, adjustKey);
      const folder = await existingFolder(...parts);
      if (folder === undefined) return false;
      const jpeg = join(folder, name);
      if (!(await plainFile(jpeg))) return false;
      const { size: bytes } = await lstat(jpeg);
      return bytes >= 4 && bytes <= thumbnailMaxBytes(size);
    },

    async wantThumbnail(organizationId, sha256, size, copy) {
      const parts = thumbnailParts(organizationId, sha256, size);
      if (!WANTED_TYPE.test(copy.mediaType)) throw new TypeError("Not a media type.");
      if (!Number.isSafeInteger(copy.bytes) || copy.bytes < 0) throw new TypeError("Not a size.");
      // Only for a copy that is here, and once.
      if ((await checkedContent(organizationId, sha256, copy.bytes)) === undefined) return;
      const wanted = [organizationId, "thumbnails", WANTED, sha256.slice(0, 2)];
      if (copy.mark !== undefined && copy.mark.text.length > MAX_MARK_TEXT) return;
      const key = await thumbnailAdjustKeyOf(copy.adjust, copy.mark);
      const name = wantedName(sha256, parts[2] ?? "", key);
      const existing = await existingFolder(...wanted);
      if (existing !== undefined && (await plainFile(join(existing, name)))) return;
      // Not when the disk is down to the uploads' reserve (S-079b).
      if (await lowOnSpace(WANTED_MAX_BYTES).catch(() => true)) return;
      const recipeKey = await thumbnailAdjustKeyOf(copy.adjust);
      const text = wantedText(copy.mediaType, copy.bytes, 0, copy.adjust, recipeKey, copy.mark);
      if (text.length > WANTED_MAX_BYTES) return;
      await writeWanted(organizationId, sha256, name, wanted, text);
    },

    async failedWantedThumbnail(organizationId, sha256, size, want) {
      const parts = thumbnailParts(organizationId, sha256, size);
      if (!WANTED_TYPE.test(want.mediaType)) throw new TypeError("Not a media type.");
      if (!Number.isSafeInteger(want.bytes) || want.bytes < 0) throw new TypeError("Not a size.");
      const attempts = Math.min(999, Math.max(0, Math.floor(want.attempts)) + 1);
      const wanted = [organizationId, "thumbnails", WANTED, sha256.slice(0, 2)];
      const key = await thumbnailAdjustKeyOf(want.adjust, want.mark);
      const name = wantedName(sha256, parts[2] ?? "", key);
      const existing = await existingFolder(...wanted);
      if (existing === undefined || !(await plainFile(join(existing, name)))) return;
      await writeWanted(
        organizationId,
        sha256,
        name,
        wanted,
        wantedText(
          want.mediaType,
          want.bytes,
          attempts,
          want.adjust,
          await thumbnailAdjustKeyOf(want.adjust),
          want.mark,
        ),
      );
    },

    async wantedThumbnails(organizationId, max) {
      organizationDir(organizationId);
      const out: {
        readonly sha256: string;
        readonly size: string;
        readonly mediaType: string;
        readonly bytes: number;
        readonly attempts: number;
        readonly adjust?: ImageAdjustment;
        readonly mark?: ThumbnailMark;
      }[] = [];
      if (!(max > 0)) return out;
      const top = await existingFolder(organizationId, "thumbnails", WANTED);
      if (top === undefined) return out;
      const prefixes = (await readdir(top, { withFileTypes: true }))
        .filter((e) => e.isDirectory() && /^[0-9a-f]{2}$/.test(e.name))
        .map((e) => e.name)
        .sort();
      for (const prefix of prefixes) {
        const folder = await existingFolder(organizationId, "thumbnails", WANTED, prefix);
        if (folder === undefined) continue;
        for (const entry of await readdir(folder, { withFileTypes: true })) {
          const match = WANTED_NAME.exec(entry.name);
          if (!entry.isFile() || match === null) continue;
          const sha256 = match[1] ?? "";
          const size = match[2] ?? "";
          const key = match[3] ?? "";
          if (!sha256.startsWith(prefix) || !THUMBNAIL_SIZE.test(size)) continue;
          const path = join(folder, entry.name);
          if (!(await plainFile(path))) continue;
          const text = Buffer.from(
            await readStart(path, WANTED_MAX_BYTES + 1).catch(() => new Uint8Array()),
          ).toString("latin1");
          const [
            mediaType = "",
            bytesText = "",
            attemptsText = "0",
            recipeText = "",
            markText = "",
          ] = text.split("\n");
          const bytes = Number(bytesText);
          // The recipe (S-437b3): present exactly when the name has a key, and that key.
          let adjust: ImageAdjustment | undefined;
          if (recipeText !== "") {
            const { parseImageAdjustment } = await import("@oculus/core/image-adjustments");
            try {
              const parsed = parseImageAdjustment(JSON.parse(recipeText) as unknown);
              if (parsed.ok) adjust = parsed.value;
            } catch {
              adjust = undefined;
            }
          }
          // A watermark (T-158d2): present exactly when the fifth line is.
          let mark: ThumbnailMark | undefined;
          if (markText !== "") {
            const { parseImageWatermark } = await import("@oculus/core/image-rights");
            try {
              const raw = JSON.parse(markText) as unknown;
              const v = (typeof raw === "object" && raw !== null ? raw : {}) as Record<
                string,
                unknown
              >;
              const parsed = parseImageWatermark(v.mark);
              // A logo (T-158d2b2b2): its cells read again; gone, the note isn't kept.
              const logo =
                isSha256Hex(v.logo) && parsed.ok && parsed.value.kind === "logo"
                  ? await readLogoCells(organizationId, v.logo)
                  : undefined;
              if (
                parsed.ok &&
                typeof v.text === "string" &&
                v.text.length <= MAX_MARK_TEXT &&
                (v.logo === undefined
                  ? Object.keys(v).length === 2
                  : logo !== undefined && Object.keys(v).length === 3)
              ) {
                mark = {
                  text: v.text,
                  mark: parsed.value,
                  ...(logo === undefined || !isSha256Hex(v.logo)
                    ? {}
                    : { logo: { sha256: v.logo, cells: logo } }),
                };
              }
            } catch {
              mark = undefined;
            }
          }
          if (
            (await thumbnailAdjustKeyOf(adjust, mark)) !== key ||
            (recipeText !== "") !== (adjust !== undefined) ||
            (recipeText !== "" && (await thumbnailAdjustKeyOf(adjust)) === "") ||
            (markText !== "") !== (mark !== undefined) ||
            text.length > WANTED_MAX_BYTES ||
            !WANTED_TYPE.test(mediaType) ||
            !/^[0-9]{1,15}$/.test(bytesText) ||
            !Number.isSafeInteger(bytes) ||
            !/^[0-9]{0,3}$/.test(attemptsText)
          ) {
            // Not one of ours: taken out, never read again.
            await rm(path, { force: true });
            continue;
          }
          out.push({
            sha256,
            size,
            mediaType,
            bytes,
            attempts: Number(attemptsText),
            ...(adjust === undefined ? {} : { adjust }),
            ...(mark === undefined ? {} : { mark }),
          });
          if (out.length >= max) return out;
        }
      }
      return out;
    },

    async dropWantedThumbnail(organizationId, sha256, size, adjust, mark) {
      const parts = thumbnailParts(organizationId, sha256, size);
      const folder = await existingFolder(organizationId, "thumbnails", WANTED, sha256.slice(0, 2));
      if (folder === undefined) return;
      const key = await thumbnailAdjustKeyOf(adjust, mark);
      await rm(join(folder, wantedName(sha256, parts[2] ?? "", key)), { force: true });
    },

    async readIiifImage(organizationId, sha256, key) {
      const parts = iiifParts(organizationId, sha256, key);
      const folder = await existingFolder(...parts);
      if (folder === undefined) return undefined;
      const file = join(folder, `${key}.jpg`);
      if (!(await plainFile(file))) return undefined;
      const bytes = await readStart(file, MAX_IIIF_BYTES + 1).catch(() => undefined);
      if (
        bytes !== undefined &&
        bytes.length >= 4 &&
        bytes.length <= MAX_IIIF_BYTES &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8
      ) {
        return bytes;
      }
      return undefined;
    },

    async writeIiifImage(organizationId, sha256, key, jpeg) {
      const parts = iiifParts(organizationId, sha256, key);
      if (jpeg.length < 4 || jpeg.length > MAX_IIIF_BYTES) throw new RangeError("Not a rendering.");
      const incoming = await safeFolder(organizationId, "incoming");
      const folder = await safeFolder(...parts);
      const temporaryPath = join(incoming, `${randomBytes(16).toString("hex")}.part`);
      const handle = await open(
        temporaryPath,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o600,
      );
      let placed = false;
      try {
        try {
          await writeAll(handle, jpeg);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporaryPath, join(folder, `${key}.jpg`));
        placed = true;
      } finally {
        if (!placed) await rm(temporaryPath, { force: true });
      }
      // A rendering finished after its copy was trashed (a purge ran while
      // it was made) mustn't stay behind with nothing to remove it: if the
      // copy is gone now, it takes itself out (Stage 2 review). The trash
      // moves the copy before the renderings, so a rendering placed before
      // that check is moved with them.
      if (await copyGone(organizationId, sha256)) {
        await rm(join(folder, `${key}.jpg`), { force: true });
        await rmdir(folder).catch(() => undefined);
      }
    },

    readLogoCells,

    async writeLogoCells(organizationId, sha256, cells) {
      const parts = thumbnailParts(organizationId, sha256, LOGO_CELLS_SIZE);
      const { isLogoCells } = await import("@oculus/core/watermark");
      if (!isLogoCells(cells)) throw new TypeError("Not a logo's cells.");
      const name = logoCellsName(sha256);
      const incoming = await safeFolder(organizationId, "incoming");
      const folder = await safeFolder(...parts);
      const temporaryPath = join(incoming, `${randomBytes(16).toString("hex")}.part`);
      const handle = await open(
        temporaryPath,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o600,
      );
      let placed = false;
      try {
        try {
          await writeAll(handle, Buffer.from(`${cells.join("\n")}\n`, "latin1"));
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporaryPath, join(folder, name));
        placed = true;
        // As a thumbnail: one finished after its logo's copy left takes itself out.
        if (await copyGone(organizationId, sha256)) await rm(join(folder, name), { force: true });
      } finally {
        if (!placed) await rm(temporaryPath, { force: true });
      }
    },

    async writeThumbnail(organizationId, sha256, size, jpeg, adjustKey = "") {
      const parts = thumbnailParts(organizationId, sha256, size);
      const jpegName = thumbnailJpegName(sha256, adjustKey);
      const incoming = await safeFolder(organizationId, "incoming");
      const folder = await safeFolder(...parts);
      const temporaryPath = join(incoming, `${randomBytes(16).toString("hex")}.part`);
      const handle = await open(
        temporaryPath,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o600,
      );
      let placed = false;
      try {
        try {
          if (typeof jpeg !== "string") await writeAll(handle, jpeg);
          await handle.sync();
        } finally {
          await handle.close();
        }
        // A rename replaces whatever is at the name (a planted link
        // included) in one step. Nothing else is deleted here: only the
        // purge deletes (trashContent, then deleteTrashed); a JPEG beside a ".none" wins.
        const name =
          jpeg === "none"
            ? `${sha256}.${REFUSAL_MARKER}`
            : jpeg === "timeout"
              ? `${sha256}.v1.timeout`
              : jpeg === "not_here"
                ? `${sha256}.v1.nothere`
                : jpegName;
        await rename(temporaryPath, join(folder, name));
        placed = true;
        // A thumbnail (or marker) finished after its copy was trashed (a
        // purge ran while it was made) mustn't stay behind with nothing to
        // remove it: if the copy is gone now, it takes itself out, as a
        // IIIF rendering does (S-079a). The trash moves the copy before
        // the thumbnails, so one placed before that check is moved with
        // them. Only the name just written is removed. Not covered: a
        // process killed between the rename and this check, and a late
        // removal landing on a newer thumbnail written after the copy came
        // back (remade on the next request); S-079b's sweep is for those.
        if (await copyGone(organizationId, sha256)) {
          await rm(join(folder, name), { force: true });
        }
      } finally {
        if (!placed) await rm(temporaryPath, { force: true });
      }
    },

    async receive(organizationId, chunks, options = {}): Promise<ReceiveResult> {
      const { signal } = options;
      const used = options.usedBytes ?? 0;
      if (
        options.maxBytes !== undefined &&
        (!Number.isSafeInteger(options.maxBytes) || options.maxBytes < 1)
      ) {
        throw new TypeError("Not a cap.");
      }
      const cap = Math.min(maxFileBytes, options.maxBytes ?? maxFileBytes);
      organizationDir(organizationId);
      const incoming = await safeFolder(organizationId, "incoming");
      const declared = options.declaredBytes ?? 0;
      if (!Number.isSafeInteger(declared) || declared < 0) throw new TypeError("Not a length.");
      // Reserved before the free space is read, so uploads starting at once
      // each see the others' declared lengths (and its own).
      let reservedSpace = declared;
      pendingSpace += reservedSpace;
      const unreserve = (bytes: number): void => {
        const release = Math.min(reservedSpace, bytes);
        reservedSpace -= release;
        pendingSpace -= release;
      };
      if (await lowOnSpace(0)) {
        unreserve(reservedSpace);
        return { ok: false, code: "disk_full" };
      }
      const path = join(incoming, `${randomBytes(16).toString("hex")}.part`);
      active.add(path);
      let handle: Awaited<ReturnType<typeof open>>;
      try {
        handle = await open(
          path,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
          0o600,
        );
      } catch (error) {
        unreserve(reservedSpace);
        active.delete(path);
        throw error;
      }
      const hash = createHash("sha256");
      const head = new Uint8Array(SNIFF_BYTES);
      let headLength = 0;
      let size = 0;
      /** What this upload has added to the organization's in-flight bytes. */
      let counted = 0;
      let nextSpaceCheck = FREE_SPACE_EVERY;
      let refused: ReceiveRefusal | undefined;
      let closed = false;
      let kept = false;
      try {
        for await (const chunk of chunks) {
          signal?.throwIfAborted();
          if (!(chunk instanceof Uint8Array)) throw new TypeError("A body chunk is bytes.");
          size += chunk.byteLength;
          if (size > cap) {
            refused = "file_too_large";
            break;
          }
          // The organization's total, with every upload of it in flight here.
          counted += chunk.byteLength;
          if (used + addInFlight(organizationId, chunk.byteLength) > maxOrganizationBytes) {
            refused = "quota_exceeded";
            break;
          }
          if (size >= nextSpaceCheck) {
            nextSpaceCheck += FREE_SPACE_EVERY;
            // What is still reserved counts already; a chunk beyond it, too.
            if (await lowOnSpace(Math.max(0, chunk.byteLength - reservedSpace))) {
              refused = "disk_full";
              break;
            }
          }
          hash.update(chunk);
          if (headLength < SNIFF_BYTES) {
            const take = chunk.subarray(0, SNIFF_BYTES - headLength);
            head.set(take, headLength);
            headLength += take.byteLength;
          }
          await writeAll(handle, chunk);
          // Written: no longer pending, it is on the disk now.
          unreserve(chunk.byteLength);
        }
        signal?.throwIfAborted();
        if (refused === undefined && size === 0) refused = "empty_file";
        if (refused === undefined) await handle.sync();
        closed = true;
        await handle.close();
        if (refused !== undefined) return { ok: false, code: refused };
        const sha256 = hash.digest("hex");
        // The checksum check: what is on disk is what was received.
        if ((await hashFile(path)) !== sha256) {
          throw new Error("The stored copy doesn't match what was received.");
        }
        const file: ReceivedFile = Object.freeze({
          organizationId,
          sha256,
          size,
          // A copy (typed arrays can't be frozen); the service only reads it.
          head: head.slice(0, headLength),
        });
        temporary.set(file, path);
        reserved.set(file, counted);
        kept = true;
        return { ok: true, file };
      } finally {
        unreserve(reservedSpace);
        if (!closed) await handle.close().catch(() => undefined);
        if (!kept) {
          active.delete(path);
          // What this upload counted against the total, and its partial file.
          addInFlight(organizationId, -counted);
          await rm(path, { force: true });
        }
      }
    },

    async inspect(file) {
      const target = pathFor(file.organizationId, file.sha256);
      const folder = await existingFolder(file.organizationId, "sha256", file.sha256.slice(0, 2));
      if (folder === undefined) return undefined;
      const info = await lstat(target, { bigint: true }).catch(() => undefined);
      if (info === undefined) return undefined;
      const plain =
        info.isFile() &&
        info.nlink === 1n &&
        safeOwnership({ uid: Number(info.uid), mode: Number(info.mode) }) &&
        Number(info.size) === file.size;
      const same = plain && (await hashFile(target).catch(() => "")) === file.sha256;
      return Object.freeze({ mtimeNs: info.mtimeNs, size: Number(info.size), ino: info.ino, same });
    },

    async place(file, prior) {
      const path = temporary.get(file);
      if (path === undefined) throw new Error("Not a file this store received.");
      const target = pathFor(file.organizationId, file.sha256);
      const folder = await safeFolder(file.organizationId, "sha256", file.sha256.slice(0, 2));
      const incoming = join(organizationDir(file.organizationId), "incoming");
      const settle = async (): Promise<void> => {
        // The temporary name goes before the lock is released, so a stored
        // copy has exactly one link (the "already stored" check needs it).
        await rm(path, { force: true });
        temporary.delete(file);
        active.delete(path);
        await syncDirectory(folder);
        await syncDirectory(incoming);
      };
      try {
        await link(path, target);
        await settle();
        return "stored";
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        if (code !== "EEXIST" && !NO_LINKS.has(String(code))) throw error;
        // A file system without hard links (some network and removable
        // ones): the caller holds the organization's file lock, so nothing
        // else places this content meanwhile; rename it into place if it is
        // missing.
        if (code !== "EEXIST" && (await lstat(target).catch(() => undefined)) === undefined) {
          await rename(path, target);
          await settle();
          return "stored";
        }
      }
      // Already there: keep it only if it is surely the same content, by
      // the hash `inspect` took before the lock (S-052 second review), if
      // the copy is still the one hashed: same size, time and inode. Nothing
      // is hashed here, under the organization's file lock (S-171): with a
      // very large file, other attaches in the organization would meet the
      // staff pool's 10 s lock limit. Without `prior` (nothing was there
      // when `inspect` looked, or it couldn't hash it), whatever is there now
      // is replaced by the received bytes, whose SHA-256 `receive` checked:
      // the same content, put there in one step.
      const existing = await lstat(target, { bigint: true });
      const plain =
        existing.isFile() &&
        existing.nlink === 1n &&
        safeOwnership({ uid: Number(existing.uid), mode: Number(existing.mode) }) &&
        Number(existing.size) === file.size;
      const same =
        prior !== undefined &&
        plain &&
        prior.same &&
        prior.mtimeNs === existing.mtimeNs &&
        prior.ino === existing.ino &&
        prior.size === file.size;
      if (same) {
        await settle();
        return "already_stored";
      }
      // A damaged, foreign, linked or shared copy: replaced in one step.
      await rename(path, target);
      await settle();
      return "stored";
    },

    async discard(file) {
      const share = reserved.get(file);
      if (share !== undefined) {
        reserved.delete(file);
        addInFlight(file.organizationId, -share);
      }
      const path = temporary.get(file);
      if (path === undefined) return;
      temporary.delete(file);
      await rm(path, { force: true });
      active.delete(path);
    },

    async partStamp(organizationId, sha256) {
      const path = await partPath(organizationId, sha256);
      const stamp = await stampOf(path);
      return stamp === undefined ? undefined : `${String(stamp.mtimeNs)}:${String(stamp.size)}`;
    },

    async appendPart(organizationId, sha256, fromBytes, chunks, options = {}) {
      if (!Number.isSafeInteger(fromBytes) || fromBytes < 0) throw new TypeError("Not a length.");
      const { signal } = options;
      const path = await partPath(organizationId, sha256);
      if (fromBytes > 0) {
        const stamp = await stampOf(path);
        if (stamp === undefined || stamp.size < fromBytes) return { ok: false, code: "restart" };
      }
      const declared = options.declaredBytes ?? 0;
      if (!Number.isSafeInteger(declared) || declared < 0) throw new TypeError("Not a length.");
      if (await lowOnSpace(declared)) return { ok: false, code: "disk_full" };
      active.add(path);
      let handle: Awaited<ReturnType<typeof open>>;
      try {
        handle = await open(
          path,
          constants.O_RDWR |
            constants.O_CREAT |
            constants.O_NOFOLLOW |
            (fromBytes === 0 ? constants.O_TRUNC : 0),
          0o600,
        );
      } catch (error) {
        active.delete(path);
        throw error;
      }
      try {
        const info = await handle.stat();
        if (
          !info.isFile() ||
          info.nlink !== 1 ||
          !safeOwnership({ uid: info.uid, mode: info.mode }) ||
          info.size < fromBytes
        ) {
          return { ok: false, code: "restart" };
        }
        // Anything past what was kept is a run's that stopped before saying so.
        await handle.truncate(fromBytes);
        const written = createHash("sha256");
        let size = fromBytes;
        let nextSpaceCheck = fromBytes + FREE_SPACE_EVERY;
        for await (const chunk of chunks) {
          signal?.throwIfAborted();
          if (!(chunk instanceof Uint8Array)) throw new TypeError("A body chunk is bytes.");
          if (chunk.byteLength === 0) continue;
          if (size + chunk.byteLength >= nextSpaceCheck) {
            nextSpaceCheck += FREE_SPACE_EVERY;
            if (await lowOnSpace(chunk.byteLength)) {
              await handle.truncate(fromBytes);
              return { ok: false, code: "disk_full" };
            }
          }
          let offset = 0;
          while (offset < chunk.byteLength) {
            const { bytesWritten } = await handle.write(
              chunk,
              offset,
              chunk.byteLength - offset,
              size + offset,
            );
            if (bytesWritten <= 0) throw new Error("A write to the file store made no progress.");
            offset += bytesWritten;
          }
          written.update(chunk);
          size += chunk.byteLength;
        }
        signal?.throwIfAborted();
        await handle.sync();
        // The checksum check: what is on disk now is what was written.
        const readBack = createHash("sha256");
        const buffer = Buffer.alloc(Math.min(MIB, Math.max(1, size - fromBytes)));
        for (let at = fromBytes; at < size;) {
          signal?.throwIfAborted();
          const { bytesRead } = await handle.read(
            buffer,
            0,
            Math.min(buffer.length, size - at),
            at,
          );
          if (bytesRead <= 0) throw new Error("A part's copy is shorter than what was written.");
          readBack.update(buffer.subarray(0, bytesRead));
          at += bytesRead;
        }
        if (readBack.digest("hex") !== written.digest("hex")) {
          throw new Error("A part's copy doesn't match what was written.");
        }
        await handle.close();
        const stamp = await stampOf(path);
        if (stamp?.size !== size) return { ok: false, code: "restart" };
        return { ok: true, size, stamp: `${String(stamp.mtimeNs)}:${String(stamp.size)}` };
      } catch (error) {
        // What this run wrote goes; what earlier runs kept stays.
        await handle.truncate(fromBytes).catch(() => undefined);
        throw error;
      } finally {
        await handle.close().catch(() => undefined);
        active.delete(path);
      }
    },

    async finishPart(organizationId, sha256, size) {
      if (!isSha256Hex(sha256) || !Number.isSafeInteger(size) || size < 1) return undefined;
      const path = await partPath(organizationId, sha256);
      const stamp = await stampOf(path);
      if (stamp?.size !== size) return undefined;
      const incoming = await safeFolder(organizationId, "incoming");
      // Under a temporary name of its own, as any received file: `place`
      // links it into place and removes the name; the sweep takes it if
      // the process dies first.
      const temporaryPath = join(incoming, `${randomBytes(16).toString("hex")}.part`);
      await rename(path, temporaryPath);
      active.add(temporaryPath);
      let head: Uint8Array;
      try {
        const handle = await open(temporaryPath, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const buffer = Buffer.alloc(Math.min(SNIFF_BYTES, size));
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
          head = new Uint8Array(buffer.subarray(0, bytesRead));
        } finally {
          await handle.close();
        }
      } catch {
        active.delete(temporaryPath);
        await rm(temporaryPath, { force: true });
        return undefined;
      }
      const file: ReceivedFile = Object.freeze({ organizationId, sha256, size, head });
      temporary.set(file, temporaryPath);
      return file;
    },

    async dropPart(organizationId, sha256) {
      const path = await partPath(organizationId, sha256);
      if (active.has(path)) return;
      await rm(path, { force: true });
    },

    async beginPieces(organizationId, person, size, usedBytes) {
      if (!Number.isSafeInteger(size) || size < 1) throw new TypeError("Not a length.");
      if (!PERSON_ID.test(person)) throw new TypeError("Not a person's ID.");
      if (size > maxFileBytes) return { ok: false, code: "file_too_large" };
      organizationDir(organizationId);
      const incoming = await safeFolder(organizationId, "incoming");
      // Every unfinished one counts whole: its bytes are still to come.
      let held = 0;
      let missing = size;
      let theirs = 0;
      for (const name of await readdir(incoming)) {
        const match = PIECES_FILE.exec(name);
        if (match === null) continue;
        const whole = Number(match[1]);
        held += whole;
        missing += Math.max(0, whole - ((await stampOf(join(incoming, name)))?.size ?? whole));
        if (match[2] === person) theirs++;
      }
      if (theirs >= MAX_PIECES_PER_PERSON) return { ok: false, code: "too_many_uploads" };
      if (usedBytes + addInFlight(organizationId, 0) + held + size > maxOrganizationBytes) {
        return { ok: false, code: "quota_exceeded" };
      }
      if (await lowOnSpace(missing)) return { ok: false, code: "disk_full" };
      const id = `${randomBytes(16).toString("hex")}-${String(size)}`;
      await writeFile(join(incoming, `${id}.${person}.upload`), "", { mode: 0o600, flag: "wx" });
      return { ok: true, id };
    },

    async piecesReceived(organizationId, person, id) {
      const file = await piecesFile(organizationId, person, id);
      return file === undefined ? undefined : (await stampOf(file.path))?.size;
    },

    async addPiece(organizationId, person, id, at, chunks, options = {}) {
      if (!Number.isSafeInteger(at) || at < 0) throw new TypeError("Not a place in a file.");
      const { signal } = options;
      const file = await piecesFile(organizationId, person, id);
      const before = file === undefined ? undefined : await stampOf(file.path);
      if (file === undefined || before === undefined) {
        return { ok: false, code: "missing", received: 0 };
      }
      if (at > before.size) return { ok: false, code: "out_of_order", received: before.size };
      if (await lowOnSpace(0)) return { ok: false, code: "disk_full", received: before.size };
      const handle = await open(file.path, constants.O_WRONLY | constants.O_NOFOLLOW).catch(
        (error: unknown) => {
          // Finished or given up since it was looked at.
          if ((error as { code?: unknown }).code === "ENOENT") return undefined;
          throw error;
        },
      );
      if (handle === undefined) return { ok: false, code: "missing", received: 0 };
      try {
        const info = await handle.stat();
        if (
          !info.isFile() ||
          info.nlink !== 1 ||
          !safeOwnership({ uid: info.uid, mode: info.mode })
        ) {
          return { ok: false, code: "missing", received: 0 };
        }
        let to = at;
        for await (const chunk of chunks) {
          signal?.throwIfAborted();
          if (!(chunk instanceof Uint8Array)) throw new TypeError("A body chunk is bytes.");
          if (to + chunk.byteLength > file.size) {
            return { ok: false, code: "file_too_large", received: (await handle.stat()).size };
          }
          // Joined or given up while this waited for its bytes: the file open here
          // may be one that has been checked, scanned and kept, and is left as it is.
          const now = await lstat(file.path).catch(() => undefined);
          if (now?.ino !== info.ino || now.dev !== info.dev) {
            return { ok: false, code: "missing", received: 0 };
          }
          let offset = 0;
          while (offset < chunk.byteLength) {
            const { bytesWritten } = await handle.write(
              chunk,
              offset,
              chunk.byteLength - offset,
              to + offset,
            );
            if (bytesWritten <= 0) throw new Error("A write to the file store made no progress.");
            offset += bytesWritten;
          }
          to += chunk.byteLength;
        }
        await handle.sync();
        return { ok: true, received: (await handle.stat()).size };
      } finally {
        await handle.close().catch(() => undefined);
      }
    },

    async finishPieces(organizationId, person, id) {
      const file = await piecesFile(organizationId, person, id);
      if (file === undefined || (await stampOf(file.path))?.size !== file.size) return undefined;
      const incoming = await safeFolder(organizationId, "incoming");
      const temporaryPath = join(incoming, `${randomBytes(16).toString("hex")}.part`);
      active.add(temporaryPath);
      let kept = false;
      try {
        try {
          await rename(file.path, temporaryPath);
        } catch (error) {
          if ((error as { code?: unknown }).code === "ENOENT") return undefined;
          throw error;
        }
        const head = Buffer.alloc(Math.min(SNIFF_BYTES, file.size));
        const handle = await open(temporaryPath, constants.O_RDONLY | constants.O_NOFOLLOW);
        let read: number;
        try {
          read = (await handle.read(head, 0, head.length, 0)).bytesRead;
        } finally {
          await handle.close();
        }
        const sha256 = await hashFile(temporaryPath);
        if ((await stampOf(temporaryPath))?.size !== file.size) return undefined;
        const received: ReceivedFile = Object.freeze({
          organizationId,
          sha256,
          size: file.size,
          head: new Uint8Array(head.subarray(0, read)),
        });
        temporary.set(received, temporaryPath);
        reserved.set(received, file.size);
        addInFlight(organizationId, file.size);
        kept = true;
        return received;
      } finally {
        if (!kept) {
          active.delete(temporaryPath);
          await rm(temporaryPath, { force: true });
        }
      }
    },

    async dropPieces(organizationId, person, id) {
      const file = await piecesFile(organizationId, person, id);
      if (file !== undefined) await rm(file.path, { force: true });
    },

    async organizations() {
      const entries = await readdir(root, { withFileTypes: true });
      return entries
        .filter((e) => e.isDirectory() && isOrganizationId(e.name))
        .map((e) => e.name as OrganizationId)
        .sort();
    },

    async contents(organizationId) {
      return (await store.listContents(organizationId)).hashes;
    },

    async listContents(organizationId) {
      const base = join(organizationDir(organizationId), "sha256");
      const top = await lstat(base).catch(() => undefined);
      if (top?.isDirectory() !== true) return { hashes: [], skipped: 0 };
      const hashes: string[] = [];
      let skipped = 0;
      for (const prefix of await readdir(base, { withFileTypes: true })) {
        if (!/^[0-9a-f]{2}$/.test(prefix.name)) continue;
        if (!prefix.isDirectory()) {
          skipped++;
          continue;
        }
        for (const entry of await readdir(join(base, prefix.name), { withFileTypes: true })) {
          if (!isSha256Hex(entry.name) || !entry.name.startsWith(prefix.name)) continue;
          // A folder, link or anything else at a content path: left alone.
          if (entry.isFile()) hashes.push(entry.name);
          else skipped++;
        }
      }
      return { hashes: hashes.sort(), skipped };
    },

    async copyStamp(organizationId, sha256) {
      const folder = await existingFolder(organizationId, "sha256", sha256.slice(0, 2));
      if (folder === undefined) return undefined;
      return stampOf(pathFor(organizationId, sha256));
    },

    async fileSystemNow(organizationId) {
      return fileSystemNow(await safeFolder(organizationId, "incoming"));
    },

    async mtimeSelfTest() {
      const probe = join(root, `.mtime-${randomBytes(8).toString("hex")}`);
      await writeFile(probe, "", { mode: 0o600, flag: "wx" });
      try {
        const whole = 1_600_000_000 + randomInt(0, 100_000_000);
        const micros = randomInt(1, 1_000_000);
        const seconds = whole + micros / 1e6;
        await utimes(probe, seconds, seconds);
        const got = (await lstat(probe, { bigint: true })).mtimeNs;
        const want = BigInt(whole) * 1_000_000_000n + BigInt(micros) * 1000n;
        // To within two microseconds: Node passes the time as a double of
        // seconds, which holds microseconds and truncates the rest.
        return (got > want ? got - want : want - got) <= 2000n;
      } finally {
        await rm(probe, { force: true });
      }
    },

    async withLeaseLock(work) {
      return lock.withLock(work);
    },

    async trashContent(organizationId, sha256, mtimeNs) {
      const target = pathFor(organizationId, sha256);
      const folder = await existingFolder(organizationId, "sha256", sha256.slice(0, 2));
      if (folder === undefined) return "missing";
      if ((await lstat(target).catch(() => undefined)) === undefined) return "missing";
      const stamp = await stampOf(target);
      if (stamp?.mtimeNs !== mtimeNs) return "changed";
      await safeFolder(organizationId, "trash");
      const bin = join(organizationDir(organizationId), "trash", sha256);
      // A folder of its own, made now. One left from an interrupted step
      // without a copy in it is emptied first; one holding a copy means
      // something is wrong, and nothing is moved.
      for (let attempt = 0; ; attempt++) {
        try {
          await mkdir(bin, { mode: 0o700 });
          break;
        } catch (error) {
          const left = await existingFolder(organizationId, "trash", sha256);
          const holds = await lstat(join(bin, "content")).catch(() => undefined);
          if (
            attempt > 0 ||
            (error as { code?: unknown }).code !== "EEXIST" ||
            left === undefined ||
            holds !== undefined
          ) {
            return "changed";
          }
          await emptyBin(left);
        }
      }
      if ((await existingFolder(organizationId, "trash", sha256)) === undefined) return "changed";
      try {
        // The mark first: its time is the file system's at this moment.
        await writeFile(join(bin, "marked"), "", { mode: 0o600, flag: "wx" });
        // One rename, in the same files folder: the copy is either here or there.
        await rename(target, join(bin, "content"));
      } catch (error) {
        if ((await lstat(join(bin, "content")).catch(() => undefined)) === undefined) {
          await emptyBin(bin);
        }
        throw error;
      }
      await moveThumbnails(organizationId, sha256, bin);
      await moveIiifImages(organizationId, sha256, bin);
      await syncDirectory(bin);
      await syncDirectory(folder);
      return "trashed";
    },

    async trashEntries(organizationId) {
      const base = await existingFolder(organizationId, "trash");
      if (base === undefined) return [];
      const out: TrashEntry[] = [];
      for (const entry of await readdir(base, { withFileTypes: true })) {
        if (!entry.isDirectory() || !isSha256Hex(entry.name)) continue;
        const bin = await existingFolder(organizationId, "trash", entry.name);
        if (bin === undefined) continue;
        const content = await lstat(join(bin, "content")).catch(() => undefined);
        if (content === undefined) continue;
        const stamp = await stampOf(join(bin, "content"));
        const mark = await lstat(join(bin, "marked")).catch(() => undefined);
        out.push(
          Object.freeze({
            sha256: entry.name,
            size: stamp?.size ?? content.size,
            mtimeNs: stamp?.mtimeNs ?? 0n,
            markedMs: mark?.isFile() === true ? mark.mtimeMs : Number.NaN,
            stuck: stamp === undefined,
          }),
        );
      }
      return out.sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1));
    },

    async restoreFromTrash(organizationId, sha256) {
      if (!isSha256Hex(sha256)) throw new TypeError("Not a SHA-256.");
      const bin = await existingFolder(organizationId, "trash", sha256);
      if (bin === undefined) return "none";
      const trashed = join(bin, "content");
      const target = pathFor(organizationId, sha256);
      let answer: "restored" | "already_stored" | "none" = "none";
      const there = await lstat(trashed).catch(() => undefined);
      // Stuck (not a plain copy of ours): left exactly as it is, for a person.
      if (there !== undefined && !(await plainFile(trashed))) return "none";
      if (there !== undefined) {
        const folder = await safeFolder(organizationId, "sha256", sha256.slice(0, 2));
        const there = await lstat(target).catch(() => undefined);
        if (there === undefined) {
          // Back by one rename; its time is kept (the attach then touches it).
          await rename(trashed, target);
          await syncDirectory(folder);
          answer = "restored";
        } else if (
          there.isFile() &&
          there.nlink === 1 &&
          safeOwnership(there) &&
          there.size === (await lstat(trashed)).size
        ) {
          // A plain copy of ours of the right size is stored already (an
          // upload placed it, its bytes checked as they came in): the
          // trashed copy isn't needed. Nothing is hashed here, under the
          // locks (S-052 second review).
          await rm(trashed, { force: true });
          answer = "already_stored";
        } else {
          // Something else at the content path: replaced in one step, as `place` would.
          await rename(trashed, target);
          await syncDirectory(folder);
          answer = "restored";
        }
      }
      await emptyBin(bin);
      return answer;
    },

    async deleteTrashed(organizationId, sha256, mtimeNs) {
      if (!isSha256Hex(sha256)) throw new TypeError("Not a SHA-256.");
      const bin = await existingFolder(organizationId, "trash", sha256);
      if (bin === undefined) return "missing";
      const trashed = join(bin, "content");
      if ((await lstat(trashed).catch(() => undefined)) === undefined) return "missing";
      const stamp = await stampOf(trashed);
      if (stamp?.mtimeNs !== mtimeNs) return "changed";
      await rm(trashed, { force: true });
      await emptyBin(bin);
      return "deleted";
    },

    async staleIncoming(maxAgeMs, organizations) {
      let removed = 0;
      const only = organizations === undefined ? undefined : new Set(organizations);
      for (const organizationId of await store.organizations()) {
        if (only !== undefined && !only.has(organizationId)) continue;
        const incoming = join(organizationDir(organizationId), "incoming");
        const folder = await lstat(incoming).catch(() => undefined);
        if (folder?.isDirectory() !== true || !safeOwnership(folder)) continue;
        // "Now" by the file system's own clock (a file written just now), so
        // a skewed or network clock can't make fresh uploads look old.
        const probe = join(incoming, `.now-${randomBytes(8).toString("hex")}`);
        await writeFile(probe, "", { mode: 0o600, flag: "wx" });
        const now = (await lstat(probe)).mtimeMs;
        await rm(probe, { force: true });
        for (const entry of await readdir(incoming, { withFileTypes: true })) {
          const part = entry.name.endsWith(".part");
          // A copy in parts (S-541) is kept between runs: taken only when
          // nothing was added to it for a week (its copy stopped for good).
          const resume = entry.name.endsWith(".resume");
          // An upload in pieces (S-3110) waits two days for its next piece.
          const pieces = PIECES_FILE.test(entry.name);
          if (!entry.isFile() || (!part && !resume && !pieces)) continue;
          const path = join(incoming, entry.name);
          // Never one this process is still writing or holding for an attach.
          if (active.has(path)) continue;
          const info = await lstat(path).catch(() => undefined);
          const age = resume
            ? Math.max(maxAgeMs, STALE_PART_FILE_MS)
            : pieces
              ? Math.max(maxAgeMs, STALE_PIECES_MS)
              : maxAgeMs;
          if (info === undefined || now - info.mtimeMs < age) continue;
          await rm(path, { force: true });
          removed++;
        }
      }
      return removed;
    },
  };
  return Object.freeze(store);
}
