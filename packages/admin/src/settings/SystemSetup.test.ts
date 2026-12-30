// "Check my setup" (T-189, D-407): the server's facts, the host check and
// every site's public address as passed, warning or failed, with a fix.
import { describe, expect, it } from "vitest";
import { allowedMethods, contactChecks, hostChecks, signInChecks, siteChecks } from "./SystemSetup";
import { factChecks } from "./setupFacts";

const ALL_SET = {
  secretKeySet: true,
  previousSecretKeySet: false,
  publicReaderSet: true,
  mailAvailable: true,
  systemManagers: 2,
  organizationName: "Invented Society",
};

describe("factChecks", () => {
  it("passes what is set", () => {
    expect(factChecks(ALL_SET).map((c) => c.state)).toEqual(["passed", "passed", "passed"]);
  });

  it("fails a missing secret key or public reader, warns without mail or with an old key", () => {
    const checks = factChecks({
      ...ALL_SET,
      secretKeySet: false,
      publicReaderSet: false,
      mailAvailable: false,
      previousSecretKeySet: true,
    });
    expect(checks.map((c) => [c.key, c.state])).toEqual([
      ["secret-key", "failed"],
      ["public-reader", "failed"],
      ["email", "warning"],
      ["old-key", "warning"],
    ]);
    expect(checks[0]?.detail).toContain("OCULUS_SECRET_KEY");
  });
});

describe("hostChecks", () => {
  it("fails a stop, warns a warning, passes the rest, with the fix", () => {
    const base = { using: "x", detail: "y", checkedAt: "", version: "1" };
    const checks = hostChecks([
      { ...base, feature: "files", label: "Files", status: "stop", fix: "Make the folder." },
      { ...base, feature: "email", label: "Email", status: "warning" },
      { ...base, feature: "jobs", label: "Jobs", status: "fallback" },
    ]);
    expect(checks.map((c) => c.state)).toEqual(["failed", "warning", "passed"]);
    expect(checks[0]?.fix).toBe("Make the folder.");
  });
});

describe("siteChecks", () => {
  it("fails a site with no public address, with its fix", () => {
    const checks = siteChecks([
      { siteId: "a", siteName: "Archive", publicOrigin: "https://archive.example.org" },
      { siteId: "b", siteName: "Museum", publicOrigin: null },
      { siteId: "c", siteName: "Library", publicOrigin: "javascript:alert(1)" },
    ]);
    expect(checks.map((c) => c.state)).toEqual(["passed", "failed", "failed"]);
    expect(checks[0]?.detail).toContain("https://archive.example.org/");
    expect(checks[1]?.fix).toContain("System settings › Sites");
  });
});

describe("contactChecks (T-189b)", () => {
  it("warns while the address or contact email is missing, passes once kept", () => {
    expect(contactChecks(ALL_SET).map((c) => c.state)).toEqual(["warning", "warning"]);
    const kept = contactChecks({
      ...ALL_SET,
      contactAddress: "Invented Society\n1 Example Street",
      contactEmail: "info@example.test",
    });
    expect(kept.map((c) => c.state)).toEqual(["passed", "passed"]);
    expect(kept[0]?.detail).toBe("Invented Society, 1 Example Street");
  });
});

describe("signInChecks (T-189b)", () => {
  const minutes = { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720 };

  it("reads the rule as core does: older words, lists, anything else both codes", () => {
    expect(allowedMethods(undefined)).toEqual(["email", "authenticator"]);
    expect(allowedMethods("either")).toEqual(["email", "authenticator"]);
    expect(allowedMethods("email")).toEqual(["email"]);
    expect(allowedMethods(["password", "email", "nonsense"])).toEqual(["password", "email"]);
    expect(allowedMethods([])).toEqual(["email", "authenticator"]);
  });

  it("shows the current values, and warns when the password alone is allowed", () => {
    const strict = signInChecks({ ...minutes, secondStepMethods: "either" });
    expect(strict.map((c) => c.state)).toEqual(["passed", "passed", "passed"]);
    expect(strict[1]?.detail).toBe("30 minutes");
    expect(strict[2]?.detail).toBe("720 minutes");
    const loose = signInChecks({ ...minutes, secondStepMethods: ["password", "email"] });
    expect(loose[0]?.state).toBe("warning");
    expect(loose[0]?.fix).toContain("Password only");
  });
});
