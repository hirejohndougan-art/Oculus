/**
 * Records printed as sheets, catalogue cards or a summary list (S-557): what
 * PastPerfect calls "Objects Detail", its catalogue cards and "Objects
 * Summary with Images", designed anew.
 *
 * - **sheet**: a US Letter page a record: its title, its number, place and
 *   accession, its main picture, then every field with a value in its
 *   template's order. A record with more than a page's worth runs on.
 * - **card**: a 3 x 5 inch index card a record: number and place on top, the
 *   title, a small picture, then as many fields as fit.
 * - **list**: a row a record with a thumbnail and its first few fields.
 *
 * Drawn with deed-pdf.ts's fonts (Helvetica, or the bundled Noto Sans when a
 * value needs it); pdf-lib only, no outside service. Values are text:
 * nothing in them is run, fetched or linked. Bounded for shared hosting: at
 * most `MAX_SHEET_RECORDS` records and `MAX_SHEET_VALUE` characters a value.
 *
 * It draws only what it is given: record-sheets.ts leaves out what the
 * person may not see, or didn't ask for.
 */
import { PDFDocument, type PDFImage } from "pdf-lib";
import {
  BODY,
  CJK_FONTS_MISSING,
  drawLine,
  facesFor,
  finishFonts,
  finishTags,
  INK,
  LINE,
  MARGIN,
  noteMissingCjkFonts,
  PAGE_WIDTH,
  SMALL,
  TITLE,
  widthOf,
  Writer,
  type Face,
} from "./deed-pdf.js";

export const SHEET_LAYOUTS = ["sheet", "card", "list"] as const;
export type SheetLayout = (typeof SHEET_LAYOUTS)[number];

/** The most records one PDF prints. */
export const MAX_SHEET_RECORDS = 100;
/** The most characters of one value drawn; a longer one ends with "…". */
export const MAX_SHEET_VALUE = 4_000;
/** The tallest a sheet's picture is drawn, in points (3 inches). */
const SHEET_PICTURE = 216;
/** The side of the box a list's thumbnail is drawn in. */
const LIST_PICTURE = 60;
/** The fields a list's row shows. */
const LIST_FACTS = 4;

/** A 3 x 5 inch index card, on its side. */
export const CARD_WIDTH = 360;
export const CARD_HEIGHT = 216;
const CARD_MARGIN = 18;

export interface SheetFact {
  readonly label: string;
  readonly text: string;
}

export interface SheetRecord {
  readonly title: string;
  /** Its main ID number, or "". */
  readonly number: string;
  /** Where it is kept, or "" (also when it isn't to be printed). */
  readonly place: string;
  /** The numbers of the accessions it came in, or "". */
  readonly accession: string;
  /** Its fields with a value, in its template's order. */
  readonly facts: readonly SheetFact[];
  /** Its main picture, as a JPEG. */
  readonly picture?: Uint8Array;
  /** It has a picture that wasn't ready in time; a sheet says so. */
  readonly pictureLate?: boolean;
}

/** Said on a sheet whose picture wasn't ready. */
export const PICTURE_LATE = "Its picture wasn't ready. Print it again in a minute.";

export interface RecordSheetsInput {
  readonly layout: SheetLayout;
  readonly organizationName: string;
  /** The PDF's own title: a set's name, or a record's. */
  readonly title: string;
  readonly records: readonly SheetRecord[];
  /** Records asked for but not printed, said on a list. */
  readonly leftOut?: number;
  /** When it was made (the caller's clock), shown as a date. */
  readonly madeAt: Date;
}

export interface RecordSheetsPdf {
  readonly pdf: Uint8Array;
  readonly pages: number;
  /** Pictures drawn. */
  readonly pictures: number;
}

const cut = (text: string): string =>
  text.length > MAX_SHEET_VALUE ? `${text.slice(0, MAX_SHEET_VALUE)}…` : text;

/** The top facts every layout gives: number, place and accession, those there are. */
function topFacts(r: SheetRecord): SheetFact[] {
  return [
    { label: "ID number", text: r.number },
    { label: "Place", text: r.place },
    { label: "Accession", text: r.accession },
  ].filter((f) => f.text !== "");
}

function charactersOf(input: RecordSheetsInput): Set<number> {
  const codes = new Set<number>();
  const texts = [
    input.organizationName,
    input.title,
    "ID number Place Accession Page of Made record records 0123456789…·:?",
    PICTURE_LATE + leftOutText(1) + leftOutText(2),
    ...input.records.flatMap((r) => [
      r.title,
      ...topFacts(r).map((f) => f.text),
      ...r.facts.flatMap((f) => [f.label, cut(f.text)]),
    ]),
  ];
  for (const text of texts) {
    for (const char of text.normalize("NFC")) codes.add(char.codePointAt(0) ?? 0x3f);
  }
  return codes;
}

async function pictureOf(doc: PDFDocument, r: SheetRecord): Promise<PDFImage | undefined> {
  if (r.picture === undefined) return undefined;
  try {
    // A copy: pdf-lib reads a JPEG from the start of its buffer, and a
    // small Buffer is often a slice of a shared one.
    const image = await doc.embedJpg(new Uint8Array(r.picture));
    return image.width > 0 && image.height > 0 ? image : undefined;
  } catch {
    // Not a picture pdf-lib reads: the record prints without one.
    return undefined;
  }
}

/** The size `image` is drawn at to fit a box, never larger than it is. */
function sized(image: PDFImage, width: number, height: number) {
  const scale = Math.min(width / image.width, height / image.height, 1);
  return { width: image.width * scale, height: image.height * scale };
}

async function drawSheets(w: Writer, input: RecordSheetsInput): Promise<number> {
  let pictures = 0;
  for (const [i, r] of input.records.entries()) {
    if (i > 0) w.newPage();
    w.begin("Sect");
    w.paragraph(input.organizationName, { size: SMALL });
    w.paragraph(r.title, { size: TITLE, bold: true, role: i === 0 ? "H1" : "H2" });
    w.gap(4);
    for (const f of topFacts(r)) w.paragraph(`${f.label}: ${f.text}`, { bold: true });
    const image = await pictureOf(w.doc, r);
    if (image !== undefined) {
      const size = sized(image, PAGE_WIDTH - 2 * MARGIN, SHEET_PICTURE);
      w.gap(8);
      w.room(size.height);
      const y = w.y - size.height;
      // The picture shows what the title names, so a reader skips it.
      w.artifact(() => {
        w.page.drawImage(image, { x: MARGIN, y, ...size });
      });
      w.blank = false;
      w.y = y;
      pictures += 1;
    } else if (r.pictureLate === true) {
      w.paragraph(PICTURE_LATE);
    }
    w.gap(6);
    for (const f of r.facts) {
      w.gap(3);
      w.paragraph(`${f.label}: ${cut(f.text)}`);
    }
    w.end();
  }
  return pictures;
}

const leftOutText = (n: number): string =>
  `${String(n)} more ${n === 1 ? "isn't" : "aren't"} printed here: you can't see ${n === 1 ? "it" : "them"}, or there are too many.`;

async function drawList(w: Writer, input: RecordSheetsInput): Promise<number> {
  let pictures = 0;
  w.paragraph(input.organizationName, { size: SMALL });
  w.paragraph(input.title, { size: TITLE, bold: true, role: "H1" });
  const n = input.records.length;
  w.paragraph(
    `Made ${input.madeAt.toISOString().slice(0, 10)}. ${String(n)} ${n === 1 ? "record" : "records"}.`,
  );
  const missing = input.leftOut ?? 0;
  if (missing > 0) w.paragraph(leftOutText(missing));
  const indent = LIST_PICTURE + 12;
  for (const r of input.records) {
    w.begin("Div");
    w.gap(10);
    w.room(Math.max(LIST_PICTURE, BODY * LINE * 4));
    const [top, page] = [w.y, w.page];
    const image = await pictureOf(w.doc, r);
    if (image !== undefined) {
      const size = sized(image, LIST_PICTURE, LIST_PICTURE);
      w.artifact(() => {
        w.page.drawImage(image, { x: MARGIN, y: top - size.height, ...size });
      });
      w.blank = false;
      pictures += 1;
    }
    w.paragraph(r.title, { bold: true, indent, role: "H2" });
    const line = topFacts(r).map((f) => `${f.label}: ${f.text}`);
    if (line.length > 0) w.paragraph(line.join(" · "), { indent });
    for (const f of r.facts.slice(0, LIST_FACTS)) {
      const text = f.text.length > 300 ? `${f.text.slice(0, 300)}…` : f.text;
      w.paragraph(`${f.label}: ${text}`, { indent });
    }
    // The next row starts below the picture, when this one ended beside it.
    if (w.page === page) w.y = Math.min(w.y, top - (image === undefined ? 0 : LIST_PICTURE));
    w.end();
  }
  return pictures;
}

function pageNumbers(w: Writer, title: string, face: Face): void {
  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    const text = w.measured(`${title.slice(0, 60)} · Page ${String(i + 1)} of ${String(total)}`);
    const x = Math.max(MARGIN, PAGE_WIDTH - MARGIN - widthOf(face, text, SMALL));
    w.artifact(() => {
      drawLine(page, face, text, x, MARGIN / 2, SMALL);
    }, page);
  });
}

/** One card a record; what doesn't fit is left off, the last line ending with "…". */
async function drawCards(
  doc: PDFDocument,
  input: RecordSheetsInput,
  faces: { readonly regular: Face; readonly bold: Face; readonly cjkFontsMissing: boolean },
): Promise<number> {
  let pictures = 0;
  // Its wrapping and its "?" for a character no font has; it draws nothing itself.
  const measure = new Writer(await PDFDocument.create(), faces.regular, faces.bold, false);
  for (const [i, r] of input.records.entries()) {
    const page = doc.addPage([CARD_WIDTH, CARD_HEIGHT]);
    const write = (text: string, x: number, y: number, size: number, face: Face) => {
      drawLine(page, face, text, x, y, size);
    };
    const inner = CARD_WIDTH - 2 * CARD_MARGIN;
    // Letters with no font installed (S-1712): said once, in the first
    // card's bottom margin, as on label sheets.
    if (i === 0 && faces.cjkFontsMissing) {
      CJK_FONTS_MISSING.split(/(?<=installed\.) /).forEach((line, n) => {
        write(line, CARD_MARGIN, 10 - n * 6, 4.5, faces.regular);
      });
    }
    const first = (text: string, face: Face, size: number, width: number, lines = 1): string[] => {
      const wrapped = measure.wrap(text, face, size, width - widthOf(face, "…", size));
      return wrapped.length <= lines
        ? wrapped
        : [...wrapped.slice(0, lines - 1), `${wrapped[lines - 1] ?? ""}…`];
    };
    let y = CARD_HEIGHT - CARD_MARGIN - 11;
    const number = first(r.number, faces.bold, 11, inner / 2)[0] ?? "";
    write(number, CARD_MARGIN, y, 11, faces.bold);
    const place = first(r.place, faces.regular, 8, inner / 2)[0] ?? "";
    write(place, CARD_WIDTH - CARD_MARGIN - widthOf(faces.regular, place, 8), y, 8, faces.regular);
    y -= 6;
    page.drawLine({
      start: { x: CARD_MARGIN, y },
      end: { x: CARD_WIDTH - CARD_MARGIN, y },
      thickness: 0.7,
      color: INK,
    });
    const top = y - 6;
    const image = await pictureOf(doc, r);
    let width = inner;
    if (image !== undefined) {
      const size = sized(image, 90, 90);
      page.drawImage(image, {
        x: CARD_WIDTH - CARD_MARGIN - size.width,
        y: top - size.height,
        ...size,
      });
      width = inner - size.width - 10;
      pictures += 1;
    }
    y = top;
    for (const line of first(r.title, faces.bold, 11, width, 2)) {
      y -= 13;
      write(line, CARD_MARGIN, y, 11, faces.bold);
    }
    y -= 3;
    const facts = [
      ...(r.accession === "" ? [] : [{ label: "Accession", text: r.accession }]),
      ...r.facts,
    ];
    for (const f of facts) {
      const room = Math.floor((y - CARD_MARGIN) / 10);
      if (room < 1) break;
      const lines = first(
        `${f.label}: ${f.text.slice(0, 600)}`,
        faces.regular,
        8.5,
        width,
        Math.min(3, room),
      );
      for (const line of lines) {
        y -= 10;
        write(line, CARD_MARGIN, y, 8.5, faces.regular);
      }
    }
  }
  return pictures;
}

export async function recordSheetsPdf(given: RecordSheetsInput): Promise<RecordSheetsPdf> {
  const madeAt = Number.isNaN(given.madeAt.getTime()) ? new Date(0) : given.madeAt;
  const input = { ...given, madeAt, records: given.records.slice(0, MAX_SHEET_RECORDS) };
  const doc = await PDFDocument.create();
  doc.setCreationDate(madeAt);
  doc.setModificationDate(madeAt);
  doc.setProducer("Oculus");
  doc.setCreator("Oculus");
  doc.setTitle(input.title);
  doc.setLanguage("en");
  const faces = await facesFor(doc, charactersOf(input));
  let pictures: number;
  if (input.layout === "card") {
    pictures = await drawCards(doc, input, faces);
  } else {
    const w = new Writer(doc, faces.regular, faces.bold);
    // As every other printed form says it (S-1712).
    noteMissingCjkFonts(w, faces);
    pictures = await (input.layout === "sheet" ? drawSheets : drawList)(w, input);
    pageNumbers(w, input.title, faces.regular);
    finishTags(w);
  }
  await finishFonts(doc);
  const pdf = await doc.save({ useObjectStreams: false });
  return { pdf, pages: doc.getPageCount(), pictures };
}
