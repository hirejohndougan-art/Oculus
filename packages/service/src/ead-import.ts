/**
 * EAD import through the service (T-059c2, D-107, D-141, D-142).
 *
 * - `planEadImport` is the dry run: the file is read (`readEad`, its own
 *   caps), planned against the organization's template as it is now
 *   (`planEadImport` in core), and answered with the report, each unit's
 *   title, level, missing and filled fields, and the earlier imports of the
 *   same file. Nothing is written.
 * - `importEad` does it: in one transaction, under the organization's
 *   arrangement lock (so two imports of one file can't both pass the "not
 *   imported before" check), the file is planned again from the same
 *   bytes, refused if blocked or imported before (unless `asCopy`), and
 *   every unit is made as a draft by `createRecord`'s own work, top down,
 *   each under its parent, each holding its imported identifiers. The
 *   original file and the import are recorded (`ead_imports`, migration
 *   0127) in the same transaction: all or nothing. Never published, never
 *   over an existing record.
 *
 * Who: both need what making a top-level archival unit at the working site
 * needs (`records.create` there, D-072); the import checks every unit as
 * `createRecord` does.
 *
 * The input is checked here, before anything is read: the bytes as a
 * Uint8Array of at most `MAX_EAD_IMPORT_BYTES`, the name (core
 * `cleanFileName`), a template key, and the optional identifier type,
 * `fillMissing` and `asCopy`.
 */
import { createHash } from "node:crypto";
import type { EadImportJobStarted, EadImportJobStatus } from "./ead-import-jobs.js";
import { eadReadsOnCallingThread, runEadPlan } from "./ead-offthread.js";
import {
  cleanFileName,
  isPlainObject,
  isTemplateKey,
  issue,
  type ArchivalLevel,
  type EadImportPlan,
  type EadImportReport,
  type FieldTemplate,
  type Issue,
} from "@oculus/core";
import {
  MAX_EAD_IMPORT_BYTES,
  findEadImports,
  readTemplate,
  type EadImportEntry,
  type EadImportListed,
  type Queryable,
} from "@oculus/db";
import type { OrganizationId } from "@oculus/core";
import type { ServiceResult } from "./service.js";

/** The import's input, as the API gives it. */
export interface EadImportInput {
  readonly content: Uint8Array;
  readonly fileName: string;
  readonly templateKey: string;
  readonly identifierType?: string;
  readonly fillMissing?: boolean;
  readonly asCopy?: boolean;
  /**
   * The session the upload came in on: the import is refused
   * (`session_ended`) unless it is still that person's live session when
   * the units are made (S-060b, as `attachFile`).
   */
  readonly sessionId?: string;
  /**
   * `"marc"` (T-135b, D-325): the file is one MARC 21 record, read into EAD
   * 2002 to be planned and imported; the MARC file itself is the original
   * kept, scanned and checked for an earlier import.
   */
  readonly from?: "marc";
}

/** One unit in the dry run, without its values (they are in the file). */
export interface EadImportUnitSummary {
  readonly path: readonly number[];
  readonly parent: number | null;
  readonly level: ArchivalLevel;
  readonly title: string;
  readonly staffOnly: boolean;
  readonly filled: readonly string[];
  readonly missing: readonly string[];
}

export interface EadImportDryRun {
  readonly report: EadImportReport;
  readonly units: readonly EadImportUnitSummary[];
  /** Earlier imports of the same file (by content); empty if none. */
  readonly earlier: readonly EadImportEarlier[];
  /** True when the file has more units than one request imports: start it as a background import (D-197). */
  readonly needsJob: boolean;
  /**
   * About how long the units take to make, during which nobody else at the
   * organization can add or move archival units (S-121).
   */
  readonly lockSeconds: number;
  /** A MARC file's (T-135b): fields kept as notes and values left out while it was read. */
  readonly marcNotices?: readonly Issue[];
}

/**
 * An earlier import as the dry run tells it. `topRecordId` and `createdBy`
 * are null when the top unit is gone or is one the person can't view (an
 * import made at another site): the import is still told, since importing
 * the file again would be refused.
 */
export interface EadImportEarlier {
  readonly id: string;
  readonly unitCount: number;
  readonly staffOnlyUnits: number;
  readonly asCopy: boolean;
  readonly createdAt: string;
  readonly topRecordId: string | null;
  readonly createdBy: string | null;
  /**
   * Whether its top unit was deleted since (S-097c): a unit with units under
   * it can't be deleted, so the units it made are gone (or were moved out).
   */
  readonly unitsDeleted: boolean;
  /** Whether a system manager removed its original file (S-097c). */
  readonly originalRemoved: boolean;
}

/** The longest file identifier kept with an import (the table's check). */
export const MAX_EAD_FILE_ID_LENGTH = 1000;

/** The file's `eadid`/`recordid` as the import's row keeps it: its first 1,000 characters. */
export function storedFileId(fileId: string | undefined): string | undefined {
  if (fileId === undefined || fileId.length <= MAX_EAD_FILE_ID_LENGTH) return fileId;
  const whole = Array.from(fileId.slice(0, MAX_EAD_FILE_ID_LENGTH + 1))
    .slice(0, -1)
    .join("");
  return whole.trim() === "" ? undefined : whole.trim();
}

export interface EadImportDone {
  readonly importId: string;
  readonly topRecordId: string;
  readonly created: number;
  /** How many of the units made are staff-only in the file: not to be published unread. */
  readonly staffOnly: number;
}

/**
 * The most units one import makes in one request. Each unit is made by
 * `createRecord`'s own work inside one transaction that holds the
 * organization's arrangement lock (about 5 ms a unit, D-841), so a request that waits for it is kept to what a person will
 * wait for. A larger file is imported as a background job
 * (`MAX_EAD_JOB_UNITS`, D-197).
 */
export const MAX_EAD_IMPORT_UNITS = 5000;

/**
 * The most units one background import makes (S-097b, D-197; raised from
 * 25,000 by S-122, D-841): still one transaction under the arrangement lock,
 * so other staff's arrangement work at the organization waits as long as the
 * units take, about five minutes at this size. Past this, split the file.
 */
export const MAX_EAD_JOB_UNITS = 60_000;

/** About how long a unit takes to make, and one with a number of its own, in ms (measured, D-841). */
export const EAD_UNIT_MS = 4;
export const EAD_NUMBERED_UNIT_MS = 7;

/** What a background import reports and obeys while it runs (S-097b, D-197). */
export interface EadImportHooks {
  /** The most units this import may make; default `MAX_EAD_IMPORT_UNITS`. */
  readonly maxUnits?: number;
  readonly stage?: (stage: EadImportStage) => void;
  /** After each unit: how many are made of how many. */
  readonly progress?: (made: number, total: number) => void;
  /** Asked before each unit: true rolls the whole import back. */
  readonly cancelled?: () => boolean;
}

export type EadImportStage = "queued" | "scanning" | "planning" | "making" | "keeping";

/** An import's original file, as uploaded. */
export interface EadImportOriginal {
  readonly name: string;
  readonly content: Uint8Array;
}

export interface EadImportOperations {
  /**
   * Whether the person may import at the working site at all (what the dry
   * run and the import both need), asked before a file is read (T-059c3).
   */
  mayImportEad(context: unknown): Promise<ServiceResult<true>>;
  /** The dry run (see the module header). Writes nothing. */
  planEadImport(context: unknown, input: unknown): Promise<ServiceResult<EadImportDryRun>>;
  /** The import, all or nothing (see the module header). */
  importEad(context: unknown, input: unknown): Promise<ServiceResult<EadImportDone>>;
  /**
   * The original file of an import (T-059c3), for someone who may edit its
   * top unit (`records.edit` there): it holds what EAD marked staff-only.
   * An import whose top unit was deleted, another organization's, a missing
   * one and one the person may not have are all `unknown_import`.
   */
  eadImportOriginal(context: unknown, importId: string): Promise<ServiceResult<EadImportOriginal>>;
  /**
   * The organization's imports, newest first, a page at a time (S-097c):
   * system managers only, without the files' bytes. `options.before` is the
   * last import of the page before.
   */
  listEadImports(
    context: unknown,
    options?: { readonly before?: string },
  ): Promise<ServiceResult<readonly EadImportListed[]>>;
  /**
   * Removes an import's original file (S-097c): system managers only. The
   * import stays recorded, with who removed the file, when and why
   * (`options.reason`, optional, 1 to 2,000 characters); the units it made
   * are untouched. A removed original is `original_removed` from then on.
   */
  removeEadImportOriginal(
    context: unknown,
    importId: string,
    options?: { readonly reason?: string },
  ): Promise<ServiceResult<EadImportListed>>;
  /**
   * Starts the same import as a background job (S-097b, D-197): who may
   * import, the session and the input are checked now; the scan, the plan
   * and the units follow in the background, still all or nothing, up to
   * `MAX_EAD_JOB_UNITS`. Answers the job's ID at once. One job at a time
   * per organization (`import_running`), a few in the process (`busy`).
   * With `later`, for a process that ends with its answer (S-1468), the file
   * is kept for the host's background job (`runKeptEadImport`).
   */
  startEadImportJob(
    context: unknown,
    input: unknown,
    options?: { readonly later?: boolean },
  ): Promise<ServiceResult<EadImportJobStarted>>;
  /**
   * The import of a file kept that way, by the background job only: as the
   * person who started it, every check made again, still all or nothing.
   */
  runKeptEadImport(
    context: unknown,
    input: unknown,
    hooks: EadImportHooks,
  ): Promise<ServiceResult<EadImportDone>>;
  /** A job's state, for the person who started it only; anyone else gets `unknown_job`. */
  eadImportJob(context: unknown, jobId: string): Promise<ServiceResult<EadImportJobStatus>>;
  /**
   * The person's own jobs, running or ended within the hour, newest first
   * (S-121): how a screen opened again finds the import it started.
   */
  eadImportJobs(context: unknown): Promise<ServiceResult<readonly EadImportJobStatus[]>>;
  /** Asks a job to stop: before its units are made it makes nothing; while they are made it rolls back. */
  cancelEadImportJob(context: unknown, jobId: string): Promise<ServiceResult<EadImportJobStatus>>;
}

export interface CheckedImportInput extends EadImportInput {
  readonly sha256: string;
  /** A MARC file read into EAD 2002 (T-135b): what is planned and imported. */
  readonly eadContent?: Uint8Array;
  readonly marcNotices?: readonly Issue[];
}

function refusal<T>(path: (string | number)[], code: string, message: string): ServiceResult<T> {
  return { ok: false, issues: [issue(path, code, message)] };
}

function ownValue(obj: object, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(obj, key);
  return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
}

/** The input, checked and copied (the bytes copied too: the caller can't change them later). */
export function readImportInput(input: unknown): ServiceResult<CheckedImportInput> {
  if (!isPlainObject(input)) {
    return refusal([], "invalid_request", "The import needs a file, its name and a template.");
  }
  const allowed = new Set([
    "content",
    "fileName",
    "templateKey",
    "identifierType",
    "fillMissing",
    "asCopy",
    "sessionId",
    "from",
  ]);
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string" || !allowed.has(key)) {
      return refusal([], "invalid_request", `${String(key)} is not part of an import.`);
    }
  }
  const content = ownValue(input, "content");
  if (!(content instanceof Uint8Array) || content.byteLength === 0) {
    return refusal(["content"], "no_file", "Choose an EAD file to import.");
  }
  if (content.byteLength > MAX_EAD_IMPORT_BYTES) {
    return refusal(
      ["content"],
      "file_too_large",
      `An EAD file can be at most ${String(MAX_EAD_IMPORT_BYTES / 2 ** 20)} MB.`,
    );
  }
  const name = cleanFileName(ownValue(input, "fileName"));
  if (name === undefined) {
    return refusal(["fileName"], "invalid_file_name", "The file's name can't be used.");
  }
  const templateKey = ownValue(input, "templateKey");
  if (!isTemplateKey(templateKey)) {
    return refusal(["templateKey"], "invalid_template_key", "Choose a template for the units.");
  }
  const identifierType = ownValue(input, "identifierType");
  if (identifierType !== undefined && typeof identifierType !== "string") {
    return refusal(["identifierType"], "invalid_identifier_type", "That isn't an identifier type.");
  }
  const flags: Record<string, boolean> = {};
  for (const key of ["fillMissing", "asCopy"]) {
    const value = ownValue(input, key);
    if (value !== undefined && typeof value !== "boolean") {
      return refusal([key], "invalid_request", `${key} is true or false.`);
    }
    if (value === true) flags[key] = true;
  }
  const sessionId = ownValue(input, "sessionId");
  if (sessionId !== undefined && typeof sessionId !== "string") {
    return refusal(["sessionId"], "invalid_request", "That isn't a session.");
  }
  const from = ownValue(input, "from");
  if (from !== undefined && from !== "marc") {
    return refusal(["from"], "invalid_request", 'from is "marc" or left out.');
  }
  const bytes = new Uint8Array(content);
  return {
    ok: true,
    value: Object.freeze({
      content: bytes,
      fileName: name,
      templateKey,
      ...(identifierType === undefined ? {} : { identifierType }),
      ...(flags.fillMissing === true ? { fillMissing: true } : {}),
      ...(flags.asCopy === true ? { asCopy: true } : {}),
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(from === "marc" ? { from: "marc" as const } : {}),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    }),
  };
}

/**
 * `readImportInput`, then a MARC file (`from: "marc"`, T-135b) read into
 * EAD 2002 for planning; the MARC file stays the original. The MARC reader
 * is loaded here, not at start-up (S-188b).
 */
export async function readImportInputWithMarc(
  input: unknown,
): Promise<ServiceResult<CheckedImportInput>> {
  const checked = readImportInput(input);
  if (!checked.ok || checked.value.from !== "marc") return checked;
  const { marcToEad } = await import("@oculus/core/marc");
  const converted = marcToEad(checked.value.content);
  if (!converted.ok) {
    return {
      ok: false,
      issues: converted.issues.map((i) => issue(["content", ...i.path], i.code, i.message)),
    };
  }
  return {
    ok: true,
    value: Object.freeze({
      ...checked.value,
      eadContent: new TextEncoder().encode(converted.value.xml),
      marcNotices: Object.freeze([...converted.value.notices]),
    }),
  };
}

/** The file read and planned against the organization's template as it is now. */
export async function planFromInput(
  tx: Queryable,
  organizationId: OrganizationId,
  input: CheckedImportInput,
  maxUnits: number = MAX_EAD_JOB_UNITS,
): Promise<ServiceResult<{ plan: EadImportPlan; template: FieldTemplate }>> {
  const stored = await readTemplate(tx, organizationId, input.templateKey);
  if (!stored?.ok) {
    return refusal(["templateKey"], "unknown_template", "The organization has no such template.");
  }
  // Read and planned off this thread (S-069b2): a large file takes seconds
  // and hundreds of megabytes, and this is the thread every request uses.
  const result = await runEadPlan({
    content: input.eadContent ?? input.content,
    maxUnits,
    options: {
      template: stored.value.template,
      ...(input.identifierType === undefined ? {} : { identifierType: input.identifierType }),
      ...(input.fillMissing === true ? { fillMissing: true } : {}),
    },
  });
  if ("tooManyUnits" in result) {
    return refusal(
      ["content"],
      "too_many_units",
      result.limit !== undefined || eadReadsOnCallingThread()
        ? `This file describes ${String(result.tooManyUnits)} units; on this server one import can make at most ${String(result.limit ?? maxUnits)}. Split the file (for example, one file per series) and import the parts.`
        : `This file describes ${String(result.tooManyUnits)} units; one import can make at most ${String(maxUnits)}. Split the file (for example, one file per series) and import the parts.${maxUnits < MAX_EAD_JOB_UNITS ? ` An import in the background takes up to ${String(MAX_EAD_JOB_UNITS)} units.` : ""}`,
    );
  }
  if (!result.ok) {
    if (result.stage === "plan") return { ok: false, issues: [...result.issues] };
    return {
      ok: false,
      issues: result.issues.map((i) => issue(["content", ...i.path], i.code, i.message)),
    };
  }
  const plan = { ok: true as const, value: result.plan };
  return { ok: true, value: { plan: plan.value, template: stored.value.template } };
}

export function dryRunOf(
  plan: EadImportPlan,
  earlier: readonly EadImportEntry[],
  hidden: ReadonlySet<string>,
): EadImportDryRun {
  return Object.freeze({
    needsJob: plan.units.length > MAX_EAD_IMPORT_UNITS,
    lockSeconds: Math.ceil(
      plan.units.reduce(
        (ms, u) => ms + (u.identifiers.length > 0 ? EAD_NUMBERED_UNIT_MS : EAD_UNIT_MS),
        0,
      ) / 1000,
    ),
    report: plan.report,
    units: Object.freeze(
      plan.units.map((u) =>
        Object.freeze({
          path: u.path,
          parent: u.parent,
          level: u.level,
          title: u.title,
          staffOnly: u.staffOnly,
          filled: u.filled,
          missing: u.missing,
        }),
      ),
    ),
    earlier: Object.freeze(
      earlier.map((e) => {
        const seen = e.topRecordId !== null && !hidden.has(e.topRecordId);
        return Object.freeze({
          id: e.id,
          unitCount: e.unitCount,
          staffOnlyUnits: e.staffOnlyUnits,
          asCopy: e.asCopy,
          createdAt: e.createdAt,
          topRecordId: seen ? e.topRecordId : null,
          createdBy: seen ? e.createdBy : null,
          unitsDeleted: e.topRecordId === null,
          originalRemoved: e.originalRemoved,
        });
      }),
    ),
  });
}

/** Why a blocked plan can't be imported: one issue per unit, naming its missing fields. */
export function blockedIssues(plan: EadImportPlan): Issue[] {
  const out: Issue[] = [];
  plan.units.forEach((u, i) => {
    if (u.missing.length === 0) return;
    out.push(
      issue(
        ["units", i],
        "import_blocked",
        `${u.title} has no value for ${u.missing.join(", ")}, which the template requires.`,
      ),
    );
  });
  return out.slice(0, 100);
}

export { findEadImports };
