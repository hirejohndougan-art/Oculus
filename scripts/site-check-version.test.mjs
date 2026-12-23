// The version the public sites trust a checked page by must follow the
// checks' code (S-551, D-761).
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ENTRIES,
  VERSION_FILE,
  checkModules,
  siteCheckVersion,
  writtenVersion,
} from "./site-check-version.mjs";

const read = (file) => readFileSync(file, "utf8");

describe("the site checks' version (S-551)", () => {
  it("is the one written: after changing a check, run npm run site-checks:version", () => {
    expect(writtenVersion()).toBe(siteCheckVersion());
  });

  it("covers every module a check loads, and not the file it is written in", () => {
    const names = [...checkModules().keys()].map((f) => basename(f));
    for (const name of [
      "site-pages.ts",
      "site-header-footer.ts",
      "builder-layout.ts",
      "builder-block-check.ts",
      "rich-text.ts",
      "check.ts",
      "oculus-widgets.ts",
      "data.ts",
      "site-menus.ts",
      "plain-data.ts",
      "site-page-parts.ts",
    ]) {
      expect(names).toContain(name);
    }
    expect(names).not.toContain(basename(VERSION_FILE));
  });

  it("changes when a rule changes anywhere in them, not when a comment does", () => {
    const before = siteCheckVersion();
    const changed = (name, from, to) => {
      const files = checkModules(ENTRIES, (file) => {
        const text = read(file);
        if (basename(file) !== name) return text;
        expect(text).toContain(from);
        return text.replace(from, to);
      });
      return siteCheckVersion(files);
    };
    expect(changed("site-page-parts.ts", "MAX_PAGE_BLOCKS = 50", "MAX_PAGE_BLOCKS = 49")).not.toBe(
      before,
    );
    expect(changed("rich-text.ts", "export function", "// A note.\nexport function")).toBe(before);
  });
});
