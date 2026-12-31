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
 * - **Add to or take from an exhibition** (T-147c2c, `previewBatchShow`,
 *   `applyBatchShow`) is one ordinary save of the exhibition's objects.
 *
 * Every step names records of the set the person may see now (the set's
 * own rule, D-353); any other is `not_in_set` and untouched.
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import {
  isRecordId,
  issue,
  type CatalogRecord,
  type Issue,
  type JsonValue,
  type RecordId,
} from "@oculus/core";
import {
  MAX_BATCH_EDITS,
  MAX_BATCH_PREVIEW,
  MAX_BATCH_RECORDS,
  applyBatchEdits,
  validateBatchEdits,
  type BatchFieldChange,
  type BatchFieldEdit,
} from "@oculus/core/batch-edit";
import type {
  ContainerBatchResult,
  RecordEdit,
  RecordPageUses,
  RecordService,
  ServiceContext,
  ServiceResult,
} from "@oculus/service";

/** The longest reason a person may give for a batch. */
export const MAX_BATCH_REASON = 500;

/**
 * How much one batch call may do (S-424, D-410): `perCall` records at most,
 * and no new record started once `budgetMs` has passed since the batch's
 * records began (the rest are
 * answered `not_reached`, to be sent again), so a call ends well before a
 * host's request time limit.
 */
export interface BatchLimits {
  readonly perCall: number;
  readonly budgetMs: number;
}

/** Behind the PHP front (one-request mode or the always-running app): a shared host. */
export const SHARED_HOST_BATCH: BatchLimits = Object.freeze({
  perCall: MAX_BATCH_RECORDS,
  budgetMs: 12_000,
});

/**
 * Oculus on a port of its own (a VPS, a Node.js host, the desktop). Both
 * budgets stay well inside the server's 30 s handler limit
 * (`SERVER_TIMEOUTS.handler`), leaving room for a request's start-up and
 * the one record still running when the budget ends (the review of S-424):
 * a reply cut off by that limit would leave saves unsaid.
 */
export const OWN_PORT_BATCH: BatchLimits = Object.freeze({ perCall: 200, budgetMs: 18_000 });

/**
 * The limits for how Oculus is served: a shared host's unless it is known
 * to listen on a port of its own (anything unknown is treated as shared).
 */
export function batchLimitsFor(servingMode: string | undefined): BatchLimits {
  return servingMode === "port" ? OWN_PORT_BATCH : SHARED_HOST_BATCH;
}

/** A call's time budget: the first record always runs; later ones only before the deadline. */
export function budgetOf(limits: BatchLimits): () => boolean {
  const deadline = Date.now() + limits.budgetMs;
  let started = false;
  return () => {
    if (!started) {
      started = true;
      return false;
    }
    return Date.now() >= deadline;
  };
}

/**
 * A preview page's size (S-425): the install's per-call limit when it is
 * known (the same number the save takes), else the old ten.
 */
function previewSize(limits: BatchLimits | undefined): number {
  return limits === undefined ? MAX_BATCH_PREVIEW : limits.perCall;
}

/** A preview's time budget: it stops between records and names the next page from the last one read. */
function previewBudget(limits: BatchLimits | undefined): () => boolean {
  return limits === undefined ? () => false : budgetOf(limits);
}

/** Where the page after the record `after` starts; undefined when that record left the set meanwhile. */
function startOf(all: readonly { readonly id: string }[], after?: string): number | undefined {
  if (after === undefined) return 0;
  const at = all.findIndex((r) => r.id === after);
  return at < 0 ? undefined : at + 1;
}

/**
 * The record a preview was to go on from was deleted, or left the set, since
 * the page before (S-1434): said, never answered as the end of the set, or
 * the records after it would be passed over in silence.
 */
const setChanged = (): Refusal =>
  refusal(
    ["after"],
    "set_changed",
    "This set changed since the page before. Preview it again from the start.",
  );

const notReached = (id: string) => ({ id, outcome: "not_reached" as const });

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
  /** How many records a call of this install may apply or undo (S-425): the screen sends in calls this size. */
  readonly limit?: number;
}

export type BatchApplyResult =
  | { readonly id: string; readonly outcome: "saved"; readonly from: number; readonly to: number }
  | { readonly id: string; readonly outcome: "proposed"; readonly changeId: string }
  | { readonly id: string; readonly outcome: "unchanged" }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] }
  /** Not tried: the call's time ran out first (S-424); send it again. */
  | { readonly id: string; readonly outcome: "not_reached" };

export type BatchUndoStep =
  | { readonly id: RecordId; readonly from: number; readonly to: number }
  | { readonly id: RecordId; readonly changeId: string };

export type BatchUndoResult =
  | { readonly id: string; readonly outcome: "restored" | "withdrawn" }
  | { readonly id: string; readonly outcome: "proposed"; readonly changeId: string }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] }
  | { readonly id: string; readonly outcome: "not_reached" };

export interface Refusal {
  readonly ok: false;
  readonly issues: readonly Issue[];
}

export function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function unknownKeys(
  input: Record<string, unknown>,
  allowed: readonly string[],
): Refusal | null {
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

/** The records a batch saves: 1 to `max` `{ id, version }`, each once. */
function readRecordVersions(
  list: unknown,
  max: number,
): ServiceResult<readonly { readonly id: RecordId; readonly version: number }[]> {
  if (!Array.isArray(list) || list.length === 0 || list.length > max) {
    return refusal(
      ["records"],
      "invalid_records",
      `A batch saves 1 to ${String(max)} records here: [{ id, version }].`,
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
  limits?: BatchLimits,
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
  const start = startOf(all, after);
  if (start === undefined) return setChanged();
  const page = all.slice(start, start + previewSize(limits));
  const rows: BatchPreviewRow[] = [];
  const outOfTime = previewBudget(limits);
  let done = 0;
  for (const listed of page) {
    if (outOfTime()) break;
    const row = await previewOne(service, context, listed.id as RecordId, edits.value);
    if (row !== undefined) rows.push(row);
    done += 1;
  }
  const last = page[done - 1];
  const more = last !== undefined && start + done < all.length;
  return {
    ok: true,
    value: Object.freeze({
      rows: Object.freeze(rows),
      total: all.length,
      ...(more ? { next: last.id } : {}),
      ...(limits === undefined ? {} : { limit: limits.perCall }),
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
  limits: BatchLimits = SHARED_HOST_BATCH,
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
  const wanted = readRecordVersions(input.records, limits.perCall);
  if (!wanted.ok) return wanted;
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const inSet = new Set(set.value.records.map((r) => r.id));
  const why = logReason(set.value.name, reason.value, false);
  const spent = budgetOf(limits);
  const results: BatchApplyResult[] = [];
  for (const { id, version } of wanted.value) {
    results.push(
      !inSet.has(id)
        ? notInSet(id)
        : spent()
          ? notReached(id)
          : await applyOne(service, context, id, version, edits.value, why),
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
  version: number | undefined,
  edits: readonly BatchFieldEdit[],
  reason: string,
): Promise<BatchApplyResult> {
  // Read and saved in one transaction (S-423, D-410), the save the ordinary
  // one: its permission check comes before anything about the record is
  // answered, so a record out of sight is never described.
  return savedOrProposed(service, context, id, version, reason, (record) => {
    const outcome = applyBatchEdits(record.fields, edits);
    // An edit that doesn't apply is said, never skipped in silence (the
    // independent review of S-423): the record is left as it is.
    if (outcome.notices.length > 0) return { issues: outcome.notices };
    if (outcome.changes.length === 0) return { unchanged: true };
    return { draft: draftWith(record, outcome.fields) };
  });
}

/**
 * Saves the draft `edit` makes of the record as stored now through the
 * ordinary save (`updateRecordWith`), at `version` (or the version read,
 * when none is named), and where the approval step holds the record
 * proposes that draft instead (`proposeRecordChange`). A record the person
 * can't see answers `not_in_set`, never more.
 */
export async function savedOrProposed(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
  version: number | undefined,
  reason: string,
  edit: (record: CatalogRecord) => RecordEdit,
): Promise<BatchApplyResult> {
  // What the edit made, and of which version, for a proposal.
  let made: { draft: object; version: number } | undefined;
  const options = { ...(version === undefined ? {} : { expectedVersion: version }), reason };
  const saved = await service.updateRecordWith(
    context,
    id,
    (record, read) => {
      const out = edit(record);
      made = "draft" in out ? { draft: out.draft, version: read } : undefined;
      return out;
    },
    options,
  );
  if (saved.ok) {
    return saved.value.changed
      ? {
          id,
          outcome: "saved",
          from: made?.version ?? saved.value.version - 1,
          to: saved.value.version,
        }
      : { id, outcome: "unchanged" };
  }
  if (isRefusedWith(saved, "unknown_record")) return notInSet(id);
  if (isRefusedWith(saved, "version_conflict")) {
    return {
      id,
      outcome: "refused",
      issues: [
        issue(
          ["version"],
          "version_conflict",
          "This record was saved by someone else meanwhile: read or preview it again.",
        ),
      ],
    };
  }
  if (!isRefusedWith(saved, "review_required") || made === undefined) {
    return { id, outcome: "refused", issues: saved.issues };
  }
  const proposed = await service.proposeRecordChange(context, id, made.draft, {
    expectedVersion: made.version,
    reason,
  });
  if (!proposed.ok) return { id, outcome: "refused", issues: proposed.issues };
  return { id, outcome: "proposed", changeId: proposed.value.id };
}

/** What an undo asks for: the steps a batch answered, checked. */
export function readUndo(
  input: unknown,
  limits: BatchLimits,
): ServiceResult<{
  readonly steps: readonly BatchUndoStep[];
  readonly reason: string | undefined;
  readonly confirmMadePublic: readonly string[] | undefined;
}> {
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
  if (!Array.isArray(list) || list.length === 0 || list.length > limits.perCall) {
    return refusal(
      ["steps"],
      "invalid_steps",
      `An undo takes 1 to ${String(limits.perCall)} steps here, as the batch answered them.`,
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
  return { ok: true, value: { steps, reason: reason.value, confirmMadePublic } };
}

export async function undoBatchEdit(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
  limits: BatchLimits = SHARED_HOST_BATCH,
): Promise<ServiceResult<{ readonly results: readonly BatchUndoResult[] }>> {
  const read = readUndo(input, limits);
  if (!read.ok) return read;
  const { steps, reason, confirmMadePublic } = read.value;
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const inSet = new Set(set.value.records.map((r) => r.id));
  const why = logReason(set.value.name, reason, true);
  const spent = budgetOf(limits);
  const results: BatchUndoResult[] = [];
  for (const step of steps) {
    results.push(
      !inSet.has(step.id)
        ? notInSet(step.id)
        : spent()
          ? notReached(step.id)
          : await undoOne(service, context, step, why, confirmMadePublic),
    );
  }
  return { ok: true, value: Object.freeze({ results: Object.freeze(results) }) };
}

export async function undoOne(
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
  /** For `withdraw`: the pages and exhibits that would lose it (T-207i); left out when none. */
  readonly usedOn?: RecordPageUses;
}

export interface BatchStatePreview {
  readonly rows: readonly BatchStatePreviewRow[];
  readonly total: number;
  readonly next?: string;
  /** The install's per-call limit for the save (S-425). */
  readonly limit?: number;
}

export type BatchStateResult =
  | {
      readonly id: string;
      readonly outcome: "published" | "withdrawn";
      readonly from: number;
      readonly to: number;
    }
  | { readonly id: string; readonly outcome: "unchanged" }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] }
  | { readonly id: string; readonly outcome: "not_reached" };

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
  limits?: BatchLimits,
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
  const start = startOf(all, after);
  if (start === undefined) return setChanged();
  const page = all.slice(start, start + previewSize(limits));
  const rows: BatchStatePreviewRow[] = [];
  const outOfTime = previewBudget(limits);
  let done = 0;
  for (const listed of page) {
    if (outOfTime()) break;
    done += 1;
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
  const last = page[done - 1];
  const more = last !== undefined && start + done < all.length;
  const shown = action.value === "withdraw" ? await withPageUses(service, context, rows) : rows;
  return {
    ok: true,
    value: Object.freeze({
      rows: Object.freeze(shown),
      total: all.length,
      ...(more ? { next: last.id } : {}),
      ...(limits === undefined ? {} : { limit: limits.perCall }),
    }),
  };
}

/** The rows a withdrawal would change, each with the pages and exhibits that use it (T-207i). */
export async function withPageUses<T extends { readonly id: string; readonly applies: boolean }>(
  service: RecordService,
  context: ServiceContext,
  rows: readonly T[],
): Promise<readonly (T & { readonly usedOn?: RecordPageUses })[]> {
  const asked = rows.filter((r) => r.applies).map((r) => r.id);
  if (asked.length === 0) return rows;
  const found = await service.recordPageUses(context, asked);
  if (!found.ok) return rows;
  return rows.map((row) => {
    const uses = found.value.uses.filter((u) => u.recordId === row.id);
    const unnamed = found.value.unnamed.filter((u) => u.recordId === row.id);
    return uses.length + unnamed.length === 0
      ? row
      : Object.freeze({ ...row, usedOn: Object.freeze({ uses, unnamed }) });
  });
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
  limits: BatchLimits = SHARED_HOST_BATCH,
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
  const wanted = readRecordVersions(input.records, limits.perCall);
  if (!wanted.ok) return wanted;
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const inSet = new Set(set.value.records.map((r) => r.id));
  const head = `${action.value === "publish" ? "Batch publish" : "Batch withdrawal"} of the set “${set.value.name}”`;
  const why = reason.value === undefined ? head : `${head}: ${reason.value}`;
  const spent = budgetOf(limits);
  const results: BatchStateResult[] = [];
  for (const { id, version } of wanted.value) {
    results.push(
      !inSet.has(id)
        ? (notInSet(id) as BatchStateResult)
        : spent()
          ? notReached(id)
          : await stateOne(service, context, id, version, action.value, why),
    );
  }
  return { ok: true, value: Object.freeze({ results: Object.freeze(results) }) };
}

/**
 * One record published or withdrawn through the ordinary `publish` or
 * `withdraw` at `version` (or the version read, when none is named); one
 * the person can't see is `not_in_set`, one the action doesn't change is
 * `unchanged`.
 */
async function stateOne(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
  version: number | undefined,
  action: BatchStateAction,
  why: string,
): Promise<BatchStateResult> {
  const read = await service.readRecord(context, id);
  if (!read.ok) return notInSet(id) as BatchStateResult;
  const at = version ?? read.value.version;
  if (read.value.version !== at) {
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
  if (!applies(action, read.value.state)) return { id, outcome: "unchanged" };
  const options = { expectedVersion: at, reason: why };
  const changed =
    action === "publish"
      ? await service.publish(context, id, options)
      : await service.withdraw(context, id, options);
  return changed.ok
    ? {
        id,
        outcome: action === "publish" ? "published" : "withdrawn",
        from: at,
        to: changed.value.version,
      }
    : { id, outcome: "refused", issues: changed.issues };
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
  /** Why it can't be filed (`not_a_unit`: not a unit or an item), and what the save's checks would say. */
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
  issue(
    ["kind"],
    "not_a_unit",
    "Only archival units and items (objects) are filed in collections.",
  );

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
  // Archival units, and items (objects) since S-373 (D-373).
  if (record.kind !== "archival_unit" && record.kind !== "object") {
    return { applies: false, issue: NOT_A_UNIT() };
  }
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
  const start = startOf(all, after);
  if (start === undefined) return setChanged();
  const page = all.slice(start, start + MAX_BATCH_PREVIEW);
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
  limits: BatchLimits = SHARED_HOST_BATCH,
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
  const wanted = readRecordVersions(input.records, limits.perCall);
  if (!wanted.ok) return wanted;
  // The set first: someone who may not see it learns nothing of the collection.
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const collection = await readCollection(service, context, input.collectionId);
  if (!collection.ok) return collection;
  const inSet = new Set(set.value.records.map((r) => r.id));
  const head = `${action.value === "file" ? "Batch filing" : "Batch taking out of a collection"} of the set “${set.value.name}”`;
  const why = reason.value === undefined ? head : `${head}: ${reason.value}`;
  const spent = budgetOf(limits);
  const results: BatchApplyResult[] = [];
  for (const { id, version } of wanted.value) {
    if (!inSet.has(id)) {
      results.push(notInSet(id));
      continue;
    }
    if (spent()) {
      results.push(notReached(id));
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
  version: number | undefined,
  action: BatchFileAction,
  collectionId: RecordId,
  reason: string,
): Promise<BatchApplyResult> {
  // Read and saved in one transaction (S-423, D-410).
  return savedOrProposed(service, context, id, version, reason, (record) => {
    const planned = filedDraft(record, action, collectionId);
    if (planned.issue !== undefined) return { issues: [planned.issue] };
    if (planned.draft === undefined) return { unchanged: true };
    return { draft: planned.draft };
  });
}

/** The most records the connector files in one call on a shared host (S-373c), as a batch apply. */
export const MAX_FILED_PER_CALL = MAX_BATCH_RECORDS;

/**
 * Files up to 25 records (items or archival units) in a collection, or takes
 * them out of it, for the Claude connector (S-373c, D-373): each record read
 * as the person may see it and saved through the ordinary update of its
 * `parentId` at the version just read (the same `fileOne` as batch filing,
 * so every rule of the save and the approval step apply), or with `check`
 * only tried (`checkRecord`), nothing saved. No set is needed: the records
 * are named. A record the person can't see answers `unknown_record`, as any
 * missing one; a collection they can't see answers `unknown_collection`.
 */
export async function fileInCollection(
  service: RecordService,
  context: ServiceContext,
  input: unknown,
  limits: BatchLimits = SHARED_HOST_BATCH,
): Promise<ServiceResult<readonly (BatchApplyResult | BatchCheckResult)[]>> {
  if (!isObject(input)) {
    return refusal(
      [],
      "invalid_batch",
      "Give { action, collectionId, recordIds, check?, reason? }.",
    );
  }
  const extra = unknownKeys(input, ["action", "collectionId", "recordIds", "check", "reason"]);
  if (extra) return extra;
  const action = readFileAction(input.action ?? "file");
  if (!action.ok) return action;
  const reason = readReason(input.reason);
  if (!reason.ok) return reason;
  const named = readNamedRecords(input.recordIds, limits.perCall);
  if (!named.ok) return named;
  const ids = named.value;
  if (input.check !== undefined && typeof input.check !== "boolean") {
    return refusal(["check"], "invalid_check", "check is true or false.");
  }
  const collection = await readCollection(service, context, input.collectionId);
  if (!collection.ok) return collection;
  const head = action.value === "file" ? "Filed in a collection" : "Taken out of a collection";
  const why = reason.value === undefined ? head : `${head}: ${reason.value}`;
  const spent = budgetOf(limits);
  const results: (BatchApplyResult | BatchCheckResult)[] = [];
  for (const id of ids) {
    if (spent()) {
      results.push(notReached(id));
      continue;
    }
    if (input.check !== true) {
      // Saved at the version read in the same transaction (S-423, D-410).
      const done = await fileOne(
        service,
        context,
        id,
        undefined,
        action.value,
        collection.value,
        why,
      );
      results.push(
        done.outcome === "refused" && done.issues.some((i) => i.code === "not_in_set")
          ? {
              id,
              outcome: "refused",
              issues: [
                issue(
                  ["recordIds"],
                  "unknown_record",
                  "The organization has no record with this ID.",
                ),
              ],
            }
          : done,
      );
      continue;
    }
    const read = await service.readRecord(context, id);
    if (!read.ok) {
      results.push({
        id,
        outcome: "refused",
        issues: [
          issue(["recordIds"], "unknown_record", "The organization has no record with this ID."),
        ],
      });
      continue;
    }
    const planned = filedDraft(read.value.record, action.value, collection.value);
    if (planned.issue !== undefined) {
      results.push({ id, outcome: "refused", issues: [planned.issue] });
    } else if (planned.draft === undefined) {
      results.push({ id, outcome: "unchanged" });
    } else if (!read.value.can.edit) {
      results.push({
        id,
        outcome: "refused",
        issues: [issue(["id"], "not_permitted", "You may not edit this record.")],
      });
    } else {
      const check = await service.checkRecord(context, planned.draft, { recordId: id });
      const found = check.ok ? check.value.issues : check.issues;
      results.push(
        found.length === 0
          ? { id, outcome: "would_save" }
          : { id, outcome: "refused", issues: found },
      );
    }
  }
  return { ok: true, value: Object.freeze(results) };
}

/** A record `fileInCollection` only tried (`check`): it would be saved. */
export interface BatchCheckResult {
  readonly id: string;
  readonly outcome: "would_save";
}

// ---------------------------------------------------------------------------
// Batch moving into a box or out of one (T-147c2b)

export type BatchBoxAction = "into" | "out";

export interface BatchBoxPreviewRow {
  readonly id: string;
  readonly title: string;
  /**
   * Whether the batch would move it: not in the box or a place inside it
   * (into), in the box itself (out), and neither away nor out of the
   * person's reach (`issues` says why not).
   */
  readonly applies: boolean;
  /** Whether the person may move it (the edit permission for its home site's whole catalog). */
  readonly editable: boolean;
  /** Out on loan, on exhibition, at a conservator …: never moved by a batch. */
  readonly away: boolean;
  /** Where it is now ("Archive room › Shelf A › Box 12"), or null when never placed or out of sight. */
  readonly now: string | null;
  /** Why the move would be refused (`away`, `not_permitted` …). */
  readonly issues: readonly Issue[];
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

/** The service's answer for one record as a preview row's parts. */
function boxRow(result: ContainerBatchResult | undefined) {
  return {
    /** Whether the move would change it and be allowed. */
    applies: result?.outcome === "moved",
    editable: result?.movable === true,
    away: result?.away === true,
    now: result?.now ?? null,
    issues: Object.freeze(result?.outcome === "refused" ? [...(result.issues ?? [])] : []),
  };
}

/**
 * A page of the set's records the person may see, with where each is and
 * whether the move would change it (the storage's own check, read once for
 * the page). Nothing is written.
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
  const all = set.value.records;
  const start = startOf(all, after);
  if (start === undefined) return setChanged();
  const page = all.slice(start, start + MAX_BATCH_PREVIEW);
  const shown: { id: RecordId; title: string }[] = [];
  for (const listed of page) {
    const read = await service.readRecord(context, listed.id as RecordId);
    if (read.ok) shown.push({ id: listed.id as RecordId, title: read.value.record.title });
  }
  // Checked even for an empty page, so a wrong container is always answered.
  const checked = await service.containerBatchMove(context, {
    action: action.value,
    containerId: input.containerId,
    recordIds: shown.map((r) => r.id),
    check: true,
  });
  if (!checked.ok) return checked;
  const byId = new Map(checked.value.map((r) => [r.recordId, r]));
  const rows: BatchBoxPreviewRow[] = shown.map((r) =>
    Object.freeze({ id: r.id, title: r.title, ...boxRow(byId.get(r.id)) }),
  );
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
 * the box itself out of it to `to` (`out`), in one save of the storage
 * (`containerBatchMove`, S-355): each a rehousing on `movedOn` (the place
 * becomes its normal one and a "rehoused" event is added, D-331), decided
 * under the storage lock, with the edit permission for the record's home
 * site's whole catalog. A record away, or moved after `movedOn`, is
 * refused. Moves are never undone or deleted (D-115): a batch the other way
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
  const inSet = new Set(set.value.records.map((r) => r.id));
  const head = `Batch move of the set “${set.value.name}”`;
  const note = (reason.value === undefined ? head : `${head}: ${reason.value}`).slice(0, 2000);
  const outside = new Map<string, BatchBoxResult>();
  const moving: RecordId[] = [];
  for (const id of wanted.value) {
    const read = inSet.has(id) ? await service.readRecord(context, id) : undefined;
    if (read?.ok === true) moving.push(id);
    else outside.set(id, notInSet(id) as BatchBoxResult);
  }
  const moved =
    moving.length === 0
      ? { ok: true as const, value: [] as readonly ContainerBatchResult[] }
      : await service.containerBatchMove(context, {
          action: action.value,
          containerId: input.containerId,
          ...(input.to === undefined ? {} : { to: input.to }),
          movedOn,
          ...(input.position === undefined ? {} : { position: input.position }),
          note,
          recordIds: moving,
        });
  if (!moved.ok) return moved;
  const byId = new Map(moved.value.map((r) => [r.recordId, r]));
  const results = wanted.value.map((id): BatchBoxResult => {
    const left = outside.get(id);
    if (left !== undefined) return left;
    const r = byId.get(id);
    if (r?.outcome === "moved" && r.moveId !== undefined) {
      return { id, outcome: "moved", moveId: r.moveId };
    }
    if (r?.outcome === "unchanged") return { id, outcome: "unchanged" };
    return { id, outcome: "refused", issues: r?.issues ?? [] };
  });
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

// ---------------------------------------------------------------------------
// Batch adding to or taking from an exhibition (T-147c2c)

export type BatchShowAction = "add" | "take";

export interface BatchShowPreviewRow {
  readonly id: string;
  readonly title: string;
  /** Whether the action changes it: not shown yet (add), shown (take); never an agent, place or event. */
  readonly applies: boolean;
  /** `not_exhibitable` for an agent, place or event. */
  readonly issues: readonly Issue[];
}

export interface BatchShowPreview {
  readonly rows: readonly BatchShowPreviewRow[];
  readonly total: number;
  readonly next?: string;
  /** The exhibition's version now: send it back as `expectedVersion`. */
  readonly version: number;
}

export type BatchShowResult =
  | { readonly id: string; readonly outcome: "added" | "taken" | "unchanged" }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] };

const NOT_EXHIBITABLE = (): Issue =>
  issue(["kind"], "not_exhibitable", "People, places and events aren't shown in exhibitions.");
const EXHIBITABLE: ReadonlySet<string> = new Set(["object", "archival_unit", "digital_asset"]);

function readShowAction(value: unknown): ServiceResult<BatchShowAction> {
  if (value === "add" || value === "take") return { ok: true, value };
  return refusal(["action"], "invalid_action", "The action is add or take.");
}

/**
 * A page of the set's records the person may see, with whether adding them
 * to (or taking them from) the exhibition changes each. Nothing is written.
 */
export async function previewBatchShow(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<ServiceResult<BatchShowPreview>> {
  if (!isObject(input)) {
    return refusal([], "invalid_batch", "A preview is { action, exhibitionId, after? }.");
  }
  const extra = unknownKeys(input, ["action", "exhibitionId", "after"]);
  if (extra) return extra;
  const action = readShowAction(input.action);
  if (!action.ok) return action;
  const after = input.after;
  if (after !== undefined && !isRecordId(after)) {
    return refusal(["after"], "invalid_after", "after is the last record ID of the page before.");
  }
  // The set first: someone who may not see it learns nothing of the exhibition.
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const shown = await service.readExhibition(context, input.exhibitionId);
  if (!shown.ok) return shown;
  const onShow = new Set<string>(shown.value.exhibition.objects.map((o) => o.recordId));
  const all = set.value.records;
  const start = startOf(all, after);
  if (start === undefined) return setChanged();
  const page = all.slice(start, start + MAX_BATCH_PREVIEW);
  const rows: BatchShowPreviewRow[] = [];
  for (const listed of page) {
    const read = await service.readRecord(context, listed.id as RecordId);
    if (!read.ok) continue;
    const fits = EXHIBITABLE.has(read.value.record.kind);
    rows.push(
      Object.freeze({
        id: listed.id,
        title: read.value.record.title,
        applies: fits && (action.value === "add") !== onShow.has(listed.id),
        issues: Object.freeze(fits ? [] : [NOT_EXHIBITABLE()]),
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
      version: shown.value.version,
    }),
  };
}

/**
 * Adds the chosen records of the set to the exhibition's objects (or takes
 * them off it) in one ordinary save of the exhibition at the version the
 * preview showed (`saveExhibition`: the edit permission on every record it
 * names before and after, the kinds it may show, a new version in its
 * history). All or nothing: a save refused changes none. Adding to an
 * installed exhibition doesn't move the object (installing does, T-154c).
 * There is no separate undo: the opposite action over the same records is it.
 */
export async function applyBatchShow(
  service: RecordService,
  context: ServiceContext,
  setId: string,
  input: unknown,
): Promise<
  ServiceResult<{ readonly version: number; readonly results: readonly BatchShowResult[] }>
> {
  if (!isObject(input)) {
    return refusal(
      [],
      "invalid_batch",
      "A batch is { action, exhibitionId, expectedVersion, records }.",
    );
  }
  const extra = unknownKeys(input, ["action", "exhibitionId", "expectedVersion", "records"]);
  if (extra) return extra;
  const action = readShowAction(input.action);
  if (!action.ok) return action;
  if (!isVersion(input.expectedVersion)) {
    return refusal(
      ["expectedVersion"],
      "invalid_version",
      "expectedVersion is the preview's version.",
    );
  }
  const wanted = readRecordIds(input.records);
  if (!wanted.ok) return wanted;
  const set = await setRecords(service, context, setId);
  if (!set.ok) return set;
  const shown = await service.readExhibition(context, input.exhibitionId);
  if (!shown.ok) return shown;
  if (shown.value.version !== input.expectedVersion) {
    return refusal(
      ["expectedVersion"],
      "version_conflict",
      "This exhibition was saved since the preview: preview it again.",
    );
  }
  const exhibition = shown.value.exhibition;
  // Objects taken off an installed exhibition would never get closing's move back.
  if (action.value === "take" && exhibition.status === "installed") {
    return refusal(
      ["exhibitionId"],
      "exhibition_installed",
      "This exhibition is installed: close it, or take objects off one at a time after moving them back.",
    );
  }
  // A past or cancelled show's list is its history: not changed in bulk.
  if (
    action.value === "add" &&
    (exhibition.status === "closed" || exhibition.status === "cancelled")
  ) {
    return refusal(
      ["exhibitionId"],
      "exhibition_over",
      "This exhibition is closed or cancelled: add objects to it one at a time if they were shown.",
    );
  }
  const inSet = new Set(set.value.records.map((r) => r.id));
  const onShow = new Set<string>(exhibition.objects.map((o) => o.recordId));
  const results: BatchShowResult[] = [];
  const changing = new Set<string>();
  for (const id of wanted.value) {
    const read = inSet.has(id) ? await service.readRecord(context, id) : undefined;
    if (read?.ok !== true) {
      results.push(notInSet(id) as BatchShowResult);
      continue;
    }
    if (!EXHIBITABLE.has(read.value.record.kind)) {
      results.push({ id, outcome: "refused", issues: [NOT_EXHIBITABLE()] });
      continue;
    }
    if ((action.value === "add") === onShow.has(id)) {
      results.push({ id, outcome: "unchanged" });
      continue;
    }
    changing.add(id);
    results.push({ id, outcome: action.value === "add" ? "added" : "taken" });
  }
  if (changing.size === 0) {
    return {
      ok: true,
      value: Object.freeze({ version: shown.value.version, results: Object.freeze(results) }),
    };
  }
  const objects =
    action.value === "add"
      ? [...exhibition.objects, ...[...changing].map((recordId) => ({ recordId }))]
      : exhibition.objects.filter((o) => !changing.has(o.recordId));
  const saved = await service.saveExhibition(
    context,
    exhibition.id,
    { ...exhibition, objects },
    { expectedVersion: shown.value.version },
  );
  if (!saved.ok) return saved;
  return {
    ok: true,
    value: Object.freeze({ version: saved.value.version, results: Object.freeze(results) }),
  };
}

// ---------------------------------------------------------------------------
// The connector's batch tools (S-423, D-410): named records, no set

/** The most records one of the connector's batch tools changes in one call on a shared host (S-423). */
export const MAX_CONNECTOR_BATCH = MAX_BATCH_RECORDS;

/** A record a connector batch only tried (`check`), or one it didn't reach. */
export type ConnectorCheckResult =
  | {
      readonly id: string;
      readonly outcome: "would_save" | "would_publish" | "would_withdraw";
      /** The pages and exhibits that would lose it (`would_withdraw`, T-207i). */
      readonly usedOn?: RecordPageUses;
      /** The fields the edits change (`update_records`). */
      readonly fields?: readonly string[];
    }
  | { readonly id: string; readonly outcome: "unchanged" }
  | { readonly id: string; readonly outcome: "refused"; readonly issues: readonly Issue[] }
  | { readonly id: string; readonly outcome: "not_reached" };

export const unknownRecord = (id: string) => ({
  id,
  outcome: "refused" as const,
  issues: [issue(["recordIds"], "unknown_record", "The organization has no record with this ID.")],
});

/** 1 to `max` different record IDs. */
export function readNamedRecords(list: unknown, max: number): ServiceResult<readonly RecordId[]> {
  if (
    !Array.isArray(list) ||
    list.length === 0 ||
    list.length > max ||
    !list.every((id) => isRecordId(id)) ||
    new Set(list).size !== list.length
  ) {
    return refusal(
      ["recordIds"],
      "invalid_records",
      `recordIds is 1 to ${String(max)} different record IDs here.`,
    );
  }
  return { ok: true, value: list };
}

export function readCheck(value: unknown): ServiceResult<boolean> {
  if (value === undefined) return { ok: true, value: false };
  if (typeof value !== "boolean")
    return refusal(["check"], "invalid_check", "check is true or false.");
  return { ok: true, value };
}

/** A not-in-set answer as the connector says it: no set, so an unknown record. */
function asNamed<T extends { readonly id: string; readonly outcome: string }>(result: T) {
  return result.outcome === "refused" &&
    "issues" in result &&
    (result.issues as readonly Issue[]).some((i) => i.code === "not_in_set")
    ? unknownRecord(result.id)
    : result;
}

/**
 * Changes chosen fields of up to `MAX_CONNECTOR_BATCH` named records for
 * the Claude connector (S-423): the batch edit's own edits (`set`, `clear`,
 * `add`, `remove`, `replace`; core `validateBatchEdits`), each record read
 * and saved in one transaction through the ordinary save at the version
 * read (`applyOne`, as a set's batch edit), proposed where the approval
 * step holds it. With `check`, nothing is saved: each record the person may
 * see is tried with the save's dry run (`checkRecord`).
 */
export async function editRecords(
  service: RecordService,
  context: ServiceContext,
  input: unknown,
  limits: BatchLimits = SHARED_HOST_BATCH,
): Promise<ServiceResult<readonly (BatchApplyResult | ConnectorCheckResult)[]>> {
  if (!isObject(input)) {
    return refusal([], "invalid_batch", "Give { recordIds, edits, check?, reason? }.");
  }
  const extra = unknownKeys(input, ["recordIds", "edits", "check", "reason"]);
  if (extra) return extra;
  const ids = readNamedRecords(input.recordIds, limits.perCall);
  if (!ids.ok) return ids;
  const edits = validateBatchEdits(input.edits);
  if (!edits.ok)
    return { ok: false, issues: edits.issues.map((i) => ({ ...i, path: ["edits", ...i.path] })) };
  const check = readCheck(input.check);
  if (!check.ok) return check;
  const reason = readReason(input.reason);
  if (!reason.ok) return reason;
  const head = "Changed by a batch of named records";
  const why = reason.value === undefined ? head : `${head}: ${reason.value}`;
  const results: (BatchApplyResult | ConnectorCheckResult)[] = [];
  const spent = budgetOf(limits);
  for (const id of ids.value) {
    if (spent()) {
      results.push(notReached(id));
      continue;
    }
    if (!check.value) {
      results.push(asNamed(await applyOne(service, context, id, undefined, edits.value, why)));
      continue;
    }
    const row = await previewOne(service, context, id, edits.value);
    if (row === undefined) results.push(unknownRecord(id));
    else if (!row.editable) {
      results.push({
        id,
        outcome: "refused",
        issues: [issue(["id"], "not_permitted", "You may not edit this record.")],
      });
    } else if (row.changes.length === 0) {
      results.push(
        row.issues.length === 0
          ? { id, outcome: "unchanged" }
          : { id, outcome: "refused", issues: row.issues },
      );
    } else if (row.issues.length > 0) {
      results.push({ id, outcome: "refused", issues: row.issues });
    } else {
      results.push({ id, outcome: "would_save", fields: row.changes.map((c) => c.field) });
    }
  }
  return { ok: true, value: Object.freeze(results) };
}

/**
 * Publishes or withdraws up to `MAX_CONNECTOR_BATCH` named records for the
 * Claude connector (S-423): each through the ordinary `publish` or
 * `withdraw` at the version read (`stateOne`, as a set's batch publish:
 * the publish check, the publish permission, the approval step's rules; a
 * record an EAD import marked staff-only is refused). The connector asks
 * the person first (the tool is risky unless `check`). With `check`,
 * nothing changes: what each would do, from the record as the person may
 * see it.
 */
export async function changeRecordStates(
  service: RecordService,
  context: ServiceContext,
  input: unknown,
  limits: BatchLimits = SHARED_HOST_BATCH,
): Promise<ServiceResult<readonly (BatchStateResult | ConnectorCheckResult)[]>> {
  if (!isObject(input)) {
    return refusal([], "invalid_batch", "Give { action, recordIds, check?, reason? }.");
  }
  const extra = unknownKeys(input, ["action", "recordIds", "check", "reason"]);
  if (extra) return extra;
  const action = readAction(input.action);
  if (!action.ok) return action;
  const ids = readNamedRecords(input.recordIds, limits.perCall);
  if (!ids.ok) return ids;
  const check = readCheck(input.check);
  if (!check.ok) return check;
  const reason = readReason(input.reason);
  if (!reason.ok) return reason;
  const head = action.value === "publish" ? "Published in a batch" : "Withdrawn in a batch";
  const why = reason.value === undefined ? head : `${head}: ${reason.value}`;
  const results: (BatchStateResult | ConnectorCheckResult)[] = [];
  const spent = budgetOf(limits);
  for (const id of ids.value) {
    if (spent()) {
      results.push(notReached(id));
      continue;
    }
    if (!check.value) {
      results.push(asNamed(await stateOne(service, context, id, undefined, action.value, why)));
      continue;
    }
    const read = await service.readRecord(context, id);
    if (!read.ok) {
      results.push(unknownRecord(id));
    } else if (!applies(action.value, read.value.state)) {
      results.push({ id, outcome: "unchanged" });
    } else if (!read.value.can.publish) {
      results.push({
        id,
        outcome: "refused",
        issues: [issue(["id"], "not_permitted", "You may not publish or withdraw this record.")],
      });
    } else if (action.value === "publish" && read.value.staffOnlyImport !== undefined) {
      results.push({
        id,
        outcome: "refused",
        issues: [
          issue(
            ["id"],
            "staff_only_unconfirmed",
            "An import marked this record staff-only: publish it on its own page.",
          ),
        ],
      });
    } else {
      results.push({
        id,
        outcome: action.value === "publish" ? "would_publish" : "would_withdraw",
      });
    }
  }
  if (check.value && action.value === "withdraw") {
    const said = await withPageUses(
      service,
      context,
      results.map((r) => ({ ...r, applies: r.outcome === "would_withdraw" })),
    );
    return {
      ok: true,
      value: Object.freeze(
        results.map((r, n) => {
          const usedOn = said[n]?.usedOn;
          return r.outcome === "would_withdraw" && usedOn !== undefined ? { ...r, usedOn } : r;
        }),
      ),
    };
  }
  return { ok: true, value: Object.freeze(results) };
}
