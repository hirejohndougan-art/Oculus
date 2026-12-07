/**
 * Stored volunteers and their hours (T-142e, D-338): the rows of
 * `0351_volunteers.sql`. Core checks each (volunteers.ts); who may do what is
 * the service's (packages/service `volunteers.ts`). Each function works in the
 * caller's transaction, within one organization. Loaded on demand.
 *
 * STAFF ONLY: volunteers are real people; nothing here may reach a public reply.
 */
import {
  MAX_VOLUNTEER_ENTRIES,
  isOrganizationId,
  isRecordId,
  isVolunteerHoursId,
  type OrganizationId,
  type RecordId,
  type Volunteer,
  type VolunteerHours,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export interface StoredVolunteerRow {
  readonly definition: unknown;
  readonly version: number;
  readonly updatedAt: string;
}

export type VolunteerSaveOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: "version_conflict" | "missing_record" };

const COLUMNS = sql`definition, version,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

interface Row {
  definition: unknown;
  version: number;
  updated_at: string;
}

const stored = (row: Row): StoredVolunteerRow =>
  Object.freeze({ definition: row.definition, version: row.version, updatedAt: row.updated_at });

function refused<T>(error: unknown): VolunteerSaveOutcome<T> {
  if (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23503"
  ) {
    return { ok: false, code: "missing_record" };
  }
  throw error;
}

/** An agent's volunteer profile, or undefined. */
export async function readVolunteer(
  db: Queryable,
  organizationId: OrganizationId,
  agentId: RecordId,
): Promise<StoredVolunteerRow | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(agentId)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.volunteers
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${agentId}::uuid`);
  return row === undefined ? undefined : stored(row);
}

/** Makes the profile (`expectedVersion` 0) or replaces it at its version. */
export async function saveVolunteer(
  db: Queryable,
  volunteer: Volunteer,
  userId: string,
  expectedVersion: number,
): Promise<VolunteerSaveOutcome<StoredVolunteerRow>> {
  const definition = JSON.stringify(volunteer);
  try {
    const rows =
      expectedVersion === 0
        ? await db.rows<Row>(sql`
            INSERT INTO public.volunteers (organization_id, agent_id, definition, updated_by)
            VALUES (${volunteer.organizationId}::uuid, ${volunteer.agentId}::uuid,
                    ${definition}::jsonb, ${userId}::uuid)
            ON CONFLICT (organization_id, agent_id) DO NOTHING
            RETURNING ${COLUMNS}`)
        : await db.rows<Row>(sql`
            UPDATE public.volunteers
            SET definition = ${definition}::jsonb, version = version + 1,
                updated_by = ${userId}::uuid
            WHERE organization_id = ${volunteer.organizationId}::uuid
              AND agent_id = ${volunteer.agentId}::uuid AND version = ${expectedVersion}
            RETURNING ${COLUMNS}`);
    const [row] = rows;
    return row === undefined
      ? { ok: false, code: "version_conflict" }
      : { ok: true, value: stored(row) };
  } catch (error) {
    return refused(error);
  }
}

/** An agent's hours entries, newest worked first (at most `MAX_VOLUNTEER_ENTRIES`). */
export async function readVolunteerHours(
  db: Queryable,
  organizationId: OrganizationId,
  agentId: RecordId,
): Promise<readonly StoredVolunteerRow[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(agentId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.volunteer_hours
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${agentId}::uuid
    ORDER BY definition ->> 'workedOn' DESC, created_at DESC, id
    LIMIT ${MAX_VOLUNTEER_ENTRIES}::integer`);
  return Object.freeze(rows.map(stored));
}

/** An agent's hours in all (not voided), summed in the database. */
export async function volunteerHoursTotal(
  db: Queryable,
  organizationId: OrganizationId,
  agentId: RecordId,
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isRecordId(agentId)) return 0;
  const [row] = await db.rows<{ total: string | null }>(sql`
    SELECT sum((definition ->> 'hours')::numeric)::text AS total FROM public.volunteer_hours
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${agentId}::uuid
      AND NOT coalesce((definition ->> 'voided')::boolean, false)`);
  return Number(row?.total ?? "0");
}

/** One entry, or undefined (another organization's is undefined too). */
export async function readVolunteerHoursEntry(
  db: Queryable,
  organizationId: OrganizationId,
  entryId: string,
): Promise<StoredVolunteerRow | undefined> {
  if (!isOrganizationId(organizationId) || !isVolunteerHoursId(entryId)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.volunteer_hours
    WHERE organization_id = ${organizationId}::uuid AND id = ${entryId}::uuid`);
  return row === undefined ? undefined : stored(row);
}

/** Saves a new entry, or replaces one at its version. */
export async function saveVolunteerHoursEntry(
  db: Queryable,
  entry: VolunteerHours,
  userId: string,
  expectedVersion: number,
): Promise<VolunteerSaveOutcome<StoredVolunteerRow>> {
  const definition = JSON.stringify(entry);
  try {
    const rows =
      expectedVersion === 0
        ? await db.rows<Row>(sql`
            INSERT INTO public.volunteer_hours
              (organization_id, id, agent_id, event_id, definition, created_by, updated_by)
            VALUES (${entry.organizationId}::uuid, ${entry.id}::uuid, ${entry.agentId}::uuid,
                    ${entry.eventId ?? null}::uuid, ${definition}::jsonb, ${userId}::uuid,
                    ${userId}::uuid)
            RETURNING ${COLUMNS}`)
        : await db.rows<Row>(sql`
            UPDATE public.volunteer_hours
            SET definition = ${definition}::jsonb, event_id = ${entry.eventId ?? null}::uuid,
                version = version + 1, updated_by = ${userId}::uuid
            WHERE organization_id = ${entry.organizationId}::uuid AND id = ${entry.id}::uuid
              AND agent_id = ${entry.agentId}::uuid AND version = ${expectedVersion}
            RETURNING ${COLUMNS}`);
    const [row] = rows;
    return row === undefined
      ? { ok: false, code: "version_conflict" }
      : { ok: true, value: stored(row) };
  } catch (error) {
    return refused(error);
  }
}

/**
 * The organization's volunteer hours by year (not voided), and how many
 * volunteers gave them, for grant reports: summed in the database.
 */
export async function volunteerHoursByYear(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<
  readonly { readonly year: string; readonly hours: number; readonly volunteers: number }[]
> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{ year: string; hours: string; volunteers: number }>(sql`
    SELECT left(definition ->> 'workedOn', 4) AS year,
           sum((definition ->> 'hours')::numeric)::text AS hours,
           count(DISTINCT agent_id)::integer AS volunteers
    FROM public.volunteer_hours
    WHERE organization_id = ${organizationId}::uuid
      AND NOT coalesce((definition ->> 'voided')::boolean, false)
    GROUP BY 1
    ORDER BY 1 DESC
    LIMIT 200`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({ year: r.year, hours: Number(r.hours), volunteers: r.volunteers }),
    ),
  );
}
