/**
 * Reads a FoxPro or dBase table (.dbf) and its memo file (.fpt) as text
 * (S-554): PastPerfect 5 keeps its data in these, so a museum can bring its
 * data folder without PastPerfect running anywhere.
 *
 * Only reads: no index, no code page file, no expression. Every length and
 * position comes from the file, so each is checked against the bytes there
 * are; a table that doesn't add up is refused in plain words. Rows marked
 * deleted are left out (PastPerfect hides them too). Text is Windows-1252
 * unless the header names another Windows code page Node can read.
 */

/** A file that can't be read as a table, in plain words. */
export class DbfError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface DbfLimits {
  readonly maxRows: number;
  readonly maxColumns: number;
  readonly maxCellChars: number;
  readonly maxChars: number;
}

export interface DbfTable {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** Each row's record number in the file, from 1. */
  readonly rowNumbers: readonly number[];
  /** True when the table has memo fields and no memo file was given. */
  readonly memoMissing: boolean;
}

/** The version bytes of the tables read: FoxPro 2, Visual FoxPro, dBase III. */
const VERSIONS: ReadonlySet<number> = new Set([0x02, 0x03, 0x30, 0x31, 0x32, 0x83, 0xf5]);
const CODE_PAGES: Readonly<Record<number, string>> = {
  0x03: "windows-1252",
  0x57: "windows-1252",
  0xc8: "windows-1250",
  0xc9: "windows-1251",
  0xca: "windows-1254",
  0xcb: "windows-1253",
};

export function looksLikeDbf(name: string, bytes: Uint8Array): boolean {
  return /\.dbf$/i.test(name) && bytes.length >= 33 && VERSIONS.has(bytes[0] ?? 0);
}

interface Column {
  readonly name: string;
  readonly type: string;
  readonly at: number;
  readonly length: number;
  readonly decimals: number;
  readonly binary: boolean;
}

/** The characters a cell may not hold (control ones, and those that reorder or hide text); a tab and line breaks stay. */
export const CONTROL =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g;

const clean = (text: string): string => text.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();

/** Days since 1899-12-30's Julian day as an ISO day, with a time when there is one. */
function julian(day: number, ms: number): string {
  if (day <= 0) return "";
  const at = new Date((day - 2_440_588) * 86_400_000 + ms);
  if (Number.isNaN(at.getTime())) return "";
  const iso = at.toISOString();
  return ms >= 1000 ? `${iso.slice(0, 10)} ${iso.slice(11, 19)}` : iso.slice(0, 10);
}

/** A double as its field shows it; a damaged header can ask for more digits than there are. */
const double = (value: number, decimals: number): string =>
  Number.isFinite(value) ? String(Number(value.toFixed(Math.min(decimals || 6, 20)))) : "";

export function readDbf(given: Uint8Array, limits: DbfLimits, memo?: Uint8Array): DbfTable {
  const bytes = Buffer.from(given.buffer, given.byteOffset, given.byteLength);
  const broken = (): never => {
    throw new DbfError(
      "not_a_table",
      "This isn't a data table Oculus can read, or it was cut short.",
    );
  };
  if (bytes.length < 33 || !VERSIONS.has(bytes[0] ?? 0)) broken();
  const count = bytes.readUInt32LE(4);
  const headerSize = bytes.readUInt16LE(8);
  const rowSize = bytes.readUInt16LE(10);
  if (headerSize < 33 || headerSize > bytes.length || rowSize < 2) broken();
  if (count > limits.maxRows * 4) {
    throw new DbfError("too_many_rows", `The table has more than ${String(limits.maxRows)} rows.`);
  }
  const decoder = new TextDecoder(CODE_PAGES[bytes[29] ?? 0] ?? "windows-1252");
  const columns: Column[] = [];
  let next = 1;
  for (let at = 32; at + 32 <= headerSize && bytes[at] !== 0x0d; at += 32) {
    const rawName = bytes.subarray(at, at + 11);
    const end = rawName.indexOf(0);
    const name = clean(decoder.decode(end === -1 ? rawName : rawName.subarray(0, end)));
    const type = String.fromCharCode(bytes[at + 11] ?? 0);
    const low = bytes[at + 16] ?? 0;
    const decimals = bytes[at + 17] ?? 0;
    // A long character field keeps its length's high byte where decimals go.
    const length = type === "C" ? low + decimals * 256 : low;
    const flags = bytes[at + 18] ?? 0;
    // The hidden column that says which cells are null.
    if ((flags & 1) === 0 && type !== "0") {
      if (name === "") broken();
      columns.push({ name, type, at: next, length, decimals, binary: (flags & 4) !== 0 });
    }
    next += length;
    if (columns.length > limits.maxColumns) {
      throw new DbfError(
        "too_many_columns",
        `The table has more than ${String(limits.maxColumns)} columns.`,
      );
    }
  }
  if (columns.length === 0 || next > rowSize) broken();
  if (new Set(columns.map((c) => c.name.toLowerCase())).size !== columns.length) broken();

  const memoBytes =
    memo === undefined ? undefined : Buffer.from(memo.buffer, memo.byteOffset, memo.byteLength);
  const blockSize =
    memoBytes !== undefined && memoBytes.length >= 8 ? memoBytes.readUInt16BE(6) : 0;
  let memoMissing = false;
  const memoText = (block: number): string => {
    if (block <= 0) return "";
    if (memoBytes === undefined) {
      memoMissing = true;
      return "";
    }
    const at = block * Math.max(blockSize, 1);
    if (at + 8 > memoBytes.length) return broken();
    const kind = memoBytes.readUInt32BE(at);
    const size = memoBytes.readUInt32BE(at + 4);
    if (at + 8 + size > memoBytes.length) return broken();
    // 1 is text; anything else is a picture or an object, never text.
    return kind === 1 ? clean(decoder.decode(memoBytes.subarray(at + 8, at + 8 + size))) : "";
  };

  const cell = (row: Buffer, c: Column): string => {
    const raw = row.subarray(c.at, c.at + c.length);
    switch (c.type) {
      case "D": {
        const m = /^(\d{4})(\d{2})(\d{2})$/.exec(raw.toString("latin1"));
        return m === null ? "" : `${m[1] ?? ""}-${m[2] ?? ""}-${m[3] ?? ""}`;
      }
      case "L":
        return /^[TtYy]$/.test(raw.toString("latin1")) ? "Yes" : "";
      case "I":
        return raw.length === 4 ? String(raw.readInt32LE(0)) : "";
      case "B":
        return raw.length === 8 ? double(raw.readDoubleLE(0), c.decimals) : "";
      case "Y":
        return raw.length === 8 ? String(Number(raw.readBigInt64LE(0)) / 10_000) : "";
      case "T":
        return raw.length === 8 ? julian(raw.readInt32LE(0), raw.readInt32LE(4)) : "";
      case "M": {
        if (raw.length === 4) return memoText(raw.readInt32LE(0));
        const block = Number(raw.toString("latin1").trim() || "0");
        return Number.isInteger(block) ? memoText(block) : "";
      }
      case "C":
      case "V":
        return c.binary ? "" : clean(decoder.decode(raw));
      case "N":
      case "F":
        return clean(raw.toString("latin1"));
      default:
        // G, P, W, Q: pictures and other bytes, never text.
        return "";
    }
  };

  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  let chars = 0;
  for (let i = 0; i < count; i++) {
    const at = headerSize + i * rowSize;
    if (at + rowSize > bytes.length) {
      // The end mark alone after the last whole row is fine; less is not.
      return broken();
    }
    if (bytes[at] === 0x2a) continue;
    const row = bytes.subarray(at, at + rowSize);
    const cells = columns.map((c) => cell(row, c));
    for (const text of cells) {
      chars += text.length;
      if (text.length > limits.maxCellChars) {
        throw new DbfError(
          "cell_too_long",
          `Row ${String(i + 1)} has a cell longer than ${String(limits.maxCellChars)} characters.`,
        );
      }
    }
    if (chars > limits.maxChars) {
      throw new DbfError("too_big", "The table holds more text than one import takes.");
    }
    if (rows.length >= limits.maxRows) {
      throw new DbfError(
        "too_many_rows",
        `The table has more than ${String(limits.maxRows)} rows.`,
      );
    }
    rows.push(cells);
    rowNumbers.push(i + 1);
  }
  return { header: columns.map((c) => c.name), rows, rowNumbers, memoMissing };
}
