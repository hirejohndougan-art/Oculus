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
  const cells = watermarkCells(text);
  const first = cells[0];
  if (first === undefined || size.width < 1 || size.height < 1) return undefined;
  const cols = first.length;
  const rows = cells.length;
  const centre = mark.position === "center";
  const dot = Math.min(
    ((centre ? 0.6 : 0.4) * size.width) / cols,
    ((centre ? 0.12 : 0.08) * size.height) / rows,
  );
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
