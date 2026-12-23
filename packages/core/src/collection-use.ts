/**
 * Use of collections log (T-169a, D-485): the pure rules for a record of how a
 * collection is used. Designed to the Collections Trust's Spectrum 5.1 "Use of
 * collections" procedure and to what CollectionSpace's screens for the same
 * procedure ask for; no text or code is copied from either. No reading, no
 * clock, no outside service.
 *
 * - **Kinds** of use: a research visit, a class or group visit, photography or
 *   filming, handling for an event, and an outside reproduction request.
 * - **Validation** (`checkUse`): a use needs a kind, a date, a short summary and
 *   a person or group; a research visit also needs the reading-room rules
 *   accepted before it is marked as having happened.
 * - **Calendar** (`calendarOf`): booked and past uses grouped by day for a month.
 * - **Yearly counts** (`yearlyCounts`): visits, visitors and objects shown per
 *   year and kind, for a grant report (T-143).
 *
 * - **Problems with a field** (`useProblems`, S-616): the same checks as issues
 *   naming the field, for the service and the form.
 *
 * Contact details belong to the person's record (T-138) and are staff-only;
 * nothing here is for a public page. Its own entry point
 * (`@oculus/core/collection-use`), so start-up and the admin do not carry it.
 */

import { issue, type Issue } from "./issues.js";

export const USE_KINDS = [
  "research-visit",
  "group-visit",
  "photography-filming",
  "event-handling",
  "reproduction-request",
] as const;
export type UseKind = (typeof USE_KINDS)[number];

export const USE_STATUSES = ["requested", "booked", "done", "cancelled"] as const;
export type UseStatus = (typeof USE_STATUSES)[number];

export const MAX_USE_OBJECTS = 200;
export const MAX_USE_SUMMARY = 2000;
export const MAX_USE_PEOPLE = 50;
export const MAX_USE_VISITORS = 100_000;
/** The longest "where" of a use. */
export const MAX_USE_PLACE = 200;

export interface CollectionUse {
  readonly id: string;
  readonly kind: UseKind;
  readonly status: UseStatus;
  /** The day of the use, `YYYY-MM-DD`. */
  readonly date: string;
  /** What was asked for or done, in a few sentences. */
  readonly summary: string;
  /** Record IDs of the people or groups (T-138); contact details stay on them. */
  readonly peopleIds: readonly string[];
  /**
   * People in the reading room's register of researchers (T-198a), by their
   * ID there: their contact details stay in it, and go with them.
   */
  readonly researcherIds?: readonly string[];
  /** Record IDs of the objects used or asked for. */
  readonly objectIds: readonly string[];
  /** How many people took part (a class, a film crew); at least 1. */
  readonly visitors: number;
  /** Research visits: the reading-room rules were accepted. */
  readonly rulesAccepted?: boolean;
  /** When it starts and ends that day, `HH:MM`, and where. */
  readonly startsAt?: string;
  readonly endsAt?: string;
  readonly place?: string;
  /** What was seen or came of it, once it has happened. */
  readonly outcome?: string;
  /** The research request form this began as (T-088h), if any. */
  readonly fromRequestId?: string;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `s` is a real calendar day. */
export function isDay(s: string): boolean {
  const m = DAY.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
/** Control characters but tab and line ends, which no text here holds. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/**
 * What is wrong with a use, each problem naming its field; empty when it is
 * fine to save. `today` (the organization's day) also refuses a use marked
 * done on a day to come.
 */
export function useProblems(use: CollectionUse, today?: string): Issue[] {
  const problems: Issue[] = [];
  const add = (field: keyof CollectionUse, code: string, message: string): void => {
    problems.push(issue([field], code, message));
  };
  if (!USE_KINDS.includes(use.kind)) {
    add("kind", "invalid_kind", "The kind of use is not one of the known kinds.");
  }
  if (!USE_STATUSES.includes(use.status)) {
    add("status", "invalid_status", "The status is not one of the known statuses.");
  }
  if (!isDay(use.date)) {
    add("date", "invalid_date", "The date is not a real day (YYYY-MM-DD).");
  } else if (today !== undefined && use.status === "done" && use.date > today) {
    add("date", "date_to_come", "A use is done only on its day or later: book it until then.");
  }
  const summary = use.summary.trim();
  if (summary === "") {
    add("summary", "required", "Say in a few words what was asked for or done.");
  }
  if (summary.length > MAX_USE_SUMMARY) add("summary", "too_long", "The summary is too long.");
  const people = use.peopleIds.length + (use.researcherIds?.length ?? 0);
  if (people === 0) add("peopleIds", "required", "Name at least one person or group.");
  if (people > MAX_USE_PEOPLE) {
    add("peopleIds", "too_many", `No more than ${String(MAX_USE_PEOPLE)} people in one use.`);
  }
  if (use.objectIds.length > MAX_USE_OBJECTS) {
    add("objectIds", "too_many", `No more than ${String(MAX_USE_OBJECTS)} objects in one use.`);
  }
  if (!Number.isInteger(use.visitors) || use.visitors < 1) {
    add("visitors", "invalid_number", "The number of people must be at least 1.");
  } else if (use.visitors > MAX_USE_VISITORS) {
    add("visitors", "too_many", "That is more people than one use holds.");
  }
  if (use.kind === "research-visit" && use.status === "done" && use.rulesAccepted !== true) {
    add(
      "rulesAccepted",
      "rules_not_accepted",
      "A research visit is done only once the reading-room rules were accepted.",
    );
  }
  for (const key of ["startsAt", "endsAt"] as const) {
    const time = use[key];
    if (time !== undefined && !TIME.test(time)) {
      add(key, "invalid_time", "A time is written HH:MM, from 00:00 to 23:59.");
    }
  }
  if (use.endsAt !== undefined && use.startsAt === undefined) {
    add("startsAt", "required", "Give the time it starts too.");
  } else if (use.endsAt !== undefined && use.startsAt !== undefined && use.endsAt <= use.startsAt) {
    add("endsAt", "ends_first", "It ends after it starts.");
  }
  if ((use.place ?? "").length > MAX_USE_PLACE) add("place", "too_long", "The place is too long.");
  if ((use.outcome ?? "").length > MAX_USE_SUMMARY) {
    add("outcome", "too_long", "What came of it is too long.");
  }
  for (const key of ["summary", "place", "outcome"] as const) {
    if (CONTROL.test(use[key] ?? "")) {
      add(key, "invalid_text", "This text holds characters that can't be shown.");
    }
  }
  return problems;
}

/** What is wrong with a use, in plain words; empty when it is fine to save. */
export function checkUse(use: CollectionUse): string[] {
  return useProblems(use).map((p) => p.message);
}

/** A request (T-088h) becomes a booked visit in one step; staff fill the date. */
export function visitFromRequest(request: {
  id: string;
  summary: string;
  personId: string;
  objectIds: readonly string[];
  date: string;
  /** The new use's own ID (a stored one is a UUID). */
  useId?: string;
  /** Whether `personId` is in the reading room's register rather than a record. */
  researcher?: boolean;
  startsAt?: string;
  rulesAccepted?: boolean;
}): CollectionUse {
  const inRegister = request.researcher === true;
  return {
    id: request.useId ?? `use-${request.id}`,
    kind: "research-visit",
    status: "booked",
    date: request.date,
    summary: request.summary,
    peopleIds: inRegister ? [] : [request.personId],
    ...(inRegister ? { researcherIds: [request.personId] } : {}),
    objectIds: [...new Set(request.objectIds)].slice(0, MAX_USE_OBJECTS),
    visitors: 1,
    rulesAccepted: request.rulesAccepted === true,
    ...(request.startsAt === undefined ? {} : { startsAt: request.startsAt }),
    fromRequestId: request.id,
  };
}

export interface CalendarDay<U extends CalendarUse = CollectionUse> {
  readonly date: string;
  readonly uses: readonly U[];
}

/** What the calendar reads of a use. */
export type CalendarUse = Pick<CollectionUse, "id" | "date" | "status" | "startsAt">;

/**
 * The uses in one month (`YYYY-MM`) by day, days in order, cancelled ones left
 * out; in a day, those with no time first, then by the time they start.
 */
export function calendarOf<U extends CalendarUse>(
  uses: readonly U[],
  month: string,
): CalendarDay<U>[] {
  const byDay = new Map<string, U[]>();
  for (const u of uses) {
    if (u.status === "cancelled" || !u.date.startsWith(`${month}-`)) continue;
    const list = byDay.get(u.date) ?? [];
    list.push(u);
    byDay.set(u.date, list);
  }
  return [...byDay.keys()].sort().map((date) => ({
    date,
    uses: [...(byDay.get(date) ?? [])].sort(
      (a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.id.localeCompare(b.id),
    ),
  }));
}

export interface YearlyCount {
  readonly year: number;
  readonly kind: UseKind;
  readonly uses: number;
  readonly visitors: number;
  /** Different objects used that year in that kind. */
  readonly objects: number;
}

/** Counts of finished uses per year and kind, oldest year first; nothing booked or cancelled counts. */
export function yearlyCounts(uses: readonly CollectionUse[]): YearlyCount[] {
  const rows = new Map<
    string,
    { year: number; kind: UseKind; uses: number; visitors: number; objects: Set<string> }
  >();
  for (const u of uses) {
    if (u.status !== "done" || !isDay(u.date)) continue;
    const year = Number(u.date.slice(0, 4));
    const key = `${String(year)}|${u.kind}`;
    const row = rows.get(key) ?? {
      year,
      kind: u.kind,
      uses: 0,
      visitors: 0,
      objects: new Set<string>(),
    };
    row.uses += 1;
    row.visitors += u.visitors;
    for (const o of u.objectIds) row.objects.add(o);
    rows.set(key, row);
  }
  return [...rows.values()]
    .sort((a, b) => a.year - b.year || USE_KINDS.indexOf(a.kind) - USE_KINDS.indexOf(b.kind))
    .map((r) => ({
      year: r.year,
      kind: r.kind,
      uses: r.uses,
      visitors: r.visitors,
      objects: r.objects.size,
    }));
}
