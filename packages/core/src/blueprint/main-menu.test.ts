import { describe, expect, it } from "vitest";
import { hasMainMenu, isMainMenu, withMainMenu } from "./main-menu.js";
import type { BlueprintPage, PageElement } from "./types.js";
import { pageElements } from "./walk.js";
import { headerWithMainMenu, validateSiteHeaderFooter } from "../site-header-footer.js";

const widget = (id: string, widgetType: string, settings: object = {}) => ({
  id,
  elType: "widget",
  widgetType,
  settings,
});
const box = (id: string, ...elements: object[]) => ({
  id,
  elType: "container",
  settings: {},
  elements,
});
const page = (...elements: object[]) => ({ v: 1, elements }) as unknown as BlueprintPage;
/** The IDs in reading order, boxes first. */
const order = (p: BlueprintPage) => [...pageElements(p.elements)].map((el) => el.id);
const MENU = widget("menu", "nav-menu", { menu: "main" });
const LOGO = widget("logo", "site-logo");

describe("the main menu a header always has (T-206a)", () => {
  it("is a menu widget with no other menu named, or an old menu block", () => {
    const is = (el: object) => isMainMenu(el as PageElement);
    expect(is(widget("a", "nav-menu"))).toBe(true);
    expect(is(MENU)).toBe(true);
    expect(is(widget("a", "nav-menu", { menu: "footer" }))).toBe(false);
    expect(is(widget("a", "oculus-block", { block: { type: "menu", menu: "main" } }))).toBe(true);
    expect(is(LOGO)).toBe(false);
    expect(is(box("a", MENU))).toBe(false);
  });

  it("leaves a header alone that has one anywhere, however it is styled", () => {
    const moved = page(box("a", LOGO), box("b", box("c", { ...MENU, settings: { align: "x" } })));
    expect(withMainMenu(moved)).toBe(moved);
  });

  it("puts it back beside the logo, or first where there is no logo", () => {
    const beside = withMainMenu(page(box("a", widget("t", "heading")), box("b", LOGO)));
    expect(order(beside)).toEqual(["a", "t", "b", "logo", "mainmenu"]);
    expect(hasMainMenu(beside)).toBe(true);
    expect(order(withMainMenu(page(box("a", widget("t", "heading")))))).toEqual([
      "a",
      "mainmenu",
      "t",
    ]);
    // An empty header gets a row for it.
    const empty = withMainMenu(page());
    expect(hasMainMenu(empty)).toBe(true);
    expect(new Set(order(empty)).size).toBe(2);
  });

  it("counts one nobody can see, or in a box nobody can see, as gone, and never reuses its ID", () => {
    const hide = { _hide_desktop: "yes", _hide_tablet: "yes", _hide_mobile: "yes" };
    expect(hasMainMenu(page(box("a", { ...MENU, settings: hide })))).toBe(false);
    expect(hasMainMenu(page({ ...box("a", MENU), settings: { _draft: "yes" } }))).toBe(false);
    expect(
      hasMainMenu(page(box("a", { ...MENU, settings: { menu: "main", _hide_mobile: "yes" } }))),
    ).toBe(true);
    const back = withMainMenu(
      page(box("a", LOGO, { ...widget("mainmenu", "nav-menu"), settings: { _draft: "yes" } })),
    );
    expect(new Set(order(back)).size).toBe(order(back).length);
    expect(hasMainMenu(back)).toBe(true);
    // Not put inside something hidden, even beside the logo there.
    const hidden = withMainMenu(page({ ...box("a", LOGO), settings: { _draft: "yes" } }));
    expect(hasMainMenu(hidden)).toBe(true);
  });
});

describe("a header saved without its main menu (T-206a)", () => {
  const saved = (header: object) => {
    const read = validateSiteHeaderFooter({ header, footer: { blocks: [] } });
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    return headerWithMainMenu(read.value);
  };

  it("gets it back; the standard header and the footer are left alone", () => {
    const built = saved({ blocks: [], blueprint: page(box("a", LOGO)) });
    expect(built.ok && order(built.value.header.blueprint ?? page())).toEqual([
      "a",
      "logo",
      "mainmenu",
    ]);
    const plain = saved({ blocks: [{ type: "text", paragraphs: ["Hello"] }] });
    expect(plain.ok && plain.value.header).toEqual({
      blocks: [{ type: "text", paragraphs: ["Hello"] }],
    });
  });

  it("gets it back in a layout of the first page builder too", () => {
    const layout = (...children: object[]) => ({
      sections: [
        {
          id: "sec0001",
          kind: "section",
          children: [{ id: "col0001", kind: "column", span: { desktop: 12 }, children }],
        },
      ],
    });
    const logo = { id: "log0001", kind: "widget", widget: "logo", settings: {} };
    const text = {
      id: "txt0001",
      kind: "widget",
      widget: "heading",
      settings: { level: 2, text: "Hi" },
    };
    const menu = { id: "men0001", kind: "widget", widget: "menu", settings: { menu: "main" } };
    const beside = saved({ blocks: [], layout: layout(text, logo) });
    if (!beside.ok) throw new Error(JSON.stringify(beside.issues));
    const column = beside.value.header.layout?.sections[0]?.children[0];
    expect(column?.children.map((c) => c.id)).toEqual(["txt0001", "log0001", "mainmenu"]);
    const without = saved({ blocks: [], layout: layout(text) });
    expect(without.ok && without.value.header.layout?.sections.length).toBe(2);
    const has = saved({ blocks: [], layout: layout(menu) });
    expect(has.ok && has.value.header.layout?.sections[0]?.children[0]?.children.length).toBe(1);
  });

  it("is refused, saying why, when there is no room for it", () => {
    const off = (id: string) => ({
      ...box(id, widget(`w${id}`, "heading")),
      settings: { _draft: "yes" },
    });
    const full = saved({ blocks: [], blueprint: page(off("a"), off("b"), off("c"), off("d")) });
    expect(full.ok ? [] : full.issues.map((i) => i.code)).toEqual(["main_menu_needed"]);
  });
});
