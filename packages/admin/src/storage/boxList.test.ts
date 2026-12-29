// The box list's CSV (T-133f2): one row per container with its place, and
// a cell a spreadsheet would run as a formula made text. Invented places.
import { describe, expect, it } from "vitest";
import { boxCsv, boxRows } from "./boxList";
import { pathsOf, type StorageView } from "./queries";

const VIEW: StorageView = {
  levels: { levels: ["Room", "Shelf", "Box"] },
  levelsVersion: 0,
  locations: [
    { location: { id: "r", kind: "storage", name: "Invented Room", level: 0 }, version: 1 },
    {
      location: {
        id: "b",
        kind: "storage",
        name: '=HYPERLINK("x")',
        level: 2,
        parentId: "r",
        container: true,
        barcode: "INV-1",
      },
      version: 2,
    },
  ],
  profiles: [],
};

describe("the box list", () => {
  it("writes one row per container, with formulas made text", () => {
    const rows = boxRows(VIEW);
    expect(rows.map((r) => r.version)).toEqual([2]);
    expect(boxCsv(rows)).toBe(
      'Container,Where,Type,Indicator,Barcode,Profile\r\n"\'=HYPERLINK(""x"")",Invented Room,,,INV-1,\r\n',
    );
  });

  it("works out every path from one look at the locations, however many boxes (S-1886)", () => {
    const boxes = Array.from({ length: 50 }, (_, i) => ({
      location: {
        id: `box-${String(i)}`,
        kind: "storage" as const,
        name: `Box ${String(i)}`,
        parentId: "r",
        container: true as const,
      },
      version: 1,
    }));
    const locations = [...VIEW.locations, ...boxes];
    let looks = 0;
    const map = locations.map.bind(locations);
    locations.map = ((...args: Parameters<typeof map>) => {
      looks += 1;
      return map(...args);
    }) as typeof locations.map;
    const rows = boxRows({ ...VIEW, locations });
    expect(rows.find((r) => r.location.id === "box-7")?.path).toBe("Invented Room › Box 7");
    expect(looks).toBeLessThan(5);
  });

  it("ends at a place said to be in itself or in one that isn't there", () => {
    const place = (id: string, parentId: string) => ({
      location: { id, kind: "storage" as const, name: id, parentId },
      version: 1,
    });
    const path = pathsOf({ ...VIEW, locations: [place("a", "a"), place("b", "gone")] });
    expect([path("a"), path("b"), path("none"), path(undefined)]).toEqual(["a", "b", "", ""]);
  });
});
