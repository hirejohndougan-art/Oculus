/**
 * The fixed PDF of a deed form as a donor signed it online (T-067e, D-154,
 * on D-150 and D-151): what the donor saw, with their answers and
 * signatures, the consent wording they agreed to, the time and the digest
 * of the signed content on every page, so the paper and the record can be
 * matched. Built from the stored submission and the exact approved version
 * it was signed on; drawn with T-069g's writer (US Letter, text and lines
 * only: nothing in it runs, links or fetches), in Helvetica or, when a word
 * on it needs them, the blank form's Noto Sans fonts (S-127d). Tagged as the
 * blank form is (S-164): a structure tree in reading order (the title and
 * section titles as headings, each section a Sect), with lines, a drawn
 * signature's strokes and the page footer as artifacts.
 *
 * Shown: the blocks the donor saw (core's `visibleDeedBlocks`), never a
 * staff-only section; the receiving organization's signature line is
 * printed empty for staff to sign later. Wording has its merge fields as
 * they were filled in when signed. A drawn signature is drawn from its
 * stroke numbers into a box; a typed one prints as "/s/ name (typed)".
 */
import {
  visibleDeedBlocks,
  type DeedAnswers,
  type DeedBlock,
  type DeedTemplate,
} from "@oculus/core";
import { PDFDocument } from "pdf-lib";
import {
  BODY,
  INK,
  MARGIN,
  PAGE_WIDTH,
  SECTION,
  SMALL,
  TITLE,
  Writer,
  directionOf,
  facesFor,
  finishFonts,
  finishTags,
  noteMissingCjkFonts,
  runsOf,
  stringsIn,
  widthOf,
  wording,
  type DeedPdf,
  type DeedPdfValues,
} from "./deed-pdf.js";

/** What the PDF is made from: a stored submission and its template version. */
export interface SignedDeedSource {
  readonly id: string;
  readonly templateId: string;
  readonly templateVersion: number;
  readonly template: DeedTemplate;
  readonly merged: Readonly<Record<string, string>>;
  readonly answers: DeedAnswers;
  readonly consentText: string;
  readonly signedAt: string;
  readonly digest: string;
}

const COLUMN_NAMES: Readonly<Record<string, string>> = {
  description: "Description",
  format: "Format",
  quantity: "How many",
  date: "Date",
  dateRange: "Dates",
  condition: "Condition",
  creator: "Made by",
  notes: "Notes",
};

function answerText(block: DeedBlock, value: unknown, values: DeedPdfValues): string[] {
  if (typeof value === "string") {
    if (block.type === "singleChoice") {
      return [wording(block.options?.find((o) => o.id === value)?.label ?? value, values)];
    }
    return value.split(/\r?\n/);
  }
  if (Array.isArray(value)) {
    if (block.type === "multipleChoice") {
      return value.map(
        (v) => `- ${wording(block.options?.find((o) => o.id === v)?.label ?? String(v), values)}`,
      );
    }
    if (block.type === "file") {
      return [
        `${String(value.length)} file${value.length === 1 ? "" : "s"} attached (kept by staff).`,
      ];
    }
    if (block.type === "itemList") {
      return value.map((row, i) => {
        const cells = Object.entries(row as Record<string, unknown>)
          .filter(([, v]) => typeof v === "string" && v !== "")
          .map(([k, v]) => `${COLUMN_NAMES[k] ?? k}: ${String(v)}`);
        return `${String(i + 1)}. ${cells.join("; ")}`;
      });
    }
  }
  return [];
}

/** A drawn signature's strokes, scaled into a box at the writer's place. */
function drawSignature(w: Writer, value: Record<string, unknown>): void {
  const width = Number(value.width);
  const height = Number(value.height);
  const strokes = Array.isArray(value.strokes) ? (value.strokes as number[][]) : [];
  const boxWidth = 240;
  const scale = Math.min(boxWidth / width, 80 / height);
  const boxHeight = height * scale;
  w.room(boxHeight + 12);
  w.y -= boxHeight + 6;
  const bottom = w.y;
  // On the side the form's language starts from, as its words are.
  const left = w.place(MARGIN, boxWidth);
  // Marks only, read as nothing (S-164): the label above says whose it is.
  w.artifact(() => {
    for (const stroke of strokes) {
      for (let i = 2; i < stroke.length; i += 2) {
        w.page.drawLine({
          start: {
            x: left + (stroke[i - 2] ?? 0) * scale,
            y: bottom + (height - (stroke[i - 1] ?? 0)) * scale,
          },
          end: {
            x: left + (stroke[i] ?? 0) * scale,
            y: bottom + (height - (stroke[i + 1] ?? 0)) * scale,
          },
          thickness: 1.2,
          color: INK,
        });
      }
    }
    w.page.drawLine({
      start: { x: left, y: bottom - 2 },
      end: { x: left + boxWidth, y: bottom - 2 },
      thickness: 0.5,
      color: INK,
    });
  });
  w.blank = false;
}

/** Every character the signed form can draw: its wording as filled in, the answers, the consent. */
function charactersDrawn(source: SignedDeedSource, values: DeedPdfValues): Set<number> {
  const raw: string[] = [source.template.title];
  for (const section of source.template.sections) {
    if (section.staffOnly !== true) stringsIn(section, raw);
  }
  const texts = raw.map((text) => wording(text, values));
  stringsIn(source.answers, texts);
  texts.push(source.consentText, source.templateId, "…·");
  const codes = new Set<number>();
  for (const text of texts) {
    for (const char of text.normalize("NFC")) codes.add(char.codePointAt(0) ?? 0x3f);
  }
  return codes;
}

/** The PDF of a signed form. */
export async function signedDeedPdf(source: SignedDeedSource): Promise<DeedPdf> {
  const values = source.merged as DeedPdfValues;
  const doc = await PDFDocument.create();
  // Its own time inside: the same submission gives the same file.
  const at = new Date(source.signedAt);
  doc.setCreationDate(at);
  doc.setModificationDate(at);
  doc.setProducer("Oculus");
  doc.setCreator("Oculus");
  doc.setTitle(source.template.title);
  doc.setLanguage(source.template.language);
  const faces = await facesFor(doc, charactersDrawn(source, values), source.template.language);
  const w = new Writer(doc, faces.regular, faces.bold);
  w.direction = directionOf(source.template.language);

  noteMissingCjkFonts(w, faces, true);
  w.paragraph(wording(source.template.title, values), { size: TITLE, bold: true, role: "H1" });
  w.paragraph(`Signed online on ${source.signedAt.replace("T", " ").replace("Z", "")} (UTC).`, {
    size: BODY,
  });

  const shown = new Set(visibleDeedBlocks(source.template, source.answers).map((b) => b.id));
  for (const section of source.template.sections) {
    if (section.staffOnly === true) continue;
    const blocks = section.blocks.filter(
      (b) => shown.has(b.id) || (b.type === "signature" && b.signer === "representative"),
    );
    if (blocks.length === 0) continue;
    w.begin("Sect");
    w.gap(14);
    w.room(SECTION * 3);
    w.paragraph(section.title, { size: SECTION, bold: true, role: "H2" });
    for (const block of blocks) {
      const value = source.answers[block.id];
      switch (block.type) {
        case "pageBreak":
          break;
        case "heading":
          w.gap(6);
          w.paragraph(wording(block.text ?? "", values), { bold: true });
          break;
        case "text":
          w.gap(4);
          w.paragraph(wording(block.text ?? "", values));
          break;
        case "agreement":
          w.gap(4);
          w.paragraph(
            `${value === true ? "[X] Agreed:" : "[  ] Not agreed:"} ${wording(block.text ?? "", values)}`,
          );
          break;
        case "signature":
        case "initials": {
          w.gap(6);
          w.paragraph(wording(block.label ?? "", values), { bold: true });
          if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            const signature = value as Record<string, unknown>;
            if (signature.kind === "typed") w.paragraph(`/s/ ${String(signature.name)} (typed)`);
            else drawSignature(w, signature);
          } else {
            w.writeLine(block.signer === "representative" ? "To be signed by staff:" : undefined);
          }
          break;
        }
        default: {
          w.gap(4);
          w.paragraph(wording(block.label ?? "", values), { bold: true });
          const lines = answerText(block, value, values);
          if (lines.length === 0) w.paragraph("(not answered)", { indent: 12 });
          for (const line of lines) w.paragraph(line, { indent: 12 });
        }
      }
    }
    w.end();
  }

  w.gap(18);
  w.room(SECTION * 4);
  w.begin("Sect");
  w.paragraph("Electronic signature consent agreed to", { size: SECTION, bold: true, role: "H2" });
  w.paragraph(source.consentText);
  w.gap(10);
  w.paragraph(
    `Form ${source.templateId}, version ${String(source.templateVersion)}; record ${source.id}.`,
  );
  w.paragraph("SHA-256 digest of what was signed:");
  // On a line of its own, so it is never broken.
  w.paragraph(source.digest);
  w.end();

  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    const text = `Digest ${source.digest.slice(0, 16)}… · Page ${String(i + 1)} of ${String(total)}`;
    const printable = w.printable(text);
    // Pagination: an artifact, not read aloud on every page (S-164).
    w.artifact(() => {
      const width = widthOf(faces.regular, printable, SMALL);
      let x = w.place(PAGE_WIDTH - MARGIN - width, width);
      for (const run of runsOf(faces.regular, printable)) {
        page.drawText(run.text, { x, y: MARGIN / 2, size: SMALL, font: run.font, color: INK });
        x += widthOf(faces.regular, run.text, SMALL);
      }
    }, page);
  });
  finishTags(w);
  await finishFonts(doc);
  const pdf = await doc.save({ useObjectStreams: false });
  return Object.freeze({
    pdf,
    pages: total,
    replaced: w.replaced,
    unprintable: Object.freeze([...w.unprintable]),
    font: faces.font,
    ...(faces.cjkFontsMissing ? { cjkFontsMissing: true } : {}),
  });
}
