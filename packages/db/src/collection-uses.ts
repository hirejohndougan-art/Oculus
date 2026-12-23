/**
 * The stored use of collections log (S-616, D-649): the rows of
 * `0645_collection_uses.sql`. Core checks every use
 * (`@oculus/core/collection-use`); who may do what is the service's
 * (packages/service `collection-uses.ts`). Every read and write names one
 * organization. Its own entry point (`@oculus/db/collection-uses`), loaded
 * only by the service's on-demand module and the hourly cleanup (D-273).
 *
 * STAFF ONLY: who looked at what is private. Nothing here may reach a public
 * reply.
 */
import type { UseKind, UseStatus } from "@oculus/core/collection-use";
import type { Queryable } from "./client.js";
import { DEFAULT_NAME_YEARS, FORGET_BATCH } from "./researchers.js";
import { sql } from "./sql.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export interface StoredUse {
  readonly id: string;
  readonly siteId: string;
  readonly kind: UseKind;
  readonly status: UseStatus;
  /** The day, `YYYY-MM-DD`. */
  readonly date: string;
  readonly startsAt: string | null;
  readonly endsAt: string | null;
  readonly place: string;
  readonly summary: string;
  readonly outcome: string;
  readonly visitors: number;
  readonly rulesAccepted: boolean;
  readonly submissionId: string | null;
  /** Authority records of who took part. */
  readonly peopleIds: readonly string[];
  /** Who took part, in the reading room's register. */
  readonly researcherIds: readonly string[];
  /** The records used, in order. */
  readonly objectIds: readonly string[];
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

/** A use's own columns, as the service writes them. */
export type UseFields = Pick<
  StoredUse,
  | "kind"
  | "status"
  | "date"
  | "startsAt"
  | "endsAt"
  | "place"
  | "summary"
  | "outcome"
  | "visitors"
  | "rulesAccepted"
>;

export type UseLinks = Pick<StoredUse, "peopleIds" | "researcherIds" | "objectIds">;

export type UseAction = "created" | "changed" | "deleted";

export interface StoredUseEvent {
  readonly action: UseAction;
  readonly status: UseStatus;
  readonly actor: string;
  readonly at: string;
}

interface UseRow {
  id: string;
  site_id: string;
  kind: UseKind;
  status: UseStatus;
  used_on: string;
  starts_at: string | null;
  ends_at: string | null;
  place: string;
  summary: string;
  outcome: string;
  visitors: number;
  rules_accepted: boolean;
  submission_id: string | null;
  people: string[];
  researchers: string[];
  objects: string[];
  version: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
}

const USE_COLUMNS = sql`u.id::text AS id, u.site_id::text AS site_id, u.kind, u.status,
  to_char(u.used_on, 'YYYY-MM-DD') AS used_on, u.starts_at, u.ends_at, u.place, u.summary,
  u.outcome, u.visitors, u.rules_accepted, u.submission_id::text AS submission_id,
  ARRAY(SELECT p.record_id::text FROM public.collection_use_people p
        WHERE p.organization_id = u.organization_id AND p.use_id = u.id
          AND p.record_id IS NOT NULL ORDER BY p.record_id) AS people,
  ARRAY(SELECT p.researcher_id::text FROM public.collection_use_people p
        WHERE p.organization_id = u.organization_id AND p.use_id = u.id
          AND p.researcher_id IS NOT NULL ORDER BY p.researcher_id) AS researchers,
  ARRAY(SELECT o.record_id::text FROM public.collection_use_objects o
        WHERE o.organization_id = u.organization_id AND o.use_id = u.id
        ORDER BY o.position, o.record_id) AS objects,
  u.version,
  u.created_by::text AS created_by, to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
  u.updated_by::text AS updated_by, to_char(u.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

function useOf(row: UseRow): StoredUse {
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    kind: row.kind,
    status: row.status,
    date: row.used_on,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    place: row.place,
    summary: row.summary,
    outcome: row.outcome,
    visitors: row.visitors,
    rulesAccepted: row.rules_accepted,
    submissionId: row.submission_id,
    peopleIds: Object.freeze(row.people),
    researcherIds: Object.freeze(row.researchers),
    objectIds: Object.freeze(row.objects),
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  });
}

export interface UseFilter {
  /** The sites to read; none reads nothing. */
  readonly sites: "all" | readonly string[];
  readonly kind?: UseKind;
  readonly status?: UseStatus;
  /** Days from and to, both included. */
  readonly from?: string;
  readonly to?: string;
  /** Where a list goes on from: the last one listed. */
  readonly before?: { readonly date: string; readonly id: string };
}

const siteFilter = (sites: "all" | readonly string[]) =>
  sites === "all" ? sql`` : sql`AND u.site_id = ANY (${sites}::uuid[])`;

/** The organization's uses, the latest day first, at most `limit`. */
export async function listUses(
  db: Queryable,
  organizationId: string,
  filter: UseFilter,
  limit: number,
): Promise<readonly StoredUse[]> {
  const { sites } = filter;
  if (!isId(organizationId)) return Object.freeze([]);
  if (sites !== "all" && (sites.length === 0 || !sites.every(isId))) return Object.freeze([]);
  if (filter.before !== undefined && !isId(filter.before.id)) return Object.freeze([]);
  const rows = await db.rows<UseRow>(sql`
    SELECT ${USE_COLUMNS} FROM public.collection_uses u
    WHERE u.organization_id = ${organizationId}::uuid ${siteFilter(sites)}
      AND (${filter.kind ?? null}::text IS NULL OR u.kind = ${filter.kind ?? null}::text)
      AND (${filter.status ?? null}::text IS NULL OR u.status = ${filter.status ?? null}::text)
      AND (${filter.from ?? null}::date IS NULL OR u.used_on >= ${filter.from ?? null}::date)
      AND (${filter.to ?? null}::date IS NULL OR u.used_on <= ${filter.to ?? null}::date)
      AND (${filter.before?.id ?? null}::uuid IS NULL
           OR (u.used_on, u.id) < (${filter.before?.date ?? null}::date, ${filter.before?.id ?? null}::uuid))
    ORDER BY u.used_on DESC, u.id DESC
    LIMIT ${limit}::integer`);
  return Object.freeze(rows.map(useOf));
}

/** One use, or undefined (another organization's too); `lock` takes it FOR UPDATE. */
export async function readUse(
  db: Queryable,
  organizationId: string,
  useId: string,
  lock = false,
): Promise<StoredUse | undefined> {
  if (!isId(organizationId) || !isId(useId)) return undefined;
  const [row] = await db.rows<UseRow>(sql`
    SELECT ${USE_COLUMNS} FROM public.collection_uses u
    WHERE u.organization_id = ${organizationId}::uuid AND u.id = ${useId}::uuid
    ${lock ? sql`FOR UPDATE OF u` : sql``}`);
  return row === undefined ? undefined : useOf(row);
}

/** The use made from a request (0239), if there is one. */
export async function useOfSubmission(
  db: Queryable,
  organizationId: string,
  submissionId: string,
): Promise<string | undefined> {
  if (!isId(organizationId) || !isId(submissionId)) return undefined;
  const [row] = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.collection_uses
    WHERE organization_id = ${organizationId}::uuid AND submission_id = ${submissionId}::uuid`);
  return row?.id;
}

async function writeLinks(
  db: Queryable,
  organizationId: string,
  useId: string,
  links: UseLinks,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.collection_use_people (organization_id, use_id, record_id, researcher_id)
    SELECT ${organizationId}::uuid, ${useId}::uuid, p, NULL::uuid
      FROM unnest(${links.peopleIds}::uuid[]) AS p
    UNION ALL
    SELECT ${organizationId}::uuid, ${useId}::uuid, NULL::uuid, r
      FROM unnest(${links.researcherIds}::uuid[]) AS r`);
  await db.execute(sql`
    INSERT INTO public.collection_use_objects (organization_id, use_id, record_id, position)
    SELECT ${organizationId}::uuid, ${useId}::uuid, o.id, o.position::integer
      FROM unnest(${links.objectIds}::uuid[]) WITH ORDINALITY AS o (id, position)`);
}

/** Writes a new use (core-checked) with its people and objects. */
export async function insertUse(
  db: Queryable,
  use: UseFields &
    UseLinks & {
      readonly organizationId: string;
      readonly id: string;
      readonly siteId: string;
      readonly submissionId: string | null;
    },
  userId: string,
): Promise<StoredUse> {
  await db.execute(sql`
    INSERT INTO public.collection_uses
      (organization_id, id, site_id, kind, status, used_on, starts_at, ends_at, place, summary,
       outcome, visitors, rules_accepted, submission_id, created_by, updated_by)
    VALUES (${use.organizationId}::uuid, ${use.id}::uuid, ${use.siteId}::uuid, ${use.kind},
            ${use.status}, ${use.date}::date, ${use.startsAt}, ${use.endsAt}, ${use.place},
            ${use.summary}, ${use.outcome}, ${use.visitors}::integer,
            ${use.rulesAccepted}::boolean, ${use.submissionId}::uuid, ${userId}::uuid,
            ${userId}::uuid)`);
  await writeLinks(db, use.organizationId, use.id, use);
  const stored = await readUse(db, use.organizationId, use.id);
  if (stored === undefined) throw new Error("the use was not saved");
  return stored;
}

/** Replaces a use, its people and its objects, at `expectedVersion`; undefined when it moved on or is gone. */
export async function updateUse(
  db: Queryable,
  organizationId: string,
  useId: string,
  use: UseFields & UseLinks,
  expectedVersion: number,
  userId: string,
): Promise<StoredUse | undefined> {
  const rows = await db.rows<{ id: string }>(sql`
    UPDATE public.collection_uses
    SET kind = ${use.kind}, status = ${use.status}, used_on = ${use.date}::date,
        starts_at = ${use.startsAt}, ends_at = ${use.endsAt}, place = ${use.place},
        summary = ${use.summary}, outcome = ${use.outcome},
        visitors = ${use.visitors}::integer, rules_accepted = ${use.rulesAccepted}::boolean,
        updated_by = ${userId}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${useId}::uuid
      AND version = ${expectedVersion}::integer
    RETURNING id::text AS id`);
  if (rows.length === 0) return undefined;
  await db.execute(sql`
    DELETE FROM public.collection_use_people
    WHERE organization_id = ${organizationId}::uuid AND use_id = ${useId}::uuid`);
  await db.execute(sql`
    DELETE FROM public.collection_use_objects
    WHERE organization_id = ${organizationId}::uuid AND use_id = ${useId}::uuid`);
  await writeLinks(db, organizationId, useId, use);
  return readUse(db, organizationId, useId);
}

/** Deletes a use with its people and objects; whether there was one. */
export async function deleteUse(
  db: Queryable,
  organizationId: string,
  useId: string,
): Promise<boolean> {
  if (!isId(organizationId) || !isId(useId)) return false;
  const rows = await db.rows<{ id: string }>(sql`
    DELETE FROM public.collection_uses
    WHERE organization_id = ${organizationId}::uuid AND id = ${useId}::uuid
    RETURNING id::text AS id`);
  return rows.length > 0;
}

/** Writes one change-log entry (it names no one but the staff member). */
export async function insertUseEvent(
  db: Queryable,
  event: {
    readonly organizationId: string;
    readonly useId: string;
    readonly siteId: string;
    readonly action: UseAction;
    readonly status: UseStatus;
    readonly actor: string;
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.collection_use_events (organization_id, use_id, site_id, action, status, actor)
    VALUES (${event.organizationId}::uuid, ${event.useId}::uuid, ${event.siteId}::uuid,
            ${event.action}, ${event.status}, ${event.actor}::uuid)`);
}

/** A use's change log, oldest first, at most `limit`. */
export async function listUseEvents(
  db: Queryable,
  organizationId: string,
  useId: string,
  limit: number,
): Promise<readonly StoredUseEvent[]> {
  if (!isId(organizationId) || !isId(useId)) return Object.freeze([]);
  const rows = await db.rows<StoredUseEvent>(sql`
    SELECT action, status, actor::text AS actor, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM public.collection_use_events
    WHERE organization_id = ${organizationId}::uuid AND use_id = ${useId}::uuid
    ORDER BY at, id
    LIMIT ${limit}::integer`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}

export interface UseYearRow {
  readonly year: number;
  /** Null for the whole year, every kind together. */
  readonly kind: UseKind | null;
  readonly uses: number;
  readonly visitors: number;
  /** Different records used that year (in that kind). */
  readonly objects: number;
}

/**
 * Finished uses from `fromYear` to `toYear` (both included), counted by year
 * and kind, and by year for every kind together, as core's `yearlyCounts`
 * does. A record used in two kinds counts once in its year. No names.
 */
export async function useYears(
  db: Queryable,
  organizationId: string,
  sites: "all" | readonly string[],
  fromYear: number,
  toYear: number,
): Promise<readonly UseYearRow[]> {
  if (!isId(organizationId)) return Object.freeze([]);
  if (sites !== "all" && (sites.length === 0 || !sites.every(isId))) return Object.freeze([]);
  const rows = await db.rows<{
    year: number;
    kind: UseKind | null;
    uses: number;
    visitors: string;
    objects: number;
  }>(sql`
    WITH done AS (
      SELECT u.organization_id, u.id, extract(year FROM u.used_on)::integer AS year, u.kind, u.visitors
      FROM public.collection_uses u
      WHERE u.organization_id = ${organizationId}::uuid AND u.status = 'done' ${siteFilter(sites)}
        AND u.used_on >= make_date(${fromYear}::integer, 1, 1)
        AND u.used_on <= make_date(${toYear}::integer, 12, 31)
    ), counted AS (
      SELECT year, kind, count(*)::integer AS uses, sum(visitors)::bigint AS visitors
      FROM done GROUP BY GROUPING SETS ((year, kind), (year))
    ), shown AS (
      SELECT d.year, d.kind, count(DISTINCT o.record_id)::integer AS objects
      FROM done d
      JOIN public.collection_use_objects o
        ON o.organization_id = d.organization_id AND o.use_id = d.id
      GROUP BY GROUPING SETS ((d.year, d.kind), (d.year))
    )
    SELECT c.year, c.kind, c.uses, c.visitors::text AS visitors, coalesce(s.objects, 0) AS objects
    FROM counted c
    LEFT JOIN shown s ON s.year = c.year AND s.kind IS NOT DISTINCT FROM c.kind
    ORDER BY c.year, c.kind NULLS LAST`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r, visitors: Number(r.visitors) })));
}

/**
 * Forgets who took part once the organization's period for reading-room names
 * has passed (D-364, D-649): on uses of an earlier day, the links to the
 * register go, and on a research visit every person and the request it came
 * from. The use itself stays, so the yearly counts stand. At most
 * `FORGET_BATCH` uses at once; returns how many were changed.
 */
export async function forgetOldUseNames(db: Queryable, organizationId?: string): Promise<number> {
  if (organizationId !== undefined && !isId(organizationId)) return 0;
  const one = organizationId ?? null;
  const [row] = await db.rows<{ n: number }>(sql`
    WITH due AS (
      SELECT u.organization_id, u.id, u.kind FROM public.collection_uses u
      LEFT JOIN public.reading_room_retention r ON r.organization_id = u.organization_id
      WHERE (${one}::uuid IS NULL OR u.organization_id = ${one}::uuid)
        AND u.used_on
            < (clock_timestamp() - make_interval(years => coalesce(r.name_years, ${DEFAULT_NAME_YEARS}::integer)))::date
        AND ((u.kind = 'research-visit' AND u.submission_id IS NOT NULL)
             OR EXISTS (SELECT 1 FROM public.collection_use_people p
                        WHERE p.organization_id = u.organization_id AND p.use_id = u.id
                          AND (p.researcher_id IS NOT NULL OR u.kind = 'research-visit')))
      ORDER BY u.organization_id, u.id
      LIMIT ${FORGET_BATCH}::integer
      FOR UPDATE OF u SKIP LOCKED
    ), unnamed AS (
      DELETE FROM public.collection_use_people p USING due
      WHERE p.organization_id = due.organization_id AND p.use_id = due.id
        AND (p.researcher_id IS NOT NULL OR due.kind = 'research-visit')
      RETURNING 1
    ), unlinked AS (
      UPDATE public.collection_uses u SET submission_id = NULL FROM due
      WHERE u.organization_id = due.organization_id AND u.id = due.id
        AND due.kind = 'research-visit' AND u.submission_id IS NOT NULL
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM due)::integer AS n`);
  return row?.n ?? 0;
}
