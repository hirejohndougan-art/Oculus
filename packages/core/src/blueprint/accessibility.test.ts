import { describe, expect, it } from "vitest";
import { checkElementsAccessibility } from "./accessibility.js";
import type { PageElement } from "./types.js";

/** An invented theme whose own pairs read well, with an accent too light for words. */
const colors = {
  page: "#ffffff",
  surface: "#f4f4f4",
  text: "#222222",
  heading: "#111111",
  accent: "#f0792d",
  onAccent: "#1a1a1a",
  link: "#0b57a4",
  border: "#cccccc",
  inputBorder: "#767676",
  inputBackground: "#ffffff",
  headerBackground: "#222222",
  headerText: "#eeeeee",
  headerTitle: "#ffffff",
};
const widget = (widgetType: string, settings: object) =>
  ({ id: "w", elType: "widget", widgetType, settings }) as unknown as PageElement;
const box = (settings: object, ...elements: PageElement[]) =>
  ({ id: "b", elType: "container", settings, elements }) as unknown as PageElement;
const check = (...elements: PageElement[]) =>
  checkElementsAccessibility({ elements, colors, baseSize: 16 }).map((f) => [
    f.severity,
    f.code,
    f.elementId,
    f.what,
  ]);
const heading = (settings: object = {}) => widget("heading", { title: "Hours", ...settings });
const words = (runs: object[], settings: object = {}) =>
  widget("text-editor", { editor: [{ type: "paragraph", runs }], ...settings });

describe("colours and sizes of a page of Blueprint's editor", () => {
  it("has nothing to say about the theme's own look", () => {
    expect(
      check(
        box(
          {},
          heading(),
          words([{ text: "Open" }]),
          widget("button-group", {
            buttons: ["primary", "secondary", "outline", "text"].map((variant, i) => ({
              _id: `b${String(i)}`,
              text: "Go",
              variant,
            })),
          }),
          widget("search-form", {}),
          widget("recently-added", {}),
        ),
      ),
    ).toEqual([]);
  });

  it("finds words too faint for what they stand on, large words by the larger rule", () => {
    expect(check(words([{ text: "x" }], { text_color: "#8a8a8a" }))).toEqual([
      ["serious", "builder_text_contrast", "w", "words"],
    ]);
    // 3.45:1 passes for a 24-pixel heading, not for a small one.
    expect(check(heading({ title_color: "#8a8a8a" }))).toEqual([]);
    expect(check(heading({ title_color: "#8a8a8a", tag: "h4" }))).toHaveLength(1);
  });

  it("looks at the background really behind, through boxes, see-through colours and gradients", () => {
    const dark = { background: { type: "classic", color: "globals/headerBackground" } };
    expect(check(box(dark, heading()))).toHaveLength(1);
    expect(check(box({ ...dark, heading_color: "#ffffff" }, heading()))).toEqual([]);
    expect(check(box({ background: { color: "rgba(0,0,0,0.05)" } }, heading()))).toEqual([]);
    expect(check(box({ background: { color: "rgba(0,0,0,0.9)" } }, heading()))).toHaveLength(1);
    const gradient = { type: "gradient", grad_color: "#ffffff", grad_color_b: "#111111" };
    expect(check(box({ background: gradient }, heading()))).toHaveLength(1);
  });

  it("checks links, and a button at rest and pointed at", () => {
    const link = [{ text: "x", link: { type: "home" } }];
    expect(
      check(box({ background: { color: "#1a4f8a" }, text_color: "#ffffff" }, words(link))),
    ).toEqual([["serious", "builder_link_contrast", "w", "links"]]);
    const button = (settings: object) =>
      check(widget("button-group", { buttons: [{ _id: "a", text: "Go" }], ...settings }));
    expect(button({ primary_bg: "#111111" })).toHaveLength(1);
    expect(button({ primary_bg: "#111111", primary_color: "#ffffff" })).toEqual([]);
    expect(button({ primary_color_hover: "#f0792d" })).toEqual([
      ["serious", "builder_text_contrast", "w", "words when pointed at"],
    ]);
  });

  it("warns of tiny words, on a phone too", () => {
    const size = (n: number) => ({ size: n, unit: "px" });
    expect(check(words([{ text: "x" }], { text_typography: { size: size(9) } }))).toEqual([
      ["minor", "builder_text_small", "w", "words"],
    ]);
    expect(
      check(words([{ text: "x" }], { text_typography: { size: size(18), size_mobile: size(10) } })),
    ).toHaveLength(1);
    expect(
      check(words([{ text: "x" }], { text_typography: { size: { size: 1, unit: "rem" } } })),
    ).toEqual([]);
  });

  it("stands a header's words on the header's colours", () => {
    const ground = {
      background: "headerBackground",
      text: "headerText",
      heading: "headerTitle",
      link: "headerTitle",
    } as const;
    const found = (e: PageElement) =>
      checkElementsAccessibility({ elements: [e], colors, baseSize: 16, ground });
    expect(found(heading())).toEqual([]);
    expect(found(heading({ title_color: "#333333" }))).toHaveLength(1);
  });

  it("checks words at the end of a gradient that fades to nothing (S-1894)", () => {
    const on = (settings: object) =>
      check(
        box({ background: { type: "gradient", ...settings } }, heading({ title_color: "#fff" })),
      );
    expect(on({ grad_color: "#000000", grad_color_b: "#111111" })).toEqual([]);
    const faded = [["serious", "builder_text_contrast", "w", "words"]];
    expect(on({ grad_color: "#000000" })).toEqual(faded);
    expect(on({ grad_color: "#000000", grad_color_b: "transparent" })).toEqual(faded);
  });

  it("checks words on a colour laid over their background, as see-through as it is (S-1894)", () => {
    const over = (settings: object, color = "") =>
      check(box(settings, heading(color ? { title_color: color } : {}))).length;
    const dark = { type: "classic", color: "#000000" };
    expect(over({ overlay: dark, overlay_opacity: { size: 0.9, unit: "" } })).toBe(1);
    expect(over({ overlay: dark, overlay_opacity: { size: 0.9, unit: "" } }, "#ffffff")).toBe(0);
    expect(over({ overlay: dark, overlay_opacity: { size: 0.1, unit: "" } })).toBe(0);
    // A picture, or a colour mixed with what is under it, can't be measured.
    expect(over({ overlay: { ...dark, image: { recordId: "r" } } })).toBe(0);
    expect(over({ overlay: dark, overlay_blend: "multiply" })).toBe(0);
  });

  it("leaves what is hidden on the live site for when it is shown there (S-1895)", () => {
    const faint = heading({ title_color: "#eeeeee" });
    expect(check(box({}, faint))).toHaveLength(1);
    expect(check(box({ _draft: "yes" }, faint))).toEqual([]);
  });
});
