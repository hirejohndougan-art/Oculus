// The public sites' bundled fonts (T-081b): the table, the files and their
// FONTS.json agree, every font a theme may name is either bundled or the
// reader's own, and the stylesheet's rules name only bundled files.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STARTER_THEMES, THEME_FONTS } from "@oculus/core";
import {
  BUNDLED_FONTS,
  DEFAULT_FONTS_DIR,
  FONT_FILE_NAMES,
  fontFaces,
  fontFileName,
  fontStack,
  loadPublicFonts,
} from "./public-fonts.js";

interface FontsJson {
  readonly files: Record<
    string,
    { family: string; weight: number; license: string; licenseFile: string; sha256: string }
  >;
}
const listed = (
  JSON.parse(readFileSync(join(DEFAULT_FONTS_DIR, "FONTS.json"), "utf8")) as FontsJson
).files;

describe("the bundled fonts", () => {
  it("cover every font a theme may name that isn't the reader's own", () => {
    const bundled = Object.keys(BUNDLED_FONTS);
    expect(new Set([...bundled, "system-sans", "system-serif", "system-mono"])).toEqual(
      new Set(THEME_FONTS),
    );
    for (const font of THEME_FONTS)
      expect(fontStack(font)).toMatch(/(sans-serif|serif|monospace)$/);
  });

  it("are exactly the files FONTS.json lists, with their family, weight, license and hash", () => {
    expect(new Set(Object.keys(listed))).toEqual(new Set(FONT_FILE_NAMES));
    for (const [font, info] of Object.entries(BUNDLED_FONTS)) {
      for (const weight of info.weights) {
        const name = fontFileName(font as keyof typeof BUNDLED_FONTS, weight);
        const entry = listed[name];
        expect(entry).toMatchObject({ family: info.family, weight, license: "OFL-1.1" });
        const bytes = readFileSync(join(DEFAULT_FONTS_DIR, name));
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry?.sha256);
        expect(readFileSync(join(DEFAULT_FONTS_DIR, entry?.licenseFile ?? "x"), "utf8")).toContain(
          "SIL OPEN FONT LICENSE Version 1.1",
        );
      }
    }
  });

  it("are read into memory by name only, leaving out what's missing", () => {
    const all = loadPublicFonts();
    expect([...all.keys()].sort()).toEqual([...FONT_FILE_NAMES].sort());
    const dir = mkdtempSync(join(tmpdir(), "oculus-t081b-"));
    try {
      writeFileSync(join(dir, "inter-latin-400-normal.woff2"), "wOF2");
      writeFileSync(join(dir, "other.woff2"), "wOF2");
      const some = loadPublicFonts(dir);
      expect([...some.keys()]).toEqual(["inter-latin-400-normal.woff2"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("are what the starters name: each starter's fonts are bundled or the reader's own", () => {
    for (const theme of STARTER_THEMES) {
      for (const font of Object.values(theme.fonts)) {
        expect(THEME_FONTS).toContain(font);
        expect(fontFaces([font]).length > 0 || font.startsWith("system-")).toBe(true);
      }
    }
  });

  it("declare each font once, for its bundled weights only", () => {
    expect(fontFaces(["inter", "inter", "system-mono"])).toHaveLength(3);
    expect(fontFaces(["system-sans", "system-serif", "system-mono"])).toEqual([]);
    for (const rule of fontFaces(Object.keys(BUNDLED_FONTS) as (keyof typeof BUNDLED_FONTS)[])) {
      const file = /url\("\/site\/fonts\/([^"]+)"\)/.exec(rule)?.[1];
      expect(FONT_FILE_NAMES).toContain(file);
    }
  });
});
