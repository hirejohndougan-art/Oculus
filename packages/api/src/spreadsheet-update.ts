/**
 * Updating records already here from a spreadsheet (T-116, D-646), behind
 * spreadsheet-import-api.ts's `/api/spreadsheet-imports/updates` routes.
 *
 * - **Plan** (`planUpdate`): the next rows of the file (a page, as many as
 *   the install's `perCall` and time allow; `next` says where to go on),
 *   each with the record its ID number finds and every change it would
 *   make, in words. Nothing is written.
 * - **Apply** (`applyUpdate`): the rows the person chose, each named with
 *   the version the plan showed (`rows=2.5,3.1`: row 2 at version 5). The
 *   file is read again and each row saved through the ordinary save
 *   (`updateRecordWith`), title and fields in one version, or proposed where
 *   the approval step holds the record; then its position and its box. A
 *   record changed since the plan is left alone. What was done is noted
 *   under the update's ID (`run`).
 * - **Undo** (`undoUpdate`): each step back through the ordinary restore,
 *   position and move, checked as those are. A record changed since stays
 *   as it is, and a first placing isn't undone: a record's moves are kept
 *   for good (D-115).
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import { identifierKey, issue, type FieldTemplate, type Issue, type RecordId } from "@oculus/core";
import type {
  SheetChange,
  SheetMatches,
  SheetProblem,
  SheetRecordChanges,
  SheetRowPosition,
  SheetTable,
  SheetUpdateRow,
} from "@oculus/core/spreadsheet-import";
import type {
  RecordService,
  ServiceContext,
  ServiceResult,
  SheetPlaced,
  SheetUpdateStep,
} from "@oculus/service";
import { budgetOf, savedOrProposed, undoOne, type BatchLimits } from "./record-batch.js";
import { namesMatched, recordsNumbered, type BoxesPlanned } from "./spreadsheet-import-api.js";

export interface UpdateInput {
  readonly table: SheetTable;
  readonly template: FieldTemplate;
  readonly kind: "object" | "event" | "archival_unit";
  readonly mapping: Readonly<Record<string, string>>;
  readonly suggested: boolean;
  readonly placing: { readonly placeId?: string; readonly movedOn?: string };
  /** The person's own answers for names in the file (T-186). */
  readonly choices: SheetMatches;
}

export interface UpdatePlanRow {
  readonly row: number;
  readonly status: "update" | "unchanged" | "refused";
  readonly recordId?: string;
  /** The version the changes are worked out from; the save takes it. */
  readonly version?: number;
  readonly title: string;
  readonly changes: readonly SheetChange[];
  readonly problems: readonly string[];
  /** The problems a cell can fix, each with its column (T-186). */
  readonly details?: readonly SheetProblem[];
  readonly files?: readonly string[];
}

export interface UpdatePlan {
  readonly header: readonly string[];
  readonly mapping: Readonly<Record<string, string>>;
  readonly suggested: boolean;
  readonly skippedColumns: readonly { readonly column: string; readonly reason: string }[];
  readonly formulaLike: SheetTable["formulaLike"];
  readonly rowCount: number;
  readonly rows: readonly UpdatePlanRow[];
  readonly boxes?: BoxesPlanned;
  /** Pass as `after` for the next rows; absent on the last page. */
  readonly next?: number;
  /** How many rows a save takes at once. */
  readonly limit: number;
}

export interface UpdateRowResult {
  readonly row: number;
  readonly recordId?: string;
  readonly outcome: "saved" | "proposed" | "unchanged" | "refused" | "not_reached";
  /** Why it was refused, or what of it couldn't be done. */
  readonly problems?: readonly string[];
  readonly files?: readonly string[];
}

export interface UndoResult {
  readonly row: number;
  readonly recordId: string;
  /** `confirm`: the old values would go back into public fields; ask, then send `confirmPublic`. */
  readonly outcome: "undone" | "refused" | "confirm";
  /** Why not, or what of it stays. */
  readonly problems?: readonly string[];
}

const messages = (issues: readonly Issue[]): string[] => issues.map((i) => i.message);

/** `2.5,3.1` as rows and the versions they were planned at, or undefined when it isn't that. */
export function readRowVersions(
  text: string | undefined,
  max: number,
): ReadonlyMap<number, number> | undefined {
  if (text === undefined) return undefined;
  const parts = text.split(",");
  if (parts.length > max) return undefined;
  const rows = new Map<number, number>();
  for (const part of parts) {
    const m = /^([1-9]\d{0,6})\.([1-9]\d{0,8})$/.exec(part);
    if (m === null || rows.has(Number(m[1]))) return undefined;
    rows.set(Number(m[1]), Number(m[2]));
  }
  return rows;
}

const positionText = (p: SheetRowPosition | null): string =>
  p === null ? "" : `${String(p.latitude)}, ${String(p.longitude)} (${p.precision})`;

/** The rows asked for, read, with the record each names (or the problem). */
async function readRows(
  service: RecordService,
  context: ServiceContext,
  input: UpdateInput,
  only: ReadonlySet<number>,
): Promise<
  ServiceResult<{
    readonly rows: readonly { readonly read: SheetUpdateRow; readonly recordId?: RecordId }[];
    readonly skippedColumns: UpdatePlan["skippedColumns"];
  }>
> {
  const { planSheetUpdate } = await import("@oculus/core/spreadsheet-import");
  const { table, template, kind, mapping } = input;
  // Only these rows' names are looked up.
  const keep = table.rowNumbers.map((n) => only.has(n));
  const named = await namesMatched(
    service,
    context,
    {
      ...table,
      rows: table.rows.filter((_, i) => keep[i] === true),
      rowNumbers: table.rowNumbers.filter((_, i) => keep[i] === true),
    },
    template,
    mapping,
    input.choices,
  );
  if (!named.ok) return named;
  const plan = planSheetUpdate(table, { template, kind, mapping, matches: named.matches }, only);
  if (!plan.ok) return plan;
  const numbers = plan.value.rows.flatMap((r) => (r.number === undefined ? [] : [r.number.value]));
  const held = await recordsNumbered(service, context, numbers, [kind]);
  if (!held.ok) return held;
  const rows = plan.value.rows.map((read) => {
    if (read.number === undefined || read.problems.length > 0) return { read };
    const match = held.found.get(identifierKey(read.number.value));
    const recordId =
      match !== undefined && "value" in match ? (match.value.recordId as RecordId) : undefined;
    if (recordId !== undefined) return { read, recordId };
    const problem =
      match === undefined
        ? `No record of this kind on this site has the ID number "${read.number.value}".`
        : `More than one record has the ID number "${read.number.value}": write the record ID instead.`;
    const column = table.header.find(
      (h) => Object.hasOwn(mapping, h) && mapping[h] === "record:number",
    );
    const detail = {
      message: problem,
      about: "record:number",
      ...(column === undefined ? {} : { column }),
    };
    return { read: { ...read, problems: [problem], details: [detail] } };
  });
  return { ok: true, value: { rows, skippedColumns: plan.value.skippedColumns } };
}

/** The record's position as a row would give it. */
async function positionOf(
  service: RecordService,
  context: ServiceContext,
  recordId: RecordId,
): Promise<ServiceResult<SheetRowPosition | null>> {
  const read = await service.recordPosition(context, recordId);
  if (!read.ok) return read;
  const p = read.value.position;
  return {
    ok: true,
    value:
      p === null ? null : { latitude: p.latitude, longitude: p.longitude, precision: p.precision },
  };
}

/**
 * An ID number field may show only a number the record has (D-038), and an
 * update gives it none: the save would refuse it, so the plan says it first.
 */
async function numbersNotHeld(
  service: RecordService,
  context: ServiceContext,
  recordId: RecordId,
  template: FieldTemplate,
  would: SheetRecordChanges,
  kind: string,
): Promise<readonly string[]> {
  const changed = new Set(would.changes.map((c) => c.field));
  const numbers = template.fields
    .filter((f) => f.kind === "identifier" && changed.has(f.key))
    .flatMap((f) => [would.fields[f.key]].flat())
    .map((n) => (n as { readonly value: string }).value);
  if (numbers.length === 0) return [];
  const held = await recordsNumbered(service, context, numbers, [kind]);
  if (!held.ok) return messages(held.issues);
  return numbers
    .filter((n) => {
      const match = held.found.get(identifierKey(n));
      return match === undefined || ("value" in match && match.value.recordId !== recordId);
    })
    .map((n) => `This record doesn't have the ID number "${n}": add it on the record first.`);
}

export async function planUpdate(
  service: RecordService,
  context: ServiceContext,
  input: UpdateInput,
  after: number,
  limits: BatchLimits,
): Promise<ServiceResult<UpdatePlan>> {
  const { sheetIssueAbout, sheetRecordChanges } = await import("@oculus/core/spreadsheet-import");
  const { table, template, placing, mapping } = input;
  const left = table.rowNumbers.filter((n) => n > after);
  const page = left.slice(0, limits.perCall);
  const read = await readRows(service, context, input, new Set(page));
  if (!read.ok) return read;
  const outOfTime = budgetOf(limits);
  const rows: UpdatePlanRow[] = [];
  const boxed: { at: number; recordId: RecordId; text: string }[] = [];
  let placeNeeded = false;
  for (const { read: row, recordId } of read.value.rows) {
    if (outOfTime()) break;
    const refuse = (
      problems: readonly string[],
      title = row.title,
      details: readonly SheetProblem[] = [],
    ): UpdatePlanRow => ({
      ...(details.length === 0 ? {} : { details }),
      row: row.row,
      status: "refused",
      title,
      changes: [],
      problems,
      ...(recordId === undefined ? {} : { recordId }),
    });
    if (recordId === undefined) {
      rows.push(refuse(row.problems, row.title, row.details));
      continue;
    }
    const stored = await service.readRecord(context, recordId);
    if (!stored.ok) {
      rows.push(refuse(messages(stored.issues)));
      continue;
    }
    const { record, version, can } = stored.value;
    if (record.templateKey !== template.key) {
      rows.push(
        refuse(["This record is described with another template: choose that one."], record.title),
      );
      continue;
    }
    const would = sheetRecordChanges(record, template, row);
    const changes = [...would.changes];
    const problems: string[] = [];
    let details: readonly SheetProblem[] = [];
    if (row.position !== undefined) {
      const now = await positionOf(service, context, recordId);
      if (!now.ok) problems.push(...messages(now.issues));
      else if (positionText(now.value) !== positionText(row.position)) {
        changes.push({
          field: "position",
          label: "Position on a map",
          before: positionText(now.value),
          after: positionText(row.position),
        });
      }
    }
    if (would.changes.length > 0) {
      const check = await service.checkRecord(
        context,
        { ...record, title: would.title, fields: would.fields },
        { recordId },
      );
      const found = check.ok ? check.value.issues : check.issues;
      problems.push(...messages(found));
      details = found.map((i) => {
        const about = sheetIssueAbout(i);
        const column = table.header.find((h) => Object.hasOwn(mapping, h) && mapping[h] === about);
        return { message: i.message, about, ...(column === undefined ? {} : { column }) };
      });
      problems.push(
        ...(await numbersNotHeld(service, context, recordId, template, would, input.kind)),
      );
    }
    const wants = changes.length > 0 || row.container !== undefined || row.files.length > 0;
    if (!can.edit && wants) problems.unshift("You may not change this record.");
    if (problems.length > 0) {
      rows.push(refuse(problems, record.title, details));
      continue;
    }
    if (row.container !== undefined) {
      if (placing.placeId === undefined || placing.movedOn === undefined) placeNeeded = true;
      else boxed.push({ at: rows.length, recordId, text: row.container });
    }
    rows.push({
      row: row.row,
      status: changes.length > 0 ? "update" : "unchanged",
      recordId,
      version,
      title: record.title,
      changes,
      problems: [],
      ...(row.files.length === 0 ? {} : { files: row.files }),
    });
  }
  let made: readonly string[] = [];
  if (boxed.length > 0) {
    const checked = await service.placeFromSheet(context, {
      ...placing,
      apply: false,
      items: boxed.map(({ recordId, text }) => ({ recordId, text })),
    });
    if (!checked.ok) return checked;
    made = checked.value.made;
    checked.value.items.forEach((item, i) => {
      const box = boxed[i];
      const row = box === undefined ? undefined : rows[box.at];
      if (box === undefined || row === undefined || item.outcome === "same") return;
      rows[box.at] =
        item.outcome === "unplaced"
          ? {
              row: row.row,
              status: "refused",
              title: row.title,
              changes: [],
              problems: [`${box.text}: ${item.message}.`],
              recordId: box.recordId,
            }
          : {
              ...row,
              status: "update",
              changes: [
                ...row.changes,
                {
                  field: "container",
                  label: "Box and folder",
                  before: item.from?.label ?? "",
                  after: item.label,
                },
              ],
            };
    });
  }
  const last = rows[rows.length - 1]?.row;
  const more = last !== undefined && rows.length < left.length;
  return {
    ok: true,
    value: {
      header: table.header,
      mapping: input.mapping,
      suggested: input.suggested,
      skippedColumns: read.value.skippedColumns,
      formulaLike: table.formulaLike.slice(0, 200),
      rowCount: table.rows.length,
      rows,
      ...(boxed.length > 0 || placeNeeded ? { boxes: { placeNeeded, made } } : {}),
      ...(more ? { next: last } : {}),
      limit: limits.perCall,
    },
  };
}

export async function applyUpdate(
  service: RecordService,
  context: ServiceContext,
  input: UpdateInput,
  asked: {
    /** The rows to save, each with the version its plan showed. */
    readonly rows: ReadonlyMap<number, number>;
    readonly run: string;
    readonly fileName: string;
  },
  limits: BatchLimits,
): Promise<ServiceResult<{ readonly results: readonly UpdateRowResult[] }>> {
  const { sheetRecordChanges } = await import("@oculus/core/spreadsheet-import");
  const { template, placing } = input;
  const read = await readRows(service, context, input, new Set(asked.rows.keys()));
  if (!read.ok) return read;
  if (
    (placing.placeId === undefined || placing.movedOn === undefined) &&
    read.value.rows.some((r) => r.read.container !== undefined)
  ) {
    return {
      ok: false,
      issues: [
        issue(
          ["place"],
          "place_required",
          "Choose the place the boxes are in and the day, or skip the box and folder columns.",
        ),
      ],
    };
  }
  const reason = `Update from the spreadsheet “${asked.fileName}”`;
  const spent = budgetOf(limits);
  const results: UpdateRowResult[] = [];
  const steps = new Map<number, SheetUpdateStep>();
  const boxed: { at: number; recordId: RecordId; text: string }[] = [];
  for (const { read: row, recordId } of read.value.rows) {
    const at = results.length;
    if (recordId === undefined) {
      results.push({ row: row.row, outcome: "refused", problems: row.problems });
      continue;
    }
    if (spent()) {
      results.push({ row: row.row, recordId, outcome: "not_reached" });
      continue;
    }
    const saved = await savedOrProposed(
      service,
      context,
      recordId,
      asked.rows.get(row.row),
      reason,
      (record) => {
        if (record.templateKey !== template.key) {
          return {
            issues: [
              issue(["templateKey"], "other_template", "This record now has another template."),
            ],
          };
        }
        const would = sheetRecordChanges(record, template, row);
        return would.changes.length === 0
          ? { unchanged: true }
          : { draft: { ...record, title: would.title, fields: would.fields } };
      },
    );
    if (saved.outcome === "refused" || saved.outcome === "not_reached") {
      const problems = saved.outcome === "refused" ? messages(saved.issues) : [];
      results.push({ row: row.row, recordId, outcome: saved.outcome, problems });
      continue;
    }
    const step: SheetUpdateStep = {
      recordId,
      row: row.row,
      ...(saved.outcome === "saved" ? { saved: { from: saved.from, to: saved.to } } : {}),
      ...(saved.outcome === "proposed" ? { changeId: saved.changeId } : {}),
    };
    if (saved.outcome !== "unchanged") steps.set(at, step);
    const problems: string[] = [];
    let outcome = saved.outcome;
    if (row.position !== undefined) {
      const before = await positionOf(service, context, recordId);
      if (!before.ok) problems.push(...messages(before.issues));
      else if (positionText(before.value) !== positionText(row.position)) {
        const set = await service.setRecordPosition(context, recordId, { position: row.position });
        if (!set.ok) problems.push(...messages(set.issues));
        else {
          steps.set(at, { ...step, position: before.value, positioned: row.position });
          if (outcome === "unchanged") outcome = "saved";
        }
      }
    }
    if (row.container !== undefined) boxed.push({ at, recordId, text: row.container });
    results.push({
      row: row.row,
      recordId,
      outcome,
      ...(problems.length === 0 ? {} : { problems }),
      ...(row.files.length === 0 ? {} : { files: row.files }),
    });
  }
  if (boxed.length > 0) {
    // All of them in one save of the storage; what is saved stands whatever it answers.
    const placed = await service.placeFromSheet(context, {
      ...placing,
      apply: true,
      items: boxed.map(({ recordId, text }) => ({ recordId, text })),
    });
    boxed.forEach(({ at, recordId, text }, i) => {
      const row = results[at];
      if (row === undefined) return;
      const item: SheetPlaced | undefined = placed.ok
        ? placed.value.items[i]
        : ({ outcome: "unplaced", message: placed.issues[0]?.message ?? "" } as const);
      if (item?.outcome === "unplaced") {
        const said = `It wasn't put in ${text}: ${item.message}`;
        results[at] = { ...row, problems: [...(row.problems ?? []), said] };
      } else if (item?.outcome === "placed") {
        steps.set(at, {
          ...(steps.get(at) ?? { recordId, row: row.row }),
          moved: { from: item.from?.locationId ?? null, to: item.locationId },
        });
        if (row.outcome === "unchanged") results[at] = { ...row, outcome: "saved" };
      }
    });
  }
  if (steps.size > 0) {
    const noted = await service.noteSheetUpdate(context, asked.run, {
      fileName: asked.fileName,
      steps: [...steps.values()],
    });
    if (!noted.ok) {
      // Saved all the same: each record's history still has the version before.
      for (const at of steps.keys()) {
        const row = results[at];
        const said = "Saved, but it can't be undone from here: restore it from its history.";
        if (row !== undefined) results[at] = { ...row, problems: [...(row.problems ?? []), said] };
      }
    }
  }
  return { ok: true, value: { results } };
}

/**
 * Undoes the next steps of the person's own update: `{ movedOn, after?,
 * confirmPublic? }`. `after` is the last row tried (the reply's `next`), so
 * a step that can't be undone doesn't stop the ones after it.
 */
export async function undoUpdate(
  service: RecordService,
  context: ServiceContext,
  id: string,
  input: Readonly<Record<string, unknown>>,
  limits: BatchLimits,
): Promise<
  ServiceResult<{
    readonly results: readonly UndoResult[];
    readonly next?: number;
    readonly undone: number;
    readonly records: number;
  }>
> {
  const { movedOn, after = 0, confirmPublic = false } = input;
  if (
    typeof movedOn !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(movedOn) ||
    typeof after !== "number" ||
    typeof confirmPublic !== "boolean"
  ) {
    return {
      ok: false,
      issues: [issue([], "invalid_request", "An undo is { movedOn, after?, confirmPublic? }.")],
    };
  }
  const update = await service.readSheetUpdate(context, id);
  if (!update.ok) return update;
  const reason = `Undo of the update from the spreadsheet “${update.value.fileName}”`;
  const todo = [...update.value.steps]
    .filter((s) => s.undone !== true && s.row > after)
    .sort((a, b) => a.row - b.row);
  const spent = budgetOf(limits);
  const results: UndoResult[] = [];
  const done: { recordId: string; left?: string }[] = [];
  for (const step of todo.slice(0, limits.perCall)) {
    if (spent()) break;
    const { row, recordId } = step;
    const back = await undoRecord(service, context, step, reason, confirmPublic);
    if (back !== undefined && back.outcome !== "undone") {
      results.push({ row, recordId, ...back });
      continue;
    }
    const left = [
      ...(back?.problems ?? []),
      ...(await undoPlaces(service, context, step, movedOn, reason)),
    ];
    results.push({
      row,
      recordId,
      outcome: "undone",
      ...(left.length === 0 ? {} : { problems: left }),
    });
    done.push({ recordId, ...(left.length === 0 ? {} : { left: left.join(" ").slice(0, 1000) }) });
  }
  const noted = done.length === 0 ? undefined : await service.noteSheetUndone(context, id, done);
  if (noted?.ok === false) return noted;
  const last = results[results.length - 1]?.row;
  return {
    ok: true,
    value: {
      results,
      ...(last !== undefined && results.length < todo.length ? { next: last } : {}),
      undone: noted?.value.undone ?? update.value.undone,
      records: update.value.records,
    },
  };
}

/** The record's title and fields back; undefined when the update didn't change them. */
async function undoRecord(
  service: RecordService,
  context: ServiceContext,
  step: SheetUpdateStep,
  reason: string,
  confirmPublic: boolean,
): Promise<Pick<UndoResult, "outcome" | "problems"> | undefined> {
  const id = step.recordId as RecordId;
  const undo =
    step.changeId !== undefined
      ? { id, changeId: step.changeId }
      : step.saved === undefined
        ? undefined
        : { id, from: step.saved.from, to: step.saved.to };
  if (undo === undefined) return undefined;
  let result = await undoOne(service, context, undo, reason, undefined);
  if (result.outcome === "refused") {
    const fields = result.issues
      .filter((i) => i.code === "public_field_restored" && typeof i.path[1] === "string")
      .map((i) => String(i.path[1]));
    if (fields.length > 0 && fields.length === result.issues.length) {
      if (!confirmPublic) return { outcome: "confirm", problems: messages(result.issues) };
      result = await undoOne(service, context, undo, reason, fields);
    }
  }
  if (result.outcome === "proposed") {
    return { outcome: "undone", problems: ["The old values wait for review."] };
  }
  if (result.outcome === "restored" || result.outcome === "withdrawn") return { outcome: "undone" };
  const issues = result.outcome === "refused" ? result.issues : [];
  return {
    outcome: "refused",
    problems: issues.some((i) => i.code === "version_conflict")
      ? ["This record was changed since: restore what you need from its history."]
      : messages(issues),
  };
}

/** Its position and its box back; what stays as it is, in plain words. */
async function undoPlaces(
  service: RecordService,
  context: ServiceContext,
  step: SheetUpdateStep,
  movedOn: string,
  note: string,
): Promise<readonly string[]> {
  const id = step.recordId as RecordId;
  const left: string[] = [];
  if (step.position !== undefined) {
    // Set again since, or hidden from visitors: that stands (S-1439), as a later move does.
    const now = step.positioned === undefined ? undefined : await positionOf(service, context, id);
    if (now?.ok === false) left.push(...messages(now.issues));
    else if (
      now !== undefined &&
      step.positioned !== undefined &&
      positionText(now.value) !== positionText(step.positioned)
    ) {
      left.push("Its place on the map was changed since, so it stays as it is.");
    } else {
      const set = await service.setRecordPosition(context, id, { position: step.position });
      if (!set.ok) left.push(...messages(set.issues));
    }
  }
  if (step.moved !== undefined) {
    const { from, to } = step.moved;
    const now = await service.recordStorage(context, id);
    if (!now.ok) left.push(...messages(now.issues));
    else if (now.value.whereabouts?.current.id !== to) {
      left.push("It was moved since, so it stays where it is.");
    } else if (from === null) {
      left.push(
        `It stays in ${now.value.whereabouts.currentLabel}: it had no place before, and moves are kept.`,
      );
    } else {
      const moved = await service.recordMove(context, {
        recordId: id,
        locationId: from,
        movedOn,
        reason: "rehousing",
        note: note.slice(0, 2000),
      });
      if (!moved.ok) left.push(...messages(moved.issues));
    }
  }
  return left;
}
