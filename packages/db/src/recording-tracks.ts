/**
 * A recording's stored tracks (T-141c, D-363): the rows of
 * `0401_recording_tracks.sql`. Core checks and writes out every track
 * (webvtt.ts: `validateTrack`); who may do what is the service's
 * (packages/service `recording-tracks.ts`). Every read and write names one
 * organization, and a file of one record. Loaded on demand
 * (`@oculus/db/on-demand`, S-188's start-up budget); the writer's
 * privileges are in roles.ts.
 *
 * STAFF ONLY: nothing here may reach a public reply (T-141e decides).
 */
import { isRecordId, type OrganizationId, type RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most tracks one file lists (four kinds in many languages). */
export const MAX_FILE_TRACKS = 200;

export interface StoredTrackSummary {
  readonly id: string;
  readonly fileId: string;
  readonly kind: string;
  /** `""` for chapters in no particular language. */
  readonly language: string;
  readonly label: string;
  readonly cueCount: number;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface StoredTrack extends StoredTrackSummary {
  readonly vtt: string;
}

export interface TrackToSave {
  readonly organizationId: OrganizationId;
  readonly id: string;
  readonly fileId: string;
  readonly kind: string;
  readonly language: string;
  readonly label: string;
  readonly vtt: string;
  readonly cueCount: number;
  readonly savedBy: string;
}

interface Row {
  id: string;
  file_id: string;
  kind: string;
  language: string;
  label: string;
  cue_count: number;
  saved_by: string;
  saved_at: string;
  vtt?: string;
}

const SUMMARY = sql`t.id::text AS id, t.file_id::text AS file_id, t.kind, t.language, t.label,
  t.cue_count, t.saved_by::text AS saved_by,
  to_char(t.saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at`;

function summary(row: Row): StoredTrackSummary {
  return Object.freeze({
    id: row.id,
    fileId: row.file_id,
    kind: row.kind,
    language: row.language,
    label: row.label,
    cueCount: row.cue_count,
    savedBy: row.saved_by,
    savedAt: row.saved_at,
  });
}

/** The tracks of one file of one record, by kind, language and label. */
export async function readFileTracks(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  fileId: string,
): Promise<readonly StoredTrackSummary[]> {
  if (!isRecordId(recordId) || !isRecordId(fileId)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT ${SUMMARY} FROM public.recording_tracks t
    JOIN public.stored_files f ON f.organization_id = t.organization_id AND f.id = t.file_id
    WHERE t.organization_id = ${organizationId}::uuid AND t.file_id = ${fileId}::uuid
      AND f.record_id = ${recordId}::uuid
    ORDER BY t.kind, t.language, t.label, t.id
    LIMIT ${MAX_FILE_TRACKS}`);
  return Object.freeze(rows.map(summary));
}

/** One track of one file of one record, with its WebVTT; `undefined` if it isn't that file's. */
export async function readFileTrack(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  fileId: string,
  trackId: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredTrack | undefined> {
  if (!isRecordId(recordId) || !isRecordId(fileId) || !isRecordId(trackId)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${SUMMARY}, t.vtt FROM public.recording_tracks t
    JOIN public.stored_files f ON f.organization_id = t.organization_id AND f.id = t.file_id
    WHERE t.organization_id = ${organizationId}::uuid AND t.id = ${trackId}::uuid
      AND t.file_id = ${fileId}::uuid AND f.record_id = ${recordId}::uuid
    ${options.lock === true ? sql`FOR UPDATE OF t` : sql``}`);
  return row === undefined ? undefined : Object.freeze({ ...summary(row), vtt: row.vtt ?? "" });
}

/** Saves a new track; `exists` when the file already has one of that kind and language. */
export async function insertFileTrack(
  db: Queryable,
  track: TrackToSave,
): Promise<
  | { readonly ok: true; readonly value: StoredTrackSummary }
  | { readonly ok: false; readonly code: "exists" | "missing_file" }
> {
  try {
    const [row] = await db.rows<Row>(sql`
      INSERT INTO public.recording_tracks AS t
        (organization_id, id, file_id, kind, language, label, vtt, cue_count, saved_by)
      VALUES (${track.organizationId}::uuid, ${track.id}::uuid, ${track.fileId}::uuid,
              ${track.kind}, ${track.language}, ${track.label}, ${track.vtt}, ${track.cueCount},
              ${track.savedBy}::uuid)
      RETURNING ${SUMMARY}`);
    if (row === undefined) throw new Error("the track was not saved");
    return { ok: true, value: summary(row) };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "23505") return { ok: false, code: "exists" };
    if (code === "23503") return { ok: false, code: "missing_file" };
    throw error;
  }
}

/** Replaces a track's kind, language, label and text; `exists` on a clash with another of the file's. */
export async function replaceFileTrack(
  db: Queryable,
  track: TrackToSave,
): Promise<
  | { readonly ok: true; readonly value: StoredTrackSummary }
  | { readonly ok: false; readonly code: "exists" | "missing" }
> {
  try {
    const [row] = await db.rows<Row>(sql`
      UPDATE public.recording_tracks AS t
      SET kind = ${track.kind}, language = ${track.language}, label = ${track.label},
          vtt = ${track.vtt}, cue_count = ${track.cueCount}, saved_by = ${track.savedBy}::uuid
      WHERE t.organization_id = ${track.organizationId}::uuid AND t.id = ${track.id}::uuid
        AND t.file_id = ${track.fileId}::uuid
      RETURNING ${SUMMARY}`);
    return row === undefined ? { ok: false, code: "missing" } : { ok: true, value: summary(row) };
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === "23505")
      return { ok: false, code: "exists" };
    throw error;
  }
}

/** Removes a track: `true` if it was there. */
export async function deleteFileTrack(
  db: Queryable,
  organizationId: OrganizationId,
  fileId: string,
  trackId: string,
): Promise<boolean> {
  if (!isRecordId(fileId) || !isRecordId(trackId)) return false;
  const deleted = await db.execute(sql`
    DELETE FROM public.recording_tracks
    WHERE organization_id = ${organizationId}::uuid AND file_id = ${fileId}::uuid
      AND id = ${trackId}::uuid`);
  return deleted > 0;
}

/** A recording of a record that has no captions track (T-141e2): its ID and its name as given. */
export interface RecordingWithoutCaptions {
  readonly fileId: string;
  readonly name: string;
}

/**
 * The record's files of one of `mediaTypes` (the sniffed types a browser
 * plays, the service's `PLAY_TYPES`) that have no `captions` track in any
 * language, oldest first (T-141e2, D-027's warning at publish). At most
 * `MAX_FILE_TRACKS`; staff data (file names), for the person publishing.
 */
export async function recordingsWithoutCaptions(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  mediaTypes: readonly string[],
): Promise<readonly RecordingWithoutCaptions[]> {
  if (!isRecordId(recordId) || mediaTypes.length === 0) return [];
  const rows = await db.rows<{ id: string; original_name: string }>(sql`
    SELECT f.id::text AS id, f.original_name FROM public.stored_files f
    WHERE f.organization_id = ${organizationId}::uuid AND f.record_id = ${recordId}::uuid
      AND f.media_type = ANY(${[...mediaTypes]}::text[])
      AND NOT EXISTS (
        SELECT 1 FROM public.recording_tracks t
        WHERE t.organization_id = f.organization_id AND t.file_id = f.id AND t.kind = 'captions')
    ORDER BY f.created_at, f.id
    LIMIT ${MAX_FILE_TRACKS}`);
  return Object.freeze(rows.map((r) => Object.freeze({ fileId: r.id, name: r.original_name })));
}

/**
 * The most recordings one public item page plays (T-141e1): below the
 * public downloads per address (8), so every player on a page can start.
 */
export const MAX_PAGE_RECORDINGS = 4;

/**
 * The tracks of some files of one record (T-141e1), by file, then kind,
 * language and label: for the public item page's `<track>`s, read with the
 * staff connection only after the public reader showed the record and
 * these files (the public reader has no privilege on this table, D-363).
 * At most `MAX_PAGE_RECORDINGS` files, `MAX_FILE_TRACKS` tracks in all.
 */
export async function readTracksOfFiles(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  fileIds: readonly string[],
): Promise<readonly StoredTrackSummary[]> {
  const ids = fileIds.filter((id) => isRecordId(id)).slice(0, MAX_PAGE_RECORDINGS);
  if (!isRecordId(recordId) || ids.length === 0) return [];
  const rows = await db.rows<Row>(sql`
    SELECT ${SUMMARY} FROM public.recording_tracks t
    JOIN public.stored_files f ON f.organization_id = t.organization_id AND f.id = t.file_id
    WHERE t.organization_id = ${organizationId}::uuid AND t.file_id = ANY(${ids}::uuid[])
      AND f.record_id = ${recordId}::uuid
    ORDER BY t.file_id, t.kind, t.language, t.label, t.id
    LIMIT ${MAX_FILE_TRACKS}`);
  return Object.freeze(rows.map(summary));
}
