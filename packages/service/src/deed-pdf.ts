/**
 * A deed of gift template as a printable blank form (T-069g, D-143), for
 * donors who would rather sign on paper (DEED_TEMPLATES.md: "Any approved
 * template can also be printed as a blank PDF"). The signed paper copy is
 * then scanned into the accession (T-066).
 *
 * The template is checked again here (`validateDeedTemplate`), so a stored
 * row that no longer passes is refused, never drawn. Then, page by page
 * (US Letter, one-inch margins, never smaller than 11 pt):
 *
 * - The template's title, and each section's title. **Staff-only sections
 *   are left out**: they are filled in by staff and never shown to the
 *   donor (D-139), and only they may name staff-only merge fields.
 * - Wording (`heading`, `text`, `agreement`) as text, never as markup: a
 *   merge field becomes its value when the caller gives one (the
 *   organization's and site's names) and otherwise a labelled blank to
 *   write on; a link `[label](https://…)` prints as "label (https://…)".
 *   Links are core's (`deedLinksIn`), taken from the template's own text
 *   before any merge field is filled, so the check and the paper agree and
 *   no value can write one. Labels, option labels and section titles are
 *   wording too. Line breaks in the wording are kept as paragraphs.
 * - Nothing is lost off the page: every line checks for room (a long
 *   agreement runs on to the next page), a label too long for its answer
 *   line goes above it, and a word longer than a line is cut to fit.
 * - Each answer block as its label with room to write: lines for answers,
 *   boxes for choices and agreements, a table for item lists, and for a
 *   signature the signature line, the printed name and the date. A
 *   required block says "(required)"; a block shown only after a certain
 *   answer says which ("Only if you chose … above").
 * - `pageBreak` starts a new page; every page is numbered "Page n of m".
 *
 * Fonts (S-090): the standard Helvetica when every character the donor's
 * form shows is Windows-1252 (English and Spanish), otherwise the bundled
 * Noto Sans (Latin, Latin Extended, Greek, Cyrillic, Vietnamese; OFL-1.1,
 * D-073), with Noto Sans Hebrew and Noto Sans Thai since S-127a (D-536)
 * and Noto Sans Arabic, embedded whole and drawn shaped, since S-127b
 * (D-537), and Noto Sans Devanagari the same way since S-127c (D-538).
 * A right-to-left form runs from the right margin (S-127b).
 * A line with right-to-left letters is drawn in visual order by the
 * Unicode Bidirectional Algorithm (`bidi-js`, MIT), right to left when the
 * template's language is written that way. The font is chosen only from what the donor's form prints, never
 * from staff-only sections or merge values the form doesn't use. Any
 * character no font has (and invisible control and format characters)
 * prints as "?", is counted in `replaced` and listed once in
 * `unprintable`, so a caller can say the printed form isn't faithful.
 * The file is tagged (a structure tree in reading order, S-090). Nothing
 * the template says is run, fetched or embedded: the PDF holds text and
 * lines only, no links, forms, scripts or files.
 */
import {
  DEED_MERGE_FIELDS,
  deedLinksIn,
  validateDeedTemplate,
  type DeedBlock,
  type DeedTemplate,
  type Validated,
} from "@oculus/core";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fontkit, { type Font as FontkitFont } from "@pdf-lib/fontkit";
import bidiModule, { type Bidi } from "bidi-js";
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFOperator,
  PDFOperatorNames as Ops,
  StandardFonts,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setFillingColor,
  setFontAndSize,
  setTextMatrix,
  showText,
  rgb,
  PDFArray,
  type PDFFont,
  type PDFPage,
  type RGB,
  PDFRef,
} from "pdf-lib";
import { MAX_VALUE_LENGTH, printedFontsFilesDir } from "./deed-pdf-load.js";
import { woffToSfnt } from "./woff.js";

/** Values a caller knows for merge fields (a blank form knows the organization's). */
export type DeedPdfValues = Readonly<Partial<Record<(typeof DEED_MERGE_FIELDS)[number], string>>>;

export interface DeedPdf {
  readonly pdf: Uint8Array;
  readonly pages: number;
  /** Characters no bundled font can print, printed as "?" (every one counted). */
  readonly replaced: number;
  /**
   * Which characters were replaced: each one once, in the order they were
   * met, at most `MAX_UNPRINTABLE` of them. A route that serves the PDF
   * warns with this when `replaced` is above zero (S-090).
   */
  readonly unprintable: readonly string[];
  /** The fonts the form is drawn with (S-090): the standard ones, or the bundled Noto Sans. */
  readonly font: "standard" | "noto-sans";
  /**
   * Chinese, Japanese or Korean letters printed as "?" because their fonts
   * (an optional download, S-127d) aren't installed; the form says so too.
   */
  readonly cjkFontsMissing?: boolean;
}

/** How many different replaced characters `DeedPdf.unprintable` lists. */
export const MAX_UNPRINTABLE = 20;

export const PAGE_WIDTH = 612;
export const PAGE_HEIGHT = 792;
export const MARGIN = 72;
export const BODY = 11;
export const SMALL = 11;
export const TITLE = 18;
export const SECTION = 14;
export const LINE = 1.4;
export const INK = rgb(0.1, 0.1, 0.1);

/** What a blank merge field prints as. */
const MERGE_LABELS: Readonly<Record<string, string>> = {
  "organization.name": "organization",
  "organization.address": "organization's address",
  "organization.email": "organization's email",
  "organization.phone": "organization's phone",
  "site.name": "site",
  "donor.name": "your name",
  "donor.address": "your address",
  "donor.email": "your email",
  "donor.phone": "your phone",
  "gift.date": "date of the gift",
  "gift.description": "description of the gift",
  "accession.number": "accession number",
  "representative.name": "representative's name",
  "representative.title": "representative's title",
  today: "date",
};

const SIGNERS: Readonly<Record<string, string>> = {
  donor: "Donor",
  secondDonor: "Second donor",
  executor: "Executor or administrator",
  officer: "Authorized officer",
  interviewer: "Interviewer",
  representative: "For the organization",
};

const COLUMNS: Readonly<Record<string, string>> = {
  description: "Description",
  format: "Format",
  quantity: "Quantity",
  date: "Date",
  dateRange: "Date range",
  condition: "Condition",
  creator: "Creator",
  notes: "Notes",
};

/** The longest merge value drawn: kept in deed-pdf-load.ts, which every caller loads (S-188e). */
export { MAX_VALUE_LENGTH } from "./deed-pdf-load.js";
/** How much of an over-long word is measured at a time when it is cut to fit. */
const CUT_WINDOW = 300;

/** Windows-1252 has these beyond Latin-1 (0x80–0x9F). */
const CP1252_EXTRA = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152,
  0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, 0x017e, 0x0178,
]);

/**
 * What a form is drawn with (S-090). Either the standard Helvetica pair
 * (Windows-1252: English and Spanish) or the bundled Noto Sans (SIL Open
 * Font License, `packages/service/fonts`), one file per script subset, each
 * character taken from the first subset that has it. A character none of
 * them has prints as "?" and is counted.
 */
export interface Face {
  /** The font that draws this code point, or undefined when none can. */
  pick(code: number): PDFFont | undefined;
}

const GLYPH_WIDTHS = new WeakMap<PDFFont, Map<string, number>>();

function glyphWidth(font: PDFFont, char: string): number {
  let widths = GLYPH_WIDTHS.get(font);
  if (!widths) {
    widths = new Map();
    GLYPH_WIDTHS.set(font, widths);
  }
  let width = widths.get(char);
  if (width === undefined) {
    width = font.widthOfTextAtSize(char, 1000);
    widths.set(char, width);
  }
  return width;
}

function isCp1252(code: number): boolean {
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || CP1252_EXTRA.has(code);
}

/** The standard fonts: one font, Windows-1252 (also the signed form's, T-067e). */
export function standardFace(font: PDFFont): Face {
  return { pick: (code) => (isCp1252(code) ? font : undefined) };
}

/** The bundled Noto Sans subsets, in the order a character is looked for, one weight. */
const NOTO_SUBSETS = [
  "latin",
  "latin-ext",
  "greek",
  "cyrillic",
  "vietnamese",
  // S-127a (D-536): Noto Sans Hebrew and Noto Sans Thai, the same way.
  "hebrew",
  "thai",
  // S-127b (D-537): Noto Sans Arabic, embedded whole (see SHAPED_SUBSETS).
  "arabic",
  // S-127c (D-538): Noto Sans Devanagari, embedded whole and shaped the same way.
  "devanagari",
  // S-127e (D-539): the other Indic scripts and Sinhala, the same way.
  "bengali",
  "gurmukhi",
  "gujarati",
  "oriya",
  "tamil",
  "telugu",
  "kannada",
  "malayalam",
  "sinhala",
] as const;

/** The Indic scripts and Sinhala (S-127c, S-127e): shaped, and fontkit's Indic or Universal shaper. */
const INDIC = [
  "devanagari",
  "bengali",
  "gurmukhi",
  "gujarati",
  "oriya",
  "tamil",
  "telugu",
  "kannada",
  "malayalam",
  "sinhala",
] as const;

/**
 * Subsets whose letters take joined forms (S-127b, D-537). pdf-lib's
 * subsetting (fontkit's) writes these glyphs damaged, so such a font is
 * embedded whole, as TrueType (`woffToSfnt`); and pdf-lib lists widths only
 * for glyphs a character maps to straight, so `finishFonts` writes every
 * glyph's width before the file is saved, and lines are measured shaped.
 */
const SHAPED_SUBSETS: ReadonlySet<string> = new Set(["arabic", ...INDIC]);

/**
 * Subsets fontkit shapes with its Indic shaper (Sinhala: its Universal
 * shaper) (S-127c, D-538; S-127e), whose built code calls Babel's
 * `regeneratorRuntime` as a global: it is loaded (`regenerator-runtime`,
 * MIT) only when a form needs one of these.
 */
const INDIC_SUBSETS: ReadonlySet<string> = new Set(INDIC);

/**
 * Zero-width non-joiner and joiner (S-127e): they choose how the letters
 * either side of them join (a half form, an explicit virama, Arabic's
 * joining), so in a run drawn shaped they go to the shaper with the run;
 * anywhere else they print as "?", as other format characters do.
 */
const JOINERS: ReadonlySet<number> = new Set([0x200c, 0x200d]);

/**
 * Signs after which a long word is never cut (S-127e): each script's
 * virama (and Sinhala's al-lakuna), which joins the consonants either side
 * into one conjunct, and the joiners.
 */
const NO_CUT_AFTER =
  /[\u094d\u09cd\u0a4d\u0acd\u0b4d\u0bcd\u0c4d\u0ccd\u0d4d\u0d3b\u0d3c\u0dca\u200c\u200d]/;

let graphemes: Intl.Segmenter | undefined;

/**
 * Where a long word in `text` may be cut, as offsets from 1 to `limit`
 * (S-127e): between user-perceived characters (a letter keeps its vowel
 * signs and marks), never after a virama or a joiner, so a conjunct stays
 * whole. Offsets are code units, below `text.length`.
 */
export function cutPoints(text: string, limit: number): number[] {
  graphemes ??= new Intl.Segmenter("und", { granularity: "grapheme" });
  const cuts: number[] = [];
  for (const { index, segment } of graphemes.segment(text)) {
    if (index > limit) break;
    if (index > 0 && !NO_CUT_AFTER.test(text.slice(index - 1, index))) cuts.push(index);
    if (index + segment.length > limit) break;
  }
  return cuts;
}

/** Sets the global `regeneratorRuntime` fontkit's Indic shaper calls, once, if nothing has. */
export function readyIndicShaping(): void {
  const scope = globalThis as { regeneratorRuntime?: unknown };
  if (scope.regeneratorRuntime !== undefined) return;
  // A CommonJS file with no types, which sets the global itself when first
  // loaded; required here, so nothing loads it until a form needs it.
  const runtime: unknown = createRequire(import.meta.url)("regenerator-runtime");
  scope.regeneratorRuntime ??= runtime;
}

/** The font program behind each font embedded whole, for shaping and measuring (S-127b). */
const SHAPERS = new WeakMap<PDFFont, FontkitFont>();
/** The fonts embedded whole in each document, whose widths `finishFonts` writes. */
const SHAPED_IN = new WeakMap<PDFDocument, PDFFont[]>();
/** Each bundled font's TrueType bytes, made once. */
const SFNT_BYTES = new Map<string, Uint8Array>();

/** fontkit's mark positioner, once its null-anchor guard is in (S-127e). */
let anchorsGuarded = false;

/**
 * A font program to shape and measure with (S-127b), made safe for marks
 * a font gives no anchor on some base (S-127e): OpenType allows a null
 * anchor there, which means "don't attach", but fontkit reads it and
 * throws (Noto Sans Gurmukhi's and Malayalam's vowel signs over some
 * conjuncts). Its mark positioner is shared by every font, so it is
 * wrapped once: a mark with a null anchor is left where the shaper put it.
 */
export function shaperFor(sfnt: Uint8Array): FontkitFont {
  const shaper = fontkit.create(sfnt);
  if (!anchorsGuarded) {
    const engine = (
      shaper as unknown as { _layoutEngine?: { engine?: { GPOSProcessor?: unknown } } }
    )._layoutEngine?.engine;
    const processor = engine?.GPOSProcessor;
    if (processor !== null && typeof processor === "object") {
      const proto = Object.getPrototypeOf(processor) as {
        applyAnchor?: (
          this: unknown,
          mark: { markAnchor?: unknown },
          base: unknown,
          at: number,
        ) => void;
      };
      const apply = proto.applyAnchor;
      if (typeof apply === "function") {
        proto.applyAnchor = function (this: unknown, mark, base, at) {
          if (base === null || base === undefined) return;
          if (mark.markAnchor === null || mark.markAnchor === undefined) return;
          apply.call(this, mark, base, at);
        };
        anchorsGuarded = true;
      }
    }
  }
  return shaper;
}

/** Whether `font` is one embedded whole and drawn shaped (Arabic, Devanagari). */
export function isShaped(font: PDFFont): boolean {
  return SHAPERS.has(font);
}
const NOTO_FILES = new URL("../fonts/", import.meta.url);
const NOTO_BYTES = new Map<string, Uint8Array>();

/** FONTS.json's SHA-256 for each bundled font file (read once). */
let fontHashes: ReadonlyMap<string, string> | undefined;
function expectedFontHash(name: string): string | undefined {
  if (fontHashes === undefined) {
    const list = JSON.parse(readFileSync(new URL("FONTS.json", NOTO_FILES), "utf8")) as {
      files?: Record<string, { sha256?: unknown }>;
    };
    fontHashes = new Map(
      Object.entries(list.files ?? {}).flatMap(([file, entry]) =>
        typeof entry.sha256 === "string" ? [[file, entry.sha256] as const] : [],
      ),
    );
  }
  return fontHashes.get(name);
}

/** Whether `bytes` are the font file FONTS.json lists as `name` (its SHA-256). */
export function fontMatches(name: string, bytes: Uint8Array): boolean {
  const want = expectedFontHash(name);
  return want !== undefined && createHash("sha256").update(bytes).digest("hex") === want;
}

/**
 * A bundled font file's bytes, checked against FONTS.json's SHA-256 when
 * read (S-164): a file changed or swapped on disk, or one FONTS.json
 * doesn't list, is refused, never embedded in a donor's form.
 */
export function notoFile(subset: string, weight: 400 | 700): Uint8Array {
  const name = `noto-sans-${subset}-${String(weight)}-normal.woff`;
  let bytes = NOTO_BYTES.get(name);
  if (bytes === undefined) {
    const read = new Uint8Array(readFileSync(new URL(name, NOTO_FILES)));
    if (!fontMatches(name, read)) {
      throw new Error(`The bundled font ${name} doesn't match FONTS.json.`);
    }
    bytes = read;
    NOTO_BYTES.set(name, bytes);
  }
  return bytes;
}

/** Code points each Noto subset has a glyph for (read once from the font files). */
const NOTO_COVERAGE = new Map<string, ReadonlySet<number>>();
async function notoCoverage(subset: string): Promise<ReadonlySet<number>> {
  let covered = NOTO_COVERAGE.get(subset);
  if (covered === undefined) {
    const probe = await PDFDocument.create();
    probe.registerFontkit(fontkit);
    const font = await probe.embedFont(notoFile(subset, 400), { subset: false });
    covered = new Set(font.getCharacterSet());
    NOTO_COVERAGE.set(subset, covered);
  }
  return covered;
}

/** Control and format characters, which no face draws (they print as "?"). */
const INVISIBLE = /^[\p{Cc}\p{Cf}]$/u;

/** Whether the bundled Noto Sans has a glyph for `code`, and in which subset. */
async function notoSubsetFor(code: number): Promise<string | undefined> {
  if (INVISIBLE.test(String.fromCodePoint(code))) return undefined;
  for (const subset of NOTO_SUBSETS) {
    if ((await notoCoverage(subset)).has(code)) return subset;
  }
  return undefined;
}

/**
 * The font that draws `char`, after a character drawn in `previous`: a
 * joiner stays in a run drawn shaped (S-127e); anything a face lacks is
 * drawn as its "?".
 */
function fontFor(face: Face, char: string, previous: PDFFont | undefined): PDFFont | undefined {
  const code = char.codePointAt(0) ?? 0x3f;
  if (JOINERS.has(code) && previous !== undefined && SHAPERS.has(previous)) return previous;
  return face.pick(code) ?? face.pick(0x3f);
}

/**
 * How wide `text` is drawn at `size`: its characters' widths added up.
 * pdf-lib's own `widthOfTextAtSize` takes kerning off between pairs, but
 * it writes a line as one plain string, which viewers draw without
 * kerning, so its figure is too small ("P." pairs by about a fifth) and a
 * line that "fits" by it can run past the margin.
 */
export function widthOf(face: Face, text: string, size: number): number {
  let total = 0;
  // Letters in a font drawn shaped (Arabic) are measured together, as joined.
  let shaped: { font: FontkitFont; text: string } | undefined;
  const flush = (): void => {
    if (shaped === undefined) return;
    let units = 0;
    for (const position of shaped.font.layout(shaped.text).positions) units += position.xAdvance;
    total += (units * 1000) / shaped.font.unitsPerEm;
    shaped = undefined;
  };
  let previous: PDFFont | undefined;
  for (const char of text) {
    const font = fontFor(face, char, previous);
    if (font === undefined) continue;
    previous = font;
    const shaper = SHAPERS.get(font);
    if (shaper !== undefined) {
      if (shaped?.font !== shaper) {
        flush();
        shaped = { font: shaper, text: "" };
      }
      shaped.text += char;
      continue;
    }
    flush();
    total += glyphWidth(font, char === "" ? "?" : char);
  }
  flush();
  return (total * size) / 1000;
}

/** Each page's resource name for each font drawn shaped on it. */
const FONT_KEYS = new WeakMap<PDFPage, Map<PDFFont, PDFName>>();

/**
 * Draws one run of text from `x`, as pdf-lib's `drawText` does, except
 * that a run in a font drawn shaped (Arabic, S-127b) is laid out by fontkit
 * and each glyph put where the layout says: pdf-lib would write the glyphs
 * one after another and lose where the font places its dots and marks.
 */
export function drawRun(
  page: PDFPage,
  run: { font: PDFFont; text: string },
  x: number,
  y: number,
  size: number,
  color: RGB = INK,
): void {
  const shaper = SHAPERS.get(run.font);
  if (shaper === undefined) {
    page.drawText(run.text, { x, y, size, font: run.font, color });
    return;
  }
  let keys = FONT_KEYS.get(page);
  if (keys === undefined) {
    keys = new Map();
    FONT_KEYS.set(page, keys);
  }
  let key = keys.get(run.font);
  if (key === undefined) {
    key = page.node.newFontDictionary(run.font.name, run.font.ref);
    keys.set(run.font, key);
  }
  const scale = size / shaper.unitsPerEm;
  const laid = shaper.layout(run.text);
  const ops = [pushGraphicsState(), beginText(), setFillingColor(color), setFontAndSize(key, size)];
  let pen = x;
  laid.glyphs.forEach((glyph, i) => {
    const position = laid.positions[i];
    const at = pen + (position?.xOffset ?? 0) * scale;
    ops.push(
      setTextMatrix(1, 0, 0, 1, at, y + (position?.yOffset ?? 0) * scale),
      showText(PDFHexString.of(glyph.id.toString(16).padStart(4, "0"))),
    );
    pen += (position?.xAdvance ?? glyph.advanceWidth) * scale;
  });
  ops.push(endText(), popGraphicsState());
  page.pushOperators(...ops);
}

/** A downloaded CJK font in a file being made: its bytes, and the glyphs drawn with it so far. */
interface CjkInUse {
  readonly font: PDFFont;
  readonly bytes: Uint8Array;
  readonly widths: Map<number, number>;
}
const CJK_IN = new WeakMap<PDFDocument, CjkInUse[]>();

/**
 * Embeds a downloaded CJK font (S-127d, D-840), noting each glyph it lays
 * out: `finishFonts` then puts only those in the file. pdf-lib lists only
 * the letters laid out, too, not the font's twenty thousand.
 */
async function embedCjkFont(doc: PDFDocument, bytes: Uint8Array, name: string): Promise<PDFFont> {
  const widths = new Map<number, number>();
  const letters = new Set<number>();
  doc.registerFontkit({
    create(data: Uint8Array) {
      const made = fontkit.create(data);
      const layout = made.layout.bind(made);
      made.layout = (...given: Parameters<typeof layout>) => {
        const laid = layout(...given);
        for (const char of given[0]) letters.add(char.codePointAt(0) ?? 0);
        for (const glyph of laid.glyphs) widths.set(glyph.id, glyph.advanceWidth);
        return laid;
      };
      Object.defineProperty(made, "characterSet", {
        get: () => [...letters].sort((a, b) => a - b),
      });
      return made;
    },
  });
  const font = await doc.embedFont(bytes, { subset: false, customName: name });
  doc.registerFontkit(fontkit);
  CJK_IN.set(doc, [...(CJK_IN.get(doc) ?? []), { font, bytes, widths }]);
  return font;
}

/**
 * Puts the font program with only the glyphs drawn in place of the whole
 * font pdf-lib embeds, numbered as the file numbers them (`cffKeeping`).
 */
async function finishCjkFont(doc: PDFDocument, used: CjkInUse): Promise<void> {
  const { cffKeeping, cffTableOf } = await import("./cff-keep.js");
  await used.font.embed();
  const type0 = doc.context.lookup(used.font.ref, PDFDict);
  const cidFont = type0.lookup(PDFName.of("DescendantFonts"), PDFArray).lookup(0, PDFDict);
  // pdf-lib takes the font for a TrueType one; it is a CFF one, without that map.
  cidFont.set(PDFName.of("Subtype"), PDFName.of("CIDFontType0"));
  cidFont.delete(PDFName.of("CIDToGIDMap"));
  const ids = [...used.widths.keys()].sort((a, b) => a - b);
  // These fonts are drawn on a grid of 1000, the PDF's own.
  cidFont.set(
    PDFName.of("W"),
    doc.context.obj(ids.flatMap((id) => [id, [used.widths.get(id) ?? 1000]])),
  );
  const descriptor = cidFont.lookup(PDFName.of("FontDescriptor"), PDFDict);
  const file = descriptor.get(PDFName.of("FontFile2")) ?? descriptor.get(PDFName.of("FontFile3"));
  if (!(file instanceof PDFRef)) throw new Error("The font wasn't embedded.");
  descriptor.delete(PDFName.of("FontFile2"));
  descriptor.set(PDFName.of("FontFile3"), file);
  doc.context.assign(
    file,
    doc.context.flateStream(cffKeeping(cffTableOf(used.bytes), new Set(ids)), {
      Subtype: "CIDFontType0C",
    }),
  );
}

/**
 * Writes every glyph's width into each font embedded whole (S-127b):
 * pdf-lib lists only glyphs a character maps to straight, and a viewer
 * spaces the others (Arabic's joined forms) as a full em. Call it after
 * the last thing is drawn and before the file is saved; nothing drawn
 * after it may use those fonts.
 */
export async function finishFonts(doc: PDFDocument): Promise<void> {
  for (const font of CJK_IN.get(doc) ?? []) await finishCjkFont(doc, font);
  for (const font of SHAPED_IN.get(doc) ?? []) {
    const shaper = SHAPERS.get(font);
    if (shaper === undefined) continue;
    await font.embed();
    const type0 = doc.context.lookup(font.ref, PDFDict);
    const descendants = type0.lookup(PDFName.of("DescendantFonts"), PDFArray);
    const cidFont = descendants.lookup(0, PDFDict);
    const widths: number[] = [];
    for (let id = 0; id < shaper.numGlyphs; id += 1) {
      widths.push(Math.round((shaper.getGlyph(id).advanceWidth * 1000) / shaper.unitsPerEm));
    }
    cidFont.set(PDFName.of("W"), doc.context.obj([0, widths]));
  }
}

/** A line's direction: right to left for a template in Hebrew, Arabic and the like (S-127a). */
export type LineDirection = "ltr" | "rtl";

/** Languages written right to left (their primary subtag). */
const RTL_LANGUAGES = new Set(["ar", "dv", "fa", "he", "iw", "ps", "sd", "ug", "ur", "yi"]);

/** The direction a template's language (a BCP 47 tag) is written in. */
export function directionOf(language: string): LineDirection {
  return RTL_LANGUAGES.has(language.split("-")[0]?.toLowerCase() ?? "") ? "rtl" : "ltr";
}

/** Letters written right to left (Hebrew, Arabic, Syriac, Thaana, NKo, and their presentation forms). */
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
/** Hebrew and Arabic letters, whose runs fontkit itself lays out right to left. */
const RTL_SCRIPT = /[\u0590-\u06ff\u0750-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

// bidi-js is CommonJS: its module.exports is the factory its types call the default export.
const bidiFactory = bidiModule as unknown as () => Bidi;
let bidi: Bidi | undefined;

/**
 * `text` split where the font changes, in the order the runs are drawn
 * from left to right (S-127a): a line with no right-to-left letter in a
 * left-to-right form is as before. Otherwise the Unicode Bidirectional
 * Algorithm gives each character its level and the visual order; a run of
 * Hebrew or Arabic letters is handed over in reading order, because
 * fontkit lays such a run out right to left itself, and any other run
 * read right to left (spaces, punctuation, digits' neighbours) is given in
 * visual order with its brackets mirrored. Arabic and Persian digits read
 * left to right (an even level), but fontkit lays them out right to left as
 * it does the letters, so they are handed over turned round (S-1710: a deed
 * dated ۱۴۰۲ printed ۲۰۴۱).
 */
export function visualRuns(
  face: Face,
  text: string,
  direction: LineDirection = "ltr",
): { font: PDFFont; text: string }[] {
  if (direction === "ltr" && !RIGHT_TO_LEFT.test(text)) return runsOf(face, text);
  bidi ??= bidiFactory();
  const levels = bidi.getEmbeddingLevels(text, direction);
  const mirrored = bidi.getMirroredCharactersMap(text, levels.levels);
  // Code unit order, reordered: a surrogate pair is kept together after.
  const order = [...Array(text.length).keys()];
  for (const [start = 0, end = -1] of bidi.getReorderSegments(text, levels)) {
    const part = order.slice(start, end + 1).reverse();
    order.splice(start, part.length, ...part);
  }
  const chars: { char: string; odd: boolean }[] = [];
  for (const at of order) {
    const code = text.charCodeAt(at);
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    const char = code >= 0xd800 && code <= 0xdbff ? text.slice(at, at + 2) : text.charAt(at);
    chars.push({ char: mirrored.get(at) ?? char, odd: ((levels.levels[at] ?? 0) & 1) === 1 });
  }
  const runs: { font: PDFFont; text: string; odd: boolean }[] = [];
  for (const { char, odd } of chars) {
    const font = fontFor(face, char, runs.at(-1)?.font);
    if (font === undefined) continue;
    const last = runs.at(-1);
    if (last?.font === font && last.odd === odd) last.text += char;
    else runs.push({ font, text: char, odd });
  }
  return runs.map((run) => ({
    font: run.font,
    // fontkit reverses a run with Hebrew or Arabic characters in it, their
    // digits too: give it turned round, so it is drawn in visual order.
    text: RTL_SCRIPT.test(run.text) ? Array.from(run.text).reverse().join("") : run.text,
  }));
}

/**
 * One line of `text` from `x` on `page`, a run for each font it needs, in
 * the order it is read (S-1711): labels, cards and page numbers, which no
 * `Writer` draws, put the words of a Hebrew or Arabic name back to front
 * when they drew its runs as they are written.
 */
export function drawLine(
  page: PDFPage,
  face: Face,
  text: string,
  x: number,
  y: number,
  size: number,
  color: RGB = INK,
): void {
  let at = x;
  for (const run of visualRuns(face, text)) {
    drawRun(page, run, at, y, size, color);
    at += widthOf(face, run.text, size);
  }
}

/** `text` split where the font changes (a line may mix scripts). */
export function runsOf(face: Face, text: string): { font: PDFFont; text: string }[] {
  const runs: { font: PDFFont; text: string }[] = [];
  for (const char of text) {
    const font = fontFor(face, char, runs.at(-1)?.font);
    if (font === undefined) continue;
    const last = runs.at(-1);
    if (last?.font === font) last.text += char;
    else runs.push({ font, text: char });
  }
  return runs;
}

/** A node of the structure tree (S-090): a role, its children and the marked content that is its own. */
interface StructNode {
  readonly role: string;
  readonly ref: PDFRef;
  readonly kids: (StructNode | { readonly pageIndex: number; readonly mcid: number })[];
}

/** Draws text and lines onto US Letter pages, tagged (shared with the signed form, T-067e). */
export class Writer {
  page!: PDFPage;
  y = 0;
  replaced = 0;
  readonly unprintable: string[] = [];
  /** Nothing drawn on the current page yet. */
  blank = true;
  /** A page break asked for, taken when something is next drawn. */
  breakPending = false;
  readonly pages: PDFPage[] = [];
  /** Right to left for a template in a language written that way (S-127a); else left to right. */
  direction: LineDirection = "ltr";
  /** The structure tree being built, and the elements open now (the document at the bottom). */
  readonly document: StructNode;
  private readonly open_: StructNode[];
  /** Marked-content IDs used so far on each page, and who owns each (for the parent tree). */
  private readonly mcids: StructNode[][] = [];

  /**
   * `tagged` false: no marked content and no object numbers set aside for
   * a structure tree. Both forms are tagged since S-164.
   */
  constructor(
    readonly doc: PDFDocument,
    readonly regular: Face,
    readonly bold: Face,
    readonly tagged = true,
  ) {
    this.document = {
      role: "Document",
      ref: tagged ? doc.context.nextRef() : PDFRef.of(0),
      kids: [],
    };
    this.open_ = [this.document];
    this.newPage();
  }

  newPage(): void {
    this.page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.pages.push(this.page);
    this.mcids.push([]);
    this.y = PAGE_HEIGHT - MARGIN;
    this.blank = true;
    this.breakPending = false;
  }

  /** Starts a structure element (a heading, a paragraph, a table, …) that what is drawn next belongs to. */
  begin(role: string): void {
    if (!this.tagged) return;
    const node: StructNode = { role, ref: this.doc.context.nextRef(), kids: [] };
    this.open_.at(-1)?.kids.push(node);
    this.open_.push(node);
  }

  /** Ends the structure element begun last. */
  end(): void {
    if (this.tagged && this.open_.length > 1) this.open_.pop();
  }

  /** Who owns each marked-content ID on a page, in ID order (the parent tree's entry for the page). */
  parentsOnPage(index: number): readonly StructNode[] {
    return this.mcids[index] ?? [];
  }

  /** `draw`'s marks on the page as content of the open element (one marked-content sequence). */
  private marked(draw: () => void, actualText?: string): void {
    if (!this.tagged) {
      draw();
      return;
    }
    const owner = this.open_.at(-1) ?? this.document;
    const pageIndex = this.pages.length - 1;
    const onPage = this.mcids[pageIndex] ?? [];
    const mcid = onPage.length;
    onPage.push(owner);
    owner.kids.push({ pageIndex, mcid });
    this.page.pushOperators(
      PDFOperator.of(Ops.BeginMarkedContentSequence, [
        PDFName.of(owner.role),
        // An inline dictionary: the operator writes it as one, though its type says names and arrays only.
        (actualText === undefined
          ? this.doc.context.obj({ MCID: mcid })
          : this.doc.context.obj({
              MCID: mcid,
              ActualText: PDFHexString.fromText(actualText),
            })) as unknown as PDFArray,
      ]),
    );
    draw();
    this.page.pushOperators(PDFOperator.of(Ops.EndMarkedContent));
  }

  /** `draw`'s marks as an artifact: lines, boxes and page numbers, which a reader skips. */
  artifact(draw: () => void, page: PDFPage = this.page): void {
    if (!this.tagged) {
      draw();
      return;
    }
    page.pushOperators(PDFOperator.of(Ops.BeginMarkedContent, [PDFName.of("Artifact")]));
    draw();
    page.pushOperators(PDFOperator.of(Ops.EndMarkedContent));
  }

  /**
   * Room for `height` more points, else a new page. A page break asked
   * for is taken here, just before something is drawn, so a break with
   * nothing after it (or only staff-only sections) adds no empty page.
   */
  room(height: number): void {
    if (this.breakPending) {
      this.breakPending = false;
      if (!this.blank) {
        this.newPage();
        return;
      }
    }
    if (this.y - height < MARGIN + 24 && !this.blank) this.newPage();
  }

  /**
   * Where something `width` wide that starts `x` from the left in a
   * left-to-right form starts on the page: the same place, or in a right to
   * left form its mirror image, so lines, boxes and tables run from the
   * right margin (S-127b).
   */
  place(x: number, width: number): number {
    return this.direction === "rtl" ? PAGE_WIDTH - x - width : x;
  }

  /**
   * One line of text at the current height, a run for each font it needs;
   * in a right-to-left form it ends where a left-to-right line would start
   * (`place`), so it is aligned right (S-127b).
   */
  text(line: string, x: number, size: number, face: Face, y: number = this.y): void {
    this.blank = false;
    const runs = visualRuns(face, line, this.direction);
    const widths = runs.map((run) => widthOf(face, run.text, size));
    const total = widths.reduce((a, b) => a + b, 0);
    // A line with joined letters (Arabic) also carries its text as written:
    // its joined forms map back to no character of their own (S-127b).
    const actualText = runs.some((run) => isShaped(run.font)) ? line : undefined;
    this.marked(() => {
      let at = this.place(x, total);
      runs.forEach((run, i) => {
        drawRun(this.page, run, at, y, size);
        at += widths[i] ?? 0;
      });
    }, actualText);
  }

  /** Text the fonts can print: other characters become "?" (counted, and listed once each). */
  printable(text: string): string {
    let out = "";
    // Composed first: "n" plus a combining tilde is the "ñ" the fonts have.
    for (const char of text.normalize("NFC").replace(/\s+/g, " ")) {
      const code = char.codePointAt(0) ?? 0x3f;
      if (this.regular.pick(code) !== undefined) {
        out += char;
      } else {
        out += "?";
        this.replaced += 1;
        if (!this.unprintable.includes(char) && this.unprintable.length < MAX_UNPRINTABLE) {
          this.unprintable.push(char);
        }
      }
    }
    return out;
  }

  /** `printable`, for measuring only (nothing counted). */
  measured(text: string): string {
    const before = this.replaced;
    const listed = this.unprintable.length;
    const out = this.printable(text);
    this.replaced = before;
    this.unprintable.length = listed;
    return out;
  }

  /** Lines of `text` wrapped to `width` at `size`. */
  wrap(text: string, face: Face, size: number, width: number): string[] {
    const words = this.printable(text)
      .split(" ")
      .filter((w) => w !== "");
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const next = line === "" ? word : `${line} ${word}`;
      if (widthOf(face, next, size) <= width) {
        line = next;
        continue;
      }
      if (line !== "") lines.push(line);
      // A single word wider than the line is cut into pieces that fit:
      // the longest fitting start of its next CUT_WINDOW characters, found
      // by halving, so a word of any allowed length takes little time.
      let rest = word;
      for (;;) {
        const head = rest.slice(0, CUT_WINDOW);
        if (rest.length <= CUT_WINDOW && widthOf(face, head, size) <= width) break;
        // Only where a cut keeps letters with their signs and conjuncts
        // whole (S-127e); at least one such piece, even if it is too wide.
        const cuts = cutPoints(rest.slice(0, CUT_WINDOW + 32), head.length);
        let low = 0;
        let high = cuts.length - 1;
        while (low < high) {
          const middle = Math.ceil((low + high) / 2);
          if (widthOf(face, head.slice(0, cuts[middle]), size) <= width) low = middle;
          else high = middle - 1;
        }
        const cut = cuts[low] ?? head.length;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
        if (rest === "") break;
      }
      line = rest;
    }
    if (line !== "") lines.push(line);
    return lines;
  }

  /**
   * `text` as wrapped lines, its own line breaks kept: each line of the
   * wording is a paragraph, and one or more empty lines between two are
   * one "" here (half a line of space).
   */
  wrapAll(text: string, face: Face, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const part of text.split(/\r\n|\r|\n/)) {
      const wrapped = this.wrap(part, face, size, width);
      if (wrapped.length > 0) lines.push(...wrapped);
      else if (lines.length > 0 && lines.at(-1) !== "") lines.push("");
    }
    while (lines.at(-1) === "") lines.pop();
    return lines;
  }

  /**
   * Wording as lines: one structure element (a paragraph, or the heading
   * level `role` names) however many lines or pages it runs over.
   */
  paragraph(
    text: string,
    options: { size?: number; bold?: boolean; indent?: number; role?: string } = {},
  ): void {
    const size = options.size ?? BODY;
    const face = options.bold === true ? this.bold : this.regular;
    const indent = options.indent ?? 0;
    this.begin(options.role ?? "P");
    for (const line of this.wrapAll(text, face, size, PAGE_WIDTH - 2 * MARGIN - indent)) {
      if (line === "") {
        this.y -= size * LINE * 0.5;
        continue;
      }
      this.room(size * LINE);
      this.y -= size * LINE;
      this.text(line, MARGIN + indent, size, face);
    }
    this.end();
  }

  gap(points: number): void {
    this.y -= points;
  }

  /** A line to write on, `width` points long (the text width by default). */
  writeLine(label?: string, width = PAGE_WIDTH - 2 * MARGIN): void {
    // A label that would leave less than 100 points to write on goes above
    // the line, wrapped, and the line takes the whole width.
    let beside: string | undefined;
    if (label !== undefined) {
      const fits =
        !/[\r\n]/.test(label.trim()) &&
        widthOf(this.regular, this.measured(label), SMALL) + 8 <= width - 100;
      if (fits) beside = label;
      else {
        this.room(BODY * LINE + BODY * 2.4);
        this.paragraph(label);
      }
    }
    this.room(BODY * 2.4);
    this.y -= BODY * 2.2;
    this.blank = false;
    let x = MARGIN;
    if (beside !== undefined) {
      const text = this.printable(beside);
      this.begin("P");
      this.text(text, x, SMALL, this.regular);
      this.end();
      x += widthOf(this.regular, text, SMALL) + 8;
    }
    const from = this.place(x, MARGIN + width - x);
    this.artifact(() => {
      this.page.drawLine({
        start: { x: from, y: this.y - 2 },
        end: { x: from + MARGIN + width - x, y: this.y - 2 },
        thickness: 0.7,
        color: INK,
      });
    });
  }

  /** A box to tick, then its wrapped label. */
  box(label: string): void {
    const lines = this.wrapAll(label, this.regular, BODY, PAGE_WIDTH - 2 * MARGIN - 22);
    // The box with its first two lines together; after that each line
    // checks for room, so a long agreement runs on to the next page.
    this.room(BODY * LINE * Math.min(2, Math.max(1, lines.length)) + 4);
    this.y -= BODY * LINE;
    this.blank = false;
    this.artifact(() => {
      this.page.drawRectangle({
        x: this.place(MARGIN, 10),
        y: this.y - 1,
        width: 10,
        height: 10,
        borderColor: INK,
        borderWidth: 0.8,
      });
    });
    this.begin("P");
    lines.forEach((line, i) => {
      if (line === "") {
        this.y -= BODY * LINE * 0.5;
        return;
      }
      if (i > 0) {
        this.room(BODY * LINE);
        this.y -= BODY * LINE;
      }
      this.text(line, MARGIN + 18, BODY, this.regular);
    });
    this.end();
  }

  table(columns: readonly string[], rows: number): void {
    const width = PAGE_WIDTH - 2 * MARGIN;
    const height = BODY * 2.2;
    this.room(height * (rows + 1) + 4);
    this.blank = false;
    // Each column as wide as its heading needs (all eight fit the page),
    // and what is left shared out, twice as much to the description.
    const headings = columns.map((c) => this.printable(COLUMNS[c] ?? c));
    const needed = headings.map((h) => widthOf(this.bold, h, SMALL) + 8);
    const shares = columns.map((c) => (c === "description" ? 2 : 1));
    const spare = Math.max(0, width - needed.reduce((a, b) => a + b, 0));
    const share = spare / shares.reduce((a, b) => a + b, 0);
    const widths = needed.map((n, i) => n + (shares[i] ?? 1) * share);
    const top = this.y - 4;
    this.begin("Table");
    for (let r = 0; r <= rows; r += 1) {
      // The heading row is a row of headings; the rows to fill in are empty cells, so nothing to read.
      if (r === 0) {
        this.begin("TR");
      }
      let x = MARGIN;
      const y = top - (r + 1) * height;
      columns.forEach((c, i) => {
        const w = widths[i] ?? 0;
        this.artifact(() => {
          this.page.drawRectangle({
            x: this.place(x, w),
            y,
            width: w,
            height,
            borderColor: INK,
            borderWidth: 0.6,
          });
        });
        if (r === 0) {
          this.begin("TH");
          this.text(headings[i] ?? c, x + 4, SMALL, this.bold, y + 7);
          this.end();
        }
        x += w;
      });
      if (r === 0) this.end();
    }
    this.end();
    this.y = top - (rows + 1) * height - 4;
  }
}

/** Merge fields filled from `values` (text only, one pass) or left as a labelled blank. */
function filled(text: string, values: DeedPdfValues): string {
  return text.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_m, name: string) => {
    const given: unknown = Object.hasOwn(values, name)
      ? values[name as keyof DeedPdfValues]
      : undefined;
    // A value is a short line of text (a name, an address): anything else
    // is left as a blank to write on.
    const value =
      typeof given === "string" ? given.replace(/\s+/g, " ").trim().slice(0, MAX_VALUE_LENGTH) : "";
    if (value !== "") return value;
    return `__________ (${MERGE_LABELS[name] ?? "fill in"})`;
  });
}

/**
 * The wording with merge fields filled or blank, and links as "label
 * (address)". The links are core's (`deedLinksIn`), found in the
 * template's own text before any value is filled in, so a value can't
 * write one and the paper agrees with the template's check.
 */
export function wording(text: string, values: DeedPdfValues): string {
  let out = "";
  let at = 0;
  for (const link of deedLinksIn(text)) {
    out += filled(text.slice(at, link.index), values);
    out += `${filled(link.text, values)} (${link.url})`;
    at = link.index + link.length;
  }
  return out + filled(text.slice(at), values);
}

function optionLabels(
  template: DeedTemplate,
  condition: NonNullable<DeedBlock["showIf"]>,
  values: DeedPdfValues,
): string {
  const block = template.sections.flatMap((s) => s.blocks).find((b) => b.id === condition.block);
  const ids = "is" in condition ? condition.is : condition.isNot;
  const labels = ids.map((id) => {
    const found = block?.options?.find((o) => o.id === id)?.label;
    return found === undefined ? id : wording(found, values);
  });
  const quoted = labels.map((l) => `"${l}"`).join(" or ");
  const where =
    block?.label === undefined ? "above" : `for "${wording(block.label, values)}" above`;
  return "is" in condition
    ? `Only if you chose ${quoted} ${where}.`
    : `Only if you didn't choose ${quoted} ${where}.`;
}

function label(block: DeedBlock, values: DeedPdfValues): string {
  const text = wording(block.label ?? "", values);
  return block.required === true ? `${text} (required)` : text;
}

function drawBlock(
  w: Writer,
  template: DeedTemplate,
  block: DeedBlock,
  values: DeedPdfValues,
): void {
  if (block.type === "pageBreak") {
    // Taken when something is next drawn (no empty last page), and a
    // break has no "only if" note: paper can't follow the condition.
    w.breakPending = true;
    return;
  }
  if (block.showIf !== undefined) {
    w.gap(4);
    // The note stays with the start of its block.
    w.room(BODY * LINE * 3);
    w.paragraph(optionLabels(template, block.showIf, values), { size: SMALL });
  }
  switch (block.type) {
    case "heading":
      w.gap(6);
      // A heading stays with what it heads.
      w.room(SECTION * LINE + BODY * LINE * 2);
      w.paragraph(wording(block.text ?? "", values), { size: SECTION - 1, bold: true, role: "H3" });
      return;
    case "text":
      w.gap(4);
      w.paragraph(wording(block.text ?? "", values));
      return;
    case "agreement":
      w.gap(4);
      w.box(`${wording(block.text ?? "", values)}${block.required === true ? " (required)" : ""}`);
      return;
    case "shortAnswer":
    case "name":
    case "email":
    case "phone":
      w.gap(4);
      w.writeLine(`${label(block, values)}:`);
      return;
    case "date":
      w.gap(4);
      w.writeLine(`${label(block, values)}:`, 260);
      return;
    case "initials":
      w.gap(4);
      w.writeLine(`${label(block, values)}:`, 200);
      return;
    case "longAnswer":
    case "address":
      w.gap(4);
      // The label stays with its first lines to write on.
      w.room(BODY * LINE + BODY * 2.4 * 2);
      w.paragraph(label(block, values));
      for (let i = 0; i < (block.type === "address" ? 3 : 5); i += 1) w.writeLine();
      return;
    case "singleChoice":
    case "multipleChoice":
      w.gap(4);
      // The question stays with its first choice.
      w.room(BODY * LINE * 3);
      w.paragraph(
        `${label(block, values)} ${block.type === "singleChoice" ? "(tick one)" : "(tick all that apply)"}`,
      );
      for (const option of block.options ?? []) w.box(wording(option.label, values));
      return;
    case "itemList":
      w.gap(4);
      // The label stays with its table.
      w.room(BODY * LINE + BODY * 2.2 * 9 + 8);
      w.paragraph(label(block, values));
      w.table(block.columns ?? ["description"], 8);
      return;
    case "file":
      w.gap(4);
      w.paragraph(`${label(block, values)}: attach it to this form.`);
      return;
    case "signature": {
      w.gap(10);
      const who = block.signer === undefined ? "" : (SIGNERS[block.signer] ?? "");
      const named = block.label === undefined ? who : wording(block.label, values);
      // Who signs stays on the page with the lines to sign on.
      w.room(BODY * LINE + BODY * 2.4 * 3);
      w.paragraph(`${named}${block.label !== undefined && who !== "" ? ` (${who})` : ""}`, {
        bold: true,
      });
      w.writeLine("Signature:");
      w.writeLine("Printed name:");
      w.writeLine("Date:", 260);
      return;
    }
  }
}

/**
 * The heading over the organization's countersignature (S-090) when the
 * caller gives none: English. The staff route gives it in the template's
 * language from T-089's approved wording (S-152, S-128).
 */
const ACCEPTED_FOR_ORGANIZATION = "Accepted for the organization";

/** The note on a form whose Chinese, Japanese or Korean letters have no font (S-127d). */
export const CJK_FONTS_MISSING =
  'Note: the Chinese, Japanese or Korean letters here print as "?" because their fonts aren\'t installed. A system manager can download them in System settings, under Files and preservation, Fonts for printed forms.';

/** The same on a PDF made for people outside the organization, who can't install anything. */
export const CJK_FONTS_MISSING_OUTSIDE =
  'Note: the Chinese, Japanese or Korean letters here print as "?" because this server doesn\'t have their fonts yet.';

/** Says at the writer's place that those letters have no font, if some on this PDF don't. */
export function noteMissingCjkFonts(
  w: Writer,
  faces: { readonly cjkFontsMissing: boolean },
  outside = false,
): void {
  if (faces.cjkFontsMissing) {
    w.paragraph(outside ? CJK_FONTS_MISSING_OUTSIDE : CJK_FONTS_MISSING, { size: BODY });
  }
}

/** What `blankDeedPdf` may be told beside the merge values. */
export interface DeedPdfOptions {
  /**
   * The countersignature's heading in the template's language (S-152):
   * called with the template's language tag; English when left out or
   * when it gives no text.
   */
  readonly acceptedForOrganization?: (language: string) => string;
}

/** Every string in `value`, wherever it sits (for finding which characters a form needs). */
export function stringsIn(value: unknown, out: string[]): void {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsIn(item, out);
  else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) stringsIn(item, out);
  }
}

/**
 * Every character the drawn form can contain: the donor's sections' strings
 * and the title with their merge fields filled, and the organization's
 * name. A value the donor's form doesn't print (a staff-only merge field
 * such as the accession number) is never looked at, so it can't change the
 * donor's form, not even its font (S-090's review).
 */
function charactersNeeded(template: DeedTemplate, values: DeedPdfValues): Set<number> {
  const raw: string[] = [template.title];
  for (const section of template.sections) {
    if (section.staffOnly !== true) stringsIn(section, raw);
  }
  const texts = raw.map((text) => wording(text, values));
  texts.push(filled("{{organization.name}}", values));
  const codes = new Set<number>();
  for (const text of texts) {
    for (const char of text.normalize("NFC")) codes.add(char.codePointAt(0) ?? 0x3f);
  }
  return codes;
}

/**
 * The fonts a form is drawn with: the standard Helvetica pair when every
 * character is Windows-1252 (English and Spanish, as before), else the
 * bundled Noto Sans in the subsets the form's characters need.
 */
export async function facesFor(
  doc: PDFDocument,
  needed: ReadonlySet<number>,
  /** The form's language, which decides which CJK font draws a Han character first (S-127d). */
  language?: string,
): Promise<{ regular: Face; bold: Face; font: DeedPdf["font"]; cjkFontsMissing: boolean }> {
  const cjk = await cjkFontsFor(doc, needed, language);
  const cjkFontsMissing = cjk.missing;
  let outside = cjk.fonts.length > 0;
  for (const code of needed) {
    if (outside) break;
    if (!isCp1252(code) && code > 0x20 && (await notoSubsetFor(code)) !== undefined) {
      outside = true;
    }
  }
  if (!outside) {
    const regular = standardFace(await doc.embedFont(StandardFonts.Helvetica));
    const bold = standardFace(await doc.embedFont(StandardFonts.HelveticaBold));
    return { regular, bold, font: "standard", cjkFontsMissing };
  }
  doc.registerFontkit(fontkit);
  // The Latin subset always (digits, punctuation, spaces); the others only when something needs them.
  const wanted = new Set<string>(["latin"]);
  for (const code of needed) {
    const subset = await notoSubsetFor(code);
    if (subset !== undefined) wanted.add(subset);
  }
  const subsets = NOTO_SUBSETS.filter((subset) => wanted.has(subset));
  if (subsets.some((subset) => INDIC_SUBSETS.has(subset))) readyIndicShaping();
  const build = async (weight: 400 | 700): Promise<Face> => {
    const fonts: { font: PDFFont; covers: ReadonlySet<number> }[] = [];
    for (const subset of subsets) {
      const index = NOTO_SUBSETS.indexOf(subset);
      // A fixed name, so the same template gives the same bytes (pdf-lib adds a random tag otherwise).
      const customName = `${weight === 700 ? "BBBBB" : "AAAAA"}${String.fromCharCode(65 + index)}+NotoSans-${subset}-${String(weight)}`;
      let font: PDFFont;
      if (SHAPED_SUBSETS.has(subset)) {
        // Embedded whole, as TrueType (S-127b): fontkit's subsetting damages its joined forms.
        const name = `${subset}-${String(weight)}`;
        let sfnt = SFNT_BYTES.get(name);
        if (sfnt === undefined) {
          sfnt = woffToSfnt(notoFile(subset, weight));
          SFNT_BYTES.set(name, sfnt);
        }
        font = await doc.embedFont(sfnt, { subset: false, customName });
        SHAPERS.set(font, shaperFor(sfnt));
        const shaped = SHAPED_IN.get(doc) ?? [];
        shaped.push(font);
        SHAPED_IN.set(doc, shaped);
      } else {
        font = await doc.embedFont(notoFile(subset, weight), { subset: true, customName });
      }
      fonts.push({ font, covers: await notoCoverage(subset) });
    }
    // The downloaded CJK fonts (S-127d) after the bundled ones; the bold
    // weight where it is installed (S-837), else the regular draws bold too.
    fonts.push(...(weight === 700 ? cjk.bold : cjk.fonts));
    // Control and format characters (a zero-width space, say) are never
    // drawn invisibly: they print as "?" and are counted, as in Helvetica.
    // The joiners are the exception where a font is drawn shaped (S-127e):
    // `fontFor` keeps one in the run it sits in, else the first such font
    // draws it (as nothing: each font maps it to an empty glyph).
    const joinerFont = fonts.find((f) => SHAPERS.has(f.font) && f.covers.has(0x200d))?.font;
    return {
      pick: (code) =>
        JOINERS.has(code)
          ? joinerFont
          : INVISIBLE.test(String.fromCodePoint(code))
            ? undefined
            : fonts.find((f) => f.covers.has(code))?.font,
    };
  };
  return {
    regular: await build(400),
    bold: await build(700),
    font: "noto-sans",
    cjkFontsMissing,
  };
}

/** Code points each installed CJK font has, by file (read once per process). */
const CJK_COVERAGE = new Map<string, ReadonlySet<number>>();

/**
 * The downloaded Chinese, Japanese and Korean fonts a form needs (S-127d,
 * D-840): for its letters no bundled font has, each installed font in the
 * form's language's order that draws one of them, embedded only if used and
 * with only the glyphs drawn (`embedCjkFont`); and
 * whether any such letter is left with no installed font.
 */
async function cjkFontsFor(
  doc: PDFDocument,
  needed: ReadonlySet<number>,
  language: string | undefined,
): Promise<{
  fonts: { font: PDFFont; covers: ReadonlySet<number> }[];
  bold: { font: PDFFont; covers: ReadonlySet<number> }[];
  missing: boolean;
}> {
  const none = { fonts: [], bold: [], missing: false };
  // Nothing in the CJK blocks: the module isn't even loaded.
  if (![...needed].some((code) => code >= 0x2e80)) return none;
  const cjk = await import("./cjk-fonts.js");
  const left = new Set<number>();
  for (const code of needed) {
    if (cjk.isCjk(code) && (await notoSubsetFor(code)) === undefined) left.add(code);
  }
  if (left.size === 0) return none;
  const folder = await cjk.cjkFontsFolderOf(printedFontsFilesDir());
  const fonts: { font: PDFFont; covers: ReadonlySet<number> }[] = [];
  const bold: { font: PDFFont; covers: ReadonlySet<number> }[] = [];
  const coverage = (file: string, bytes: Uint8Array): ReadonlySet<number> => {
    let covers = CJK_COVERAGE.get(file);
    if (covers === undefined) {
      covers = new Set(fontkit.create(bytes).characterSet);
      CJK_COVERAGE.set(file, covers);
    }
    return covers;
  };
  for (const id of cjk.cjkOrderFor(language)) {
    if (left.size === 0) break;
    const bytes = await cjk.installedCjkFont(folder, id);
    if (bytes === undefined) continue;
    const has = coverage(cjk.CJK_FONTS.find((f) => f.id === id)?.file ?? id, bytes);
    if (![...left].some((code) => has.has(code))) continue;
    const font = await embedCjkFont(doc, bytes, `CCCC${id.toUpperCase()}+NotoSansCJK-${id}`);
    fonts.push({ font, covers: has });
    // Its bold weight, if that is installed too (S-837): headings in these
    // scripts print bold. Without it, the regular font draws them.
    const heavy = await cjk.installedCjkFont(folder, id, "bold");
    if (heavy === undefined) {
      bold.push({ font, covers: has });
    } else {
      const file = cjk.CJK_BOLD_FONTS.find((f) => f.id === id)?.file ?? `${id}-bold`;
      bold.push({
        font: await embedCjkFont(doc, heavy, `DDDD${id.toUpperCase()}+NotoSansCJK-${id}-Bold`),
        covers: coverage(file, heavy),
      });
    }
    for (const code of [...left]) if (has.has(code)) left.delete(code);
  }
  return { fonts, bold, missing: left.size > 0 };
}

/** Whether a signature block is the receiving organization's. */
function isOrganizationsSignature(block: DeedBlock): boolean {
  return block.type === "signature" && block.signer === "representative";
}

/**
 * The organization's countersignature on paper (S-090, D-143). A template
 * may keep it in a staff-only section, which is left off the donor's form;
 * the paper form then prints this block and nothing else of that section:
 * a fixed heading and the signature, printed name and date lines. The
 * block's own label is never used (it sits in a staff-only section, where
 * wording may name staff-only merge fields), and nothing is printed when a
 * form the donor sees already has the organization's signature with no
 * condition (S-164: one shown only for some answers doesn't count).
 */
function drawCountersignature(w: Writer, template: DeedTemplate, heading: string): void {
  const blocks = template.sections.flatMap((section) =>
    section.blocks.map((block) => ({ block, staffOnly: section.staffOnly === true })),
  );
  const mine = blocks.filter((x) => isOrganizationsSignature(x.block));
  // Printed when a staff-only section holds one and every one the donor's
  // form shows has a condition (S-164): "Only if you chose …" is no place
  // to countersign a form whose donor chose otherwise.
  if (
    !mine.some((x) => x.staffOnly) ||
    mine.some((x) => !x.staffOnly && x.block.showIf === undefined)
  ) {
    return;
  }
  w.begin("Sect");
  w.gap(10);
  w.room(BODY * LINE + BODY * 2.4 * 3);
  w.paragraph(heading, { bold: true });
  w.writeLine("Signature:");
  w.writeLine("Printed name:");
  w.writeLine("Date:", 260);
  w.end();
}

/** Writes the structure tree and everything a reader of the tagged PDF needs (S-090). */
export function finishTags(w: Writer): void {
  const context = w.doc.context;
  const prune = (node: StructNode): boolean => {
    for (let i = node.kids.length - 1; i >= 0; i -= 1) {
      const kid = node.kids[i];
      if (kid !== undefined && "role" in kid && !prune(kid)) node.kids.splice(i, 1);
    }
    return node.kids.length > 0;
  };
  prune(w.document);
  const rootRef = context.nextRef();
  const write = (node: StructNode, parent: PDFRef): void => {
    const kids = node.kids.map((kid) => {
      if ("role" in kid) {
        write(kid, node.ref);
        return kid.ref;
      }
      return context.obj({
        Type: "MCR",
        Pg: w.pages[kid.pageIndex]?.ref,
        MCID: kid.mcid,
      });
    });
    context.assign(
      node.ref,
      context.obj({
        Type: "StructElem",
        S: node.role,
        P: parent,
        K: kids,
      }),
    );
  };
  write(w.document, rootRef);
  const numbers: (number | PDFRef[])[] = [];
  w.pages.forEach((page, index) => {
    numbers.push(
      index,
      w.parentsOnPage(index).map((node) => node.ref),
    );
    page.node.set(PDFName.of("StructParents"), context.obj(index));
    page.node.set(PDFName.of("Tabs"), PDFName.of("S"));
  });
  const parentTree = context.register(context.obj({ Nums: numbers }));
  context.assign(
    rootRef,
    context.obj({
      Type: "StructTreeRoot",
      K: [w.document.ref],
      ParentTree: parentTree,
      ParentTreeNextKey: w.pages.length,
    }),
  );
  const catalog = w.doc.catalog;
  catalog.set(PDFName.of("StructTreeRoot"), rootRef);
  catalog.set(PDFName.of("MarkInfo"), context.obj({ Marked: true }));
  catalog.set(PDFName.of("ViewerPreferences"), context.obj({ DisplayDocTitle: true }));
}

/**
 * The blank form of `input` (see the module header). `values` fills merge
 * fields the caller knows, such as the organization's name. Refuses a
 * template that doesn't pass `validateDeedTemplate`.
 */
export async function blankDeedPdf(
  input: unknown,
  values: DeedPdfValues = {},
  options: DeedPdfOptions = {},
): Promise<Validated<DeedPdf>> {
  const checked = validateDeedTemplate(input);
  if (!checked.ok) return checked;
  const template = checked.value;
  const given = options.acceptedForOrganization?.(template.language);
  // One line of plain text; anything else is the English heading.
  const heading =
    typeof given === "string" && given.trim() !== "" && given.length <= 200
      ? given.replace(/\s+/g, " ").trim()
      : ACCEPTED_FOR_ORGANIZATION;
  const doc = await PDFDocument.create();
  // A fixed date: the same template gives the same file (no "today" inside).
  const fixed = new Date(Date.UTC(2000, 0, 1));
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  doc.setProducer("Oculus");
  doc.setCreator("Oculus");
  const needed = charactersNeeded(template, values);
  for (const char of heading.normalize("NFC")) needed.add(char.codePointAt(0) ?? 0x3f);
  const faces = await facesFor(doc, needed, template.language);
  const w = new Writer(doc, faces.regular, faces.bold);
  w.direction = directionOf(template.language);
  // The title a viewer shows: as on the page, never raw merge fields.
  const title = wording(template.title, values).normalize("NFC").replace(/\s+/g, " ").trim();
  doc.setTitle(title);
  doc.setLanguage(template.language);

  // Chinese, Japanese or Korean letters with no font installed (S-127d): said
  // plainly at the top, in English, which every form can print.
  noteMissingCjkFonts(w, faces);
  w.paragraph(wording(template.title, values), { size: TITLE, bold: true, role: "H1" });
  const organization = filled("{{organization.name}}", values);
  if (!organization.startsWith("__________")) w.paragraph(organization, { size: BODY });
  for (const section of template.sections) {
    // Filled in by staff: never on the donor's form (only the organization's signature, below).
    if (section.staffOnly === true) continue;
    w.begin("Sect");
    w.gap(14);
    w.room(SECTION * 3);
    w.paragraph(wording(section.title, values), { size: SECTION, bold: true, role: "H2" });
    for (const block of section.blocks) drawBlock(w, template, block, values);
    w.end();
  }
  drawCountersignature(w, template, heading);

  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    const text = `Page ${String(i + 1)} of ${String(total)}`;
    // At the outer corner: the right, or the left in a right-to-left form (S-127b).
    const x = w.place(
      PAGE_WIDTH - MARGIN - widthOf(faces.regular, text, SMALL),
      widthOf(faces.regular, text, SMALL),
    );
    // Page numbers are artifacts (pagination), not content a reader reads aloud on every page.
    w.artifact(() => {
      drawLine(page, faces.regular, text, x, MARGIN / 2, SMALL);
    }, page);
  });
  finishTags(w);
  await finishFonts(doc);
  const pdf = await doc.save({ useObjectStreams: false });
  return {
    ok: true,
    value: Object.freeze({
      pdf,
      pages: total,
      replaced: w.replaced,
      unprintable: Object.freeze([...w.unprintable]),
      font: faces.font,
      ...(faces.cjkFontsMissing ? { cjkFontsMissing: true } : {}),
    }),
  };
}
