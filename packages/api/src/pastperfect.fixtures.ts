/**
 * A made-up PastPerfect export for the tests (S-554): every person, object
 * and amount here is invented. Tables as the program exports them (CSV and
 * tab-delimited) and one as its data folder holds it (.dbf with .fpt).
 */

/** A Visual FoxPro table's bytes, and its memo file's: `M` columns go to the memo. */
export function writeDbf(
  columns: readonly { readonly name: string; readonly type: string; readonly length: number }[],
  rows: readonly (readonly string[])[],
  deleted: readonly number[] = [],
): { readonly dbf: Buffer; readonly fpt: Buffer } {
  const headerSize = 32 + columns.length * 32 + 1;
  const rowSize = 1 + columns.reduce((n, c) => n + c.length, 0);
  const head = Buffer.alloc(headerSize);
  head[0] = 0x30;
  head.writeUInt32LE(rows.length, 4);
  head.writeUInt16LE(headerSize, 8);
  head.writeUInt16LE(rowSize, 10);
  head[29] = 0x03;
  let next = 1;
  columns.forEach((c, i) => {
    const at = 32 + i * 32;
    head.write(c.name, at, "latin1");
    head.write(c.type, at + 11, "latin1");
    head.writeUInt32LE(next, at + 12);
    head[at + 16] = c.length;
    next += c.length;
  });
  head[headerSize - 1] = 0x0d;
  const blocks: Buffer[] = [];
  let block = 8;
  const body = rows.map((cells, r) => {
    const row = Buffer.alloc(rowSize, 0x20);
    if (deleted.includes(r)) row[0] = 0x2a;
    let at = 1;
    columns.forEach((c, i) => {
      const text = cells[i] ?? "";
      if (c.type === "M") {
        row.writeInt32LE(0, at);
        if (text !== "") {
          const words = Buffer.from(text, "latin1");
          const memo = Buffer.alloc(Math.ceil((8 + words.length) / 64) * 64);
          memo.writeUInt32BE(1, 0);
          memo.writeUInt32BE(words.length, 4);
          words.copy(memo, 8);
          row.writeInt32LE(block, at);
          block += memo.length / 64;
          blocks.push(memo);
        }
      } else if (c.type === "I") row.writeInt32LE(Number(text || "0"), at);
      else if (c.type === "D") row.write(text.replace(/-/g, ""), at, "latin1");
      else row.write(text.slice(0, c.length), at, "latin1");
      at += c.length;
    });
    return row;
  });
  const fptHead = Buffer.alloc(512);
  fptHead.writeUInt32BE(block, 0);
  fptHead.writeUInt16BE(64, 6);
  return {
    dbf: Buffer.concat([head, ...body, Buffer.from([0x1a])]),
    fpt: Buffer.concat([fptHead, ...blocks]),
  };
}

const csv = (...rows: readonly (readonly string[])[]): string =>
  rows
    .map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","))
    .join("\r\n");

/** The made-up museum's files, by name. */
export function inventedPastPerfect(): Record<string, Buffer> {
  const objects = writeDbf(
    [
      { name: "OBJECTID", type: "C", length: 20 },
      { name: "OBJNAME", type: "C", length: 40 },
      { name: "TITLE", type: "C", length: 60 },
      { name: "DESCRIP", type: "M", length: 4 },
      { name: "DATE", type: "C", length: 30 },
      { name: "MATERIAL", type: "C", length: 40 },
      { name: "ACCESSNO", type: "C", length: 20 },
      { name: "HOMELOC", type: "C", length: 60 },
      { name: "CONDITION", type: "C", length: 20 },
      { name: "CONDDATE", type: "D", length: 8 },
      { name: "CONDNOTES", type: "M", length: 4 },
      { name: "CURVALMAX", type: "N", length: 12 },
      { name: "VALUEDATE", type: "D", length: 8 },
      { name: "APPRAISER", type: "C", length: 30 },
      { name: "POLICYNO", type: "C", length: 20 },
      { name: "IMAGEFILE", type: "C", length: 60 },
      { name: "UDF1", type: "C", length: 40 },
      { name: "WEBINCLUDE", type: "L", length: 1 },
      { name: "FLAGNOTES", type: "M", length: 4 },
      { name: "EXHIBITNO", type: "C", length: 10 },
    ],
    [
      [
        "2001.1.1",
        "Lantern",
        "Invented signal lantern",
        "Red globe.\r\nDented at the base.",
        "ca. 1910",
        "Tin; Glass",
        "2001.1",
        "Annex: Room 2: Shelf A",
        "Good",
        "2003-04-05",
        "Dusty.",
        "125.50",
        "2004-01-02",
        "Invented Appraisals",
        "POL-9",
        "001\\lantern.jpg",
        "Donor said it was “his uncle's”",
        "T",
        "Check the globe",
        "E1",
      ],
      [
        "2001.1.2",
        "Bell",
        "",
        "",
        "when the depot burned",
        "",
        "2001.1",
        "Annex: Room 2: Shelf B",
        "",
        "",
        "",
        "0",
        "",
        "",
        "",
        "",
        "",
        "F",
        "",
        "",
      ],
      [
        "2001.1.3",
        "Deleted thing",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ],
    ].map((r) => r.map((c) => c.replace(/[“”]/g, '"'))),
    [2],
  );
  return {
    "OBJECTS.DBF": objects.dbf,
    "OBJECTS.FPT": objects.fpt,
    "CONTACTS.csv": Buffer.from(
      csv(
        [
          "CONTACTID",
          "FIRSTNAME",
          "LASTNAME",
          "COMPANY",
          "ADDRESS1",
          "CITY",
          "STATE",
          "ZIP",
          "EMAIL",
          "PHONE",
          "SSN",
          "MEMTYPE",
          "JOINDATE",
          "EXPDATE",
          "TOTALGIVEN",
          "SPOUSE",
        ],
        [
          "11",
          "Ada",
          "Madeup",
          "",
          "1 Pretend St",
          "Nowhere",
          "TX",
          "77000",
          "ada@example.org",
          "555-0100",
          "123-45-6789",
          "Family",
          "03/01/2010",
          "02/28/2011",
          "75.00",
          "Bob",
        ],
        ["12", "", "", "Invented Railroad Club", "", "", "", "", "", "", "", "", "", "", "0", ""],
        [
          "13",
          "Cyd",
          "Madeup",
          "",
          "",
          "",
          "",
          "",
          "cyd@example.org",
          "",
          "",
          "Family",
          "",
          "",
          "",
          "",
        ],
      ),
    ),
    "ACCESSIONS.txt": Buffer.from(
      [
        ["ACCESSNO", "RECFROM", "RECDATE", "RECAS", "DESCRIP", "LEGAL"].join("\t"),
        [
          "2001.1",
          "Madeup, Ada",
          "05/12/2001",
          "Gift",
          "Two railroad things",
          "Old form signed",
        ].join("\t"),
        ["2002.5", "", "06/01/02", "Gift", "No readable day", ""].join("\t"),
      ].join("\r\n"),
      "latin1",
    ),
    "TEMPCUST.csv": Buffer.from(
      csv(
        ["RECEIPTNO", "RECFROM", "RECDATE", "REASON", "DESCRIP", "RETURNBY"],
        [
          "TC-7",
          "Dee Unlisted",
          "2005-02-03",
          "For identification",
          "An invented photograph",
          "2005-05-03",
        ],
      ),
    ),
    "DONATIONS.csv": Buffer.from(
      csv(
        ["CONTACTID", "DATE", "AMOUNT", "FUND", "PAYTYPE", "CHECKNO", "NOTES"],
        [
          "11",
          "2011-06-07",
          "$50.00",
          "Roof fund",
          "Check",
          "1042",
          "In memory of an invented aunt",
        ],
        ["99", "2011-06-08", "10", "", "Cash", "", ""],
      ),
    ),
    "EXHIBITS.csv": Buffer.from(
      csv(
        ["EXHIBITNO", "EXHTITLE", "EXHSTART", "EXHEND"],
        ["E1", "Invented railroad days", "2006-01-01", "2006-06-30"],
      ),
    ),
    "LOCHIST.csv": Buffer.from(
      csv(
        ["OBJECTID", "LOCATION", "LOCDATE", "NOTES"],
        ["2001.1.1", "Annex: Room 1", "2001-06-01", "On arrival"],
        ["2001.1.1", "Annex: Room 2: Shelf A", "2004-07-01", ""],
      ),
    ),
    "MYSTERY.csv": Buffer.from(csv(["A", "B"], ["1", "2"])),
  };
}

/** The upload's body and its head's length. */
export function pastPerfectBody(
  files: Readonly<Record<string, Buffer>>,
  choices: Readonly<Record<string, unknown>> = {},
): { readonly head: number; readonly body: Buffer } {
  const head = Buffer.from(
    JSON.stringify({
      files: Object.entries(files).map(([name, b]) => ({ name, size: b.length })),
      ...choices,
    }),
  );
  return { head: head.length, body: Buffer.concat([head, ...Object.values(files)]) };
}
