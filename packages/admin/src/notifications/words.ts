/** What a notification says (T-202b): its kind's words, filled with what the server sent. */
import type { StaffNotification } from "@oculus/core/notifications";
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
  const key = `notifications.kind.${n.kind}`;
  return t(n.detail === undefined ? key : `${key}.${n.detail}`, {
    count: n.count ?? 1,
    more: n.more === true ? "yes" : "no",
    named: n.name === undefined ? "no" : "yes",
    name: n.name,
    on: n.on === undefined ? undefined : dayText(n.on),
  });
}
