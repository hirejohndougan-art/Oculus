// The sections of an exhibit's page that get a box (S-2410, S-2720): every
// one with something in it, unless it has a look of its own; and the sources
// a page ends with, which Previous and Next go above (S-2730).
import type { PageElement } from "@oculus/core/blueprint";
import { describe, expect, it } from "vitest";
import { boxedSections, sourcesSection } from "./public-blueprint.js";

const widget = (id: string, widgetType: string, settings: object = {}) =>
  ({ id, elType: "widget", widgetType, settings }) as unknown as PageElement;
const column = (id: string, ...elements: readonly PageElement[]) =>
  ({ id, elType: "column", settings: {}, elements }) as unknown as PageElement;
const section = (id: string, settings: object, ...elements: readonly PageElement[]) =>
  ({ id, elType: "section", settings, elements }) as unknown as PageElement;
const box = (id: string, settings: object, ...elements: readonly PageElement[]) =>
  ({ id, elType: "container", settings, elements }) as unknown as PageElement;

const words = () => column("w", widget("t", "text-editor"));
const picture = () =>
  column("p", widget("i", "oculus-block", { block: { type: "image", recordId: "r" } }));
const titled = (id: string, title: string) =>
  section(id, {}, column("c", widget("h", "heading", { title }), widget("t", "text-editor")));

describe("an exhibit's sections in boxes (S-2720)", () => {
  it("are all of them, whatever they hold", () => {
    const found = boxedSections([
      section("both", {}, words(), picture()),
      section("texts", { gap: "no" }, words(), words()),
      section("one", {}, words()),
      box("container", {}, widget("t", "text-editor")),
      section("map", {}, column("x", widget("m", "places-map"))),
      section("menu", {}, words(), column("x", widget("m", "exhibit-pages"))),
    ]);
    expect([...found]).toEqual(["both", "texts", "one", "container", "map", "menu"]);
  });

  it("leave out one with a look of its own, and one with nothing to box", () => {
    const found = boxedSections([
      section("own", { background: { color: "#1b2a4a" } }, words(), picture()),
      section("white", { text_color: "#ffffff" }, words()),
      section("gap", {}, column("x", widget("s", "spacer"), widget("d", "divider"))),
      section("pages", {}, column("x", widget("m", "exhibit-pages"))),
      section("empty", {}, column("x")),
    ]);
    expect([...found]).toEqual([]);
  });
});

describe("the sources a page ends with (S-2730)", () => {
  it("are its last section, by its heading", () => {
    expect(sourcesSection([titled("a", "The fire"), titled("s", "Sources for this page")])).toBe(
      "s",
    );
    expect(sourcesSection([titled("a", "El incendio"), titled("s", "Fuentes")])).toBe("s");
    const space = section("z", {}, column("x", widget("s", "spacer")));
    expect(sourcesSection([titled("a", "The fire"), titled("s", "Sources"), space])).toBe("s");
  });

  it("are none when they are all the page has, or anything else comes last", () => {
    expect(sourcesSection([titled("s", "Sources")])).toBeUndefined();
    expect(sourcesSection([titled("s", "Sources"), titled("a", "Open questions")])).toBeUndefined();
    expect(sourcesSection([titled("a", "One"), titled("b", "Resourceful people")])).toBeUndefined();
    expect(sourcesSection([])).toBeUndefined();
  });
});
