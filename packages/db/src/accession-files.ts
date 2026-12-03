/**
 * Scanned deeds of gift kept with their accession (T-066a, D-130): the rows
 * of `accession_files` and their log, `accession_file_events` (0133). The
 * bytes are the organization's content-addressed copies, shared with
 * digital assets' files (stored-files.ts): the same file lock, the same
 * quota (each content once), the same virus scan and purge, which read both
 * kinds of file through the `stored_contents` and `stored_content_events`
 * views.
 *
 * STAFF ONLY, and donor-only: nothing public reads these tables (the public
 * reader has no privilege on them), and the service shows them only to
 * people who may see donors (D-036).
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

/** One file attached to an accession (a deed scan, an extra page, a letter). */
export interface AccessionFile {
  readonly id: string;
  readonly accessionId: string;
  readonly sha256: string;
  /** Bytes. */
  readonly size: number;
  /** Sniffed from the bytes (core `sniffMediaType`). */
  readonly mediaType: string;
  /** What the client said it was, a hint only. */
  readonly claimedType: string | null;
  /** The name it was uploaded with: metadata, shown as text only. */
  readonly name: string;
  readonly createdBy: string;
  readonly createdAt: string;
}

export interface NewAccessionFile {
  readonly organizationId: OrganizationId;
  readonly id: string;
  readonly accessionId: string;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly claimedType: string | null;
  readonly name: string;
  readonly createdBy: string;
  /** Whole milliseconds. */
  readonly createdAt: Date;
}

interface Row {
  id: string;
  accession_id: string;
  sha256: string;
  byte_size: number;
  media_type: string;
  claimed_type: string | null;
  original_name: string;
  created_by: string;
  created_at: string;
}

const COLUMNS = sql`
  a.id::text AS id, a.accession_id::text AS accession_id, a.sha256,
  a.byte_size::float8 AS byte_size, a.media_type, a.claimed_type, a.original_name, a.created_by,
  to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;

function fromRow(row: Row): AccessionFile {
  if (!isRecordId(row.accession_id) || !isSha256Hex(row.sha256)) {
    throw new Error("An accession file row doesn't read as one.");
  }
  return Object.freeze({
    id: row.id,
    accessionId: row.accession_id,
    sha256: row.sha256,
    size: row.byte_size,
    mediaType: row.media_type,
    claimedType: row.claimed_type,
    name: row.original_name,
    createdBy: row.created_by,
    createdAt: row.created_at,
  });
}

function checkOrganization(organizationId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** The writer's privileges (roles.ts): files attached and removed; the log only added to. */
export const ACCESSION_FILE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    accession_files: Object.freeze(["INSERT", "DELETE"]),
    accession_file_events: Object.freeze(["INSERT"]),
  });

/** The most files one accession lists. */
export const MAX_ACCESSION_FILES = 200;

/** The accession's file with this content, if it has one. */
export async function findAccessionFile(
  db: Queryable,
  organizationId: OrganizationId,
  accessionId: string,
  sha256: string,
): Promise<AccessionFile | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(accessionId) || !isSha256Hex(sha256)) return undefined;
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.accession_files a
    WHERE a.organization_id = ${organizationId}::uuid AND a.accession_id = ${accessionId}::uuid
      AND a.sha256 = ${sha256}`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/** STAFF ONLY: one file of the accession by its ID; `undefined` for any other (a malformed ID too). */
export async function accessionFileById(
  db: Queryable,
  organizationId: OrganizationId,
  accessionId: string,
  fileId: string,
): Promise<AccessionFile | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(accessionId) || !isRecordId(fileId)) return undefined;
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.accession_files a
    WHERE a.organization_id = ${organizationId}::uuid AND a.accession_id = ${accessionId}::uuid
      AND a.id = ${fileId}::uuid`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/** STAFF ONLY: the accession's files, oldest first (at most `MAX_ACCESSION_FILES`). */
export async function listAccessionFiles(
  db: Queryable,
  organizationId: OrganizationId,
  accessionId: string,
): Promise<readonly AccessionFile[]> {
  checkOrganization(organizationId);
  if (!isRecordId(accessionId)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.accession_files a
    WHERE a.organization_id = ${organizationId}::uuid AND a.accession_id = ${accessionId}::uuid
    ORDER BY a.created_at, a.id
    LIMIT ${MAX_ACCESSION_FILES}::integer`);
  return Object.freeze(rows.map(fromRow));
}

/** How many files the accession has (to refuse one past `MAX_ACCESSION_FILES`). */
export async function countAccessionFiles(
  db: Queryable,
  organizationId: OrganizationId,
  accessionId: string,
): Promise<number> {
  checkOrganization(organizationId);
  if (!isRecordId(accessionId)) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.accession_files
    WHERE organization_id = ${organizationId}::uuid AND accession_id = ${accessionId}::uuid`);
  return row?.n ?? 0;
}

/**
 * Inserts one row. The caller (the service) has checked the person, the
 * accession and the organization's total under `lockOrganizationFiles`;
 * the database checks one content has one size (0133).
 */
export async function insertAccessionFile(
  tx: Queryable,
  file: NewAccessionFile,
): Promise<AccessionFile> {
  checkOrganization(file.organizationId);
  if (!isRecordId(file.accessionId) || !isRecordId(file.id)) throw new TypeError("Not an ID.");
  if (!isSha256Hex(file.sha256)) throw new TypeError("Not a SHA-256.");
  if (!Number.isSafeInteger(file.size) || file.size < 1) throw new TypeError("Not a size.");
  if (!isClaimedMediaType(file.mediaType)) throw new TypeError("Not a media type.");
  if (file.claimedType !== null && !isClaimedMediaType(file.claimedType)) {
    throw new TypeError("Not a media type.");
  }
  if (!isActorId(file.createdBy)) throw new TypeError("Not an actor.");
  const rows = await tx.rows<Row>(sql`
    INSERT INTO public.accession_files AS a (organization_id, id, accession_id, sha256,
      byte_size, media_type, claimed_type, original_name, created_by, created_at)
    VALUES (${file.organizationId}::uuid, ${file.id}::uuid, ${file.accessionId}::uuid,
      ${file.sha256}, ${file.size}::bigint, ${file.mediaType}, ${file.claimedType}, ${file.name},
      ${file.createdBy}, ${file.createdAt}::timestamptz)
    RETURNING ${COLUMNS}`);
  const row = rows[0];
  if (row === undefined) throw new Error("The accession file wasn't inserted.");
  return fromRow(row);
}

/** Removes one file from its accession: `true` if it was there. The copy on disk stays. */
export async function deleteAccessionFile(
  tx: Queryable,
  organizationId: OrganizationId,
  accessionId: string,
  fileId: string,
): Promise<boolean> {
  checkOrganization(organizationId);
  if (!isRecordId(accessionId) || !isRecordId(fileId)) return false;
  const deleted = await tx.execute(sql`
    DELETE FROM public.accession_files
    WHERE organization_id = ${organizationId}::uuid AND accession_id = ${accessionId}::uuid
      AND id = ${fileId}::uuid`);
  return deleted > 0;
}

/**
 * Logs a placing, an attach or a removal of an accession's file, as
 * `insertStoredFileEvent` does for an asset's (the database stamps the
 * time; a removal keeps the copy's time for the purge, S-052).
 */
export async function insertAccessionFileEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  kind: "placing" | "attached" | "removed",
  file: Pick<AccessionFile, "id" | "accessionId" | "sha256" | "size">,
  actor: string,
  copyMtimeNs?: bigint,
  touchFailed = false,
): Promise<void> {
  checkOrganization(organizationId);
  if (!["placing", "attached", "removed"].includes(kind)) throw new TypeError("Not an event kind.");
  if (!isActorId(actor)) throw new TypeError("Not an actor.");
  if (!isRecordId(file.id) || !isRecordId(file.accessionId) || !isSha256Hex(file.sha256)) {
    throw new TypeError("Not a file.");
  }
  if (copyMtimeNs !== undefined && (kind !== "removed" || copyMtimeNs < 0n)) {
    throw new TypeError("Only a removal keeps the copy's time.");
  }
  const mtime = copyMtimeNs === undefined ? null : copyMtimeNs.toString();
  await tx.execute(sql`
    INSERT INTO public.accession_file_events (organization_id, id, kind, file_id, accession_id,
      sha256, byte_size, actor, copy_mtime_ns, touch_failed)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${kind}, ${file.id}::uuid,
      ${file.accessionId}::uuid, ${file.sha256}, ${file.size}::bigint, ${actor},
      ${mtime}::bigint, ${touchFailed}::boolean)`);
}

/**
 * STAFF ONLY: the accession that produced this record (its `accession_records`
 * row, T-018c), with its deed status, for the item's "Deed of gift" panel.
 * `undefined` when no accession of the organization produced it.
 */
export async function accessionProducing(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<{ readonly accessionId: string; readonly deedStatus: string | null } | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(recordId)) return undefined;
  const rows = await db.rows<{ id: string; deed_status: string | null }>(sql`
    SELECT a.id::text AS id, a.deed_status
    FROM public.accession_records r
    JOIN public.accessions a ON a.organization_id = r.organization_id AND a.id = r.accession_id
    WHERE r.organization_id = ${organizationId}::uuid AND r.record_id = ${recordId}::uuid
    ORDER BY a.created_at, a.id
    LIMIT 1`);
  const row = rows[0];
  return row === undefined ? undefined : { accessionId: row.id, deedStatus: row.deed_status };
}

/** One change of a deed's status or signing date (0146, T-066c). */
export interface DeedEvent {
  readonly accessionVersion: number;
  readonly fromStatus: string | null;
  readonly toStatus: string;
  /** The signing day the accession gave then, `YYYY-MM-DD`, if any. */
  readonly signedOn: string | null;
  /** The person who saved that version (the service's signed-in person). */
  readonly recordedBy: string;
  /** Their name, for a system manager or a present member of the organization; else null. */
  readonly recordedByName: string | null;
  readonly recordedAt: string;
}

/** STAFF ONLY: the accession's deed changes, oldest first (the newest 200 at most). */
export async function readDeedEvents(
  db: Queryable,
  organizationId: OrganizationId,
  accessionId: string,
): Promise<readonly DeedEvent[]> {
  checkOrganization(organizationId);
  if (!isRecordId(accessionId)) return [];
  const rows = await db.rows<{
    accession_version: number;
    from_status: string | null;
    to_status: string;
    signed_on: string | null;
    recorded_by: string;
    recorded_by_name: string | null;
    recorded_at: string;
  }>(sql`
    SELECT e.accession_version, e.from_status, e.to_status,
      to_char(e.signed_on, 'YYYY-MM-DD') AS signed_on, e.recorded_by::text AS recorded_by,
      u.display_name AS recorded_by_name,
      to_char(e.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at
    FROM public.accession_deed_events e
    -- Named as the audit trail names people (people.ts): system managers and
    -- the organization's present members; anyone else by ID only.
    LEFT JOIN public.users u ON u.id = e.recorded_by
      AND (u.system_admin
           OR EXISTS (SELECT 1 FROM public.organization_members m
                      WHERE m.organization_id = e.organization_id AND m.user_id = u.id))
    WHERE e.organization_id = ${organizationId}::uuid AND e.accession_id = ${accessionId}::uuid
    -- By version: it only goes up, whatever the clock did between saves.
    ORDER BY e.accession_version DESC
    LIMIT 200`);
  // The newest 200 (Stage 2 review: the oldest 200 left the deed panel
  // showing a stale signing), handed back oldest first.
  return Object.freeze(
    rows.reverse().map((r) =>
      Object.freeze({
        accessionVersion: r.accession_version,
        fromStatus: r.from_status,
        toStatus: r.to_status,
        signedOn: r.signed_on,
        recordedBy: r.recorded_by,
        recordedByName: r.recorded_by_name,
        recordedAt: r.recorded_at,
      }),
    ),
  );
}

/** Who marked an accession's deed signed, and when (T-066c; R1 review). */
export interface DeedSigning {
  /** The signing day the newest change gives, `YYYY-MM-DD`, if any. */
  readonly signedOn: string | null;
  readonly recordedBy: string;
  /** As `DeedEvent.recordedByName`. */
  readonly recordedByName: string | null;
  readonly recordedAt: string;
}

/**
 * STAFF ONLY: the change that made the deed signed (the newest change to
 * `signed` from anything else), with the signing day the newest change gives;
 * undefined when the log's newest change isn't to `signed`. Read straight from
 * the log, not from `readDeedEvents`' newest 200, so any number of later
 * day-only corrections can't push it out (R1's review of T-066c).
 */
export async function readDeedSigning(
  db: Queryable,
  organizationId: OrganizationId,
  accessionId: string,
): Promise<DeedSigning | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(accessionId)) return undefined;
  const rows = await db.rows<{
    signed_on: string | null;
    recorded_by: string;
    recorded_by_name: string | null;
    recorded_at: string;
  }>(sql`
    WITH latest AS (
      SELECT e.to_status, e.signed_on FROM public.accession_deed_events e
      WHERE e.organization_id = ${organizationId}::uuid AND e.accession_id = ${accessionId}::uuid
      ORDER BY e.accession_version DESC LIMIT 1
    ), marked AS (
      SELECT e.organization_id, e.recorded_by, e.recorded_at FROM public.accession_deed_events e
      WHERE e.organization_id = ${organizationId}::uuid AND e.accession_id = ${accessionId}::uuid
        AND e.to_status = 'signed' AND e.from_status IS DISTINCT FROM 'signed'
      ORDER BY e.accession_version DESC LIMIT 1
    )
    SELECT to_char(l.signed_on, 'YYYY-MM-DD') AS signed_on, m.recorded_by::text AS recorded_by,
      u.display_name AS recorded_by_name,
      to_char(m.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at
    FROM latest l CROSS JOIN marked m
    -- Named as readDeedEvents names people.
    LEFT JOIN public.users u ON u.id = m.recorded_by
      AND (u.system_admin
           OR EXISTS (SELECT 1 FROM public.organization_members om
                      WHERE om.organization_id = m.organization_id AND om.user_id = u.id))
    WHERE l.to_status = 'signed'`);
  const row = rows[0];
  if (row === undefined) return undefined;
  return Object.freeze({
    signedOn: row.signed_on,
    recordedBy: row.recorded_by,
    recordedByName: row.recorded_by_name,
    recordedAt: row.recorded_at,
  });
}
