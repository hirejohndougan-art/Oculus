// A header or footer built in the page builder (T-131p, D-514): its layout
// holds the header's own widgets and the plain ones only, its links are
// found where they are, and its widgets are checked for accessibility.
import { describe, expect, it } from "vitest";
import { newRecordId } from "./record-id.js";
import { checkDesignAccessibility } from "./site-accessibility.js";
import { headerFooterLinks, validateSiteHeaderFooter } from "./site-header-footer.js";
import { EMPTY_MENUS } from "./site-menus.js";
import { EMPTY_PAGES } from "./site-pages.js";

const PAGE = newRecordId();

const layoutWith = (...widgets: Record<string, unknown>[]) => ({
  sections: [
    {
      id: "sec001",
      kind: "section",
      children: [
        {
          id: "col001",
          kind: "column",
          span: { desktop: 12 },
          children: widgets.map((w, i) => ({
            id: `wid00${String(i)}`,
            kind: "widget",
            widget: w.type,
            settings: Object.fromEntries(Object.entries(w).filter(([k]) => k !== "type")),
          })),
        },
      ],
    },
  ],
});

const codes = (input: unknown) => {
  const read = validateSiteHeaderFooter(input);
  return read.ok ? [] : read.issues.map((i) => i.code);
};

describe("a header or footer built in the page builder", () => {
  it("holds the logo, menus, a search box and the plain widgets", () => {
    const read = validateSiteHeaderFooter({
      header: {
        blocks: [],
        layout: layoutWith(
          { type: "logo" },
          { type: "menu", menu: "main" },
          { type: "sitesearch", label: "Find <it>" },
          { type: "button", label: "Visit", link: { type: "page", pageId: PAGE } },
        ),
      },
      footer: {
        blocks: [],
        layout: layoutWith({ type: "menu", menu: "footer" }, { type: "divider" }),
      },
    });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.header.layout?.sections).toHaveLength(1);
    expect(headerFooterLinks(read.value)).toEqual([
      {
        path: ["header", "layout", "sections", 0, "children", 0, "children", 3, "settings", "link"],
        link: { type: "page", pageId: PAGE },
      },
    ]);
  });

  it("refuses pictures, forms, collection blocks, unknown menus and blocks beside a layout", () => {
    expect(
      codes({ header: { blocks: [], layout: layoutWith({ type: "form", kind: "contact" }) } }),
    ).toEqual(["not_here"]);
    expect(
      codes({
        header: {
          blocks: [],
          layout: layoutWith({ type: "image", recordId: newRecordId(), description: "x" }),
        },
      }),
    ).toEqual(["not_here"]);
    expect(
      codes({
        header: {
          blocks: [],
          layout: layoutWith({ type: "items", recordId: newRecordId(), count: 3 }),
        },
      }),
    ).toEqual(["not_here"]);
    expect(
      codes({ header: { blocks: [], layout: layoutWith({ type: "menu", menu: "legal" }) } }),
    ).toEqual(["invalid_menu"]);
    expect(
      codes({
        header: {
          blocks: [{ type: "heading", level: 2, text: "x" }],
          layout: layoutWith({ type: "logo" }),
        },
      }),
    ).toEqual(["blocks_with_layout"]);
    // Pages never hold the header's own widgets.
    const sections = layoutWith({ type: "logo" }).sections;
    expect(
      codes({
        header: {
          blocks: [],
          layout: {
            sections: [...sections, ...sections, ...sections, ...sections, ...sections].map(
              (s, i) => ({
                ...s,
                id: `sec00${String(i)}`,
                children: s.children.map((c) => ({ ...c, id: `col00${String(i)}`, children: [] })),
              }),
            ),
          },
        },
      }),
    ).toEqual(["too_many_sections"]);
  });

  it("is checked for accessibility like any other widgets", () => {
    const read = validateSiteHeaderFooter({
      header: {
        blocks: [],
        layout: layoutWith({ type: "button", label: "click here", link: { type: "home" } }),
      },
      footer: { blocks: [] },
    });
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const found = checkDesignAccessibility({
      menus: EMPTY_MENUS,
      pages: EMPTY_PAGES,
      headerFooter: read.value,
    });
    expect(found.map((f) => [f.code, f.path.slice(0, 3)])).toEqual([
      ["link_text_vague", ["headerFooter", "header", "layout"]],
    ]);
  });
});
