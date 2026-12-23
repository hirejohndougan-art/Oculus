/**
 * Documentation plans, collections reviews and audits (S-633, D-680): the
 * pure rules for Spectrum's procedures 9, 20 and 21 (paraphrased; none of
 * its text is copied). No reading, no clock, no outside service.
 *
 * - **A plan** has objectives and projects. A project works on a procedure
 *   and, if chosen, on one of the counted backlogs (`BACKLOG_MEASURES`), so
 *   its progress is read from the records; otherwise the number done is
 *   entered by hand.
 * - **A review** scores records on its own criteria and recommends keeping,
 *   conserving or deaccessioning each. A recommendation changes nothing.
 * - **An audit** checks a sample. Whoever did the work can't check it
 *   (`mayCheck`), and a discrepancy is followed until it is fixed.
 *
 * STAFF ONLY. Its own entry point (`@oculus/core/documentation`), so start-up
 * and the admin do not carry it.
 */
import { issue, textProblem, type Issue, type Validated } from "./issues.js";

export const MAX_DOCUMENTATION_LINE = 200;
export const MAX_DOCUMENTATION_NOTE = 2_000;
export const MAX_DOCUMENTATION_TEXT = 5_000;
export const MAX_CRITERIA = 12;
export const MAX_CRITERION_SCORE = 100;
/** The most records one audit samples. */
export const MAX_AUDIT_SAMPLE = 500;

/** Spectrum's procedures a project can be for, and "other". */
export const DOCUMENTATION_PROCEDURES = [
  "object_entry",
  "acquisition",
  "location",
  "inventory",
  "cataloguing",
  "object_exit",
  "loans",
  "condition",
  "care",
  "valuation",
  "insurance",
  "rights",
  "reproduction",
  "use",
  "review",
  "audit",
  "other",
] as const;
export type DocumentationProcedure = (typeof DOCUMENTATION_PROCEDURES)[number];

/** Each backlog counted from the site's objects, with the procedure it belongs to. */
export const BACKLOG_MEASURES = {
  no_accession: "acquisition",
  no_place: "location",
  never_inventoried: "inventory",
  no_number: "cataloguing",
  not_published: "cataloguing",
  never_checked: "condition",
  no_picture: "reproduction",
  never_reviewed: "review",
} as const satisfies Readonly<Record<string, DocumentationProcedure>>;
export type BacklogMeasure = keyof typeof BACKLOG_MEASURES;
export const BACKLOG_KEYS = Object.freeze(
  Object.keys(BACKLOG_MEASURES),
) as readonly BacklogMeasure[];

export const PROJECT_STATES = ["planned", "under_way", "done", "dropped"] as const;
export type ProjectState = (typeof PROJECT_STATES)[number];

export const REVIEW_RECOMMENDATIONS = ["keep", "conserve", "deaccession"] as const;
export type ReviewRecommendation = (typeof REVIEW_RECOMMENDATIONS)[number];

/** Whose work an audit checks: the catalog entry, the location, the accession, the condition. */
export const AUDIT_AREAS = ["catalog", "location", "accession", "condition"] as const;
export type AuditArea = (typeof AUDIT_AREAS)[number];

export interface PlanFields {
  readonly title: string;
  readonly objectives: string;
  /** `YYYY-MM-DD`. */
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly closed: boolean;
}

export interface ProjectFields {
  readonly title: string;
  readonly procedure: DocumentationProcedure;
  readonly note: string;
  readonly measure: BacklogMeasure | null;
  /** With a measure, the count to come down to; without, how many to do. */
  readonly target: number;
  /** How many are done, entered by hand; 0 with a measure. */
  readonly doneCount: number;
  readonly ownerId: string | null;
  readonly dueOn: string | null;
  readonly state: ProjectState;
}

export interface ReviewCriterion {
  readonly label: string;
  /** The highest score; the lowest is 0. */
  readonly max: number;
}

export interface ReviewFields {
  readonly title: string;
  readonly method: string;
  readonly criteria: readonly ReviewCriterion[];
  readonly startsOn: string;
  readonly recommendations: string;
}

export interface ReviewResultFields {
  readonly recordId: string;
  readonly scores: readonly number[];
  readonly recommendation: ReviewRecommendation;
  readonly note: string;
  readonly reviewedOn: string;
}

export interface AuditFields {
  readonly title: string;
  readonly area: AuditArea;
  readonly scope: string;
}

export const PLAN_KEYS = ["title", "objectives", "startsOn", "endsOn", "closed"] as const;
export const PROJECT_KEYS = [
  "title",
  "procedure",
  "note",
  "measure",
  "target",
  "doneCount",
  "ownerId",
  "dueOn",
  "state",
] as const;
export const REVIEW_KEYS = ["title", "method", "criteria", "startsOn", "recommendations"] as const;
export const REVIEW_RESULT_KEYS = [
  "recordId",
  "scores",
  "recommendation",
  "note",
  "reviewedOn",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `value` is a real day written `YYYY-MM-DD`, from 1900 to 2999. */
export function isDocumentationDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = DAY.exec(value);
  if (m === null) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2999 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Text from a person: composed, trimmed, and refused with characters no screen can show. */
export function documentationText(
  value: unknown,
  path: string,
  what: string,
  options: { readonly max: number; readonly line?: boolean; readonly required?: boolean },
  issues: Issue[],
): string {
  if (value !== undefined && value !== null && typeof value !== "string") {
    issues.push(issue([path], "invalid_text", `The ${what} is text.`));
    return "";
  }
  const text = (value ?? "").normalize("NFC").replace(/\r\n?/g, "\n").trim();
  if (text === "" && options.required === true) {
    issues.push(issue([path], "required", `Give the ${what}.`));
  }
  if (text.length > options.max) {
    issues.push(
      issue([path], "too_long", `The ${what} can be at most ${String(options.max)} characters.`),
    );
  }
  if (textProblem(text) !== undefined) {
    issues.push(issue([path], "invalid_text", `The ${what} holds characters that can't be shown.`));
  }
  if (options.line === true && /[\n\t\u2028\u2029]/u.test(text)) {
    issues.push(issue([path], "line_break", `The ${what} is one line.`));
  }
  return text;
}

function day(
  value: unknown,
  path: string,
  what: string,
  required: boolean,
  issues: Issue[],
): string | null {
  if (!required && (value === undefined || value === null || value === "")) return null;
  if (isDocumentationDay(value)) return value;
  issues.push(issue([path], "invalid_date", `The ${what} is a day, YYYY-MM-DD.`));
  return null;
}

function count(value: unknown, path: string, what: string, issues: Issue[]): number {
  const given = value ?? 0;
  if (typeof given === "number" && Number.isInteger(given) && given >= 0 && given <= 10_000_000) {
    return given;
  }
  issues.push(issue([path], "invalid_number", `The ${what} is a whole number, 0 or more.`));
  return 0;
}

function done<T>(issues: readonly Issue[], value: T): Validated<T> {
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: Object.freeze(value) };
}

type Input = Readonly<Record<string, unknown>>;

/** Checks a plan as a person sends it; every problem found. */
export function checkPlan(input: Input): Validated<PlanFields> {
  const issues: Issue[] = [];
  const title = documentationText(
    input.title,
    "title",
    "plan's name",
    { max: MAX_DOCUMENTATION_LINE, line: true, required: true },
    issues,
  );
  const objectives = documentationText(
    input.objectives,
    "objectives",
    "objectives",
    { max: MAX_DOCUMENTATION_TEXT },
    issues,
  );
  const startsOn = day(input.startsOn, "startsOn", "first day", true, issues) ?? "";
  const endsOn = day(input.endsOn, "endsOn", "last day", false, issues);
  if (endsOn !== null && startsOn !== "" && endsOn < startsOn) {
    issues.push(issue(["endsOn"], "before_start", "The last day is after the first."));
  }
  const closed = input.closed ?? false;
  if (typeof closed !== "boolean") {
    issues.push(issue(["closed"], "invalid_choice", "closed is true or false."));
  }
  return done(issues, { title, objectives, startsOn, endsOn, closed: closed === true });
}

/** Checks a project as a person sends it; every problem found. */
export function checkProject(input: Input): Validated<ProjectFields> {
  const issues: Issue[] = [];
  const title = documentationText(
    input.title,
    "title",
    "project's name",
    { max: MAX_DOCUMENTATION_LINE, line: true, required: true },
    issues,
  );
  const note = documentationText(
    input.note,
    "note",
    "note",
    { max: MAX_DOCUMENTATION_NOTE },
    issues,
  );
  const procedure = input.procedure;
  if (!(DOCUMENTATION_PROCEDURES as readonly unknown[]).includes(procedure)) {
    issues.push(issue(["procedure"], "invalid_choice", "Choose one of the procedures."));
  }
  const measure = input.measure ?? null;
  if (measure !== null && !(BACKLOG_KEYS as readonly unknown[]).includes(measure)) {
    issues.push(issue(["measure"], "invalid_choice", "Choose one of the counted backlogs."));
  }
  const target = count(input.target, "target", "target", issues);
  const doneCount = count(input.doneCount, "doneCount", "number done", issues);
  if (measure !== null && doneCount !== 0) {
    issues.push(
      issue(["doneCount"], "counted", "This project's progress is counted from the records."),
    );
  }
  const ownerId = input.ownerId ?? null;
  if (ownerId !== null && (typeof ownerId !== "string" || !UUID.test(ownerId))) {
    issues.push(issue(["ownerId"], "invalid_user", "Who looks after it is one of the staff."));
  }
  const dueOn = day(input.dueOn, "dueOn", "due date", false, issues);
  const state = input.state ?? "planned";
  if (!(PROJECT_STATES as readonly unknown[]).includes(state)) {
    issues.push(issue(["state"], "invalid_choice", "Choose planned, under way, done or dropped."));
  }
  return done(issues, {
    title,
    procedure: procedure as DocumentationProcedure,
    note,
    measure: measure as BacklogMeasure | null,
    target,
    doneCount,
    ownerId: ownerId as string | null,
    dueOn,
    state: state as ProjectState,
  });
}

/** Checks a review as a person sends it; every problem found. */
export function checkReview(input: Input): Validated<ReviewFields> {
  const issues: Issue[] = [];
  const title = documentationText(
    input.title,
    "title",
    "review's name",
    { max: MAX_DOCUMENTATION_LINE, line: true, required: true },
    issues,
  );
  const method = documentationText(
    input.method,
    "method",
    "method",
    { max: MAX_DOCUMENTATION_TEXT, required: true },
    issues,
  );
  const recommendations = documentationText(
    input.recommendations,
    "recommendations",
    "recommendations",
    { max: MAX_DOCUMENTATION_TEXT },
    issues,
  );
  const startsOn = day(input.startsOn, "startsOn", "first day", true, issues) ?? "";
  const criteria: ReviewCriterion[] = [];
  if (
    !Array.isArray(input.criteria) ||
    input.criteria.length < 1 ||
    input.criteria.length > MAX_CRITERIA
  ) {
    issues.push(
      issue(
        ["criteria"],
        "invalid_list",
        `Give 1 to ${String(MAX_CRITERIA)} criteria to score each record on.`,
      ),
    );
  } else {
    const labels = new Set<string>();
    for (const [i, given] of (input.criteria as unknown[]).entries()) {
      const c = (typeof given === "object" && given !== null ? given : {}) as Input;
      const found: Issue[] = [];
      const label = documentationText(
        c.label,
        "label",
        "criterion",
        { max: MAX_DOCUMENTATION_LINE, line: true, required: true },
        found,
      );
      const max = c.max;
      if (
        typeof max !== "number" ||
        !Number.isInteger(max) ||
        max < 1 ||
        max > MAX_CRITERION_SCORE
      ) {
        found.push(
          issue(
            ["max"],
            "invalid_number",
            `The highest score is a whole number, 1 to ${String(MAX_CRITERION_SCORE)}.`,
          ),
        );
      }
      if (labels.has(label.toLowerCase())) {
        found.push(issue(["label"], "repeated", "Each criterion is named once."));
      }
      labels.add(label.toLowerCase());
      issues.push(...found.map((p) => issue(["criteria", i, ...p.path], p.code, p.message)));
      criteria.push(Object.freeze({ label, max: typeof max === "number" ? max : 0 }));
    }
  }
  return done(issues, {
    title,
    method,
    criteria: Object.freeze(criteria),
    startsOn,
    recommendations,
  });
}

/** Checks one record's result against its review's criteria. */
export function checkReviewResult(
  input: Input,
  criteria: readonly ReviewCriterion[],
  today: string,
): Validated<ReviewResultFields> {
  const issues: Issue[] = [];
  const recordId = input.recordId;
  if (typeof recordId !== "string" || !UUID.test(recordId)) {
    issues.push(issue(["recordId"], "unknown_record", "Choose the record."));
  }
  const scores = input.scores;
  const right =
    Array.isArray(scores) &&
    scores.length === criteria.length &&
    criteria.every((c, i) => {
      const s: unknown = scores[i];
      return typeof s === "number" && Number.isInteger(s) && s >= 0 && s <= c.max;
    });
  if (!right) {
    issues.push(
      issue(
        ["scores"],
        "invalid_scores",
        "Give a whole number for each criterion, from 0 to its highest score.",
      ),
    );
  }
  const recommendation = input.recommendation;
  if (!(REVIEW_RECOMMENDATIONS as readonly unknown[]).includes(recommendation)) {
    issues.push(
      issue(["recommendation"], "invalid_choice", "Recommend keep, conserve or deaccession."),
    );
  }
  const note = documentationText(
    input.note,
    "note",
    "note",
    { max: MAX_DOCUMENTATION_NOTE },
    issues,
  );
  const reviewedOn = day(input.reviewedOn, "reviewedOn", "day reviewed", true, issues) ?? "";
  if (reviewedOn > today) {
    issues.push(issue(["reviewedOn"], "in_future", "The day reviewed is today or earlier."));
  }
  return done(issues, {
    recordId: recordId as string,
    scores: Object.freeze(right ? [...(scores as number[])] : []),
    recommendation: recommendation as ReviewRecommendation,
    note,
    reviewedOn,
  });
}

/** Checks what an audit is of; how its sample is taken is the service's. */
export function checkAudit(input: Input): Validated<AuditFields> {
  const issues: Issue[] = [];
  const title = documentationText(
    input.title,
    "title",
    "audit's name",
    { max: MAX_DOCUMENTATION_LINE, line: true, required: true },
    issues,
  );
  const scope = documentationText(
    input.scope,
    "scope",
    "scope",
    { max: MAX_DOCUMENTATION_NOTE, required: true },
    issues,
  );
  const area = input.area;
  if (!(AUDIT_AREAS as readonly unknown[]).includes(area)) {
    issues.push(issue(["area"], "invalid_choice", "Choose what is checked."));
  }
  return done(issues, { title, area: area as AuditArea, scope });
}

/** A person may check a record only when none of the work being checked is theirs. */
export function mayCheck(checker: string, doneBy: readonly string[]): boolean {
  return !doneBy.includes(checker);
}

/**
 * How far a project is, 0 to 100, or null when there is nothing to count.
 * With a backlog: how much of the way from `startCount` down to the target
 * the count now is (0 when it grew). Without: how many of the target are done.
 */
export function projectPercent(
  project: Pick<ProjectFields, "measure" | "target" | "doneCount">,
  startCount: number,
  countNow: number | undefined,
): number | null {
  const share = (part: number, whole: number) =>
    Math.max(0, Math.min(100, Math.floor((part / whole) * 100)));
  if (project.measure === null) {
    return project.target === 0 ? null : share(project.doneCount, project.target);
  }
  if (countNow === undefined) return null;
  if (countNow <= project.target) return 100;
  const toDo = startCount - project.target;
  return toDo <= 0 ? 0 : share(startCount - countNow, toDo);
}
