import { describe, expect, it } from "vitest";
import type { BlueprintPage } from "@oculus/core/blueprint";
import { asBuilt, asBuiltExhibit } from "../builder/pages";
import {
  addWidget,
  additionOf,
  headerWidgets,
  isLockedWidget,
  moveWidget,
  removeWidget,
  withWords,
  wordsOf,
} from "./headerWidgets";

const types = (page: BlueprintPage) => headerWidgets(page).map((w) => w.widgetType);
const standard = () => asBuilt({ blocks: [] }, "header");

describe("a header's elements as a list (T-206a)", () => {
  it("starts as the standard header: the logo, then the locked menu", () => {
    const page = standard();
    expect(types(page)).toEqual(["site-logo", "nav-menu"]);
    const [logo, menu] = headerWidgets(page);
    expect(isLockedWidget(page, menu?.id ?? "")).toBe(true);
    expect(isLockedWidget(page, logo?.id ?? "")).toBe(false);
  });

  it("moves one between the header's own places, keeping its rows", () => {
    const page = standard();
    const moved = moveWidget(page, 1, 0);
    expect(types(moved)).toEqual(["nav-menu", "site-logo"]);
    expect(moved.elements.map((e) => e.id)).toEqual(page.elements.map((e) => e.id));
    expect(moveWidget(page, 1, 5)).toBe(page);
  });

  it("takes anything out but the only main menu", () => {
    const page = standard();
    const [logo, menu] = headerWidgets(page);
    expect(types(removeWidget(page, logo?.id ?? ""))).toEqual(["nav-menu"]);
    expect(removeWidget(page, menu?.id ?? "")).toBe(page);
  });

  it("adds the logo first and the rest last, in at most four rows, each with an ID of its own", () => {
    let page = standard();
    for (const kind of ["text", "button", "search", "name", "text"] as const) {
      page = addWidget(page, additionOf(kind));
    }
    page = addWidget(page, additionOf("logo"), true);
    expect(types(page)).toEqual([
      "site-logo",
      "site-logo",
      "nav-menu",
      "text-editor",
      "button-group",
      "search-form",
      "site-title",
      "text-editor",
    ]);
    expect(page.elements.length).toBe(4);
    const ids = headerWidgets(page).map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("changes plain words, and leaves formatted text to the builder", () => {
    const page = addWidget(standard(), additionOf("text"));
    const text = headerWidgets(page).at(-1);
    if (text === undefined) throw new Error("no text");
    const next = headerWidgets(withWords(page, text.id, "Open Saturdays")).at(-1);
    expect(next === undefined ? undefined : wordsOf(next)).toBe("Open Saturdays");
    expect(
      wordsOf({ ...text, settings: { editor: [{ type: "list", ordered: false, items: [] }] } }),
    ).toBeUndefined();
    const [button] = headerWidgets(
      withWords(addWidget(standard(), additionOf("button")), "x", "y"),
    ).slice(-1);
    expect(button === undefined ? undefined : wordsOf(button)).toBeTruthy();
  });

  it("keeps an exhibit's link back to the main site, reworded or not (T-207d)", () => {
    const page = asBuiltExhibit({ blocks: [], back: "To the archive" });
    const link = headerWidgets(page).find((w) => w.widgetType === "site-link");
    const id = link?.id ?? "";
    expect(link === undefined ? undefined : wordsOf(link)).toBe("To the archive");
    expect(isLockedWidget(page, id)).toBe(true);
    expect(removeWidget(page, id)).toBe(page);
    const say = (words: string) =>
      headerWidgets(withWords(page, id, words)).find((w) => w.id === id)?.settings;
    expect(say("Home again")).toEqual({ label: "Home again" });
    // With none of its own it says "Back to" and the site's name.
    expect(say(" ")).toEqual({});
  });
});
