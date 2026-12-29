/**
 * Conservation treatments (roadmap T-170a, decision D-466), and below them
 * object valuations (T-170b, D-467): what was done
 * to an object or archival unit to conserve it, as Spectrum 5.1's
 * "Conservation and collections care" procedure and CollectionSpace's
 * Conservation record keep it: the proposal (its condition and what is
 * proposed), the approval, who did it (the conservator), the days it began
 * and ended, the materials and methods used, before and after photographs
 * (digital asset records), its cost, and recommendations for the object's
 * care afterwards. Designed to those references; nothing is copied from
 * them (D-002).
 *
 * **Steps.** proposed → approved or cancelled; approved → completed or
 * cancelled. A completed or cancelled treatment never changes (`treatmentChange`;
 * the database again). What was proposed (the record, who proposed it and
 * the day) never changes, and an approval once given stays as given.
 *
 * `validateTreatment` checks one whole: `id`, `organizationId`, `recordId`
 * (the object or unit treated), `status`, `proposedOn` and `proposedBy` (a
 * user, set by the service), `proposal` (required), `approval` (`{ by, on,
 * note? }`, required once approved, by a user), `conservator` (one line),
 * `startedOn`, `completedOn` (required when completed; not before it
 * started), `materials`, `methods`, `beforePhotos` and `afterPhotos` (up
 * to `MAX_TREATMENT_PHOTOS` digital asset record IDs each, each once),
 * `cost` (`{ amount, currency }`, decimal text, never a float),
 * `recommendations`, `recallOn` (S-634: the day to look at it again),
 * `careTaskId` (the care task that wrote it, set only by the service) and
 * `note`. No day but `recallOn` may be after `today`.
 *
 * STAFF ONLY: a treatment says what is damaged and what was spent on it.
 * Nothing here reaches public output; the cost is shown only with
 * `finances.view` and changed only with `finances.edit` (T-142, D-338; the
 * service decides). Loaded only with the treatment routes
 * (`@oculus/core/treatments`), never at one-request start-up (D-273).
 */
import { randomUUID } from "node:crypto";
import { isUserId } from "./accounts.js";
import { type Issue, type Validated } from "./issues.js";
import { isOrganizationId, type OrganizationId } from "./organizations.js";
import { IssueList, type JsonValue } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import { MAX_STORAGE_NOTE_LENGTH, guarded, isIsoDay, readTop, unknownKeys } from "./storage.js";

declare const treatmentIdBrand: unique symbol;
export type TreatmentId = string & { readonly [treatmentIdBrand]: true };

export const TREATMENT_STATUSES = ["proposed", "approved", "completed", "cancelled"] as const;
export type TreatmentStatus = (typeof TREATMENT_STATUSES)[number];

/** The most photographs on each side (before, after). */
export const MAX_TREATMENT_PHOTOS = 50;
export const MAX_TREATMENT_LINE = 200;
/** An amount: up to 13 digits, an optional fraction of one or two digits. */
const AMOUNT = /^(0|[1-9][0-9]{0,12})(\.[0-9]{1,2})?$/;
const CURRENCY = /^[A-Z]{3}$/;
const ONE_LINE_BREAKS = /[\t\n\r\u2028\u2029]/;

export interface TreatmentApproval {
  /** The user who recorded the approval: the person saving it (the service checks). */
  readonly by: string;
  /** The day it was approved, `YYYY-MM-DD`. */
  readonly on: string;
  readonly note?: string;
}

export interface TreatmentCost {
  /** Decimal text, `"450"` or `"450.75"`. */
  readonly amount: string;
  /** ISO 4217, `"USD"`. */
  readonly currency: string;
}

export interface Treatment {
  readonly id: TreatmentId;
  readonly organizationId: OrganizationId;
  /** The object or archival unit treated. */
  readonly recordId: RecordId;
  readonly status: TreatmentStatus;
  readonly proposedOn: string;
  /** The user who proposed it. */
  readonly proposedBy: string;
  /** Its condition and the treatment proposed. */
  readonly proposal: string;
  readonly approval?: TreatmentApproval;
  /** Who did (or will do) it: a conservator's name, one line. */
  readonly conservator?: string;
  readonly startedOn?: string;
  readonly completedOn?: string;
  readonly materials?: string;
  readonly methods?: string;
  /** Digital asset records: photographs before treatment. */
  readonly beforePhotos?: readonly RecordId[];
  /** Digital asset records: photographs after treatment. */
  readonly afterPhotos?: readonly RecordId[];
  /** What it cost. Behind `finances.view` (D-338). */
  readonly cost?: TreatmentCost;
  /** How to care for the object afterwards. */
  readonly recommendations?: string;
  /**
   * The day to look at it again (S-634, Spectrum's recall for further
   * treatment), `YYYY-MM-DD`: a day still to come is the usual one. A newer
   * treatment of the record answers it.
   */
  readonly recallOn?: string;
  /**
   * The care task whose finished work this records (S-555), set only by the
   * service. One person who may publish signs such a treatment off alone
   * (S-634, D-694); every other treatment is approved by someone other
   * than its proposer.
   */
  readonly careTaskId?: string;
  readonly note?: string;
}

const KEYS = [
  "id",
  "organizationId",
  "recordId",
  "status",
  "proposedOn",
  "proposedBy",
  "proposal",
  "approval",
  "conservator",
  "startedOn",
  "completedOn",
  "materials",
  "methods",
  "beforePhotos",
  "afterPhotos",
  "cost",
  "recommendations",
  "recallOn",
  "careTaskId",
  "note",
] as const;

const LIMITS = {
  maxDepth: 3,
  maxValues: 2 * MAX_TREATMENT_PHOTOS + 60,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 8 * MAX_STORAGE_NOTE_LENGTH + 2 * MAX_TREATMENT_PHOTOS * 40 + 2_000,
} as const;

export function newTreatmentId(): TreatmentId {
  return randomUUID() as TreatmentId;
}

export function isTreatmentId(value: unknown): value is TreatmentId {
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
  if (value !== value.trim()) {
    issues.add(path, "untrimmed", `The ${what} starts or ends with spaces.`);
  }
  if (value.length > MAX_TREATMENT_LINE) {
    issues.add(
      path,
      "too_long",
      `The ${what} can be at most ${String(MAX_TREATMENT_LINE)} characters.`,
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

function checkDay(
  value: JsonValue | undefined,
  path: (string | number)[],
  what: string,
  today: string,
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (!isIsoDay(value)) {
    issues.add(path, "invalid_date", `The ${what} is written YYYY-MM-DD.`);
  } else if (isIsoDay(today) && value > today) {
    issues.add(path, "future_date", `The ${what} can't be after today.`);
  }
}

/** A day that may be still to come, on or after `from` (S-634). */
function checkLaterDay(
  value: JsonValue | undefined,
  path: (string | number)[],
  what: string,
  from: JsonValue | undefined,
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (!isIsoDay(value)) {
    issues.add(path, "invalid_date", `The ${what} is written YYYY-MM-DD.`);
  } else if (isIsoDay(from) && value < from) {
    issues.add(path, "before_start", `The ${what} is on or after ${from}.`);
  }
}

function checkPhotos(value: JsonValue | undefined, key: string, issues: IssueList): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_TREATMENT_PHOTOS) {
    issues.add(
      [key],
      "invalid_photos",
      `${key} lists 1 to ${String(MAX_TREATMENT_PHOTOS)} digital asset records; leave it out for none.`,
    );
    return;
  }
  const seen = new Set<string>();
  value.forEach((id, i) => {
    if (!isRecordId(id)) {
      issues.add([key, i], "invalid_id", "Each photograph is a digital asset record's ID.");
    } else if (seen.has(id)) {
      issues.add([key, i], "duplicate", "Each photograph is listed once.");
    } else {
      seen.add(id);
    }
  });
}

/**
 * Checks one treatment whole (D-466). `today` is the organization's day,
 * `YYYY-MM-DD`; a stored treatment is read back with a far-future day.
 */
export function validateTreatment(input: unknown, today: string): Validated<Treatment> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A treatment must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, KEYS, "a treatment", issues);
    if (!isTreatmentId(d.id)) {
      issues.add(["id"], "invalid_id", "The treatment ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId is an organization ID.",
      );
    }
    if (!isRecordId(d.recordId)) {
      issues.add(["recordId"], "invalid_id", "recordId is the object or unit treated.");
    }
    const status = d.status;
    if (!(TREATMENT_STATUSES as readonly unknown[]).includes(status)) {
      issues.add(
        ["status"],
        "invalid_status",
        `status is one of: ${TREATMENT_STATUSES.join(", ")}.`,
      );
    }
    if (d.proposedOn === undefined) {
      issues.add(["proposedOn"], "required", "Give the day it was proposed.");
    }
    checkDay(d.proposedOn, ["proposedOn"], "day it was proposed", today, issues);
    if (!isUserId(d.proposedBy)) {
      issues.add(["proposedBy"], "invalid_user", "proposedBy is the user who proposed it.");
    }
    if (d.careTaskId !== undefined && !isRecordId(d.careTaskId)) {
      issues.add(["careTaskId"], "invalid_id", "careTaskId is the care task that wrote it.");
    }
    if (d.proposal === undefined) {
      issues.add(["proposal"], "required", "Say what its condition is and what is proposed.");
    }
    checkNote(d.proposal, ["proposal"], "proposal", issues);
    const decided = status === "approved" || status === "completed";
    if (d.approval === undefined) {
      if (decided) {
        issues.add(
          ["approval"],
          "required",
          "An approved or completed treatment has its approval.",
        );
      }
    } else if (status === "proposed") {
      issues.add(["approval"], "not_allowed", "A treatment still proposed has no approval.");
    } else {
      const a = d.approval;
      if (typeof a !== "object" || a === null || Array.isArray(a)) {
        issues.add(["approval"], "not_an_object", "The approval is { by, on, note }.");
      } else {
        const approval = a as Readonly<Record<string, JsonValue | undefined>>;
        for (const key of Object.keys(approval)) {
          if (!["by", "on", "note"].includes(key)) {
            issues.add(["approval", key], "unknown_property", "Not a property of an approval.");
          }
        }
        if (!isUserId(approval.by)) {
          issues.add(["approval", "by"], "invalid_user", "The approval names who recorded it.");
        }
        if (approval.on === undefined) {
          issues.add(["approval", "on"], "required", "Give the day it was approved.");
        }
        checkDay(approval.on, ["approval", "on"], "day it was approved", today, issues);
        checkNote(approval.note, ["approval", "note"], "approval's note", issues);
        if (isIsoDay(approval.on) && isIsoDay(d.proposedOn) && approval.on < d.proposedOn) {
          issues.add(
            ["approval", "on"],
            "before_proposed",
            "It was approved after it was proposed.",
          );
        }
      }
    }
    checkLine(d.conservator, ["conservator"], "conservator's name", issues);
    checkDay(d.startedOn, ["startedOn"], "day it began", today, issues);
    checkDay(d.completedOn, ["completedOn"], "day it was completed", today, issues);
    if (status === "completed" && d.completedOn === undefined) {
      issues.add(["completedOn"], "required", "Give the day it was completed.");
    }
    if (status !== "completed" && d.completedOn !== undefined) {
      issues.add(["completedOn"], "not_allowed", "Only a completed treatment has that day.");
    }
    if (isIsoDay(d.startedOn) && isIsoDay(d.completedOn) && d.completedOn < d.startedOn) {
      issues.add(["completedOn"], "before_start", "It was completed after it began.");
    }
    checkNote(d.materials, ["materials"], "materials", issues);
    checkNote(d.methods, ["methods"], "methods", issues);
    checkPhotos(d.beforePhotos, "beforePhotos", issues);
    checkPhotos(d.afterPhotos, "afterPhotos", issues);
    if (d.cost !== undefined) {
      const c = d.cost;
      if (typeof c !== "object" || c === null || Array.isArray(c)) {
        issues.add(["cost"], "invalid_cost", "The cost is { amount, currency }.");
      } else {
        const cost = c as Readonly<Record<string, JsonValue | undefined>>;
        for (const key of Object.keys(cost)) {
          if (key !== "amount" && key !== "currency") {
            issues.add(["cost", key], "unknown_property", `${key} is not part of a cost.`);
          }
        }
        if (typeof cost.amount !== "string" || !AMOUNT.test(cost.amount)) {
          issues.add(
            ["cost", "amount"],
            "invalid_amount",
            "The amount is written as digits, with at most two after a point: 450 or 450.75.",
          );
        }
        if (typeof cost.currency !== "string" || !CURRENCY.test(cost.currency)) {
          issues.add(
            ["cost", "currency"],
            "invalid_currency",
            "The currency is a three-letter code, such as USD.",
          );
        }
      }
    }
    checkNote(d.recommendations, ["recommendations"], "care recommendations", issues);
    checkLaterDay(d.recallOn, ["recallOn"], "day to look at it again", d.proposedOn, issues);
    checkNote(d.note, ["note"], "note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Treatment };
  }, "The treatment could not be read as plain data.");
}

/** Whether a treatment may go from `before`'s status to `after`'s. */
export function treatmentStepAllowed(before: TreatmentStatus, after: TreatmentStatus): boolean {
  switch (before) {
    case "proposed":
      return after === "proposed" || after === "approved" || after === "cancelled";
    case "approved":
      return after === "approved" || after === "completed" || after === "cancelled";
    case "completed":
    case "cancelled":
      return false;
  }
}

/**
 * What a change from `before` to `after` (both checked) breaks, if
 * anything: the step, a fixed part (record, who proposed it and when), an
 * approval changed once given.
 */
export function treatmentChange(before: Treatment, after: Treatment): Issue[] {
  const issues = new IssueList();
  if (!treatmentStepAllowed(before.status, after.status)) {
    issues.add(
      ["status"],
      before.status === "completed" || before.status === "cancelled" ? "finished" : "invalid_step",
      before.status === "completed" || before.status === "cancelled"
        ? `A ${before.status} treatment doesn't change.`
        : `A ${before.status} treatment can't become ${after.status}.`,
    );
  }
  if (
    after.id !== before.id ||
    after.organizationId !== before.organizationId ||
    after.recordId !== before.recordId ||
    after.proposedBy !== before.proposedBy ||
    after.proposedOn !== before.proposedOn ||
    after.careTaskId !== before.careTaskId
  ) {
    issues.add(["recordId"], "fixed", "What was treated, who proposed it and when don't change.");
  }
  // Each part by itself: the order they are written in says nothing (S-1973).
  if (
    before.approval !== undefined &&
    (["by", "on", "note"] as const).some((k) => before.approval?.[k] !== after.approval?.[k])
  ) {
    issues.add(["approval"], "fixed", "An approval, once given, stays as given.");
  }
  return issues.items;
}

/** Whether two costs, either left out, are the same (S-1973). */
export function sameCost(a: unknown, b: TreatmentCost | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (typeof a !== "object" || a === null) return false;
  const cost = a as Readonly<Record<string, unknown>>;
  return Object.keys(cost).length === 2 && cost.amount === b.amount && cost.currency === b.currency;
}

/** A treatment without its cost, for people who may not see amounts of money (D-338). */
export function withoutCost(treatment: Treatment): Treatment {
  if (treatment.cost === undefined) return treatment;
  const rest: Record<string, unknown> = { ...treatment };
  delete rest.cost;
  return Object.freeze(rest) as unknown as Treatment;
}

/** Why an object was valued (T-170b, D-467). */
export const VALUATION_PURPOSES = [
  "insurance",
  "loan",
  "acquisition",
  "donation",
  "sale",
  "deaccession",
  "other",
] as const;
export type ValuationPurpose = (typeof VALUATION_PURPOSES)[number];

/**
 * One valuation of an object or unit (T-170b, D-467): the day, who valued
 * it, the amount and currency, and why. Never changed or deleted: a newer
 * one (by its day) is the object's current valuation, and the older ones
 * its history. Behind `finances.view` and `finances.edit` (D-338, Q-16).
 */
export interface ObjectValuation {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly recordId: RecordId;
  /** The day it was valued, `YYYY-MM-DD`. */
  readonly valuedOn: string;
  /** Who valued it: an appraiser's name, one line. */
  readonly valuer: string;
  /** Decimal text, `"1250"` or `"1250.50"`. */
  readonly amount: string;
  /** ISO 4217, `"USD"`. */
  readonly currency: string;
  readonly purpose: ValuationPurpose;
  /** The day it should be valued again (S-634), `YYYY-MM-DD`, often still to come. */
  readonly revalueOn?: string;
  readonly note?: string;
}

const VALUATION_KEYS = [
  "id",
  "organizationId",
  "recordId",
  "valuedOn",
  "valuer",
  "amount",
  "currency",
  "purpose",
  "revalueOn",
  "note",
] as const;

const VALUATION_LIMITS = {
  maxDepth: 1,
  maxValues: 20,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: MAX_STORAGE_NOTE_LENGTH + 1_000,
} as const;

export function newValuationId(): string {
  return randomUUID();
}

/** Checks one valuation whole (D-467). `today` is the organization's day, `YYYY-MM-DD`. */
export function validateObjectValuation(input: unknown, today: string): Validated<ObjectValuation> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A valuation must be a plain object.", VALUATION_LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, VALUATION_KEYS, "a valuation", issues);
    if (!isRecordId(d.id)) {
      issues.add(["id"], "invalid_id", "The valuation ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId is an organization ID.",
      );
    }
    if (!isRecordId(d.recordId)) {
      issues.add(["recordId"], "invalid_id", "recordId is the object or unit valued.");
    }
    if (d.valuedOn === undefined)
      issues.add(["valuedOn"], "required", "Give the day it was valued.");
    checkDay(d.valuedOn, ["valuedOn"], "day it was valued", today, issues);
    if (d.valuer === undefined) issues.add(["valuer"], "required", "Say who valued it.");
    checkLine(d.valuer, ["valuer"], "valuer's name", issues);
    if (typeof d.amount !== "string" || !AMOUNT.test(d.amount)) {
      issues.add(
        ["amount"],
        "invalid_amount",
        "The amount is written as digits, with at most two after a point: 1250 or 1250.50.",
      );
    }
    if (typeof d.currency !== "string" || !CURRENCY.test(d.currency)) {
      issues.add(
        ["currency"],
        "invalid_currency",
        "The currency is a three-letter code, such as USD.",
      );
    }
    if (!(VALUATION_PURPOSES as readonly unknown[]).includes(d.purpose)) {
      issues.add(
        ["purpose"],
        "invalid_choice",
        `purpose is one of: ${VALUATION_PURPOSES.join(", ")}.`,
      );
    }
    checkLaterDay(d.revalueOn, ["revalueOn"], "day to value it again", d.valuedOn, issues);
    checkNote(d.note, ["note"], "note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as ObjectValuation };
  }, "The valuation could not be read as plain data.");
}

/** The most objects and units one insurance policy names (T-170c1). */
export const MAX_POLICY_RECORDS = 500;
/** The most loans one insurance policy names (T-170c2a). */
export const MAX_POLICY_LOANS = 200;

export const POLICY_KINDS = ["insurance", "indemnity"] as const;
export type PolicyKind = (typeof POLICY_KINDS)[number];

/**
 * An insurance policy or a government indemnity (T-170c1, D-468): who
 * insures, its number, the days it runs, what it covers in all, and the
 * objects and units it names. Changed by saving a new version; never
 * deleted. Behind `finances.view` and `finances.edit` (D-338).
 */
export interface InsurancePolicy {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly kind: PolicyKind;
  /** The insurer, or the body giving the indemnity: one line. */
  readonly insurer: string;
  /** The policy or agreement number: one line. */
  readonly policyNumber: string;
  readonly beginsOn: string;
  readonly endsOn: string;
  /** The most it pays out in all. */
  readonly cover?: TreatmentCost;
  /**
   * The objects and units it names: up to `MAX_POLICY_RECORDS`, each once.
   * A policy names at least one record or one loan.
   */
  readonly recordIds: readonly RecordId[];
  /**
   * The loans in or out it covers (T-170c2a, D-469): up to
   * `MAX_POLICY_LOANS`, each once; every record a loan names counts as
   * named for who may read and save the policy.
   */
  readonly loanIds?: readonly string[];
  readonly note?: string;
}

const POLICY_KEYS = [
  "id",
  "organizationId",
  "kind",
  "insurer",
  "policyNumber",
  "beginsOn",
  "endsOn",
  "cover",
  "recordIds",
  "loanIds",
  "note",
] as const;

const POLICY_LIMITS = {
  maxDepth: 2,
  maxValues: MAX_POLICY_RECORDS + MAX_POLICY_LOANS + 30,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: MAX_STORAGE_NOTE_LENGTH + (MAX_POLICY_RECORDS + MAX_POLICY_LOANS) * 40 + 2_000,
} as const;

export function newPolicyId(): string {
  return randomUUID();
}

/** Checks one policy whole (D-468): its days in order (a policy may run into the future). */
export function validateInsurancePolicy(input: unknown): Validated<InsurancePolicy> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A policy must be a plain object.", POLICY_LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, POLICY_KEYS, "a policy", issues);
    if (!isRecordId(d.id)) {
      issues.add(["id"], "invalid_id", "The policy ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId is an organization ID.",
      );
    }
    if (!(POLICY_KINDS as readonly unknown[]).includes(d.kind)) {
      issues.add(["kind"], "invalid_choice", `kind is one of: ${POLICY_KINDS.join(", ")}.`);
    }
    if (d.insurer === undefined) issues.add(["insurer"], "required", "Say who insures it.");
    checkLine(d.insurer, ["insurer"], "insurer", issues);
    if (d.policyNumber === undefined) {
      issues.add(["policyNumber"], "required", "Give the policy's number.");
    }
    checkLine(d.policyNumber, ["policyNumber"], "policy number", issues);
    for (const key of ["beginsOn", "endsOn"] as const) {
      if (!isIsoDay(d[key])) issues.add([key], "invalid_date", `${key} is written YYYY-MM-DD.`);
    }
    if (isIsoDay(d.beginsOn) && isIsoDay(d.endsOn) && d.endsOn < d.beginsOn) {
      issues.add(["endsOn"], "before_start", "A policy ends after it begins.");
    }
    if (d.cover !== undefined) {
      const c = d.cover;
      if (typeof c !== "object" || c === null || Array.isArray(c)) {
        issues.add(["cover"], "invalid_cost", "The cover is { amount, currency }.");
      } else {
        const cover = c as Readonly<Record<string, JsonValue | undefined>>;
        for (const key of Object.keys(cover)) {
          if (key !== "amount" && key !== "currency") {
            issues.add(["cover", key], "unknown_property", `${key} is not part of the cover.`);
          }
        }
        if (typeof cover.amount !== "string" || !AMOUNT.test(cover.amount)) {
          issues.add(
            ["cover", "amount"],
            "invalid_amount",
            "The amount is written as digits, with at most two after a point.",
          );
        }
        if (typeof cover.currency !== "string" || !CURRENCY.test(cover.currency)) {
          issues.add(
            ["cover", "currency"],
            "invalid_currency",
            "The currency is a three-letter code.",
          );
        }
      }
    }
    const ids = d.recordIds;
    const loans = d.loanIds;
    if (!Array.isArray(ids) || ids.length > MAX_POLICY_RECORDS) {
      issues.add(
        ["recordIds"],
        "invalid_records",
        `A policy names up to ${String(MAX_POLICY_RECORDS)} objects or units.`,
      );
    } else {
      const seen = new Set<string>();
      ids.forEach((id, i) => {
        if (!isRecordId(id)) issues.add(["recordIds", i], "invalid_id", "Each is a record's ID.");
        else if (seen.has(id)) issues.add(["recordIds", i], "duplicate", "Each is named once.");
        else seen.add(id);
      });
    }
    if (loans !== undefined) {
      if (!Array.isArray(loans) || loans.length > MAX_POLICY_LOANS) {
        issues.add(
          ["loanIds"],
          "invalid_loans",
          `A policy names up to ${String(MAX_POLICY_LOANS)} loans.`,
        );
      } else {
        const seen = new Set<string>();
        loans.forEach((id, i) => {
          if (!isRecordId(id)) issues.add(["loanIds", i], "invalid_id", "Each is a loan's ID.");
          else if (seen.has(id)) issues.add(["loanIds", i], "duplicate", "Each is named once.");
          else seen.add(id);
        });
      }
    }
    if (Array.isArray(ids) && ids.length === 0 && (!Array.isArray(loans) || loans.length === 0)) {
      issues.add(
        ["recordIds"],
        "invalid_records",
        "A policy names at least one object, unit or loan.",
      );
    }
    checkNote(d.note, ["note"], "note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as InsurancePolicy };
  }, "The policy could not be read as plain data.");
}

/**
 * Sums decimal-text amounts exactly, per currency (T-170c2a): each amount as
 * `validateObjectValuation` keeps it (digits, at most two after a point),
 * added in cents as bigint, never as floats. Amounts that aren't such text
 * are left out and counted in `skipped`.
 */
export function sumAmounts(
  amounts: readonly { readonly amount: unknown; readonly currency: unknown }[],
): { readonly totals: Readonly<Record<string, string>>; readonly skipped: number } {
  const cents = new Map<string, bigint>();
  let skipped = 0;
  for (const { amount, currency } of amounts) {
    if (
      typeof amount !== "string" ||
      !AMOUNT.test(amount) ||
      typeof currency !== "string" ||
      !CURRENCY.test(currency)
    ) {
      skipped += 1;
      continue;
    }
    const [whole = "0", frac = ""] = amount.split(".");
    const value = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
    cents.set(currency, (cents.get(currency) ?? 0n) + value);
  }
  const totals: Record<string, string> = {};
  for (const currency of [...cents.keys()].sort()) {
    const c = cents.get(currency) ?? 0n;
    const fraction = String(c % 100n).padStart(2, "0");
    totals[currency] = `${String(c / 100n)}.${fraction}`;
  }
  return Object.freeze({ totals: Object.freeze(totals), skipped });
}
