/**
 * Sharing a condition, treatment or assessment report outside Oculus
 * (roadmap T-176, decision D-466 as added to by T-176a): what a person
 * without an account (a conservator, a lender, an insurer) is shown of one
 * report, and the shape of the request that makes a link to it.
 *
 * **What is shown.** `sharedConditionCheckReport`, `sharedTreatmentReport`
 * and `sharedAssessmentReport` turn one stored report into a
 * `SharedReport`: the organization's name, the title of the object, unit
 * or container, and the report's own facts, each a `{ key, value }` in a
 * fixed order. Only what the reader needs to judge the object's condition
 * and care goes out:
 *
 * - a condition check: the day, who checked it, the condition, why it was
 *   checked, whether it may be moved, and what was found (its note);
 * - a treatment: its status, the day proposed, the proposal, the day
 *   approved, the conservator, the days begun and completed, materials,
 *   methods and recommendations, and the before and after photographs the
 *   caller names as shown (`photoTitles`: the ones the person sharing may
 *   see; any other is left out);
 * - an assessment: the day, who assessed it, the condition and its note,
 *   housing needs, processing (with the percentage when partly processed),
 *   linear feet and items.
 *
 * **Never shown:** money (a treatment's cost, an assessment's valuation,
 * D-338, Q-16), staff notes (`note` on a treatment or assessment, an
 * approval's note), research value and priority, the loan a check was made
 * for, the people's user IDs (who proposed or approved), and every ID.
 * The lists of what goes out are written out here, so a field added to a
 * report later stays in until someone adds it on purpose.
 *
 * **The request** (`validateReportShareRequest`): `kind`
 * (`REPORT_SHARE_KINDS`), `reportId` (the check's, treatment's or
 * assessment's ID), `lifetimeDays` (1 to 30, 14 when left out, as D-160's
 * deed form links) and an optional one-line `note` for staff (whom it is
 * for). The link's secret is 32 random bytes in base64url
 * (`newReportShareToken`); only its SHA-256 is ever kept
 * (`reportShareTokenHash`).
 *
 * **The reply** (T-176c, D-682): a link made to take one (`allowReply`) lets
 * its reader send their name and recommendations (`validateReportReply`),
 * with photographs, back to wait for staff.
 *
 * **The words** (T-176b1): each report's name, each fact's label and the
 * words for the codes a value may be (`SHARED_REPORT_KIND_WORDS`,
 * `SHARED_REPORT_FACT_WORDS`, `SHARED_REPORT_CODE_WORDS`, `sharedFactWords`),
 * the same on the link's page and in its PDF.
 *
 * Loaded only by what shares reports (`@oculus/core/report-shares`), never
 * at one-request start-up (D-273).
 */
import { createHash, randomBytes } from "node:crypto";
import { textProblem, type Validated } from "./issues.js";
import { IssueList } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import type { Treatment } from "./treatments.js";

/*
 * Condition checks and assessments are imported by nothing but their own
 * entries (loans.attacks.test.ts), so the parts read here are written out:
 * a stored `ConditionCheck` or `Assessment` is one of these.
 */

/** What is read of a condition check (`ConditionCheck`, condition-checks.ts). */
export interface SharedConditionCheckSource {
  readonly checkedOn: string;
  readonly checkedBy: string;
  readonly condition: string;
  readonly reason: string;
  readonly fitToMove?: boolean;
  readonly note?: string;
}

/** What is read of an assessment (`Assessment`, assessments.ts). */
export interface SharedAssessmentSource {
  readonly on: string;
  readonly by: string;
  readonly condition?: string;
  readonly conditionNote?: string;
  readonly housing?: readonly string[];
  readonly processing?: string;
  readonly processedPercent?: number;
  readonly linearFeet?: number;
  readonly items?: number;
}

/** The reports that may be shared. */
export const REPORT_SHARE_KINDS = ["condition_check", "treatment", "assessment"] as const;
export type ReportShareKind = (typeof REPORT_SHARE_KINDS)[number];

/** How long a link stays open by default, and at most (as D-160's deed form links). */
export const REPORT_SHARE_DAYS = Object.freeze({ default: 14, max: 30 });

/** The longest staff note on a link (whom it is for). */
export const MAX_REPORT_SHARE_NOTE = 200;

/** The longest title or name a shared report carries (longer ones end with "…"). */
export const MAX_SHARED_TITLE = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** Whether `text` holds a control character or a line or paragraph separator. */
function hasControl(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) {
      return true;
    }
  }
  return false;
}

/** A request for a link to one report. */
export interface ReportShareRequest {
  readonly kind: ReportShareKind;
  readonly reportId: string;
  readonly lifetimeDays: number;
  readonly note?: string;
  /** The reader may send recommendations and photographs back (T-176c); left out for no. */
  readonly allowReply?: true;
}

const REQUEST_KEYS = ["kind", "reportId", "lifetimeDays", "note", "allowReply"] as const;

function plain(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Checks a link request; the person, the report and its record are the service's to check. */
export function validateReportShareRequest(input: unknown): Validated<ReportShareRequest> {
  const issues = new IssueList();
  const data = plain(input);
  if (data === undefined) {
    issues.add(
      [],
      "invalid_request",
      "A link request is { kind, reportId, lifetimeDays?, note?, allowReply? }.",
    );
    return { ok: false, issues: issues.items };
  }
  for (const key of Object.keys(data)) {
    if (!(REQUEST_KEYS as readonly string[]).includes(key)) {
      issues.add([key], "unknown_key", `${key} isn't part of a link request.`);
    }
  }
  const kind = data.kind;
  if (!(REPORT_SHARE_KINDS as readonly unknown[]).includes(kind)) {
    issues.add(["kind"], "invalid_kind", `kind is one of: ${REPORT_SHARE_KINDS.join(", ")}.`);
  }
  const reportId = data.reportId;
  if (typeof reportId !== "string" || !UUID.test(reportId)) {
    issues.add(["reportId"], "invalid_id", "reportId is a lowercase version 4 UUID.");
  }
  const days = data.lifetimeDays ?? REPORT_SHARE_DAYS.default;
  if (
    typeof days !== "number" ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > REPORT_SHARE_DAYS.max
  ) {
    issues.add(
      ["lifetimeDays"],
      "invalid_lifetime",
      `A link stays open 1 to ${String(REPORT_SHARE_DAYS.max)} days.`,
    );
  }
  const note = data.note;
  if (
    note !== undefined &&
    (typeof note !== "string" ||
      note.trim() === "" ||
      note.length > MAX_REPORT_SHARE_NOTE ||
      hasControl(note))
  ) {
    issues.add(
      ["note"],
      "invalid_note",
      `The note is one line of at most ${String(MAX_REPORT_SHARE_NOTE)} characters.`,
    );
  }
  const allowReply = data.allowReply;
  if (allowReply !== undefined && typeof allowReply !== "boolean") {
    issues.add(["allowReply"], "invalid_choice", "allowReply is true or false.");
  }
  if (issues.count > 0) return { ok: false, issues: issues.items };
  return {
    ok: true,
    value: Object.freeze({
      kind: kind as ReportShareKind,
      reportId: reportId as string,
      lifetimeDays: days as number,
      ...(note === undefined ? {} : { note: (note as string).trim() }),
      ...(allowReply === true ? { allowReply: true as const } : {}),
    }),
  };
}

/** The most of a reader's reply (T-176c): its words, its photographs, and how many a link takes. */
export const REPORT_REPLY_LIMITS = Object.freeze({
  name: 200,
  recommendations: 2_000,
  photos: 4,
  photoBytes: 10 * 1024 * 1024,
  perLink: 5,
});

/** What a reader with a link sends back (T-176c), without its photographs. */
export interface ReportReply {
  /** Who they say they are. */
  readonly name: string;
  readonly recommendations: string;
}

/** Checks a reply as sent; every problem found, each on its own field. */
export function validateReportReply(input: unknown): Validated<ReportReply> {
  const issues = new IssueList();
  const data = plain(input) ?? {};
  const words = (key: "name" | "recommendations", what: string, max: number): string => {
    const given = data[key];
    const text =
      typeof given === "string" ? given.normalize("NFC").replace(/\r\n?/g, "\n").trim() : "";
    if (text === "") issues.add([key], "required", `Give ${what}.`);
    else if (text.length > max) {
      issues.add([key], "too_long", `This can be at most ${String(max)} characters.`);
    } else if (textProblem(text) !== undefined || (key === "name" && hasControl(text))) {
      issues.add([key], "invalid_text", "This holds characters that can't be shown.");
    }
    return text;
  };
  const name = words("name", "your name", REPORT_REPLY_LIMITS.name);
  const recommendations = words(
    "recommendations",
    "your recommendations",
    REPORT_REPLY_LIMITS.recommendations,
  );
  if (issues.count > 0) return { ok: false, issues: issues.items };
  return { ok: true, value: Object.freeze({ name, recommendations }) };
}

/** A new link secret: 32 random bytes, base64url (43 characters). */
export function newReportShareToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Whether `token` has a link secret's shape. */
export function isReportShareToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN.test(token);
}

/** The hash a link's secret is kept and found by (the secret itself never is). */
export function reportShareTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Every fact a shared report may hold, in the order it is shown. */
export const SHARED_REPORT_FACTS = [
  "status",
  "checkedOn",
  "checkedBy",
  "assessedOn",
  "assessedBy",
  "reason",
  "condition",
  "fitToMove",
  "findings",
  "conditionNote",
  "housing",
  "processing",
  "processedPercent",
  "linearFeet",
  "items",
  "proposedOn",
  "proposal",
  "approvedOn",
  "conservator",
  "startedOn",
  "completedOn",
  "materials",
  "methods",
  "recommendations",
] as const;
export type SharedReportFactKey = (typeof SHARED_REPORT_FACTS)[number];

export interface SharedReportFact {
  readonly key: SharedReportFactKey;
  /**
   * The value as text: a day (`YYYY-MM-DD`), a code from the report's own
   * list (a condition, a reason, a status, housing needs joined with ", ",
   * `yes` or `no`), a number, or the report's own words.
   */
  readonly value: string;
}

/** A photograph shown with a treatment report. */
export interface SharedReportPhoto {
  /** The digital asset record; the service serves its picture by the link, never by this ID. */
  readonly recordId: RecordId;
  readonly side: "before" | "after";
  readonly title: string;
}

/** One report as a person without an account is shown it. */
export interface SharedReport {
  readonly kind: ReportShareKind;
  readonly organizationName: string;
  /** The object's, unit's or container's title. */
  readonly title: string;
  readonly facts: readonly SharedReportFact[];
  readonly photos: readonly SharedReportPhoto[];
}

/** Each report's name, as its heading says it. */
export const SHARED_REPORT_KIND_WORDS: Readonly<Record<ReportShareKind, string>> = Object.freeze({
  condition_check: "Condition report",
  treatment: "Conservation treatment report",
  assessment: "Assessment report",
});

/** Each fact's label. */
export const SHARED_REPORT_FACT_WORDS: Readonly<Record<SharedReportFactKey, string>> =
  Object.freeze({
    status: "Status",
    checkedOn: "Checked on",
    checkedBy: "Checked by",
    assessedOn: "Assessed on",
    assessedBy: "Assessed by",
    reason: "Reason for the check",
    condition: "Condition",
    fitToMove: "Fit to move",
    findings: "Findings",
    conditionNote: "About its condition",
    housing: "Housing needs",
    processing: "Processing",
    processedPercent: "Percent processed",
    linearFeet: "Linear feet",
    items: "Items",
    proposedOn: "Proposed on",
    proposal: "Condition and proposed treatment",
    approvedOn: "Approved on",
    conservator: "Conservator",
    startedOn: "Begun on",
    completedOn: "Completed on",
    materials: "Materials",
    methods: "Methods",
    recommendations: "Recommendations for care",
  });

/** The words for the codes a value may be (conditions, reasons, statuses, housing needs). */
export const SHARED_REPORT_CODE_WORDS: Readonly<Record<string, string>> = Object.freeze({
  good: "Good",
  fair: "Fair",
  needs_conservation: "Needs conservation",
  entry: "On entry",
  routine: "Routine check",
  audit: "Audit",
  loan_out: "Before a loan out",
  loan_in: "On a loan in",
  loan_return: "On return from loan",
  exhibition: "Exhibition",
  move: "Move",
  conservation: "Conservation",
  damage: "Damage",
  other: "Other",
  proposed: "Proposed",
  approved: "Approved",
  completed: "Completed",
  cancelled: "Cancelled",
  rehouse: "Rehouse",
  mould: "Mould",
  pests: "Pests",
  fragile: "Fragile",
  unprocessed: "Unprocessed",
  partly: "Partly processed",
  processed: "Processed",
  yes: "Yes",
  no: "No",
});

/** The facts whose values are codes from a list, worded by `SHARED_REPORT_CODE_WORDS`. */
const CODED: ReadonlySet<SharedReportFactKey> = new Set([
  "status",
  "reason",
  "condition",
  "fitToMove",
  "housing",
  "processing",
]);

/** A fact's value in words: codes from a report's list worded, anything else as it is. */
export function sharedFactWords(key: SharedReportFactKey, value: string): string {
  return CODED.has(key)
    ? value
        .split(", ")
        .map((code) => SHARED_REPORT_CODE_WORDS[code] ?? code)
        .join(", ")
    : value;
}

/** What the report is about, as the service read it for the person sharing it. */
export interface SharedReportAbout {
  readonly organizationName: string;
  readonly title: string;
}

function line(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > MAX_SHARED_TITLE ? `${one.slice(0, MAX_SHARED_TITLE - 1)}…` : one;
}

class Facts {
  readonly list: SharedReportFact[] = [];
  add(key: SharedReportFactKey, value: string | number | boolean | undefined): void {
    if (value === undefined) return;
    const text = typeof value === "boolean" ? (value ? "yes" : "no") : String(value);
    if (text.trim() === "") return;
    this.list.push(Object.freeze({ key, value: text }));
  }
  done(): readonly SharedReportFact[] {
    const order = SHARED_REPORT_FACTS as readonly string[];
    return Object.freeze(
      [...this.list].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)),
    );
  }
}

function report(
  kind: ReportShareKind,
  about: SharedReportAbout,
  facts: Facts,
  photos: readonly SharedReportPhoto[] = [],
): SharedReport {
  return Object.freeze({
    kind,
    organizationName: line(about.organizationName),
    title: line(about.title),
    facts: facts.done(),
    photos: Object.freeze([...photos]),
  });
}

/** A condition check as an outside reader sees it (never the loan or the checker's record). */
export function sharedConditionCheckReport(
  check: SharedConditionCheckSource,
  about: SharedReportAbout,
): SharedReport {
  const facts = new Facts();
  facts.add("checkedOn", check.checkedOn);
  facts.add("checkedBy", check.checkedBy);
  facts.add("reason", check.reason);
  facts.add("condition", check.condition);
  // Left out, it follows the condition (condition-checks.ts).
  facts.add("fitToMove", check.fitToMove ?? check.condition !== "needs_conservation");
  facts.add("findings", check.note);
  return report("condition_check", about, facts);
}

/**
 * A treatment as an outside reader sees it: never its cost, its staff
 * note, the approval's note or who proposed or approved it. `photoTitles`
 * names the photographs shown (those the person sharing may see), by
 * record; any other is left out.
 */
export function sharedTreatmentReport(
  treatment: Treatment,
  about: SharedReportAbout,
  photoTitles: ReadonlyMap<RecordId, string>,
): SharedReport {
  const facts = new Facts();
  facts.add("status", treatment.status);
  facts.add("proposedOn", treatment.proposedOn);
  facts.add("proposal", treatment.proposal);
  facts.add("approvedOn", treatment.approval?.on);
  facts.add("conservator", treatment.conservator);
  facts.add("startedOn", treatment.startedOn);
  facts.add("completedOn", treatment.completedOn);
  facts.add("materials", treatment.materials);
  facts.add("methods", treatment.methods);
  facts.add("recommendations", treatment.recommendations);
  const photos: SharedReportPhoto[] = [];
  const add = (side: "before" | "after", ids: readonly RecordId[] | undefined) => {
    for (const id of ids ?? []) {
      const title = photoTitles.get(id);
      if (title === undefined || !isRecordId(id)) continue;
      photos.push(Object.freeze({ recordId: id, side, title: line(title) }));
    }
  };
  add("before", treatment.beforePhotos);
  add("after", treatment.afterPhotos);
  return report("treatment", about, facts, photos);
}

/**
 * An assessment as an outside reader sees it: never its valuation, its
 * staff note, research value or priority.
 */
export function sharedAssessmentReport(
  assessment: SharedAssessmentSource,
  about: SharedReportAbout,
): SharedReport {
  const facts = new Facts();
  facts.add("assessedOn", assessment.on);
  facts.add("assessedBy", assessment.by);
  facts.add("condition", assessment.condition);
  facts.add("conditionNote", assessment.conditionNote);
  facts.add(
    "housing",
    assessment.housing === undefined || assessment.housing.length === 0
      ? undefined
      : assessment.housing.join(", "),
  );
  facts.add("processing", assessment.processing);
  facts.add("processedPercent", assessment.processedPercent);
  facts.add("linearFeet", assessment.linearFeet);
  facts.add("items", assessment.items);
  return report("assessment", about, facts);
}
