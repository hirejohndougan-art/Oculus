/**
 * Deaccessioning (roadmap T-146a, decision D-339): taking records out of
 * the collection the way museum standards expect, documented step by step
 * and never by deleting anything.
 *
 * Designed from Spectrum 5.0's "Deaccessioning and disposal" procedure
 * (Collections Trust, 2017; 5.1 couldn't be read from the run): a disposal
 * reference, the objects, the reason and the case for it, an approval by
 * the governing body (its meeting date and minute) recorded before
 * anything changes, the disposal method and recipient, the proceeds, the
 * date, and the whole file kept as an audit trail; from CollectionSpace's
 * Object exit fields (cspace-ui.js 10.0.0: repeating approval groups with
 * group, person, status and date; deaccession and disposal dates kept
 * apart; disposal method, recipient and value); and from the American
 * Alliance of Museums' Code of Ethics and its "Direct care of collections"
 * paper (2016): proceeds go to acquisitions or the direct care of the
 * collection only, and the donor is told where that is expected. No text
 * of any of them is copied here (D-002).
 *
 * **The shape.** `validateDeaccession` checks one deaccession whole: `id`,
 * `organizationId`, `number` (unique per organization by
 * `deaccessionNumberKey`), `status`, `recordIds` (1 to
 * `MAX_DEACCESSION_RECORDS` records, each once), `reason` (from
 * `DEACCESSION_REASONS`) and `reasonNote` (the case for it), `proposedOn`,
 * `donorNotice` (`not_needed`, `to_notify`, `notified`, with `notifiedOn`),
 * `restrictionsReviewed` (the deed's restrictions were read, when a record
 * has any), `approval` (by a second person, or a board decision with its
 * date and minute), `rejectionNote`, `disposal` (method, recipient by name
 * or agent record, proceeds as a decimal amount and currency, `disposedOn`)
 * and `completedOn`, and `notes`.
 *
 * **The steps.** `proposed` → `approved` or `rejected` (or `cancelled`);
 * `approved` → `completed` (or `cancelled`). `deaccessionChange` checks a
 * save against the one it replaces: what was proposed is fixed once it is
 * approved, a rejected, cancelled or completed deaccession never changes,
 * and completion needs the disposal and a donor who has been told (or need
 * not be). Who may take each step is the service's; the database checks
 * the steps again (0365).
 *
 * STAFF ONLY: reasons, recipients, proceeds and notes are never public.
 */
import { randomUUID } from "node:crypto";
import { isUserId } from "./accounts.js";
import { type Issue, type Validated } from "./issues.js";
import { isOrganizationId, type OrganizationId } from "./organizations.js";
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

declare const deaccessionIdBrand: unique symbol;
export type DeaccessionId = string & { readonly [deaccessionIdBrand]: true };

export const DEACCESSION_STATUSES = [
  "proposed",
  "approved",
  "rejected",
  "cancelled",
  "completed",
] as const;
export type DeaccessionStatus = (typeof DEACCESSION_STATUSES)[number];

/** Why it leaves the collection. */
export const DEACCESSION_REASONS = [
  "outside_scope",
  "duplicate",
  "poor_condition",
  "hazardous",
  "lacks_provenance",
  "repatriation",
  "returned_to_owner",
  "lost_or_stolen",
  "better_cared_for_elsewhere",
  "legal_requirement",
  "other",
] as const;
export type DeaccessionReason = (typeof DEACCESSION_REASONS)[number];

/** How it leaves. */
export const DISPOSAL_METHODS = [
  "transfer",
  "return_to_donor",
  "return_to_owner",
  "repatriation",
  "exchange",
  "sale",
  "destruction",
  "recycling",
  "lost",
  "stolen",
] as const;
export type DisposalMethod = (typeof DISPOSAL_METHODS)[number];

/** Methods that hand it to someone: completion names the recipient. */
export const DISPOSAL_METHODS_WITH_RECIPIENT: readonly DisposalMethod[] = [
  "transfer",
  "return_to_donor",
  "return_to_owner",
  "repatriation",
  "exchange",
  "sale",
];

export const DONOR_NOTICES = ["not_needed", "to_notify", "notified"] as const;
export type DonorNotice = (typeof DONOR_NOTICES)[number];

export const MAX_DEACCESSION_RECORDS = 200;
export const MAX_DEACCESSION_LINE = 200;

/** An approval: a second person's, or a board decision recorded by staff. */
export type DeaccessionApproval =
  | {
      readonly kind: "person";
      /** The user who approved: never the one who proposed it (the service and 0365 check). */
      readonly by: string;
      readonly approvedOn: string;
      readonly note?: string;
    }
  | {
      readonly kind: "board";
      /** Who recorded the decision. */
      readonly by: string;
      /** The day the board (or governing body) decided. */
      readonly decidedOn: string;
      /** The minute or resolution reference ("Minutes 2026-11, item 4"). */
      readonly minute: string;
      readonly note?: string;
    };

export interface DeaccessionDisposal {
  readonly method: DisposalMethod;
  /** The recipient's name, when there is no agent record for them. */
  readonly recipient?: string;
  /** The recipient's agent record (the service checks it is an agent). */
  readonly recipientId?: RecordId;
  /** Proceeds of a sale or exchange: a decimal amount ("1250.00"). */
  readonly proceeds?: string;
  /** ISO 4217 code, with proceeds. */
  readonly currency?: string;
  /** Which fund the proceeds go to (they are restricted to acquisitions or collection care). */
  readonly proceedsFund?: string;
  readonly disposedOn?: string;
  readonly note?: string;
}

export interface Deaccession {
  readonly id: DeaccessionId;
  readonly organizationId: OrganizationId;
  readonly number: string;
  readonly status: DeaccessionStatus;
  readonly recordIds: readonly RecordId[];
  readonly reason: DeaccessionReason;
  readonly reasonNote?: string;
  /** The user who proposed it (set by the service). */
  readonly proposedBy: string;
  readonly proposedOn: string;
  readonly donorNotice: DonorNotice;
  readonly notifiedOn?: string;
  /** The deed's restrictions were read before approval (when a record's accession has any). */
  readonly restrictionsReviewed?: boolean;
  readonly approval?: DeaccessionApproval;
  readonly rejectionNote?: string;
  readonly disposal?: DeaccessionDisposal;
  readonly completedOn?: string;
  readonly notes?: string;
}

const KEYS = [
  "id",
  "organizationId",
  "number",
  "status",
  "recordIds",
  "reason",
  "reasonNote",
  "proposedBy",
  "proposedOn",
  "donorNotice",
  "notifiedOn",
  "restrictionsReviewed",
  "approval",
  "rejectionNote",
  "disposal",
  "completedOn",
  "notes",
] as const;
const APPROVAL_KEYS = ["kind", "by", "approvedOn", "decidedOn", "minute", "note"] as const;
const DISPOSAL_KEYS = [
  "method",
  "recipient",
  "recipientId",
  "proceeds",
  "currency",
  "proceedsFund",
  "disposedOn",
  "note",
] as const;

const LIMITS = {
  maxDepth: 3,
  maxValues: 60 + MAX_DEACCESSION_RECORDS,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 20_000 + 40 * MAX_DEACCESSION_RECORDS,
} as const;

const ONE_LINE_BREAKS = /[\t\n\r\u2028\u2029]/;
/** A non-negative decimal amount, at most 12 digits before the point and 4 after. */
const AMOUNT = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,4})?$/;
const CURRENCY = /^[A-Z]{3}$/;

export function newDeaccessionId(): DeaccessionId {
  return randomUUID() as DeaccessionId;
}

export function isDeaccessionId(value: unknown): value is DeaccessionId {
  return isRecordId(value);
}

/** The number as compared for uniqueness: folded as loan numbers are. */
export function deaccessionNumberKey(number: string): string {
  return fold(number);
}

function checkLine(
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
  if (value.length > MAX_DEACCESSION_LINE) {
    issues.add(
      path,
      "too_long",
      `The ${what} can be at most ${String(MAX_DEACCESSION_LINE)} characters.`,
    );
  }
  if (ONE_LINE_BREAKS.test(value)) issues.add(path, "line_break", `The ${what} is one line.`);
}

function checkNote(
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

function checkDay(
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

function checkApproval(value: JsonValue | undefined, issues: IssueList): void {
  const a = plainObject(value);
  if (a === undefined) {
    issues.add(["approval"], "not_an_object", "The approval is { kind, by, … }.");
    return;
  }
  for (const key of Object.keys(a)) {
    if (!(APPROVAL_KEYS as readonly string[]).includes(key)) {
      issues.add(["approval", key], "unknown_property", "Not a property of an approval.");
    }
  }
  if (!isUserId(a.by)) {
    issues.add(["approval", "by"], "invalid_user", "The approval names the user who recorded it.");
  }
  checkNote(a.note, ["approval", "note"], "The approval's note", issues);
  if (a.kind === "person") {
    checkDay(a.approvedOn, ["approval", "approvedOn"], true, "the day it was approved", issues);
    if (a.decidedOn !== undefined || a.minute !== undefined) {
      issues.add(
        ["approval"],
        "mixed_approval",
        "A second person's approval has no board decision day or minute.",
      );
    }
  } else if (a.kind === "board") {
    checkDay(a.decidedOn, ["approval", "decidedOn"], true, "the day the board decided", issues);
    checkLine(a.minute, ["approval", "minute"], "minute or resolution reference", true, issues);
    if (a.approvedOn !== undefined) {
      issues.add(
        ["approval", "approvedOn"],
        "mixed_approval",
        "A board decision is dated by decidedOn.",
      );
    }
  } else {
    issues.add(
      ["approval", "kind"],
      "invalid_kind",
      "An approval is a second person's (person) or a board decision (board).",
    );
  }
}

function checkDisposal(value: JsonValue | undefined, issues: IssueList): void {
  const d = plainObject(value);
  if (d === undefined) {
    issues.add(["disposal"], "not_an_object", "The disposal is { method, … }.");
    return;
  }
  for (const key of Object.keys(d)) {
    if (!(DISPOSAL_KEYS as readonly string[]).includes(key)) {
      issues.add(["disposal", key], "unknown_property", "Not a property of a disposal.");
    }
  }
  if (!(DISPOSAL_METHODS as readonly unknown[]).includes(d.method)) {
    issues.add(
      ["disposal", "method"],
      "invalid_method",
      `The method is one of: ${DISPOSAL_METHODS.join(", ")}.`,
    );
  }
  checkLine(d.recipient, ["disposal", "recipient"], "recipient", false, issues);
  if (d.recipientId !== undefined && !isRecordId(d.recipientId)) {
    issues.add(["disposal", "recipientId"], "invalid_id", "The recipient is an agent record ID.");
  }
  if (d.proceeds !== undefined) {
    if (typeof d.proceeds !== "string" || !AMOUNT.test(d.proceeds)) {
      issues.add(
        ["disposal", "proceeds"],
        "invalid_amount",
        "The proceeds are an amount like 1250.00, without a currency sign.",
      );
    }
    if (typeof d.currency !== "string" || !CURRENCY.test(d.currency)) {
      issues.add(
        ["disposal", "currency"],
        "invalid_currency",
        "Give the proceeds' currency as a three-letter code (USD).",
      );
    }
    if (d.method !== "sale" && d.method !== "exchange") {
      issues.add(
        ["disposal", "proceeds"],
        "no_proceeds",
        "Only a sale or an exchange has proceeds.",
      );
    }
  } else if (d.currency !== undefined) {
    issues.add(["disposal", "currency"], "no_proceeds", "A currency goes with proceeds only.");
  }
  checkLine(d.proceedsFund, ["disposal", "proceedsFund"], "fund", false, issues);
  if (d.proceedsFund !== undefined && d.proceeds === undefined) {
    issues.add(["disposal", "proceedsFund"], "no_proceeds", "A fund goes with proceeds only.");
  }
  checkDay(d.disposedOn, ["disposal", "disposedOn"], false, "the day", issues);
  checkNote(d.note, ["disposal", "note"], "The disposal's note", issues);
}

/** Checks one deaccession whole (D-339): its shape, and what its status needs. */
export function validateDeaccession(input: unknown): Validated<Deaccession> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A deaccession must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, KEYS, "a deaccession", issues);
    if (!isDeaccessionId(d.id)) {
      issues.add(["id"], "invalid_id", "The deaccession ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "Every deaccession belongs to one organization: organizationId must be an organization ID.",
      );
    }
    checkLine(d.number, ["number"], "deaccession number", true, issues);
    const status = d.status;
    if (!(DEACCESSION_STATUSES as readonly unknown[]).includes(status)) {
      issues.add(
        ["status"],
        "invalid_status",
        `status is one of: ${DEACCESSION_STATUSES.join(", ")}.`,
      );
    }
    const ids = d.recordIds;
    if (!Array.isArray(ids) || ids.length === 0) {
      issues.add(["recordIds"], "required", "Name the records that leave the collection.");
    } else {
      if (ids.length > MAX_DEACCESSION_RECORDS) {
        issues.add(
          ["recordIds"],
          "too_many",
          `At most ${String(MAX_DEACCESSION_RECORDS)} records are in one deaccession.`,
        );
      }
      const seen = new Set<string>();
      ids.forEach((id, i) => {
        if (!isRecordId(id)) {
          issues.add(["recordIds", i], "invalid_id", "Each record is a record ID.");
        } else if (seen.has(id)) {
          issues.add(["recordIds", i], "duplicate", "A record is listed once.");
        } else seen.add(id);
      });
    }
    if (!(DEACCESSION_REASONS as readonly unknown[]).includes(d.reason)) {
      issues.add(
        ["reason"],
        "invalid_reason",
        `The reason is one of: ${DEACCESSION_REASONS.join(", ")}.`,
      );
    }
    checkNote(d.reasonNote, ["reasonNote"], "The case for it", issues);
    if (d.reason === "other" && d.reasonNote === undefined) {
      issues.add(["reasonNote"], "required", "Say why, when the reason is other.");
    }
    if (!isUserId(d.proposedBy)) {
      issues.add(["proposedBy"], "invalid_user", "proposedBy is the user who proposed it.");
    }
    checkDay(d.proposedOn, ["proposedOn"], true, "the day it was proposed", issues);
    if (!(DONOR_NOTICES as readonly unknown[]).includes(d.donorNotice)) {
      issues.add(
        ["donorNotice"],
        "invalid_notice",
        `donorNotice is one of: ${DONOR_NOTICES.join(", ")}.`,
      );
    }
    checkDay(d.notifiedOn, ["notifiedOn"], d.donorNotice === "notified", "the day", issues);
    if (d.notifiedOn !== undefined && d.donorNotice !== "notified") {
      issues.add(["notifiedOn"], "not_notified", "A day goes with a donor who was told.");
    }
    if (d.restrictionsReviewed !== undefined && d.restrictionsReviewed !== true) {
      issues.add(
        ["restrictionsReviewed"],
        "invalid_flag",
        "restrictionsReviewed is true, or left out.",
      );
    } else if (
      d.restrictionsReviewed === true &&
      status !== "approved" &&
      status !== "completed" &&
      status !== "cancelled"
    ) {
      issues.add(
        ["restrictionsReviewed"],
        "not_approved",
        "The deed's restrictions are reviewed by the one who approves it.",
      );
    }
    const decided = status === "approved" || status === "completed";
    if (d.approval !== undefined) checkApproval(d.approval, issues);
    if (decided && d.approval === undefined) {
      issues.add(["approval"], "required", "An approved deaccession records its approval.");
    }
    if (!decided && status !== "cancelled" && d.approval !== undefined) {
      issues.add(["approval"], "not_approved", "Only an approved deaccession has an approval.");
    }
    checkNote(d.rejectionNote, ["rejectionNote"], "Why it was rejected", issues);
    if (d.rejectionNote !== undefined && status !== "rejected") {
      issues.add(["rejectionNote"], "not_rejected", "Only a rejected deaccession says why.");
    }
    if (d.disposal !== undefined) {
      checkDisposal(d.disposal, issues);
      if (status === "proposed" || status === "rejected") {
        issues.add(["disposal"], "not_approved", "The disposal is recorded once it is approved.");
      }
    }
    checkDay(d.completedOn, ["completedOn"], status === "completed", "the day", issues);
    if (d.completedOn !== undefined && status !== "completed") {
      issues.add(["completedOn"], "not_completed", "Only a completed deaccession has this day.");
    }
    if (status === "completed") {
      const disposal = plainObject(d.disposal);
      if (disposal === undefined) {
        issues.add(["disposal"], "required", "Record how it left before completing.");
      } else {
        if (disposal.disposedOn === undefined) {
          issues.add(["disposal", "disposedOn"], "required", "Give the day it left.");
        }
        if (
          (DISPOSAL_METHODS_WITH_RECIPIENT as readonly unknown[]).includes(disposal.method) &&
          disposal.recipient === undefined &&
          disposal.recipientId === undefined
        ) {
          issues.add(["disposal", "recipient"], "required", "Name who received it.");
        }
      }
      if (d.donorNotice === "to_notify") {
        issues.add(
          ["donorNotice"],
          "donor_not_told",
          "Tell the donor (and record the day) before completing.",
        );
      }
    }
    checkNote(d.notes, ["notes"], "The notes", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Deaccession };
  }, "The deaccession could not be read as plain data.");
}

/** The steps a deaccession may take from each status. */
const NEXT: Readonly<Record<DeaccessionStatus, readonly DeaccessionStatus[]>> = {
  proposed: ["proposed", "approved", "rejected", "cancelled"],
  approved: ["approved", "completed", "cancelled"],
  rejected: [],
  cancelled: [],
  completed: [],
};

/** Plain data as text with its keys in order, so a stored copy (jsonb reorders keys) compares equal. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function same(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

/**
 * Whether `after` may replace `before` (both valid): the status moves one
 * allowed step; who proposed it, and when, never change; once approved, the
 * records, reason and approval are fixed; a rejected, cancelled or completed
 * deaccession never changes. An empty list when it may.
 */
export function deaccessionChange(before: Deaccession, after: Deaccession): readonly Issue[] {
  const issues = new IssueList();
  if (before.id !== after.id || before.organizationId !== after.organizationId) {
    issues.add(["id"], "identity_changed", "A deaccession's identity never changes.");
  }
  if (!NEXT[before.status].includes(after.status)) {
    issues.add(
      ["status"],
      before.status === "proposed" || before.status === "approved" ? "wrong_step" : "final",
      before.status === "proposed" || before.status === "approved"
        ? `A ${before.status} deaccession can't become ${after.status}.`
        : `A ${before.status} deaccession doesn't change any more.`,
    );
  }
  if (before.proposedBy !== after.proposedBy || before.proposedOn !== after.proposedOn) {
    issues.add(["proposedBy"], "fixed", "Who proposed it, and when, never change.");
  }
  // What was proposed is what is decided: fixed from the first step on, so
  // the approving save can't swap the records (review of T-146a).
  if (before.status !== "proposed" || after.status !== "proposed") {
    if (!same(before.recordIds, after.recordIds)) {
      issues.add(["recordIds"], "fixed", "The records are fixed once it is decided.");
    }
    if (before.reason !== after.reason || before.reasonNote !== after.reasonNote) {
      issues.add(["reason"], "fixed", "The reason is fixed once it is decided.");
    }
  }
  if (before.status !== "proposed") {
    // Once approved, a donor who must be told stays so until told.
    if (
      before.donorNotice !== after.donorNotice &&
      !(before.donorNotice === "to_notify" && after.donorNotice === "notified")
    ) {
      issues.add(["donorNotice"], "fixed", "A donor to be told stays so until told.");
    }
    if (!same(before.approval, after.approval)) {
      issues.add(["approval"], "fixed", "The approval is fixed once given.");
    }
    if (before.restrictionsReviewed !== after.restrictionsReviewed) {
      issues.add(["restrictionsReviewed"], "fixed", "This is fixed once it is approved.");
    }
  }
  return issues.items;
}
