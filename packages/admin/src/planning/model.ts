/**
 * Documentation plans, collections reviews and audits in the admin (S-633,
 * D-680): the shapes the server sends and what the forms send back. No
 * words here: the screens take theirs from the catalog.
 */

export const PROCEDURES = [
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
/** The counted backlogs, in the order the screen lists them, each with its procedure. */
export const MEASURES = [
  ["no_accession", "acquisition"],
  ["no_place", "location"],
  ["never_inventoried", "inventory"],
  ["no_number", "cataloguing"],
  ["not_published", "cataloguing"],
  ["never_checked", "condition"],
  ["no_picture", "reproduction"],
  ["never_reviewed", "review"],
] as const;
export const PROJECT_STATES = ["planned", "under_way", "done", "dropped"] as const;
export const RECOMMENDATIONS = ["keep", "conserve", "deaccession"] as const;
export const AUDIT_AREAS = ["catalog", "location", "accession", "condition"] as const;

export interface Project {
  readonly id: string;
  readonly title: string;
  readonly procedure: string;
  readonly note: string;
  readonly measure: string | null;
  readonly target: number;
  readonly doneCount: number;
  readonly startCount: number;
  readonly countNow: number | null;
  readonly percent: number | null;
  readonly ownerId: string | null;
  readonly ownerName: string | null;
  readonly dueOn: string | null;
  readonly state: (typeof PROJECT_STATES)[number];
  readonly version: number;
}
export interface Plan {
  readonly id: string;
  readonly title: string;
  readonly objectives: string;
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly closed: boolean;
  readonly projects: readonly Project[];
  readonly version: number;
}
export interface PlanList {
  readonly plans: readonly Plan[];
  readonly backlog: { readonly objects: number; readonly counts: Readonly<Record<string, number>> };
  readonly today: string;
  readonly mayEdit: boolean;
}

export interface Criterion {
  readonly label: string;
  readonly max: number;
}
export interface Review {
  readonly id: string;
  readonly title: string;
  readonly method: string;
  readonly criteria: readonly Criterion[];
  readonly startsOn: string;
  readonly recommendations: string;
  readonly finishedOn: string | null;
  readonly keep: number;
  readonly conserve: number;
  readonly deaccession: number;
  readonly version: number;
}
export interface ReviewResult {
  readonly id: string;
  readonly recordId: string;
  readonly title: string | null;
  readonly scores: readonly number[];
  readonly recommendation: (typeof RECOMMENDATIONS)[number];
  readonly note: string;
  readonly reviewedOn: string;
  readonly recordedBy: string;
}
export interface ReviewList {
  readonly reviews: readonly Review[];
  readonly today: string;
  readonly mayEdit: boolean;
}
export interface ReviewView {
  readonly review: Review;
  readonly results: readonly ReviewResult[];
  readonly today: string;
  readonly mayEdit: boolean;
}

export interface Audit {
  readonly id: string;
  readonly title: string;
  readonly area: (typeof AUDIT_AREAS)[number];
  readonly scope: string;
  readonly sample: "random" | "chosen";
  readonly sampledFrom: number | null;
  readonly findings: string;
  readonly finishedOn: string | null;
  readonly startedBy: string;
  readonly pending: number;
  readonly right: number;
  readonly discrepancies: number;
  readonly open: number;
  readonly version: number;
}
export interface AuditCheck {
  readonly recordId: string;
  readonly title: string | null;
  readonly outcome: "pending" | "right" | "discrepancy";
  readonly finding: string;
  readonly checkedBy: string | null;
  readonly checkedAt: string | null;
  readonly fix: string;
  readonly fixedOn: string | null;
  readonly fixedBy: string | null;
}
export interface AuditList {
  readonly audits: readonly Audit[];
  readonly today: string;
  readonly mayEdit: boolean;
}
export interface AuditView {
  readonly audit: Audit;
  readonly checks: readonly AuditCheck[];
  readonly today: string;
  readonly mayEdit: boolean;
}

/** What a form holds: every value as typed. */
export type Values = Readonly<Record<string, string>>;
export const of = (values: Values, key: string): string => (values[key] ?? "").trim();
/** A typed whole number, or the text itself for the server to refuse. */
export function numberOf(text: string): number | string {
  const typed = text.trim();
  return /^\d{1,9}$/.test(typed) ? Number(typed) : typed;
}
const orNull = (text: string): string | null => (text === "" ? null : text);

export const planValues = (plan: Plan | undefined, today: string): Values => ({
  title: plan?.title ?? "",
  objectives: plan?.objectives ?? "",
  startsOn: plan?.startsOn ?? today,
  endsOn: plan?.endsOn ?? "",
});
export const planBody = (v: Values, closed: boolean): Record<string, unknown> => ({
  title: of(v, "title"),
  objectives: of(v, "objectives"),
  startsOn: of(v, "startsOn"),
  endsOn: orNull(of(v, "endsOn")),
  closed,
});

export const projectValues = (p: Project | undefined): Values => ({
  title: p?.title ?? "",
  procedure: p?.procedure ?? "cataloguing",
  note: p?.note ?? "",
  measure: p?.measure ?? "",
  target: String(p?.target ?? 0),
  doneCount: String(p?.doneCount ?? 0),
  ownerId: p?.ownerId ?? "",
  dueOn: p?.dueOn ?? "",
  state: p?.state ?? "planned",
});
export const projectBody = (v: Values): Record<string, unknown> => ({
  title: of(v, "title"),
  procedure: of(v, "procedure"),
  note: of(v, "note"),
  measure: orNull(of(v, "measure")),
  target: numberOf(of(v, "target")),
  doneCount: of(v, "measure") === "" ? numberOf(of(v, "doneCount")) : 0,
  ownerId: orNull(of(v, "ownerId")),
  dueOn: orNull(of(v, "dueOn")),
  state: of(v, "state"),
});

/** Criteria as typed, one a line: "Relevance = 5"; without a number the highest score is 5. */
export function criteriaOf(text: string): readonly { label: string; max: number }[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => {
      const m = /^(.*?)\s*=\s*(\d{1,4})$/.exec(line);
      return m === null ? { label: line, max: 5 } : { label: m[1] ?? "", max: Number(m[2]) };
    });
}
export const criteriaText = (criteria: readonly Criterion[]): string =>
  criteria.map((c) => `${c.label} = ${String(c.max)}`).join("\n");

export const reviewValues = (r: Review | undefined, today: string): Values => ({
  title: r?.title ?? "",
  method: r?.method ?? "",
  criteria: r === undefined ? "" : criteriaText(r.criteria),
  startsOn: r?.startsOn ?? today,
  recommendations: r?.recommendations ?? "",
});
export const reviewBody = (v: Values): Record<string, unknown> => ({
  title: of(v, "title"),
  method: of(v, "method"),
  criteria: criteriaOf(v.criteria ?? ""),
  startsOn: of(v, "startsOn"),
  recommendations: of(v, "recommendations"),
});

/** A record's scores added up, and the most they could be. */
export function totalOf(
  scores: readonly number[],
  criteria: readonly Criterion[],
): { readonly got: number; readonly most: number } {
  return {
    got: scores.reduce((sum, s) => sum + s, 0),
    most: criteria.reduce((sum, c) => sum + c.max, 0),
  };
}
