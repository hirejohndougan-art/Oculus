// The small changes an exhibit's workspace makes (T-207d). Every name is invented.
import { describe, expect, it } from "vitest";
import {
  placeInMenu,
  slugOf,
  withExhibitLink,
  withExhibitPage,
  without,
  withoutExhibitPages,
  withoutPages,
  type Exhibit,
} from "./exhibits";
import type { SiteMenuItem, SiteMenus } from "./types";

const to = (pageId: string, label = pageId): SiteMenuItem => ({
  label,
  link: { type: "page", pageId },
});
const HOME: SiteMenuItem = { label: "Home", link: { type: "home" } };
const menus = (main: readonly SiteMenuItem[]): SiteMenus => ({ main, footer: [HOME] });
const LINK = { pageId: "cover", label: "Lamps" };

describe("an exhibit's link in the site's main menu", () => {
  it("goes under Explore, in either language, after what is there", () => {
    for (const label of ["Explore", " explorar "]) {
      const next = withExhibitLink(
        menus([HOME, { label, children: [to("people")] as never }]),
        LINK,
        "explore",
        "Explore",
      );
      expect(next?.main).toEqual([HOME, { label, children: [to("people"), to("cover", "Lamps")] }]);
      expect(next?.footer).toEqual([HOME]);
      expect(placeInMenu(next?.main ?? [], "cover")).toEqual({ at: "under", under: label });
    }
  });

  it("makes Explore when the menu has none", () => {
    expect(withExhibitLink(menus([HOME]), LINK, "explore", "Explorar")?.main).toEqual([
      HOME,
      { label: "Explorar", children: [to("cover", "Lamps")] },
    ]);
  });

  it("moves to the top level and back, never there twice", () => {
    const under = withExhibitLink(menus([HOME]), LINK, "explore", "Explore");
    const top = withExhibitLink(under ?? menus([]), LINK, "top", "Explore");
    // Explore, a heading with nothing left under it, goes.
    expect(top?.main).toEqual([HOME, to("cover", "Lamps")]);
    expect(placeInMenu(top?.main ?? [], "cover")).toEqual({ at: "top" });
    expect(withExhibitLink(top ?? menus([]), LINK, "explore", "Explore")).toEqual(under);
  });

  it("is not put where there is no room", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => to(`p${String(i)}`));
    const full = { label: "Explore", children: many(12) as never };
    expect(withExhibitLink(menus([full]), LINK, "explore", "Explore")).toBeUndefined();
    expect(withExhibitLink(menus([full]), LINK, "top", "Explore")?.main).toHaveLength(2);
    expect(withExhibitLink(menus(many(30)), LINK, "top", "Explore")).toBeUndefined();
  });

  it("taken out, keeps what was under it", () => {
    const main = [{ ...to("cover"), children: [to("people")] as never }, HOME];
    expect(withoutPages(main, new Set(["cover"]))).toEqual([to("people"), HOME]);
    expect(placeInMenu(main, "nobody")).toBeUndefined();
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
