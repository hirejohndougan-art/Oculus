/**
 * A shared condition, treatment or assessment report as a PDF (T-176a; the
 * report: `@oculus/core/report-shares`, D-466 as added to): what a person
 * without an account (a conservator, a lender, an insurer) downloads from
 * the link staff send them. The organization's name, the report's kind and
 * the title of what it is about, the day it was made, then each fact as
 * "Label: value", then the photographs (before, then after), each drawn
 * no wider than the text and no taller than `MAX_PHOTO_HEIGHT`, with its
 * title under it.
 *
 * Drawn with deed-pdf.ts's tagged writer and fonts (Helvetica, or the
 * bundled Noto Sans when a value needs it); pdf-lib only, no outside
 * service. Values are text: nothing in them is run, fetched or linked. A
 * picture pdf-lib can't read is left out and its title says so; at most
 * `MAX_PDF_PHOTOS` pictures are drawn.
 *
 * Only what `SharedReport` carries can be drawn: the report's builder has
 * already left out money, staff notes and IDs. Loaded only with the routes
 * that serve a shared report.
 */
import type {
  SharedReport,
  SharedReportFactKey,
  ReportShareKind,
} from "@oculus/core/report-shares";
import { PDFDocument, type PDFImage } from "pdf-lib";
import {
  BODY,
  facesFor,
  finishFonts,
  finishTags,
  INK,
  MARGIN,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  runsOf,
  SECTION,
  SMALL,
  TITLE,
  widthOf,
  Writer,
} from "./deed-pdf.js";

/** The most photographs drawn. */
export const MAX_PDF_PHOTOS = 40;
/** The tallest a photograph is drawn, in points (about 3.3 inches). */
export const MAX_PHOTO_HEIGHT = 240;
/** The most characters of one value drawn; a longer one ends with "…". */
export const MAX_PDF_VALUE = 8000;

/** A photograph's picture, as the service read it for the link. */
export interface SharedReportPicture {
  /** The photograph's record, as in the report's `photos`. */
  readonly recordId: string;
  readonly format: "jpeg" | "png";
  readonly bytes: Uint8Array;
}

export interface SharedReportPdfInput {
  readonly report: SharedReport;
  /** The photographs' pictures, by record; one missing is listed by its title alone. */
  readonly pictures?: readonly SharedReportPicture[];
  /** When it was made (the caller's clock), shown as a date. */
  readonly madeAt: Date;
}

export interface SharedReportPdf {
  readonly pdf: Uint8Array;
  readonly pages: number;
  /** Pictures drawn. */
  readonly photos: number;
}

/** Each report's name, as its heading says it. */
export const SHARED_REPORT_KIND_WORDS: Readonly<Record<ReportShareKind, string>> = Object.freeze({
  condition_check: "Condition report",
  treatment: "Conservation treatment report",
  assessment: "Assessment report",
});

/** Each fact's label. */
export const SHARED_REPORT_FACT_WORDS: Readonly<Record<SharedReportFactKey, string>> =
  Object.freeze({
    status: "Status",
    checkedOn: "Checked on",
    checkedBy: "Checked by",
    assessedOn: "Assessed on",
    assessedBy: "Assessed by",
    reason: "Reason for the check",
    condition: "Condition",
    fitToMove: "Fit to move",
    findings: "Findings",
    conditionNote: "About its condition",
    housing: "Housing needs",
    processing: "Processing",
    processedPercent: "Percent processed",
    linearFeet: "Linear feet",
    items: "Items",
    proposedOn: "Proposed on",
    proposal: "Condition and proposed treatment",
    approvedOn: "Approved on",
    conservator: "Conservator",
    startedOn: "Begun on",
    completedOn: "Completed on",
    materials: "Materials",
    methods: "Methods",
    recommendations: "Recommendations for care",
  });

/** The words for the codes a value may be (conditions, reasons, statuses, housing needs). */
export const SHARED_REPORT_CODE_WORDS: Readonly<Record<string, string>> = Object.freeze({
  good: "Good",
  fair: "Fair",
  needs_conservation: "Needs conservation",
  entry: "On entry",
  routine: "Routine check",
  audit: "Audit",
  loan_out: "Before a loan out",
  loan_in: "On a loan in",
  loan_return: "On return from loan",
  exhibition: "Exhibition",
  move: "Move",
  conservation: "Conservation",
  damage: "Damage",
  other: "Other",
  proposed: "Proposed",
  approved: "Approved",
  completed: "Completed",
  cancelled: "Cancelled",
  rehouse: "Rehouse",
  mould: "Mould",
  pests: "Pests",
  fragile: "Fragile",
  unprocessed: "Unprocessed",
  partly: "Partly processed",
  processed: "Processed",
  yes: "Yes",
  no: "No",
});

/** The facts whose values are codes from a list, worded by `SHARED_REPORT_CODE_WORDS`. */
const CODED: ReadonlySet<SharedReportFactKey> = new Set([
  "status",
  "reason",
  "condition",
  "fitToMove",
  "housing",
  "processing",
]);

/** A fact's value as the reader sees it. */
export function sharedFactText(key: SharedReportFactKey, value: string): string {
  const text = CODED.has(key)
    ? value
        .split(", ")
        .map((code) => SHARED_REPORT_CODE_WORDS[code] ?? code)
        .join(", ")
    : value;
  return text.length > MAX_PDF_VALUE ? `${text.slice(0, MAX_PDF_VALUE)}…` : text;
}

function charactersNeeded(texts: readonly string[]): Set<number> {
  const codes = new Set<number>();
  for (const text of texts) {
    for (const char of text.normalize("NFC")) codes.add(char.codePointAt(0) ?? 0x3f);
  }
  return codes;
}

async function embedded(
  doc: PDFDocument,
  picture: SharedReportPicture,
): Promise<PDFImage | undefined> {
  try {
    return picture.format === "png"
      ? await doc.embedPng(picture.bytes)
      : await doc.embedJpg(picture.bytes);
  } catch {
    // Not a picture pdf-lib reads: listed by its title alone.
    return undefined;
  }
}

export async function sharedReportPdf(input: SharedReportPdfInput): Promise<SharedReportPdf> {
  const { report } = input;
  const heading = SHARED_REPORT_KIND_WORDS[report.kind];
  const facts = report.facts.map((f) => ({
    label: SHARED_REPORT_FACT_WORDS[f.key],
    text: sharedFactText(f.key, f.value),
  }));
  const photos = report.photos.slice(0, MAX_PDF_PHOTOS);
  const pictures = new Map((input.pictures ?? []).map((p) => [p.recordId, p]));

  const doc = await PDFDocument.create();
  const fixed = Number.isNaN(input.madeAt.getTime()) ? new Date(0) : input.madeAt;
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  doc.setProducer("Oculus");
  doc.setCreator("Oculus");
  doc.setTitle(`${heading}: ${report.title}`);
  doc.setLanguage("en");

  const texts: string[] = [
    heading,
    report.title,
    report.organizationName,
    ...facts.flatMap((f) => [f.label, f.text]),
    ...photos.map((p) => p.title),
  ];
  const faces = await facesFor(doc, charactersNeeded(texts));
  const w = new Writer(doc, faces.regular, faces.bold);

  w.paragraph(report.organizationName, { size: BODY });
  w.paragraph(`${heading}: ${report.title}`, { size: TITLE, bold: true, role: "H1" });
  w.paragraph(
    `Made ${fixed.toISOString().slice(0, 10)}. Shared by the organization for this report only.`,
    { size: BODY },
  );

  w.begin("Sect");
  w.gap(10);
  for (const fact of facts) {
    w.begin("Div");
    w.gap(6);
    w.room(BODY * 3);
    w.paragraph(fact.label, { size: BODY, bold: true, role: "H2" });
    w.paragraph(fact.text, { size: BODY, indent: 12 });
    w.end();
  }
  w.end();

  let drawn = 0;
  if (photos.length > 0) {
    w.begin("Sect");
    w.gap(12);
    w.room(SECTION * 3);
    w.paragraph("Photographs", { size: SECTION, bold: true, role: "H2" });
    for (const photo of photos) {
      const side = photo.side === "before" ? "Before treatment" : "After treatment";
      const picture = pictures.get(photo.recordId);
      const image = picture === undefined ? undefined : await embedded(doc, picture);
      w.begin("Div");
      w.gap(8);
      if (image !== undefined && image.width > 0 && image.height > 0) {
        const maxWidth = PAGE_WIDTH - 2 * MARGIN;
        const maxHeight = Math.min(MAX_PHOTO_HEIGHT, PAGE_HEIGHT - 2 * MARGIN - 80);
        const scale = Math.min(maxWidth / image.width, maxHeight / image.height, 1);
        const width = image.width * scale;
        const height = image.height * scale;
        w.room(height + BODY * 3);
        const y = w.y - height;
        // The picture is an artifact; its title, drawn under it, is what a reader hears.
        w.artifact(() => {
          w.page.drawImage(image, { x: MARGIN, y, width, height });
        });
        w.blank = false;
        w.y = y - 4;
        drawn += 1;
        w.paragraph(`${side}: ${photo.title}`, { size: BODY });
      } else {
        w.room(BODY * 3);
        w.paragraph(`${side}: ${photo.title} (the picture can't be shown here)`, { size: BODY });
      }
      w.end();
    }
    if (report.photos.length > photos.length) {
      w.paragraph(
        `This PDF shows the first ${String(photos.length)} of ${String(report.photos.length)} photographs.`,
        { size: BODY },
      );
    }
    w.end();
  }

  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    const text = `${report.title.slice(0, 60)} · Page ${String(i + 1)} of ${String(total)}`;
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
  return { pdf, pages: total, photos: drawn };
}
