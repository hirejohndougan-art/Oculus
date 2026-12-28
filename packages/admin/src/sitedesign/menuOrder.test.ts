// A menu's items as one list put in order (S-2820).
import { describe, expect, it } from "vitest";
import { menuRowOf, type MenuRow } from "./menu-tree";
import { linesOf, nestItem, placeItem, stepItem } from "./menuOrder";
import { MAX_MENU_ITEMS, MAX_MENU_SUBITEMS } from "./types";

const link = (label: string) => ({ label, link: { type: "search" as const, query: label } });
const NONE = new Set<number>();
const rows = (): MenuRow[] =>
  [
    link("Home"),
    { label: "About", children: [link("Archives"), link("Archivists")] },
    link("Visit"),
    link("Donate"),
  ].map(menuRowOf);
const keyOf = (list: readonly MenuRow[], label: string) =>
  linesOf(list, NONE).find((l) => l.label === label)?.key ?? -1;
/** The list in words, what is under another indented. */
const shape = (list: readonly MenuRow[] | undefined) =>
  list === undefined
    ? undefined
    : linesOf(list, NONE)
        .map((l) => (l.under === undefined ? l.label : `>${l.label}`))
        .join(" ");
const place = (label: string, at: number, under: boolean, folded?: string) => {
  const list = rows();
  return shape(
    placeItem(
      list,
      keyOf(list, label),
      at,
      under,
      folded === undefined ? NONE : new Set([keyOf(list, folded)]),
    ),
  );
};

describe("dragging an item", () => {
  it("puts it between main items, or under the one above", () => {
    expect(place("Donate", 0, false)).toBe("Donate Home About >Archives >Archivists Visit");
    // The first has nothing above it to go under.
    expect(place("Donate", 0, true)).toBe("Donate Home About >Archives >Archivists Visit");
    expect(place("Donate", 1, true)).toBe("Home >Donate About >Archives >Archivists Visit");
    expect(place("Donate", 3, true)).toBe("Home About >Archives >Donate >Archivists Visit");
    expect(place("Donate", 4, true)).toBe("Home About >Archives >Archivists >Donate Visit");
    // Not to the right, in the middle of a list: a main item after all of it.
    expect(place("Donate", 3, false)).toBe("Home About >Archives >Archivists Donate Visit");
  });

  it("takes one out from under another, and moves it to another's list", () => {
    expect(place("Archives", 0, false)).toBe("Archives Home About >Archivists Visit Donate");
    expect(place("Archives", 1, true)).toBe("Home >Archives About >Archivists Visit Donate");
    expect(place("Archives", 99, false)).toBe("Home About >Archivists Visit Donate Archives");
  });

  it("keeps one with a list under it a main item, its list with it", () => {
    expect(place("About", 1, true)).toBeUndefined();
    expect(place("About", 0, true)).toBe("About >Archives >Archivists Home Visit Donate");
    expect(place("About", 3, true)).toBe("Home Visit Donate About >Archives >Archivists");
  });

  it("goes after what isn't shown under a folded one", () => {
    expect(place("Donate", 2, true, "About")).toBe(
      "Home About >Archives >Archivists >Donate Visit",
    );
    expect(place("Donate", 2, false, "About")).toBe(
      "Home About >Archives >Archivists Donate Visit",
    );
  });

  it("never makes a menu longer than one may be", () => {
    const full = [
      ...Array.from({ length: MAX_MENU_ITEMS - 1 }, (_, i) => link(`Item ${String(i)}`)),
      {
        label: "Full",
        children: Array.from({ length: MAX_MENU_SUBITEMS }, (_, i) => link(`Sub ${String(i)}`)),
      },
    ].map(menuRowOf);
    expect(placeItem(full, keyOf(full, "Sub 0"), 0, false, NONE)).toBeUndefined();
    const at = linesOf(full, NONE).length - 1;
    expect(placeItem(full, keyOf(full, "Item 0"), at, true, NONE)).toBeUndefined();
  });
});

describe("the buttons and arrow keys", () => {
  const step = (label: string, by: -1 | 1) => {
    const list = rows();
    return shape(stepItem(list, keyOf(list, label), by, NONE));
  };
  const nest = (label: string) => {
    const list = rows();
    return shape(nestItem(list, keyOf(list, label), NONE));
  };

  it("move a main item past a whole other one", () => {
    expect(step("Visit", -1)).toBe("Home Visit About >Archives >Archivists Donate");
    expect(step("Home", 1)).toBe("About >Archives >Archivists Home Visit Donate");
    expect(step("Home", -1)).toBeUndefined();
    expect(step("Donate", 1)).toBeUndefined();
  });

  it("move one under another within its list, then to the next one's", () => {
    expect(step("Archives", 1)).toBe("Home About >Archivists >Archives Visit Donate");
    expect(step("Archives", -1)).toBe("Home >Archives About >Archivists Visit Donate");
    expect(step("Archivists", 1)).toBe("Home About >Archives Visit >Archivists Donate");
  });

  it("put an item under the one above, and make it a main one again", () => {
    expect(nest("Visit")).toBe("Home About >Archives >Archivists >Visit Donate");
    expect(nest("Donate")).toBe("Home About >Archives >Archivists Visit >Donate");
    expect(nest("Home")).toBeUndefined();
    expect(nest("About")).toBeUndefined();
    expect(nest("Archives")).toBe("Home About >Archivists Archives Visit Donate");
  });
});
