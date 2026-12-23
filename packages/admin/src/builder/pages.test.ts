import { describe, expect, it } from "vitest";
import { validateBlueprint, validateSiteHeaderFooter } from "@oculus/core/site-checks";
import { EMPTY_BUILT, asBuilt, builtFromBlocks } from "./pages";

const kinds = (page: unknown) =>
  [...JSON.stringify(page).matchAll(/"widgetType":"([\w-]+)"/g)].map((m) => m[1]);

describe("what the page builder opens", () => {
  it("is a page as it was saved there, untouched", () => {
    const saved = { v: 1, elements: [] } as const;
    expect(asBuilt({ blueprint: saved, blocks: [] })).toBe(saved);
  });

  it("is a simple page's blocks as widgets, in order, that a save accepts", () => {
    const page = builtFromBlocks([
      { type: "heading", level: 2, text: "Hours" },
      { type: "text", paragraphs: ["Open daily."] },
      { type: "search" },
      { type: "links", items: [{ label: "Home", link: { type: "home" } }] },
    ]);
    expect(kinds(page)).toEqual(["heading", "text-editor", "site-search", "text-editor"]);
    const read = validateBlueprint(page);
    expect(read.ok ? [] : read.issues).toEqual([]);
    expect(builtFromBlocks([])).toBe(EMPTY_BUILT);
  });

  it("starts a header with the logo and menu the site shows, a footer with its menu last", () => {
    const words = [{ type: "text", paragraphs: ["Since 1909"] }];
    const header = asBuilt({ blocks: words }, "header");
    const footer = asBuilt({ blocks: words }, "footer");
    expect(kinds(header)).toEqual(["site-logo", "nav-menu", "text-editor"]);
    expect(kinds(footer)).toEqual(["text-editor", "nav-menu"]);
    expect(kinds(asBuilt({ blocks: [] }, "header"))).toEqual(["site-logo", "nav-menu"]);
    const read = validateSiteHeaderFooter({
      header: { blocks: [], blueprint: header },
      footer: { blocks: [], blueprint: footer },
    });
    expect(read.ok ? [] : read.issues).toEqual([]);
    const ids = [...JSON.stringify([header, footer]).matchAll(/"id":"(\w+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
