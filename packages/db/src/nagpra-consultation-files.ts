/**
 * Consultation letters and files (T-171d2; migration 0627, D-635): the rows
 * of `nagpra_consultation_files` and their log,
 * `nagpra_consultation_file_events`. The bytes are the organization's
 * content-addressed copies like any other file's: the same file lock, quota,
 * virus scan, fixity pass and purge, which read every kind through the
 * `stored_contents` and `stored_content_events` views.
 *
 * STAFF ONLY: nothing public reads these tables. Nothing here decides who
 * may do what: the service does. Loaded with `@oculus/db/on-demand`, never
 * at start-up.
 */
import {
  isClaimedMediaType,
  isOrganizationId,
  isRecordId,
  isSha256Hex,
  isUserId,
  type OrganizationId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { isActorId } from "./record-versions.js";
import { sql } from "./sql.js";

/** The most files one consultation keeps. */
export const MAX_NAGPRA_CONSULTATION_FILES = 50;

/** A file kept with a consultation (a letter, a proof of receipt, an answer, notes). */
export interface NagpraConsultationFile {
  readonly id: string;
  readonly consultationId: string;
  readonly sha256: string;
  /** Bytes. */
  readonly size: number;
  /** Sniffed from the bytes (core `sniffMediaType`). */
  readonly mediaType: string;
  /** What the browser said it was, a hint only. */
  readonly claimedType: string | null;
  /** The name it came with: shown as text only. */
  readonly name: string;
  readonly addedBy: string;
  readonly createdAt: string;
}

interface Row {
  id: string;
  consultation_id: string;
  sha256: string;
  byte_size: number;
  media_type: string;
  claimed_type: string | null;
  original_name: string;
  added_by: string;
  created_at: string;
}

const COLUMNS = sql`
  f.id::text AS id, f.consultation_id::text AS consultation_id, f.sha256,
  f.byte_size::float8 AS byte_size, f.media_type, f.claimed_type, f.original_name,
  f.added_by::text AS added_by,
  to_char(f.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;

function fromRow(row: Row): NagpraConsultationFile {
  return Object.freeze({
    id: row.id,
    consultationId: row.consultation_id,
    sha256: row.sha256,
    size: row.byte_size,
    mediaType: row.media_type,
    claimedType: row.claimed_type,
    name: row.original_name,
    addedBy: row.added_by,
    createdAt: row.created_at,
  });
}

function org(organizationId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** True when `name` fits 0627's check: 1 to 255 characters, no control character or path separator. */
export function isNagpraConsultationFileName(name: unknown): name is string {
  if (typeof name !== "string" || name.length === 0 || Array.from(name).length > 255) {
    return false;
  }
  for (const ch of name) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || ch === "/" || ch === "\\") return false;
  }
  return true;
}

/** The consultation's file with this content, if it has one. */
export async function findNagpraConsultationFile(
  db: Queryable,
  organizationId: OrganizationId,
  consultationId: string,
  sha256: string,
): Promise<NagpraConsultationFile | undefined> {
  org(organizationId);
  if (!isRecordId(consultationId) || !isSha256Hex(sha256)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.nagpra_consultation_files f
    WHERE f.organization_id = ${organizationId}::uuid
      AND f.consultation_id = ${consultationId}::uuid AND f.sha256 = ${sha256}`);
  return row === undefined ? undefined : fromRow(row);
}

/** One file of the consultation by its ID; `undefined` for any other (a malformed ID too). */
export async function readNagpraConsultationFile(
  db: Queryable,
  organizationId: OrganizationId,
  consultationId: string,
  fileId: string,
): Promise<NagpraConsultationFile | undefined> {
  org(organizationId);
  if (!isRecordId(consultationId) || !isRecordId(fileId)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.nagpra_consultation_files f
    WHERE f.organization_id = ${organizationId}::uuid
      AND f.consultation_id = ${consultationId}::uuid AND f.id = ${fileId}::uuid`);
  return row === undefined ? undefined : fromRow(row);
}

/** The files of these consultations, oldest first, by consultation. */
export async function readNagpraConsultationFiles(
  db: Queryable,
  organizationId: OrganizationId,
  consultationIds: readonly string[],
): Promise<ReadonlyMap<string, readonly NagpraConsultationFile[]>> {
  org(organizationId);
  const ids = consultationIds.filter((id) => isRecordId(id));
  if (ids.length === 0) return new Map();
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.nagpra_consultation_files f
    WHERE f.organization_id = ${organizationId}::uuid
      AND f.consultation_id = ANY(${ids}::uuid[])
    ORDER BY f.created_at, f.id`);
  const byConsultation = new Map<string, NagpraConsultationFile[]>();
  for (const row of rows) {
    const list = byConsultation.get(row.consultation_id) ?? [];
    list.push(fromRow(row));
    byConsultation.set(row.consultation_id, list);
  }
  return byConsultation;
}

/** How many files the consultation keeps (to refuse one past `MAX_NAGPRA_CONSULTATION_FILES`). */
export async function countNagpraConsultationFiles(
  db: Queryable,
  organizationId: OrganizationId,
  consultationId: string,
): Promise<number> {
  org(organizationId);
  if (!isRecordId(consultationId)) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.nagpra_consultation_files
    WHERE organization_id = ${organizationId}::uuid
      AND consultation_id = ${consultationId}::uuid`);
  return row?.n ?? 0;
}

/**
 * Keeps one file with a consultation. The service has checked the person,
 * the consultation and the organization's total under the file lock; the
 * database checks one content has one size (0627).
 */
export async function insertNagpraConsultationFile(
  tx: Queryable,
  organizationId: OrganizationId,
  file: Omit<NagpraConsultationFile, "createdAt" | "addedBy">,
  addedBy: UserId,
): Promise<NagpraConsultationFile> {
  org(organizationId);
  if (!isRecordId(file.id) || !isRecordId(file.consultationId)) throw new TypeError("Not an ID.");
  if (!isSha256Hex(file.sha256)) throw new TypeError("Not a SHA-256.");
  if (!Number.isSafeInteger(file.size) || file.size < 1) throw new TypeError("Not a size.");
  if (!isClaimedMediaType(file.mediaType)) throw new TypeError("Not a media type.");
  if (file.claimedType !== null && !isClaimedMediaType(file.claimedType)) {
    throw new TypeError("Not a media type.");
  }
  if (!isNagpraConsultationFileName(file.name)) throw new TypeError("Not a file name.");
  if (!isUserId(addedBy)) throw new TypeError("Not a user.");
  const [row] = await tx.rows<Row>(sql`
    INSERT INTO public.nagpra_consultation_files AS f (organization_id, id, consultation_id,
      sha256, byte_size, media_type, claimed_type, original_name, added_by)
    VALUES (${organizationId}::uuid, ${file.id}::uuid, ${file.consultationId}::uuid,
      ${file.sha256}, ${file.size}::bigint, ${file.mediaType}, ${file.claimedType},
      ${file.name}, ${addedBy}::uuid)
    RETURNING ${COLUMNS}`);
  if (row === undefined) throw new Error("The consultation file wasn't kept.");
  return fromRow(row);
}

/** Takes one file off its consultation: `true` if it was there. The copy on disk stays. */
export async function deleteNagpraConsultationFile(
  tx: Queryable,
  organizationId: OrganizationId,
  consultationId: string,
  fileId: string,
): Promise<boolean> {
  org(organizationId);
  if (!isRecordId(consultationId) || !isRecordId(fileId)) return false;
  const deleted = await tx.execute(sql`
    DELETE FROM public.nagpra_consultation_files
    WHERE organization_id = ${organizationId}::uuid
      AND consultation_id = ${consultationId}::uuid AND id = ${fileId}::uuid`);
  return deleted > 0;
}

/**
 * Logs a placing, an attach or a removal of a consultation's file, for the
 * purge (the database stamps the time; a removal keeps the copy's time).
 */
export async function insertNagpraConsultationFileEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  kind: "placing" | "attached" | "removed",
  file: Pick<NagpraConsultationFile, "id" | "consultationId" | "sha256" | "size">,
  actor: string,
  copyMtimeNs?: bigint,
  touchFailed = false,
): Promise<void> {
  org(organizationId);
  if (!["placing", "attached", "removed"].includes(kind)) throw new TypeError("Not an event kind.");
  if (!isActorId(actor)) throw new TypeError("Not an actor.");
  if (!isRecordId(file.id) || !isRecordId(file.consultationId) || !isSha256Hex(file.sha256)) {
    throw new TypeError("Not a file.");
  }
  if (copyMtimeNs !== undefined && (kind !== "removed" || copyMtimeNs < 0n)) {
    throw new TypeError("Only a removal keeps the copy's time.");
  }
  const mtime = copyMtimeNs === undefined ? null : copyMtimeNs.toString();
  await tx.execute(sql`
    INSERT INTO public.nagpra_consultation_file_events (organization_id, id, kind, file_id,
      consultation_id, sha256, byte_size, actor, copy_mtime_ns, touch_failed)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${kind}, ${file.id}::uuid,
      ${file.consultationId}::uuid, ${file.sha256}, ${file.size}::bigint, ${actor},
      ${mtime}::bigint, ${touchFailed}::boolean)`);
}
