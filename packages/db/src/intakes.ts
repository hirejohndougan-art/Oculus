/**
 * Stored intakes (T-168a, D-351): the rows of `0361_intakes.sql`. Core
 * checks every intake (intakes.ts: `validateIntake`); who may do what is
 * the service's (packages/service `intakes.ts`). These functions only read
 * and write, each in the caller's transaction, always within one
 * organization.
 *
 * - `readIntakes` reads the intakes of some sites (at most `MAX_INTAKES`,
 *   oldest first); `readIntake` one.
 * - `insertIntake` and `updateIntake` (expected version) save one, in a
 *   savepoint; a number already used is `duplicate_number`; a record
 *   deleted meanwhile is `missing_record`.
 * - `readIntakeHistory` reads one's saved versions, oldest first;
 *   `intakesOfRecord` the intakes naming a record.
 * - Loaded on demand (`@oculus/db/on-demand`, S-188's start-up budget).
 *
 * STAFF ONLY: donor data; nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, type OrganizationId, type RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most intakes one organization's list reads. */
export const MAX_INTAKES = 10_000;

/** What this module needs of core's Intake (core's own entry point isn't one db reads). */
interface Intake {
  readonly id: string;
  readonly organizationId: string;
  readonly siteId: string;
}

/** A stored intake: its core definition and its row's bookkeeping. */
export interface StoredIntake {
  readonly definition: unknown;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

/** One saved version of a intake. */
export interface StoredIntakeVersion {
  readonly version: number;
  readonly definition: unknown;
  readonly savedBy: string;
  readonly savedAt: string;
}

export type IntakeSaveOutcome =
  | { readonly ok: true; readonly value: StoredIntake }
  | {
      readonly ok: false;
      readonly code:
        "version_conflict" | "duplicate_number" | "missing_record" | "retry" | "refused";
      /** The database's constraint, for `refused`. */
      readonly constraint?: string;
    };

interface IntakeRow {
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

function stored(row: IntakeRow): StoredIntake {
  return Object.freeze({
    definition: row.definition,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  });
}

/** The guard's own refusals (0391), by their constraint names. */
const GUARD_CONSTRAINTS = new Set(["intakes_identity_fixed"]);

/**
 * Runs a write in a savepoint of the caller's transaction, so a refusal by
 * the database (a duplicate number, a step the guard refuses) leaves the
 * transaction usable and the service can answer it.
 */
async function saved(
  db: Queryable,
  write: () => Promise<IntakeSaveOutcome>,
): Promise<IntakeSaveOutcome> {
  await db.execute(sql`SAVEPOINT oculus_intake`);
  try {
    const result = await write();
    await db.execute(sql`RELEASE SAVEPOINT oculus_intake`);
    return result;
  } catch (error) {
    try {
      await db.execute(sql`ROLLBACK TO SAVEPOINT oculus_intake`);
      await db.execute(sql`RELEASE SAVEPOINT oculus_intake`);
    } catch {
      throw new Error("Rolling back a intake write failed.", { cause: error });
    }
    return refusedSave(error);
  }
}

function refusedSave(error: unknown): IntakeSaveOutcome {
  if (typeof error === "object" && error !== null) {
    const e = error as { code?: unknown; constraint?: unknown };
    if (e.code === "23505" && e.constraint === "intakes_number_unique") {
      return { ok: false, code: "duplicate_number" };
    }
    // A record named deleted meanwhile (the foreign keys).
    if (e.code === "23503") return { ok: false, code: "missing_record" };
    // Two saves naming the same records at once: try again.
    if (e.code === "40P01" || e.code === "40001") return { ok: false, code: "retry" };
    if (e.constraint === "intakes_version_step") return { ok: false, code: "version_conflict" };
    if (typeof e.constraint === "string" && GUARD_CONSTRAINTS.has(e.constraint)) {
      return { ok: false, code: "refused", constraint: e.constraint };
    }
  }
  throw error;
}

/**
 * The organization's intakes received by `siteIds` ("all" for every site),
 * oldest first, at most `MAX_INTAKES`.
 */
export async function readIntakes(
  db: Queryable,
  organizationId: OrganizationId,
  siteIds: "all" | readonly string[],
): Promise<readonly StoredIntake[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  if (siteIds !== "all" && siteIds.length === 0) return Object.freeze([]);
  const rows = await db.rows<IntakeRow>(sql`
    SELECT ${COLUMNS} FROM public.intakes
    WHERE organization_id = ${organizationId}::uuid
      ${siteIds === "all" ? sql`` : sql`AND site_id = ANY(${[...siteIds]}::uuid[])`}
    ORDER BY created_at, id
    LIMIT ${MAX_INTAKES}::integer`);
  return Object.freeze(rows.map(stored));
}

/** One intake, or undefined (another organization's is undefined too). */
export async function readIntake(
  db: Queryable,
  organizationId: OrganizationId,
  intakeId: string,
): Promise<StoredIntake | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(intakeId)) return undefined;
  const [row] = await db.rows<IntakeRow>(sql`
    SELECT ${COLUMNS} FROM public.intakes
    WHERE organization_id = ${organizationId}::uuid AND id = ${intakeId}::uuid`);
  return row === undefined ? undefined : stored(row);
}

/** The site of each of these intakes, in one query: for a list that names many. */
export async function intakeSites(
  db: Queryable,
  organizationId: OrganizationId,
  intakeIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const wanted = [...new Set(intakeIds.filter((id) => isRecordId(id)))];
  if (!isOrganizationId(organizationId) || wanted.length === 0) return new Map();
  const rows = await db.rows<{ id: string; site_id: string }>(sql`
    SELECT id::text AS id, site_id::text AS site_id FROM public.intakes
    WHERE organization_id = ${organizationId}::uuid AND id = ANY(${wanted}::uuid[])`);
  return new Map(rows.map((r) => [r.id, r.site_id]));
}

/** Saves a new (proposed) intake. */
export async function insertIntake(
  db: Queryable,
  intake: Intake,
  numberKey: string,
  userId: string,
): Promise<IntakeSaveOutcome> {
  return saved(db, async () => {
    const [row] = await db.rows<IntakeRow>(sql`
        INSERT INTO public.intakes
          (organization_id, id, site_id, definition, number_key, created_by, updated_by)
        VALUES (${intake.organizationId}::uuid, ${intake.id}::uuid, ${intake.siteId}::uuid,
                ${JSON.stringify(intake)}::jsonb, ${numberKey}, ${userId}::uuid,
                ${userId}::uuid)
        RETURNING ${COLUMNS}`);
    if (row === undefined) throw new Error("the intake was not saved");
    return { ok: true as const, value: stored(row) };
  });
}

/** Replaces the intake's definition if its version is still `expectedVersion`. */
export async function updateIntake(
  db: Queryable,
  intake: Intake,
  numberKey: string,
  userId: string,
  expectedVersion: number,
): Promise<IntakeSaveOutcome> {
  return saved(db, async () => {
    const [row] = await db.rows<IntakeRow>(sql`
        UPDATE public.intakes
        SET definition = ${JSON.stringify(intake)}::jsonb, number_key = ${numberKey},
            site_id = ${intake.siteId}::uuid,
            version = version + 1, updated_by = ${userId}::uuid
        WHERE organization_id = ${intake.organizationId}::uuid
          AND id = ${intake.id}::uuid AND version = ${expectedVersion}
        RETURNING ${COLUMNS}`);
    return row === undefined
      ? ({ ok: false, code: "version_conflict" } as const)
      : ({ ok: true, value: stored(row) } as const);
  });
}

/** The most versions `readIntakeHistory` reads (the newest). */
export const MAX_INTAKE_VERSIONS = 200;

/** A intake's latest saved versions, oldest first (empty for another organization's). */
export async function readIntakeHistory(
  db: Queryable,
  organizationId: OrganizationId,
  intakeId: string,
): Promise<readonly StoredIntakeVersion[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(intakeId)) return Object.freeze([]);
  const rows = await db.rows<{
    version: number;
    definition: unknown;
    saved_by: string;
    saved_at: string;
  }>(sql`
    SELECT version, definition, saved_by::text AS saved_by,
           to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.intake_versions
    WHERE organization_id = ${organizationId}::uuid AND intake_id = ${intakeId}::uuid
    ORDER BY version DESC
    LIMIT ${MAX_INTAKE_VERSIONS}::integer`);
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

/** The intakes naming `recordId`, oldest first. */
export async function intakesOfRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredIntake[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<IntakeRow>(sql`
    SELECT ${COLUMNS} FROM public.intakes d
    WHERE d.organization_id = ${organizationId}::uuid
      AND EXISTS (SELECT 1 FROM public.intake_records x
                  WHERE x.organization_id = d.organization_id AND x.intake_id = d.id
                    AND x.record_id = ${recordId}::uuid)
    ORDER BY d.created_at, d.id`);
  return Object.freeze(rows.map(stored));
}

/** How many intakes the organization has. */
export async function countIntakes(db: Queryable, organizationId: OrganizationId): Promise<number> {
  if (!isOrganizationId(organizationId)) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.intakes
    WHERE organization_id = ${organizationId}::uuid`);
  return row?.n ?? 0;
}
