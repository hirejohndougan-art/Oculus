import { describe, expect, it } from "vitest";
import { settingBlock } from "./blueprint/oculus-widgets.js";
import { headerMenus, isMainMenu } from "./blueprint/main-menu.js";
import type { BlueprintPage, PageElement } from "./blueprint/types.js";
import { newRecordId } from "./record-id.js";
import { checkDesignAccessibility } from "./site-accessibility.js";
import { EMPTY_HEADER_FOOTER, validateSiteHeaderFooter } from "./site-header-footer.js";
import {
  MAX_SECONDARY_MENUS,
  SECONDARY_MENU_ID,
  everyMenu,
  menuPageIds,
  menuRecordIds,
  validateSiteMenus,
} from "./site-menus.js";
import { EMPTY_PAGES, validateSitePages } from "./site-pages.js";

const PAGE = newRecordId();
const RECORD = newRecordId();
const home = { label: "Home", link: { type: "home" } };
const menu = (id: string, name: string, items: readonly unknown[] = [home]) => ({
  id,
  name,
  items,
});
const read = (more: unknown) => validateSiteMenus({ main: [], footer: [], more });
const codes = (more: unknown) => {
  const result = read(more);
  return result.ok ? [] : result.issues.map((i) => [i.path.join("."), i.code]);
};

describe("a site's secondary menus (T-206c)", () => {
  it("have a name, and hold what the main menu may: drop-downs, pages, records, standard pages", () => {
    const items = [
      { label: "Hours", link: { type: "page", pageId: PAGE } },
      {
        label: "Explore",
        children: [
          { label: "Depot", link: { type: "record", recordId: RECORD } },
          { label: "News", link: { type: "standard", page: "news" } },
        ],
      },
    ];
    const result = read([menu("mresearch1", "  Research links ", items)]);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.value.more).toEqual([menu("mresearch1", "Research links", items)]);
    expect(menuPageIds(result.value)).toEqual([PAGE]);
    expect(menuRecordIds(result.value)).toEqual([RECORD]);
    expect(everyMenu(result.value).map((m) => m.path.join("."))).toEqual([
      "main",
      "footer",
      "more.0.items",
    ]);
    // A site with none is stored as before.
    const none = read([]);
    expect(none.ok && none.value).toEqual({ main: [], footer: [] });
  });

  it("may all be full: as many menus and links as a site may have (S-1922)", () => {
    const link = { label: "Hours", link: { type: "page", pageId: PAGE } };
    const items = Array.from({ length: 10 }, () => ({
      ...link,
      children: Array.from({ length: 9 }, () => link),
    }));
    const more = Array.from({ length: MAX_SECONDARY_MENUS }, (_, i) =>
      menu(`mresearch${String(i)}`, `Menu ${String(i)}`, items),
    );
    expect(codes(more)).toEqual([]);
  });

  it("are told apart by ID and by name, and checked where they are", () => {
    expect(codes([menu("main", "Other")])).toEqual([["more.0.id", "invalid_menu_id"]]);
    expect(codes([menu("mresearch1", "A"), menu("mresearch1", "B")])).toEqual([
      ["more.1.id", "invalid_menu_id"],
    ]);
    expect(codes([menu("mresearch1", "Research"), menu("mresearch2", "research")])).toEqual([
      ["more.1.name", "menu_name_taken"],
    ]);
    expect(codes([menu("mresearch1", " ")])).toEqual([["more.0.name", "empty"]]);
    expect(
      codes([
        menu("mresearch1", "A", [{ label: "x", link: { type: "url", url: "javascript:1" } }]),
      ]),
    ).toEqual([["more.0.items.0.link.url", "invalid_url"]]);
    expect(
      codes(
        Array.from({ length: MAX_SECONDARY_MENUS + 1 }, (_, i) =>
          menu(`mresearch${String(i)}`, `Menu ${String(i)}`),
        ),
      ),
    ).toEqual([["more", "too_many_menus"]]);
    expect(codes([{ ...menu("mresearch1", "A"), css: "x" }])).toEqual([
      ["more.0.css", "unknown_key"],
    ]);
  });

  it("can each hold as many links as the main menu, all of them full", () => {
    const full = Array.from({ length: 7 }, (_, i) => ({
      label: `Part ${String(i)}`,
      children: Array.from({ length: 12 }, (_, j) => ({
        label: `Link ${String(j)}`,
        link: { type: "page", pageId: PAGE },
      })),
    }));
    const result = read(
      Array.from({ length: MAX_SECONDARY_MENUS }, (_, i) =>
        menu(`mresearch${String(i)}`, `Menu ${String(i)}`, full),
      ),
    );
    expect(result.ok).toBe(true);
  });

  it("are chosen in a Menu element by ID, in a header or on a page; the logo stays off pages", () => {
    const control = settingBlock("nav-menu")?.controls.find((c) => c.name === "menu");
    expect(control?.also).toBe(SECONDARY_MENU_ID.source);
    const built = (widgetType: string, menuId?: string) => ({
      v: 1,
      elements: [
        {
          id: "row",
          elType: "container",
          settings: {},
          elements: [
            {
              id: "one",
              elType: "widget",
              widgetType,
              settings: menuId === undefined ? {} : { menu: menuId },
            },
          ],
        },
      ],
    });
    const page = (blueprint: unknown) =>
      validateSitePages({
        pages: [{ id: PAGE, title: "Visit", address: "/visit", blocks: [], blueprint }],
      }).ok;
    expect(page(built("nav-menu", "mresearch1"))).toBe(true);
    expect(page(built("nav-menu", "<b>"))).toBe(false);
    expect(page(built("site-logo"))).toBe(false);
    const header = (blueprint: unknown) =>
      validateSiteHeaderFooter({ header: { blocks: [], blueprint }, footer: { blocks: [] } }).ok;
    expect(header(built("nav-menu", "mresearch1"))).toBe(true);
    expect(
      isMainMenu(built("nav-menu", "mresearch1").elements[0]?.elements[0] as PageElement),
    ).toBe(false);
  });

  it("fold into the phone's Menu button once each, when phones show the main menu", () => {
    const nav = (id: string, menuId: string, more: object = {}) => ({
      id,
      elType: "widget",
      widgetType: "nav-menu",
      settings: { menu: menuId, ...more },
    });
    const header = (...elements: object[]) =>
      headerMenus({
        v: 1,
        elements: [{ id: "row", elType: "container", settings: {}, elements }],
      } as unknown as BlueprintPage);
    expect(
      header(nav("a", "msecond001"), nav("b", "main"), nav("c", "msecond001"), nav("d", "footer")),
    ).toEqual({ folds: true, secondary: ["msecond001"] });
    expect(header(nav("a", "msecond001"), nav("b", "main", { _hide_mobile: "yes" })).folds).toBe(
      false,
    );
    expect(header(nav("a", "msecond001", { _hide_mobile: "yes" }), nav("b", "main"))).toEqual({
      folds: true,
      secondary: [],
    });
  });

  it("are checked for accessibility under their own names", () => {
    const result = read([
      menu("mresearch1", "Research", [{ label: "click here", link: { type: "home" } }]),
    ]);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const found = checkDesignAccessibility({
      menus: result.value,
      pages: EMPTY_PAGES,
      headerFooter: EMPTY_HEADER_FOOTER,
    });
    expect(found.map((f) => [f.code, f.path])).toEqual([
      ["link_text_vague", ["menus", "more", 0, "items", 0, "label"]],
    ]);
    expect(found[0]?.message).toContain('Menu "Research"');
  });
});
