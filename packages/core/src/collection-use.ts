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
 * Contact details belong to the person's record (T-138) and are staff-only;
 * nothing here is for a public page. Its own entry point
 * (`@oculus/core/collection-use`), so start-up and the admin do not carry it.
 */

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
/** The most people or groups one use names (S-616). */
export const MAX_USE_PEOPLE = 50;
/** The most people one use counts (a festival day, not a typing slip). */
export const MAX_USE_VISITORS = 100_000;
export const MAX_USE_SUMMARY = 2000;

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
  /** Record IDs of the objects used or asked for. */
  readonly objectIds: readonly string[];
  /** How many people took part (a class, a film crew); at least 1. */
  readonly visitors: number;
  /** Research visits: the reading-room rules were accepted. */
  readonly rulesAccepted?: boolean;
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

/** What is wrong with a use, in plain words; empty when it is fine to save. */
export function checkUse(use: CollectionUse): string[] {
  const problems: string[] = [];
  if (!USE_KINDS.includes(use.kind))
    problems.push("The kind of use is not one of the known kinds.");
  if (!USE_STATUSES.includes(use.status))
    problems.push("The status is not one of the known statuses.");
  if (!isDay(use.date)) problems.push("The date is not a real day (YYYY-MM-DD).");
  const summary = use.summary.trim();
  if (summary === "") problems.push("Say in a few words what was asked for or done.");
  if (summary.length > MAX_USE_SUMMARY) problems.push("The summary is too long.");
  if (use.peopleIds.length === 0) problems.push("Name at least one person or group.");
  if (use.peopleIds.length > MAX_USE_PEOPLE)
    problems.push(`No more than ${String(MAX_USE_PEOPLE)} people or groups in one use.`);
  if (use.objectIds.length > MAX_USE_OBJECTS)
    problems.push(`No more than ${String(MAX_USE_OBJECTS)} objects in one use.`);
  if (!Number.isInteger(use.visitors) || use.visitors < 1)
    problems.push("The number of people must be at least 1.");
  else if (use.visitors > MAX_USE_VISITORS)
    problems.push(`The number of people must be at most ${String(MAX_USE_VISITORS)}.`);
  if (use.kind === "research-visit" && use.status === "done" && use.rulesAccepted !== true) {
    problems.push("A research visit is done only once the reading-room rules were accepted.");
  }
  return problems;
}

/** A request (T-088h) becomes a booked visit in one step; staff fill the date. */
export function visitFromRequest(request: {
  id: string;
  summary: string;
  personId: string;
  objectIds: readonly string[];
  date: string;
}): CollectionUse {
  return {
    id: `use-${request.id}`,
    kind: "research-visit",
    status: "booked",
    date: request.date,
    summary: request.summary,
    peopleIds: [request.personId],
    objectIds: [...new Set(request.objectIds)].slice(0, MAX_USE_OBJECTS),
    visitors: 1,
    rulesAccepted: false,
    fromRequestId: request.id,
  };
}

/** The research request form's answers (T-088h) a booked visit's summary is made from. */
export interface RequestAnswers {
  readonly topic?: string | undefined;
  readonly details?: string | undefined;
  readonly records?: string | undefined;
}

/**
 * A booked visit's summary from a research request (S-616): what is being
 * researched, then what the person would like to know or see, then records
 * they already know of; cut to `MAX_USE_SUMMARY` characters. Plain text. A
 * tab, which a visitor's pasted text may hold and a use's summary may not,
 * becomes a space (S-2032).
 */
export function requestSummary(answers: RequestAnswers): string {
  const parts = [answers.topic, answers.details, answers.records]
    .map((p) => (typeof p === "string" ? p.replace(/\t+/g, " ").trim() : ""))
    .filter((p) => p !== "");
  const text = parts.join("\n\n");
  if (text.length <= MAX_USE_SUMMARY) return text;
  // Cut whole characters, so core's length check (UTF-16) passes with room for "…".
  let out = "";
  for (const c of text) {
    if (out.length + c.length > MAX_USE_SUMMARY - 1) break;
    out += c;
  }
  return `${out}…`;
}

export interface CalendarDay {
  readonly date: string;
  readonly uses: readonly CollectionUse[];
}

/** The uses in one month (`YYYY-MM`) by day, days in order, cancelled ones left out. */
export function calendarOf(uses: readonly CollectionUse[], month: string): CalendarDay[] {
  const byDay = new Map<string, CollectionUse[]>();
  for (const u of uses) {
    if (u.status === "cancelled" || !u.date.startsWith(`${month}-`)) continue;
    const list = byDay.get(u.date) ?? [];
    list.push(u);
    byDay.set(u.date, list);
  }
  return [...byDay.keys()].sort().map((date) => ({
    date,
    uses: [...(byDay.get(date) ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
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
