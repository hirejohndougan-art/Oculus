/**
 * Stored collection management events (T-159a, D-331): the rows of
 * `0330_collection_events.sql`. Core checks every event
 * (collection-events.ts: `validateCollectionEvent`); who may do what is the
 * service's (packages/service `collection-events.ts`). Insert only; every
 * read names one organization.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import {
  isOrganizationId,
  isRecordId,
  type CollectionEvent,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's privileges (roles.ts): events are only ever added. */
export const COLLECTION_EVENT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({ collection_events: ["INSERT"] });

/** The most events one record's list reads (the newest). */
export const MAX_RECORD_EVENTS = 1_000;

export interface StoredCollectionEvent {
  readonly definition: unknown;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

interface Row {
  definition: unknown;
  recorded_by: string;
  recorded_at: string;
}

const COLUMNS = sql`definition, recorded_by::text AS recorded_by,
  to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at`;

function stored(row: Row): StoredCollectionEvent {
  return Object.freeze({
    definition: row.definition,
    recordedBy: row.recorded_by,
    recordedAt: row.recorded_at,
  });
}

/** Writes one event; a record or agent deleted meanwhile is `missing_record`. */
export async function insertCollectionEvent(
  db: Queryable,
  event: CollectionEvent,
  userId: string,
): Promise<
  | { readonly ok: true; readonly value: StoredCollectionEvent }
  | { readonly ok: false; readonly code: "missing_record" }
> {
  try {
    const [row] = await db.rows<Row>(sql`
      INSERT INTO public.collection_events (organization_id, id, definition, recorded_by)
      VALUES (${event.organizationId}::uuid, ${event.id}::uuid, ${JSON.stringify(event)}::jsonb,
              ${userId}::uuid)
      RETURNING ${COLUMNS}`);
    if (row === undefined) throw new Error("the event was not saved");
    return { ok: true, value: stored(row) };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "23503"
    ) {
      return { ok: false, code: "missing_record" };
    }
    throw error;
  }
}

/** A record's events, newest happening first (at most `MAX_RECORD_EVENTS`). */
export async function readCollectionEvents(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredCollectionEvent[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.collection_events
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY definition ->> 'on' DESC, recorded_at DESC, id
    LIMIT ${MAX_RECORD_EVENTS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** One event, or undefined (another organization's too). */
export async function readCollectionEvent(
  db: Queryable,
  organizationId: OrganizationId,
  eventId: string,
): Promise<StoredCollectionEvent | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(eventId)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.collection_events
    WHERE organization_id = ${organizationId}::uuid AND id = ${eventId}::uuid`);
  return row === undefined ? undefined : stored(row);
}

/** Whether events name the record, as the record they happened to or as who did them (record deletion). */
export async function collectionEventUses(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<{ readonly events: boolean; readonly agent: boolean }> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    return { events: false, agent: false };
  }
  const [row] = await db.rows<{ events: boolean; agent: boolean }>(sql`
    SELECT
      EXISTS (SELECT 1 FROM public.collection_events
              WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid)
        AS events,
      EXISTS (SELECT 1 FROM public.collection_events
              WHERE organization_id = ${organizationId}::uuid AND agent_id = ${recordId}::uuid)
        AS agent`);
  return { events: row?.events === true, agent: row?.agent === true };
}
