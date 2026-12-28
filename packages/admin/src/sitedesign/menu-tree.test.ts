// A menu's items as the menu editor holds them (T-131v, D-516).
import { expect, it } from "vitest";
import { isSent, menuItemOf, menuRowOf } from "./menu-tree";

const link = (label: string) => ({ label, link: { type: "search" as const, query: label } });

it("reads and writes menus, a heading with no link of its own", () => {
  const items = [
    link("Home"),
    { label: "About", children: [link("Archives"), link("Archivists")] },
    { ...link("Visit"), children: [link("Hours")] },
  ];
  const rows = items.map(menuRowOf);
  expect(rows.map((r) => r.heading)).toEqual([false, true, false]);
  expect(rows.map(menuItemOf)).toEqual(items);
  // A heading with nothing under it waits for something (S-2820).
  expect(rows.map((r) => isSent({ ...r, children: [] }))).toEqual([true, false, true]);
});
