/**
 * Stored deaccessions (T-146a, D-339): the rows of `0333_deaccessions.sql`.
 * Core checks every deaccession (deaccessions.ts: `validateDeaccession`,
 * `deaccessionChange`); who may take each step is the service's (packages
 * /service `deaccessions.ts`); the database checks the steps again. These
 * functions only read and write, each in the caller's transaction, always
 * within one organization.
 *
 * - `readDeaccessions` reads every deaccession with its version (at most
 *   `MAX_DEACCESSIONS`, oldest first); `readDeaccession` one.
 * - `insertDeaccession` and `updateDeaccession` (expected version) save one;
 *   a number already used is `duplicate_number`; a record already in
 *   another deaccession is `in_another_deaccession`; a record deleted
 *   meanwhile is `missing_record`; a step the database refuses is `refused`
 *   with its constraint's name.
 * - `readDeaccessionHistory` reads one's saved versions, oldest first.
 * - `deaccessionChecks` reads, for the records named, what approval must
 *   look at: agreed loans, open exhibitions, deeds with restrictions, and
 *   published records.
 * - Loaded on demand (`@oculus/db/on-demand`, S-188's start-up budget).
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, type OrganizationId, type RecordId } from "@oculus/core";
import { oneBelow } from "./catalog.js";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most deaccessions one organization's list reads. */
export const MAX_DEACCESSIONS = 10_000;

/** What this module needs of core's Deaccession (core's own entry point isn't one db reads). */
interface Deaccession {
  readonly id: string;
  readonly organizationId: string;
}

/** A stored deaccession: its core definition and its row's bookkeeping. */
export interface StoredDeaccession {
  readonly definition: unknown;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

/** One saved version of a deaccession. */
export interface StoredDeaccessionVersion {
  readonly version: number;
  readonly definition: unknown;
  readonly savedBy: string;
  readonly savedAt: string;
}

export type DeaccessionSaveOutcome =
  | { readonly ok: true; readonly value: StoredDeaccession }
  | {
      readonly ok: false;
      readonly code:
        | "version_conflict"
        | "duplicate_number"
        | "in_another_deaccession"
        | "missing_record"
        | "retry"
        | "refused";
      /** The database's constraint, for `refused`. */
      readonly constraint?: string;
    };

interface DeaccessionRow {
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

function stored(row: DeaccessionRow): StoredDeaccession {
  return Object.freeze({
    definition: row.definition,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  });
}

/** The guards' own refusals (0370, 0397), by their constraint names. */
const GUARD_CONSTRAINTS = new Set([
  "deaccessions_complete",
  "deaccessions_identity_fixed",
  "deaccessions_proposed",
  "deaccessions_proposer_only",
  "deaccessions_steps",
  "deaccessions_approved_fixed",
  "deaccessions_second_person",
  "deaccessions_withdraw_first",
  "deaccessions_parts_withdrawn",
]);

/**
 * Runs a write in a savepoint of the caller's transaction, so a refusal by
 * the database (a duplicate number, a step the guard refuses) leaves the
 * transaction usable and the service can answer it.
 */
async function saved(
  db: Queryable,
  write: () => Promise<DeaccessionSaveOutcome>,
): Promise<DeaccessionSaveOutcome> {
  await db.execute(sql`SAVEPOINT oculus_deaccession`);
  try {
    const result = await write();
    await db.execute(sql`RELEASE SAVEPOINT oculus_deaccession`);
    return result;
  } catch (error) {
    try {
      await db.execute(sql`ROLLBACK TO SAVEPOINT oculus_deaccession`);
      await db.execute(sql`RELEASE SAVEPOINT oculus_deaccession`);
    } catch {
      throw new Error("Rolling back a deaccession write failed.", { cause: error });
    }
    return refusedSave(error);
  }
}

function refusedSave(error: unknown): DeaccessionSaveOutcome {
  if (typeof error === "object" && error !== null) {
    const e = error as { code?: unknown; constraint?: unknown };
    if (e.code === "23505" && e.constraint === "deaccessions_number_unique") {
      return { ok: false, code: "duplicate_number" };
    }
    if (e.code === "23505" && e.constraint === "deaccession_records_one_active") {
      return { ok: false, code: "in_another_deaccession" };
    }
    // A record named deleted meanwhile (the foreign keys).
    if (e.code === "23503") return { ok: false, code: "missing_record" };
    // Two saves naming the same records at once: try again.
    if (e.code === "40P01" || e.code === "40001") return { ok: false, code: "retry" };
    if (e.constraint === "deaccessions_version_step")
      return { ok: false, code: "version_conflict" };
    if (typeof e.constraint === "string" && GUARD_CONSTRAINTS.has(e.constraint)) {
      return { ok: false, code: "refused", constraint: e.constraint };
    }
  }
  throw error;
}

/** Every deaccession of the organization (oldest first, at most `MAX_DEACCESSIONS`). */
export async function readDeaccessions(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly StoredDeaccession[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<DeaccessionRow>(sql`
    SELECT ${COLUMNS} FROM public.deaccessions
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY created_at, id
    LIMIT ${MAX_DEACCESSIONS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** One deaccession, or undefined (another organization's is undefined too). */
export async function readDeaccession(
  db: Queryable,
  organizationId: OrganizationId,
  deaccessionId: string,
): Promise<StoredDeaccession | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(deaccessionId)) return undefined;
  const [row] = await db.rows<DeaccessionRow>(sql`
    SELECT ${COLUMNS} FROM public.deaccessions
    WHERE organization_id = ${organizationId}::uuid AND id = ${deaccessionId}::uuid`);
  return row === undefined ? undefined : stored(row);
}

/** Saves a new (proposed) deaccession. */
export async function insertDeaccession(
  db: Queryable,
  deaccession: Deaccession,
  numberKey: string,
  userId: string,
): Promise<DeaccessionSaveOutcome> {
  return saved(db, async () => {
    const [row] = await db.rows<DeaccessionRow>(sql`
        INSERT INTO public.deaccessions
          (organization_id, id, definition, number_key, created_by, updated_by)
        VALUES (${deaccession.organizationId}::uuid, ${deaccession.id}::uuid,
                ${JSON.stringify(deaccession)}::jsonb, ${numberKey}, ${userId}::uuid,
                ${userId}::uuid)
        RETURNING ${COLUMNS}`);
    if (row === undefined) throw new Error("the deaccession was not saved");
    return { ok: true as const, value: stored(row) };
  });
}

/** Replaces the deaccession's definition if its version is still `expectedVersion`. */
export async function updateDeaccession(
  db: Queryable,
  deaccession: Deaccession,
  numberKey: string,
  userId: string,
  expectedVersion: number,
): Promise<DeaccessionSaveOutcome> {
  return saved(db, async () => {
    const [row] = await db.rows<DeaccessionRow>(sql`
        UPDATE public.deaccessions
        SET definition = ${JSON.stringify(deaccession)}::jsonb, number_key = ${numberKey},
            version = version + 1, updated_by = ${userId}::uuid
        WHERE organization_id = ${deaccession.organizationId}::uuid
          AND id = ${deaccession.id}::uuid AND version = ${expectedVersion}
        RETURNING ${COLUMNS}`);
    return row === undefined
      ? ({ ok: false, code: "version_conflict" } as const)
      : ({ ok: true, value: stored(row) } as const);
  });
}

/** The most versions `readDeaccessionHistory` reads (the newest). */
export const MAX_DEACCESSION_VERSIONS = 200;

/** A deaccession's latest saved versions, oldest first (empty for another organization's). */
export async function readDeaccessionHistory(
  db: Queryable,
  organizationId: OrganizationId,
  deaccessionId: string,
): Promise<readonly StoredDeaccessionVersion[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(deaccessionId)) return Object.freeze([]);
  const rows = await db.rows<{
    version: number;
    definition: unknown;
    saved_by: string;
    saved_at: string;
  }>(sql`
    SELECT version, definition, saved_by::text AS saved_by,
           to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.deaccession_versions
    WHERE organization_id = ${organizationId}::uuid AND deaccession_id = ${deaccessionId}::uuid
    ORDER BY version DESC
    LIMIT ${MAX_DEACCESSION_VERSIONS}::integer`);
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

/** The deaccessions naming `recordId`, oldest first. */
export async function deaccessionsOfRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredDeaccession[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<DeaccessionRow>(sql`
    SELECT ${COLUMNS} FROM public.deaccessions d
    WHERE d.organization_id = ${organizationId}::uuid
      AND EXISTS (SELECT 1 FROM public.deaccession_records x
                  WHERE x.organization_id = d.organization_id AND x.deaccession_id = d.id
                    AND x.record_id = ${recordId}::uuid)
    ORDER BY d.created_at, d.id`);
  return Object.freeze(rows.map(stored));
}

/** What approval and completion look at, for the records named (by ID). */
export interface DeaccessionCheckRow {
  readonly recordId: string;
  /** On a loan that is agreed (out or in). */
  readonly onAgreedLoan: boolean;
  /** Named by a planned or installed exhibition. */
  readonly inOpenExhibition: boolean;
  /**
   * An accession that covers it (naming it, a unit it is filed below or what
   * it represents, as the publish check's holds do, D-043) has the donor's
   * restrictions or an access restriction in its deed.
   */
  readonly deedRestricted: boolean;
  readonly published: boolean;
}

/**
 * For each of `recordIds` (at most 200) of the organization: the checks
 * before approval and completion. Records that don't exist are left out.
 * STAFF ONLY: says only whether a deed restricts, never what it says.
 */
export async function deaccessionChecks(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly RecordId[],
): Promise<readonly DeaccessionCheckRow[]> {
  const ids = [...new Set(recordIds)].filter((id) => isRecordId(id)).slice(0, 200);
  if (!isOrganizationId(organizationId) || ids.length === 0) return Object.freeze([]);
  const rows = await db.rows<{
    id: string;
    loan: boolean;
    exhibition: boolean;
    deed: boolean;
    published: boolean;
  }>(sql`
    SELECT r.id::text AS id, r.workflow_state = 'published' AS published,
      EXISTS (SELECT 1 FROM public.loans l
              WHERE l.organization_id = r.organization_id
                AND l.definition ->> 'status' = 'agreed'
                AND EXISTS (SELECT 1 FROM public.loan_records lr
                            WHERE lr.organization_id = l.organization_id AND lr.loan_id = l.id
                              AND lr.record_id = r.id)) AS loan,
      EXISTS (SELECT 1 FROM public.exhibition_records x
              JOIN public.exhibitions e
                ON e.organization_id = x.organization_id AND e.id = x.exhibition_id
              WHERE x.organization_id = r.organization_id AND x.record_id = r.id
                AND e.definition ->> 'status' IN ('planned', 'installed')) AS exhibition,
      EXISTS (WITH RECURSIVE up(id) AS (
                SELECT r.id
                UNION
                SELECT next.id
                FROM up
                JOIN public.records u ON u.organization_id = ${organizationId}::uuid AND u.id = up.id
                CROSS JOIN LATERAL (VALUES (u.parent_id), (u.represents_id)) AS next(id)
                WHERE next.id IS NOT NULL
              )
              SELECT 1 FROM up
              JOIN public.accession_records ar
                ON ar.organization_id = ${organizationId}::uuid AND ar.record_id = up.id
              JOIN public.accessions a
                ON a.organization_id = ar.organization_id AND a.id = ar.accession_id
              WHERE (coalesce(a.definition ->> 'restrictions', '') <> ''
                     OR a.definition -> 'accessRestriction' IS NOT NULL)) AS deed
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ANY(${ids}::uuid[])`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.id,
        onAgreedLoan: r.loan,
        inOpenExhibition: r.exhibition,
        deedRestricted: r.deed,
        published: r.published,
      }),
    ),
  );
}

/** How many deaccessions the organization has. */
export async function countDeaccessions(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<number> {
  if (!isOrganizationId(organizationId)) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.deaccessions
    WHERE organization_id = ${organizationId}::uuid`);
  return row?.n ?? 0;
}

/** The most parts and scans `deaccessionParts` lists (S-312). */
export const MAX_DEACCESSION_PARTS = 500;

/** A part or scan of a named record that the deaccession doesn't name (S-312). */
export interface DeaccessionPartRow {
  readonly recordId: string;
  /** The named record it is filed under or scans, however far down. */
  readonly underId: string;
  /** A scan of the record above it on the walk, or a part filed under it. */
  readonly via: "part" | "scan";
  readonly workflowState: string;
  /** Its home site, for the reader's own checks (null: none). */
  readonly siteId: string | null;
  /** Published or waiting for review: completing is refused while one is (0397). */
  readonly open: boolean;
}

/**
 * The parts filed under `recordIds` (`parent_id`, all the way down) and the
 * scans of them (`represents_id`, and theirs) that aren't among
 * `recordIds` themselves, open ones first, at most
 * `MAX_DEACCESSION_PARTS` (`more` says there were others). The same walk
 * the database's completion check makes (0397). STAFF ONLY: the service
 * decides which of them a person may see.
 */
export async function deaccessionParts(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly RecordId[],
): Promise<{ readonly parts: readonly DeaccessionPartRow[]; readonly more: boolean }> {
  const ids = [...new Set(recordIds)].filter((id) => isRecordId(id)).slice(0, 200);
  if (!isOrganizationId(organizationId) || ids.length === 0) {
    return Object.freeze({ parts: Object.freeze([]), more: false });
  }
  const rows = await db.rows<{
    id: string;
    under: string;
    via: "part" | "scan";
    state: string;
    site_id: string | null;
  }>(sql`
    WITH RECURSIVE below(id, under, via, depth) AS (
      SELECT r.id,
             CASE WHEN r.parent_id = ANY(${ids}::uuid[]) THEN r.parent_id ELSE r.represents_id END,
             CASE WHEN r.parent_id = ANY(${ids}::uuid[]) THEN 'part' ELSE 'scan' END, 1
      FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid
        AND (r.parent_id = ANY(${ids}::uuid[]) OR r.represents_id = ANY(${ids}::uuid[]))
      UNION ALL
      SELECT r.id, b.under, r.via, b.depth + 1
      FROM below b CROSS JOIN ${oneBelow(organizationId, sql`b.id`)} r
      WHERE b.depth < 70
    ), one AS (
      SELECT DISTINCT ON (b.id) b.id, b.under, b.via FROM below b ORDER BY b.id, b.depth
    )
    SELECT r.id::text AS id, o.under::text AS under, o.via,
           r.workflow_state AS state, r.site_id::text AS site_id
    FROM one o JOIN public.records r
      ON r.organization_id = ${organizationId}::uuid AND r.id = o.id
    WHERE NOT (r.id = ANY(${ids}::uuid[]))
    ORDER BY (r.workflow_state IN ('published', 'ready_for_review')) DESC, r.id
    LIMIT ${MAX_DEACCESSION_PARTS + 1}`);
  const parts = rows.slice(0, MAX_DEACCESSION_PARTS).map((r) =>
    Object.freeze({
      recordId: r.id,
      underId: r.under,
      via: r.via,
      workflowState: r.state,
      siteId: r.site_id,
      open: r.state === "published" || r.state === "ready_for_review",
    }),
  );
  return Object.freeze({
    parts: Object.freeze(parts),
    more: rows.length > MAX_DEACCESSION_PARTS,
  });
}
