// Reading FoxPro tables (S-554): text, days, numbers, memos and yes or no; a
// deleted row left out; and a file that doesn't add up refused.
import { describe, expect, it } from "vitest";
import { DbfError, looksLikeDbf, readDbf } from "./dbf-read.js";
import { writeDbf } from "./pastperfect.fixtures.js";

const LIMITS = { maxRows: 5, maxColumns: 10, maxCellChars: 100, maxChars: 1000 };
const COLUMNS = [
  { name: "OBJECTID", type: "C", length: 12 },
  { name: "MADE", type: "D", length: 8 },
  { name: "VALUE", type: "N", length: 10 },
  { name: "NOTES", type: "M", length: 4 },
  { name: "SHOWN", type: "L", length: 1 },
  { name: "PPID", type: "I", length: 4 },
];

describe("readDbf", () => {
  it("reads every kind of column as text, and leaves out deleted rows", () => {
    const { dbf, fpt } = writeDbf(
      COLUMNS,
      [
        ["1.1", "1998-05-12", "12.50", "Caf\u00e9 chair\r\nOne leg short\u0007", "T", "-7"],
        ["1.2", "", "", "", "F", "0"],
        ["1.3", "", "", "Gone", "", ""],
        ["1.4", "", "", "x".repeat(70), "", "3"],
      ],
      [2],
    );
    expect(looksLikeDbf("Objects.DBF", dbf)).toBe(true);
    expect(looksLikeDbf("objects.csv", dbf)).toBe(false);
    expect(readDbf(dbf, LIMITS, fpt)).toEqual({
      header: ["OBJECTID", "MADE", "VALUE", "NOTES", "SHOWN", "PPID"],
      rows: [
        ["1.1", "1998-05-12", "12.50", "Caf\u00e9 chair\nOne leg short", "Yes", "-7"],
        ["1.2", "", "", "", "", "0"],
        ["1.4", "", "", "x".repeat(70), "", "3"],
      ],
      rowNumbers: [1, 2, 4],
      memoMissing: false,
    });
    expect(readDbf(dbf, LIMITS).memoMissing).toBe(true);
  });

  it("refuses a file that was cut short, isn't a table or is too big, in plain words", () => {
    const { dbf, fpt } = writeDbf(COLUMNS, [["1.1", "", "", "Words", "", ""]]);
    const codeOf = (work: () => unknown): string => {
      try {
        work();
      } catch (error) {
        if (error instanceof DbfError) return error.code;
        throw error;
      }
      return "read";
    };
    expect(codeOf(() => readDbf(dbf.subarray(0, dbf.length - 10), LIMITS, fpt))).toBe(
      "not_a_table",
    );
    expect(codeOf(() => readDbf(dbf, LIMITS, fpt.subarray(0, 515)))).toBe("not_a_table");
    expect(codeOf(() => readDbf(Buffer.alloc(200, 0x41), LIMITS))).toBe("not_a_table");
    expect(codeOf(() => readDbf(Buffer.alloc(3), LIMITS))).toBe("not_a_table");
    const many = writeDbf(
      COLUMNS,
      Array.from({ length: 6 }, () => ["1"]),
    );
    expect(codeOf(() => readDbf(many.dbf, LIMITS))).toBe("too_many_rows");
    const long = writeDbf(COLUMNS, [["1", "", "", "x".repeat(101)]]);
    expect(codeOf(() => readDbf(long.dbf, LIMITS, long.fpt))).toBe("cell_too_long");
    // Any byte wrong anywhere is read or refused, never a crash.
    for (let i = 0; i < 400; i++) {
      const broken = Buffer.from(dbf);
      const at = (i * 7919) % broken.length;
      broken[at] = (broken[at] ?? 0) ^ (1 + (i % 255));
      codeOf(() => readDbf(broken, LIMITS, fpt));
    }
  });

  it("reads a number whose damaged header asks for more digits than there are (S-1833)", () => {
    const { dbf } = writeDbf([{ name: "WEIGHT", type: "B", length: 8 }], [["1"], ["2"]]);
    dbf.writeDoubleLE(12.5, 32 + 32 + 1 + 1);
    dbf.writeDoubleLE(Number.NaN, 32 + 32 + 1 + 9 + 1);
    dbf[32 + 17] = 200;
    expect(readDbf(dbf, LIMITS).rows).toEqual([["12.5"], [""]]);
  });
});
