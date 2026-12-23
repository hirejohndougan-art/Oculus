// The format-risk registry's starting list (S-590): every PUID the built-in
// table classes is in it once, with the same class and a reason; formats
// with no PUID go by media type; a format it doesn't hold still gets a reason.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EN_ADMIN } from "./catalogs/en-admin.js";
import { PUID_RISKS } from "./file-formats.js";
import {
  FORMAT_REASONS,
  FORMAT_REGISTRY,
  formatReason,
  isFormatKey,
  isMarkableRisk,
} from "./format-registry.js";

describe("the format-risk registry (S-590)", () => {
  it("holds every PUID the built-in table classes, once, with its class", () => {
    const numbered = FORMAT_REGISTRY.filter((f) => f.puid !== null);
    expect(numbered.map((f) => f.key).sort()).toEqual(Object.keys(PUID_RISKS).sort());
    for (const f of numbered) expect(f.risk).toBe(PUID_RISKS[f.key]);
    expect(new Set(FORMAT_REGISTRY.map((f) => f.key)).size).toBe(FORMAT_REGISTRY.length);
    for (const f of FORMAT_REGISTRY) expect(isFormatKey(f.key)).toBe(true);
  });

  it("names every format as the identifier does, so a file and its line read the same", () => {
    const source = readFileSync(new URL("./file-formats.ts", import.meta.url), "utf8");
    for (const f of FORMAT_REGISTRY) {
      const name = /^Acrobat PDF [0-9.]+ - /.test(f.name) ? "- Portable Document Format" : f.name;
      expect(source).toContain(name);
    }
    // Every format the identifier names without a PUID, by its name.
    const unnumbered = [...source.matchAll(/format\(null, "([^"]+)"/g)].map((m) => m[1]);
    const listed = FORMAT_REGISTRY.filter((f) => f.puid === null).map((f) => f.name);
    expect(unnumbered.filter((n) => !listed.includes(n ?? ""))).toEqual([]);
  });

  it("puts every reason in words", () => {
    for (const reason of FORMAT_REASONS) {
      expect(EN_ADMIN).toHaveProperty([`preservation.registry.reason.${reason}`]);
    }
  });

  it("says why for a format it doesn't hold", () => {
    expect(formatReason("fmt/353", "preferred")).toBe("open_standard");
    expect(formatReason("fmt/155", "preferred")).toBe("same_kind");
    expect(formatReason("fmt/40", "at_risk")).toBe("not_listed");
  });

  it("takes only PUIDs and media types as keys, and never marks a format unidentified", () => {
    for (const bad of ["", "fmt/", "GIF", "image", "a b/c", 4, null]) {
      expect(isFormatKey(bad)).toBe(false);
    }
    expect(isMarkableRisk("unidentified")).toBe(false);
    expect(isMarkableRisk("at_risk")).toBe(true);
  });
});
