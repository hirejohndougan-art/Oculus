/**
 * A finding aid as a printable PDF (T-152a, D-358), as ArchivesSpace's
 * public interface prints one: a title page, the collection's summary (its
 * identifiers, dates, extent, creators, languages and repository), its notes
 * in a reader's order (scope and contents, arrangement, history, then the
 * rest, access and use terms among them), then the container list: every
 * unit below the collection, indented by depth, with its box and folder
 * numbers, title and dates.
 *
 * Drawn from core's one finding aid model (D-107), so the PDF says what the
 * EAD download says, with deed-pdf.ts's tagged writer and fonts (Helvetica,
 * or the bundled Noto Sans when a value needs it); pdf-lib only, no outside
 * service. Values are text: nothing in them is run, fetched or linked (a
 * digital object's address is not drawn).
 *
 * **Audience.** A `public` PDF leaves out everything internal (EAD's
 * `audience="internal"`: a unit and everything under it, or a note), even
 * when the model handed in holds some: the public reader already leaves
 * those out, and this is a second guard. A `staff` PDF draws them, each
 * marked "Staff only", and says so on the title page.
 *
 * Bounded for shared hosting: at most MAX_PDF_UNITS units in the container
 * list and MAX_PDF_TEXT characters a value; the PDF says plainly when it
 * holds fewer units than the collection.
 */
import type { EadDate, EadExtent, EadNote, EadNoteKind, EadUnit, FindingAid } from "@oculus/core";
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

/** The most units the container list draws. */
export const MAX_PDF_UNITS = 5000;
/** The most characters of one value drawn; a longer one ends with "…". */
export const MAX_PDF_TEXT = 4000;
/** The most paragraphs of one note drawn. */
export const MAX_PDF_PARAGRAPHS = 50;
/**
 * The most characters the whole PDF draws (about 150 pages): past it the
 * container list stops with a plain note (review of T-152b: notes on every
 * unit could otherwise make thousands of pages from one request).
 */
export const MAX_PDF_CHARACTERS = 400_000;
/** The most notes and abstracts drawn for one unit in the container list. */
export const MAX_UNIT_NOTES = 4;
export const MAX_UNIT_ABSTRACTS = 2;
/** The deepest indent drawn; deeper units line up with it. */
const MAX_INDENT_LEVELS = 8;
const INDENT = 14;

export type FindingAidAudience = "public" | "staff";

export interface FindingAidPdfInput {
  readonly findingAid: FindingAid;
  readonly audience: FindingAidAudience;
  /** When it was made (the caller's clock), shown as a date. */
  readonly madeAt: Date;
  /** The organization or site that holds it, for the title page, when the model names none. */
  readonly holder?: string;
}

export interface FindingAidPdf {
  readonly pdf: Uint8Array;
  readonly pages: number;
  /** Units drawn in the container list. */
  readonly units: number;
  /** Units below the collection that could have been drawn (internal ones left out of a public PDF). */
  readonly unitsInAll: number;
}

/** Note kinds in the order a reader looks for them; the rest follow in EAD's order. */
const NOTE_ORDER: readonly EadNoteKind[] = [
  "scopecontent",
  "arrangement",
  "bioghist",
  "accessrestrict",
  "userestrict",
  "prefercite",
  "acqinfo",
  "custodhist",
  "processinfo",
  "relatedmaterial",
  "separatedmaterial",
  "altformavail",
  "originalsloc",
  "otherfindaid",
  "phystech",
  "accruals",
  "appraisal",
  "bibliography",
  "fileplan",
  "odd",
];

const NOTE_HEADINGS: Readonly<Record<EadNoteKind, string>> = {
  scopecontent: "Scope and contents",
  arrangement: "Arrangement",
  bioghist: "Biographical or historical note",
  accessrestrict: "Conditions governing access",
  userestrict: "Conditions governing use",
  prefercite: "Preferred citation",
  acqinfo: "Immediate source of acquisition",
  custodhist: "Custodial history",
  processinfo: "Processing information",
  relatedmaterial: "Related materials",
  separatedmaterial: "Separated materials",
  altformavail: "Existence and location of copies",
  originalsloc: "Existence and location of originals",
  otherfindaid: "Other finding aids",
  phystech: "Physical characteristics and technical requirements",
  accruals: "Accruals",
  appraisal: "Appraisal",
  bibliography: "Bibliography",
  fileplan: "File plan",
  odd: "Other descriptive information",
};

const LEVEL_NAMES: Readonly<Record<string, string>> = {
  fonds: "Fonds",
  collection: "Collection",
  series: "Series",
  file: "File",
  item: "Item",
};

const STAFF_ONLY = "Staff only";

function clip(value: string | undefined): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text.length > MAX_PDF_TEXT ? `${text.slice(0, MAX_PDF_TEXT)}…` : text;
}

function dateText(d: EadDate): string {
  const text = clip(d.text);
  return d.type === "bulk" ? `bulk ${text}` : text;
}

function extentText(e: EadExtent): string {
  return "text" in e ? clip(e.text) : clip(`${e.quantity} ${e.unit}`);
}

function containerText(unit: EadUnit): string {
  return unit.containers
    .map((c) => clip(c.type === undefined ? c.value : `${capital(c.type)} ${c.value}`))
    .filter((t) => t !== "")
    .join(", ");
}

function capital(text: string): string {
  return text === "" ? text : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** The unit as the audience may see it: a public PDF drops internal units and notes. */
function visible(unit: EadUnit, audience: FindingAidAudience): EadUnit | undefined {
  if (audience === "public" && unit.internal) return undefined;
  if (audience === "staff") return unit;
  return {
    ...unit,
    notes: unit.notes.filter((n) => !n.internal),
    children: unit.children
      .map((c) => visible(c, audience))
      .filter((c): c is EadUnit => c !== undefined),
  };
}

function orderedNotes(notes: readonly EadNote[]): EadNote[] {
  const rank = (n: EadNote): number => NOTE_ORDER.indexOf(n.kind);
  return notes
    .map((n, i) => ({ n, i }))
    .sort((a, b) => rank(a.n) - rank(b.n) || a.i - b.i)
    .map(({ n }) => n);
}

/** Every unit below the collection, depth first, with its depth and whether it is staff-only. */
function flatten(
  unit: EadUnit,
  depth: number,
  inheritedInternal: boolean,
  out: { unit: EadUnit; depth: number; internal: boolean }[],
): void {
  for (const child of unit.children) {
    const internal = inheritedInternal || child.internal;
    out.push({ unit: child, depth, internal });
    flatten(child, depth + 1, internal, out);
  }
}

/** Every text value the PDF may draw, so the fonts cover them. */
function charactersNeeded(texts: readonly string[]): Set<number> {
  const codes = new Set<number>();
  for (const text of texts) {
    for (const char of text.normalize("NFC")) codes.add(char.codePointAt(0) ?? 0x3f);
  }
  return codes;
}

interface Line {
  readonly text: string;
  readonly size?: number;
  readonly bold?: boolean;
  readonly indent?: number;
  readonly role?: string;
}

export async function findingAidPdf(input: FindingAidPdfInput): Promise<FindingAidPdf> {
  const { audience } = input;
  const top = visible(input.findingAid.archdesc, audience);
  if (top === undefined) {
    // A public PDF of an internal collection has nothing to show; the
    // caller answers as for a missing record before ever asking for one.
    throw new Error("A public finding aid PDF of a staff-only collection was asked for.");
  }
  const header = input.findingAid.header;
  const staff = audience === "staff";
  const mark = (internal: boolean): string => (staff && internal ? ` (${STAFF_ONLY})` : "");

  const title = clip(top.title ?? header.title) || "Finding aid";
  const subtitle = clip(header.subtitle);
  const holder = clip(top.repository ?? header.publisher ?? input.holder);

  // Everything drawn, worked out first so the fonts can cover it.
  const front: Line[] = [];
  front.push({ text: title, size: TITLE, bold: true, role: "H1" });
  if (subtitle !== "") front.push({ text: subtitle, size: SECTION });
  if (holder !== "") front.push({ text: holder });
  const author = clip(header.author);
  if (author !== "") front.push({ text: author });
  const fixed = Number.isNaN(input.madeAt.getTime()) ? new Date(0) : input.madeAt;
  front.push({ text: `Printed ${fixed.toISOString().slice(0, 10)}.` });
  if (staff) {
    front.push({
      text: `For staff: it may hold unpublished parts and box and folder numbers, marked or not. Don't share it as it is; parts marked "${STAFF_ONLY}" are staff-only fields.`,
      bold: true,
    });
  }

  const summary: Line[] = [];
  const add = (label: string, values: readonly string[]): void => {
    const shown = values.map(clip).filter((v) => v !== "");
    if (shown.length > 0) summary.push({ text: clip(`${label}: ${shown.join("; ")}`) });
  };
  add("Level", [LEVEL_NAMES[top.level] ?? top.level]);
  add("Identifier", top.identifiers);
  add("Dates", top.dates.map(dateText));
  add("Extent", top.extents.map(extentText));
  add(
    "Creator",
    top.creators.map((c) => c.label),
  );
  add(
    "Language",
    top.languages.map((l) => l.label),
  );
  add("Repository", top.repository === undefined ? [] : [top.repository]);
  add("Location", top.physicalLocations);
  for (const a of top.abstracts.slice(0, MAX_UNIT_ABSTRACTS)) summary.push({ text: clip(a) });
  add(
    "Subjects and names",
    top.accessPoints.map((p) => p.label),
  );

  const notes: Line[] = [];
  let noteChars = 0;
  const noteBudget = MAX_PDF_CHARACTERS / 2;
  notesLoop: for (const note of orderedNotes(top.notes)) {
    // The collection's notes take at most half the PDF's characters.
    const head = clip(note.head) || NOTE_HEADINGS[note.kind];
    const paragraphs = note.paragraphs.map(clip).filter((p) => p !== "");
    const lines: Line[] = [
      { text: `${head}${mark(note.internal)}`, size: SECTION, bold: true, role: "H3" },
    ];
    for (const p of paragraphs.slice(0, MAX_PDF_PARAGRAPHS)) lines.push({ text: p });
    if (paragraphs.length > MAX_PDF_PARAGRAPHS) {
      lines.push({ text: "(The rest of this note is in the online finding aid.)" });
    }
    for (const l of lines) {
      if (noteChars + l.text.length > noteBudget) {
        notes.push({ text: "(More notes are in the online finding aid.)" });
        break notesLoop;
      }
      notes.push(l);
      noteChars += l.text.length;
    }
  }

  const all: { unit: EadUnit; depth: number; internal: boolean }[] = [];
  flatten(top, 0, top.internal, all);
  const drawn = all.slice(0, MAX_PDF_UNITS);
  const list: { lines: Line[] }[] = drawn.map(({ unit, depth, internal }) => {
    const indent = Math.min(depth, MAX_INDENT_LEVELS) * INDENT;
    const where = containerText(unit);
    const name = clip(unit.title) || clip(unit.identifiers[0]) || "(untitled)";
    const dates = unit.dates.map(dateText).filter((d) => d !== "");
    const heading = [where, name].filter((t) => t !== "").join(" · ");
    const lines: Line[] = [
      {
        text: `${heading}${dates.length > 0 ? `, ${dates.join("; ")}` : ""}${mark(internal)}`,
        bold: depth === 0 || unit.level === "series",
        indent,
        role: "P",
      },
    ];
    const extents = unit.extents.map(extentText).filter((e) => e !== "");
    if (extents.length > 0) lines.push({ text: extents.join("; "), indent: indent + INDENT });
    for (const a of unit.abstracts.slice(0, MAX_UNIT_ABSTRACTS)) {
      const t = clip(a);
      if (t !== "") lines.push({ text: t, indent: indent + INDENT });
    }
    for (const note of orderedNotes(unit.notes).slice(0, MAX_UNIT_NOTES)) {
      const paragraphs = note.paragraphs.map(clip).filter((p) => p !== "");
      if (paragraphs.length === 0) continue;
      const head = clip(note.head) || NOTE_HEADINGS[note.kind];
      lines.push({
        text: clip(
          `${head}${mark(note.internal && !internal)}: ${paragraphs.slice(0, 3).join(" ")}`,
        ),
        indent: indent + INDENT,
      });
    }
    return { lines };
  });

  // The whole PDF within MAX_PDF_CHARACTERS: the front matter and notes
  // first (each already bounded), then as many units as fit.
  let budget =
    MAX_PDF_CHARACTERS - [...front, ...summary, ...notes].reduce((n, l) => n + l.text.length, 0);
  let fits = 0;
  for (const u of list) {
    const size = u.lines.reduce((n, l) => n + l.text.length, 0);
    if (size > budget) break;
    budget -= size;
    fits += 1;
  }
  list.length = fits;

  const doc = await PDFDocument.create();
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  doc.setProducer("Oculus");
  doc.setCreator("Oculus");
  doc.setTitle(title);
  doc.setLanguage(header.descriptionLanguage?.code === "spa" ? "es" : "en");

  const texts: string[] = [
    ...front.map((l) => l.text),
    ...summary.map((l) => l.text),
    ...notes.map((l) => l.text),
    ...list.flatMap((u) => u.lines.map((l) => l.text)),
  ];
  // A Japanese description draws a Han character the Japanese way (S-127d).
  const described = header.descriptionLanguage;
  const language =
    described?.scriptCode === "Hant" ? `${described.code ?? "zho"}-Hant` : described?.code;
  const faces = await facesFor(doc, charactersNeeded(texts), language);
  const w = new Writer(doc, faces.regular, faces.bold);
  const draw = (l: Line): void => {
    w.paragraph(l.text, {
      size: l.size ?? BODY,
      ...(l.bold === undefined ? {} : { bold: l.bold }),
      ...(l.indent === undefined ? {} : { indent: l.indent }),
      ...(l.role === undefined ? {} : { role: l.role }),
    });
  };

  noteMissingCjkFonts(w, faces, audience === "public");
  // The title page.
  w.begin("Sect");
  for (const l of front) {
    draw(l);
    w.gap(4);
  }
  w.end();

  if (summary.length > 0) {
    w.begin("Sect");
    w.gap(14);
    w.room(SECTION * 3);
    w.paragraph(`Summary${mark(top.internal)}`, { size: SECTION, bold: true, role: "H2" });
    for (const l of summary) draw(l);
    w.end();
  }

  if (notes.length > 0) {
    w.begin("Sect");
    w.gap(14);
    w.room(SECTION * 3);
    w.paragraph(`About the collection${mark(top.internal)}`, {
      size: SECTION,
      bold: true,
      role: "H2",
    });
    for (const l of notes) {
      if (l.role === "H3") {
        w.gap(6);
        w.room(SECTION * 3);
      }
      draw(l);
    }
    w.end();
  }

  w.begin("Sect");
  w.gap(14);
  w.room(SECTION * 3);
  w.paragraph("Container list", { size: SECTION, bold: true, role: "H2" });
  if (list.length === 0) w.paragraph("Nothing is listed below the collection.", { size: BODY });
  if (list.length < all.length) {
    w.paragraph(
      `This PDF lists the first ${list.length.toLocaleString("en-US")} of ${all.length.toLocaleString("en-US")} parts. The online finding aid has them all.`,
      { size: BODY },
    );
  }
  for (const u of list) {
    w.begin("Div");
    w.gap(4);
    w.room(BODY * 3);
    for (const l of u.lines) draw(l);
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
  return { pdf, pages: total, units: list.length, unitsInAll: all.length };
}
