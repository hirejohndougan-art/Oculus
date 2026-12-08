/**
 * Collection assessments (roadmap T-134, decision D-405): a dated survey of
 * a collection, a record or a container, as ArchivesSpace's assessments
 * module and the processing surveys archives run for grant applications
 * keep: who assessed it, its condition (T-018's scale, `CONDITIONS`, with a
 * note), housing needs, processing status (with an estimated percentage
 * when partly processed), research value, priority, its extent (linear
 * feet and items, for the site report's totals) and a valuation.
 *
 * Assessments are never changed or deleted: a new one is the target's
 * current assessment, and the older ones are its history.
 *
 * `validateAssessment` checks one whole: `id`, `organizationId`, exactly
 * one of `recordId` (a collection or record) or `containerId` (a T-133
 * container, a storage location), `on` (not after `today`), `by` (who
 * assessed it, one line), `condition`, `conditionNote`, `housing` (a set of
 * `HOUSING_NEEDS`), `processing`, `processedPercent` (only, and required,
 * when `partly`), `researchValue`, `priority`, `linearFeet`, `items`,
 * `valuation` (`{ amount, currency, note? }`, an amount as decimal text so
 * no money is ever a float) and `note`.
 *
 * STAFF ONLY: assessments say what is fragile, mouldy or valuable. Nothing
 * here reaches public output, and the valuation is shown only to people
 * who may edit the target (Q-16, as loans' valuations are; the service
 * decides). Loaded only with the assessment routes
 * (`@oculus/core/assessments`), never at one-request start-up (D-273).
 */
import { randomUUID } from "node:crypto";
import { CONDITIONS, type Condition } from "./condition-checks.js";
import { type Validated } from "./issues.js";
import { isOrganizationId, type OrganizationId } from "./organizations.js";
import { IssueList, type JsonValue } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import { MAX_STORAGE_NOTE_LENGTH, guarded, isIsoDay, readTop, unknownKeys } from "./storage.js";

declare const assessmentIdBrand: unique symbol;
export type AssessmentId = string & { readonly [assessmentIdBrand]: true };

export { CONDITIONS as ASSESSMENT_CONDITIONS };

/** What the housing needs (more than one may apply). */
export const HOUSING_NEEDS = ["rehouse", "mould", "pests", "fragile"] as const;
export type HousingNeed = (typeof HOUSING_NEEDS)[number];

export const PROCESSING_STATUSES = ["unprocessed", "partly", "processed"] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

export const RESEARCH_VALUES = ["low", "medium", "high"] as const;
export type ResearchValue = (typeof RESEARCH_VALUES)[number];

export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const MAX_ASSESSMENT_LINE = 200;
/** The most linear feet one assessment may give (a whole building's holdings fit). */
export const MAX_LINEAR_FEET = 1_000_000;
/** The most items one assessment may count. */
export const MAX_ITEMS = 100_000_000;
/** A valuation's amount: up to 13 digits, an optional two-digit fraction. */
const AMOUNT = /^(0|[1-9][0-9]{0,12})(\.[0-9]{1,2})?$/;
const CURRENCY = /^[A-Z]{3}$/;

export interface Valuation {
  /** Decimal text, `"1250"` or `"1250.50"`; never a float. */
  readonly amount: string;
  /** ISO 4217, `"USD"`. */
  readonly currency: string;
  readonly note?: string;
}

export interface Assessment {
  readonly id: AssessmentId;
  readonly organizationId: OrganizationId;
  /** A collection or record assessed (one of this or `containerId`). */
  readonly recordId?: RecordId;
  /** A container assessed (a T-133 storage location marked as a container). */
  readonly containerId?: string;
  /** The day it was assessed, `YYYY-MM-DD`. */
  readonly on: string;
  /** Who assessed it, one line. */
  readonly by: string;
  readonly condition?: Condition;
  readonly conditionNote?: string;
  readonly housing?: readonly HousingNeed[];
  readonly processing?: ProcessingStatus;
  /** 1 to 99, only when `processing` is `partly`. */
  readonly processedPercent?: number;
  readonly researchValue?: ResearchValue;
  readonly priority?: Priority;
  readonly linearFeet?: number;
  readonly items?: number;
  readonly valuation?: Valuation;
  readonly note?: string;
}

const KEYS = [
  "id",
  "organizationId",
  "recordId",
  "containerId",
  "on",
  "by",
  "condition",
  "conditionNote",
  "housing",
  "processing",
  "processedPercent",
  "researchValue",
  "priority",
  "linearFeet",
  "items",
  "valuation",
  "note",
] as const;

const VALUATION_KEYS = ["amount", "currency", "note"] as const;

const LIMITS = {
  maxDepth: 2,
  maxValues: 40,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 4 * MAX_STORAGE_NOTE_LENGTH + 2_000,
} as const;

const ONE_LINE_BREAKS = /[\t\n\r\u2028\u2029]/;

export function newAssessmentId(): AssessmentId {
  return randomUUID() as AssessmentId;
}

export function isAssessmentId(value: unknown): value is AssessmentId {
  return isRecordId(value);
}

function checkLine(
  value: JsonValue | undefined,
  path: (string | number)[],
  what: string,
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(path, "invalid_text", `The ${what} is text; leave it out when there is none.`);
    return;
  }
  if (value !== value.trim())
    issues.add(path, "untrimmed", `The ${what} starts or ends with spaces.`);
  if (value.length > MAX_ASSESSMENT_LINE) {
    issues.add(
      path,
      "too_long",
      `The ${what} can be at most ${String(MAX_ASSESSMENT_LINE)} characters.`,
    );
  }
  if (ONE_LINE_BREAKS.test(value)) issues.add(path, "line_break", `The ${what} is one line.`);
}

function checkNote(
  value: JsonValue | undefined,
  path: (string | number)[],
  what: string,
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(path, "invalid_text", `The ${what} is text; leave it out when there is none.`);
  } else if (value.length > MAX_STORAGE_NOTE_LENGTH) {
    issues.add(
      path,
      "too_long",
      `The ${what} can be at most ${String(MAX_STORAGE_NOTE_LENGTH)} characters.`,
    );
  }
}

function checkChoice(
  value: JsonValue | undefined,
  key: string,
  choices: readonly string[],
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (typeof value !== "string" || !choices.includes(value)) {
    issues.add([key], "invalid_choice", `${key} is one of: ${choices.join(", ")}.`);
  }
}

/** Checks one assessment whole (D-405). `today` is the organization's day, `YYYY-MM-DD`. */
export function validateAssessment(input: unknown, today: string): Validated<Assessment> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "An assessment must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, KEYS, "an assessment", issues);
    if (!isAssessmentId(d.id)) {
      issues.add(["id"], "invalid_id", "The assessment ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId is an organization ID.",
      );
    }
    if ((d.recordId === undefined) === (d.containerId === undefined)) {
      issues.add(
        ["recordId"],
        "one_target",
        "An assessment is of one collection or record (recordId) or one container (containerId).",
      );
    }
    if (d.recordId !== undefined && !isRecordId(d.recordId)) {
      issues.add(["recordId"], "invalid_id", "recordId is the collection or record assessed.");
    }
    if (d.containerId !== undefined && !isRecordId(d.containerId)) {
      issues.add(["containerId"], "invalid_id", "containerId is the container assessed.");
    }
    if (!isIsoDay(d.on)) {
      issues.add(["on"], "invalid_date", "The day it was assessed is written YYYY-MM-DD.");
    } else if (isIsoDay(today) && d.on > today) {
      issues.add(["on"], "future_date", "An assessment is recorded once it has been made.");
    }
    if (d.by === undefined) issues.add(["by"], "required", "Say who assessed it.");
    checkLine(d.by, ["by"], "name of who assessed it", issues);
    checkChoice(d.condition, "condition", CONDITIONS, issues);
    checkNote(d.conditionNote, ["conditionNote"], "condition note", issues);
    if (d.housing !== undefined) {
      const list = d.housing;
      if (!Array.isArray(list) || list.length === 0) {
        issues.add(
          ["housing"],
          "invalid_list",
          "housing is a list of needs; leave it out for none.",
        );
      } else {
        const seen = new Set<string>();
        list.forEach((need, i) => {
          if (typeof need !== "string" || !(HOUSING_NEEDS as readonly string[]).includes(need)) {
            issues.add(
              ["housing", i],
              "invalid_choice",
              `Each need is one of: ${HOUSING_NEEDS.join(", ")}.`,
            );
          } else if (seen.has(need)) {
            issues.add(["housing", i], "duplicate", "Each need is listed once.");
          } else {
            seen.add(need);
          }
        });
      }
    }
    checkChoice(d.processing, "processing", PROCESSING_STATUSES, issues);
    if (d.processing === "partly") {
      const p = d.processedPercent;
      if (p === undefined) {
        issues.add(
          ["processedPercent"],
          "required",
          "Estimate how much is processed, 1 to 99 percent.",
        );
      } else if (typeof p !== "number" || !Number.isInteger(p) || p < 1 || p > 99) {
        issues.add(
          ["processedPercent"],
          "out_of_range",
          "processedPercent is a whole number, 1 to 99.",
        );
      }
    } else if (d.processedPercent !== undefined) {
      issues.add(
        ["processedPercent"],
        "not_allowed",
        "Only a partly processed target has a percentage.",
      );
    }
    checkChoice(d.researchValue, "researchValue", RESEARCH_VALUES, issues);
    checkChoice(d.priority, "priority", PRIORITIES, issues);
    if (d.linearFeet !== undefined) {
      const f = d.linearFeet;
      if (typeof f !== "number" || !Number.isFinite(f) || f <= 0 || f > MAX_LINEAR_FEET) {
        issues.add(["linearFeet"], "out_of_range", "linearFeet is a positive number of feet.");
      } else if (Math.abs(Math.round(f * 100) - f * 100) > 1e-6) {
        issues.add(["linearFeet"], "too_precise", "linearFeet has at most two decimal places.");
      }
    }
    if (d.items !== undefined) {
      const n = d.items;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_ITEMS) {
        issues.add(["items"], "out_of_range", "items is a whole number of items, at least 1.");
      }
    }
    if (d.valuation !== undefined) {
      const v = d.valuation;
      if (typeof v !== "object" || v === null || Array.isArray(v)) {
        issues.add(["valuation"], "invalid_valuation", "valuation is { amount, currency, note }.");
      } else {
        const val = v as Record<string, JsonValue | undefined>;
        for (const key of Object.keys(val)) {
          if (!(VALUATION_KEYS as readonly string[]).includes(key)) {
            issues.add(
              ["valuation", key],
              "unknown_property",
              `${key} is not part of a valuation.`,
            );
          }
        }
        if (typeof val.amount !== "string" || !AMOUNT.test(val.amount)) {
          issues.add(
            ["valuation", "amount"],
            "invalid_amount",
            "The amount is written as digits, with at most two after a point: 1250 or 1250.50.",
          );
        }
        if (typeof val.currency !== "string" || !CURRENCY.test(val.currency)) {
          issues.add(
            ["valuation", "currency"],
            "invalid_currency",
            "The currency is a three-letter code, such as USD.",
          );
        }
        checkNote(val.note, ["valuation", "note"], "valuation note", issues);
      }
    }
    checkNote(d.note, ["note"], "note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Assessment };
  }, "The assessment could not be read as plain data.");
}

/** An assessment without its valuation, for people who may not see it (Q-16). */
export function withoutValuation(assessment: Assessment): Assessment {
  if (assessment.valuation === undefined) return assessment;
  const rest: Record<string, unknown> = { ...assessment };
  delete rest.valuation;
  return Object.freeze(rest) as unknown as Assessment;
}

/** The site report's filters (T-134). */
export interface AssessmentReportFilter {
  readonly condition?: Condition;
  readonly priority?: Priority;
  readonly processing?: ProcessingStatus;
}

/** One target's current assessment in the report. */
export interface AssessmentReportRow {
  readonly target: "record" | "container";
  readonly targetId: string;
  readonly title: string;
  readonly assessment: Assessment;
}

export interface AssessmentReportTotals {
  readonly assessed: number;
  readonly byCondition: Readonly<Record<string, number>>;
  readonly byPriority: Readonly<Record<string, number>>;
  readonly byProcessing: Readonly<Record<string, number>>;
  /** Sum of linear feet, to two decimal places. */
  readonly linearFeet: number;
  readonly items: number;
  /** Sum of valuations per currency (decimal text); only when valuations are shown. */
  readonly valuation?: Readonly<Record<string, string>>;
}

/** Whether a current assessment passes the report's filter. */
export function matchesAssessmentFilter(a: Assessment, f: AssessmentReportFilter): boolean {
  return (
    (f.condition === undefined || a.condition === f.condition) &&
    (f.priority === undefined || a.priority === f.priority) &&
    (f.processing === undefined || a.processing === f.processing)
  );
}

/** Adds decimal-text amounts exactly (in cents, as bigint). */
function addAmount(total: bigint, amount: string): bigint {
  const [whole = "0", frac = ""] = amount.split(".");
  return total + BigInt(whole) * 100n + BigInt((frac + "00").slice(0, 2));
}

function centsText(cents: bigint): string {
  const whole = cents / 100n;
  const frac = cents % 100n;
  return frac === 0n ? whole.toString() : `${whole.toString()}.${frac.toString().padStart(2, "0")}`;
}

/** Counts and totals of the rows (the rows already filtered); valuations only when `withValuation`. */
export function assessmentTotals(
  rows: readonly AssessmentReportRow[],
  withValuation: boolean,
): AssessmentReportTotals {
  const byCondition: Record<string, number> = {};
  const byPriority: Record<string, number> = {};
  const byProcessing: Record<string, number> = {};
  let hundredths = 0;
  let items = 0;
  const money = new Map<string, bigint>();
  const bump = (into: Record<string, number>, key: string | undefined) => {
    const k = key ?? "unknown";
    into[k] = (into[k] ?? 0) + 1;
  };
  for (const { assessment: a } of rows) {
    bump(byCondition, a.condition);
    bump(byPriority, a.priority);
    bump(byProcessing, a.processing);
    if (a.linearFeet !== undefined) hundredths += Math.round(a.linearFeet * 100);
    if (a.items !== undefined) items += a.items;
    if (withValuation && a.valuation !== undefined) {
      const c = a.valuation.currency;
      money.set(c, addAmount(money.get(c) ?? 0n, a.valuation.amount));
    }
  }
  return Object.freeze({
    assessed: rows.length,
    byCondition: Object.freeze(byCondition),
    byPriority: Object.freeze(byPriority),
    byProcessing: Object.freeze(byProcessing),
    linearFeet: hundredths / 100,
    items,
    ...(withValuation
      ? {
          valuation: Object.freeze(
            Object.fromEntries(
              [...money].sort(([a], [b]) => (a < b ? -1 : 1)).map(([c, v]) => [c, centsText(v)]),
            ),
          ),
        }
      : {}),
  });
}

/** The report's columns, in order; the valuation's two only when shown. */
export function assessmentReportColumns(withValuation: boolean): readonly string[] {
  return [
    "Target",
    "Title",
    "Assessed on",
    "Assessed by",
    "Condition",
    "Housing needs",
    "Processing",
    "Percent processed",
    "Research value",
    "Priority",
    "Linear feet",
    "Items",
    ...(withValuation ? ["Valuation", "Currency"] : []),
  ];
}

/** One report row as text cells, in `assessmentReportColumns`' order. */
export function assessmentReportCells(row: AssessmentReportRow, withValuation: boolean): string[] {
  const a = row.assessment;
  return [
    row.target,
    row.title,
    a.on,
    a.by,
    a.condition ?? "",
    (a.housing ?? []).join("; "),
    a.processing ?? "",
    a.processedPercent === undefined ? "" : String(a.processedPercent),
    a.researchValue ?? "",
    a.priority ?? "",
    a.linearFeet === undefined ? "" : String(a.linearFeet),
    a.items === undefined ? "" : String(a.items),
    ...(withValuation ? [a.valuation?.amount ?? "", a.valuation?.currency ?? ""] : []),
  ];
}
