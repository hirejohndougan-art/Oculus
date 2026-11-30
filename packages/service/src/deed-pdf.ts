/**
 * A deed of gift template as a printable blank form (T-069g, D-143), for
 * donors who would rather sign on paper (DEED_TEMPLATES.md: "Any approved
 * template can also be printed as a blank PDF"). The signed paper copy is
 * then scanned into the accession (T-066).
 *
 * The template is checked again here (`validateDeedTemplate`), so a stored
 * row that no longer passes is refused, never drawn. Then, page by page
 * (US Letter, one-inch margins, Helvetica, never smaller than 11 pt):
 *
 * - The template's title, and each section's title. **Staff-only sections
 *   are left out**: they are filled in by staff and never shown to the
 *   donor (D-139), and only they may name staff-only merge fields.
 * - Wording (`heading`, `text`, `agreement`) as text, never as markup: a
 *   merge field becomes its value when the caller gives one (the
 *   organization's and site's names) and otherwise a labelled blank to
 *   write on; a link `[label](https://…)` prints as "label (https://…)".
 * - Each answer block as its label with room to write: lines for answers,
 *   boxes for choices and agreements, a table for item lists, and for a
 *   signature the signature line, the printed name and the date. A
 *   required block says "(required)"; a block shown only after a certain
 *   answer says which ("Only if you chose … above").
 * - `pageBreak` starts a new page; every page is numbered "Page n of m".
 *
 * The standard Helvetica fonts encode Windows-1252 only, which covers
 * English and Spanish; any other character prints as "?" and is counted in
 * `replaced`, so a caller can say the printed form isn't faithful (fonts
 * for other scripts are for later, with a font file and its license,
 * D-073). Nothing the template says is run, fetched or embedded: the PDF
 * holds text and lines only, no links, forms, scripts or files.
 */
import {
  DEED_MERGE_FIELDS,
  validateDeedTemplate,
  type DeedBlock,
  type DeedTemplate,
  type Validated,
} from "@oculus/core";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/** Values a caller knows for merge fields (a blank form knows the organization's). */
export type DeedPdfValues = Readonly<Partial<Record<(typeof DEED_MERGE_FIELDS)[number], string>>>;

export interface DeedPdf {
  readonly pdf: Uint8Array;
  readonly pages: number;
  /** Characters the standard fonts can't print, printed as "?". */
  readonly replaced: number;
}

export const PAGE_WIDTH = 612;
export const PAGE_HEIGHT = 792;
export const MARGIN = 72;
export const BODY = 11;
export const SMALL = 11;
export const TITLE = 18;
export const SECTION = 14;
const LINE = 1.4;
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
  condition: "Condition",
  notes: "Notes",
};

/** Windows-1252 has these beyond Latin-1 (0x80–0x9F). */
const CP1252_EXTRA = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152,
  0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, 0x017e, 0x0178,
]);

/** Draws text and lines onto US Letter pages (shared with the signed form, T-067e). */
export class Writer {
  page!: PDFPage;
  y = 0;
  replaced = 0;
  readonly pages: PDFPage[] = [];

  constructor(
    readonly doc: PDFDocument,
    readonly font: PDFFont,
    readonly bold: PDFFont,
  ) {
    this.newPage();
  }

  newPage(): void {
    this.page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.pages.push(this.page);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  /** Room for `height` more points, else a new page. */
  room(height: number): void {
    if (this.y - height < MARGIN + 24) this.newPage();
  }

  /** Text the fonts can print: other characters become "?" (counted). */
  printable(text: string): string {
    let out = "";
    for (const char of text.replace(/\s+/g, " ")) {
      const code = char.codePointAt(0) ?? 0x3f;
      if (
        (code >= 0x20 && code <= 0x7e) ||
        (code >= 0xa0 && code <= 0xff) ||
        CP1252_EXTRA.has(code)
      ) {
        out += char;
      } else {
        out += "?";
        this.replaced += 1;
      }
    }
    return out;
  }

  /** Lines of `text` wrapped to `width` at `size`. */
  wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const words = this.printable(text)
      .split(" ")
      .filter((w) => w !== "");
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const next = line === "" ? word : `${line} ${word}`;
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }
      if (line !== "") lines.push(line);
      // A single word wider than the line is cut into pieces that fit.
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut -= 1;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    if (line !== "") lines.push(line);
    return lines;
  }

  paragraph(text: string, options: { size?: number; bold?: boolean; indent?: number } = {}): void {
    const size = options.size ?? BODY;
    const font = options.bold === true ? this.bold : this.font;
    const indent = options.indent ?? 0;
    for (const line of this.wrap(text, font, size, PAGE_WIDTH - 2 * MARGIN - indent)) {
      this.room(size * LINE);
      this.y -= size * LINE;
      this.page.drawText(line, { x: MARGIN + indent, y: this.y, size, font, color: INK });
    }
  }

  gap(points: number): void {
    this.y -= points;
  }

  /** A line to write on, `width` points long (the text width by default). */
  writeLine(label?: string, width = PAGE_WIDTH - 2 * MARGIN): void {
    this.room(BODY * 2.4);
    this.y -= BODY * 2.2;
    let x = MARGIN;
    if (label !== undefined) {
      const text = this.printable(label);
      this.page.drawText(text, { x, y: this.y, size: SMALL, font: this.font, color: INK });
      x += this.font.widthOfTextAtSize(text, SMALL) + 8;
    }
    this.page.drawLine({
      start: { x, y: this.y - 2 },
      end: { x: MARGIN + width, y: this.y - 2 },
      thickness: 0.7,
      color: INK,
    });
  }

  /** A box to tick, then its wrapped label. */
  box(label: string): void {
    const lines = this.wrap(label, this.font, BODY, PAGE_WIDTH - 2 * MARGIN - 22);
    this.room(BODY * LINE * Math.max(1, lines.length) + 4);
    this.y -= BODY * LINE;
    this.page.drawRectangle({
      x: MARGIN,
      y: this.y - 1,
      width: 10,
      height: 10,
      borderColor: INK,
      borderWidth: 0.8,
    });
    lines.forEach((line, i) => {
      if (i > 0) this.y -= BODY * LINE;
      this.page.drawText(line, {
        x: MARGIN + 18,
        y: this.y,
        size: BODY,
        font: this.font,
        color: INK,
      });
    });
  }

  table(columns: readonly string[], rows: number): void {
    const width = PAGE_WIDTH - 2 * MARGIN;
    const height = BODY * 2.2;
    this.room(height * (rows + 1) + 4);
    const widths = columns.map((c) => (c === "description" ? 2 : 1));
    const unit = width / widths.reduce((a, b) => a + b, 0);
    const top = this.y - 4;
    for (let r = 0; r <= rows; r += 1) {
      let x = MARGIN;
      const y = top - (r + 1) * height;
      columns.forEach((c, i) => {
        const w = (widths[i] ?? 1) * unit;
        this.page.drawRectangle({ x, y, width: w, height, borderColor: INK, borderWidth: 0.6 });
        if (r === 0) {
          this.page.drawText(this.printable(COLUMNS[c] ?? c), {
            x: x + 4,
            y: y + 7,
            size: SMALL,
            font: this.bold,
            color: INK,
          });
        }
        x += w;
      });
    }
    this.y = top - (rows + 1) * height - 4;
  }
}

/** The wording with merge fields filled or blank, and links as "label (address)". */
export function wording(text: string, values: DeedPdfValues): string {
  return text
    .replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_m, name: string) => {
      const value = Object.hasOwn(values, name) ? values[name as keyof DeedPdfValues] : undefined;
      if (value !== undefined && value.trim() !== "") return value;
      return `__________ (${MERGE_LABELS[name] ?? "fill in"})`;
    })
    .replace(
      /\[([^\]\n]*)\]\(([^)\s]*)\)/g,
      (_m, label: string, url: string) => `${label} (${url})`,
    );
}

function optionLabels(template: DeedTemplate, condition: NonNullable<DeedBlock["showIf"]>): string {
  const block = template.sections.flatMap((s) => s.blocks).find((b) => b.id === condition.block);
  const ids = "is" in condition ? condition.is : condition.isNot;
  const labels = ids.map((id) => block?.options?.find((o) => o.id === id)?.label ?? id);
  const quoted = labels.map((l) => `"${l}"`).join(" or ");
  const where = block?.label === undefined ? "above" : `for "${block.label}" above`;
  return "is" in condition
    ? `Only if you chose ${quoted} ${where}.`
    : `Only if you didn't choose ${quoted} ${where}.`;
}

function label(block: DeedBlock): string {
  const text = block.label ?? "";
  return block.required === true ? `${text} (required)` : text;
}

function drawBlock(
  w: Writer,
  template: DeedTemplate,
  block: DeedBlock,
  values: DeedPdfValues,
): void {
  if (block.showIf !== undefined) {
    w.gap(4);
    w.paragraph(optionLabels(template, block.showIf), { size: SMALL });
  }
  switch (block.type) {
    case "heading":
      w.gap(6);
      w.paragraph(wording(block.text ?? "", values), { size: SECTION - 1, bold: true });
      return;
    case "text":
      w.gap(4);
      w.paragraph(wording(block.text ?? "", values));
      return;
    case "agreement":
      w.gap(4);
      w.box(`${wording(block.text ?? "", values)}${block.required === true ? " (required)" : ""}`);
      return;
    case "pageBreak":
      w.newPage();
      return;
    case "shortAnswer":
    case "name":
    case "email":
    case "phone":
      w.gap(4);
      w.writeLine(`${label(block)}:`);
      return;
    case "date":
      w.gap(4);
      w.writeLine(`${label(block)}:`, 260);
      return;
    case "initials":
      w.gap(4);
      w.writeLine(`${label(block)}:`, 200);
      return;
    case "longAnswer":
    case "address":
      w.gap(4);
      w.paragraph(label(block));
      for (let i = 0; i < (block.type === "address" ? 3 : 5); i += 1) w.writeLine();
      return;
    case "singleChoice":
    case "multipleChoice":
      w.gap(4);
      w.paragraph(
        `${label(block)} ${block.type === "singleChoice" ? "(tick one)" : "(tick all that apply)"}`,
      );
      for (const option of block.options ?? []) w.box(option.label);
      return;
    case "itemList":
      w.gap(4);
      w.paragraph(label(block));
      w.table(block.columns ?? ["description"], 8);
      return;
    case "file":
      w.gap(4);
      w.paragraph(`${label(block)}: attach it to this form.`);
      return;
    case "signature": {
      w.gap(10);
      const who = block.signer === undefined ? "" : (SIGNERS[block.signer] ?? "");
      w.paragraph(
        `${block.label ?? who}${block.label !== undefined && who !== "" ? ` (${who})` : ""}`,
        { bold: true },
      );
      w.writeLine("Signature:");
      w.writeLine("Printed name:");
      w.writeLine("Date:", 260);
      return;
    }
  }
}

/**
 * The blank form of `input` (see the module header). `values` fills merge
 * fields the caller knows, such as the organization's name. Refuses a
 * template that doesn't pass `validateDeedTemplate`.
 */
export async function blankDeedPdf(
  input: unknown,
  values: DeedPdfValues = {},
): Promise<Validated<DeedPdf>> {
  const checked = validateDeedTemplate(input);
  if (!checked.ok) return checked;
  const template = checked.value;
  const doc = await PDFDocument.create();
  // A fixed date: the same template gives the same file (no "today" inside).
  const fixed = new Date(Date.UTC(2000, 0, 1));
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  doc.setProducer("Oculus");
  doc.setCreator("Oculus");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(doc, font, bold);
  doc.setTitle(template.title);
  doc.setLanguage(template.language);

  w.paragraph(wording(template.title, values), { size: TITLE, bold: true });
  if (values["organization.name"] !== undefined) {
    w.paragraph(values["organization.name"], { size: BODY });
  }
  for (const section of template.sections) {
    // Filled in by staff: never on the donor's form.
    if (section.staffOnly === true) continue;
    w.gap(14);
    w.room(SECTION * 3);
    w.paragraph(section.title, { size: SECTION, bold: true });
    for (const block of section.blocks) drawBlock(w, template, block, values);
  }

  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    const text = `Page ${String(i + 1)} of ${String(total)}`;
    page.drawText(text, {
      x: PAGE_WIDTH - MARGIN - font.widthOfTextAtSize(text, SMALL),
      y: MARGIN / 2,
      size: SMALL,
      font,
      color: INK,
    });
  });
  const pdf = await doc.save({ useObjectStreams: false });
  return { ok: true, value: Object.freeze({ pdf, pages: total, replaced: w.replaced }) };
}
