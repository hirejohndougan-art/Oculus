/**
 * Reproductions (S-630, D-711; the Collections Trust's Spectrum 5.1
 * "Reproduction", no text copied): the pure rules for a request for pictures
 * or copies of what a site keeps, and for what a copy says about itself. No
 * reading, no clock, no outside service.
 *
 * - **A request** (`checkReproductionRequest`): who asked, for what use, of
 *   which records and what of each; asked, then approved or refused (on a
 *   day, a refusal with its reason), then delivered with the copies and
 *   their reference numbers; its fee and when it was paid; the license given
 *   with it (a rights record, S-629).
 * - **A copy's own details** (`checkReproduction`), on a digital asset: who
 *   made it, on which day, how, its own reference number, and who holds
 *   rights in the copy itself, which can differ from the thing it shows.
 *
 * STAFF ONLY. Its own entry point (`@oculus/core/reproductions`), so start-up
 * and the admin do not carry it.
 */
import { careText } from "./care-tasks.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { checkFee, dayOrNull, isRightsId, rightsLine, type Fee } from "./rights-records.js";

export const REQUEST_STATUSES = ["asked", "approved", "refused", "delivered", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_PURPOSES = [
  "private_study",
  "education",
  "publication",
  "exhibition",
  "broadcast",
  "website",
  "commercial",
  "in_house",
  "other",
] as const;
export type RequestPurpose = (typeof REQUEST_PURPOSES)[number];
export const REPRODUCTION_METHODS = [
  "scan",
  "photograph",
  "photocopy",
  "microfilm",
  "audio",
  "video",
  "three_d",
  "replica",
  "other",
] as const;
export type ReproductionMethod = (typeof REPRODUCTION_METHODS)[number];

export const MAX_REQUEST_ITEMS = 200;
export const MAX_REQUEST_COPIES = 500;
export const MAX_REPRODUCTION_TEXT = 5_000;

/** One thing asked for. */
export interface RequestItem {
  readonly recordId: string;
  /** What of it: the front, page 3, a 300 dpi TIFF. */
  readonly what: string;
}
/** One copy delivered: a file Oculus holds, or one made for this request alone. */
export interface RequestCopy {
  /** The digital asset, or null for a copy that isn't in Oculus. */
  readonly assetId: string | null;
  /** The copy's own reference number. */
  readonly reference: string;
  readonly note: string;
}
export interface ReproductionRequest {
  readonly status: RequestStatus;
  readonly askedOn: string;
  readonly requester: string;
  /** Their own record (contact details stay there), or null. */
  readonly requesterId: string | null;
  readonly purpose: RequestPurpose;
  /** The book, film or page it is for. */
  readonly details: string;
  readonly items: readonly RequestItem[];
  readonly neededBy: string | null;
  /** The day it was approved or refused, or null until then. */
  readonly decidedOn: string | null;
  /** The conditions, or why it was refused. */
  readonly decision: string;
  readonly fee: Fee | null;
  readonly feePaidOn: string | null;
  /** The license given for it, a rights record's ID, or null. */
  readonly rightsId: string | null;
  readonly credit: string;
  readonly deliveredOn: string | null;
  readonly deliveredHow: string;
  readonly copies: readonly RequestCopy[];
  readonly note: string;
}

export const REQUEST_KEYS = [
  "status",
  "askedOn",
  "requester",
  "requesterId",
  "purpose",
  "details",
  "items",
  "neededBy",
  "decidedOn",
  "decision",
  "fee",
  "feePaidOn",
  "rightsId",
  "credit",
  "deliveredOn",
  "deliveredHow",
  "copies",
  "note",
] as const;

/** Statuses only someone who may approve one can give it. */
export const DECIDED_STATUSES: readonly RequestStatus[] = ["approved", "refused", "delivered"];

function choice<T extends string>(
  value: unknown,
  known: readonly T[],
  path: string,
  issues: Issue[],
): T {
  if (!(known as readonly unknown[]).includes(value)) {
    issues.push(issue([path], "invalid_choice", `${path} is one of: ${known.join(", ")}.`));
  }
  return value as T;
}

function idOrNull(value: unknown, path: string, what: string, issues: Issue[]): string | null {
  if (value === undefined || value === null) return null;
  if (isRightsId(value)) return value;
  issues.push(issue([path], "invalid_id", `${path} is ${what}.`));
  return null;
}

/** A list's rows, each checked alone; its problems are put under the list and row. */
function rows<T>(
  input: unknown,
  list: string,
  max: number,
  keys: readonly string[],
  issues: Issue[],
  read: (row: Readonly<Record<string, unknown>>, found: Issue[]) => T,
): T[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > max) {
    issues.push(issue([list], "invalid_list", `${list} is a list of at most ${String(max)}.`));
    return [];
  }
  return input.flatMap((row: unknown, i) => {
    if (!isPlainObject(row) || Object.keys(row).some((k) => !keys.includes(k))) {
      issues.push(issue([list, i], "invalid_row", `Each is given as ${keys.join(", ")}.`));
      return [];
    }
    const found: Issue[] = [];
    const value = read(row, found);
    for (const f of found) issues.push(issue([list, i, ...f.path], f.code, f.message));
    return [value];
  });
}

/** Checks a request as a person sends it, seen on `today`; every problem found. */
export function checkReproductionRequest(
  input: Readonly<Record<string, unknown>>,
  today: string,
): Validated<ReproductionRequest> {
  const issues: Issue[] = [];
  const status = choice(input.status ?? "asked", REQUEST_STATUSES, "status", issues);
  const purpose = choice(input.purpose, REQUEST_PURPOSES, "purpose", issues);
  const requester = rightsLine(input.requester, "requester", "name", issues);
  if (requester === "") issues.push(issue(["requester"], "required", "Say who asked."));
  const requesterId = idOrNull(
    input.requesterId,
    "requesterId",
    "a person's or group's record",
    issues,
  );
  const details = careText(
    input.details,
    "details",
    "text on what it is for",
    MAX_REPRODUCTION_TEXT,
    issues,
  );
  const items = rows<RequestItem>(
    input.items,
    "items",
    MAX_REQUEST_ITEMS,
    ["recordId", "what"],
    issues,
    (row, found) => {
      if (!isRightsId(row.recordId)) {
        found.push(issue(["recordId"], "invalid_id", "Each thing asked for is a record's ID."));
      }
      return Object.freeze({
        recordId: String(row.recordId),
        what: careText(row.what, "what", "text on what of it", 1_000, found),
      });
    },
  );
  if (items.length === 0 && issues.every((i) => i.path[0] !== "items")) {
    issues.push(issue(["items"], "required", "Name at least one record asked for."));
  }
  if (new Set(items.map((i) => i.recordId)).size !== items.length) {
    issues.push(issue(["items"], "duplicate", "Each record is named once."));
  }
  // Every day but the one it is needed by has been: today or earlier.
  const past = (key: string, what: string): string | null => {
    const day = dayOrNull(input[key], key, what, issues);
    if (day !== null && day > today) {
      issues.push(issue([key], "in_future", `${what} is today or earlier.`));
    }
    return day;
  };
  const askedOn = past("askedOn", "The day it was asked");
  if (askedOn === null && issues.every((i) => i.path[0] !== "askedOn")) {
    issues.push(issue(["askedOn"], "required", "Give the day it was asked."));
  }
  const neededBy = dayOrNull(input.neededBy, "neededBy", "The day it is needed by", issues);
  const decidedOn = past("decidedOn", "The day it was approved or refused");
  const deliveredOn = past("deliveredOn", "The day it was delivered");
  const feePaidOn = past("feePaidOn", "The day the fee was paid");
  const decision = careText(
    input.decision,
    "decision",
    "conditions or reason",
    MAX_REPRODUCTION_TEXT,
    issues,
  );
  const fee = checkFee(input.fee, issues);
  if (feePaidOn !== null && fee === null) {
    issues.push(issue(["feePaidOn"], "no_fee", "Give the fee that was paid."));
  }
  const decided = status === "approved" || status === "refused" || status === "delivered";
  if (decided && decidedOn === null) {
    issues.push(
      issue(
        ["decidedOn"],
        "required",
        status === "refused" ? "Give the day it was refused." : "Give the day it was approved.",
      ),
    );
  }
  if (status === "asked" && decidedOn !== null) {
    issues.push(
      issue(["decidedOn"], "not_decided", "A request still being asked has no day of approval."),
    );
  }
  if (status === "refused" && decision === "") {
    issues.push(issue(["decision"], "required", "Say why it was refused."));
  }
  if (decidedOn !== null && askedOn !== null && decidedOn < askedOn) {
    issues.push(issue(["decidedOn"], "before_asked", "It was decided before it was asked."));
  }
  if (status === "delivered" && deliveredOn === null) {
    issues.push(issue(["deliveredOn"], "required", "Give the day it was delivered."));
  }
  if (status !== "delivered" && deliveredOn !== null) {
    issues.push(
      issue(["deliveredOn"], "not_delivered", "Mark the request delivered to give that day."),
    );
  }
  if (deliveredOn !== null && decidedOn !== null && deliveredOn < decidedOn) {
    issues.push(
      issue(["deliveredOn"], "before_decided", "It was delivered before it was approved."),
    );
  }
  const rightsId = idOrNull(input.rightsId, "rightsId", "a license's record", issues);
  const credit = rightsLine(input.credit, "credit", "credit line", issues);
  const deliveredHow = rightsLine(input.deliveredHow, "deliveredHow", "way it was sent", issues);
  const copies = rows<RequestCopy>(
    input.copies,
    "copies",
    MAX_REQUEST_COPIES,
    ["assetId", "reference", "note"],
    issues,
    (row, found) => {
      const assetId = idOrNull(row.assetId, "assetId", "a digital file's record", found);
      const reference = rightsLine(row.reference, "reference", "reference", found);
      if (assetId === null && reference === "" && found.length === 0) {
        found.push(
          issue(["reference"], "required", "A copy has a reference, or is one of your files."),
        );
      }
      return Object.freeze({
        assetId,
        reference,
        note: careText(row.note, "note", "copy's note", 1_000, found),
      });
    },
  );
  const references = copies.map((c) => c.reference).filter((r) => r !== "");
  if (new Set(references).size !== references.length) {
    issues.push(issue(["copies"], "duplicate", "Two copies can't have the same reference."));
  }
  const note = careText(input.note, "note", "note", MAX_REPRODUCTION_TEXT, issues);
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      status,
      askedOn: askedOn ?? "",
      requester,
      requesterId,
      purpose,
      details,
      items: Object.freeze(items),
      neededBy,
      decidedOn,
      decision,
      fee,
      feePaidOn,
      rightsId,
      credit,
      deliveredOn,
      deliveredHow,
      copies: Object.freeze(copies),
      note,
    }),
  };
}

/** Whether a request still waits for something: an answer, its copies, or its fee. */
export function requestOpen(r: Pick<ReproductionRequest, "status" | "fee" | "feePaidOn">): boolean {
  if (r.status === "asked" || r.status === "approved") return true;
  return r.status === "delivered" && r.fee !== null && r.feePaidOn === null;
}

/** What a copy says about itself. */
export interface Reproduction {
  /** Who made it, "" when nobody knows. */
  readonly maker: string;
  readonly makerId: string | null;
  /** The day it was captured, or null. */
  readonly capturedOn: string | null;
  readonly method: ReproductionMethod | null;
  /** Its own reference number, apart from the original's. */
  readonly reference: string;
  /** Who holds rights in the copy itself, not in what it shows. */
  readonly rightsHolder: string;
  readonly rightsNote: string;
  /** Equipment, settings, whatever else is worth keeping. */
  readonly note: string;
}

export const REPRODUCTION_KEYS = [
  "maker",
  "makerId",
  "capturedOn",
  "method",
  "reference",
  "rightsHolder",
  "rightsNote",
  "note",
] as const;

export const NO_REPRODUCTION: Reproduction = Object.freeze({
  maker: "",
  makerId: null,
  capturedOn: null,
  method: null,
  reference: "",
  rightsHolder: "",
  rightsNote: "",
  note: "",
});

/** Checks a copy's own details as a person sends them. */
export function checkReproduction(
  input: Readonly<Record<string, unknown>>,
  today: string,
): Validated<Reproduction> {
  const issues: Issue[] = [];
  const maker = rightsLine(input.maker, "maker", "name of who made it", issues);
  const makerId = idOrNull(input.makerId, "makerId", "a person's or group's record", issues);
  const capturedOn = dayOrNull(input.capturedOn, "capturedOn", "The day it was made", issues);
  if (capturedOn !== null && capturedOn > today) {
    issues.push(issue(["capturedOn"], "in_future", "A copy was made today or earlier."));
  }
  const method = input.method ?? null;
  if (method !== null) choice(method, REPRODUCTION_METHODS, "method", issues);
  const value: Reproduction = Object.freeze({
    maker,
    makerId,
    capturedOn,
    method: method as ReproductionMethod | null,
    reference: rightsLine(input.reference, "reference", "reference", issues),
    rightsHolder: rightsLine(input.rightsHolder, "rightsHolder", "rights holder", issues),
    rightsNote: careText(input.rightsNote, "rightsNote", "text on its rights", 2_000, issues),
    note: careText(input.note, "note", "note", 2_000, issues),
  });
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value };
}
