// Reading PastPerfect's tables (S-554): which table is which, days and
// amounts, what fills which field, and that nothing is lost on the way.
// Every person and object is invented.
import { describe, expect, it } from "vitest";
import {
  guessPastPerfectKind,
  keyFrom,
  numberTypeFor,
  pastPerfectAmount,
  pastPerfectDay,
  planPastPerfectItems,
  readPastPerfect,
  sameContacts,
  type PastPerfectKind,
  type PastPerfectTable,
} from "./pastperfect.js";
import { newOrganizationId } from "./organizations.js";
import {
  DACS_ARCHIVAL_UNIT_PRESET,
  LIBRARY_BOOK_PRESET,
  SPECTRUM_OBJECT_PRESET,
  type TemplatePreset,
} from "./presets.js";
import type { FieldTemplate } from "./templates.js";
import type { IdentifierType } from "./identifiers.js";

const org = newOrganizationId();
const table = (
  name: string,
  header: readonly string[],
  ...rows: readonly (readonly string[])[]
): PastPerfectTable => ({ name, header, rows, rowNumbers: rows.map((_, i) => i + 2) });
const read = (kind: PastPerfectKind, t: PastPerfectTable, columns = {}) =>
  readPastPerfect([{ kind, table: t }], columns);
const template = (preset: TemplatePreset): FieldTemplate =>
  ({ ...preset, organizationId: org }) as FieldTemplate;
const types: IdentifierType[] = [
  { organizationId: org, key: "staff_no", label: "Staff number", uniqueness: "none" },
  { organizationId: org, key: "shown_no", label: "Number", uniqueness: "current", public: true },
];

describe("guessPastPerfectKind", () => {
  it("goes by the file's name, else by its headings, and never guesses past them", () => {
    expect(guessPastPerfectKind("data/OBJECTS.DBF", [])).toBe("objects");
    expect(guessPastPerfectKind("Temporary Custody.csv", [])).toBe("custody");
    expect(guessPastPerfectKind("Location History.txt", [])).toBe("locations");
    expect(guessPastPerfectKind("export1.csv", ["OBJECTID", "OBJNAME", "TITLE"])).toBe("objects");
    expect(guessPastPerfectKind("export2.csv", ["Object ID", "Call No", "Title"])).toBe("library");
    expect(guessPastPerfectKind("export3.csv", ["LASTNAME", "CITY"])).toBe("contacts");
    expect(guessPastPerfectKind("export4.csv", ["Colour", "Shape"])).toBeUndefined();
  });
});

describe("days and amounts", () => {
  it("reads the ways PastPerfect writes them, and never a two-digit year", () => {
    expect(pastPerfectDay("1998-05-12")).toBe("1998-05-12");
    expect(pastPerfectDay("5/2/1998")).toBe("1998-05-02");
    expect(pastPerfectDay("05/12/1998 10:00:00 AM")).toBe("1998-05-12");
    for (const text of ["05/12/98", "13/01/1998", "2/30/1998", "  /  /  ", "May 1998", ""]) {
      expect(pastPerfectDay(text), text).toBeUndefined();
    }
    expect(pastPerfectAmount("$1,250.5")).toBe("1250.50");
    for (const text of ["0", "0.00", "-5", "about 10", ""]) {
      expect(pastPerfectAmount(text), text).toBeUndefined();
    }
  });

  it("makes a level's or a fund's key from its name", () => {
    expect(keyFrom("Life Member (2 people)")).toBe("life_member_2_people");
    expect(keyFrom("100 Club")).toBe("club");
    expect(keyFrom("???")).toBe("pastperfect");
  });
});

describe("a catalog's rows", () => {
  const options = {
    organizationId: org,
    numberTypes: types,
    repository: "Invented Museum",
    kind: "object",
  } as const;

  it("fill the template's fields, and keep every other word in the staff notes", () => {
    const got = read(
      "objects",
      table(
        "objects.csv",
        [
          "OBJECTID",
          "OBJNAME",
          "DESCRIP",
          "DATE",
          "EARLYDATE",
          "HEIGHT",
          "WIDTH",
          "RECAS",
          "SUBJECTS",
          "UDF7",
          "FOUND",
          "CURVALMIN",
          "INSPREMIUM",
          "CONDITION",
          "ACCESSNO",
        ],
        [
          "7.1",
          "Chair",
          "Oak.",
          "circa 1890s?",
          "1890",
          "30",
          "0",
          "Donation",
          "Chairs\nOak; Homes",
          "A | B",
          ".F.",
          "0",
          "12",
          "Mended",
          "7",
        ],
      ),
    );
    const [item] = got.items;
    expect(item).toMatchObject({ key: "objects:2", number: "7.1", title: "Chair" });
    // Money without a value to file it under is said, never put in the notes.
    expect(item?.moneyLeft).toEqual([["INSPREMIUM", "12"]]);
    const planned = planPastPerfectItems(got.items, {
      ...options,
      template: template(SPECTRUM_OBJECT_PRESET),
    });
    if (!planned.ok) throw new Error(JSON.stringify(planned.issues));
    const [row] = planned.value.rows;
    expect(row?.problems).toEqual([]);
    const fields = row?.record?.fields as Record<string, unknown>;
    expect(row?.numbers).toEqual([{ type: "shown_no", value: "7.1" }]);
    expect(fields.dimensions).toEqual(["Height 30"]);
    expect(fields.acquisition_method).toBe("gift");
    expect(fields.subjects).toEqual([{ label: "Chairs" }, { label: "Oak" }, { label: "Homes" }]);
    const notes = String(fields.comments);
    for (const words of [
      "UDF7: A | B",
      "EARLYDATE: 1890",
      "circa 1890s?",
      "Received as: Donation",
      "CONDITION: Mended",
      "Accession number: 7",
    ]) {
      expect(notes).toContain(words);
    }
    expect(notes).not.toContain("INSPREMIUM");
    expect(notes).not.toContain("FOUND");
  });

  it("move a value its field can't hold to the notes, and fill what a template must have", () => {
    const got = read(
      "library",
      table(
        "library.csv",
        ["OBJECTID", "TITLE", "AUTHOR", "PUBDATE", "ISBN"],
        ["B1", "Invented railroads", "A. Nobody", "n.d.", "not an isbn"],
      ),
    );
    const book = planPastPerfectItems(got.items, {
      ...options,
      template: template(LIBRARY_BOOK_PRESET),
    });
    if (!book.ok) throw new Error(JSON.stringify(book.issues));
    expect(book.value.rows[0]?.problems).toEqual([]);
    const fields = book.value.rows[0]?.record?.fields as Record<string, unknown>;
    expect(fields.authors).toEqual(["A. Nobody"]);
    expect(fields.staff_notes).toContain("Date: n.d.");

    const papers = read(
      "archives",
      table("archives.csv", ["OBJECTID", "TITLE", "SCOPE"], ["A1", "Invented papers", ""]),
    );
    const unit = planPastPerfectItems(papers.items, {
      ...options,
      kind: "archival_unit",
      level: "collection",
      template: template(DACS_ARCHIVAL_UNIT_PRESET),
    });
    if (!unit.ok) throw new Error(JSON.stringify(unit.issues));
    expect(unit.value.rows[0]?.problems).toEqual([]);
    expect(unit.value.rows[0]?.record?.fields).toMatchObject({
      repository: "Invented Museum",
      date: "XXXX",
      extent: ["Not recorded in PastPerfect"],
      scope_and_content: "Invented papers",
    });
    expect(Object.keys(unit.value.filled).length).toBeGreaterThan(2);
  });

  it("go where the person sends a column, and need staff notes and a kind of number that fits", () => {
    const got = read(
      "objects",
      table(
        "objects.csv",
        ["OBJECTID", "OBJNAME", "UDF1", "MATERIAL"],
        ["1", "Bell", "Steam", "Brass"],
      ),
      { objects: { UDF1: "subjects", MATERIAL: "" } },
    );
    const spectrum = template(SPECTRUM_OBJECT_PRESET);
    const planned = planPastPerfectItems(got.items, { ...options, template: spectrum });
    if (!planned.ok) throw new Error(JSON.stringify(planned.issues));
    const fields = planned.value.rows[0]?.record?.fields as Record<string, unknown>;
    expect(fields.subjects).toEqual([{ label: "Steam" }]);

    const noNotes = { ...spectrum, fields: spectrum.fields.filter((f) => f.kind !== "long_text") };
    const refused = planPastPerfectItems(got.items, { ...options, template: noNotes });
    expect(refused.ok ? "" : refused.issues[0]?.code).toBe("no_staff_notes");
    const staffOnly = planPastPerfectItems(got.items, {
      ...options,
      numberTypes: types.slice(0, 1),
      template: spectrum,
    });
    expect(staffOnly.ok ? "" : staffOnly.issues[0]?.code).toBe("no_number_type");
  });

  it("tell a number's kind by its format first", () => {
    const formats: IdentifierType[] = [
      ...types,
      {
        organizationId: org,
        key: "dotted",
        label: "Dotted",
        uniqueness: "none",
        pattern: "####.###",
      },
    ];
    expect(numberTypeFor("2001.001", formats)).toBe("dotted");
    expect(numberTypeFor("B-1", formats)).toBe("staff_no");
    expect(numberTypeFor("B-1", formats, ["shown_no"])).toBe("shown_no");
  });
});

describe("contacts", () => {
  it("keep every word, never a card or social security number, and say who looks the same", () => {
    const got = read(
      "contacts",
      table(
        "contacts.csv",
        [
          "CONTACTID",
          "FIRSTNAME",
          "LASTNAME",
          "COMPANY",
          "EMAIL",
          "SSN",
          "CARDNO",
          "SPOUSE",
          "TOTALGIVEN",
        ],
        [
          "1",
          "Ada",
          "Madeup",
          "Invented Co",
          "a@example.org",
          "123456789",
          "4111111111111111",
          "Bob",
          "5",
        ],
        ["2", "ada", "Madeup", "", "A@example.org", "", "", "", ""],
        ["3", "", "", "Invented Club", "", "", "", "", ""],
      ),
    );
    expect(got.contacts.map((c) => [c.name, c.organization])).toEqual([
      ["Ada Madeup", false],
      ["ada Madeup", false],
      ["Invented Club", true],
    ]);
    expect(got.contacts[0]?.note).toBe("COMPANY: Invented Co\nSPOUSE: Bob");
    expect(JSON.stringify(got)).not.toMatch(/123456789|4111/);
    expect(got.columns.filter((c) => c.goes === "never").map((c) => c.column)).toEqual([
      "SSN",
      "CARDNO",
    ]);
    expect(sameContacts(got.contacts)).toEqual([{ rows: [2, 3], by: "name" }]);
  });
});

describe("what the registers take", () => {
  it("reads dues as a year of membership and the money for it", () => {
    const got = read(
      "dues",
      table(
        "dues.csv",
        ["CONTACTID", "MEMTYPE", "DUESDATE", "EXPDATE", "AMOUNT", "PAYTYPE"],
        ["1", "Family", "01/05/2020", "01/05/2021", "35", "Cash"],
      ),
    );
    expect(got.memberships).toMatchObject([
      { level: "Family", renewedOn: "2020-01-05", expiresOn: "2021-01-05" },
    ]);
    expect(got.gifts).toMatchObject([
      { receivedOn: "2020-01-05", amount: "35.00", method: "cash", fund: "Membership dues" },
    ]);
  });

  it("reads pledges, loans and what they name", () => {
    const got = readPastPerfect([
      {
        kind: "pledges",
        table: table(
          "pledges.csv",
          ["NAME", "PLEDGEDATE", "PLEDGEAMT", "PERIOD", "PAYMENTS", "PAID"],
          ["Ada Madeup", "2020-01-05", "120", "Monthly", "12", "T"],
        ),
      },
      {
        kind: "loans",
        table: table(
          "loans.csv",
          ["LOANNO", "BORROWER", "LOANDATE", "LOANDUE", "RETURNED"],
          ["L1", "Invented Club", "2020-01-05", "2020-02-05", "2020-02-01"],
        ),
      },
      { kind: "loan_items", table: table("loanitems.csv", ["LOANNO", "OBJECTID"], ["L1", "7.1"]) },
    ]);
    expect(got.pledges).toMatchObject([
      { amount: "120.00", schedule: "monthly", installments: 12, fulfilled: true },
    ]);
    expect(got.loans).toMatchObject([
      {
        number: "L1",
        to: { name: "Invented Club" },
        endOn: "2020-02-05",
        note: "Returned: 2020-02-01",
      },
    ]);
    expect(got.loanItems).toEqual([{ row: 2, number: "7.1", of: "L1" }]);
  });
});
