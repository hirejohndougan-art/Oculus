// Reading an Excel workbook for spreadsheet import (T-116 part): the first
// sheet's cells as CSV text, shared and inline strings, dates by their
// format in both date systems, a formula's cached value (never the
// formula), and refusals for what isn't a readable workbook. Every name
// here is invented.
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { writeZip } from "./update-zip.js";
import {
  XlsxError,
  looksLikeXlsx,
  readXlsxRows,
  serialDate,
  unescapeXml,
  xlsxToCsv,
} from "./xlsx-read.js";

const enc = (s: string) => new TextEncoder().encode(s);

function workbook(sheet: string, extra: { strings?: string; styles?: string; book?: string } = {}) {
  return writeZip([
    {
      name: "xl/workbook.xml",
      data: enc(
        extra.book ??
          `<?xml version="1.0"?><workbook xmlns:r="r"><sheets><sheet name="Records" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: enc(
        `<Relationships><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: enc(`<worksheet><sheetData>${sheet}</sheetData></worksheet>`),
    },
    {
      name: "xl/worksheets/sheet2.xml",
      data: enc(
        `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>wrong sheet</t></is></c></row></sheetData></worksheet>`,
      ),
    },
    ...(extra.strings === undefined
      ? []
      : [{ name: "xl/sharedStrings.xml", data: enc(extra.strings) }]),
    ...(extra.styles === undefined ? [] : [{ name: "xl/styles.xml", data: enc(extra.styles) }]),
  ]);
}

const STYLES = `<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="d&quot; de &quot;mmmm yyyy"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="22"/></cellXfs></styleSheet>`;

describe("xlsxToCsv", () => {
  it("reads the first sheet's strings, numbers, dates and booleans as CSV", () => {
    const strings = `<sst><si><t>Title</t></si><si><t>Date</t></si><si><r><t>Invented </t></r><r><t xml:space="preserve">letter, 1931</t></r><rPh><t>x</t></rPh></si><si><t>Count</t></si></sst>`;
    const sheet = [
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>3</v></c><c r="D1" t="inlineStr"><is><t>Kept</t></is></c></row>`,
      `<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" s="1"><v>11355</v></c><c r="C2"><v>12</v></c><c r="D2" t="b"><v>1</v></c></row>`,
      // A formula: its cached value only; a gap in the columns; a date in a custom format.
      `<row r="4"><c r="A4" t="str"><f>CONCAT("a","b")</f><v>Invented &amp; Co</v></c><c r="C4"><v>3.5</v></c><c r="B4" s="2"><v>45000</v></c></row>`,
      `<row r="5"/>`,
    ].join("");
    const csv = xlsxToCsv(workbook(sheet, { strings, styles: STYLES }));
    expect(csv.split("\r\n")).toEqual([
      "Title,Date,Count,Kept",
      '"Invented letter, 1931",1931-02-01,12,TRUE',
      ",,,",
      "Invented & Co,2023-03-15,3.5,",
    ]);
  });

  it("refuses what isn't a readable workbook", () => {
    const code = (bytes: Uint8Array) => {
      try {
        xlsxToCsv(bytes);
        return "read";
      } catch (error) {
        return error instanceof XlsxError ? error.code : "other";
      }
    };
    expect(code(enc("PK\u0003\u0004 not really"))).toBe("xlsx_unreadable");
    expect(code(writeZip([{ name: "a.txt", data: enc("x") }]))).toBe("xlsx_unreadable");
    expect(code(workbook(""))).toBe("xlsx_empty");
    expect(code(workbook("", { book: `<workbook><sheets></sheets></workbook>` }))).toBe(
      "xlsx_no_sheet",
    );
    // A document type declaration (entity expansion) refuses the file.
    expect(
      code(
        workbook(`<row r="1"><c r="A1" t="s"><v>0</v></c></row>`, {
          strings: `<!DOCTYPE x [<!ENTITY a "aaaa">]><sst><si><t>&a;</t></si></sst>`,
        }),
      ),
    ).toBe("xlsx_unreadable");
    // A part bigger than the cap is refused before it is inflated.
    const big = workbook(
      `<row r="1"><c r="A1" t="inlineStr"><is><t>${"x".repeat(5000)}</t></is></c></row>`,
    );
    try {
      readXlsxRows(big, { maxEntries: 100, maxPartBytes: 1000, maxRows: 10, maxColumns: 10 });
      expect.unreachable();
    } catch (error) {
      expect((error as XlsxError).code).toBe("xlsx_too_big");
    }
  });

  it("stops reading past the row and column caps", () => {
    const rows = Array.from(
      { length: 20 },
      (_, i) =>
        `<row r="${String(i + 1)}"><c r="A${String(i + 1)}"><v>${String(i)}</v></c><c r="Z${String(i + 1)}"><v>9</v></c></row>`,
    ).join("");
    const read = readXlsxRows(workbook(rows), {
      maxEntries: 100,
      maxPartBytes: 1_000_000,
      maxRows: 5,
      maxColumns: 3,
    });
    expect(read).toEqual([["0"], ["1"], ["2"], ["3"], ["4"]]);
  });

  it("knows a ZIP by its first bytes", () => {
    expect(looksLikeXlsx(workbook(""))).toBe(true);
    expect(looksLikeXlsx(enc("Title,Date\n"))).toBe(false);
    expect(deflateRawSync(enc("x")).length).toBeGreaterThan(0);
  });
});

describe("serialDate and unescapeXml", () => {
  it("turns serials into days in both date systems, with Excel's 1900 leap day", () => {
    expect(serialDate(1, "date")).toBe("1900-01-01");
    expect(serialDate(59, "date")).toBe("1900-02-28");
    expect(serialDate(61, "date")).toBe("1900-03-01");
    expect(serialDate(45000, "date")).toBe("2023-03-15");
    expect(serialDate(45000.5, "datetime")).toBe("2023-03-15T12:00:00");
    expect(serialDate(45000, "datetime")).toBe("2023-03-15");
    expect(serialDate(0.25, "time")).toBe("06:00:00");
    expect(serialDate(0, "date", true)).toBe("1904-01-01");
    expect(serialDate(-1, "date")).toBeUndefined();
  });

  it("decodes only the predefined entities and numeric references", () => {
    expect(unescapeXml("&lt;b&gt; &amp;amp; &#233; &#x2014; &nbsp; &#0;")).toBe(
      "<b> &amp; é — &nbsp; &#0;",
    );
  });
});
