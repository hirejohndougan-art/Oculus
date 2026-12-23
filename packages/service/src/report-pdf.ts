/**
 * A report as a printable PDF (T-143e, D-327): the report's name, when it
 * was made and how many records matched, the counts when it is grouped,
 * then each row as a short block (the first column as its heading, then
 * "Label: value" for the others), so any number of columns fits a portrait
 * page. Drawn with deed-pdf.ts's tagged writer and fonts (Helvetica, or the
 * bundled Noto Sans when a value needs it); pdf-lib only, no outside
 * service. Values are text: nothing in them is run, fetched or linked.
 *
 * Bounded for shared hosting: at most MAX_PDF_ROWS rows and MAX_PDF_CELL
 * characters a value; the PDF says plainly when it holds fewer rows than
 * matched.
 */
import type { ReportResult } from "@oculus/core";
import { PDFDocument } from "pdf-lib";
import {
  BODY,
  facesFor,
  finishFonts,
  finishTags,
  INK,
  MARGIN,
  noteMissingCjkFonts,
  PAGE_WIDTH,
  runsOf,
  SECTION,
  SMALL,
  TITLE,
  widthOf,
  Writer,
} from "./deed-pdf.js";

/** The most rows a PDF draws (the CSV has them all, up to the report's own limit). */
export const MAX_PDF_ROWS = 1000;
/** The most characters of one value drawn; a longer one ends with "…". */
export const MAX_PDF_CELL = 2000;
/** The longest report name drawn as the title. */
export const MAX_PDF_TITLE = 200;

export interface ReportPdfInput {
  readonly result: ReportResult;
  /** The report's name, or a plain "Report" when it has none. */
  readonly title?: string;
  /** When it was made (the caller's clock), shown as a date. */
  readonly madeAt: Date;
}

export interface ReportPdf {
  readonly pdf: Uint8Array;
  readonly pages: number;
  /** Rows drawn (fewer than the result's when past MAX_PDF_ROWS). */
  readonly rows: number;
}

function cell(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > MAX_PDF_CELL ? `${text.slice(0, MAX_PDF_CELL)}…` : text;
}

function oneLine(value: string | undefined, fallback: string): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_PDF_TITLE);
  return text === "" ? fallback : text;
}

function countText(n: number, one: string, many: string): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** Every character the PDF may draw, so the fonts cover them. */
function charactersNeeded(texts: readonly string[]): Set<number> {
  const codes = new Set<number>();
  for (const text of texts) {
    for (const char of text.normalize("NFC")) codes.add(char.codePointAt(0) ?? 0x3f);
  }
  return codes;
}

export async function reportPdf(input: ReportPdfInput): Promise<ReportPdf> {
  const { result } = input;
  const title = oneLine(input.title, "Report");
  const rows = result.rows.slice(0, MAX_PDF_ROWS);
  const labels = result.columns.map((c) => oneLine(c.label, c.key));
  const cells = rows.map((row) => row.map((v) => cell(v)));
  const groups = (result.groups ?? []).map((g) => ({ value: cell(g.value), count: g.count }));

  const doc = await PDFDocument.create();
  const fixed = Number.isNaN(input.madeAt.getTime()) ? new Date(0) : input.madeAt;
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  doc.setProducer("Oculus");
  doc.setCreator("Oculus");
  doc.setTitle(title);
  doc.setLanguage("en");

  const texts: string[] = [title, ...labels, ...groups.map((g) => g.value)];
  for (const row of cells) texts.push(...row);
  const faces = await facesFor(doc, charactersNeeded(texts));
  const w = new Writer(doc, faces.regular, faces.bold);

  noteMissingCjkFonts(w, faces);
  w.paragraph(title, { size: TITLE, bold: true, role: "H1" });
  const made = fixed.toISOString().slice(0, 10);
  w.paragraph(`Made ${made}. ${countText(result.total, "record", "records")} matched.`, {
    size: BODY,
  });
  const cut = result.rowsCut || rows.length < result.rows.length;
  if (cut) {
    w.paragraph(
      `This PDF shows the first ${countText(rows.length, "row", "rows")}. Download the report as CSV for more, or narrow it with a filter.`,
      { size: BODY },
    );
  }

  if (groups.length > 0) {
    w.begin("Sect");
    w.gap(10);
    w.room(SECTION * 3);
    w.paragraph("Counts", { size: SECTION, bold: true, role: "H2" });
    for (const g of groups) {
      w.paragraph(`${g.value === "" ? "(empty)" : g.value}: ${g.count.toLocaleString("en-US")}`, {
        size: BODY,
        indent: 12,
      });
    }
    w.end();
  }

  w.begin("Sect");
  w.gap(10);
  w.room(SECTION * 3);
  w.paragraph("Records", { size: SECTION, bold: true, role: "H2" });
  if (cells.length === 0) w.paragraph("No records matched.", { size: BODY });
  for (const row of cells) {
    w.begin("Div");
    w.gap(8);
    w.room(BODY * 4);
    const [first = "", ...rest] = row;
    w.paragraph(first === "" ? "(no value)" : first, { size: BODY, bold: true, role: "H3" });
    rest.forEach((value, i) => {
      if (value === "") return;
      w.paragraph(`${labels[i + 1] ?? ""}: ${value}`, { size: BODY, indent: 12 });
    });
    w.end();
  }
  w.end();

  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    const text = `${title.slice(0, 60)} · Page ${String(i + 1)} of ${String(total)}`;
    const shown = w.measured(text);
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
  const pdf = await doc.save({ useObjectStreams: false });
  return { pdf, pages: total, rows: rows.length };
}
