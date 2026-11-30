/**
 * EAD imports (T-059c2, D-107, D-142; migration 0077): the record of each
 * confirmed import, with the original file's bytes (virus-scanned first
 * when a scanner is set up: S-074, migration 0088), so the same file is
 * refused the next time unless imported as a new copy. Rows are only ever
 * added (the writer has INSERT only); the service writes one in the same
 * transaction as the units it made.
 */
import { randomUUID } from "node:crypto";
import { isOrganizationId, type OrganizationId, type RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** Exactly what the writer may do: add rows (roles.ts). */
export const EAD_IMPORT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    ead_imports: Object.freeze(["INSERT"]),
  });

/** The biggest EAD file kept (the table's check; core's XML cap is the same 50 MiB). */
export const MAX_EAD_IMPORT_BYTES = 50 * 2 ** 20;

/** An import as recorded, without its bytes. */
export interface EadImportEntry {
  readonly id: string;
  readonly fileId: string | null;
  readonly sha256: string;
  readonly unitCount: number;
  /** Null once the top unit was deleted. */
  readonly topRecordId: RecordId | null;
  readonly asCopy: boolean;
  readonly createdBy: string;
  readonly createdAt: string;
}

interface Row {
  id: string;
  file_id: string | null;
  sha256: string;
  unit_count: number;
  top_record_id: string | null;
  as_copy: boolean;
  created_by: string;
  created_at: string;
}

/** The organization's earlier imports of this content, oldest first. */
export async function findEadImports(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<readonly EadImportEntry[]> {
  if (!isOrganizationId(organizationId) || !/^[0-9a-f]{64}$/.test(sha256)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT id::text AS id, file_id, sha256, unit_count, top_record_id::text AS top_record_id,
           as_copy, created_by,
           to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
    FROM public.ead_imports
    WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}
    ORDER BY created_at, id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        fileId: r.file_id,
        sha256: r.sha256,
        unitCount: r.unit_count,
        topRecordId: r.top_record_id as RecordId | null,
        asCopy: r.as_copy,
        createdBy: r.created_by,
        createdAt: r.created_at,
      }),
    ),
  );
}

export interface NewEadImport {
  readonly organizationId: OrganizationId;
  readonly fileId: string | undefined;
  readonly sha256: string;
  readonly content: Uint8Array;
  readonly originalName: string;
  readonly unitCount: number;
  readonly topRecordId: RecordId;
  readonly asCopy: boolean;
  readonly createdBy: string;
  /**
   * The virus scan (S-074, migration 0088): `clean` with the scanner's
   * time, or `not_scanned` when no scanner is set up. Infected files are
   * never stored.
   */
  readonly scan: { readonly state: "clean"; readonly at: Date } | { readonly state: "not_scanned" };
  /** The bytes were also placed in the files store (S-075, migration 0090). */
  readonly inStore: boolean;
}

/** Records one import, stamped now by the database; returns its ID. */
export async function insertEadImport(tx: Queryable, entry: NewEadImport): Promise<string> {
  const id = randomUUID();
  await tx.execute(sql`
    INSERT INTO public.ead_imports
      (organization_id, id, file_id, sha256, byte_size, content, original_name, unit_count,
       top_record_id, as_copy, created_by, scan, scanned_at, in_store)
    VALUES (${entry.organizationId}::uuid, ${id}::uuid, ${entry.fileId ?? null}::text,
            ${entry.sha256}, ${entry.content.byteLength}::integer, ${Buffer.from(entry.content)},
            ${entry.originalName}, ${entry.unitCount}::integer, ${entry.topRecordId}::uuid,
            ${entry.asCopy}, ${entry.createdBy}, ${entry.scan.state},
            ${entry.scan.state === "clean" ? entry.scan.at.toISOString() : null}::timestamptz,
            ${entry.inStore})`);
  return id;
}

/** One import's original file, for staff (T-059c3); undefined when there is no such import. */
export async function readEadImportOriginal(
  db: Queryable,
  organizationId: OrganizationId,
  importId: string,
): Promise<
  | {
      readonly topRecordId: RecordId | null;
      readonly name: string;
      readonly content: Buffer;
      readonly sha256: string;
      readonly inStore: boolean;
    }
  | undefined
> {
  if (
    !isOrganizationId(organizationId) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(importId)
  ) {
    return undefined;
  }
  const [row] = await db.rows<{
    top: string | null;
    name: string;
    content: Buffer;
    sha256: string;
    in_store: boolean;
  }>(sql`
    SELECT top_record_id::text AS top, original_name AS name, content, sha256, in_store
    FROM public.ead_imports
    WHERE organization_id = ${organizationId}::uuid AND id = ${importId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({
    topRecordId: row.top as RecordId | null,
    name: row.name,
    content: row.content,
    sha256: row.sha256,
    inStore: row.in_store,
  });
}
