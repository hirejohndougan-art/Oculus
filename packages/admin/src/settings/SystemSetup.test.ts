// "Check my setup" (T-189, D-407): the server's facts, the host check and
// every site's public address as passed, warning or failed, with a fix.
import { describe, expect, it } from "vitest";
import { factChecks, hostChecks, siteChecks } from "./SystemSetup";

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
