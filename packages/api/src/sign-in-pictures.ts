/**
 * The sign-in screens' pictures from the collection (T-124k, D-409),
 * answered to anyone (the screens are seen before signing in): the list
 * `GET /api/sign-in-pictures` and each picture
 * `GET /api/sign-in-pictures/:recordId/:fileId` (record IDs are already
 * public; an organization's ID never is).
 *
 * Only what the public may see of a chosen asset: each is read again,
 * every time, as its own site's public pages read it: its site open to
 * everyone (a site behind a password or closed shows nothing here, as its
 * public host shows a visitor nothing before the password), its public output
 * first (`readPublicRecord`: published, its deed, restrictions and rights)
 * and then its files through `public_record_files` (never a hidden asset's,
 * 0425), an image a browser shows (JPEG, PNG or WebP) found clean or never
 * scanned with no scanner, at most `SIGN_IN_PICTURE_MAX_BYTES`. A picture's
 * address is answered only while its asset is still chosen and still passes
 * all of that. Its credit line is the one the system manager typed; nothing
 * else of the asset (not even its title) is sent.
 *
 * Loaded with import() when asked (one-request mode's start-up budget).
 */
import { isOrganizationId, isRecordId, isSiteId } from "@oculus/core";
import {
  readPublicAccess,
  readPublicRecord,
  readPublicRecordFiles,
  readPublicRecordsFiles,
  signInPictureCandidates,
  type Database,
  type PublicFile,
} from "@oculus/db";
import type { FileStore } from "@oculus/service";
import { fileReply, type FileReply } from "./file-replies.js";
import { publicFileServed } from "./public-api.js";

/** The image types the sign-in screens show. */
const SHOWN_TYPES: ReadonlySet<string> = new Set(["image/jpeg", "image/png", "image/webp"]);
/** The largest picture sent (a screen's background, never a master scan). */
export const SIGN_IN_PICTURE_MAX_BYTES = 8 * 1024 * 1024;
/** The most pictures one list names. */
export const MAX_SIGN_IN_PICTURES_LISTED = 12;
/** Pictures being sent at once from this process. */
export const MAX_SIGN_IN_PICTURE_STREAMS = 4;

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** Each read's time limit, as the public pages' reads (S-037). */
const TIME_LIMIT_MS = 2_000;
/** How long one process reuses its list (the always-running app; one-request mode starts empty). */
const LIST_KEPT_MS = 60_000;

/** Not a real address: `readPublicRecord` wants one, and nothing of it is sent. */
const BASE_URL = "https://sign-in.invalid/records/";

export interface ShownSignInPicture {
  /** The picture's address on the admin's host. */
  readonly url: string;
  /** The credit line, as the system manager typed it. */
  readonly credit: string;
}

export interface SignInPictureOptions {
  readonly files: FileStore;
  /** As the public sites' (the scanner's limit), so the same files are served. */
  readonly scanLimitBytes?: number;
}

interface Candidate {
  readonly organizationId: string;
  readonly siteId: string;
  readonly recordId: string;
}

/** Whether a site is open to everyone; unknown or unreadable: no (fails closed). */
async function siteOpen(db: Database, organizationId: string, siteId: string): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return false;
  const access = await readPublicAccess(db, organizationId, siteId).catch(() => undefined);
  return access?.effective === "open";
}

/**
 * What a list reads for all its pictures of a site at once (S-421b): whether
 * the site is open, then every chosen asset's files in one read. Asked for a
 * picture at a time, that was most of the list's work on a shared host.
 */
function filesBySite(
  db: Database,
  candidates: readonly Candidate[],
): (candidate: Candidate) => Promise<readonly PublicFile[]> {
  const sites = new Map<string, Promise<ReadonlyMap<string, readonly PublicFile[]>>>();
  const read = async (one: Candidate): Promise<ReadonlyMap<string, readonly PublicFile[]>> => {
    const { organizationId, siteId } = one;
    if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return new Map();
    if (!(await siteOpen(db, organizationId, siteId))) return new Map();
    const records = candidates
      .filter((c) => c.organizationId === organizationId && c.siteId === siteId)
      .map((c) => c.recordId)
      .filter(isRecordId);
    return readPublicRecordsFiles(db, organizationId, siteId, records, {
      timeLimitMs: TIME_LIMIT_MS,
    });
  };
  return async (candidate) => {
    const key = `${candidate.organizationId}/${candidate.siteId}`;
    let files = sites.get(key);
    if (files === undefined) {
      files = read(candidate);
      sites.set(key, files);
    }
    return (await files).get(candidate.recordId) ?? [];
  };
}

/**
 * The chosen asset's picture the public may see, or `undefined`. `known`:
 * its site's open and its files read already, for a list.
 */
async function shownFile(
  db: Database,
  candidate: Candidate,
  scanLimitBytes: number | undefined,
  known?: readonly PublicFile[],
): Promise<PublicFile | undefined> {
  const { organizationId, siteId, recordId } = candidate;
  if (!isOrganizationId(organizationId) || !isRecordId(recordId) || !isSiteId(siteId)) {
    return undefined;
  }
  const shown = (files: readonly PublicFile[]) =>
    files.find(
      (f) =>
        SHOWN_TYPES.has(f.mediaType) &&
        f.size <= SIGN_IN_PICTURE_MAX_BYTES &&
        publicFileServed(f, scanLimitBytes),
    );
  // With no picture to show, whether the asset is public doesn't matter.
  if (known !== undefined && shown(known) === undefined) return undefined;
  if (known === undefined && !(await siteOpen(db, organizationId, siteId))) return undefined;
  const output = await readPublicRecord(db, organizationId, siteId, recordId, {
    baseUrl: BASE_URL,
    timeLimitMs: TIME_LIMIT_MS,
  });
  if (!output.ok) return undefined;
  return shown(
    known ??
      (await readPublicRecordFiles(db, organizationId, siteId, recordId, {
        timeLimitMs: TIME_LIMIT_MS,
      })),
  );
}

/** The pictures the sign-in screens show now, oldest choice first. */
let kept: { readonly at: number; readonly list: readonly ShownSignInPicture[] } | undefined;

/** Forgets the kept list (tests, and a change made in this process). */
export function forgetSignInPictures(): void {
  kept = undefined;
}

export async function shownSignInPictures(
  db: Database,
  options: SignInPictureOptions,
  now: number = Date.now(),
): Promise<readonly ShownSignInPicture[]> {
  if (kept !== undefined && now - kept.at >= 0 && now - kept.at < LIST_KEPT_MS) return kept.list;
  const out: ShownSignInPicture[] = [];
  const candidates = await signInPictureCandidates(db);
  const filesOf = filesBySite(db, candidates);
  for (const candidate of candidates) {
    if (out.length >= MAX_SIGN_IN_PICTURES_LISTED) break;
    const file = await shownFile(db, candidate, options.scanLimitBytes, await filesOf(candidate));
    if (file === undefined) continue;
    out.push(
      Object.freeze({
        url: `/api/sign-in-pictures/${candidate.recordId}/${file.id}`,
        credit: candidate.credit,
      }),
    );
  }
  const list = Object.freeze(out);
  kept = { at: now, list };
  return list;
}

let streams = 0;

/**
 * One picture, while its asset is still chosen and still passes every rule
 * above; `undefined` otherwise (the caller answers 404, the same for every
 * reason). `busy` when this process already sends its most at once.
 */
export async function signInPictureReply(
  db: Database,
  options: SignInPictureOptions,
  params: { recordId: string; fileId: string },
): Promise<FileReply | "busy" | undefined> {
  const { recordId, fileId } = params;
  if (!isRecordId(recordId) || !FILE_ID.test(fileId)) return undefined;
  // Counted before any wait, so requests arriving together can't all pass.
  if (streams >= MAX_SIGN_IN_PICTURE_STREAMS) return "busy";
  streams++;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    streams--;
  };
  try {
    const candidate = (await signInPictureCandidates(db)).find((c) => c.recordId === recordId);
    if (candidate === undefined) {
      release();
      return undefined;
    }
    const file = await shownFile(db, candidate, options.scanLimitBytes);
    if (file?.id !== fileId) {
      release();
      return undefined;
    }
    const open = await options.files.openContent(candidate.organizationId, file.sha256, file.size);
    if (open === undefined) {
      release();
      return undefined;
    }
    return fileReply({
      body: open,
      size: file.size,
      mediaType: file.mediaType,
      fileName: "picture",
      disposition: "inline",
      browserCache: "short",
      // At least 64 KiB a second, as the public downloads (D-182): a slow
      // reader can't hold one of the few places for long.
      deadlineMs: Math.max(30_000, Math.ceil(file.size / (64 * 1024)) * 1000),
      ended: release,
    });
  } catch (error) {
    release();
    throw error;
  }
}
