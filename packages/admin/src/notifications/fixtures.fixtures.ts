/** Invented notifications for the bell's and the page's tests (T-202). */
import type { StaffNotification } from "@oculus/core/notifications";
import { SITE_1, SITE_2 } from "../testing.fixtures";

export function note(over: Partial<StaffNotification> = {}): StaffNotification {
  return {
    key: `public_submissions:${over.siteId ?? SITE_1}`,
    kind: "public_submissions",
    group: "review",
    level: 10,
    at: "2026-12-22T15:00:00.000Z",
    link: `/sites/${over.siteId ?? SITE_1}/submissions`,
    siteId: SITE_1,
    count: 3,
    urgent: false,
    read: false,
    snoozedUntil: null,
    cleared: false,
    ...over,
  };
}

export const LOAN = note({
  key: "loan_overdue:l1",
  kind: "loan_overdue",
  group: "due",
  name: "LO-2026-003",
  on: "2026-12-01",
  link: "/loans/l1",
  read: true,
});
export const ALERT = note({
  key: "sign_in_alert:own",
  kind: "sign_in_alert",
  group: "security",
  urgent: true,
  count: 2,
  link: "/two-step",
});
export const SECOND_SITE = note({ siteId: SITE_2, count: 1 });

export function listOf(notifications: readonly StaffNotification[], muted: string[] = []) {
  const active = notifications.filter((n) => !n.cleared && n.snoozedUntil === null);
  return {
    notifications,
    unread: active.filter((n) => !n.read).length,
    urgent: active.filter((n) => n.urgent),
    muted,
    missing: [],
  };
}
