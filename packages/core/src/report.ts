/**
 * Custom reports over records (T-143a, D-296): what to list (the records of
 * one record type), which fields as columns, filters, sort, and grouping
 * with counts. Pure: `validateReportDefinition` checks a definition as
 * input; `runReport` turns rows the caller has read (with the person's own
 * reads) into the report; `reportCsv` writes it as CSV.
 *
 * Values are read as text the way a person reads them in the catalog: a
 * list's label, a term's or place's label, an identifier's number, a link's
 * address, a rights statement's URI, a record link's label, a workflow
 * state's name. `from` and `to` take a year, `YYYY-MM` or `YYYY-MM-DD` and
 * match an EDTF date or range that overlaps. `is` matches a field that
 * repeats when any one of its values is it, and a number however it is typed
 * (S-1992). Numbers, money, measurements and lengths of time sort by how much
 * they are, not by their digits (S-1990).
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import type { FieldKind } from "./templates.js";
import { dayKey, parseEdtf } from "./edtf.js";
import {
  checkedKindText,
  durationParts,
  isNewFieldKind,
  measurementInBaseUnits,
} from "./field-kinds.js";
import { isRecordTypeKey } from "./records.js";
import { WORKFLOW_STATES, workflowStateLabel, type WorkflowState } from "./workflow.js";

/** Columns every report may use besides the template's fields. */
export const REPORT_BUILT_IN_COLUMNS = ["title", "state", "updated"] as const;
export type ReportBuiltInColumn = (typeof REPORT_BUILT_IN_COLUMNS)[number];

export const REPORT_FILTER_OPS = [
  "is",
  "is_not",
  "contains",
  "empty",
  "not_empty",
  "from",
  "to",
] as const;
export type ReportFilterOp = (typeof REPORT_FILTER_OPS)[number];

export interface ReportFilter {
  readonly column: string;
  readonly op: ReportFilterOp;
  /** Required except for `empty` and `not_empty`. */
  readonly value?: string;
}

export interface ReportSort {
  readonly column: string;
  readonly direction: "asc" | "desc";
}

/**
 * The columns of an events report (T-159b3): each row is one collection
 * management event of a record of the type, with the record's own columns
 * beside it.
 */
export const REPORT_EVENT_COLUMNS = [
  "event_type",
  "event_on",
  "event_by",
  "event_outcome",
] as const;

/** The event columns as fields: the type's label, the day (a date), who, the outcome. */
export const REPORT_EVENT_FIELDS: readonly ReportField[] = Object.freeze([
  Object.freeze({ key: "event_type", label: "Event", kind: "text" as const }),
  Object.freeze({ key: "event_on", label: "Event day", kind: "date" as const }),
  Object.freeze({ key: "event_by", label: "Event by", kind: "text" as const }),
  Object.freeze({ key: "event_outcome", label: "Outcome", kind: "text" as const }),
]);

/**
 * Sources that aren't records (T-143d, D-465): each row is one accession,
 * donor, loan, container, current assessment or membership as its own
 * screen shows it to the person running the report, with the columns `REPORT_SOURCE_FIELDS` names. No record type,
 * no workflow state.
 */
export const REPORT_OTHER_SOURCES = [
  "accessions",
  "donors",
  "loans",
  "containers",
  "assessments",
  "members",
] as const;
export type ReportOtherSource = (typeof REPORT_OTHER_SOURCES)[number];

export function isReportOtherSource(value: unknown): value is ReportOtherSource {
  return (REPORT_OTHER_SOURCES as readonly unknown[]).includes(value);
}

const sourceField = (key: string, label: string, kind: FieldKind): ReportField =>
  Object.freeze({ key, label, kind });

/**
 * The columns of each source that isn't records (T-143d). Besides these,
 * `title` is the row's name (the accession's or loan's number, the donor's
 * name) and `updated` when it last changed (accessions only; empty for
 * donors and loans).
 */
export const REPORT_SOURCE_FIELDS: Readonly<Record<ReportOtherSource, readonly ReportField[]>> =
  Object.freeze({
    accessions: Object.freeze([
      sourceField("number", "Accession number", "text"),
      sourceField("received_on", "Received", "date"),
      sourceField("method", "Method", "text"),
      sourceField("source_agent", "Source", "text"),
      sourceField("materials", "Materials", "long_text"),
      sourceField("deed_status", "Deed of gift", "text"),
      sourceField("deed_signed_on", "Deed signed", "date"),
      sourceField("records", "Records", "number"),
      sourceField("restrictions", "Restrictions", "long_text"),
      sourceField("note", "Note", "long_text"),
    ]),
    donors: Object.freeze([
      sourceField("name", "Donor", "text"),
      sourceField("accessions", "Accessions", "number"),
      sourceField("last_received_on", "Last received", "date"),
      sourceField("has_contact", "Contact details saved", "yes_no"),
    ]),
    loans: Object.freeze([
      sourceField("number", "Loan number", "text"),
      sourceField("direction", "Direction", "text"),
      sourceField("agent", "Lender or borrower", "text"),
      sourceField("begin_on", "Begins", "date"),
      sourceField("end_on", "Due back", "date"),
      sourceField("status", "Agreement", "text"),
      sourceField("phase", "Where it stands", "text"),
      sourceField("purpose", "Purpose", "text"),
      sourceField("items", "Items", "number"),
      sourceField("valuation", "Valuation", "text"),
      sourceField("insurance", "Insurance", "long_text"),
    ]),
    // T-143d2: storage containers, current assessments and memberships.
    containers: Object.freeze([
      sourceField("name", "Container", "text"),
      sourceField("container_type", "Kind", "text"),
      sourceField("indicator", "Number", "text"),
      sourceField("barcode", "Barcode", "text"),
      sourceField("place", "Where", "text"),
      sourceField("profile", "Profile", "text"),
      sourceField("note", "Note", "long_text"),
    ]),
    assessments: Object.freeze([
      sourceField("record", "Assessed", "text"),
      sourceField("assessed_on", "Assessed on", "date"),
      sourceField("assessed_by", "Assessed by", "text"),
      sourceField("condition", "Condition", "text"),
      sourceField("priority", "Priority", "text"),
      sourceField("processing", "Processing", "text"),
      sourceField("research_value", "Research value", "text"),
      sourceField("linear_feet", "Linear feet", "number"),
      sourceField("items", "Items", "number"),
      sourceField("valuation", "Valuation", "text"),
      sourceField("note", "Note", "long_text"),
    ]),
    members: Object.freeze([
      sourceField("name", "Member", "text"),
      sourceField("level", "Level", "text"),
      sourceField("dues", "Dues", "text"),
      sourceField("status", "Status", "text"),
      sourceField("joined_on", "Joined", "date"),
      sourceField("renewed_on", "Renewed", "date"),
      sourceField("expires_on", "Ends", "date"),
    ]),
  });

export interface ReportDefinition {
  /**
   * What each row is: a record (the default), one collection management
   * event of a record (T-159b3), which adds `REPORT_EVENT_COLUMNS`, or one
   * accession, donor or loan (T-143d), with `REPORT_SOURCE_FIELDS`' columns.
   */
  readonly source?: "events" | ReportOtherSource;
  /**
   * The record type the report lists (for events: whose events). Empty for
   * a source that isn't records.
   */
  readonly recordType: string;
  /** Up to `MAX_REPORT_COLUMNS` columns: built-in columns or field keys. */
  readonly columns: readonly string[];
  readonly filters: readonly ReportFilter[];
  /** Only records in this workflow state. */
  readonly state?: WorkflowState;
  readonly sort?: ReportSort;
  /** A column to group by: the result gives each value's count. */
  readonly groupBy?: string;
}

export const MAX_REPORT_COLUMNS = 30;
export const MAX_REPORT_FILTERS = 10;
export const MAX_REPORT_FILTER_VALUE = 200;
/** The most rows a report gives (and the most records it reads): one CSV on shared hosting. */
export const MAX_REPORT_ROWS = 5_000;
/** The longest cell, in characters; longer text is cut with "…". */
export const MAX_REPORT_CELL = 1_000;
/** The most characters of cells one report gives (a download stays a few megabytes). */
export const MAX_REPORT_CHARACTERS = 4_000_000;

const KEY = /^[a-z][a-z0-9_]{0,63}$/;
const DATE_BOUND = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;

/** A field a report may use as a column, as the template says. */
export interface ReportField {
  readonly key: string;
  readonly label: string;
  readonly kind: FieldKind;
  readonly options?: readonly { readonly value: string; readonly label: string }[];
}

/** One record as the caller read it. */
export interface ReportRecord {
  readonly title: string;
  readonly state: WorkflowState;
  readonly updatedAt: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

export interface ReportResult {
  readonly columns: readonly { readonly key: string; readonly label: string }[];
  readonly rows: readonly (readonly string[])[];
  /** With `groupBy`: each value of that column (empty as "") and how many rows have it, largest first. */
  readonly groups?: readonly { readonly value: string; readonly count: number }[];
  /** How many rows matched (up to `MAX_REPORT_ROWS`). */
  readonly total: number;
  /** True when `rows` holds fewer than `total` (the row or size limit). */
  readonly rowsCut: boolean;
}

const BUILT_IN_LABELS: Readonly<Record<ReportBuiltInColumn, string>> = {
  title: "Title",
  state: "Status",
  updated: "Last changed",
};

function isBuiltIn(column: string): column is ReportBuiltInColumn {
  return (REPORT_BUILT_IN_COLUMNS as readonly string[]).includes(column);
}

function columnOk(column: unknown): column is string {
  return typeof column === "string" && (isBuiltIn(column) || KEY.test(column));
}

/**
 * A report definition from input: checked shapes only (which field keys the
 * record type has is checked when it runs, against its template).
 */
export function validateReportDefinition(input: unknown): Validated<ReportDefinition> {
  const issues: Issue[] = [];
  if (!isPlainObject(input)) {
    return { ok: false, issues: [issue([], "invalid_report", "A report is an object.")] };
  }
  for (const key of Object.keys(input)) {
    if (!["source", "recordType", "columns", "filters", "state", "sort", "groupBy"].includes(key)) {
      issues.push(issue([key], "unknown_key", "Not part of a report."));
    }
  }
  const source = input.source;
  const other = isReportOtherSource(source);
  if (source !== undefined && source !== "events" && !other) {
    issues.push(
      issue(
        ["source"],
        "invalid_source",
        `The source is left out (records), "events", or one of ${REPORT_OTHER_SOURCES.map((x) => `"${x}"`).join(", ")}.`,
      ),
    );
  }
  const recordType = input.recordType;
  if (other) {
    // Accessions, donors and loans have no record type and no workflow state (T-143d).
    if (recordType !== undefined && recordType !== "") {
      issues.push(issue(["recordType"], "invalid_record_type", "This source has no record type."));
    }
    if (input.state !== undefined) {
      issues.push(issue(["state"], "invalid_state", "This source has no workflow state."));
    }
  } else if (!isRecordTypeKey(recordType)) {
    issues.push(issue(["recordType"], "invalid_record_type", "Choose a record type."));
  }
  const columns = input.columns;
  if (
    !Array.isArray(columns) ||
    columns.length === 0 ||
    columns.length > MAX_REPORT_COLUMNS ||
    !columns.every(columnOk) ||
    new Set(columns).size !== columns.length
  ) {
    issues.push(
      issue(
        ["columns"],
        "invalid_columns",
        `Choose from 1 to ${String(MAX_REPORT_COLUMNS)} different columns.`,
      ),
    );
  }
  const filters: ReportFilter[] = [];
  const rawFilters = input.filters === undefined ? [] : input.filters;
  if (!Array.isArray(rawFilters) || rawFilters.length > MAX_REPORT_FILTERS) {
    issues.push(
      issue(["filters"], "invalid_filters", `At most ${String(MAX_REPORT_FILTERS)} filters.`),
    );
  } else {
    for (const [i, f] of (rawFilters as unknown[]).entries()) {
      const at = ["filters", i];
      if (!isPlainObject(f) || Object.keys(f).some((k) => !["column", "op", "value"].includes(k))) {
        issues.push(issue(at, "invalid_filter", "A filter has a column, an op and a value."));
        continue;
      }
      const { column, op, value } = f;
      if (!columnOk(column)) {
        issues.push(issue([...at, "column"], "invalid_column", "Not a column."));
        continue;
      }
      if (!(REPORT_FILTER_OPS as readonly unknown[]).includes(op)) {
        issues.push(issue([...at, "op"], "invalid_op", "Not a filter."));
        continue;
      }
      const needsValue = op !== "empty" && op !== "not_empty";
      if (needsValue) {
        if (
          typeof value !== "string" ||
          value.trim() === "" ||
          value.length > MAX_REPORT_FILTER_VALUE
        ) {
          issues.push(
            issue(
              [...at, "value"],
              "invalid_value",
              `Give a value of at most ${String(MAX_REPORT_FILTER_VALUE)} characters.`,
            ),
          );
          continue;
        }
        if ((op === "from" || op === "to") && !DATE_BOUND.test(value.trim())) {
          issues.push(
            issue([...at, "value"], "invalid_date", "A date is YYYY, YYYY-MM or YYYY-MM-DD."),
          );
          continue;
        }
      } else if (value !== undefined) {
        issues.push(issue([...at, "value"], "invalid_value", "This filter takes no value."));
        continue;
      }
      filters.push({
        column,
        op: op as ReportFilterOp,
        ...(needsValue && typeof value === "string" ? { value: value.trim() } : {}),
      });
    }
  }
  const state = input.state;
  if (state !== undefined && !(WORKFLOW_STATES as readonly unknown[]).includes(state)) {
    issues.push(issue(["state"], "invalid_state", "Not a workflow state."));
  }
  const sort = input.sort;
  if (
    sort !== undefined &&
    (!isPlainObject(sort) ||
      Object.keys(sort).some((k) => k !== "column" && k !== "direction") ||
      !columnOk(sort.column) ||
      (sort.direction !== "asc" && sort.direction !== "desc"))
  ) {
    issues.push(issue(["sort"], "invalid_sort", 'Sort by a column, "asc" or "desc".'));
  }
  const groupBy = input.groupBy;
  if (groupBy !== undefined && !columnOk(groupBy)) {
    issues.push(issue(["groupBy"], "invalid_group", "Group by a column."));
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      ...(source === "events" || other ? { source } : {}),
      recordType: other ? "" : (recordType as string),
      columns: Object.freeze([...(columns as string[])]),
      filters: Object.freeze(filters),
      ...(state === undefined ? {} : { state: state as WorkflowState }),
      ...(sort === undefined
        ? {}
        : {
            sort: Object.freeze({
              column: (sort as Record<string, unknown>).column as string,
              direction: (sort as Record<string, unknown>).direction as "asc" | "desc",
            }),
          }),
      ...(groupBy === undefined ? {} : { groupBy: groupBy as string }),
    }),
  };
}

/** The columns a definition names that the template doesn't have (none when all are known). */
export function unknownReportColumns(
  definition: ReportDefinition,
  fields: readonly ReportField[],
): string[] {
  const other = isReportOtherSource(definition.source);
  const known = new Set<string>([
    // A source that isn't records has no workflow state (T-143d).
    ...REPORT_BUILT_IN_COLUMNS.filter((c) => !other || c !== "state"),
    ...fields.map((f) => f.key),
    ...(definition.source === "events" ? REPORT_EVENT_COLUMNS : []),
  ]);
  const used = [
    ...definition.columns,
    ...definition.filters.map((f) => f.column),
    ...(definition.sort === undefined ? [] : [definition.sort.column]),
    ...(definition.groupBy === undefined ? [] : [definition.groupBy]),
  ];
  return [...new Set(used.filter((c) => !known.has(c)))];
}

function prop(value: unknown, key: string): unknown {
  return isPlainObject(value) && Object.prototype.hasOwnProperty.call(value, key)
    ? value[key]
    : undefined;
}

function oneLine(text: string): string {
  const clean = text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= MAX_REPORT_CELL) return clean;
  let cut = MAX_REPORT_CELL - 1;
  // Never split a surrogate pair.
  const code = clean.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
  return `${clean.slice(0, cut)}…`;
}

/** One value as text a person reads. */
function oneValue(field: ReportField | undefined, value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  // T-192a (D-335): numbers, measurements, money and the like as words; a
  // value that doesn't fit its field shows as it is stored, below.
  if (field !== undefined && isNewFieldKind(field.kind)) {
    const text = checkedKindText(field.kind, value);
    if (text !== undefined) return text;
  }
  if (typeof value === "string") {
    if (field?.kind === "list") {
      return field.options?.find((o) => o.value === value)?.label ?? value;
    }
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  for (const key of ["label", "value", "url", "uri", "recordId"]) {
    const found = prop(value, key);
    if (typeof found === "string" && found.trim() !== "") return found;
  }
  return undefined;
}

/** A field's value(s) as one cell: repeated values joined with "; ". */
export function reportCellText(field: ReportField | undefined, value: unknown): string {
  const values = Array.isArray(value) ? (value as unknown[]) : [value];
  return oneLine(
    values
      .map((v) => oneValue(field, v))
      .filter((v): v is string => v !== undefined && v.trim() !== "")
      .join("; "),
  );
}

function cell(
  column: string,
  record: ReportRecord,
  fields: ReadonlyMap<string, ReportField>,
): string {
  switch (column) {
    case "title":
      return oneLine(record.title);
    case "state":
      return workflowStateLabel(record.state);
    case "updated":
      return record.updatedAt;
    default:
      return reportCellText(fields.get(column), prop(record.fields, column));
  }
}

/** A day as a number that orders as days do (`YYYYMMDD`; core's `dayKey`). */
const dayNumber = (day: string): number => Number(day.replace(/-/g, ""));

/** The [earliest, latest] day a date text can mean, as `dayKey`s (infinite where it is open), or undefined. */
function dateSpan(text: string): [number, number] | undefined {
  const simple = simpleSpan(text);
  if (simple !== undefined) return [dayNumber(simple[0]), dayNumber(simple[1])];
  // Any other EDTF: an unknown month or day (`1985-04-XX`), sets, years past four digits (S-1991).
  const read = parseEdtf(text.trim());
  if (!read.ok) return undefined;
  const { earliest, latest } = read.value;
  return [
    earliest === null ? -Infinity : dayKey(earliest),
    latest === null ? Infinity : dayKey(latest),
  ];
}

/** EDTF years, months, days and their ranges, without a whole parse. */
function simpleSpan(text: string): [string, string] | undefined {
  const parts = text.split("/");
  if (parts.length > 2) return undefined;
  const bound = (part: string, end: boolean): string | undefined => {
    const p = part.replace(/[~?%]/g, "").trim();
    if (p === "" || p === "..") return end ? "9999-12-31" : "0000-01-01";
    const m = /^(\d{4}|\d{3}X|\d{2}XX)(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(p);
    if (m === null) return undefined;
    const y = m[1] ?? "";
    const year = y.includes("X") ? y.replace(/X/g, end ? "9" : "0") : y;
    // A season or quarter (`1922-21`) is any day of its year (S-1641).
    const month = m[2] === undefined || Number(m[2]) > 12 ? (end ? "12" : "01") : m[2];
    const day = m[3] ?? (end ? "31" : "01");
    return `${year}-${month}-${day}`;
  };
  const from = bound(parts[0] ?? "", false);
  const to = bound(parts[1] ?? parts[0] ?? "", true);
  return from === undefined || to === undefined ? undefined : [from, to];
}

/** The first or last day of a filter's year, month or day. */
function filled(bound: string, end: boolean): number {
  const [y, m, d] = bound.split("-");
  return dayNumber(`${y ?? "0000"}-${m ?? (end ? "12" : "01")}-${d ?? (end ? "31" : "01")}`);
}

/** The number a person typed in a filter ("1,200", "$45.50"), or undefined. */
function typedNumber(value: string): number | undefined {
  const text = value.trim().replace(/^([-+]?)\$/, "$1");
  return /^[-+]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)
    ? Number(text.replace(/,/g, ""))
    : undefined;
}

/** How much one value of a number, money, measurement or length of time is, or undefined. */
function amountOf(field: ReportField | undefined, value: unknown): readonly number[] | undefined {
  switch (field?.kind) {
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? [value] : undefined;
    case "money": {
      const amount = prop(value, "amount");
      return typeof amount === "number" && Number.isFinite(amount) ? [amount] : undefined;
    }
    case "measurement":
      return measurementInBaseUnits(value)?.values;
    case "duration": {
      const parts = durationParts(value);
      return parts === undefined ? undefined : [parts.h * 3600 + parts.m * 60 + parts.s];
    }
    default:
      return undefined;
  }
}

const valuesOf = (raw: unknown): readonly unknown[] =>
  Array.isArray(raw) ? (raw as unknown[]) : [raw];

function matches(
  filter: ReportFilter,
  text: string,
  raw: unknown,
  field: ReportField | undefined,
): boolean {
  const value = filter.value ?? "";
  const lower = text.toLowerCase();
  switch (filter.op) {
    case "empty":
      return text === "";
    case "not_empty":
      return text !== "";
    case "is":
    case "is_not": {
      const want = value.toLowerCase();
      const number = typedNumber(value);
      const hit =
        lower === want ||
        // The state's name, or its key as stored.
        (filter.column === "state" && String(raw) === want) ||
        valuesOf(raw).some(
          (v) =>
            // Each value of a field that repeats, by what a person reads.
            reportCellText(field, v).toLowerCase() === want ||
            // A list matches its stored value too.
            (field?.kind === "list" && typeof v === "string" && v.toLowerCase() === want) ||
            ((field?.kind === "number" || field?.kind === "money") &&
              number !== undefined &&
              amountOf(field, v)?.[0] === number),
        );
      return filter.op === "is" ? hit : !hit;
    }
    case "contains":
      return lower.includes(value.toLowerCase());
    case "from":
    case "to": {
      const texts = valuesOf(raw).filter((v): v is string => typeof v === "string");
      if (texts.length === 0 && text !== "") texts.push(text);
      return texts.some((t) => {
        const span = dateSpan(t);
        if (span === undefined) {
          // An updated time (ISO 8601) compares by its date.
          const day = /^\d{4}-\d{2}-\d{2}/.exec(t)?.[0];
          if (day === undefined) return false;
          return filter.op === "from"
            ? dayNumber(day) >= filled(value, false)
            : dayNumber(day) <= filled(value, true);
        }
        return filter.op === "from"
          ? span[1] >= filled(value, false)
          : span[0] <= filled(value, true);
      });
    }
  }
}

/** What a row sorts by: how much or when it is, or else its words. */
type SortKey = string | readonly number[];

/** A date field by the earliest day it can mean, an amount by how much it is, anything else its text. */
function sortKey(
  column: string,
  record: ReportRecord,
  fields: ReadonlyMap<string, ReportField>,
): SortKey {
  const text = cell(column, record, fields);
  if (isBuiltIn(column) || text === "") return text;
  const field = fields.get(column);
  if (field?.kind === "date") {
    const span = dateSpan(text.split("; ")[0] ?? text);
    return span === undefined ? text : [span[0]];
  }
  for (const value of valuesOf(prop(record.fields, column))) {
    const amount = amountOf(field, value);
    if (amount !== undefined) return amount;
  }
  return text;
}

function compareKeys(a: SortKey, b: SortKey, collator: Intl.Collator): number {
  if (typeof a === "string" || typeof b === "string") {
    // What can't be read as an amount or a day comes after what can.
    if (typeof a !== "string") return -1;
    if (typeof b !== "string") return 1;
    return collator.compare(a, b);
  }
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] ?? -Infinity;
    const y = b[i] ?? -Infinity;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * The report from records the caller read: filtered, sorted, grouped and
 * cut at `MAX_REPORT_ROWS`. Columns the template doesn't have are refused
 * (`unknown_columns`).
 */
export function runReport(
  definition: ReportDefinition,
  templateFields: readonly ReportField[],
  records: readonly ReportRecord[],
): Validated<ReportResult> {
  // An events report's own columns (T-159b3) come before a template field
  // of the same key: each row's `fields` carry them (the caller's).
  const eventKeys = new Set<string>(REPORT_EVENT_COLUMNS);
  const fields = isReportOtherSource(definition.source)
    ? // The source's own columns, whatever fields the caller gives (T-143d).
      REPORT_SOURCE_FIELDS[definition.source]
    : definition.source === "events"
      ? [...templateFields.filter((f) => !eventKeys.has(f.key)), ...REPORT_EVENT_FIELDS]
      : templateFields;
  const unknown = unknownReportColumns(definition, fields);
  if (unknown.length > 0) {
    return {
      ok: false,
      issues: [
        issue(
          ["columns"],
          "unknown_columns",
          `${isReportOtherSource(definition.source) ? "This source has no column" : "This record type has no field"} ${unknown.map((c) => `"${c}"`).join(", ")}.`,
        ),
      ],
    };
  }
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const rawOf = (column: string, record: ReportRecord): unknown =>
    isBuiltIn(column)
      ? column === "updated"
        ? record.updatedAt
        : column === "state"
          ? record.state
          : undefined
      : prop(record.fields, column);
  // Date filters only on date fields and the last-changed time.
  for (const [i, f] of definition.filters.entries()) {
    if (
      (f.op === "from" || f.op === "to") &&
      f.column !== "updated" &&
      byKey.get(f.column)?.kind !== "date"
    ) {
      return {
        ok: false,
        issues: [issue(["filters", i, "op"], "invalid_op", "A date filter needs a date column.")],
      };
    }
  }
  const kept: ReportRecord[] = [];
  for (const record of records) {
    if (definition.state !== undefined && record.state !== definition.state) continue;
    if (
      definition.filters.every((f) =>
        matches(f, cell(f.column, record, byKey), rawOf(f.column, record), byKey.get(f.column)),
      )
    ) {
      kept.push(record);
    }
  }
  const sort = definition.sort;
  const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const rowsWithSort = kept.map((record) => ({
    record,
    key: sort === undefined ? ("" as SortKey) : sortKey(sort.column, record, byKey),
  }));
  if (sort !== undefined) {
    rowsWithSort.sort((a, b) => {
      // Empty values last, whichever the direction.
      if (a.key === "" || b.key === "") return a.key === b.key ? 0 : a.key === "" ? 1 : -1;
      const c = compareKeys(a.key, b.key, collator);
      return sort.direction === "asc" ? c : -c;
    });
  }
  // Sorted and grouped over every match; the rows given stop at the row and size limits.
  const rows: (readonly string[])[] = [];
  let characters = 0;
  for (const { record } of rowsWithSort) {
    if (rows.length >= MAX_REPORT_ROWS) break;
    const row = definition.columns.map((c) => cell(c, record, byKey));
    characters += row.reduce((n, v) => n + v.length, 0);
    if (characters > MAX_REPORT_CHARACTERS) break;
    rows.push(Object.freeze(row));
  }
  let groups: { value: string; count: number }[] | undefined;
  if (definition.groupBy !== undefined) {
    const counts = new Map<string, number>();
    for (const { record } of rowsWithSort) {
      const value = cell(definition.groupBy, record, byKey);
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    groups = [...counts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || collator.compare(a.value, b.value));
  }
  return {
    ok: true,
    value: Object.freeze({
      columns: Object.freeze(
        definition.columns.map((c) =>
          Object.freeze({
            key: c,
            label: isBuiltIn(c) ? BUILT_IN_LABELS[c] : (byKey.get(c)?.label ?? c),
          }),
        ),
      ),
      rows: Object.freeze(rows),
      ...(groups === undefined ? {} : { groups: Object.freeze(groups) }),
      total: kept.length,
      rowsCut: rows.length < kept.length,
    }),
  };
}

/** One CSV cell: quoted, quotes doubled, and a leading = + - @ tab or CR made text (formula injection). */
export function reportCsvCell(value: string): string {
  let text = value.replace(/\r\n|\r|\n/g, " ");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** The report as CSV (RFC 4180, CRLF), with a heading row. */
export function reportCsv(result: ReportResult): string {
  const lines = [result.columns.map((c) => reportCsvCell(c.label)).join(",")];
  for (const row of result.rows) lines.push(row.map((v) => reportCsvCell(v)).join(","));
  return `${lines.join("\r\n")}\r\n`;
}
