// T-143a (D-296): custom reports over records. Every record is invented.
import { describe, expect, it } from "vitest";
import {
  MAX_REPORT_ROWS,
  reportCsv,
  REPORT_SOURCE_FIELDS,
  runReport,
  validateReportDefinition,
  type ReportDefinition,
  type ReportField,
  type ReportRecord,
} from "./report.js";

const FIELDS: ReportField[] = [
  { key: "date", label: "Date", kind: "date" },
  {
    key: "format",
    label: "Format",
    kind: "list",
    options: [
      { value: "photo", label: "Photograph" },
      { value: "letter", label: "Letter" },
    ],
  },
  { key: "subjects", label: "Subjects", kind: "controlled_term" },
  { key: "identifier", label: "Number", kind: "identifier" },
  { key: "notes", label: "Notes", kind: "long_text" },
];

function rec(title: string, fields: Record<string, unknown>, state = "draft"): ReportRecord {
  return {
    title,
    state: state as ReportRecord["state"],
    updatedAt: "2026-12-01T10:00:00.000Z",
    fields,
  };
}

const RECORDS: ReportRecord[] = [
  rec("Depot", {
    date: "1920/1935",
    format: "photo",
    subjects: [{ label: "Railroads" }, { label: "Depots" }],
    identifier: { type: "accession", value: "2020.1.1" },
  }),
  rec("Letter home", { date: "1918-05-02", format: "letter" }, "published"),
  rec("Bayou", { date: "195X", format: "photo", notes: '=HYPERLINK("x")' }),
  rec("Undated", { format: "photo" }),
];

function def(input: unknown): ReportDefinition {
  const v = validateReportDefinition(input);
  if (!v.ok) throw new Error(JSON.stringify(v.issues));
  return v.value;
}

function run(input: unknown) {
  const r = runReport(def(input), FIELDS, RECORDS);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

describe("validateReportDefinition (T-143a)", () => {
  it("accepts a full definition and refuses bad shapes", () => {
    expect(
      validateReportDefinition({
        recordType: "item",
        columns: ["title", "date"],
        filters: [{ column: "date", op: "from", value: "1920" }],
        state: "published",
        sort: { column: "title", direction: "desc" },
        groupBy: "format",
      }).ok,
    ).toBe(true);
    for (const bad of [
      null,
      { recordType: "item", columns: [] },
      { recordType: "Item!", columns: ["title"] },
      { recordType: "item", columns: ["title", "title"] },
      { recordType: "item", columns: ["__proto__"] },
      { recordType: "item", columns: Array.from({ length: 31 }, (_, i) => `f${String(i)}`) },
      {
        recordType: "item",
        columns: ["title"],
        filters: [{ column: "date", op: "from", value: "May" }],
      },
      { recordType: "item", columns: ["title"], filters: [{ column: "date", op: "is" }] },
      {
        recordType: "item",
        columns: ["title"],
        filters: [{ column: "date", op: "empty", value: "x" }],
      },
      {
        recordType: "item",
        columns: ["title"],
        filters: [{ column: "date", op: "regex", value: "x" }],
      },
      { recordType: "item", columns: ["title"], state: "lost" },
      { recordType: "item", columns: ["title"], sort: { column: "title", direction: "up" } },
      { recordType: "item", columns: ["title"], extra: 1 },
      {
        recordType: "item",
        columns: ["title"],
        filters: Array.from({ length: 11 }, () => ({ column: "title", op: "not_empty" })),
      },
    ]) {
      expect(validateReportDefinition(bad).ok).toBe(false);
    }
  });
});

describe("runReport (T-143a)", () => {
  /** The titles a report gives over records with one field of `kind`. */
  const over = (
    kind: ReportField["kind"],
    values: Readonly<Record<string, unknown>>,
    input: Record<string, unknown>,
  ) => {
    const r = runReport(
      def({ recordType: "item", columns: ["title"], ...input }),
      [{ key: "x", label: "X", kind }],
      Object.entries(values).map(([title, x]) => rec(title, { x })),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    return r.value.rows.map((row) => row[0]);
  };
  const sorted = (kind: ReportField["kind"], values: Readonly<Record<string, unknown>>) =>
    over(kind, values, { sort: { column: "x", direction: "asc" } });

  it("sorts numbers, money, measurements and lengths of time by how much they are (S-1990)", () => {
    expect(
      sorted("number", { big: 1200, mid: 300, more: 1.5, less: 1.25, low: -5, high: -3 }),
    ).toEqual(["low", "high", "less", "more", "mid", "big"]);
    const usd = (amount: number) => ({ amount, currency: "USD" });
    expect(sorted("money", { big: usd(1200), mid: usd(300), none: undefined })).toEqual([
      "mid",
      "big",
      "none",
    ]);
    const size = (unit: string, ...dimensions: number[]) => ({ dimensions, unit });
    expect(
      sorted("measurement", {
        "20 cm": size("cm", 20),
        "7 in": size("in", 7),
        "7 x 9 in": size("in", 7, 9),
        "9 mm": size("mm", 9),
      }),
    ).toEqual(["9 mm", "7 in", "7 x 9 in", "20 cm"]);
    expect(sorted("duration", { hour: "PT1H", minutes: "PT50M" })).toEqual(["minutes", "hour"]);
    expect(
      over(
        "number",
        { a: 1200, b: 300, none: undefined },
        {
          sort: { column: "x", direction: "desc" },
        },
      ),
    ).toEqual(["a", "b", "none"]);
  });

  it("finds and sorts dates with an unknown month or day, sets and early years (S-1991)", () => {
    const dates = {
      april: "1985-04-XX",
      year: "2004-XX",
      either: "[1967,1968]",
      bc: "-0044",
      later: "2010",
    };
    expect(
      over("date", dates, { filters: [{ column: "x", op: "from", value: "1985-04-30" }] }),
    ).toEqual(["april", "year", "later"]);
    expect(over("date", dates, { filters: [{ column: "x", op: "to", value: "1967" }] })).toEqual([
      "either",
      "bc",
    ]);
    expect(sorted("date", dates)).toEqual(["bc", "either", "april", "year", "later"]);
  });

  it("matches any one value of a field that repeats, and a number however it is typed (S-1992)", () => {
    const terms = { both: [{ label: "Railroads" }, { label: "Depots" }], one: { label: "Depots" } };
    const is = (op: string, value: string) => ({ filters: [{ column: "x", op, value }] });
    expect(over("controlled_term", terms, is("is", "depots"))).toEqual(["both", "one"]);
    expect(over("controlled_term", terms, is("is_not", "Railroads"))).toEqual(["one"]);
    expect(over("controlled_term", terms, is("is", "Railroads; Depots"))).toEqual(["both"]);
    const numbers = { a: 1200, b: 300, c: undefined };
    for (const typed of ["1200", "1,200", "1200.0"]) {
      expect(over("number", numbers, is("is", typed))).toEqual(["a"]);
    }
    expect(over("number", numbers, is("is_not", "1200"))).toEqual(["b", "c"]);
    expect(over("number", numbers, is("is", "1,2"))).toEqual([]);
    expect(over("money", { a: { amount: 1200, currency: "USD" } }, is("is", "$1,200"))).toEqual([
      "a",
    ]);
  });

  it("says a record's status in words, and finds it by them or by its key (S-1993)", () => {
    const status = (value: string) =>
      runReport(
        def({
          recordType: "item",
          columns: ["state"],
          filters: [{ column: "state", op: "is", value }],
          groupBy: "state",
        }),
        FIELDS,
        [rec("A", {}, "ready_for_review"), rec("B", {})],
      );
    for (const value of ["Ready for review", "ready_for_review"]) {
      expect(status(value)).toMatchObject({
        ok: true,
        value: {
          rows: [["Ready for review"]],
          groups: [{ value: "Ready for review", count: 1 }],
        },
      });
    }
  });

  it("lists columns as people read them", () => {
    const r = run({
      recordType: "item",
      columns: ["title", "format", "subjects", "identifier", "state"],
    });
    expect(r.columns.map((c) => c.label)).toEqual([
      "Title",
      "Format",
      "Subjects",
      "Number",
      "Status",
    ]);
    expect(r.rows[0]).toEqual(["Depot", "Photograph", "Railroads; Depots", "2020.1.1", "Draft"]);
    expect(r.total).toBe(4);
  });

  it("filters by value, emptiness, state and dates", () => {
    const titles = (input: Record<string, unknown>) =>
      run({ recordType: "item", columns: ["title"], ...input }).rows.map((row) => row[0]);
    expect(titles({ filters: [{ column: "format", op: "is", value: "photograph" }] })).toEqual([
      "Depot",
      "Bayou",
      "Undated",
    ]);
    expect(titles({ filters: [{ column: "title", op: "contains", value: "home" }] })).toEqual([
      "Letter home",
    ]);
    expect(titles({ filters: [{ column: "date", op: "empty" }] })).toEqual(["Undated"]);
    expect(titles({ state: "published" })).toEqual(["Letter home"]);
    expect(titles({ filters: [{ column: "date", op: "from", value: "1930" }] })).toEqual([
      "Depot",
      "Bayou",
    ]);
    expect(
      titles({
        filters: [
          { column: "date", op: "from", value: "1918-05" },
          { column: "date", op: "to", value: "1919" },
        ],
      }),
    ).toEqual(["Letter home"]);
    expect(titles({ filters: [{ column: "updated", op: "to", value: "2026-11-30" }] })).toEqual([]);
  });

  it("sorts with empty values last, and groups with counts", () => {
    const r = run({
      recordType: "item",
      columns: ["title", "date"],
      sort: { column: "date", direction: "desc" },
      groupBy: "format",
    });
    expect(r.rows.map((row) => row[0])).toEqual(["Bayou", "Depot", "Letter home", "Undated"]);
    expect(r.groups).toEqual([
      { value: "Photograph", count: 3 },
      { value: "Letter", count: 1 },
    ]);
  });

  it("matches a list by its stored value too, and refuses a date filter on a text column", () => {
    const r = run({
      recordType: "item",
      columns: ["title"],
      filters: [{ column: "format", op: "is", value: "letter" }],
    });
    expect(r.rows.map((row) => row[0])).toEqual(["Letter home"]);
    const bad = runReport(
      def({
        recordType: "item",
        columns: ["title"],
        filters: [{ column: "notes", op: "from", value: "1920" }],
      }),
      FIELDS,
      RECORDS,
    );
    expect(bad.ok).toBe(false);
    expect(
      validateReportDefinition({ recordType: "item", columns: ["title"], filters: null }).ok,
    ).toBe(false);
  });

  it("sorts and groups over every match, before the rows are cut", () => {
    const many = Array.from({ length: MAX_REPORT_ROWS + 1 }, (_, i) =>
      rec(`R${String(i).padStart(5, "0")}`, { format: i === MAX_REPORT_ROWS ? "letter" : "photo" }),
    );
    const r = runReport(
      def({
        recordType: "item",
        columns: ["title"],
        sort: { column: "title", direction: "desc" },
        groupBy: "format",
      }),
      FIELDS,
      many,
    );
    if (!r.ok) throw new Error("refused");
    expect(r.value.rows[0]?.[0]).toBe(`R${String(MAX_REPORT_ROWS).padStart(5, "0")}`);
    expect(r.value.groups).toEqual([
      { value: "Photograph", count: MAX_REPORT_ROWS },
      { value: "Letter", count: 1 },
    ]);
  });

  it("refuses a column the record type doesn't have", () => {
    const r = runReport(
      def({ recordType: "item", columns: ["title", "valuation"] }),
      FIELDS,
      RECORDS,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]?.code).toBe("unknown_columns");
  });

  it("stops at the row limit", () => {
    const many = Array.from({ length: MAX_REPORT_ROWS + 10 }, (_, i) => rec(`R${String(i)}`, {}));
    const r = runReport(def({ recordType: "item", columns: ["title"] }), FIELDS, many);
    if (!r.ok) throw new Error("refused");
    expect(r.value.rows).toHaveLength(MAX_REPORT_ROWS);
    expect(r.value.total).toBe(MAX_REPORT_ROWS + 10);
    expect(r.value.rowsCut).toBe(true);
  });

  it("writes CSV that a spreadsheet can't run as a formula", () => {
    const csv = reportCsv(run({ recordType: "item", columns: ["title", "notes"] }));
    expect(csv.split("\r\n")[0]).toBe('"Title","Notes"');
    expect(csv).toContain('"Bayou","\'=HYPERLINK(""x"")"');
    expect(csv.endsWith("\r\n")).toBe(true);
  });
});

describe("seasons (full review F15, S-1641)", () => {
  it("counts a season as a day of the year it names", () => {
    const titles = (from: string, to: string) => {
      const filters = [
        { column: "date", op: "from", value: from },
        { column: "date", op: "to", value: to },
      ];
      const r = runReport(def({ recordType: "item", columns: ["title"], filters }), FIELDS, [
        rec("Next year", { date: "1923" }),
        rec("Summer", { date: "1922-22" }),
        rec("Spring to fall", { date: "1922-21/1922-23" }),
        rec("Year before", { date: "1921-12" }),
      ]);
      if (!r.ok) throw new Error(JSON.stringify(r.issues));
      return JSON.stringify(r.value);
    };
    const year = titles("1922", "1922");
    expect(year).toContain("Summer");
    expect(year).toContain("Spring to fall");
    expect(year).not.toContain("Next year");
    expect(year).not.toContain("Year before");
    expect(titles("1921", "1921")).not.toContain("Summer");
  });
});

describe("events reports (T-159b3)", () => {
  it("takes an events source and its columns, and refuses another source", () => {
    expect(
      def({ source: "events", recordType: "photo", columns: ["event_on", "event_type", "title"] })
        .source,
    ).toBe("events");
    expect(def({ recordType: "photo", columns: ["title"] }).source).toBeUndefined();
    const bad = validateReportDefinition({
      source: "people",
      recordType: "photo",
      columns: ["title"],
    });
    expect(bad.ok ? [] : bad.issues.map((i) => i.code)).toEqual(["invalid_source"]);
    // Event columns are a records report's unknown columns.
    const records = runReport(
      def({ recordType: "photo", columns: ["event_type"] }),
      FIELDS,
      RECORDS,
    );
    expect(records.ok ? [] : records.issues.map((i) => i.code)).toEqual(["unknown_columns"]);
  });

  it("lists each event as a row, filtered by its day and grouped by its type", () => {
    const rows: ReportRecord[] = [
      rec("Depot", {
        format: "photo",
        event_type: "Digitized",
        event_on: "2026-11-02",
        event_by: "Invented Scanner",
        event_outcome: "600 dpi",
      }),
      rec("Depot", {
        format: "photo",
        event_type: "Rehoused",
        event_on: "2026-12-01",
        event_by: "",
        event_outcome: "",
      }),
      rec("Bayou", {
        format: "photo",
        event_type: "Digitized",
        event_on: "2025-01-05",
        event_by: "",
        event_outcome: "",
      }),
    ];
    const r = runReport(
      def({
        source: "events",
        recordType: "photo",
        columns: ["event_on", "event_type", "title", "event_by", "event_outcome", "format"],
        filters: [{ column: "event_on", op: "from", value: "2026" }],
        sort: { column: "event_on", direction: "asc" },
        groupBy: "event_type",
      }),
      FIELDS,
      rows,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value.columns.map((c) => c.label)).toEqual([
      "Event day",
      "Event",
      "Title",
      "Event by",
      "Outcome",
      "Format",
    ]);
    expect(r.value.rows).toEqual([
      ["2026-11-02", "Digitized", "Depot", "Invented Scanner", "600 dpi", "Photograph"],
      ["2026-12-01", "Rehoused", "Depot", "", "", "Photograph"],
    ]);
    expect(r.value.groups).toEqual([
      { value: "Digitized", count: 1 },
      { value: "Rehoused", count: 1 },
    ]);
  });
});

describe("reports over accessions, donors and loans (T-143d)", () => {
  const codes = (input: unknown) => {
    const v = validateReportDefinition(input);
    return v.ok ? [] : v.issues.map((i) => i.code);
  };

  it("takes a source with no record type and no workflow state", () => {
    const d = def({ source: "loans", columns: ["number", "end_on", "phase"] });
    expect(d).toMatchObject({ source: "loans", recordType: "" });
    expect(def({ source: "donors", recordType: "", columns: ["name"] }).source).toBe("donors");
    expect(codes({ source: "accessions", recordType: "photo", columns: ["number"] })).toEqual([
      "invalid_record_type",
    ]);
    expect(codes({ source: "accessions", state: "draft", columns: ["number"] })).toEqual([
      "invalid_state",
    ]);
  });

  it("knows only the source's own columns, the name and the last change; never the state", () => {
    const rows: ReportRecord[] = [
      { title: "LO-1", state: "draft", updatedAt: "", fields: { number: "LO-1", items: 2 } },
    ];
    // The template fields given are ignored: the source says its columns.
    const ok = runReport(def({ source: "loans", columns: ["title", "items"] }), FIELDS, rows);
    expect(ok.ok && ok.value.rows).toEqual([["LO-1", "2"]]);
    expect(ok.ok && ok.value.columns.map((c) => c.label)).toEqual(["Title", "Items"]);
    for (const column of ["state", "date", "valuation_secret"]) {
      const r = runReport(def({ source: "donors", columns: ["name", column] }), FIELDS, []);
      expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(["unknown_columns"]);
    }
    expect(REPORT_SOURCE_FIELDS.loans.map((f) => f.key)).toContain("valuation");
  });

  it("filters, sorts and groups a source's rows by their kinds", () => {
    const row = (number: string, receivedOn: string, method: string): ReportRecord => ({
      title: number,
      state: "draft",
      updatedAt: "2026-12-01T00:00:00Z",
      fields: { number, received_on: receivedOn, method, records: 1 },
    });
    const r = runReport(
      def({
        source: "accessions",
        columns: ["number", "received_on"],
        filters: [{ column: "received_on", op: "from", value: "2025" }],
        sort: { column: "received_on", direction: "desc" },
        groupBy: "method",
      }),
      [],
      [
        row("2024.1", "2024-05-01", "Gift"),
        row("2025.1", "2025-02-01", "Gift"),
        row("2026.1", "2026-03-01", "Purchase"),
      ],
    );
    if (!r.ok) throw new Error("report");
    expect(r.value.rows).toEqual([
      ["2026.1", "2026-03-01"],
      ["2025.1", "2025-02-01"],
    ]);
    expect(r.value.groups).toEqual([
      { value: "Gift", count: 1 },
      { value: "Purchase", count: 1 },
    ]);
  });
});
