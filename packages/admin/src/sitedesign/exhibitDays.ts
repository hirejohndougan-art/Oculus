/** An exhibit's days in words, in the language of the screen (S-2940). */
import { t } from "../i18n";

const language = (): string => document.documentElement.lang || "en";

/** "March 1, 2026", from a day written YYYY-MM-DD; whatever else it is, as it is. */
export function dayInWords(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || year === undefined || month === undefined) return day;
  return new Date(year, month - 1, date).toLocaleDateString(language(), { dateStyle: "long" });
}

/** The day of a moment, by the reader's own clock. */
export const dayOfMoment = (iso: string): string =>
  new Date(iso).toLocaleDateString(language(), { dateStyle: "long" });

export const momentInWords = (iso: string): string =>
  new Date(iso).toLocaleString(language(), { dateStyle: "long", timeStyle: "short" });

/** When it is on view: "always on view", or its days. */
export function onView(days: { readonly opensOn?: string; readonly closesOn?: string }): string {
  const { opensOn, closesOn } = days;
  if (opensOn !== undefined && closesOn !== undefined)
    return t("exhibits.days.both", { from: dayInWords(opensOn), until: dayInWords(closesOn) });
  if (opensOn !== undefined) return t("exhibits.days.from", { from: dayInWords(opensOn) });
  if (closesOn !== undefined) return t("exhibits.days.until", { until: dayInWords(closesOn) });
  return t("exhibits.days.always");
}
