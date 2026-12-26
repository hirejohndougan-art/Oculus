/**
 * What the clock alone changes on an organization's public pages (S-1004's
 * second check): its day turns, and with it a cultural protocol's season
 * (T-172c), so a copy kept for the next visitors must not outlive the day.
 */
import type { OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export interface PublicDay {
  /** Seconds until the organization's next midnight. */
  readonly secondsLeft: number;
  /** Whether the day only just began: what was being drawn may be yesterday's. */
  readonly justBegan: boolean;
  /** Whether any of its cultural protocols has a season. */
  readonly seasons: boolean;
}

/** The organization's day now; `undefined` for no such organization. */
export async function readPublicDay(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<PublicDay | undefined> {
  const [row] = await db.rows<{ left: number; since: number; seasons: boolean }>(sql`
    SELECT floor(extract(epoch FROM (d.day + 1)::timestamp AT TIME ZONE d.zone - now()))::int
             AS left,
           floor(extract(epoch FROM now() - d.day::timestamp AT TIME ZONE d.zone))::int AS since,
           EXISTS (SELECT 1 FROM public.cultural_protocols c
                   WHERE c.organization_id = d.id AND c.season_from IS NOT NULL) AS seasons
    FROM (SELECT o.id, o.time_zone AS zone, (now() AT TIME ZONE o.time_zone)::date AS day
          FROM public.organizations o WHERE o.id = ${organizationId}::uuid) d`);
  if (row === undefined) return undefined;
  return { secondsLeft: row.left, justBegan: row.since < 60, seasons: row.seasons };
}
