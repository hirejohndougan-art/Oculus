/**
 * Emergency planning for collections (S-627, D-672; the Collections Trust's
 * Spectrum 5.1 "Emergency planning for collections", no text copied): the
 * pure rules for a site's emergency plan and for how soon a record or a
 * storage place is saved. No reading, no clock, no outside service.
 *
 * - **The plan** (`checkEmergencyPlan`): what to do first, whom to call,
 *   where objects go, the risks with the day they were assessed, and where
 *   the copies kept elsewhere are.
 * - **Salvage priority** (`checkSalvage`): first, second or third, with a
 *   line for whoever carries it.
 * - **The salvage list** (`salvageList`): what to save grouped by the place
 *   it is in, the most urgent places first, things outside the building last.
 *
 * STAFF ONLY: it says where the most valued things are. Its own entry point
 * (`@oculus/core/emergency`), so start-up and the admin do not carry it.
 */
import { careText, isCareDay } from "./care-tasks.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const MAX_PLAN_ROWS = 50;
export const MAX_PLAN_LINE = 200;
export const MAX_PLAN_TEXT = 5_000;
export const MAX_SALVAGE_NOTE = 500;

export const RISK_LEVELS = ["low", "medium", "high"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

/** 1 is saved first. */
export const SALVAGE_PRIORITIES = [1, 2, 3] as const;
export type SalvagePriority = (typeof SALVAGE_PRIORITIES)[number];

export interface PlanRisk {
  readonly risk: string;
  readonly likelihood: RiskLevel;
  readonly effect: RiskLevel;
  /** What is done about it. */
  readonly action: string;
}
export interface PlanContact {
  readonly name: string;
  readonly role: string;
  readonly phone: string;
  readonly note: string;
}
export interface PlanPlace {
  readonly name: string;
  /** Its address, the way there, the key, who to ask. */
  readonly note: string;
}

export interface EmergencyPlan {
  /** What to do first, in order. */
  readonly steps: string;
  readonly contacts: readonly PlanContact[];
  /** Where objects are taken. */
  readonly evacuation: readonly PlanPlace[];
  readonly risks: readonly PlanRisk[];
  /** The day the risks were last assessed, or null. */
  readonly assessedOn: string | null;
  /** Where the copies kept away from the building are, and what they hold. */
  readonly copies: readonly PlanPlace[];
}

export const NO_PLAN: EmergencyPlan = Object.freeze({
  steps: "",
  contacts: Object.freeze([]),
  evacuation: Object.freeze([]),
  risks: Object.freeze([]),
  assessedOn: null,
  copies: Object.freeze([]),
});

export const PLAN_KEYS = [
  "steps",
  "contacts",
  "evacuation",
  "risks",
  "assessedOn",
  "copies",
] as const;

/** Each list's rows: their text keys (the first one required) and choice keys. */
const LISTS = {
  contacts: { words: "contact", text: ["name", "role", "phone", "note"], choice: [] },
  evacuation: { words: "place objects go", text: ["name", "note"], choice: [] },
  risks: { words: "risk", text: ["risk", "action"], choice: ["likelihood", "effect"] },
  copies: { words: "copy kept elsewhere", text: ["name", "note"], choice: [] },
} as const;

function rowsOf(input: unknown, list: keyof typeof LISTS, issues: Issue[]): unknown[] {
  const { words, text, choice } = LISTS[list];
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > MAX_PLAN_ROWS) {
    issues.push(
      issue([list], "invalid_list", `${list} is a list of at most ${String(MAX_PLAN_ROWS)}.`),
    );
    return [];
  }
  return input.map((row: unknown, i) => {
    if (!isPlainObject(row)) {
      issues.push(issue([list, i], "not_an_object", `Each ${words} is an object.`));
      return {};
    }
    const keys: readonly string[] = [...text, ...choice];
    for (const key of Object.keys(row)) {
      if (!keys.includes(key)) {
        issues.push(
          issue([list, i], "unknown_property", `A ${words} is given as ${keys.join(", ")}.`),
        );
      }
    }
    const out: Record<string, string> = {};
    const found: Issue[] = [];
    for (const key of text) {
      const long = key === "note" || key === "action";
      out[key] = careText(row[key], key, `${words}'s ${key}`, long ? 1_000 : MAX_PLAN_LINE, found);
      if (!long && out[key].includes("\n")) {
        found.push(issue([key], "line_break", `A ${words}'s ${key} is one line.`));
      }
    }
    if (out[text[0]] === "") {
      found.push(issue([text[0]], "required", `Say what each ${words} is.`));
    }
    for (const key of choice) {
      const value = row[key];
      if (!(RISK_LEVELS as readonly unknown[]).includes(value)) {
        found.push(issue([key], "invalid_choice", `A risk's ${key} is low, medium or high.`));
      }
      out[key] = String(value);
    }
    for (const f of found) issues.push(issue([list, i, ...f.path], f.code, f.message));
    return Object.freeze(out);
  });
}

/** Checks a site's plan as a person sends it; every problem found. */
export function checkEmergencyPlan(
  input: Readonly<Record<string, unknown>>,
): Validated<EmergencyPlan> {
  const issues: Issue[] = [];
  const steps = careText(input.steps, "steps", "first steps", MAX_PLAN_TEXT, issues);
  const lists = {
    contacts: rowsOf(input.contacts, "contacts", issues) as PlanContact[],
    evacuation: rowsOf(input.evacuation, "evacuation", issues) as PlanPlace[],
    risks: rowsOf(input.risks, "risks", issues) as PlanRisk[],
    copies: rowsOf(input.copies, "copies", issues) as PlanPlace[],
  };
  const assessedOn = input.assessedOn ?? null;
  if (assessedOn !== null && !isCareDay(assessedOn)) {
    issues.push(
      issue(["assessedOn"], "invalid_date", "The day the risks were assessed is YYYY-MM-DD."),
    );
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({ steps, ...lists, assessedOn: assessedOn as string | null }),
  };
}

export interface Salvage {
  /** Null: no priority. */
  readonly priority: SalvagePriority | null;
  /** For whoever carries it: how many people, what to use. */
  readonly note: string;
}

/** Checks a salvage priority and its note. */
export function checkSalvage(input: Readonly<Record<string, unknown>>): Validated<Salvage> {
  const issues: Issue[] = [];
  const priority = input.priority ?? null;
  if (priority !== null && !(SALVAGE_PRIORITIES as readonly unknown[]).includes(priority)) {
    issues.push(
      issue(["priority"], "invalid_choice", "Salvage priority is 1, 2 or 3, or null for none."),
    );
  }
  const note = careText(input.note, "note", "salvage note", MAX_SALVAGE_NOTE, issues);
  if (priority === null && note !== "") {
    issues.push(issue(["note"], "not_allowed", "A salvage note goes with a priority."));
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: Object.freeze({ priority: priority as SalvagePriority | null, note }) };
}

/** Something to save: a record with a priority, where it is now. */
export interface SalvageItem {
  readonly recordId: string;
  readonly title: string;
  /** Its ID number, or "". */
  readonly number: string;
  readonly priority: SalvagePriority;
  readonly note: string;
  /** What it could do to whoever carries it, and how it is handled (S-632), or "". */
  readonly hazards: string;
  readonly handling: string;
  /** The place it is in now, or null when it was never placed. */
  readonly placeId: string | null;
}

export interface SalvagePlace {
  readonly placeId: string;
  readonly label: string;
  /** Not in the building (a lender's, a studio): nothing to save there. */
  readonly outside: boolean;
  /** The place's own priority: save everything in it. */
  readonly priority: SalvagePriority | null;
  readonly note: string;
}

export interface SalvageGroup extends Omit<SalvagePlace, "placeId"> {
  /** Null for the records with no place recorded. */
  readonly placeId: string | null;
  readonly items: readonly SalvageItem[];
}

const LAST = 4;

/**
 * What to save, by the place it is in: places by their most urgent priority
 * (their own or of something in them), then by name; records with no place
 * recorded next, and places outside the building last. A place with neither
 * a priority nor a prioritized record is left out.
 */
export function salvageList(
  places: readonly SalvagePlace[],
  items: readonly SalvageItem[],
): readonly SalvageGroup[] {
  const byPlace = new Map<string | null, SalvageItem[]>();
  const known = new Set(places.map((p) => p.placeId));
  for (const item of items) {
    const at = item.placeId !== null && known.has(item.placeId) ? item.placeId : null;
    byPlace.set(at, [...(byPlace.get(at) ?? []), item]);
  }
  const sorted = (list: readonly SalvageItem[]) =>
    Object.freeze(
      [...list].sort((a, b) => a.priority - b.priority || a.title.localeCompare(b.title)),
    );
  const groups: SalvageGroup[] = places
    .filter((p) => p.priority !== null || byPlace.has(p.placeId))
    .map((p) => Object.freeze({ ...p, items: sorted(byPlace.get(p.placeId) ?? []) }));
  const unplaced = byPlace.get(null);
  if (unplaced !== undefined) {
    groups.push(
      Object.freeze({
        placeId: null,
        label: "",
        outside: false,
        priority: null,
        note: "",
        items: sorted(unplaced),
      }),
    );
  }
  const urgency = (g: SalvageGroup) => Math.min(g.priority ?? LAST, g.items[0]?.priority ?? LAST);
  const rank = (g: SalvageGroup) => (g.outside ? 2 : g.placeId === null ? 1 : 0);
  return Object.freeze(
    groups.sort(
      (a, b) =>
        rank(a) - rank(b) ||
        urgency(a) - urgency(b) ||
        a.label.localeCompare(b.label, undefined, { numeric: true }),
    ),
  );
}
