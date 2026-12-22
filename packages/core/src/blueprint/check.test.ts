import { describe, expect, it } from "vitest";
import {
  MAX_BOX_LEVELS,
  MAX_LIST_ENTRIES,
  MAX_PAGE_SECTIONS,
  MAX_SECTION_COLUMNS,
  checkBlueprintPage,
} from "./check.js";

const RECORD = "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b";
let made = 0;
const id = () => `e${String((made += 1))}`;
const widget = (widgetType: string, settings: object = {}) => ({
  id: id(),
  elType: "widget",
  widgetType,
  settings,
});
const box = (...elements: unknown[]) => ({ id: id(), elType: "container", settings: {}, elements });
const column = (...elements: unknown[]) => ({ id: id(), elType: "column", settings: {}, elements });
const section = (...elements: unknown[]) => ({
  id: id(),
  elType: "section",
  settings: {},
  elements,
});
const inner = (...elements: unknown[]) => ({ ...section(...elements), isInner: true });
const page = (...elements: unknown[]) => checkBlueprintPage({ v: 1, elements });
/** What's wrong, as `code path`. */
const wrong = (result: ReturnType<typeof checkBlueprintPage>) =>
  result.ok ? [] : result.issues.map((i) => `${i.code} ${i.path.slice(-2).join(".")}`);
const setting = (widgetType: string, settings: object) =>
  wrong(page(box(widget(widgetType, settings))));

describe("checkBlueprintPage (T-199e)", () => {
  it("takes a page of every kind of element, frozen and as it was", () => {
    const elements = [
      section(
        column(widget("heading", { title: "Hi", tag: "h3" }), inner(column(box(widget("spacer"))))),
      ),
      box(box(widget("image", { image: { recordId: RECORD, alt: "A pier" } }))),
    ];
    const result = page(...elements);
    expect(result).toEqual({ ok: true, value: { v: 1, elements } });
    expect(result.ok && Object.isFrozen(result.value.elements[0]?.settings)).toBe(true);
  });

  it("refuses anything that isn't a page, without throwing", () => {
    for (const bad of [
      null,
      [],
      "x",
      3,
      {},
      { v: 2, elements: [] },
      { v: 1 },
      { v: 1, elements: {} },
    ])
      expect(checkBlueprintPage(bad).ok).toBe(false);
    expect(wrong(checkBlueprintPage({ v: 1, elements: [], html: "" }))).toEqual([
      "unknown_key html",
    ]);
    expect(wrong(page(null))).toEqual(["not_an_object elements.0"]);
  });

  it("keeps each element in its place", () => {
    expect(wrong(page(widget("heading")))).toEqual(["wrong_place 0.elType"]);
    expect(wrong(page(section(widget("heading"))))).toEqual(["wrong_place 0.elType"]);
    expect(wrong(page(box(section())))).toEqual(["wrong_place 0.elType"]);
    expect(wrong(page(section(column(section()))))).toEqual(["invalid_value 0.isInner"]);
    expect(wrong(page(section(column(inner(column(inner()))))))).toEqual(["wrong_place 0.elType"]);
    expect(wrong(page({ ...section(), isInner: true }))).toEqual(["unknown_key 0.isInner"]);
  });

  it("keeps to the limits", () => {
    let deep = box();
    for (let i = 0; i < MAX_BOX_LEVELS; i += 1) deep = box(deep);
    expect(wrong(page(deep))).toEqual(["too_deep elements.0"]);
    const many = (n: number, f: () => unknown) => Array.from({ length: n }, f);
    expect(wrong(page(section(...many(MAX_SECTION_COLUMNS + 1, column))))).toEqual([
      "invalid_elements 0.elements",
    ]);
    expect(wrong(page(...many(MAX_PAGE_SECTIONS + 1, box)))).toEqual(["invalid_elements elements"]);
    expect(wrong(page(...many(7, () => box(...many(45, () => widget("spacer"))))))).toEqual([
      "too_many_elements ",
    ]);
  });

  it("wants an ID of its own for each element and list entry", () => {
    const one = box();
    expect(wrong(page(one, one))).toEqual(["invalid_id 1.id"]);
    expect(wrong(page({ ...box(), id: "a b" }))).toEqual(["invalid_id 0.id"]);
    expect(setting("icon-list", { items: [{ _id: "a" }, { _id: "a" }, {}] })).toEqual([
      "invalid_id 1._id",
      "invalid_id 2._id",
    ]);
  });

  it("refuses unknown widgets and settings by name, and Blueprint's scripts and free code", () => {
    for (const name of ["html", "container", "__proto__", "constructor", ""])
      expect(wrong(page(box(widget(name))))).toEqual(["unknown_widget 0.widgetType"]);
    for (const key of [
      "_custom_css",
      "_attributes",
      "_css_classes",
      "_interactions",
      "_scroll_fx",
      "_loop",
      "_mfx_tilt",
      "__dynamic__",
      "constructor",
    ])
      expect(setting("heading", { [key]: "yes" })).toEqual([`unknown_key settings.${key}`]);
    expect(wrong(page({ ...box(), settings: { background_video: "https://x" } }))).toEqual([
      "unknown_key settings.background_video",
    ]);
    expect(wrong(page({ ...box(), html: "<b>" }))).toEqual(["unknown_key 0.html"]);
    expect(wrong(page({ ...box(), settings: [] }))).toEqual(["not_an_object 0.settings"]);
  });

  it("takes only values a setting can have", () => {
    const bad: [string, object][] = [
      ["heading", { title: 3 }],
      ["heading", { title: "a\u202eb" }],
      ["heading", { title: "x".repeat(5001) }],
      ["heading", { tag: "h1" }],
      ["heading", { tag: "script" }],
      ["heading", { align: "left; color: red" }],
      ["heading", { title_color: "red; }" }],
      ["heading", { title_color: "globals/none" }],
      ["heading", { title_color: "url(x)" }],
      ["heading", { title_color: "rgba(0,0,0,1);x:y()" }],
      ["heading", { _width: "constructor" }],
      ["heading", { _animation: "bounceIn" }],
      ["heading", { _position: "fixed" }],
      ["heading", { _hide_mobile: true }],
      ["heading", { _z_index: Infinity }],
      ["heading", { _padding: { top: "1px" } }],
      ["heading", { _padding: { top: 1, unit: "url(" } }],
      ["heading", { _padding: { top: 1, middle: 2 } }],
      ["spacer", { space: "50px" }],
      ["spacer", { space: { size: "50" } }],
      ["spacer", { space: { size: 50, unit: "furlongs" } }],
      ["spacer", { space: { size: 50, unit: "px", var: "x" } }],
      ["divider", { icon: "nope" }],
      ["image", { image: { url: "https://example.org/x.jpg" } }],
      ["image", { image: { recordId: "1" } }],
      ["image", { image: { recordId: RECORD, mediaId: RECORD } }],
      ["image", { link_to: "file" }],
    ];
    for (const [w, settings] of bad)
      expect([settings, setting(w, settings)]).toEqual([
        settings,
        [`invalid_value settings.${String(Object.keys(settings)[0])}`],
      ]);
  });

  it("checks grouped settings part by part", () => {
    expect(
      setting("heading", {
        title_typography: { family: "comic-sans", size: { size: 20, unit: "px" }, hack: 1 },
        _background: { image: { url: "https://x" }, color: "globals/accent", attachment: "fixed" },
        _border: { style: "solid;", width: { top: 1, unit: "px" } },
        _box_shadow: { h: "1px" },
      }),
    ).toEqual([
      "invalid_value title_typography.family",
      "unknown_key title_typography.hack",
      "invalid_value _background.image",
      "unknown_key _background.attachment",
      "invalid_value _border.style",
      "invalid_value _box_shadow.h",
    ]);
    expect(setting("heading", { title_typography: "big" })).toEqual([
      "invalid_value settings.title_typography",
    ]);
  });

  it("checks links and formatted text by Oculus's own rules", () => {
    expect(setting("heading", { link: { link: { type: "page", pageId: RECORD } } })).toEqual([]);
    expect(setting("heading", { link: { url: "https://x" } })).toEqual([
      "invalid_value settings.link",
    ]);
    expect(
      setting("heading", {
        link: { link: { type: "url", url: "javascript:alert(1)" }, external: 1 },
      }),
    ).toEqual(["invalid_url link.url", "invalid_value link.external"]);
    expect(setting("text-editor", { editor: [] })).toEqual([]);
    expect(setting("text-editor", { editor: "<p>Hello</p>" })).toEqual([
      "invalid_content settings.editor",
    ]);
  });

  it("checks list entries, and grid sizes typed as text", () => {
    expect(
      setting("button-group", { buttons: [{ _id: "a", text: "Go", onclick: "x" }, "x"] }),
    ).toEqual(["unknown_key 0.onclick", "not_an_object buttons.1"]);
    const many = Array.from({ length: MAX_LIST_ENTRIES + 1 }, (_, i) => ({ _id: `a${String(i)}` }));
    expect(setting("icon-list", { items: many })).toEqual(["invalid_value settings.items"]);
    const grid = (grid_columns_custom: string) =>
      wrong(page({ ...box(), settings: { grid_columns_custom } }));
    for (const good of [
      "",
      "1fr 2fr",
      "repeat(auto-fit, minmax(220px, 1fr))",
      "auto 0 fit-content(20%)",
    ])
      expect(grid(good)).toEqual([]);
    for (const bad of ["1fr; color: red", "url(x)", "1fr }", "repeat(3, url(x))", "var(--x)"])
      expect(grid(bad)).toEqual(["invalid_value settings.grid_columns_custom"]);
  });

  it("answers quickly on text made to be slow", () => {
    const start = performance.now();
    wrong(
      page({ ...box(), settings: { grid_columns_custom: `${"1fr ".repeat(120)}x`.slice(0, 500) } }),
    );
    setting("heading", { title_color: `rgba(${" ".repeat(400)}` });
    expect(performance.now() - start).toBeLessThan(500);
  });
});
