// Membership levels and memberships in core (T-142b, D-338): each checked
// whole, no card or account number in a note, terms and renewals by the
// calendar, and dues left out for those who may not see amounts.
import { describe, expect, it } from "vitest";
import {
  dueToRenew,
  holdsLongNumber,
  levelWithoutDues,
  newMembershipId,
  termEnds,
  validateMembership,
  validateMembershipLevel,
  type MembershipLevel,
} from "./memberships.js";
import { newOrganizationId } from "./organizations.js";
import { newRecordId } from "./record-id.js";

const org = newOrganizationId();
const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("membership levels", () => {
  const level = (extra: Record<string, unknown> = {}) => ({
    organizationId: org,
    key: "family",
    label: "Family",
    ...extra,
  });

  it("takes a key, a name, optional dues and an optional length", () => {
    const checked = validateMembershipLevel(
      level({ dues: { amount: "35.00", currency: "USD" }, months: 12 }),
    );
    expect(checked.ok && Object.isFrozen(checked.value)).toBe(true);
    expect(codes(validateMembershipLevel(level({ key: "life", label: "Life member" })))).toEqual(
      [],
    );
    expect(codes(validateMembershipLevel(level({ retired: true })))).toEqual([]);
  });

  it("refuses a bad key, amount, currency, length or flag, and anything else", () => {
    expect(codes(validateMembershipLevel(level({ key: "Family" })))).toEqual(["invalid_key"]);
    expect(codes(validateMembershipLevel(level({ label: " " })))).toEqual(["required"]);
    expect(
      codes(validateMembershipLevel(level({ dues: { amount: "35.005", currency: "USD" } }))),
    ).toEqual(["invalid_amount"]);
    expect(
      codes(validateMembershipLevel(level({ dues: { amount: "-1", currency: "USD" } }))),
    ).toEqual(["invalid_amount"]);
    expect(
      codes(validateMembershipLevel(level({ dues: { amount: "1e3", currency: "usd" } }))),
    ).toEqual(["invalid_amount", "invalid_currency"]);
    expect(
      codes(validateMembershipLevel(level({ dues: { amount: "5", currency: "USD", card: "x" } }))),
    ).toEqual(["unknown_property"]);
    expect(codes(validateMembershipLevel(level({ months: 0 })))).toEqual(["invalid_months"]);
    expect(codes(validateMembershipLevel(level({ months: 1.5 })))).toEqual(["invalid_months"]);
    expect(codes(validateMembershipLevel(level({ retired: false })))).toEqual(["invalid_flag"]);
    expect(codes(validateMembershipLevel(level({ price: 5 })))).toEqual(["unknown_property"]);
  });

  it("leaves the dues out for someone who may not see amounts", () => {
    const checked = validateMembershipLevel(level({ dues: { amount: "35", currency: "USD" } }));
    if (!checked.ok) throw new Error("invalid");
    const shown = levelWithoutDues(checked.value);
    expect(shown).toEqual({ organizationId: org, key: "family", label: "Family" });
    // Not the organization's ID: it is random and can hold "35" itself (the test was flaky).
    expect(JSON.stringify({ ...shown, organizationId: "" })).not.toContain("35");
    const plain: MembershipLevel = { organizationId: org, key: "x", label: "X" };
    expect(levelWithoutDues(plain)).toBe(plain);
  });
});

describe("memberships", () => {
  const membership = (extra: Record<string, unknown> = {}) => ({
    id: newMembershipId(),
    organizationId: org,
    agentId: newRecordId(),
    levelKey: "family",
    joinedOn: "2025-03-01",
    status: "active",
    ...extra,
  });

  it("takes an agent, a level, the days and a status", () => {
    expect(
      codes(
        validateMembership(
          membership({ renewedOn: "2026-03-01", expiresOn: "2027-02-28", note: "Paid by cheque." }),
        ),
      ),
    ).toEqual([]);
  });

  it("refuses days out of order, a bad status, and a long number in the note", () => {
    expect(codes(validateMembership(membership({ renewedOn: "2025-02-01" })))).toEqual([
      "renewed_before_joined",
    ]);
    expect(codes(validateMembership(membership({ expiresOn: "2025-01-01" })))).toEqual([
      "expires_before_joined",
    ]);
    expect(
      codes(validateMembership(membership({ renewedOn: "2026-03-01", expiresOn: "2026-02-01" }))),
    ).toEqual(["expires_before_renewed"]);
    expect(codes(validateMembership(membership({ joinedOn: "2025-02-30" })))).toEqual([
      "invalid_date",
    ]);
    expect(codes(validateMembership(membership({ status: "paid" })))).toEqual(["invalid_status"]);
    const card = validateMembership(membership({ note: "Card 4111 1111 1111 1111, thanks" }));
    expect(codes(card)).toEqual(["card_number"]);
    // The refusal never repeats the number.
    expect(JSON.stringify(card)).not.toContain("4111");
    expect(codes(validateMembership(membership({ agentId: "x", levelKey: "" })))).toEqual([
      "invalid_id",
      "invalid_key",
    ]);
  });

  it("knows a card or account number however it is written, and leaves short numbers alone", () => {
    expect(holdsLongNumber("4111-1111-1111-1111")).toBe(true);
    expect(holdsLongNumber("acct 0012345678901")).toBe(true);
    expect(holdsLongNumber("4111.1111.1111")).toBe(true);
    expect(holdsLongNumber("4111,1111,1111,1111")).toBe(true);
    expect(holdsLongNumber("4111_1111_1111_1111")).toBe(true);
    expect(holdsLongNumber("4111:1111:1111")).toBe(true);
    expect(
      holdsLongNumber("\uff14\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11"),
    ).toBe(true);
    expect(holdsLongNumber("Cheque 10423, 2026-03-01")).toBe(false);
    expect(holdsLongNumber("Phone 409-555-0100")).toBe(false);
    expect(holdsLongNumber("Joined 2026-03-01, renewed 2027-03-01")).toBe(false);
  });
});

describe("terms and renewals", () => {
  it("ends a term the day before the same day months later, or at a short month's end", () => {
    expect(termEnds({ months: 12 }, "2026-03-01")).toBe("2027-02-28");
    expect(termEnds({ months: 12 }, "2024-02-29")).toBe("2025-02-27");
    expect(termEnds({ months: 1 }, "2026-01-31")).toBe("2026-02-27");
    expect(termEnds({ months: 24 }, "2026-12-15")).toBe("2028-12-14");
    expect(termEnds({}, "2026-03-01")).toBeUndefined();
    expect(termEnds({ months: 12 }, "2026-13-01")).toBeUndefined();
  });

  it("is due to renew when active and expiring within the days given", () => {
    const m = { status: "active" as const, expiresOn: "2026-12-31" };
    expect(dueToRenew(m, "2026-12-07", 30)).toBe(true);
    expect(dueToRenew(m, "2026-11-01", 30)).toBe(false);
    expect(dueToRenew({ ...m, status: "lapsed" }, "2026-12-07", 30)).toBe(false);
    expect(dueToRenew({ status: "active" }, "2026-12-07", 30)).toBe(false);
  });
});
