/** What a notification says (T-202b): its kind's words, filled with what the server sent. */
import {
  NOTIFICATION_GROUPS,
  type NotificationGroup,
  type StaffNotification,
} from "@oculus/core/notifications";
import { adminLanguage, t } from "../i18n";

/** A day (`YYYY-MM-DD`) in the person's language, whatever their time zone. */
export function dayText(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(at.getTime())
    ? day
    : at.toLocaleDateString(adminLanguage(), { dateStyle: "medium", timeZone: "UTC" });
}

export function timeText(iso: string): string {
  return new Date(iso).toLocaleString(adminLanguage(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function notificationText(n: StaffNotification): string {
  // The words this had above every screen (D-085), which are translated already.
  if (n.kind === "sign_in_alert") {
    return t("frame.second_step_alert", {
      recent: n.count ?? 1,
      last: n.at === null ? "" : t("frame.second_step_alert_last", { when: timeText(n.at) }),
    });
  }
  return t(`notifications.kind.${n.kind}`, {
    detail: n.detail,
    count: n.count ?? 1,
    more: n.more === true ? "yes" : "no",
    named: n.name === undefined ? "no" : "yes",
    name: n.name,
    on: n.on === undefined ? undefined : dayText(n.on),
  });
}

/** The groups that hold any of `items`, in their usual order but one with something urgent first. */
export function groupsOf(
  items: readonly StaffNotification[],
): readonly { readonly group: NotificationGroup; readonly items: readonly StaffNotification[] }[] {
  const groups = NOTIFICATION_GROUPS.map((group) => ({
    group,
    items: items.filter((n) => n.group === group),
  })).filter((g) => g.items.length > 0);
  const pressing = (g: (typeof groups)[number]) => g.items.some((n) => n.urgent);
  return [...groups.filter(pressing), ...groups.filter((g) => !pressing(g))];
}
