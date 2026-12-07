// The box list's CSV (T-133f2): one row per container with its place, and
// a cell a spreadsheet would run as a formula made text. Invented places.
import { describe, expect, it } from "vitest";
import { boxCsv, boxRows } from "./boxList";
import type { StorageView } from "./queries";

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
});
