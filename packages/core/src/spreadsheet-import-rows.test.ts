// Spreadsheet import's whole-record columns and its updates (T-116): ID
// numbers, file names, boxes and folders, the rows of an update, and the
// changes a row makes to a record. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  identifierKey,
  newOrganizationId,
  validateTemplate,
  type FieldTemplate,
  type IdentifierType,
  type Validated,
} from "./index.js";
import {
  SHEET_ROW_TARGETS as T,
  fitSheetMapping,
  parseCsv,
  planSheetUpdate,
  planSpreadsheetImport,
  sheetRecordChanges,
  suggestSheetMapping,
  validateSheetMapping,
  type SpreadsheetImportOptions,
} from "./spreadsheet-import.js";

const ORG = newOrganizationId();

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const field = (key: string, kind: string, more: Record<string, unknown> = {}) => ({
  key,
  label: key.charAt(0).toUpperCase() + key.slice(1),
  kind,
  required: false,
  repeatable: false,
  visibility: "staff",
  inherited: false,
  ...more,
});

const TEMPLATE: FieldTemplate = ok(
  validateTemplate({
    key: "thing",
    organizationId: ORG,
    label: "Thing",
    appliesTo: ["object", "event"],
    fields: [
      field("note", "text"),
      field("tags", "text", { repeatable: true }),
      field("size", "number"),
      field("topics", "controlled_term", { repeatable: true }),
      field("accession", "identifier", { identifierTypes: ["acc"] }),
      field("condition", "list", { options: [{ value: "g", label: "Good" }] }),
    ],
  }),
);

const type = (key: string, more: Partial<IdentifierType> = {}): IdentifierType => ({
  organizationId: ORG,
  key,
  label: key,
  uniqueness: "all_time",
  ...more,
});
const TYPES = [type("acc", { pattern: "####.###" }), type("old", { uniqueness: "none" })];

function plan(
  csv: string,
  mapping: Record<string, string>,
  more: Partial<SpreadsheetImportOptions> = {},
) {
  return planSpreadsheetImport(ok(parseCsv(csv)), {
    organizationId: ORG,
    template: TEMPLATE,
    kind: "object",
    mapping,
    numberTypes: TYPES,
    ...more,
  });
}

describe("a new record's own ID number", () => {
  const mapping = { Title: "title", No: T.number, Acc: "accession" };

  it("is told its kind by the cell, its format, or being the only kind without one", () => {
    const got = ok(
      plan("Title,No\nA,2026.001\nB,old: 77\nC,box-9\nD,nope: 1\nE,\n", {
        Title: "title",
        No: T.number,
      }),
    );
    expect(got.rows.map((r) => r.numbers)).toEqual([
      [{ type: "acc", value: "2026.001" }],
      [{ type: "old", value: "77" }],
      [{ type: "old", value: "box-9" }],
      undefined,
      undefined,
    ]);
    expect(got.rows[3]?.problems).toEqual([`"nope" isn't a kind of ID number here.`]);
    const unsure = ok(
      plan(
        "Title,No\nA,x\n",
        { Title: "title", No: T.number },
        { numberTypes: [type("one"), type("two")] },
      ),
    );
    expect(unsure.rows[0]?.problems[0]).toMatch(/could be more than one kind.*one: number/);
  });

  it("goes with the numbers its fields show, each once, its own first", () => {
    const got = ok(plan("Title,No,Acc\nA,old: 5,2026.002\nB,2026.003,2026.003\n", mapping));
    expect(got.rows.map((r) => r.numbers)).toEqual([
      [
        { type: "old", value: "5" },
        { type: "acc", value: "2026.002" },
      ],
      [{ type: "acc", value: "2026.003" }],
    ]);
  });

  it("refuses a number two rows have, or a record here has, unless its kind may repeat", () => {
    const got = ok(
      plan(
        "Title,No\nA,2026.001\nB,2026.001\nC,2026.009\nD,old: 1\nE,old: 1\n",
        { Title: "title", No: T.number },
        { numbersInUse: new Map([[identifierKey("2026.009"), "Invented bell"]]) },
      ),
    );
    expect(got.rows.map((r) => r.status)).toEqual([
      "create",
      "refused",
      "refused",
      "create",
      "create",
    ]);
    expect(got.rows[1]?.problems[0]).toMatch(/^Row 2 has the ID number "2026\.001" too/);
    expect(got.rows[2]?.problems[0]).toMatch(/already on a record here: Invented bell/);
  });
});

describe("files, boxes and folders", () => {
  it("reads file names between |, without folders, each once", () => {
    const got = ok(
      plan('Title,F\nA,"C:\\scans\\a.jpg | b.TIF | A.JPG | "\nB,\n', {
        Title: "title",
        F: T.files,
      }),
    );
    expect(got.rows.map((r) => r.files)).toEqual([["a.jpg", "b.TIF"], undefined]);
    const many = Array.from({ length: 51 }, (_, i) => `f${String(i)}.jpg`).join("|");
    const bad = ok(
      plan(`Title,F\nA,${many}\nB,${"x".repeat(256)}\n`, { Title: "title", F: T.files }),
    );
    expect(bad.rows.map((r) => r.status)).toEqual(["refused", "refused"]);
  });

  it("passes over a files column for a kind that takes none", () => {
    const got = ok(plan("Title,F\nA,a.jpg\n", { Title: "title", F: T.files }, { kind: "event" }));
    expect(got.rows[0]?.files).toBeUndefined();
    expect(got.skippedColumns[0]).toMatchObject({ column: "F" });
  });

  it("reads a box and folder by number or by kind and number, and refuses others", () => {
    const got = ok(
      plan(
        "Title,B,F\nA,12,3\nB,Oversize box 4,\nC,B,7A\nD,shelf by the door,\nE,1; Box 2,\nF,,\n",
        { Title: "title", B: T.box, F: T.folder },
      ),
    );
    expect(got.rows.map((r) => r.container)).toEqual([
      "Box 12; Folder 3",
      "Oversize box 4",
      "Box B; Folder 7A",
      undefined,
      undefined,
      undefined,
    ]);
    expect(got.rows.map((r) => r.status)).toEqual([
      "create",
      "create",
      "create",
      "refused",
      "refused",
      "create",
    ]);
  });
});

describe("the suggested columns", () => {
  it("finds the whole-record headings, and an update's ID number", () => {
    const header = ["Title", "ID number", "Files", "Box", "Folder"];
    expect(suggestSheetMapping(header, TEMPLATE)).toEqual({
      Title: "title",
      "ID number": T.number,
      Files: T.files,
      Box: T.box,
      Folder: T.folder,
    });
    expect(suggestSheetMapping(["Accession", "Note"], TEMPLATE)).toEqual({
      Accession: "accession",
      Note: "note",
    });
    expect(suggestSheetMapping(["Accession", "Note"], TEMPLATE, "update")).toEqual({
      Accession: T.number,
      Note: "note",
    });
  });
});

describe("planSheetUpdate", () => {
  const update = (csv: string, mapping: Record<string, string>, rows?: ReadonlySet<number>) =>
    planSheetUpdate(ok(parseCsv(csv)), { template: TEMPLATE, kind: "object", mapping }, rows);
  const mapping = { No: T.number, Note: "note", Title: "title" };

  it("needs an ID number column, not a title", () => {
    const refused = update("Note\nx\n", { Note: "note" });
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["number_required"]);
    expect(ok(update("No,Note\n1,x\n", { No: T.number, Note: "note" })).rows[0]).toMatchObject({
      row: 2,
      number: { value: "1" },
      title: "",
      fields: { note: "x" },
      problems: [],
    });
  });

  it("reads only the rows asked for, and still tells a record named twice", () => {
    const csv = "No,Note,Title\nA1,x,\na1,y,\n,z,\nB2,,New\n";
    const got = ok(update(csv, mapping, new Set([3, 4, 5])));
    expect(got.rows.map((r) => [r.row, r.problems])).toEqual([
      [3, ["Row 2 names the same record: keep one row for each."]],
      [4, ["The ID number is empty."]],
      [5, []],
    ]);
    expect(got.rows[2]?.fields).toEqual({});
  });
});

describe("sheetRecordChanges", () => {
  const record = {
    title: "Lantern",
    fields: {
      note: "Tin.",
      tags: ["a"],
      size: 3,
      topics: [{ label: "Lamps", uri: "http://example.org/lamps", vocabulary: "lcsh" }],
    },
  };

  it("lists each change in words, leaves empty cells alone and keeps a term already there", () => {
    const got = sheetRecordChanges(record, TEMPLATE, {
      title: "Tin lantern",
      fields: {
        note: "Tin.",
        tags: ["a", "b"],
        size: 4,
        topics: [{ label: "LAMPS" }, { label: "Light" }],
        condition: "g",
      },
    });
    expect(got.changes).toEqual([
      { field: "title", label: "Title", before: "Lantern", after: "Tin lantern" },
      { field: "tags", label: "Tags", before: "a", after: "a | b" },
      { field: "size", label: "Size", before: "3", after: "4" },
      { field: "topics", label: "Topics", before: "Lamps", after: "Lamps | Light" },
      { field: "condition", label: "Condition", before: "", after: "Good" },
    ]);
    expect(got.fields.topics).toEqual([record.fields.topics[0], { label: "Light" }]);
    expect(record.fields.tags).toEqual(["a"]);
  });

  it("changes nothing when the row says what the record already does", () => {
    const got = sheetRecordChanges(record, TEMPLATE, {
      title: "",
      fields: { note: "Tin.", topics: [{ label: "lamps" }] },
    });
    expect(got.changes).toEqual([]);
    expect(got.fields).toBe(record.fields);
    expect(got.title).toBe("Lantern");
  });
});

describe("saved columns", () => {
  const good = { mode: "create", kind: "object", columns: { Name: "title", Box: T.box } };

  it("takes headings and what they fill, and nothing else", () => {
    expect(ok(validateSheetMapping(good))).toEqual(good);
    expect(validateSheetMapping({ ...good, level: "file" }).ok).toBe(true);
    for (const bad of [
      null,
      { ...good, mode: "delete" },
      { ...good, kind: "agent" },
      { ...good, level: "shelf" },
      { ...good, extra: 1 },
      { ...good, columns: {} },
      { ...good, columns: { Name: "Not A Key" } },
      { ...good, columns: { Name: "title", Other: "title" } },
      { ...good, columns: { "  ": "title" } },
      { ...good, columns: { "a\u202eb": "title" } },
      { ...good, columns: { ["x".repeat(501)]: "title" } },
      { ...good, columns: ["title"] },
    ]) {
      expect(validateSheetMapping(bad).ok).toBe(false);
    }
  });

  it("fit the sheet's own headings and the fields the template still has", () => {
    expect(
      fitSheetMapping(
        { name: "title", Note: "note", Gone: "tags", Old: "no_longer" },
        ["NAME ", "note", "Old", "New"],
        TEMPLATE,
      ),
    ).toEqual({ mapping: { "NAME ": "title", note: "note" }, missing: ["Gone", "Old"] });
  });
});
