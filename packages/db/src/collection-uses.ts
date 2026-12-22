/**
 * Uses of the collection in storage (S-616, D-649; migration 0645). Nothing
 * here decides who may do what: the service does, after core's checks
 * (`@oculus/core/collection-use`). Every read names one organization and one
 * site. Loaded through `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most uses one listing reads (a year of a busy reading room). */
export const MAX_USES_LISTED = 2_000;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export interface CollectionUseFields {
  readonly kind: string;
  readonly status: string;
  readonly date: string;
  readonly summary: string;
  readonly peopleIds: readonly string[];
  readonly objectIds: readonly string[];
  readonly visitors: number;
  readonly rulesAccepted: boolean;
}

export interface StoredCollectionUse extends CollectionUseFields {
  readonly id: string;
  readonly siteId: string;
  readonly fromRequestId: string | null;
  readonly version: number;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly changedBy: string;
  readonly changedAt: string;
}

interface Row {
  id: string;
  site_id: string;
  kind: string;
  status: string;
  used_on: string;
  summary: string;
  people: string[];
  objects: string[];
  visitors: number;
  rules_accepted: boolean;
  from_submission_id: string | null;
  version: number;
  recorded_by: string;
  recorded_at: string;
  changed_by: string;
  changed_at: string;
}

const COLUMNS = sql`id::text AS id, site_id::text AS site_id, kind, status,
  to_char(used_on, 'YYYY-MM-DD') AS used_on, summary,
  people::text[] AS people, objects::text[] AS objects, visitors, rules_accepted,
  from_submission_id::text AS from_submission_id, version,
  recorded_by::text AS recorded_by, to_char(recorded_at AT TIME ZONE 'UTC', ${ISO}) AS recorded_at,
  changed_by::text AS changed_by, to_char(changed_at AT TIME ZONE 'UTC', ${ISO}) AS changed_at`;

function stored(row: Row): StoredCollectionUse {
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    kind: row.kind,
    status: row.status,
    date: row.used_on,
    summary: row.summary,
    peopleIds: Object.freeze([...row.people]),
    objectIds: Object.freeze([...row.objects]),
    visitors: row.visitors,
    rulesAccepted: row.rules_accepted,
    fromRequestId: row.from_submission_id,
    version: row.version,
    recordedBy: row.recorded_by,
    recordedAt: row.recorded_at,
    changedBy: row.changed_by,
    changedAt: row.changed_at,
  });
}

function check(organizationId: OrganizationId, ...ids: string[]): void {
  if (!isOrganizationId(organizationId) || !ids.every((id) => isRecordId(id))) {
    throw new TypeError("not an ID");
  }
}

/**
 * Stores a new use (already checked by core and the service). A request
 * becomes one use at most: the service looks first, under the request's row
 * lock; the unique index is the last line (it throws).
 */
export async function insertCollectionUse(
  db: Queryable,
  use: CollectionUseFields & {
    readonly id: string;
    readonly organizationId: OrganizationId;
    readonly siteId: string;
    readonly fromRequestId?: string;
  },
  actor: string,
): Promise<StoredCollectionUse> {
  check(use.organizationId, use.id, use.siteId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  if (use.fromRequestId !== undefined && !isRecordId(use.fromRequestId)) {
    throw new TypeError("not an ID");
  }
  const [row] = await db.rows<Row>(sql`
      INSERT INTO public.collection_uses (organization_id, id, site_id, kind, status, used_on,
        summary, people, objects, visitors, rules_accepted, from_submission_id,
        recorded_by, changed_by)
      VALUES (${use.organizationId}::uuid, ${use.id}::uuid, ${use.siteId}::uuid, ${use.kind},
        ${use.status}, ${use.date}::date, ${use.summary}, ${[...use.peopleIds]}::uuid[],
        ${[...use.objectIds]}::uuid[], ${use.visitors}::integer, ${use.rulesAccepted},
        ${use.fromRequestId ?? null}::uuid, ${actor}::uuid, ${actor}::uuid)
      RETURNING ${COLUMNS}`);
  if (row === undefined) throw new Error("the use was not saved");
  return stored(row);
}

/**
 * Changes a use if it is still at `expectedVersion`; `undefined` when it is
 * missing (or another site's) or someone changed it meanwhile.
 */
export async function updateCollectionUse(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  useId: string,
  expectedVersion: number,
  fields: CollectionUseFields,
  actor: string,
): Promise<StoredCollectionUse | undefined> {
  check(organizationId, siteId, useId);
  if (!isUserId(actor) || !Number.isSafeInteger(expectedVersion)) throw new TypeError("not an ID");
  const [row] = await db.rows<Row>(sql`
    UPDATE public.collection_uses
    SET kind = ${fields.kind}, status = ${fields.status}, used_on = ${fields.date}::date,
        summary = ${fields.summary}, people = ${[...fields.peopleIds]}::uuid[],
        objects = ${[...fields.objectIds]}::uuid[], visitors = ${fields.visitors}::integer,
        rules_accepted = ${fields.rulesAccepted}, version = version + 1,
        changed_by = ${actor}::uuid
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${useId}::uuid AND version = ${expectedVersion}::integer
    RETURNING ${COLUMNS}`);
  return row === undefined ? undefined : stored(row);
}

/** One of a site's uses, or `undefined`. */
export async function readCollectionUse(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  useId: string,
): Promise<StoredCollectionUse | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(siteId) || !isRecordId(useId)) {
    return undefined;
  }
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.collection_uses
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${useId}::uuid`);
  return row === undefined ? undefined : stored(row);
}

/**
 * A site's uses from `from` to `to` (days, both included), by day then ID,
 * at most `MAX_USES_LISTED` (`more` says there were others).
 */
export async function listCollectionUses(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  range: { readonly from: string; readonly to: string },
): Promise<{ readonly uses: readonly StoredCollectionUse[]; readonly more: boolean }> {
  if (!isOrganizationId(organizationId) || !isRecordId(siteId)) {
    return Object.freeze({ uses: Object.freeze([]), more: false });
  }
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.collection_uses
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND used_on BETWEEN ${range.from}::date AND ${range.to}::date
    ORDER BY used_on, id
    LIMIT ${MAX_USES_LISTED + 1}::integer`);
  return Object.freeze({
    uses: Object.freeze(rows.slice(0, MAX_USES_LISTED).map(stored)),
    more: rows.length > MAX_USES_LISTED,
  });
}

/** The use a request (a public submission) became, if any. */
export async function useOfRequest(
  db: Queryable,
  organizationId: OrganizationId,
  submissionId: string,
): Promise<string | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(submissionId)) return undefined;
  const [row] = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.collection_uses
    WHERE organization_id = ${organizationId}::uuid
      AND from_submission_id = ${submissionId}::uuid`);
  return row?.id;
}

/** One finished use's numbers, for the yearly counts (core's `yearlyCounts`). */
export interface CountedUse {
  readonly id: string;
  readonly kind: string;
  readonly date: string;
  readonly visitors: number;
  readonly objectIds: readonly string[];
}

/**
 * Every finished (`done`) use of the site, oldest first: only what the
 * yearly counts need (no summary, no people). At most 100,000.
 */
export async function readDoneCollectionUses(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<readonly CountedUse[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(siteId)) return Object.freeze([]);
  const rows = await db.rows<{
    id: string;
    kind: string;
    used_on: string;
    visitors: number;
    objects: string[];
  }>(sql`
    SELECT id::text AS id, kind, to_char(used_on, 'YYYY-MM-DD') AS used_on, visitors,
           objects::text[] AS objects
    FROM public.collection_uses
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND status = 'done'
    ORDER BY used_on, id
    LIMIT 100000`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        kind: r.kind,
        date: r.used_on,
        visitors: r.visitors,
        objectIds: Object.freeze([...r.objects]),
      }),
    ),
  );
}
