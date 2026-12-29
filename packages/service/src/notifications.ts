/**
 * Staff notifications through the service (T-202a, D-820): the bell's
 * count, the list, what a person does with one, and the groups they turn
 * off. Loaded on first use (service.ts `onDemand`). STAFF ONLY.
 *
 * - **What a person sees is worked out when they ask,** by the sources
 *   (notification-sources.ts), each through the check of its own screen: a
 *   role taken away takes its notifications with it at once, and a thing
 *   that is fixed leaves by itself. Nothing is copied to a person's list.
 * - **Marks are the person's own:** read, snoozed and cleared are kept by
 *   person and organization, and change neither the thing nor anyone else's
 *   list. They hold for a level (core `notifications.ts`).
 * - **The count** is kept `COUNT_KEPT_MS`, so a page load reads two rows. It
 *   is counted again sooner when a snooze ends, when the person changes
 *   something, and when their access differs from the one it was counted
 *   with (its hash is kept beside it).
 * - **One source failing** leaves only its own kinds out; the reply says so.
 */
import { createHash } from "node:crypto";
import { issue, type Access, type UserId } from "@oculus/core";
import {
  MAX_NOTIFICATION_CHANGE,
  MAX_SNOOZE_DAYS,
  NOTIFICATION_GROUPS,
  NO_MARKS,
  isActiveNotification,
  isClearableKind,
  isNotificationGroup,
  isNotificationLevel,
  isTimeZone,
  kindOfKey,
  markedNotification,
  notificationKey,
  notificationRule,
  snoozeUntil,
  type NotificationFact,
  type NotificationGroup,
  type NotificationKind,
  type NotificationMarks,
  type StaffNotification,
} from "@oculus/core/notifications";
import { organizationDay, readOrganizationTimeZone, sql } from "@oculus/db";
import {
  dropNotificationMarks,
  insertNotificationEvent,
  noteNotificationChange,
  readNotificationMarks,
  readNotificationPerson,
  saveNotificationCount,
  saveNotificationMarks,
} from "@oculus/db/on-demand";
import { actorUser, notPermitted, readExhibitAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import {
  NOTIFICATION_SOURCES,
  accountSource,
  type NotificationReader,
  type NotificationSource,
} from "./notification-sources.js";
import type { ServiceContext, ServiceRefusal, ServiceResult } from "./service.js";

/** How long a person's count is kept. */
export const COUNT_KEPT_MS = 5 * 60_000;
/** The most urgent notifications the banner's list holds. */
const MAX_URGENT = 10;

export interface NotificationCount {
  /** In the bell and not read. */
  readonly unread: number;
  /** The urgent ones in the bell, read or not: the banner. */
  readonly urgent: readonly StaffNotification[];
}

export interface NotificationList extends NotificationCount {
  /** Urgent first, then newest first; snoozed and cleared ones with their marks. */
  readonly notifications: readonly StaffNotification[];
  readonly muted: readonly NotificationGroup[];
  /** Groups that couldn't be read just now, so what they show may be short. */
  readonly missing: readonly NotificationGroup[];
}

/** A person's marks as they were, to put back (`action: "undo"`). */
export interface NotificationUndo extends NotificationMarks {
  readonly key: string;
}

export interface NotificationOptions {
  /**
   * What only the server knows (its updates, its jobs): asked for system
   * managers only, never for anyone else.
   */
  readonly system?: () => Promise<readonly NotificationFact[]>;
  /** The kinds `system` answers, so one it no longer names is over. */
  readonly systemKinds?: readonly NotificationKind[];
  /** Whether this server sends email; left out when it isn't known. */
  readonly mailAvailable?: boolean;
  /** Whether a second storage location is set on this server; left out when it isn't known. */
  readonly secondLocation?: () => Promise<boolean>;
}

export interface NotificationOperations {
  notificationCount(
    context: ServiceContext,
    options?: NotificationOptions,
  ): Promise<ServiceResult<NotificationCount>>;
  listNotifications(
    context: ServiceContext,
    options?: NotificationOptions,
  ): Promise<ServiceResult<NotificationList>>;
  /**
   * `{ action: "read" | "unread" | "clear" | "restore", items: [{ key, level }] }`,
   * `{ action: "snooze", items, until, timeZone? }` (`until`: a snooze choice or
   * a day; the organization's time zone when none is given), or
   * `{ action: "undo", undo }`. The person's own marks only. Answers what
   * they were before.
   */
  changeNotifications(
    context: ServiceContext,
    change: unknown,
  ): Promise<ServiceResult<{ readonly undo: readonly NotificationUndo[] }>>;
  /** `{ muted }`: the groups turned off; an urgent notification of one still shows. */
  chooseNotifications(
    context: ServiceContext,
    choices: unknown,
  ): Promise<ServiceResult<{ readonly muted: readonly NotificationGroup[] }>>;
  /**
   * Tells the person who started an import, and only them, how it ended.
   * For the server's own import jobs; no route calls it.
   */
  noteImport(
    context: unknown,
    ended: { readonly what: ImportKind; readonly ok: boolean; readonly made?: number },
  ): Promise<ServiceResult<null>>;
}

export type ImportKind = "ead" | "omeka" | "newspaper";

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const hashOf = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

const ACTIONS = ["read", "unread", "clear", "restore", "snooze"] as const;

interface Asked {
  readonly userId: UserId;
  readonly access: Access | undefined;
  readonly muted: readonly NotificationGroup[];
  readonly changes: number;
  readonly today: string;
}

export function notificationOperations(
  run: SiteRunner,
  read: () => NotificationReader,
  clock: () => Date,
  sources: readonly NotificationSource[] = NOTIFICATION_SOURCES,
): NotificationOperations {
  /** Who asks: their access (none without a role) and their choices. */
  function asked(context: ServiceContext, day: boolean) {
    return run("notifications", context, async (tx, who) => {
      const userId = actorUser(who.actor);
      if (userId === undefined) return notPermitted();
      const access = await readExhibitAccess(tx, who.organizationId, who.actor);
      const person = await readNotificationPerson(tx, who.organizationId, userId);
      return {
        ok: true,
        value: {
          userId,
          access: access.ok ? access.value : undefined,
          muted: person.muted.filter(isNotificationGroup),
          changes: person.changes,
          count: person.count,
          today:
            (day ? await organizationDay(tx, who.organizationId) : undefined) ??
            clock().toISOString().slice(0, 10),
        },
      };
    });
  }

  async function list(
    context: ServiceContext,
    who: Asked,
    options: NotificationOptions,
  ): Promise<ServiceResult<NotificationList>> {
    const now = clock();
    const facts: NotificationFact[] = [];
    const missing = new Set<NotificationGroup>();
    /** Kinds whose every true fact was listed, so any other key is over. */
    const whole = new Set<string>();
    const { access } = who;
    const asking = [
      accountSource,
      ...(access === undefined ? [] : sources.filter((s) => s.may === undefined || s.may(access))),
    ];
    // One after another: one-request mode has few connections.
    for (const source of asking) {
      const input = {
        context,
        read: read(),
        run,
        userId: who.userId,
        now,
        today: who.today,
        ...(options.mailAvailable === undefined ? {} : { mailAvailable: options.mailAvailable }),
        ...(options.secondLocation === undefined ? {} : { secondLocation: options.secondLocation }),
      };
      const found = await source.find(input);
      if (found === undefined) {
        for (const kind of source.kinds) missing.add(notificationRule(kind).group);
        continue;
      }
      facts.push(...found.facts);
      if (found.capped !== true) for (const kind of source.kinds) whole.add(kind);
    }
    if (access?.systemManager === true && options.system !== undefined) {
      try {
        facts.push(...(await options.system()));
        for (const kind of options.systemKinds ?? []) whole.add(kind);
      } catch {
        missing.add("system");
      }
    }
    return run("notifications", context, async (tx, { organizationId }) => {
      const marks = await readNotificationMarks(tx, organizationId, who.userId);
      if (access?.systemManager === true) {
        // Over, so forgotten: the same thing happening again starts afresh.
        // Only for a system manager, who sees every site in every session; a
        // site locked in this one hides things that are still true.
        const listed = new Set(facts.map(notificationKey));
        await dropNotificationMarks(
          tx,
          organizationId,
          who.userId,
          [...marks.keys()].filter((key) => !listed.has(key) && whole.has(kindOfKey(key) ?? "")),
        );
      }
      const shown = facts
        .map((fact) => markedNotification(fact, marks.get(notificationKey(fact)) ?? NO_MARKS, now))
        .filter((n) => n.urgent || !who.muted.includes(n.group))
        .sort(
          (a, b) =>
            Number(b.urgent) - Number(a.urgent) ||
            (b.at ?? "").localeCompare(a.at ?? "") ||
            a.key.localeCompare(b.key),
        );
      const active = shown.filter(isActiveNotification);
      const unread = active.filter((n) => !n.read).length;
      const urgent = active.filter((n) => n.urgent).slice(0, MAX_URGENT);
      const ends = shown.flatMap((n) =>
        n.snoozedUntil === null ? [] : [Date.parse(n.snoozedUntil)],
      );
      await saveNotificationCount(tx, organizationId, who.userId, who.changes, {
        unread,
        urgent,
        for: hashOf([access ?? null]),
        until: new Date(Math.min(now.getTime() + COUNT_KEPT_MS, ...ends)),
      });
      return {
        ok: true,
        value: Object.freeze({
          notifications: Object.freeze(shown),
          unread,
          urgent: Object.freeze(urgent),
          muted: Object.freeze([...who.muted]),
          missing: Object.freeze([...missing]),
        }),
      };
    });
  }

  return {
    async notificationCount(context, options = {}) {
      const who = await asked(context, false);
      if (!who.ok) return who;
      const { count, access } = who.value;
      if (
        count !== null &&
        count.for === hashOf([access ?? null]) &&
        Date.parse(count.until) > clock().getTime() &&
        Array.isArray(count.urgent)
      ) {
        return {
          ok: true,
          value: Object.freeze({
            unread: count.unread,
            urgent: count.urgent as readonly StaffNotification[],
          }),
        };
      }
      const listed = await this.listNotifications(context, options);
      return listed.ok
        ? {
            ok: true,
            value: Object.freeze({ unread: listed.value.unread, urgent: listed.value.urgent }),
          }
        : listed;
    },

    async listNotifications(context, options = {}) {
      const who = await asked(context, true);
      return who.ok ? list(context, who.value, options) : who;
    },

    async changeNotifications(context, change) {
      if (!hasOnly(change, ["action", "items", "until", "timeZone", "undo"])) {
        return refusal(["change"], "invalid_request", "A change is an action and its items.");
      }
      const action = own(change, "action");
      const undoing = action === "undo";
      if (!undoing && !(ACTIONS as readonly unknown[]).includes(action)) {
        return refusal(["action"], "invalid_action", `One of ${ACTIONS.join(", ")} or undo.`);
      }
      const field = undoing ? "undo" : "items";
      const items = own(change, field);
      if (!Array.isArray(items) || items.length < 1 || items.length > MAX_NOTIFICATION_CHANGE) {
        return refusal(
          [field],
          "invalid_items",
          `Give 1 to ${String(MAX_NOTIFICATION_CHANGE)} notifications.`,
        );
      }
      const furthest = clock().getTime() + (MAX_SNOOZE_DAYS + 1) * 86_400_000;
      const wanted = new Map<string, { level: number; marks: NotificationMarks }>();
      for (const [i, item] of (items as unknown[]).entries()) {
        const key = own(item, "key");
        const kind = kindOfKey(key);
        const bad = refusal([field, i], "invalid_item", "That isn't a notification.");
        if (kind === undefined || typeof key !== "string") return bad;
        const clearable = isClearableKind(kind);
        if (undoing) {
          const readLevel = own(item, "readLevel");
          const clearedLevel = own(item, "clearedLevel");
          const snoozedUntil = own(item, "snoozedUntil");
          const day = typeof snoozedUntil === "string" ? Date.parse(snoozedUntil) : NaN;
          if (
            !(readLevel === null || isNotificationLevel(readLevel)) ||
            !(clearedLevel === null || isNotificationLevel(clearedLevel)) ||
            // No further than a snooze may go, or an urgent one could be put away for good (S-1999).
            !(snoozedUntil === null || (day >= 0 && day <= furthest)) ||
            (!clearable && clearedLevel !== null)
          ) {
            return bad;
          }
          wanted.set(key, {
            level: 0,
            marks: {
              readLevel,
              clearedLevel,
              snoozedUntil: snoozedUntil === null ? null : new Date(day).toISOString(),
            },
          });
          continue;
        }
        const level = own(item, "level");
        if (!isNotificationLevel(level)) return bad;
        if (action === "clear" && !clearable) {
          return refusal(
            [field, i],
            "urgent_stays",
            "An urgent notification can be snoozed, not cleared, until it is fixed.",
          );
        }
        wanted.set(key, { level, marks: NO_MARKS });
      }
      return run("changeNotifications", context, async (tx, who) => {
        const userId = actorUser(who.actor);
        if (userId === undefined) return notPermitted();
        let until: string | undefined;
        if (action === "snooze") {
          const given = own(change, "timeZone");
          if (given !== undefined && !isTimeZone(given)) {
            return refusal(["timeZone"], "invalid_time_zone", "That time zone isn't known here.");
          }
          let zone = given;
          if (zone === undefined) {
            const kept = (await readOrganizationTimeZone(tx, who.organizationId))?.timeZone;
            zone = isTimeZone(kept) ? kept : "UTC";
          }
          const at = snoozeUntil(own(change, "until"), clock(), zone);
          if (at === undefined) {
            return refusal(["until"], "invalid_until", "Choose a time that is still to come.");
          }
          until = at.toISOString();
        }
        // One change of a person's at a time, so an undo puts back what was there.
        await tx.rows(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${`notifications:${userId}`}, 0))`,
        );
        const before = await readNotificationMarks(tx, who.organizationId, userId);
        const undo: NotificationUndo[] = [];
        const next: NotificationUndo[] = [];
        for (const [key, { level, marks }] of wanted) {
          const was = before.get(key) ?? NO_MARKS;
          undo.push({ key, ...was });
          next.push({
            key,
            ...(undoing
              ? marks
              : action === "read"
                ? { ...was, readLevel: Math.max(level, was.readLevel ?? 0) }
                : action === "unread"
                  ? { ...was, readLevel: null }
                  : action === "clear"
                    ? { readLevel: level, clearedLevel: level, snoozedUntil: null }
                    : action === "snooze"
                      ? // Back as new when the time comes.
                        { readLevel: null, clearedLevel: null, snoozedUntil: until ?? null }
                      : { ...was, clearedLevel: null, snoozedUntil: null }),
          });
        }
        await saveNotificationMarks(tx, who.organizationId, userId, next);
        await noteNotificationChange(tx, who.organizationId, userId);
        return { ok: true, value: Object.freeze({ undo: Object.freeze(undo) }) };
      });
    },

    noteImport(context, ended) {
      return run("notifications", context, async (tx, who) => {
        const userId = actorUser(who.actor);
        if (userId === undefined) return notPermitted();
        await insertNotificationEvent(tx, who.organizationId, {
          kind: ended.ok ? "import_finished" : "import_failed",
          userId,
          siteId: who.siteId,
          detail: ended.what,
          ...(ended.made === undefined ? {} : { amount: ended.made }),
        });
        // Said on the next page, not when the kept count runs out.
        await noteNotificationChange(tx, who.organizationId, userId);
        return { ok: true, value: null };
      });
    },

    async chooseNotifications(context, choices) {
      const given = hasOnly(choices, ["muted"]) ? own(choices, "muted") : undefined;
      if (!Array.isArray(given) || !given.every(isNotificationGroup)) {
        return refusal(
          ["muted"],
          "invalid_groups",
          `The groups to turn off, of ${NOTIFICATION_GROUPS.join(", ")}.`,
        );
      }
      const muted = NOTIFICATION_GROUPS.filter((g) => given.includes(g));
      return run("chooseNotifications", context, async (tx, who) => {
        const userId = actorUser(who.actor);
        if (userId === undefined) return notPermitted();
        await noteNotificationChange(tx, who.organizationId, userId, muted);
        return { ok: true, value: Object.freeze({ muted: Object.freeze(muted) }) };
      });
    },
  };
}
