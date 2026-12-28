/**
 * Records too slow for a harvest, kept between processes (S-1469; migration
 * 1453): what api `SlowReads` remembers in a server that stays up. Loaded
 * through `@oculus/db/on-demand`, never at start-up.
 */
import type { OrganizationId, SiteId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most records kept for one site. */
export const MAX_SLOW_RECORDS = 1_000;

export interface SlowRecord {
  readonly recordId: string;
  /** Its reads ran out of time, the last at `seenAt`. */
  readonly slow: boolean;
  readonly strikes: number;
  /** Milliseconds, as the server's clock gives them. */
  readonly struckAt: number | null;
  readonly seenAt: number;
  readonly steppedPast: boolean;
  readonly readAgain: boolean;
}

/** The site's, the last seen first. */
export async function readSlowRecords(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly SlowRecord[]> {
  const rows = await db.rows<{
    recordId: string;
    slow: boolean;
    strikes: number;
    struckAt: string | null;
    seenAt: string;
    steppedPast: boolean;
    readAgain: boolean;
  }>(sql`
    SELECT record_id::text AS "recordId", slow, strikes,
      round(extract(epoch FROM struck_at) * 1000)::text AS "struckAt",
      round(extract(epoch FROM seen_at) * 1000)::text AS "seenAt",
      stepped_past AS "steppedPast", read_again AS "readAgain"
    FROM public.slow_records
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
    ORDER BY seen_at DESC, record_id LIMIT ${MAX_SLOW_RECORDS}::integer`);
  return rows.map((r) => ({
    ...r,
    struckAt: r.struckAt === null ? null : Number(r.struckAt),
    seenAt: Number(r.seenAt),
  }));
}

/**
 * Keeps what changed: the records given, and no longer those of `gone`. Ones
 * slow once and never seen again go after `keepMs`.
 */
export async function writeSlowRecords(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  records: readonly SlowRecord[],
  gone: readonly string[],
  now: number,
  keepMs: number,
): Promise<void> {
  if (records.length > 0) {
    await db.execute(sql`
      INSERT INTO public.slow_records AS s (organization_id, site_id, record_id, slow, strikes,
        struck_at, seen_at, stepped_past, read_again)
      SELECT ${organizationId}::uuid, ${siteId}::uuid, r."recordId", r.slow, r.strikes,
        to_timestamp(r."struckAt" / 1000.0), to_timestamp(r."seenAt" / 1000.0),
        r."steppedPast", r."readAgain"
      FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS r("recordId" uuid, slow boolean,
        strikes integer, "struckAt" bigint, "seenAt" bigint, "steppedPast" boolean,
        "readAgain" boolean)
      ON CONFLICT (organization_id, site_id, record_id) DO UPDATE
        SET slow = EXCLUDED.slow, strikes = EXCLUDED.strikes, struck_at = EXCLUDED.struck_at,
            seen_at = EXCLUDED.seen_at, stepped_past = EXCLUDED.stepped_past,
            read_again = EXCLUDED.read_again`);
  }
  await db.execute(sql`
    DELETE FROM public.slow_records
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND (record_id = ANY (${[...gone]}::uuid[])
        OR (NOT stepped_past AND NOT read_again
          AND seen_at < to_timestamp(${now - keepMs}::bigint / 1000.0)))`);
}
