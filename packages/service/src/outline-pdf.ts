/**
 * A few titled sections of plain facts as a printable PDF (S-627, S-628): an
 * emergency plan with its salvage list, a description of a lost object. A
 * section has blocks; a block has a heading and lines, each "Label: value"
 * or text alone, and may have a picture. Drawn with deed-pdf.ts's tagged
 * writer and fonts (Helvetica, or the bundled Noto Sans when a value needs
 * it); pdf-lib only, no outside service. Values are text: nothing in them is
 * run, fetched or linked. Loaded only when one is made.
 */
import { PDFDocument, type PDFImage } from "pdf-lib";
import {
  BODY,
  facesFor,
  finishFonts,
  finishTags,
  INK,
  MARGIN,
  noteMissingCjkFonts,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  runsOf,
  SECTION,
  SMALL,
  TITLE,
  widthOf,
  Writer,
} from "./deed-pdf.js";

/** The most characters of one value drawn; a longer one ends with "…". */
export const MAX_OUTLINE_VALUE = 8_000;
/** The tallest a picture is drawn, in points (about 3.3 inches). */
const MAX_PICTURE_HEIGHT = 240;

export interface OutlineLine {
  readonly label?: string;
  readonly text: string;
}
export interface OutlinePicture {
  readonly format: "jpeg" | "png";
  readonly bytes: Uint8Array;
}
export interface OutlineBlock {
  readonly heading?: string;
  readonly lines: readonly OutlineLine[];
  readonly picture?: OutlinePicture;
}
export interface OutlineSection {
  readonly heading: string;
  readonly blocks: readonly OutlineBlock[];
  /** Said when there is nothing in it. */
  readonly none?: string;
}
export interface OutlinePdfInput {
  readonly organizationName: string;
  readonly title: string;
  /** Under the title, such as when it was made. */
  readonly intro: string;
  readonly sections: readonly OutlineSection[];
  readonly madeAt: Date;
}

const cut = (text: string) =>
  text.length > MAX_OUTLINE_VALUE ? `${text.slice(0, MAX_OUTLINE_VALUE)}…` : text;
const lineText = (l: OutlineLine) =>
  l.label === undefined ? cut(l.text) : `${l.label}: ${cut(l.text)}`;

async function imageOf(
  doc: PDFDocument,
  picture: OutlinePicture | undefined,
): Promise<PDFImage | undefined> {
  if (picture === undefined) return undefined;
  try {
    // A copy: pdf-lib reads a JPEG from the start of its whole buffer, and a
    // small file read by Node is a slice of a shared one.
    const bytes = Uint8Array.from(picture.bytes);
    return picture.format === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    // Not a picture pdf-lib reads: its words stand alone.
    return undefined;
  }
}

export async function outlinePdf(input: OutlinePdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setCreationDate(input.madeAt);
  doc.setModificationDate(input.madeAt);
  doc.setProducer("Oculus");
  doc.setCreator("Oculus");
  doc.setTitle(input.title);
  doc.setLanguage("en");
  const texts = [input.organizationName, input.title, input.intro];
  for (const s of input.sections) {
    texts.push(s.heading, s.none ?? "");
    for (const b of s.blocks) texts.push(b.heading ?? "", ...b.lines.map(lineText));
  }
  const codes = new Set<number>();
  for (const text of texts) {
    for (const char of text.normalize("NFC")) codes.add(char.codePointAt(0) ?? 0x3f);
  }
  const faces = await facesFor(doc, codes);
  const w = new Writer(doc, faces.regular, faces.bold);
  noteMissingCjkFonts(w, faces);
  w.paragraph(input.organizationName, { size: BODY });
  w.paragraph(input.title, { size: TITLE, bold: true, role: "H1" });
  w.paragraph(input.intro, { size: BODY });
  for (const section of input.sections) {
    w.begin("Sect");
    w.gap(12);
    w.room(SECTION * 3);
    w.paragraph(section.heading, { size: SECTION, bold: true, role: "H2" });
    if (section.blocks.length === 0 && section.none !== undefined) {
      w.paragraph(section.none, { size: BODY });
    }
    for (const block of section.blocks) {
      const image = await imageOf(doc, block.picture);
      w.begin("Div");
      w.gap(6);
      w.room(BODY * 3);
      if (block.heading !== undefined) {
        w.paragraph(block.heading, { size: BODY, bold: true, role: "H3" });
      }
      if (image !== undefined && image.width > 0 && image.height > 0) {
        const scale = Math.min(
          (PAGE_WIDTH - 2 * MARGIN) / image.width,
          Math.min(MAX_PICTURE_HEIGHT, PAGE_HEIGHT - 2 * MARGIN - 80) / image.height,
          1,
        );
        const [width, height] = [image.width * scale, image.height * scale];
        w.room(height + BODY * 3);
        const y = w.y - height;
        // The picture is an artifact; the words with it are what a reader hears.
        w.artifact(() => {
          w.page.drawImage(image, { x: MARGIN, y, width, height });
        });
        w.blank = false;
        w.y = y - 4;
      }
      for (const line of block.lines) {
        w.paragraph(lineText(line), {
          size: BODY,
          indent: block.heading === undefined ? 0 : 12,
        });
      }
      w.end();
    }
    w.end();
  }
  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    const shown = w.measured(
      `${input.title.slice(0, 60)} · Page ${String(i + 1)} of ${String(total)}`,
    );
    const x = Math.max(MARGIN, PAGE_WIDTH - MARGIN - widthOf(faces.regular, shown, SMALL));
    w.artifact(() => {
      let at = x;
      for (const run of runsOf(faces.regular, shown)) {
        page.drawText(run.text, { x: at, y: MARGIN / 2, size: SMALL, font: run.font, color: INK });
        at += widthOf(faces.regular, run.text, SMALL);
      }
    }, page);
  });
  finishTags(w);
  await finishFonts(doc);
  return doc.save({ useObjectStreams: false });
}
