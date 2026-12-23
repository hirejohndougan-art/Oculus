/**
 * Use of collections in the admin (S-616, D-649): the shapes the server
 * sends and the screen's own small rules (months, the calendar's weeks,
 * what the form sends). No words here: the screens take theirs from the
 * catalog.
 */

export const USE_KINDS = [
  "research-visit",
  "group-visit",
  "photography-filming",
  "event-handling",
  "reproduction-request",
] as const;
export const USE_STATUSES = ["requested", "booked", "done", "cancelled"] as const;

/** Core's limits (`@oculus/core/collection-use`). */
export const MAX_SUMMARY = 2_000;

export interface CollectionUse {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
  readonly date: string;
  readonly summary: string;
  readonly peopleIds: readonly string[];
  readonly objectIds: readonly string[];
  readonly visitors: number;
  readonly rulesAccepted?: boolean;
  readonly fromRequestId?: string;
}

export interface UseView {
  readonly use: CollectionUse;
  readonly siteId: string;
  readonly version: number;
  readonly titles: Readonly<Record<string, string>>;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly changedBy: string;
  readonly changedAt: string;
}

export interface UseList {
  readonly uses: readonly UseView[];
  readonly calendar?: readonly { readonly date: string; readonly uses: readonly CollectionUse[] }[];
  readonly more: boolean;
  readonly mayEdit: boolean;
}

export interface YearlyCount {
  readonly year: number;
  readonly kind: string;
  readonly uses: number;
  readonly visitors: number;
  readonly objects: number;
}

/** The catalog key part of a kind or status (`research-visit` → `research_visit`). */
export const wordKey = (value: string) => value.replaceAll("-", "_");

export const usesKey = (siteId: string, month: string) =>
  ["collection-uses", siteId, month] as const;
export const countsKey = (siteId: string) => ["collection-uses", siteId, "counts"] as const;

/** The month (`YYYY-MM`) of a moment in the browser's own time. */
export function monthOf(now: Date): string {
  return `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** The month `by` months after `month` (before, when negative). */
export function shiftMonth(month: string, by: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + by;
  const year = y + Math.floor(m / 12);
  const index = ((m % 12) + 12) % 12;
  return `${String(year)}-${String(index + 1).padStart(2, "0")}`;
}

/**
 * The month's weeks, Monday first: each a row of seven days (`YYYY-MM-DD`),
 * `null` for the days of the months on either side.
 */
export function weeksOf(month: string): (string | null)[][] {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  // getUTCDay: 0 is Sunday; Monday first.
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d += 1) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** The names of Monday to Sunday in the browser's language, short. */
export function weekdayNames(locale?: string): string[] {
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(
      new Date(Date.UTC(2024, 0, 1 + i)),
    ),
  );
}

/** "April 2026" in the browser's language. */
export function monthName(month: string, locale?: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export interface Picked {
  readonly id: string;
  readonly title: string;
}

export interface UseForm {
  readonly kind: string;
  readonly status: string;
  readonly date: string;
  readonly summary: string;
  readonly people: readonly Picked[];
  readonly objects: readonly Picked[];
  readonly visitors: string;
  readonly rulesAccepted: boolean;
}

/** An empty form for a new use on `date`. */
export function emptyForm(date: string): UseForm {
  return {
    kind: "research-visit",
    status: "booked",
    date,
    summary: "",
    people: [],
    objects: [],
    visitors: "1",
    rulesAccepted: false,
  };
}

/** The form for changing a stored use; titles the person can't see stay as their IDs. */
export function formOf(view: UseView, unseen: string): UseForm {
  const picked = (id: string) => ({ id, title: view.titles[id] ?? unseen });
  return {
    kind: view.use.kind,
    status: view.use.status,
    date: view.use.date,
    summary: view.use.summary,
    people: view.use.peopleIds.map(picked),
    objects: view.use.objectIds.map(picked),
    visitors: String(view.use.visitors),
    rulesAccepted: view.use.rulesAccepted === true,
  };
}

/**
 * What the form sends: trimmed; the number of people as a number when it
 * reads as one (else as typed, for the server to refuse in its own words);
 * the reading-room rules only for a research visit.
 */
export function bodyOf(form: UseForm): Record<string, unknown> {
  const visitors = form.visitors.trim();
  const n = Number(visitors);
  return {
    kind: form.kind,
    status: form.status,
    date: form.date.trim(),
    summary: form.summary.trim(),
    peopleIds: form.people.map((p) => p.id),
    objectIds: form.objects.map((p) => p.id),
    visitors: visitors !== "" && Number.isInteger(n) ? n : visitors,
    rulesAccepted: form.kind === "research-visit" && form.rulesAccepted,
  };
}

/** Adds `item` to `list` unless it is there already. */
export function withPicked(list: readonly Picked[], item: Picked | undefined): readonly Picked[] {
  if (item === undefined || list.some((p) => p.id === item.id)) return list;
  return [...list, item];
}
