// The main menu's drop-downs as the menu editor changes them (T-131v, D-516).
import { describe, expect, it } from "vitest";
import {
  dropMenuItem,
  indent,
  menuItemOf,
  menuRowOf,
  moveChild,
  outdent,
  type MenuRow,
} from "./menu-tree";

const link = (label: string) => ({ label, link: { type: "search" as const, query: label } });
const rows = (): MenuRow[] =>
  [
    link("Home"),
    { label: "About", children: [link("Archives"), link("Archivists")] },
    link("Visit"),
    link("Donate"),
  ].map(menuRowOf);
const shape = (list: readonly MenuRow[] | undefined) =>
  list?.map((r) => (r.children.length === 0 ? r.label : [r.label, r.children.map((c) => c.label)]));

describe("drop-downs in the menu editor", () => {
  it("reads and writes menus, a heading with no link of its own", () => {
    const list = rows();
    expect(list[1]?.heading).toBe(true);
    expect(list.map(menuItemOf)).toEqual([
      link("Home"),
      { label: "About", children: [link("Archives"), link("Archivists")] },
      link("Visit"),
      link("Donate"),
    ]);
  });

  it("indents an item into the drop-down above, one level only", () => {
    expect(shape(indent(rows(), 2))).toEqual([
      "Home",
      ["About", ["Archives", "Archivists", "Visit"]],
      "Donate",
    ]);
    expect(indent(rows(), 0)).toBeUndefined();
    // A drop-down can't go inside another.
    expect(indent(rows(), 1)).toBeUndefined();
  });

  it("outdents a link to right after its drop-down; a heading left empty becomes a link", () => {
    const once = outdent(rows(), 1, 0);
    expect(shape(once)).toEqual(["Home", ["About", ["Archivists"]], "Archives", "Visit", "Donate"]);
    const twice = once === undefined ? undefined : outdent(once, 1, 0);
    expect(shape(twice)).toEqual(["Home", "About", "Archivists", "Archives", "Visit", "Donate"]);
    expect(twice?.[1]?.heading).toBe(false);
  });

  it("moves a drop-down's links within it", () => {
    expect(shape(moveChild(rows(), 1, 0, 1))).toEqual([
      "Home",
      ["About", ["Archivists", "Archives"]],
      "Visit",
      "Donate",
    ]);
    expect(moveChild(rows(), 1, 0, -1)).toBeUndefined();
  });

  it("drops items before, after and into others, as drag and drop does", () => {
    // A top link onto a drop-down: into it, last.
    expect(shape(dropMenuItem(rows(), { top: 3 }, { top: 1 }, "on"))).toEqual([
      "Home",
      ["About", ["Archives", "Archivists", "Donate"]],
      "Visit",
    ]);
    // A drop-down's link out, before the first item.
    expect(shape(dropMenuItem(rows(), { top: 1, child: 1 }, { top: 0 }, "before"))).toEqual([
      "Archivists",
      "Home",
      ["About", ["Archives"]],
      "Visit",
      "Donate",
    ]);
    // A top item after a later one.
    expect(shape(dropMenuItem(rows(), { top: 0 }, { top: 2 }, "after"))).toEqual([
      ["About", ["Archives", "Archivists"]],
      "Visit",
      "Home",
      "Donate",
    ]);
    // Within a drop-down, before its first link.
    expect(
      shape(dropMenuItem(rows(), { top: 1, child: 1 }, { top: 1, child: 0 }, "before")),
    ).toEqual(["Home", ["About", ["Archivists", "Archives"]], "Visit", "Donate"]);
    // A top link between two of a drop-down's links.
    expect(shape(dropMenuItem(rows(), { top: 2 }, { top: 1, child: 0 }, "after"))).toEqual([
      "Home",
      ["About", ["Archives", "Visit", "Archivists"]],
      "Donate",
    ]);
    // A drop-down can't go inside another, nor onto itself.
    expect(dropMenuItem(rows(), { top: 1 }, { top: 2 }, "on")).toBeUndefined();
    expect(dropMenuItem(rows(), { top: 2 }, { top: 2 }, "after")).toBeUndefined();
  });
});
