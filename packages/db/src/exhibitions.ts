/**
 * Stored exhibitions (T-154a, D-316): the rows of `0328_exhibitions.sql`.
 * Core checks every exhibition (exhibitions.ts: `validateExhibition`); who
 * may do what is the service's (packages/service `exhibitions.ts`). These
 * functions only read and write, each in the caller's transaction, always
 * within one organization.
 *
 * - `readExhibitions` reads every exhibition with its version (at most
 *   `MAX_EXHIBITIONS`, oldest first); `readExhibition` one.
 * - `insertExhibition` and `updateExhibition` (expected version) save one;
 *   a number already used is `duplicate_number`; a record deleted meanwhile
 *   is `missing_record`.
 * - `readExhibitionHistory` reads one's saved versions, oldest first.
 * - `exhibitionsOfRecord` lists the exhibitions that show a record.
 * - `exhibitionUses` says whether a record is shown in, or named as the
 *   curator of, an exhibition (record deletion).
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import {
  isOrganizationId,
  isRecordId,
  type Exhibition,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/**
 * The writer's privileges (roles.ts): exhibitions made and changed, never
 * deleted. `exhibition_records` and `exhibition_versions` are written by
 * the migration's trigger, not the writer.
 */
export const EXHIBITION_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    exhibitions: ["INSERT", "UPDATE"],
  });

/** The most exhibitions one organization's list reads. */
export const MAX_EXHIBITIONS = 10_000;

/** A stored exhibition: its core definition and its row's bookkeeping. */
export interface StoredExhibition {
  readonly definition: unknown;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

/** One saved version of an exhibition. */
export interface StoredExhibitionVersion {
  readonly version: number;
  readonly definition: unknown;
  readonly savedBy: string;
  readonly savedAt: string;
}

export type ExhibitionSaveOutcome =
  | { readonly ok: true; readonly value: StoredExhibition }
  | {
      readonly ok: false;
      readonly code: "version_conflict" | "duplicate_number" | "missing_record";
    };

interface ExhibitionRow {
  definition: unknown;
  version: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
}

const COLUMNS = sql`definition, version, created_by::text AS created_by,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
  updated_by::text AS updated_by,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

function stored(row: ExhibitionRow): StoredExhibition {
  return Object.freeze({
    definition: row.definition,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  });
}

function refusedSave(error: unknown): ExhibitionSaveOutcome {
  if (typeof error === "object" && error !== null) {
    const e = error as { code?: unknown; constraint?: unknown };
    if (e.code === "23505" && e.constraint === "exhibitions_number_unique") {
      return { ok: false, code: "duplicate_number" };
    }
    // A record shown or a curator deleted meanwhile (the foreign keys).
    if (e.code === "23503") return { ok: false, code: "missing_record" };
  }
  throw error;
}

/** Every exhibition of the organization (oldest first, at most `MAX_EXHIBITIONS`). */
export async function readExhibitions(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly StoredExhibition[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<ExhibitionRow>(sql`
    SELECT ${COLUMNS} FROM public.exhibitions
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY created_at, id
    LIMIT ${MAX_EXHIBITIONS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** One exhibition, or undefined (another organization's is undefined too). */
export async function readExhibition(
  db: Queryable,
  organizationId: OrganizationId,
  exhibitionId: string,
): Promise<StoredExhibition | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(exhibitionId)) return undefined;
  const [row] = await db.rows<ExhibitionRow>(sql`
    SELECT ${COLUMNS} FROM public.exhibitions
    WHERE organization_id = ${organizationId}::uuid AND id = ${exhibitionId}::uuid`);
  return row === undefined ? undefined : stored(row);
}

/** Saves a new exhibition. */
export async function insertExhibition(
  db: Queryable,
  exhibition: Exhibition,
  numberKey: string,
  userId: string,
): Promise<ExhibitionSaveOutcome> {
  try {
    const [row] = await db.rows<ExhibitionRow>(sql`
      INSERT INTO public.exhibitions
        (organization_id, id, definition, number_key, created_by, updated_by)
      VALUES (${exhibition.organizationId}::uuid, ${exhibition.id}::uuid,
              ${JSON.stringify(exhibition)}::jsonb, ${numberKey}, ${userId}::uuid,
              ${userId}::uuid)
      RETURNING ${COLUMNS}`);
    if (row === undefined) throw new Error("the exhibition was not saved");
    return { ok: true, value: stored(row) };
  } catch (error) {
    return refusedSave(error);
  }
}

/** Replaces the exhibition's definition if its version is still `expectedVersion`. */
export async function updateExhibition(
  db: Queryable,
  exhibition: Exhibition,
  numberKey: string,
  userId: string,
  expectedVersion: number,
): Promise<ExhibitionSaveOutcome> {
  try {
    const [row] = await db.rows<ExhibitionRow>(sql`
      UPDATE public.exhibitions
      SET definition = ${JSON.stringify(exhibition)}::jsonb, number_key = ${numberKey},
          version = version + 1, updated_by = ${userId}::uuid
      WHERE organization_id = ${exhibition.organizationId}::uuid
        AND id = ${exhibition.id}::uuid AND version = ${expectedVersion}
      RETURNING ${COLUMNS}`);
    return row === undefined
      ? { ok: false, code: "version_conflict" }
      : { ok: true, value: stored(row) };
  } catch (error) {
    return refusedSave(error);
  }
}

/** The most versions `readExhibitionHistory` reads (the newest). */
export const MAX_EXHIBITION_VERSIONS = 200;

/** An exhibition's latest saved versions (at most `MAX_EXHIBITION_VERSIONS`), oldest first (empty for another organization's). */
export async function readExhibitionHistory(
  db: Queryable,
  organizationId: OrganizationId,
  exhibitionId: string,
): Promise<readonly StoredExhibitionVersion[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(exhibitionId)) return Object.freeze([]);
  const rows = await db.rows<{
    version: number;
    definition: unknown;
    saved_by: string;
    saved_at: string;
  }>(sql`
    SELECT version, definition, saved_by::text AS saved_by,
           to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.exhibition_versions
    WHERE organization_id = ${organizationId}::uuid AND exhibition_id = ${exhibitionId}::uuid
    ORDER BY version DESC
    LIMIT ${MAX_EXHIBITION_VERSIONS}::integer`);
  rows.reverse();
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        version: r.version,
        definition: r.definition,
        savedBy: r.saved_by,
        savedAt: r.saved_at,
      }),
    ),
  );
}

/** The exhibitions showing `recordId` (as an object), oldest first. */
export async function exhibitionsOfRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredExhibition[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<ExhibitionRow>(sql`
    SELECT ${COLUMNS} FROM public.exhibitions e
    WHERE e.organization_id = ${organizationId}::uuid
      AND EXISTS (SELECT 1 FROM public.exhibition_records x
                  WHERE x.organization_id = e.organization_id AND x.exhibition_id = e.id
                    AND x.record_id = ${recordId}::uuid AND x.role = 'object')
    ORDER BY e.created_at, e.id`);
  return Object.freeze(rows.map(stored));
}

/**
 * Whether a planned or installed exhibition names the record (an object or
 * a curator): such a record keeps its home site (D-316, as loans' S-020
 * rule), since an exhibition shows only to people who may view every
 * record it names.
 */
export async function onOpenExhibition(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return false;
  const [row] = await db.rows<{ open: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM public.exhibition_records x
      JOIN public.exhibitions e ON e.organization_id = x.organization_id AND e.id = x.exhibition_id
      WHERE x.organization_id = ${organizationId}::uuid AND x.record_id = ${recordId}::uuid
        AND e.definition ->> 'status' IN ('planned', 'installed')) AS open`);
  return row?.open === true;
}

/** How many exhibitions the organization has. */
export async function countExhibitions(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<number> {
  if (!isOrganizationId(organizationId)) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.exhibitions
    WHERE organization_id = ${organizationId}::uuid`);
  return row?.n ?? 0;
}

/** Whether an exhibition shows the record, or names it as a curator (record deletion). */
export async function exhibitionUses(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<{ readonly shown: boolean; readonly curator: boolean }> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    return { shown: false, curator: false };
  }
  const [row] = await db.rows<{ shown: boolean; curator: boolean }>(sql`
    SELECT
      EXISTS (SELECT 1 FROM public.exhibition_records
              WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
                AND role = 'object') AS shown,
      EXISTS (SELECT 1 FROM public.exhibition_records
              WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
                AND role = 'curator') AS curator`);
  return { shown: row?.shown === true, curator: row?.curator === true };
}

/**
 * The titles of `recordIds` (at most 2,000) of the organization, by ID;
 * missing ones are left out. STAFF ONLY: the caller has checked the person
 * may view each.
 */
export async function recordTitles(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly RecordId[],
): Promise<ReadonlyMap<string, string>> {
  const ids = [...new Set(recordIds)].filter((id) => isRecordId(id)).slice(0, 2_000);
  if (!isOrganizationId(organizationId) || ids.length === 0) return new Map();
  const rows = await db.rows<{ id: string; title: string }>(sql`
    SELECT id::text AS id, title FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ANY(${ids}::uuid[])`);
  return new Map(rows.map((r) => [r.id, r.title]));
}
