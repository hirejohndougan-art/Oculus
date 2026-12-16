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

// ---------------------------------------------------------------------------
// Consents (T-171b2, D-603; migration 0602)

/** At most this many consents of one record read back at once. */
export const MAX_NAGPRA_CONSENTS = 200;

export interface StoredNagpraConsent {
  readonly id: string;
  readonly parties: readonly string[];
  readonly givenOn: string;
  readonly uses: readonly string[];
  readonly conditions: string;
  readonly endsOn: string | null;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly withdrawnAt: string | null;
  readonly withdrawnBy: string | null;
  readonly withdrawnReason: string | null;
}

/** A record's consents, newest given first, at most `MAX_NAGPRA_CONSENTS`. */
export async function readNagpraConsents(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredNagpraConsent[]> {
  ids(organizationId, recordId);
  const rows = await db.rows<{
    id: string;
    parties: string[];
    given_on: string;
    uses: string[];
    conditions: string;
    ends_on: string | null;
    recorded_by: string;
    recorded_at: string;
    withdrawn_at: string | null;
    withdrawn_by: string | null;
    withdrawn_reason: string | null;
  }>(sql`
    SELECT id::text AS id, parties, to_char(given_on, 'YYYY-MM-DD') AS given_on, uses,
           conditions, to_char(ends_on, 'YYYY-MM-DD') AS ends_on,
           recorded_by::text AS recorded_by,
           to_char(recorded_at AT TIME ZONE 'UTC', ${ISO}) AS recorded_at,
           to_char(withdrawn_at AT TIME ZONE 'UTC', ${ISO}) AS withdrawn_at,
           withdrawn_by::text AS withdrawn_by, withdrawn_reason
    FROM public.record_nagpra_consents
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY given_on DESC, recorded_at DESC, id DESC
    LIMIT ${MAX_NAGPRA_CONSENTS}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        parties: Object.freeze([...r.parties]),
        givenOn: r.given_on,
        uses: Object.freeze([...r.uses]),
        conditions: r.conditions,
        endsOn: r.ends_on,
        recordedBy: r.recorded_by,
        recordedAt: r.recorded_at,
        withdrawnAt: r.withdrawn_at,
        withdrawnBy: r.withdrawn_by,
        withdrawnReason: r.withdrawn_reason,
      }),
    ),
  );
}

/** How many consents a record has (withdrawn ones too). */
export async function countNagpraConsents(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<number> {
  ids(organizationId, recordId);
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.record_nagpra_consents
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  return row?.n ?? 0;
}

/** Records a consent (checked by core's `validateNagpraConsent`); returns its ID. */
export async function insertNagpraConsent(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  consent: {
    readonly parties: readonly string[];
    readonly givenOn: string;
    readonly uses: readonly string[];
    readonly conditions: string;
    readonly endsOn: string | null;
  },
  actor: UserId,
): Promise<string> {
  ids(organizationId, recordId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const id = randomUUID();
  await db.execute(sql`
    INSERT INTO public.record_nagpra_consents
      (organization_id, id, record_id, parties, given_on, uses, conditions, ends_on, recorded_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${recordId}::uuid,
            ${[...consent.parties]}::text[], ${consent.givenOn}::date, ${[...consent.uses]}::text[],
            ${consent.conditions}, ${consent.endsOn}::date, ${actor}::uuid)`);
  return id;
}

/**
 * Withdraws a record's consent, once. Returns false when there is no such
 * consent of that record, or it was withdrawn already.
 */
export async function withdrawNagpraConsent(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  consentId: string,
  reason: string,
  actor: UserId,
): Promise<boolean> {
  ids(organizationId, recordId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const rows = await db.rows<{ id: string }>(sql`
    UPDATE public.record_nagpra_consents
    SET withdrawn_at = clock_timestamp(), withdrawn_by = ${actor}::uuid,
        withdrawn_reason = ${reason}
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
      AND id = ${consentId}::uuid AND withdrawn_at IS NULL
    RETURNING id::text AS id`);
  return rows.length === 1;
}

/**
 * Of `recordIds`, those marked possibly NAGPRA-related (a scan: the record it
 * shows, as 0595's `record_nagpra_hides`) with no consent in force on `day`
 * (`YYYY-MM-DD`) allowing `use`: the ones a use must refuse. A record with no
 * mark needs no consent. The records (and the ones the scans show) are
 * locked `FOR SHARE` first, so a consent withdrawn or a mark set at the
 * same time (both lock the record) is waited for and seen.
 */
export async function nagpraConsentMissing(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly RecordId[],
  use: string,
  day: string,
): Promise<readonly RecordId[]> {
  orgOnly(organizationId);
  const wanted = [...new Set(recordIds)];
  if (wanted.length === 0) return [];
  if (!wanted.every(isRecordId)) throw new TypeError("not an ID");
  await db.rows(sql`
    SELECT 1 FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND (r.id = ANY (${wanted}::uuid[])
           OR r.id IN (SELECT s.represents_id FROM public.records s
                       WHERE s.organization_id = ${organizationId}::uuid
                         AND s.id = ANY (${wanted}::uuid[]) AND s.kind = 'digital_asset'))
    ORDER BY r.id
    FOR SHARE OF r`);
  const rows = await db.rows<{ record_id: RecordId }>(sql`
    SELECT DISTINCT r.id::text AS record_id
    FROM public.records r
    JOIN public.record_nagpra_marks m
      ON m.organization_id = r.organization_id
     AND (m.record_id = r.id OR (r.kind = 'digital_asset' AND m.record_id = r.represents_id))
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.id = ANY (${wanted}::uuid[])
      AND NOT EXISTS (
        SELECT 1 FROM public.record_nagpra_consents c
        WHERE c.organization_id = m.organization_id AND c.record_id = m.record_id
          AND c.withdrawn_at IS NULL AND ${use} = ANY (c.uses)
          AND c.given_on <= ${day}::date
          AND (c.ends_on IS NULL OR c.ends_on >= ${day}::date))`);
  const missing = new Set(rows.map((r) => r.record_id));
  return Object.freeze(wanted.filter((id) => missing.has(id)));
}
