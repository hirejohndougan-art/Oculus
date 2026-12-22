// S-268 part b: after an update the always-running app starts again from its
// one-file bundle when that bundle is current, and from always-on.js otherwise.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { alwaysOnRestartScript } from "./always-on.js";

let dist: string;
beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), "oculus-always-on-bundle-"));
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, "always-on.js"), "// plain\n");
  const when = new Date("2026-12-01T00:00:00Z");
  utimesSync(join(dist, "always-on.js"), when, when);
});
afterEach(() => {
  rmSync(dist, { recursive: true, force: true });
});

function bundle(at: string): void {
  writeFileSync(join(dist, "always-on.bundle.js"), "// bundle\n");
  utimesSync(join(dist, "always-on.bundle.js"), new Date(at), new Date(at));
}

describe("alwaysOnRestartScript", () => {
  it("starts always-on.js when there is no bundle", () => {
    expect(alwaysOnRestartScript(dist, {})).toBe(join(dist, "always-on.js"));
  });

  it("starts the bundle when it is no older than always-on.js", () => {
    bundle("2026-12-01T00:00:00Z");
    expect(alwaysOnRestartScript(dist, {})).toBe(join(dist, "always-on.bundle.js"));
    bundle("2026-12-02T00:00:00Z");
    expect(alwaysOnRestartScript(dist, {})).toBe(join(dist, "always-on.bundle.js"));
  });

  it("leaves a bundle from an older build alone", () => {
    bundle("2026-11-30T00:00:00Z");
    expect(alwaysOnRestartScript(dist, {})).toBe(join(dist, "always-on.js"));
  });

  it("is turned off by OCULUS_ALWAYS_ON_BUNDLE=off", () => {
    bundle("2026-12-02T00:00:00Z");
    expect(alwaysOnRestartScript(dist, { OCULUS_ALWAYS_ON_BUNDLE: " OFF " })).toBe(
      join(dist, "always-on.js"),
    );
  });

  it("never follows a link in the bundle's place", () => {
    writeFileSync(join(dist, "elsewhere.js"), "// elsewhere\n");
    symlinkSync(join(dist, "elsewhere.js"), join(dist, "always-on.bundle.js"));
    expect(alwaysOnRestartScript(dist, {})).toBe(join(dist, "always-on.js"));
  });

  it("starts always-on.js when always-on.js itself is missing too", () => {
    rmSync(join(dist, "always-on.js"));
    bundle("2026-12-02T00:00:00Z");
    expect(alwaysOnRestartScript(dist, {})).toBe(join(dist, "always-on.js"));
  });
});
