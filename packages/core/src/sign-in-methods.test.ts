// The sign-in rule's allowed methods (S-309, D-342): password only, an
// emailed code and an authenticator app, as a system manager chooses; the
// older words stay readable and never allow the password alone.
import { describe, expect, it } from "vitest";
import {
  allowedSecondStepMethods,
  onlyEmailedCodes,
  passwordOnlyAllowed,
  passwordOnlyForSetUp,
  secondStepMethodsOf,
  signInMethodsOf,
  validateSystemSettings,
} from "./index.js";

const base = { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720 };

describe("the allowed sign-in methods", () => {
  it("takes a list of one to three methods, each once, kept in a fixed order", () => {
    for (const [value, stored] of [
      [["password"], ["password"]],
      [
        ["authenticator", "password"],
        ["password", "authenticator"],
      ],
      [
        ["email", "password", "authenticator"],
        ["password", "email", "authenticator"],
      ],
      [["email"], ["email"]],
    ] as const) {
      const r = validateSystemSettings({ ...base, secondStepMethods: value });
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.value.secondStepMethods).toEqual(stored);
      expect(Object.isFrozen(r.value.secondStepMethods)).toBe(true);
    }
  });

  it("refuses an empty list, unknown or repeated methods, holes, extra keys and look-alikes", () => {
    const holey: unknown[] = ["password"];
    holey.length = 2;
    const extra = Object.assign(["password"], { also: "email" });
    const proxied = new Proxy(["password"], {});
    const getter: unknown[] = [];
    Object.defineProperty(getter, "0", { get: () => "password", enumerable: true });
    for (const value of [
      [],
      ["off"],
      ["password", "password"],
      ["password", "email", "authenticator", "email"],
      ["Password"],
      [1],
      holey,
      extra,
      proxied,
      getter,
      { 0: "password", length: 1 },
      "password",
    ]) {
      const r = validateSystemSettings({ ...base, secondStepMethods: value });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.issues[0]?.path).toEqual(["secondStepMethods"]);
    }
  });

  it("reads the older words as before: none of them allows the password alone", () => {
    expect(signInMethodsOf("either")).toEqual(["email", "authenticator"]);
    expect(signInMethodsOf("authenticator")).toEqual(["authenticator"]);
    expect(signInMethodsOf("email")).toEqual(["email"]);
    for (const word of ["either", "authenticator", "email"] as const) {
      expect(passwordOnlyAllowed(word)).toBe(false);
    }
    const plain = validateSystemSettings(base);
    expect(plain.ok && passwordOnlyAllowed(secondStepMethodsOf(plain.value))).toBe(false);
  });

  it("allows the password alone only when the list says so", () => {
    expect(passwordOnlyAllowed(["password"])).toBe(true);
    expect(passwordOnlyAllowed(["password", "authenticator"])).toBe(true);
    expect(passwordOnlyAllowed(["email", "authenticator"])).toBe(false);
  });

  it("offers for set-up only the codes listed that can work, and never none without the password alone", () => {
    expect(allowedSecondStepMethods(["password"], true)).toEqual([]);
    expect(allowedSecondStepMethods(["password", "email"], true)).toEqual(["email"]);
    expect(allowedSecondStepMethods(["password", "email"], false)).toEqual([]);
    expect(allowedSecondStepMethods(["password", "authenticator"], false)).toEqual([
      "authenticator",
    ]);
    expect(allowedSecondStepMethods(["email", "authenticator"], true)).toEqual([
      "authenticator",
      "email",
    ]);
    // Without the password alone, as before: an authenticator stands in for mail.
    expect(allowedSecondStepMethods(["email"], false)).toEqual(["authenticator"]);
    expect(allowedSecondStepMethods(["email"], true)).toEqual(["email"]);
  });

  it("knows a rule of emailed codes only, in either form", () => {
    expect(onlyEmailedCodes("email")).toBe(true);
    expect(onlyEmailedCodes(["email"])).toBe(true);
    expect(onlyEmailedCodes(["password", "email"])).toBe(false);
    expect(onlyEmailedCodes("either")).toBe(false);
  });
});

describe("the password alone for a set-up whose method is unticked (S-366)", () => {
  it("lets in someone with no set-up, or whose method the rule leaves out, only with password ticked", () => {
    expect(passwordOnlyForSetUp(["password"], null)).toBe(true);
    expect(passwordOnlyForSetUp(["password"], "authenticator")).toBe(true);
    expect(passwordOnlyForSetUp(["password"], "email")).toBe(true);
    expect(passwordOnlyForSetUp(["password", "authenticator"], "authenticator")).toBe(false);
    expect(passwordOnlyForSetUp(["password", "authenticator"], "email")).toBe(true);
    expect(passwordOnlyForSetUp(["password", "email"], "email")).toBe(false);
    expect(passwordOnlyForSetUp(["password", "email"], "authenticator")).toBe(true);
    for (const rule of [
      "either",
      "authenticator",
      "email",
      ["authenticator"],
      ["email"],
    ] as const) {
      for (const setUp of [null, "authenticator", "email"] as const) {
        expect(passwordOnlyForSetUp(rule, setUp)).toBe(false);
      }
    }
  });
});
