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
 * **Approval (S-523).** While the organization's approval step is on, a
 * track saved, replaced or removed on a recording the public can see (a
 * published record's file, its own upload not still waiting) is held: the
 * public tracks stay as they are until someone who may publish the record
 * approves it (`mayPublish`, as a held file change, D-181). Whoever asked
 * may take it back. Everything else is saved at once, as before.
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  issue,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import { validateTrack } from "@oculus/core/webvtt";
import {
  approvalRequired,
  readRecordPlace,
  readWorkflowState,
  sql,
  storedFileById,
  waitingFileHold,
  type Queryable,
  type RecordPlace,
} from "@oculus/db";
import {
  MAX_TRACK_HOLD_LIST,
  decideTrackHold,
  deleteFileTrack,
  insertFileTrack,
  insertTrackHold,
  listWaitingTrackHolds,
  readFileTrack,
  readFileTracks,
  readTrackHold,
  replaceFileTrack,
  type StoredTrack,
  type StoredTrackSummary,
  type TrackHold,
  type TrackHoldChange,
  type WaitingTrackHold,
} from "@oculus/db/on-demand";
import { randomUUID } from "node:crypto";
import { NOT_PERMITTED_MESSAGE, nagpraKeepsFiles, nagpraKept, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export type RecordingTrackSummary = StoredTrackSummary;
export type RecordingTrack = StoredTrack;

/** A change held for approval instead of made (S-523). */
export interface HeldTrackChange {
  readonly held: TrackHold;
}

/** A waiting change as a list shows it: whether it is the person's own, and whether they may decide it. */
export interface ListedTrackHold extends WaitingTrackHold {
  readonly own: boolean;
  readonly mayDecide: boolean;
}

/** How many waiting changes a page gives. */
export const TRACK_HOLD_PAGE = 50;
/** The most batches of waiting changes one page reads. */
const HOLD_BATCHES_READ = 5;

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
   * `trackId` is undefined, else that one replaced. Held for approval
   * instead on a public recording while the step is on.
   */
  saveRecordingTrack(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
    trackId: unknown,
    track: unknown,
  ): Promise<ServiceResult<RecordingTrackSummary | HeldTrackChange>>;
  /** Removes a track, or asks for it to be removed (as saving one). */
  removeRecordingTrack(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
    trackId: unknown,
  ): Promise<ServiceResult<{ readonly removed: true } | HeldTrackChange>>;
  /**
   * The waiting changes of recordings the person may edit or publish,
   * oldest first, a page at a time (`next` as the next `after`), or one
   * file's. (S-523)
   */
  listTrackHolds(
    context: unknown,
    options?: { readonly after?: unknown; readonly fileId?: unknown },
  ): Promise<
    ServiceResult<{ readonly holds: readonly ListedTrackHold[]; readonly next: string | null }>
  >;
  /** A waiting change's proposed WebVTT, for the same people. */
  trackHoldText(
    context: unknown,
    holdId: unknown,
  ): Promise<ServiceResult<{ readonly vtt: string }>>;
  /** Makes a held change; the publish permission for its record. */
  approveTrackHold(context: unknown, holdId: unknown): Promise<ServiceResult<TrackHold>>;
  /** Leaves the public tracks as they are; the publish permission. */
  rejectTrackHold(context: unknown, holdId: unknown): Promise<ServiceResult<TrackHold>>;
  /** Taken back by whoever asked. */
  withdrawTrackHold(context: unknown, holdId: unknown): Promise<ServiceResult<TrackHold>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_FILE = (): ServiceRefusal =>
  refusal(["fileId"], "unknown_file", "The record has no such file.");
const UNKNOWN_TRACK = (): ServiceRefusal =>
  refusal(["trackId"], "unknown_track", "The file has no such track.");

const UNKNOWN_HOLD = (): ServiceRefusal =>
  refusal(["holdId"], "unknown_hold", "No such caption change is waiting.");
const CLASH = (): ServiceRefusal =>
  refusal(
    ["language"],
    "track_exists",
    "This recording already has a track of that kind in that language.",
  );
const ALREADY_WAITING = (): ServiceRefusal =>
  refusal([], "already_pending", "A change of this track is already waiting for approval.");

/** Whether a stored file is a recording that may take tracks. */
export function takesTracks(mediaType: string): boolean {
  return /^(audio|video)\//.test(mediaType) || mediaType === "application/ogg";
}

export function recordingTrackOperations(
  run: Runner,
  /**
   * Who may change what the public sees of a record (the service's
   * `publicChangeRefused` for a publish): `undefined` when the actor may.
   * It locks the record's row itself, so it is asked before any other lock.
   */
  mayPublish: (
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    recordId: RecordId,
  ) => Promise<ServiceRefusal | undefined> = () => Promise.resolve(NOT_PERMITTED()),
): RecordingTrackOperations {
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
    | {
        readonly recordId: RecordId;
        readonly fileId: string;
        readonly userId: string;
        /** By the person's roles, as `may` here. */
        readonly edits: boolean;
        readonly publishes: boolean;
      }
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
    const may = (permission: "records.view" | "records.edit" | "records.publish"): boolean =>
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
    return {
      recordId,
      fileId,
      userId: access.userId,
      edits: may("records.edit"),
      publishes: may("records.publish"),
    };
  }

  /**
   * Whether a change of the file's tracks waits for approval (S-523): the
   * record is published, the file public (its own upload isn't waiting) and
   * the step on. The record's row is held by `checked`, and the setting by
   * `approvalRequired`, until COMMIT.
   */
  async function reviewed(
    tx: Queryable,
    org: OrganizationId,
    found: { readonly recordId: RecordId; readonly fileId: string },
  ): Promise<boolean> {
    if ((await readWorkflowState(tx, org, found.recordId))?.state !== "published") return false;
    if ((await waitingFileHold(tx, org, found.fileId))?.change === "attach") return false;
    return approvalRequired(tx, org);
  }

  /** A change made at once ends what still waited for the same track (nothing is reviewed any more). */
  async function endWaiting(
    tx: Queryable,
    org: OrganizationId,
    userId: string,
    fileId: string,
    same: (hold: TrackHold) => boolean,
  ): Promise<void> {
    for (const hold of await listWaitingTrackHolds(tx, org, { fileId })) {
      if (same(hold)) await decideTrackHold(tx, org, hold.id, "withdrawn", userId);
    }
  }

  async function hold(
    tx: Queryable,
    org: OrganizationId,
    found: { readonly recordId: RecordId; readonly fileId: string; readonly userId: string },
    change: TrackHoldChange,
    track: {
      readonly id: string;
      readonly kind: string;
      readonly language: string;
      readonly label: string;
      readonly cueCount: number;
      readonly vtt: string | null;
    },
  ): Promise<ServiceResult<HeldTrackChange>> {
    const held = await insertTrackHold(tx, {
      organizationId: org,
      id: randomUUID(),
      recordId: found.recordId,
      fileId: found.fileId,
      trackId: track.id,
      change,
      kind: track.kind,
      language: track.language,
      label: track.label,
      cueCount: track.cueCount,
      vtt: track.vtt,
      proposedBy: found.userId,
    });
    return held === undefined ? ALREADY_WAITING() : { ok: true, value: Object.freeze({ held }) };
  }

  /**
   * A decision on a waiting change: seen first (anyone else's answer is a
   * missing one's), then who may decide it, then the change's own row.
   */
  function decide(
    operation: string,
    context: unknown,
    holdId: unknown,
    state: "approved" | "rejected" | "withdrawn",
  ): Promise<ServiceResult<TrackHold>> {
    return run(operation, context, async (tx, who): Promise<ServiceResult<TrackHold>> => {
      const org = who.organizationId;
      if (typeof holdId !== "string") return UNKNOWN_HOLD();
      const asked = await readTrackHold(tx, org, holdId);
      if (asked === undefined) return UNKNOWN_HOLD();
      const recordId = asked.hold.recordId as RecordId;
      const found = await checked(tx, who, recordId, asked.hold.fileId, "records.view");
      if ("ok" in found) {
        // Decided or closed, its file gone: said plainly only to who could see the record's files.
        return UNKNOWN_HOLD();
      }
      if (state === "withdrawn") {
        if (asked.hold.proposedBy !== found.userId) return NOT_PERMITTED();
      } else {
        const denied = await mayPublish(tx, who, recordId);
        if (denied !== undefined) return denied;
      }
      const locked = await readTrackHold(tx, org, holdId, { lock: true });
      if (locked === undefined) return UNKNOWN_HOLD();
      const { hold: waiting, vtt } = locked;
      if (waiting.state !== "pending") {
        return refusal(["holdId"], "not_pending", "This caption change was already decided.");
      }
      // Decided first: the database writes a public track only under an
      // approval of the same transaction (0817).
      if (!(await decideTrackHold(tx, org, waiting.id, state, found.userId))) return UNKNOWN_HOLD();
      if (state === "approved") {
        if (waiting.change === "remove") {
          await deleteFileTrack(tx, org, waiting.fileId, waiting.trackId);
        } else {
          const row = {
            organizationId: org,
            id: waiting.trackId,
            fileId: waiting.fileId,
            kind: waiting.kind,
            language: waiting.language,
            label: waiting.label,
            vtt: vtt ?? "",
            cueCount: waiting.cueCount,
            savedBy: waiting.proposedBy,
          };
          const saved =
            waiting.change === "add"
              ? await insertFileTrack(tx, row)
              : await replaceFileTrack(tx, row);
          // Refused: the whole transaction goes back, the change still waits.
          if (!saved.ok) return saved.code === "exists" ? CLASH() : UNKNOWN_TRACK();
        }
      }
      return { ok: true, value: Object.freeze({ ...waiting, state }) };
    });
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
      return run(
        "saveRecordingTrack",
        context,
        async (tx, who): Promise<ServiceResult<RecordingTrackSummary | HeldTrackChange>> => {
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
          const org = who.organizationId;
          const held = await reviewed(tx, org, found);
          // Refused when asked rather than when approved.
          const taken = async (except?: string): Promise<boolean> =>
            (await readFileTracks(tx, org, found.recordId, found.fileId)).some(
              (t) => t.id !== except && t.kind === row.kind && t.language === row.language,
            );
          if (trackId === undefined) {
            if (held) {
              if (await taken()) return CLASH();
              return hold(tx, org, found, "add", { ...row, id: randomUUID() });
            }
            const saved = await insertFileTrack(tx, { ...row, id: randomUUID() });
            if (!saved.ok) return saved.code === "exists" ? CLASH() : UNKNOWN_FILE();
            await endWaiting(
              tx,
              org,
              found.userId,
              found.fileId,
              (h) => h.change === "add" && h.kind === row.kind && h.language === row.language,
            );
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
          if (held) {
            if (await taken(before.id)) return CLASH();
            return hold(tx, org, found, "replace", { ...row, id: before.id });
          }
          const saved = await replaceFileTrack(tx, { ...row, id: before.id });
          if (!saved.ok) return saved.code === "exists" ? CLASH() : UNKNOWN_TRACK();
          await endWaiting(tx, org, found.userId, found.fileId, (h) => h.trackId === before.id);
          return { ok: true, value: saved.value };
        },
      );
    },

    removeRecordingTrack(context, recordId, fileId, trackId) {
      return run(
        "removeRecordingTrack",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true } | HeldTrackChange>> => {
          const found = await checked(tx, who, recordId, fileId, "records.edit");
          if ("ok" in found) return found;
          if (typeof trackId !== "string") return UNKNOWN_TRACK();
          const org = who.organizationId;
          if (await reviewed(tx, org, found)) {
            const before = await readFileTrack(tx, org, found.recordId, found.fileId, trackId, {
              lock: true,
            });
            if (before === undefined) return UNKNOWN_TRACK();
            return hold(tx, org, found, "remove", { ...before, vtt: null });
          }
          const removed = await deleteFileTrack(tx, org, found.fileId, trackId);
          if (!removed) return UNKNOWN_TRACK();
          await endWaiting(tx, org, found.userId, found.fileId, (h) => h.trackId === trackId);
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },

    listTrackHolds(context, options = {}) {
      return run("listTrackHolds", context, async (tx, who) => {
        const { after, fileId } = options;
        if (after !== undefined && (typeof after !== "string" || !isRecordId(after))) {
          return refusal(["after"], "invalid_after", "`after` is a hold ID from the page before.");
        }
        if (fileId !== undefined && (typeof fileId !== "string" || !isRecordId(fileId))) {
          return UNKNOWN_FILE();
        }
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        // Each file asked about once: the same check as its tracks.
        const seen = new Map<string, Awaited<ReturnType<typeof checked>>>();
        const shown: ListedTrackHold[] = [];
        let cursor: string | undefined = after;
        let next: string | null = null;
        for (let batch = 0; batch < HOLD_BATCHES_READ; batch += 1) {
          const read = await listWaitingTrackHolds(tx, who.organizationId, {
            ...(cursor === undefined ? {} : { after: cursor }),
            ...(fileId === undefined ? {} : { fileId }),
          });
          let full = false;
          for (const waiting of read) {
            cursor = waiting.id;
            let found = seen.get(waiting.fileId);
            if (found === undefined) {
              found = await checked(tx, who, waiting.recordId, waiting.fileId, "records.view");
              seen.set(waiting.fileId, found);
            }
            if ("ok" in found || !(found.edits || found.publishes)) continue;
            shown.push(
              Object.freeze({
                ...waiting,
                own: waiting.proposedBy === found.userId,
                mayDecide: found.publishes,
              }),
            );
            if (shown.length === TRACK_HOLD_PAGE) {
              full = true;
              break;
            }
          }
          next = full || read.length === MAX_TRACK_HOLD_LIST ? (cursor ?? null) : null;
          if (full || read.length < MAX_TRACK_HOLD_LIST) break;
        }
        return { ok: true, value: Object.freeze({ holds: Object.freeze(shown), next }) };
      });
    },

    trackHoldText(context, holdId) {
      return run("trackHoldText", context, async (tx, who) => {
        if (typeof holdId !== "string") return UNKNOWN_HOLD();
        const asked = await readTrackHold(tx, who.organizationId, holdId);
        if (asked === undefined || asked.vtt === null) return UNKNOWN_HOLD();
        const { recordId, fileId } = asked.hold;
        const found = await checked(tx, who, recordId, fileId, "records.view");
        if ("ok" in found || !(found.edits || found.publishes)) return UNKNOWN_HOLD();
        return { ok: true, value: Object.freeze({ vtt: asked.vtt }) };
      });
    },

    approveTrackHold: (context, holdId) => decide("approveTrackHold", context, holdId, "approved"),
    rejectTrackHold: (context, holdId) => decide("rejectTrackHold", context, holdId, "rejected"),
    withdrawTrackHold: (context, holdId) =>
      decide("withdrawTrackHold", context, holdId, "withdrawn"),
  };
}
