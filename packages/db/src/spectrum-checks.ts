/**
 * What staff should look at again, and what an object is booked for (S-634,
 * D-694): treatments to look at again and valuations past their day, and
 * every use, exhibition, loan out and reading-room request naming an object
 * between two days. Read only. The service (`spectrum-checks.ts`) decides
 * what each person sees. Loaded on demand (`@oculus/db/on-demand`).
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most rows one list of either kind reads. */
export const MAX_CARE_DUE = 500;

export interface StoredTreatmentRecall {
  readonly treatmentId: string;
  readonly recordId: string;
  readonly status: string;
  readonly recallOn: string;
}

/**
 * Treatments, not cancelled, whose `recallOn` is on or before `by`, soonest
 * first, unless a newer treatment of the same record (not cancelled) was
 * proposed since: that one answers it. One more than `MAX_CARE_DUE` at most.
 */
export async function readTreatmentRecalls(
  db: Queryable,
  organizationId: OrganizationId,
  by: string,
): Promise<readonly StoredTreatmentRecall[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{
    id: string;
    record_id: string;
    status: string;
    recall_on: string;
  }>(sql`
    WITH latest AS (
      SELECT DISTINCT ON (id) id, record_id, definition,
             min(saved_at) OVER (PARTITION BY id) AS first_saved
      FROM public.conservation_treatments
      WHERE organization_id = ${organizationId}::uuid
      ORDER BY id, version DESC)
    SELECT t.id::text AS id, t.record_id::text AS record_id,
           t.definition ->> 'status' AS status, t.definition ->> 'recallOn' AS recall_on
    FROM latest t
    WHERE t.definition ->> 'status' <> 'cancelled'
      AND t.definition ->> 'recallOn' <= ${by}
      AND NOT EXISTS (
        SELECT 1 FROM latest n
        WHERE n.record_id = t.record_id AND n.id <> t.id AND n.first_saved > t.first_saved
          AND n.definition ->> 'status' <> 'cancelled')
    ORDER BY t.definition ->> 'recallOn', t.id
    LIMIT ${MAX_CARE_DUE + 1}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        treatmentId: r.id,
        recordId: r.record_id,
        status: r.status,
        recallOn: r.recall_on,
      }),
    ),
  );
}

export interface StoredRevaluation {
  readonly recordId: string;
  readonly siteId: string | null;
  readonly valuedOn: string;
  readonly revalueOn: string;
}

/**
 * Records whose current valuation (the newest by its day, then the latest
 * recorded) says to value them again on or before `by`, soonest first.
 * Behind Finances: the service keeps only the sites the person holds it for.
 */
export async function readRevaluationsDue(
  db: Queryable,
  organizationId: OrganizationId,
  by: string,
): Promise<readonly StoredRevaluation[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{
    record_id: string;
    site_id: string | null;
    valued_on: string;
    revalue_on: string;
  }>(sql`
    SELECT v.record_id::text AS record_id, r.site_id::text AS site_id,
           v.definition ->> 'valuedOn' AS valued_on, v.definition ->> 'revalueOn' AS revalue_on
    FROM (
      SELECT DISTINCT ON (record_id) record_id, definition
      FROM public.object_valuations
      WHERE organization_id = ${organizationId}::uuid
      ORDER BY record_id, definition ->> 'valuedOn' DESC, recorded_at DESC, id DESC) v
    JOIN public.records r ON r.organization_id = ${organizationId}::uuid AND r.id = v.record_id
    WHERE v.definition ->> 'revalueOn' <= ${by}
    ORDER BY v.definition ->> 'revalueOn', v.record_id
    LIMIT ${MAX_CARE_DUE + 1}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.record_id,
        siteId: r.site_id,
        valuedOn: r.valued_on,
        revalueOn: r.revalue_on,
      }),
    ),
  );
}

export interface StoredUseBooking {
  readonly id: string;
  readonly siteId: string;
  readonly kind: string;
  readonly usedOn: string;
  readonly objects: readonly string[];
}

/** Uses still asked for or booked (not done, not cancelled) on a day from `from` to `to`. */
export async function readUseBookings(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
  from: string,
  to: string,
): Promise<readonly StoredUseBooking[]> {
  const ids = recordIds.filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || ids.length === 0) return Object.freeze([]);
  const rows = await db.rows<{
    id: string;
    site_id: string;
    kind: string;
    used_on: string;
    objects: string[];
  }>(sql`
    SELECT id::text AS id, site_id::text AS site_id, kind,
           to_char(used_on, 'YYYY-MM-DD') AS used_on, objects::text[] AS objects
    FROM public.collection_uses
    WHERE organization_id = ${organizationId}::uuid AND status IN ('requested', 'booked')
      AND used_on BETWEEN ${from}::date AND ${to}::date AND objects && ${ids}::uuid[]
    ORDER BY used_on, id
    LIMIT 500`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        siteId: r.site_id,
        kind: r.kind,
        usedOn: r.used_on,
        objects: r.objects,
      }),
    ),
  );
}

/** The definitions of planned or installed exhibitions showing any of the records. */
export async function readExhibitionBookings(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
): Promise<readonly unknown[]> {
  const ids = recordIds.filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || ids.length === 0) return Object.freeze([]);
  const rows = await db.rows<{ definition: unknown }>(sql`
    SELECT e.definition FROM public.exhibitions e
    WHERE e.organization_id = ${organizationId}::uuid
      AND e.definition ->> 'status' IN ('planned', 'installed')
      AND EXISTS (SELECT 1 FROM public.exhibition_records er
                  WHERE er.organization_id = e.organization_id AND er.exhibition_id = e.id
                    AND er.role = 'object' AND er.record_id = ANY (${ids}::uuid[]))
    ORDER BY e.created_at, e.id
    LIMIT 200`);
  return Object.freeze(rows.map((r) => r.definition));
}

/** The definitions of loans out, asked for or agreed, naming any of the records. */
export async function readLoanBookings(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
): Promise<readonly unknown[]> {
  const ids = recordIds.filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || ids.length === 0) return Object.freeze([]);
  const rows = await db.rows<{ definition: unknown }>(sql`
    SELECT l.definition FROM public.loans l
    WHERE l.organization_id = ${organizationId}::uuid AND l.direction = 'out'
      AND l.definition ->> 'status' IN ('requested', 'agreed')
      AND EXISTS (SELECT 1 FROM public.loan_records lr
                  WHERE lr.organization_id = l.organization_id AND lr.loan_id = l.id
                    AND lr.record_id = ANY (${ids}::uuid[]))
    ORDER BY l.definition ->> 'beginOn', l.id
    LIMIT 500`);
  return Object.freeze(rows.map((r) => r.definition));
}

export interface StoredCheckoutBooking {
  readonly id: string;
  readonly recordId: string;
  /** The day it was asked for, or went out. */
  readonly since: string;
}

/** Reading-room requests for the records that are waiting or out now. Never who asked. */
export async function readCheckoutBookings(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
): Promise<readonly StoredCheckoutBooking[]> {
  const ids = recordIds.filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || ids.length === 0) return Object.freeze([]);
  const rows = await db.rows<{ id: string; record_id: string; since: string }>(sql`
    SELECT id::text AS id, record_id::text AS record_id, definition ->> 'requestedOn' AS since
    FROM public.reading_room_checkouts
    WHERE organization_id = ${organizationId}::uuid AND status IN ('requested', 'out')
      AND record_id = ANY (${ids}::uuid[])
    ORDER BY created_at, id
    LIMIT 500`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ id: r.id, recordId: r.record_id, since: r.since })),
  );
}
