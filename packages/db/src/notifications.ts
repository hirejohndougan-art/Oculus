/**
 * Staff notifications (T-202a, D-820; migration 0830): what happened to a
 * person's own work, their own marks, and their last count. Every read and
 * write names the person, so one person's marks never reach another; who
 * may see what a notification is about is the service's
 * (notifications.ts there). Loaded on demand. STAFF ONLY.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type RecordId,
  type UserId,
} from "@oculus/core";
import {
  NOTIFICATION_DAYS,
  isNotificationKind,
  type NotificationKind,
  type NotificationMarks,
} from "@oculus/core/notifications";
import { deleteInBatches, type CleanupBatches } from "./batched-delete.js";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

const STAMP = `YYYY-MM-DD"T"HH24:MI:SS.MS"Z"`;
/** Marks nobody has touched for this long go. */
const MARK_DAYS = 400;
/** The most groups of events one person's list reads. */
export const MAX_NOTIFICATION_EVENTS = 200;

export interface NotificationEventInput {
  readonly kind: NotificationKind;
  /** The one person it is told to. */
  readonly userId: UserId;
  readonly siteId?: string | null;
  readonly recordId?: string | null;
  readonly detail?: string;
  readonly amount?: number;
}

/** Tells one person that something happened to their own work. */
export async function insertNotificationEvent(
  db: Queryable,
  organizationId: OrganizationId,
  event: NotificationEventInput,
): Promise<void> {
  if (
    !isOrganizationId(organizationId) ||
    !isUserId(event.userId) ||
    !isNotificationKind(event.kind)
  ) {
    throw new TypeError("insertNotificationEvent: a malformed event.");
  }
  await db.execute(sql`
    INSERT INTO public.notification_events
      (organization_id, user_id, kind, site_id, record_id, detail, amount)
    VALUES (${organizationId}::uuid, ${event.userId}::uuid, ${event.kind},
            ${event.siteId ?? null}::uuid, ${event.recordId ?? null}::uuid,
            ${event.detail ?? null}::text, ${event.amount ?? null}::integer)`);
}

/**
 * Tells whoever last sent the record for review what became of it, unless
 * they did it themselves. Nothing is said of a record a job sent.
 */
export async function tellSubmitter(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  kind: "record_sent_back" | "records_published",
  actor: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.notification_events (organization_id, user_id, kind, site_id, record_id)
    SELECT r.organization_id, u.id, ${kind}, r.site_id, r.id
    FROM public.records r
    CROSS JOIN LATERAL (
      SELECT v.actor FROM public.record_versions v
      WHERE v.organization_id = r.organization_id AND v.record_id = r.id
        AND v.action = 'submit_for_review'
      ORDER BY v.version DESC LIMIT 1) sent
    JOIN public.users u ON 'user:' || u.id::text = sent.actor
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid
      AND sent.actor <> ${actor}`);
}

export interface StoredNotificationEvent {
  readonly kind: string;
  readonly siteId: string | null;
  readonly recordId: string | null;
  readonly detail: string | null;
  readonly amount: number | null;
  readonly at: string;
  /** The record's state now, or null when it names none or it is gone. */
  readonly recordState: string | null;
}

/** The person's own events of the last `NOTIFICATION_DAYS`, newest first. */
export async function recentNotificationEvents(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<readonly StoredNotificationEvent[]> {
  const rows = await db.rows<{
    kind: string;
    site_id: string | null;
    record_id: string | null;
    detail: string | null;
    amount: number | null;
    at: string;
    state: string | null;
  }>(sql`
    SELECT e.kind, e.site_id::text AS site_id, e.record_id::text AS record_id, e.detail, e.amount,
           to_char(e.created_at AT TIME ZONE 'UTC', ${STAMP}) AS at, r.workflow_state AS state
    FROM public.notification_events e
    LEFT JOIN public.records r ON r.organization_id = e.organization_id AND r.id = e.record_id
    WHERE e.organization_id = ${organizationId}::uuid AND e.user_id = ${userId}::uuid
      AND e.created_at > clock_timestamp() - make_interval(days => ${NOTIFICATION_DAYS})
      AND (e.record_id IS NULL OR r.id IS NOT NULL)
    ORDER BY e.created_at DESC
    LIMIT ${MAX_NOTIFICATION_EVENTS}`);
  return rows.map((r) =>
    Object.freeze({
      kind: r.kind,
      siteId: r.site_id,
      recordId: r.record_id,
      detail: r.detail,
      amount: r.amount,
      at: r.at,
      recordState: r.state,
    }),
  );
}

/**
 * The titles a notification may show of `ids`: none for a record under the
 * NAGPRA mark or a cultural protocol, whoever asks. The caller has checked
 * the person may view them.
 */
export async function plainRecordTitles(
  db: Queryable,
  organizationId: OrganizationId,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const wanted = ids.filter((id) => isRecordId(id));
  if (wanted.length === 0) return new Map();
  const rows = await db.rows<{ id: string; title: string }>(sql`
    SELECT r.id::text AS id, r.title FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ANY(${wanted}::uuid[])
      AND NOT public.record_nagpra_hides(r)
      AND NOT EXISTS (SELECT 1 FROM public.record_protocols p
                      WHERE p.organization_id = r.organization_id AND p.record_id = r.id)`);
  return new Map(rows.map((r) => [r.id, r.title]));
}

/** What waits on one site: how many, and when the newest came. */
export interface SiteWaiting {
  readonly siteId: string;
  readonly count: number;
  readonly newest: string;
}

/** New public submissions by site, on `sites` (`"all"`: every site). */
export async function newSubmissionsBySite(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly string[],
): Promise<readonly SiteWaiting[]> {
  if (sites !== "all" && !sites.every((s) => isSiteId(s))) throw new TypeError("not site IDs");
  const rows = await db.rows<{ site_id: string; n: number; newest: string }>(sql`
    SELECT s.site_id::text AS site_id, count(*)::int AS n,
           to_char(max(s.received_at) AT TIME ZONE 'UTC', ${STAMP}) AS newest
    FROM public.public_submissions s
    WHERE s.organization_id = ${organizationId}::uuid AND s.status = 'new'
      AND (${sites === "all"} OR s.site_id = ANY(${sites === "all" ? [] : sites}::uuid[]))
    GROUP BY s.site_id ORDER BY s.site_id`);
  return rows.map((r) => Object.freeze({ siteId: r.site_id, count: r.n, newest: r.newest }));
}

/** One person's marks, by key. */
export async function readNotificationMarks(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<ReadonlyMap<string, NotificationMarks>> {
  const rows = await db.rows<{
    key: string;
    read_level: number | null;
    cleared_level: number | null;
    until: string | null;
  }>(sql`
    SELECT key, read_level::float8 AS read_level, cleared_level::float8 AS cleared_level,
           to_char(snoozed_until AT TIME ZONE 'UTC', ${STAMP}) AS until
    FROM public.notification_marks
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid`);
  return new Map(
    rows.map((r) => [
      r.key,
      Object.freeze({
        readLevel: r.read_level,
        clearedLevel: r.cleared_level,
        snoozedUntil: r.until,
      }),
    ]),
  );
}

/** Replaces the person's marks on each key; one with no marks left goes. */
export async function saveNotificationMarks(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  marks: readonly (NotificationMarks & { readonly key: string })[],
): Promise<void> {
  if (marks.length === 0) return;
  const empty = marks.filter(
    (m) => m.readLevel === null && m.clearedLevel === null && m.snoozedUntil === null,
  );
  await dropNotificationMarks(
    db,
    organizationId,
    userId,
    empty.map((m) => m.key),
  );
  const kept = marks.filter((m) => !empty.includes(m));
  if (kept.length === 0) return;
  await db.execute(sql`
    INSERT INTO public.notification_marks
      (organization_id, user_id, key, read_level, cleared_level, snoozed_until)
    SELECT ${organizationId}::uuid, ${userId}::uuid, m.key, m."readLevel", m."clearedLevel",
           m."snoozedUntil"
    FROM jsonb_to_recordset(${JSON.stringify(kept)}::jsonb)
      AS m(key text, "readLevel" bigint, "clearedLevel" bigint, "snoozedUntil" timestamptz)
    ORDER BY m.key
    ON CONFLICT (organization_id, user_id, key) DO UPDATE
      SET read_level = EXCLUDED.read_level, cleared_level = EXCLUDED.cleared_level,
          snoozed_until = EXCLUDED.snoozed_until, changed_at = clock_timestamp()`);
}

export async function dropNotificationMarks(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  keys: readonly string[],
): Promise<void> {
  if (keys.length === 0) return;
  await db.execute(sql`
    DELETE FROM public.notification_marks
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
      AND key = ANY(${keys}::text[])`);
}

/** A person's choices and their last count (null once a change of theirs dropped it). */
export interface NotificationPerson {
  readonly muted: readonly string[];
  readonly changes: number;
  readonly count: {
    readonly unread: number;
    readonly urgent: unknown;
    readonly for: string;
    readonly until: string;
  } | null;
}

export async function readNotificationPerson(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<NotificationPerson> {
  const [row] = await db.rows<{
    muted: string[];
    changes: number;
    unread: number | null;
    urgent: unknown;
    counted_for: string | null;
    until: string | null;
  }>(sql`
    SELECT muted, changes, unread, urgent, counted_for,
           to_char(counted_until AT TIME ZONE 'UTC', ${STAMP}) AS until
    FROM public.notification_people
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid`);
  if (row === undefined) return Object.freeze({ muted: [], changes: 0, count: null });
  return Object.freeze({
    muted: row.muted,
    changes: row.changes,
    count:
      row.unread === null || row.until === null || row.counted_for === null
        ? null
        : Object.freeze({
            unread: row.unread,
            urgent: row.urgent,
            for: row.counted_for,
            until: row.until,
          }),
  });
}

/** Keeps the count, unless the person changed something since `changes` was read. */
export async function saveNotificationCount(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  changes: number,
  count: {
    readonly unread: number;
    readonly urgent: unknown;
    readonly for: string;
    readonly until: Date;
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.notification_people AS p
      (organization_id, user_id, unread, urgent, counted_for, counted_until)
    VALUES (${organizationId}::uuid, ${userId}::uuid, ${count.unread}::integer,
            ${JSON.stringify(count.urgent)}::jsonb, ${count.for}, ${count.until}::timestamptz)
    ON CONFLICT (organization_id, user_id) DO UPDATE
      SET unread = EXCLUDED.unread, urgent = EXCLUDED.urgent,
          counted_for = EXCLUDED.counted_for, counted_until = EXCLUDED.counted_until
      WHERE p.changes = ${changes}::integer`);
}

/** Drops the kept count, and saves the groups turned off when given. */
export async function noteNotificationChange(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  muted?: readonly string[],
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.notification_people AS p (organization_id, user_id, muted, changes)
    VALUES (${organizationId}::uuid, ${userId}::uuid, ${muted ?? []}::text[], 1)
    ON CONFLICT (organization_id, user_id) DO UPDATE
      SET muted = CASE WHEN ${muted !== undefined} THEN EXCLUDED.muted ELSE p.muted END,
          changes = p.changes + 1, unread = NULL, urgent = NULL, counted_for = NULL,
          counted_until = NULL`);
}

/** The hourly cleanup: events past their days, and marks nobody touched for long. */
export async function deleteOldNotifications(
  db: Queryable,
  batches: CleanupBatches = {},
): Promise<number> {
  const oldEvent = sql`e.created_at < clock_timestamp() - make_interval(days => ${NOTIFICATION_DAYS})`;
  const events = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.notification_events e
      WHERE (e.organization_id, e.id) IN (
          SELECT e.organization_id, e.id FROM public.notification_events e
          WHERE ${oldEvent} LIMIT ${limit})
        AND ${oldEvent}`,
    batches,
  );
  const oldMark = sql`m.changed_at < clock_timestamp() - make_interval(days => ${MARK_DAYS})
    AND (m.snoozed_until IS NULL OR m.snoozed_until < clock_timestamp())`;
  const marks = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.notification_marks m
      WHERE (m.organization_id, m.user_id, m.key) IN (
          SELECT m.organization_id, m.user_id, m.key FROM public.notification_marks m
          WHERE ${oldMark} LIMIT ${limit})
        AND ${oldMark}`,
    batches,
  );
  return events + marks;
}
