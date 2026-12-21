/**
 * A photo or document sent with a message from the public, in storage
 * (T-196c2, D-610; migration 0593): at most one per message, staff only,
 * the organization's content-addressed copy like any other file, and the
 * log of its copy for the purge. Nothing here decides who may do what: the
 * service does. Loaded with `@oculus/db/on-demand`, never at start-up.
 */
import { isOrganizationId, isRecordId, isSha256Hex, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { isActorId } from "./record-versions.js";
import { sql } from "./sql.js";

/** The largest file a visitor may send with a message (0593's check). */
export const ITEM_MESSAGE_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** What a visitor may send, by its bytes (0593's check). */
export const ITEM_MESSAGE_FILE_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
]);

/** A file kept with a message. */
export interface ItemMessageFile {
  readonly messageId: string;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly originalName: string;
  readonly createdAt: string;
}

const US = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
/** A control character (C0, DEL, C1) or a path separator: 0593's check refuses these. */
function unsafeIn(name: string): boolean {
  for (const ch of name) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || ch === "/" || ch === "\\") return true;
  }
  return false;
}

function codePoints(name: string): number {
  return Array.from(name).length;
}

/** True when `name` fits 0593's check on a file's name. */
export function isItemMessageFileName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length >= 1 &&
    name.length <= 1020 &&
    codePoints(name) <= 255 &&
    !unsafeIn(name)
  );
}

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an organization");
}

interface Row {
  message_id: string;
  sha256: string;
  byte_size: string | number;
  media_type: string;
  original_name: string;
  created_at: string;
}

function fileOf(row: Row): ItemMessageFile {
  return Object.freeze({
    messageId: row.message_id,
    sha256: row.sha256,
    size: Number(row.byte_size),
    mediaType: row.media_type,
    originalName: row.original_name,
    createdAt: row.created_at,
  });
}

/** Keeps a file with a message (in the message's transaction). */
export async function insertItemMessageFile(
  tx: Queryable,
  organizationId: OrganizationId,
  file: Omit<ItemMessageFile, "createdAt">,
): Promise<ItemMessageFile> {
  org(organizationId);
  if (!isRecordId(file.messageId) || !isSha256Hex(file.sha256)) throw new TypeError("not a file");
  if (
    !Number.isSafeInteger(file.size) ||
    file.size < 1 ||
    file.size > ITEM_MESSAGE_FILE_MAX_BYTES
  ) {
    throw new TypeError("not a file size");
  }
  if (!ITEM_MESSAGE_FILE_TYPES.has(file.mediaType)) throw new TypeError("not a file type");
  if (!isItemMessageFileName(file.originalName)) throw new TypeError("not a file name");
  const [row] = await tx.rows<Row>(sql`
    INSERT INTO public.item_message_files (organization_id, message_id, sha256, byte_size,
      media_type, original_name)
    VALUES (${organizationId}::uuid, ${file.messageId}::uuid, ${file.sha256},
      ${file.size}::bigint, ${file.mediaType}, ${file.originalName})
    RETURNING message_id::text AS message_id, sha256, byte_size, media_type, original_name,
      to_char(created_at AT TIME ZONE 'UTC', ${US}) AS created_at`);
  if (row === undefined) throw new Error("The file was not kept.");
  return fileOf(row);
}

/** The files kept with these messages, by message. */
export async function readItemMessageFiles(
  db: Queryable,
  organizationId: OrganizationId,
  messageIds: readonly string[],
): Promise<ReadonlyMap<string, ItemMessageFile>> {
  org(organizationId);
  const ids = messageIds.filter((id) => isRecordId(id));
  if (ids.length === 0) return new Map();
  // No row lock: the writer may not UPDATE these rows, and the service
  // holds the organization's file lock around every change to them.
  const rows = await db.rows<Row>(sql`
    SELECT message_id::text AS message_id, sha256, byte_size, media_type, original_name,
      to_char(created_at AT TIME ZONE 'UTC', ${US}) AS created_at
    FROM public.item_message_files
    WHERE organization_id = ${organizationId}::uuid AND message_id = ANY(${ids}::uuid[])`);
  return new Map(rows.map((r) => [r.message_id, fileOf(r)]));
}

/**
 * The files kept with a record's messages (S-485): deleting the record
 * takes its messages and their files with it (ON DELETE CASCADE), so the
 * service logs each one's removal first, for the purge.
 */
export async function readItemMessageFilesOfRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<readonly ItemMessageFile[]> {
  org(organizationId);
  if (!isRecordId(recordId)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT f.message_id::text AS message_id, f.sha256, f.byte_size, f.media_type,
      f.original_name, to_char(f.created_at AT TIME ZONE 'UTC', ${US}) AS created_at
    FROM public.item_message_files f
    JOIN public.item_messages m ON m.organization_id = f.organization_id AND m.id = f.message_id
    WHERE f.organization_id = ${organizationId}::uuid AND m.record_id = ${recordId}::uuid
    ORDER BY f.message_id`);
  return rows.map(fileOf);
}

/** Logs what happened to a file's copy, for the purge (0593's log). */
export async function insertItemMessageFileEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  kind: "placing" | "attached" | "removed",
  file: { readonly messageId: string; readonly sha256: string; readonly size: number },
  actor: string,
  copyMtimeNs?: bigint,
  touchFailed = false,
): Promise<void> {
  org(organizationId);
  if (!["placing", "attached", "removed"].includes(kind)) throw new TypeError("Not an event kind.");
  if (!isActorId(actor)) throw new TypeError("Not an actor.");
  if (!isRecordId(file.messageId) || !isSha256Hex(file.sha256)) throw new TypeError("Not a file.");
  if (copyMtimeNs !== undefined && (kind !== "removed" || copyMtimeNs < 0n)) {
    throw new TypeError("Only a removal keeps the copy's time.");
  }
  const mtime = copyMtimeNs === undefined ? null : copyMtimeNs.toString();
  await tx.execute(sql`
    INSERT INTO public.item_message_file_events (organization_id, id, kind, message_id, sha256,
      byte_size, actor, copy_mtime_ns, touch_failed)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${kind}, ${file.messageId}::uuid,
      ${file.sha256}, ${file.size}::bigint, ${actor}, ${mtime}::bigint, ${touchFailed}::boolean)`);
}
