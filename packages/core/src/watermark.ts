/**
 * The name watermark (T-158d, D-432): text drawn on public pictures by the
 * decoder process, from a small bitmap font built in here (Oculus's own
 * drawing, 5 × 7 dots a letter; no font files from outside).
 *
 * The text is drawn in capitals: letters are folded to upper case and
 * their accents taken off (`é` is drawn `E`), and a character the font
 * hasn't got is left out. Each dot of a letter is white, with a dark
 * shadow one dot down and to the right so it reads on light and dark
 * pictures alike, at the watermark's opacity.
 *
 * The watermark is laid out once on the whole public picture (the
 * adjusted, capped image the image service describes, `watermarkLayout`),
 * then cut to each rendering of a region of it (`watermarkStep`), so every
 * size and every deep-zoom tile shows the same mark in the same place, and
 * a tile shows only its own part of it.
 *
 * Loaded only where a picture has a watermark (`@oculus/core/watermark`),
 * never at one-request start-up.
 */
import type { ImageSize } from "./iiif-image.js";
import type { ImageWatermark } from "./image-rights.js";

/** The font's glyphs: 7 rows of 5 dots (`#` drawn). */
const GLYPHS: Readonly<Record<string, string>> = Object.freeze({
  A: ".###. #...# #...# ##### #...# #...# #...#",
  B: "####. #...# #...# ####. #...# #...# ####.",
  C: ".###. #...# #.... #.... #.... #...# .###.",
  D: "####. #...# #...# #...# #...# #...# ####.",
  E: "##### #.... #.... ####. #.... #.... #####",
  F: "##### #.... #.... ####. #.... #.... #....",
  G: ".###. #...# #.... #.### #...# #...# .####",
  H: "#...# #...# #...# ##### #...# #...# #...#",
  I: ".###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.",
  J: "..### ...#. ...#. ...#. ...#. #..#. .##..",
  K: "#...# #..#. #.#.. ##... #.#.. #..#. #...#",
  L: "#.... #.... #.... #.... #.... #.... #####",
  M: "#...# ##.## #.#.# #.#.# #...# #...# #...#",
  N: "#...# ##..# #.#.# #..## #...# #...# #...#",
  O: ".###. #...# #...# #...# #...# #...# .###.",
  P: "####. #...# #...# ####. #.... #.... #....",
  Q: ".###. #...# #...# #...# #.#.# #..#. .##.#",
  R: "####. #...# #...# ####. #.#.. #..#. #...#",
  S: ".#### #.... #.... .###. ....# ....# ####.",
  T: "##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..",
  U: "#...# #...# #...# #...# #...# #...# .###.",
  V: "#...# #...# #...# #...# #...# .#.#. ..#..",
  W: "#...# #...# #...# #.#.# #.#.# #.#.# .#.#.",
  X: "#...# #...# .#.#. ..#.. .#.#. #...# #...#",
  Y: "#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..",
  Z: "##### ....# ...#. ..#.. .#... #.... #####",
  "0": ".###. #...# #..## #.#.# ##..# #...# .###.",
  "1": "..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.",
  "2": ".###. #...# ....# ...#. ..#.. .#... #####",
  "3": "####. ....# ....# .###. ....# ....# ####.",
  "4": "...#. ..##. .#.#. #..#. ##### ...#. ...#.",
  "5": "##### #.... ####. ....# ....# #...# .###.",
  "6": ".###. #.... #.... ####. #...# #...# .###.",
  "7": "##### ....# ...#. ..#.. .#... .#... .#...",
  "8": ".###. #...# #...# .###. #...# #...# .###.",
  "9": ".###. #...# #...# .#### ....# ....# .###.",
  " ": "..... ..... ..... ..... ..... ..... .....",
  ".": "..... ..... ..... ..... ..... .##.. .##..",
  ",": "..... ..... ..... ..... .##.. ..#.. .#...",
  "'": "..#.. ..#.. .#... ..... ..... ..... .....",
  '"': ".#.#. .#.#. ..... ..... ..... ..... .....",
  "-": "..... ..... ..... .###. ..... ..... .....",
  "&": ".##.. #..#. #.#.. .#... #.#.# #..#. .##.#",
  "(": "...#. ..#.. .#... .#... .#... ..#.. ...#.",
  ")": ".#... ..#.. ...#. ...#. ...#. ..#.. .#...",
  "/": "....# ...#. ...#. ..#.. .#... .#... #....",
  ":": "..... .##.. .##.. ..... .##.. .##.. .....",
  ";": "..... .##.. .##.. ..... .##.. ..#.. .#...",
  "!": "..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..",
  "?": ".###. #...# ....# ...#. ..#.. ..... ..#..",
  "#": ".#.#. .#.#. ##### .#.#. ##### .#.#. .#.#.",
  "+": "..... ..#.. ..#.. ##### ..#.. ..#.. .....",
  "@": ".###. #...# #.### #.#.# #.### #.... .###.",
  "©": ".###. #...# #.##. #.#.. #.##. #...# .###.",
});

/** The glyphs' height and width in dots, and the space between letters. */
const ROWS = 7;
const COLS = 5;
const GAP = 1;
/** The most characters drawn (a long name is cut, never shrunk to nothing). */
export const MAX_WATERMARK_CHARACTERS = 48;

/**
 * The text as the font draws it: capitals, accents taken off, characters
 * the font hasn't got left out, runs of spaces made one, at most
 * `MAX_WATERMARK_CHARACTERS`.
 */
export function watermarkText(text: string): string {
  const folded = Array.from(text.normalize("NFD").toUpperCase())
    .filter((c) => Object.hasOwn(GLYPHS, c))
    .join("")
    .replace(/ +/g, " ")
    .trim();
  return Array.from(folded).slice(0, MAX_WATERMARK_CHARACTERS).join("").trim();
}

/**
 * The text's cells, a row of characters per line of dots: `w` a white dot,
 * `s` its shadow (a dot down and to the right of one, where there is no
 * dot), `.` nothing. One cell wider and taller than the letters, for the
 * shadow. Empty for text with nothing to draw.
 */
export function watermarkCells(text: string): readonly string[] {
  const shown = watermarkText(text);
  if (shown === "") return [];
  const chars = Array.from(shown);
  const width = chars.length * (COLS + GAP) - GAP;
  const dots: boolean[][] = Array.from({ length: ROWS }, () =>
    new Array<boolean>(width).fill(false),
  );
  chars.forEach((c, n) => {
    const rows = (GLYPHS[c] ?? "").split(" ");
    rows.forEach((row, y) => {
      const line = dots[y];
      if (line === undefined) return;
      for (let x = 0; x < COLS; x++) {
        if (row[x] === "#") line[n * (COLS + GAP) + x] = true;
      }
    });
  });
  const at = (x: number, y: number): boolean => dots[y]?.[x] === true;
  const out: string[] = [];
  for (let y = 0; y <= ROWS; y++) {
    let line = "";
    for (let x = 0; x <= width; x++) {
      line += at(x, y) ? "w" : at(x - 1, y - 1) ? "s" : ".";
    }
    out.push(line);
  }
  return out;
}

/** Where the watermark goes on a whole picture, in its pixels. */
export interface WatermarkLayout {
  readonly cells: readonly string[];
  /** The top left corner of the first cell. */
  readonly x: number;
  readonly y: number;
  /** One cell's side. */
  readonly dot: number;
  /** 0.1 to 1. */
  readonly opacity: number;
}

/**
 * The watermark laid out on a picture of `size`: at a corner, a margin of
 * 3% of the shorter side in from the edges, at most 40% of the picture's
 * width (60% in the centre) and 8% of its height (12% in the centre).
 * `undefined` when there is nothing to draw.
 */
export function watermarkLayout(
  text: string,
  mark: ImageWatermark,
  size: ImageSize,
): WatermarkLayout | undefined {
  return cellsLayout(watermarkCells(text), mark, size, false);
}

/**
 * A logo's cells (`logoCells`) laid out on a picture of `size` (T-158d2b2b):
 * as the name is, at a corner or the centre with the same margin, but in a
 * taller box (at most 25% of the picture's width and 12% of its height at a
 * corner, 40% and 25% in the centre), as a logo is rarely a long line.
 */
export function logoWatermarkLayout(
  cells: readonly string[],
  mark: ImageWatermark,
  size: ImageSize,
): WatermarkLayout | undefined {
  return cellsLayout(cells, mark, size, true);
}

function cellsLayout(
  cells: readonly string[],
  mark: ImageWatermark,
  size: ImageSize,
  logo: boolean,
): WatermarkLayout | undefined {
  const first = cells[0];
  if (first === undefined || first.length < 1 || size.width < 1 || size.height < 1) {
    return undefined;
  }
  const cols = first.length;
  const rows = cells.length;
  const centre = mark.position === "center";
  const share = logo
    ? centre
      ? { w: 0.4, h: 0.25 }
      : { w: 0.25, h: 0.12 }
    : centre
      ? { w: 0.6, h: 0.12 }
      : { w: 0.4, h: 0.08 };
  const dot = Math.min((share.w * size.width) / cols, (share.h * size.height) / rows);
  const w = dot * cols;
  const h = dot * rows;
  const margin = 0.03 * Math.min(size.width, size.height);
  const left = mark.position === "top_left" || mark.position === "bottom_left";
  const top = mark.position === "top_left" || mark.position === "top_right";
  const x = centre ? (size.width - w) / 2 : left ? margin : size.width - margin - w;
  const y = centre ? (size.height - h) / 2 : top ? margin : size.height - margin - h;
  return Object.freeze({ cells, x, y, dot, opacity: mark.opacity / 100 });
}

/** The watermark as the decoder draws it on one rendering (in its pixels). */
export interface WatermarkStep {
  readonly cells: readonly string[];
  readonly x: number;
  readonly y: number;
  /** One cell's width and height in the rendering's pixels. */
  readonly dotX: number;
  readonly dotY: number;
  readonly opacity: number;
}

/** A rectangle of the whole picture, in its pixels. */
interface Region {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The layout cut to a rendering of `region` of the whole picture at
 * `output`'s size; `undefined` when the watermark falls outside it.
 */
export function watermarkStep(
  layout: WatermarkLayout,
  region: Region,
  output: ImageSize,
): WatermarkStep | undefined {
  const cols = layout.cells[0]?.length ?? 0;
  const right = layout.x + layout.dot * cols;
  const bottom = layout.y + layout.dot * layout.cells.length;
  if (
    right <= region.x ||
    bottom <= region.y ||
    layout.x >= region.x + region.width ||
    layout.y >= region.y + region.height
  ) {
    return undefined;
  }
  const sx = output.width / region.width;
  const sy = output.height / region.height;
  return Object.freeze({
    cells: layout.cells,
    x: (layout.x - region.x) * sx,
    y: (layout.y - region.y) * sy,
    dotX: layout.dot * sx,
    dotY: layout.dot * sy,
    opacity: layout.opacity,
  });
}

/** The most rows and columns of cells a logo is drawn with (T-158d2b2b), before its shadow. */
export const LOGO_CELL_ROWS = 48;
export const LOGO_CELL_COLUMNS = 192;

/**
 * A logo as watermark cells (T-158d2b2b): its decoded pixels (RGBA, row by
 * row, as the decoder gives them) reduced to at most `LOGO_CELL_ROWS` rows
 * and `LOGO_CELL_COLUMNS` columns of square cells, its proportions kept. A
 * cell is drawn (`w`) when at least half the points read in it are the
 * logo's: opaque (alpha 128 or more) and, for a logo with no transparent
 * pixel at all, unlike its background (the corners' colour) by more than a
 * little. Each drawn cell casts a shadow (`s`) down and to the right, as
 * the name's dots do, so the logo reads as a stamp on light and dark
 * pictures alike (its colours aren't kept). Empty rows and columns around
 * it are cut; empty when nothing is drawn or the pixels don't fit the size.
 */
export function logoCells(width: number, height: number, data: Uint8Array): readonly string[] {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    data.length < width * height * 4
  ) {
    return [];
  }
  const px = (x: number, y: number, c: number): number => data[(y * width + x) * 4 + c] ?? 0;
  let transparent = false;
  for (let i = 3; i < width * height * 4; i += 4) {
    if ((data[i] ?? 0) < 128) {
      transparent = true;
      break;
    }
  }
  const corners: readonly (readonly [number, number])[] = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];
  const background = [0, 1, 2].map(
    (c) => corners.reduce((sum, [x, y]) => sum + px(x, y, c), 0) / corners.length,
  );
  const isLogo = (x: number, y: number): boolean => {
    if (px(x, y, 3) < 128) return false;
    if (transparent) return true;
    const distance =
      Math.abs(px(x, y, 0) - (background[0] ?? 0)) +
      Math.abs(px(x, y, 1) - (background[1] ?? 0)) +
      Math.abs(px(x, y, 2) - (background[2] ?? 0));
    return distance > 96;
  };
  const side = Math.max(1, width / LOGO_CELL_COLUMNS, height / LOGO_CELL_ROWS);
  const cols = Math.max(1, Math.round(width / side));
  const rows = Math.max(1, Math.round(height / side));
  // At most 4 × 4 points read in a cell, so a large logo costs no more than a small one.
  const SAMPLES = 4;
  const dots: boolean[][] = [];
  for (let v = 0; v < rows; v++) {
    const line: boolean[] = [];
    for (let u = 0; u < cols; u++) {
      let hits = 0;
      for (let j = 0; j < SAMPLES; j++) {
        const y = Math.min(height - 1, Math.floor(((v + (j + 0.5) / SAMPLES) * height) / rows));
        for (let i = 0; i < SAMPLES; i++) {
          const x = Math.min(width - 1, Math.floor(((u + (i + 0.5) / SAMPLES) * width) / cols));
          if (isLogo(x, y)) hits++;
        }
      }
      line.push(hits * 2 >= SAMPLES * SAMPLES);
    }
    dots.push(line);
  }
  const rowUsed = dots.map((line) => line.some(Boolean));
  const top = rowUsed.indexOf(true);
  if (top < 0) return [];
  const bottom = rowUsed.lastIndexOf(true);
  let left = cols;
  let right = -1;
  for (const line of dots) {
    line.forEach((d, u) => {
      if (d) {
        left = Math.min(left, u);
        right = Math.max(right, u);
      }
    });
  }
  const at = (u: number, v: number): boolean =>
    u >= left && u <= right && v >= top && v <= bottom && dots[v]?.[u] === true;
  const out: string[] = [];
  for (let v = top; v <= bottom + 1; v++) {
    let line = "";
    for (let u = left; u <= right + 1; u++) {
      line += at(u, v) ? "w" : at(u - 1, v - 1) ? "s" : ".";
    }
    out.push(line);
  }
  return out;
}

/**
 * A stable text naming a logo watermark (T-158d2b2b) by its place, its
 * strength and the cells it draws, for cache keys, as `watermarkKey` names
 * the name's. Callers hash it before it goes into any name.
 */
export function logoWatermarkKey(cells: readonly string[], mark: ImageWatermark): string {
  return `w1|${mark.position}|${String(mark.opacity)}|logo|${cells.join("/")}`;
}

/**
 * Whether a value is a logo's cells as `logoCells` makes them (T-158d2b2b2):
 * at least one row, every row as long, only `w`, `s` and `.`, at most one
 * more row and column than `LOGO_CELL_ROWS` and `LOGO_CELL_COLUMNS` (the
 * shadow), and at least one `w`. What a store reads back is checked with it.
 */
export function isLogoCells(value: unknown): value is readonly string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > LOGO_CELL_ROWS + 1) {
    return false;
  }
  const first: unknown = value[0];
  if (typeof first !== "string") return false;
  const width = first.length;
  if (width < 1 || width > LOGO_CELL_COLUMNS + 1) return false;
  return (
    value.every((row) => typeof row === "string" && row.length === width && /^[ws.]+$/.test(row)) &&
    value.some((row) => (row as string).includes("w"))
  );
}

/**
 * The watermark a picture gets (T-158d2b2b2): the logo's cells when the
 * mark is the logo's and its cells are made, otherwise the name (as it is
 * while the logo's cells are being made, or for a site with no logo).
 */
export function markLayout(
  text: string,
  mark: ImageWatermark,
  size: ImageSize,
  logo?: readonly string[],
): WatermarkLayout | undefined {
  return mark.kind === "logo" && logo !== undefined && logo.length > 0
    ? logoWatermarkLayout(logo, mark, size)
    : watermarkLayout(text, mark, size);
}

/** The cache key of what `markLayout` draws: the logo's when it draws the logo, else the name's. */
export function markKey(text: string, mark: ImageWatermark, logo?: readonly string[]): string {
  return mark.kind === "logo" && logo !== undefined && logo.length > 0
    ? logoWatermarkKey(logo, mark)
    : watermarkKey(text, mark);
}

/**
 * A stable text naming a watermark and the text it draws, for cache keys:
 * the same mark on the same picture has the same key. It may hold any
 * character: callers hash it before it goes into any name.
 */
export function watermarkKey(text: string, mark: ImageWatermark): string {
  return `w1|${mark.position}|${String(mark.opacity)}|${watermarkText(text)}`;
}

/**
 * The layout as two SVG paths (T-158d2b), for a page that draws a picture
 * itself (where pictures are shown directly): the white dots and their
 * shadow, each a run of cells in a row as one rectangle, in the picture's
 * pixels moved by (`dx`, `dy`) (a view box's corner).
 */
export function watermarkPaths(
  layout: WatermarkLayout,
  dx = 0,
  dy = 0,
): { readonly white: string; readonly shadow: string } {
  const n = (v: number): string => String(Math.round(v * 100) / 100);
  const runs = (kind: string): string => {
    const parts: string[] = [];
    layout.cells.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        if (row[x] !== kind) {
          x++;
          continue;
        }
        const start = x;
        while (row[x] === kind) x++;
        const left = layout.x + dx + start * layout.dot;
        const top = layout.y + dy + y * layout.dot;
        parts.push(
          `M${n(left)} ${n(top)}h${n((x - start) * layout.dot)}v${n(layout.dot)}h${n(-(x - start) * layout.dot)}z`,
        );
      }
    });
    return parts.join("");
  };
  return { white: runs("w"), shadow: runs("s") };
}
