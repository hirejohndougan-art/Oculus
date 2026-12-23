// The guided import's parts of core (T-186): what columns may fill, the
// names to match, the person's answers for them, the preview, and which
// column a problem is in. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  newOrganizationId,
  validateTemplate,
  type FieldTemplate,
  type Validated,
} from "./index.js";
import { newRecordId } from "./record-id.js";
import {
  parseCsv,
  planSheetUpdate,
  planSpreadsheetImport,
  readSheetChoices,
  sheetColumns,
  sheetNames,
  sheetRowPreview,
  type SheetMatch,
  type SheetMatches,
} from "./spreadsheet-import.js";

const ORG = newOrganizationId();

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const field = (key: string, kind: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

const TEMPLATE: FieldTemplate = ok(
  validateTemplate({
    key: "thing",
    organizationId: ORG,
    label: "Thing",
    appliesTo: ["object"],
    fields: [
      field("when_made", "date", { label: "Date made" }),
      field("material", "list", {
        label: "Material",
        options: [
          { value: "tin", label: "Tin" },
          { value: "oak", label: "Oak" },
        ],
      }),
      field("maker", "record_link", { label: "Maker", recordKinds: ["agent"], repeatable: true }),
      field("subjects", "controlled_term", { label: "Subjects", repeatable: true }),
      field("genre", "controlled_term", { label: "Genre", vocabularies: ["lcgft"] }),
      field("where", "place", { label: "Place made" }),
      field("note", "text", { label: "Note", required: true }),
    ],
  }),
);

const table = (csv: string) => ok(parseCsv(csv));
const plan = (csv: string, mapping: Record<string, string>, matches: SheetMatches = {}) =>
  ok(
    planSpreadsheetImport(table(csv), {
      organizationId: ORG,
      template: TEMPLATE,
      kind: "object",
      mapping,
      matches,
    }),
  );

describe("sheetColumns (T-186)", () => {
  it("says what a heading fills, only suggests what comes close, and shows a few cells", () => {
    const columns = sheetColumns(
      table(
        "Name,Note,Date,Makers,Accession No,Colour,Place\nA,x,1910,Jane,1,red,\nB,x,1911,,2,red,\nC,y,1912,,3,blue,\nD,z,1913,,4,green,",
      ),
      TEMPLATE,
    );
    expect(columns).toEqual([
      { heading: "Name", samples: ["A", "B", "C"], guess: "title" },
      { heading: "Note", samples: ["x", "y", "z"], target: "note" },
      { heading: "Date", samples: ["1910", "1911", "1912"], guess: "when_made" },
      { heading: "Makers", samples: ["Jane"], guess: "maker" },
      { heading: "Accession No", samples: ["1", "2", "3"], guess: "record:number" },
      { heading: "Colour", samples: ["red", "blue", "green"] },
      { heading: "Place", samples: [], guess: "where" },
    ]);
  });

  it("never suggests one field for two columns, or one of two fields as close", () => {
    const columns = sheetColumns(table("Title,Date,Date of making it\nA,1,2"), TEMPLATE);
    expect(columns.filter((c) => c.guess === "when_made")).toHaveLength(1);
    // "Made" fits "Date made" and "Place made" alike.
    expect(sheetColumns(table("Title,Made\nA,1"), TEMPLATE)[1]?.guess).toBeUndefined();
  });
});

describe("names and the answers for them (T-186)", () => {
  const CSV =
    "Title,Maker,Subjects,Genre,Note\nA,Jane Doe | J. Roe,Houses,Maps,x\nB,jane  doe,houses,,x\nC,Two,,,x";
  const MAPPING = {
    Title: "title",
    Maker: "maker",
    Subjects: "subjects",
    Genre: "genre",
    Note: "note",
  };
  const jane = newRecordId();
  const matches: Record<string, ReadonlyMap<string, SheetMatch>> = {
    maker: new Map<string, SheetMatch>([
      ["jane doe", { value: { recordId: jane, label: "Jane Doe" } }],
      ["two", { ambiguous: true }],
    ]),
  };

  it("lists each different name with its rows and what becomes of it", () => {
    expect(sheetNames(table(CSV), TEMPLATE, MAPPING, matches)).toEqual([
      {
        field: "maker",
        name: "Jane Doe",
        rows: [2, 3],
        count: 2,
        state: "matched",
        value: { recordId: jane, label: "Jane Doe" },
      },
      { field: "maker", name: "J. Roe", rows: [2], count: 1, state: "none" },
      { field: "maker", name: "Two", rows: [4], count: 1, state: "several" },
      { field: "subjects", name: "Houses", rows: [2, 3], count: 2, state: "new" },
      { field: "genre", name: "Maps", rows: [2], count: 1, state: "none" },
    ]);
  });

  it("uses the person's answers: a record, a term, or leaving a name out", () => {
    const roe = newRecordId();
    const choices = ok(
      readSheetChoices(
        {
          maker: [
            ["J.  roe", { recordId: roe, label: "Roe, Jan" }],
            ["Two", null],
          ],
          genre: [["Maps", { label: "Maps", vocabulary: "lcgft" }]],
        },
        TEMPLATE,
      ),
    );
    const merged = {
      maker: new Map([...(matches.maker ?? []), ...(choices.maker ?? [])]),
      genre: choices.genre ?? new Map<string, SheetMatch>(),
    };
    const { rows } = plan(CSV, MAPPING, merged);
    expect(rows.map((r) => r.problems)).toEqual([[], [], []]);
    expect(rows[0]?.record?.fields).toMatchObject({
      maker: [{ recordId: jane }, { recordId: roe }],
      genre: { label: "Maps", vocabulary: "lcgft" },
    });
    // The only name in the cell was left out: the field stays empty.
    expect(rows[2]?.record?.fields).not.toHaveProperty("maker");
  });

  it("refuses answers of another shape, for another field, or too many", () => {
    for (const bad of [
      [],
      "x",
      { note: [["a", null]] },
      { nope: [["a", null]] },
      { maker: { a: null } },
      { maker: [["a"]] },
      { maker: [["", null]] },
      { maker: [["a", "b"]] },
      { maker: [["a", { recordId: 1 }]] },
      { maker: [["a", { label: "A", extra: "x" }]] },
      { maker: Array.from({ length: 1001 }, (_, i) => [`n${String(i)}`, null]) },
    ]) {
      expect(readSheetChoices(bad, TEMPLATE).ok).toBe(false);
    }
    expect(readSheetChoices({}, TEMPLATE)).toEqual({ ok: true, value: {} });
  });
});

describe("what the check shows (T-186)", () => {
  it("says which column each problem is in", () => {
    const { rows } = plan("What,Stuff,When\nA,brass,1910\n,oak,sometime", {
      What: "title",
      Stuff: "material",
      When: "when_made",
    });
    expect(rows[0]?.details).toEqual([
      { message: rows[0]?.problems[0], about: "material", column: "Stuff" },
    ]);
    expect(rows[1]?.details[0]).toEqual({
      message: "The title is empty.",
      about: "title",
      column: "What",
    });
    // A required field no column fills: no column to name.
    const missing = plan("What\nA", { What: "title" }).rows[0]?.details;
    expect(missing?.[0]?.about).toBe("note");
    expect(missing?.[0]).not.toHaveProperty("column");
    const update = ok(
      planSheetUpdate(table("No,Stuff\n,brass"), {
        template: TEMPLATE,
        kind: "object",
        mapping: { No: "record:number", Stuff: "material" },
      }),
    );
    expect(update.rows[0]?.details.map((d) => d.column)).toEqual(["No", "Stuff"]);
  });

  it("shows a new record as it will look, choices by their label, and no refused row", () => {
    const { rows } = plan("Title,Material,Note,Subjects\nA,tin,Dented.,Lamps | Oil\n,tin,x,", {
      Title: "title",
      Material: "material",
      Note: "note",
      Subjects: "subjects",
    });
    const [first, second] = rows.map((r) => sheetRowPreview(r, TEMPLATE));
    expect(first).toEqual({
      row: 2,
      title: "A",
      fields: [
        { field: "material", label: "Material", text: "Tin" },
        { field: "subjects", label: "Subjects", text: "Lamps | Oil" },
        { field: "note", label: "Note", text: "Dented." },
      ],
    });
    expect(second).toBeUndefined();
  });
});
