// Emailed two-step codes and the two-step rule (T-104a, D-215).
import { describe, expect, it } from "vitest";
import {
  EMAIL_CODE_DIGITS,
  EMAIL_CODE_SECONDS,
  maskEmailAddress,
  newEmailCode,
} from "./email-code.js";
import {
  allowedSecondStepMethods,
  secondStepMethodsOf,
  validateSystemSettings,
} from "./system-settings.js";
import { normalizeTotpCode } from "./totp.js";

describe("emailed codes", () => {
  it("are 6 digits that the code input takes as typed", () => {
    for (let i = 0; i < 200; i++) {
      const code = newEmailCode();
      expect(code).toMatch(/^[0-9]{6}$/);
      expect(normalizeTotpCode(code)).toBe(code);
    }
    expect(EMAIL_CODE_DIGITS).toBe(6);
    expect(EMAIL_CODE_SECONDS).toBe(600);
  });

  it("are spread over every value, leading zeros kept", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) seen.add(newEmailCode().charAt(0));
    expect(seen.size).toBe(10);
  });

  it("show the address masked: first character, then the domain", () => {
    expect(maskEmailAddress("jane.doe@example.org")).toBe("j•••@example.org");
    expect(maskEmailAddress("x@example.org")).toBe("x•••@example.org");
    expect(maskEmailAddress("no-at-sign")).toBe("•••");
    expect(maskEmailAddress("@example.org")).toBe("•••");
  });
});

describe("the two-step rule", () => {
  const base = { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720 };

  it("is either by default, and takes only the three values (no off)", () => {
    const plain = validateSystemSettings(base);
    expect(plain.ok && secondStepMethodsOf(plain.value)).toBe("either");
    for (const value of ["authenticator", "email", "either"] as const) {
      const r = validateSystemSettings({ ...base, secondStepMethods: value });
      expect(r.ok && secondStepMethodsOf(r.value)).toBe(value);
    }
    for (const value of ["off", "none", "", null, 1, ["email"], "EMAIL"]) {
      const r = validateSystemSettings({ ...base, secondStepMethods: value });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.issues[0]?.path).toEqual(["secondStepMethods"]);
    }
  });

  it("never leaves no method: emailed codes need mail, and an authenticator stands in without it", () => {
    expect(allowedSecondStepMethods("either", true)).toEqual(["authenticator", "email"]);
    expect(allowedSecondStepMethods("either", false)).toEqual(["authenticator"]);
    expect(allowedSecondStepMethods("authenticator", true)).toEqual(["authenticator"]);
    expect(allowedSecondStepMethods("authenticator", false)).toEqual(["authenticator"]);
    expect(allowedSecondStepMethods("email", true)).toEqual(["email"]);
    expect(allowedSecondStepMethods("email", false)).toEqual(["authenticator"]);
  });
});
