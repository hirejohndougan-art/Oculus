/**
 * Public submissions: what visitors send through a site's forms (T-088h1,
 * D-173).
 *
 * - **Taking one** (`receivePublicSubmission`) is for the public host only:
 *   its context's actor must be `PUBLIC_FORM_ACTOR` (a `system:` job, no
 *   person). The site must be the organization's, the page must be one of
 *   the site's **live** pages (never a draft) holding a form, and the
 *   answers must pass core's check for that form's kind. At most
 *   `MAX_SUBMISSIONS_PER_SITE_PER_DAY` are taken for a site in any 24
 *   hours (counted under the site's submission lock, so two at once can't
 *   both pass); past it, `too_many_submissions`. The public host adds its
 *   own per-address limits, token, timing and honeypot (T-088h2). The reply
 *   says only that it was taken: never another submission, never a count.
 * - **Reading and marking** are for the site's managers and system managers
 *   (`site.settings` on the site, as its design, D-025, D-135): a site out
 *   of reach answers as a missing one. Each submission is checked by core
 *   again when read; a stored one core refuses is listed as unreadable,
 *   never shown as it is. Marking sets new, read or archived, naming who.
 */
import {
  isFormKind,
  isRecordId,
  isSiteId,
  issue,
  newRecordId,
  permits,
  validateFormAnswers,
  type Access,
  type FormAnswers,
  type FormKind,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  countRecentSubmissions,
  insertSubmission,
  spendFormSeal,
  isSubmissionStatus,
  listSubmissions,
  lockSiteSubmissions,
  readSubmission,
  setSubmissionStatus,
  siteOfOrganization,
  submissionsWithRecords,
  type Queryable,
  type StoredSubmission,
  type SubmissionStatus,
} from "@oculus/db";
import { readAccess } from "./access.js";
import { own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The actor the public host takes submissions as. */
export const PUBLIC_FORM_ACTOR = "system:public-form";
/** The most submissions a site takes in any 24 hours, all its forms together. */
export const MAX_SUBMISSIONS_PER_SITE_PER_DAY = 200;
/** The most submissions listed at once. */
export const MAX_SUBMISSIONS_LISTED = 100;

/** What a submission is, as staff see it. */
export interface SubmissionView {
  readonly id: string;
  readonly pageId: string;
  readonly kind: FormKind;
  /** `undefined` when the stored answers no longer pass core's check. */
  readonly answers: FormAnswers | undefined;
  readonly receivedAt: string;
  readonly status: SubmissionStatus;
  readonly statusChangedAt: string | null;
}

export interface SubmissionList {
  /** Each with whether a record was made from it (S-1756). */
  readonly submissions: readonly (SubmissionView & { readonly hasRecords: boolean })[];
  /** Pass as `before` for the next ones; `null` when there are no more. */
  readonly next: { readonly receivedAt: string; readonly id: string } | null;
}

export interface SubmissionOperations {
  /**
   * Takes what a visitor sent through the form on one of the site's live
   * pages (the public host only, as `PUBLIC_FORM_ACTOR`). `sealNonce`, the
   * form's seal's nonce, is spent in the same transaction (S-399, D-400):
   * a seal spent already is refused as `seal_spent`, storing nothing. It is
   * required (S-413): without one the post is `invalid_seal`.
   */
  receivePublicSubmission(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
    answers: unknown,
    sealNonce: unknown,
  ): Promise<ServiceResult<{ readonly id: string; readonly receivedAt: string }>>;
  /** The site's submissions, newest first, for its managers. */
  listPublicSubmissions(
    context: unknown,
    siteId: unknown,
    options?: { readonly status?: unknown; readonly before?: unknown; readonly limit?: unknown },
  ): Promise<ServiceResult<SubmissionList>>;
  /** One of the site's submissions, for its managers. */
  readPublicSubmission(
    context: unknown,
    siteId: unknown,
    submissionId: unknown,
  ): Promise<ServiceResult<SubmissionView>>;
  /** Marks one new, read or archived. */
  markPublicSubmission(
    context: unknown,
    siteId: unknown,
    submissionId: unknown,
    status: unknown,
  ): Promise<ServiceResult<SubmissionView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_FORM = (): ServiceRefusal =>
  refusal(["pageId"], "unknown_form", "There is no such form on this site.");
const UNKNOWN_SUBMISSION = (): ServiceRefusal =>
  refusal(["submissionId"], "unknown_submission", "There is no such submission here.");

function view(row: StoredSubmission): SubmissionView | undefined {
  if (!isFormKind(row.kind) || !isSubmissionStatus(row.status)) return undefined;
  const answers = validateFormAnswers(row.kind, row.answers);
  return Object.freeze({
    id: row.id,
    pageId: row.pageId,
    kind: row.kind,
    answers: answers.ok ? answers.value : undefined,
    receivedAt: row.receivedAt,
    status: row.status,
    statusChangedAt: row.statusChangedAt,
  });
}

/** A listing's time as the store gives it (UTC, microseconds), or `undefined`. */
function cursorTime(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)) {
    return undefined;
  }
  return Number.isFinite(Date.parse(value)) ? value : undefined;
}

export function submissionOperations(run: Runner, clock: () => Date): SubmissionOperations {
  /** The site, if it is the organization's and the person may manage it. */
  async function managed(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId; access: Access; userId: UserId } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    // One the person can't manage answers like a missing one.
    if (!permits(access.value, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId, access: access.value, userId: access.userId };
  }

  return {
    receivePublicSubmission(context, siteId, pageId, answers, sealNonce) {
      return run("receivePublicSubmission", context, async (tx, who) => {
        if (who.actor !== PUBLIC_FORM_ACTOR) {
          return refusal(
            ["context", "actor"],
            "not_permitted",
            "Only the public site takes what visitors send.",
          );
        }
        if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
          return UNKNOWN_SITE();
        }
        if (!isRecordId(pageId)) return UNKNOWN_FORM();
        // Loaded on demand: only a sent form needs them (S-551).
        const { pageForm, validateSitePage } = await import("@oculus/core/site-checks");
        const { readSiteParts } = await import("@oculus/db/on-demand");
        const [live] = await readSiteParts(tx, who.organizationId, siteId, [pageId], true);
        const page = live?.kind === "page" ? validateSitePage(live.document) : undefined;
        const form = page?.ok === true ? pageForm(page.value) : undefined;
        if (form === undefined) return UNKNOWN_FORM();
        const checked = validateFormAnswers(form.kind, answers);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        await lockSiteSubmissions(tx, who.organizationId, siteId);
        const since = new Date(clock().getTime() - 24 * 60 * 60 * 1000);
        const recent = await countRecentSubmissions(tx, who.organizationId, siteId, since);
        if (recent >= MAX_SUBMISSIONS_PER_SITE_PER_DAY) {
          return refusal(
            [],
            "too_many_submissions",
            "This site has taken as many messages as it can for today. Please try again tomorrow.",
          );
        }
        // The seal, spent with what it carried (S-399, D-400): a second post of
        // it, from this process or another, stores nothing.
        // Required (S-413, from D-400's review): no post is stored unsealed.
        if (typeof sealNonce !== "string" || !/^[0-9a-f]{32}$/.test(sealNonce)) {
          return refusal(["seal"], "invalid_seal", "This form's seal isn't one.");
        }
        if (!(await spendFormSeal(tx, who.organizationId, "site_form", sealNonce))) {
          return refusal(["seal"], "seal_spent", "This form has been sent already.");
        }
        const id = newRecordId();
        const done = await insertSubmission(tx, {
          id,
          organizationId: who.organizationId,
          siteId,
          pageId,
          kind: form.kind,
          answers: checked.value,
        });
        return { ok: true, value: Object.freeze({ id, receivedAt: done.receivedAt }) };
      });
    },

    listPublicSubmissions(context, siteId, options) {
      return run("listPublicSubmissions", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        const status = own(options, "status");
        if (status !== undefined && !isSubmissionStatus(status)) {
          return refusal(["status"], "invalid_status", "A status is new, read or archived.");
        }
        const rawLimit = own(options, "limit");
        const limit =
          rawLimit === undefined
            ? 50
            : typeof rawLimit === "number" &&
                Number.isSafeInteger(rawLimit) &&
                rawLimit >= 1 &&
                rawLimit <= MAX_SUBMISSIONS_LISTED
              ? rawLimit
              : undefined;
        if (limit === undefined) {
          return refusal(
            ["limit"],
            "invalid_limit",
            `List 1 to ${String(MAX_SUBMISSIONS_LISTED)} at a time.`,
          );
        }
        const before = own(options, "before");
        let cursor: { receivedAt: string; id: string } | undefined;
        if (before !== undefined) {
          const at = cursorTime(own(before, "receivedAt"));
          const id = own(before, "id");
          if (at === undefined || !isRecordId(id)) {
            return refusal(["before"], "invalid_cursor", "This isn't where a list goes on from.");
          }
          cursor = { receivedAt: at, id };
        }
        const rows = await listSubmissions(tx, who.organizationId, site.siteId, {
          ...(status === undefined ? {} : { status }),
          ...(cursor === undefined ? {} : { before: cursor }),
          limit: limit + 1,
        });
        const shown = rows.slice(0, limit);
        const made = await submissionsWithRecords(
          tx,
          who.organizationId,
          shown.map((row) => row.id),
        );
        const submissions = shown.flatMap((row) => {
          const v = view(row);
          return v === undefined ? [] : [Object.freeze({ ...v, hasRecords: made.has(row.id) })];
        });
        const last = shown.at(-1);
        return {
          ok: true,
          value: Object.freeze({
            submissions: Object.freeze(submissions),
            next:
              rows.length > limit && last !== undefined
                ? Object.freeze({ receivedAt: last.receivedAt, id: last.id })
                : null,
          }),
        };
      });
    },

    readPublicSubmission(context, siteId, submissionId) {
      return run("readPublicSubmission", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (!isRecordId(submissionId)) return UNKNOWN_SUBMISSION();
        const row = await readSubmission(tx, who.organizationId, site.siteId, submissionId);
        const v = row === undefined ? undefined : view(row);
        if (v === undefined) return UNKNOWN_SUBMISSION();
        return { ok: true, value: v };
      });
    },

    markPublicSubmission(context, siteId, submissionId, status) {
      return run("markPublicSubmission", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (!isSubmissionStatus(status)) {
          return refusal(["status"], "invalid_status", "A status is new, read or archived.");
        }
        if (!isRecordId(submissionId)) return UNKNOWN_SUBMISSION();
        const row = await readSubmission(tx, who.organizationId, site.siteId, submissionId, {
          lock: true,
        });
        if (row === undefined) return UNKNOWN_SUBMISSION();
        const changed = await setSubmissionStatus(
          tx,
          who.organizationId,
          site.siteId,
          submissionId,
          status,
          site.userId,
        );
        const v = changed === undefined ? undefined : view(changed);
        if (v === undefined) return UNKNOWN_SUBMISSION();
        return { ok: true, value: v };
      });
    },
  };
}
