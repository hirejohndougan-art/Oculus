// The name watermark (T-158d): the built-in font, the layout on a whole
// picture, and its cut to each rendering. The names are invented.
import { describe, expect, it } from "vitest";
import {
  isLogoCells,
  LOGO_CELL_COLUMNS,
  LOGO_CELL_ROWS,
  logoCells,
  markKey,
  markLayout,
  logoWatermarkKey,
  logoWatermarkLayout,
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

/** An RGBA picture from rows of `#` (the colour given) and `.` (the background given). */
function pixels(
  rows: readonly string[],
  ink: readonly number[],
  paper: readonly number[],
): { width: number; height: number; data: Uint8Array } {
  const width = rows[0]?.length ?? 0;
  const data = new Uint8Array(width * rows.length * 4);
  rows.forEach((row, y) => {
    Array.from(row).forEach((c, x) => {
      data.set(c === "#" ? ink : paper, (y * width + x) * 4);
    });
  });
  return { width, height: rows.length, data };
}

describe("logoCells, logoWatermarkLayout and logoWatermarkKey (T-158d2b2b)", () => {
  it("draws a transparent logo's opaque pixels, cut to them, with a shadow", () => {
    const p = pixels(["....", ".##.", ".#..", "...."], [200, 30, 30, 255], [0, 0, 0, 0]);
    expect(logoCells(p.width, p.height, p.data)).toEqual(["ww.", "wss", ".s."]);
  });

  it("tells an opaque logo from its background by the corners' colour", () => {
    const dark = pixels(["....", ".#.#", "..#.", "...."], [20, 20, 20, 255], [250, 250, 250, 255]);
    // The corners are the paper, so the paper is the background.
    expect(logoCells(dark.width, dark.height, dark.data)).toEqual(["w.w.", ".w.s", "..s."]);
    // A picture of one colour has nothing to draw, nor has a fully clear one.
    const flat = pixels(["##", "##"], [9, 9, 9, 255], [9, 9, 9, 255]);
    expect(logoCells(flat.width, flat.height, flat.data)).toEqual([]);
    const clear = pixels(["##"], [9, 9, 9, 0], [0, 0, 0, 0]);
    expect(logoCells(clear.width, clear.height, clear.data)).toEqual([]);
    expect(logoCells(3, 3, new Uint8Array(4))).toEqual([]);
  });

  it("keeps a large logo within the cell limits, its proportions kept", () => {
    const width = 1000;
    const height = 500;
    const data = new Uint8Array(width * height * 4);
    // A filled disc on a clear ground.
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if ((x - 500) ** 2 + (y - 250) ** 2 < 240 ** 2)
          data.set([0, 0, 0, 255], (y * width + x) * 4);
      }
    }
    const cells = logoCells(width, height, data);
    expect(cells.length).toBeLessThanOrEqual(LOGO_CELL_ROWS + 1);
    expect(cells[0]?.length ?? 0).toBeLessThanOrEqual(LOGO_CELL_COLUMNS + 1);
    // The disc is about as wide as it is tall.
    expect(Math.abs((cells[0]?.length ?? 0) - cells.length)).toBeLessThanOrEqual(2);
  });

  it("lays a logo out in a taller box than a name, and keys it apart", () => {
    const cells = Array.from({ length: 10 }, () => "w".repeat(10));
    const size = { width: 2000, height: 1000 };
    const corner = logoWatermarkLayout(cells, mark, size);
    // 12% of the height: 120 pixels for 10 rows.
    expect(corner?.dot).toBeCloseTo(12);
    expect(corner?.x).toBeCloseTo(2000 - 30 - 120);
    expect(corner?.y).toBeCloseTo(1000 - 30 - 120);
    expect(corner?.opacity).toBe(0.5);
    expect(logoWatermarkLayout([], mark, size)).toBeUndefined();
    const key = logoWatermarkKey(cells, mark);
    expect(key).not.toBe(logoWatermarkKey(["w"], mark));
    expect(key).not.toBe(watermarkKey("LOGO", mark));
  });
});

describe("choosing the logo or the name (T-158d2b2b2)", () => {
  const cells = ["ww.", "wws", ".ss"];
  const size = { width: 1000, height: 800 };
  const logoMark = { kind: "logo", position: "center", opacity: 60 } as const;
  const nameMark = { kind: "name", position: "center", opacity: 60 } as const;

  it("draws the logo's cells only for a logo mark that has them", () => {
    expect(markLayout("Invented Society", logoMark, size, cells)).toEqual(
      logoWatermarkLayout(cells, logoMark, size),
    );
    expect(markKey("Invented Society", logoMark, cells)).toBe(logoWatermarkKey(cells, logoMark));
    // No cells (no logo, or not made yet), or a name mark: the name.
    for (const logo of [undefined, []]) {
      expect(markLayout("Invented Society", logoMark, size, logo)).toEqual(
        watermarkLayout("Invented Society", logoMark, size),
      );
      expect(markKey("Invented Society", logoMark, logo)).toBe(
        watermarkKey("Invented Society", logoMark),
      );
    }
    expect(markLayout("Invented Society", nameMark, size, cells)).toEqual(
      watermarkLayout("Invented Society", nameMark, size),
    );
    expect(markKey("Invented Society", nameMark, cells)).toBe(
      watermarkKey("Invented Society", nameMark),
    );
  });

  it("checks cells read back", () => {
    expect(isLogoCells(cells)).toBe(true);
    const made = logoCells(
      4,
      2,
      new Uint8Array(32).fill(255).map((v, i) => (i % 8 < 4 ? v : 0)),
    );
    expect(made.length === 0 || isLogoCells(made)).toBe(true);
    for (const bad of [
      [],
      [""],
      ["...", "..."],
      ["ww", "w"],
      ["wx"],
      "ww",
      [1],
      Array.from({ length: LOGO_CELL_ROWS + 2 }, () => "w"),
      ["w".repeat(LOGO_CELL_COLUMNS + 2)],
    ]) {
      expect(isLogoCells(bad)).toBe(false);
    }
  });
});
