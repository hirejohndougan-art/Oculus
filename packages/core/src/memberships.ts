/**
 * Membership levels and memberships (roadmap T-142b, D-338).
 *
 * ===========================================================================
 * STAFF ONLY: who is a member, since when and at what level, and the dues.
 * Nothing here reaches public output. A level's dues are an amount of money:
 * shown only to people who hold `finances.view` (the service strips them).
 * ===========================================================================
 *
 * A **level** is one of the organization's kinds of membership ("Family",
 * "Life member"): a key, a label, optional dues (an amount and a currency)
 * and an optional length in months (none: it never expires). Levels are
 * organization-wide definitions, changed by system managers (as templates
 * and vocabularies, D-072); a level no longer offered is retired, never
 * deleted, so memberships that name it still read.
 *
 * A **membership** is one agent's membership at a level: when they joined,
 * when it was last renewed, when it expires, its status and a note. Each is
 * kept as the donor register's other rows: checked whole here, a version
 * that goes up by one on every save, never deleted (a membership that ended
 * is lapsed or cancelled).
 *
 * Payments are recorded, never taken (D-338): no note may hold a run of 12 or
 * more digits (a card or account number), whatever marks separate them.
 */
import { randomUUID } from "node:crypto";
import { type Validated } from "./issues.js";
import { isOrganizationId, type OrganizationId } from "./organizations.js";
import { IssueList, type JsonValue } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import { MAX_STORAGE_NOTE_LENGTH, guarded, isIsoDay, readTop, unknownKeys } from "./storage.js";

declare const membershipIdBrand: unique symbol;
export type MembershipId = string & { readonly [membershipIdBrand]: true };

export const MEMBERSHIP_STATUSES = ["active", "lapsed", "cancelled"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

/** The most levels one organization keeps (retired ones included). */
export const MAX_MEMBERSHIP_LEVELS = 100;
/** The longest a level lasts: 100 years. */
export const MAX_LEVEL_MONTHS = 1200;
export const MAX_MEMBERSHIP_LINE = 200;
/** The most memberships one agent keeps (past ones included). */
export const MAX_AGENT_MEMBERSHIPS = 200;

/** An amount of money: digits with at most two decimals, and an ISO 4217 currency code. */
export interface Money {
  /** "25", "25.00", "1500.5": at most 9 digits before the point. */
  readonly amount: string;
  /** Three capital letters, such as "USD". */
  readonly currency: string;
}

export interface MembershipLevel {
  readonly organizationId: OrganizationId;
  /** Lower case letters, digits and underscores, starting with a letter. */
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  /** The dues for one term. Amounts are behind `finances.view` (D-338). */
  readonly dues?: Money;
  /** How long one term lasts; left out, it never expires (a life membership). */
  readonly months?: number;
  /** No longer offered: new memberships can't name it; existing ones keep it. */
  readonly retired?: true;
}

export interface Membership {
  readonly id: MembershipId;
  readonly organizationId: OrganizationId;
  /** The member: an agent record (a person, family or organization). */
  readonly agentId: RecordId;
  /** One of the organization's level keys. */
  readonly levelKey: string;
  /** `YYYY-MM-DD`. */
  readonly joinedOn: string;
  /** The last renewal, `YYYY-MM-DD`, not before joining. */
  readonly renewedOn?: string;
  /** When the current term ends, `YYYY-MM-DD`; left out for a level that never expires. */
  readonly expiresOn?: string;
  readonly status: MembershipStatus;
  readonly note?: string;
}

const LEVEL_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const AMOUNT = /^(0|[1-9][0-9]{0,8})(\.[0-9]{1,2})?$/;
const CURRENCY = /^[A-Z]{3}$/;
const ONE_LINE_BREAKS = /[\t\n\r\u2028\u2029]/;
/**
 * 12 or more digits (of any script) with at most one mark that isn't a
 * letter between each two (a space, dot, comma, dash, slash, underscore,
 * colon…): a card or account number. "10423, 2026" (two marks) is not.
 */
const LONG_NUMBER = /\p{Nd}(?:[^\p{L}\p{Nd}]?\p{Nd}){11,}/u;

const LEVEL_KEYS = [
  "organizationId",
  "key",
  "label",
  "description",
  "dues",
  "months",
  "retired",
] as const;
const MEMBERSHIP_KEYS = [
  "id",
  "organizationId",
  "agentId",
  "levelKey",
  "joinedOn",
  "renewedOn",
  "expiresOn",
  "status",
  "note",
] as const;

const LIMITS = {
  maxDepth: 2,
  maxValues: 40,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 8_000,
} as const;

export function newMembershipId(): MembershipId {
  return randomUUID() as MembershipId;
}

export function isMembershipId(value: unknown): value is MembershipId {
  return isRecordId(value);
}

export function isLevelKey(value: unknown): value is string {
  return typeof value === "string" && LEVEL_KEY.test(value);
}

/** Whether `text` holds what looks like a card or account number (D-338). */
export function holdsLongNumber(text: string): boolean {
  return LONG_NUMBER.test(text);
}

function checkLine(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  what: string,
  required: boolean,
  issues: IssueList,
): void {
  if (value === undefined && !required) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(
      path,
      required ? "required" : "invalid_text",
      required ? `Give the ${what}.` : `The ${what} is text; leave it out when there is none.`,
    );
    return;
  }
  if (value !== value.trim())
    issues.add(path, "untrimmed", `The ${what} starts or ends with spaces.`);
  if (value.length > MAX_MEMBERSHIP_LINE) {
    issues.add(
      path,
      "too_long",
      `The ${what} can be at most ${String(MAX_MEMBERSHIP_LINE)} characters.`,
    );
  }
  if (ONE_LINE_BREAKS.test(value)) issues.add(path, "line_break", `The ${what} is one line.`);
}

function checkNote(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  what: string,
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(path, "invalid_text", `${what} is text; leave it out when there is nothing to say.`);
    return;
  }
  if (value.length > MAX_STORAGE_NOTE_LENGTH) {
    issues.add(
      path,
      "too_long",
      `${what} can be at most ${String(MAX_STORAGE_NOTE_LENGTH)} characters.`,
    );
  }
  if (holdsLongNumber(value)) {
    // Never quotes the text: it may be the very number it refuses.
    issues.add(
      path,
      "card_number",
      `${what} holds a long number. Oculus never keeps card or account numbers: leave it out.`,
    );
  }
}

function checkDay(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  required: boolean,
  issues: IssueList,
): void {
  if (value === undefined && !required) return;
  if (!isIsoDay(value)) issues.add(path, "invalid_date", "A day is written YYYY-MM-DD.");
}

/** Checks an amount of money: `{ amount, currency }`. */
export function checkMoney(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    issues.add(path, "invalid_money", "An amount is { amount, currency }.");
    return;
  }
  const money = value as Readonly<Record<string, JsonValue | undefined>>;
  for (const key of Object.keys(money)) {
    if (key !== "amount" && key !== "currency") {
      issues.add([...path, key], "unknown_property", "An amount has amount and currency only.");
    }
  }
  if (typeof money.amount !== "string" || !AMOUNT.test(money.amount)) {
    issues.add(
      [...path, "amount"],
      "invalid_amount",
      "The amount is digits with at most two decimals, such as 25 or 25.50.",
    );
  }
  if (typeof money.currency !== "string" || !CURRENCY.test(money.currency)) {
    issues.add(
      [...path, "currency"],
      "invalid_currency",
      "The currency is a three-letter code, such as USD.",
    );
  }
}

/** Checks one membership level whole (D-338). */
export function validateMembershipLevel(input: unknown): Validated<MembershipLevel> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A membership level must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, LEVEL_KEYS, "a membership level", issues);
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "Every level belongs to one organization: organizationId must be an organization ID.",
      );
    }
    if (!isLevelKey(d.key)) {
      issues.add(
        ["key"],
        "invalid_key",
        "A level's key is 1 to 40 lower case letters, digits and underscores, starting with a letter.",
      );
    }
    checkLine(d.label, ["label"], "level's name", true, issues);
    checkNote(d.description, ["description"], "The description", issues);
    if (d.dues !== undefined) checkMoney(d.dues, ["dues"], issues);
    if (
      d.months !== undefined &&
      (typeof d.months !== "number" ||
        !Number.isInteger(d.months) ||
        d.months < 1 ||
        d.months > MAX_LEVEL_MONTHS)
    ) {
      issues.add(
        ["months"],
        "invalid_months",
        `A term lasts 1 to ${String(MAX_LEVEL_MONTHS)} months; leave it out for one that never expires.`,
      );
    }
    if (d.retired !== undefined && d.retired !== true) {
      issues.add(["retired"], "invalid_flag", "retired is true, or left out.");
    }
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as MembershipLevel };
  }, "The membership level could not be read as plain data.");
}

/**
 * Checks one membership whole (D-338), on its own: that its agent is one of
 * the organization's agents and its level one of its levels is the
 * service's to check.
 */
export function validateMembership(input: unknown): Validated<Membership> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A membership must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, MEMBERSHIP_KEYS, "a membership", issues);
    if (!isMembershipId(d.id)) {
      issues.add(["id"], "invalid_id", "The membership ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "Every membership belongs to one organization: organizationId must be an organization ID.",
      );
    }
    if (!isRecordId(d.agentId)) {
      issues.add(["agentId"], "invalid_id", "agentId must be the record ID of an agent.");
    }
    if (!isLevelKey(d.levelKey)) {
      issues.add(["levelKey"], "invalid_key", "levelKey is one of the organization's level keys.");
    }
    checkDay(d.joinedOn, ["joinedOn"], true, issues);
    checkDay(d.renewedOn, ["renewedOn"], false, issues);
    checkDay(d.expiresOn, ["expiresOn"], false, issues);
    if (isIsoDay(d.joinedOn) && isIsoDay(d.renewedOn) && d.renewedOn < d.joinedOn) {
      issues.add(["renewedOn"], "renewed_before_joined", "It was renewed before it began.");
    }
    if (isIsoDay(d.joinedOn) && isIsoDay(d.expiresOn) && d.expiresOn < d.joinedOn) {
      issues.add(["expiresOn"], "expires_before_joined", "It expires before it began.");
    }
    if (isIsoDay(d.renewedOn) && isIsoDay(d.expiresOn) && d.expiresOn < d.renewedOn) {
      issues.add(["expiresOn"], "expires_before_renewed", "It expires before it was renewed.");
    }
    if (!(MEMBERSHIP_STATUSES as readonly unknown[]).includes(d.status)) {
      issues.add(
        ["status"],
        "invalid_status",
        `status is one of: ${MEMBERSHIP_STATUSES.join(", ")}.`,
      );
    }
    checkNote(d.note, ["note"], "The note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Membership };
  }, "The membership could not be read as plain data.");
}

/**
 * The day a term that starts on `from` (`YYYY-MM-DD`) ends for `level`: the
 * same day `months` later, less one day (a year from 2026-03-01 ends on
 * 2027-02-28); the last day of the month when that day doesn't exist (a month
 * from 2026-01-31 ends on 2026-02-27, the day before 2026-02-28). Undefined for
 * a level that never expires, or a malformed day.
 */
export function termEnds(level: Pick<MembershipLevel, "months">, from: string): string | undefined {
  if (level.months === undefined || !isIsoDay(from)) return undefined;
  const [y, m, d] = from.split("-").map(Number) as [number, number, number];
  const months = m - 1 + level.months;
  const year = y + Math.floor(months / 12);
  const month = months % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(year, month, Math.min(d, last)));
  end.setUTCDate(end.getUTCDate() - 1);
  return end.toISOString().slice(0, 10);
}

/**
 * Whether a membership is due to renew on `today`: active, with an expiry
 * day on or before `today` plus `withinDays`.
 */
export function dueToRenew(
  membership: Pick<Membership, "status" | "expiresOn">,
  today: string,
  withinDays: number,
): boolean {
  if (membership.status !== "active" || membership.expiresOn === undefined) return false;
  if (!isIsoDay(today)) return false;
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + Math.max(0, Math.trunc(withinDays)));
  return membership.expiresOn <= limit.toISOString().slice(0, 10);
}

/** A level as someone without `finances.view` reads it: no dues (D-338). */
export function levelWithoutDues(level: MembershipLevel): MembershipLevel {
  if (level.dues === undefined) return level;
  const copy: Record<string, unknown> = { ...level };
  delete copy.dues;
  return Object.freeze(copy) as unknown as MembershipLevel;
}

/** The line, note and day checks, for the gift log (T-142c): one rule for both. */
export { checkDay as checkDonorDay, checkLine as checkDonorLine, checkNote as checkDonorNote };
