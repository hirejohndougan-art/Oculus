// Drop-down menus (T-131v, D-516): one level of links under a main-menu
// item, which may be only a heading; flat menus read as before.
import { describe, expect, it } from "vitest";
import { newRecordId } from "./record-id.js";
import { checkDesignAccessibility } from "./site-accessibility.js";
import { EMPTY_HEADER_FOOTER } from "./site-header-footer.js";
import {
  MAX_MENU_SUBITEMS,
  menuItemLinks,
  menuPageIds,
  menuRecordIds,
  validateSiteMenus,
} from "./site-menus.js";
import { EMPTY_PAGES } from "./site-pages.js";

const PAGE = newRecordId();
const RECORD = newRecordId();
const search = (label: string) => ({ label, link: { type: "search", query: label } });

const codes = (input: unknown) => {
  const read = validateSiteMenus(input);
  return read.ok ? [] : read.issues.map((i) => i.code);
};

describe("drop-down menus", () => {
  it("reads a heading or a link with its links, and flat menus as before", () => {
    const read = validateSiteMenus({
      main: [
        search("Home"),
        {
          label: "About",
          children: [
            { label: "About the Archives", link: { type: "page", pageId: PAGE } },
            { label: "A lantern", link: { type: "record", recordId: RECORD } },
          ],
        },
        { label: "Visit", link: { type: "home" }, children: [search("Hours")] },
      ],
      footer: [search("Contact")],
    });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.main[1]).toEqual({
      label: "About",
      children: [
        { label: "About the Archives", link: { type: "page", pageId: PAGE } },
        { label: "A lantern", link: { type: "record", recordId: RECORD } },
      ],
    });
    expect(menuPageIds(read.value)).toEqual([PAGE]);
    expect(menuRecordIds(read.value)).toEqual([RECORD]);
    expect(menuItemLinks(read.value.main).map((l) => l.path)).toEqual([
      [0],
      [1, "children", 0],
      [1, "children", 1],
      [2],
      [2, "children", 0],
    ]);
  });

  it("refuses drop-downs in the footer, deeper levels, empty or overfull ones and headings with nothing", () => {
    expect(codes({ main: [], footer: [{ label: "x", children: [search("y")] }] })).toEqual([
      "no_sub_items",
    ]);
    expect(
      codes({ main: [{ label: "a", children: [{ label: "b", children: [search("c")] }] }] }),
    ).toEqual(["too_deep"]);
    expect(codes({ main: [{ label: "a", children: [] }] })).toEqual(["invalid_sub_items"]);
    expect(
      codes({
        main: [
          {
            label: "a",
            children: Array.from({ length: MAX_MENU_SUBITEMS + 1 }, (_, i) => search(String(i))),
          },
        ],
      }),
    ).toEqual(["invalid_sub_items"]);
    expect(codes({ main: [{ label: "a" }] })).not.toEqual([]);
    expect(codes({ main: [{ label: "a", children: [search("b")], style: "x" }] })).toEqual([
      "unknown_key",
    ]);
  });

  it("checks a drop-down's links and its heading for accessibility", () => {
    const read = validateSiteMenus({
      main: [{ label: "About", children: [{ label: "click here", link: { type: "home" } }] }],
    });
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const found = checkDesignAccessibility({
      menus: read.value,
      pages: EMPTY_PAGES,
      headerFooter: EMPTY_HEADER_FOOTER,
    });
    expect(found.map((f) => [f.code, f.path])).toEqual([
      ["link_text_vague", ["menus", "main", 0, "children", 0, "label"]],
    ]);
  });
});
