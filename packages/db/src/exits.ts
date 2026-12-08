/**
 * Stored exits (T-168b1, D-354): the rows of `0392_exits.sql`. Core
 * checks every exit (exits.ts: `validateExit`); who may do what is
 * the service's (packages/service `exits.ts`). These functions only read
 * and write, each in the caller's transaction, always within one
 * organization.
 *
 * - `readExits` reads the exits of some sites (at most `MAX_EXITS`,
 *   oldest first); `readExit` one.
 * - `insertExit` and `updateExit` (expected version) save one, in a
 *   savepoint; a number already used is `duplicate_number`; a record
 *   or exit missing is `missing_record`.
 * - `readExitHistory` reads one's saved versions, oldest first;
 *   `exitsOfRecord` the exits naming a record.
 * - Loaded on demand (`@oculus/db/on-demand`, S-188's start-up budget).
 *
 * STAFF ONLY: donor data; nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, type OrganizationId, type RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most exits one organization's list reads. */
export const MAX_EXITS = 10_000;

/** What this module needs of core's Exit (core's own entry point isn't one db reads). */
interface Exit {
  readonly id: string;
  readonly organizationId: string;
  readonly siteId: string;
}

/** A stored exit: its core definition and its row's bookkeeping. */
export interface StoredExit {
  readonly definition: unknown;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

/** One saved version of an exit. */
export interface StoredExitVersion {
  readonly version: number;
  readonly definition: unknown;
  readonly savedBy: string;
  readonly savedAt: string;
}

export type ExitSaveOutcome =
  | { readonly ok: true; readonly value: StoredExit }
  | {
      readonly ok: false;
      readonly code:
        "version_conflict" | "duplicate_number" | "missing_record" | "retry" | "refused";
      /** The database's constraint, for `refused`. */
      readonly constraint?: string;
    };

interface ExitRow {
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

function stored(row: ExitRow): StoredExit {
  return Object.freeze({
    definition: row.definition,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  });
}

/** The guard's own refusals (0392), by their constraint names. */
const GUARD_CONSTRAINTS = new Set(["exits_identity_fixed"]);

/**
 * Runs a write in a savepoint of the caller's transaction, so a refusal by
 * the database (a duplicate number, a step the guard refuses) leaves the
 * transaction usable and the service can answer it.
 */
async function saved(
  db: Queryable,
  write: () => Promise<ExitSaveOutcome>,
): Promise<ExitSaveOutcome> {
  await db.execute(sql`SAVEPOINT oculus_exit`);
  try {
    const result = await write();
    await db.execute(sql`RELEASE SAVEPOINT oculus_exit`);
    return result;
  } catch (error) {
    try {
      await db.execute(sql`ROLLBACK TO SAVEPOINT oculus_exit`);
      await db.execute(sql`RELEASE SAVEPOINT oculus_exit`);
    } catch {
      throw new Error("Rolling back an exit write failed.", { cause: error });
    }
    return refusedSave(error);
  }
}

function refusedSave(error: unknown): ExitSaveOutcome {
  if (typeof error === "object" && error !== null) {
    const e = error as { code?: unknown; constraint?: unknown };
    if (e.code === "23505" && e.constraint === "exits_number_unique") {
      return { ok: false, code: "duplicate_number" };
    }
    // A record named deleted meanwhile (the foreign keys).
    if (e.code === "23503") return { ok: false, code: "missing_record" };
    // Two saves naming the same records at once: try again.
    if (e.code === "40P01" || e.code === "40001") return { ok: false, code: "retry" };
    if (e.constraint === "exits_version_step") return { ok: false, code: "version_conflict" };
    if (typeof e.constraint === "string" && GUARD_CONSTRAINTS.has(e.constraint)) {
      return { ok: false, code: "refused", constraint: e.constraint };
    }
  }
  throw error;
}

/**
 * The organization's exits received by `siteIds` ("all" for every site),
 * oldest first, at most `MAX_EXITS`.
 */
export async function readExits(
  db: Queryable,
  organizationId: OrganizationId,
  siteIds: "all" | readonly string[],
): Promise<readonly StoredExit[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  if (siteIds !== "all" && siteIds.length === 0) return Object.freeze([]);
  const rows = await db.rows<ExitRow>(sql`
    SELECT ${COLUMNS} FROM public.exits
    WHERE organization_id = ${organizationId}::uuid
      ${siteIds === "all" ? sql`` : sql`AND site_id = ANY(${[...siteIds]}::uuid[])`}
    ORDER BY created_at, id
    LIMIT ${MAX_EXITS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** One exit, or undefined (another organization's is undefined too). */
export async function readExit(
  db: Queryable,
  organizationId: OrganizationId,
  exitId: string,
): Promise<StoredExit | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(exitId)) return undefined;
  const [row] = await db.rows<ExitRow>(sql`
    SELECT ${COLUMNS} FROM public.exits
    WHERE organization_id = ${organizationId}::uuid AND id = ${exitId}::uuid`);
  return row === undefined ? undefined : stored(row);
}

/** Saves a new (proposed) exit. */
export async function insertExit(
  db: Queryable,
  exit: Exit,
  numberKey: string,
  userId: string,
): Promise<ExitSaveOutcome> {
  return saved(db, async () => {
    const [row] = await db.rows<ExitRow>(sql`
        INSERT INTO public.exits
          (organization_id, id, site_id, definition, number_key, created_by, updated_by)
        VALUES (${exit.organizationId}::uuid, ${exit.id}::uuid, ${exit.siteId}::uuid,
                ${JSON.stringify(exit)}::jsonb, ${numberKey}, ${userId}::uuid,
                ${userId}::uuid)
        RETURNING ${COLUMNS}`);
    if (row === undefined) throw new Error("the exit was not saved");
    return { ok: true as const, value: stored(row) };
  });
}

/** Replaces the exit's definition if its version is still `expectedVersion`. */
export async function updateExit(
  db: Queryable,
  exit: Exit,
  numberKey: string,
  userId: string,
  expectedVersion: number,
): Promise<ExitSaveOutcome> {
  return saved(db, async () => {
    const [row] = await db.rows<ExitRow>(sql`
        UPDATE public.exits
        SET definition = ${JSON.stringify(exit)}::jsonb, number_key = ${numberKey},
            site_id = ${exit.siteId}::uuid,
            version = version + 1, updated_by = ${userId}::uuid
        WHERE organization_id = ${exit.organizationId}::uuid
          AND id = ${exit.id}::uuid AND version = ${expectedVersion}
        RETURNING ${COLUMNS}`);
    return row === undefined
      ? ({ ok: false, code: "version_conflict" } as const)
      : ({ ok: true, value: stored(row) } as const);
  });
}

/** The most versions `readExitHistory` reads (the newest). */
export const MAX_EXIT_VERSIONS = 200;

/** An exit's latest saved versions, oldest first (empty for another organization's). */
export async function readExitHistory(
  db: Queryable,
  organizationId: OrganizationId,
  exitId: string,
): Promise<readonly StoredExitVersion[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(exitId)) return Object.freeze([]);
  const rows = await db.rows<{
    version: number;
    definition: unknown;
    saved_by: string;
    saved_at: string;
  }>(sql`
    SELECT version, definition, saved_by::text AS saved_by,
           to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.exit_versions
    WHERE organization_id = ${organizationId}::uuid AND exit_id = ${exitId}::uuid
    ORDER BY version DESC
    LIMIT ${MAX_EXIT_VERSIONS}::integer`);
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

/** The exits naming `recordId`, oldest first. */
export async function exitsOfRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredExit[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<ExitRow>(sql`
    SELECT ${COLUMNS} FROM public.exits d
    WHERE d.organization_id = ${organizationId}::uuid
      AND EXISTS (SELECT 1 FROM public.exit_records x
                  WHERE x.organization_id = d.organization_id AND x.exit_id = d.id
                    AND x.record_id = ${recordId}::uuid)
    ORDER BY d.created_at, d.id`);
  return Object.freeze(rows.map(stored));
}

/** How many exits the organization has. */
export async function countExits(db: Queryable, organizationId: OrganizationId): Promise<number> {
  if (!isOrganizationId(organizationId)) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.exits
    WHERE organization_id = ${organizationId}::uuid`);
  return row?.n ?? 0;
}
