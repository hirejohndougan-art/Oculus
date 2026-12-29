// A library catalogue for books (T-149, D-472): ISBNs checked and kept as
// ISBN-13, and a MARC record copied into the library-book template. The
// records here are invented.
import { describe, expect, it } from "vitest";
import {
  bookCallNumber,
  bookFromMarc,
  callNumberLines,
  isbn13To10,
  normalizeIsbn,
  planBookImport,
} from "./library-books.js";
import { readMarcRecords } from "./marc-read.js";
import { writeMarc21 } from "./marc-export.js";
import { LIBRARY_BOOK_PRESET, templateFromPreset } from "./presets.js";
import { newOrganizationId } from "./organizations.js";
import type { MarcDataField, MarcRecord } from "./marc-export.js";

const field = (tag: string, subfields: [string, string][], ind2 = " "): MarcDataField => ({
  tag,
  ind1: " ",
  ind2,
  subfields: subfields.map(([code, value]) => ({ code, value })),
});

const sample: MarcRecord = {
  leader: "00000nam a2200000 i 4500",
  controlFields: [{ tag: "008", value: "981012s1998    txua     b    001 0 eng d" }],
  dataFields: [
    field("020", [["a", "0-306-40615-2 (hardcover)"]]),
    field("020", [["a", "0306406153"]]),
    field("050", [
      ["a", "F394.G2"],
      ["b", "S65 1998"],
    ]),
    field("082", [["a", "976.4/139"]]),
    field("100", [["a", "Invented, Ada,"]]),
    field("245", [
      ["a", "A history of an invented town :"],
      ["b", "the first hundred years /"],
      ["c", "Ada Invented."],
    ]),
    field("250", [["a", "2nd ed."]]),
    field(
      "264",
      [
        ["a", "Invented City :"],
        ["b", "Invented Press,"],
        ["c", "1998."],
      ],
      "1",
    ),
    field("300", [
      ["a", "xii, 340 pages :"],
      ["c", "24 cm"],
    ]),
    field("490", [["a", "Invented local histories ;"]]),
    field("650", [
      ["a", "Railroads"],
      ["z", "Texas"],
      ["x", "History."],
    ]),
    field("700", [["a", "Invented, Bob,"]]),
    field("520", [["a", "How an invented town grew."]]),
  ],
};

describe("library books (T-149)", () => {
  it("checks ISBNs and keeps them as ISBN-13", () => {
    expect(normalizeIsbn("0-306-40615-2")).toBe("9780306406157");
    expect(normalizeIsbn("978-0-306-40615-7")).toBe("9780306406157");
    expect(normalizeIsbn("080442957X")).toBe("9780804429573");
    expect(normalizeIsbn("0-306-40615-3")).toBeUndefined();
    expect(normalizeIsbn("9780306406158")).toBeUndefined();
    expect(normalizeIsbn("X306406152")).toBeUndefined();
    expect(normalizeIsbn("1234567890123")).toBeUndefined();
    expect(normalizeIsbn(9780306406157)).toBeUndefined();
    expect(isbn13To10("9780306406157")).toBe("0306406152");
    expect(isbn13To10("9780804429573")).toBe("080442957X");
    expect(isbn13To10("9791234567896")).toBeUndefined();
  });

  it("copies a MARC record into the library-book fields, cleaning ISBD punctuation", () => {
    const book = bookFromMarc(sample);
    expect(book?.title).toBe("A history of an invented town");
    expect(book?.fields).toEqual({
      subtitle: "the first hundred years",
      statement_of_responsibility: "Ada Invented.",
      authors: ["Invented, Ada", "Invented, Bob"],
      edition: "2nd ed.",
      publication_place: "Invented City",
      publisher: "Invented Press",
      publication_date: "1998",
      pages: "xii, 340 pages ; 24 cm",
      series: ["Invented local histories"],
      isbn: ["9780306406157"],
      lc_call_number: "F394.G2 S65 1998",
      dewey_number: "976.4139",
      subjects: ["Railroads -- Texas -- History"],
      language: "eng",
      summary: "How an invented town grew.",
    });
    expect(book?.badIsbns).toEqual(["0306406153"]);
  });

  it("gives fields the template has, and nothing for a record with no title", () => {
    const book = bookFromMarc(sample);
    const keys = new Set(LIBRARY_BOOK_PRESET.fields.map((f) => f.key));
    for (const key of Object.keys(book?.fields ?? {})) expect(keys.has(key), key).toBe(true);
    expect(templateFromPreset(LIBRARY_BOOK_PRESET, newOrganizationId()).ok).toBe(true);
    expect(bookFromMarc({ ...sample, dataFields: [] })).toBeUndefined();
  });
});

describe("readMarcRecords and planBookImport (T-149c)", () => {
  const xml = (...titles: (string | undefined)[]) =>
    new TextEncoder().encode(
      `<collection xmlns="http://www.loc.gov/MARC21/slim">${titles
        .map(
          (t) =>
            `<record><leader>00000nam a2200000 a 4500</leader>${
              t === undefined
                ? ""
                : `<datafield tag="245" ind1="1" ind2="0"><subfield code="a">${t}</subfield></datafield>`
            }<datafield tag="650" ind1=" " ind2="0"><subfield code="a">Invented subject</subfield></datafield></record>`,
        )
        .join("")}</collection>`,
    );

  it("reads every record of a MARCXML collection, each on its own", () => {
    const read = readMarcRecords(xml("One", undefined, "Three"));
    expect(read.ok && read.value.length).toBe(3);
    const plan = planBookImport(read.ok ? read.value : [], {
      fields: [{ key: "subjects", repeatable: true }],
    });
    expect(plan.map((r) => [r.record, r.status, r.title])).toEqual([
      [1, "create", "One"],
      [2, "refused", undefined],
      [3, "create", "Three"],
    ]);
    expect(plan[0]?.fields).toEqual({ subjects: ["Invented subject"] });
  });

  it("names the values a template has no field for, and joins a list into a single field", () => {
    const read = readMarcRecords(xml("One"));
    const plan = planBookImport(read.ok ? read.value : [], {
      fields: [{ key: "authors", repeatable: false }],
    });
    expect(plan[0]?.problems).toEqual([
      "The template has no field for: subjects. Those values are left out.",
    ]);
  });

  it("reads ISO 2709 records one after another, and stops at one whose length can't be read", () => {
    const one = writeMarc21({
      leader: "00000nam a2200000 a 4500",
      controlFields: [],
      dataFields: [{ tag: "245", ind1: "1", ind2: "0", subfields: [{ code: "a", value: "Bin" }] }],
    });
    if (!one.ok) throw new Error("write");
    const two = new Uint8Array([
      ...one.value,
      0x0a,
      ...one.value,
      ...new TextEncoder().encode("xx"),
    ]);
    const read = readMarcRecords(two);
    expect(read.ok && read.value.map((r) => r.ok)).toEqual([true, true, false]);
    expect(readMarcRecords(new Uint8Array()).ok).toBe(false);
  });
});

describe("call numbers on spine labels (T-149d)", () => {
  it("splits an LC number into class letters, number, cutters and the rest", () => {
    expect(callNumberLines("F394.G2 S65 1998", "lc")).toEqual(["F", "394", ".G2", "S65", "1998"]);
    expect(callNumberLines("QA76.73.J38 B4 2005", "lc")).toEqual([
      "QA",
      "76.73",
      ".J38",
      "B4",
      "2005",
    ]);
    expect(callNumberLines("PS3545.I345G2", "lc")).toEqual(["PS", "3545", ".I345", "G2"]);
  });

  it("splits Dewey and local numbers at their spaces, and keeps at most six lines", () => {
    expect(callNumberLines("976.4139 SMI", "dewey")).toEqual(["976.4139", "SMI"]);
    expect(callNumberLines(" Ref  TX  1  2  3  4  5 ", "local")).toEqual([
      "Ref",
      "TX",
      "1",
      "2",
      "3",
      "4 5",
    ]);
    expect(callNumberLines("", "lc")).toEqual([]);
    expect(callNumberLines(undefined, "lc")).toEqual([]);
    // An LC-looking value that isn't one is split at its spaces.
    expect(callNumberLines("Local 12", "lc")).toEqual(["Local", "12"]);
  });

  it("takes the local number first, then LC, then Dewey", () => {
    expect(bookCallNumber({ lc_call_number: "F394", dewey_number: "976" })).toEqual({
      value: "F394",
      scheme: "lc",
    });
    expect(bookCallNumber({ local_call_number: ["", "Ref 1"], lc_call_number: "F394" })).toEqual({
      value: "Ref 1",
      scheme: "local",
    });
    expect(bookCallNumber({ dewey_number: " 976.4 " })).toEqual({
      value: "976.4",
      scheme: "dewey",
    });
    expect(bookCallNumber({})).toBeUndefined();
  });
});

describe("what a book's record says (S-1817)", () => {
  const withField = (f: MarcDataField): MarcRecord => ({
    ...sample,
    dataFields: [...sample.dataFields.filter((x) => x.tag !== f.tag), f],
  });

  it("keeps a person's dates and an organization's branch inside the heading", () => {
    const subjects = (f: MarcDataField) => bookFromMarc(withField(f))?.fields.subjects;
    expect(
      subjects(
        field("600", [
          ["a", "Invented, Ada,"],
          ["d", "1900-1950"],
          ["v", "Biography."],
        ]),
      ),
    ).toContain("Invented, Ada, 1900-1950 -- Biography");
    expect(
      subjects(
        field("610", [
          ["a", "Invented City."],
          ["b", "Fire Department"],
          ["x", "History."],
        ]),
      ),
    ).toContain("Invented City. Fire Department -- History");
  });

  it("says when a date it can't read is left out", () => {
    const [row] = planBookImport(
      [
        {
          ok: true,
          value: withField(
            field(
              "264",
              [
                ["b", "Invented Press,"],
                ["c", "[between 1920 and 1925?]"],
              ],
              "1",
            ),
          ),
        },
      ],
      { fields: [{ key: "publisher", repeatable: false }] },
    );
    expect(row?.fields).not.toHaveProperty("publication_date");
    expect(row?.problems.join(" ")).toContain("between 1920 and 1925?");
  });
});
