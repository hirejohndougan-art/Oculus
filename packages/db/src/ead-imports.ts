/**
 * EAD imports (T-059c2, D-107, D-142; migration 0127): the record of each
 * confirmed import, with the original file's bytes, so the same file is
 * refused the next time unless imported as a new copy. Rows are only ever
 * added (the writer has INSERT only); the service writes one in the same
 * transaction as the units it made.
 */
import { randomUUID } from "node:crypto";
import { isOrganizationId, type OrganizationId, type RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/**
 * Exactly what the writer may do (roles.ts): add rows, and remove an
 * original (S-097c, migration 0149; the trigger lets no other change through).
 */
export const EAD_IMPORT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    ead_imports: Object.freeze(["INSERT", "UPDATE"]),
  });

/** The biggest EAD file kept (the table's check; core's XML cap is the same 50 MiB). */
export const MAX_EAD_IMPORT_BYTES = 50 * 2 ** 20;

/** An import as recorded, without its bytes. */
export interface EadImportEntry {
  readonly id: string;
  readonly fileId: string | null;
  readonly sha256: string;
  readonly unitCount: number;
  /** How many of its units EAD marked staff-only (or put under one). */
  readonly staffOnlyUnits: number;
  /** Null once the top unit was deleted. */
  readonly topRecordId: RecordId | null;
  readonly asCopy: boolean;
  readonly createdBy: string;
  readonly createdAt: string;
  /** Whether a system manager removed the original file (S-097c). */
  readonly originalRemoved: boolean;
}

interface Row {
  id: string;
  file_id: string | null;
  sha256: string;
  unit_count: number;
  staff_only_units: number;
  top_record_id: string | null;
  as_copy: boolean;
  created_by: string;
  created_at: string;
  original_removed: boolean;
}

const ENTRY_COLUMNS = sql`id::text AS id, file_id, sha256, unit_count,
  cardinality(staff_only_record_ids) AS staff_only_units,
  top_record_id::text AS top_record_id,
  as_copy, created_by,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
  content IS NULL AS original_removed`;

function entryOf(r: Row): EadImportEntry {
  return Object.freeze({
    id: r.id,
    fileId: r.file_id,
    sha256: r.sha256,
    unitCount: r.unit_count,
    staffOnlyUnits: r.staff_only_units,
    topRecordId: r.top_record_id as RecordId | null,
    asCopy: r.as_copy,
    createdBy: r.created_by,
    createdAt: r.created_at,
    originalRemoved: r.original_removed,
  });
}

/** The organization's earlier imports of this content, oldest first. */
export async function findEadImports(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<readonly EadImportEntry[]> {
  if (!isOrganizationId(organizationId) || !/^[0-9a-f]{64}$/.test(sha256)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT ${ENTRY_COLUMNS}
    FROM public.ead_imports
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
    ORDER BY created_at, id`);
  return Object.freeze(rows.map(entryOf));
}

export interface NewEadImport {
  readonly organizationId: OrganizationId;
  readonly fileId: string | undefined;
  readonly sha256: string;
  readonly content: Uint8Array;
  readonly originalName: string;
  readonly unitCount: number;
  readonly topRecordId: RecordId;
  /** The units made from staff-only units of the file. */
  readonly staffOnlyRecordIds: readonly RecordId[];
  readonly asCopy: boolean;
  readonly createdBy: string;
}

/** Records one import, stamped now by the database; returns its ID. */
export async function insertEadImport(tx: Queryable, entry: NewEadImport): Promise<string> {
  const id = randomUUID();
  await tx.execute(sql`
    INSERT INTO public.ead_imports
      (organization_id, id, file_id, sha256, byte_size, content, original_name, unit_count,
       top_record_id, staff_only_record_ids, as_copy, created_by)
    VALUES (${entry.organizationId}::uuid, ${id}::uuid, ${entry.fileId ?? null}::text,
            ${entry.sha256}, ${entry.content.byteLength}::integer, ${Buffer.from(entry.content)},
            ${entry.originalName}, ${entry.unitCount}::integer, ${entry.topRecordId}::uuid,
            ${[...entry.staffOnlyRecordIds]}::uuid[],
            ${entry.asCopy}, ${entry.createdBy})`);
  return id;
}

const IMPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Where one import's units begin and what its file was called, without its
 * bytes (T-059c3): read first, so the right to have the file is checked
 * before up to 50 MiB are read. Undefined when there is no such import.
 */
export async function readEadImportTop(
  db: Queryable,
  organizationId: OrganizationId,
  importId: string,
): Promise<
  | {
      readonly topRecordId: RecordId | null;
      readonly name: string;
      /** Whether the original was removed (S-097c): then there are no bytes to read. */
      readonly originalRemoved: boolean;
    }
  | undefined
> {
  if (!isOrganizationId(organizationId) || !IMPORT_ID.test(importId)) return undefined;
  const [row] = await db.rows<{ top: string | null; name: string; removed: boolean }>(sql`
    SELECT top_record_id::text AS top, original_name AS name, content IS NULL AS removed
    FROM public.ead_imports
    WHERE organization_id = ${organizationId}::uuid AND id = ${importId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({
    topRecordId: row.top as RecordId | null,
    name: row.name,
    originalRemoved: row.removed,
  });
}

/** One import's original bytes (T-059c3); undefined when there is no such import or they were removed. */
export async function readEadImportContent(
  db: Queryable,
  organizationId: OrganizationId,
  importId: string,
): Promise<Buffer | undefined> {
  if (!isOrganizationId(organizationId) || !IMPORT_ID.test(importId)) return undefined;
  const [row] = await db.rows<{ content: Buffer }>(sql`
    SELECT content FROM public.ead_imports
    WHERE organization_id = ${organizationId}::uuid AND id = ${importId}::uuid`);
  return row?.content ?? undefined;
}

/** The most imports one list gives. */
export const MAX_EAD_IMPORT_LIST = 100;

/** An import as a system manager's list shows it (S-097c). */
export interface EadImportListed extends EadImportEntry {
  readonly originalName: string;
  readonly byteSize: number;
  readonly originalRemovedAt: string | null;
  readonly originalRemovedBy: string | null;
  readonly originalRemovalReason: string | null;
}

/**
 * The organization's imports, newest first, a page at a time (`before`: the
 * last import of the page before), without their bytes.
 */
export async function listEadImports(
  db: Queryable,
  organizationId: OrganizationId,
  options: { readonly before?: string } = {},
): Promise<readonly EadImportListed[]> {
  if (!isOrganizationId(organizationId)) return [];
  if (options.before !== undefined && !IMPORT_ID.test(options.before)) return [];
  const before = options.before ?? null;
  const rows = await db.rows<ListedRow>(sql`
    SELECT ${LISTED_COLUMNS}
    FROM public.ead_imports i
    WHERE organization_id = ${organizationId}::uuid
      AND (${before}::uuid IS NULL OR (i.created_at, i.id) < (
        SELECT b.created_at, b.id FROM public.ead_imports b
        WHERE b.organization_id = ${organizationId}::uuid AND b.id = ${before}::uuid))
    ORDER BY created_at DESC, id DESC
    LIMIT ${MAX_EAD_IMPORT_LIST}::integer`);
  return Object.freeze(rows.map(listedOf));
}

/** One import as `listEadImports` shows it; undefined when there is no such import. */
export async function readEadImport(
  db: Queryable,
  organizationId: OrganizationId,
  importId: string,
): Promise<EadImportListed | undefined> {
  if (!isOrganizationId(organizationId) || !IMPORT_ID.test(importId)) return undefined;
  const [row] = await db.rows<ListedRow>(sql`
    SELECT ${LISTED_COLUMNS} FROM public.ead_imports i
    WHERE organization_id = ${organizationId}::uuid AND id = ${importId}::uuid`);
  return row === undefined ? undefined : listedOf(row);
}

type ListedRow = Row & {
  original_name: string;
  byte_size: number;
  removed_at: string | null;
  removed_by: string | null;
  removal_reason: string | null;
};

const LISTED_COLUMNS = sql`${ENTRY_COLUMNS}, original_name, byte_size,
  to_char(content_removed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS removed_at,
  content_removed_by AS removed_by, content_removal_reason AS removal_reason`;

function listedOf(r: ListedRow): EadImportListed {
  return Object.freeze({
    ...entryOf(r),
    originalName: r.original_name,
    byteSize: r.byte_size,
    originalRemovedAt: r.removed_at,
    originalRemovedBy: r.removed_by,
    originalRemovalReason: r.removal_reason,
  });
}

/**
 * Removes one import's original file (S-097c): the row stays and says who
 * removed it, when (now) and why. `unknown` when there is no such import,
 * `already_removed` when it was removed before.
 */
export async function removeEadImportOriginal(
  tx: Queryable,
  organizationId: OrganizationId,
  importId: string,
  removal: { readonly by: string; readonly reason: string | null },
): Promise<"removed" | "already_removed" | "unknown"> {
  if (!isOrganizationId(organizationId) || !IMPORT_ID.test(importId)) return "unknown";
  const [row] = await tx.rows<{ removed: boolean }>(sql`
    SELECT content IS NULL AS removed FROM public.ead_imports
    WHERE organization_id = ${organizationId}::uuid AND id = ${importId}::uuid
    FOR UPDATE`);
  if (row === undefined) return "unknown";
  if (row.removed) return "already_removed";
  await tx.execute(sql`
    UPDATE public.ead_imports
    SET content = NULL, content_removed_at = clock_timestamp(),
        content_removed_by = ${removal.by}, content_removal_reason = ${removal.reason}
    WHERE organization_id = ${organizationId}::uuid AND id = ${importId}::uuid`);
  return "removed";
}

/** Bytes the organization's kept EAD originals take (S-097c: counted with its files). */
export function eadOriginalBytesSql(organizationId: OrganizationId) {
  return sql`(SELECT coalesce(sum(byte_size), 0) FROM public.ead_imports
    WHERE organization_id = ${organizationId}::uuid AND content IS NOT NULL)`;
}
