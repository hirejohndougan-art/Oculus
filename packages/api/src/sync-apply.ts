/**
 * Applying one copied version here (T-162c2b2, D-365; S-369, D-399), shared
 * by the sync key's PUT route (another install pushes) and the background
 * run (this install pulls, T-162c3, D-488), so both apply a copy the same
 * way: the service's checked save; a deletion that arrives for a published
 * record is the ordinary withdrawal, after which the record leaves the
 * key's set here, so the other side agrees on the deletion.
 *
 * A digital asset's files (T-162c4a, D-490): after the record's own content
 * is saved, files here the copy doesn't list are taken off (the ordinary
 * removal), and, when the caller says where they come from (a pull), the
 * copy's files missing here are fetched and attached by the ordinary attach,
 * virus-scanned as any upload. What is still missing is answered, so a
 * pushing install sends those bytes next (`PUT …/files/:sha256`).
 */
import { Readable } from "node:stream";
import { cleanFileName, issue, type OrganizationId, type RecordId } from "@oculus/core";
import type {
  FileStore,
  RecordService,
  ServiceResult,
  SyncApplied,
  SyncFileEntry,
  SyncReviewState,
} from "@oculus/service";

/** What applying answers: `withdraw` becomes `withdrawn` once done. */
export interface AppliedHere {
  readonly id: RecordId;
  readonly applied: SyncApplied["applied"] | "withdrawn";
  readonly version: number;
  /** The record's hash here after its files were brought, as far as they could be. */
  readonly hash: string;
  /** The copy's files still missing here (T-162c4a, D-490): sent next, or a copy left part-way. */
  readonly missingFiles: readonly SyncFileEntry[];
  /** For `review` (S-497): how the copy stands with the organization's reviewers. */
  readonly review?: SyncReviewState;
}

/**
 * Where a pulled copy's missing files come from (T-162c4a, D-490): the
 * bytes of one content, or undefined when they can't be had now.
 */
export type SyncFileSource = (
  file: SyncFileEntry,
) => Promise<AsyncIterable<Uint8Array> | undefined>;

/** The files part of applying a copy here: the store, and where missing files come from. */
export interface SyncFilesHere {
  readonly store: FileStore | undefined;
  readonly source?: SyncFileSource;
  readonly signal?: AbortSignal;
}

interface Context {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

const refusedWith = (code: string, message: string) =>
  ({ ok: false, issues: [issue(["file"], code, message)] }) as const;

/**
 * Attaches one file a copy lists to a record of the key's set (T-162c4a,
 * D-490): the ordinary attach (`mayAttachFile`, the store's `receive`,
 * `attachFile`), so the organization's total, the scanner's limit and the
 * virus scan apply as to any upload; bytes whose SHA-256 isn't the one
 * named are refused (`hash_differs`) and nothing is kept. Answers the
 * record's version and hash here now.
 */
export async function attachSyncFile(
  service: RecordService,
  store: FileStore | undefined,
  context: Context,
  setId: string,
  id: string,
  file: SyncFileEntry,
  chunks: AsyncIterable<Uint8Array>,
  signal: AbortSignal,
): Promise<ServiceResult<{ readonly version: number; readonly hash: string }>> {
  if (store === undefined)
    return refusedWith("files_unavailable", "This server has no files folder.");
  const place = await service.syncFilePlace(context, setId, id, file.sha256);
  if (!place.ok) return place;
  const recordId = id as RecordId;
  if (place.value.fileId === null) {
    const check = await service.mayAttachFile(context, recordId, {
      expectedVersion: place.value.version,
      declaredBytes: file.size,
    });
    if (!check.ok) return check;
    const received = await store.receive(context.organizationId, chunks, {
      signal,
      usedBytes: check.value.usedBytes,
      maxBytes: check.value.maxFileBytes,
      declaredBytes: file.size,
    });
    if (!received.ok) return refusedWith(received.code, "The file wasn't received.");
    if (received.file.sha256 !== file.sha256 || received.file.size !== file.size) {
      await store.discard(received.file).catch(() => undefined);
      return refusedWith("hash_differs", "The bytes aren't the file the copy names.");
    }
    const attached = await service.attachFile(context, recordId, received.file, {
      expectedVersion: place.value.version,
      name: cleanFileName(file.name) ?? "file",
    });
    if (!attached.ok) return attached;
  }
  const now = await service.syncRecordContent(context, setId, id);
  if (!now.ok) return now;
  return { ok: true, value: { version: now.value.version, hash: now.value.hash } };
}

export async function applySyncCopyHere(
  service: RecordService,
  context: Context,
  setId: string,
  /** The other install's name, for the change log. */
  from: string,
  id: string,
  copy: unknown,
  files: SyncFilesHere = { store: undefined },
): Promise<ServiceResult<AppliedHere>> {
  const result = await service.syncApplyCopy(context, setId, from, id, copy);
  if (!result.ok) return result;
  if (result.value.applied === "review") {
    // Proposed for review here, nothing changed (S-497, D-750): its files
    // are left as they are too, until it is approved.
    const { id: recordId, version, hash, review } = result.value;
    return {
      ok: true,
      value: {
        id: recordId,
        applied: "review",
        version,
        hash,
        missingFiles: [],
        ...(review === undefined ? {} : { review }),
      },
    };
  }
  if (result.value.applied !== "withdraw") {
    const { missingFiles, extraFiles, ...rest } = result.value;
    let { version, hash } = rest;
    let missing = [...missingFiles];
    let touched = false;
    // Files the copy doesn't list: the ordinary removal (held for approval
    // where the organization reviews them, as a person's is: the hash then
    // still differs and the record is held as a conflict, D-359).
    for (const extra of extraFiles) {
      const removed = await service.removeFile(context, id as RecordId, extra.id, {
        expectedVersion: version,
      });
      if (removed.ok) touched = true;
    }
    // Missing ones: brought from the other install when this side pulls.
    if (files.source !== undefined) {
      const signal = files.signal ?? new AbortController().signal;
      for (const file of missingFiles) {
        if (signal.aborted) break;
        const chunks = await files.source(file).catch(() => undefined);
        if (chunks === undefined) continue;
        // Bytes that stop half-way are a file that didn't arrive, never the
        // end of the whole run (S-1830).
        const attached = await attachSyncFile(
          service,
          files.store,
          context,
          setId,
          id,
          file,
          chunks,
          signal,
        ).catch(() => undefined);
        // Refused before it was read: the other install stops sending.
        if (chunks instanceof Readable) chunks.destroy();
        if (attached?.ok !== true) continue;
        touched = true;
        missing = missing.filter((m) => m.sha256 !== file.sha256);
        ({ version, hash } = attached.value);
      }
    }
    if (touched) {
      const now = await service.syncRecordContent(context, setId, id);
      if (now.ok) ({ version, hash } = now.value);
    }
    return {
      ok: true,
      value: { id: rest.id, applied: rest.applied, version, hash, missingFiles: missing },
    };
  }
  // A deletion that arrived for a published record: the ordinary
  // withdrawal, at the version the plan saw (undone by publishing again).
  const withdrawn = await service.withdraw(context, id as RecordId, {
    expectedVersion: result.value.version,
    reason: `Withdrawn: deleted on ${cleanInstallName(from)} (sync)`,
  });
  if (!withdrawn.ok) return withdrawn;
  // Withdrawn: it now leaves the key's set here, as a kept one did (S-369,
  // D-399), so the other side agrees on the deletion.
  const left = await service.syncLeaveSet(context, setId, id);
  if (!left.ok) return left;
  return {
    ok: true,
    value: {
      id: result.value.id,
      applied: "withdrawn",
      version: withdrawn.value.version,
      hash: result.value.hash,
      missingFiles: [],
    },
  };
}

/** An install's name for the change log: no control characters, at most 100 code points. */
export function cleanInstallName(name: string): string {
  const kept = Array.from(name)
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c >= 32 && c !== 127 && !(c >= 0x80 && c <= 0x9f);
    })
    .slice(0, 100)
    .join("")
    .trim();
  return kept === "" ? "another install" : kept;
}
