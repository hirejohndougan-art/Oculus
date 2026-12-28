/** @vitest-environment jsdom */
// The page's list of sources in the editor (S-2750): added with the first
// thing that needs one, once, and drawn again when what it shows changes.
import { describe, expect, it } from "vitest";
import { citedOn, sourcesKey, withSources } from "./sources";

type Loose = Record<string, unknown> & { elements?: Loose[] };
const widget = (widgetType: string, settings: object = {}, id = widgetType): Loose => ({
  ...{ id, elType: "widget", widgetType, settings },
});
const box = (...elements: Loose[]): Loose => ({
  ...{ id: `b${String(elements.length)}`, elType: "container", settings: {}, elements },
});
const archive = { id: "record:r1", url: "/r1", alt: "", entry: "A family, 1909. Archives." };
const elsewhere = { id: "media:m1", url: "/m1", alt: "", cited: { line: "L", entry: "Crates." } };
const own = { id: "media:m2", url: "/m2", alt: "" };
const EXHIBIT = { all: true, heading: "Sources for this page" };
const PAGE = { all: false, heading: "Sources for this page" };
const listIn = (elements: readonly object[]) =>
  JSON.stringify(elements).split("page-sources").length - 1;

const empty = [box(widget("image"))];
const withImage = (image: object) => [box(widget("image", { image }))];

describe("the list of sources in the editor (S-2750)", () => {
  it("comes at the end of an exhibit's page with its first picture from the archive", () => {
    const after = withSources(empty, withImage(archive), EXHIBIT) as Loose[];
    expect(after).toHaveLength(2);
    expect(after[1]?.elements?.[0]?.elements?.[0]).toMatchObject({
      widgetType: "page-sources",
      settings: { heading: "Sources for this page" },
    });
    // Once: another picture is listed in the one there is.
    const more = [...after, box(widget("image", { image: elsewhere }, "i2"))];
    expect(listIn(withSources(after, more, EXHIBIT))).toBe(1);
  });

  it("goes into a last section headed as sources by hand", () => {
    const typed = {
      ...{ id: "s", elType: "section", settings: {} },
      elements: [
        {
          ...{ id: "c", elType: "column", settings: {} },
          elements: [widget("heading", { title: "Sources" }), widget("text-editor")],
        },
      ],
    };
    const after = withSources([...empty, typed], [...withImage(archive), typed], EXHIBIT);
    expect(after).toHaveLength(2);
    expect((after[1] as Loose).elements?.[0]?.elements?.[2]).toMatchObject({
      widgetType: "page-sources",
      settings: { heading: "" },
    });
  });

  it("isn't given back to someone who took it off, until they add something else", () => {
    const without = withImage(archive);
    const moved = [box(widget("image", { image: archive, width: 5 }))];
    expect(withSources(without, moved, EXHIBIT)).toBe(moved);
    const added = [...moved, box(widget("postcard", { record: { url: "record:r2" } }))];
    expect(listIn(withSources(moved, added, EXHIBIT))).toBe(1);
  });

  it("comes elsewhere only for a picture that has nowhere to say where it is from", () => {
    expect(listIn(withSources(empty, withImage(archive), PAGE))).toBe(0);
    expect(listIn(withSources(empty, withImage(elsewhere), PAGE))).toBe(0);
    const behind = [{ ...box(widget("image")), settings: { background: { image: elsewhere } } }];
    expect(listIn(withSources(empty, behind, PAGE))).toBe(1);
    // A header has none, and a picture with no citation asks for none.
    expect(listIn(withSources(empty, behind, undefined))).toBe(0);
    expect(listIn(withSources(empty, withImage(own), EXHIBIT))).toBe(0);
  });

  it("changes with the pictures, their words and its own entries", () => {
    const list = box(widget("page-sources", { entries: [] }));
    const key = sourcesKey([...withImage(archive), list]);
    expect(sourcesKey(withImage(archive))).toBe("");
    expect(sourcesKey([...withImage(archive), box(widget("page-sources", { entries: [] }))])).toBe(
      key,
    );
    expect(sourcesKey([...withImage({ ...archive, entry: "Reworded" }), list])).not.toBe(key);
    expect(sourcesKey([...empty, list])).not.toBe(key);
    expect(citedOn(withImage({ ...elsewhere, entry: "" }))).toEqual([]);
  });
});
