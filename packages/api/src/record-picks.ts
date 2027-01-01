/**
 * Records ticked in the Items list, changed together (S-3510; John,
 * 2026-12-30): published, returned to draft, deleted, hidden from the public
 * or shown again, a field changed, or filed in a collection. Never a second
 * way to change a record: each goes through the same operation as on its own
 * page, with its permission, its checks and the approval step, and one that
 * is refused leaves the others done.
 *
 * With `check: true` nothing changes: each answers what would happen, so the
 * screen can say it before it asks. A call takes as many records as the
 * install's batch limit (S-424); one it had no time for answers
 * `not_reached`, to be sent again.
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import { issue, type Issue, type RecordId } from "@oculus/core";
import type { RecordPageUses, RecordService, ServiceContext, ServiceResult } from "@oculus/service";
import {
  SHARED_HOST_BATCH,
  budgetOf,
  changeRecordStates,
  editRecords,
  fileInCollection,
  isObject,
  readCheck,
  readNamedRecords,
  readUndo,
  refusal,
  undoOne,
  unknownKeys,
  unknownRecord,
  withPageUses,
  type BatchLimits,
  type BatchUndoResult,
} from "./record-batch.js";

export const PICK_ACTIONS = Object.freeze([
  "publish",
  "draft",
  "delete",
  "hide",
  "show",
  "edit",
  "file",
] as const);
export type PickAction = (typeof PICK_ACTIONS)[number];

/** What came of one record; the batch tools' own outcomes (`saved`, `published` …) pass through. */
export interface PickResult {
  readonly id: string;
  readonly outcome: string;
  readonly issues?: readonly Issue[];
  /** With `check`: the pages and exhibits that would lose it. */
  readonly usedOn?: RecordPageUses;
  /** With `check`, for `delete`: its scans and files, and whether they can be kept without it. */
  readonly scans?: number;
  readonly files?: number;
  readonly canKeep?: boolean;
  /** For `hide` and `show`: how many photos or files' records it was. */
  readonly media?: number;
}

const EXTRA: Readonly<Record<PickAction, readonly string[]>> = {
  publish: [],
  draft: [],
  delete: ["files"],
  hide: [],
  show: [],
  edit: ["edits"],
  file: ["collectionId"],
};

const WHY = {
  draft: "Returned to draft with others from the Items list",
  delete: "Deleted with others from the Items list",
} as const;

const refused = (id: string, issues: readonly Issue[]): PickResult => ({
  id,
  outcome: "refused",
  issues,
});
const no = (id: string, code: string, message: string) =>
  refused(id, [issue(["id"], code, message)]);

export async function changePicked(
  service: RecordService,
  context: ServiceContext,
  input: unknown,
  limits: BatchLimits = SHARED_HOST_BATCH,
): Promise<ServiceResult<{ readonly results: readonly PickResult[]; readonly limit: number }>> {
  if (!isObject(input)) return refusal([], "invalid_batch", "Give { action, recordIds, … }.");
  const action = PICK_ACTIONS.find((a) => a === input.action);
  if (action === undefined) {
    return refusal(
      ["action"],
      "invalid_action",
      `The action is one of ${PICK_ACTIONS.join(", ")}.`,
    );
  }
  const extra = unknownKeys(input, ["action", "recordIds", "check", "confirm", ...EXTRA[action]]);
  if (extra) return extra;
  const check = readCheck(input.check);
  if (!check.ok) return check;
  // An edit and a filing can be taken back; the rest is asked first by the screen.
  if (!check.value && action !== "edit" && action !== "file" && input.confirm !== true) {
    return refusal(["confirm"], "confirm_required", "Ask the person first, then confirm it.");
  }
  const { recordIds } = input;
  const all = (results: readonly PickResult[]) => ({
    ok: true as const,
    value: Object.freeze({ results: Object.freeze(results), limit: limits.perCall }),
  });
  if (action === "publish" || action === "edit" || action === "file") {
    const same = { recordIds, check: check.value };
    const done =
      action === "publish"
        ? await changeRecordStates(service, context, { ...same, action }, limits)
        : action === "edit"
          ? await editRecords(service, context, { ...same, edits: input.edits }, limits)
          : await fileInCollection(
              service,
              context,
              { ...same, collectionId: input.collectionId },
              limits,
            );
    return done.ok ? all(done.value) : done;
  }
  const ids = readNamedRecords(recordIds, limits.perCall);
  if (!ids.ok) return ids;
  const { files } = input;
  if (files !== undefined && files !== "delete" && files !== "keep") {
    return refusal(["files"], "invalid_option", "files is delete or keep, or left out.");
  }
  const spent = budgetOf(limits);
  const results: PickResult[] = [];
  // Scans that went with an item ticked beside them.
  const gone = new Set<string>();
  for (const id of ids.value) {
    if (gone.has(id)) results.push({ id, outcome: "deleted" });
    else if (spent()) results.push({ id, outcome: "not_reached" });
    else if (action === "draft") results.push(await draftOne(service, context, id, check.value));
    else if (action === "delete") {
      results.push(await deleteOne(service, context, id, check.value, files, gone));
    } else results.push(await hideOne(service, context, id, check.value, action === "hide", spent));
  }
  if (!check.value || (action !== "draft" && action !== "delete")) return all(results);
  const said = await withPageUses(
    service,
    context,
    results.map((r) => ({ ...r, applies: r.outcome.startsWith("would_") })),
  );
  return all(
    results.map((r, n) => {
      const usedOn = said[n]?.usedOn;
      return usedOn === undefined ? r : { ...r, usedOn };
    }),
  );
}

/** Back to draft, off the public sites first when it is on them. */
async function draftOne(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
  check: boolean,
): Promise<PickResult> {
  const read = await service.readRecord(context, id);
  if (!read.ok) return unknownRecord(id);
  const { state, version, can } = read.value;
  if (state === "draft") return { id, outcome: "unchanged" };
  if (!can.edit || (state === "published" && !can.publish)) {
    return no(id, "not_permitted", "You may not return this record to draft.");
  }
  if (check) return { id, outcome: "would_draft" };
  let at = version;
  if (state === "published") {
    const off = await service.withdraw(context, id, { expectedVersion: at, reason: WHY.draft });
    if (!off.ok) return refused(id, off.issues);
    at = off.value.version;
  }
  const back = await service.returnToDraft(context, id, {
    expectedVersion: at,
    reason: WHY.draft,
  });
  return back.ok ? { id, outcome: "drafted" } : refused(id, back.issues);
}

/**
 * Deleted as on its own page: never while it is published, and with an
 * answer about its scans and files when it has any. It waits in Deleted
 * records, where it can be put back.
 */
async function deleteOne(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
  check: boolean,
  files: "delete" | "keep" | undefined,
  gone: Set<string>,
): Promise<PickResult> {
  const read = await service.readRecord(context, id);
  if (!read.ok) return unknownRecord(id);
  const asked = await service.askBeforeDeleting(context, id);
  if (!asked.ok) return refused(id, asked.issues);
  if (read.value.state === "published") {
    return no(id, "published_record", "It is published. Return it to draft first, then delete it.");
  }
  const { scanCount, fileCount, canKeep, seen, scans } = asked.value;
  const has = scanCount > 0 || fileCount > 0;
  if (check) return { id, outcome: "would_delete", scans: scanCount, files: fileCount, canKeep };
  if (has && files === undefined) {
    return no(id, "files_unanswered", "It has photos or files: say whether they go too.");
  }
  if (has && files === "keep" && !canKeep) {
    return no(id, "files_not_kept", "Its photos or files can't be kept without it.");
  }
  const done = await service.deleteRecord(context, id, {
    expectedVersion: asked.value.version,
    reason: WHY.delete,
    ...(has ? { files, seen } : {}),
  } as never);
  if (!done.ok) return refused(id, done.issues);
  if (files === "delete") for (const scan of scans) gone.add(scan.id);
  return { id, outcome: "deleted" };
}

/**
 * A photo's own record hidden or shown, or every photo of an item. An item
 * with more than one call has time for answers `not_reached`: the next call
 * goes on from there, since those already done are left out.
 */
async function hideOne(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
  check: boolean,
  hidden: boolean,
  spent: () => boolean,
): Promise<PickResult> {
  const read = await service.readRecord(context, id);
  if (!read.ok) return unknownRecord(id);
  const { kind } = read.value.record;
  let media: readonly { readonly id: RecordId; readonly hidden: boolean }[] = [];
  let unseen = 0;
  if (kind === "digital_asset") {
    const now = await service.assetHidden(context, id);
    if (!now.ok) return refused(id, now.issues);
    media = [{ id, hidden: now.value.hidden }];
  } else if (kind === "object" || kind === "archival_unit") {
    const all = await service.itemMediaHidden(context, id);
    if (!all.ok) return refused(id, all.issues);
    ({ media, unseen } = all.value);
  }
  if (media.length === 0) return no(id, "no_media", "It has no photos or files.");
  // Never "hidden" while some of them stay public.
  if (hidden && unseen > 0) {
    return no(
      id,
      "not_permitted",
      "It has photos you may not see, so they can't all be hidden. Hide the others one by one.",
    );
  }
  const todo = media.filter((m) => m.hidden !== hidden);
  if (todo.length === 0) return { id, outcome: "unchanged" };
  if (check) {
    const first =
      todo[0] === undefined ? undefined : await service.assetHidden(context, todo[0].id);
    if (first?.ok === true && !(hidden ? first.value.canHide : first.value.canShow)) {
      return no(id, "not_permitted", "You may not change who sees its photos.");
    }
    return { id, outcome: hidden ? "would_hide" : "would_show", media: todo.length };
  }
  for (const [n, one] of todo.entries()) {
    if (n > 0 && spent()) return { id, outcome: "not_reached", media: n };
    const done = await service.setAssetHidden(context, one.id, { hidden });
    if (!done.ok) return refused(id, done.issues);
  }
  return { id, outcome: hidden ? "hidden" : "shown", media: todo.length };
}

/** Takes an edit or a filing back: each step is the version, or the proposal, `changePicked` answered. */
export async function undoPicked(
  service: RecordService,
  context: ServiceContext,
  input: unknown,
  limits: BatchLimits = SHARED_HOST_BATCH,
): Promise<ServiceResult<{ readonly results: readonly BatchUndoResult[] }>> {
  const read = readUndo(input, limits);
  if (!read.ok) return read;
  const { steps, reason, confirmMadePublic } = read.value;
  const head = "Undo of a change made to several records from the Items list";
  const why = reason === undefined ? head : `${head}: ${reason}`;
  const spent = budgetOf(limits);
  const results: BatchUndoResult[] = [];
  for (const step of steps) {
    results.push(
      spent()
        ? { id: step.id, outcome: "not_reached" }
        : await undoOne(service, context, step, why, confirmMadePublic),
    );
  }
  return { ok: true, value: Object.freeze({ results: Object.freeze(results) }) };
}
