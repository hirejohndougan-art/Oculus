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
import { FILE_TEXT_ATTEMPTS } from "./file-texts.js";
import { sql, type Sql } from "./sql.js";

const STAMP = `YYYY-MM-DD"T"HH24:MI:SS.MS"Z"`;
/** Marks nobody has touched for this long go. */
const MARK_DAYS = 400;
/** The most of each kind of event, and of each other list here, one person's list reads. */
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

/**
 * The person's own events of the last `NOTIFICATION_DAYS`, newest first: the
 * newest `MAX_NOTIFICATION_EVENTS` of each kind, so a batch of hundreds of
 * one kind never hides the others (S-1995).
 */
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
    FROM (
      SELECT n.*, row_number() OVER (PARTITION BY n.kind ORDER BY n.created_at DESC, n.id) AS place
      FROM public.notification_events n
      WHERE n.organization_id = ${organizationId}::uuid AND n.user_id = ${userId}::uuid
        AND n.created_at > clock_timestamp() - make_interval(days => ${NOTIFICATION_DAYS})) e
    LEFT JOIN public.records r ON r.organization_id = e.organization_id AND r.id = e.record_id
    WHERE e.place <= ${MAX_NOTIFICATION_EVENTS}
      AND (e.record_id IS NULL OR r.id IS NOT NULL)
    ORDER BY e.created_at DESC`);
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

/** Replies to shared reports still waiting for staff, by what the report is about (S-817). */
export interface WaitingReportReplies {
  /** The record the report is about, or null for a container's. */
  readonly recordId: string | null;
  readonly locationId: string | null;
  readonly count: number;
  readonly newest: string;
}

/** The most report targets with waiting replies one read lists. */
export const MAX_WAITING_REPLY_TARGETS = 100;

/**
 * Waiting replies to shared reports (T-176c), counted by the record or
 * container each report is about, the newest first: one query, bounded.
 * Who may see each is for the caller to decide.
 */
export async function waitingReportReplies(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly WaitingReportReplies[]> {
  const rows = await db.rows<{
    record_id: string | null;
    location_id: string | null;
    n: number;
    newest: string;
  }>(sql`
    SELECT s.record_id::text AS record_id, s.location_id::text AS location_id, count(*)::int AS n,
           to_char(max(p.received_at) AT TIME ZONE 'UTC', ${STAMP}) AS newest
    FROM public.report_share_replies p
    JOIN public.report_shares s ON s.organization_id = p.organization_id AND s.id = p.share_id
    WHERE p.organization_id = ${organizationId}::uuid AND p.state = 'waiting'
    GROUP BY s.record_id, s.location_id
    ORDER BY max(p.received_at) DESC, s.record_id, s.location_id
    LIMIT ${MAX_WAITING_REPLY_TARGETS}::integer`);
  return rows.map((r) => ({
    recordId: r.record_id,
    locationId: r.location_id,
    count: r.n,
    newest: r.newest,
  }));
}

/** What waits on one site: how many, and when the newest came. */
export interface SiteWaiting {
  readonly siteId: string;
  readonly count: number;
  readonly newest: string;
  readonly urgent?: boolean;
}

/** Records waiting for review by site, on `sites` (`"all"`: every site), all of them counted (S-1994). */
export async function recordsToReviewBySite(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly string[],
): Promise<readonly SiteWaiting[]> {
  return bySite(
    db,
    sites,
    (here) => sql`
      SELECT s.site_id::text AS site_id, count(*)::int AS n, false AS urgent,
             to_char(max(s.updated_at) AT TIME ZONE 'UTC', ${STAMP}) AS newest
      FROM public.records s
      WHERE s.organization_id = ${organizationId}::uuid AND s.workflow_state = 'ready_for_review'
        AND s.site_id IS NOT NULL AND ${here}
      GROUP BY s.site_id ORDER BY s.site_id`,
  );
}

/**
 * When each of `ids` was first written down, by ID (S-1996): requests for
 * copies or incidents, whose own day says only when they were asked or
 * happened.
 */
export async function firstWrittenDown(
  db: Queryable,
  organizationId: OrganizationId,
  what: "reproduction_requests" | "incidents",
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const wanted = ids.filter((id) => isRecordId(id));
  if (wanted.length === 0) return new Map();
  const rows = await db.rows<{ id: string; at: string }>(sql`
    SELECT x.id::text AS id, to_char(x.recorded_at AT TIME ZONE 'UTC', ${STAMP}) AS at
    FROM ${what === "incidents" ? sql`public.incidents` : sql`public.reproduction_requests`} x
    WHERE x.organization_id = ${organizationId}::uuid AND x.id = ANY(${wanted}::uuid[])
      AND x.version = 1`);
  return new Map(rows.map((r) => [r.id, r.at]));
}

/** New public submissions by site, on `sites` (`"all"`: every site). */
export async function newSubmissionsBySite(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly string[],
): Promise<readonly SiteWaiting[]> {
  return bySite(
    db,
    sites,
    (here) => sql`
      SELECT s.site_id::text AS site_id, count(*)::int AS n, false AS urgent,
             to_char(max(s.received_at) AT TIME ZONE 'UTC', ${STAMP}) AS newest
      FROM public.public_submissions s
      WHERE s.organization_id = ${organizationId}::uuid AND s.status = 'new' AND ${here}
      GROUP BY s.site_id ORDER BY s.site_id`,
  );
}

/** New messages about items by site; `urgent` when one of them is (harmful content, privacy). */
export async function newItemMessagesBySite(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly string[],
): Promise<readonly SiteWaiting[]> {
  return bySite(
    db,
    sites,
    (here) => sql`
      SELECT s.site_id::text AS site_id, count(*)::int AS n, bool_or(s.urgent) AS urgent,
             to_char(max(s.received_at) AT TIME ZONE 'UTC', ${STAMP}) AS newest
      FROM public.item_messages s
      WHERE s.organization_id = ${organizationId}::uuid AND s.state = 'new' AND s.junk IS NULL
        AND ${here}
      GROUP BY s.site_id ORDER BY s.site_id`,
  );
}

async function bySite(
  db: Queryable,
  sites: "all" | readonly string[],
  query: (here: Sql) => Sql,
): Promise<readonly SiteWaiting[]> {
  if (sites !== "all" && !sites.every((s) => isSiteId(s))) throw new TypeError("not site IDs");
  if (sites.length === 0) return [];
  const rows = await db.rows<{ site_id: string; n: number; urgent: boolean; newest: string }>(
    query(sites === "all" ? sql`true` : sql`s.site_id = ANY(${sites}::uuid[])`),
  );
  return rows.map((r) =>
    Object.freeze({ siteId: r.site_id, count: r.n, newest: r.newest, urgent: r.urgent }),
  );
}

/**
 * Where anything waits on the lists that are read site by site, so a site
 * with nothing costs no read: transcriptions to check and community
 * records in review by site, and whether any signed form waits. Which of
 * them the person may read is the lists' own check.
 */
export async function sitesWithWaitingWork(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<{
  readonly transcriptions: readonly string[];
  readonly communityRecords: readonly string[];
  readonly deeds: boolean;
}> {
  const rows = await db.rows<{ kind: string; site_id: string | null }>(sql`
    SELECT DISTINCT 'transcriptions' AS kind, t.site_id::text AS site_id
    FROM public.transcriptions t
    WHERE t.organization_id = ${organizationId}::uuid AND t.state = 'pending'
    UNION ALL
    SELECT DISTINCT 'community', r.site_id::text
    FROM public.community_records c
    JOIN public.records r ON r.organization_id = c.organization_id AND r.id = c.record_id
    WHERE c.organization_id = ${organizationId}::uuid AND c.state = 'review'
    UNION ALL
    SELECT 'deeds', NULL WHERE EXISTS (
      SELECT 1 FROM public.deed_submissions d
      WHERE d.organization_id = ${organizationId}::uuid AND d.state = 'waiting_review')`);
  const of = (kind: string) =>
    rows.flatMap((r) => (r.kind === kind && r.site_id !== null ? [r.site_id] : []));
  return Object.freeze({
    transcriptions: of("transcriptions"),
    communityRecords: of("community"),
    deeds: rows.some((r) => r.kind === "deeds"),
  });
}

/** What became of the person's own proposed changes in the last `NOTIFICATION_DAYS`, newest first. */
export async function decidedChanges(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<
  readonly {
    readonly id: string;
    readonly recordId: string;
    readonly siteId: string | null;
    readonly state: "approved" | "rejected" | "closed";
    readonly at: string;
  }[]
> {
  const rows = await db.rows<{
    id: string;
    record_id: string;
    site_id: string | null;
    state: "approved" | "rejected" | "closed";
    at: string;
  }>(sql`
    SELECT p.id::text AS id, p.record_id::text AS record_id, r.site_id::text AS site_id, p.state,
           to_char(p.decided_at AT TIME ZONE 'UTC', ${STAMP}) AS at
    FROM public.pending_record_changes p
    JOIN public.records r ON r.organization_id = p.organization_id AND r.id = p.record_id
    WHERE p.organization_id = ${organizationId}::uuid
      AND p.state IN ('approved', 'rejected', 'closed')
      AND p.proposed_by = ${userId}::uuid AND p.decided_by IS DISTINCT FROM p.proposed_by
      AND p.decided_at > clock_timestamp() - make_interval(days => ${NOTIFICATION_DAYS})
    ORDER BY p.decided_at DESC LIMIT ${MAX_NOTIFICATION_EVENTS}`);
  return rows.map((r) =>
    Object.freeze({
      id: r.id,
      recordId: r.record_id,
      siteId: r.site_id,
      state: r.state,
      at: r.at,
    }),
  );
}

/** Files whose text the person asked to be read and that couldn't be, newest first. */
export async function unreadTexts(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<
  readonly { readonly recordId: string; readonly siteId: string | null; readonly at: string }[]
> {
  const rows = await db.rows<{ record_id: string; site_id: string | null; at: string }>(sql`
    SELECT f.record_id::text AS record_id, r.site_id::text AS site_id,
           to_char(coalesce(w.tried_at, w.requested_at) AT TIME ZONE 'UTC', ${STAMP}) AS at
    FROM public.file_text_wanted w
    JOIN public.stored_files f ON f.organization_id = w.organization_id AND f.id = w.file_id
    JOIN public.records r ON r.organization_id = f.organization_id AND r.id = f.record_id
    WHERE w.organization_id = ${organizationId}::uuid AND w.requested_by = ${`user:${userId}`}
      AND (w.problem IN ('too_large', 'unreadable', 'no_language')
           OR (w.problem IS NOT NULL AND w.attempts >= ${FILE_TEXT_ATTEMPTS}))
    ORDER BY coalesce(w.tried_at, w.requested_at) DESC LIMIT ${MAX_NOTIFICATION_EVENTS}`);
  return rows.map((r) => Object.freeze({ recordId: r.record_id, siteId: r.site_id, at: r.at }));
}

/** Tells the person who asked for a file's text that it was read; nobody for one Oculus asked for. */
export async function tellTextRead(
  db: Queryable,
  want: {
    readonly organizationId: OrganizationId;
    readonly recordId: RecordId;
    readonly requestedBy: string;
  },
): Promise<void> {
  if (!want.requestedBy.startsWith("user:")) return;
  await db.execute(sql`
    INSERT INTO public.notification_events (organization_id, user_id, kind, site_id, record_id)
    SELECT r.organization_id, u.id, 'text_read', r.site_id, r.id
    FROM public.records r JOIN public.users u ON 'user:' || u.id::text = ${want.requestedBy}
    WHERE r.organization_id = ${want.organizationId}::uuid AND r.id = ${want.recordId}::uuid`);
}

/** The person's own bags finished in the last `NOTIFICATION_DAYS`, newest first. */
export async function finishedBags(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<readonly { readonly id: string; readonly done: boolean; readonly at: string }[]> {
  const rows = await db.rows<{ id: string; done: boolean; at: string }>(sql`
    SELECT b.id::text AS id, b.state = 'done' AS done,
           to_char(coalesce(b.finished_at, b.claimed_at, b.asked_at) AT TIME ZONE 'UTC',
                   ${STAMP}) AS at
    FROM public.bag_exports b
    WHERE b.organization_id = ${organizationId}::uuid AND b.asked_by = ${`user:${userId}`}
      AND b.state IN ('done', 'failed')
      AND coalesce(b.finished_at, b.claimed_at, b.asked_at)
          > clock_timestamp() - make_interval(days => ${NOTIFICATION_DAYS})
    ORDER BY at DESC, b.id LIMIT 50`);
  return rows.map((r) => Object.freeze({ id: r.id, done: r.done, at: r.at }));
}

/** How many problems are open, and when the newest was first seen (T-107d's list). */
export async function openProblems(
  db: Queryable,
): Promise<{ readonly count: number; readonly newest: string } | undefined> {
  const [row] = await db.rows<{ n: number; newest: string | null }>(sql`
    SELECT count(*)::int AS n, to_char(max(first_seen) AT TIME ZONE 'UTC', ${STAMP}) AS newest
    FROM public.system_problems WHERE state = 'open'`);
  return row === undefined || row.newest === null
    ? undefined
    : Object.freeze({ count: row.n, newest: row.newest });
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
