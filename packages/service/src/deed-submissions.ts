/**
 * Signed deed forms through the service (T-067b, D-151, on D-150; core:
 * deed-submissions.ts; storage: migration 0089).
 *
 * **Taking a form** (`submitDeedForm`) is the public form's (T-067c), run
 * as the job `system:deed-form`, never by a signed-in person: the template
 * must be approved and offered on the site (itself or a member of its
 * family, D-146), its approved version is the one checked and stored, the
 * answers pass core's `validateDeedAnswers`, and the record keeps D-150's
 * proof: the merge fields as filled in, the consent wording agreed to, the
 * database's time, the client address and user agent, and the digest. The
 * reply holds only the submission's ID, digest and time: nothing a donor
 * typed is echoed by the service.
 *
 * **Staff** with `donors.view` (a whole-catalog grant on any site, as
 * accessions, D-114) list and read submissions; with `donors.edit` they
 * review each once: `reviewed` with the accession it belongs to, or
 * `rejected`. Answers linked to accession fields (D-139) are shown to staff
 * with the submission; nothing is written into an accession or an agent
 * record here. Another organization's submission answers like a missing one.
 */
import {
  ROLE_PERMISSIONS,
  deedSubmissionDigest,
  issue,
  newRecordId,
  validateDeedAnswers,
  validateDeedTemplate,
  type Access,
  type DeedAnswers,
  type DeedTemplate,
  type OrganizationId,
  type RolePermission,
  type UserId,
} from "@oculus/core";
import {
  accessionOfOrganization,
  deedSigningTime,
  insertDeedSubmission,
  listDeedSubmissions,
  readDeedFormSource,
  readDeedSubmission,
  readDeedTemplateVersion,
  reviewDeedSubmissionRow,
  type DeedSubmissionState,
  type Queryable,
} from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { signedDeedPdf } from "./signed-deed-pdf.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceContext, ServiceRefusal, ServiceResult } from "./service.js";
import type { FileStore } from "./file-store.js";
import type { FileOperations } from "./files.js";

/** The job the public deed form runs as (D-063's `system:` actors). */
export const DEED_FORM_ACTOR = "system:deed-form";

export interface DeedSubmissionSummary {
  readonly id: string;
  readonly siteId: string;
  readonly templateId: string;
  readonly templateVersion: number;
  readonly signedAt: string;
  readonly state: DeedSubmissionState;
  readonly accessionId: string | null;
  /** The donor's name as they gave it (the answer linked to donor.name). */
  readonly donorName: string;
}

export interface DeedSubmissionView extends DeedSubmissionSummary {
  readonly template: DeedTemplate | null;
  readonly merged: Readonly<Record<string, string>>;
  readonly answers: DeedAnswers;
  readonly consentText: string;
  readonly clientAddress: string | null;
  readonly userAgent: string | null;
  readonly digest: string;
  /** The digest worked out again from what is stored: false means the record was changed. */
  readonly digestMatches: boolean;
  /** Answers linked to accession and donor fields (D-139), for staff to apply after review. */
  readonly linked: Readonly<Record<string, unknown>>;
}

/**
 * What became of filing the signed PDF on the accession (T-067f1, D-157):
 * the accession file it is (`created` false when the same PDF was there
 * already), or the code that stopped it (`files_unavailable`,
 * `quota_exceeded`, `digest_mismatch` and the like). The review stands
 * either way; `fileSignedDeed` tries again.
 */
export type SignedDeedFiling =
  | { readonly ok: true; readonly fileId: string; readonly created: boolean }
  | { readonly ok: false; readonly code: string };

/** A review's reply: the form, and for `reviewed` what became of filing its PDF. */
export interface ReviewedDeedSubmission extends DeedSubmissionView {
  readonly filing?: SignedDeedFiling;
}

/** The file store and the accession file steps filing uses (files.ts's). */
export interface DeedFiling {
  readonly store: FileStore | undefined;
  readonly mayAttach: FileOperations["mayAttachAccessionFile"];
  readonly attach: FileOperations["attachAccessionFile"];
}

/** What the public form page shows (T-067c1): the approved wording, and the names it fills in. */
export interface DeedFormView {
  readonly templateId: string;
  readonly approvedVersion: number;
  readonly template: DeedTemplate;
  readonly organizationName: string;
  readonly siteName: string;
}

export interface DeedSubmissionOperations {
  /**
   * The form a site offers, for its public page (as `system:deed-form`): the
   * approved version of an approved, offered, online template; anything
   * else `unknown_deed_template`, like a missing one (D-133).
   */
  deedFormForSite(
    context: unknown,
    siteId: unknown,
    templateId: unknown,
  ): Promise<ServiceResult<DeedFormView>>;
  /** The public form's submit (as `system:deed-form`). */
  submitDeedForm(
    context: unknown,
    input: unknown,
  ): Promise<
    ServiceResult<{ readonly id: string; readonly digest: string; readonly signedAt: string }>
  >;
  listDeedSubmissions(context: unknown): Promise<ServiceResult<readonly DeedSubmissionSummary[]>>;
  readDeedSubmission(
    context: unknown,
    submissionId: unknown,
  ): Promise<ServiceResult<DeedSubmissionView>>;
  /**
   * The fixed PDF of what was signed (T-067e, D-154), for staff; refused
   * (`digest_mismatch`) for a record that no longer matches its digest.
   */
  readSignedDeedPdf(
    context: unknown,
    submissionId: unknown,
  ): Promise<
    ServiceResult<{ readonly pdf: Uint8Array; readonly fileName: string; readonly digest: string }>
  >;
  /**
   * `{ state: "reviewed", accessionId }` or `{ state: "rejected" }`, once.
   * A `reviewed` form's signed PDF is then filed on the accession
   * (`fileSignedDeed`), and the reply says how that went (`filing`).
   */
  reviewDeedSubmission(
    context: unknown,
    submissionId: unknown,
    review: unknown,
  ): Promise<ServiceResult<ReviewedDeedSubmission>>;
  /**
   * Files a reviewed form's signed PDF on its accession as an accession file
   * (T-067f1, D-157): through the file store, scanned and in the change log
   * like an uploaded deed scan (T-066a). `donors.edit`. The PDF is the same
   * bytes each time, so asking again keeps the one file (`created: false`).
   */
  fileSignedDeed(
    context: unknown,
    submissionId: unknown,
  ): Promise<
    ServiceResult<{
      readonly fileId: string;
      readonly created: boolean;
      readonly accessionId: string;
    }>
  >;
  /**
   * The donor's copy of a form just taken (T-067f4b, D-157), for the public
   * form's job only (`system:deed-form`): the address the donor gave (the
   * answer linked to `donor.email`, as typed), the organization's name as
   * printed, and the fixed PDF. `null` when the donor gave no address.
   */
  deedCopyForDonor(
    context: unknown,
    submissionId: unknown,
  ): Promise<ServiceResult<DonorDeedCopy | null>>;
}

/** What the donor's emailed copy is made from (T-067f4b). */
export interface DonorDeedCopy {
  readonly email: string;
  readonly organizationName: string;
  readonly signedAt: string;
  readonly digest: string;
  readonly fileName: string;
  readonly pdf: Uint8Array;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN = (): Refusal =>
  refusal(["submissionId"], "unknown_deed_submission", "There is no such signed form here.");
const NOT_OFFERED = (): Refusal =>
  refusal(["templateId"], "unknown_deed_template", "This form isn't offered here.");

function holdsSomewhere(access: Access, permission: RolePermission): boolean {
  if (access.systemManager) return true;
  return access.grants.some(
    (g) =>
      g.scope === null &&
      ((ROLE_PERMISSIONS[g.role] as readonly RolePermission[] | undefined)?.includes(permission) ??
        false),
  );
}

/** `{{field}}`s filled from `merged` (unknown or empty ones as nothing). */
export function fillMergeFields(text: string, merged: Readonly<Record<string, string>>): string {
  return text.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_m, field: string) => merged[field] ?? "");
}

/** The answers to blocks linked to an accession or donor field, by field. */
function linkedAnswers(template: DeedTemplate, answers: DeedAnswers): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const block of template.sections.flatMap((s) => s.blocks)) {
    if (block.linkTo !== undefined && answers[block.id] !== undefined)
      out[block.linkTo] = answers[block.id];
  }
  return out;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** One PDF as the stream the file store receives. */
async function* bytesOf(pdf: Uint8Array): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield pdf;
}

const RECEIVE_REFUSALS: Readonly<Record<string, string>> = {
  file_too_large: "The signed PDF is larger than the server takes.",
  empty_file: "The signed PDF came out empty.",
  quota_exceeded: "The organization's file space is full.",
  disk_full: "The server's disk is too full to keep the signed PDF.",
};

export function deedSubmissionOperations(
  run: Runner,
  filing?: DeedFiling,
): DeedSubmissionOperations {
  async function staff(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    permission: RolePermission,
  ): Promise<{ ok: true; userId: UserId } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!holdsSomewhere(access.value, permission)) return NOT_PERMITTED();
    return { ok: true, userId: access.userId };
  }

  async function view(
    tx: Queryable,
    org: OrganizationId,
    id: string,
  ): Promise<{ ok: true; value: DeedSubmissionView } | Refusal> {
    const row = await readDeedSubmission(tx, org, id);
    if (row === undefined) return UNKNOWN();
    const checked = validateDeedTemplate(
      await readDeedTemplateVersion(tx, org, row.templateId, row.templateVersion),
    );
    const template = checked.ok ? checked.value : null;
    const merged = (row.merged ?? {}) as Record<string, string>;
    const answers = (row.answers ?? {}) as DeedAnswers;
    const digestMatches =
      template !== null &&
      deedSubmissionDigest({
        organizationId: org,
        templateId: row.templateId,
        templateVersion: row.templateVersion,
        template,
        merged,
        answers,
        consentText: row.consentText,
        signedAt: row.signedAt,
      }) === row.digest;
    return {
      ok: true,
      value: Object.freeze({
        id: row.id,
        siteId: row.siteId,
        templateId: row.templateId,
        templateVersion: row.templateVersion,
        signedAt: row.signedAt,
        state: row.state,
        accessionId: row.accessionId,
        donorName: textOf(merged["donor.name"]),
        template,
        merged,
        answers,
        consentText: row.consentText,
        clientAddress: row.clientAddress,
        userAgent: row.userAgent,
        digest: row.digest,
        digestMatches,
        linked: template === null ? {} : linkedAnswers(template, answers),
      }),
    };
  }

  /** The fixed PDF of a form whose record still matches its digest (T-067e, D-154). */
  async function pdfOf(v: DeedSubmissionView): Promise<
    | {
        ok: true;
        value: { readonly pdf: Uint8Array; readonly fileName: string; readonly digest: string };
      }
    | Refusal
  > {
    if (v.template === null || !v.digestMatches) {
      return refusal(
        ["submissionId"],
        "digest_mismatch",
        "This signed form no longer matches what was signed, so no copy is made of it.",
      );
    }
    const made = await signedDeedPdf({ ...v, template: v.template });
    return {
      ok: true,
      value: Object.freeze({
        pdf: made.pdf,
        fileName: `signed-deed-${v.signedAt.slice(0, 10)}-${v.id.slice(0, 8)}.pdf`,
        digest: v.digest,
      }),
    };
  }

  const operations: DeedSubmissionOperations = {
    deedFormForSite(context, siteId, templateId) {
      return run("deedFormForSite", context, async (tx, who) => {
        if (who.actor !== DEED_FORM_ACTOR) return NOT_PERMITTED();
        if (typeof siteId !== "string" || typeof templateId !== "string") return NOT_OFFERED();
        const source = await readDeedFormSource(
          tx,
          who.organizationId,
          siteId as never,
          templateId,
        );
        if (source === undefined) return NOT_OFFERED();
        const template = validateDeedTemplate(source.definition);
        // A paper-only form, or one core no longer accepts, isn't offered online.
        if (!template.ok || template.value.paperOnly === true) return NOT_OFFERED();
        return {
          ok: true,
          value: Object.freeze({
            templateId: source.templateId,
            approvedVersion: source.approvedVersion,
            template: template.value,
            organizationName: source.organizationName,
            siteName: source.siteName,
          }),
        };
      });
    },

    submitDeedForm(context, input) {
      return run("submitDeedForm", context, async (tx, who) => {
        if (who.actor !== DEED_FORM_ACTOR) return NOT_PERMITTED();
        if (!hasOnly(input, ["siteId", "templateId", "answers", "clientAddress", "userAgent"])) {
          return refusal([], "invalid_request", "A form is { siteId, templateId, answers }.");
        }
        const siteId = own(input, "siteId");
        const templateId = own(input, "templateId");
        if (typeof siteId !== "string" || typeof templateId !== "string") return NOT_OFFERED();
        const source = await readDeedFormSource(
          tx,
          who.organizationId,
          siteId as never,
          templateId,
        );
        if (source === undefined) return NOT_OFFERED();
        const template = validateDeedTemplate(source.definition);
        if (!template.ok) return NOT_OFFERED();
        if (template.value.paperOnly === true) {
          return refusal(["templateId"], "paper_only", "This form is for signing on paper.");
        }
        const answers = validateDeedAnswers(template.value, own(input, "answers"));
        if (!answers.ok) {
          return {
            ok: false,
            issues: answers.issues.map((i) => issue(["answers", ...i.path], i.code, i.message)),
          };
        }
        const signedAt = await deedSigningTime(tx);
        const linked = linkedAnswers(template.value, answers.value);
        const merged: Record<string, string> = {
          "organization.name": source.organizationName,
          "site.name": source.siteName,
          today: signedAt.slice(0, 10),
          "gift.date": signedAt.slice(0, 10),
          "donor.name": textOf(linked["donor.name"]),
          "donor.address": textOf(linked["donor.address"]),
          "donor.email": textOf(linked["donor.email"]),
          "donor.phone": textOf(linked["donor.phone"]),
        };
        const consent = template.value.sections
          .flatMap((s) => s.blocks)
          .find((b) => b.type === "agreement" && b.clause === "electronic-signature-consent");
        if (consent?.text === undefined) {
          return refusal(
            ["templateId"],
            "no_signature_consent",
            "This form can't be signed online.",
          );
        }
        const consentText = fillMergeFields(consent.text, merged);
        const address = own(input, "clientAddress");
        const agent = own(input, "userAgent");
        const id = newRecordId();
        const content = {
          organizationId: who.organizationId,
          templateId,
          templateVersion: source.approvedVersion,
          template: template.value,
          merged,
          answers: answers.value,
          consentText,
          signedAt,
        };
        const digest = deedSubmissionDigest(content);
        await insertDeedSubmission(tx, who.organizationId, {
          id,
          siteId,
          templateId,
          templateVersion: source.approvedVersion,
          merged,
          answers: answers.value,
          consentText,
          signedAt,
          clientAddress: typeof address === "string" ? address.slice(0, 64) : null,
          userAgent: typeof agent === "string" ? agent.slice(0, 500) : null,
          digest,
        });
        return { ok: true, value: Object.freeze({ id, digest, signedAt }) };
      });
    },

    listDeedSubmissions(context) {
      return run("listDeedSubmissions", context, async (tx, who) => {
        const may = await staff(tx, who, "donors.view");
        if (!may.ok) return may;
        const rows = await listDeedSubmissions(tx, who.organizationId);
        return {
          ok: true,
          value: Object.freeze(
            rows.map((r) =>
              Object.freeze({
                id: r.id,
                siteId: r.siteId,
                templateId: r.templateId,
                templateVersion: r.templateVersion,
                signedAt: r.signedAt,
                state: r.state,
                accessionId: r.accessionId,
                donorName: textOf((r.merged as Record<string, unknown> | null)?.["donor.name"]),
              }),
            ),
          ),
        };
      });
    },

    readDeedSubmission(context, submissionId) {
      return run("readDeedSubmission", context, async (tx, who) => {
        const may = await staff(tx, who, "donors.view");
        if (!may.ok) return may;
        if (typeof submissionId !== "string") return UNKNOWN();
        return view(tx, who.organizationId, submissionId);
      });
    },

    readSignedDeedPdf(context, submissionId) {
      return run("readSignedDeedPdf", context, async (tx, who) => {
        const may = await staff(tx, who, "donors.view");
        if (!may.ok) return may;
        if (typeof submissionId !== "string") return UNKNOWN();
        const read = await view(tx, who.organizationId, submissionId);
        if (!read.ok) return read;
        return pdfOf(read.value);
      });
    },

    deedCopyForDonor(context, submissionId) {
      return run("deedCopyForDonor", context, async (tx, who) => {
        if (who.actor !== DEED_FORM_ACTOR) return NOT_PERMITTED();
        if (typeof submissionId !== "string") return UNKNOWN();
        const read = await view(tx, who.organizationId, submissionId);
        if (!read.ok) return read;
        const v = read.value;
        const email = v.linked["donor.email"];
        if (typeof email !== "string" || email.trim() === "") return { ok: true, value: null };
        const pdf = await pdfOf(v);
        if (!pdf.ok) return pdf;
        return {
          ok: true,
          value: Object.freeze({
            email,
            organizationName: v.merged["organization.name"] ?? "",
            signedAt: v.signedAt,
            digest: v.digest,
            fileName: pdf.value.fileName,
            pdf: pdf.value.pdf,
          }),
        };
      });
    },

    async fileSignedDeed(context, submissionId) {
      if (filing?.store === undefined) {
        return refusal(["files"], "files_unavailable", "Files can't be stored on this server.");
      }
      const store = filing.store;
      const made = await run("fileSignedDeed", context, async (tx, who) => {
        const may = await staff(tx, who, "donors.edit");
        if (!may.ok) return may;
        if (typeof submissionId !== "string") return UNKNOWN();
        const read = await view(tx, who.organizationId, submissionId);
        if (!read.ok) return read;
        const v = read.value;
        if (v.state !== "reviewed" || v.accessionId === null) {
          return refusal(
            ["submissionId"],
            "not_reviewed",
            "Only a form reviewed with an accession is filed on it.",
          );
        }
        const pdf = await pdfOf(v);
        if (!pdf.ok) return pdf;
        return {
          ok: true as const,
          value: { ...pdf.value, accessionId: v.accessionId, organizationId: who.organizationId },
        };
      });
      if (!made.ok) return made;
      const { pdf, fileName, accessionId, organizationId } = made.value;
      // The run checked the context, so it is a ServiceContext.
      const as = context as ServiceContext;
      const check = await filing.mayAttach(as, accessionId, { declaredBytes: pdf.byteLength });
      if (!check.ok) return check;
      const received = await store.receive(organizationId, bytesOf(pdf), {
        declaredBytes: pdf.byteLength,
        usedBytes: check.value.usedBytes,
        maxBytes: check.value.maxFileBytes,
      });
      if (!received.ok) {
        return refusal(
          ["files"],
          received.code,
          RECEIVE_REFUSALS[received.code] ?? "The signed PDF can't be kept.",
        );
      }
      // attachAccessionFile always discards the temporary file.
      const attached = await filing.attach(as, accessionId, received.file, {
        name: fileName,
        claimedType: "application/pdf",
      });
      if (!attached.ok) return attached;
      return {
        ok: true,
        value: Object.freeze({
          fileId: attached.value.file.id,
          created: attached.value.created,
          accessionId,
        }),
      };
    },

    async reviewDeedSubmission(context, submissionId, review) {
      const reviewed = await reviewOnce(context, submissionId, review);
      if (!reviewed.ok || reviewed.value.state !== "reviewed") return reviewed;
      // After the review committed: filing is its own steps (the file
      // store's), and a failure leaves the review as it is.
      const filed = await operations.fileSignedDeed(context, reviewed.value.id);
      const result: SignedDeedFiling = filed.ok
        ? { ok: true, fileId: filed.value.fileId, created: filed.value.created }
        : { ok: false, code: filed.issues[0]?.code ?? "internal_error" };
      return { ok: true, value: Object.freeze({ ...reviewed.value, filing: result }) };
    },
  };
  return operations;

  function reviewOnce(
    context: unknown,
    submissionId: unknown,
    review: unknown,
  ): Promise<ServiceResult<DeedSubmissionView>> {
    return run("reviewDeedSubmission", context, async (tx, who) => {
      const may = await staff(tx, who, "donors.view");
      if (!may.ok) return may;
      if (typeof submissionId !== "string") return UNKNOWN();
      const row = await readDeedSubmission(tx, who.organizationId, submissionId, { lock: true });
      if (row === undefined) return UNKNOWN();
      const edit = await staff(tx, who, "donors.edit");
      if (!edit.ok) return edit;
      const state = own(review, "state");
      const accessionId = own(review, "accessionId");
      if (
        state === "rejected"
          ? !hasOnly(review, ["state"])
          : !(state === "reviewed" && hasOnly(review, ["state", "accessionId"]))
      ) {
        return refusal(
          ["review"],
          "invalid_request",
          'A review is { state: "reviewed", accessionId } or { state: "rejected" }.',
        );
      }
      if (
        state === "reviewed" &&
        (typeof accessionId !== "string" ||
          !(await accessionOfOrganization(tx, who.organizationId, accessionId)))
      ) {
        return refusal(
          ["review", "accessionId"],
          "unknown_accession",
          "Choose one of the organization's accessions.",
        );
      }
      if (row.state !== "waiting_review") {
        return refusal(
          ["submissionId"],
          "already_reviewed",
          "This signed form was reviewed already.",
        );
      }
      const done = await reviewDeedSubmissionRow(tx, who.organizationId, row.id, {
        state: state === "reviewed" ? "reviewed" : "rejected",
        accessionId: state === "reviewed" ? (accessionId as string) : null,
        by: edit.userId,
      });
      if (!done)
        return refusal(
          ["submissionId"],
          "already_reviewed",
          "This signed form was reviewed already.",
        );
      return view(tx, who.organizationId, row.id);
    });
  }
}
