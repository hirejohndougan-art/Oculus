/**
 * What the spreadsheet import's screens share (T-116, T-186): the calls to
 * the server and its replies, the columns a mapping can fill, and the words
 * of a refusal.
 */
import { ApiError, api, problemText } from "../api";
import { t } from "../i18n";
import type { FieldTemplate } from "../records/model";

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

/** The kinds of record a spreadsheet can make or update, and an archival unit's levels. */
export const SHEET_KINDS = ["object", "event", "archival_unit"] as const;
export const SHEET_LEVELS = ["fonds", "series", "collection", "file", "item"] as const;

/** The spreadsheet kinds a template describes. */
export const kindsOf = (template: FieldTemplate | undefined): readonly string[] =>
  (template?.appliesTo ?? []).filter((k) => (SHEET_KINDS as readonly string[]).includes(k));

/** Everything a column can fill, "Skip this column" first. */
export function sheetTargets(
  template: FieldTemplate | undefined,
  kind: string,
): readonly { readonly id: string; readonly label: string }[] {
  const fields = (template?.fields ?? []).filter((f) => FIELD_KINDS.has(f.kind));
  return [
    { id: "", label: t("sheet.skip_column") },
    { id: "title", label: t("sheet.title_target") },
    { id: NUMBER_TARGET, label: t("admin.sheets.target.number") },
    ...fields.map((f) => ({ id: f.key, label: f.label })),
    ...(kind === "event" ? [] : [{ id: FILES_TARGET, label: t("admin.sheets.target.files") }]),
    { id: "container:box", label: t("admin.sheets.target.box") },
    { id: "container:folder", label: t("admin.sheets.target.folder") },
    // A record's own position on a map (S-493b), not a field.
    { id: "position:latitude", label: t("sheet.position_latitude") },
    { id: "position:longitude", label: t("sheet.position_longitude") },
    { id: "position:precision", label: t("sheet.position_precision") },
  ];
}

/** One thing wrong with a row, and the column it is in (T-186). */
export interface SheetProblem {
  readonly message: string;
  readonly about: string;
  readonly column?: string;
}

/** A row of a check that makes new records. */
export interface PlanRow {
  readonly row: number;
  readonly status: "create" | "refused";
  readonly title: string;
  readonly problems: readonly string[];
  readonly details?: readonly SheetProblem[];
  readonly files?: readonly string[];
}

/** A new record as it will look. */
export interface RowPreview {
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
  readonly position?: {
    readonly latitude: number;
    readonly longitude: number;
    readonly precision: string;
  };
}

/** What a file's rows would make. */
export interface Plan {
  readonly header: readonly string[];
  readonly mapping: Mapping;
  readonly wouldCreate: number;
  readonly refused: number;
  readonly rowCount: number;
  readonly skippedColumns: readonly SkippedColumn[];
  readonly formulaLike: readonly { readonly row: number; readonly column: string }[];
  readonly rows: readonly PlanRow[];
  readonly preview?: readonly RowPreview[];
  /** The most new records one save makes. */
  readonly limit?: number;
  readonly boxes?: BoxesPlanned;
  /** This file saved here before (T-116 part), or null. */
  readonly alreadySaved?: {
    readonly firstSavedAt: string;
    readonly lastSavedAt: string;
    readonly times: number;
    readonly created: number;
  } | null;
}

/** What a save of new records did. */
export interface Saved {
  readonly created: number;
  readonly skippedRefused: number;
  readonly rows: readonly {
    readonly row: number;
    readonly recordId?: string;
    readonly problems?: readonly string[];
    readonly files?: readonly string[];
  }[];
}

/** One row of an update's plan. */
export interface UpdateRow {
  readonly row: number;
  readonly status: "update" | "unchanged" | "refused";
  readonly recordId?: string;
  readonly version?: number;
  readonly title: string;
  readonly changes: readonly {
    readonly field: string;
    readonly label: string;
    readonly before: string;
    readonly after: string;
  }[];
  readonly problems: readonly string[];
  readonly details?: readonly SheetProblem[];
  readonly files?: readonly string[];
}

/** One page of an update's plan. */
export interface UpdatePage {
  readonly header: readonly string[];
  readonly mapping: Mapping;
  readonly skippedColumns: readonly SkippedColumn[];
  readonly formulaLike: readonly { readonly row: number; readonly column: string }[];
  readonly rowCount: number;
  readonly rows: readonly UpdateRow[];
  readonly boxes?: BoxesPlanned;
  readonly next?: number;
  readonly limit: number;
}

/**
 * The person's answers for names in the spreadsheet (T-186), by field: each
 * name with the term, place or record it means, or null to leave it out.
 */
export type NameChoices = Readonly<
  Record<string, readonly (readonly [string, Readonly<Record<string, string>> | null])[]>
>;

/** What every call with the file says. */
export interface SheetRequest {
  readonly siteId: string;
  readonly file: File;
  readonly templateKey: string;
  readonly kind: string;
  readonly mode: Mode;
  /** An archival unit's level, for new ones. */
  readonly level: string;
  readonly mapping?: Mapping | undefined;
  readonly placeId: string;
  readonly movedOn: string;
  readonly choices?: NameChoices | undefined;
}

/** One request with the file, its answers for names before it; throws what the server refused. */
export function postSheet<T>(
  path: string,
  request: SheetRequest,
  more: readonly string[] = [],
): Promise<T> {
  const { file, kind, mapping, placeId } = request;
  const parts = [
    `template=${encodeURIComponent(request.templateKey)}`,
    `kind=${encodeURIComponent(kind)}`,
  ];
  if (kind === "archival_unit" && request.mode === "create") parts.push(`level=${request.level}`);
  parts.push(...more);
  if (mapping !== undefined) {
    parts.push(`mapping=${encodeURIComponent(JSON.stringify(mapping))}`);
    if (mapsAny(mapping, BOX_TARGETS) && placeId !== "") {
      parts.push(`place=${encodeURIComponent(placeId)}`);
      parts.push(`movedOn=${encodeURIComponent(request.movedOn.trim())}`);
    }
  }
  // Only the answers for fields a column still fills.
  const used = new Set(Object.values(mapping ?? {}));
  const answers = Object.entries(request.choices ?? {}).filter(
    ([field, list]) => used.has(field) && list.length > 0,
  );
  let content: Blob = file;
  if (answers.length > 0) {
    const bytes = new TextEncoder().encode(JSON.stringify(Object.fromEntries(answers)));
    parts.push(`answers=${String(bytes.length)}`);
    content = new Blob([bytes, file]);
  }
  return api<T>(`/api/spreadsheet-imports${path}?${parts.join("&")}`, {
    method: "POST",
    file: { content, name: file.name },
    site: request.siteId,
  });
}

/** An update's whole plan: the rows a page at a time, until every change is here to read. */
export async function planWholeUpdate(request: SheetRequest): Promise<UpdatePage> {
  let whole = await postSheet<UpdatePage>("/updates/plan", request);
  const rows: UpdateRow[] = [...whole.rows];
  const made = new Set(whole.boxes?.made);
  const same = { ...request, mapping: whole.mapping };
  let next = whole.next;
  while (next !== undefined) {
    const page = await postSheet<UpdatePage>("/updates/plan", same, [`after=${String(next)}`]);
    rows.push(...page.rows);
    for (const box of page.boxes?.made ?? []) made.add(box);
    whole = {
      ...whole,
      ...(page.boxes === undefined
        ? {}
        : { boxes: { placeNeeded: page.boxes.placeNeeded, made: [...made] } }),
    };
    next = page.next !== undefined && page.next > next ? page.next : undefined;
  }
  return { ...whole, rows };
}

/** Gives the person a blank spreadsheet with a template's headings. */
export async function downloadHeadings(siteId: string, templateKey: string): Promise<void> {
  const got = await api<{ heading: string }>(
    `/api/spreadsheet-imports/template?template=${encodeURIComponent(templateKey)}`,
    { site: siteId },
  );
  const url = URL.createObjectURL(new Blob([got.heading], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${templateKey}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
