/**
 * A recording's captions, subtitles, descriptions and chapters through the
 * service (T-141c, D-363; core: webvtt.ts; db: recording-tracks.ts).
 *
 * **Who.** A file's tracks are read by people who may view its record
 * (`records.view` for the whole catalog of its home site) and saved,
 * replaced and removed by people who may edit it (`records.edit` there; a
 * Scanner's `media.attach` alone isn't enough: captions are description).
 * Another organization's record, a missing one, one the person can't see,
 * and a file the record doesn't have answer alike. System managers may do
 * everything.
 *
 * **What.** Only a recording's file (audio or video by its sniffed type,
 * or Ogg) takes tracks. A track's text is read by core and written out
 * again (`validateTrack`): what is kept, and later served to a browser's
 * `<track>`, is only ever times, known cue settings and WebVTT's own
 * markup. At most one track of each kind and language per file.
 *
 * STAFF ONLY: nothing here is public yet (T-141e).
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  issue,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import { validateTrack } from "@oculus/core/webvtt";
import { readRecordPlace, sql, storedFileById, type Queryable, type RecordPlace } from "@oculus/db";
import {
  deleteFileTrack,
  insertFileTrack,
  readFileTrack,
  readFileTracks,
  replaceFileTrack,
  type StoredTrack,
  type StoredTrackSummary,
} from "@oculus/db/on-demand";
import { randomUUID } from "node:crypto";
import { NOT_PERMITTED_MESSAGE, nagpraKeepsFiles, nagpraKept, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export type RecordingTrackSummary = StoredTrackSummary;
export type RecordingTrack = StoredTrack;

export interface RecordingTrackOperations {
  /** A recording file's tracks, without their text. */
  recordingTracks(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
  ): Promise<ServiceResult<readonly RecordingTrackSummary[]>>;
  /** One track with its WebVTT, as Oculus wrote it out. */
  recordingTrack(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
    trackId: unknown,
  ): Promise<ServiceResult<RecordingTrack>>;
  /**
   * Saves a track (`{ kind, language, label, vtt }`): a new one when
   * `trackId` is undefined, else that one replaced.
   */
  saveRecordingTrack(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
    trackId: unknown,
    track: unknown,
  ): Promise<ServiceResult<RecordingTrackSummary>>;
  /** Removes a track. */
  removeRecordingTrack(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
    trackId: unknown,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_FILE = (): ServiceRefusal =>
  refusal(["fileId"], "unknown_file", "The record has no such file.");
const UNKNOWN_TRACK = (): ServiceRefusal =>
  refusal(["trackId"], "unknown_track", "The file has no such track.");

/** Whether a stored file is a recording that may take tracks. */
export function takesTracks(mediaType: string): boolean {
  return /^(audio|video)\//.test(mediaType) || mediaType === "application/ogg";
}

export function recordingTrackOperations(run: Runner): RecordingTrackOperations {
  /**
   * The record and file as the person may `want` them: `undefined` when
   * allowed, else the refusal (an unseen record, a missing one and a
   * missing file alike; `not_permitted` only to someone who may view it).
   */
  async function checked(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    recordId: unknown,
    fileId: unknown,
    want: "records.view" | "records.edit",
  ): Promise<
    | ServiceRefusal
    | { readonly recordId: RecordId; readonly fileId: string; readonly userId: string }
  > {
    const org = who.organizationId;
    const access = await readAccess(tx, org, who.actor);
    if (!access.ok) return access;
    if (!isRecordId(recordId) || typeof fileId !== "string" || !isRecordId(fileId)) {
      return UNKNOWN_FILE();
    }
    // A change holds the record's row (FOR SHARE) until COMMIT, so it can't
    // move to another site between this check and the write (review).
    if (want === "records.edit") {
      await tx.execute(sql`
        SELECT 1 FROM public.records
        WHERE organization_id = ${org}::uuid AND id = ${recordId}::uuid FOR SHARE`);
    }
    const place = await readRecordPlace(tx, org, recordId);
    const may = (permission: "records.view" | "records.edit"): boolean =>
      place !== undefined &&
      (access.value.systemManager ||
        (place.siteId !== null && holdsForWholeCatalog(access.value, permission, place.siteId)));
    if (!may("records.view")) return UNKNOWN_FILE();
    const file = await storedFileById(tx, org, recordId, fileId);
    if (file === undefined) return UNKNOWN_FILE();
    // A marked record's files, read or changed only with `nagpra.view` for
    // the whole catalog where it is (T-171b3b, D-605), as `records.view`
    // here, and for a scan where the record it shows is too.
    if (
      await nagpraKeepsFiles(tx, org, recordId, async () => {
        if (access.value.systemManager) return true;
        const holds = (siteId: RecordPlace["siteId"] | undefined): boolean =>
          siteId != null && holdsForWholeCatalog(access.value, "nagpra.view", siteId);
        if (!holds(place?.siteId)) return false;
        if (place?.represents == null) return true;
        return holds((await readRecordPlace(tx, org, place.represents))?.siteId);
      })
    ) {
      return nagpraKept();
    }
    if (want === "records.edit" && !may("records.edit")) return NOT_PERMITTED();
    if (!takesTracks(file.mediaType)) {
      return refusal(["fileId"], "not_a_recording", "Only audio and video files take captions.");
    }
    return { recordId, fileId, userId: access.userId };
  }

  return {
    recordingTracks(context, recordId, fileId) {
      return run("recordingTracks", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.view");
        if ("ok" in found) return found;
        return {
          ok: true,
          value: await readFileTracks(tx, who.organizationId, found.recordId, found.fileId),
        };
      });
    },

    recordingTrack(context, recordId, fileId, trackId) {
      return run("recordingTrack", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.view");
        if ("ok" in found) return found;
        if (typeof trackId !== "string") return UNKNOWN_TRACK();
        const track = await readFileTrack(
          tx,
          who.organizationId,
          found.recordId,
          found.fileId,
          trackId,
        );
        return track === undefined ? UNKNOWN_TRACK() : { ok: true, value: track };
      });
    },

    saveRecordingTrack(context, recordId, fileId, trackId, input) {
      return run("saveRecordingTrack", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.edit");
        if ("ok" in found) return found;
        const valid = validateTrack(input);
        if (!valid.ok) return { ok: false, issues: valid.issues };
        const track = valid.value;
        const row = {
          organizationId: who.organizationId,
          fileId: found.fileId,
          kind: track.kind,
          language: track.language ?? "",
          label: track.label,
          vtt: track.vtt,
          cueCount: track.cueCount,
          savedBy: found.userId,
        };
        const clash = (): ServiceRefusal =>
          refusal(
            ["language"],
            "track_exists",
            "This recording already has a track of that kind in that language.",
          );
        if (trackId === undefined) {
          const saved = await insertFileTrack(tx, { ...row, id: randomUUID() });
          if (!saved.ok) return saved.code === "exists" ? clash() : UNKNOWN_FILE();
          return { ok: true, value: saved.value };
        }
        if (typeof trackId !== "string") return UNKNOWN_TRACK();
        const before = await readFileTrack(
          tx,
          who.organizationId,
          found.recordId,
          found.fileId,
          trackId,
          { lock: true },
        );
        if (before === undefined) return UNKNOWN_TRACK();
        const saved = await replaceFileTrack(tx, { ...row, id: before.id });
        if (!saved.ok) return saved.code === "exists" ? clash() : UNKNOWN_TRACK();
        return { ok: true, value: saved.value };
      });
    },

    removeRecordingTrack(context, recordId, fileId, trackId) {
      return run("removeRecordingTrack", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.edit");
        if ("ok" in found) return found;
        if (typeof trackId !== "string") return UNKNOWN_TRACK();
        const removed = await deleteFileTrack(tx, who.organizationId, found.fileId, trackId);
        return removed
          ? { ok: true, value: Object.freeze({ removed: true as const }) }
          : UNKNOWN_TRACK();
      });
    },
  };
}
