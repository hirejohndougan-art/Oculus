import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAX_PATH_SITE_NAME,
  RESERVED_PATH_SITE_NAMES,
  isPathSiteNameShape,
  pathSiteNameIssue,
  suggestPathSiteName,
} from "./site-path-names.js";

describe("a site's public path name (S-197, D-283)", () => {
  it("takes lower-case letters and digits joined by single hyphens, at most 40", () => {
    for (const ok of ["library", "dpl", "dickinson-public-library", "a1", "x".repeat(40)]) {
      expect([ok, pathSiteNameIssue(ok, ["publicPath"])]).toEqual([ok, undefined]);
    }
    for (const bad of [
      "",
      "Library",
      "-library",
      "library-",
      "lib--rary",
      "lib rary",
      "lib/rary",
      "../admin",
      "library%2f",
      "x".repeat(41),
      "bibliothèque",
      12,
      null,
    ]) {
      expect([bad, pathSiteNameIssue(bad, ["publicPath"])?.code]).toEqual([
        bad,
        "invalid_public_path",
      ]);
    }
  });

  it("refuses the names the admin and the server use", () => {
    for (const reserved of ["api", "assets", "settings", "sites", "health", "templates", "oai"]) {
      expect(pathSiteNameIssue(reserved, ["publicPath"])?.code).toBe("reserved_public_path");
    }
  });

  it("keeps every first segment of the admin's routes from sites", () => {
    const app = readFileSync(new URL("../../admin/src/App.tsx", import.meta.url), "utf8");
    const segments = new Set<string>();
    for (const match of app.matchAll(/path: "\/?([a-z0-9-]+)/g)) {
      if (match[1] !== undefined) segments.add(match[1]);
    }
    expect(segments.size).toBeGreaterThan(10);
    const open = [...segments].filter(
      (s) => isPathSiteNameShape(s) && !RESERVED_PATH_SITE_NAMES.has(s),
    );
    expect(open).toEqual([]);
  });

  it("suggests one from the site's name", () => {
    expect(suggestPathSiteName("Dickinson Public Library")).toBe("dickinson-public-library");
    expect(suggestPathSiteName("  Café & Museum, 1920s!  ")).toBe("cafe-and-museum-1920s");
    expect(suggestPathSiteName("DHS Archives")).toBe("dhs-archives");
    expect(suggestPathSiteName("???")).toBeUndefined();
    const long = suggestPathSiteName(
      "The Very Long Name of an Invented Historical Society Reading Room",
    );
    expect(long).toBe("the-very-long-name-of-an-invented");
    expect((long ?? "").length).toBeLessThanOrEqual(MAX_PATH_SITE_NAME);
  });

  it("never suggests a reserved or taken name", () => {
    expect(suggestPathSiteName("Settings")).toBe("settings-2");
    const taken = new Set(["library", "library-2"]);
    expect(suggestPathSiteName("Library", (n) => taken.has(n))).toBe("library-3");
    const full = "x".repeat(40);
    expect(suggestPathSiteName(full, (n) => n === full)).toBe(`${"x".repeat(38)}-2`);
  });
});
