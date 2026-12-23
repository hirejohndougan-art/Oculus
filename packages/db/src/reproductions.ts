/**
 * Reproduction requests and copies' own details in storage (S-630, D-711;
 * migration 0721). Nothing here decides who may do what: the service does.
 * Every read names one organization. Loaded through `@oculus/db/on-demand`,
 * never at start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { Reproduction, ReproductionRequest } from "@oculus/core/reproductions";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most requests one listing reads, the latest asked first. */
export const MAX_REQUESTS_LISTED = 1_000;
/** The most versions of one request or copy read, the newest first. */
export const MAX_REPRODUCTION_VERSIONS = 500;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export interface StoredRequest {
  readonly id: string;
  readonly siteId: string;
  readonly version: number;
  readonly definition: unknown;
  /** The name of who saved this version. */
  readonly savedBy: string;
  readonly savedAt: string;
}

interface Row {
  id: string;
  site_id: string;
  version: number;
  definition: unknown;
  saved_by: string;
  saved_at: string;
}

const COLUMNS = sql`r.id::text AS id, r.site_id::text AS site_id, r.version, r.definition,
  u.display_name AS saved_by, to_char(r.recorded_at AT TIME ZONE 'UTC', ${ISO}) AS saved_at`;

const stored = (r: Row): StoredRequest =>
  Object.freeze({
    id: r.id,
    siteId: r.site_id,
    version: r.version,
    definition: r.definition,
    savedBy: r.saved_by,
    savedAt: r.saved_at,
  });

/** Saves a request's next version with the records it names; false when someone saved it first. */
export async function insertReproductionRequest(
  db: Queryable,
  organizationId: OrganizationId,
  request: {
    readonly id: string;
    readonly siteId: string;
    readonly version: number;
    readonly definition: ReproductionRequest;
  },
  actor: string,
): Promise<boolean> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const { id, siteId, version, definition } = request;
  // One save of a request at a time, so the version read is the last one.
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${id}::text, 721))`);
  const [last] = await db.rows<{ version: number }>(sql`
    SELECT coalesce(max(version), 0) AS version FROM public.reproduction_requests
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
  if (last?.version !== version - 1) return false;
  await db.execute(sql`
    INSERT INTO public.reproduction_requests
      (organization_id, id, version, site_id, definition, recorded_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${version}::integer, ${siteId}::uuid,
      ${JSON.stringify(definition)}::jsonb, ${actor}::uuid)`);
  const named = [
    ...definition.items.map((i) => ({ role: "item", id: i.recordId })),
    ...[...new Set(definition.copies.flatMap((c) => (c.assetId === null ? [] : [c.assetId])))].map(
      (asset) => ({ role: "copy", id: asset }),
    ),
    ...(definition.requesterId === null ? [] : [{ role: "requester", id: definition.requesterId }]),
  ];
  await db.execute(sql`
    INSERT INTO public.reproduction_request_records
      (organization_id, request_id, version, record_id, role)
    SELECT ${organizationId}::uuid, ${id}::uuid, ${version}::integer, n.id, n.role
    FROM unnest(${named.map((n) => n.id)}::uuid[], ${named.map((n) => n.role)}::text[])
      AS n(id, role)`);
  return true;
}

/** A request's saved versions, the newest (the request) first; none when there is no such one. */
export async function readRequestVersions(
  db: Queryable,
  organizationId: OrganizationId,
  requestId: string,
): Promise<readonly StoredRequest[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(requestId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.reproduction_requests r
    JOIN public.users u ON u.id = r.recorded_by
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${requestId}::uuid
    ORDER BY r.version DESC LIMIT ${MAX_REPRODUCTION_VERSIONS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** Requests as they now stand, of `sites` or naming `recordId` now, the latest asked first. */
export async function listReproductionRequests(
  db: Queryable,
  organizationId: OrganizationId,
  filter: { readonly sites: "all" | readonly string[]; readonly recordId?: string },
): Promise<readonly StoredRequest[]> {
  const { sites, recordId } = filter;
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  if (sites !== "all" && (sites.length === 0 || !sites.every((s) => isRecordId(s)))) {
    return Object.freeze([]);
  }
  if (recordId !== undefined && !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS}
    FROM (
      SELECT DISTINCT ON (id) * FROM public.reproduction_requests
      WHERE organization_id = ${organizationId}::uuid
        AND (${sites === "all"}::boolean
             OR site_id = ANY (${sites === "all" ? [] : [...sites]}::uuid[]))
      ORDER BY id, version DESC) r
    JOIN public.users u ON u.id = r.recorded_by
    WHERE ${recordId ?? null}::uuid IS NULL OR EXISTS (
      SELECT 1 FROM public.reproduction_request_records n
      WHERE n.organization_id = r.organization_id AND n.request_id = r.id
        AND n.version = r.version AND n.record_id = ${recordId ?? null}::uuid)
    ORDER BY r.definition ->> 'askedOn' DESC, r.id
    LIMIT ${MAX_REQUESTS_LISTED}::integer`);
  return Object.freeze(rows.map(stored));
}

export interface StoredReproduction {
  readonly version: number;
  readonly definition: unknown;
  readonly savedBy: string;
  readonly savedAt: string;
}

/** A copy's own details, every saved version, the newest (the current one) first. */
export async function readReproduction(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<readonly StoredReproduction[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<Omit<Row, "id" | "site_id">>(sql`
    SELECT d.version, d.definition, u.display_name AS saved_by,
      to_char(d.saved_at AT TIME ZONE 'UTC', ${ISO}) AS saved_at
    FROM public.reproduction_details d JOIN public.users u ON u.id = d.saved_by
    WHERE d.organization_id = ${organizationId}::uuid AND d.record_id = ${recordId}::uuid
    ORDER BY d.version DESC LIMIT ${MAX_REPRODUCTION_VERSIONS}::integer`);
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

/** Saves a copy's next version; false when someone saved that version first. */
export async function insertReproduction(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
  version: number,
  definition: Reproduction,
  actor: string,
): Promise<boolean> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const rows = await db.rows(sql`
    INSERT INTO public.reproduction_details
      (organization_id, record_id, version, definition, saved_by)
    VALUES (${organizationId}::uuid, ${recordId}::uuid, ${version}::integer,
      ${JSON.stringify(definition)}::jsonb, ${actor}::uuid)
    ON CONFLICT DO NOTHING
    RETURNING version`);
  return rows.length === 1;
}
