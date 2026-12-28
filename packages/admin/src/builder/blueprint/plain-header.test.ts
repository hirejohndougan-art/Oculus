// @vitest-environment jsdom
// The plain panel of a header or footer (S-2970): what it changes, and that
// the menu and the link back are always left.
import { expect, it } from "vitest";
import "../words";
import { asBuiltExhibit } from "../pages";
import {
  colorOf,
  columnEarlier,
  columnName,
  heightOf,
  pictureUrlOf,
  rowOf,
  showsIn,
  SHOWS,
  withColor,
  withHeight,
  withPicture,
  withShown,
} from "./plain-header";
import type { El } from "./plain-parts";

const HEADER = asBuiltExhibit({ blocks: [] }).elements as unknown as readonly El[];
const ids = () => {
  let n = 0;
  return () => `new${String((n += 1))}`;
};
const has = (elements: readonly El[], type: string) =>
  JSON.stringify(elements).split(`"widgetType":"${type}"`).length - 1;

it("a header takes a color its words can be read on, a picture over it, and neither", () => {
  expect([colorOf(HEADER), pictureUrlOf(HEADER)]).toEqual([undefined, ""]);
  const cream = withColor(HEADER, "#f3ead2");
  expect(colorOf(cream)).toBe("#f3ead2");
  expect(cream[0]?.settings).toMatchObject({ text_color: "#1a1a1a", link_color: "#1a1a1a" });
  const pictured = withPicture(cream, { id: "media:1", url: "/one.jpg", alt: "" });
  expect([colorOf(pictured), pictureUrlOf(pictured)]).toEqual(["#f3ead2", "/one.jpg"]);
  expect(pictureUrlOf(withPicture(pictured, undefined))).toBe("");
  expect(withColor(pictured, undefined)).toEqual(HEADER);
});

it("shows and hides the usual things, and never the menu or the link back", () => {
  expect(SHOWS.map((s) => showsIn(HEADER, s))).toEqual([true, false, false]);
  let now = HEADER;
  for (const what of ["line", "search"] as const) now = withShown(now, what, true, ids());
  expect(SHOWS.map((s) => showsIn(now, s))).toEqual([true, true, true]);
  expect(withShown(now, "search", true, ids())).toBe(now);
  for (const what of SHOWS) now = withShown(now, what, false, ids());
  expect(SHOWS.map((s) => showsIn(now, s))).toEqual([false, false, false]);
  expect([has(now, "nav-menu"), has(now, "site-link")]).toEqual([1, 1]);
  const back = withShown(now, "name", true, ids());
  expect(showsIn(back, "name")).toBe(true);
});

it("is short, medium or tall", () => {
  expect(heightOf(HEADER)).toBe("short");
  for (const name of ["medium", "tall", "short"] as const)
    expect(heightOf(withHeight(HEADER, name))).toBe(name);
  expect(withHeight(withHeight(HEADER, "tall"), "short")[0]?.settings).toEqual(
    HEADER[0]?.settings,
  );
});

it("a footer's columns are named by what they say, and change places", () => {
  const column = (id: string, settings: object, widgetType = "heading"): El => ({
    id,
    elType: "column",
    elements: [{ id: `${id}w`, elType: "widget", widgetType, settings: { ...settings } }],
  });
  const footer: readonly El[] = [
    {
      id: "row",
      elType: "section",
      elements: [
        column("a", { title: "Explore" }),
        column("b", { editor: "<p>218 FM 517 <strong>West</strong></p>" }, "text-editor"),
        column("c", {}, "nav-menu"),
      ],
    },
  ];
  const row = rowOf(footer);
  expect(row?.elements?.map((c, n) => columnName(c, n + 1))).toEqual([
    "Explore",
    "218 FM 517 West",
    "Column 3",
  ]);
  expect(rowOf(columnEarlier(footer, "b"))?.elements?.map((c) => c.id)).toEqual(["b", "a", "c"]);
  expect(columnEarlier(footer, "a")).toEqual(footer);
});
