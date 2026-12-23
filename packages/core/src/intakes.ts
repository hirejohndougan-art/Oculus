/**
 * Intake, or object entry (roadmap T-168a, decision D-351): a record of
 * anything that arrives before it is accessioned, or that may never be: an
 * enquiry or an object left for identification, a possible gift awaiting a
 * decision, a deposit, a loan coming in, something found in the collection
 * with no paperwork.
 *
 * Designed from Spectrum 5.0's "Object entry" procedure (Collections Trust,
 * 2017; read from a museum's published copy, 5.1 couldn't be fetched: an
 * entry number and date, the reason, the owner and the depositor, the
 * objects with a brief description and their condition, the agreed return
 * date as the default when the object isn't kept, a receipt the owner
 * accepts, and notes on what the owner said about it), and from
 * CollectionSpace's Intake fields (cspace-ui.js 10.0.0: entry number, date,
 * reason, method, current owner, depositor, return date, entry note,
 * packing note). No text or file of either is copied (D-002).
 *
 * **The shape.** `validateIntake` checks one whole: `id`, `organizationId`,
 * `siteId` (the site that received it), `number` (unique per organization
 * by `intakeNumberKey`), `status`, `enteredOn`, `reason`, `method`, `owner`
 * and `depositor` (each an agent record or a name), `objects` (1 to
 * `MAX_INTAKE_OBJECTS`: a one-line description, a count, an optional
 * record once catalogued, and its condition), `returnBy`,
 * `receiptAcceptedOn` (the day the owner accepted the receipt),
 * `returnedOn` (when it went back), `notes`, `packingNote` and
 * `accessionId` (the accession it became, T-168d).
 *
 * **Statuses.** `open` while it is here; `returned` once it went back (the
 * day needed); `accessioned` when it became part of the collection
 * (T-168d makes the accession); `kept` when it stays without an accession
 * (a deposit kept for study, say); `closed` for anything else (with notes).
 *
 * STAFF ONLY: owners, depositors and notes are donor data (behind
 * `donors.view`), never public.
 */
import { randomUUID } from "node:crypto";
import { type Validated } from "./issues.js";
import { isOrganizationId, isSiteId, type OrganizationId, type SiteId } from "./organizations.js";
import { IssueList, type JsonValue } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import {
  MAX_STORAGE_NOTE_LENGTH,
  fold,
  guarded,
  isIsoDay,
  readTop,
  unknownKeys,
} from "./storage.js";

declare const intakeIdBrand: unique symbol;
export type IntakeId = string & { readonly [intakeIdBrand]: true };

export const INTAKE_STATUSES = ["open", "returned", "accessioned", "kept", "closed"] as const;
export type IntakeStatus = (typeof INTAKE_STATUSES)[number];

/** Why it came in. */
export const INTAKE_REASONS = [
  "enquiry",
  "identification",
  "offered_as_gift",
  "offered_for_sale",
  "deposit",
  "loan_in",
  "commission",
  "found_in_collection",
  "unsolicited",
  "other",
] as const;
export type IntakeReason = (typeof INTAKE_REASONS)[number];

/** How it arrived. */
export const INTAKE_METHODS = [
  "in_person",
  "post",
  "courier",
  "collected",
  "found",
  "other",
] as const;
export type IntakeMethod = (typeof INTAKE_METHODS)[number];

export const MAX_INTAKE_OBJECTS = 500;
export const MAX_INTAKE_LINE = 200;

/** A person or organization: an agent record, or a name until there is one. */
export interface IntakeParty {
  readonly recordId?: RecordId;
  readonly name?: string;
}

export interface IntakeObject {
  /** What it is, in a line ("A tin lantern, dented"). */
  readonly description: string;
  /** How many like it (1 when left out). */
  readonly count?: number;
  /** The record once it is catalogued. */
  readonly recordId?: RecordId;
  /** Its condition and completeness on arrival. */
  readonly condition?: string;
}

export interface Intake {
  readonly id: IntakeId;
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  readonly number: string;
  readonly status: IntakeStatus;
  readonly enteredOn: string;
  readonly reason: IntakeReason;
  readonly method?: IntakeMethod;
  readonly owner?: IntakeParty;
  readonly depositor?: IntakeParty;
  readonly objects: readonly IntakeObject[];
  readonly returnBy?: string;
  /** The day the owner (or depositor) accepted the receipt. */
  readonly receiptAcceptedOn?: string;
  readonly returnedOn?: string;
  readonly notes?: string;
  readonly packingNote?: string;
  /** The accession it became (T-168d): only on an `accessioned` intake. */
  readonly accessionId?: string;
  /** The loan in it arrived on (S-474): only on an intake whose reason is `loan_in`. */
  readonly loanId?: string;
}

const KEYS = [
  "id",
  "organizationId",
  "siteId",
  "number",
  "status",
  "enteredOn",
  "reason",
  "method",
  "owner",
  "depositor",
  "objects",
  "returnBy",
  "receiptAcceptedOn",
  "returnedOn",
  "notes",
  "packingNote",
  "accessionId",
  "loanId",
] as const;
const OBJECT_KEYS = ["description", "count", "recordId", "condition"] as const;
const PARTY_KEYS = ["recordId", "name"] as const;

const LIMITS = {
  maxDepth: 3,
  maxValues: 60 + 5 * MAX_INTAKE_OBJECTS,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars:
    20_000 + (2 * MAX_INTAKE_LINE + MAX_STORAGE_NOTE_LENGTH + 100) * MAX_INTAKE_OBJECTS,
} as const;

/** Shared with exits (T-168b1). */
export const ONE_LINE_BREAKS = /[\t\n\r\u2028\u2029]/;

export function newIntakeId(): IntakeId {
  return randomUUID() as IntakeId;
}

export function isIntakeId(value: unknown): value is IntakeId {
  return isRecordId(value);
}

/** The number as compared for uniqueness: folded as loan numbers are. */
export function intakeNumberKey(number: string): string {
  return fold(number);
}

/** Shared with exits (T-168b1). */
export function checkLine(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  what: string,
  required: boolean,
  issues: IssueList,
): void {
  if (value === undefined && !required) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(
      path,
      required ? "required" : "invalid_text",
      required ? `Give the ${what}.` : `The ${what} is text; leave it out when there is none.`,
    );
    return;
  }
  if (value !== value.trim())
    issues.add(path, "untrimmed", `The ${what} starts or ends with spaces.`);
  if (value.length > MAX_INTAKE_LINE) {
    issues.add(
      path,
      "too_long",
      `The ${what} can be at most ${String(MAX_INTAKE_LINE)} characters.`,
    );
  }
  if (ONE_LINE_BREAKS.test(value)) issues.add(path, "line_break", `The ${what} is one line.`);
}

/** Shared with exits (T-168b1). */
export function checkNote(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  what: string,
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(path, "invalid_text", `${what} is text; leave it out when there is nothing to say.`);
  } else if (value.length > MAX_STORAGE_NOTE_LENGTH) {
    issues.add(
      path,
      "too_long",
      `${what} can be at most ${String(MAX_STORAGE_NOTE_LENGTH)} characters.`,
    );
  }
}

/** Shared with exits (T-168b1). */
export function checkDay(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  required: boolean,
  what: string,
  issues: IssueList,
): void {
  if (value === undefined) {
    if (required) issues.add(path, "required", `Give ${what}.`);
    return;
  }
  if (!isIsoDay(value)) issues.add(path, "invalid_date", "A day is written YYYY-MM-DD.");
}

function plainObject(
  value: JsonValue | undefined,
): Readonly<Record<string, JsonValue>> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, JsonValue>>)
    : undefined;
}

/** Shared with exits (T-168b1). */
export function checkParty(value: JsonValue | undefined, path: string, issues: IssueList): void {
  if (value === undefined) return;
  const p = plainObject(value);
  if (p === undefined) {
    issues.add([path], "not_an_object", "A party is { recordId } or { name }.");
    return;
  }
  for (const key of Object.keys(p)) {
    if (!(PARTY_KEYS as readonly string[]).includes(key)) {
      issues.add([path, key], "unknown_property", "Not a property of a party.");
    }
  }
  if (p.recordId === undefined && p.name === undefined) {
    issues.add([path], "required", "Name the person or organization, or choose their record.");
  }
  if (p.recordId !== undefined && !isRecordId(p.recordId)) {
    issues.add([path, "recordId"], "invalid_id", "A party's record is an agent record ID.");
  }
  checkLine(p.name, [path, "name"], "name", false, issues);
}

/** Shared with exits (T-168b1). */
export function checkObject(o: JsonValue, i: number, seen: Set<string>, issues: IssueList): void {
  const at = ["objects", i];
  const entry = plainObject(o);
  if (entry === undefined) {
    issues.add(at, "not_an_object", "Each object is { description, … }.");
    return;
  }
  for (const key of Object.keys(entry)) {
    if (!(OBJECT_KEYS as readonly string[]).includes(key)) {
      issues.add([...at, key], "unknown_property", "Not a property of an object.");
    }
  }
  checkLine(entry.description, [...at, "description"], "description", true, issues);
  const count = entry.count;
  if (
    count !== undefined &&
    (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 100_000)
  ) {
    issues.add([...at, "count"], "invalid_count", "The count is a whole number from 1.");
  }
  if (entry.recordId !== undefined) {
    if (!isRecordId(entry.recordId)) {
      issues.add([...at, "recordId"], "invalid_id", "The record is a record ID.");
    } else if (seen.has(entry.recordId)) {
      issues.add([...at, "recordId"], "duplicate", "A record is listed once.");
    } else seen.add(entry.recordId);
  }
  checkNote(entry.condition, [...at, "condition"], "The condition", issues);
}

/** Checks one intake whole (D-351). */
export function validateIntake(input: unknown): Validated<Intake> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "An intake must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, KEYS, "an intake", issues);
    if (!isIntakeId(d.id)) {
      issues.add(["id"], "invalid_id", "The intake ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId must be an organization ID.",
      );
    }
    if (!isSiteId(d.siteId)) {
      issues.add(["siteId"], "invalid_site", "Choose the site that received it.");
    }
    checkLine(d.number, ["number"], "entry number", true, issues);
    if (!(INTAKE_STATUSES as readonly unknown[]).includes(d.status)) {
      issues.add(["status"], "invalid_status", `status is one of: ${INTAKE_STATUSES.join(", ")}.`);
    }
    checkDay(d.enteredOn, ["enteredOn"], true, "the day it arrived", issues);
    if (!(INTAKE_REASONS as readonly unknown[]).includes(d.reason)) {
      issues.add(
        ["reason"],
        "invalid_reason",
        `The reason is one of: ${INTAKE_REASONS.join(", ")}.`,
      );
    }
    if (d.method !== undefined && !(INTAKE_METHODS as readonly unknown[]).includes(d.method)) {
      issues.add(
        ["method"],
        "invalid_method",
        `The method is one of: ${INTAKE_METHODS.join(", ")}.`,
      );
    }
    checkParty(d.owner, "owner", issues);
    checkParty(d.depositor, "depositor", issues);
    const objects = d.objects;
    if (!Array.isArray(objects) || objects.length === 0) {
      issues.add(["objects"], "required", "Describe what came in.");
    } else {
      if (objects.length > MAX_INTAKE_OBJECTS) {
        issues.add(
          ["objects"],
          "too_many",
          `At most ${String(MAX_INTAKE_OBJECTS)} entries in one intake.`,
        );
      }
      const seen = new Set<string>();
      (objects as readonly JsonValue[]).forEach((o, i) => {
        checkObject(o, i, seen, issues);
      });
    }
    checkDay(d.returnBy, ["returnBy"], false, "the day", issues);
    checkDay(d.receiptAcceptedOn, ["receiptAcceptedOn"], false, "the day", issues);
    checkDay(d.returnedOn, ["returnedOn"], d.status === "returned", "the day it went back", issues);
    if (d.returnedOn !== undefined && d.status !== "returned") {
      issues.add(["returnedOn"], "not_returned", "Only a returned intake has this day.");
    }
    if (isIsoDay(d.enteredOn) && isIsoDay(d.returnedOn) && d.returnedOn < d.enteredOn) {
      issues.add(["returnedOn"], "before_entry", "It went back before it arrived.");
    }
    if (d.accessionId !== undefined) {
      if (typeof d.accessionId !== "string" || !isRecordId(d.accessionId)) {
        issues.add(["accessionId"], "invalid_id", "The accession is named by its ID.");
      } else if (d.status !== "accessioned") {
        issues.add(
          ["accessionId"],
          "not_accessioned",
          "Only an accessioned intake names its accession.",
        );
      }
    }
    if (d.loanId !== undefined) {
      if (typeof d.loanId !== "string" || !isRecordId(d.loanId)) {
        issues.add(["loanId"], "invalid_id", "The loan is named by its ID.");
      } else if (d.reason !== "loan_in") {
        issues.add(["loanId"], "not_a_loan_in", "Only something that came on loan names its loan.");
      }
    }
    if (d.status === "closed" && d.notes === undefined) {
      issues.add(["notes"], "required", "Say why it was closed.");
    }
    checkNote(d.notes, ["notes"], "The notes", issues);
    checkNote(d.packingNote, ["packingNote"], "The packing note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Intake };
  }, "The intake could not be read as plain data.");
}

/** The records an intake names: its parties' records and its catalogued objects. */
export function intakeRecords(intake: Intake): {
  readonly agents: readonly RecordId[];
  readonly objects: readonly RecordId[];
} {
  const agents = [intake.owner?.recordId, intake.depositor?.recordId].filter(
    (id): id is RecordId => id !== undefined,
  );
  const objects = intake.objects
    .map((o) => o.recordId)
    .filter((id): id is RecordId => id !== undefined);
  return { agents: [...new Set(agents)], objects };
}

/** Whether an open intake is past its return date on `today` (YYYY-MM-DD). */
export function intakeOverdue(intake: Intake, today: string): boolean {
  return intake.status === "open" && intake.returnBy !== undefined && intake.returnBy < today;
}
