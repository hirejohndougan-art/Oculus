/**
 * Stored reading-room researchers, their visits and the change log (T-198a,
 * D-344): the rows of `0355_researchers.sql`. Core checks every researcher
 * and visit (`@oculus/core/researchers`); who may do what is the service's
 * (packages/service `researchers.ts`). Every read and write names one
 * organization. Its own entry point (`@oculus/db/researchers`), loaded only
 * by the service's on-demand module (D-273).
 *
 * STAFF ONLY: private data about real people. Nothing here may reach a
 * public reply.
 */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export interface StoredResearcher {
  readonly definition: unknown;
  readonly siteId: string;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

export interface StoredResearcherVisit {
  readonly definition: unknown;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

export type ResearcherEventKind =
  | "created"
  | "changed"
  | "deleted"
  | "visit_added"
  | "visit_removed"
  | "requested"
  | "checked_out"
  | "returned"
  | "request_cancelled";

export interface StoredResearcherEvent {
  readonly kind: ResearcherEventKind;
  readonly siteId: string;
  readonly actor: string;
  readonly at: string;
}

interface ResearcherRow {
  definition: unknown;
  site_id: string;
  version: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
}

const RESEARCHER_COLUMNS = sql`definition, site_id::text AS site_id, version,
  created_by::text AS created_by, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
  updated_by::text AS updated_by, to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

function researcherOf(row: ResearcherRow): StoredResearcher {
  return Object.freeze({
    definition: row.definition,
    siteId: row.site_id,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  });
}

/** Researchers of the organization on `sites` (every site for "all"), by name, at most `limit`. */
export async function listResearchers(
  db: Queryable,
  organizationId: string,
  sites: "all" | readonly string[],
  limit: number,
): Promise<readonly StoredResearcher[]> {
  if (!isId(organizationId)) return Object.freeze([]);
  if (sites !== "all" && (sites.length === 0 || !sites.every(isId))) return Object.freeze([]);
  const where = sites === "all" ? sql`` : sql`AND site_id = ANY (${sites}::uuid[])`;
  const rows = await db.rows<ResearcherRow>(sql`
    SELECT ${RESEARCHER_COLUMNS} FROM public.researchers
    WHERE organization_id = ${organizationId}::uuid ${where}
    ORDER BY lower(definition ->> 'name'), id
    LIMIT ${limit}::integer`);
  return Object.freeze(rows.map(researcherOf));
}

/** One researcher, or undefined (another organization's too); `lock` takes it FOR UPDATE. */
export async function readResearcher(
  db: Queryable,
  organizationId: string,
  researcherId: string,
  lock = false,
): Promise<StoredResearcher | undefined> {
  if (!isId(organizationId) || !isId(researcherId)) return undefined;
  const [row] = await db.rows<ResearcherRow>(sql`
    SELECT ${RESEARCHER_COLUMNS} FROM public.researchers
    WHERE organization_id = ${organizationId}::uuid AND id = ${researcherId}::uuid
    ${lock ? sql`FOR UPDATE` : sql``}`);
  return row === undefined ? undefined : researcherOf(row);
}

/** The names of these researchers of the organization, by ID, in one query (S-1953). */
export async function researcherNames(
  db: Queryable,
  organizationId: string,
  researcherIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const ids = [...new Set(researcherIds)].filter(isId);
  if (!isId(organizationId) || ids.length === 0) return new Map();
  const rows = await db.rows<{ id: string; name: string }>(sql`
    SELECT id::text AS id, definition ->> 'name' AS name FROM public.researchers
    WHERE organization_id = ${organizationId}::uuid AND id = ANY (${ids}::uuid[])`);
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Writes a new researcher (core-checked `definition`). */
export async function insertResearcher(
  db: Queryable,
  researcher: { readonly id: string; readonly organizationId: string },
  userId: string,
): Promise<StoredResearcher> {
  const [row] = await db.rows<ResearcherRow>(sql`
    INSERT INTO public.researchers (organization_id, id, definition, created_by, updated_by)
    VALUES (${researcher.organizationId}::uuid, ${researcher.id}::uuid,
            ${JSON.stringify(researcher)}::jsonb, ${userId}::uuid, ${userId}::uuid)
    RETURNING ${RESEARCHER_COLUMNS}`);
  if (row === undefined) throw new Error("the researcher was not saved");
  return researcherOf(row);
}

/** Replaces a researcher at `expectedVersion`; undefined when it moved on or is gone. */
export async function updateResearcher(
  db: Queryable,
  researcher: { readonly id: string; readonly organizationId: string },
  expectedVersion: number,
  userId: string,
): Promise<StoredResearcher | undefined> {
  const [row] = await db.rows<ResearcherRow>(sql`
    UPDATE public.researchers
    SET definition = ${JSON.stringify(researcher)}::jsonb, updated_by = ${userId}::uuid
    WHERE organization_id = ${researcher.organizationId}::uuid AND id = ${researcher.id}::uuid
      AND version = ${expectedVersion}::integer
    RETURNING ${RESEARCHER_COLUMNS}`);
  return row === undefined ? undefined : researcherOf(row);
}

/** Deletes a researcher and their visits; whether there was one. */
export async function deleteResearcher(
  db: Queryable,
  organizationId: string,
  researcherId: string,
): Promise<boolean> {
  if (!isId(organizationId) || !isId(researcherId)) return false;
  const rows = await db.rows<{ id: string }>(sql`
    DELETE FROM public.researchers
    WHERE organization_id = ${organizationId}::uuid AND id = ${researcherId}::uuid
    RETURNING id::text AS id`);
  return rows.length > 0;
}

interface VisitRow {
  definition: unknown;
  recorded_by: string;
  recorded_at: string;
}

const VISIT_COLUMNS = sql`definition, recorded_by::text AS recorded_by,
  to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at`;

function visitOf(row: VisitRow): StoredResearcherVisit {
  return Object.freeze({
    definition: row.definition,
    recordedBy: row.recorded_by,
    recordedAt: row.recorded_at,
  });
}

/** A researcher's visits, the latest day first, at most `limit`. */
export async function listResearcherVisits(
  db: Queryable,
  organizationId: string,
  researcherId: string,
  limit: number,
): Promise<readonly StoredResearcherVisit[]> {
  if (!isId(organizationId) || !isId(researcherId)) return Object.freeze([]);
  const rows = await db.rows<VisitRow>(sql`
    SELECT ${VISIT_COLUMNS} FROM public.researcher_visits
    WHERE organization_id = ${organizationId}::uuid AND researcher_id = ${researcherId}::uuid
    ORDER BY definition ->> 'on' DESC, recorded_at DESC, id
    LIMIT ${limit}::integer`);
  return Object.freeze(rows.map(visitOf));
}

/** One visit, or undefined. */
export async function readResearcherVisit(
  db: Queryable,
  organizationId: string,
  visitId: string,
): Promise<StoredResearcherVisit | undefined> {
  if (!isId(organizationId) || !isId(visitId)) return undefined;
  const [row] = await db.rows<VisitRow>(sql`
    SELECT ${VISIT_COLUMNS} FROM public.researcher_visits
    WHERE organization_id = ${organizationId}::uuid AND id = ${visitId}::uuid`);
  return row === undefined ? undefined : visitOf(row);
}

/** Writes a visit (core-checked). */
export async function insertResearcherVisit(
  db: Queryable,
  visit: { readonly id: string; readonly organizationId: string },
  userId: string,
): Promise<StoredResearcherVisit> {
  const [row] = await db.rows<VisitRow>(sql`
    INSERT INTO public.researcher_visits (organization_id, id, definition, recorded_by)
    VALUES (${visit.organizationId}::uuid, ${visit.id}::uuid, ${JSON.stringify(visit)}::jsonb,
            ${userId}::uuid)
    RETURNING ${VISIT_COLUMNS}`);
  if (row === undefined) throw new Error("the visit was not saved");
  return visitOf(row);
}

/** Removes a visit; whether there was one. */
export async function deleteResearcherVisit(
  db: Queryable,
  organizationId: string,
  visitId: string,
): Promise<boolean> {
  if (!isId(organizationId) || !isId(visitId)) return false;
  const rows = await db.rows<{ id: string }>(sql`
    DELETE FROM public.researcher_visits
    WHERE organization_id = ${organizationId}::uuid AND id = ${visitId}::uuid
    RETURNING id::text AS id`);
  return rows.length > 0;
}

/** Writes one change-log entry (it names no one but the staff member, D-344). */
export async function insertResearcherEvent(
  db: Queryable,
  event: {
    readonly organizationId: string;
    readonly researcherId: string;
    readonly siteId: string;
    readonly kind: ResearcherEventKind;
    readonly actor: string;
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.researcher_events (organization_id, researcher_id, site_id, kind, actor)
    VALUES (${event.organizationId}::uuid, ${event.researcherId}::uuid, ${event.siteId}::uuid,
            ${event.kind}, ${event.actor}::uuid)`);
}

/** A researcher's change log, oldest first, at most `limit`. */
export async function listResearcherEvents(
  db: Queryable,
  organizationId: string,
  researcherId: string,
  limit: number,
): Promise<readonly StoredResearcherEvent[]> {
  if (!isId(organizationId) || !isId(researcherId)) return Object.freeze([]);
  const rows = await db.rows<{
    kind: ResearcherEventKind;
    site_id: string;
    actor: string;
    at: string;
  }>(sql`
    SELECT kind, site_id::text AS site_id, actor::text AS actor, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM public.researcher_events
    WHERE organization_id = ${organizationId}::uuid AND researcher_id = ${researcherId}::uuid
    ORDER BY at, id
    LIMIT ${limit}::integer`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ kind: r.kind, siteId: r.site_id, actor: r.actor, at: r.at })),
  );
}

// ---------------------------------------------------------------------------
// Requests and checkouts (T-198b, D-352; migration 0381)

export type StoredCheckoutStatus = "requested" | "out" | "returned" | "cancelled";

export interface StoredCheckout {
  readonly definition: unknown;
  readonly status: StoredCheckoutStatus;
  readonly outAt: string | null;
  readonly returnedAt: string | null;
  readonly cancelledAt: string | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

interface CheckoutRow {
  definition: unknown;
  status: StoredCheckoutStatus;
  out_at: string | null;
  returned_at: string | null;
  cancelled_at: string | null;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
}

const CHECKOUT_COLUMNS = sql`definition, status,
  to_char(out_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS out_at,
  to_char(returned_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS returned_at,
  to_char(cancelled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS cancelled_at,
  created_by::text AS created_by, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
  updated_by::text AS updated_by, to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

function checkoutOf(row: CheckoutRow): StoredCheckout {
  return Object.freeze({
    definition: row.definition,
    status: row.status,
    outAt: row.out_at,
    returnedAt: row.returned_at,
    cancelledAt: row.cancelled_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  });
}

/** Writes a new request (core-checked); it starts as requested. */
export async function insertCheckout(
  db: Queryable,
  checkout: { readonly id: string; readonly organizationId: string },
  userId: string,
): Promise<StoredCheckout> {
  const [row] = await db.rows<CheckoutRow>(sql`
    INSERT INTO public.reading_room_checkouts (organization_id, id, definition, created_by, updated_by)
    VALUES (${checkout.organizationId}::uuid, ${checkout.id}::uuid,
            ${JSON.stringify(checkout)}::jsonb, ${userId}::uuid, ${userId}::uuid)
    RETURNING ${CHECKOUT_COLUMNS}`);
  if (row === undefined) throw new Error("the request was not saved");
  return checkoutOf(row);
}

/** One checkout, or undefined (another organization's too); `lock` takes it FOR UPDATE. */
export async function readCheckout(
  db: Queryable,
  organizationId: string,
  checkoutId: string,
  lock = false,
): Promise<StoredCheckout | undefined> {
  if (!isId(organizationId) || !isId(checkoutId)) return undefined;
  const [row] = await db.rows<CheckoutRow>(sql`
    SELECT ${CHECKOUT_COLUMNS} FROM public.reading_room_checkouts
    WHERE organization_id = ${organizationId}::uuid AND id = ${checkoutId}::uuid
    ${lock ? sql`FOR UPDATE` : sql``}`);
  return row === undefined ? undefined : checkoutOf(row);
}

/**
 * Moves a checkout on from `from` to `to` (the database allows only
 * requested → out or cancelled, and out → returned, and stamps the time).
 * Undefined when it wasn't at `from` (moved on meanwhile, or gone). A
 * record already out to someone throws the unique index's violation
 * (`reading_room_checkouts_one_out`), which the service answers.
 */
export async function moveCheckout(
  db: Queryable,
  organizationId: string,
  checkoutId: string,
  from: StoredCheckoutStatus,
  to: StoredCheckoutStatus,
  userId: string,
): Promise<StoredCheckout | undefined> {
  if (!isId(organizationId) || !isId(checkoutId)) return undefined;
  const [row] = await db.rows<CheckoutRow>(sql`
    UPDATE public.reading_room_checkouts SET status = ${to}, updated_by = ${userId}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${checkoutId}::uuid
      AND status = ${from}
    RETURNING ${CHECKOUT_COLUMNS}`);
  return row === undefined ? undefined : checkoutOf(row);
}

/**
 * Checkouts of the organization on `sites` (every site for "all"), the
 * newest first, at most `limit`; `statuses` narrows them ("out" alone is
 * what wasn't returned).
 */
export async function listCheckouts(
  db: Queryable,
  organizationId: string,
  filter: {
    readonly sites: "all" | readonly string[];
    readonly statuses?: readonly StoredCheckoutStatus[];
    readonly researcherId?: string;
    readonly recordId?: string;
  },
  limit: number,
): Promise<readonly StoredCheckout[]> {
  if (!isId(organizationId)) return Object.freeze([]);
  const { sites, statuses, researcherId, recordId } = filter;
  if (sites !== "all" && (sites.length === 0 || !sites.every(isId))) return Object.freeze([]);
  if (researcherId !== undefined && !isId(researcherId)) return Object.freeze([]);
  if (recordId !== undefined && !isId(recordId)) return Object.freeze([]);
  const rows = await db.rows<CheckoutRow>(sql`
    SELECT ${CHECKOUT_COLUMNS} FROM public.reading_room_checkouts
    WHERE organization_id = ${organizationId}::uuid
      ${sites === "all" ? sql`` : sql`AND site_id = ANY (${sites}::uuid[])`}
      ${statuses === undefined ? sql`` : sql`AND status = ANY (${[...statuses]}::text[])`}
      ${researcherId === undefined ? sql`` : sql`AND researcher_id = ${researcherId}::uuid`}
      ${recordId === undefined ? sql`` : sql`AND record_id = ${recordId}::uuid`}
    ORDER BY created_at DESC, id
    LIMIT ${limit}::integer`);
  return Object.freeze(rows.map(checkoutOf));
}

/** Whether the researcher has something out now (they aren't deleted while they do). */
export async function hasCheckoutOut(
  db: Queryable,
  organizationId: string,
  researcherId: string,
): Promise<boolean> {
  if (!isId(organizationId) || !isId(researcherId)) return false;
  const rows = await db.rows<{ one: number }>(sql`
    SELECT 1 AS one FROM public.reading_room_checkouts
    WHERE organization_id = ${organizationId}::uuid AND researcher_id = ${researcherId}::uuid
      AND status = 'out'
    LIMIT 1`);
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Copies made (T-198c, D-362)

export interface StoredCopy {
  readonly definition: unknown;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

interface CopyRow {
  definition: unknown;
  recorded_by: string;
  recorded_at: string;
}

const COPY_COLUMNS = sql`definition, recorded_by::text AS recorded_by,
  to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at`;

function copyOf(row: CopyRow): StoredCopy {
  return Object.freeze({
    definition: row.definition,
    recordedBy: row.recorded_by,
    recordedAt: row.recorded_at,
  });
}

/** Writes a new copies entry (core-checked); only ever added. */
export async function insertCopy(
  db: Queryable,
  copy: { readonly id: string; readonly organizationId: string },
  userId: string,
): Promise<StoredCopy> {
  const [row] = await db.rows<CopyRow>(sql`
    INSERT INTO public.reading_room_copies (organization_id, id, definition, recorded_by)
    VALUES (${copy.organizationId}::uuid, ${copy.id}::uuid, ${JSON.stringify(copy)}::jsonb,
            ${userId}::uuid)
    RETURNING ${COPY_COLUMNS}`);
  if (row === undefined) throw new Error("the copies entry was not saved");
  return copyOf(row);
}

/**
 * Copies entries of the organization on `sites` (every site for "all"),
 * the newest first, at most `limit`, narrowed to one researcher or record.
 */
export async function listCopies(
  db: Queryable,
  organizationId: string,
  filter: {
    readonly sites: "all" | readonly string[];
    readonly researcherId?: string;
    readonly recordId?: string;
  },
  limit: number,
): Promise<readonly StoredCopy[]> {
  if (!isId(organizationId)) return Object.freeze([]);
  const { sites, researcherId, recordId } = filter;
  if (sites !== "all" && (sites.length === 0 || !sites.every(isId))) return Object.freeze([]);
  if (researcherId !== undefined && !isId(researcherId)) return Object.freeze([]);
  if (recordId !== undefined && !isId(recordId)) return Object.freeze([]);
  const rows = await db.rows<CopyRow>(sql`
    SELECT ${COPY_COLUMNS} FROM public.reading_room_copies
    WHERE organization_id = ${organizationId}::uuid
      ${sites === "all" ? sql`` : sql`AND site_id = ANY (${sites}::uuid[])`}
      ${researcherId === undefined ? sql`` : sql`AND researcher_id = ${researcherId}::uuid`}
      ${recordId === undefined ? sql`` : sql`AND record_id = ${recordId}::uuid`}
    ORDER BY recorded_at DESC, id
    LIMIT ${limit}::integer`);
  return Object.freeze(rows.map(copyOf));
}

// ---------------------------------------------------------------------------
// How long names stay, and statistics without names (T-198d, D-364; 0400)

/** The period when an organization has set none, in years. */
export const DEFAULT_NAME_YEARS = 3;
/** The most visits and the most checkouts one forgetting pass turns into counts. */
export const FORGET_BATCH = 1_000;

/** An organization's period in whole years (`DEFAULT_NAME_YEARS` when none is set). */
export async function readNameYears(db: Queryable, organizationId: string): Promise<number> {
  if (!isId(organizationId)) return DEFAULT_NAME_YEARS;
  const [row] = await db.rows<{ name_years: number }>(sql`
    SELECT name_years FROM public.reading_room_retention
    WHERE organization_id = ${organizationId}::uuid`);
  return row?.name_years ?? DEFAULT_NAME_YEARS;
}

/** Sets an organization's period (1 to 50 years; the database checks it again). */
export async function saveNameYears(
  db: Queryable,
  organizationId: string,
  years: number,
  userId: string,
): Promise<void> {
  if (!isId(organizationId) || !isId(userId)) throw new TypeError("Not an ID.");
  if (!Number.isInteger(years) || years < 1 || years > 50) throw new RangeError("1 to 50 years.");
  await db.execute(sql`
    INSERT INTO public.reading_room_retention (organization_id, name_years, updated_by)
    VALUES (${organizationId}::uuid, ${years}::integer, ${userId}::uuid)
    ON CONFLICT (organization_id) DO UPDATE
      SET name_years = EXCLUDED.name_years, updated_by = EXCLUDED.updated_by,
          updated_at = clock_timestamp()`);
}

/**
 * Turns visits and finished checkouts (returned or cancelled) older than
 * each organization's period into counts by site and month, and deletes
 * them (T-198d), at most `FORGET_BATCH` of each a call; the next call (the
 * hourly cleanup) takes the rest. A returned checkout counts once for its
 * record in the month it went out; a cancelled one went nowhere and counts
 * nothing. Checkouts another transaction holds are left for the next pass;
 * a visit is waited for (S-747: locking visits ahead needs a right the
 * writer hasn't). Every organization, or one. Run as the writer.
 */
export async function forgetOldReadingRoomNames(
  db: Queryable,
  organizationId?: string,
): Promise<{ readonly visits: number; readonly checkouts: number }> {
  if (organizationId !== undefined && !isId(organizationId)) return { visits: 0, checkouts: 0 };
  const one = organizationId ?? null;
  const visits = await db.rows<{ n: number }>(sql`
    WITH due AS (
      SELECT v.organization_id, v.id FROM public.researcher_visits v
      LEFT JOIN public.reading_room_retention r ON r.organization_id = v.organization_id
      WHERE (${one}::uuid IS NULL OR v.organization_id = ${one}::uuid)
        AND (v.definition ->> 'on')::date
            < (clock_timestamp() - make_interval(years => coalesce(r.name_years, ${DEFAULT_NAME_YEARS}::integer)))::date
      ORDER BY v.organization_id, v.id
      LIMIT ${FORGET_BATCH}::integer
      -- No FOR UPDATE (S-747): it needs the UPDATE right, which the writer
      -- role hasn't on visits. The DELETE locks each row itself, and one a
      -- concurrent run deleted first is skipped there, so it is counted once.
    ), gone AS (
      DELETE FROM public.researcher_visits v USING due
      WHERE v.organization_id = due.organization_id AND v.id = due.id
      RETURNING v.organization_id, v.site_id, date_trunc('month', (v.definition ->> 'on')::date)::date AS month
    ), counted AS (
      INSERT INTO public.reading_room_tallies AS t (organization_id, site_id, month, kind, count)
      SELECT organization_id, site_id, month, 'visit', count(*)::integer FROM gone
      GROUP BY organization_id, site_id, month
      ON CONFLICT (organization_id, site_id, month, kind, record_key)
        DO UPDATE SET count = t.count + EXCLUDED.count
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM gone)::integer AS n`);
  const checkouts = await db.rows<{ n: number }>(sql`
    WITH due AS (
      SELECT c.organization_id, c.id FROM public.reading_room_checkouts c
      LEFT JOIN public.reading_room_retention r ON r.organization_id = c.organization_id
      WHERE (${one}::uuid IS NULL OR c.organization_id = ${one}::uuid)
        AND c.status IN ('returned', 'cancelled')
        AND coalesce(c.returned_at, c.cancelled_at)
            < clock_timestamp() - make_interval(years => coalesce(r.name_years, ${DEFAULT_NAME_YEARS}::integer))
      ORDER BY c.organization_id, c.id
      LIMIT ${FORGET_BATCH}::integer
      FOR UPDATE OF c SKIP LOCKED
    ), gone AS (
      DELETE FROM public.reading_room_checkouts c USING due
      WHERE c.organization_id = due.organization_id AND c.id = due.id
      RETURNING c.organization_id, c.site_id, c.record_id, c.status,
                date_trunc('month', c.out_at)::date AS month
    ), counted AS (
      INSERT INTO public.reading_room_tallies AS t
        (organization_id, site_id, month, kind, record_id, count)
      SELECT organization_id, site_id, month, 'item', record_id, count(*)::integer FROM gone
      WHERE status = 'returned'
      GROUP BY organization_id, site_id, month, record_id
      ON CONFLICT (organization_id, site_id, month, kind, record_key)
        DO UPDATE SET count = t.count + EXCLUDED.count
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM gone)::integer AS n`);
  return { visits: visits[0]?.n ?? 0, checkouts: checkouts[0]?.n ?? 0 };
}

/** One month of a reading room's use, from what is kept and what was counted. */
export interface ReadingRoomMonthRow {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly visits: number;
  /** Times a record went out to a researcher. */
  readonly itemsOut: number;
}

/**
 * A reading room's use by month from `from` to `to` (first days of months,
 * inclusive): visits and items gone out, the kept rows and the counts
 * (0400) added together; and the records that went out most (at most
 * `top`), with how often. No names. STAFF ONLY.
 */
export async function readingRoomUse(
  db: Queryable,
  organizationId: string,
  siteId: string,
  from: string,
  to: string,
  top: number,
): Promise<{
  readonly months: readonly ReadingRoomMonthRow[];
  readonly records: readonly { readonly recordId: string; readonly times: number }[];
}> {
  const day = /^\d{4}-\d{2}-01$/;
  if (!isId(organizationId) || !isId(siteId) || !day.test(from) || !day.test(to)) {
    return { months: [], records: [] };
  }
  const months = await db.rows<{ month: string; visits: number; items: number }>(sql`
    WITH visits AS (
      SELECT date_trunc('month', (v.definition ->> 'on')::date)::date AS month, count(*)::integer AS n
      FROM public.researcher_visits v
      WHERE v.organization_id = ${organizationId}::uuid AND v.site_id = ${siteId}::uuid
      GROUP BY 1
      UNION ALL
      SELECT t.month, t.count FROM public.reading_room_tallies t
      WHERE t.organization_id = ${organizationId}::uuid AND t.site_id = ${siteId}::uuid
        AND t.kind = 'visit'
    ), items AS (
      SELECT date_trunc('month', c.out_at)::date AS month, count(*)::integer AS n
      FROM public.reading_room_checkouts c
      WHERE c.organization_id = ${organizationId}::uuid AND c.site_id = ${siteId}::uuid
        AND c.out_at IS NOT NULL
      GROUP BY 1
      UNION ALL
      SELECT t.month, t.count FROM public.reading_room_tallies t
      WHERE t.organization_id = ${organizationId}::uuid AND t.site_id = ${siteId}::uuid
        AND t.kind = 'item'
    ), spans AS (
      SELECT generate_series(${from}::date, ${to}::date, interval '1 month')::date AS month
    )
    SELECT to_char(s.month, 'YYYY-MM') AS month,
           coalesce((SELECT sum(n) FROM visits WHERE visits.month = s.month), 0)::integer AS visits,
           coalesce((SELECT sum(n) FROM items WHERE items.month = s.month), 0)::integer AS items
    FROM spans s ORDER BY s.month`);
  const records = await db.rows<{ record_id: string; times: number }>(sql`
    WITH used AS (
      SELECT c.record_id, count(*)::integer AS n FROM public.reading_room_checkouts c
      WHERE c.organization_id = ${organizationId}::uuid AND c.site_id = ${siteId}::uuid
        AND c.out_at IS NOT NULL
        AND c.out_at >= ${from}::date AND c.out_at < (${to}::date + interval '1 month')
      GROUP BY 1
      UNION ALL
      SELECT t.record_id, t.count FROM public.reading_room_tallies t
      WHERE t.organization_id = ${organizationId}::uuid AND t.site_id = ${siteId}::uuid
        AND t.kind = 'item' AND t.month BETWEEN ${from}::date AND ${to}::date
    )
    SELECT record_id::text AS record_id, sum(n)::integer AS times FROM used
    GROUP BY record_id ORDER BY sum(n) DESC, record_id
    LIMIT ${top}::integer`);
  return {
    months: months.map((m) => ({ month: m.month, visits: m.visits, itemsOut: m.items })),
    records: records.map((r) => ({ recordId: r.record_id, times: r.times })),
  };
}

/**
 * The research topics of the site's researchers who visited between `from`
 * and `to` (inclusive days), folded (trimmed, lower case, spaces made one),
 * with how many researchers named each, most first (at most `top`). No
 * names. STAFF ONLY: a rare topic may still point at one person, so only
 * those who may see the register read it.
 */
export async function readingRoomTopics(
  db: Queryable,
  organizationId: string,
  siteId: string,
  from: string,
  to: string,
  top: number,
): Promise<readonly { readonly topic: string; readonly researchers: number }[]> {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!isId(organizationId) || !isId(siteId) || !day.test(from) || !day.test(to)) return [];
  const rows = await db.rows<{ topic: string; n: number }>(sql`
    SELECT lower(regexp_replace(btrim(r.definition ->> 'topic'), '[[:space:]]+', ' ', 'g')) AS topic,
           count(*)::integer AS n
    FROM public.researchers r
    WHERE r.organization_id = ${organizationId}::uuid AND r.site_id = ${siteId}::uuid
      AND coalesce(btrim(r.definition ->> 'topic'), '') <> ''
      AND EXISTS (SELECT 1 FROM public.researcher_visits v
                  WHERE v.organization_id = r.organization_id AND v.researcher_id = r.id
                    AND (v.definition ->> 'on') BETWEEN ${from} AND ${to})
    GROUP BY 1 ORDER BY 2 DESC, 1
    LIMIT ${top}::integer`);
  return rows.map((r) => ({ topic: r.topic, researchers: r.n }));
}
