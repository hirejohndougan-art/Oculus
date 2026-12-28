// The small changes an exhibit's workspace makes (T-207d). Every name is invented.
import { describe, expect, it } from "vitest";
import {
  slugOf,
  withExhibitPage,
  without,
  withoutExhibitPages,
  withoutPages,
  type Exhibit,
} from "./exhibits";
import type { SiteMenuItem } from "./types";

const to = (pageId: string, label = pageId): SiteMenuItem => ({
  label,
  link: { type: "page", pageId },
});
const HOME: SiteMenuItem = { label: "Home", link: { type: "home" } };

describe("a page's link in a menu", () => {
  it("taken out, keeps what was under it", () => {
    const main = [{ ...to("cover"), children: [to("people")] as never }, HOME];
    expect(withoutPages(main, new Set(["cover"]))).toEqual([to("people"), HOME]);
  });
});

describe("an exhibit's pages", () => {
  const EXHIBIT: Exhibit = {
    id: "e",
    title: "Lamps",
    coverPageId: "cover",
    pageIds: ["one"],
    header: { blocks: [] },
    menu: [to("cover", "Start"), to("one")],
    more: [{ id: "m1", name: "More", items: [to("one"), HOME] }],
  };

  it("one added gets a link in its menu, once, and none when it has no menu of its own", () => {
    const next = withExhibitPage(EXHIBIT, { id: "two", title: " The second " });
    expect(next.pageIds).toEqual(["one", "two"]);
    expect(next.menu?.at(-1)).toEqual(to("two", "The second"));
    const linked = { ...EXHIBIT, menu: [to("two", "Already")] };
    expect(withExhibitPage(linked, { id: "two", title: "Two" }).menu).toEqual(linked.menu);
    const old = without(EXHIBIT, "menu", "more", "header");
    expect(withExhibitPage(old, { id: "two", title: "Two" })).toEqual({
      ...old,
      pageIds: ["one", "two"],
    });
  });

  it("one taken out leaves its menus with it", () => {
    expect(withoutExhibitPages(EXHIBIT, new Set(["one"]))).toEqual({
      ...EXHIBIT,
      pageIds: [],
      menu: [to("cover", "Start")],
      more: [{ id: "m1", name: "More", items: [HOME] }],
    });
  });

  it("has addresses made of its words", () => {
    expect(slugOf("  Lamps & Wicks: the town's lights! ")).toBe("lamps-wicks-the-towns-lights");
    expect(slugOf("Exhibición Ñandú")).toBe("exhibicion-nandu");
    expect(slugOf("日本")).toBe("");
  });
});
