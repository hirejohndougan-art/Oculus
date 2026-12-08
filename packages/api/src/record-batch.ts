/**
 * Batch editing a saved set's records (T-147b, D-353), built only from the
 * service's ordinary record operations, never a second write path:
 *
 * - **Preview** reads each record of the set the person may see, a page at a
 *   time, works out what the edits change (core `applyBatchEdits`) and asks
 *   the save's own dry run (`checkRecord`) what it would say. Nothing is
 *   written.
 * - **Apply** saves the records the person chose from the preview, at most
 *   `MAX_BATCH_RECORDS` a call, each through `updateRecord` at the version
 *   the preview showed (a record changed since is left alone), and where the
 *   approval step holds the record, through `proposeRecordChange` instead.
 *   Each record is its own save: one refused leaves the others saved.
 * - **Undo** restores each saved record's version from before the batch
 *   (`restoreVersion`, or `proposeRecordRestore` where review holds it), at
 *   the version the batch made (a proposal, with its `changeId`, where review
 *   holds the record), and takes back each proposal it made
 *   (`withdrawRecordChange`). The steps are those apply answered; each is an
 *   ordinary restore or withdrawal, checked as one, so a restore that would
 *   change a public field's value asks for `confirmMadePublic` (D-065) as
 *   the History panel's restore does.
 *
 * - **Publish or withdraw** (T-147c1, `previewBatchState`, `applyBatchState`)
 *   moves the chosen records through the ordinary `publish` or `withdraw`.
 * - **File in or take out of a collection** (T-147c2a, `previewBatchFile`,
 *   `applyBatchFile`) saves each chosen archival unit's `parentId` through
 *   the ordinary save, so undo is a batch edit's undo. Adding or removing a
 *   subject is a batch edit (`add`, `remove`).
 * - **Move into a box or out of one** (T-147c2b, `previewBatchBox`,
 *   `applyBatchBox`) records each chosen record's ordinary storage move.
 *
 * Every step names records of the set the person may see now (the set's
 * own rule, D-353); any other is `not_in_set` and untouched.
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import { isRecordId, issue, type Issue, type JsonValue, type RecordId } from "@oculus/core";
import {
  MAX_BATCH_EDITS,
  MAX_BATCH_PREVIEW,
  MAX_BATCH_RECORDS,
  applyBatchEdits,
  validateBatchEdits,
  type BatchFieldChange,
  type BatchFieldEdit,
} from "@oculus/core/batch-edit";
import type { RecordService, ServiceContext, ServiceResult } from "@oculus/service";

/** The longest reason a person may give for a batch. */
export const MAX_BATCH_REASON = 500;

export interface BatchPreviewRow {
  readonly id: string;
  readonly title: string;
  readonly version: number;
  /** Whether the person may edit it (a record they may only read is shown, never saved). */
  readonly editable: boolean;
  readonly changes: readonly BatchFieldChange[];
  /** Edits that don't apply to this record, and what the save's checks would say. */
  readonly issues: readonly Issue[];
}

export interface BatchPreview {
  readonly rows: readonly BatchPreviewRow[];
  /** The records of the set the person may see. */
  readonly total: number;
  /** Pass as `after` for the next page; absent on the last. */
  readonly next?: string;
}

export type BatchApplyResult =
  | { readonly id: string; readonly outcome: "saved"; readonly from: number; readonly to: number }
  | { readonly id: string; readonly outcome: "proposed"; readonly changeId: string }
  | { readonly id: string; readonly outcome: "unchanged" }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] };

export type BatchUndoStep =
  | { readonly id: RecordId; readonly from: number; readonly to: number }
  | { readonly id: RecordId; readonly changeId: string };

export type BatchUndoResult =
  | { readonly id: string; readonly outcome: "restored" | "withdrawn" }
  | { readonly id: string; readonly outcome: "proposed"; readonly changeId: string }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] };

interface Refusal {
  readonly ok: false;
  readonly issues: readonly Issue[];
}

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unknownKeys(input: Record<string, unknown>, allowed: readonly string[]): Refusal | null {
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) return refusal([key], "unknown_property", "Not part of a batch.");
  }
  return null;
}

const VERSION_MAX = 2 ** 31 - 2;
const isVersion = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= VERSION_MAX;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,63}$/;
const CHANGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The person's reason, or undefined; refused when it isn't one line of text. */
function readReason(value: unknown): ServiceResult<string | undefined> {
  if (value === undefined) return { ok: true, value: undefined };
  if (
    typeof value !== "string" ||
    value.trim() === "" ||
    value.length > MAX_BATCH_REASON ||
    /[\p{Cc}\u2028\u2029]/u.test(value)
  ) {
    return refusal(
      ["reason"],
      "invalid_reason",
      `The reason is one line of at most ${String(MAX_BATCH_REASON)} characters.`,
    );
  }
  return { ok: true, value: value.trim() };
}

/** The records a batch saves: 1 to `MAX_BATCH_RECORDS` `{ id, version }`, each once. */
function readRecordVersions(
  list: unknown,
): ServiceResult<readonly { readonly id: RecordId; readonly version: number }[]> {
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_BATCH_RECORDS) {
    return refusal(
      ["records"],
      "invalid_records",
      `A batch saves 1 to ${String(MAX_BATCH_RECORDS)} records: [{ id, version }].`,
    );
  }
  const wanted: { id: RecordId; version: number }[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of list.entries()) {
    if (
      !isObject(raw) ||
      Object.keys(raw).some((k) => k !== "id" && k !== "version") ||
      !isRecordId(raw.id) ||
      !isVersion(raw.version) ||
      ids.has(raw.id)
    ) {
      return refusal(["records", i], "invalid_record", "Each record is { id, version }, once.");
    }
    ids.add(raw.id);
    wanted.push({ id: raw.id, version: raw.version });
  }
  return { ok: true, value: wanted };
}

/** The change log's reason: the set's name, and the person's own when given. */
function logReason(setName: string, reason: string | undefined, undo: boolean): string {
  const head = `${undo ? "Undo of a batch edit" : "Batch edit"} of the set “${setName}”`;
  return reason === undefined ? head : `${head}: ${reason}`;
}

/** The set's records the person may see now, in the set's order, or its refusal. */
async function setRecords(
  service: RecordService,
  context: ServiceContext,
  setId: string,
): Promise<ServiceResult<{ name: string; records: readonly { id: string; title: string }[] }>> {
  const set = await service.readRecordSet(context, setId);
  if (!set.ok) return set;
  return { ok: true, value: { name: set.value.name, records: set.value.records } };
}

const isRefusedWith = (result: { ok: boolean; issues?: readonly Issue[] }, code: string) =>
  !result.ok && (result.issues ?? []).some((i) => i.code === code);

/** The record's draft with the edited fields: everything else as stored. */
function draftWith(record: object, fields: Readonly<Record<string, JsonValue>>): object {
  return { ...record, fields };
}

export async function previewBatchEdit(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<BatchPreview>> {
  if (!isObject(input)) return refusal([], "invalid_batch", "A preview is { edits, after? }.");
  const extra = unknownKeys(input, ["edits", "after"]);
  if (extra) return extra;
  const edits = validateBatchEdits(input.edits);
  if (!edits.ok)
    return { ok: false, issues: edits.issues.map((i) => ({ ...i, path: ["edits", ...i.path] })) };
  const after = input.after;
  if (after !== undefined && !isRecordId(after)) {
    return refusal(["after"], "invalid_after", "after is the last record ID of the page before.");
  }
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const all = set.value.records;
  const start = after === undefined ? 0 : all.findIndex((r) => r.id === after) + 1;
  const page = start <= 0 && after !== undefined ? [] : all.slice(start, start + MAX_BATCH_PREVIEW);
  const rows: BatchPreviewRow[] = [];
  for (const listed of page) {
    const row = await previewOne(service, context, listed.id as RecordId, edits.value);
    if (row !== undefined) rows.push(row);
  }
  const last = page[page.length - 1];
  const more = last !== undefined && start + page.length < all.length;
  return {
    ok: true,
    value: Object.freeze({
      rows: Object.freeze(rows),
      total: all.length,
      ...(more ? { next: last.id } : {}),
    }),
  };
}

async function previewOne(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
  edits: readonly BatchFieldEdit[],
): Promise<BatchPreviewRow | undefined> {
  const read = await service.readRecord(context, id);
  // Deleted or out of sight since the set was read: left out, never named.
  if (!read.ok) return undefined;
  const { record, version, can } = read.value;
  const outcome = applyBatchEdits(record.fields, edits);
  const issues: Issue[] = [...outcome.notices];
  if (can.edit && outcome.changes.length > 0) {
    const check = await service.checkRecord(context, draftWith(record, outcome.fields), {
      recordId: id,
    });
    if (check.ok) issues.push(...check.value.issues);
    else issues.push(...check.issues);
  }
  return Object.freeze({
    id,
    title: record.title,
    version,
    editable: can.edit,
    changes: outcome.changes,
    issues: Object.freeze(issues),
  });
}

export async function applyBatchEdit(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<{ readonly results: readonly BatchApplyResult[] }>> {
  if (!isObject(input)) {
    return refusal([], "invalid_batch", "A batch is { edits, records, reason? }.");
  }
  const extra = unknownKeys(input, ["edits", "records", "reason"]);
  if (extra) return extra;
  const edits = validateBatchEdits(input.edits);
  if (!edits.ok)
    return { ok: false, issues: edits.issues.map((i) => ({ ...i, path: ["edits", ...i.path] })) };
  const reason = readReason(input.reason);
  if (!reason.ok) return reason;
  const wanted = readRecordVersions(input.records);
  if (!wanted.ok) return wanted;
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const inSet = new Set(set.value.records.map((r) => r.id));
  const why = logReason(set.value.name, reason.value, false);
  const results: BatchApplyResult[] = [];
  for (const { id, version } of wanted.value) {
    results.push(
      inSet.has(id)
        ? await applyOne(service, context, id, version, edits.value, why)
        : notInSet(id),
    );
  }
  return { ok: true, value: Object.freeze({ results: Object.freeze(results) }) };
}

function notInSet(id: string): BatchApplyResult & BatchUndoResult {
  return {
    id,
    outcome: "refused",
    issues: [issue(["id"], "not_in_set", "This record isn't one of the set's that you may see.")],
  };
}

async function applyOne(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
  version: number,
  edits: readonly BatchFieldEdit[],
  reason: string,
): Promise<BatchApplyResult> {
  const read = await service.readRecord(context, id);
  if (!read.ok) return notInSet(id);
  if (read.value.version !== version) {
    return {
      id,
      outcome: "refused",
      issues: [
        issue(
          ["version"],
          "version_conflict",
          "This record was saved since the preview: preview it again.",
        ),
      ],
    };
  }
  if (!read.value.can.edit) {
    return {
      id,
      outcome: "refused",
      issues: [issue(["id"], "not_permitted", "You may not edit this record.")],
    };
  }
  const outcome = applyBatchEdits(read.value.record.fields, edits);
  if (outcome.changes.length === 0) return { id, outcome: "unchanged" };
  const draft = draftWith(read.value.record, outcome.fields);
  const saved = await service.updateRecord(context, id, draft, {
    expectedVersion: version,
    reason,
  });
  if (saved.ok) {
    return saved.value.changed
      ? { id, outcome: "saved", from: version, to: saved.value.version }
      : { id, outcome: "unchanged" };
  }
  if (!isRefusedWith(saved, "review_required")) {
    return { id, outcome: "refused", issues: saved.issues };
  }
  const proposed = await service.proposeRecordChange(context, id, draft, {
    expectedVersion: version,
    reason,
  });
  if (!proposed.ok) return { id, outcome: "refused", issues: proposed.issues };
  return { id, outcome: "proposed", changeId: proposed.value.id };
}

export async function undoBatchEdit(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<{ readonly results: readonly BatchUndoResult[] }>> {
  if (!isObject(input)) {
    return refusal([], "invalid_batch", "An undo is { steps, reason?, confirmMadePublic? }.");
  }
  const extra = unknownKeys(input, ["steps", "reason", "confirmMadePublic"]);
  if (extra) return extra;
  const reason = readReason(input.reason);
  if (!reason.ok) return reason;
  const confirm = input.confirmMadePublic;
  if (
    confirm !== undefined &&
    (!Array.isArray(confirm) ||
      confirm.length > MAX_BATCH_EDITS ||
      !confirm.every((k) => typeof k === "string" && FIELD_KEY.test(k)))
  ) {
    return refusal(
      ["confirmMadePublic"],
      "invalid_confirmation",
      "confirmMadePublic lists the field keys whose restored values may be published.",
    );
  }
  const confirmMadePublic = confirm as readonly string[] | undefined;
  const list = input.steps;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_BATCH_RECORDS) {
    return refusal(
      ["steps"],
      "invalid_steps",
      `An undo takes 1 to ${String(MAX_BATCH_RECORDS)} steps, as the batch answered them.`,
    );
  }
  const steps: BatchUndoStep[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of list.entries()) {
    const bad = refusal(
      ["steps", i],
      "invalid_step",
      "Each step is { id, from, to } or { id, changeId }, once per record.",
    );
    if (!isObject(raw) || !isRecordId(raw.id) || ids.has(raw.id)) return bad;
    ids.add(raw.id);
    const keys = Object.keys(raw).sort().join(",");
    if (keys === "from,id,to" && isVersion(raw.from) && isVersion(raw.to) && raw.from < raw.to) {
      steps.push({ id: raw.id, from: raw.from, to: raw.to });
    } else if (
      keys === "changeId,id" &&
      typeof raw.changeId === "string" &&
      CHANGE_ID.test(raw.changeId)
    ) {
      steps.push({ id: raw.id, changeId: raw.changeId });
    } else return bad;
  }
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const inSet = new Set(set.value.records.map((r) => r.id));
  const why = logReason(set.value.name, reason.value, true);
  const results: BatchUndoResult[] = [];
  for (const step of steps) {
    results.push(
      inSet.has(step.id)
        ? await undoOne(service, context, step, why, confirmMadePublic)
        : notInSet(step.id),
    );
  }
  return { ok: true, value: Object.freeze({ results: Object.freeze(results) }) };
}

async function undoOne(
  service: RecordService,
  context: ServiceContext,
  step: BatchUndoStep,
  reason: string,
  confirmMadePublic: readonly string[] | undefined,
): Promise<BatchUndoResult> {
  const { id } = step;
  if ("changeId" in step) {
    const change = await service.readPendingChange(context, step.changeId);
    // Only a change of this record: a step can't reach another record's.
    if (!change.ok || change.value.recordId !== id) {
      return {
        id,
        outcome: "refused",
        issues: [issue(["changeId"], "unknown_change", "There is no such change of this record.")],
      };
    }
    const withdrawn = await service.withdrawRecordChange(context, step.changeId);
    return withdrawn.ok
      ? { id, outcome: "withdrawn" }
      : { id, outcome: "refused", issues: withdrawn.issues };
  }
  const options = {
    expectedVersion: step.to,
    reason,
    ...(confirmMadePublic === undefined ? {} : { confirmMadePublic }),
  };
  const restored = await service.restoreVersion(context, id, step.from, options);
  if (restored.ok) return { id, outcome: "restored" };
  if (!isRefusedWith(restored, "review_required")) {
    return { id, outcome: "refused", issues: restored.issues };
  }
  const proposed = await service.proposeRecordRestore(context, id, step.from, options);
  return proposed.ok
    ? { id, outcome: "proposed", changeId: proposed.value.id }
    : { id, outcome: "refused", issues: proposed.issues };
}

// ---------------------------------------------------------------------------
// Batch publish or withdraw (T-147c1)

export type BatchStateAction = "publish" | "withdraw";

export interface BatchStatePreviewRow {
  readonly id: string;
  readonly title: string;
  readonly version: number;
  readonly state: string;
  /** Whether the action would change it: not already published (publish), published (withdraw). */
  readonly applies: boolean;
  /** Whether the person may publish and withdraw it. */
  readonly permitted: boolean;
}

export interface BatchStatePreview {
  readonly rows: readonly BatchStatePreviewRow[];
  readonly total: number;
  readonly next?: string;
}

export type BatchStateResult =
  | {
      readonly id: string;
      readonly outcome: "published" | "withdrawn";
      readonly from: number;
      readonly to: number;
    }
  | { readonly id: string; readonly outcome: "unchanged" }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] };

function readAction(value: unknown): ServiceResult<BatchStateAction> {
  if (value === "publish" || value === "withdraw") return { ok: true, value };
  return refusal(["action"], "invalid_action", "The action is publish or withdraw.");
}

/** Whether `action` changes a record in `state`. */
function applies(action: BatchStateAction, state: string): boolean {
  return action === "publish" ? state !== "published" : state === "published";
}

export async function previewBatchState(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<BatchStatePreview>> {
  if (!isObject(input)) return refusal([], "invalid_batch", "A preview is { action, after? }.");
  const extra = unknownKeys(input, ["action", "after"]);
  if (extra) return extra;
  const action = readAction(input.action);
  if (!action.ok) return action;
  const after = input.after;
  if (after !== undefined && !isRecordId(after)) {
    return refusal(["after"], "invalid_after", "after is the last record ID of the page before.");
  }
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const all = set.value.records;
  const start = after === undefined ? 0 : all.findIndex((r) => r.id === after) + 1;
  const page = start <= 0 && after !== undefined ? [] : all.slice(start, start + MAX_BATCH_PREVIEW);
  const rows: BatchStatePreviewRow[] = [];
  for (const listed of page) {
    const read = await service.readRecord(context, listed.id as RecordId);
    if (!read.ok) continue;
    rows.push(
      Object.freeze({
        id: listed.id,
        title: read.value.record.title,
        version: read.value.version,
        state: read.value.state,
        applies: applies(action.value, read.value.state),
        permitted: read.value.can.publish,
      }),
    );
  }
  const last = page[page.length - 1];
  const more = last !== undefined && start + page.length < all.length;
  return {
    ok: true,
    value: Object.freeze({
      rows: Object.freeze(rows),
      total: all.length,
      ...(more ? { next: last.id } : {}),
    }),
  };
}

/**
 * Publishes or withdraws the chosen records of the set, each through the
 * ordinary `publish` or `withdraw` (the publish check, the publish
 * permission, the approval step's rules) at the version previewed. Changing
 * what the public sees takes `confirm: true` (the screen's confirmation);
 * a record an EAD import marked staff-only is never confirmed in bulk: it is
 * refused (`staff_only_unconfirmed`) for the person to publish on its own.
 */
export async function applyBatchState(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<{ readonly results: readonly BatchStateResult[] }>> {
  if (!isObject(input)) {
    return refusal([], "invalid_batch", "A batch is { action, records, confirm, reason? }.");
  }
  const extra = unknownKeys(input, ["action", "records", "confirm", "reason"]);
  if (extra) return extra;
  const action = readAction(input.action);
  if (!action.ok) return action;
  if (input.confirm !== true) {
    return refusal(
      ["confirm"],
      "confirm_required",
      action.value === "publish"
        ? "Publishing puts these records on the public sites: confirm it."
        : "Withdrawing takes these records off the public sites: confirm it.",
    );
  }
  const reason = readReason(input.reason);
  if (!reason.ok) return reason;
  const wanted = readRecordVersions(input.records);
  if (!wanted.ok) return wanted;
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const inSet = new Set(set.value.records.map((r) => r.id));
  const head = `${action.value === "publish" ? "Batch publish" : "Batch withdrawal"} of the set “${set.value.name}”`;
  const why = reason.value === undefined ? head : `${head}: ${reason.value}`;
  const results: BatchStateResult[] = [];
  for (const { id, version } of wanted.value) {
    if (!inSet.has(id)) {
      results.push(notInSet(id) as BatchStateResult);
      continue;
    }
    const read = await service.readRecord(context, id);
    if (!read.ok) {
      results.push(notInSet(id) as BatchStateResult);
      continue;
    }
    if (read.value.version !== version) {
      results.push({
        id,
        outcome: "refused",
        issues: [
          issue(
            ["version"],
            "version_conflict",
            "This record was saved since the preview: preview it again.",
          ),
        ],
      });
      continue;
    }
    if (!applies(action.value, read.value.state)) {
      results.push({ id, outcome: "unchanged" });
      continue;
    }
    const options = { expectedVersion: version, reason: why };
    const changed =
      action.value === "publish"
        ? await service.publish(context, id, options)
        : await service.withdraw(context, id, options);
    results.push(
      changed.ok
        ? {
            id,
            outcome: action.value === "publish" ? "published" : "withdrawn",
            from: version,
            to: changed.value.version,
          }
        : { id, outcome: "refused", issues: changed.issues },
    );
  }
  return { ok: true, value: Object.freeze({ results: Object.freeze(results) }) };
}

// ---------------------------------------------------------------------------
// Batch filing in or taking out of a collection (T-147c2a)

export type BatchFileAction = "file" | "take";

export interface BatchFilePreviewRow {
  readonly id: string;
  readonly title: string;
  readonly version: number;
  /** Whether the action would change it: filed elsewhere or nowhere (file), filed directly in the collection (take). */
  readonly applies: boolean;
  /** Whether the person may edit it. */
  readonly editable: boolean;
  /** For `file`: it is filed in another unit now, and filing moves it out of that one. */
  readonly movesFrom: boolean;
  /** Why it can't be filed (`not_a_unit`), and what the save's checks would say. */
  readonly issues: readonly Issue[];
}

export interface BatchFilePreview {
  readonly rows: readonly BatchFilePreviewRow[];
  readonly total: number;
  readonly next?: string;
}

function readFileAction(value: unknown): ServiceResult<BatchFileAction> {
  if (value === "file" || value === "take") return { ok: true, value };
  return refusal(["action"], "invalid_action", "The action is file or take.");
}

const NOT_A_UNIT = (): Issue =>
  issue(["kind"], "not_a_unit", "Only archival units are filed in collections.");

/**
 * The collection named, when the person may see it and it is an archival
 * unit; anything else answers alike (`unknown_collection`), so the batch
 * says nothing of a record the person can't see.
 */
async function readCollection(
  service: RecordService,
  context: ServiceContext,
  collectionId: unknown,
): Promise<ServiceResult<RecordId>> {
  const unknown = refusal(["collectionId"], "unknown_collection", "There is no such collection.");
  if (!isRecordId(collectionId)) return unknown;
  const read = await service.readRecord(context, collectionId);
  if (!read.ok || read.value.record.kind !== "archival_unit") return unknown;
  return { ok: true, value: collectionId };
}

/** The record's draft filed in `collectionId` (file) or in nothing (take), or why not. */
function filedDraft(
  record: { readonly kind: string; readonly parentId?: string },
  action: BatchFileAction,
  collectionId: RecordId,
): { readonly draft?: object; readonly applies: boolean; readonly issue?: Issue } {
  if (record.kind !== "archival_unit") return { applies: false, issue: NOT_A_UNIT() };
  if (action === "file") {
    if (record.parentId === collectionId) return { applies: false };
    return { applies: true, draft: { ...record, parentId: collectionId } };
  }
  if (record.parentId !== collectionId) return { applies: false };
  const rest: Record<string, unknown> = { ...record };
  delete rest.parentId;
  return { applies: true, draft: rest };
}

/**
 * A page of the set's records the person may see, with whether filing them
 * in (or taking them out of) the collection changes each, and what the
 * save's dry run says where it does. Nothing is written.
 */
export async function previewBatchFile(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<BatchFilePreview>> {
  if (!isObject(input)) {
    return refusal([], "invalid_batch", "A preview is { action, collectionId, after? }.");
  }
  const extra = unknownKeys(input, ["action", "collectionId", "after"]);
  if (extra) return extra;
  const action = readFileAction(input.action);
  if (!action.ok) return action;
  const after = input.after;
  if (after !== undefined && !isRecordId(after)) {
    return refusal(["after"], "invalid_after", "after is the last record ID of the page before.");
  }
  // The set first: someone who may not see it learns nothing of the collection.
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const collection = await readCollection(service, context, input.collectionId);
  if (!collection.ok) return collection;
  const all = set.value.records;
  const start = after === undefined ? 0 : all.findIndex((r) => r.id === after) + 1;
  const page = start <= 0 && after !== undefined ? [] : all.slice(start, start + MAX_BATCH_PREVIEW);
  const rows: BatchFilePreviewRow[] = [];
  for (const listed of page) {
    const read = await service.readRecord(context, listed.id as RecordId);
    if (!read.ok) continue;
    const { record, version, can } = read.value;
    const planned = filedDraft(record, action.value, collection.value);
    const issues: Issue[] = planned.issue === undefined ? [] : [planned.issue];
    if (can.edit && planned.draft !== undefined) {
      const check = await service.checkRecord(context, planned.draft, { recordId: listed.id });
      if (check.ok) issues.push(...check.value.issues);
      else issues.push(...check.issues);
    }
    rows.push(
      Object.freeze({
        id: listed.id,
        title: record.title,
        version,
        applies: planned.applies,
        editable: can.edit,
        movesFrom: action.value === "file" && planned.applies && "parentId" in record,
        issues: Object.freeze(issues),
      }),
    );
  }
  const last = page[page.length - 1];
  const more = last !== undefined && start + page.length < all.length;
  return {
    ok: true,
    value: Object.freeze({
      rows: Object.freeze(rows),
      total: all.length,
      ...(more ? { next: last.id } : {}),
    }),
  };
}

/**
 * Files the chosen records of the set in the collection (or takes them out
 * of it, leaving them filed in nothing), each through the ordinary save of
 * its `parentId` at the version previewed (the arrangement rules and cycle
 * guard, the edit permission where it leaves and where it goes, the
 * approval step), so a batch edit's undo (`…/batch-edit/undo`) takes it back.
 */
export async function applyBatchFile(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<{ readonly results: readonly BatchApplyResult[] }>> {
  if (!isObject(input)) {
    return refusal([], "invalid_batch", "A batch is { action, collectionId, records, reason? }.");
  }
  const extra = unknownKeys(input, ["action", "collectionId", "records", "reason"]);
  if (extra) return extra;
  const action = readFileAction(input.action);
  if (!action.ok) return action;
  const reason = readReason(input.reason);
  if (!reason.ok) return reason;
  const wanted = readRecordVersions(input.records);
  if (!wanted.ok) return wanted;
  // The set first: someone who may not see it learns nothing of the collection.
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const collection = await readCollection(service, context, input.collectionId);
  if (!collection.ok) return collection;
  const inSet = new Set(set.value.records.map((r) => r.id));
  const head = `${action.value === "file" ? "Batch filing" : "Batch taking out of a collection"} of the set “${set.value.name}”`;
  const why = reason.value === undefined ? head : `${head}: ${reason.value}`;
  const results: BatchApplyResult[] = [];
  for (const { id, version } of wanted.value) {
    if (!inSet.has(id)) {
      results.push(notInSet(id));
      continue;
    }
    results.push(await fileOne(service, context, id, version, action.value, collection.value, why));
  }
  return { ok: true, value: Object.freeze({ results: Object.freeze(results) }) };
}

async function fileOne(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
  version: number,
  action: BatchFileAction,
  collectionId: RecordId,
  reason: string,
): Promise<BatchApplyResult> {
  const read = await service.readRecord(context, id);
  if (!read.ok) return notInSet(id);
  if (read.value.version !== version) {
    return {
      id,
      outcome: "refused",
      issues: [
        issue(
          ["version"],
          "version_conflict",
          "This record was saved since the preview: preview it again.",
        ),
      ],
    };
  }
  if (!read.value.can.edit) {
    return {
      id,
      outcome: "refused",
      issues: [issue(["id"], "not_permitted", "You may not edit this record.")],
    };
  }
  const planned = filedDraft(read.value.record, action, collectionId);
  if (planned.issue !== undefined) return { id, outcome: "refused", issues: [planned.issue] };
  if (planned.draft === undefined) return { id, outcome: "unchanged" };
  const options = { expectedVersion: version, reason };
  const saved = await service.updateRecord(context, id, planned.draft, options);
  if (saved.ok) {
    return saved.value.changed
      ? { id, outcome: "saved", from: version, to: saved.value.version }
      : { id, outcome: "unchanged" };
  }
  if (!isRefusedWith(saved, "review_required")) {
    return { id, outcome: "refused", issues: saved.issues };
  }
  const proposed = await service.proposeRecordChange(context, id, planned.draft, options);
  if (!proposed.ok) return { id, outcome: "refused", issues: proposed.issues };
  return { id, outcome: "proposed", changeId: proposed.value.id };
}

// ---------------------------------------------------------------------------
// Batch moving into a box or out of one (T-147c2b)

export type BatchBoxAction = "into" | "out";

export interface BatchBoxPreviewRow {
  readonly id: string;
  readonly title: string;
  /** Whether the action would move it: anywhere but the box (into), in the box itself (out). */
  readonly applies: boolean;
  /** Whether the person may edit it (a move takes the edit permission for its home site). */
  readonly editable: boolean;
  /** Out on loan, on exhibition, at a conservator …: never moved by a batch. */
  readonly away: boolean;
  /** Where it is now ("Archive room › Shelf A › Box 12"), or null when it has never been placed. */
  readonly now: string | null;
}

export interface BatchBoxPreview {
  readonly rows: readonly BatchBoxPreviewRow[];
  readonly total: number;
  readonly next?: string;
}

export type BatchBoxResult =
  | { readonly id: string; readonly outcome: "moved"; readonly moveId: string }
  | { readonly id: string; readonly outcome: "unchanged" }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] };

function readBoxAction(value: unknown): ServiceResult<BatchBoxAction> {
  if (value === "into" || value === "out") return { ok: true, value };
  return refusal(["action"], "invalid_action", "The action is into or out.");
}

/**
 * The container named and, for `out`, the place the records go, from the
 * organization's storage as the person may read it; anything else answers
 * `unknown_container` (or `unknown_location`).
 */
async function readBoxPlaces(
  service: RecordService,
  context: ServiceContext,
  action: BatchBoxAction,
  containerId: unknown,
  to: unknown,
): Promise<ServiceResult<BoxPlaces>> {
  const storage = await service.readStorage(context);
  if (!storage.ok) return storage;
  const byId = new Map(storage.value.locations.map((l) => [l.location.id as string, l.location]));
  const box = typeof containerId === "string" ? byId.get(containerId) : undefined;
  if (box?.container !== true) {
    return refusal(["containerId"], "unknown_container", "There is no such box or container.");
  }
  // The box and every place inside it (folders in a box): a record there is in the box already.
  const within = new Set<string>([box.id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const location of byId.values()) {
      if (
        location.parentId !== undefined &&
        within.has(location.parentId) &&
        !within.has(location.id)
      ) {
        within.add(location.id);
        grew = true;
      }
    }
  }
  if (action === "into") return { ok: true, value: { box: box.id, within } };
  const place = typeof to === "string" ? byId.get(to) : undefined;
  if (place === undefined || place.id === box.id) {
    return refusal(["to"], "unknown_location", "Choose the place the records go to.");
  }
  return { ok: true, value: { box: box.id, within, to: place.id } };
}

interface BoxPlaces {
  readonly box: string;
  /** The box and every place inside it. */
  readonly within: ReadonlySet<string>;
  readonly to?: string;
}

interface WhereNow {
  readonly locationId: string;
  readonly label: string;
  /** Out on loan, at a conservator, on exhibition …: never rehoused from a batch. */
  readonly away: boolean;
  /** The day it got there: a batch move may not be dated before it. */
  readonly since: string;
}

/** Where the record is now, as the person may read it: its location ID and path, or null. */
async function whereNow(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
): Promise<ServiceResult<WhereNow | null>> {
  const read = await service.recordStorage(context, id);
  if (!read.ok) return read;
  const at = read.value.whereabouts;
  return {
    ok: true,
    value:
      at === null
        ? null
        : { locationId: at.current.id, label: at.currentLabel, away: at.away, since: at.since },
  };
}

/** Whether the move changes the record: not in the box or inside it (into), in the box itself (out). */
const boxApplies = (action: BatchBoxAction, places: BoxPlaces, now: WhereNow | null): boolean =>
  action === "into"
    ? now === null || !places.within.has(now.locationId)
    : now?.locationId === places.box;

/**
 * A page of the set's records the person may see, with where each is and
 * whether the move changes it. Nothing is written.
 */
export async function previewBatchBox(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<BatchBoxPreview>> {
  if (!isObject(input)) {
    return refusal([], "invalid_batch", "A preview is { action, containerId, after? }.");
  }
  const extra = unknownKeys(input, ["action", "containerId", "after"]);
  if (extra) return extra;
  const action = readBoxAction(input.action);
  if (!action.ok) return action;
  const after = input.after;
  if (after !== undefined && !isRecordId(after)) {
    return refusal(["after"], "invalid_after", "after is the last record ID of the page before.");
  }
  // The set first: someone who may not see it learns nothing of the storage.
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const places = await readBoxPlaces(service, context, "into", input.containerId, undefined);
  if (!places.ok) return places;
  const all = set.value.records;
  const start = after === undefined ? 0 : all.findIndex((r) => r.id === after) + 1;
  const page = start <= 0 && after !== undefined ? [] : all.slice(start, start + MAX_BATCH_PREVIEW);
  const rows: BatchBoxPreviewRow[] = [];
  for (const listed of page) {
    const read = await service.readRecord(context, listed.id as RecordId);
    if (!read.ok) continue;
    const at = await whereNow(service, context, listed.id as RecordId);
    // A record whose whereabouts the person may not read is shown, never moved.
    const now = at.ok ? at.value : null;
    rows.push(
      Object.freeze({
        id: listed.id,
        title: read.value.record.title,
        applies: at.ok && now?.away !== true && boxApplies(action.value, places.value, now),
        away: now?.away === true,
        editable: at.ok && read.value.can.edit,
        now: now?.label ?? null,
      }),
    );
  }
  const last = page[page.length - 1];
  const more = last !== undefined && start + page.length < all.length;
  return {
    ok: true,
    value: Object.freeze({
      rows: Object.freeze(rows),
      total: all.length,
      ...(more ? { next: last.id } : {}),
    }),
  };
}

/**
 * Moves the chosen records of the set into the box (`into`), or those in
 * the box itself out of it to `to` (`out`), each through the ordinary
 * storage move (a rehousing, on `movedOn`, so the place becomes its normal
 * one and a "rehoused" event is added, D-331): the edit permission for the
 * record's home site, the organization's storage lock and the whole-history
 * check. Moves are never undone or deleted (D-115): a batch the other way
 * puts them back.
 */
export async function applyBatchBox(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<{ readonly results: readonly BatchBoxResult[] }>> {
  if (!isObject(input)) {
    return refusal(
      [],
      "invalid_batch",
      "A batch is { action, containerId, to?, movedOn, position?, records, reason? }.",
    );
  }
  const extra = unknownKeys(input, [
    "action",
    "containerId",
    "to",
    "movedOn",
    "position",
    "records",
    "reason",
  ]);
  if (extra) return extra;
  const action = readBoxAction(input.action);
  if (!action.ok) return action;
  if (action.value === "into" && input.to !== undefined) {
    return refusal(["to"], "unknown_property", "Moving into a box goes to the box.");
  }
  if (action.value === "out" && input.position !== undefined) {
    return refusal(["position"], "unknown_property", "A position is given only in a box.");
  }
  const movedOn = input.movedOn;
  if (typeof movedOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(movedOn)) {
    return refusal(["movedOn"], "invalid_day", "movedOn is the day of the move, YYYY-MM-DD.");
  }
  const reason = readReason(input.reason);
  if (!reason.ok) return reason;
  const wanted = readRecordIds(input.records);
  if (!wanted.ok) return wanted;
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const places = await readBoxPlaces(service, context, action.value, input.containerId, input.to);
  if (!places.ok) return places;
  const inSet = new Set(set.value.records.map((r) => r.id));
  const head = `Batch move of the set “${set.value.name}”`;
  const note = (reason.value === undefined ? head : `${head}: ${reason.value}`).slice(0, 2000);
  const destination = places.value.to ?? places.value.box;
  const results: BatchBoxResult[] = [];
  for (const id of wanted.value) {
    if (!inSet.has(id)) {
      results.push(notInSet(id) as BatchBoxResult);
      continue;
    }
    const read = await service.readRecord(context, id);
    if (!read.ok) {
      results.push(notInSet(id) as BatchBoxResult);
      continue;
    }
    const at = await whereNow(service, context, id);
    if (!at.ok) {
      results.push({ id, outcome: "refused", issues: at.issues });
      continue;
    }
    if (!boxApplies(action.value, places.value, at.value)) {
      results.push({ id, outcome: "unchanged" });
      continue;
    }
    if (at.value?.away === true) {
      results.push({
        id,
        outcome: "refused",
        issues: [
          issue(["id"], "away", "This record is away (on loan, on show …): move it on its own."),
        ],
      });
      continue;
    }
    if (at.value !== null && movedOn < at.value.since) {
      results.push({
        id,
        outcome: "refused",
        issues: [
          issue(
            ["movedOn"],
            "before_last_move",
            "This record moved after that day: give a later day.",
          ),
        ],
      });
      continue;
    }
    const moved = await service.recordMove(context, {
      recordId: id,
      locationId: destination,
      movedOn,
      reason: "rehousing",
      note,
      ...(input.position === undefined ? {} : { position: input.position }),
    });
    results.push(
      moved.ok
        ? { id, outcome: "moved", moveId: moved.value.id }
        : { id, outcome: "refused", issues: moved.issues },
    );
  }
  return { ok: true, value: Object.freeze({ results: Object.freeze(results) }) };
}

/** The records a move batch takes: 1 to `MAX_BATCH_RECORDS` record IDs, each once. */
function readRecordIds(list: unknown): ServiceResult<readonly RecordId[]> {
  if (
    !Array.isArray(list) ||
    list.length === 0 ||
    list.length > MAX_BATCH_RECORDS ||
    !list.every((id) => isRecordId(id)) ||
    new Set(list).size !== list.length
  ) {
    return refusal(
      ["records"],
      "invalid_records",
      `A batch moves 1 to ${String(MAX_BATCH_RECORDS)} records, each named once by its ID.`,
    );
  }
  return { ok: true, value: list };
}
