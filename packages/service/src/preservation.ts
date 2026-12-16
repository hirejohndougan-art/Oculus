/**
 * Digital preservation through the service (T-144b, D-542): the Formats
 * report (T-144b1, D-543) and asking for every content to be identified
 * again; the Fixity report (T-144b2, D-544); a record file's preservation
 * history, as JSON and as PREMIS 3.0 XML (T-144b3, D-545). Loaded on first
 * use (S-188's start-up budget).
 *
 * **Who.** The reports: system managers only, as the virus-scan settings
 * (D-113): they list every content's file name, whatever site it is on. A
 * file's history: whoever may list the record's files (the same check as
 * `listFiles`).
 *
 * STAFF ONLY: nothing here is ever public.
 */
import { isRecordId, issue, type RecordId } from "@oculus/core";
import {
  fileHistory as readFileHistory,
  type FileHistory,
  contentsAtRisk,
  failingContents,
  fixitySummary,
  formatSummary,
  preservationCopySummary,
  requestFormatIdentification,
  secondCopySummary,
  type ContentAtRisk,
  type FailingContent,
  type FixitySummary,
  type FormatSummary,
  type PreservationCopySummary,
  type SecondCopySummary,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { PlaceCheck } from "./files.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The Formats report: counts by format and risk, and the contents at risk by name. */
export interface FormatReport extends FormatSummary {
  readonly atRisk: readonly ContentAtRisk[];
  /** Preservation copies made, and the originals waiting by why (T-144b4, D-546). */
  readonly copies: PreservationCopySummary;
}

/** The Fixity report: counts over the contents still stored, and the failing ones by name. */
export interface FixityReport extends FixitySummary {
  readonly failingFiles: readonly FailingContent[];
  /** The second location's copies (T-144b7, D-549): made, waiting and failing. */
  readonly second: SecondCopySummary;
}

export interface PreservationOperations {
  /** One record file's preservation history (T-144b3): its format, its fixity and its events. */
  fileHistory(
    context: unknown,
    recordId: RecordId,
    fileId: string,
  ): Promise<ServiceResult<FileHistory>>;
  /** The same history as a PREMIS 3.0 document (T-144b3). */
  fileHistoryPremis(
    context: unknown,
    recordId: RecordId,
    fileId: string,
  ): Promise<ServiceResult<{ readonly xml: string; readonly fileName: string }>>;
  /** The organization's Fixity report (T-144b2). System managers only. */
  fixityReport(context: unknown): Promise<ServiceResult<FixityReport>>;
  /** The organization's Formats report (T-144b1). System managers only. */
  formatReport(context: unknown): Promise<ServiceResult<FormatReport>>;
  /**
   * Asks for every content already identified to be identified again by
   * the next passes (after Siegfried was installed, say). System managers only.
   */
  identifyFormatsAgain(context: unknown): Promise<ServiceResult<{ readonly asked: number }>>;
}

const NOT_PERMITTED = (): ServiceRefusal => ({
  ok: false,
  issues: [issue([], "not_permitted", NOT_PERMITTED_MESSAGE)],
});

const NO_FILE = (): ServiceRefusal => ({
  ok: false,
  issues: [issue(["fileId"], "unknown_file", "The record has no such file.")],
});

export function preservationOperations(run: Runner, mayChange: PlaceCheck): PreservationOperations {
  const history = (name: string, context: unknown, recordId: RecordId, fileId: string) =>
    run(name, context, async (tx, who): Promise<ServiceResult<FileHistory>> => {
      if (!isRecordId(recordId)) {
        return {
          ok: false,
          issues: [issue(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.")],
        };
      }
      const allowed = await mayChange(tx, who, recordId, "share", []);
      if (!allowed.ok) return allowed;
      const found = await readFileHistory(tx, who.organizationId, recordId, fileId);
      return found === undefined ? NO_FILE() : { ok: true, value: found };
    });
  return {
    async fileHistory(context, recordId, fileId) {
      return history("fileHistory", context, recordId, fileId);
    },

    async fileHistoryPremis(context, recordId, fileId) {
      const found = await history("fileHistoryPremis", context, recordId, fileId);
      if (!found.ok) return found;
      const { premisOfHistory } = await import("./premis-history.js");
      return { ok: true, value: premisOfHistory(found.value) };
    },

    async formatReport(context) {
      return run("formatReport", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return NOT_PERMITTED();
        const summary = await formatSummary(tx, who.organizationId);
        const atRisk = await contentsAtRisk(tx, who.organizationId);
        const copies = await preservationCopySummary(tx, who.organizationId);
        return { ok: true, value: Object.freeze({ ...summary, atRisk, copies }) };
      });
    },

    async fixityReport(context) {
      return run("fixityReport", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return NOT_PERMITTED();
        const summary = await fixitySummary(tx, who.organizationId);
        const failing = await failingContents(tx, who.organizationId);
        const second = await secondCopySummary(tx, who.organizationId);
        return { ok: true, value: Object.freeze({ ...summary, failingFiles: failing, second }) };
      });
    },

    async identifyFormatsAgain(context) {
      return run("identifyFormatsAgain", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return NOT_PERMITTED();
        const asked = await requestFormatIdentification(tx, who.organizationId);
        return { ok: true, value: Object.freeze({ asked }) };
      });
    },
  };
}
