// Spreadsheet import, first part (T-116, D-378): the safe CSV reader and the
// dry-run check. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  newOrganizationId,
  validateTemplate,
  type FieldTemplate,
  type Validated,
} from "./index.js";
import {
  SHEET_LIMITS,
  parseCsv,
  planSpreadsheetImport,
  suggestSheetMapping,
  templateSheetHeading,
  type SheetTable,
} from "./spreadsheet-import.js";

const ORG = newOrganizationId();

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const field = (key: string, kind: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: key.replace("_", " "),
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

const TEMPLATE: FieldTemplate = ok(
  validateTemplate({
    key: "photo",
    organizationId: ORG,
    label: "Photograph",
    appliesTo: ["object", "archival_unit"],
    fields: [
      field("description", "long_text"),
      field("date", "date", { required: true }),
      field("condition", "list", {
        options: [
          { value: "good", label: "Good" },
          { value: "poor", label: "Poor" },
        ],
      }),
      field("keywords", "text", { repeatable: true }),
      field("subjects", "controlled_term", { vocabularies: ["lcsh"] }),
    ],
  }),
);

const table = (csv: string): SheetTable => ok(parseCsv(csv));

describe("parseCsv", () => {
  it("leaves out a line of empty cells, as Excel ends a sheet with (S-1827)", () => {
    const got = parseCsv('Title,Note\nLamp,Tin\n,\n ,""\nBowl,Clay\n,,,\n,\n');
    if (!got.ok) throw new Error(JSON.stringify(got.issues));
    expect(got.value.rows).toEqual([
      ["Lamp", "Tin"],
      ["Bowl", "Clay"],
    ]);
    expect(got.value.rowNumbers).toEqual([2, 5]);
    expect(parseCsv(",,\n , \n")).toMatchObject({ ok: false, issues: [{ code: "empty" }] });
  });

  it("reads quoted cells, doubled quotes, line breaks inside quotes and a BOM", () => {
    const t = table('﻿Title,Notes\r\n"Hall, ""Main""","two\nlines"\n\nPlain,\n');
    expect(t.header).toEqual(["Title", "Notes"]);
    expect(t.rows).toEqual([
      ['Hall, "Main"', "two\nlines"],
      ["Plain", ""],
    ]);
    expect(t.rowNumbers).toEqual([2, 5]);
  });

  it("reads tab- and semicolon-separated files", () => {
    expect(table("a\tb\n1\t2").rows).toEqual([["1", "2"]]);
    expect(table("a;b\n1;2").rows).toEqual([["1", "2"]]);
  });

  it("evaluates nothing: formula-like cells are kept as text and reported", () => {
    const t = table('Title,Note\n"=HYPERLINK(""http://x"",""y"")",ok\n@SUM(A1),-5\n+cmd|x,+12');
    expect(t.rows[0]?.[0]).toBe('=HYPERLINK("http://x","y")');
    expect(t.formulaLike).toEqual([
      { row: 2, column: "Title" },
      { row: 3, column: "Title" },
      { row: 4, column: "Title" },
    ]);
  });

  it("refuses what is too big, ragged, open or unsafe, in plain words", () => {
    const limits = { ...SHEET_LIMITS, maxRows: 2, maxColumns: 3, maxCellChars: 5, maxChars: 100 };
    const code = (csv: string, l = limits) => {
      const r = parseCsv(csv, l);
      return r.ok ? "ok" : r.issues[0]?.code;
    };
    expect(code("a\n1\n2\n3")).toBe("too_many_rows");
    expect(code("a,b,c,d\n1,2,3,4")).toBe("too_many_columns");
    expect(code("a\n123456")).toBe("cell_too_long");
    expect(code("a\n" + "x\n".repeat(60))).toBe("too_big");
    expect(code("a,b\n1,2,3")).toBe("ragged_row");
    expect(code('a\n"open')).toBe("open_quote");
    expect(code("a,a\n1,2")).toBe("repeated_heading");
    expect(code("a,\n1,2")).toBe("empty_heading");
    expect(code("")).toBe("empty");
    expect(code("a\nb\u0000c")).toBe("bad_characters");
    expect(code("a\nb‮c")).toBe("bad_characters");
    expect(parseCsv(5).ok).toBe(false);
    expect(parseCsv(null).ok).toBe(false);
  });

  it("never throws on odd text", () => {
    for (const s of ['"', '""', '",', "\n\n\n", ",,,", '"a"b', 'a,b\n"x"y,z']) {
      expect(() => parseCsv(s)).not.toThrow();
    }
  });
});

describe("planSpreadsheetImport", () => {
  const options = {
    organizationId: ORG,
    template: TEMPLATE,
    kind: "object",
    mapping: {
      Title: "title",
      When: "date",
      Notes: "description",
      State: "condition",
      Tags: "keywords",
      Terms: "subjects",
    },
  } as const;

  it("makes checked drafts and refuses bad rows with the reason, row by row", () => {
    const t = table(
      [
        "Title,When,Notes,State,Tags,Terms,Extra",
        "Front porch,1912,A porch.,Good,porch | house,Houses,x",
        ",1912,,,,,",
        "No date,,,,,,",
        "Bad date,someday,,,,,",
        "Bad choice,1920,,Ruined,,,",
      ].join("\n"),
    );
    const plan = ok(
      planSpreadsheetImport(t, {
        ...options,
        matches: {
          subjects: new Map([
            [
              "houses",
              {
                value: {
                  label: "Houses",
                  uri: "http://id.loc.gov/authorities/subjects/sh85062487",
                  vocabulary: "lcsh",
                },
              },
            ],
          ]),
        },
      }),
    );
    expect(plan.wouldCreate).toBe(1);
    expect(plan.refused).toBe(4);
    const [first, noTitle, noDate, badDate, badChoice] = plan.rows;
    expect(first?.status).toBe("create");
    expect(first?.record).toMatchObject({
      kind: "object",
      title: "Front porch",
      templateKey: "photo",
      fields: {
        date: "1912",
        description: "A porch.",
        condition: "good",
        keywords: ["porch", "house"],
        subjects: { label: "Houses", vocabulary: "lcsh" },
      },
    });
    expect(noTitle?.problems).toEqual(["The title is empty."]);
    expect(noDate?.problems.join(" ")).toMatch(/date/i);
    expect(badDate?.problems.join(" ")).toMatch(/EDTF/);
    expect(badChoice?.problems[0]).toMatch(/Ruined.*not one of the choices/);
    expect(plan.rows.map((r) => r.row)).toEqual([2, 3, 4, 5, 6]);
    expect(plan.skippedColumns.map((s) => s.column)).toEqual(["Extra"]);
    // Nothing refused has a draft.
    expect(
      plan.rows.filter((r) => r.status === "refused").every((r) => r.record === undefined),
    ).toBe(true);
  });

  const only = (csv: string, extra: Record<string, unknown> = {}) => {
    const t = table(csv);
    const mapping = Object.fromEntries(
      Object.entries(options.mapping).filter(([h]) => t.header.includes(h)),
    );
    return planSpreadsheetImport(t, { ...options, ...extra, mapping });
  };

  it("accepts a list choice by its label, any case", () => {
    const plan = ok(only("Title,When,State\nA,1900,POOR"));
    expect(plan.rows[0]?.record?.fields.condition).toBe("poor");
  });

  it("keeps a formula-looking title as plain text and reports it", () => {
    const plan = ok(only("Title,When\n=1+1,1900"));
    expect(plan.rows[0]?.record?.title).toBe("=1+1");
    expect(plan.formulaLike).toHaveLength(1);
  });

  it("refuses a mapping that can't work, naming the column or field", () => {
    const t = table("Title,When\nA,1900");
    const why = (mapping: Record<string, string>, extra = {}) => {
      const r = planSpreadsheetImport(t, { ...options, mapping, ...extra });
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(why({ When: "date" })).toEqual(["title_required"]);
    expect(why({ Title: "title", Nope: "date" })).toEqual(["no_such_column"]);
    expect(why({ Title: "title", When: "nothing" })).toEqual(["no_such_field"]);
    expect(why({ Title: "title", When: "title" })).toEqual(["target_twice"]);
    expect(why({ Title: "title" }, { kind: "archival_unit" })).toEqual(["level_required"]);
    expect(why({ Title: "title" }, { kind: "place" })).toEqual(["unsupported_kind"]);
  });

  it("makes archival units with a level", () => {
    const plan = ok(only("Title,When\nBox 1,1900", { kind: "archival_unit", level: "file" }));
    expect(plan.rows[0]?.record).toMatchObject({ kind: "archival_unit", level: "file" });
  });

  it("stops listing problems past the cap but still counts every row", () => {
    const rows = Array.from({ length: 2500 }, (_, i) => `Item ${String(i)},bad`);
    const plan = ok(only(["Title,When", ...rows].join("\n")));
    expect(plan.rows).toHaveLength(2500);
    expect(plan.refused).toBe(2500);
    expect(plan.truncated).toBe(true);
  });
});

describe("the template spreadsheet and the suggested mapping (T-116)", () => {
  it("heads a template spreadsheet with the fields it can fill, and maps them back", () => {
    const heading = templateSheetHeading(TEMPLATE);
    expect(heading).toBe("Title,description,date,condition,keywords (values between |),subjects\n");
    const t = table(heading);
    expect(suggestSheetMapping(t.header, TEMPLATE)).toEqual({
      Title: "title",
      description: "description",
      date: "date",
      condition: "condition",
      "keywords (values between |)": "keywords",
      subjects: "subjects",
    });
  });

  it("matches a heading by key or label, once per target, and leaves the rest", () => {
    const t = table("Name,Keywords,Key words,subjects,Notes\n");
    expect(suggestSheetMapping(t.header, TEMPLATE)).toEqual({
      Keywords: "keywords",
      subjects: "subjects",
    });
    expect(suggestSheetMapping(table("TITLE,Description\n").header, TEMPLATE)).toEqual({
      TITLE: "title",
      Description: "description",
    });
  });
});
