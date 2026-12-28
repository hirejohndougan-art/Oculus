/**
 * Collection assessments through the service (T-134, D-405; core:
 * `@oculus/core/assessments`; db: assessments.ts). Loaded on first use.
 *
 * **Who.** A collection's or record's assessments are read by people who
 * may view the record (`records.view` for the whole catalog of its home
 * site) and added by people who may edit it (`records.edit` there). A
 * container's are read and added like containers themselves (T-133a,
 * D-290): `records.view` or `records.edit` from a whole-catalog grant on
 * any site. Another organization's target, a missing one and one the
 * person can't see answer alike. System managers may do everything.
 *
 * **Valuations (Q-16).** An assessment's valuation is shown only to people
 * who may edit its target, as a loan's valuation is shown only to people
 * who may edit every record it names (D-196); everyone else reads the
 * assessment without it, and `valuationHidden` says so. The site report
 * sums valuations only for people who may edit the site's whole catalog.
 *
 * **Events.** An assessment of a record adds an "appraised" collection
 * event to it (T-159b2) in the same transaction, by the same person. Its
 * outcome names the condition and priority only, never the valuation:
 * events are read by everyone who may view the record.
 *
 * Assessments are never changed or deleted. STAFF ONLY: nothing here is
 * ever public.
 */
import {
  grantPermissions,
  holdsForWholeCatalog,
  isRecordId,
  issue,
  type Access,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import {
  PRIORITIES,
  PROCESSING_STATUSES,
  ASSESSMENT_CONDITIONS,
  assessmentTotals,
  matchesAssessmentFilter,
  newAssessmentId,
  validateAssessment,
  withoutValuation,
  type Assessment,
  type AssessmentReportFilter,
  type AssessmentReportRow,
  type AssessmentReportTotals,
} from "@oculus/core/assessments";
import { readRecordPlace, sql, type Queryable } from "@oculus/db";
import {
  insertAssessment,
  isContainer,
  readAssessments,
  readSiteCurrentAssessments,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, RecordAccess, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import { addAutomaticEvents } from "./collection-events.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** An assessment as staff see it. */
export interface AssessmentView {
  readonly assessment: Assessment;
  /** True when the assessment has a valuation this person may not see. */
  readonly valuationHidden: boolean;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

/** The site report (T-134). */
export interface AssessmentReport {
  readonly rows: readonly AssessmentReportRow[];
  readonly totals: AssessmentReportTotals;
  /** Whether valuations are in the rows and totals. */
  readonly withValuation: boolean;
  /** More records were assessed than one report reads. */
  readonly more: boolean;
}

export interface AssessmentOperations {
  /** A target's assessments, the most recent (the current one) first. */
  assessments(context: unknown, target: unknown): Promise<ServiceResult<readonly AssessmentView[]>>;
  /** Adds an assessment of its `recordId` or `containerId`. */
  /** `newId`: its ID, kept beforehand by the server for a save it may try again (S-1463). */
  addAssessment(
    context: unknown,
    input: unknown,
    newId?: string,
  ): Promise<ServiceResult<AssessmentView>>;
  /** The working site's current assessments, filtered, with counts and totals. */
  assessmentReport(context: unknown, filter: unknown): Promise<ServiceResult<AssessmentReport>>;
}

const INPUT_KEYS = [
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
];

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_TARGET = (): ServiceRefusal =>
  refusal(["target"], "unknown_target", "There is no such collection, record or container here.");

type Target = { readonly recordId: RecordId } | { readonly containerId: string };

/** The target named by exactly one of `recordId` and `containerId`, or undefined. */
function targetOf(input: unknown): Target | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const recordId = own(input, "recordId");
  const containerId = own(input, "containerId");
  if (recordId !== undefined && containerId === undefined && isRecordId(recordId)) {
    return { recordId };
  }
  if (containerId !== undefined && recordId === undefined && isRecordId(containerId)) {
    return { containerId };
  }
  return undefined;
}

/** A whole-catalog grant, on any site, of a role holding `permission` (or a system manager). */
function holdsSomewhere(access: Access, permission: "records.view" | "records.edit"): boolean {
  if (access.systemManager) return true;
  return access.grants.some((g) => g.scope === null && grantPermissions(g).includes(permission));
}

export function assessmentOperations(run: SiteRunner): AssessmentOperations {
  /** Whether the person may `permission` the target (and it exists, in the organization). */
  async function may(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    target: Target,
    permission: "records.view" | "records.edit",
  ): Promise<boolean> {
    if ("recordId" in target) {
      const place = await readRecordPlace(tx, org, target.recordId);
      if (place === undefined) return false;
      // People, places and events are not assessed.
      if (place.kind !== "object" && place.kind !== "archival_unit") return false;
      if (access.systemManager) return true;
      return place.siteId !== null && holdsForWholeCatalog(access, permission, place.siteId);
    }
    if (!(await isContainer(tx, org, target.containerId))) return false;
    return holdsSomewhere(access, permission);
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? new Date().toISOString().slice(0, 10);
  }

  function viewOf(
    stored: { definition: unknown; recordedBy: string; recordedAt: string },
    seesValuation: boolean,
  ): AssessmentView | undefined {
    // Read back as stored; a far-future `today` only skips the date check.
    const valid = validateAssessment(stored.definition, "9999-12-31");
    if (!valid.ok) return undefined;
    const hidden = !seesValuation && valid.value.valuation !== undefined;
    return Object.freeze({
      assessment: seesValuation ? valid.value : withoutValuation(valid.value),
      valuationHidden: hidden,
      recordedBy: stored.recordedBy,
      recordedAt: stored.recordedAt,
    });
  }

  return {
    assessments(context, target) {
      return run("assessments", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const t = targetOf(target);
        if (t === undefined) return UNKNOWN_TARGET();
        if (!(await may(tx, org, access.value, t, "records.view"))) return UNKNOWN_TARGET();
        const sees = await may(tx, org, access.value, t, "records.edit");
        const out: AssessmentView[] = [];
        for (const stored of await readAssessments(tx, org, t)) {
          const view = viewOf(stored, sees);
          if (view !== undefined) out.push(view);
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    addAssessment(context, input, newId) {
      return run("addAssessment", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!hasOnly(input, INPUT_KEYS)) {
          return refusal(
            ["assessment"],
            "invalid_request",
            `An assessment is given as ${INPUT_KEYS.join(", ")}.`,
          );
        }
        const t = targetOf(input);
        if (t === undefined) return UNKNOWN_TARGET();
        if (!(await may(tx, org, access.value, t, "records.edit"))) {
          return (await may(tx, org, access.value, t, "records.view"))
            ? NOT_PERMITTED()
            : UNKNOWN_TARGET();
        }
        const fields: Record<string, unknown> = {
          id: newId ?? newAssessmentId(),
          organizationId: org,
        };
        for (const key of INPUT_KEYS) {
          const value = own(input, key);
          if (value !== undefined) fields[key] = value;
        }
        const day = await today(tx, org);
        const checked = validateAssessment(fields, day);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const assessment = checked.value;
        const saved = await insertAssessment(tx, assessment, access.userId);
        if (!saved.ok) return UNKNOWN_TARGET();
        if (assessment.recordId !== undefined) {
          const parts = [
            assessment.condition === undefined
              ? undefined
              : `condition ${assessment.condition.replaceAll("_", " ")}`,
            assessment.priority === undefined ? undefined : `priority ${assessment.priority}`,
          ].filter((p): p is string => p !== undefined);
          await addAutomaticEvents(tx, org, access.userId, [
            {
              recordId: assessment.recordId,
              type: "appraised",
              on: assessment.on,
              outcome: parts.length === 0 ? "Assessed" : `Assessed: ${parts.join(", ")}`,
            },
          ]);
        }
        const view = viewOf(saved.value, true);
        if (view === undefined) throw new Error("A saved assessment doesn't read back.");
        return { ok: true, value: view };
      });
    },

    assessmentReport(context, filter) {
      return run("assessmentReport", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const site: SiteId | null = who.siteId;
        if (site === null) {
          return refusal(
            ["context", "siteId"],
            "site_required",
            "The assessment report is of one site: name the working site.",
          );
        }
        const checker = new RecordAccess(tx, org, access.value, "read");
        if (!(await checker.worksOn(site))) {
          return refusal(["context", "siteId"], "unknown_site", "There is no such site.");
        }
        if (
          !access.value.systemManager &&
          !holdsForWholeCatalog(access.value, "records.view", site)
        ) {
          return NOT_PERMITTED();
        }
        const f = filterOf(filter);
        if (!f.ok) return f;
        const withValuation =
          access.value.systemManager || holdsForWholeCatalog(access.value, "records.edit", site);
        const read = await readSiteCurrentAssessments(tx, org, site);
        const rows: AssessmentReportRow[] = [];
        for (const r of read.rows) {
          const valid = validateAssessment(r.definition, "9999-12-31");
          if (!valid.ok || !matchesAssessmentFilter(valid.value, f.value)) continue;
          rows.push(
            Object.freeze({
              target: "record",
              targetId: r.recordId,
              title: r.title,
              assessment: withValuation ? valid.value : withoutValuation(valid.value),
            }),
          );
        }
        return {
          ok: true,
          value: Object.freeze({
            rows: Object.freeze(rows),
            totals: assessmentTotals(rows, withValuation),
            withValuation,
            more: read.more,
          }),
        };
      });
    },
  };
}

function filterOf(
  input: unknown,
): { readonly ok: true; readonly value: AssessmentReportFilter } | ServiceRefusal {
  if (input === undefined) return { ok: true, value: {} };
  if (!hasOnly(input, ["condition", "priority", "processing"])) {
    return refusal(["filter"], "invalid_filter", "Filter by condition, priority or processing.");
  }
  const out: Record<string, string> = {};
  const pick = (key: string, choices: readonly string[]): boolean => {
    const v = own(input, key);
    if (v === undefined || v === "") return true;
    if (typeof v !== "string" || !choices.includes(v)) return false;
    out[key] = v;
    return true;
  };
  if (
    !pick("condition", ASSESSMENT_CONDITIONS) ||
    !pick("priority", PRIORITIES) ||
    !pick("processing", PROCESSING_STATUSES)
  ) {
    return refusal(["filter"], "invalid_filter", "That filter isn't one of the choices.");
  }
  return { ok: true, value: Object.freeze(out) };
}
