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
import { isRecordId, issue, textProblem, type OrganizationId, type RecordId } from "@oculus/core";
import { storedFileById, type Queryable } from "@oculus/db";
import type { FormatReason, MarkableRisk } from "@oculus/core/format-registry";
import {
  MAX_RISK_FILES,
  fileHistory as readFileHistory,
  type FileHistory,
  contentsAtRisk,
  failingContents,
  filesOfRisk,
  formatRiskMarks,
  formatsHeld,
  markFormatRisk,
  unmarkFormatRisk,
  fixitySummary,
  formatSummary,
  preservationCopySummary,
  requestFormatIdentification,
  readTechnicalMetadata,
  secondCopySummary,
  technicalSummary,
  type ContentAtRisk,
  type FailingContent,
  type FileOfRisk,
  type FixitySummary,
  type FormatSummary,
  type PreservationCopySummary,
  type SavedTechnicalMetadata,
  type SecondCopySummary,
  type TechnicalSummary,
} from "@oculus/db/on-demand";
import {
  NOT_PERMITTED_MESSAGE,
  nagpraKeepsFiles,
  nagpraKept,
  nagpraViewer,
  readAccess,
} from "./access.js";
import type { Runner } from "./admin.js";
import type { PlaceCheck } from "./files.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The Formats report: counts by format and risk, and the contents at risk by name. */
export interface FormatReport extends FormatSummary {
  readonly atRisk: readonly ContentAtRisk[];
  /** Preservation copies made, and the originals waiting by why (T-144b4, D-546). */
  readonly copies: PreservationCopySummary;
  /** Technical metadata read, waiting, and read only in part (S-591). */
  readonly technical: TechnicalSummary;
}

/** The Fixity report: counts over the contents still stored, and the failing ones by name. */
export interface FixityReport extends FixitySummary {
  readonly failingFiles: readonly FailingContent[];
  /** The second location's copies (T-144b7, D-549): made, waiting and failing. */
  readonly second: SecondCopySummary;
}

/** One format of the registry (S-590, D-770). */
export interface RegistryEntry {
  /** Its PRONOM identifier, or its media type where it has none. */
  readonly key: string;
  readonly puid: string | null;
  readonly name: string;
  readonly version: string | null;
  /** The class that counts: the organization's mark, else Oculus's own. */
  readonly risk: MarkableRisk;
  /** Oculus's own class, and why. */
  readonly ownRisk: MarkableRisk;
  readonly ownReason: FormatReason;
  /** The organization's own mark, when it made one. */
  readonly mark: {
    readonly reason: string;
    readonly byName: string | null;
    readonly at: string;
  } | null;
  /** How many of the organization's stored files have it. */
  readonly files: number;
}

/** A page of the at-risk report: every file, with its record. */
export interface RiskFilesPage {
  readonly files: readonly FileOfRisk[];
  /** What `after` takes for the next page, or null at the end. */
  readonly next: string | null;
}

/** The longest reason for a mark. */
export const MAX_MARK_REASON = 500;

export interface PreservationOperations {
  /** The format-risk registry (S-590). System managers only. */
  formatRegistry(
    context: unknown,
  ): Promise<ServiceResult<{ readonly formats: readonly RegistryEntry[] }>>;
  /**
   * Marks a format with a risk class and why, or, with `risk` null, takes
   * the mark away so Oculus's own class counts again. System managers only.
   */
  setFormatRisk(
    context: unknown,
    input: { readonly key: unknown; readonly risk: unknown; readonly reason?: unknown },
  ): Promise<ServiceResult<{ readonly key: string }>>;
  /** Every stored file in an at-risk (or unidentified) format, a page at a time. System managers only. */
  filesAtRisk(
    context: unknown,
    input: { readonly risk?: unknown; readonly key?: unknown; readonly after?: unknown },
  ): Promise<ServiceResult<RiskFilesPage>>;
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
  /**
   * One record file's technical metadata (S-591), or null when the
   * background job hasn't read it yet. Whoever may list the record's files;
   * a record marked under NAGPRA keeps it as it keeps the file (D-605).
   */
  fileTechnicalMetadata(
    context: unknown,
    recordId: RecordId,
    fileId: string,
  ): Promise<ServiceResult<SavedTechnicalMetadata | null>>;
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
  /** Runs for a system manager; refuses everyone else. */
  const managers = <T>(
    name: string,
    context: unknown,
    work: (
      tx: Queryable,
      who: { readonly organizationId: OrganizationId; readonly actor: string },
    ) => Promise<ServiceResult<T>>,
  ): Promise<ServiceResult<T>> =>
    run(name, context, async (tx, who): Promise<ServiceResult<T>> => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      if (!access.value.systemManager) return NOT_PERMITTED();
      return work(tx, who);
    });
  return {
    async formatRegistry(context) {
      const { FORMAT_REGISTRY, formatReason } = await import("@oculus/core/format-registry");
      return managers("formatRegistry", context, async (tx, who) => {
        const held = new Map((await formatsHeld(tx, who.organizationId)).map((f) => [f.key, f]));
        const marks = new Map(
          (await formatRiskMarks(tx, who.organizationId)).map((m) => [m.key, m]),
        );
        const entry = (
          own: Pick<RegistryEntry, "key" | "puid" | "name" | "version" | "ownRisk" | "ownReason">,
        ): RegistryEntry => {
          const mark = marks.get(own.key);
          return Object.freeze({
            ...own,
            risk: mark?.risk ?? own.ownRisk,
            mark:
              mark === undefined
                ? null
                : Object.freeze({ reason: mark.reason, byName: mark.byName, at: mark.at }),
            files: held.get(own.key)?.files ?? 0,
          });
        };
        const formats = FORMAT_REGISTRY.map((f) =>
          entry({
            key: f.key,
            puid: f.puid,
            name: f.name,
            version: f.version,
            ownRisk: f.risk,
            ownReason: f.reason,
          }),
        );
        const listed = new Set(formats.map((f) => f.key));
        // Formats only Siegfried names: held now, or marked before their files went.
        for (const f of held.values()) {
          if (listed.has(f.key)) continue;
          listed.add(f.key);
          formats.push(
            entry({
              key: f.key,
              puid: f.puid,
              name: f.name,
              version: f.version,
              ownRisk: f.risk,
              ownReason: formatReason(f.key, f.risk),
            }),
          );
        }
        for (const m of marks.values()) {
          if (listed.has(m.key)) continue;
          formats.push(
            entry({
              key: m.key,
              puid: m.key.startsWith("fmt/") || m.key.startsWith("x-fmt/") ? m.key : null,
              name: m.name,
              version: null,
              ownRisk: "at_risk",
              ownReason: "not_listed",
            }),
          );
        }
        return { ok: true, value: Object.freeze({ formats: Object.freeze(formats) }) };
      });
    },

    async setFormatRisk(context, input) {
      const { FORMAT_REGISTRY, isFormatKey, isMarkableRisk } =
        await import("@oculus/core/format-registry");
      return managers("setFormatRisk", context, async (tx, who) => {
        const { key, risk } = input;
        if (!isFormatKey(key)) {
          return {
            ok: false,
            issues: [issue(["key"], "unknown_format", "That isn't a format's identifier.")],
          };
        }
        if (risk === null) {
          await unmarkFormatRisk(tx, who.organizationId, key);
          return { ok: true, value: Object.freeze({ key }) };
        }
        if (!isMarkableRisk(risk)) {
          return {
            ok: false,
            issues: [issue(["risk"], "invalid", "Choose preferred, acceptable or at risk.")],
          };
        }
        const reason = typeof input.reason === "string" ? input.reason.trim() : "";
        if (reason === "") {
          return { ok: false, issues: [issue(["reason"], "required", "Say why in a few words.")] };
        }
        if (reason.length > MAX_MARK_REASON) {
          return {
            ok: false,
            issues: [
              issue(["reason"], "too_long", `At most ${String(MAX_MARK_REASON)} characters.`),
            ],
          };
        }
        const problem = textProblem(reason);
        if (problem !== undefined || /[\p{Cc}]/u.test(reason)) {
          return {
            ok: false,
            issues: [issue(["reason"], "invalid", problem ?? "The reason is one line of text.")],
          };
        }
        // Only a format that Oculus lists or a stored file has, so a slip isn't kept.
        const name =
          FORMAT_REGISTRY.find((f) => f.key === key)?.name ??
          (await formatsHeld(tx, who.organizationId)).find((f) => f.key === key)?.name ??
          (await formatRiskMarks(tx, who.organizationId)).find((m) => m.key === key)?.name;
        if (name === undefined) {
          return {
            ok: false,
            issues: [
              issue(
                ["key"],
                "unknown_format",
                "No stored file has that format, and it isn't listed.",
              ),
            ],
          };
        }
        await markFormatRisk(tx, who.organizationId, { key, name, risk, reason }, who.actor);
        return { ok: true, value: Object.freeze({ key }) };
      });
    },

    async filesAtRisk(context, input) {
      const { isFormatKey } = await import("@oculus/core/format-registry");
      return managers("filesAtRisk", context, async (tx, who) => {
        const refuse = (field: string, message: string): ServiceRefusal => ({
          ok: false,
          issues: [issue([field], "invalid", message)],
        });
        const risk = input.risk ?? "at_risk";
        if (risk !== "at_risk" && risk !== "unidentified") {
          return refuse("risk", "Ask for files at risk or not identified.");
        }
        const { key } = input;
        if (key !== undefined && !isFormatKey(key)) {
          return refuse("key", "That isn't a format's identifier.");
        }
        let after: { key: string; fileId: string } | undefined;
        if (input.after !== undefined) {
          const [from, fileId, ...rest] =
            typeof input.after === "string" ? input.after.split("~") : [];
          if (!isFormatKey(from) || !isRecordId(fileId) || rest.length > 0) {
            return refuse("after", "That isn't a page of this list.");
          }
          after = { key: from, fileId };
        }
        const found = await filesOfRisk(tx, who.organizationId, {
          risk,
          ...(key === undefined ? {} : { key }),
          ...(after === undefined ? {} : { after }),
          limit: MAX_RISK_FILES + 1,
        });
        const files = found.slice(0, MAX_RISK_FILES);
        const last = files.at(-1);
        return {
          ok: true,
          value: Object.freeze({
            files: Object.freeze(files),
            next:
              found.length > MAX_RISK_FILES && last !== undefined
                ? `${last.key}~${last.fileId}`
                : null,
          }),
        };
      });
    },

    async fileHistory(context, recordId, fileId) {
      return history("fileHistory", context, recordId, fileId);
    },

    async fileTechnicalMetadata(context, recordId, fileId) {
      return run(
        "fileTechnicalMetadata",
        context,
        async (tx, who): Promise<ServiceResult<SavedTechnicalMetadata | null>> => {
          if (!isRecordId(recordId)) {
            return {
              ok: false,
              issues: [
                issue(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID."),
              ],
            };
          }
          const allowed = await mayChange(tx, who, recordId, "share", []);
          if (!allowed.ok) return allowed;
          const file = await storedFileById(tx, who.organizationId, recordId, fileId);
          if (file === undefined) return NO_FILE();
          const kept = await nagpraKeepsFiles(
            tx,
            who.organizationId,
            recordId,
            nagpraViewer(allowed.checker, recordId, allowed.place),
          );
          if (kept) return nagpraKept();
          const found = await readTechnicalMetadata(tx, who.organizationId, file.sha256);
          return { ok: true, value: found ?? null };
        },
      );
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
        const technical = await technicalSummary(tx, who.organizationId);
        return { ok: true, value: Object.freeze({ ...summary, atRisk, copies, technical }) };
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
