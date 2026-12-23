/**
 * Rights records (S-629, D-710; the Collections Trust's Spectrum 5.1 "Rights
 * management", no text copied): the pure rules for who holds which rights in
 * the things a site keeps, beyond a record's one rights statement (D-011),
 * which this never changes. No reading, no clock, no outside service.
 *
 * One record is one of three kinds:
 * - **right**: someone's right in the objects (copyright, a performer's…),
 *   its holder known, unknown, or looked for and not found. "Not found" needs
 *   at least one search: where someone looked, when, and what came of it.
 * - **received**: a permission the site asked a holder for.
 * - **granted**: a license the site gives someone else.
 *
 * Each says from when to when, where, what it covers, its terms and (the last
 * two) its fee, and is one of asked, active, refused or ended. Its state on a
 * day (`rightsState`) says when it is about to end, for the reminders.
 *
 * STAFF ONLY. Its own entry point (`@oculus/core/rights-records`), so start-up
 * and the admin do not carry it.
 */
import { careText, daysAfter, isCareDay } from "./care-tasks.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const RIGHTS_KINDS = ["right", "received", "granted"] as const;
export type RightsKind = (typeof RIGHTS_KINDS)[number];
export const RIGHTS_STATUSES = ["asked", "active", "refused", "ended"] as const;
export type RightsStatus = (typeof RIGHTS_STATUSES)[number];
export const RIGHTS_TYPES = [
  "copyright",
  "moral",
  "performance",
  "recording",
  "database",
  "design",
  "trademark",
  "publicity",
  "cultural",
  "other",
] as const;
export type RightsType = (typeof RIGHTS_TYPES)[number];
/** Whether the holder of a right is known, not known yet, or looked for and not found. */
export const RIGHTS_HOLDERS = ["known", "unknown", "not_found"] as const;
export type RightsHolder = (typeof RIGHTS_HOLDERS)[number];
export type RightsState =
  /** Asked for, not answered. */
  | "asked"
  /** Refused, or marked as ended. */
  | "closed"
  | "not_started"
  | "in_force"
  /** Ends within its reminder days. */
  | "ending"
  /** Its last day has gone, and nobody has renewed or ended it. */
  | "expired";

export const MAX_RIGHTS_OBJECTS = 500;
export const MAX_RIGHTS_SEARCHES = 100;
export const MAX_RIGHTS_LINE = 200;
export const MAX_RIGHTS_TEXT = 5_000;
/** The most days before the end a reminder can be set for. */
export const MAX_REMIND_DAYS = 730;
export const DEFAULT_REMIND_DAYS = 60;

/** One search for a holder: due diligence. */
export interface RightsSearch {
  /** `YYYY-MM-DD`. */
  readonly on: string;
  /** Where they looked, or whom they asked. */
  readonly where: string;
  readonly result: string;
}
export interface Fee {
  /** Decimal text, never a float. */
  readonly amount: string;
  /** Three letters, such as USD. */
  readonly currency: string;
}
export interface RightsRecord {
  readonly kind: RightsKind;
  readonly status: RightsStatus;
  readonly type: RightsType;
  readonly holder: RightsHolder;
  /** The holder, who gave the permission, or who has the license; "" when the holder isn't known. */
  readonly party: string;
  /** Their own record (a person, family or organization), or null. */
  readonly partyId: string | null;
  readonly searches: readonly RightsSearch[];
  /** The first and last day, or null for no set day. */
  readonly startsOn: string | null;
  readonly endsOn: string | null;
  /** Where it holds; "" for everywhere. */
  readonly territory: string;
  /** What may be done, or what the right covers. */
  readonly covers: string;
  readonly terms: string;
  /** A contract, letter or license number. */
  readonly reference: string;
  readonly fee: Fee | null;
  readonly feePaidOn: string | null;
  /** The credit line it asks for. */
  readonly credit: string;
  readonly note: string;
  /** How many days before the end staff are reminded. */
  readonly remindDays: number;
  /** The records it is about. */
  readonly objects: readonly string[];
}

export const RIGHTS_KEYS = [
  "kind",
  "status",
  "type",
  "holder",
  "party",
  "partyId",
  "searches",
  "startsOn",
  "endsOn",
  "territory",
  "covers",
  "terms",
  "reference",
  "fee",
  "feePaidOn",
  "credit",
  "note",
  "remindDays",
  "objects",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const AMOUNT = /^(0|[1-9][0-9]{0,12})(\.[0-9]{1,2})?$/;
const CURRENCY = /^[A-Z]{3}$/;

/** A record's ID, as stored. */
export function isRightsId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** One line of text from a person. */
export function rightsLine(value: unknown, path: string, what: string, issues: Issue[]): string {
  const text = careText(value, path, what, MAX_RIGHTS_LINE, issues);
  if (text.includes("\n")) issues.push(issue([path], "line_break", `The ${what} is one line.`));
  return text;
}

/** A fee as sent: `{ amount, currency }`, or null (nothing given) for none. */
export function checkFee(value: unknown, issues: Issue[]): Fee | null {
  if (value === undefined || value === null) return null;
  if (
    !isPlainObject(value) ||
    Object.keys(value).some((k) => k !== "amount" && k !== "currency") ||
    typeof value.amount !== "string" ||
    typeof value.currency !== "string"
  ) {
    issues.push(issue(["fee"], "invalid_fee", "The fee is { amount, currency }."));
    return null;
  }
  if (!AMOUNT.test(value.amount)) {
    issues.push(
      issue(["fee"], "invalid_amount", "The fee is an amount such as 25 or 25.00, no commas."),
    );
  }
  if (!CURRENCY.test(value.currency)) {
    issues.push(
      issue(["fee"], "invalid_currency", "The currency is a three-letter code, such as USD."),
    );
  }
  return Object.freeze({ amount: value.amount, currency: value.currency });
}

/** A day as sent, or null for none. */
export function dayOrNull(
  value: unknown,
  path: string,
  what: string,
  issues: Issue[],
): string | null {
  if (value === undefined || value === null) return null;
  if (!isCareDay(value)) {
    issues.push(issue([path], "invalid_date", `${what} is a day, written YYYY-MM-DD.`));
    return null;
  }
  return value;
}

/** Different record IDs, 1 to `max`. */
export function checkObjects(value: unknown, max: number, issues: Issue[]): string[] {
  if (!Array.isArray(value) || value.length < 1) {
    issues.push(issue(["objects"], "required", "Name at least one record."));
    return [];
  }
  if (value.length > max || !value.every(isRightsId)) {
    issues.push(
      issue(["objects"], "invalid_list", `The records are a list of at most ${String(max)} IDs.`),
    );
    return [];
  }
  if (new Set(value).size !== value.length) {
    issues.push(issue(["objects"], "duplicate", "Each record is named once."));
  }
  return value;
}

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

function checkSearches(value: unknown, today: string, issues: Issue[]): RightsSearch[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_RIGHTS_SEARCHES) {
    issues.push(
      issue(
        ["searches"],
        "invalid_list",
        `The searches are a list of at most ${String(MAX_RIGHTS_SEARCHES)}.`,
      ),
    );
    return [];
  }
  return value.flatMap((row: unknown, i) => {
    if (
      !isPlainObject(row) ||
      Object.keys(row).some((k) => k !== "on" && k !== "where" && k !== "result")
    ) {
      issues.push(issue(["searches", i], "invalid_row", "A search is { on, where, result }."));
      return [];
    }
    const found: Issue[] = [];
    if (!isCareDay(row.on) || row.on > today) {
      found.push(issue(["on"], "invalid_date", "A search was made today or earlier, YYYY-MM-DD."));
    }
    const where = rightsLine(row.where, "where", "place searched", found);
    if (where === "") found.push(issue(["where"], "required", "Say where each search was made."));
    const result = careText(row.result, "result", "result", 1_000, found);
    for (const f of found) issues.push(issue(["searches", i, ...f.path], f.code, f.message));
    return [Object.freeze({ on: String(row.on), where, result })];
  });
}

/** Checks a rights record as a person sends it, seen on `today`; every problem found. */
export function checkRightsRecord(
  input: Readonly<Record<string, unknown>>,
  today: string,
): Validated<RightsRecord> {
  const issues: Issue[] = [];
  const kind = choice(input.kind, RIGHTS_KINDS, "kind", issues);
  const status = choice(input.status ?? "active", RIGHTS_STATUSES, "status", issues);
  const type = choice(input.type, RIGHTS_TYPES, "type", issues);
  const holder = choice(input.holder ?? "known", RIGHTS_HOLDERS, "holder", issues);
  const party = rightsLine(input.party, "party", "name", issues);
  const partyId = input.partyId ?? null;
  if (partyId !== null && !isRightsId(partyId)) {
    issues.push(issue(["partyId"], "invalid_id", "partyId is a person's or group's record."));
  }
  const searches = checkSearches(input.searches, today, issues);
  if (kind === "right") {
    if (status === "asked" || status === "refused") {
      issues.push(issue(["status"], "not_for_kind", "A right is active or ended."));
    }
  } else if (holder !== "known") {
    issues.push(
      issue(["holder"], "not_for_kind", "Only a right can have a holder who isn't known."),
    );
  }
  if (holder === "known" && party === "") {
    issues.push(
      issue(
        ["party"],
        "required",
        kind === "granted" ? "Say who the license is for." : "Say who holds the right.",
      ),
    );
  }
  if (holder !== "known" && (party !== "" || partyId !== null)) {
    issues.push(
      issue(["party"], "holder_named", "A holder who isn't known has no name: mark them as known."),
    );
  }
  if (holder === "not_found" && searches.length === 0) {
    issues.push(
      issue(
        ["searches"],
        "search_required",
        "To say a holder wasn't found, record at least one search for them.",
      ),
    );
  }
  const startsOn = dayOrNull(input.startsOn, "startsOn", "The first day", issues);
  const endsOn = dayOrNull(input.endsOn, "endsOn", "The last day", issues);
  if (startsOn !== null && endsOn !== null && endsOn < startsOn) {
    issues.push(issue(["endsOn"], "before_start", "The last day is before the first."));
  }
  const territory = rightsLine(input.territory, "territory", "territory", issues);
  const text = (key: string, what: string) =>
    careText(input[key], key, what, MAX_RIGHTS_TEXT, issues);
  const covers = text("covers", "text on what it covers");
  const terms = text("terms", "terms");
  const reference = rightsLine(input.reference, "reference", "reference", issues);
  const credit = rightsLine(input.credit, "credit", "credit line", issues);
  const note = text("note", "note");
  const fee = checkFee(input.fee, issues);
  const feePaidOn = dayOrNull(input.feePaidOn, "feePaidOn", "The day the fee was paid", issues);
  if (kind === "right" && fee !== null) {
    issues.push(issue(["fee"], "not_for_kind", "Only a permission or a license has a fee."));
  }
  if (feePaidOn !== null && fee === null) {
    issues.push(issue(["feePaidOn"], "no_fee", "Give the fee that was paid."));
  }
  if (feePaidOn !== null && feePaidOn > today) {
    issues.push(issue(["feePaidOn"], "in_future", "The fee was paid today or earlier."));
  }
  const remindDays = input.remindDays ?? DEFAULT_REMIND_DAYS;
  if (
    typeof remindDays !== "number" ||
    !Number.isInteger(remindDays) ||
    remindDays < 0 ||
    remindDays > MAX_REMIND_DAYS
  ) {
    issues.push(
      issue(
        ["remindDays"],
        "invalid_number",
        `The reminder is a whole number of days before the end, 0 to ${String(MAX_REMIND_DAYS)}.`,
      ),
    );
  }
  const objects = checkObjects(input.objects, MAX_RIGHTS_OBJECTS, issues);
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      kind,
      status,
      type,
      holder,
      party,
      partyId: partyId as string | null,
      searches: Object.freeze(searches),
      startsOn,
      endsOn,
      territory,
      covers,
      terms,
      reference,
      fee,
      feePaidOn,
      credit,
      note,
      remindDays: remindDays as number,
      objects: Object.freeze([...objects]),
    }),
  };
}

/** Where a rights record stands on `today`. */
export function rightsState(
  r: Pick<RightsRecord, "status" | "startsOn" | "endsOn" | "remindDays">,
  today: string,
): RightsState {
  if (r.status === "asked") return "asked";
  if (r.status !== "active") return "closed";
  if (r.endsOn !== null && r.endsOn < today) return "expired";
  if (r.endsOn !== null && r.endsOn <= daysAfter(today, r.remindDays)) return "ending";
  return r.startsOn !== null && r.startsOn > today ? "not_started" : "in_force";
}
