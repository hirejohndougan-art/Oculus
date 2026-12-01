/**
 * Photos and files a donor sends with the online deed form (T-067c2c1,
 * D-158): the rows of `deed_form_files` and their log,
 * `deed_form_file_events` (0206). The bytes are the organization's
 * content-addressed copies, shared with every other kind of file (the same
 * file lock, quota, virus scan and purge, through the `stored_contents` and
 * `stored_content_events` views).
 *
 * A file is HELD for the opening of the form it was sent from (its
 * `formKey`, the SHA-256 of that page's seal) until the form is taken, when
 * it is joined to the signed form; held files whose form ran out unsent
 * are deleted. STAFF ONLY: nothing public reads these tables.
 */
import {
  isClaimedMediaType,
  isOrganizationId,
  isRecordId,
  isSha256Hex,
  type OrganizationId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { isActorId } from "./record-versions.js";
import { sql } from "./sql.js";

/** One file a donor sent. */
export interface DeedFormFile {
  readonly id: string;
  readonly siteId: string;
  readonly templateId: string;
  /** The file block it answers. */
  readonly blockId: string;
  readonly formKey: string;
  /** The signed form it was sent with; `null` while it is held. */
  readonly submissionId: string | null;
  readonly sha256: string;
  readonly size: number;
  /** Sniffed from the bytes (core `sniffMediaType`), one of `DEED_FORM_FILE_TYPES`. */
  readonly mediaType: string;
  readonly claimedType: string | null;
  /** The name it was sent with: metadata, shown as text only. */
  readonly name: string;
  readonly clientAddress: string | null;
  readonly createdAt: string;
}

export interface NewDeedFormFile {
  readonly organizationId: OrganizationId;
  readonly id: string;
  readonly siteId: string;
  readonly templateId: string;
  readonly blockId: string;
  readonly formKey: string;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly claimedType: string | null;
  readonly name: string;
  readonly clientAddress: string | null;
  /** Whole milliseconds. */
  readonly createdAt: Date;
}

/** What a donor may send (0206): photos, PDFs and plain text, by their sniffed type. */
export const DEED_FORM_FILE_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/avif",
  "image/tiff",
  "application/pdf",
  "text/plain",
]);

/** The most bytes one donor's file holds (0206): 25 MiB. */
export const DEED_FORM_FILE_MAX_BYTES = 25 * 1024 * 1024;

const BLOCK_ID = /^[a-z][a-z0-9-]{0,39}$/;
const FORM_KEY = /^[0-9a-f]{64}$/;

interface Row {
  id: string;
  site_id: string;
  template_id: string;
  block_id: string;
  form_key: string;
  submission_id: string | null;
  sha256: string;
  byte_size: number;
  media_type: string;
  claimed_type: string | null;
  original_name: string;
  client_address: string | null;
  created_at: string;
}

const COLUMNS = sql`
  d.id::text AS id, d.site_id::text AS site_id, d.template_id::text AS template_id, d.block_id,
  d.form_key, d.submission_id::text AS submission_id, d.sha256,
  d.byte_size::float8 AS byte_size, d.media_type, d.claimed_type, d.original_name,
  d.client_address,
  to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;

function fromRow(row: Row): DeedFormFile {
  if (!isSha256Hex(row.sha256)) throw new Error("A donor's file row doesn't read as one.");
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    templateId: row.template_id,
    blockId: row.block_id,
    formKey: row.form_key,
    submissionId: row.submission_id,
    sha256: row.sha256,
    size: row.byte_size,
    mediaType: row.media_type,
    claimedType: row.claimed_type,
    name: row.original_name,
    clientAddress: row.client_address,
    createdAt: row.created_at,
  });
}

function checkOrganization(organizationId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** Whether `text` is a form key (a seal's SHA-256, lowercase hex). */
export function isFormKey(text: unknown): text is string {
  return typeof text === "string" && FORM_KEY.test(text);
}

/** The files held for one opening of a form, oldest first. */
export async function listHeldDeedFormFiles(
  db: Queryable,
  organizationId: OrganizationId,
  formKey: string,
): Promise<readonly DeedFormFile[]> {
  checkOrganization(organizationId);
  if (!isFormKey(formKey)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.deed_form_files d
    WHERE d.organization_id = ${organizationId}::uuid AND d.form_key = ${formKey}
      AND d.submission_id IS NULL
    ORDER BY d.created_at, d.id`);
  return Object.freeze(rows.map(fromRow));
}

/** STAFF ONLY: the files sent with a signed form, oldest first. */
export async function listSubmissionFiles(
  db: Queryable,
  organizationId: OrganizationId,
  submissionId: string,
): Promise<readonly DeedFormFile[]> {
  checkOrganization(organizationId);
  if (!isRecordId(submissionId)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.deed_form_files d
    WHERE d.organization_id = ${organizationId}::uuid AND d.submission_id = ${submissionId}::uuid
    ORDER BY d.created_at, d.id`);
  return Object.freeze(rows.map(fromRow));
}

/** STAFF ONLY: one file of a signed form; `undefined` for any other (a held one too). */
export async function submissionFileById(
  db: Queryable,
  organizationId: OrganizationId,
  submissionId: string,
  fileId: string,
): Promise<DeedFormFile | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(submissionId) || !isRecordId(fileId)) return undefined;
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.deed_form_files d
    WHERE d.organization_id = ${organizationId}::uuid AND d.submission_id = ${submissionId}::uuid
      AND d.id = ${fileId}::uuid`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/**
 * Inserts one held file. The caller (the service) has checked the form, the
 * limits and the organization's total under `lockOrganizationFiles`; the
 * database checks one content has one size and the type and size (0206).
 */
export async function insertDeedFormFile(
  tx: Queryable,
  file: NewDeedFormFile,
): Promise<DeedFormFile> {
  checkOrganization(file.organizationId);
  if (!isRecordId(file.id) || !isRecordId(file.siteId) || !isRecordId(file.templateId)) {
    throw new TypeError("Not an ID.");
  }
  if (!BLOCK_ID.test(file.blockId) || !isFormKey(file.formKey)) throw new TypeError("Not a form.");
  if (!isSha256Hex(file.sha256)) throw new TypeError("Not a SHA-256.");
  if (!Number.isSafeInteger(file.size) || file.size < 1) throw new TypeError("Not a size.");
  if (!DEED_FORM_FILE_TYPES.has(file.mediaType)) throw new TypeError("Not a donor's file type.");
  if (file.claimedType !== null && !isClaimedMediaType(file.claimedType)) {
    throw new TypeError("Not a media type.");
  }
  const rows = await tx.rows<Row>(sql`
    INSERT INTO public.deed_form_files AS d (organization_id, id, site_id, template_id, block_id,
      form_key, sha256, byte_size, media_type, claimed_type, original_name, client_address,
      created_at)
    VALUES (${file.organizationId}::uuid, ${file.id}::uuid, ${file.siteId}::uuid,
      ${file.templateId}::uuid, ${file.blockId}, ${file.formKey}, ${file.sha256},
      ${file.size}::bigint, ${file.mediaType}, ${file.claimedType}, ${file.name},
      ${file.clientAddress}, ${file.createdAt}::timestamptz)
    RETURNING ${COLUMNS}`);
  const row = rows[0];
  if (row === undefined) throw new Error("The donor's file wasn't inserted.");
  return fromRow(row);
}

/** Deletes one held file of a form: the file if it was there. Joined files stay (0206). */
export async function deleteHeldDeedFormFile(
  tx: Queryable,
  organizationId: OrganizationId,
  formKey: string,
  fileId: string,
): Promise<DeedFormFile | undefined> {
  checkOrganization(organizationId);
  if (!isFormKey(formKey) || !isRecordId(fileId)) return undefined;
  const rows = await tx.rows<Row>(sql`
    DELETE FROM public.deed_form_files AS d
    WHERE d.organization_id = ${organizationId}::uuid AND d.form_key = ${formKey}
      AND d.id = ${fileId}::uuid AND d.submission_id IS NULL
    RETURNING ${COLUMNS}`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/**
 * Joins a form's held files to the signed form it was sent as. Only the
 * given files, held for that form, site and template, are joined; the
 * count joined comes back so the caller can refuse a mismatch.
 */
export async function joinDeedFormFiles(
  tx: Queryable,
  organizationId: OrganizationId,
  join: {
    readonly formKey: string;
    readonly siteId: string;
    readonly templateId: string;
    readonly submissionId: string;
    readonly fileIds: readonly string[];
  },
): Promise<number> {
  checkOrganization(organizationId);
  if (!isFormKey(join.formKey) || !isRecordId(join.submissionId)) return 0;
  if (!join.fileIds.every((id) => isRecordId(id)) || join.fileIds.length === 0) return 0;
  return tx.execute(sql`
    UPDATE public.deed_form_files
    SET submission_id = ${join.submissionId}::uuid
    WHERE organization_id = ${organizationId}::uuid AND form_key = ${join.formKey}
      AND site_id = ${join.siteId}::uuid AND template_id = ${join.templateId}::uuid
      AND submission_id IS NULL AND id = ANY(${[...join.fileIds]}::uuid[])`);
}

/**
 * Held files that arrived before `before` (their form has run out), at most
 * `limit`, for the expiry to delete, across organizations.
 */
export async function listExpiredDeedFormFiles(
  db: Queryable,
  before: Date,
  limit: number,
): Promise<readonly (DeedFormFile & { readonly organizationId: OrganizationId })[]> {
  const rows = await db.rows<Row & { organization_id: OrganizationId }>(sql`
    SELECT d.organization_id::text AS organization_id, ${COLUMNS}
    FROM public.deed_form_files d
    WHERE d.submission_id IS NULL AND d.created_at < ${before}::timestamptz
    ORDER BY d.created_at, d.id
    LIMIT ${limit}::integer`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ ...fromRow(r), organizationId: r.organization_id })),
  );
}

/**
 * Logs a placing, an attach or a removal of a donor's file, as
 * `insertSiteLogoEvent` does for a logo (the database stamps the time; a
 * removal keeps the copy's time for the purge, S-052).
 */
export async function insertDeedFormFileEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  kind: "placing" | "attached" | "removed",
  file: Pick<DeedFormFile, "id" | "sha256" | "size">,
  actor: string,
  copyMtimeNs?: bigint,
  touchFailed = false,
): Promise<void> {
  checkOrganization(organizationId);
  if (!["placing", "attached", "removed"].includes(kind)) throw new TypeError("Not an event kind.");
  if (!isActorId(actor)) throw new TypeError("Not an actor.");
  if (!isRecordId(file.id) || !isSha256Hex(file.sha256)) throw new TypeError("Not a file.");
  if (copyMtimeNs !== undefined && (kind !== "removed" || copyMtimeNs < 0n)) {
    throw new TypeError("Only a removal keeps the copy's time.");
  }
  const mtime = copyMtimeNs === undefined ? null : copyMtimeNs.toString();
  await tx.execute(sql`
    INSERT INTO public.deed_form_file_events (organization_id, id, kind, file_id, sha256,
      byte_size, actor, copy_mtime_ns, touch_failed)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${kind}, ${file.id}::uuid, ${file.sha256},
      ${file.size}::bigint, ${actor}, ${mtime}::bigint, ${touchFailed}::boolean)`);
}
