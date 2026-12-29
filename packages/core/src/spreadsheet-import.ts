/**
 * Spreadsheet import, first part (T-116, D-378): reading a CSV safely and
 * checking what it would make, before anything is saved.
 *
 * Pure: no reading of files, no saving. The service (a later part) saves the
 * drafts the plan holds, one by one, through the ordinary checked record
 * save, as drafts, never over an existing record.
 *
 * **Reading (`parseCsv`).** RFC 4180 text (commas, or tabs or semicolons
 * when the header line uses them), with quoted cells, doubled quotes and
 * line breaks inside quotes. Hard limits (`SHEET_LIMITS`): bytes, rows,
 * columns, characters in a cell. **Nothing is evaluated**: a cell is only
 * ever text. A cell that a spreadsheet program would run as a formula (it
 * starts with `=` or `@`, or `+` or `-` and a letter or bracket) is kept as
 * written and reported (`formula_like`), so staff see it before it is saved
 * and a later export can defuse it. Control characters other than tab and
 * line breaks, and a quote left open, refuse the file. Never throws.
 *
 * **Checking (`planSpreadsheetImport`).** Staff map columns to the
 * template's fields (the `mapping`: column heading to `title` or a field
 * key; an unmapped column is skipped and listed). Each row becomes a draft
 * record, checked exactly as the server will check a save
 * (`checkRecordAgainstTemplate`), and the report says per row whether it
 * would be made or refused and why, in plain words, so the staff can fix
 * the spreadsheet. Cells of `text`, `long_text`, `date` and `list` fields are
 * read (a repeatable field's cell holds its values between `|`); a `list`
 * cell may give an option's value or its label. A column for any other kind
 * of field is listed as not imported yet (`unsupported_kind`), never
 * guessed. Controlled terms, places and record links (T-116 part) are read
 * by name: the service looks each cell up (`sheetMatchNeeds`, then
 * `options.matches`) and the plan uses what it found, or says why not.
 *
 * **Beyond the fields (`SHEET_ROW_TARGETS`, T-116).** A column can also hold
 * the record's own ID number, the names of its files, or the box and folder
 * it goes in.
 *
 * **Updating (`planSheetUpdate`, `sheetRecordChanges`).** Rows read for
 * records already here, found by ID number: an empty cell leaves its field
 * alone, and the changes are worked out against the record as stored.
 *
 * **For the guided import (T-186).** What each column holds and might fill
 * (`sheetColumns`), the names to match and what each was matched to
 * (`sheetNames`), the person's own answers for them (`readSheetChoices`),
 * the first records as they will look (`sheetRowPreview`), and every problem
 * with the column it is in (`SheetProblem`).
 */
import { isPlainObject, issue, withoutBadText, type Issue, type Validated } from "./issues.js";
import { newRecordId } from "./record-id.js";
import {
  ARCHIVAL_LEVELS,
  isArchivalLevel,
  validateRecord,
  type ArchivalLevel,
  type CatalogRecord,
} from "./records.js";
import {
  MAX_REPEATS,
  checkRecordAgainstTemplate,
  fillCalculatedFields,
  type FieldDefinition,
  type FieldTemplate,
} from "./templates.js";
import type { OrganizationId } from "./organizations.js";
import { applyBatchEdits, type BatchFieldEdit } from "./batch-edit.js";
import { identifierKey } from "./identifier-key.js";
import { matchesIdentifierPattern, parseIdentifierPattern } from "./identifier-pattern.js";
import type { IdentifierType } from "./identifiers.js";
import type { JsonValue } from "./plain-data.js";
import { reportCellText } from "./report.js";
import { parseContainerText } from "./storage.js";

/** The most a spreadsheet may hold (D-378). */
export const SHEET_LIMITS: SheetLimits = Object.freeze({
  /** Characters of text (a CSV is read as text). */
  maxChars: 5_000_000,
  maxRows: 5000,
  maxColumns: 100,
  maxCellChars: 10_000,
});

/** The most problems and notes a report lists. */
export const MAX_SHEET_NOTICES = 2000;

export interface SheetTable {
  /** The column headings, trimmed, none empty, none repeated (case aside). */
  readonly header: readonly string[];
  /** The data rows, each exactly as long as the header; blank lines left out. */
  readonly rows: readonly (readonly string[])[];
  /** The sheet row number (1 is the header) of each data row. */
  readonly rowNumbers: readonly number[];
  /** Cells that look like formulas: kept as written, never run. */
  readonly formulaLike: readonly { readonly row: number; readonly column: string }[];
}

export interface SheetLimits {
  readonly maxChars: number;
  readonly maxRows: number;
  readonly maxColumns: number;
  readonly maxCellChars: number;
}

const FORMULA = /^(?:[=@]|[+-][A-Za-z(@$])/;
// Control characters except tab, line feed and carriage return; and the
// characters that reorder or hide text.
const BAD_CHARS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u2028\u2029\u202A-\u202E\u2066-\u2069]/;

function delimiterOf(text: string): "," | "\t" | ";" {
  const counts = { ",": 0, "\t": 0, ";": 0 };
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) break;
    else if (!quoted && (c === "," || c === "\t" || c === ";")) counts[c]++;
  }
  if (counts["\t"] > counts[","] && counts["\t"] >= counts[";"]) return "\t";
  if (counts[";"] > counts[","]) return ";";
  return ",";
}

/** Whether a cell says something: a line of commas, as Excel ends a sheet, is blank (S-1827). */
const says = (cell: string): boolean => cell.trim() !== "";

/** Read CSV text into a table, or say what is wrong with it. */
export function parseCsv(
  input: unknown,
  limits: SheetLimits = SHEET_LIMITS,
): Validated<SheetTable> {
  if (typeof input !== "string") {
    return fail("not_text", "The spreadsheet must be text (a CSV file).");
  }
  let text = input.startsWith("﻿") ? input.slice(1) : input;
  if (text.length > limits.maxChars) {
    return fail(
      "too_big",
      `The spreadsheet is too big: at most ${String(limits.maxChars)} characters are read at once. Split it into several files.`,
    );
  }
  if (BAD_CHARS.test(text)) {
    return fail(
      "bad_characters",
      "The spreadsheet holds control or direction-changing characters, which are never imported. Save it again as a plain CSV.",
    );
  }
  text = text.replace(/\r\n?/g, "\n");
  const delimiter = delimiterOf(text);

  const lines: { cells: string[]; number: number }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let wasQuoted = false;
  let sheetRow = 1;
  let rowStart = 1;
  const endCell = (): string | undefined => {
    cells.push(cell);
    cell = "";
    wasQuoted = false;
    return cells.length > limits.maxColumns
      ? `Row ${String(rowStart)} has more than ${String(limits.maxColumns)} columns.`
      : undefined;
  };
  const tooLong = (): string =>
    `A cell in row ${String(rowStart)} is longer than ${String(limits.maxCellChars)} characters.`;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? "";
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === "\n") sheetRow++;
        cell += c;
      }
    } else if (c === '"' && cell === "" && !wasQuoted) {
      quoted = true;
      wasQuoted = true;
    } else if (c === delimiter) {
      const problem = endCell();
      if (problem !== undefined) return fail("too_many_columns", problem);
    } else if (c === "\n") {
      const problem = endCell();
      if (problem !== undefined) return fail("too_many_columns", problem);
      if (cells.some(says)) lines.push({ cells, number: rowStart });
      cells = [];
      sheetRow++;
      rowStart = sheetRow;
      if (lines.length > limits.maxRows + 1) {
        return fail(
          "too_many_rows",
          `The spreadsheet has more than ${String(limits.maxRows)} rows. Split it into several files.`,
        );
      }
    } else {
      cell += c;
    }
    if (cell.length > limits.maxCellChars) return fail("cell_too_long", tooLong());
  }
  if (quoted) {
    return fail("open_quote", `A quote opened in row ${String(rowStart)} is never closed.`);
  }
  if (cell !== "" || cells.length > 0 || wasQuoted) {
    const problem = endCell();
    if (problem !== undefined) return fail("too_many_columns", problem);
    if (cells.some(says)) lines.push({ cells, number: rowStart });
  }

  const head = lines[0];
  if (head === undefined) return fail("empty", "The spreadsheet is empty.");
  const header = head.cells.map((h) => h.trim());
  const seen = new Set<string>();
  for (const [i, h] of header.entries()) {
    if (h === "") {
      return fail("empty_heading", `Column ${String(i + 1)} has no heading in the first row.`);
    }
    if (seen.has(h.toLowerCase())) {
      return fail(
        "repeated_heading",
        `Two columns are headed "${shown(h)}". Give each its own heading.`,
      );
    }
    seen.add(h.toLowerCase());
  }
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  const formulaLike: { row: number; column: string }[] = [];
  const body = lines.slice(1);
  if (body.length > limits.maxRows) {
    return fail(
      "too_many_rows",
      `The spreadsheet has more than ${String(limits.maxRows)} rows. Split it into several files.`,
    );
  }
  for (const line of body) {
    if (line.cells.length > header.length) {
      return fail(
        "ragged_row",
        `Row ${String(line.number)} has ${String(line.cells.length)} cells but there are ${String(header.length)} headings.`,
      );
    }
    const row = header.map((_, i) => line.cells[i] ?? "");
    row.forEach((value, i) => {
      if (FORMULA.test(value) && formulaLike.length < MAX_SHEET_NOTICES) {
        formulaLike.push({ row: line.number, column: header[i] ?? "" });
      }
    });
    rows.push(row);
    rowNumbers.push(line.number);
  }
  return {
    ok: true,
    value: Object.freeze({
      header: Object.freeze(header),
      rows: Object.freeze(rows.map((r) => Object.freeze(r))),
      rowNumbers: Object.freeze(rowNumbers),
      formulaLike: Object.freeze(formulaLike),
    }),
  };
}

function fail(code: string, message: string): Validated<never> {
  return { ok: false, issues: [issue([], code, message)] };
}

/** A heading or value for a message: one short line. */
function shown(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 77)}...` : line;
}

// ---------------------------------------------------------------------------

/**
 * The kinds of field whose cells are read: text, long text, dates and
 * lists (D-378), and since D-497 ID numbers (`identifier`), links, numbers,
 * yes or no, email, phone, coordinates, money, measurements and durations.
 * Since T-116's matching part, controlled terms, places and record links,
 * matched by name (`SHEET_MATCHED_KINDS`). Rights and groups are not read.
 */
export const SHEET_FIELD_KINDS = [
  "text",
  "long_text",
  "date",
  "list",
  "identifier",
  "link",
  "number",
  "yes_no",
  "email",
  "phone",
  "coordinates",
  "money",
  "measurement",
  "duration",
  "controlled_term",
  "place",
  "record_link",
] as const;
/** The kinds whose cells are matched by name to terms, places or records already here. */
export const SHEET_MATCHED_KINDS = ["controlled_term", "place", "record_link"] as const;
export type SheetMatchedKind = (typeof SHEET_MATCHED_KINDS)[number];
/** The most different names looked up for one spreadsheet, all columns together. */
export const MAX_SHEET_MATCH_TEXTS = 1000;

/**
 * What a name in a cell was matched to (T-116 part): the field's value
 * (`{ label, uri?, vocabulary? }` for a term, `{ label, uri?, recordId? }`
 * for a place, `{ recordId, label? }` for a record link), or `ambiguous`
 * when more than one record answers to it.
 */
export type SheetMatch =
  | { readonly value: Readonly<Record<string, unknown>> }
  | { readonly ambiguous: true }
  /** The person said to leave this name out (T-186): the cell's other names stay. */
  | { readonly leaveOut: true };
/** Per field key, the matches found, keyed by `sheetMatchKey` of the cell's text. */
export type SheetMatches = Readonly<Record<string, ReadonlyMap<string, SheetMatch>>>;

/** One column's names to look up: the field and its distinct names, as first written. */
export interface SheetMatchNeed {
  readonly field: string;
  readonly kind: SheetMatchedKind;
  /** A term field's vocabularies, when the template limits them. */
  readonly vocabularies?: readonly string[];
  /** The kinds of record a record link may point to, when limited. */
  readonly recordKinds?: readonly string[];
  readonly texts: readonly string[];
}

/** The key a name is matched by: one space between words, no case. */
export function sheetMatchKey(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

function isMatchedKind(kind: string): kind is SheetMatchedKind {
  return (SHEET_MATCHED_KINDS as readonly string[]).includes(kind);
}
/** The record kinds a spreadsheet may make in this part. */
export const SHEET_RECORD_KINDS = ["object", "event", "archival_unit"] as const;

/**
 * Mapping targets that fill a record's own position on a map (S-493b,
 * D-637) instead of a field: latitude and longitude together, and an
 * optional precision (`exact`, the default, `blurred` or `hidden`). No
 * field key has a colon, so these never clash with one.
 */
export const SHEET_POSITION_TARGETS = Object.freeze({
  latitude: "position:latitude",
  longitude: "position:longitude",
  precision: "position:precision",
} as const);
const POSITION_TARGETS: ReadonlySet<string> = new Set(Object.values(SHEET_POSITION_TARGETS));
const POSITION_PRECISIONS = ["exact", "blurred", "hidden"] as const;

/**
 * Mapping targets that say something of the whole record rather than fill a
 * field (T-116): its own ID number (what an update finds it by), the names
 * of its files (between `|`), and the box and the folder it goes in.
 */
export const SHEET_ROW_TARGETS = Object.freeze({
  number: "record:number",
  files: "file:names",
  box: "container:box",
  folder: "container:folder",
} as const);
const ROW_TARGETS: ReadonlySet<string> = new Set(Object.values(SHEET_ROW_TARGETS));
/** The most files one row names. */
export const MAX_SHEET_ROW_FILES = 50;
/** The longest file name read. */
const MAX_FILE_NAME = 255;
/** The kinds of record that take files of their own (as the record screen's "Files"). */
const FILE_KINDS: ReadonlySet<string> = new Set(["object", "archival_unit"]);

/** A row's position on a map, read from its position columns. */
export interface SheetRowPosition {
  readonly latitude: number;
  readonly longitude: number;
  readonly precision: (typeof POSITION_PRECISIONS)[number];
}

export interface SpreadsheetImportOptions {
  readonly organizationId: OrganizationId;
  readonly template: FieldTemplate;
  /** The kind of record each row makes; the template must apply to it. */
  readonly kind: (typeof SHEET_RECORD_KINDS)[number];
  readonly recordTypeKey?: string;
  /** An archival unit's level, for every row. */
  readonly level?: ArchivalLevel;
  /** Column heading to `title` or a template field key. Columns left out are skipped. */
  readonly mapping: Readonly<Record<string, string>>;
  /** When the drafts are stamped (ISO 8601 UTC); default now. */
  readonly now?: string;
  /** What the service found for the names in term, place and record-link columns. */
  readonly matches?: SheetMatches;
  /** The organization's ID number types, to tell which kind a number without one is. */
  readonly numberTypes?: readonly IdentifierType[];
  /** ID numbers records here already have (`identifierKey`), with a title to name one by. */
  readonly numbersInUse?: ReadonlyMap<string, string>;
}

/** An ID number as a cell gives it: its kind only when the cell names one (`TYPE: number`). */
export interface SheetNumber {
  readonly type?: string;
  readonly value: string;
}

/** One thing wrong with a row, and where in the spreadsheet to fix it (T-186). */
export interface SheetProblem {
  readonly message: string;
  /** What it is about: a mapping target (`title`, a field key, `record:number` …), or `record`. */
  readonly about: string;
  /** The heading of the column that fills it; missing when no column does. */
  readonly column?: string;
}

export interface SpreadsheetRowPlan {
  /** The row's number in the spreadsheet (1 is the heading row). */
  readonly row: number;
  readonly status: "create" | "refused";
  readonly title: string;
  /** Plain-words problems; empty when the row would be made. */
  readonly problems: readonly string[];
  /** The same problems, each with the column it is in. */
  readonly details: readonly SheetProblem[];
  /** The checked draft, present only when the row would be made. */
  readonly record?: CatalogRecord;
  /** The record's own position, saved after it (S-493b), when its columns give one. */
  readonly position?: SheetRowPosition;
  /** The ID numbers the record gets: its own first (the primary one), then its fields'. */
  readonly numbers?: readonly Required<SheetNumber>[];
  /** The names of its files, each once. */
  readonly files?: readonly string[];
  /** The box and folder it goes in, as container text ("Box 12; Folder 3"). */
  readonly container?: string;
}

export interface SpreadsheetImportPlan {
  readonly rows: readonly SpreadsheetRowPlan[];
  readonly wouldCreate: number;
  readonly refused: number;
  /** Columns not read, and why. */
  readonly skippedColumns: readonly { readonly column: string; readonly reason: string }[];
  /** Cells that look like formulas (kept as text, never run). */
  readonly formulaLike: SheetTable["formulaLike"];
  /** True when the notice lists were cut at `MAX_SHEET_NOTICES`. */
  readonly truncated: boolean;
}

function ownField(template: FieldTemplate, key: string): FieldDefinition | undefined {
  return template.fields.find((f) => f.key === key);
}

interface Read {
  readonly value?: unknown;
  readonly problem?: string;
}

const shapedKinds: ReadonlySet<string> = new Set([
  "identifier",
  "link",
  "number",
  "yes_no",
  "coordinates",
  "money",
  "measurement",
  "duration",
]);

const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;
/** A number with thousands commas, as Oculus writes one (T-192d). */
const GROUPED_NUMBER = /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
/** A plain or grouped number as a plain one, or undefined. */
function numberCell(text: string): string | undefined {
  if (PLAIN_NUMBER.test(text)) return text;
  return GROUPED_NUMBER.test(text) ? text.replace(/,/g, "") : undefined;
}
/** A duration in Oculus's words (`1 h 30 min 5 s`), as ISO 8601 (`PT1H30M5S`). */
const DURATION_WORDS = /^(?:(\d{1,3})\s*h)?\s*(?:(\d{1,2})\s*min)?\s*(?:(\d{1,2})\s*s)?$/i;
const YES_WORDS = new Set(["yes", "y", "true", "1"]);
const NO_WORDS = new Set(["no", "n", "false", "0"]);

/**
 * One value of a kind that holds a shape rather than text (D-497). Only the
 * shape is made here; whether the value is allowed (a duplicate ID number, a
 * range, a currency) is the record check's say, in the same words as a save.
 * Cell forms: an ID number `TYPE: value` (just the value when the field has
 * one type); a link `https://…` or `Label <https://…>`; a number `1250.5`;
 * yes or no `yes`, `no`, `true`, `false`, `1`, `0`; coordinates
 * `29.46, -95.05`; money `12.50 USD`; a measurement `10 x 20 cm`; a duration
 * `PT1H30M`.
 *
 * And the words Oculus writes for them in a report's CSV and on screen
 * (T-192d, D-622), so an exported sheet reads back: a number or an amount
 * with thousands commas (`1,250.5`, `1,250.00 USD`), a measurement's unit
 * word and its other system of units after it (`8 × 10 in. (20.3 × 25.4
 * cm)`, the part in brackets left out), and a duration in words
 * (`1 h 30 min`, `45 s`).
 */
function shapedCell(field: FieldDefinition, part: string): Read {
  const label = shown(field.label);
  const bad = (how: string): Read => ({ problem: `"${shown(part)}" in ${label}: ${how}` });
  switch (field.kind) {
    case "identifier": {
      const colon = part.indexOf(":");
      const types = field.identifierTypes ?? [];
      if (colon > 0 && /^[A-Za-z][A-Za-z0-9_-]*$/.test(part.slice(0, colon).trim())) {
        const value = part.slice(colon + 1).trim();
        return value === ""
          ? bad("the ID number is empty.")
          : {
              value: { type: part.slice(0, colon).trim(), value },
            };
      }
      const only = types.length === 1 ? types[0] : undefined;
      if (only === undefined) {
        return bad("write the kind of ID number first, as TYPE: number.");
      }
      return { value: { type: only, value: part } };
    }
    case "link": {
      const m = /^(.*?)\s*<\s*(\S+)\s*>$/.exec(part);
      return m === null
        ? { value: { url: part } }
        : { value: { url: m[2] ?? "", ...((m[1] ?? "") === "" ? {} : { label: m[1] }) } };
    }
    case "number": {
      const plain = numberCell(part);
      return plain !== undefined
        ? { value: Number(plain) }
        : bad("write a plain number such as 1250.5.");
    }
    case "yes_no": {
      const word = part.toLowerCase();
      if (YES_WORDS.has(word)) return { value: true };
      if (NO_WORDS.has(word)) return { value: false };
      return bad("write yes or no.");
    }
    case "coordinates": {
      const bits = part.split(/\s*[,;]\s*|\s+/).filter((b) => b !== "");
      const [lat, lon] = bits;
      if (bits.length !== 2 || !PLAIN_NUMBER.test(lat ?? "") || !PLAIN_NUMBER.test(lon ?? "")) {
        return bad("write latitude and longitude, such as 29.46, -95.05.");
      }
      return { value: { lat: Number(lat), lon: Number(lon) } };
    }
    case "money": {
      const amount = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)";
      const m = new RegExp(`^${amount}\\s*([A-Za-z]{3})$|^([A-Za-z]{3})\\s*${amount}$`).exec(part);
      if (m === null) return bad("write an amount and a currency, such as 12.50 USD.");
      return {
        value: {
          amount: Number((m[1] ?? m[4] ?? "").replace(/,/g, "")),
          currency: (m[2] ?? m[3] ?? "").toUpperCase(),
        },
      };
    }
    case "measurement": {
      // Oculus's own words carry a unit word ("in.") and the other system
      // of units in brackets after it: that part is left out (T-192d).
      const m =
        /^(\d+(?:\.\d+)?(?:\s*[x×]\s*\d+(?:\.\d+)?){0,2})\s*([A-Za-z]+)\.?(?:\s*\([^()]*\))?$/.exec(
          part,
        );
      if (m === null) return bad("write one to three sizes and a unit, such as 10 x 20 cm.");
      return {
        value: {
          dimensions: (m[1] ?? "").split(/\s*[x×]\s*/).map(Number),
          unit: (m[2] ?? "").toLowerCase(),
        },
      };
    }
    case "duration": {
      // Oculus's words (`1 h 30 min`) as ISO 8601; anything else is the
      // record check's to judge, as before.
      const m = DURATION_WORDS.exec(part);
      if (m !== null && (m[1] ?? m[2] ?? m[3]) !== undefined) {
        const h = m[1] === undefined ? "" : `${String(Number(m[1]))}H`;
        const min = m[2] === undefined ? "" : `${String(Number(m[2]))}M`;
        const sec = m[3] === undefined ? "" : `${String(Number(m[3]))}S`;
        return { value: `PT${h}${min}${sec}` };
      }
      return { value: part };
    }
    default:
      // email and phone are text; the record check says if it isn't one.
      return { value: part };
  }
}

/** Whether a term field takes local terms (no vocabulary named, or `local` among them, D-014). */
function takesLocalTerms(field: FieldDefinition): boolean {
  return field.vocabularies === undefined || field.vocabularies.includes("local");
}

/**
 * A term, place or record link written by name (T-116 part). A name the
 * service matched gives its value. Otherwise: a term is kept as a local term
 * where the field takes them, else refused; a place is kept by its name (the
 * save checks places as it always does); a record link the service found no
 * one record for (by title, ID number or record ID) is refused, never guessed.
 */
function matchedCell(
  field: FieldDefinition,
  part: string,
  matches: SheetMatches | undefined,
): Read {
  const label = shown(field.label);
  const found = Object.hasOwn(matches ?? {}, field.key)
    ? matches?.[field.key]?.get(sheetMatchKey(part))
    : undefined;
  if (found !== undefined && "ambiguous" in found) {
    return {
      problem: `"${shown(part)}" in ${label}: more than one record has that name or ID number; write its record ID instead.`,
    };
  }
  if (found !== undefined) return "leaveOut" in found ? {} : { value: found.value };
  switch (field.kind) {
    case "controlled_term":
      return takesLocalTerms(field)
        ? { value: { label: part } }
        : {
            problem: `"${shown(part)}" in ${label}: no term with that name is used here yet, and this field takes terms from ${(field.vocabularies ?? []).join(", ")} only. Add the term to one record first, then import again.`,
          };
    case "place":
      return { value: { label: part } };
    default:
      return {
        problem: `"${shown(part)}" in ${label}: no record on this site has that title, ID number or record ID.`,
      };
  }
}

/** The value a cell gives for a field, or the plain-words reason it can't. */
function cellValue(
  field: FieldDefinition,
  text: string,
  matches: SheetMatches | undefined,
): { value?: unknown; problem?: string } {
  const one = (part: string): Read => {
    if (isMatchedKind(field.kind)) return matchedCell(field, part, matches);
    if (field.kind === "list") {
      const want = part.toLowerCase();
      const option = (field.options ?? []).find(
        (o) => o.value.toLowerCase() === want || o.label.toLowerCase() === want,
      );
      return option === undefined
        ? { problem: `"${shown(part)}" is not one of the choices for ${shown(field.label)}.` }
        : { value: option.value };
    }
    return shapedKinds.has(field.kind) ? shapedCell(field, part) : { value: part };
  };
  if (!field.repeatable) {
    const part = field.kind === "long_text" ? text.trim() : text.replace(/\s+/g, " ").trim();
    return one(part);
  }
  const parts = text
    .split("|")
    .map((p) => (field.kind === "long_text" ? p.trim() : p.replace(/\s+/g, " ").trim()))
    .filter((p) => p !== "");
  if (parts.length > MAX_REPEATS) {
    return { problem: `${shown(field.label)} has more than ${String(MAX_REPEATS)} values.` };
  }
  const values: unknown[] = [];
  for (const part of parts) {
    const r = one(part);
    if (r.problem !== undefined) return r;
    if (r.value !== undefined) values.push(r.value);
  }
  // Every name in it left out: the cell says nothing.
  return values.length === 0 && parts.length > 0 ? {} : { value: values };
}

interface Columns {
  /** Column index to its target. */
  readonly columns: ReadonlyMap<number, string>;
  readonly skipped: readonly { readonly column: string; readonly reason: string }[];
}

/** The mapping checked against the table and the template; `needs` is the one target it can't do without. */
function readColumns(
  table: SheetTable,
  template: FieldTemplate,
  kind: string,
  mapping: Readonly<Record<string, string>>,
  needs: "title" | "number",
): Validated<Columns> {
  const issues: Issue[] = [];
  const skipped: { column: string; reason: string }[] = [];
  const columns = new Map<number, string>();
  const targets = new Set<string>();
  for (const heading of Object.keys(mapping)) {
    if (!table.header.includes(heading)) {
      issues.push(
        issue(
          ["mapping", heading],
          "no_such_column",
          `The spreadsheet has no column "${shown(heading)}".`,
        ),
      );
    }
  }
  table.header.forEach((heading, i) => {
    const target = Object.hasOwn(mapping, heading) ? mapping[heading] : undefined;
    if (target === undefined || target === "") {
      skipped.push({ column: heading, reason: "not mapped to a field" });
      return;
    }
    if (target === SHEET_ROW_TARGETS.files && !FILE_KINDS.has(kind)) {
      skipped.push({
        column: heading,
        reason: "only objects and archival units take files of their own",
      });
      return;
    }
    if (targets.has(target)) {
      issues.push(
        issue(
          ["mapping", heading],
          "target_twice",
          `Two columns are mapped to "${shown(target)}".`,
        ),
      );
      return;
    }
    if (target !== "title" && !POSITION_TARGETS.has(target) && !ROW_TARGETS.has(target)) {
      const field = ownField(template, target);
      if (field === undefined) {
        issues.push(
          issue(
            ["mapping", heading],
            "no_such_field",
            `The template has no field "${shown(target)}".`,
          ),
        );
        return;
      }
      if (!(SHEET_FIELD_KINDS as readonly string[]).includes(field.kind)) {
        skipped.push({
          column: heading,
          reason: `${shown(field.label)} is a ${field.kind.replace("_", " ")} field, which a spreadsheet can't fill yet`,
        });
        return;
      }
    }
    targets.add(target);
    columns.set(i, target);
  });
  if (needs === "title" && !targets.has("title")) {
    issues.push(issue(["mapping"], "title_required", "Map one column to the record's title."));
  }
  if (needs === "number" && !targets.has(SHEET_ROW_TARGETS.number)) {
    issues.push(
      issue(
        ["mapping"],
        "number_required",
        "Map one column to the record's ID number: it says which record each row changes.",
      ),
    );
  }
  const hasLat = targets.has(SHEET_POSITION_TARGETS.latitude);
  const hasLng = targets.has(SHEET_POSITION_TARGETS.longitude);
  if (hasLat !== hasLng || (targets.has(SHEET_POSITION_TARGETS.precision) && !hasLat)) {
    issues.push(
      issue(
        ["mapping"],
        "position_pair",
        "Map one column to the latitude and one to the longitude, or neither.",
      ),
    );
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: { columns, skipped } };
}

/** What one row's cells say, before any record is made or changed. */
interface RowRead {
  readonly title: string;
  /** The values of the cells that hold something. */
  readonly fields: Readonly<Record<string, unknown>>;
  readonly position?: SheetRowPosition;
  readonly number?: SheetNumber;
  readonly files: readonly string[];
  readonly container?: string;
  readonly problems: readonly SheetProblem[];
}

/** Makes a problem with the column its target is in. */
type Tell = (about: string, message: string) => SheetProblem;

function teller(header: readonly string[], columns: ReadonlyMap<number, string>): Tell {
  const headings = new Map([...columns].map(([i, target]) => [target, header[i]]));
  return (about, message) => {
    const column = headings.get(about);
    return Object.freeze({ message, about, ...(column === undefined ? {} : { column }) });
  };
}

/** What a record check's problem is about: the field it names, the title, or the record. */
export function sheetIssueAbout(problem: Issue): string {
  const [first, second] = problem.path;
  if (first === "title") return "title";
  return first === "fields" && typeof second === "string" ? second : "record";
}

function readRow(
  cells: readonly string[],
  columns: ReadonlyMap<number, string>,
  template: FieldTemplate,
  matches: SheetMatches | undefined,
  tell: Tell,
): RowRead {
  const problems: SheetProblem[] = [];
  const telling = <T>(about: string, work: (said: string[]) => T): T => {
    const said: string[] = [];
    const got = work(said);
    problems.push(...said.map((message) => tell(about, message)));
    return got;
  };
  const fields: Record<string, unknown> = {};
  const where: Record<string, string> = {};
  let title = "";
  for (const [i, target] of columns) {
    const text = cells[i] ?? "";
    if (target === "title") {
      title = text.replace(/\s+/g, " ").trim();
      continue;
    }
    if (POSITION_TARGETS.has(target) || ROW_TARGETS.has(target)) {
      where[target] = text.replace(/\s+/g, " ").trim();
      continue;
    }
    if (text.trim() === "") continue;
    const field = ownField(template, target);
    if (field === undefined) continue;
    const got = cellValue(field, text, matches);
    if (got.problem !== undefined) problems.push(tell(target, got.problem));
    else if (got.value !== undefined) fields[target] = got.value;
  }
  const position = telling(SHEET_POSITION_TARGETS.latitude, (said) => rowPosition(where, said));
  const number = ownNumber(where[SHEET_ROW_TARGETS.number] ?? "");
  const files = telling(SHEET_ROW_TARGETS.files, (said) =>
    fileNames(where[SHEET_ROW_TARGETS.files] ?? "", said),
  );
  const container = telling(SHEET_ROW_TARGETS.box, (said) =>
    rowContainer(where[SHEET_ROW_TARGETS.box] ?? "", where[SHEET_ROW_TARGETS.folder] ?? "", said),
  );
  return {
    title,
    fields,
    files,
    problems,
    ...(position === undefined ? {} : { position }),
    ...(number === undefined ? {} : { number }),
    ...(container === undefined ? {} : { container }),
  };
}

/** An ID number cell: `TYPE: number`, or only the number. */
function ownNumber(cell: string): SheetNumber | undefined {
  if (cell === "") return undefined;
  const m = /^([a-z][a-z0-9_]{0,63}):\s*(\S.*)$/.exec(cell);
  return m === null ? { value: cell } : { type: m[1] ?? "", value: m[2] ?? "" };
}

/**
 * Tells which kind of ID number a new record's number is: the one the cell
 * names, the organization's only one, the only one whose format it fits, or
 * the only one without a format when it fits none. Otherwise the plain-words
 * reason it can't be told.
 */
function numberReader(types: readonly IdentifierType[]) {
  const formats = types.map((type) => {
    const parsed = type.pattern === undefined ? undefined : parseIdentifierPattern(type.pattern);
    return { key: type.key, pattern: parsed?.ok === true ? parsed.value : undefined };
  });
  return (number: SheetNumber): Required<SheetNumber> | string => {
    const { type, value } = number;
    if (type !== undefined) {
      if (types.some((t) => t.key === type)) return { type, value };
      return `"${shown(type)}" isn't a kind of ID number here.`;
    }
    const only = formats.length === 1 ? formats[0] : undefined;
    if (only !== undefined) return { type: only.key, value };
    const fits = formats.filter(
      (f) => f.pattern !== undefined && matchesIdentifierPattern(f.pattern, value),
    );
    const free = formats.filter((f) => f.pattern === undefined);
    const found = fits.length > 0 ? fits : free;
    const one = found.length === 1 ? found[0] : undefined;
    return one === undefined
      ? `The ID number "${shown(value)}" could be more than one kind, or none: write its kind first, as ${types[0]?.key ?? "type"}: number.`
      : { type: one.key, value };
  };
}

/** The file names in a cell: between `|`, folders left out, each once (case aside). */
function fileNames(cell: string, problems: string[]): readonly string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const part of cell.split("|")) {
    const name = (part.split(/[\\/]/).pop() ?? "").trim();
    if (name === "" || seen.has(name.toLowerCase())) continue;
    if (name.length > MAX_FILE_NAME) {
      problems.push(`A file name is longer than ${String(MAX_FILE_NAME)} characters.`);
      return [];
    }
    seen.add(name.toLowerCase());
    names.push(name);
  }
  if (names.length > MAX_SHEET_ROW_FILES) {
    problems.push(`A row names at most ${String(MAX_SHEET_ROW_FILES)} files.`);
    return [];
  }
  return Object.freeze(names);
}

/** A box or folder cell as container text: `12` is "Box 12"; `Oversize box 3` stays as written. */
function containerPart(type: string, cell: string): string {
  return /\s/.test(cell) ? cell : `${type} ${cell}`;
}

/** The box and folder cells as one text ("Box 12; Folder 3"), or `undefined`; problems in plain words. */
function rowContainer(box: string, folder: string, problems: string[]): string | undefined {
  if (box === "" && folder === "") return undefined;
  const parts = [
    ...(box === "" ? [] : [containerPart("Box", box)]),
    ...(folder === "" ? [] : [containerPart("Folder", folder)]),
  ];
  const text = parts.join("; ");
  // "On the shelf" would read as a shelf's name otherwise: a number or a
  // letter or two ends each part.
  const plain = parts.some((p) => p.includes(";") || !/(?:\d\S*|\s[A-Za-z]{1,2})$/.test(p));
  if (plain || parseContainerText(text) === undefined) {
    problems.push(
      `The box or folder "${shown(text)}" can't be read: write its number, such as 12, or its kind and number, such as Oversize box 3.`,
    );
    return undefined;
  }
  return text;
}

/**
 * What a spreadsheet would make, row by row, and what would be refused and
 * why. Refuses (`ok: false`) only for a mapping or option that can't work
 * at all; a bad row is a refused row in the report.
 */
export function planSpreadsheetImport(
  table: SheetTable,
  options: SpreadsheetImportOptions,
): Validated<SpreadsheetImportPlan> {
  const { template, kind, mapping } = options;
  if (!(SHEET_RECORD_KINDS as readonly string[]).includes(kind)) {
    return fail(
      "unsupported_kind",
      "A spreadsheet can make objects, events and archival units for now.",
    );
  }
  if (!template.appliesTo.includes(kind)) {
    return fail("template_kind", "That template does not describe this kind of record.");
  }
  if (kind === "archival_unit" && !isArchivalLevel(options.level)) {
    return fail("level_required", `Choose the level of the units: ${ARCHIVAL_LEVELS.join(", ")}.`);
  }
  const read = readColumns(table, template, kind, mapping, "title");
  if (!read.ok) return read;
  const { columns, skipped } = read.value;
  const tell = teller(table.header, columns);
  const numbers = numberReader(options.numberTypes ?? []);
  const numberRows = new Map<string, number>();

  const stamp = options.now ?? new Date().toISOString();
  const rows: SpreadsheetRowPlan[] = [];
  let notices = 0;
  let truncated = false;
  let created = 0;
  table.rows.forEach((cells, r) => {
    const rowNumber = table.rowNumbers[r] ?? r + 2;
    const got = readRow(cells, columns, template, options.matches, tell);
    const { title, fields, position, files, container } = got;
    const problems = [...got.problems];
    if (title === "") problems.push(tell("title", "The title is empty."));
    // Its numbers: its own, then the ones its ID number fields show, which
    // the record must hold (D-038), each once.
    const own: Required<SheetNumber>[] = [];
    const listed: { readonly about: string; readonly n: Required<SheetNumber> | string }[] = [
      ...(got.number === undefined
        ? []
        : [{ about: SHEET_ROW_TARGETS.number, n: numbers(got.number) }]),
      ...template.fields
        .filter((f) => f.kind === "identifier" && Object.hasOwn(fields, f.key))
        .flatMap((f) =>
          [fields[f.key]].flat().map((n) => ({ about: f.key, n: n as Required<SheetNumber> })),
        ),
    ];
    for (const { about, n } of listed) {
      if (typeof n === "string") {
        problems.push(tell(about, n));
        continue;
      }
      const key = identifierKey(n.value);
      if (own.some((o) => o.type === n.type && identifierKey(o.value) === key)) continue;
      own.push(n);
      const rule = options.numberTypes?.find((t) => t.key === n.type)?.uniqueness;
      if (rule === undefined || rule === "none") continue;
      const same = `${n.type}\u0000${key}`;
      const before = numberRows.get(same);
      const taken = options.numbersInUse?.get(key);
      if (before !== undefined) {
        problems.push(
          tell(about, `Row ${String(before)} has the ID number "${shown(n.value)}" too.`),
        );
      } else if (taken !== undefined) {
        problems.push(
          tell(
            about,
            `The ID number "${shown(n.value)}" is already on a record here: ${shown(taken)}. To change that record, choose to update records.`,
          ),
        );
      }
      if (before === undefined) numberRows.set(same, rowNumber);
    }
    let record: CatalogRecord | undefined;
    if (problems.length === 0) {
      const built = validateRecord({
        kind,
        id: newRecordId(),
        organizationId: options.organizationId,
        templateKey: template.key,
        ...(options.recordTypeKey === undefined ? {} : { recordTypeKey: options.recordTypeKey }),
        ...(kind === "archival_unit" ? { level: options.level } : {}),
        title,
        createdAt: stamp,
        updatedAt: stamp,
        // Smart forms (T-194, D-612): calculated fields fill themselves.
        fields: fillCalculatedFields(
          template,
          fields as Parameters<typeof fillCalculatedFields>[1],
        ),
      });
      if (!built.ok) {
        for (const p of built.issues) problems.push(tell(sheetIssueAbout(p), p.message));
      } else {
        const found = checkRecordAgainstTemplate(built.value, template, {
          // The service checks identifiers, places and the records a link
          // points to against the database, at the save.
          checkers: { identifier: () => [], place: () => [], record_link: () => [] },
          allowMissingInherited: kind === "archival_unit",
        });
        for (const p of found) problems.push(tell(sheetIssueAbout(p), p.message));
        if (found.length === 0) record = built.value;
      }
    }
    if (record !== undefined) created++;
    notices += problems.length;
    if (notices > MAX_SHEET_NOTICES) {
      truncated = true;
      problems.length = Math.min(problems.length, 1);
    }
    rows.push(
      Object.freeze({
        row: rowNumber,
        status: record === undefined ? ("refused" as const) : ("create" as const),
        title,
        problems: Object.freeze(problems.map((p) => p.message)),
        details: Object.freeze(problems),
        ...(record === undefined ? {} : { record }),
        ...(record === undefined || position === undefined ? {} : { position }),
        ...(record === undefined || own.length === 0 ? {} : { numbers: Object.freeze(own) }),
        ...(record === undefined || files.length === 0 ? {} : { files }),
        ...(record === undefined || container === undefined ? {} : { container }),
      }),
    );
  });
  return {
    ok: true,
    value: Object.freeze({
      rows: Object.freeze(rows),
      wouldCreate: created,
      refused: rows.length - created,
      skippedColumns: Object.freeze(skipped.map((s) => Object.freeze(s))),
      formulaLike: table.formulaLike,
      truncated,
    }),
  };
}

const DEGREES = /^[+-]?\d{1,3}(?:\.\d{1,12})?$/;

/** A row's position from its position cells, or `undefined`; problems in plain words. */
function rowPosition(
  cells: Readonly<Record<string, string>>,
  problems: string[],
): SheetRowPosition | undefined {
  const lat = cells[SHEET_POSITION_TARGETS.latitude] ?? "";
  const lng = cells[SHEET_POSITION_TARGETS.longitude] ?? "";
  const how = (cells[SHEET_POSITION_TARGETS.precision] ?? "").toLowerCase();
  if (lat === "" && lng === "") {
    if (how !== "") problems.push("The precision is given without a latitude and longitude.");
    return undefined;
  }
  if (lat === "" || lng === "") {
    problems.push("Give both the latitude and the longitude, or neither.");
    return undefined;
  }
  const latitude = DEGREES.test(lat) ? Number(lat) : Number.NaN;
  const longitude = DEGREES.test(lng) ? Number(lng) : Number.NaN;
  let fine = true;
  if (!(latitude >= -90 && latitude <= 90)) {
    problems.push(`The latitude "${shown(lat)}" isn't a number from -90 to 90, such as 29.46.`);
    fine = false;
  }
  if (!(longitude >= -180 && longitude <= 180)) {
    problems.push(`The longitude "${shown(lng)}" isn't a number from -180 to 180, such as -95.05.`);
    fine = false;
  }
  const precision = how === "" ? "exact" : how;
  if (!(POSITION_PRECISIONS as readonly string[]).includes(precision)) {
    problems.push(`The precision "${shown(how)}" isn't one of exact, blurred or hidden.`);
    fine = false;
  }
  if (!fine) return undefined;
  return Object.freeze({
    latitude,
    longitude,
    precision: precision as SheetRowPosition["precision"],
  });
}

// ---------------------------------------------------------------------------
// Updating records already here (T-116)

/** One row read for an update: what its cells say, and which record it means. */
export interface SheetUpdateRow {
  readonly row: number;
  /** The ID number that finds the record; missing only when `problems` says why. */
  readonly number?: SheetNumber;
  /** The title cell; empty leaves the title alone. */
  readonly title: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly position?: SheetRowPosition;
  readonly files: readonly string[];
  readonly container?: string;
  readonly problems: readonly string[];
  /** The same problems, each with the column it is in. */
  readonly details: readonly SheetProblem[];
}

export interface SheetUpdatePlan {
  readonly rows: readonly SheetUpdateRow[];
  readonly skippedColumns: SpreadsheetImportPlan["skippedColumns"];
}

/**
 * The rows of a spreadsheet that updates records: which record each names
 * (its ID number column, required) and what its cells hold. Only `rows`
 * (sheet row numbers) when given, but two rows naming one record are told
 * from the whole sheet. Nothing is compared with a record here:
 * `sheetRecordChanges` does that. Refuses only a mapping that can't work.
 */
export function planSheetUpdate(
  table: SheetTable,
  options: Pick<SpreadsheetImportOptions, "template" | "kind" | "mapping" | "matches">,
  rows?: ReadonlySet<number>,
): Validated<SheetUpdatePlan> {
  const { template, kind, mapping } = options;
  if (!(SHEET_RECORD_KINDS as readonly string[]).includes(kind)) {
    return fail(
      "unsupported_kind",
      "A spreadsheet can update objects, events and archival units for now.",
    );
  }
  if (!template.appliesTo.includes(kind)) {
    return fail("template_kind", "That template does not describe this kind of record.");
  }
  const read = readColumns(table, template, kind, mapping, "number");
  if (!read.ok) return read;
  const { columns, skipped } = read.value;
  const at = [...columns].find(([, target]) => target === SHEET_ROW_TARGETS.number)?.[0] ?? -1;
  const tell = teller(table.header, columns);
  const firstRow = new Map<string, number>();
  const out: SheetUpdateRow[] = [];
  table.rows.forEach((cells, r) => {
    const row = table.rowNumbers[r] ?? r + 2;
    const number = ownNumber((cells[at] ?? "").replace(/\s+/g, " ").trim());
    const key = number === undefined ? "" : identifierKey(number.value);
    const before = key === "" ? undefined : firstRow.get(key);
    if (key !== "" && before === undefined) firstRow.set(key, row);
    if (rows !== undefined && !rows.has(row)) return;
    const got = readRow(cells, columns, template, options.matches, tell);
    const problems = [...got.problems];
    if (number === undefined) {
      problems.unshift(tell(SHEET_ROW_TARGETS.number, "The ID number is empty."));
    }
    if (before !== undefined) {
      problems.unshift(
        tell(
          SHEET_ROW_TARGETS.number,
          `Row ${String(before)} names the same record: keep one row for each.`,
        ),
      );
    }
    out.push(
      Object.freeze({
        row,
        ...(number === undefined ? {} : { number }),
        title: got.title,
        fields: Object.freeze(got.fields),
        files: got.files,
        ...(got.position === undefined ? {} : { position: got.position }),
        ...(got.container === undefined ? {} : { container: got.container }),
        problems: Object.freeze(problems.map((p) => p.message)),
        details: Object.freeze(problems),
      }),
    );
  });
  return {
    ok: true,
    value: Object.freeze({
      rows: Object.freeze(out),
      skippedColumns: Object.freeze(skipped.map((s) => Object.freeze(s))),
    }),
  };
}

/** One change a row makes to its record, in words: what is there now and what would be. */
export interface SheetChange {
  /** `title` or the field's key. */
  readonly field: string;
  readonly label: string;
  /** Empty when the field holds nothing now. */
  readonly before: string;
  readonly after: string;
}

export interface SheetRecordChanges {
  readonly title: string;
  readonly fields: Readonly<Record<string, JsonValue>>;
  readonly changes: readonly SheetChange[];
}

/** A stored value a name in a cell already means: kept, so its address and link stay. */
function keptValue(field: FieldDefinition, before: unknown, after: unknown): unknown {
  if (!isMatchedKind(field.kind)) return after;
  const had: unknown[] = Array.isArray(before) ? before : before == null ? [] : [before];
  const part = (value: unknown, key: string): string => {
    const found =
      typeof value === "object" && value !== null && Object.hasOwn(value, key)
        ? (value as Readonly<Record<string, unknown>>)[key]
        : undefined;
    return typeof found === "string" ? found : "";
  };
  const one = (value: unknown): unknown =>
    had.find((h) =>
      field.kind === "record_link"
        ? part(h, "recordId") === part(value, "recordId")
        : sheetMatchKey(part(h, "label")) === sheetMatchKey(part(value, "label")),
    ) ?? value;
  return Array.isArray(after) ? (after as unknown[]).map(one) : one(after);
}

/** A field's value as a person reads it, whole: a list's values between `|`, as a cell holds them. */
function changeText(field: FieldDefinition, value: unknown): string {
  const values: unknown[] = Array.isArray(value) ? value : value == null ? [] : [value];
  return values
    .map((v) => (typeof v === "string" && field.kind !== "list" ? v : reportCellText(field, v)))
    .join(" | ");
}

/**
 * What a row changes on the record it names: the title and fields after it,
 * and each change in words. An empty cell changes nothing, a field that
 * fills itself is left to do so, and a term, place or link the record
 * already has by that name is kept as stored.
 */
export function sheetRecordChanges(
  record: Pick<CatalogRecord, "title" | "fields">,
  template: FieldTemplate,
  row: Pick<SheetUpdateRow, "title" | "fields">,
): SheetRecordChanges {
  const edits: BatchFieldEdit[] = [];
  for (const field of template.fields) {
    if (field.calculate !== undefined || !Object.hasOwn(row.fields, field.key)) continue;
    const before = Object.hasOwn(record.fields, field.key) ? record.fields[field.key] : undefined;
    const value = keptValue(field, before, row.fields[field.key]);
    if (Array.isArray(value) && value.length === 0) continue;
    edits.push({ field: field.key, op: "set", value: value as JsonValue });
  }
  const done = applyBatchEdits(record.fields, edits);
  const title = row.title === "" ? record.title : row.title;
  const changes: SheetChange[] =
    title === record.title
      ? []
      : [{ field: "title", label: "Title", before: record.title, after: title }];
  for (const change of done.changes) {
    const field = ownField(template, change.field);
    if (field === undefined) continue;
    changes.push({
      field: field.key,
      label: field.label,
      before: changeText(field, change.before),
      after: changeText(field, change.after),
    });
  }
  return Object.freeze({
    title,
    fields: done.fields,
    changes: Object.freeze(changes.map((c) => Object.freeze(c))),
  });
}

// ---------------------------------------------------------------------------
// Saved columns (T-116, D-646)

/** The longest name of a saved mapping. */
export const MAX_MAPPING_NAME = 100;
/** The longest column heading a saved mapping keeps. */
const MAX_MAPPING_HEADING = 500;

/** Which column fills what, as saved for the next spreadsheet of the same shape. */
export interface SheetMapping {
  readonly mode: "create" | "update";
  readonly kind: (typeof SHEET_RECORD_KINDS)[number];
  /** An archival unit's level, for new ones. */
  readonly level?: ArchivalLevel;
  /** Column heading to its target. */
  readonly columns: Readonly<Record<string, string>>;
}

/** Whether `target` is something a column could be mapped to, on some template. */
function isTarget(target: unknown): target is string {
  return (
    typeof target === "string" &&
    (/^[a-z][a-z0-9_]{0,63}$/.test(target) ||
      POSITION_TARGETS.has(target) ||
      ROW_TARGETS.has(target))
  );
}

/**
 * A mapping to save, checked: its mode, kind and level, and 1 to 100
 * headings each with a target. Whether the template has those fields is
 * asked when it is used, since a template changes. Never throws.
 */
export function validateSheetMapping(input: unknown): Validated<SheetMapping> {
  const bad = fail(
    "invalid_mapping",
    "Saved columns are { mode, kind, level?, columns }, with 1 to 100 headings and what each fills.",
  );
  if (!isPlainObject(input)) return bad;
  if (Object.keys(input).some((k) => !["mode", "kind", "level", "columns"].includes(k))) return bad;
  const { mode, kind, level, columns } = input;
  if (mode !== "create" && mode !== "update") return bad;
  const kinds = SHEET_RECORD_KINDS as readonly unknown[];
  if (!kinds.includes(kind) || (level !== undefined && !isArchivalLevel(level))) return bad;
  if (!isPlainObject(columns)) return bad;
  const entries = Object.entries(columns);
  if (entries.length === 0 || entries.length > SHEET_LIMITS.maxColumns) return bad;
  const targets = new Set<string>();
  for (const [heading, target] of entries) {
    if (
      heading.trim() === "" ||
      heading.length > MAX_MAPPING_HEADING ||
      BAD_CHARS.test(heading) ||
      withoutBadText(heading) !== heading ||
      !isTarget(target) ||
      targets.has(target)
    ) {
      return bad;
    }
    targets.add(target);
  }
  return {
    ok: true,
    value: Object.freeze({
      mode,
      kind: kind as SheetMapping["kind"],
      ...(level === undefined ? {} : { level }),
      columns: Object.freeze(Object.fromEntries(entries) as Record<string, string>),
    }),
  };
}

// ---------------------------------------------------------------------------

/**
 * The names the service should look up before planning (T-116 part): for
 * each mapped column of a term, place or record-link field, its distinct
 * names (a repeatable field's values split at `|`), at most
 * `MAX_SHEET_MATCH_TEXTS` for the whole sheet; names past that stay
 * unmatched. Mapping problems are left to `planSpreadsheetImport`.
 */
export function sheetMatchNeeds(
  table: SheetTable,
  template: FieldTemplate,
  mapping: Readonly<Record<string, string>>,
): readonly SheetMatchNeed[] {
  const needs: SheetMatchNeed[] = [];
  const seenFields = new Set<string>();
  let total = 0;
  table.header.forEach((heading, i) => {
    const target = Object.hasOwn(mapping, heading) ? mapping[heading] : undefined;
    if (target === undefined || target === "title" || seenFields.has(target)) return;
    const field = ownField(template, target);
    if (field === undefined || !isMatchedKind(field.kind)) return;
    seenFields.add(target);
    const texts: string[] = [];
    const keys = new Set<string>();
    for (const cells of table.rows) {
      const cell = cells[i] ?? "";
      const parts = field.repeatable ? cell.split("|") : [cell];
      for (const raw of parts) {
        const part = raw.replace(/\s+/g, " ").trim();
        const key = sheetMatchKey(part);
        if (key === "" || keys.has(key) || total >= MAX_SHEET_MATCH_TEXTS) continue;
        keys.add(key);
        texts.push(part);
        total++;
      }
    }
    if (texts.length === 0) return;
    needs.push(
      Object.freeze({
        field: field.key,
        kind: field.kind,
        ...(field.vocabularies === undefined ? {} : { vocabularies: field.vocabularies }),
        ...(field.recordKinds === undefined ? {} : { recordKinds: field.recordKinds }),
        texts: Object.freeze(texts),
      }),
    );
  });
  return Object.freeze(needs);
}

/** The fields of `template` a spreadsheet can fill now, in the template's order. */
function importableFields(template: FieldTemplate): readonly FieldDefinition[] {
  return template.fields.filter((f) => (SHEET_FIELD_KINDS as readonly string[]).includes(f.kind));
}

const REPEAT_NOTE = / \(values between \|\)$/;

/**
 * A mapping to start from: each heading that is `title`, a field's key or a
 * field's label (case and surrounding space aside) of a field a spreadsheet
 * can fill, mapped to it (and Latitude, Longitude and their short forms to
 * the record's own position, S-493b; and ID number, Files, Box and Folder to
 * the whole record's own columns, T-116); the first column wins a target.
 * Staff change it before anything is saved.
 */
export function suggestSheetMapping(
  header: readonly string[],
  template: FieldTemplate,
  mode: "create" | "update" = "create",
): Readonly<Record<string, string>> {
  const targets = new Map<string, string>([["title", "title"]]);
  for (const f of importableFields(template)) {
    targets.set(f.key.toLowerCase(), f.key);
    const label = f.label.trim().toLowerCase();
    if (!targets.has(label)) targets.set(label, f.key);
  }
  // A record's own position (S-493b), when no field took these headings.
  for (const [heading, target] of [
    ["latitude", SHEET_POSITION_TARGETS.latitude],
    ["lat", SHEET_POSITION_TARGETS.latitude],
    ["longitude", SHEET_POSITION_TARGETS.longitude],
    ["long", SHEET_POSITION_TARGETS.longitude],
    ["lng", SHEET_POSITION_TARGETS.longitude],
    ["lon", SHEET_POSITION_TARGETS.longitude],
  ] as const) {
    if (!targets.has(heading)) targets.set(heading, target);
  }
  // The whole record's own columns (T-116), again when no field took them.
  for (const [heading, target] of [
    ["id number", SHEET_ROW_TARGETS.number],
    ["file name", SHEET_ROW_TARGETS.files],
    ["file names", SHEET_ROW_TARGETS.files],
    ["filename", SHEET_ROW_TARGETS.files],
    ["files", SHEET_ROW_TARGETS.files],
    ["box", SHEET_ROW_TARGETS.box],
    ["folder", SHEET_ROW_TARGETS.folder],
  ] as const) {
    if (!targets.has(heading)) targets.set(heading, target);
  }
  const mapping: Record<string, string> = {};
  const taken = new Set<string>();
  for (const heading of header) {
    const target = targets.get(heading.replace(REPEAT_NOTE, "").trim().toLowerCase());
    if (target === undefined || taken.has(target)) continue;
    taken.add(target);
    mapping[heading] = target;
  }
  // An update needs to know its records: the first column that fills an ID
  // number field finds them when no column is headed for it.
  if (mode === "update" && !taken.has(SHEET_ROW_TARGETS.number)) {
    const first = header.find(
      (h) =>
        Object.hasOwn(mapping, h) && ownField(template, mapping[h] ?? "")?.kind === "identifier",
    );
    if (first !== undefined) mapping[first] = SHEET_ROW_TARGETS.number;
  }
  // Half a position would refuse the plan: suggest neither.
  if (taken.has(SHEET_POSITION_TARGETS.latitude) !== taken.has(SHEET_POSITION_TARGETS.longitude)) {
    return Object.freeze(
      Object.fromEntries(Object.entries(mapping).filter(([, t]) => !POSITION_TARGETS.has(t))),
    );
  }
  return Object.freeze(mapping);
}

function csvCell(text: string): string {
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * The heading row of a template spreadsheet: "Title", then each field a
 * spreadsheet can fill, by label, as a CSV line. A repeatable field's heading
 * says values go between `|`.
 */
export function templateSheetHeading(template: FieldTemplate): string {
  const cells = ["Title"];
  for (const f of importableFields(template)) {
    cells.push(f.repeatable ? `${f.label} (values between |)` : f.label);
  }
  return `${cells.map(csvCell).join(",")}\n`;
}

// ---------------------------------------------------------------------------
// The guided import (T-186)

/** One column as the guided import shows it. */
export interface SheetColumn {
  readonly heading: string;
  /** The first different things it holds, cut to a line. */
  readonly samples: readonly string[];
  /** What it fills by its heading (`suggestSheetMapping`). */
  readonly target?: string;
  /** What it may fill, when the heading only comes close: asked, never taken. */
  readonly guess?: string;
}

/** Headings people often use for the columns that say something of the whole record. */
const USUAL_HEADINGS: readonly (readonly [target: string, headings: readonly string[]])[] = [
  ["title", ["name", "object name", "item name", "item title", "object title", "record title"]],
  [
    SHEET_ROW_TARGETS.number,
    [
      "id",
      "identifier",
      "accession number",
      "accession no",
      "object id",
      "object number",
      "item number",
      "catalog number",
      "catalogue number",
      "reference number",
    ],
  ],
  [SHEET_ROW_TARGETS.files, ["file", "image", "images", "image file", "photo", "photos", "media"]],
  [SHEET_ROW_TARGETS.box, ["box number", "box no", "container"]],
  [SHEET_ROW_TARGETS.folder, ["folder number", "folder no"]],
];

const SMALL_WORDS: ReadonlySet<string> = new Set(["a", "an", "and", "by", "in", "of", "or", "the"]);

/** A heading's words, without small words or a plural s. */
function headingWords(text: string): readonly string[] {
  const words = text
    .replace(REPEAT_NOTE, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "" && !SMALL_WORDS.has(w));
  return [...new Set(words.map((w) => (/[^s]s$/.test(w) && w.length > 3 ? w.slice(0, -1) : w)))];
}

/** How close two headings are: 1 the same words, 0 when neither holds all of the other's. */
function closeness(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const both = a.filter((w) => b.includes(w)).length;
  return both === Math.min(a.length, b.length) ? both / Math.max(a.length, b.length) : 0;
}

/**
 * The columns with a few of their cells, what each fills by its heading,
 * and for the rest a guess: the one field whose label, key or standard
 * element is closest (none when two are as close), or the whole-record
 * column people usually head that way. A guess is only ever a suggestion.
 */
export function sheetColumns(
  table: SheetTable,
  template: FieldTemplate,
  mode: "create" | "update" = "create",
): readonly SheetColumn[] {
  const mapping = suggestSheetMapping(table.header, template, mode);
  const taken = new Set(Object.values(mapping));
  const fields = importableFields(template).map((f) => ({
    target: f.key,
    names: [f.label, f.key, ...(f.standards ?? []).map((s) => s.element)].map(headingWords),
  }));
  const guessed = new Set<string>();
  const guessFor = (heading: string): string | undefined => {
    const words = headingWords(heading);
    const plain = heading.trim().toLowerCase();
    const usual = USUAL_HEADINGS.find(([, headings]) => headings.includes(plain))?.[0];
    const scored = fields
      .filter((f) => !taken.has(f.target) && !guessed.has(f.target))
      .map((f) => ({
        target: f.target,
        score: Math.max(...f.names.map((n) => closeness(words, n))),
      }))
      .filter((f) => f.score >= 1 / 3);
    const best = Math.max(0, ...scored.map((f) => f.score));
    const top = scored.filter((f) => f.score === best);
    const free = usual !== undefined && !taken.has(usual) && !guessed.has(usual);
    if (free && best < 1) return usual;
    return top.length === 1 ? top[0]?.target : undefined;
  };
  return Object.freeze(
    table.header.map((heading, i) => {
      const samples = new Set<string>();
      for (const cells of table.rows) {
        const text = shown((cells[i] ?? "").trim());
        if (text !== "") samples.add(text);
        if (samples.size === 3) break;
      }
      const target = Object.hasOwn(mapping, heading) ? mapping[heading] : undefined;
      const guess = target === undefined ? guessFor(heading) : undefined;
      if (guess !== undefined) guessed.add(guess);
      return Object.freeze({
        heading,
        samples: Object.freeze([...samples]),
        ...(target === undefined ? {} : { target }),
        ...(guess === undefined ? {} : { guess }),
      });
    }),
  );
}

/** One different name in a term, place or record-link column, and what it was matched to. */
export interface SheetNameUse {
  readonly field: string;
  /** As first written. */
  readonly name: string;
  /** The first rows it is in, at most 5, and how many rows in all. */
  readonly rows: readonly number[];
  readonly count: number;
  /**
   * `matched` (`value` says to what), `several` records answer to it, `new`
   * (kept as a term or place of its own), or `none`: refused as it stands.
   */
  readonly state: "matched" | "several" | "new" | "none";
  readonly value?: Readonly<Record<string, unknown>>;
}

/** Every name `sheetMatchNeeds` looks up, with its rows and what `matches` says of it. */
export function sheetNames(
  table: SheetTable,
  template: FieldTemplate,
  mapping: Readonly<Record<string, string>>,
  matches: SheetMatches,
): readonly SheetNameUse[] {
  return Object.freeze(
    sheetMatchNeeds(table, template, mapping).flatMap((need) => {
      const field = ownField(template, need.field);
      const at = table.header.findIndex(
        (h) => Object.hasOwn(mapping, h) && mapping[h] === need.field,
      );
      if (field === undefined) return [];
      const rowsOf = new Map<string, number[]>();
      table.rows.forEach((cells, r) => {
        const cell = cells[at] ?? "";
        const keys = new Set((field.repeatable ? cell.split("|") : [cell]).map(sheetMatchKey));
        for (const key of keys) {
          const rows = rowsOf.get(key) ?? [];
          rows.push(table.rowNumbers[r] ?? r + 2);
          rowsOf.set(key, rows);
        }
      });
      return need.texts.map((name): SheetNameUse => {
        const key = sheetMatchKey(name);
        const found = Object.hasOwn(matches, need.field)
          ? matches[need.field]?.get(key)
          : undefined;
        const rows = rowsOf.get(key) ?? [];
        const value = found !== undefined && "value" in found ? found.value : undefined;
        return Object.freeze({
          field: need.field,
          name,
          rows: Object.freeze(rows.slice(0, 5)),
          count: rows.length,
          state:
            value !== undefined
              ? "matched"
              : found !== undefined && "ambiguous" in found
                ? "several"
                : matchedCell(field, name, undefined).problem === undefined
                  ? "new"
                  : "none",
          ...(value === undefined ? {} : { value }),
        });
      });
    }),
  );
}

const CHOICE_KEYS: ReadonlySet<string> = new Set(["label", "uri", "vocabulary", "recordId"]);

/**
 * The person's own answers for names in the spreadsheet (T-186), as sent:
 * `{ field: [[name, value or null], …] }`, null to leave the name out. Only
 * their shape is checked here; what a value may be is checked with its
 * record, as one typed by hand is. Never throws.
 */
export function readSheetChoices(input: unknown, template: FieldTemplate): Validated<SheetMatches> {
  const bad = fail(
    "invalid_choices",
    "Answers for names are { field: [[name, value or null], …] }, for term, place and record-link fields.",
  );
  if (!isPlainObject(input)) return bad;
  const choices: Record<string, ReadonlyMap<string, SheetMatch>> = Object.create(null) as Record<
    string,
    ReadonlyMap<string, SheetMatch>
  >;
  let total = 0;
  for (const [key, list] of Object.entries(input)) {
    const field = ownField(template, key);
    if (field === undefined || !isMatchedKind(field.kind) || !Array.isArray(list)) return bad;
    total += list.length;
    if (total > MAX_SHEET_MATCH_TEXTS) return bad;
    const answers = new Map<string, SheetMatch>();
    for (const entry of list as unknown[]) {
      if (!Array.isArray(entry) || entry.length !== 2) return bad;
      const [name, value] = entry as readonly unknown[];
      if (typeof name !== "string" || name.length > SHEET_LIMITS.maxCellChars) return bad;
      const nameKey = sheetMatchKey(name);
      if (nameKey === "") return bad;
      if (value === null) {
        answers.set(nameKey, Object.freeze({ leaveOut: true } as const));
        continue;
      }
      if (
        !isPlainObject(value) ||
        Object.entries(value).some(
          ([k, v]) => !CHOICE_KEYS.has(k) || typeof v !== "string" || v.length > 2000,
        )
      ) {
        return bad;
      }
      answers.set(nameKey, Object.freeze({ value: Object.freeze({ ...value }) }));
    }
    choices[key] = answers;
  }
  return { ok: true, value: Object.freeze(choices) };
}

/** One new record as it will look: its title and each field that holds something, in words. */
export interface SheetRowPreview {
  readonly row: number;
  readonly title: string;
  readonly fields: readonly {
    readonly field: string;
    readonly label: string;
    readonly text: string;
  }[];
  readonly numbers?: readonly string[];
  readonly files?: readonly string[];
  readonly container?: string;
  readonly position?: SheetRowPosition;
}

/** A row that would be made, as it will look, its fields in the template's order; undefined for a refused one. */
export function sheetRowPreview(
  row: SpreadsheetRowPlan,
  template: FieldTemplate,
): SheetRowPreview | undefined {
  const { record } = row;
  if (record === undefined) return undefined;
  const fields = template.fields.flatMap((f) => {
    const text = Object.hasOwn(record.fields, f.key) ? changeText(f, record.fields[f.key]) : "";
    return text === "" ? [] : [Object.freeze({ field: f.key, label: f.label, text })];
  });
  return Object.freeze({
    row: row.row,
    title: record.title,
    fields: Object.freeze(fields),
    ...(row.numbers === undefined ? {} : { numbers: row.numbers.map((n) => n.value) }),
    ...(row.files === undefined ? {} : { files: row.files }),
    ...(row.container === undefined ? {} : { container: row.container }),
    ...(row.position === undefined ? {} : { position: row.position }),
  });
}
