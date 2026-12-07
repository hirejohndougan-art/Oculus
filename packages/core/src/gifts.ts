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
