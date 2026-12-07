// Gifts, funds and campaigns in core (T-142c, D-338): each checked whole, no
// card or account number kept, amounts and goals left out for those who may
// not see them, totals exact by currency.
import { describe, expect, it } from "vitest";
import {
  campaignWithoutGoal,
  giftWithoutAmount,
  newGiftId,
  totalsByCurrency,
  validateGift,
  validateGiftCampaign,
  validateGiftFund,
} from "./gifts.js";
import { newOrganizationId } from "./organizations.js";
import { newRecordId } from "./record-id.js";

const org = newOrganizationId();
const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("funds and campaigns", () => {
  it("take a key and a name; a campaign its days and a goal", () => {
    expect(
      codes(validateGiftFund({ organizationId: org, key: "general", label: "General" })),
    ).toEqual([]);
    const campaign = {
      organizationId: org,
      key: "roof_2026",
      label: "2026 roof appeal",
      startsOn: "2026-01-01",
      endsOn: "2026-12-31",
      goal: { amount: "50000", currency: "USD" },
    };
    expect(codes(validateGiftCampaign(campaign))).toEqual([]);
    expect(codes(validateGiftCampaign({ ...campaign, endsOn: "2025-12-31" }))).toEqual([
      "ends_before_starts",
    ]);
    expect(
      codes(validateGiftFund({ organizationId: org, key: "General", label: "x", extra: 1 })),
    ).toEqual(["unknown_property", "invalid_key"]);
    const checked = validateGiftCampaign(campaign);
    if (!checked.ok) throw new Error("invalid");
    expect(JSON.stringify(campaignWithoutGoal(checked.value))).not.toContain("50000");
  });
});

describe("gifts", () => {
  const gift = (extra: Record<string, unknown> = {}) => ({
    id: newGiftId(),
    organizationId: org,
    agentId: newRecordId(),
    receivedOn: "2026-03-01",
    amount: { amount: "100.00", currency: "USD" },
    method: "cheque",
    ...extra,
  });

  it("takes a giver, a day, an amount and how it was paid", () => {
    expect(
      codes(
        validateGift(
          gift({
            chequeNumber: "10423",
            fundKey: "general",
            acknowledgedOn: "2026-03-05",
            anonymous: true,
          }),
        ),
      ),
    ).toEqual([]);
  });

  it("refuses nothing given, a cheque number on a card gift, an account number, and days out of order", () => {
    expect(codes(validateGift(gift({ amount: { amount: "0.00", currency: "USD" } })))).toEqual([
      "zero_amount",
    ]);
    expect(codes(validateGift(gift({ method: "card", chequeNumber: "1" })))).toEqual([
      "not_a_cheque",
    ]);
    const account = validateGift(gift({ chequeNumber: "000123456789012" }));
    expect(codes(account)).toEqual(["invalid_cheque_number"]);
    expect(JSON.stringify(account)).not.toContain("000123456789012");
    expect(codes(validateGift(gift({ acknowledgedOn: "2026-02-01" })))).toEqual([
      "acknowledged_before_received",
    ]);
    expect(codes(validateGift(gift({ method: "bitcoin" })))).toEqual(["invalid_method"]);
    expect(codes(validateGift(gift({ note: "card 4111-1111-1111-1111" })))).toEqual([
      "card_number",
    ]);
    expect(codes(validateGift(gift({ voided: false })))).toEqual(["invalid_flag"]);
  });

  it("leaves the amount out for someone who may not see it", () => {
    const checked = validateGift(gift());
    if (!checked.ok) throw new Error("invalid");
    const shown = giftWithoutAmount(checked.value);
    expect("amount" in shown).toBe(false);
    expect(JSON.stringify(shown)).not.toContain("100.00");
  });
});

describe("totals", () => {
  it("adds exactly, by currency", () => {
    expect(
      totalsByCurrency([
        { amount: "0.10", currency: "USD" },
        { amount: "0.2", currency: "USD" },
        { amount: "999999999.99", currency: "USD" },
        { amount: "5", currency: "CAD" },
      ]),
    ).toEqual([
      { amount: "5.00", currency: "CAD" },
      { amount: "1000000000.29", currency: "USD" },
    ]);
    expect(totalsByCurrency([])).toEqual([]);
  });
});
