/**
 * EAD import through the service (T-059c2, D-107, D-140, D-141).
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
 *   0077) in the same transaction: all or nothing. Never published, never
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
import {
  cleanFileName,
  isPlainObject,
  isTemplateKey,
  issue,
  planEadImport,
  readEad,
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
  readonly earlier: readonly EadImportEntry[];
}

export interface EadImportDone {
  readonly importId: string;
  readonly topRecordId: string;
  readonly created: number;
}

/** An import's original file, as uploaded. */
export interface EadImportOriginal {
  readonly name: string;
  readonly content: Uint8Array;
}

export interface EadImportOperations {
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
}

export interface CheckedImportInput extends EadImportInput {
  readonly sha256: string;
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
      sha256: createHash("sha256").update(bytes).digest("hex"),
    }),
  };
}

/** The file read and planned against the organization's template as it is now. */
export async function planFromInput(
  tx: Queryable,
  organizationId: OrganizationId,
  input: CheckedImportInput,
): Promise<ServiceResult<{ plan: EadImportPlan; template: FieldTemplate }>> {
  const stored = await readTemplate(tx, organizationId, input.templateKey);
  if (!stored?.ok) {
    return refusal(["templateKey"], "unknown_template", "The organization has no such template.");
  }
  const read = readEad(input.content);
  if (!read.ok) {
    return {
      ok: false,
      issues: read.issues.map((i) => issue(["content", ...i.path], i.code, i.message)),
    };
  }
  const plan = planEadImport(read.value, {
    template: stored.value.template,
    ...(input.identifierType === undefined ? {} : { identifierType: input.identifierType }),
    ...(input.fillMissing === true ? { fillMissing: true } : {}),
  });
  if (!plan.ok) return plan;
  return { ok: true, value: { plan: plan.value, template: stored.value.template } };
}

export function dryRunOf(plan: EadImportPlan, earlier: readonly EadImportEntry[]): EadImportDryRun {
  return Object.freeze({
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
    earlier,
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
