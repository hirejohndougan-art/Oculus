/**
 * Links that show one condition, treatment or assessment report to someone
 * without an account (T-176b2, D-681; what is shown: core
 * `@oculus/core/report-shares`, D-466; db: report-shares.ts, 0691). Loaded
 * on first use.
 *
 * **Who makes one.** Someone who may edit the record's site (for a
 * container's assessment, some site), since it sends staff-only words out of
 * Oculus; anyone who may view the record sees its links and what happened
 * to them. The secret comes back once, when the link is made; only its hash
 * is kept.
 *
 * **What a link opens** (`openSharedReport`): the report named, read again
 * each time through the same reads as the staff screens, as the person who
 * made the link. So it shows the report as it now is, only what that person
 * may still see, and nothing once they have left or lost the record. A
 * link that is unknown, expired, revoked or shows nothing any more is
 * `closed`, all alike. The secret opens this report only: its photographs
 * are named by their place in it, never by an ID.
 *
 * **Photographs** go out made again as JPEGs of at most 2,000 pixels a side
 * (`fileLargeImage`), never the stored file, which can carry where and when
 * it was taken.
 */
import {
  grantPermissions,
  holdsForWholeCatalog,
  isRecordId,
  issue,
  newRecordId,
  type Access,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import {
  isReportShareToken,
  newReportShareToken,
  reportShareTokenHash,
  sharedAssessmentReport,
  sharedConditionCheckReport,
  sharedTreatmentReport,
  validateReportShareRequest,
  type ReportShareKind,
  type SharedConditionCheckSource,
  type SharedReport,
} from "@oculus/core/report-shares";
import type { Treatment } from "@oculus/core/treatments";
import { readRecordPlace, sql, type Queryable } from "@oculus/db";
import {
  findOpenReportShare,
  insertReportShare,
  listReportShares,
  noteReportShareUse,
  readReportShare,
  reportTarget,
  revokeReportShare,
  type ReportShareTarget,
  type StoredReportShare,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { visibleTitles } from "./date-reminders.js";
import type { SiteRunner } from "./authorities.js";
import {
  reportReplyOperations,
  type ReportReplyOperations,
  type ReportReplyParts,
  type ReportReplySaves,
} from "./report-replies.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A report a record or container has, that a link can be made to. */
export interface ShareableReport {
  readonly kind: ReportShareKind;
  readonly reportId: string;
  /** Its day, `YYYY-MM-DD`. */
  readonly on: string;
}

export interface ReportShareList {
  readonly reports: readonly ShareableReport[];
  readonly shares: readonly StoredReportShare[];
  /** Whether this person may make and revoke links here. */
  readonly mayShare: boolean;
}

/** One link opened: the report and when the link closes. */
export interface OpenedReport {
  readonly report: SharedReport;
  readonly expiresAt: string;
  /** Its reader may send a reply (T-176c). */
  readonly allowReply: boolean;
}

/** The screens' reads a link uses: the composed service's own. */
export interface ReportShareReads {
  conditionHistory(
    context: unknown,
    recordId: unknown,
  ): Promise<
    ServiceResult<{
      readonly checks: readonly (SharedConditionCheckSource & { readonly id: string })[];
    }>
  >;
  treatments(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly { readonly treatment: Treatment }[]>>;
  assessments(
    context: unknown,
    target: unknown,
  ): Promise<
    ServiceResult<
      readonly {
        readonly assessment: Parameters<typeof sharedAssessmentReport>[0] & { readonly id: string };
      }[]
    >
  >;
  listFiles(
    context: never,
    recordId: RecordId,
  ): Promise<ServiceResult<readonly { readonly id: string; readonly mediaType: string }[]>>;
  fileLargeImage(
    context: never,
    recordId: RecordId,
    fileId: string,
  ): Promise<ServiceResult<{ readonly jpeg: Uint8Array }>>;
  fileThumbnail(
    context: never,
    recordId: RecordId,
    fileId: string,
    size: "medium",
  ): Promise<ServiceResult<{ readonly jpeg: Uint8Array }>>;
}

export interface ReportShareOperations {
  /** A record's (`{ recordId }`) or container's (`{ locationId }`) reports and links. */
  reportShares(context: unknown, target: unknown): Promise<ServiceResult<ReportShareList>>;
  /** Core's `validateReportShareRequest`; the secret comes back this once. */
  shareReport(
    context: unknown,
    input: unknown,
  ): Promise<ServiceResult<{ readonly share: StoredReportShare; readonly token: string }>>;
  revokeReportShare(context: unknown, shareId: unknown): Promise<ServiceResult<StoredReportShare>>;
  /** What a link's secret opens, for its page; `undefined` for a closed link. */
  openSharedReport(token: unknown): Promise<OpenedReport | undefined>;
  /** The same report as a PDF. */
  sharedReportFile(token: unknown): Promise<Uint8Array | undefined>;
  /** The photograph at `index` of the report's `photos`, as a JPEG. */
  sharedReportPhoto(token: unknown, index: number): Promise<Uint8Array | undefined>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_TARGET = (): ServiceRefusal =>
  refusal(["target"], "unknown_report_share", "There is no such record or container here.");
const UNKNOWN_REPORT = (): ServiceRefusal =>
  refusal(["reportId"], "unknown_report_share", "There is no such report here.");
const UNKNOWN_SHARE = (): ServiceRefusal =>
  refusal(["shareId"], "unknown_report_share", "There is no such link here.");

/** Containers are every site's (D-115): a role on some site is enough, as for assessments (D-405). */
function holdsSomewhere(access: Access, permission: "records.view" | "records.edit"): boolean {
  return access.grants.some((g) => g.scope === null && grantPermissions(g).includes(permission));
}

interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

export function reportShareOperations(
  db: Queryable,
  run: SiteRunner,
  reads: () => ReportShareReads & ReportReplySaves,
  files: Pick<ReportReplyParts, "store" | "scans" | "warn">,
  clock: () => Date = () => new Date(),
): ReportShareOperations & ReportReplyOperations {
  async function mayOn(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    target: ReportShareTarget,
    permission: "records.view" | "records.edit",
  ): Promise<boolean> {
    if (access.systemManager) return true;
    if ("locationId" in target) return holdsSomewhere(access, permission);
    const place = await readRecordPlace(tx, org, target.recordId as RecordId);
    return place?.siteId != null && holdsForWholeCatalog(access, permission, place.siteId);
  }

  const targetOf = (input: unknown): ReportShareTarget | undefined => {
    if (typeof input !== "object" || input === null) return undefined;
    const { recordId, locationId } = input as { recordId?: unknown; locationId?: unknown };
    if (isRecordId(recordId) && locationId === undefined) return { recordId };
    if (isRecordId(locationId) && recordId === undefined) return { locationId };
    return undefined;
  };

  const assessedTarget = (target: ReportShareTarget) =>
    "recordId" in target ? { recordId: target.recordId } : { containerId: target.locationId };

  /** Every report of the target the person may read, by the screens' own reads. */
  async function reportsOf(
    context: unknown,
    target: ReportShareTarget,
  ): Promise<ShareableReport[]> {
    const from = reads();
    const out: ShareableReport[] = [];
    if ("recordId" in target) {
      const checks = await from.conditionHistory(context, target.recordId);
      if (checks.ok) {
        for (const c of checks.value.checks) {
          out.push({ kind: "condition_check", reportId: c.id, on: c.checkedOn });
        }
      }
      const treatments = await from.treatments(context, target.recordId);
      if (treatments.ok) {
        for (const { treatment: x } of treatments.value) {
          out.push({ kind: "treatment", reportId: x.id, on: x.completedOn ?? x.proposedOn });
        }
      }
    }
    const assessments = await from.assessments(context, assessedTarget(target));
    if (assessments.ok) {
      for (const { assessment: a } of assessments.value) {
        out.push({ kind: "assessment", reportId: a.id, on: a.on });
      }
    }
    return out.sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : 0));
  }

  /** The report as an outsider sees it, read as `context`'s person; undefined when they can't. */
  async function build(
    context: { readonly organizationId: OrganizationId; readonly actor: string },
    kind: ReportShareKind,
    reportId: string,
    target: ReportShareTarget,
  ): Promise<SharedReport | undefined> {
    const from = reads();
    const about = await run("sharedReport", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      if (!(await mayOn(tx, who.organizationId, access.value, target, "records.view"))) {
        return UNKNOWN_TARGET();
      }
      const [row] = await tx.rows<{ organization_name: string; title: string | null }>(
        "recordId" in target
          ? sql`SELECT o.name AS organization_name, r.title FROM public.organizations o
              JOIN public.records r ON r.organization_id = o.id AND r.id = ${target.recordId}::uuid
              WHERE o.id = ${who.organizationId}::uuid`
          : sql`SELECT o.name AS organization_name, l.definition ->> 'name' AS title
              FROM public.organizations o
              JOIN public.storage_locations l
                ON l.organization_id = o.id AND l.id = ${target.locationId}::uuid
              WHERE o.id = ${who.organizationId}::uuid`,
      );
      if (row === undefined) return UNKNOWN_TARGET();
      return {
        ok: true,
        value: { organizationName: row.organization_name, title: row.title ?? "" },
      };
    });
    if (!about.ok) return undefined;
    if (kind === "assessment") {
      const all = await from.assessments(context, assessedTarget(target));
      const found = all.ok ? all.value.find((a) => a.assessment.id === reportId) : undefined;
      return found === undefined
        ? undefined
        : sharedAssessmentReport(found.assessment, about.value);
    }
    if (!("recordId" in target)) return undefined;
    if (kind === "condition_check") {
      const all = await from.conditionHistory(context, target.recordId);
      const found = all.ok ? all.value.checks.find((c) => c.id === reportId) : undefined;
      return found === undefined ? undefined : sharedConditionCheckReport(found, about.value);
    }
    const all = await from.treatments(context, target.recordId);
    const found = all.ok ? all.value.find((x) => x.treatment.id === reportId) : undefined;
    if (found === undefined) return undefined;
    const { treatment } = found;
    // Only the photographs this person may see now, read together (S-1464):
    // the page, its PDF and every photograph on it build the report again.
    const titles = await run("sharedReport", context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      const ids = [...(treatment.beforePhotos ?? []), ...(treatment.afterPhotos ?? [])];
      const seen = await visibleTitles(tx, who.organizationId, access.value, ids);
      return { ok: true, value: seen as ReadonlyMap<RecordId, string> };
    });
    return titles.ok ? sharedTreatmentReport(treatment, about.value, titles.value) : undefined;
  }

  interface Opened {
    readonly share: StoredReportShare & { readonly organizationId: OrganizationId };
    readonly report: SharedReport;
    /** The person who made the link: everything is read as them. */
    readonly context: Who;
  }
  async function open(token: unknown): Promise<Opened | undefined> {
    if (!isReportShareToken(token)) return undefined;
    const share = await findOpenReportShare(db, reportShareTokenHash(token));
    if (share === undefined) return undefined;
    const target: ReportShareTarget =
      share.recordId === null
        ? { locationId: share.locationId ?? "" }
        : { recordId: share.recordId };
    const context = { organizationId: share.organizationId, actor: `user:${share.createdBy}` };
    const report = await build(context, share.kind, share.reportId, target);
    return report === undefined ? undefined : { share, report, context };
  }

  /** A photograph's picture: its first image file, made again as a JPEG. */
  async function pictureOf(
    context: Who,
    recordId: RecordId,
    large: boolean,
  ): Promise<Uint8Array | undefined> {
    const from = reads();
    const files = await from.listFiles(context as never, recordId);
    if (!files.ok) return undefined;
    const file = files.value.find((f) => f.mediaType.startsWith("image/"));
    if (file === undefined) return undefined;
    if (large) {
      const made = await from.fileLargeImage(context as never, recordId, file.id);
      if (made.ok) return made.value.jpeg;
    }
    // Too large for the decoder here, or it is busy: the smaller one, when there is one.
    const small = await from.fileThumbnail(context as never, recordId, file.id, "medium");
    return small.ok ? small.value.jpeg : undefined;
  }

  return {
    // What a link's reader sends back (T-176c, D-682).
    ...reportReplyOperations({ run, saves: reads, ...files, open, mayOn, targetOf }),

    async reportShares(context, input) {
      const target = targetOf(input);
      if (target === undefined) return UNKNOWN_TARGET();
      const listed = await run("reportShares", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!(await mayOn(tx, who.organizationId, access.value, target, "records.view"))) {
          return UNKNOWN_TARGET();
        }
        return {
          ok: true,
          value: {
            shares: await listReportShares(tx, who.organizationId, target),
            mayShare: await mayOn(tx, who.organizationId, access.value, target, "records.edit"),
          },
        };
      });
      if (!listed.ok) return listed;
      return {
        ok: true,
        value: Object.freeze({
          reports: Object.freeze(await reportsOf(context, target)),
          ...listed.value,
        }),
      };
    },

    async shareReport(context, input) {
      const checked = validateReportShareRequest(input);
      if (!checked.ok) return checked;
      const { kind, reportId, lifetimeDays, note, allowReply } = checked.value;
      const found = await run("shareReport", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const target = await reportTarget(tx, who.organizationId, kind, reportId);
        if (
          target === undefined ||
          !(await mayOn(tx, who.organizationId, access.value, target, "records.view"))
        ) {
          return UNKNOWN_REPORT();
        }
        if (!(await mayOn(tx, who.organizationId, access.value, target, "records.edit"))) {
          return NOT_PERMITTED();
        }
        return { ok: true, value: { target, who, userId: access.userId } };
      });
      if (!found.ok) return found;
      const { target, who, userId } = found.value;
      // The report as it would open: a link that would show nothing isn't made.
      if ((await build(who, kind, reportId, target)) === undefined) return UNKNOWN_REPORT();
      const token = newReportShareToken();
      return run("shareReport", context, async (tx) => {
        const id = newRecordId();
        await insertReportShare(tx, {
          organizationId: who.organizationId,
          id,
          kind,
          reportId,
          target,
          tokenHash: reportShareTokenHash(token),
          note: note ?? null,
          lifetimeDays,
          allowReply: allowReply === true,
          createdBy: userId,
        });
        const share = await readReportShare(tx, who.organizationId, id);
        if (share === undefined) throw new Error("A new link doesn't read back.");
        return { ok: true, value: Object.freeze({ share, token }) };
      });
    },

    revokeReportShare(context, shareId) {
      return run("revokeReportShare", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const share =
          typeof shareId === "string" ? await readReportShare(tx, org, shareId) : undefined;
        if (share === undefined) return UNKNOWN_SHARE();
        const target: ReportShareTarget =
          share.recordId === null
            ? { locationId: share.locationId ?? "" }
            : { recordId: share.recordId };
        if (!(await mayOn(tx, org, access.value, target, "records.view"))) return UNKNOWN_SHARE();
        if (!(await mayOn(tx, org, access.value, target, "records.edit"))) return NOT_PERMITTED();
        // Revoked already: the same answer, nothing written again.
        await revokeReportShare(tx, org, share.id, access.userId);
        const now = await readReportShare(tx, org, share.id);
        if (now === undefined) throw new Error("A link doesn't read back.");
        return { ok: true, value: now };
      });
    },

    async openSharedReport(token) {
      const opened = await open(token);
      if (opened === undefined) return undefined;
      await noteReportShareUse(db, opened.context.organizationId, opened.share.id, "opened");
      return Object.freeze({
        report: opened.report,
        expiresAt: opened.share.expiresAt,
        allowReply: opened.share.allowReply,
      });
    },

    async sharedReportFile(token) {
      const opened = await open(token);
      if (opened === undefined) return undefined;
      const { MAX_PDF_PHOTOS, sharedReportPdf } = await import("./shared-report-pdf.js");
      const pictures = [];
      for (const photo of opened.report.photos.slice(0, MAX_PDF_PHOTOS)) {
        const bytes = await pictureOf(opened.context, photo.recordId, false);
        if (bytes !== undefined) {
          pictures.push({ recordId: photo.recordId, format: "jpeg" as const, bytes });
        }
      }
      const made = await sharedReportPdf({ report: opened.report, pictures, madeAt: clock() });
      await noteReportShareUse(db, opened.context.organizationId, opened.share.id, "downloaded");
      return made.pdf;
    },

    async sharedReportPhoto(token, index) {
      const opened = await open(token);
      const photo = opened?.report.photos[index];
      if (opened === undefined || photo === undefined) return undefined;
      return pictureOf(opened.context, photo.recordId, true);
    },
  };
}
