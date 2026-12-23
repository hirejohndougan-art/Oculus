/**
 * Failed fixity checks told to people (S-596, D-783; migration 0792): which
 * failures nobody was emailed about yet, which nobody has looked at, and who
 * did. A failure is a copy last known right at one moment and wrong now, so
 * the weekly check that finds it still wrong is the same one. STAFF ONLY.
 * Loaded on demand, never at start-up.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import type { FixityFailure, FixityLocation } from "./file-fixity.js";
import { plainRecordTitles } from "./notifications.js";
import { sql } from "./sql.js";

/** The most failures one email names; the rest are counted. */
export const FIXITY_ALERT_LINES = 20;

/** Each copy wrong now, `f`, with when it was last known right. */
const FAILING = sql`(
  SELECT d.organization_id, d.sha256, d.location, x.outcome, x.checked_at,
         greatest(x.last_ok_at, d.stored_at) AS good_at
  FROM public.file_fixity_due d
  JOIN public.file_fixity x
    ON x.organization_id = d.organization_id AND x.sha256 = d.sha256 AND x.location = d.location
  WHERE d.failing AND x.outcome <> 'ok')`;

const ITS_ALERT = sql`a.organization_id = f.organization_id AND a.sha256 = f.sha256
  AND a.location = f.location AND a.good_at = f.good_at`;

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** The failures nobody has looked at: how many, and when the newest was found. */
export async function unseenFixityFailures(
  q: Queryable,
  organizationId: OrganizationId,
): Promise<{
  readonly count: number;
  readonly newest: string | null;
  readonly keys: readonly string[];
}> {
  org(organizationId);
  const rows = await q.rows<{ n: string; newest: string | null; keys: string[] | null }>(sql`
    SELECT count(*)::text AS n,
           to_char(max(f.checked_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS newest,
           (array_agg(f.sha256 || ':' || f.location ORDER BY f.checked_at DESC, f.sha256))[1:500] AS keys
    FROM ${FAILING} f
    WHERE f.organization_id = ${organizationId}::uuid
      AND NOT EXISTS (SELECT 1 FROM public.fixity_alerts a WHERE ${ITS_ALERT} AND a.seen_at IS NOT NULL)`);
  const r = rows[0];
  return Object.freeze({
    count: Number(r?.n ?? 0),
    newest: r?.newest ?? null,
    keys: Object.freeze(r?.keys ?? []),
  });
}

/**
 * A system manager looked at the failures found up to `until` (the newest
 * they were shown), so one found since is still told. How many that was.
 */
export async function markFixityFailuresSeen(
  q: Queryable,
  organizationId: OrganizationId,
  until: string,
  actor: string,
): Promise<number> {
  org(organizationId);
  const n = await q.execute(sql`
    INSERT INTO public.fixity_alerts AS a
      (organization_id, sha256, location, good_at, seen_at, seen_by)
    SELECT f.organization_id, f.sha256, f.location, f.good_at, clock_timestamp(), ${actor}
    FROM ${FAILING} f
    WHERE f.organization_id = ${organizationId}::uuid
      AND date_trunc('milliseconds', f.checked_at) <= ${until}::timestamptz
    ORDER BY f.sha256, f.location
    ON CONFLICT (organization_id, sha256, location, good_at) DO UPDATE
      SET seen_at = EXCLUDED.seen_at, seen_by = EXCLUDED.seen_by
      WHERE a.seen_at IS NULL`);
  if (n > 0) {
    // Everyone's kept count of the bell, so the banner goes at once.
    await q.execute(sql`
      UPDATE public.notification_people
      SET changes = changes + 1, unread = NULL, urgent = NULL, counted_for = NULL,
          counted_until = NULL
      WHERE organization_id = ${organizationId}::uuid`);
  }
  return n;
}

/** One failure as an email tells it. */
export interface FixityAlertLine {
  readonly location: FixityLocation;
  readonly outcome: FixityFailure;
  /** Its name; null when no record holds it, or its record's title isn't for an email. */
  readonly fileName: string | null;
  readonly recordTitle: string | null;
  /** When it was last known right, or null when that is older than its log. */
  readonly goodAt: string | null;
}

export interface FixityAlert {
  readonly organizationId: OrganizationId;
  readonly organizationName: string;
  /** Every failure told now, those not named included. */
  readonly count: number;
  /** At most `FIXITY_ALERT_LINES`. */
  readonly lines: readonly FixityAlertLine[];
}

/**
 * Takes the failures nobody was emailed about, nor has looked at, one
 * organization at a time: marked as emailed in the same transaction, so two
 * servers never tell the same one. `undefined` when there are none.
 */
export async function claimFixityAlert(db: Database): Promise<FixityAlert | undefined> {
  return db.transaction(async (tx) => {
    const untold = sql`NOT EXISTS (
      SELECT 1 FROM public.fixity_alerts a WHERE ${ITS_ALERT})`;
    const [next] = await tx.rows<{ id: OrganizationId; name: string }>(sql`
      SELECT o.id::text AS id, o.name FROM public.organizations o
      WHERE EXISTS (SELECT 1 FROM ${FAILING} f WHERE f.organization_id = o.id AND ${untold})
      ORDER BY o.id LIMIT 1`);
    if (next === undefined) return undefined;
    const claimed = await tx.rows<{ sha256: string; location: FixityLocation }>(sql`
      INSERT INTO public.fixity_alerts (organization_id, sha256, location, good_at, emailed_at)
      SELECT f.organization_id, f.sha256, f.location, f.good_at, clock_timestamp()
      FROM ${FAILING} f WHERE f.organization_id = ${next.id}::uuid AND ${untold}
      ORDER BY f.sha256, f.location
      ON CONFLICT (organization_id, sha256, location, good_at) DO NOTHING
      RETURNING sha256, location`);
    if (claimed.length === 0) return undefined;
    const first = claimed.slice(0, FIXITY_ALERT_LINES);
    const rows = await tx.rows<{
      location: FixityLocation;
      outcome: FixityFailure;
      good: string | null;
      name: string | null;
      record_id: string | null;
    }>(sql`
      SELECT f.location, f.outcome,
             CASE WHEN isfinite(f.good_at)
                  THEN to_char(f.good_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS good,
             one.original_name AS name, one.record_id::text AS record_id
      FROM ${FAILING} f
      LEFT JOIN LATERAL (
        SELECT s.original_name, s.record_id FROM public.stored_files s
        WHERE s.organization_id = f.organization_id AND s.sha256 = f.sha256
        ORDER BY s.created_at, s.id LIMIT 1) one ON true
      WHERE f.organization_id = ${next.id}::uuid
        AND f.sha256 || ':' || f.location = ANY(${first.map((c) => `${c.sha256}:${c.location}`)}::text[])
      ORDER BY one.original_name NULLS LAST, f.sha256, f.location`);
    // A title under the NAGPRA mark or a cultural protocol never goes in an
    // email, nor does the name of its file, which may say as much.
    const titles = await plainRecordTitles(
      tx,
      next.id,
      rows.flatMap((r) => (r.record_id === null ? [] : [r.record_id])),
    );
    return Object.freeze({
      organizationId: next.id,
      organizationName: next.name,
      count: claimed.length,
      lines: Object.freeze(
        rows.map((r) => {
          const title = r.record_id === null ? undefined : titles.get(r.record_id);
          return Object.freeze({
            location: r.location,
            outcome: r.outcome,
            fileName: title === undefined ? null : r.name,
            recordTitle: title ?? null,
            goodAt: r.good,
          });
        }),
      ),
    });
  });
}

/** Whether there is anything to tell, without taking it. */
export async function fixityAlertsWaiting(q: Queryable): Promise<boolean> {
  const rows = await q.rows<{ any: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM ${FAILING} f
      WHERE NOT EXISTS (
        SELECT 1 FROM public.fixity_alerts a WHERE ${ITS_ALERT})) AS any`);
  return rows[0]?.any === true;
}
