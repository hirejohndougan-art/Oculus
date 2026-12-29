/**
 * Recurring care (S-555, D-670): the pure rules for a care task staff repeat
 * on an object, an archival unit, a container or a storage place, such as
 * oiling a saddle's leather or changing a box's silica gel. No reading, no
 * clock, no outside service.
 *
 * - **A task** says what is done, how (instructions), every how many months,
 *   when it is next due and, if chosen, who does it.
 * - **Done** (`nextDueAfter`): the next date counts from the day it was done,
 *   not the day it was due, so a late one doesn't fall due again at once.
 * - **Due** (`careState`): overdue, due soon (within two weeks) or later.
 *
 * STAFF ONLY. Its own entry point (`@oculus/core/care-tasks`), so start-up
 * and the admin do not carry it.
 */
import { issue, textProblem, type Issue, type Validated } from "./issues.js";

export const MAX_CARE_LINE = 200;
export const MAX_CARE_TEXT = 2_000;
/** Every month to every ten years. */
export const MAX_CARE_MONTHS = 120;
/** A task due within this many days is due soon. */
export const CARE_SOON_DAYS = 14;

/** What doing a task on a record also writes: a condition check, or a finished treatment. */
export const CARE_ENTRIES = ["condition", "treatment"] as const;
export type CareEntry = (typeof CARE_ENTRIES)[number];

export type CareState = "overdue" | "soon" | "later";

export interface CareTaskFields {
  /** What is done, one line. */
  readonly what: string;
  /** How, or "" for none. */
  readonly instructions: string;
  readonly everyMonths: number;
  /** `YYYY-MM-DD`. */
  readonly nextDue: string;
  /** The member of staff who does it, or null for anyone. */
  readonly assigneeId: string | null;
  /** No longer done: kept with its history, never due. */
  readonly stopped: boolean;
}

export const CARE_TASK_KEYS = [
  "what",
  "instructions",
  "everyMonths",
  "nextDue",
  "assigneeId",
  "stopped",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `value` is a real day written `YYYY-MM-DD`, from 1900 to 2999. */
export function isCareDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = DAY.exec(value);
  if (m === null) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2999 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** `day` plus a number of days. */
export function daysAfter(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/**
 * When a task done on `doneOn` is next due: the same day of the month,
 * `everyMonths` later, or that month's last day when it is shorter
 * (31 January + 1 month is 28 or 29 February).
 */
export function nextDueAfter(doneOn: string, everyMonths: number): string {
  const [y, m, d] = [
    Number(doneOn.slice(0, 4)),
    Number(doneOn.slice(5, 7)),
    Number(doneOn.slice(8, 10)),
  ];
  const months = y * 12 + (m - 1) + everyMonths;
  const [year, month] = [Math.floor(months / 12), (months % 12) + 1];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** Whether something due on `nextDue` is overdue, due soon or later, seen on `today`. */
export function careState(nextDue: string, today: string): CareState {
  if (nextDue < today) return "overdue";
  return nextDue <= daysAfter(today, CARE_SOON_DAYS) ? "soon" : "later";
}

/** Text from a person: composed, trimmed, and refused with characters no screen can show. */
export function careText(
  value: unknown,
  path: string,
  what: string,
  max: number,
  issues: Issue[],
): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    issues.push(issue([path], "invalid_text", `The ${what} is text.`));
    return "";
  }
  const text = value.normalize("NFC").replace(/\r\n?/g, "\n").trim();
  if (text.length > max) {
    issues.push(issue([path], "too_long", `The ${what} can be at most ${String(max)} characters.`));
  }
  if (textProblem(text) !== undefined) {
    issues.push(issue([path], "invalid_text", `The ${what} holds characters that can't be shown.`));
  }
  return text;
}

/** `text`, at most `max` long, never cut through the middle of a character (S-1978). */
export function cutText(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max).replace(/[\ud800-\udbff]$/, "");
}

/** Checks a task's own fields as a person sends them; every problem found. */
export function checkCareTask(input: Readonly<Record<string, unknown>>): Validated<CareTaskFields> {
  const issues: Issue[] = [];
  const what = careText(input.what, "what", "care needed", MAX_CARE_LINE, issues);
  if (what === "") issues.push(issue(["what"], "required", "Say what is done."));
  if (/[\n\t\u2028\u2029]/u.test(what)) {
    issues.push(issue(["what"], "line_break", "What is done is one line."));
  }
  const instructions = careText(
    input.instructions,
    "instructions",
    "instructions",
    MAX_CARE_TEXT,
    issues,
  );
  const everyMonths = input.everyMonths;
  if (
    typeof everyMonths !== "number" ||
    !Number.isInteger(everyMonths) ||
    everyMonths < 1 ||
    everyMonths > MAX_CARE_MONTHS
  ) {
    issues.push(
      issue(
        ["everyMonths"],
        "invalid_number",
        `How often is a whole number of months, 1 to ${String(MAX_CARE_MONTHS)}.`,
      ),
    );
  }
  const nextDue = input.nextDue;
  if (!isCareDay(nextDue)) {
    issues.push(issue(["nextDue"], "invalid_date", "When it is next due is a day, YYYY-MM-DD."));
  }
  const assigneeId = input.assigneeId ?? null;
  if (assigneeId !== null && (typeof assigneeId !== "string" || !UUID.test(assigneeId))) {
    issues.push(issue(["assigneeId"], "invalid_user", "Who does it is one of the staff."));
  }
  const stopped = input.stopped ?? false;
  if (typeof stopped !== "boolean") {
    issues.push(issue(["stopped"], "invalid_choice", "stopped is true or false."));
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      what,
      instructions,
      everyMonths: everyMonths as number,
      nextDue: nextDue as string,
      assigneeId: assigneeId as string | null,
      stopped: stopped as boolean,
    }),
  };
}

// ---------------------------------------------------------------------------
// What a record needs, and its next condition check (S-632, D-671)

/** What staff say a record needs, each plain text, "" when nothing is said. */
export const CARE_NEED_KEYS = ["hazards", "handling", "packing", "storage", "display"] as const;
export type CareNeedKey = (typeof CARE_NEED_KEYS)[number];

export interface CareNeeds extends Readonly<Record<CareNeedKey, string>> {
  /** The day its condition is next to be checked, `YYYY-MM-DD`, or null. */
  readonly nextCheckOn: string | null;
}

export const NO_CARE_NEEDS: CareNeeds = Object.freeze({
  hazards: "",
  handling: "",
  packing: "",
  storage: "",
  display: "",
  nextCheckOn: null,
});

const NEED_WORDS: Readonly<Record<CareNeedKey, string>> = Object.freeze({
  hazards: "hazards",
  handling: "handling requirements",
  packing: "packing requirements",
  storage: "storage requirements",
  display: "display requirements",
});

/** Checks what a person says a record needs; every problem found. */
export function checkCareNeeds(input: Readonly<Record<string, unknown>>): Validated<CareNeeds> {
  const issues: Issue[] = [];
  const texts = Object.fromEntries(
    CARE_NEED_KEYS.map((key) => [
      key,
      careText(input[key], key, NEED_WORDS[key], MAX_CARE_TEXT, issues),
    ]),
  ) as Record<CareNeedKey, string>;
  const nextCheckOn = input.nextCheckOn ?? null;
  if (nextCheckOn !== null && !isCareDay(nextCheckOn)) {
    issues.push(
      issue(["nextCheckOn"], "invalid_date", "The next check is a day, YYYY-MM-DD, or left out."),
    );
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({ ...texts, nextCheckOn: nextCheckOn as string | null }),
  };
}

/**
 * The first day a condition check counts as the one planned for
 * `nextCheckOn`: once it was due soon. An earlier check (before a loan, say)
 * leaves the planned one to be made.
 */
export const checkCountsFrom = (nextCheckOn: string): string =>
  daysAfter(nextCheckOn, -CARE_SOON_DAYS);

/**
 * Where a record's planned condition check stands on `today`: null when none
 * is planned, or one has been made since it fell due.
 */
export function plannedCheckState(
  nextCheckOn: string | null,
  lastCheckOn: string | null,
  today: string,
): CareState | null {
  if (nextCheckOn === null) return null;
  if (lastCheckOn !== null && lastCheckOn >= checkCountsFrom(nextCheckOn)) return null;
  return careState(nextCheckOn, today);
}
