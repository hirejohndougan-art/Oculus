// The Storage screen's list of places and its search (S-3200): batches of
// twenty by number, folders left to their boxes, what must be open to see a
// place, and what typed words and a scanned barcode find. All invented.
import { describe, expect, it } from "vitest";
import {
  findPlaces,
  inBatches,
  keysTo,
  looseOnes,
  placesFor,
  treeRows,
  withBarcode,
} from "./placeTree";
import { pathsOf, type StorageLocation, type StorageView } from "./queries";
import { byParent } from "./Storage";

const place = (
  id: string,
  name: string,
  level: number,
  parentId?: string,
  more: Partial<StorageLocation> = {},
): StorageLocation => ({
  id,
  kind: "storage",
  name,
  level,
  ...(parentId === undefined ? {} : { parentId }),
  ...more,
});
const viewOf = (locations: readonly StorageLocation[]): StorageView => ({
  levels: { levels: ["Room", "Shelf", "Box", "Folder"] },
  levelsVersion: 0,
  locations: locations.map((location) => ({ location, version: 1 })),
  profiles: [],
});
const boxes = (numbers: readonly number[], parentId?: string) =>
  numbers.map((n) => place(`b${String(n)}`, `Box ${String(n)}`, 2, parentId));
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const names = (list: ReturnType<typeof inBatches>) =>
  list.map((x) =>
    "places" in x ? `${x.name ?? ""} ${x.from}-${x.to} (${String(x.places.length)})` : x.name,
  );

describe("inBatches", () => {
  it("leaves twenty places as they are, and puts more in batches by number", () => {
    expect(inBatches(null, boxes(upTo(20)))).toHaveLength(20);
    expect(names(inBatches(null, boxes(upTo(45))))).toEqual([
      "Box 1-20 (20)",
      "Box 21-40 (20)",
      "Box 41-60 (5)",
    ]);
  });

  it("keeps a box in its batch when numbers are missing, and leaves out empty batches", () => {
    const list = boxes([...upTo(19), 47, 100, 101]);
    expect(names(inBatches(null, list))).toEqual([
      "Box 1-20 (19)",
      "Box 41-60 (1)",
      "Box 81-100 (1)",
      "Box 101-120 (1)",
    ]);
  });

  it("keeps rooms beside many boxes on their own, first", () => {
    const list = [place("r", "Archive room", 0), ...boxes(upTo(21))];
    expect(names(inBatches(null, list))).toEqual([
      "Archive room",
      "Box 1-20 (20)",
      "Box 21-40 (1)",
    ]);
  });

  it("puts places without numbers in batches by their first and last names, none lost", () => {
    const list = upTo(26).map((n) => {
      const letter = String.fromCharCode(64 + n);
      return place(letter, `Case ${letter}`, 1);
    });
    expect(names(inBatches("r", list))).toEqual([" Case A-Case T (20)", " Case U-Case Z (6)"]);
  });
});

describe("treeRows", () => {
  const view = viewOf([
    place("r", "Archive room", 0),
    place("s", "Shelf A", 1, "r"),
    ...boxes(upTo(25), "s"),
    place("f", "Folder D1-C05", 3, "b3"),
    place("loose", "Folder F2-C17", 3),
  ]);
  const childrenOf = byParent(view.locations);

  it("shows rooms alone until opened, and never a folder", () => {
    const shut = treeRows(view, childrenOf, () => false, new Set());
    expect(shut.map((r) => r.key)).toEqual(["r"]);
    const all = treeRows(view, childrenOf, () => true, new Set());
    expect(all.filter((r) => r.type === "batch")).toHaveLength(2);
    expect(all.filter((r) => r.type === "place")).toHaveLength(27);
    expect(all.some((r) => r.key === "f" || r.key === "loose")).toBe(false);
    expect(looseOnes(view, childrenOf).map((l) => l.id)).toEqual(["loose"]);
  });

  it("opens what a box is in, its batch too, so it is seen", () => {
    const keys = keysTo("b23", view, childrenOf);
    const rows = treeRows(view, childrenOf, (k) => keys.has(k), keys);
    expect(rows.some((r) => r.key === "b23")).toBe(true);
    expect(rows.some((r) => r.key === "b3")).toBe(false);
    // Shut by hand, the batch still says the box is in it.
    const shut = treeRows(view, childrenOf, (k) => k === "r" || k === "s", keys);
    expect(shut.flatMap((r) => (r.type === "batch" ? [r.holds] : []))).toEqual([false, true]);
  });
});

describe("findPlaces", () => {
  const view = viewOf([
    place("b3", "Box 3", 2, undefined, { barcode: "INV-3" }),
    place("b7", "Box 7", 2),
    place("b30", "Box 30", 2),
    place("x", "Folder D1-C05", 3, "b3"),
    place("y", "Folder D1-C05", 3, "b7"),
  ]);
  const path = pathsOf(view);
  const find = (text: string) => findPlaces(view, path, text).map((l) => l.id);

  it("finds a folder in every box that has one, however its name is typed", () => {
    expect(find("d1c05")).toEqual(["x", "y"]);
    expect(find("D1-C05")).toEqual(["x", "y"]);
  });

  it("puts a whole name first, and narrows by the box when no name fits", () => {
    expect(find("box 3")).toEqual(["b3", "b30"]);
    expect(find("box 7 d1-c05")).toEqual(["y"]);
    expect(find("  ")).toEqual([]);
    expect(find("-")).toEqual([]);
    expect(find("nothing like it")).toEqual([]);
  });

  it("takes a scanned barcode whole, in any case", () => {
    expect(withBarcode(view, " inv-3 ")?.id).toBe("b3");
    expect(withBarcode(view, "INV")).toBeUndefined();
  });
});

describe("placesFor", () => {
  const box = place("b", "Box 1", 2, "s");
  const folder = place("f", "Folder 1", 3, "b");
  const view = viewOf([
    place("r", "Room", 0),
    place("s", "Shelf A", 1, "r"),
    place("s2", "Shelf B", 1, "r"),
    box,
    folder,
    { id: "o", kind: "external", name: "Invented studio" },
  ]);

  it("offers only places at a higher level, not where it is, never one outside", () => {
    expect(placesFor(view, [box]).map((l) => l.id)).toEqual(["r", "s2"]);
    expect(placesFor(view, [folder]).map((l) => l.id)).toEqual(["r", "s", "s2"]);
    // Together, only what suits them all.
    expect(placesFor(view, [box, folder]).map((l) => l.id)).toEqual(["r", "s", "s2"]);
  });
});
