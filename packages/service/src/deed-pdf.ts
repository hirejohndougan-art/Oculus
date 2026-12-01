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
 * The standard Helvetica fonts encode Windows-1252 only, which covers
 * English and Spanish; any other character prints as "?" and is counted in
 * `replaced` (and listed once each in `unprintable`, S-123), so a caller
 * can say the printed form isn't faithful (fonts
 * for other scripts are for later, with a font file and its license,
 * D-073). Nothing the template says is run, fetched or embedded: the PDF
 * holds text and lines only, no links, forms, scripts or files.
 */
import {
  DEED_MERGE_FIELDS,
  deedLinksIn,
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
  /** Characters the standard fonts can't print, printed as "?" (every one counted). */
  readonly replaced: number;
  /**
   * Those characters, each once, in the order met, at most
   * `MAX_UNPRINTABLE` (S-123; named as S-090 names it, D-143).
   */
  readonly unprintable: readonly string[];
  /** The font the form is drawn with: the standard Helvetica (Windows-1252). */
  readonly font: "standard";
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
  dateRange: "Date range",
  condition: "Condition",
  creator: "Creator",
  notes: "Notes",
};

/** The longest merge value drawn (an organization's name or address, not a document). */
/** The longest merge value printed; a longer one is left as a blank to write on (see `filled`). */
export const MAX_VALUE_LENGTH = 500;
/** How much of an over-long word is measured at a time when it is cut to fit. */
const CUT_WINDOW = 300;

/** Windows-1252 has these beyond Latin-1 (0x80–0x9F). */
const CP1252_EXTRA = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152,
  0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, 0x017e, 0x0178,
]);

const GLYPH_WIDTHS = new WeakMap<PDFFont, Map<string, number>>();

/**
 * How wide `text` is drawn at `size`: its characters' widths added up.
 * pdf-lib's own `widthOfTextAtSize` takes kerning off between pairs, but
 * it writes a line as one plain string, which viewers draw without
 * kerning, so its figure is too small ("P." pairs by about a fifth) and a
 * line that "fits" by it can run past the margin.
 */
function widthOf(font: PDFFont, text: string, size: number): number {
  let widths = GLYPH_WIDTHS.get(font);
  if (!widths) {
    widths = new Map();
    GLYPH_WIDTHS.set(font, widths);
  }
  let total = 0;
  for (const char of text) {
    let width = widths.get(char);
    if (width === undefined) {
      width = font.widthOfTextAtSize(char, 1000);
      widths.set(char, width);
    }
    total += width;
  }
  return (total * size) / 1000;
}

/** Draws text and lines onto US Letter pages (shared with the signed form, T-067e). */
export class Writer {
  page!: PDFPage;
  y = 0;
  replaced = 0;
  /** The replaced characters, each once, at most `MAX_UNPRINTABLE` (S-123). */
  readonly unprintable: string[] = [];
  /** Nothing drawn on the current page yet. */
  blank = true;
  /** A page break asked for, taken when something is next drawn. */
  breakPending = false;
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
    this.blank = true;
    this.breakPending = false;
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

  /** One line of text at the current height. */
  text(line: string, x: number, size: number, font: PDFFont): void {
    this.blank = false;
    this.page.drawText(line, { x, y: this.y, size, font, color: INK });
  }

  /** Text the fonts can print: other characters become "?" (counted). */
  printable(text: string): string {
    let out = "";
    // Composed first: "n" plus a combining tilde is the "ñ" the fonts have.
    for (const char of text.normalize("NFC").replace(/\s+/g, " ")) {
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
  wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const words = this.printable(text)
      .split(" ")
      .filter((w) => w !== "");
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const next = line === "" ? word : `${line} ${word}`;
      if (widthOf(font, next, size) <= width) {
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
        if (rest.length <= CUT_WINDOW && widthOf(font, head, size) <= width) break;
        let low = 1;
        let high = head.length;
        while (low < high) {
          const middle = Math.ceil((low + high) / 2);
          if (widthOf(font, head.slice(0, middle), size) <= width) low = middle;
          else high = middle - 1;
        }
        lines.push(rest.slice(0, low));
        rest = rest.slice(low);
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
  wrapAll(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const part of text.split(/\r\n|\r|\n/)) {
      const wrapped = this.wrap(part, font, size, width);
      if (wrapped.length > 0) lines.push(...wrapped);
      else if (lines.length > 0 && lines.at(-1) !== "") lines.push("");
    }
    while (lines.at(-1) === "") lines.pop();
    return lines;
  }

  paragraph(text: string, options: { size?: number; bold?: boolean; indent?: number } = {}): void {
    const size = options.size ?? BODY;
    const font = options.bold === true ? this.bold : this.font;
    const indent = options.indent ?? 0;
    for (const line of this.wrapAll(text, font, size, PAGE_WIDTH - 2 * MARGIN - indent)) {
      if (line === "") {
        this.y -= size * LINE * 0.5;
        continue;
      }
      this.room(size * LINE);
      this.y -= size * LINE;
      this.text(line, MARGIN + indent, size, font);
    }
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
        widthOf(this.font, this.measured(label), SMALL) + 8 <= width - 100;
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
      this.text(text, x, SMALL, this.font);
      x += widthOf(this.font, text, SMALL) + 8;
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
    const lines = this.wrapAll(label, this.font, BODY, PAGE_WIDTH - 2 * MARGIN - 22);
    // The box with its first two lines together; after that each line
    // checks for room, so a long agreement runs on to the next page.
    this.room(BODY * LINE * Math.min(2, Math.max(1, lines.length)) + 4);
    this.y -= BODY * LINE;
    this.blank = false;
    this.page.drawRectangle({
      x: MARGIN,
      y: this.y - 1,
      width: 10,
      height: 10,
      borderColor: INK,
      borderWidth: 0.8,
    });
    lines.forEach((line, i) => {
      if (line === "") {
        this.y -= BODY * LINE * 0.5;
        return;
      }
      if (i > 0) {
        this.room(BODY * LINE);
        this.y -= BODY * LINE;
      }
      this.text(line, MARGIN + 18, BODY, this.font);
    });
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
    for (let r = 0; r <= rows; r += 1) {
      let x = MARGIN;
      const y = top - (r + 1) * height;
      columns.forEach((c, i) => {
        const w = widths[i] ?? 0;
        this.page.drawRectangle({ x, y, width: w, height, borderColor: INK, borderWidth: 0.6 });
        if (r === 0) {
          this.page.drawText(headings[i] ?? c, {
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
  // The title a viewer shows: as on the page, never raw merge fields.
  doc.setTitle(wording(template.title, values).normalize("NFC").replace(/\s+/g, " ").trim());
  doc.setLanguage(template.language);

  w.paragraph(wording(template.title, values), { size: TITLE, bold: true });
  const organization = filled("{{organization.name}}", values);
  if (!organization.startsWith("__________")) w.paragraph(organization, { size: BODY });
  for (const section of template.sections) {
    // Filled in by staff: never on the donor's form.
    if (section.staffOnly === true) continue;
    w.gap(14);
    w.room(SECTION * 3);
    w.paragraph(wording(section.title, values), { size: SECTION, bold: true });
    for (const block of section.blocks) drawBlock(w, template, block, values);
  }

  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    const text = `Page ${String(i + 1)} of ${String(total)}`;
    page.drawText(text, {
      x: PAGE_WIDTH - MARGIN - widthOf(font, text, SMALL),
      y: MARGIN / 2,
      size: SMALL,
      font,
      color: INK,
    });
  });
  const pdf = await doc.save({ useObjectStreams: false });
  return {
    ok: true,
    value: Object.freeze({
      pdf,
      pages: total,
      replaced: w.replaced,
      unprintable: Object.freeze([...w.unprintable]),
      font: "standard" as const,
    }),
  };
}
