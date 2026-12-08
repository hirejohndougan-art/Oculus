/**
 * The sign-in screens' pictures from the collection (T-124k, D-409),
 * answered to anyone (the screens are seen before signing in): the list
 * `GET /api/sign-in-pictures` and each picture
 * `GET /api/sign-in-pictures/:organizationId/:recordId/:fileId`.
 *
 * Only what the public may see of a chosen asset: each is read again,
 * every time, as its own site's public pages read it, its public output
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
import { isOrganizationId, isRecordId } from "@oculus/core";
import {
  readPublicRecord,
  readPublicRecordFiles,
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

/** The chosen asset's picture the public may see, or `undefined`. */
async function shownFile(
  db: Database,
  candidate: { organizationId: string; siteId: string; recordId: string },
  scanLimitBytes: number | undefined,
): Promise<PublicFile | undefined> {
  const { organizationId, siteId, recordId } = candidate;
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return undefined;
  const output = await readPublicRecord(db, organizationId, siteId as never, recordId, {
    baseUrl: BASE_URL,
  });
  if (!output.ok) return undefined;
  const files = await readPublicRecordFiles(db, organizationId, siteId as never, recordId);
  return files.find(
    (f) =>
      SHOWN_TYPES.has(f.mediaType) &&
      f.size <= SIGN_IN_PICTURE_MAX_BYTES &&
      publicFileServed(f, scanLimitBytes),
  );
}

/** The pictures the sign-in screens show now, oldest choice first. */
export async function shownSignInPictures(
  db: Database,
  options: SignInPictureOptions,
): Promise<readonly ShownSignInPicture[]> {
  const out: ShownSignInPicture[] = [];
  for (const candidate of await signInPictureCandidates(db)) {
    if (out.length >= MAX_SIGN_IN_PICTURES_LISTED) break;
    const file = await shownFile(db, candidate, options.scanLimitBytes);
    if (file === undefined) continue;
    out.push(
      Object.freeze({
        url: `/api/sign-in-pictures/${candidate.organizationId}/${candidate.recordId}/${file.id}`,
        credit: candidate.credit,
      }),
    );
  }
  return Object.freeze(out);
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
  params: { organizationId: string; recordId: string; fileId: string },
): Promise<FileReply | "busy" | undefined> {
  const { organizationId, recordId, fileId } = params;
  if (!isOrganizationId(organizationId) || !isRecordId(recordId) || !FILE_ID.test(fileId)) {
    return undefined;
  }
  const candidate = (await signInPictureCandidates(db)).find(
    (c) => c.organizationId === organizationId && c.recordId === recordId,
  );
  if (candidate === undefined) return undefined;
  const file = await shownFile(db, candidate, options.scanLimitBytes);
  if (file?.id !== fileId) return undefined;
  if (streams >= MAX_SIGN_IN_PICTURE_STREAMS) return "busy";
  const open = await options.files.openContent(organizationId, file.sha256, file.size);
  if (open === undefined) return undefined;
  streams++;
  let done = false;
  return fileReply({
    body: open,
    size: file.size,
    mediaType: file.mediaType,
    fileName: "picture",
    disposition: "inline",
    browserCache: "short",
    ended: () => {
      if (done) return;
      done = true;
      streams--;
    },
  });
}
