/**
 * A reader's reply to a shared report (T-176c, D-682; core:
 * `@oculus/core/report-shares`; db: report-share-replies.ts, 0812). Part of
 * report-shares.ts's operations, loaded with them.
 *
 * **Sending one** needs only an open link made to take replies
 * (`allowReply`): a name, recommendations and up to four photographs (JPEG
 * or PNG by their bytes, 10 MB each), at most five replies a link, counted
 * under the link's row lock. It is written as `REPORT_REPLY_ACTOR`, a
 * `system:` job, never as the person who made the link. Nothing on the
 * record changes: a reply waits.
 *
 * **Its photographs** are the organization's copies like any upload: in its
 * quota, queued for the virus scan, placed only after the intent is logged.
 * Staff see one only once the scan allows it.
 *
 * **Accepting one** takes `records.edit` for the record's site, and goes
 * through the staff screens' own saves as the person accepting, so each
 * keeps its checks:
 * - its photographs become draft picture records of the record, scanned and
 *   attached as any upload;
 * - a treatment still proposed or approved gains the recommendations and the
 *   photographs, as its next version;
 * - a condition check becomes a new check by the sender, with the condition
 *   the person accepting gives;
 * - an assessment, or a treatment already completed or cancelled (which
 *   never changes, D-466), becomes a new assessment by the sender.
 *
 * **Dismissing one** keeps its words and lets its photographs go.
 */
import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  cleanFileName,
  isRecordId,
  issue,
  newRecordId,
  sniffMediaType,
  type Access,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import {
  REPORT_REPLY_LIMITS,
  validateReportReply,
  type ReportShareKind,
  type SharedReport,
} from "@oculus/core/report-shares";
import type { Treatment } from "@oculus/core/treatments";
import {
  insertSystemEvent,
  lockOrganizationFiles,
  organizationFileBytes,
  organizationHasContent,
  queueScan,
  scanState,
  type Queryable,
} from "@oculus/db";
import {
  countReportReplies,
  decideReportReply,
  deleteReplyFiles,
  insertReplyFile,
  insertReplyFileEvent,
  insertReportReply,
  isItemMessageFileName,
  listReportReplies,
  readReportReply,
  type ReportShareTarget,
  type StoredReplyFile,
  type StoredReportReply,
  type StoredReportShare,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import type { FileScanQueue } from "./file-scans.js";
import type { FileStore, ReceivedFile } from "./file-store.js";
import { shownScanState, type FileScanState } from "./files.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** Who a reply is written as: a job, no person. */
export const REPORT_REPLY_ACTOR = "system:report-reply";

/** A reply as staff see it. */
export interface ReportReplyView extends Omit<StoredReportReply, "files"> {
  readonly files: readonly {
    readonly position: number;
    readonly name: string;
    readonly size: number;
    readonly mediaType: string;
    /** Only a clean (or unscanned) photograph is shown. */
    readonly scan: FileScanState;
  }[];
}

export interface ReplyPhoto {
  readonly mediaType: string;
  readonly size: number;
  readonly open: () => Readable;
}

export interface ReportReplyOperations {
  /** A record's (`{ recordId }`) or container's (`{ locationId }`) replies, the newest first. */
  reportReplies(
    context: unknown,
    target: unknown,
  ): Promise<ServiceResult<{ readonly replies: readonly ReportReplyView[] }>>;
  /**
   * Whether a link would take a reply now: `undefined` for a closed link.
   */
  mayReplyToReport(token: unknown): Promise<
    | {
        readonly allowReply: boolean;
        /** Whether photographs can come with it: its report is about a record. */
        readonly photos: boolean;
      }
    | undefined
  >;
  /** `{ name, recommendations }` and its photographs' bytes; `undefined` for a closed link. */
  replyToReport(
    token: unknown,
    input: unknown,
    photos: readonly { readonly name: string; readonly bytes: Uint8Array }[],
  ): Promise<ServiceResult<{ readonly id: string }> | undefined>;
  reportReplyPhoto(
    context: unknown,
    replyId: unknown,
    position: unknown,
  ): Promise<ServiceResult<ReplyPhoto>>;
  /** `{ condition?, photoTemplateKey? }`: see the module's text. */
  acceptReportReply(
    context: unknown,
    replyId: unknown,
    input: unknown,
  ): Promise<ServiceResult<ReportReplyView>>;
  dismissReportReply(context: unknown, replyId: unknown): Promise<ServiceResult<ReportReplyView>>;
}

/** The staff screens' saves accepting a reply uses: the composed service's own. */
export interface ReportReplySaves {
  createRecord(
    context: never,
    draft: unknown,
  ): Promise<
    ServiceResult<{ readonly record: { readonly id: RecordId }; readonly version: number }>
  >;
  attachFile(
    context: never,
    recordId: RecordId,
    received: ReceivedFile,
    options: { readonly name: string; readonly expectedVersion: number },
  ): Promise<ServiceResult<unknown>>;
  readTreatment(
    context: unknown,
    treatmentId: unknown,
  ): Promise<ServiceResult<{ readonly treatment: Treatment; readonly version: number }>>;
  saveTreatment(
    context: unknown,
    treatmentId: unknown,
    input: unknown,
    options: unknown,
  ): Promise<ServiceResult<{ readonly treatment: Treatment }>>;
  recordConditionCheck(
    context: unknown,
    check: unknown,
  ): Promise<ServiceResult<{ readonly id: string }>>;
  addAssessment(
    context: unknown,
    input: unknown,
  ): Promise<ServiceResult<{ readonly assessment: { readonly id: string } }>>;
}

export interface ReportReplyParts {
  readonly run: SiteRunner;
  readonly saves: () => ReportReplySaves;
  readonly store: FileStore | undefined;
  readonly scans: FileScanQueue | undefined;
  readonly warn: (code: string) => void;
  /** What a link opens now (report-shares.ts), or undefined when it is closed. */
  readonly open: (token: unknown) => Promise<
    | {
        readonly share: StoredReportShare & { readonly organizationId: OrganizationId };
        readonly report: SharedReport;
      }
    | undefined
  >;
  readonly mayOn: (
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    target: ReportShareTarget,
    permission: "records.view" | "records.edit",
  ) => Promise<boolean>;
  readonly targetOf: (input: unknown) => ReportShareTarget | undefined;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const UNKNOWN = (): ServiceRefusal =>
  refusal(["replyId"], "unknown_report_share", "There is no such reply here.");
const DECIDED = (): ServiceRefusal =>
  refusal(["replyId"], "already_decided", "This reply was already accepted or dismissed.");
const NO_REPLIES = (): ServiceRefusal =>
  refusal([], "no_replies", "This link doesn't take replies.");
const NOT_READY: Partial<Record<FileScanState, [string, string]>> = {
  infected: ["quarantined", "A virus was found in this photograph. It is quarantined."],
  pending: ["scan_pending", "The photographs are being scanned for viruses. Try again soon."],
  failed: ["scan_failed", "A photograph couldn't be scanned for viruses yet."],
};

/** A photograph's name as its sender's browser gave it, made safe; or its place. */
function nameOf(given: string, position: number): string {
  const name = cleanFileName(given);
  return isItemMessageFileName(name) ? name : `photograph-${String(position)}`;
}

/** Bytes already held, as the stream the file store receives. */
async function* only(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  await Promise.resolve();
  yield bytes;
}

const targetOfReply = (r: StoredReportReply): ReportShareTarget =>
  r.recordId === null ? { locationId: r.locationId ?? "" } : { recordId: r.recordId };

export function reportReplyOperations(parts: ReportReplyParts): ReportReplyOperations {
  const { run, saves, store, scans, open, mayOn } = parts;
  const scanning = scans !== undefined && store !== undefined;
  const photoLimit = (): number =>
    Math.min(
      REPORT_REPLY_LIMITS.photoBytes,
      store?.maxFileBytes ?? REPORT_REPLY_LIMITS.photoBytes,
      scanning ? scans.maxBytes : Infinity,
    );
  const untouched = (touched: "touched" | "missing" | "unchanged"): boolean => {
    if (touched !== "unchanged") return false;
    parts.warn("copy_time_unchanged");
    return true;
  };

  const scanOf = async (tx: Queryable, org: OrganizationId, file: StoredReplyFile) =>
    shownScanState(
      scanning,
      await scanState(tx, org, file.sha256),
      scanning ? { bytes: file.size, scanLimit: scans.maxBytes } : undefined,
    );

  async function viewOf(
    tx: Queryable,
    org: OrganizationId,
    reply: StoredReportReply,
  ): Promise<ReportReplyView> {
    const files = [];
    for (const f of reply.files) {
      files.push(
        Object.freeze({
          position: f.position,
          name: f.name,
          size: f.size,
          mediaType: f.mediaType,
          scan: await scanOf(tx, org, f),
        }),
      );
    }
    return Object.freeze({ ...reply, files: Object.freeze(files) });
  }

  interface Found {
    readonly ok: true;
    readonly reply: StoredReportReply;
    readonly userId: string;
  }
  async function find(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    replyId: unknown,
    need: "records.view" | "records.edit",
  ): Promise<Found | ServiceRefusal> {
    const org = who.organizationId;
    const access = await readAccess(tx, org, who.actor);
    if (!access.ok) return access;
    const reply = typeof replyId === "string" ? await readReportReply(tx, org, replyId) : undefined;
    if (
      reply === undefined ||
      !(await mayOn(tx, org, access.value, targetOfReply(reply), "records.view"))
    ) {
      return UNKNOWN();
    }
    if (!(await mayOn(tx, org, access.value, targetOfReply(reply), need))) {
      return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
    }
    return { ok: true, reply, userId: access.userId };
  }

  /** Decides a reply and lets its photographs' rows go, each removal logged for the purge. */
  async function decide(
    tx: Queryable,
    org: OrganizationId,
    reply: StoredReportReply,
    decision: Parameters<typeof decideReportReply>[3],
    userId: string,
    actor: string,
  ): Promise<ServiceResult<ReportReplyView>> {
    if (!(await decideReportReply(tx, org, reply.id, decision, userId))) return DECIDED();
    await lockOrganizationFiles(tx, org);
    await deleteReplyFiles(tx, org, reply.id);
    for (const file of reply.files) {
      const stamp = await store?.copyStamp(org, file.sha256);
      await insertReplyFileEvent(tx, org, "removed", file, actor, {
        copyMtimeNs: stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined,
      });
    }
    const now = await readReportReply(tx, org, reply.id);
    if (now === undefined) throw new Error("A reply doesn't read back.");
    return { ok: true, value: await viewOf(tx, org, now) };
  }

  /** A reply's photographs as draft picture records of the record, in their order; their IDs. */
  async function keepPhotos(
    context: unknown,
    org: OrganizationId,
    reply: StoredReportReply,
    recordId: string,
    templateKey: string,
  ): Promise<ServiceResult<readonly RecordId[]>> {
    const kept: RecordId[] = [];
    for (const file of reply.files) {
      if (store === undefined) break;
      const content = await store.openContent(org, file.sha256, file.size);
      if (content === undefined) {
        return refusal(["files"], "internal_error", "A photograph's stored copy can't be read.");
      }
      const received = await store.receive(org, content());
      if (!received.ok) {
        return refusal(["files"], "internal_error", "A photograph couldn't be copied.");
      }
      const made = await saves().createRecord(context as never, {
        kind: "digital_asset",
        title: `${file.name.replace(/\.[A-Za-z]{3,4}$/, "").trim() || "Photograph"} (from ${reply.senderName})`,
        templateKey,
        mediaType: file.mediaType,
        represents: recordId,
        fields: {},
      });
      if (!made.ok) {
        await store.discard(received.file).catch(() => undefined);
        return made;
      }
      const attached = await saves().attachFile(
        context as never,
        made.value.record.id,
        received.file,
        { name: file.name, expectedVersion: made.value.version },
      );
      if (!attached.ok) return attached;
      kept.push(made.value.record.id);
    }
    return { ok: true, value: kept };
  }

  /** What an accepted reply becomes, saved as the person accepting. */
  async function become(
    context: unknown,
    reply: StoredReportReply,
    treatment: { readonly treatment: Treatment; readonly version: number } | undefined,
    condition: unknown,
    photos: readonly RecordId[],
  ): Promise<ServiceResult<{ readonly kind: ReportShareKind; readonly id: string }>> {
    const words = reply.recommendations;
    if (treatment !== undefined) {
      const { id } = treatment.treatment;
      // The service sets these again itself.
      const kept: Partial<Treatment> = { ...treatment.treatment };
      for (const own of ["id", "organizationId", "proposedBy"] as const) {
        Reflect.deleteProperty(kept, own);
      }
      const signed = `${reply.senderName}, ${reply.receivedOn}:\n${words}`;
      const saved = await saves().saveTreatment(
        context,
        id,
        {
          ...kept,
          recommendations:
            kept.recommendations === undefined ? signed : `${kept.recommendations}\n\n${signed}`,
          ...(photos.length === 0 ? {} : { afterPhotos: [...(kept.afterPhotos ?? []), ...photos] }),
        },
        { expectedVersion: treatment.version },
      );
      return saved.ok ? { ok: true, value: { kind: "treatment", id } } : saved;
    }
    if (reply.kind === "condition_check") {
      const saved = await saves().recordConditionCheck(context, {
        recordId: reply.recordId,
        checkedOn: reply.receivedOn,
        checkedBy: reply.senderName,
        condition,
        reason: "conservation",
        note: words,
      });
      return saved.ok
        ? { ok: true, value: { kind: "condition_check", id: saved.value.id } }
        : saved;
    }
    const saved = await saves().addAssessment(context, {
      ...(reply.recordId === null
        ? { containerId: reply.locationId }
        : { recordId: reply.recordId }),
      on: reply.receivedOn,
      by: reply.senderName,
      ...(condition === undefined ? {} : { condition }),
      conditionNote: words,
    });
    return saved.ok
      ? { ok: true, value: { kind: "assessment", id: saved.value.assessment.id } }
      : saved;
  }

  return {
    reportReplies(context, input) {
      return run("reportReplies", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const target = parts.targetOf(input);
        if (target === undefined || !(await mayOn(tx, org, access.value, target, "records.view"))) {
          return UNKNOWN();
        }
        const replies = [];
        for (const r of await listReportReplies(tx, org, target)) {
          replies.push(await viewOf(tx, org, r));
        }
        return { ok: true, value: Object.freeze({ replies: Object.freeze(replies) }) };
      });
    },

    async mayReplyToReport(token) {
      const opened = await open(token);
      return opened === undefined
        ? undefined
        : {
            allowReply: opened.share.allowReply,
            photos: store !== undefined && opened.share.recordId !== null,
          };
    },

    async replyToReport(token, input, photos) {
      const taking: ReceivedFile[] = [];
      try {
        const opened = await open(token);
        if (opened === undefined) return undefined;
        const { share } = opened;
        if (!share.allowReply) return NO_REPLIES();
        const checked = validateReportReply(input);
        if (!checked.ok) return checked;
        // A container's reply has no record to keep a photograph on.
        const most = share.recordId === null ? 0 : REPORT_REPLY_LIMITS.photos;
        if (photos.length > most) {
          return refusal(["photos"], "too_many", `Send at most ${String(most)} photographs.`);
        }
        const files: (StoredReplyFile & { readonly received: ReceivedFile })[] = [];
        for (const [i, { bytes, name }] of photos.entries()) {
          if (store === undefined) {
            return refusal(["photos"], "files_unavailable", "Photographs can't be taken here.");
          }
          if (bytes.length < 1 || bytes.length > photoLimit()) {
            return refusal(["photos"], "file_too_large", "A photograph is at most 10 MB.");
          }
          const stored = await store.receive(share.organizationId, only(bytes));
          if (!stored.ok) {
            return refusal(["photos"], "file_refused", "A photograph couldn't be taken.");
          }
          const received = stored.file;
          taking.push(received);
          // By the bytes only (D-086), never the name or what the browser said.
          const mediaType = sniffMediaType(received.head);
          if (mediaType !== "image/jpeg" && mediaType !== "image/png") {
            return refusal(["photos"], "file_type_refused", "Send JPEG or PNG photographs.");
          }
          files.push({
            id: randomUUID(),
            position: i + 1,
            sha256: received.sha256,
            size: received.size,
            mediaType,
            name: nameOf(name, i + 1),
            received,
          });
        }
        const context = { organizationId: share.organizationId, actor: REPORT_REPLY_ACTOR };
        const places: { file: (typeof files)[number]; prior: unknown }[] = [];
        if (store !== undefined && files.length > 0) {
          // The intent, committed before any copy is placed, as every upload's.
          const intent = await run("reportReplyIntent", context, async (tx, who) => {
            for (const file of files) {
              const touched = await store.touch(who.organizationId, file.sha256);
              await insertReplyFileEvent(tx, who.organizationId, "placing", file, who.actor, {
                touchFailed: untouched(touched),
              });
            }
            return { ok: true as const, value: true };
          });
          if (!intent.ok) return intent;
          for (const file of files) {
            places.push({
              file,
              prior: await store.inspect(file.received).catch(() => undefined),
            });
          }
        }
        const id = newRecordId();
        const taken = await run("replyToReport", context, async (tx, who) => {
          const org = who.organizationId;
          if ((await countReportReplies(tx, org, share.id)) >= REPORT_REPLY_LIMITS.perLink) {
            return refusal([], "too_many_replies", "This link has had all the replies it takes.");
          }
          await insertReportReply(tx, org, { id, shareId: share.id, ...checked.value });
          if (store !== undefined && files.length > 0) {
            await lockOrganizationFiles(tx, org);
            for (const { file, prior } of places) {
              if ((await store.restoreFromTrash(org, file.sha256)) !== "none") {
                await insertSystemEvent(tx, {
                  actorId: null,
                  kind: "files_restored",
                  files: 1,
                  bytes: file.size,
                });
              }
              if (!(await organizationHasContent(tx, org, file.sha256))) {
                const used = await organizationFileBytes(tx, org);
                if (used + file.size > store.maxOrganizationBytes) {
                  return refusal(
                    ["photos"],
                    "quota_exceeded",
                    "This organization can't take more files just now.",
                  );
                }
              }
              await insertReplyFile(tx, org, id, file);
              if (scanning) await queueScan(tx, org, file.sha256);
              await store.place(file.received, prior as never);
              const touched = await store.touch(org, file.sha256);
              await insertReplyFileEvent(tx, org, "attached", file, who.actor, {
                touchFailed: untouched(touched),
              });
            }
          }
          return { ok: true, value: Object.freeze({ id }) };
        });
        if (taken.ok && files.length > 0) scans?.kick();
        return taken;
      } finally {
        for (const received of taking) await store?.discard(received).catch(() => undefined);
      }
    },

    async reportReplyPhoto(context, replyId, position) {
      const found = await run("reportReplyPhoto", context, async (tx, who) => {
        const org = who.organizationId;
        const at = await find(tx, who, replyId, "records.view");
        if (!at.ok) return at;
        const file = at.reply.files.find((f) => f.position === position);
        if (file === undefined) return UNKNOWN();
        const not = NOT_READY[await scanOf(tx, org, file)];
        if (not !== undefined) return refusal(["files"], ...not);
        return { ok: true, value: { org, file } };
      });
      if (!found.ok) return found;
      const { org, file } = found.value;
      const content = await store?.openContent(org, file.sha256, file.size);
      if (content === undefined) {
        return refusal(["files"], "internal_error", "The photograph's stored copy can't be read.");
      }
      return {
        ok: true,
        value: Object.freeze({ mediaType: file.mediaType, size: file.size, open: content }),
      };
    },

    async acceptReportReply(context, replyId, input) {
      if (!hasOnly(input, ["condition", "photoTemplateKey"])) {
        return refusal(
          [],
          "invalid_request",
          "Accepting is given as condition and photoTemplateKey.",
        );
      }
      const condition = own(input, "condition");
      const templateKey = own(input, "photoTemplateKey");
      const found = await run("acceptReportReply", context, async (tx, who) => {
        const at = await find(tx, who, replyId, "records.edit");
        if (!at.ok) return at;
        if (at.reply.state !== "waiting") return DECIDED();
        for (const file of at.reply.files) {
          const not = NOT_READY[await scanOf(tx, who.organizationId, file)];
          if (not !== undefined) return refusal(["files"], ...not);
        }
        return { ok: true, value: { reply: at.reply, org: who.organizationId } };
      });
      if (!found.ok) return found;
      const { reply, org } = found.value;
      // What would be refused is refused before a photograph is copied.
      if (
        condition !== undefined &&
        condition !== "good" &&
        condition !== "fair" &&
        condition !== "needs_conservation"
      ) {
        return refusal(
          ["condition"],
          "invalid_condition",
          "The condition is good, fair or needs conservation.",
        );
      }
      if (reply.kind === "condition_check" && condition === undefined) {
        return refusal(["condition"], "required", "Say what condition the reply describes.");
      }
      let treatment: { treatment: Treatment; version: number } | undefined;
      if (reply.kind === "treatment") {
        const read = await saves().readTreatment(context, reply.reportId);
        if (!read.ok) return read;
        const { status } = read.value.treatment;
        if (status === "proposed" || status === "approved") treatment = read.value;
      }
      let photos: readonly RecordId[] = [];
      if (reply.files.length > 0 && isRecordId(reply.recordId)) {
        if (typeof templateKey !== "string") {
          return refusal(
            ["photoTemplateKey"],
            "required",
            "Choose the template the photographs' records follow.",
          );
        }
        const kept = await keepPhotos(context, org, reply, reply.recordId, templateKey);
        if (!kept.ok) return kept;
        photos = kept.value;
      }
      const became = await become(context, reply, treatment, condition, photos);
      if (!became.ok) return became;
      return run("acceptReportReply", context, async (tx, who) => {
        const at = await find(tx, who, reply.id, "records.edit");
        if (!at.ok) return at;
        return decide(
          tx,
          who.organizationId,
          at.reply,
          { state: "accepted", ...became.value },
          at.userId,
          who.actor,
        );
      });
    },

    dismissReportReply(context, replyId) {
      return run("dismissReportReply", context, async (tx, who) => {
        const at = await find(tx, who, replyId, "records.edit");
        if (!at.ok) return at;
        return decide(
          tx,
          who.organizationId,
          at.reply,
          { state: "dismissed" },
          at.userId,
          who.actor,
        );
      });
    },
  };
}
