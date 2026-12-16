/**
 * The NAGPRA switch and mark in storage (T-171b1, D-602; migration 0595).
 * Nothing here decides who may do what: the service does, after core's
 * checks (`@oculus/core/nagpra`). Loaded through `@oculus/db/on-demand`,
 * never at start-up.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isUserId,
  type OrganizationId,
  type RecordId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0595's tables, kept in roles.ts so start-up never loads this file. */
export { NAGPRA_TABLE_PRIVILEGES } from "./roles.js";

/** At most this many changes of one record's mark read back at once. */
export const MAX_NAGPRA_HISTORY = 100;

export interface StoredNagpraMark {
  readonly category: string;
  readonly note: string;
  readonly handling: string;
  readonly setBy: string;
  readonly setAt: string;
}

export interface StoredNagpraChange {
  readonly id: string;
  readonly at: string;
  readonly actor: string;
  /** The mark after the change; null when it was taken off. */
  readonly category: string | null;
  readonly note: string | null;
  readonly handling: string | null;
}

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

function orgOnly(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
}

function ids(organizationId: OrganizationId, recordId: RecordId): void {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    throw new TypeError("not an ID");
  }
}

/** Whether the organization offers the NAGPRA tools (off when never set). */
export async function readNagpraEnabled(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<boolean> {
  orgOnly(organizationId);
  const [row] = await db.rows<{ enabled: boolean }>(sql`
    SELECT enabled FROM public.organization_nagpra
    WHERE organization_id = ${organizationId}::uuid`);
  return row?.enabled === true;
}

/** Turns the organization's NAGPRA tools on or off. */
export async function writeNagpraEnabled(
  db: Queryable,
  organizationId: OrganizationId,
  enabled: boolean,
  actor: UserId,
): Promise<void> {
  orgOnly(organizationId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    INSERT INTO public.organization_nagpra (organization_id, enabled, changed_by)
    VALUES (${organizationId}::uuid, ${enabled}, ${actor}::uuid)
    ON CONFLICT (organization_id) DO UPDATE
      SET enabled = EXCLUDED.enabled, changed_by = EXCLUDED.changed_by,
          changed_at = clock_timestamp()
      WHERE public.organization_nagpra.enabled IS DISTINCT FROM EXCLUDED.enabled`);
}

/** A record's mark, or undefined when it has none. */
export async function readNagpraMark(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<StoredNagpraMark | undefined> {
  ids(organizationId, recordId);
  const [row] = await db.rows<{
    category: string;
    note: string;
    handling: string;
    set_by: string;
    set_at: string;
  }>(sql`
    SELECT category, note, handling, set_by::text AS set_by,
           to_char(set_at AT TIME ZONE 'UTC', ${ISO}) AS set_at
    FROM public.record_nagpra_marks
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({
    category: row.category,
    note: row.note,
    handling: row.handling,
    setBy: row.set_by,
    setAt: row.set_at,
  });
}

/**
 * Marks the record, changes its mark, or (`mark` null) takes it off, and
 * logs the change. Nothing is written or logged when nothing changes.
 * Returns whether something changed.
 */
export async function writeNagpraMark(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  mark: { readonly category: string; readonly note: string; readonly handling: string } | null,
  actor: UserId,
): Promise<boolean> {
  ids(organizationId, recordId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const before = await readNagpraMark(db, organizationId, recordId);
  if (mark === null) {
    if (before === undefined) return false;
    await db.execute(sql`
      DELETE FROM public.record_nagpra_marks
      WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  } else {
    if (
      before?.category === mark.category &&
      before.note === mark.note &&
      before.handling === mark.handling
    ) {
      return false;
    }
    await db.execute(sql`
      INSERT INTO public.record_nagpra_marks
        (organization_id, record_id, category, note, handling, set_by)
      VALUES (${organizationId}::uuid, ${recordId}::uuid, ${mark.category}, ${mark.note},
              ${mark.handling}, ${actor}::uuid)
      ON CONFLICT (organization_id, record_id) DO UPDATE
        SET category = EXCLUDED.category, note = EXCLUDED.note,
            handling = EXCLUDED.handling, set_by = EXCLUDED.set_by,
            set_at = clock_timestamp()`);
  }
  await db.execute(sql`
    INSERT INTO public.record_nagpra_events
      (organization_id, id, record_id, category, note, handling, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${recordId}::uuid,
            ${mark?.category ?? null}, ${mark?.note ?? null}, ${mark?.handling ?? null},
            ${actor}::uuid)`);
  return true;
}

/** The changes of a record's mark, newest first, at most `MAX_NAGPRA_HISTORY`. */
export async function readNagpraHistory(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredNagpraChange[]> {
  ids(organizationId, recordId);
  const rows = await db.rows<{
    id: string;
    at: string;
    actor: string;
    category: string | null;
    note: string | null;
    handling: string | null;
  }>(sql`
    SELECT id::text AS id, to_char(occurred_at AT TIME ZONE 'UTC', ${ISO}) AS at,
           actor_id::text AS actor, category, note, handling
    FROM public.record_nagpra_events
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY occurred_at DESC, id DESC
    LIMIT ${MAX_NAGPRA_HISTORY}`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}
