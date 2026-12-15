// The name watermark (T-158d): the built-in font, the layout on a whole
// picture, and its cut to each rendering. The names are invented.
import { describe, expect, it } from "vitest";
import {
  MAX_WATERMARK_CHARACTERS,
  watermarkCells,
  watermarkKey,
  watermarkLayout,
  watermarkPaths,
  watermarkStep,
  watermarkText,
} from "./watermark.js";

const mark = { kind: "name", position: "bottom_right", opacity: 50 } as const;

describe("watermarkText and watermarkCells", () => {
  it("draws capitals, takes accents off and leaves out what the font hasn't got", () => {
    expect(watermarkText("  Société   d'Histoire — Île ")).toBe("SOCIETE D'HISTOIRE ILE");
    expect(watermarkText("☃☃")).toBe("");
    expect(Array.from(watermarkText("x".repeat(100)))).toHaveLength(MAX_WATERMARK_CHARACTERS);
  });

  it("gives a row of cells per line of dots, with a shadow down and to the right", () => {
    const cells = watermarkCells("I");
    // The I's top bar, and under it the stem with the bar's shadow.
    expect(cells.slice(0, 2)).toEqual([".www..", "..wss."]);
    expect(cells).toHaveLength(8);
    expect(cells.every((row) => row.length === 6)).toBe(true);
    // The bar under the I casts its shadow on the row below.
    expect(cells[7]).toBe("..sss.");
    // Every white dot's neighbour down and right is white or shadow.
    cells.forEach((row, y) => {
      Array.from(row).forEach((c, x) => {
        if (c === "w") expect(["w", "s"]).toContain(cells[y + 1]?.[x + 1]);
      });
    });
    expect(watermarkCells("☃")).toEqual([]);
  });
});

describe("watermarkLayout and watermarkStep", () => {
  const size = { width: 1300, height: 700 };

  it("places the mark inside the picture, at the corner or centre asked for", () => {
    for (const position of [
      "bottom_right",
      "bottom_left",
      "top_right",
      "top_left",
      "center",
    ] as const) {
      const layout = watermarkLayout("Invented Harbour Society", { ...mark, position }, size);
      if (layout === undefined) throw new Error("no layout");
      const w = layout.dot * (layout.cells[0]?.length ?? 0);
      const h = layout.dot * layout.cells.length;
      expect(layout.x).toBeGreaterThanOrEqual(0);
      expect(layout.y).toBeGreaterThanOrEqual(0);
      expect(layout.x + w).toBeLessThanOrEqual(size.width);
      expect(layout.y + h).toBeLessThanOrEqual(size.height);
      expect(w).toBeLessThanOrEqual(size.width * (position === "center" ? 0.6 : 0.4) + 1e-9);
      if (position.startsWith("bottom")) expect(layout.y).toBeGreaterThan(size.height / 2);
      if (position.endsWith("right")) expect(layout.x).toBeGreaterThan(size.width / 2);
      if (position === "center") {
        expect(Math.abs(layout.x + w / 2 - size.width / 2)).toBeLessThan(1e-6);
      }
    }
    expect(layout()).toMatchObject({ opacity: 0.5 });
    expect(watermarkLayout("☃", mark, size)).toBeUndefined();
  });

  const layout = () => watermarkLayout("Invented Harbour Society", mark, size);

  it("cuts the mark to each region, so tiles and sizes show the same cells in the same place", () => {
    const l = layout();
    if (l === undefined) throw new Error("no layout");
    const whole = watermarkStep(l, { x: 0, y: 0, ...size }, { width: 650, height: 350 });
    expect(whole).toMatchObject({ x: l.x / 2, y: l.y / 2, dotX: l.dot / 2, dotY: l.dot / 2 });
    // A tile at full scale over the mark: shifted by the tile's corner.
    const tile = watermarkStep(
      l,
      { x: 1024, y: 512, width: 276, height: 188 },
      { width: 276, height: 188 },
    );
    expect(tile).toMatchObject({ x: l.x - 1024, y: l.y - 512, dotX: l.dot, dotY: l.dot });
    // A tile away from it carries none.
    expect(
      watermarkStep(l, { x: 0, y: 0, width: 512, height: 512 }, { width: 512, height: 512 }),
    ).toBeUndefined();
  });

  it("keys the mark by its place, strength and drawn text", () => {
    expect(watermarkKey("Invented Society", mark)).toBe(watermarkKey("invented   society", mark));
    expect(watermarkKey("Invented Society", mark)).not.toBe(
      watermarkKey("Invented Society", { ...mark, opacity: 60 }),
    );
    expect(watermarkKey("Invented Society", mark)).not.toBe(watermarkKey("Other Society", mark));
  });
});

describe("watermarkPaths (T-158d2b)", () => {
  it("draws each run of cells as one rectangle, moved by the view box's corner", () => {
    const layout = {
      cells: ["ww.w", ".ss."],
      x: 10,
      y: 20,
      dot: 2,
      opacity: 0.5,
    };
    expect(watermarkPaths(layout, 5, 1)).toEqual({
      white: "M15 21h4v2h-4zM21 21h2v2h-2z",
      shadow: "M17 23h4v2h-4z",
    });
  });
});
