/**
 * What the spreadsheet import's screens share (T-116): the server's
 * replies, the columns a mapping can fill, and the words of a refusal.
 */
import { ApiError, problemText } from "../api";
import { t } from "../i18n";

export type Mode = "create" | "update";
export type Mapping = Readonly<Record<string, string>>;

/** The field kinds a spreadsheet's cells can fill (core's `SHEET_FIELD_KINDS`). */
export const FIELD_KINDS: ReadonlySet<string> = new Set([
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
]);

/** The columns that say something of the whole record rather than fill a field. */
export const BOX_TARGETS: readonly string[] = ["container:box", "container:folder"];
export const FILES_TARGET = "file:names";
export const NUMBER_TARGET = "record:number";

export interface SkippedColumn {
  readonly column: string;
  readonly reason: string;
}

/** The boxes a check says would be made, or that their place is needed first. */
export interface BoxesPlanned {
  readonly placeNeeded: boolean;
  readonly made: readonly string[];
}

/** A row that names files, and its record once there is one. */
export interface FileRow {
  readonly row: number;
  readonly recordId?: string;
  readonly files?: readonly string[];
}

/** The server's problems as words: each issue's message, or the general text. */
export function sheetProblem(error: unknown): string {
  if (error instanceof ApiError && Array.isArray(error.body.issues)) {
    const words = (error.body.issues as unknown[])
      .map((i) =>
        typeof i === "object" && i !== null ? (i as { message?: unknown }).message : undefined,
      )
      .filter((m): m is string => typeof m === "string");
    if (words.length > 0) return words.join(" ");
  }
  if (error instanceof ApiError && error.code === "not_permitted") {
    return t("admin.sheets.not_permitted");
  }
  return problemText(error);
}

/** Whether a mapping fills any of these. */
export const mapsAny = (mapping: Mapping, targets: readonly string[]): boolean =>
  Object.values(mapping).some((target) => targets.includes(target));
