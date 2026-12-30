// Beside the page in the plain builder (S-2970): its name in the menu, and a
// page of the site in place of the opening page. Every name is invented.
import { expect, it } from "vitest";
import type { Exhibit } from "../../../sitedesign/exhibits";
import { renamed, reordered, swapped } from "./plain";

const to = (pageId: string, label: string) => ({ label, link: { type: "page", pageId } });
const EXHIBIT = {
  id: "e",
  title: "Lamps",
  coverPageId: "m",
  pageIds: ["a", "b"],
  menu: [
    to("m", "Start"),
    to("a", "Lighting up"),
    { label: "More", children: [to("b", "Oil")] },
    to("a", "Again"),
  ],
} as unknown as Exhibit;

it("a page is called something else wherever the menu leads to it, and nowhere else", () => {
  const next = renamed(EXHIBIT, "a", "  First light ");
  expect(next.menu?.map((m) => m.label)).toEqual(["Start", "First light", "More", "First light"]);
  expect(renamed(EXHIBIT, "b", "Whale oil").menu?.[2]?.children?.[0]?.label).toBe("Whale oil");
  expect(renamed(EXHIBIT, "a", " ")).toBe(EXHIBIT);
});

it("a page of the site is swapped in, and the opening page there was stays as a story page", () => {
  const next = swapped(EXHIBIT, "new", "Lamps of the town");
  expect([next.coverPageId, next.pageIds]).toEqual(["new", ["m", "a", "b"]]);
  expect(next.menu?.[0]).toEqual(to("new", "Start"));
  expect(next.menu?.at(-1)).toEqual(to("m", "Lamps of the town"));
  expect(swapped(EXHIBIT, "m", "x")).toBe(EXHIBIT);
  expect(swapped(EXHIBIT, "a", "x")).toBe(EXHIBIT);
});

it("a page is moved among the others, and the menu's links follow where they stood", () => {
  const long = {
    ...EXHIBIT,
    pageIds: ["a", "b", "c"],
    menu: [
      to("m", "Start"),
      to("a", "A"),
      { label: "Shop", link: { type: "url" } },
      to("b", "B"),
      to("c", "C"),
    ],
  } as unknown as Exhibit;
  const next = reordered(long, "c", 0);
  expect([next.coverPageId, next.pageIds]).toEqual(["m", ["c", "a", "b"]]);
  expect(next.menu?.map((m) => m.label)).toEqual(["Start", "C", "Shop", "A", "B"]);
  // A menu in an order of its own is left as it is.
  const own = { ...long, menu: [to("c", "C"), to("a", "A")] } as unknown as Exhibit;
  expect(reordered(own, "b", 0).menu).toBe(own.menu);
  expect(reordered(own, "b", 0).pageIds).toEqual(["b", "a", "c"]);
  for (const [page, at] of [
    ["m", 1],
    ["a", 0],
    ["a", 3],
    ["a", -1],
  ] as const)
    expect(reordered(long, page, at)).toBe(long);
});
