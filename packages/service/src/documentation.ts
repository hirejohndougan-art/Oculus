/**
 * Documentation plans, collections reviews and audits through the service
 * (S-633, D-680; core: `@oculus/core/documentation`; db: documentation.ts).
 * Loaded on first use.
 *
 * **Who.** Each belongs to one site. Reading takes `records.view` for the
 * site's whole catalog, making and changing `records.edit` there, as
 * inventories do (D-501). One out of reach answers like a missing one. A
 * backlog is counts only, so it says nothing of an accession or a loan
 * beyond how many objects have none.
 *
 * **Reviews.** A result scores one object or unit of the review's site; a
 * later result for the same record takes its place, the earlier one kept.
 * Recommending "deaccession" starts no deaccession: that is its own
 * procedure, approved by a second person.
 *
 * **Audits.** The sample is drawn at random from the records that have the
 * work being checked, or named by hand. Whoever did that work can't check
 * it (`auditedWorkBy`, read again at each check and kept with it; the
 * database refuses it too). An audit finishes once every record in it is
 * checked; what it found wrong stays listed until someone marks it fixed,
 * before or after that.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  issue,
  newRecordId,
  type Access,
  type Issue,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import {
  MAX_AUDIT_SAMPLE,
  MAX_DOCUMENTATION_NOTE,
  MAX_DOCUMENTATION_TEXT,
  PLAN_KEYS,
  PROJECT_KEYS,
  REVIEW_KEYS,
  REVIEW_RESULT_KEYS,
  checkAudit,
  checkPlan,
  checkProject,
  checkReview,
  checkReviewResult,
  documentationText,
  isDocumentationDay,
  mayCheck,
  projectPercent,
  type BacklogMeasure,
  type ProjectFields,
} from "@oculus/core/documentation";
import {
  listMembers,
  loadAccess,
  readRecordPlace,
  readSite,
  sql,
  type Queryable,
} from "@oculus/db";
import {
  MAX_PLAN_PROJECTS,
  auditedWorkBy,
  countBacklog,
  drawAuditSample,
  finishCollectionAudit,
  insertCollectionAudit,
  insertCollectionReview,
  insertDocumentationPlan,
  insertDocumentationProject,
  insertReviewResult,
  listCollectionAudits,
  listCollectionReviews,
  listDocumentationPlans,
  planOfProject,
  readAuditChecks,
  readCollectionAudit,
  readCollectionReview,
  readDocumentationPlan,
  readReviewResults,
  saveAuditCheck,
  saveAuditFix,
  updateCollectionReview,
  updateDocumentationPlan,
  updateDocumentationProject,
  type StoredAudit,
  type StoredAuditCheck,
  type StoredPlan,
  type StoredProject,
  type StoredReview,
  type StoredReviewResult,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface ProjectView extends StoredProject {
  /** The backlog it works on, counted now; null without one. */
  readonly countNow: number | null;
  /** 0 to 100, or null when there is nothing to count. */
  readonly percent: number | null;
}
export interface PlanView extends Omit<StoredPlan, "projects"> {
  readonly projects: readonly ProjectView[];
}

/** What every list says besides its rows. */
interface Listed {
  /** The organization's day. */
  readonly today: string;
  readonly mayEdit: boolean;
}
export interface PlanList extends Listed {
  readonly plans: readonly PlanView[];
  readonly backlog: {
    readonly objects: number;
    readonly counts: Readonly<Record<BacklogMeasure, number>>;
  };
}
export interface ReviewList extends Listed {
  readonly reviews: readonly StoredReview[];
}
export interface ReviewView extends Listed {
  readonly review: StoredReview;
  readonly results: readonly StoredReviewResult[];
}
export interface AuditList extends Listed {
  readonly audits: readonly StoredAudit[];
}
export interface AuditView extends Listed {
  readonly audit: StoredAudit;
  readonly checks: readonly StoredAuditCheck[];
}

export interface DocumentationOperations {
  /** A site's plans, their projects' progress, and its backlog counted now. */
  documentationPlans(context: unknown, siteId: unknown): Promise<ServiceResult<PlanList>>;
  /** Saves a plan: a new one for `siteId` when `planId` is null, else at `expectedVersion`. */
  saveDocumentationPlan(
    context: unknown,
    planId: unknown,
    input: unknown,
    options: { readonly siteId?: unknown; readonly expectedVersion?: unknown },
  ): Promise<ServiceResult<PlanView>>;
  /** Saves a project: a new one in `planId` when `projectId` is null, else at `expectedVersion`. */
  saveDocumentationProject(
    context: unknown,
    projectId: unknown,
    input: unknown,
    options: { readonly planId?: unknown; readonly expectedVersion?: unknown },
  ): Promise<ServiceResult<PlanView>>;
  /** The people a site's projects can name: those who may edit its records. */
  documentationStaff(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly { readonly userId: string; readonly name: string }[]>>;
  collectionReviews(context: unknown, siteId: unknown): Promise<ServiceResult<ReviewList>>;
  readCollectionReview(context: unknown, reviewId: unknown): Promise<ServiceResult<ReviewView>>;
  /**
   * Saves a review: a new one for `siteId` when `reviewId` is null, else at
   * `expectedVersion`; `finish: true` also finishes it, for good.
   */
  saveCollectionReview(
    context: unknown,
    reviewId: unknown,
    input: unknown,
    options: {
      readonly siteId?: unknown;
      readonly expectedVersion?: unknown;
      readonly finish?: unknown;
    },
  ): Promise<ServiceResult<ReviewView>>;
  addReviewResult(
    context: unknown,
    reviewId: unknown,
    input: unknown,
  ): Promise<ServiceResult<ReviewView>>;
  collectionAudits(context: unknown, siteId: unknown): Promise<ServiceResult<AuditList>>;
  readCollectionAudit(context: unknown, auditId: unknown): Promise<ServiceResult<AuditView>>;
  /** `{ title, area, scope, sampleSize | recordIds }`. */
  startCollectionAudit(
    context: unknown,
    siteId: unknown,
    input: unknown,
  ): Promise<ServiceResult<AuditView>>;
  /** `{ outcome: "right" | "discrepancy" | "pending", finding? }` on one sampled record. */
  checkAuditRecord(
    context: unknown,
    auditId: unknown,
    recordId: unknown,
    input: unknown,
  ): Promise<ServiceResult<AuditView>>;
  /** `{ fixedOn, fix? }`: a discrepancy put right. */
  fixAuditRecord(
    context: unknown,
    auditId: unknown,
    recordId: unknown,
    input: unknown,
  ): Promise<ServiceResult<AuditView>>;
  /** `{ findings?, expectedVersion }`: every record must be checked. */
  finishCollectionAudit(
    context: unknown,
    auditId: unknown,
    input: unknown,
  ): Promise<ServiceResult<AuditView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site.");
const UNKNOWN = (what: "plan" | "project" | "review" | "audit"): ServiceRefusal =>
  refusal(["id"], "unknown_documentation", `There is no such ${what} here.`);
const UNKNOWN_RECORD = (): ServiceRefusal =>
  refusal(["recordId"], "unknown_record", "There is no such object or unit at this site.");
const FINISHED = (what: "review" | "audit"): ServiceRefusal =>
  refusal(["id"], "finished", `This ${what} is finished: it is kept as it was.`);
const STALE = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone else changed this since you opened it: open it again.",
  );
const BAD_KEYS = (what: string, keys: readonly string[]): ServiceRefusal =>
  refusal([], "invalid_request", `A ${what} is given as ${keys.join(", ")}.`);

const may = (access: Access, permission: "records.view" | "records.edit", site: string): boolean =>
  access.systemManager || holdsForWholeCatalog(access, permission, site as SiteId);

interface Person {
  readonly ok: true;
  readonly access: Access;
  readonly userId: string;
}

export function documentationOperations(run: SiteRunner): DocumentationOperations {
  async function personOf(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
  ): Promise<Person | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    return access.ok ? { ok: true, access: access.value, userId: access.userId } : access;
  }

  /** The person, when `siteId` is a site they may read (and edit). */
  async function onSite(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    siteId: unknown,
    need: "view" | "edit",
  ): Promise<(Person & { readonly siteId: string }) | ServiceRefusal> {
    const person = await personOf(tx, who);
    if (!person.ok) return person;
    if (!isRecordId(siteId) || !may(person.access, "records.view", siteId)) return UNKNOWN_SITE();
    if ((await readSite(tx, who.organizationId, siteId as unknown as SiteId)) === undefined) {
      return UNKNOWN_SITE();
    }
    if (need === "edit" && !may(person.access, "records.edit", siteId)) return NOT_PERMITTED();
    return { ...person, siteId };
  }

  /** What `read` gives, when the person may reach its site. */
  async function reach<T extends { readonly siteId: string }>(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    what: "plan" | "project" | "review" | "audit",
    id: unknown,
    need: "view" | "edit",
    read: (id: string) => Promise<T | undefined>,
  ): Promise<(Person & { readonly found: T }) | ServiceRefusal> {
    const person = await personOf(tx, who);
    if (!person.ok) return person;
    const found = typeof id === "string" ? await read(id) : undefined;
    if (found === undefined || !may(person.access, "records.view", found.siteId)) {
      return UNKNOWN(what);
    }
    if (need === "edit" && !may(person.access, "records.edit", found.siteId)) {
      return NOT_PERMITTED();
    }
    return { ...person, found };
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? "";
  }

  function planView(plan: StoredPlan, counts: Readonly<Record<BacklogMeasure, number>>): PlanView {
    return Object.freeze({
      ...plan,
      projects: Object.freeze(
        plan.projects.map((p) => {
          const countNow = p.measure === null ? undefined : counts[p.measure];
          return Object.freeze({
            ...p,
            countNow: countNow ?? null,
            percent: projectPercent(p, p.startCount, countNow),
          });
        }),
      ),
    });
  }

  async function planNow(
    tx: Queryable,
    org: OrganizationId,
    planId: string,
  ): Promise<ServiceResult<PlanView>> {
    const plan = await readDocumentationPlan(tx, org, planId);
    if (plan === undefined) throw new Error("A documentation plan doesn't read back.");
    const backlog = await countBacklog(tx, org, plan.siteId);
    return { ok: true, value: planView(plan, backlog.counts) };
  }

  /** The people who may edit a site's records: active members with a role there. */
  async function staffOf(tx: Queryable, org: OrganizationId, siteId: string) {
    const out: { userId: string; name: string }[] = [];
    for (const member of (await listMembers(tx, org)).members) {
      if (member.disabled) continue;
      const access = await loadAccess(tx, org, member.userId, { lock: false });
      if (access !== undefined && may(access, "records.edit", siteId)) {
        out.push({ userId: member.userId, name: member.displayName });
      }
    }
    return out;
  }

  /** Whether a record is an object or unit whose home is the site. */
  async function isOf(
    tx: Queryable,
    org: OrganizationId,
    recordId: string,
    siteId: string,
  ): Promise<boolean> {
    if (!isRecordId(recordId)) return false;
    const place = await readRecordPlace(tx, org, recordId);
    return place?.siteId === siteId && (place.kind === "object" || place.kind === "archival_unit");
  }

  async function reviewNow(
    tx: Queryable,
    org: OrganizationId,
    person: Person,
    reviewId: string,
  ): Promise<ServiceResult<ReviewView>> {
    const review = await readCollectionReview(tx, org, reviewId);
    if (review === undefined) throw new Error("A collections review doesn't read back.");
    return {
      ok: true,
      value: Object.freeze({
        review,
        results: await readReviewResults(tx, org, reviewId),
        today: await today(tx, org),
        mayEdit: may(person.access, "records.edit", review.siteId),
      }),
    };
  }

  async function auditNow(
    tx: Queryable,
    org: OrganizationId,
    person: Person,
    auditId: string,
  ): Promise<ServiceResult<AuditView>> {
    const audit = await readCollectionAudit(tx, org, auditId);
    if (audit === undefined) throw new Error("An audit doesn't read back.");
    return {
      ok: true,
      value: Object.freeze({
        audit,
        checks: await readAuditChecks(tx, org, auditId),
        today: await today(tx, org),
        mayEdit: may(person.access, "records.edit", audit.siteId),
      }),
    };
  }

  return {
    documentationPlans(context, siteId) {
      return run("documentationPlans", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await onSite(tx, who, siteId, "view");
        if (!at.ok) return at;
        const backlog = await countBacklog(tx, org, at.siteId);
        const plans = await listDocumentationPlans(tx, org, at.siteId);
        return {
          ok: true,
          value: Object.freeze({
            plans: Object.freeze(plans.map((p) => planView(p, backlog.counts))),
            backlog,
            today: await today(tx, org),
            mayEdit: may(at.access, "records.edit", at.siteId),
          }),
        };
      });
    },

    saveDocumentationPlan(context, planId, input, options) {
      return run("saveDocumentationPlan", context, async (tx, who) => {
        const org = who.organizationId;
        if (!hasOnly(input, PLAN_KEYS)) return BAD_KEYS("plan", PLAN_KEYS);
        const checked = checkPlan(input as Readonly<Record<string, unknown>>);
        if (planId === null) {
          const at = await onSite(tx, who, options.siteId, "edit");
          if (!at.ok) return at;
          if (!checked.ok) return checked;
          const id = newRecordId();
          await insertDocumentationPlan(tx, org, at.siteId, id, checked.value, at.userId);
          return planNow(tx, org, id);
        }
        const at = await reach(tx, who, "plan", planId, "edit", (id) =>
          readDocumentationPlan(tx, org, id, { lock: true }),
        );
        if (!at.ok) return at;
        if (at.found.version !== options.expectedVersion) return STALE();
        if (!checked.ok) return checked;
        const { id, version } = at.found;
        if (!(await updateDocumentationPlan(tx, org, id, version, checked.value, at.userId))) {
          return STALE();
        }
        return planNow(tx, org, id);
      });
    },

    saveDocumentationProject(context, projectId, input, options) {
      return run("saveDocumentationProject", context, async (tx, who) => {
        const org = who.organizationId;
        if (!hasOnly(input, PROJECT_KEYS)) return BAD_KEYS("project", PROJECT_KEYS);
        const at = await reach(
          tx,
          who,
          projectId === null ? "plan" : "project",
          projectId === null ? options.planId : projectId,
          "edit",
          async (id) => {
            const planId = projectId === null ? id : await planOfProject(tx, org, id);
            return planId === undefined
              ? undefined
              : readDocumentationPlan(tx, org, planId, { lock: true });
          },
        );
        if (!at.ok) return at;
        const plan = at.found;
        const was = plan.projects.find((p) => p.id === projectId);
        if (projectId !== null) {
          if (was === undefined) return UNKNOWN("project");
          if (was.version !== options.expectedVersion) return STALE();
        } else if (plan.projects.length >= MAX_PLAN_PROJECTS) {
          return refusal(
            ["planId"],
            "too_many",
            `A plan holds at most ${String(MAX_PLAN_PROJECTS)} projects.`,
          );
        }
        if (plan.closed) {
          return refusal(["planId"], "closed", "This plan is closed: open it again first.");
        }
        const checked = checkProject(input as Readonly<Record<string, unknown>>);
        if (!checked.ok) return checked;
        const { ownerId, measure } = checked.value;
        if (
          ownerId !== null &&
          ownerId !== was?.ownerId &&
          !(await staffOf(tx, org, plan.siteId)).some((p) => p.userId === ownerId)
        ) {
          return refusal(
            ["ownerId"],
            "unknown_person",
            "Choose someone who may edit this site's records, or nobody.",
          );
        }
        // The count to come down from is the backlog on the day it was chosen.
        const startCount =
          measure === null
            ? 0
            : was?.measure === measure
              ? was.startCount
              : (await countBacklog(tx, org, plan.siteId)).counts[measure];
        const saved: ProjectFields & { startCount: number } = { ...checked.value, startCount };
        if (was === undefined) {
          await insertDocumentationProject(tx, org, plan.id, newRecordId(), saved, at.userId);
        } else if (
          !(await updateDocumentationProject(tx, org, was.id, was.version, saved, at.userId))
        ) {
          return STALE();
        }
        return planNow(tx, org, plan.id);
      });
    },

    documentationStaff(context, siteId) {
      return run("documentationStaff", context, async (tx, who) => {
        // Only those who choose someone are told who there is.
        const at = await onSite(tx, who, siteId, "edit");
        if (!at.ok) return at;
        return {
          ok: true,
          value: Object.freeze(await staffOf(tx, who.organizationId, at.siteId)),
        };
      });
    },

    collectionReviews(context, siteId) {
      return run("collectionReviews", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await onSite(tx, who, siteId, "view");
        if (!at.ok) return at;
        return {
          ok: true,
          value: Object.freeze({
            reviews: await listCollectionReviews(tx, org, at.siteId),
            today: await today(tx, org),
            mayEdit: may(at.access, "records.edit", at.siteId),
          }),
        };
      });
    },

    readCollectionReview(context, reviewId) {
      return run("readCollectionReview", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await reach(tx, who, "review", reviewId, "view", (id) =>
          readCollectionReview(tx, org, id),
        );
        return at.ok ? reviewNow(tx, org, at, at.found.id) : at;
      });
    },

    saveCollectionReview(context, reviewId, input, options) {
      return run("saveCollectionReview", context, async (tx, who) => {
        const org = who.organizationId;
        if (!hasOnly(input, REVIEW_KEYS)) return BAD_KEYS("review", REVIEW_KEYS);
        const finish = options.finish ?? false;
        if (typeof finish !== "boolean") {
          return refusal(["finish"], "invalid_choice", "finish is true or false.");
        }
        const checked = checkReview(input as Readonly<Record<string, unknown>>);
        if (reviewId === null) {
          const at = await onSite(tx, who, options.siteId, "edit");
          if (!at.ok) return at;
          if (finish) {
            return refusal(["finish"], "nothing_reviewed", "Review at least one record first.");
          }
          if (!checked.ok) return checked;
          const id = newRecordId();
          await insertCollectionReview(tx, org, at.siteId, id, checked.value, at.userId);
          return reviewNow(tx, org, at, id);
        }
        const at = await reach(tx, who, "review", reviewId, "edit", (id) =>
          readCollectionReview(tx, org, id, { lock: true }),
        );
        if (!at.ok) return at;
        const was = at.found;
        if (was.finishedOn !== null) return FINISHED("review");
        if (was.version !== options.expectedVersion) return STALE();
        if (!checked.ok) return checked;
        const reviewed = was.keep + was.conserve + was.deaccession;
        if (
          reviewed > 0 &&
          JSON.stringify(was.criteria.map((c) => [c.label, c.max])) !==
            JSON.stringify(checked.value.criteria.map((c) => [c.label, c.max]))
        ) {
          return refusal(
            ["criteria"],
            "in_use",
            "Records are already scored on these criteria: start another review to change them.",
          );
        }
        if (finish && reviewed === 0) {
          return refusal(["finish"], "nothing_reviewed", "Review at least one record first.");
        }
        const day = await today(tx, org);
        if (finish && checked.value.startsOn > day) {
          return refusal(["startsOn"], "in_future", "A review can't finish before it starts.");
        }
        const saved = await updateCollectionReview(
          tx,
          org,
          was.id,
          was.version,
          { ...checked.value, finishedOn: finish ? day : null },
          at.userId,
        );
        return saved ? reviewNow(tx, org, at, was.id) : STALE();
      });
    },

    addReviewResult(context, reviewId, input) {
      return run("addReviewResult", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await reach(tx, who, "review", reviewId, "edit", (id) =>
          readCollectionReview(tx, org, id, { lock: true }),
        );
        if (!at.ok) return at;
        if (at.found.finishedOn !== null) return FINISHED("review");
        if (!hasOnly(input, REVIEW_RESULT_KEYS)) return BAD_KEYS("result", REVIEW_RESULT_KEYS);
        const checked = checkReviewResult(
          input as Readonly<Record<string, unknown>>,
          at.found.criteria,
          await today(tx, org),
        );
        if (!checked.ok) return checked;
        if (!(await isOf(tx, org, checked.value.recordId, at.found.siteId))) {
          return UNKNOWN_RECORD();
        }
        await insertReviewResult(tx, org, at.found.id, newRecordId(), checked.value, at.userId);
        return reviewNow(tx, org, at, at.found.id);
      });
    },

    collectionAudits(context, siteId) {
      return run("collectionAudits", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await onSite(tx, who, siteId, "view");
        if (!at.ok) return at;
        return {
          ok: true,
          value: Object.freeze({
            audits: await listCollectionAudits(tx, org, at.siteId),
            today: await today(tx, org),
            mayEdit: may(at.access, "records.edit", at.siteId),
          }),
        };
      });
    },

    readCollectionAudit(context, auditId) {
      return run("readCollectionAudit", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await reach(tx, who, "audit", auditId, "view", (id) =>
          readCollectionAudit(tx, org, id),
        );
        return at.ok ? auditNow(tx, org, at, at.found.id) : at;
      });
    },

    startCollectionAudit(context, siteId, input) {
      return run("startCollectionAudit", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await onSite(tx, who, siteId, "edit");
        if (!at.ok) return at;
        const keys = ["title", "area", "scope", "sampleSize", "recordIds"];
        if (!hasOnly(input, keys)) return BAD_KEYS("audit", keys);
        const checked = checkAudit(input as Readonly<Record<string, unknown>>);
        const issues: Issue[] = checked.ok ? [] : [...checked.issues];
        const sampleSize = own(input, "sampleSize");
        const recordIds = own(input, "recordIds");
        const list = Array.isArray(recordIds) ? (recordIds as unknown[]) : undefined;
        if (recordIds === undefined) {
          if (
            typeof sampleSize !== "number" ||
            !Number.isInteger(sampleSize) ||
            sampleSize < 1 ||
            sampleSize > MAX_AUDIT_SAMPLE
          ) {
            issues.push(
              issue(
                ["sampleSize"],
                "invalid_number",
                `The sample is 1 to ${String(MAX_AUDIT_SAMPLE)} records.`,
              ),
            );
          }
        } else if (
          sampleSize !== undefined ||
          list === undefined ||
          list.length < 1 ||
          list.length > MAX_AUDIT_SAMPLE ||
          new Set(list).size !== list.length ||
          !list.every((id) => isRecordId(id))
        ) {
          issues.push(
            issue(
              ["recordIds"],
              "invalid_list",
              `Give a sample size, or 1 to ${String(MAX_AUDIT_SAMPLE)} different records.`,
            ),
          );
        }
        if (!checked.ok || issues.length > 0) return { ok: false, issues };
        const { area } = checked.value;
        const named = list as readonly string[] | undefined;
        const drawn = await drawAuditSample(
          tx,
          org,
          at.siteId,
          area,
          named === undefined ? (sampleSize as number) : named.length,
          named,
        );
        if (named !== undefined && drawn.recordIds.length !== named.length) {
          return refusal(
            ["recordIds"],
            "nothing_to_check",
            "One of these records isn't an object or unit of this site, or has nothing of this kind to check.",
          );
        }
        if (drawn.recordIds.length === 0) {
          return refusal(
            ["area"],
            "nothing_to_check",
            "No record at this site has anything of this kind to check yet.",
          );
        }
        const id = newRecordId();
        await insertCollectionAudit(
          tx,
          org,
          at.siteId,
          id,
          {
            ...checked.value,
            sample: named === undefined ? "random" : "chosen",
            sampledFrom: named === undefined ? drawn.from : null,
          },
          named ?? drawn.recordIds,
          at.userId,
        );
        return auditNow(tx, org, at, id);
      });
    },

    checkAuditRecord(context, auditId, recordId, input) {
      return run("checkAuditRecord", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await reach(tx, who, "audit", auditId, "edit", (id) =>
          readCollectionAudit(tx, org, id, { lock: true }),
        );
        if (!at.ok) return at;
        if (at.found.finishedOn !== null) return FINISHED("audit");
        if (!hasOnly(input, ["outcome", "finding"])) {
          return BAD_KEYS("check", ["outcome", "finding"]);
        }
        const outcome = own(input, "outcome");
        if (outcome !== "right" && outcome !== "discrepancy" && outcome !== "pending") {
          return refusal(["outcome"], "invalid_choice", "Say right, discrepancy or pending.");
        }
        const issues: Issue[] = [];
        const finding = documentationText(
          own(input, "finding"),
          "finding",
          "finding",
          { max: MAX_DOCUMENTATION_NOTE, required: outcome === "discrepancy" },
          issues,
        );
        if (outcome !== "discrepancy" && finding !== "") {
          issues.push(
            issue(["finding"], "not_allowed", "Only a discrepancy says what was found wrong."),
          );
        }
        if (issues.length > 0) return { ok: false, issues };
        const line = (await readAuditChecks(tx, org, at.found.id)).find(
          (c) => c.recordId === recordId,
        );
        if (line === undefined) return UNKNOWN_RECORD();
        if (line.fixedOn !== null) {
          return refusal(["recordId"], "fixed", "This was marked fixed: it is kept as it was.");
        }
        const doneBy = await auditedWorkBy(tx, org, line.recordId, at.found.area);
        if (!mayCheck(at.userId, doneBy)) {
          return refusal(
            ["recordId"],
            "own_work",
            "This is your own work, so someone else has to check it.",
          );
        }
        await saveAuditCheck(
          tx,
          org,
          at.found.id,
          line.recordId,
          { outcome, finding, doneBy },
          at.userId,
        );
        return auditNow(tx, org, at, at.found.id);
      });
    },

    fixAuditRecord(context, auditId, recordId, input) {
      return run("fixAuditRecord", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await reach(tx, who, "audit", auditId, "edit", (id) =>
          readCollectionAudit(tx, org, id, { lock: true }),
        );
        if (!at.ok) return at;
        if (!hasOnly(input, ["fixedOn", "fix"])) return BAD_KEYS("fix", ["fixedOn", "fix"]);
        const issues: Issue[] = [];
        const fix = documentationText(
          own(input, "fix"),
          "fix",
          "note on the fix",
          { max: MAX_DOCUMENTATION_NOTE },
          issues,
        );
        const fixedOn = own(input, "fixedOn");
        if (!isDocumentationDay(fixedOn) || fixedOn > (await today(tx, org))) {
          issues.push(
            issue(
              ["fixedOn"],
              "invalid_date",
              "The day it was fixed is today or earlier, written YYYY-MM-DD.",
            ),
          );
        }
        if (issues.length > 0) return { ok: false, issues };
        const saved =
          isRecordId(recordId) &&
          (await saveAuditFix(tx, org, at.found.id, recordId, fix, fixedOn as string, at.userId));
        if (!saved) {
          return refusal(
            ["recordId"],
            "nothing_to_fix",
            "This record has no discrepancy still to fix in this audit.",
          );
        }
        return auditNow(tx, org, at, at.found.id);
      });
    },

    finishCollectionAudit(context, auditId, input) {
      return run("finishCollectionAudit", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await reach(tx, who, "audit", auditId, "edit", (id) =>
          readCollectionAudit(tx, org, id, { lock: true }),
        );
        if (!at.ok) return at;
        if (!hasOnly(input, ["findings", "expectedVersion"])) {
          return BAD_KEYS("finish", ["findings", "expectedVersion"]);
        }
        if (at.found.finishedOn !== null) return FINISHED("audit");
        if (at.found.version !== own(input, "expectedVersion")) return STALE();
        const issues: Issue[] = [];
        const findings = documentationText(
          own(input, "findings"),
          "findings",
          "findings",
          { max: MAX_DOCUMENTATION_TEXT },
          issues,
        );
        if (issues.length > 0) return { ok: false, issues };
        if (at.found.pending > 0) {
          return refusal(
            ["id"],
            "not_checked",
            `${String(at.found.pending)} of the records are still to be checked.`,
          );
        }
        const saved = await finishCollectionAudit(
          tx,
          org,
          at.found.id,
          at.found.version,
          findings,
          await today(tx, org),
          at.userId,
        );
        return saved ? auditNow(tx, org, at, at.found.id) : STALE();
      });
    },
  };
}
