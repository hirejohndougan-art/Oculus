// The NAGPRA mark (T-171b1, D-602): its categories and checks, and the
// NAGPRA permissions held by no built-in role. Everything here is invented.
import { describe, expect, it } from "vitest";
import {
  NAGPRA_PERMISSIONS,
  ROLE_PERMISSIONS,
  newOrganizationId,
  validateCustomRole,
} from "./index.js";
import {
  NAGPRA_CATEGORIES,
  NAGPRA_CONSENT_USES,
  consentAllows,
  validateConsentWithdrawal,
  validateNagpraConsent,
  validateNagpraMark,
} from "./nagpra.js";

const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("validateNagpraMark", () => {
  it("takes a category with an optional note and handling, trimmed", () => {
    expect(NAGPRA_CATEGORIES).toHaveLength(6);
    const r = validateNagpraMark({ category: "human_remains", handling: "  Keep\r\ncovered. " });
    expect(r).toEqual({
      ok: true,
      value: { category: "human_remains", note: "", handling: "Keep\ncovered." },
    });
  });

  it("refuses an unknown category, field, control characters and long text", () => {
    expect(codes(validateNagpraMark({ category: "pottery" }))).toEqual(["invalid_category"]);
    expect(codes(validateNagpraMark({ category: "undetermined", x: 1 }))).toEqual([
      "unknown_field",
    ]);
    expect(codes(validateNagpraMark({ category: "undetermined", note: "a\u0007" }))).toEqual([
      "invalid_text",
    ]);
    expect(
      codes(validateNagpraMark({ category: "undetermined", handling: "x".repeat(4001) })),
    ).toEqual(["too_long"]);
    expect(codes(validateNagpraMark(null))).toEqual(["invalid_mark"]);
  });
});

describe("the NAGPRA permissions", () => {
  it("are held by no built-in role", () => {
    for (const permissions of Object.values(ROLE_PERMISSIONS)) {
      expect(permissions.some((p) => NAGPRA_PERMISSIONS.has(p))).toBe(false);
    }
  });

  it("are a custom role's, editing only with seeing", () => {
    const role = (permissions: string[]) =>
      validateCustomRole({
        organizationId: newOrganizationId(),
        key: "nagpra_officer",
        label: "NAGPRA officer",
        permissions,
      });
    expect(role(["records.view", "nagpra.view", "nagpra.edit"]).ok).toBe(true);
    expect(codes(role(["records.view", "nagpra.edit"]))).toEqual(["view_permission_required"]);
  });
});

describe("NAGPRA consents (T-171b2)", () => {
  const base = {
    parties: [" Invented Nation ", "Invented Descendant"],
    givenOn: "2026-01-10",
    uses: ["research", "exhibition"],
  };

  it("takes parties, a day, uses in a fixed order, conditions and an end", () => {
    expect(NAGPRA_CONSENT_USES).toEqual([
      "exhibition",
      "loan",
      "access",
      "research",
      "photography",
    ]);
    expect(validateNagpraConsent({ ...base, endsOn: "2026-12-31" })).toEqual({
      ok: true,
      value: {
        parties: ["Invented Nation", "Invented Descendant"],
        givenOn: "2026-01-10",
        uses: ["exhibition", "research"],
        conditions: "",
        endsOn: "2026-12-31",
      },
    });
  });

  it("refuses what isn't a consent", () => {
    expect(codes(validateNagpraConsent([]))).toEqual(["invalid_consent"]);
    expect(codes(validateNagpraConsent({ ...base, x: 1 }))).toEqual(["unknown_field"]);
    expect(codes(validateNagpraConsent({ ...base, parties: [] }))).toEqual(["invalid_parties"]);
    expect(codes(validateNagpraConsent({ ...base, parties: ["a", "A"] }))).toEqual(["duplicate"]);
    expect(codes(validateNagpraConsent({ ...base, parties: ["a\nb"] }))).toEqual(["invalid_text"]);
    expect(codes(validateNagpraConsent({ ...base, parties: [""] }))).toEqual(["empty"]);
    expect(codes(validateNagpraConsent({ ...base, parties: [null] }))).toEqual(["invalid_text"]);
    expect(codes(validateNagpraConsent({ ...base, givenOn: "2026-02-29" }))).toEqual([
      "invalid_day",
    ]);
    expect(codes(validateNagpraConsent({ ...base, uses: [] }))).toEqual(["invalid_uses"]);
    expect(codes(validateNagpraConsent({ ...base, endsOn: "2026-01-09" }))).toEqual([
      "ends_before_given",
    ]);
    expect(codes(validateNagpraConsent({ ...base, conditions: "x".repeat(4001) }))).toEqual([
      "too_long",
    ]);
    expect(codes(validateConsentWithdrawal({ reason: "  " }))).toEqual(["empty"]);
    expect(codes(validateConsentWithdrawal({ reason: "ok", x: 1 }))).toEqual(["invalid_request"]);
    expect(validateConsentWithdrawal({ reason: " Asked. " })).toEqual({
      ok: true,
      value: { reason: "Asked." },
    });
  });

  it("allows a use only while given, not ended and not withdrawn", () => {
    const c = {
      givenOn: "2026-01-10",
      endsOn: "2026-03-01",
      uses: ["exhibition"],
      withdrawnAt: null,
    };
    expect(consentAllows(c, "exhibition", "2026-01-10")).toBe(true);
    expect(consentAllows(c, "exhibition", "2026-03-01")).toBe(true);
    expect(consentAllows(c, "exhibition", "2026-03-02")).toBe(false);
    expect(consentAllows(c, "exhibition", "2026-01-09")).toBe(false);
    expect(consentAllows(c, "loan", "2026-02-01")).toBe(false);
    expect(
      consentAllows({ ...c, withdrawnAt: "2026-02-01T00:00:00.000Z" }, "exhibition", "2026-02-01"),
    ).toBe(false);
    expect(consentAllows({ ...c, endsOn: null }, "exhibition", "2099-01-01")).toBe(true);
  });
});
