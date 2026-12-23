/**
 * Recurring care in the admin (S-555, D-670): the shapes the server sends
 * and what the forms send back. No words here: the screens take theirs from
 * the catalog.
 */

/** Core's limits (`@oculus/core/care-tasks`). */
export const MAX_WHAT = 200;
export const MAX_TEXT = 2_000;
/** The most things one reminder names (the server's limit). */
export const MAX_REMIND = 100;

export const CONDITIONS = ["good", "fair", "needs_conservation"] as const;
/** What doing a record's task can also write, as the form offers it. */
export const ENTRIES = ["none", ...CONDITIONS, "treatment"] as const;

export interface CareTask {
  readonly id: string;
  readonly recordId: string | null;
  readonly locationId: string | null;
  readonly siteId: string;
  readonly targetLabel: string;
  readonly what: string;
  readonly instructions: string;
  readonly everyMonths: number;
  readonly nextDue: string;
  readonly assigneeId: string | null;
  readonly assigneeName: string | null;
  readonly stopped: boolean;
  readonly lastDone: string | null;
  readonly state: "overdue" | "soon" | "later" | null;
  readonly mine: boolean;
  readonly mayEdit: boolean;
  readonly remindedAt: string | null;
  readonly version: number;
}

export interface CareList {
  readonly tasks: readonly CareTask[];
  readonly more: boolean;
  readonly today: string;
  readonly mayAdd: boolean;
}

export interface CareDone {
  readonly id: string;
  readonly doneOn: string;
  readonly nextDue: string;
  readonly note: string;
  readonly conditionCheckId: string | null;
  readonly treatmentId: string | null;
  readonly recordedBy: string;
}

/** What a task is for: one record, or one storage place looked after by a site. */
export type CareTarget =
  { readonly recordId: string } | { readonly locationId: string; readonly siteId: string };

export interface TaskForm {
  readonly what: string;
  readonly instructions: string;
  readonly everyMonths: string;
  readonly nextDue: string;
  readonly assigneeId: string;
}

export const CARE_KEY = ["care-tasks"] as const;

/** The list's address for what a screen shows. */
export function carePath(query: {
  readonly siteId?: string | undefined;
  readonly recordId?: string | undefined;
  readonly locationId?: string | undefined;
  readonly due?: boolean;
}): string {
  const q = new URLSearchParams();
  for (const key of ["siteId", "recordId", "locationId"] as const) {
    const value = query[key];
    if (value !== undefined) q.set(key, value);
  }
  if (query.due === true) q.set("due", "true");
  const text = q.toString();
  return text === "" ? "/api/care-tasks" : `/api/care-tasks?${text}`;
}

export const emptyTask = (today: string): TaskForm => ({
  what: "",
  instructions: "",
  everyMonths: "12",
  nextDue: today,
  assigneeId: "",
});

export const formOfTask = (task: CareTask): TaskForm => ({
  what: task.what,
  instructions: task.instructions,
  everyMonths: String(task.everyMonths),
  nextDue: task.nextDue,
  assigneeId: task.assigneeId ?? "",
});

/** The form as the server reads it; a number that isn't one is sent as typed, for it to refuse. */
export function taskBody(form: TaskForm, stopped: boolean): Record<string, unknown> {
  const months = form.everyMonths.trim();
  return {
    what: form.what.trim(),
    instructions: form.instructions.trim(),
    everyMonths: /^\d+$/.test(months) ? Number(months) : months,
    nextDue: form.nextDue.trim(),
    assigneeId: form.assigneeId === "" ? null : form.assigneeId,
    stopped,
  };
}

/** What marking a task done sends. */
export function doneBody(form: {
  readonly doneOn: string;
  readonly note: string;
  readonly entry: string;
}): Record<string, unknown> {
  return {
    doneOn: form.doneOn.trim(),
    note: form.note.trim(),
    ...(form.entry === "none"
      ? {}
      : form.entry === "treatment"
        ? { treatment: true }
        : { condition: form.entry }),
  };
}

// ---------------------------------------------------------------------------
// What a record needs, and its condition checks (S-632, D-671)

export const NEED_KEYS = ["hazards", "handling", "packing", "storage", "display"] as const;
export type NeedKey = (typeof NEED_KEYS)[number];

export interface CareNeeds extends Readonly<Record<NeedKey, string>> {
  readonly nextCheckOn: string | null;
}

export interface CareNeedsView {
  readonly needs: CareNeeds;
  readonly version: number;
  readonly checkState: "overdue" | "soon" | "later" | null;
  readonly mayEdit: boolean;
  readonly history: readonly (CareNeeds & {
    readonly version: number;
    readonly savedBy: string;
    readonly savedAt: string;
  })[];
}

export interface PlannedCheck {
  readonly recordId: string;
  readonly title: string;
  readonly siteId: string;
  readonly nextCheckOn: string;
  readonly lastCheckOn: string | null;
  readonly state: "overdue" | "soon" | "later";
  readonly mayEdit: boolean;
  readonly remindedAt: string | null;
}

/** Why a check was made (core's `CONDITION_CHECK_REASONS`). */
export const CHECK_REASONS = [
  "routine",
  "entry",
  "audit",
  "loan_out",
  "loan_in",
  "loan_return",
  "exhibition",
  "move",
  "conservation",
  "damage",
  "other",
] as const;

export interface ConditionCheck {
  readonly id: string;
  readonly checkedOn: string;
  readonly checkedBy: string;
  readonly condition: (typeof CONDITIONS)[number];
  readonly reason: (typeof CHECK_REASONS)[number];
  readonly fitToMove?: boolean;
  readonly loanId?: string;
  readonly note?: string;
}

export interface ConditionReply {
  readonly checks: readonly ConditionCheck[];
  readonly fitToday: {
    readonly fit: boolean;
    readonly because: "fit" | "unfit" | "stale" | "unchecked";
  };
}

export const needsKey = (recordId: string) => [...CARE_KEY, "needs", recordId] as const;
export const checksKey = (recordId: string) => ["condition-checks", recordId] as const;

export function plannedPath(query: {
  readonly siteId?: string | undefined;
  readonly due?: boolean;
}) {
  return carePath(query).replace("/api/care-tasks", "/api/planned-checks");
}

/** A condition check as the server takes it; "" for fit to move follows the condition. */
export function checkBody(form: {
  readonly checkedOn: string;
  readonly checkedBy: string;
  readonly condition: string;
  readonly reason: string;
  readonly fit: string;
  readonly note: string;
}): Record<string, unknown> {
  return {
    checkedOn: form.checkedOn.trim(),
    checkedBy: form.checkedBy.trim(),
    condition: form.condition,
    reason: form.reason,
    ...(form.fit === "" ? {} : { fitToMove: form.fit === "yes" }),
    ...(form.note.trim() === "" ? {} : { note: form.note.trim() }),
  };
}
