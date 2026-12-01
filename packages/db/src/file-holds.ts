/**
 * Held changes of a published asset's files while the approval step is on
 * (S-082, D-181, migration 0144). STAFF ONLY. The database writes an
 * `attach` hold itself with the file's row (0144's trigger); the service
 * asks for a `remove` hold, and decides who may see, approve, reject or
 * withdraw one. This module only stores and reads.
 */
import { isOrganizationId, isRecordId, type OrganizationId, type RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { isActorId } from "./record-versions.js";
import { sql } from "./sql.js";

/** The writer's privileges (roles.ts): asked for, then decided once; never deleted. */
export const FILE_HOLD_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    stored_file_holds: Object.freeze(["INSERT", "UPDATE"]),
  });

export type FileHoldChange = "attach" | "remove";
/**
 * `closed`: ended by the database, not by a person (0251, S-112): its asset
 * was deleted (`decisionReason` says so).
 */
export type FileHoldState = "pending" | "approved" | "rejected" | "withdrawn" | "closed";

/** One held change of a file. */
export interface FileHold {
  readonly id: string;
  readonly recordId: string;
  readonly fileId: string;
  /** `attach`: the file isn't public until approved; `remove`: it stays until approved. */
  readonly change: FileHoldChange;
  /** An actor (`user:<id>`), as a stored file's `createdBy`. */
  readonly proposedBy: string;
  readonly proposedAt: string;
  readonly state: FileHoldState;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  /** Why a `closed` hold closed (`record_deleted`); null for every other state. */
  readonly decisionReason: string | null;
}

/** A waiting hold with what the review queue shows of its file and its asset. */
export interface WaitingFileHold extends FileHold {
  readonly file: {
    readonly name: string;
    readonly size: number;
    readonly mediaType: string;
  };
  /** The asset's title and home site, as the proposals list gives a record's. */
  readonly recordTitle: string;
  readonly siteId: string | null;
}

interface Row {
  id: string;
  record_id: string;
  file_id: string;
  change: FileHoldChange;
  proposed_by: string;
  proposed_at: string;
  state: FileHoldState;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string | null;
}

const COLUMNS = sql`
  h.id::text AS id, h.record_id::text AS record_id, h.file_id::text AS file_id, h.change,
  h.proposed_by,
  to_char(h.proposed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS proposed_at,
  h.state, h.decided_by,
  to_char(h.decided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS decided_at,
  h.decision_reason`;

function fromRow(row: Row): FileHold {
  return Object.freeze({
    id: row.id,
    recordId: row.record_id,
    fileId: row.file_id,
    change: row.change,
    proposedBy: row.proposed_by,
    proposedAt: row.proposed_at,
    state: row.state,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    decisionReason: row.decision_reason,
  });
}

function checkOrganization(organizationId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/**
 * Asks for a file to be taken off its asset, waiting. `undefined` when a
 * change of the file is already waiting (0144's one-waiting index).
 */
export async function insertFileRemovalHold(
  tx: Queryable,
  hold: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly recordId: RecordId;
    readonly fileId: string;
    readonly proposedBy: string;
  },
): Promise<FileHold | undefined> {
  checkOrganization(hold.organizationId);
  if (!isRecordId(hold.id) || !isRecordId(hold.recordId) || !isRecordId(hold.fileId)) {
    throw new TypeError("Not an ID.");
  }
  if (!isActorId(hold.proposedBy)) throw new TypeError("Not an actor.");
  const rows = await tx.rows<Row>(sql`
    INSERT INTO public.stored_file_holds AS h (organization_id, id, record_id, file_id, change,
      proposed_by)
    VALUES (${hold.organizationId}::uuid, ${hold.id}::uuid, ${hold.recordId}::uuid,
      ${hold.fileId}::uuid, 'remove', ${hold.proposedBy})
    ON CONFLICT (organization_id, file_id) WHERE state = 'pending' DO NOTHING
    RETURNING ${COLUMNS}`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/** One hold by its ID (locked `FOR UPDATE` with `lock`); `undefined` for any other. */
export async function readFileHold(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<FileHold | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(id)) return undefined;
  const query = sql`SELECT ${COLUMNS} FROM public.stored_file_holds h
    WHERE h.organization_id = ${organizationId}::uuid AND h.id = ${id}::uuid`;
  const rows = await db.rows<Row>(options.lock === true ? sql`${query} FOR UPDATE` : query);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/** The waiting change of one file, if it has one (locked `FOR UPDATE` with `lock`). */
export async function waitingFileHold(
  db: Queryable,
  organizationId: OrganizationId,
  fileId: string,
  options: { readonly lock?: boolean } = {},
): Promise<FileHold | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(fileId)) return undefined;
  const query = sql`SELECT ${COLUMNS} FROM public.stored_file_holds h
    WHERE h.organization_id = ${organizationId}::uuid AND h.file_id = ${fileId}::uuid
      AND h.state = 'pending'`;
  const rows = await db.rows<Row>(options.lock === true ? sql`${query} FOR UPDATE` : query);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/** The waiting changes of one asset's files, oldest first. */
export async function waitingFileHoldsOf(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly FileHold[]> {
  checkOrganization(organizationId);
  if (!isRecordId(recordId)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.stored_file_holds h
    WHERE h.organization_id = ${organizationId}::uuid AND h.record_id = ${recordId}::uuid
      AND h.state = 'pending'
    ORDER BY h.proposed_at, h.id`);
  return Object.freeze(rows.map(fromRow));
}

/** The most holds one list reads. */
export const MAX_FILE_HOLD_LIST = 200;

/**
 * The organization's waiting file changes whose file is still on its asset,
 * oldest first, a batch at a time (S-112, as `listPendingChanges` since
 * S-086 item 2): a hold whose file or record is gone waits for nothing and
 * isn't listed. Nothing is locked. `after` is a hold's ID: only the holds
 * after it (by when asked, then ID), whatever its state now (holds are never
 * deleted, so a page goes on after one decided meanwhile); a cursor that
 * isn't one of the organization's holds gives none.
 */
export async function listWaitingFileHolds(
  db: Queryable,
  organizationId: OrganizationId,
  options: {
    readonly after?: string;
    /** At most this many (at most `MAX_FILE_HOLD_LIST`, which is the default). */
    readonly limit?: number;
  } = {},
): Promise<readonly WaitingFileHold[]> {
  checkOrganization(organizationId);
  if (options.after !== undefined && !isRecordId(options.after)) return [];
  const limit = Math.max(
    1,
    Math.min(MAX_FILE_HOLD_LIST, Math.trunc(options.limit ?? MAX_FILE_HOLD_LIST)),
  );
  const after = options.after ?? null;
  const rows = await db.rows<
    Row & {
      name: string;
      size: number;
      media_type: string;
      record_title: string;
      site_id: string | null;
    }
  >(sql`
    SELECT ${COLUMNS}, f.original_name AS name, f.byte_size::float8 AS size, f.media_type,
      r.title AS record_title, r.site_id::text AS site_id
    FROM public.stored_file_holds h
    JOIN public.stored_files f ON f.organization_id = h.organization_id AND f.id = h.file_id
      AND f.record_id = h.record_id
    JOIN public.records r ON r.organization_id = h.organization_id AND r.id = h.record_id
    WHERE h.organization_id = ${organizationId}::uuid AND h.state = 'pending'
      AND (${after}::uuid IS NULL OR (h.proposed_at, h.id) > (
        SELECT c.proposed_at, c.id FROM public.stored_file_holds c
        WHERE c.organization_id = ${organizationId}::uuid AND c.id = ${after}::uuid))
    ORDER BY h.proposed_at, h.id
    LIMIT ${limit}::integer`);
  return Object.freeze(
    rows.map((row) =>
      Object.freeze({
        ...fromRow(row),
        file: Object.freeze({ name: row.name, size: row.size, mediaType: row.media_type }),
        recordTitle: row.record_title,
        siteId: row.site_id,
      }),
    ),
  );
}

/** Decides a waiting hold (the database stamps when); `false` if it wasn't waiting. */
export async function decideFileHold(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
  decision: {
    readonly state: "approved" | "rejected" | "withdrawn";
    readonly decidedBy: string;
  },
): Promise<boolean> {
  checkOrganization(organizationId);
  if (!isRecordId(id) || !isActorId(decision.decidedBy)) return false;
  const changed = await tx.execute(sql`
    UPDATE public.stored_file_holds
    SET state = ${decision.state}, decided_by = ${decision.decidedBy}
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid AND state = 'pending'`);
  return changed === 1;
}
