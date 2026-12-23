/**
 * Label sheets as a PDF (T-133d, D-383): one label per box, folder or item
 * on common US Letter label stock, each with a heading, a few short lines
 * and, when the text can be carried, a Code 128 barcode (code128.ts) with
 * its text printed under it. Drawn with pdf-lib and deed-pdf.ts's fonts
 * (Helvetica, or the bundled Noto Sans when a value needs it); no outside
 * service. Values are text: nothing in them is run, fetched or linked.
 *
 * Sheet geometry (inches): Avery 5160 and 5163 and 5164 as Microsoft's
 * knowledge-base article Q146892 gives label size, pitch and count, with
 * the side and top margins from a published label-dimension list (gist
 * armadsen/5084458) where the two agree; for 5163 the side margin is the
 * one that centres two 4-inch labels at Q146892's 4.188-inch pitch.
 *
 * A barcode keeps its 10-module quiet zone each side (GS1 5.4.4.2) and a
 * module of at least 7.5 thousandths of an inch (0.54 pt), which office
 * laser printers draw and scanners read; text too long for that on the
 * chosen label prints as words only, and the answer counts it.
 *
 * Bounded for shared hosting: at most MAX_LABELS labels, three lines each.
 */
import {
  PDFDocument,
  fill,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingRgbColor,
} from "pdf-lib";
import { encode as encodeQr } from "uqr";
import { CODE128_QUIET_ZONE, code128Widths } from "./code128.js";
import {
  CJK_FONTS_MISSING,
  drawRun,
  type Face,
  facesFor,
  finishFonts,
  runsOf,
  widthOf,
} from "./deed-pdf.js";

const INCH = 72;

export interface LabelStock {
  readonly key: string;
  readonly name: string;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly columns: number;
  readonly rows: number;
  readonly labelWidth: number;
  readonly labelHeight: number;
  /** The left edge of the first column and the top edge of the first row, from the page's edges. */
  readonly left: number;
  readonly top: number;
  /** From one label's left (top) edge to the next one's. */
  readonly pitchX: number;
  readonly pitchY: number;
}

function stock(
  key: string,
  name: string,
  columns: number,
  rows: number,
  size: readonly [number, number],
  margins: readonly [number, number],
  pitch: readonly [number, number],
): LabelStock {
  return Object.freeze({
    key,
    name,
    pageWidth: 8.5 * INCH,
    pageHeight: 11 * INCH,
    columns,
    rows,
    labelWidth: size[0] * INCH,
    labelHeight: size[1] * INCH,
    left: margins[0] * INCH,
    top: margins[1] * INCH,
    pitchX: pitch[0] * INCH,
    pitchY: pitch[1] * INCH,
  });
}

/** The label stocks offered, smallest label first. */
export const LABEL_STOCKS: readonly LabelStock[] = Object.freeze([
  stock("avery-5160", 'Avery 5160 (30 a sheet, 1" x 2⅝")', 3, 10, [2.625, 1], [0.1875, 0.5], [2.75, 1]),
  stock("avery-5163", 'Avery 5163 (10 a sheet, 2" x 4")', 2, 5, [4, 2], [0.15625, 0.5], [4.1875, 2]),
  stock("avery-5164", 'Avery 5164 (6 a sheet, 3⅓" x 4")', 2, 3, [4, 10 / 3], [0.15625, 0.5], [4.1875, 10 / 3]),
]); // prettier-ignore

export function labelStock(key: unknown): LabelStock | undefined {
  return LABEL_STOCKS.find((s) => s.key === key);
}

/** The most labels one PDF holds (20 sheets of the smallest stock). */
export const MAX_LABELS = 600;
/** The most characters of a heading or line drawn (then cut to the label's width). */
export const MAX_LABEL_TEXT = 300;

export interface Label {
  /** The large first line: "Box 12", or an item's ID number. */
  readonly heading: string;
  /** Up to three smaller lines: where it is, a title. Empty ones are skipped. */
  readonly lines: readonly string[];
  /** What the barcode carries, printed under it; null for no barcode. */
  readonly barcode: string | null;
  /**
   * The address a QR code on the label opens (T-166): the record's own
   * public address, never anything private; absent for no QR code, null when
   * one was wanted but the record has no public address.
   */
  readonly qr?: string | null;
  /**
   * A spine label (T-149d): the call number's lines, drawn alone, each the
   * same size, as large as the label lets them be; the heading, lines,
   * barcode and QR code are not drawn.
   */
  readonly spine?: readonly string[];
}

export interface LabelSheetInput {
  readonly stock: LabelStock;
  /** The first label used on the first sheet, from 1 (top left), across then down. */
  readonly start: number;
  readonly labels: readonly Label[];
  readonly title: string;
  readonly madeAt: Date;
}

export interface LabelSheet {
  readonly pdf: Uint8Array;
  readonly pages: number;
  readonly labels: number;
  /** Labels whose barcode text was too long for the label, or not ASCII, so printed as words only. */
  readonly withoutBarcode: number;
  /** Labels asked to carry a QR code that could not (address too long for the label). */
  readonly withoutQr: number;
}

/** The longest address a QR code on a label carries (version 8 at level M holds 152 bytes). */
export const MAX_QR_TEXT = 150;
/** The largest side of a QR code on a label, and the least a printer and a phone read. */
const MAX_QR_SIDE = 0.8 * INCH;
const MIN_QR_MODULE = 0.012 * INCH;
const QR_GAP = 0.08 * INCH;

/** The most lines of a spine label (core's MAX_SPINE_LINES), and its text sizes in points. */
export const MAX_SPINE_LINES = 6;
const SPINE_MAX_SIZE = 14;
const SPINE_MIN_SIZE = 6;

/** The thinnest module drawn: 7.5 thousandths of an inch. */
export const MIN_MODULE = 0.0075 * INCH;
/** The widest module drawn (wider gains nothing and makes short codes sprawl). */
const MAX_MODULE = 0.02 * INCH;
const PADDING = 0.08 * INCH;
const INK = rgb(0, 0, 0);

function clean(text: string): string {
  // Composed first: "e" plus a combining accent is the "é" the fonts have.
  return text.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_TEXT);
}

/**
 * `text` with every character the face can't draw as "?" (as the deed
 * form's writer does): pdf-lib throws on a character its font lacks, and
 * one title in a script or symbol the fonts don't have must not stop the
 * whole sheet.
 */
function printable(face: Face, text: string): string {
  let out = "";
  for (const char of text) out += face.pick(char.codePointAt(0) ?? 0x3f) === undefined ? "?" : char;
  return out;
}

/** `text` made printable and cut with "…" to fit `width` at `size`. */
function fitted(face: Face, raw: string, size: number, width: number): string {
  const text = printable(face, raw);
  if (widthOf(face, text, size) <= width) return text;
  // Cut between whole characters as people read them (graphemes), never inside one.
  const chars = Array.from(new Intl.Segmenter().segment(text), (x) => x.segment);
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (widthOf(face, `${chars.slice(0, mid).join("")}…`, size) <= width) low = mid;
    else high = mid - 1;
  }
  return `${chars.slice(0, low).join("").trimEnd()}…`;
}

export async function labelSheetPdf(input: LabelSheetInput): Promise<LabelSheet> {
  const { stock: sheet } = input;
  const perSheet = sheet.columns * sheet.rows;
  if (!Number.isSafeInteger(input.start) || input.start < 1 || input.start > perSheet) {
    throw new RangeError("start is a label on the sheet.");
  }
  if (input.labels.length > MAX_LABELS) throw new RangeError("Too many labels.");
  const labels = input.labels.map((l) => ({
    heading: clean(l.heading),
    lines: l.lines
      .map(clean)
      .filter((x) => x !== "")
      .slice(0, 3),
    barcode: l.barcode === null ? null : clean(l.barcode),
    qr: l.qr === undefined || l.qr === null || l.qr.length > MAX_QR_TEXT ? null : l.qr,
    qrAsked: l.qr !== undefined,
    spine:
      l.spine === undefined
        ? undefined
        : l.spine
            .map(clean)
            .filter((x) => x !== "")
            .slice(0, MAX_SPINE_LINES),
  }));

  const doc = await PDFDocument.create();
  const fixed = Number.isNaN(input.madeAt.getTime()) ? new Date(0) : input.madeAt;
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  doc.setProducer("Oculus");
  doc.setCreator("Oculus");
  doc.setTitle(clean(input.title) || "Labels");
  doc.setLanguage("en");

  const needed = new Set<number>();
  for (const l of labels) {
    for (const text of [l.heading, ...l.lines, ...(l.spine ?? []), l.barcode ?? "", "…"]) {
      for (const char of text.normalize("NFC")) needed.add(char.codePointAt(0) ?? 0x3f);
    }
  }
  const faces = await facesFor(doc, needed);

  // Sizes follow the label's height: a 1-inch label takes a 10 pt heading.
  const scale = Math.min(1.6, sheet.labelHeight / INCH);
  const headingSize = 10 * Math.max(1, scale);
  const lineSize = 7 * Math.max(1, scale * 0.85);
  const captionSize = 6.5 * Math.max(1, scale * 0.8);
  const innerWidth = sheet.labelWidth - 2 * PADDING;

  let withoutBarcode = 0;
  let withoutQr = 0;
  let page = doc.addPage([sheet.pageWidth, sheet.pageHeight]);
  let slot = input.start - 1;

  const write = (text: string, x: number, y: number, size: number, face: Face): void => {
    let at = x;
    for (const run of runsOf(face, text)) {
      drawRun(page, run, at, y, size, INK);
      at += widthOf(face, run.text, size);
    }
  };

  // Letters with no font installed (S-127d): said once, in the first sheet's
  // top margin (half an inch on every stock), so no label carries it.
  if (faces.cjkFontsMissing) {
    CJK_FONTS_MISSING.split(/(?<=installed\.) /).forEach((line, i) => {
      const y = sheet.pageHeight - (0.25 + i * 0.12) * INCH;
      write(line, 0.25 * INCH, y, 6, faces.regular);
    });
  }

  for (const label of labels) {
    if (slot === perSheet) {
      page = doc.addPage([sheet.pageWidth, sheet.pageHeight]);
      slot = 0;
    }
    const column = slot % sheet.columns;
    const row = Math.floor(slot / sheet.columns);
    slot += 1;
    const x0 = sheet.left + column * sheet.pitchX + PADDING;
    const top = sheet.pageHeight - sheet.top - row * sheet.pitchY - PADDING;
    const bottom = sheet.pageHeight - sheet.top - row * sheet.pitchY - sheet.labelHeight + PADDING;

    // A spine label: the call number's lines alone, one size, as large as fits (T-149d).
    if (label.spine !== undefined) {
      const lines = label.spine;
      if (lines.length === 0) continue;
      const height = top - bottom;
      let size = Math.min(SPINE_MAX_SIZE, height / (lines.length * 1.15));
      while (
        size > SPINE_MIN_SIZE &&
        lines.some((line) => widthOf(faces.bold, printable(faces.bold, line), size) > innerWidth)
      ) {
        size -= 0.5;
      }
      let y = top - size;
      for (const line of lines) {
        write(fitted(faces.bold, line, size, innerWidth), x0, y, size, faces.bold);
        y -= size * 1.15;
      }
      continue;
    }

    // A QR code takes the label's right side; the text keeps the rest.
    let qrData: boolean[][] | null = null;
    let qrSide = 0;
    if (label.qr !== null) {
      const matrix = encodeQr(label.qr, { ecc: "M", border: 0 });
      const side = Math.min(MAX_QR_SIDE, sheet.labelHeight - 2 * PADDING, innerWidth * 0.4);
      if (side / matrix.size >= MIN_QR_MODULE) {
        qrData = matrix.data;
        qrSide = side;
      }
    }
    if (label.qrAsked && qrData === null) withoutQr += 1;
    const colWidth = qrData === null ? innerWidth : innerWidth - qrSide - QR_GAP;
    if (qrData !== null) {
      const cell = qrSide / qrData.length;
      const qx = x0 + innerWidth - qrSide;
      const qy = top - qrSide;
      const squares = [pushGraphicsState(), setFillingRgbColor(0, 0, 0)];
      qrData.forEach((row, r) => {
        row.forEach((dark, c) => {
          if (dark)
            squares.push(rectangle(qx + c * cell, qy + (qrData.length - 1 - r) * cell, cell, cell));
        });
      });
      page.pushOperators(...squares, fill(), popGraphicsState());
    }

    let y = top - headingSize;
    write(fitted(faces.bold, label.heading, headingSize, colWidth), x0, y, headingSize, faces.bold);

    // The barcode and its caption take the bottom of the label; lines fill what's between.
    const widths = label.barcode === null ? null : code128Widths(label.barcode);
    let barTop = bottom;
    if (label.barcode !== null) {
      const modules = widths === null ? 0 : widths.reduce((a, b) => a + b, 0);
      const module =
        widths === null ? 0 : Math.min(MAX_MODULE, colWidth / (modules + 2 * CODE128_QUIET_ZONE));
      const captionY = bottom;
      const room = y - headingSize * 0.3 - (captionY + captionSize * 1.2);
      const barHeight = Math.min(
        0.45 * INCH,
        room - lineSize * 1.3 * Math.min(1, label.lines.length),
      );
      if (widths !== null && module >= MIN_MODULE && barHeight >= 0.18 * INCH) {
        const symbolWidth = (modules + 2 * CODE128_QUIET_ZONE) * module;
        let bx = x0 + (colWidth - symbolWidth) / 2 + CODE128_QUIET_ZONE * module;
        const by = captionY + captionSize * 1.2;
        // One path of rectangles filled once: a few bytes a bar, not a drawing call each.
        const bars = [pushGraphicsState(), setFillingRgbColor(0, 0, 0)];
        widths.forEach((w, i) => {
          if (i % 2 === 0) bars.push(rectangle(bx, by, w * module, barHeight));
          bx += w * module;
        });
        page.pushOperators(...bars, fill(), popGraphicsState());
        barTop = by + barHeight;
      } else {
        withoutBarcode += 1;
      }
      // Without bars the words are the code, so they shrink (to 4.5 pt) before they are cut.
      let size = captionSize;
      if (barTop === bottom) {
        const whole = printable(faces.regular, label.barcode);
        while (size > 4.5 && widthOf(faces.regular, whole, size) > colWidth) size -= 0.5;
      }
      const caption = fitted(faces.regular, label.barcode, size, colWidth);
      const cw = widthOf(faces.regular, caption, size);
      write(caption, x0 + (colWidth - cw) / 2, captionY, size, faces.regular);
      if (barTop === bottom) barTop = captionY + captionSize * 1.2;
    }

    for (const line of label.lines) {
      const next = y - lineSize * 1.3;
      if (next < barTop + lineSize * 0.2) break;
      y = next;
      write(fitted(faces.regular, line, lineSize, colWidth), x0, y, lineSize, faces.regular);
    }
  }

  await finishFonts(doc);
  const pdf = await doc.save({ useObjectStreams: false });
  return { pdf, pages: doc.getPageCount(), labels: labels.length, withoutBarcode, withoutQr };
}
