/**
 * Object exit (roadmap T-168b1, decision D-354): a record of anything that
 * leaves the organization's care other than on a loan (loans keep their own
 * moves, T-145): an intake going back to its owner, an object transferred
 * or disposed of after deaccessioning, something sent for conservation or
 * photography and due back.
 *
 * Designed from Spectrum 5.0's "Object exit" procedure (Collections Trust,
 * 2017: an exit number and date, the reason, the method, the objects, the
 * recipient, who authorised it and when, and a receipt) and CollectionSpace's
 * Object exit fields (cspace-ui.js 10.0.0: exit number, date, reason, method,
 * current owner, depositor, note). No text or file of either is copied
 * (D-002).
 *
 * **The shape.** `validateExit` checks one whole: `id`, `organizationId`,
 * `siteId` (the site it leaves), `number` (unique per organization by
 * `exitNumberKey`), `status`, `plannedOn`, `exitedOn` (the day it left,
 * given once it is `done` or `returned`), `returnedOn`, `reason`, `method`, `recipient` and
 * `authorisedBy` (each an agent record or a name), `authorisedOn`,
 * `intakeId` (the intake it returns, if any), `objects` (as an intake's:
 * a line, a count, an optional record, its condition), `returnBy` (only
 * for a temporary reason) and `notes`.
 *
 * **Statuses.** `planned` until it goes; `done` once it left (the day
 * needed; who authorised it is needed first, `exitLeaveIssues`); `returned` when a
 * temporary exit came back (`returnedOn`); `cancelled` (with notes) when it
 * didn't happen.
 *
 * **Moves** (T-168b2, D-354 amended). Once an exit is `done`, each
 * catalogued object may get its move in storage: a `departure` for an exit
 * for good, or a temporary move with the exit's reason, due back on its
 * `returnBy` (`exitMove` plans it). `moves` links each such move to the
 * exit, one per object; only an exit that happened (`done` or `returned`)
 * has any, and every one names one of its objects' records. Only the
 * service writes them, in the same save as the move.
 *
 * STAFF ONLY: recipients and notes are donor data (behind `donors.view`),
 * never public.
 */
import { randomUUID } from "node:crypto";
import {
  checkDay,
  checkLine,
  checkNote,
  checkObject,
  checkParty,
  intakeNumberKey,
  isIntakeId,
  type IntakeId,
  type IntakeObject,
  type IntakeParty,
} from "./intakes.js";
import { issue, type Issue, type Validated } from "./issues.js";
import { isOrganizationId, isSiteId, type OrganizationId, type SiteId } from "./organizations.js";
import { IssueList, type JsonValue } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import {
  MAX_STORAGE_NOTE_LENGTH,
  guarded,
  isIsoDay,
  isMoveId,
  readTop,
  unknownKeys,
  type MoveId,
  type MoveReason,
  type StorageMove,
} from "./storage.js";

declare const exitIdBrand: unique symbol;
export type ExitId = string & { readonly [exitIdBrand]: true };

export const EXIT_STATUSES = ["planned", "done", "returned", "cancelled"] as const;
export type ExitStatus = (typeof EXIT_STATUSES)[number];

/** Why it leaves for good. */
export const PERMANENT_EXIT_REASONS = [
  "return_to_owner",
  "transfer",
  "disposal",
  "sale",
  // Made only by a NAGPRA repatriation request's transfer (T-171e, D-655).
  "repatriation",
] as const;
/** Why it leaves for a while: only these may give `returnBy`. */
export const TEMPORARY_EXIT_REASONS = ["conservation", "photography", "research", "other"] as const;
export const EXIT_REASONS = [...PERMANENT_EXIT_REASONS, ...TEMPORARY_EXIT_REASONS] as const;
export type ExitReason = (typeof EXIT_REASONS)[number];

/** How it leaves. */
export const EXIT_METHODS = ["in_person", "post", "courier", "collected", "other"] as const;
export type ExitMethod = (typeof EXIT_METHODS)[number];

export type ExitParty = IntakeParty;
export type ExitObject = IntakeObject;

/** The move one catalogued object made when it left (T-168b2). */
export interface ExitMove {
  readonly recordId: RecordId;
  readonly moveId: MoveId;
}

export interface ObjectExit {
  readonly id: ExitId;
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  readonly number: string;
  readonly status: ExitStatus;
  readonly plannedOn?: string;
  readonly exitedOn?: string;
  readonly reason: ExitReason;
  readonly method?: ExitMethod;
  readonly recipient?: ExitParty;
  readonly authorisedBy?: ExitParty;
  readonly authorisedOn?: string;
  /** The intake this exit returns (its owner's things going back). */
  readonly intakeId?: IntakeId;
  readonly objects: readonly ExitObject[];
  /** For a temporary exit: the day it is due back. */
  readonly returnBy?: string;
  /** The day a temporary exit came back. */
  readonly returnedOn?: string;
  readonly notes?: string;
  /** The move each catalogued object made when it left; written by the service only. */
  readonly moves?: readonly ExitMove[];
}

export const MAX_EXIT_OBJECTS = 500;

const KEYS = [
  "id",
  "organizationId",
  "siteId",
  "number",
  "status",
  "plannedOn",
  "exitedOn",
  "reason",
  "method",
  "recipient",
  "authorisedBy",
  "authorisedOn",
  "intakeId",
  "objects",
  "returnBy",
  "returnedOn",
  "notes",
  "moves",
] as const;

const LIMITS = {
  maxDepth: 3,
  maxValues: 60 + 8 * MAX_EXIT_OBJECTS,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 20_000 + (2 * 200 + MAX_STORAGE_NOTE_LENGTH + 200) * MAX_EXIT_OBJECTS,
} as const;

export function newExitId(): ExitId {
  return randomUUID() as ExitId;
}

export function isExitId(value: unknown): value is ExitId {
  return isRecordId(value);
}

/** The number as compared for uniqueness: folded as intake numbers are. */
export function exitNumberKey(number: string): string {
  return intakeNumberKey(number);
}

/** Whether a reason means the objects come back. */
export function isTemporaryExit(reason: ExitReason): boolean {
  return (TEMPORARY_EXIT_REASONS as readonly string[]).includes(reason);
}

/** Checks one exit whole (D-354). */
export function validateExit(input: unknown): Validated<ObjectExit> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "An exit must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, KEYS, "an exit", issues);
    if (!isExitId(d.id)) {
      issues.add(["id"], "invalid_id", "The exit ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId must be an organization ID.",
      );
    }
    if (!isSiteId(d.siteId)) {
      issues.add(["siteId"], "invalid_site", "Choose the site it leaves.");
    }
    checkLine(d.number, ["number"], "exit number", true, issues);
    if (!(EXIT_STATUSES as readonly unknown[]).includes(d.status)) {
      issues.add(["status"], "invalid_status", `status is one of: ${EXIT_STATUSES.join(", ")}.`);
    }
    const reasonKnown = (EXIT_REASONS as readonly unknown[]).includes(d.reason);
    if (!reasonKnown) {
      issues.add(["reason"], "invalid_reason", `The reason is one of: ${EXIT_REASONS.join(", ")}.`);
    }
    if (d.method !== undefined && !(EXIT_METHODS as readonly unknown[]).includes(d.method)) {
      issues.add(["method"], "invalid_method", `The method is one of: ${EXIT_METHODS.join(", ")}.`);
    }
    checkDay(d.plannedOn, ["plannedOn"], false, "the day", issues);
    const left = d.status === "done" || d.status === "returned";
    checkDay(d.exitedOn, ["exitedOn"], left, "the day it left", issues);
    if (d.exitedOn !== undefined && !left) {
      issues.add(["exitedOn"], "not_done", "Only an exit that happened has this day.");
    }
    checkDay(d.returnedOn, ["returnedOn"], d.status === "returned", "the day it came back", issues);
    if (d.returnedOn !== undefined && d.status !== "returned") {
      issues.add(["returnedOn"], "not_returned", "Only a returned exit has this day.");
    }
    if (d.status === "returned" && reasonKnown && !isTemporaryExit(d.reason as ExitReason)) {
      issues.add(["status"], "not_temporary", "Only an exit for a while comes back.");
    }
    if (isIsoDay(d.exitedOn) && isIsoDay(d.returnedOn) && d.returnedOn < d.exitedOn) {
      issues.add(["returnedOn"], "before_exit", "It came back before it left.");
    }
    checkParty(d.recipient, "recipient", issues);
    if (d.recipient === undefined && d.reason !== "disposal") {
      issues.add(["recipient"], "required", "Name who receives it.");
    }
    checkParty(d.authorisedBy, "authorisedBy", issues);
    checkDay(d.authorisedOn, ["authorisedOn"], false, "the day", issues);
    if (d.authorisedOn !== undefined && d.authorisedBy === undefined) {
      issues.add(["authorisedBy"], "required", "Name who authorised it on that day.");
    }
    if (
      left &&
      reasonKnown &&
      !isTemporaryExit(d.reason as ExitReason) &&
      d.authorisedBy === undefined
    ) {
      issues.add(
        ["authorisedBy"],
        "required",
        "An object leaving for good needs who authorised it.",
      );
    }
    if (d.intakeId !== undefined && !isIntakeId(d.intakeId)) {
      issues.add(["intakeId"], "invalid_id", "The intake is an intake ID.");
    }
    const objects = d.objects;
    if (!Array.isArray(objects) || objects.length === 0) {
      issues.add(["objects"], "required", "Describe what leaves.");
    } else {
      if (objects.length > MAX_EXIT_OBJECTS) {
        issues.add(
          ["objects"],
          "too_many",
          `At most ${String(MAX_EXIT_OBJECTS)} entries in one exit.`,
        );
      }
      const seen = new Set<string>();
      (objects as readonly JsonValue[]).forEach((o, i) => {
        checkObject(o, i, seen, issues);
      });
    }
    checkDay(d.returnBy, ["returnBy"], false, "the day", issues);
    if (d.returnBy !== undefined && reasonKnown && !isTemporaryExit(d.reason as ExitReason)) {
      issues.add(["returnBy"], "not_temporary", "Only an exit for a while has a return day.");
    }
    const start = isIsoDay(d.exitedOn) ? d.exitedOn : isIsoDay(d.plannedOn) ? d.plannedOn : null;
    if (start !== null && isIsoDay(d.returnBy) && d.returnBy < start) {
      issues.add(["returnBy"], "before_exit", "It is due back before it leaves.");
    }
    if (d.status === "cancelled" && d.notes === undefined) {
      issues.add(["notes"], "required", "Say why it was cancelled.");
    }
    checkNote(d.notes, ["notes"], "The notes", issues);
    checkMoves(d.moves, d.objects, left, issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as ObjectExit };
  }, "The exit could not be read as plain data.");
}

/**
 * What stops an exit from being marked as having left now (S-631, D-712;
 * Spectrum's "authorise the exit" comes before it): one for a while needs who
 * authorised it, as one for good already does, and nobody authorises it after
 * the day it left. Asked when an exit first leaves, never of one stored
 * before this rule, which still reads.
 */
export function exitLeaveIssues(next: ObjectExit, before: ObjectExit | undefined): Issue[] {
  const left = (e: ObjectExit | undefined) => e?.status === "done" || e?.status === "returned";
  if (!left(next) || left(before)) return [];
  const issues: Issue[] = [];
  if (next.authorisedBy === undefined && next.reason !== "repatriation") {
    issues.push(
      issue(
        ["authorisedBy"],
        "authorisation_required",
        "Name who authorised it before you mark it as having left.",
      ),
    );
  }
  if (
    next.authorisedOn !== undefined &&
    next.exitedOn !== undefined &&
    next.authorisedOn > next.exitedOn
  ) {
    issues.push(issue(["authorisedOn"], "after_exit", "It was authorised after the day it left."));
  }
  return issues;
}

/** `moves`: one per catalogued object at most, each naming one, only once it left. */
function checkMoves(
  moves: JsonValue | undefined,
  objects: JsonValue | undefined,
  left: boolean,
  issues: IssueList,
): void {
  if (moves === undefined) return;
  if (!Array.isArray(moves)) {
    issues.add(["moves"], "invalid_moves", "moves is a list of { recordId, moveId }.");
    return;
  }
  const list = moves as readonly JsonValue[];
  if (list.length > 0 && !left) {
    issues.add(
      ["moves"],
      "moved",
      "Objects of this exit were moved in storage, so it stays as having happened. Record their return in storage instead.",
    );
  }
  const asObject = (v: JsonValue | undefined): Readonly<Record<string, JsonValue>> | undefined =>
    typeof v === "object" && v !== null && !Array.isArray(v)
      ? (v as Readonly<Record<string, JsonValue>>)
      : undefined;
  const named = new Set<string>();
  if (Array.isArray(objects)) {
    for (const o of objects as readonly JsonValue[]) {
      const id = asObject(o)?.recordId;
      if (isRecordId(id)) named.add(id);
    }
  }
  const records = new Set<string>();
  const ids = new Set<string>();
  list.forEach((value, i) => {
    const at = ["moves", i];
    const m = asObject(value);
    if (m === undefined) {
      issues.add(at, "invalid_move", "Each move is { recordId, moveId }.");
      return;
    }
    for (const key of Object.keys(m)) {
      if (key !== "recordId" && key !== "moveId") {
        issues.add([...at, key], "unknown_property", "Not a property of an exit's move.");
      }
    }
    const recordId = m.recordId;
    const moveId = m.moveId;
    if (!isRecordId(recordId)) {
      issues.add([...at, "recordId"], "invalid_id", "The record is a record ID.");
    } else if (!named.has(recordId)) {
      issues.add(
        [...at, "recordId"],
        "not_an_object",
        "A move was recorded for this object; it stays on the exit.",
      );
    } else if (records.has(recordId)) {
      issues.add([...at, "recordId"], "duplicate", "An object has one move out.");
    } else records.add(recordId);
    if (!isMoveId(moveId)) {
      issues.add([...at, "moveId"], "invalid_id", "The move is a move ID.");
    } else if (ids.has(moveId)) {
      issues.add([...at, "moveId"], "duplicate", "A move is linked once.");
    } else ids.add(moveId);
  });
}

/** The storage move reason for an exit's reason: `departure` for good, else the same temporary reason. */
export function exitMoveReason(reason: ExitReason): MoveReason {
  return isTemporaryExit(reason) ? (reason as MoveReason) : "departure";
}

/**
 * The move one catalogued object of a `done` exit makes (T-168b2), before
 * it has an ID: to `locationId`, on the day it left (or `movedOn`), as
 * `exitMoveReason` says, due back on `returnBy` for a temporary exit. The
 * storage log (core's `withMove`) still decides whether it may be made.
 */
export function exitMove(
  exit: ObjectExit,
  recordId: unknown,
  locationId: unknown,
  options: { readonly movedOn?: unknown; readonly note?: unknown } = {},
): Validated<Omit<StorageMove, "id" | "recordedAt">> {
  const refuse = (path: string[], code: string, message: string): Validated<never> => ({
    ok: false,
    issues: [issue(path, code, message)],
  });
  if (exit.status !== "done") {
    return refuse(["exitId"], "not_done", "Only an exit that happened moves its objects.");
  }
  if (!isRecordId(recordId) || !exit.objects.some((o) => o.recordId === recordId)) {
    return refuse(["recordId"], "not_an_object", "This record isn't one of the exit's objects.");
  }
  if ((exit.moves ?? []).some((m) => m.recordId === recordId)) {
    return refuse(["recordId"], "already_moved", "This object's move out is already recorded.");
  }
  const reason = exitMoveReason(exit.reason);
  const movedOn = options.movedOn === undefined ? exit.exitedOn : options.movedOn;
  if (!isIsoDay(movedOn)) {
    return refuse(["movedOn"], "invalid_day", "The day it moved is a day (YYYY-MM-DD).");
  }
  if (exit.exitedOn !== undefined && movedOn < exit.exitedOn) {
    return refuse(["movedOn"], "before_exit", "It can't move out before the exit.");
  }
  if (reason !== "departure" && exit.returnBy !== undefined && movedOn > exit.returnBy) {
    return refuse(
      ["movedOn"],
      "after_return_day",
      "It moves out after the exit's return day: change the exit's return day first.",
    );
  }
  // Moves are read with `records.view`, exits only with `donors.view`: the
  // default note names no exit (review of T-168b2).
  const note = options.note === undefined ? "Left on an object exit" : options.note;
  return {
    ok: true,
    value: Object.freeze({
      organizationId: exit.organizationId,
      recordId: recordId,
      // Checked by createStorageMove and withMove, as the note is.
      locationId: locationId as StorageMove["locationId"],
      movedOn,
      reason,
      ...(reason !== "departure" && exit.returnBy !== undefined
        ? { expectedReturnOn: exit.returnBy }
        : {}),
      // A note that isn't a line is refused by createStorageMove.
      note: note as string,
    }),
  };
}

/** The records an exit names: its recipient's and authoriser's records and its catalogued objects. */
export function exitRecords(exit: ObjectExit): {
  readonly agents: readonly RecordId[];
  readonly objects: readonly RecordId[];
} {
  const agents = [exit.recipient?.recordId, exit.authorisedBy?.recordId].filter(
    (id): id is RecordId => id !== undefined,
  );
  const objects = exit.objects
    .map((o) => o.recordId)
    .filter((id): id is RecordId => id !== undefined);
  return { agents: [...new Set(agents)], objects };
}

/** Whether a temporary exit that happened is past its return day on `today` (YYYY-MM-DD). */
export function exitOverdue(exit: ObjectExit, today: string): boolean {
  return exit.status === "done" && exit.returnBy !== undefined && exit.returnBy < today;
}
