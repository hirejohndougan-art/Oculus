/**
 * The Omeka S import's real port (T-093c, D-526, D-527).
 *
 * `serviceOmekaImportPort` carries out `runOmekaImport`'s steps through the
 * ordinary service operations, as the admin who started the import (the
 * context's actor, working in the target site), so every permission, check,
 * lock and the approval step apply and the change log names them:
 *
 * - `prepare`: the template's new fields (those the plan's template has and
 *   the stored one lacks) with `saveTemplate`, then the `omeka_id`
 *   identifier type ("Former Omeka ID", staff only, unique for all time)
 *   with `saveIdentifierType` when the organization has none;
 * - `findByOmekaId`: `findOmekaRecords` below (the identifier lookup), then
 *   `readRecord`, and `listFiles` for an asset's file;
 * - `create`/`update`: `createRecord` (with the `omeka_id` identifier) and
 *   `updateRecord`; a published record the approval step holds is proposed
 *   for review instead (`proposeRecordChange`) and reported as
 *   `proposed_for_review`, so the public sees nothing new until approved;
 * - `attach`: the snapshot's original streamed through the file store's
 *   normal upload (`mayAttachFile`, `receive`, `attachFile`: the size
 *   limits, checksums, the virus scan queue, thumbnails and tiles), refused
 *   when its checksum isn't the one the snapshot recorded;
 * - `publish`: `publish` (core's publish check);
 * - redirects: `listSiteRedirects` and `saveSiteRedirect` (`create`), a path
 *   that already has a redirect left as it is.
 *
 * `findOmekaRecords` is the one service operation this module adds: which
 * records hold an Omeka resource ID as a current `omeka_id` identifier, for
 * system managers only (the import is theirs, T-099). It answers IDs only;
 * the port then reads each with `readRecord`, which checks it as always.
 */
import { createReadStream } from "node:fs";
import { isAbsolute, join, normalize, sep } from "node:path";
import { isRecordId, issue, type FieldTemplate, type RecordId } from "@oculus/core";
import { OMEKA_ID_TYPE, type OmekaAssetPlan, type OmekaImportPlan } from "@oculus/core/omeka";
import { sql } from "@oculus/db";
import { notPermitted, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { FileStore } from "./file-store.js";
import type {
  OmekaFoundRecord,
  OmekaImportPort,
  OmekaRecordDraft,
  PortResult,
} from "./omeka-import.js";
import type { RecordService, ServiceContext, ServiceResult } from "./service.js";

/** The `omeka_id` identifier type the import adds when it is missing. */
export const OMEKA_ID_TYPE_DEFINITION = Object.freeze({
  key: OMEKA_ID_TYPE,
  label: "Former Omeka ID",
  uniqueness: "all_time" as const,
});

/** The note each of the import's saves leaves in the change log. */
export const OMEKA_IMPORT_REASON = "Imported from Omeka S (T-093)";

/** The most records one Omeka ID may name before the lookup stops (it should name one). */
const MAX_FOUND = 5;

export interface OmekaImportOperations {
  /**
   * The records of the organization holding `omekaId` as a current
   * `omeka_id` identifier, at most a few (the type is unique, so one).
   * System managers only.
   */
  findOmekaRecords(
    context: ServiceContext,
    omekaId: unknown,
  ): Promise<ServiceResult<readonly RecordId[]>>;
}

export function omekaImportOperations(run: Runner): OmekaImportOperations {
  return {
    findOmekaRecords(context, omekaId) {
      return run("findOmekaRecords", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return notPermitted();
        if (typeof omekaId !== "number" || !Number.isSafeInteger(omekaId) || omekaId < 1) {
          return {
            ok: false,
            issues: [issue(["omekaId"], "invalid_omeka_id", "An Omeka ID is a positive number.")],
          };
        }
        const rows = await tx.rows<{ id: string }>(sql`
          SELECT record_id::text AS id FROM public.record_identifiers
          WHERE organization_id = ${who.organizationId}::uuid
            AND type_key = ${OMEKA_ID_TYPE}::text AND value = ${String(omekaId)}::text
          ORDER BY record_id LIMIT ${MAX_FOUND}::integer`);
        const ids = rows.map((r) => r.id).filter((id): id is RecordId => isRecordId(id));
        return { ok: true, value: Object.freeze(ids) };
      });
    },
  };
}

/** The service operations the port is made of (the whole service fits). */
export type OmekaPortService = Pick<
  RecordService,
  | "findOmekaRecords"
  | "readTemplate"
  | "saveTemplate"
  | "listIdentifierTypes"
  | "saveIdentifierType"
  | "readRecord"
  | "createRecord"
  | "updateRecord"
  | "proposeRecordChange"
  | "publish"
  | "listFiles"
  | "mayAttachFile"
  | "attachFile"
  | "listSiteRedirects"
  | "saveSiteRedirect"
>;

export interface OmekaPortOptions {
  readonly service: OmekaPortService;
  /** The admin who started the import, working in the target site (`siteId`). */
  readonly context: ServiceContext;
  /** The file store the service attaches to (only `receive` and `discard`). */
  readonly files: Pick<FileStore, "receive" | "discard">;
  /** The snapshot's folder: each asset's `file.path` is inside it. */
  readonly snapshotDir: string;
  /** Stops a file being read. */
  readonly signal?: AbortSignal;
}

const code = (r: { readonly issues: readonly { readonly code: string }[] }): string =>
  r.issues[0]?.code ?? "refused";

/** The snapshot's file for `path`, or undefined when it would leave the folder. */
export function snapshotFilePath(snapshotDir: string, path: string): string | undefined {
  if (path === "" || isAbsolute(path) || path.includes("\0") || path.includes("\\")) {
    return undefined;
  }
  const clean = normalize(path);
  if (clean === ".." || clean.startsWith(`..${sep}`) || clean.split(sep).includes("..")) {
    return undefined;
  }
  return join(snapshotDir, clean);
}

/** The plan's template's fields the stored template lacks, in the plan's order. */
export function missingTemplateFields(
  stored: FieldTemplate,
  planned: FieldTemplate,
): FieldTemplate["fields"] {
  const have = new Set(stored.fields.map((f) => f.key));
  return planned.fields.filter((f) => !have.has(f.key));
}

/** The port over the service (see the module header). */
export function serviceOmekaImportPort(options: OmekaPortOptions): OmekaImportPort {
  const { service, context, files, snapshotDir } = options;
  const siteId = context.siteId ?? null;
  const reason = OMEKA_IMPORT_REASON;

  /** The record's content with the draft's title, fields, parent and represented record. */
  const recordDraft = (
    record: Record<string, unknown>,
    draft: OmekaRecordDraft,
  ): Record<string, unknown> => {
    const rest: Record<string, unknown> = { ...record };
    delete rest.parentId;
    delete rest.represents;
    return {
      ...rest,
      title: draft.title,
      fields: draft.fields,
      ...(draft.parentId === undefined ? {} : { parentId: draft.parentId }),
      ...(draft.represents === undefined ? {} : { represents: draft.represents }),
    };
  };

  const versionOf = async (recordId: RecordId): Promise<PortResult<number>> => {
    const read = await service.readRecord(context, recordId);
    return read.ok ? { ok: true, value: read.value.version } : { ok: false, code: code(read) };
  };

  return {
    async prepare(plan: OmekaImportPlan): Promise<PortResult<void>> {
      const read = await service.readTemplate(context, plan.template.key);
      if (!read.ok) return { ok: false, code: code(read) };
      const missing = missingTemplateFields(read.value.template, plan.template);
      if (missing.length > 0) {
        const saved = await service.saveTemplate(
          context,
          { ...read.value.template, fields: [...read.value.template.fields, ...missing] },
          { expectedVersion: read.value.version, confirmPublished: true },
        );
        if (!saved.ok) return { ok: false, code: code(saved) };
      }
      const types = await service.listIdentifierTypes(context);
      if (!types.ok) return { ok: false, code: code(types) };
      if (!types.value.some((t) => t.type.key === OMEKA_ID_TYPE)) {
        const saved = await service.saveIdentifierType(
          context,
          { organizationId: context.organizationId, ...OMEKA_ID_TYPE_DEFINITION },
          { expectedTag: null },
        );
        if (!saved.ok) return { ok: false, code: code(saved) };
      }
      return { ok: true, value: undefined };
    },

    async findByOmekaId(omekaId: number): Promise<PortResult<OmekaFoundRecord | undefined>> {
      const found = await service.findOmekaRecords(context, omekaId);
      if (!found.ok) return { ok: false, code: code(found) };
      if (found.value.length > 1) return { ok: false, code: "omeka_id_ambiguous" };
      const recordId = found.value[0];
      if (recordId === undefined) return { ok: true, value: undefined };
      const read = await service.readRecord(context, recordId);
      if (!read.ok) return { ok: false, code: code(read) };
      const record = read.value.record;
      let fileId: string | undefined;
      if (record.kind === "digital_asset") {
        const listed = await service.listFiles(context, recordId);
        if (!listed.ok) return { ok: false, code: code(listed) };
        fileId = listed.value[0]?.id;
      }
      return {
        ok: true,
        value: Object.freeze({
          recordId,
          version: read.value.version,
          title: record.title,
          fields: record.fields,
          published: read.value.state === "published",
          ...("parentId" in record ? { parentId: record.parentId } : {}),
          ...(record.kind === "digital_asset" && record.represents !== undefined
            ? { represents: record.represents }
            : {}),
          ...(fileId === undefined ? {} : { fileId }),
        }),
      };
    },

    async create(draft: OmekaRecordDraft, omekaId: number) {
      const made = await service.createRecord(
        context,
        {
          kind: draft.kind,
          title: draft.title,
          templateKey: draft.templateKey,
          fields: draft.fields,
          ...(draft.level === undefined ? {} : { level: draft.level }),
          ...(draft.parentId === undefined ? {} : { parentId: draft.parentId }),
          ...(draft.represents === undefined ? {} : { represents: draft.represents }),
          ...(draft.kind === "digital_asset"
            ? { mediaType: draft.mediaType ?? "application/octet-stream" }
            : {}),
        },
        {
          identifiers: {
            current: [{ type: OMEKA_ID_TYPE, value: String(omekaId), primary: true }],
            former: [],
          },
          reason,
        },
      );
      if (!made.ok) return { ok: false as const, code: code(made) };
      return {
        ok: true as const,
        value: { recordId: made.value.record.id, version: made.value.version },
      };
    },

    async update(recordId: string, version: number, draft: OmekaRecordDraft) {
      if (!isRecordId(recordId)) return { ok: false as const, code: "unknown_record" };
      const read = await service.readRecord(context, recordId);
      if (!read.ok) return { ok: false as const, code: code(read) };
      if (read.value.version !== version) return { ok: false as const, code: "version_conflict" };
      const next = recordDraft(read.value.record as unknown as Record<string, unknown>, draft);
      const opts = { expectedVersion: version, reason };
      const saved = await service.updateRecord(context, recordId, next, opts);
      if (saved.ok) return { ok: true as const, value: { version: saved.value.version } };
      if (code(saved) !== "review_required") return { ok: false as const, code: code(saved) };
      const proposed = await service.proposeRecordChange(context, recordId, next, opts);
      return {
        ok: false as const,
        code: proposed.ok ? "proposed_for_review" : code(proposed),
      };
    },

    async attach(recordId: string, version: number, file: OmekaAssetPlan["file"]) {
      if (!isRecordId(recordId)) return { ok: false as const, code: "unknown_record" };
      const path = snapshotFilePath(snapshotDir, file.path);
      if (path === undefined) return { ok: false as const, code: "bad_snapshot_path" };
      const may = await service.mayAttachFile(context, recordId, {
        expectedVersion: version,
        declaredBytes: file.bytes,
      });
      if (!may.ok) return { ok: false as const, code: code(may) };
      let received: Awaited<ReturnType<FileStore["receive"]>>;
      try {
        received = await files.receive(
          context.organizationId,
          createReadStream(path) as AsyncIterable<Uint8Array>,
          {
            usedBytes: may.value.usedBytes,
            maxBytes: may.value.maxFileBytes,
            declaredBytes: file.bytes,
            ...(options.signal === undefined ? {} : { signal: options.signal }),
          },
        );
      } catch {
        return { ok: false as const, code: "file_unreadable" };
      }
      if (!received.ok) return { ok: false as const, code: received.code };
      if (received.file.sha256 !== file.sha256 || received.file.size !== file.bytes) {
        await files.discard(received.file).catch(() => undefined);
        return { ok: false as const, code: "checksum_mismatch" };
      }
      const attached = await service.attachFile(context, recordId, received.file, {
        expectedVersion: version,
        name: file.name,
        claimedType: file.mediaType,
      });
      if (!attached.ok) return { ok: false as const, code: code(attached) };
      const now = await versionOf(recordId);
      if (!now.ok) return now;
      return { ok: true as const, value: { fileId: attached.value.file.id, version: now.value } };
    },

    async publish(recordId: string, version: number) {
      if (!isRecordId(recordId)) return { ok: false as const, code: "unknown_record" };
      const done = await service.publish(context, recordId, { expectedVersion: version, reason });
      if (!done.ok) return { ok: false as const, code: code(done) };
      return { ok: true as const, value: { version: done.value.version } };
    },

    async redirectsBefore() {
      if (siteId === null) return { ok: false as const, code: "site_required" };
      const page = await service.listSiteRedirects(context, siteId);
      if (!page.ok) return { ok: false as const, code: code(page) };
      return { ok: true as const, value: page.value.total };
    },

    async saveRedirects(redirects: readonly { readonly from: string; readonly to: string }[]) {
      if (siteId === null) return { ok: false as const, code: "site_required" };
      let saved = 0;
      for (const r of redirects) {
        const done = await service.saveSiteRedirect(context, siteId, r, { mode: "create" });
        if (done.ok) saved += 1;
        else if (code(done) !== "redirect_exists") return { ok: false as const, code: code(done) };
      }
      return { ok: true as const, value: saved };
    },
  };
}
