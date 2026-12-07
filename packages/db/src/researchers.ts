/**
 * Stored reading-room researchers, their visits and the change log (T-198a,
 * D-344): the rows of `0343_researchers.sql`. Core checks every researcher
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
  "created" | "changed" | "deleted" | "visit_added" | "visit_removed";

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
