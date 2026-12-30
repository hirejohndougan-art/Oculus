// What the builder lists on the left (S-3240): every element there is, once.
import { ALL_WIDGETS } from "@oculus/core/blueprint";
import { describe, expect, it } from "vitest";
import "../words";
import { t } from "../../i18n";
import { GROUPS, pieceIn, pieceTile, shownGroups, type Element } from "./plain-elements";

const all: readonly Element[] = Object.entries(ALL_WIDGETS).map(([name, w]) => ({
  name,
  title: w.title,
  icon: w.icon,
  ...(w.keywords === undefined ? {} : { keywords: w.keywords }),
}));
const named = (add: string) => `The ${add}`;
const tiles = (elements: readonly Element[], words?: string) =>
  shownGroups(elements, named, words).flatMap((g) => g.tiles);

describe("the list of elements", () => {
  it("has every element once, the ones used most first", () => {
    const shown = tiles(all).map((x) => x.tile);
    expect(new Set(shown).size).toBe(shown.length);
    // Three are listed with something in them to start from.
    const started = {
      "text-editor": pieceTile("words"),
      timeline: pieceTile("timeline"),
      "places-map": pieceTile("map"),
    } as Record<string, string>;
    for (const { name } of all) expect(shown).toContain(started[name] ?? name);
    expect(shownGroups(all, named)[0]?.id).toBe("most");
    expect(shown[0]).toBe(pieceTile("words"));
  });

  it("shows only what can go here, and one it has never heard of last", () => {
    const some = [
      { name: "heading", title: "Heading", icon: "h" },
      { name: "newest", title: "Brand new", icon: "n" },
    ];
    expect(shownGroups(some, named).map((g) => [g.id, g.tiles.map((x) => x.title)])).toEqual([
      ["most", ["Heading"]],
      ["rest", ["Brand new"]],
    ]);
  });

  it("has a menu with what a header is for, or on a page with finding the way", () => {
    const menu = [{ name: "nav-menu", title: "Menu", icon: "m" }];
    expect(shownGroups(menu, named).map((g) => g.id)).toEqual(["way"]);
    expect(shownGroups(menu, named, "", true).map((g) => g.id)).toEqual(["top"]);
  });

  it("finds one by its name here, its own name or another word for it", () => {
    const [heading] = all.filter((e) => e.name === "heading");
    if (heading === undefined) throw new Error("no heading");
    const some = [{ ...heading, title: "Big words", keywords: ["Title"] }];
    for (const words of ["big", " HEADING ", "titl"]) expect(tiles(some, words)).toHaveLength(1);
    expect(tiles(some, "zebra")).toEqual([]);
  });

  it("has a plain name for every group and element it lists", () => {
    for (const [group, listed] of GROUPS) {
      expect(t(`builder.plain.group.${group}`)).not.toMatch(/^builder\./);
      for (const tile of listed) {
        const add = pieceIn(tile);
        const key =
          add === undefined
            ? `builder.el.${tile.replaceAll("-", "_")}`
            : `builder.plain.add.${add}`;
        expect(t(key as Parameters<typeof t>[0]), key).not.toBe(key);
      }
    }
  });
});
