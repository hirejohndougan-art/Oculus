/**
 * Gifts, funds and campaigns through the service (T-142c, D-338; core:
 * gifts.ts; db: gifts.ts). Loaded when first used (D-273).
 *
 * **Who.** Funds and campaigns are the organization's definitions: anyone
 * holding `donors.view` for the whole catalog somewhere reads them; system
 * managers and people holding `finances.edit` for the whole catalog
 * somewhere make and change them. A campaign's goal is left out without
 * `finances.view` for the whole catalog somewhere; the totals of a fund or
 * campaign (the sum of every gift to it, across the organization) only for
 * people who hold `finances.view` on every site (or system managers), since a
 * total adds up gifts from givers they may not see.
 *
 * An agent's gifts are read with `donors.view` where the person's donor
 * sites reach the agent (S-059a's rule, `reaches`), and their amounts only
 * where `finances.view` reaches it too. Saving one takes both `donors.edit`
 * and `finances.edit` reaching the agent. Out of reach, another
 * organization's, a record that isn't an agent and a missing one answer
 * alike (`unknown_member` when listing, `unknown_agent` when saving,
 * `unknown_gift` for a gift).
 *
 * A new gift names an offered (not retired) fund and campaign; a saved one
 * may keep the retired ones it has. Its giver never changes. Gifts are never
 * deleted: one recorded in error is voided, and counted in no total.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  MAX_GIFT_CAMPAIGNS,
  MAX_GIFT_FUNDS,
  campaignWithoutGoal,
  giftWithoutAmount,
  isGiftId,
  isLevelKey,
  issue,
  newGiftId,
  validateGift,
  validateGiftCampaign,
  validateGiftFund,
  type Access,
  type Gift,
  type GiftCampaign,
  type GiftDesignationKind,
  type GiftFund,
  type Money,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  countGiftDesignations,
  designationTotals,
  insertGift,
  lockGiftDesignations,
  readGift,
  readGiftDesignations,
  readGiftHistory,
  readGifts,
  saveGiftDesignation,
  updateGift,
  type StoredGift,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { donorSites, holdsDonorPermission } from "./accessions.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { reaches } from "./memberships.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A fund or campaign as staff see it. */
export interface GiftDesignationView {
  readonly designation: GiftFund | GiftCampaign;
  readonly version: number;
  readonly updatedAt: string;
  /** The gifts to it (not voided), by currency: only for those who may see every amount. */
  readonly totals?: readonly Money[];
  readonly gifts?: number;
}

/** A gift as staff see it: the amount only for those who may see it. */
export interface GiftView {
  readonly gift: Gift | Omit<Gift, "amount">;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface GiftVersion {
  readonly version: number;
  readonly gift: Gift | Omit<Gift, "amount">;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface GiftOperations {
  /** The organization's funds or campaigns, by key. */
  listGiftDesignations(
    context: unknown,
    kind: unknown,
  ): Promise<ServiceResult<readonly GiftDesignationView[]>>;
  /** Makes (`expectedVersion` 0) or changes a fund or campaign. */
  saveGiftDesignation(
    context: unknown,
    kind: unknown,
    key: unknown,
    designation: unknown,
    options?: unknown,
  ): Promise<ServiceResult<GiftDesignationView>>;
  /** An agent's gifts, newest received first. */
  listGifts(context: unknown, agentId: unknown): Promise<ServiceResult<readonly GiftView[]>>;
  /** Makes (`giftId` null, `expectedVersion` 0) or changes a gift. */
  saveGift(
    context: unknown,
    giftId: unknown,
    gift: unknown,
    options?: unknown,
  ): Promise<ServiceResult<GiftView>>;
  giftHistory(context: unknown, giftId: unknown): Promise<ServiceResult<readonly GiftVersion[]>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_GIFT = (): Refusal =>
  refusal(["giftId"], "unknown_gift", "There is no such gift here.");
const UNKNOWN_AGENT = (): Refusal =>
  refusal(["gift", "agentId"], "unknown_agent", "A gift belongs to an agent record you can see.");
const BAD_VERSION = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you edited (a whole number; 0 for a new one) as expectedVersion.",
  );

const FUND_INPUT_KEYS = ["label", "description", "retired"] as const;
const CAMPAIGN_INPUT_KEYS = [
  "label",
  "description",
  "startsOn",
  "endsOn",
  "goal",
  "retired",
] as const;
const GIFT_INPUT_KEYS = [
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

function expectedOf(options: unknown): number | undefined {
  const value = own(options, "expectedVersion");
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function isKind(value: unknown): value is GiftDesignationKind {
  return value === "fund" || value === "campaign";
}

const BAD_KIND = (): Refusal => refusal(["kind"], "invalid_kind", 'kind is "fund" or "campaign".');

export function giftOperations(run: Runner): GiftOperations {
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: string } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  function designationView(
    stored: { definition: unknown; version: number; updatedAt: string },
    kind: GiftDesignationKind,
    amounts: boolean,
    totals?: { totals: readonly Money[]; gifts: number },
  ): GiftDesignationView {
    const definition =
      kind === "campaign" && !amounts
        ? campaignWithoutGoal(stored.definition as GiftCampaign)
        : (stored.definition as GiftFund | GiftCampaign);
    return Object.freeze({
      designation: definition,
      version: stored.version,
      updatedAt: stored.updatedAt,
      ...(totals === undefined ? {} : { totals: totals.totals, gifts: totals.gifts }),
    });
  }

  function giftView(stored: StoredGift, amounts: boolean): GiftView {
    const gift = stored.definition as Gift;
    return Object.freeze({
      gift: amounts ? gift : giftWithoutAmount(gift),
      version: stored.version,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
    });
  }

  return {
    async listGiftDesignations(context, kind) {
      return run("listGiftDesignations", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsDonorPermission(may.access, "donors.view")) return NOT_PERMITTED();
        if (!isKind(kind)) return BAD_KIND();
        const amounts = holdsDonorPermission(may.access, "finances.view");
        const everyAmount = donorSites(may.access, "finances.view") === "all";
        const limit = kind === "fund" ? MAX_GIFT_FUNDS : MAX_GIFT_CAMPAIGNS;
        const rows = await readGiftDesignations(tx, who.organizationId, kind, limit);
        const totals = everyAmount
          ? await designationTotals(tx, who.organizationId, kind)
          : undefined;
        const views = rows.map((row) =>
          designationView(
            row,
            kind,
            amounts,
            totals === undefined
              ? undefined
              : (totals.get((row.definition as GiftFund).key) ?? { totals: [], gifts: 0 }),
          ),
        );
        return { ok: true, value: Object.freeze(views) };
      });
    },

    async saveGiftDesignation(context, kind, key, input, options) {
      return run("saveGiftDesignation", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsDonorPermission(may.access, "finances.edit")) return NOT_PERMITTED();
        if (!isKind(kind)) return BAD_KIND();
        const expected = expectedOf(options);
        if (expected === undefined) return BAD_VERSION();
        if (!isLevelKey(key)) {
          return refusal(
            ["key"],
            "invalid_key",
            "A key is 1 to 40 lower case letters, digits and underscores, starting with a letter.",
          );
        }
        const keys = kind === "fund" ? FUND_INPUT_KEYS : CAMPAIGN_INPUT_KEYS;
        if (!hasOnly(input, keys)) {
          return refusal([kind], "invalid_request", `A ${kind} is ${keys.join(", ")}.`);
        }
        const candidate: Record<string, unknown> = { organizationId: who.organizationId, key };
        for (const k of keys) {
          const value = own(input, k);
          if (value !== undefined) candidate[k] = value;
        }
        const checked =
          kind === "fund" ? validateGiftFund(candidate) : validateGiftCampaign(candidate);
        if (!checked.ok) return checked;
        if (expected === 0) {
          await lockGiftDesignations(tx, who.organizationId);
          const limit = kind === "fund" ? MAX_GIFT_FUNDS : MAX_GIFT_CAMPAIGNS;
          if ((await countGiftDesignations(tx, who.organizationId, kind)) >= limit) {
            return refusal(
              ["key"],
              "too_many",
              `An organization keeps at most ${String(limit)} of these: retire one and change it instead.`,
            );
          }
        }
        const saved = await saveGiftDesignation(tx, kind, checked.value, may.userId, expected);
        if (!saved.ok) {
          return refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            expected === 0
              ? "There is already one with this key. Read the list again."
              : "It was changed by someone else since you opened it. Read it again.",
          );
        }
        return { ok: true, value: designationView(saved.value, kind, true) };
      });
    },

    async listGifts(context, agentId) {
      return run("listGifts", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsDonorPermission(may.access, "donors.view")) return NOT_PERMITTED();
        if (!(await reaches(tx, who.organizationId, may.access, "donors.view", agentId))) {
          return refusal(["agentId"], "unknown_member", "There is no such agent here.");
        }
        const amounts = await reaches(tx, who.organizationId, may.access, "finances.view", agentId);
        const rows = await readGifts(tx, who.organizationId, agentId as RecordId);
        return { ok: true, value: Object.freeze(rows.map((r) => giftView(r, amounts))) };
      });
    },

    async saveGift(context, giftId, input, options) {
      return run("saveGift", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (
          !holdsDonorPermission(may.access, "donors.edit") ||
          !holdsDonorPermission(may.access, "finances.edit")
        ) {
          return NOT_PERMITTED();
        }
        const expected = expectedOf(options);
        if (expected === undefined) return BAD_VERSION();
        if (!hasOnly(input, GIFT_INPUT_KEYS)) {
          return refusal(["gift"], "invalid_request", `A gift is ${GIFT_INPUT_KEYS.join(", ")}.`);
        }
        const making = giftId === null;
        if (making !== (expected === 0)) return BAD_VERSION();
        const within = async (agent: unknown) =>
          (await reaches(tx, who.organizationId, may.access, "donors.edit", agent)) &&
          (await reaches(tx, who.organizationId, may.access, "finances.edit", agent));
        let before: Gift | undefined;
        if (!making) {
          if (typeof giftId !== "string" || !isGiftId(giftId)) return UNKNOWN_GIFT();
          const row = await readGift(tx, who.organizationId, giftId);
          if (row === undefined) return UNKNOWN_GIFT();
          before = row.definition as Gift;
          if (!(await within(before.agentId))) return UNKNOWN_GIFT();
          if (own(input, "agentId") !== before.agentId) {
            return refusal(
              ["gift", "agentId"],
              "giver_changed",
              "A gift's giver never changes: void it and record a new one instead.",
            );
          }
        }
        if (!(await within(own(input, "agentId")))) return UNKNOWN_AGENT();
        // A voided gift stays voided, its amount as it was (D-338): only its
        // note and acknowledgement may still change.
        if (
          before?.voided === true &&
          (own(input, "voided") !== true ||
            own(own(input, "amount"), "amount") !== before.amount.amount ||
            own(own(input, "amount"), "currency") !== before.amount.currency)
        ) {
          return refusal(
            ["gift", "voided"],
            "voided_gift",
            "A voided gift stays voided with its amount: record a new gift instead.",
          );
        }
        const candidate: Record<string, unknown> = {
          id: making ? newGiftId() : giftId,
          organizationId: who.organizationId,
        };
        for (const k of GIFT_INPUT_KEYS) {
          const value = own(input, k);
          if (value !== undefined) candidate[k] = value;
        }
        const checked = validateGift(candidate);
        if (!checked.ok) return checked;
        for (const kind of ["fund", "campaign"] as const) {
          const key = kind === "fund" ? checked.value.fundKey : checked.value.campaignKey;
          if (key === undefined) continue;
          const kept =
            before !== undefined && (kind === "fund" ? before.fundKey : before.campaignKey) === key;
          const rows = await readGiftDesignations(
            tx,
            who.organizationId,
            kind,
            kind === "fund" ? MAX_GIFT_FUNDS : MAX_GIFT_CAMPAIGNS,
          );
          const found = rows.map((r) => r.definition as GiftFund).find((d) => d.key === key);
          if (found === undefined || (found.retired === true && !kept)) {
            return refusal(
              ["gift", kind === "fund" ? "fundKey" : "campaignKey"],
              kind === "fund" ? "unknown_fund" : "unknown_campaign",
              `Choose one of the ${kind}s your organization offers.`,
            );
          }
        }
        const saved = making
          ? await insertGift(tx, checked.value, may.userId)
          : await updateGift(tx, checked.value, may.userId, expected);
        if (!saved.ok) {
          return saved.code === "missing_agent"
            ? UNKNOWN_AGENT()
            : saved.code === "missing_designation"
              ? refusal(
                  ["gift"],
                  "unknown_fund",
                  "Choose one of the funds and campaigns your organization offers.",
                )
              : refusal(
                  ["options", "expectedVersion"],
                  "version_conflict",
                  "The gift was changed by someone else since you opened it. Read it again.",
                );
        }
        return { ok: true, value: giftView(saved.value, true) };
      });
    },

    async giftHistory(context, giftId) {
      return run("giftHistory", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsDonorPermission(may.access, "donors.view")) return NOT_PERMITTED();
        if (typeof giftId !== "string" || !isGiftId(giftId)) return UNKNOWN_GIFT();
        const row = await readGift(tx, who.organizationId, giftId);
        if (row === undefined) return UNKNOWN_GIFT();
        const agentId = (row.definition as Gift).agentId;
        if (!(await reaches(tx, who.organizationId, may.access, "donors.view", agentId))) {
          return UNKNOWN_GIFT();
        }
        const amounts = await reaches(tx, who.organizationId, may.access, "finances.view", agentId);
        const versions = await readGiftHistory(tx, who.organizationId, giftId);
        return {
          ok: true,
          value: Object.freeze(
            versions.map((v) =>
              Object.freeze({
                version: v.version,
                gift: amounts ? (v.definition as Gift) : giftWithoutAmount(v.definition as Gift),
                savedBy: v.savedBy,
                savedAt: v.savedAt,
              }),
            ),
          ),
        };
      });
    },
  };
}
