// What the wizard changes of a new exhibit (S-2950), and that it never
// touches what someone wrote in the builder. Every name is invented.
import { describe, expect, it } from "vitest";
import {
  EXHIBIT_LAYOUTS,
  STARTING_HEADER,
  startingFirstPage,
  startingMainPage,
  startingMenu,
} from "@oculus/core/blueprint";
import type { Exhibit } from "./exhibits";
import {
  headerChoiceOf,
  inkOn,
  introductionOf,
  layoutOf,
  withHeader,
  withIntroduction,
  withLayout,
  withOpeningPicture,
} from "./exhibitSetup";
import { startingWords } from "./startingWords";
import type { SitePage } from "./types";

const said = startingWords();
const main = startingMainPage({ id: "m", title: "Lamps", address: "/lamps" }, said) as SitePage;
const first = startingFirstPage({ id: "f", address: "/lamps/first-page" }, said) as SitePage;
const exhibit = {
  id: "e",
  title: "Lamps",
  coverPageId: "m",
  pageIds: ["f"],
  menu: startingMenu("m", "f", said),
  header: STARTING_HEADER,
} as unknown as Exhibit;

describe("the introduction", () => {
  it("is empty at first, is written as paragraphs, and is a place for one again when emptied", () => {
    expect(introductionOf(main, said)).toBe("");
    const written = withIntroduction(main, "One.\n\nTwo.", said);
    expect(introductionOf(written, said)).toBe("One.\n\nTwo.");
    expect(JSON.stringify(withIntroduction(written, "", said))).toBe(JSON.stringify(main));
  });

  it("is left alone once it was given links or bold words, or was taken off", () => {
    const bold = JSON.parse(
      JSON.stringify(withIntroduction(main, "One.", said)).replace(
        '{"text":"One."}',
        '{"text":"One.","bold":true}',
      ),
    ) as SitePage;
    expect(introductionOf(bold, said)).toBeUndefined();
    const gone = { ...main, blueprint: { v: 1, elements: [] } } as unknown as SitePage;
    expect(introductionOf(gone, said)).toBeUndefined();
    expect(withIntroduction(gone, "New", said)).toEqual(gone);
  });
});

it("puts the card's picture above the introduction, changes it, and takes it off", () => {
  const one = withOpeningPicture(main, { recordId: "r1", description: "A lamp" });
  const text = JSON.stringify(one);
  expect(text).toContain('"image":{"recordId":"r1","alt":"A lamp"}');
  expect(text.indexOf("expicture")).toBeLessThan(text.indexOf("exintro"));
  const two = withOpeningPicture(one, { mediaId: "m1" });
  expect(JSON.stringify(two)).toContain('"image":{"mediaId":"m1"}');
  expect(JSON.stringify(two)).not.toContain("r1");
  expect(JSON.stringify(withOpeningPicture(two, undefined))).toBe(JSON.stringify(main));
});

describe("how the first story page starts", () => {
  it("is known for each way, whatever order the database keeps its parts in", () => {
    for (const layout of EXHIBIT_LAYOUTS) {
      const page = startingFirstPage({ id: "f", address: "/lamps/x" }, said, layout) as SitePage;
      const turned = Object.fromEntries(Object.entries(page).reverse()) as unknown as SitePage;
      expect(layoutOf(turned, said)).toBe(layout);
    }
  });

  it("is changed with its name, address and link, and never once someone wrote in it", () => {
    const made = withLayout(exhibit, main, first, "one_object", said);
    expect([made?.first.id, made?.first.title, made?.first.address]).toEqual([
      "f",
      "A closer look",
      "/lamps/a-closer-look",
    ]);
    expect(made?.exhibit.menu?.map((m) => m.label)).toEqual(["Start", "A closer look"]);
    const mine = { ...first, title: "The lamplighter" };
    expect(layoutOf(mine, said)).toBeUndefined();
    expect(withLayout(exhibit, main, mine, "timeline", said)).toBeUndefined();
  });
});

describe("the header", () => {
  it("is plain, in the site's color, until someone chooses", () => {
    expect(headerChoiceOf(exhibit)).toEqual({ color: undefined, photo: undefined });
    expect(withHeader(exhibit, headerChoiceOf(exhibit), false)).toEqual(exhibit);
  });

  it("takes a color with words that can be read on it, and the site's again", () => {
    const cream = withHeader(exhibit, { color: "#f3ead2", photo: undefined }, false);
    expect(cream.look?.colors).toEqual({
      headerBackground: "#f3ead2",
      headerText: "#1a1a1a",
      headerTitle: "#1a1a1a",
    });
    expect(headerChoiceOf(cream).color).toBe("#f3ead2");
    expect(withHeader(cream, { color: undefined, photo: undefined }, false)).toEqual(exhibit);
    expect(inkOn("#042c53")).toBe("#ffffff");
  });

  it("shows its color as a band where the theme's headers have no ground of their own", () => {
    const navy = withHeader(exhibit, { color: "#042c53", photo: undefined }, true);
    expect(navy.header?.picture).toMatchObject({ kind: "color", color: "headerBackground" });
    expect(navy.look?.colors).toEqual({ headerBackground: "#042c53" });
  });

  it("takes a picture, of a record or uploaded, and keeps what else the exhibit has", () => {
    const more = { ...exhibit, look: { fonts: { body: "x" } } } as unknown as Exhibit;
    const photo = { recordId: "r1", description: "The depot" };
    const made = withHeader(more, { color: undefined, photo }, false);
    expect(made.header?.picture).toEqual({ kind: "image", ...photo });
    expect(made.look).toEqual({ fonts: { body: "x" } });
    expect(headerChoiceOf(made).photo).toEqual(photo);
    const uploaded = withHeader(more, { color: undefined, photo: { mediaId: "m1" } }, false);
    expect(uploaded.header?.picture).toEqual({ kind: "image", mediaId: "m1", decorative: true });
  });
});
