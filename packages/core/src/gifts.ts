/**
 * Gifts, funds and campaigns (roadmap T-142c, D-338).
 *
 * ===========================================================================
 * STAFF ONLY: who gave how much, when and how. Nothing here reaches public
 * output. Amounts (a gift's, a campaign's goal) are shown only to people who
 * hold `finances.view` (the service strips them).
 * ===========================================================================
 *
 * A **fund** ("General operating", "Building fund") and a **campaign**
 * ("2026 roof appeal", with optional days and goal) are organization-wide
 * definitions, keyed like membership levels, retired rather than deleted.
 *
 * A **gift** is one monetary gift from an agent: the day it was received, the
 * amount (more than zero), how it was paid (a word from a short list), at most
 * a cheque's own number, the fund and campaign it went to, when it was
 * acknowledged, whether the giver asked to stay anonymous, and a note. Kept
 * as the donor register's other rows: checked whole here, versioned, never
 * deleted (a gift recorded in error is marked `voided`, with a note).
 *
 * Payments are recorded, never taken (D-338): no card or account number is
 * kept. A cheque number is at most 20 characters and never 12 digits or more;
 * notes refuse a long run of digits, as memberships' do.
 */
import { randomUUID } from "node:crypto";
import { type Validated } from "./issues.js";
import {
  checkDonorDay,
  checkDonorLine,
  checkDonorNote,
  checkMoney,
  holdsLongNumber,
  isLevelKey,
  type Money,
} from "./memberships.js";
import { isOrganizationId, type OrganizationId } from "./organizations.js";
import { IssueList } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import { MAX_STORAGE_NOTE_LENGTH, guarded, isIsoDay, readTop, unknownKeys } from "./storage.js";

declare const giftIdBrand: unique symbol;
export type GiftId = string & { readonly [giftIdBrand]: true };
declare const pledgeIdBrand: unique symbol;
export type PledgeId = string & { readonly [pledgeIdBrand]: true };

export const PLEDGE_SCHEDULES = ["once", "monthly", "quarterly", "yearly"] as const;
export type PledgeSchedule = (typeof PLEDGE_SCHEDULES)[number];
export const PLEDGE_STATUSES = ["open", "fulfilled", "cancelled"] as const;
export type PledgeStatus = (typeof PLEDGE_STATUSES)[number];
/** The most payments one pledge is spread over. */
export const MAX_PLEDGE_INSTALLMENTS = 120;
/** The most pledges one agent's list reads (the newest). */
export const MAX_AGENT_PLEDGES = 200;

/**
 * A promised gift (T-142d): a total, paid at once or in instalments on a
 * schedule from the first due day; gifts recorded against it (their
 * `pledgeId`) pay it off. Behind `finances.view` for its amounts (D-338).
 */
export interface Pledge {
  readonly id: PledgeId;
  readonly organizationId: OrganizationId;
  readonly agentId: RecordId;
  /** `YYYY-MM-DD`: when it was promised. */
  readonly pledgedOn: string;
  readonly total: Money;
  readonly schedule: PledgeSchedule;
  /** How many payments (1 for `once`). */
  readonly installments: number;
  /** The first payment's day, not before the promise. */
  readonly firstDueOn: string;
  readonly fundKey?: string;
  readonly campaignKey?: string;
  readonly status: PledgeStatus;
  readonly note?: string;
}

export const GIFT_METHODS = [
  "cash",
  "cheque",
  "card",
  "bank_transfer",
  "online",
  "in_kind",
  "other",
] as const;
export type GiftMethod = (typeof GIFT_METHODS)[number];

/** The most funds, and the most campaigns, one organization keeps (retired ones included). */
export const MAX_GIFT_FUNDS = 200;
export const MAX_GIFT_CAMPAIGNS = 500;
/** The most gifts one agent's list reads (the newest). */
export const MAX_AGENT_GIFTS = 1_000;
export const MAX_CHEQUE_NUMBER = 20;

/** A fund or a campaign: kinds of definitions keyed alike. */
export type GiftDesignationKind = "fund" | "campaign";

export interface GiftFund {
  readonly organizationId: OrganizationId;
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly retired?: true;
}

export interface GiftCampaign {
  readonly organizationId: OrganizationId;
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly startsOn?: string;
  readonly endsOn?: string;
  /** The amount hoped for. Behind `finances.view` (D-338). */
  readonly goal?: Money;
  readonly retired?: true;
}

export interface Gift {
  readonly id: GiftId;
  readonly organizationId: OrganizationId;
  /** The giver: an agent record. */
  readonly agentId: RecordId;
  /** `YYYY-MM-DD`. */
  readonly receivedOn: string;
  /** More than zero. Behind `finances.view` (D-338). */
  readonly amount: Money;
  readonly method: GiftMethod;
  /** A cheque's own number, for a cheque only. */
  readonly chequeNumber?: string;
  readonly fundKey?: string;
  readonly campaignKey?: string;
  /** When a thank-you was sent, `YYYY-MM-DD`, not before it was received. */
  readonly acknowledgedOn?: string;
  /** The giver asked not to be named in lists of donors. */
  readonly anonymous?: true;
  /** Recorded in error: kept, but counted in no total. */
  readonly voided?: true;
  /** The pledge this gift pays towards (T-142d): the same giver's, in the same currency. */
  readonly pledgeId?: PledgeId;
  readonly note?: string;
}

const FUND_KEYS = ["organizationId", "key", "label", "description", "retired"] as const;
const CAMPAIGN_KEYS = [
  "organizationId",
  "key",
  "label",
  "description",
  "startsOn",
  "endsOn",
  "goal",
  "retired",
] as const;
const GIFT_KEYS = [
  "id",
  "organizationId",
  "agentId",
  "receivedOn",
  "amount",
  "method",
  "chequeNumber",
  "fundKey",
  "campaignKey",
  "acknowledgedOn",
  "anonymous",
  "voided",
  "pledgeId",
  "note",
] as const;

const LIMITS = {
  maxDepth: 2,
  maxValues: 40,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 8_000,
} as const;

const CHEQUE = /^[A-Za-z0-9-]{1,20}$/;

export function newPledgeId(): PledgeId {
  return randomUUID() as PledgeId;
}

export function isPledgeId(value: unknown): value is PledgeId {
  return isRecordId(value);
}

export function newGiftId(): GiftId {
  return randomUUID() as GiftId;
}

export function isGiftId(value: unknown): value is GiftId {
  return isRecordId(value);
}

function checkHeader(d: Readonly<Record<string, unknown>>, what: string, issues: IssueList): void {
  if (!isOrganizationId(d.organizationId)) {
    issues.add(
      ["organizationId"],
      "invalid_organization",
      `Every ${what} belongs to one organization: organizationId must be an organization ID.`,
    );
  }
  if (!isLevelKey(d.key)) {
    issues.add(
      ["key"],
      "invalid_key",
      `A ${what}'s key is 1 to 40 lower case letters, digits and underscores, starting with a letter.`,
    );
  }
}

function checkRetired(value: unknown, issues: IssueList): void {
  if (value !== undefined && value !== true) {
    issues.add(["retired"], "invalid_flag", "retired is true, or left out.");
  }
}

/** Checks one fund whole (D-338). */
export function validateGiftFund(input: unknown): Validated<GiftFund> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A fund must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, FUND_KEYS, "a fund", issues);
    checkHeader(d, "fund", issues);
    checkDonorLine(d.label, ["label"], "fund's name", true, issues);
    checkDonorNote(d.description, ["description"], "The description", issues);
    checkRetired(d.retired, issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as GiftFund };
  }, "The fund could not be read as plain data.");
}

/** Checks one campaign whole (D-338). */
export function validateGiftCampaign(input: unknown): Validated<GiftCampaign> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A campaign must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, CAMPAIGN_KEYS, "a campaign", issues);
    checkHeader(d, "campaign", issues);
    checkDonorLine(d.label, ["label"], "campaign's name", true, issues);
    checkDonorNote(d.description, ["description"], "The description", issues);
    checkDonorDay(d.startsOn, ["startsOn"], false, issues);
    checkDonorDay(d.endsOn, ["endsOn"], false, issues);
    if (isIsoDay(d.startsOn) && isIsoDay(d.endsOn) && d.endsOn < d.startsOn) {
      issues.add(["endsOn"], "ends_before_starts", "The campaign ends before it starts.");
    }
    if (d.goal !== undefined) checkMoney(d.goal, ["goal"], issues);
    checkRetired(d.retired, issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as GiftCampaign };
  }, "The campaign could not be read as plain data.");
}

/**
 * Checks one gift whole (D-338), on its own: that its agent is one of the
 * organization's agents and its fund and campaign the organization's is the
 * service's to check.
 */
export function validateGift(input: unknown): Validated<Gift> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A gift must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, GIFT_KEYS, "a gift", issues);
    if (!isGiftId(d.id)) {
      issues.add(["id"], "invalid_id", "The gift ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "Every gift belongs to one organization: organizationId must be an organization ID.",
      );
    }
    if (!isRecordId(d.agentId)) {
      issues.add(["agentId"], "invalid_id", "agentId must be the record ID of an agent.");
    }
    checkDonorDay(d.receivedOn, ["receivedOn"], true, issues);
    checkMoney(d.amount, ["amount"], issues);
    const amount = (d.amount as { amount?: unknown } | undefined)?.amount;
    if (typeof amount === "string" && Number(amount) === 0) {
      issues.add(["amount", "amount"], "zero_amount", "A gift is more than nothing.");
    }
    if (!(GIFT_METHODS as readonly unknown[]).includes(d.method)) {
      issues.add(["method"], "invalid_method", `method is one of: ${GIFT_METHODS.join(", ")}.`);
    }
    if (d.chequeNumber !== undefined) {
      if (d.method !== "cheque") {
        issues.add(["chequeNumber"], "not_a_cheque", "Only a cheque has a cheque number.");
      } else if (
        typeof d.chequeNumber !== "string" ||
        !CHEQUE.test(d.chequeNumber) ||
        holdsLongNumber(d.chequeNumber)
      ) {
        // Never quoted: it may be an account number given by mistake.
        issues.add(
          ["chequeNumber"],
          "invalid_cheque_number",
          `A cheque number is up to ${String(MAX_CHEQUE_NUMBER)} letters, digits and dashes, never 12 digits or more (Oculus keeps no account numbers).`,
        );
      }
    }
    if (d.fundKey !== undefined && !isLevelKey(d.fundKey)) {
      issues.add(["fundKey"], "invalid_key", "fundKey is one of the organization's fund keys.");
    }
    if (d.campaignKey !== undefined && !isLevelKey(d.campaignKey)) {
      issues.add(
        ["campaignKey"],
        "invalid_key",
        "campaignKey is one of the organization's campaign keys.",
      );
    }
    checkDonorDay(d.acknowledgedOn, ["acknowledgedOn"], false, issues);
    if (isIsoDay(d.receivedOn) && isIsoDay(d.acknowledgedOn) && d.acknowledgedOn < d.receivedOn) {
      issues.add(
        ["acknowledgedOn"],
        "acknowledged_before_received",
        "It was thanked for before it was received.",
      );
    }
    for (const flag of ["anonymous", "voided"] as const) {
      if (d[flag] !== undefined && d[flag] !== true) {
        issues.add([flag], "invalid_flag", `${flag} is true, or left out.`);
      }
    }
    if (d.pledgeId !== undefined && !isPledgeId(d.pledgeId)) {
      issues.add(["pledgeId"], "invalid_id", "pledgeId is the ID of one of the giver's pledges.");
    }
    checkDonorNote(d.note, ["note"], "The note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Gift };
  }, "The gift could not be read as plain data.");
}

/** A gift as someone without `finances.view` reads it: no amount (D-338). */
export function giftWithoutAmount(gift: Gift): Omit<Gift, "amount"> {
  const copy: Record<string, unknown> = { ...gift };
  delete copy.amount;
  return Object.freeze(copy) as unknown as Omit<Gift, "amount">;
}

/** A campaign as someone without `finances.view` reads it: no goal (D-338). */
export function campaignWithoutGoal(campaign: GiftCampaign): GiftCampaign {
  if (campaign.goal === undefined) return campaign;
  const copy: Record<string, unknown> = { ...campaign };
  delete copy.goal;
  return Object.freeze(copy) as unknown as GiftCampaign;
}

/**
 * Totals of `amounts` by currency, as decimal strings with two places, in
 * currency order; exact (in hundredths, as integers), whatever the count.
 */
export function totalsByCurrency(amounts: readonly Money[]): readonly Money[] {
  const cents = new Map<string, bigint>();
  for (const m of amounts) {
    const [whole = "0", part = ""] = m.amount.split(".");
    const value = BigInt(whole) * 100n + BigInt((part + "00").slice(0, 2));
    cents.set(m.currency, (cents.get(m.currency) ?? 0n) + value);
  }
  return Object.freeze(
    [...cents.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([currency, total]) =>
        Object.freeze({
          amount: `${String(total / 100n)}.${String(total % 100n).padStart(2, "0")}`,
          currency,
        }),
      ),
  );
}

const PLEDGE_KEYS = [
  "id",
  "organizationId",
  "agentId",
  "pledgedOn",
  "total",
  "schedule",
  "installments",
  "firstDueOn",
  "fundKey",
  "campaignKey",
  "status",
  "note",
] as const;

/** Checks one pledge whole (T-142d, D-338); its giver, fund and campaign are the service's to check. */
export function validatePledge(input: unknown): Validated<Pledge> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A pledge must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, PLEDGE_KEYS, "a pledge", issues);
    if (!isPledgeId(d.id)) {
      issues.add(["id"], "invalid_id", "The pledge ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "Every pledge belongs to one organization: organizationId must be an organization ID.",
      );
    }
    if (!isRecordId(d.agentId)) {
      issues.add(["agentId"], "invalid_id", "agentId must be the record ID of an agent.");
    }
    checkDonorDay(d.pledgedOn, ["pledgedOn"], true, issues);
    checkMoney(d.total, ["total"], issues);
    const amount = (d.total as { amount?: unknown } | undefined)?.amount;
    if (typeof amount === "string" && Number(amount) === 0) {
      issues.add(["total", "amount"], "zero_amount", "A pledge is more than nothing.");
    }
    if (!(PLEDGE_SCHEDULES as readonly unknown[]).includes(d.schedule)) {
      issues.add(
        ["schedule"],
        "invalid_schedule",
        `schedule is one of: ${PLEDGE_SCHEDULES.join(", ")}.`,
      );
    }
    const n = d.installments;
    if (
      typeof n !== "number" ||
      !Number.isInteger(n) ||
      n < 1 ||
      n > MAX_PLEDGE_INSTALLMENTS ||
      (d.schedule === "once" && n !== 1)
    ) {
      issues.add(
        ["installments"],
        "invalid_installments",
        `A pledge is paid in 1 to ${String(MAX_PLEDGE_INSTALLMENTS)} payments (1 when it is paid at once).`,
      );
    }
    checkDonorDay(d.firstDueOn, ["firstDueOn"], true, issues);
    if (
      isIsoDay(d.firstDueOn) &&
      typeof n === "number" &&
      Number.isInteger(n) &&
      n >= 1 &&
      n <= MAX_PLEDGE_INSTALLMENTS &&
      (PLEDGE_SCHEDULES as readonly unknown[]).includes(d.schedule) &&
      !/^\d{4}-/.test(addPeriods(d.firstDueOn, d.schedule as PledgeSchedule, n - 1))
    ) {
      issues.add(["installments"], "too_late", "The last payment falls after the year 9999.");
    }
    if (isIsoDay(d.pledgedOn) && isIsoDay(d.firstDueOn) && d.firstDueOn < d.pledgedOn) {
      issues.add(
        ["firstDueOn"],
        "due_before_pledged",
        "The first payment is due before the promise.",
      );
    }
    if (d.fundKey !== undefined && !isLevelKey(d.fundKey)) {
      issues.add(["fundKey"], "invalid_key", "fundKey is one of the organization's fund keys.");
    }
    if (d.campaignKey !== undefined && !isLevelKey(d.campaignKey)) {
      issues.add(
        ["campaignKey"],
        "invalid_key",
        "campaignKey is one of the organization's campaign keys.",
      );
    }
    if (!(PLEDGE_STATUSES as readonly unknown[]).includes(d.status)) {
      issues.add(["status"], "invalid_status", `status is one of: ${PLEDGE_STATUSES.join(", ")}.`);
    }
    checkDonorNote(d.note, ["note"], "The note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Pledge };
  }, "The pledge could not be read as plain data.");
}

function cents(amount: string): bigint {
  const [whole = "0", part = ""] = amount.split(".");
  return BigInt(whole) * 100n + BigInt((part + "00").slice(0, 2));
}

function money(value: bigint, currency: string): Money {
  const sign = value < 0n ? "-" : "";
  const abs = value < 0n ? -value : value;
  return Object.freeze({
    amount: `${sign}${String(abs / 100n)}.${String(abs % 100n).padStart(2, "0")}`,
    currency,
  });
}

/** The day `count` periods of `schedule` after `from` (the same day of the month, or the month's last). */
function addPeriods(from: string, schedule: PledgeSchedule, count: number): string {
  const months =
    schedule === "monthly"
      ? count
      : schedule === "quarterly"
        ? 3 * count
        : schedule === "yearly"
          ? 12 * count
          : 0;
  const [y, m, d] = from.split("-").map(Number) as [number, number, number];
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = total % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Where a pledge stands on `today`, from the gifts paid towards it. */
export interface PledgeStanding {
  /** Paid so far: the gifts (not voided) in the pledge's currency. */
  readonly paid: Money;
  /** Still to pay, never below nothing. */
  readonly remaining: Money;
  /** Due by `today` but not yet paid (the instalments whose day has come, less what was paid). */
  readonly overdue: Money;
  /** The next instalment's day, if any is still to come and something remains. */
  readonly nextDueOn?: string;
}

/**
 * A pledge's standing (T-142d): instalments are the total split evenly, the
 * first taking the cents left over; exact in hundredths. Gifts in another
 * currency, or voided, count for nothing here.
 */
export function pledgeStanding(
  pledge: Pick<Pledge, "total" | "schedule" | "installments" | "firstDueOn" | "status">,
  gifts: readonly Pick<Gift, "amount" | "voided">[],
  today: string,
): PledgeStanding {
  const currency = pledge.total.currency;
  const total = cents(pledge.total.amount);
  let paid = 0n;
  for (const g of gifts) {
    if (g.voided !== true && g.amount.currency === currency) paid += cents(g.amount.amount);
  }
  const remaining = total > paid ? total - paid : 0n;
  const n = BigInt(Math.max(1, pledge.installments));
  const each = total / n;
  const first = total - each * (n - 1n);
  let dueByToday = 0n;
  let nextDueOn: string | undefined;
  for (let i = 0; i < pledge.installments; i += 1) {
    const day = addPeriods(pledge.firstDueOn, pledge.schedule, i);
    if (day <= today) dueByToday += i === 0 ? first : each;
    else {
      nextDueOn = day;
      break;
    }
  }
  const overdue = pledge.status === "open" && dueByToday > paid ? dueByToday - paid : 0n;
  return Object.freeze({
    paid: money(paid, currency),
    remaining: money(pledge.status === "cancelled" ? 0n : remaining, currency),
    overdue: money(overdue, currency),
    ...(nextDueOn !== undefined && remaining > 0n && pledge.status === "open" ? { nextDueOn } : {}),
  });
}

/** A pledge as someone without `finances.view` reads it: no total (D-338). */
export function pledgeWithoutTotal(pledge: Pledge): Omit<Pledge, "total"> {
  const copy: Record<string, unknown> = { ...pledge };
  delete copy.total;
  return Object.freeze(copy) as unknown as Omit<Pledge, "total">;
}
