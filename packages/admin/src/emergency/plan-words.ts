/**
 * Emergency planning in the admin (S-627, D-672): the shapes the server sends
 * and the plan's form. No words here: the screens take theirs from the
 * catalog.
 */

export const RISK_LEVELS = ["low", "medium", "high"] as const;
type Level = (typeof RISK_LEVELS)[number];
/** The most rows one list of the plan holds (core's `MAX_PLAN_ROWS`). */
export const MAX_ROWS = 50;

export interface EmergencyPlan {
  readonly steps: string;
  readonly contacts: readonly {
    readonly name: string;
    readonly role: string;
    readonly phone: string;
    readonly note: string;
  }[];
  readonly evacuation: readonly { readonly name: string; readonly note: string }[];
  readonly risks: readonly {
    readonly risk: string;
    readonly likelihood: Level;
    readonly effect: Level;
    readonly action: string;
  }[];
  readonly assessedOn: string | null;
  readonly copies: readonly { readonly name: string; readonly note: string }[];
}

export interface SalvageItem {
  readonly recordId: string;
  readonly title: string;
  readonly number: string;
  readonly priority: 1 | 2 | 3;
  readonly note: string;
  readonly hazards: string;
  readonly handling: string;
}

export interface SalvageGroup {
  readonly placeId: string | null;
  readonly label: string;
  readonly outside: boolean;
  readonly priority: 1 | 2 | 3 | null;
  readonly note: string;
  readonly items: readonly SalvageItem[];
}

export interface EmergencyView {
  readonly plan: EmergencyPlan;
  readonly version: number;
  readonly mayEdit: boolean;
  readonly history: readonly {
    readonly version: number;
    readonly savedBy: string;
    readonly savedAt: string;
  }[];
  readonly salvage: readonly SalvageGroup[];
  readonly more: boolean;
}

export const planKey = (siteId: string) => ["emergency-plan", siteId] as const;

/** The plan's lists: each row's fields, in the form's order; long ones over several lines. */
export const LISTS = {
  contacts: [
    { key: "name", kind: "line" },
    { key: "role", kind: "line" },
    { key: "phone", kind: "line" },
    { key: "note", kind: "text" },
  ],
  evacuation: [
    { key: "name", kind: "line" },
    { key: "note", kind: "text" },
  ],
  risks: [
    { key: "risk", kind: "line" },
    { key: "likelihood", kind: "level" },
    { key: "effect", kind: "level" },
    { key: "action", kind: "text" },
  ],
  copies: [
    { key: "name", kind: "line" },
    { key: "note", kind: "text" },
  ],
} as const;
export type ListKey = keyof typeof LISTS;
export type Row = Readonly<Record<string, string>>;

export interface PlanForm {
  readonly steps: string;
  readonly assessedOn: string;
  readonly contacts: readonly Row[];
  readonly evacuation: readonly Row[];
  readonly risks: readonly Row[];
  readonly copies: readonly Row[];
}

export const emptyRow = (list: ListKey): Row =>
  Object.fromEntries(LISTS[list].map((f) => [f.key, f.kind === "level" ? "medium" : ""]));

export const formOfPlan = (plan: EmergencyPlan): PlanForm => ({
  steps: plan.steps,
  assessedOn: plan.assessedOn ?? "",
  contacts: plan.contacts.map((r) => ({ ...r })),
  evacuation: plan.evacuation.map((r) => ({ ...r })),
  risks: plan.risks.map((r) => ({ ...r })),
  copies: plan.copies.map((r) => ({ ...r })),
});

/** The form as the server takes it; rows left empty are left out. */
export function planBody(form: PlanForm): Record<string, unknown> {
  const rows = (list: ListKey) =>
    form[list].filter((row) =>
      LISTS[list].some((f) => f.kind !== "level" && (row[f.key] ?? "").trim() !== ""),
    );
  return {
    steps: form.steps,
    assessedOn: form.assessedOn.trim() === "" ? null : form.assessedOn.trim(),
    contacts: rows("contacts"),
    evacuation: rows("evacuation"),
    risks: rows("risks"),
    copies: rows("copies"),
  };
}
