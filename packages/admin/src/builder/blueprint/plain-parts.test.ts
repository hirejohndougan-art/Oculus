// A page's parts (S-2970): what is one, moving it, adding between two, and
// the picture's side. Nothing on the page is ever lost by it.
import { describe, expect, it } from "vitest";
import "../words";
import {
  ADDS,
  addBeside,
  canMove,
  movePart,
  partOf,
  partsOf,
  photoChosen,
  photoSide,
  pieceOf,
  turned,
  type El,
} from "./plain-parts";

const w = (id: string, widgetType = "text-editor"): El => ({
  id,
  elType: "widget",
  widgetType,
  settings: {},
});
const col = (id: string, ...elements: readonly El[]): El => ({ id, elType: "column", elements });
const sec = (id: string, ...elements: readonly El[]): El => ({ id, elType: "section", elements });
const PAGE = [
  sec("s1", col("c1", w("intro"), w("list"))),
  sec("s2", col("c2", w("pic", "image")), col("c3", w("said"))),
  sec("s3", col("c4", w("alone"))),
];
const ids = () => {
  let n = 0;
  return () => `new${String((n += 1))}`;
};
const names = (elements: readonly El[]) => partsOf(elements).map((p) => p.id);
/** The widgets in the order they are read. */
const read = (elements: readonly El[]): string[] =>
  elements.flatMap((e) => (e.elType === "widget" ? [e.id] : read(e.elements ?? [])));

describe("a page's parts", () => {
  it("are each element of one column, and a section of several whole", () => {
    expect(names(PAGE)).toEqual(["intro", "list", "s2", "s3"]);
    expect(partOf(PAGE, "said")?.id).toBe("s2");
    expect(partOf(PAGE, "alone")?.id).toBe("s3");
    expect(partOf(PAGE, "s1")).toBeUndefined();
    expect(partOf(PAGE, null)).toBeUndefined();
  });

  it("move past each other, in a section, out of it and past a whole one, and back", () => {
    expect(canMove(PAGE, "intro", -1)).toBe(false);
    expect(canMove(PAGE, "s3", 1)).toBe(false);
    expect(read(movePart(PAGE, "intro", 1, ids()))).toEqual([
      ...["list", "intro", "pic", "said", "alone"],
    ]);
    const down = movePart(PAGE, "list", 1, ids());
    expect(read(down)).toEqual(["intro", "pic", "said", "list", "alone"]);
    // Out of its section it stands in one of its own, and is moved whole from then on.
    const again = partOf(down, "list");
    expect(again?.elType).toBe("section");
    expect(read(movePart(down, again?.id ?? "", -1, ids()))).toEqual([
      ...["intro", "list", "pic", "said", "alone"],
    ]);
    expect(read(movePart(PAGE, "s2", -1, ids()))).toEqual([
      ...["intro", "pic", "said", "list", "alone"],
    ]);
    expect(movePart(PAGE, "s3", 1, ids())).toBe(PAGE);
  });

  it("have something new put after any of them, or at the end, with an ID for everything", () => {
    for (const after of ["intro", "list", "s2", "s3", undefined]) {
      const { elements, open } = addBeside(PAGE, after, pieceOf("photo_words"), ids());
      const order = read(elements);
      expect(order.filter((id) => !id.startsWith("new"))).toEqual(read(PAGE));
      const at =
        after === undefined ? 5 : read(partOf(PAGE, after)?.elements ?? [{ ...w(after) }]).at(-1);
      expect(order[typeof at === "number" ? at : order.indexOf(at ?? "") + 1]).toBe(open);
      const all = (list: readonly El[]): string[] =>
        list.flatMap((e) => [e.id, ...all(e.elements ?? [])]);
      expect(new Set(all(elements)).size).toBe(all(elements).length);
    }
    expect(read(addBeside([], undefined, pieceOf("words"), ids()).elements)).toHaveLength(1);
  });

  it("have something new dropped above any of them", () => {
    for (const before of ["intro", "list", "s2", "s3"]) {
      const { elements, open } = addBeside(PAGE, before, pieceOf("photo_words"), ids(), "before");
      const order = read(elements);
      expect(order.filter((id) => !id.startsWith("new"))).toEqual(read(PAGE));
      const next = read(partOf(PAGE, before)?.elements ?? [w(before)])[0] ?? "";
      const at = order.indexOf(next);
      expect(order.slice(0, at)).toContain(open);
      expect(order[at - 1]).toMatch(/^new/);
    }
  });

  it("have a picture's side changed", () => {
    const part = PAGE[1];
    expect(photoSide(part)).toBe("left");
    expect(photoSide(part && turned(part))).toBe("right");
    expect(photoSide(PAGE[0])).toBeUndefined();
    expect(photoSide(PAGE[2])).toBeUndefined();
  });

  it("keep a chosen photo's caption, source and entry (S-2750)", () => {
    const image = { id: "record:1", url: "/p", alt: "A barn", source: "Source: X", entry: "Y" };
    expect(photoChosen({ ...image, caption: "A barn, 1909" })).toEqual({
      image,
      caption: "A barn, 1909",
      caption_source: "custom",
    });
    // One without a caption clears the last photo's; one that says nothing of it leaves it.
    expect(photoChosen({ ...image, caption: "" })).toEqual({
      image,
      caption: "",
      caption_source: "",
    });
    expect(photoChosen(image)).toEqual({ image });
  });

  it("are all there is to add, each of the page builder's own elements", () => {
    const used = ADDS.map((add) => JSON.stringify(pieceOf(add)).match(/"widgetType":"[\w-]+"/g));
    expect(used.every((u) => u !== null)).toBe(true);
  });
});
