/**
 * EAD imports (T-059c2, D-107, D-142; migration 0127): the record of each
 * confirmed import, with the original file's bytes (virus-scanned first
 * when a scanner is set up: S-074, migration 0200), so the same file is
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
 * original (S-097c, migration 0208; the trigger lets no other change
 * through); a removed original kept in the files store is logged as
 * removed (`ead_import_events`, append-only) so the purge can free it.
 */
export const EAD_IMPORT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    ead_imports: Object.freeze(["INSERT", "UPDATE"]),
    ead_import_events: Object.freeze(["INSERT"]),
    // Confirmations that an imported staff-only unit was read (S-096a): only added.
    ead_staff_only_reviews: Object.freeze(["INSERT"]),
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
  /**
   * The virus scan (S-074, migration 0200): `clean` with the scanner's
   * time, or `not_scanned` when no scanner is set up. Infected files are
   * never stored.
   */
  readonly scan: { readonly state: "clean"; readonly at: Date } | { readonly state: "not_scanned" };
  /** The bytes were also placed in the files store (S-075, migration 0201). */
  readonly inStore: boolean;
}

/** Records one import, stamped now by the database; returns its ID. */
export async function insertEadImport(tx: Queryable, entry: NewEadImport): Promise<string> {
  const id = randomUUID();
  await tx.execute(sql`
    INSERT INTO public.ead_imports
      (organization_id, id, file_id, sha256, byte_size, content, original_name, unit_count,
       top_record_id, staff_only_record_ids, as_copy, created_by, scan, scanned_at, in_store)
    VALUES (${entry.organizationId}::uuid, ${id}::uuid, ${entry.fileId ?? null}::text,
            ${entry.sha256}, ${entry.content.byteLength}::integer, ${Buffer.from(entry.content)},
            ${entry.originalName}, ${entry.unitCount}::integer, ${entry.topRecordId}::uuid,
            ${[...entry.staffOnlyRecordIds]}::uuid[],
            ${entry.asCopy}, ${entry.createdBy}, ${entry.scan.state},
            ${entry.scan.state === "clean" ? entry.scan.at.toISOString() : null}::timestamptz,
            ${entry.inStore})`);
  return id;
}

const IMPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Where one import's units begin and what its file was called, without its
 * bytes (T-059c3): read first, so the right to have the file is checked
 * before up to 50 MiB are read; with its content's SHA-256 and whether
 * the bytes are also in the files store (S-075), where their virus scan
 * decides whether they are handed out. Undefined when there is no such
 * import.
 */
export async function readEadImportTop(
  db: Queryable,
  organizationId: OrganizationId,
  importId: string,
): Promise<
  | {
      readonly topRecordId: RecordId | null;
      readonly name: string;
      readonly sha256: string;
      readonly inStore: boolean;
      /** Whether the original was removed (S-097c): then there are no bytes to read. */
      readonly originalRemoved: boolean;
    }
  | undefined
> {
  if (!isOrganizationId(organizationId) || !IMPORT_ID.test(importId)) return undefined;
  const [row] = await db.rows<{
    top: string | null;
    name: string;
    sha256: string;
    in_store: boolean;
    removed: boolean;
  }>(sql`
    SELECT top_record_id::text AS top, original_name AS name, sha256, in_store,
           content IS NULL AS removed
    FROM public.ead_imports
    WHERE organization_id = ${organizationId}::uuid AND id = ${importId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({
    topRecordId: row.top as RecordId | null,
    name: row.name,
    sha256: row.sha256,
    inStore: row.in_store,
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
  const [row] = await db.rows<{ content: Buffer | null }>(sql`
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
 * removed it, when (now) and why; a copy kept in the files store (S-075's
 * `in_store`) stops being the import's (`in_store` false), so the file
 * jobs stop counting and keeping it (the caller logs the removal for the
 * purge, `insertEadImportEvent`). `unknown` when there is no such import,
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
    SET content = NULL, in_store = false, content_removed_at = clock_timestamp(),
        content_removed_by = ${removal.by}, content_removal_reason = ${removal.reason}
    WHERE organization_id = ${organizationId}::uuid AND id = ${importId}::uuid`);
  return "removed";
}

/**
 * Logs a removed original's copy in the files store (S-097c, migration
 * 0208): a `removed` event with the copy's time, as other kinds of file log
 * theirs, so the purge (S-052) may free the copy once nothing else holds
 * its content. Only removals are logged here: an import places its copy in
 * its own transaction, and its row names the content while it is kept.
 */
export async function insertEadImportEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  original: { readonly importId: string; readonly sha256: string; readonly size: number },
  actor: string,
  copyMtimeNs?: bigint,
): Promise<void> {
  if (!isOrganizationId(organizationId) || !IMPORT_ID.test(original.importId)) {
    throw new TypeError("Not an import.");
  }
  if (!/^[0-9a-f]{64}$/.test(original.sha256)) throw new TypeError("Not a SHA-256.");
  if (copyMtimeNs !== undefined && copyMtimeNs < 0n) throw new TypeError("Not a copy's time.");
  await tx.execute(sql`
    INSERT INTO public.ead_import_events (organization_id, id, kind, import_id, sha256,
      byte_size, actor, copy_mtime_ns)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, 'removed', ${original.importId}::uuid,
            ${original.sha256}, ${original.size}::bigint, ${actor},
            ${copyMtimeNs === undefined ? null : copyMtimeNs.toString()}::bigint)`);
}

/**
 * Bytes the organization's EAD originals take that are kept only in their
 * import's row (S-097c: counted with its files until a system manager
 * removes them). An original also in the files store (S-075's `in_store`)
 * is one of the store's contents and counted there already.
 */
export function eadOriginalBytesSql(organizationId: OrganizationId) {
  return sql`(SELECT coalesce(sum(byte_size), 0) FROM public.ead_imports
    WHERE organization_id = ${organizationId}::uuid AND content IS NOT NULL AND NOT in_store)`;
}

/**
 * Whether an EAD import marked the record staff-only and nobody has yet
 * confirmed reading it (S-096a, D-188; migration 0139). Such a record can't
 * be published: the database refuses it for every writer
 * (`records_staff_only_review`), and the service asks first to say why.
 */
export async function staffOnlyReviewPending(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<boolean> {
  const [row] = await db.rows<{ pending: boolean }>(sql`
    SELECT public.record_staff_only_unconfirmed(${organizationId}::uuid, ${recordId}::uuid)
      AS pending`);
  return row?.pending === true;
}

/**
 * Whether a unit above the record (never the record itself) is an imported
 * staff-only unit nobody has confirmed (S-096a, D-188). A unit's public
 * values are inherited by the units under it, so such a record can't be
 * published either (`records_staff_only_above`).
 */
export async function underUnconfirmedStaffOnly(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<boolean> {
  const [row] = await db.rows<{ under: boolean }>(sql`
    SELECT public.record_under_unconfirmed_staff_only(r.organization_id, r.parent_id) AS under
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid`);
  return row?.under === true;
}

/** Whether a record is an unconfirmed imported staff-only unit, or under one. */
export interface StaffOnlyMark {
  /** The import marked this unit staff-only and nobody has confirmed reading it. */
  readonly unit: boolean;
  /** A unit above it is such a unit. */
  readonly above: boolean;
}

/** The most record IDs `staffOnlyMarks` takes at once (a page of a list). */
export const MAX_STAFF_ONLY_MARKS = 500;

/**
 * For a page of a list (S-096b2, D-188): which of `recordIds` are an
 * unconfirmed imported staff-only unit or sit under one, in one query.
 * Records with neither are left out of the map, as are IDs of other
 * organizations or of no record. The caller decides who may be told.
 */
export async function staffOnlyMarks(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly RecordId[],
): Promise<ReadonlyMap<RecordId, StaffOnlyMark>> {
  const marks = new Map<RecordId, StaffOnlyMark>();
  if (recordIds.length === 0) return marks;
  if (recordIds.length > MAX_STAFF_ONLY_MARKS) {
    throw new RangeError(`staffOnlyMarks takes at most ${String(MAX_STAFF_ONLY_MARKS)} IDs`);
  }
  const rows = await db.rows<{ id: RecordId; unit: boolean; above: boolean }>(sql`
    SELECT m.id, m.unit, m.above FROM (
      SELECT r.id,
             public.record_staff_only_unconfirmed(r.organization_id, r.id) AS unit,
             public.record_under_unconfirmed_staff_only(r.organization_id, r.parent_id) AS above
      FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid
        AND r.id = ANY(${[...recordIds]}::uuid[])
    ) m
    WHERE m.unit OR m.above`);
  for (const row of rows) {
    marks.set(row.id, Object.freeze({ unit: row.unit, above: row.above }));
  }
  return marks;
}

/**
 * Stores a person's confirmation that they have read an imported
 * staff-only unit, stamped by the database; one per record, kept for good.
 * `actor` is `user:<id>`. The caller has already checked the person may
 * publish the record, and calls this in the transaction that publishes it.
 */
export async function confirmStaffOnlyReview(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  actor: string,
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.ead_staff_only_reviews (organization_id, record_id, confirmed_by)
    VALUES (${organizationId}::uuid, ${recordId}::uuid, ${actor})
    ON CONFLICT (organization_id, record_id) DO NOTHING`);
}
