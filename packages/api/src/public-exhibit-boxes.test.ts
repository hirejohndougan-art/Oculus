// The sections of an exhibit's page that get a box (S-2410): a picture with
// words beside it, unless the section has a look of its own.
import type { PageElement } from "@oculus/core/blueprint";
import { describe, expect, it } from "vitest";
import { pairedSections } from "./public-blueprint.js";

const widget = (id: string, widgetType: string, settings: object = {}) =>
  ({ id, elType: "widget", widgetType, settings }) as unknown as PageElement;
const column = (id: string, ...elements: readonly PageElement[]) =>
  ({ id, elType: "column", settings: {}, elements }) as unknown as PageElement;
const section = (id: string, settings: object, ...elements: readonly PageElement[]) =>
  ({ id, elType: "section", settings, elements }) as unknown as PageElement;

const words = () => column("w", widget("t", "text-editor"));
const picture = () =>
  column("p", widget("i", "oculus-block", { block: { type: "image", recordId: "r" } }));

describe("a picture and the words beside it (S-2410)", () => {
  it("are one box, whichever side the picture is on", () => {
    const found = pairedSections([
      section("a", {}, words(), picture()),
      section("b", { gap: "no" }, picture(), words()),
      section("c", {}, column("x", widget("m", "image")), words()),
    ]);
    expect([...found]).toEqual(["a", "b", "c"]);
  });

  it("are left as they are with a background, in one column, or without either", () => {
    const found = pairedSections([
      section("own", { background: { color: "#1b2a4a" } }, words(), picture()),
      section("white", { text_color: "#ffffff" }, words(), picture()),
      section("one", {}, column("x", widget("t", "text-editor"), widget("m", "image"))),
      section("texts", {}, words(), words()),
      section(
        "map",
        {},
        words(),
        column("x", widget("m", "oculus-block", { block: { type: "map" } })),
      ),
      column("loose", widget("m", "image")),
    ]);
    expect([...found]).toEqual([]);
  });
});
