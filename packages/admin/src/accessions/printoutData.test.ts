// The accession printouts' text (T-073c3a, D-165): the register's order and
// date range, its CSV (quoting, and cells a spreadsheet would run as a
// formula made inert), the file's name, and the letter Oculus starts from.
// Every donor and accession here is invented.
import { describe, expect, it } from "vitest";
import type { Accession, AccessionView } from "./model";
import {
  csvCell,
  deaccessionText,
  defaultLetter,
  deedText,
  localDay,
  paragraphs,
  receivedBetween,
  registerCsv,
  registerFileName,
  registerOrder,
  registerRow,
} from "./printoutData";

function acc(number: string, receivedOn: string, change: Partial<Accession> = {}): Accession {
  return {
    id: `id-${number}`,
    organizationId: "org",
    number: { type: "accession_number", value: number },
    sourceAgent: { recordId: "agent", label: "Invented Family" },
    receivedOn,
    method: "gift",
    materials: "Invented letters",
    deedStatus: "signed",
    records: [],
    ...change,
  };
}

const view = (a: Accession): AccessionView => ({
  accession: a,
  version: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

describe("the register's order and range", () => {
  it("puts the oldest first, then numbers in natural order on the same day", () => {
    const rows = [
      acc("2026.10", "2026-03-01"),
      acc("2025.1", "2025-12-31"),
      acc("2026.9", "2026-03-01"),
    ].map(view);
    expect(registerOrder(rows).map((a) => a.number.value)).toEqual(["2025.1", "2026.9", "2026.10"]);
  });

  it("keeps both end days, leaves an empty end open and ignores a malformed one", () => {
    const rows = [acc("1", "2026-01-01"), acc("2", "2026-02-01"), acc("3", "2026-03-01")];
    const numbers = (from: string, to: string) =>
      receivedBetween(rows, from, to).map((a) => a.number.value);
    expect(numbers("2026-01-01", "2026-02-01")).toEqual(["1", "2"]);
    expect(numbers("2026-02-01", "")).toEqual(["2", "3"]);
    expect(numbers("", "2026-01-31")).toEqual(["1"]);
    expect(numbers("Feb", "")).toEqual(["1", "2", "3"]);
  });

  it("says the deed in words, with the signing day when there is one", () => {
    expect(deedText(acc("1", "2026-01-01", { deedSignedOn: "2026-01-05" }))).toBe(
      "Signed 2026-01-05",
    );
    expect(deedText(acc("1", "2026-01-01", { deedStatus: "missing" }))).toBe("Deed missing");
    expect(deedText(acc("1", "2026-01-01", { deedStatus: "odd" }))).toBe("odd");
  });

  it("writes a row with the method in words and the number of records", () => {
    const row = registerRow(
      acc("2026.014", "2026-10-01", {
        method: "field_collection",
        records: [{ recordId: "r", label: "Invented kettle" }],
      }),
    );
    expect(row).toEqual([
      "2026.014",
      "2026-10-01",
      "Invented Family",
      "Field collection",
      "Invented letters",
      "Signed",
      "1",
      "",
    ]);
  });
});

describe("what was deaccessioned from an accession (S-634)", () => {
  const box = acc("2026.1", "2026-01-01", {
    records: [
      { recordId: "a", label: "Kettle" },
      { recordId: "b", label: "Cup" },
    ],
  });
  const left = (status: string, recordIds: string[], completedOn?: string) => ({
    number: "D-1",
    status,
    recordIds,
    ...(completedOn === undefined ? {} : { completedOn }),
  });

  it("names each completed one with its day, and says when one is only approved", () => {
    expect(deaccessionText(box, [left("completed", ["a", "z"], "2026-06-01")])).toBe(
      "D-1: 1 of 2, 2026-06-01",
    );
    expect(deaccessionText(box, [left("approved", ["a", "b"])])).toBe(
      "D-1: 2 of 2, approved, not yet carried out",
    );
    expect(registerCsv([box], [left("completed", ["a"], "2026-06-01")])).toContain(
      '"D-1: 1 of 2, 2026-06-01"',
    );
  });

  it("leaves out proposals, refusals and other accessions' records", () => {
    expect(
      deaccessionText(box, [
        left("proposed", ["a"]),
        left("rejected", ["a"]),
        left("cancelled", ["a"]),
        left("completed", ["z"]),
      ]),
    ).toBe("");
  });
});

describe("the register's CSV", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("Smith, Jo")).toBe('"Smith, Jo"');
    expect(csvCell('the "big" box')).toBe('"the ""big"" box"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
  });

  it("makes a cell that would run as a formula inert", () => {
    expect(csvCell('=HYPERLINK("http://example.test")')).toBe(
      '"\'=HYPERLINK(""http://example.test"")"',
    );
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tcmd")).toBe("'\tcmd");
    expect(csvCell("\rcmd")).toBe('"\'\rcmd"');
  });

  it("writes a header row and one line per accession, ending in CRLF", () => {
    const csv = registerCsv([
      acc("2026.1", "2026-01-01", {
        sourceAgent: { recordId: "a", label: "=cmd|' /C calc'!A0" },
      }),
    ]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(
      "Accession,Received,Donor or source,Method,Materials,Deed of gift,Records,Deaccessioned",
    );
    expect(lines[1]).toBe("2026.1,2026-01-01,'=cmd|' /C calc'!A0,Gift,Invented letters,Signed,0,");
    expect(lines[2]).toBe("");
  });

  it("names the file after the organization and the day, with nothing unsafe", () => {
    expect(registerFileName("Invented Historical Society", "2026-11-30")).toBe(
      "invented-historical-society-register-2026-11-30.csv",
    );
    expect(registerFileName("../../é//", "2026-11-30")).toBe("e-register-2026-11-30.csv");
    expect(registerFileName("***", "2026-11-30")).toBe("accession-register-2026-11-30.csv");
  });

  it("gives today in the reader's own calendar", () => {
    expect(localDay(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });
});

describe("the thank-you letter", () => {
  const base = {
    organizationName: "Invented Archive",
    signer: "Ada Invented",
    dateText: "30 November 2026",
    receivedText: "Oct 1, 2026",
  };

  it("starts from the accession and the donor's saved address", () => {
    const letter = defaultLetter({
      ...base,
      accession: acc("2026.014", "2026-10-01"),
      address: "1 Invented Lane\nInvented Town",
    });
    expect(letter.address).toBe("Invented Family\n1 Invented Lane\nInvented Town");
    expect(letter.salutation).toBe("Dear Invented Family,");
    expect(letter.body).toContain(
      "On behalf of Invented Archive, thank you for your generous gift of Invented letters, received on Oct 1, 2026.",
    );
    expect(letter.body).toContain("accession 2026.014");
    expect(letter.signer).toBe("Ada Invented");
    expect(letter.closing).toBe("With thanks,");
  });

  it("words other ways of arriving without calling them a gift", () => {
    const letter = defaultLetter({
      ...base,
      accession: acc("1", "2026-10-01", { method: "transfer", materials: "" }),
      address: undefined,
      receivedText: "",
    });
    expect(letter.address).toBe("Invented Family");
    expect(letter.body).toContain("thank you for entrusting us with the materials.");
    expect(letter.body).not.toContain("gift of");
    const bequest = defaultLetter({
      ...base,
      accession: acc("1", "2026-10-01", { method: "bequest" }),
      address: undefined,
    });
    expect(bequest.body).toContain("the bequest of Invented letters");
  });

  it("splits the letter into paragraphs at blank lines", () => {
    expect(paragraphs("One\nstill one\n\n  \nTwo\r\n\r\nThree\n\n")).toEqual([
      "One\nstill one",
      "Two",
      "Three",
    ]);
  });
});
