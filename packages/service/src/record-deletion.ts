/**
 * Deleting an item with its scans and files, and putting them back
 * (S-929, D-930). Loaded when used, never at start-up.
 *
 * **The question.** A record is deleted only once nothing represents it and
 * it holds no files (D-067). An item with scans asks first
 * (`readDeletionQuestion`): delete them and their files too, or keep them. The
 * answer names what the person was shown (`seen`); if a scan or file was
 * added, changed or removed by someone else since, nothing happens
 * (`files_changed`) and it is asked again.
 *
 * **Delete the files too.** Each scan is deleted as a person would delete it:
 * its own refusals all hold (published, linked to, on loan…), and so do the
 * person's permissions on it (`records.delete`, and for its files
 * `records.edit` or having attached them all). Each file is taken off as
 * `removeFile` takes it; its bytes stay (S-052), kept from the purge while the
 * deletion can be undone (0950).
 *
 * **Keep the files.** Each scan stays in the catalog and is no longer tied to
 * the item: an ordinary save, as the person, of a scan that isn't published
 * (a published one would change what the public sees by itself).
 *
 * **All or nothing.** Every refusal, of any scan, is gathered and said by
 * name; the caller's transaction then rolls everything back.
 *
 * **Putting back.** The item's restore brings back the scans its deletion
 * took and every file, in the same transaction. A file whose copy is gone from
 * the disk is named, never quietly left out.
 *
 * Locks, in order: the arrangement, the item's row, its scans' rows by ID, the
 * organization's files. STAFF ONLY.
 */
import { createHash, randomUUID } from "node:crypto";
import { issue, type Issue, type OrganizationId, type RecordId, type SiteId } from "@oculus/core";
import {
  MAX_FILES_PER_LIST,
  decideFileHold,
  deleteStoredFile,
  insertStoredFile,
  insertStoredFileEvent,
  listStoredFiles,
  lockOrganizationFiles,
  organizationFileBytes,
  organizationHasContent,
  queueScan,
  readStoredRecord,
  waitingFileHold,
  type Queryable,
  type RecordDeletion,
  type RecordPlace,
  type StoredFile,
} from "@oculus/db";
import {
  anyNagpraMark,
  filesDeletedWith,
  handwritingDrafts,
  keepFileParts,
  noteDeletedTogether,
  noteDeletionFiles,
  putFilePartsBack,
  readItemHoldings,
  readLinksTo,
  restoreDeletedRecord,
  scansDeletedWith,
  unreviewedPages,
  type DeletionFile,
  type ItemHoldings,
  type ItemScan,
  type LinksFound,
} from "@oculus/db/on-demand";
import { nagpraKeepsFiles, nagpraViewer, type RecordAccess } from "./access.js";
import type { FileStore } from "./file-store.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The most scans one deletion takes or unties (each is its own checks and history). */
export const MAX_DELETED_SCANS = 500;
/** The most scans the question names; it always says how many there are. */
export const MAX_ASKED_SCANS = 50;

/** What a person answered: the files go too, or stay. */
export type FilesAnswer = "delete" | "keep";

/** What deleting a record would take, for the question. */
export interface DeletionQuestion {
  readonly version: number;
  /** Scans of the record, and files on them and on the record itself. */
  readonly scanCount: number;
  readonly fileCount: number;
  /** Scans the person can't see, counted in `scanCount` and not listed. */
  readonly hiddenScans: number;
  /** The first scans the person can see (at most `MAX_ASKED_SCANS`), with their files. */
  readonly scans: readonly {
    readonly id: RecordId;
    readonly title: string;
    readonly state: string;
    readonly files: readonly AskedFile[];
  }[];
  /** The files on the record itself, when it is a digital asset. */
  readonly files: readonly AskedFile[];
  /** False when the record holds files itself: those can't stay without it. */
  readonly canKeep: boolean;
  /** Sent back with the answer. */
  readonly seen: string;
}

export interface AskedFile {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
}

/** A deletion, and what went with it or was kept. */
export interface DeletionWithFiles extends RecordDeletion {
  readonly deletedScans?: readonly { readonly recordId: RecordId; readonly version: number }[];
  readonly deletedFiles?: number;
  readonly keptScans?: readonly { readonly recordId: RecordId; readonly version: number }[];
}

/** What came back with a restored record. */
export interface RestoredWith {
  readonly scans: number;
  readonly files: number;
  /** Names of files whose copies are no longer on the server's disk. */
  readonly missingFiles: readonly string[];
  readonly droppedLinks: readonly { readonly field: string; readonly count: number }[];
}

interface Actor {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

type Allowed =
  | { readonly ok: true; readonly place: RecordPlace; readonly checker: RecordAccess }
  | ServiceRefusal;

/** The service's own steps, as the person: every check of each is made. */
export interface DeletionSteps {
  readonly store: FileStore | undefined;
  /** Whether files are scanned for viruses here. */
  readonly scanning: boolean;
  mayRead(recordId: RecordId): Promise<Allowed>;
  mayDelete(recordId: RecordId): Promise<Allowed>;
  /** One record's deletion, its numbers and visitors' files with it. */
  deleteOne(
    recordId: RecordId,
    version: number,
    reason: string,
    links?: LinksFound,
  ): Promise<ServiceResult<RecordDeletion>>;
  /** An ordinary save of the record. */
  save(
    recordId: RecordId,
    draft: Readonly<Record<string, unknown>>,
    version: number,
    reason: string,
  ): Promise<ServiceResult<{ readonly version: number }>>;
  /** Its term usages built again, after a restore. */
  refreshTerms(recordId: RecordId): Promise<ServiceRefusal | undefined>;
  mayRestoreOn(siteId: SiteId | null): boolean;
}

const refusal = (
  path: readonly (string | number)[],
  code: string,
  message: string,
): ServiceRefusal => ({ ok: false, issues: [issue(path, code, message)] });

/** Titles and names in a message: bounded, on one line. */
const short = (text: string): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
};

/** A scan's own refusals, said with its title and at its own path. */
const ofScan = (
  scan: { readonly id: RecordId; readonly title: string },
  issues: readonly Issue[],
) =>
  issues.map((i) => issue(["scans", scan.id], i.code, `Scan “${short(scan.title)}”: ${i.message}`));

const asked = (f: StoredFile): AskedFile =>
  Object.freeze({ id: f.id, name: f.name, size: f.size, mediaType: f.mediaType });

/** What deleting the record would take. The caller has checked it may be deleted. */
export async function readQuestion(
  tx: Queryable,
  who: Actor,
  recordId: RecordId,
  item: { readonly place: RecordPlace; readonly checker: RecordAccess },
  steps: Pick<DeletionSteps, "mayRead">,
): Promise<DeletionQuestion> {
  const held = await readItemHoldings(tx, who.organizationId, recordId);
  /** The files as the person may see them: none named on a record kept to `nagpra.view`. */
  const filesOf = async (
    id: RecordId,
    at: { readonly place: RecordPlace; readonly checker: RecordAccess },
  ): Promise<readonly AskedFile[]> =>
    (await nagpraKeepsFiles(tx, who.organizationId, id, nagpraViewer(at.checker, id, at.place)))
      ? []
      : (await listStoredFiles(tx, who.organizationId, id)).map(asked);
  const scans: DeletionQuestion["scans"][number][] = [];
  // Who may see each, asked at once (S-1432): an item may have thousands.
  const seen = await item.checker.allowedAmongUnlocked(
    held.scans.map((s) => s.id),
    [],
  );
  for (const scan of held.scans.filter((s) => seen.has(s.id)).slice(0, MAX_ASKED_SCANS)) {
    const may = scan.fileIds.length === 0 ? undefined : await steps.mayRead(scan.id);
    scans.push(
      Object.freeze({
        id: scan.id,
        title: scan.title,
        state: scan.state,
        files: may?.ok === true ? await filesOf(scan.id, may) : [],
      }),
    );
  }
  return Object.freeze({
    // The answer needs it, so it is first: a long list may be cut for Claude.
    seen: held.seen,
    canKeep: held.fileIds.length === 0,
    version: item.place.version,
    scanCount: held.scans.length,
    fileCount: held.fileIds.length + held.scans.reduce((n, s) => n + s.fileIds.length, 0),
    hiddenScans: held.scans.length - seen.size,
    scans: Object.freeze(scans),
    files: held.fileIds.length === 0 ? [] : await filesOf(recordId, item),
  });
}

/** What `takeWithDeletion` did, for `finishDeletion` once the item is deleted. */
export interface Taken {
  readonly scans: readonly { readonly recordId: RecordId; readonly version: number }[];
  readonly kept: readonly { readonly recordId: RecordId; readonly version: number }[];
  readonly itemFiles: readonly StoredFile[];
  readonly files: number;
}

/**
 * Does as the person answered to the item's scans and files, just before the
 * item itself is deleted. The caller holds the arrangement lock and the
 * item's row.
 */
export async function takeWithDeletion(
  tx: Queryable,
  who: Actor,
  recordId: RecordId,
  item: { readonly place: RecordPlace; readonly checker: RecordAccess },
  answer: { readonly files: FilesAnswer; readonly seen: string; readonly reason?: string },
  steps: DeletionSteps,
): Promise<ServiceResult<Taken>> {
  const org = who.organizationId;
  const held = await readItemHoldings(tx, org, recordId, { lock: true });
  if (held.seen !== answer.seen) {
    return refusal(
      ["seen"],
      "files_changed",
      "This record's scans or files were changed since you were asked. Nothing was deleted. Look at them again.",
    );
  }
  if (held.scans.length > MAX_DELETED_SCANS) {
    return refusal(
      ["files"],
      "too_many_scans",
      `This record has ${String(held.scans.length)} scans; at most ${String(MAX_DELETED_SCANS)} can be deleted or kept with one record at a time.`,
    );
  }
  if (answer.files === "keep" && held.fileIds.length > 0) {
    return refusal(
      ["files"],
      "cannot_keep_files",
      "The files on this record can't stay without it. Delete them with it, or cancel.",
    );
  }
  // A mark or a protocol on a record goes with its row, so a deletion that
  // can be undone must not be a way round it (D-586); protocols are refused
  // with each record.
  const marked = await markedRefusal(tx, who, recordId, item, held.scans);
  if (marked) return marked;
  return answer.files === "delete"
    ? deleteScans(tx, who, recordId, item, held, answer.reason, steps)
    : keepScans(tx, who, held, answer.reason, steps);
}

/**
 * The refusal of a deletion of a record that carries the NAGPRA mark, or
 * whose scans do, said in words only to someone who may see marks. Asked for
 * every deletion, one with no files or scans too (S-953).
 */
export async function markedRefusal(
  tx: Queryable,
  who: Actor,
  recordId: RecordId,
  item: { readonly place: RecordPlace; readonly checker: RecordAccess },
  scans: readonly { readonly id: RecordId }[] = [],
): Promise<ServiceRefusal | undefined> {
  const ids = [recordId, ...scans.map((s) => s.id)];
  if (!(await anyNagpraMark(tx, who.organizationId, ids))) return undefined;
  const views = await nagpraViewer(item.checker, recordId, item.place)();
  return refusal(
    ["recordId"],
    views ? "has_nagpra_mark" : "in_use",
    views
      ? "This record or one of its scans is marked as possibly NAGPRA-related. Take the mark off first."
      : "Something else still needs this record or one of its scans. Ask a system manager.",
  );
}

/** Whether the person may take these files off the record, as `removeFile` decides. */
async function mayRemove(
  who: Actor,
  recordId: RecordId,
  at: { readonly place: RecordPlace; readonly checker: RecordAccess },
  files: readonly StoredFile[],
): Promise<boolean> {
  if (files.every((f) => f.createdBy === who.actor)) return true;
  const target = await at.checker.target({
    kind: at.place.kind,
    id: recordId,
    parentId: at.place.parentId,
    represents: at.place.represents,
    siteId: at.place.siteId,
  });
  return at.checker.allows(["records.edit"], target);
}

const NO_RIGHT_TO_DELETE = "You don't have permission to delete it.";
const NO_RIGHT_TO_REMOVE = "You don't have permission to remove its files.";
const TOO_MANY_FILES = `It has more than ${String(MAX_FILES_PER_LIST)} files. Remove some first.`;
export const VOLUNTEERS_WAIT =
  "Volunteers typed pages of its files that wait for review. Approve or reject those first.";

export const HANDWRITING_WAITS =
  "Handwriting read from its files waits for a person to check it. Approve or reject it first.";

/** The issue for work on these files that a restore couldn't bring back, or `undefined`. */
async function workWaiting(
  tx: Queryable,
  org: OrganizationId,
  fileIds: readonly string[],
): Promise<Issue | undefined> {
  if ((await unreviewedPages(tx, org, fileIds)) > 0) {
    return issue([], "waiting_transcriptions", VOLUNTEERS_WAIT);
  }
  if ((await handwritingDrafts(tx, org, fileIds)) > 0) {
    return issue([], "waiting_handwriting", HANDWRITING_WAITS);
  }
  return undefined;
}

async function deleteScans(
  tx: Queryable,
  who: Actor,
  recordId: RecordId,
  item: { readonly place: RecordPlace; readonly checker: RecordAccess },
  held: ItemHoldings,
  reason: string | undefined,
  steps: DeletionSteps,
): Promise<ServiceResult<Taken>> {
  const org = who.organizationId;
  const problems: Issue[] = [];
  // Who may, for every one, before anything is taken.
  if (held.fileIds.length > MAX_FILES_PER_LIST) {
    return { ok: false, issues: [issue(["recordId"], "too_many_files", TOO_MANY_FILES)] };
  }
  const itemFiles = await allFiles(tx, org, recordId, held.fileIds.length);
  if (!(await mayRemove(who, recordId, item, itemFiles))) {
    problems.push(issue(["recordId"], "files_not_permitted", NO_RIGHT_TO_REMOVE));
  }
  const itemWork = await workWaiting(tx, org, held.fileIds);
  if (itemWork !== undefined) problems.push({ ...itemWork, path: ["recordId"] });
  const going: { readonly scan: ItemScan; readonly files: readonly StoredFile[] }[] = [];
  let unseen = 0;
  for (const scan of held.scans) {
    if (scan.fileIds.length > MAX_FILES_PER_LIST) {
      problems.push(...ofScan(scan, [issue([], "too_many_files", TOO_MANY_FILES)]));
      continue;
    }
    const files = await allFiles(tx, org, scan.id, scan.fileIds.length);
    const may = await steps.mayDelete(scan.id);
    if (!may.ok) {
      // One the person can't see is counted, never named.
      if (may.issues.some((i) => i.code === "unknown_record")) unseen += 1;
      else problems.push(...ofScan(scan, [issue([], "scan_not_permitted", NO_RIGHT_TO_DELETE)]));
      continue;
    }
    if (!(await mayRemove(who, scan.id, may, files))) {
      problems.push(...ofScan(scan, [issue([], "scan_not_permitted", NO_RIGHT_TO_REMOVE)]));
      continue;
    }
    const work = await workWaiting(tx, org, scan.fileIds);
    if (work !== undefined) problems.push(...ofScan(scan, [work]));
    else going.push({ scan, files });
  }
  if (unseen > 0) problems.push(unseenScans(unseen));
  // Taken off and deleted one by one; the first refusals don't stop the
  // others being asked, so the person hears of all of them at once.
  await lockOrganizationFiles(tx, org);
  const gone: { recordId: RecordId; version: number }[] = [];
  let files = itemFiles.length;
  // Who links to them, found for all of them at once (S-1438); a few are asked one by one.
  const links =
    going.length > 5
      ? await readLinksTo(
          tx,
          org,
          going.map((g) => g.scan.id),
        )
      : undefined;
  const scanReason = reason ?? "Deleted with the item it showed.";
  for (const { scan, files: mine } of going) {
    await takeFilesOff(tx, who, scan.id, mine, steps);
    const deleted = await steps.deleteOne(scan.id, scan.version, scanReason, links);
    if (!deleted.ok) {
      problems.push(...ofScan(scan, deleted.issues));
      continue;
    }
    await noteDeletionFiles(tx, org, scan.id, deleted.value.version, mine);
    gone.push(Object.freeze({ recordId: scan.id, version: deleted.value.version }));
    files += mine.length;
  }
  if (problems.length > 0) return { ok: false, issues: problems };
  await takeFilesOff(tx, who, recordId, itemFiles, steps);
  return { ok: true, value: Object.freeze({ scans: gone, kept: [], itemFiles, files }) };
}

const unseenScans = (n: number): Issue =>
  issue(
    ["scans"],
    "scan_not_permitted",
    `${String(n)} of its scans are ones you can't see, so you can't change them. Ask a site manager.`,
  );

async function keepScans(
  tx: Queryable,
  who: Actor,
  held: ItemHoldings,
  reason: string | undefined,
  steps: DeletionSteps,
): Promise<ServiceResult<Taken>> {
  const problems: Issue[] = [];
  const kept: { recordId: RecordId; version: number }[] = [];
  let unseen = 0;
  for (const scan of held.scans) {
    const may = await steps.mayRead(scan.id);
    if (!may.ok) {
      unseen += 1;
      continue;
    }
    if (scan.state === "published") {
      problems.push(
        ...ofScan(scan, [
          issue([], "published", "It is published. Unpublish it before untying it from the item."),
        ]),
      );
      continue;
    }
    const stored = await readStoredRecord(tx, who.organizationId, scan.id);
    if (stored?.ok !== true) {
      problems.push(
        ...ofScan(scan, [
          issue([], "unreadable_record", "It needs repair before it can be saved."),
        ]),
      );
      continue;
    }
    const draft: Record<string, unknown> = { ...stored.value.record };
    delete draft.represents;
    const saved = await steps.save(
      scan.id,
      draft,
      scan.version,
      reason ?? "Kept when the item it showed was deleted.",
    );
    if (saved.ok) {
      kept.push(Object.freeze({ recordId: scan.id, version: saved.value.version }));
    } else {
      problems.push(...ofScan(scan, saved.issues));
    }
  }
  if (unseen > 0) problems.push(unseenScans(unseen));
  if (problems.length > 0) return { ok: false, issues: problems };
  return { ok: true, value: Object.freeze({ scans: [], kept, itemFiles: [], files: 0 }) };
}

/** Every file of the record, whose rows can't change while it is locked. */
async function allFiles(
  tx: Queryable,
  org: OrganizationId,
  recordId: RecordId,
  count: number,
): Promise<readonly StoredFile[]> {
  if (count === 0) return [];
  const files = await listStoredFiles(tx, org, recordId);
  if (files.length !== count) throw new Error("A record's files can't all be read.");
  return files;
}

/** Takes the files off as `removeFile` does, each logged with its copy's own time (S-052). */
async function takeFilesOff(
  tx: Queryable,
  who: Actor,
  recordId: RecordId,
  files: readonly StoredFile[],
  steps: DeletionSteps,
): Promise<void> {
  if (files.length === 0) return;
  const org = who.organizationId;
  await keepFileParts(
    tx,
    org,
    files.map((f) => f.id),
  );
  for (const file of files) {
    const hold = await waitingFileHold(tx, org, file.id, { lock: true });
    if (!(await deleteStoredFile(tx, org, recordId, file.id))) {
      throw new Error("A file went while its record was locked.");
    }
    const stamp = await steps.store?.copyStamp(org, file.sha256);
    const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
    await insertStoredFileEvent(tx, org, "removed", file, who.actor, mtime);
    if (hold !== undefined) {
      await decideFileHold(tx, org, hold.id, { state: "withdrawn", decidedBy: who.actor });
    }
  }
}

/** Ties what went to the item's deletion, once its version is stored. */
export async function finishDeletion(
  tx: Queryable,
  who: Actor,
  deletion: RecordDeletion,
  taken: Taken,
): Promise<DeletionWithFiles> {
  const { organizationId: org } = who;
  await noteDeletionFiles(tx, org, deletion.recordId, deletion.version, taken.itemFiles);
  await noteDeletedTogether(tx, org, deletion, taken.scans);
  return Object.freeze({
    ...deletion,
    ...(taken.scans.length === 0 && taken.files === 0
      ? {}
      : { deletedScans: Object.freeze(taken.scans), deletedFiles: taken.files }),
    ...(taken.kept.length === 0 ? {} : { keptScans: Object.freeze(taken.kept) }),
  });
}

/** Whether the stored copy, read whole, is the content it is named for. */
async function isContent(
  store: FileStore,
  org: OrganizationId,
  sha256: string,
  size: number,
): Promise<boolean> {
  try {
    const hash = createHash("sha256");
    const open = await store.openContent(org, sha256, size);
    if (open === undefined) return false;
    for await (const chunk of open()) hash.update(chunk as Uint8Array);
    return hash.digest("hex") === sha256;
  } catch {
    return false;
  }
}

/**
 * After the record is back: the scans its deletion took, and every file of
 * it and of them. With `check` the database's part is done (the caller undoes
 * it) and no copy on disk is touched.
 */
export async function restoreWithDeleted(
  tx: Queryable,
  who: Actor,
  restored: { readonly recordId: RecordId; readonly deletedVersion: number },
  options: { readonly check: boolean; readonly reason?: string },
  steps: DeletionSteps,
): Promise<ServiceResult<RestoredWith>> {
  const org = who.organizationId;
  const back: { readonly recordId: RecordId; readonly files: readonly DeletionFile[] }[] = [
    {
      recordId: restored.recordId,
      files: await filesDeletedWith(tx, org, restored.recordId, restored.deletedVersion),
    },
  ];
  const problems: Issue[] = [];
  const dropped = new Map<string, number>();
  const scans = await scansDeletedWith(tx, org, restored.recordId, restored.deletedVersion);
  for (const scan of scans) {
    const at = { id: scan.recordId, title: scan.title };
    if (!steps.mayRestoreOn(scan.siteId as SiteId | null)) {
      problems.push(
        ...ofScan(at, [
          issue([], "scan_not_permitted", "You don't have permission to restore it."),
        ]),
      );
      continue;
    }
    const one = await restoreDeletedRecord(tx, org, scan.recordId, {
      actor: who.actor,
      reason: options.reason ?? "Restored with the item it shows.",
    });
    if (!one.ok) {
      problems.push(...ofScan(at, one.issues));
      continue;
    }
    const terms = await steps.refreshTerms(scan.recordId);
    if (terms) {
      problems.push(...ofScan(at, terms.issues));
      continue;
    }
    for (const d of one.value.droppedLinks) {
      dropped.set(d.field, (dropped.get(d.field) ?? 0) + d.count);
    }
    back.push({
      recordId: scan.recordId,
      files: await filesDeletedWith(tx, org, scan.recordId, one.value.deletedVersion),
    });
  }
  if (problems.length > 0) return { ok: false, issues: problems };

  const files = back.flatMap((b) => b.files.map((file) => ({ recordId: b.recordId, file })));
  const missingFiles: string[] = [];
  let attached = 0;
  if (files.length > 0) {
    const store = steps.store;
    if (store === undefined) {
      return refusal(
        ["files"],
        "files_unavailable",
        "This server has no files folder set, so the files deleted with this record can't come back.",
      );
    }
    await lockOrganizationFiles(tx, org);
    // Every check first, so a refusal leaves the copies on disk untouched.
    const ready: typeof files = [];
    const counted = new Set<string>();
    let extra = 0;
    for (const f of files) {
      const { sha256, size, name } = f.file;
      const stamp = await store.copyStamp(org, sha256).catch(() => undefined);
      // A copy untouched since is the one taken off; any other is read whole
      // first, so only bytes that are this content come back under its name.
      if (
        stamp?.size !== size ||
        (stamp.mtimeNs !== f.file.copyMtimeNs && !(await isContent(store, org, sha256, size)))
      ) {
        missingFiles.push(name);
        continue;
      }
      if (!counted.has(sha256) && !(await organizationHasContent(tx, org, sha256))) extra += size;
      counted.add(sha256);
      ready.push(f);
    }
    if (extra > 0 && (await organizationFileBytes(tx, org)) + extra > store.maxOrganizationBytes) {
      return refusal(
        ["files"],
        "quota_exceeded",
        "This organization has used all the space it may use for files, so these can't come back. Make room first, then restore the record.",
      );
    }
    for (const { recordId, file } of ready) {
      const id = randomUUID();
      // Touched as every attach touches its copy, for the purge (S-052).
      const touched = options.check ? "touched" : await store.touch(org, file.sha256);
      if (touched === "missing") {
        missingFiles.push(file.name);
        continue;
      }
      const stored = await insertStoredFile(tx, {
        organizationId: org,
        id,
        recordId,
        sha256: file.sha256,
        size: file.size,
        mediaType: file.mediaType,
        claimedType: file.claimedType,
        name: file.name,
        // Still the work of whoever attached it, when they did; the log below
        // says who put it back.
        createdBy: file.createdBy,
        createdAt: new Date(file.createdAt),
      });
      if (steps.scanning) await queueScan(tx, org, file.sha256);
      await insertStoredFileEvent(
        tx,
        org,
        "attached",
        stored,
        who.actor,
        undefined,
        touched === "unchanged",
      );
      await putFilePartsBack(tx, org, file.fileId, id);
      attached += 1;
    }
  }
  return {
    ok: true,
    value: Object.freeze({
      scans: scans.length,
      files: attached,
      missingFiles: Object.freeze(missingFiles),
      droppedLinks: Object.freeze([...dropped].map(([field, count]) => ({ field, count }))),
    }),
  };
}
