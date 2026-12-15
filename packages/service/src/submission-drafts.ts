/**
 * A public submission becomes a draft record (T-165, D-505; storage:
 * migration 0555), as Omeka's Collecting module does.
 *
 * **Who.** A site's managers (`site.settings` there, who read its
 * submissions), working in that site, and only when they may also make
 * records there: the record is made by `createRecord`'s own work, every
 * check of it included, as a draft (never published: the usual review
 * follows).
 *
 * **What.** `{ kind, level?, templateKey, title?, fields }`: `fields` maps
 * a template field's key to one of the submission's answers (by its key).
 * Only a single text, long text, email or phone field takes an answer. The
 * submitter's name, email address and phone number go only into a field
 * that is staff-only: never a public one. The title is given, or the first
 * line of what the submission offers or asks (`items`, `topic` or
 * `message`), at most 200 characters, never the submitter's name. The
 * submission is noted as the record's source (`submission_records`); its
 * contact details stay in the submission. Forms carry no files (D-173), so
 * none are attached.
 */
import {
  isRecordId,
  isSiteId,
  issue,
  permits,
  validateFormAnswers,
  isFormKind,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  insertSubmissionRecord,
  listSubmissionRecords,
  readSubmission,
  readTemplate,
  siteOfOrganization,
  type Queryable,
} from "@oculus/db";
import { readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { SavedRecord, ServiceRefusal, ServiceResult } from "./service.js";

/** The answers that say who sent it: only ever into a staff-only field. */
export const CONTACT_ANSWERS: ReadonlySet<string> = new Set(["name", "email", "phone"]);
/** The answers a title is taken from, in order, when none is given. */
const TITLE_ANSWERS = ["items", "topic", "message"] as const;
/** The field kinds an answer may go into. */
const ANSWER_FIELD_KINDS: ReadonlySet<string> = new Set(["text", "long_text", "email", "phone"]);
/** The record kinds a submission may become. */
const DRAFT_KINDS = ["object", "archival_unit", "event"] as const;

export interface SubmissionDraft {
  readonly recordId: string;
  readonly version: number;
}

export interface SubmissionDraftOperations {
  /** Makes a draft record from one of the site's submissions. */
  draftFromSubmission(
    context: unknown,
    siteId: unknown,
    submissionId: unknown,
    request: unknown,
  ): Promise<ServiceResult<SubmissionDraft>>;
  /** The records made from one of the site's submissions. */
  submissionRecords(
    context: unknown,
    siteId: unknown,
    submissionId: unknown,
  ): Promise<ServiceResult<readonly { readonly recordId: string; readonly madeAt: string }[]>>;
}

/** Makes a record by `createRecord`'s work in the caller's transaction. */
export type CreateInTransaction = (
  tx: Queryable,
  who: { organizationId: OrganizationId; actor: string },
  draft: Record<string, unknown>,
  reason: string,
) => Promise<ServiceResult<SavedRecord>>;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_SUBMISSION = (): ServiceRefusal =>
  refusal(["submissionId"], "unknown_submission", "There is no such submission here.");

/** The first non-blank line of a text, at most 200 characters. */
function firstLine(text: string): string {
  const line =
    text
      .split("\n")
      .map((l) => l.replace(/\s+/gu, " ").trim())
      .find((l) => l !== "") ?? "";
  const points = Array.from(line);
  return points.length <= 200 ? line : `${points.slice(0, 199).join("").trimEnd()}…`;
}

export function submissionDraftOperations(
  run: Runner,
  create: CreateInTransaction,
): SubmissionDraftOperations {
  async function managed(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId; userId: UserId } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    if (!permits(access.value, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId, userId: access.userId };
  }

  return {
    draftFromSubmission(context, siteId, submissionId, request) {
      return run("draftFromSubmission", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        // The record joins the site the person works in (D-074): the submission's.
        if ((who as { siteId?: unknown }).siteId !== site.siteId) {
          return refusal(
            ["siteId"],
            "wrong_site",
            "Make it while working in the site the submission came to.",
          );
        }
        if (!isRecordId(submissionId)) return UNKNOWN_SUBMISSION();
        const stored = await readSubmission(tx, who.organizationId, site.siteId, submissionId, {
          lock: true,
        });
        if (stored === undefined || !isFormKind(stored.kind)) return UNKNOWN_SUBMISSION();
        const answers = validateFormAnswers(stored.kind, stored.answers);
        if (!answers.ok) {
          return refusal(
            ["submissionId"],
            "unreadable_submission",
            "This submission can't be read, so nothing is made from it.",
          );
        }
        if (!hasOnly(request, ["kind", "level", "templateKey", "title", "fields"])) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { kind, level, templateKey, title, fields }.",
          );
        }
        const kind = own(request, "kind");
        if (typeof kind !== "string" || !(DRAFT_KINDS as readonly string[]).includes(kind)) {
          return refusal(
            ["kind"],
            "invalid_kind",
            "It becomes an object, an archival unit or an event.",
          );
        }
        const templateKey = own(request, "templateKey");
        const template =
          typeof templateKey === "string"
            ? await readTemplate(tx, who.organizationId, templateKey)
            : undefined;
        if (!template?.ok) {
          return refusal(["templateKey"], "unknown_template", "There is no such template.");
        }
        const map = own(request, "fields") ?? {};
        if (typeof map !== "object" || Array.isArray(map)) {
          return refusal(
            ["fields"],
            "invalid_fields",
            "Fields map a field's key to an answer's key.",
          );
        }
        const given: Readonly<Record<string, string>> = answers.value;
        const fields: Record<string, string> = {};
        for (const [fieldKey, answerKey] of Object.entries(map as Record<string, unknown>)) {
          const field = template.value.template.fields.find((f) => f.key === fieldKey);
          if (field === undefined || !ANSWER_FIELD_KINDS.has(field.kind) || field.repeatable) {
            return refusal(
              ["fields", fieldKey],
              "unknown_field",
              "Only a single text, long text, email or phone field of the template takes an answer.",
            );
          }
          if (typeof answerKey !== "string" || !Object.hasOwn(given, answerKey)) {
            return refusal(
              ["fields", fieldKey],
              "unknown_answer",
              "The submission has no such answer.",
            );
          }
          if (CONTACT_ANSWERS.has(answerKey) && field.visibility !== "staff") {
            return refusal(
              ["fields", fieldKey],
              "contact_public",
              "Who sent it (their name, email address and phone number) goes only into a staff-only field.",
            );
          }
          const value = given[answerKey];
          if (value !== undefined) fields[fieldKey] = value;
        }
        const rawTitle = own(request, "title");
        let title: string;
        if (rawTitle === undefined || rawTitle === null || rawTitle === "") {
          const from = TITLE_ANSWERS.map((k) => given[k]).find((v) => v !== undefined);
          title = from === undefined ? "" : firstLine(from);
          if (title === "") {
            return refusal(["title"], "title_needed", "Give the new record a title.");
          }
        } else if (typeof rawTitle === "string") {
          title = rawTitle.trim();
        } else {
          return refusal(["title"], "invalid_title", "A title is text.");
        }
        const draft: Record<string, unknown> = { kind, title, templateKey, fields };
        if (kind === "archival_unit") draft.level = own(request, "level") ?? "item";
        else if (own(request, "level") !== undefined) {
          return refusal(["level"], "invalid_level", "Only an archival unit has a level.");
        }
        const made = await create(tx, who, draft, "From a public submission");
        if (!made.ok) return made;
        await insertSubmissionRecord(
          tx,
          who.organizationId,
          submissionId,
          made.value.record.id,
          site.userId,
        );
        return {
          ok: true,
          value: Object.freeze({ recordId: made.value.record.id, version: made.value.version }),
        };
      });
    },

    submissionRecords(context, siteId, submissionId) {
      return run("submissionRecords", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (!isRecordId(submissionId)) return UNKNOWN_SUBMISSION();
        const stored = await readSubmission(tx, who.organizationId, site.siteId, submissionId);
        if (stored === undefined) return UNKNOWN_SUBMISSION();
        return {
          ok: true,
          value: await listSubmissionRecords(tx, who.organizationId, submissionId),
        };
      });
    },
  };
}
