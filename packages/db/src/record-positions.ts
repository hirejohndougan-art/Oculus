/**
 * A record's own position on a map (S-493 part a, D-637; migration 0628):
 * one point per record, with its precision (D-484: exact, blurred to a 0.01
 * degree cell on public maps, or hidden from them). Nothing here decides who
 * may do what: the service does. Loaded with `@oculus/db/on-demand`, never
 * at start-up.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { typesShownOf } from "./public-search.js";
import { sql } from "./sql.js";

/** How exactly a record's position shows on a public map (D-484). */
export const RECORD_POSITION_PRECISIONS = ["exact", "blurred", "hidden"] as const;
export type RecordPositionPrecision = (typeof RECORD_POSITION_PRECISIONS)[number];

/** A record's own position, as staff see it. */
export interface RecordPosition {
  readonly latitude: number;
  readonly longitude: number;
  readonly precision: RecordPositionPrecision;
  readonly setBy: string;
  readonly setAt: string;
}

/**
 * A point a public map may show: blurred points already at their cell's
 * middle, hidden ones left out. `placeId` is set when the record has no
 * position of its own and the point is the place it links to (0629): show
 * it only when the record's public output links to that place, since the
 * place value may sit in a staff-only field, and only on a map whose manager
 * chose to use linked places (D-179, D-638).
 */
export interface PublicRecordPoint {
  readonly id: string;
  readonly kind: string;
  readonly lat: number;
  readonly lng: number;
  readonly precision: "exact" | "blurred";
  readonly placeId?: string;
  /** From a place whose own position isn't marked exact (T-210b, 1172). */
  readonly approximate?: true;
}

export function isRecordPositionPrecision(value: unknown): value is RecordPositionPrecision {
  return (RECORD_POSITION_PRECISIONS as readonly unknown[]).includes(value);
}

function org(organizationId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** The record's position, or `undefined` when it has none. */
export async function readRecordPosition(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<RecordPosition | undefined> {
  org(organizationId);
  if (!isRecordId(recordId)) return undefined;
  const [row] = await db.rows<{
    latitude: number;
    longitude: number;
    precision: RecordPositionPrecision;
    set_by: string;
    set_at: string;
  }>(sql`
    SELECT latitude, longitude, precision, set_by::text AS set_by,
           to_char(set_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS set_at
    FROM public.record_positions
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({
    latitude: row.latitude,
    longitude: row.longitude,
    precision: row.precision,
    setBy: row.set_by,
    setAt: row.set_at,
  });
}

/** A place a record links to, with its own coordinates. */
export interface LinkedPlacePoint {
  readonly placeId: RecordId;
  readonly latitude: number;
  readonly longitude: number;
}

/**
 * The places the record links to that have coordinates, in stored order as
 * 0629 reads them, at most 10: where the position picker opens for a record
 * with no position yet (S-493b, D-640). The caller checks who may see each.
 */
export async function readLinkedPlacePoints(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<readonly LinkedPlacePoint[]> {
  org(organizationId);
  if (!isRecordId(recordId)) return [];
  const rows = await db.rows<{ id: string; latitude: number; longitude: number }>(sql`
    SELECT pl.id::text AS id, pl.latitude, pl.longitude
    FROM (
      SELECT v.rid, min(v.n) AS n
      FROM (
        SELECT CASE WHEN (j.rid #>> '{}')
                           ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    THEN (j.rid #>> '{}')::uuid END AS rid,
               j.n
        FROM public.records r
        CROSS JOIN LATERAL jsonb_path_query(r.fields,
               'strict $.** ? (@.recordId.type() == "string").recordId')
             WITH ORDINALITY AS j(rid, n)
        WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid) v
      WHERE v.rid IS NOT NULL
      GROUP BY v.rid) links
    JOIN public.records pl
      ON pl.organization_id = ${organizationId}::uuid AND pl.id = links.rid
    WHERE pl.kind = 'place' AND pl.latitude IS NOT NULL AND pl.longitude IS NOT NULL
    ORDER BY links.n
    LIMIT 10`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        placeId: r.id as RecordId,
        latitude: r.latitude,
        longitude: r.longitude,
      }),
    ),
  );
}

/** Sets or changes the record's position (0628 checks the ranges and the precision). */
export async function saveRecordPosition(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: string,
  position: {
    readonly latitude: number;
    readonly longitude: number;
    readonly precision: RecordPositionPrecision;
  },
  setBy: string,
): Promise<void> {
  org(organizationId);
  if (!isRecordId(recordId) || !isUserId(setBy)) throw new TypeError("Not an ID.");
  const { latitude, longitude, precision } = position;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new TypeError("Not a latitude.");
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new TypeError("Not a longitude.");
  }
  if (!isRecordPositionPrecision(precision)) throw new TypeError("Not a precision.");
  await tx.execute(sql`
    INSERT INTO public.record_positions
      (organization_id, record_id, latitude, longitude, precision, set_by)
    VALUES (${organizationId}::uuid, ${recordId}::uuid, ${latitude}::float8,
            ${longitude}::float8, ${precision}, ${setBy}::uuid)
    ON CONFLICT (organization_id, record_id) DO UPDATE
      SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
          precision = EXCLUDED.precision, set_by = EXCLUDED.set_by,
          set_at = clock_timestamp()`);
}

/** Takes the record's position off: `true` if it had one. */
export async function deleteRecordPosition(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<boolean> {
  org(organizationId);
  if (!isRecordId(recordId)) return false;
  const gone = await tx.execute(sql`
    DELETE FROM public.record_positions
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  return gone > 0;
}

/**
 * The points of a site's records public there now, for a public map (S-494):
 * through `public_record_points`, which the public reader may call. A record
 * with no position of its own takes the first public place it links to,
 * named in `placeId` (S-493b, 0629). At most 5,000, in record ID order.
 */
export async function readPublicRecordPoints(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<readonly PublicRecordPoint[]> {
  org(organizationId);
  if (!isSiteId(siteId)) return [];
  const [row] = await db.rows<{ points: PublicRecordPoint[] }>(sql`
    SELECT public.public_record_points(${organizationId}::uuid, ${siteId}::uuid) AS points`);
  return Object.freeze(
    (row?.points ?? []).map((p) =>
      Object.freeze({
        id: p.id,
        kind: p.kind,
        lat: p.lat,
        lng: p.lng,
        precision: p.precision,
        ...(typeof p.placeId === "string" && isRecordId(p.placeId) ? { placeId: p.placeId } : {}),
        ...(p.approximate === true ? { approximate: true as const } : {}),
      }),
    ),
  );
}

/** What a records map (S-494) takes from a record's search row. */
export interface MapDocument {
  /** Its title as the index sorts it (lower case): for ordering only, never shown. */
  readonly sortTitle?: string;
  /** Its type as shown (`typesShown`): the first catalogued one. */
  readonly type?: string;
  /** The first year its public dates name. */
  readonly year?: number;
}

/**
 * The search rows of `recordIds` (at most 5,000, each a record ID) on the
 * site, as the last pass wrote them from public output only (D-155): their
 * sort title, first type and first year, for a records map's order and its
 * type and decade filters. A record with no row is left out.
 */
export async function mapDocumentsOfSite(
  db: Database,
  organizationId: string,
  siteId: string,
  recordIds: readonly string[],
  options: { readonly timeLimitMs?: number } = {},
): Promise<ReadonlyMap<string, MapDocument>> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) throw new TypeError("Not an ID.");
  const ids = recordIds.filter(isRecordId);
  if (ids.length > 5000) throw new TypeError("Too many records.");
  const limitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) {
    throw new TypeError("Not a time limit.");
  }
  if (ids.length === 0) return new Map();
  const rows = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    return tx.rows<{
      id: string;
      sort_title: string | null;
      type: string | null;
      year: number | null;
    }>(sql`
      SELECT d.record_id::text AS id, d.sort_title,
             (${typesShownOf(sql`d.types`)})[1] AS type, d.year_from AS year
      FROM public.public_search_documents d
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND d.record_id = ANY (${ids}::uuid[])`);
  });
  const out = new Map<string, MapDocument>();
  for (const r of rows) {
    out.set(
      r.id,
      Object.freeze({
        ...(r.sort_title === null ? {} : { sortTitle: r.sort_title }),
        ...(r.type === null || r.type === "" ? {} : { type: r.type }),
        ...(r.year === null ? {} : { year: r.year }),
      }),
    );
  }
  return out;
}
