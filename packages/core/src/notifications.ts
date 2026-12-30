/**
 * Staff notifications (T-202, D-820): the one registry of kinds, how a
 * person's own marks (read, snoozed, cleared) apply to one, and when a
 * snoozed one comes back. Used by the service and the admin.
 *
 * **Adding a kind:** a line in `NOTIFICATION_KINDS`, its words as
 * `notifications.kind.<kind>` in the admin's catalogs, and a source in
 * packages/service/src/notification-sources.ts that answers its facts through an
 * operation that already checks who may see them. No screen changes.
 *
 * Two sorts:
 * - `condition`: something is still true (a loan is overdue). It is worked
 *   out when it is read, so it leaves by itself once fixed.
 * - `event`: something happened (a record was sent back). It leaves after
 *   `NOTIFICATION_DAYS`.
 *
 * Every notification has a `level`, which only rises: when the newest thing
 * behind it arrived, or how bad it is. A mark holds for the level it was
 * made at, so a cleared or read one shows again only when it gets worse or
 * happens again. `urgent` ones can be snoozed, never cleared or turned off.
 */

export const NOTIFICATION_GROUPS = Object.freeze([
  "review",
  "due",
  "work",
  "system",
  "security",
] as const);
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];

export interface NotificationKindRule {
  readonly group: NotificationGroup;
  readonly sort: "event" | "condition";
  readonly urgent?: true;
  /** Urgent, but the person can say it is dealt with ("That was me", S-2200); a new one shows again. */
  readonly answerable?: true;
}

export const NOTIFICATION_KINDS = Object.freeze({
  // Needs your review.
  records_to_review: { group: "review", sort: "condition" },
  changes_to_review: { group: "review", sort: "condition" },
  public_submissions: { group: "review", sort: "condition" },
  item_messages: { group: "review", sort: "condition" },
  transcriptions_to_check: { group: "review", sort: "condition" },
  community_records_waiting: { group: "review", sort: "condition" },
  deeds_to_check: { group: "review", sort: "condition" },
  copy_requests: { group: "review", sort: "condition" },
  report_replies: { group: "review", sort: "condition" },
  exhibits_to_review: { group: "review", sort: "condition" },
  // Tickets nobody has looked at, and answers to one's own (S-3310).
  tickets_new: { group: "review", sort: "condition" },
  // A site manager asks for their site to be deleted (S-3350).
  site_deletions_asked: { group: "review", sort: "condition" },
  // Due and overdue.
  loan_overdue: { group: "due", sort: "condition" },
  loan_due_soon: { group: "due", sort: "condition" },
  condition_checks_due: { group: "due", sort: "condition" },
  care_due: { group: "due", sort: "condition" },
  storage_overdue: { group: "due", sort: "condition" },
  policy_ending: { group: "due", sort: "condition" },
  rights_ending: { group: "due", sort: "condition" },
  incidents_open: { group: "due", sort: "condition" },
  inventory_open: { group: "due", sort: "condition" },
  records_missing: { group: "due", sort: "condition" },
  memberships_ending: { group: "due", sort: "condition" },
  nagpra_due: { group: "due", sort: "condition" },
  // Your work.
  ticket_answered: { group: "work", sort: "condition" },
  record_sent_back: { group: "work", sort: "condition" },
  exhibit_sent_back: { group: "work", sort: "condition" },
  records_published: { group: "work", sort: "event" },
  changes_approved: { group: "work", sort: "event" },
  change_turned_down: { group: "work", sort: "event" },
  import_finished: { group: "work", sort: "event" },
  import_failed: { group: "work", sort: "event" },
  export_ready: { group: "work", sort: "event" },
  export_failed: { group: "work", sort: "event" },
  text_read: { group: "work", sort: "event" },
  text_not_read: { group: "work", sort: "condition" },
  exhibit_items_gone: { group: "work", sort: "condition" },
  published_on_date: { group: "work", sort: "event" },
  not_published_on_date: { group: "work", sort: "condition" },
  // System: system managers only.
  backup_failed: { group: "system", sort: "condition", urgent: true },
  update_job_stopped: { group: "system", sort: "condition", urgent: true },
  files_newly_failed: { group: "system", sort: "condition", urgent: true },
  files_failed_check: { group: "system", sort: "condition" },
  files_short_copies: { group: "system", sort: "condition" },
  offsite_trouble: { group: "system", sort: "condition" },
  formats_at_risk: { group: "system", sort: "condition" },
  update_available: { group: "system", sort: "condition" },
  update_waiting: { group: "system", sort: "condition" },
  update_failed: { group: "system", sort: "condition" },
  update_installed: { group: "system", sort: "event" },
  sync_trouble: { group: "system", sort: "condition" },
  problems_open: { group: "system", sort: "condition" },
  setup_unfinished: { group: "system", sort: "condition" },
  // Security.
  sign_in_alert: { group: "security", sort: "condition", urgent: true, answerable: true },
} as const satisfies Readonly<Record<string, NotificationKindRule>>);
export type NotificationKind = keyof typeof NOTIFICATION_KINDS;

export function isNotificationKind(value: unknown): value is NotificationKind {
  return typeof value === "string" && Object.hasOwn(NOTIFICATION_KINDS, value);
}
export function isNotificationGroup(value: unknown): value is NotificationGroup {
  return typeof value === "string" && (NOTIFICATION_GROUPS as readonly string[]).includes(value);
}
export function notificationRule(kind: NotificationKind): NotificationKindRule {
  return NOTIFICATION_KINDS[kind];
}

/** Whether a person may clear one of this kind: an urgent one stays until it is over, unless they can answer for it. */
export function isClearableKind(kind: NotificationKind): boolean {
  const rule = notificationRule(kind);
  return rule.urgent !== true || rule.answerable === true;
}

/** Events are shown, and kept, this long. */
export const NOTIFICATION_DAYS = 30;
/** The most notifications changed at once. */
export const MAX_NOTIFICATION_CHANGE = 500;
/** The furthest a snooze may go. */
export const MAX_SNOOZE_DAYS = 366;
/** The hour of the day a snoozed notification comes back at. */
export const SNOOZE_HOUR = 8;

/** One notification before a person's own marks. */
export interface NotificationFact {
  readonly kind: NotificationKind;
  /** What it is about, unique within its kind; letters, digits and `._:-`. */
  readonly id: string;
  readonly level: number;
  /** When it happened or began, as ISO; null when nobody knows. */
  readonly at: string | null;
  /** The admin page that deals with it. */
  readonly link: string;
  readonly siteId?: string;
  readonly count?: number;
  /** `count` is only the least it could be. */
  readonly more?: boolean;
  /** A plain name the person may see; never a donor's, nor a marked record's. */
  readonly name?: string;
  /** The day it is due, `YYYY-MM-DD`. */
  readonly on?: string;
  /** A fixed code the words choose by (`{detail, select, …}`). */
  readonly detail?: string;
}

/** A person's own marks on one notification. */
export interface NotificationMarks {
  readonly readLevel: number | null;
  readonly clearedLevel: number | null;
  readonly snoozedUntil: string | null;
}
export const NO_MARKS: NotificationMarks = Object.freeze({
  readLevel: null,
  clearedLevel: null,
  snoozedUntil: null,
});

export interface StaffNotification extends Omit<NotificationFact, "id"> {
  readonly key: string;
  readonly group: NotificationGroup;
  readonly urgent: boolean;
  readonly read: boolean;
  /** Until when it is snoozed, or null when it isn't now. */
  readonly snoozedUntil: string | null;
  readonly cleared: boolean;
}

const KEY = /^([a-z][a-z_]{0,39}):[A-Za-z0-9._:-]{1,120}$/;

export function notificationKey(fact: Pick<NotificationFact, "kind" | "id">): string {
  return `${fact.kind}:${fact.id}`;
}

/** The kind a key names, or undefined when it isn't a key. */
export function kindOfKey(key: unknown): NotificationKind | undefined {
  if (typeof key !== "string") return undefined;
  const kind = KEY.exec(key)?.[1];
  return isNotificationKind(kind) ? kind : undefined;
}

export function isNotificationLevel(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** A fact as the person sees it, with their marks as they hold at `now`. */
export function markedNotification(
  fact: NotificationFact,
  marks: NotificationMarks,
  now: Date,
): StaffNotification {
  const { id, ...rest } = fact;
  const rule = notificationRule(fact.kind);
  const urgent = rule.urgent === true;
  const snoozed = marks.snoozedUntil !== null && Date.parse(marks.snoozedUntil) > now.getTime();
  return Object.freeze({
    ...rest,
    key: notificationKey({ kind: fact.kind, id }),
    group: rule.group,
    urgent,
    read: marks.readLevel !== null && fact.level <= marks.readLevel,
    snoozedUntil: snoozed ? marks.snoozedUntil : null,
    cleared:
      isClearableKind(fact.kind) && marks.clearedLevel !== null && fact.level <= marks.clearedLevel,
  });
}

/** Whether it is in the bell now: neither snoozed nor cleared. */
export function isActiveNotification(
  n: Pick<StaffNotification, "snoozedUntil" | "cleared">,
): boolean {
  return n.snoozedUntil === null && !n.cleared;
}

// ---------------------------------------------------------------------------
// Snoozing.

export const SNOOZE_CHOICES = Object.freeze(["later_today", "tomorrow", "next_week"] as const);
export type SnoozeChoice = (typeof SNOOZE_CHOICES)[number];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Whether this server or browser knows the time zone. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !/^[A-Za-z][A-Za-z0-9_+/-]{0,63}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** The wall clock at `at` in `timeZone`, as if it were UTC. */
function wallClock(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
}

/** The instant `timeZone`'s clocks show `wall` (a wall clock written as UTC). */
function instantOf(wall: number, timeZone: string): number {
  // The second pass settles a clock change between the guess and the answer.
  const first = wall - (wallClock(wall, timeZone) - wall);
  return wall - (wallClock(first, timeZone) - first);
}

/**
 * When something snoozed at `now` comes back, in the person's own time
 * zone: three hours on, on the hour (`later_today`; undefined once that is
 * tomorrow), or 8:00 in the morning tomorrow, next Monday or on a day
 * (`YYYY-MM-DD`) still to come, at most `MAX_SNOOZE_DAYS` ahead. Undefined
 * when the choice names no such time.
 */
export function snoozeUntil(choice: unknown, now: Date, timeZone: string): Date | undefined {
  const wall = wallClock(now.getTime(), timeZone);
  const today = Math.floor(wall / DAY) * DAY;
  if (choice === "later_today") {
    const later = Math.ceil((wall + 3 * HOUR) / HOUR) * HOUR;
    return later >= today + DAY ? undefined : new Date(instantOf(later, timeZone));
  }
  let day: number;
  if (choice === "tomorrow") day = today + DAY;
  else if (choice === "next_week") {
    const weekday = new Date(today).getUTCDay();
    day = today + ((8 - weekday) % 7 || 7) * DAY;
  } else if (typeof choice === "string" && /^\d{4}-\d{2}-\d{2}$/.test(choice)) {
    day = Date.parse(`${choice}T00:00:00Z`);
    if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== choice) return undefined;
    if (day <= today || day > today + MAX_SNOOZE_DAYS * DAY) return undefined;
  } else return undefined;
  return new Date(instantOf(day + SNOOZE_HOUR * HOUR, timeZone));
}
