/**
 * Volunteer transcription (T-140, D-504). Pure: what a volunteer sends for
 * one page, checked before the service stores it for review.
 *
 * A volunteer gives a name and an email address (no account), the page's
 * text, and whether they may be credited by name. The email address is
 * staff-only, always: it is never shown on a public page, never in a
 * credit, never in an export. Nothing a volunteer sends is public until
 * staff approve it.
 *
 * Structured transcription (T-140b, D-509), as Omeka's DataScribe: a record
 * opened with columns (a ledger, a register, a census sheet) takes rows
 * instead of free text. The rows are kept as a table, and as the page's
 * text with a tab between cells and the column names on the first line.
 */
import { normalizeEmail, validateDisplayName } from "./accounts.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

/**
 * Who the public host sends volunteers' pages as (D-504): a `system:` job,
 * no person. The public pages (T-140c) and the service both use it.
 */
export const PUBLIC_TRANSCRIPTION_ACTOR = "system:public-transcription";

/** The most characters one page's transcription holds (as a page's text, T-117a). */
export const MAX_TRANSCRIPTION_TEXT = 100_000;
/** A volunteer's name: 1 to 100 characters. */
export const MAX_VOLUNTEER_NAME = 100;
/** A reviewer's note: at most 1,000 characters. */
export const MAX_REVIEW_NOTE = 1_000;
/** Where a page's transcription stands, as the public progress bar counts it. */
export const TRANSCRIPTION_PAGE_STATES = ["open", "needs_review", "done"] as const;
export type TranscriptionPageState = (typeof TRANSCRIPTION_PAGE_STATES)[number];

/** The most columns a record opened for structured transcription names (T-140b). */
export const MAX_TABLE_COLUMNS = 30;
/** A column's name: 1 to 100 characters on one line. */
export const MAX_COLUMN_NAME = 100;
/** The most rows one page's transcription holds. */
export const MAX_TABLE_ROWS = 500;
/** The most characters in one cell. */
export const MAX_TABLE_CELL = 500;

export interface VolunteerTranscription {
  readonly name: string;
  readonly email: string;
  /**
   * Not yet cleaned: the service keeps it as a page's text is kept. For
   * rows, the table as text (`transcriptionTableText`).
   */
  readonly text: string;
  /** Whether the volunteer may be credited by name when it is approved. */
  readonly credit: boolean;
  /** The rows, one cell per column, when the record is opened with columns (T-140b). */
  readonly rows?: readonly (readonly string[])[];
}

// Control characters (a cell's tabs and line breaks are made spaces first).
const CONTROL = /\p{Cc}/u;

/**
 * The columns a record is opened with (untrusted): 1 to 30 names, each 1 to
 * 100 characters on one line, no two alike (ignoring case). Trimmed.
 */
export function validateTranscriptionColumns(value: unknown): Validated<readonly string[]> {
  const bad = (message: string): Validated<readonly string[]> => ({
    ok: false,
    issues: [issue(["columns"], "invalid_columns", message)],
  });
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_TABLE_COLUMNS) {
    return bad(`Name 1 to ${String(MAX_TABLE_COLUMNS)} columns.`);
  }
  const names: string[] = [];
  const seen = new Set<string>();
  for (const raw of value as unknown[]) {
    const name = typeof raw === "string" ? raw.normalize("NFC").trim() : "";
    if (name === "" || Array.from(name).length > MAX_COLUMN_NAME || CONTROL.test(name)) {
      return bad(`A column's name is 1 to ${String(MAX_COLUMN_NAME)} characters on one line.`);
    }
    const key = name.toLowerCase();
    if (seen.has(key)) return bad(`Two columns are both called "${name}".`);
    seen.add(key);
    names.push(name);
  }
  return { ok: true, value: Object.freeze(names) };
}

/**
 * A table as a page's text: the column names on the first line, then a
 * line per row, a tab between cells (cells never hold a tab or a line break).
 */
export function transcriptionTableText(
  columns: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  return [columns, ...rows].map((row) => row.join("\t")).join("\n");
}

/** One row's cells, checked: as many as columns, each on one line, at most 500 characters. */
function checkRows(
  value: unknown,
  columns: readonly string[],
  issues: Issue[],
): (readonly string[])[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_TABLE_ROWS) {
    issues.push(
      issue(["rows"], "invalid_rows", `Type 1 to ${String(MAX_TABLE_ROWS)} rows of the page.`),
    );
    return undefined;
  }
  const rows: (readonly string[])[] = [];
  for (const [n, row] of (value as unknown[]).entries()) {
    if (!Array.isArray(row) || row.length !== columns.length) {
      issues.push(
        issue(
          ["rows", n],
          "invalid_row",
          `Each row has ${String(columns.length)} cells, one for each column.`,
        ),
      );
      return undefined;
    }
    const cells: string[] = [];
    for (const [c, raw] of (row as unknown[]).entries()) {
      // Line breaks and tabs in a cell become a space: a cell is one line.
      const cell =
        typeof raw === "string" ? raw.normalize("NFC").replace(/\s+/gu, " ").trim() : undefined;
      if (cell === undefined || Array.from(cell).length > MAX_TABLE_CELL || CONTROL.test(cell)) {
        issues.push(
          issue(
            ["rows", n, c],
            "invalid_cell",
            `A cell is text of at most ${String(MAX_TABLE_CELL)} characters.`,
          ),
        );
        return undefined;
      }
      cells.push(cell);
    }
    if (cells.every((cell) => cell === "")) {
      issues.push(issue(["rows", n], "empty_row", "A row has something in at least one cell."));
      return undefined;
    }
    rows.push(Object.freeze(cells));
  }
  return rows;
}

/**
 * What a volunteer sends (untrusted), checked: `{ name, email, text,
 * credit }`, or, for a record opened with `columns`, `{ name, email, rows,
 * credit }` (T-140b), whose text is then the table as text.
 */
export function validateVolunteerTranscription(
  value: unknown,
  columns?: readonly string[] | null,
): Validated<VolunteerTranscription> {
  const table = columns !== undefined && columns !== null && columns.length > 0;
  const body = table ? "rows" : "text";
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [
        issue([], "invalid_transcription", `A transcription is { name, email, ${body}, credit }.`),
      ],
    };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!["name", "email", body, "credit"].includes(key)) {
      issues.push(issue([key], "unknown_field", `Only name, email, ${body} and credit are sent.`));
    }
  }
  const rawName = typeof value.name === "string" ? value.name.trim() : undefined;
  const name = rawName === undefined ? undefined : validateDisplayName(rawName);
  if (name === undefined || Array.from(name).length > MAX_VOLUNTEER_NAME) {
    issues.push(
      issue(
        ["name"],
        "invalid_name",
        `Your name is 1 to ${String(MAX_VOLUNTEER_NAME)} characters on one line.`,
      ),
    );
  }
  const email = typeof value.email === "string" ? normalizeEmail(value.email.trim()) : undefined;
  if (email === undefined) {
    issues.push(
      issue(["email"], "invalid_email", "Give an email address such as name@example.org."),
    );
  }
  const rows = table ? checkRows(value.rows, columns, issues) : undefined;
  const text = rows === undefined ? value.text : transcriptionTableText(columns ?? [], rows);
  if (table && rows === undefined) {
    // Already said why.
  } else if (
    typeof text !== "string" ||
    text.trim() === "" ||
    text.length > 2 * MAX_TRANSCRIPTION_TEXT
  ) {
    issues.push(
      issue(
        ["text"],
        "invalid_text",
        `Type what the page says: at most ${MAX_TRANSCRIPTION_TEXT.toLocaleString("en-US")} characters.`,
      ),
    );
  }
  const credit = value.credit ?? false;
  if (typeof credit !== "boolean") {
    issues.push(issue(["credit"], "invalid_credit", "Say yes or no to being credited."));
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      name: name ?? "",
      email: email ?? "",
      text: text as string,
      credit: credit as boolean,
      ...(rows === undefined ? {} : { rows: Object.freeze(rows) }),
    }),
  };
}

/**
 * The share of an item's pages done, 0 to 100, for its progress bar:
 * `done` pages over all pages (rounded down, so 100 means every page).
 */
export function transcriptionProgress(pages: number, done: number): number {
  if (!Number.isSafeInteger(pages) || pages <= 0 || !Number.isSafeInteger(done) || done <= 0) {
    return 0;
  }
  return Math.floor((Math.min(done, pages) * 100) / pages);
}
