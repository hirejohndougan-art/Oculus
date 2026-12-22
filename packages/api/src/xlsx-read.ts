/**
 * Reading an Excel workbook (.xlsx) for spreadsheet import (T-116 part,
 * D-378): the first worksheet's cells as CSV text, which core's `parseCsv`
 * then reads and checks exactly as an uploaded CSV. Loaded on first use.
 *
 * **Nothing is evaluated.** A formula's cached value (what Excel last
 * showed) is taken, never the formula; a workbook saved without cached
 * values gives empty cells there. Text is text; numbers stay as written;
 * a number shown with a date format becomes `YYYY-MM-DD` (with the time
 * when the format shows one), from the 1900 or 1904 date system the
 * workbook names; TRUE and FALSE stay words.
 *
 * **Strict and small.** The ZIP is read from its central directory: no
 * ZIP64, no encryption, only stored or deflated entries, each entry's size
 * capped before inflating (inflating stops at the cap) and its CRC-32
 * checked. Only the five parts needed are read (workbook, its relations,
 * shared strings, styles, the first sheet). XML is read by pattern, never
 * by a general parser: a document type declaration (where entity
 * expansion lives) refuses the file, and only the five predefined entities
 * and numeric character references are decoded. Every failure is an
 * `XlsxError` with a code and a plain message naming no file content.
 */
import { crc32, inflateRawSync } from "node:zlib";

/** Why a workbook was refused. */
export class XlsxError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "XlsxError";
  }
}

export interface XlsxLimits {
  /** Entries in the ZIP's directory. */
  readonly maxEntries: number;
  /** Bytes of one part once unpacked. */
  readonly maxPartBytes: number;
  /** Rows read from the sheet (more are left for core to count as too many). */
  readonly maxRows: number;
  /** Columns read from the sheet. */
  readonly maxColumns: number;
}

export const XLSX_LIMITS: XlsxLimits = Object.freeze({
  maxEntries: 10_000,
  maxPartBytes: 48 * 1024 * 1024,
  maxRows: 5_002,
  maxColumns: 200,
});

/** Whether the bytes start as a ZIP file does (an .xlsx is one). */
export function looksLikeXlsx(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

interface Entry {
  readonly method: number;
  readonly crc: number;
  readonly compressed: number;
  readonly size: number;
  readonly offset: number;
}

const BAD_ZIP = () =>
  new XlsxError(
    "xlsx_unreadable",
    "The file isn't a workbook Oculus can read: save it again as .xlsx or CSV.",
  );

function directory(buf: Buffer, limits: XlsxLimits): Map<string, Entry> {
  // The end-of-central-directory record, at most 64 KiB of comment from the end.
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw BAD_ZIP();
  const count = buf.readUInt16LE(end + 10);
  const size = buf.readUInt32LE(end + 12);
  const start = buf.readUInt32LE(end + 16);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) throw BAD_ZIP();
  if (count > limits.maxEntries || start + size > end) throw BAD_ZIP();
  const entries = new Map<string, Entry>();
  let at = start;
  for (let n = 0; n < count; n += 1) {
    if (at + 46 > end || buf.readUInt32LE(at) !== 0x02014b50) throw BAD_ZIP();
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const compressed = buf.readUInt32LE(at + 20);
    const uncompressed = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28);
    const extraLength = buf.readUInt16LE(at + 30);
    const commentLength = buf.readUInt16LE(at + 32);
    const offset = buf.readUInt32LE(at + 42);
    if (at + 46 + nameLength > end) throw BAD_ZIP();
    const name = buf.toString("utf8", at + 46, at + 46 + nameLength);
    if ((flags & 1) !== 0) {
      throw new XlsxError(
        "xlsx_encrypted",
        "The workbook is protected with a password: save an unprotected copy.",
      );
    }
    entries.set(name.replace(/^\//u, ""), { method, crc, compressed, size: uncompressed, offset });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function part(
  buf: Buffer,
  entries: Map<string, Entry>,
  name: string,
  limits: XlsxLimits,
): string | undefined {
  const e = entries.get(name);
  if (e === undefined) return undefined;
  if (e.size > limits.maxPartBytes) {
    throw new XlsxError(
      "xlsx_too_big",
      "The workbook is too large to import: split it, or save it as CSV.",
    );
  }
  const at = e.offset;
  if (at + 30 > buf.length || buf.readUInt32LE(at) !== 0x04034b50) throw BAD_ZIP();
  const data = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
  if (data + e.compressed > buf.length) throw BAD_ZIP();
  const raw = buf.subarray(data, data + e.compressed);
  let out: Buffer;
  if (e.method === 0) out = Buffer.from(raw);
  else if (e.method === 8) {
    try {
      out = inflateRawSync(raw, { maxOutputLength: Math.max(1, e.size) });
    } catch {
      throw BAD_ZIP();
    }
  } else throw BAD_ZIP();
  if (out.length !== e.size || crc32(out) !== e.crc) throw BAD_ZIP();
  const text = out.toString("utf8");
  if (/<!DOCTYPE/iu.test(text)) throw BAD_ZIP();
  return text;
}

/** The five predefined entities and numeric references; anything else stays as written. */
export function unescapeXml(text: string): string {
  return text.replace(
    /&(lt|gt|amp|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});/gu,
    (all, name: string) => {
      switch (name) {
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "amp":
          return "&";
        case "quot":
          return '"';
        case "apos":
          return "'";
        default: {
          const code = name.startsWith("#x")
            ? parseInt(name.slice(2), 16)
            : parseInt(name.slice(1), 10);
          return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
            ? String.fromCodePoint(code)
            : all;
        }
      }
    },
  );
}

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "u").exec(tag);
  return m === null ? undefined : unescapeXml(m[1] ?? m[2] ?? "");
}

/** All `<t>` text inside a fragment, phonetic runs left out. */
function texts(fragment: string): string {
  const plain = fragment.replace(/<rPh\b[\s\S]*?<\/rPh>/gu, "");
  let out = "";
  for (const m of plain.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu))
    out += unescapeXml(m[1] ?? "");
  return out;
}

function sharedStrings(xml: string | undefined): string[] {
  if (xml === undefined) return [];
  const out: string[] = [];
  for (const m of xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\s*\/>/gu))
    out.push(texts(m[1] ?? ""));
  return out;
}

const BUILT_IN_DATES = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);
const BUILT_IN_TIMES = new Set([18, 19, 20, 21, 45, 46, 47]);

/** For each cell style, whether it shows a date, a date and time, or neither. */
function dateStyles(xml: string | undefined): ("date" | "datetime" | "time" | null)[] {
  if (xml === undefined) return [];
  const custom = new Map<number, string>();
  for (const m of xml.matchAll(/<numFmt\b[^>]*>/gu)) {
    const id = Number(attr(m[0], "numFmtId"));
    const code = attr(m[0], "formatCode");
    if (Number.isInteger(id) && code !== undefined) custom.set(id, code);
  }
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/u.exec(xml)?.[1] ?? "";
  const out: ("date" | "datetime" | "time" | null)[] = [];
  for (const m of xfs.matchAll(/<xf\b[^>]*>/gu)) {
    const id = Number(attr(m[0], "numFmtId") ?? "0");
    if (BUILT_IN_DATES.has(id)) out.push(id === 22 ? "datetime" : "date");
    else if (BUILT_IN_TIMES.has(id)) out.push("time");
    else {
      const code = (custom.get(id) ?? "")
        .replace(/"[^"]*"/gu, "")
        .replace(/\[[^\]]*\]/gu, "")
        .replace(/\\./gu, "")
        .toLowerCase();
      const day = /[dy]/u.test(code) || /m{3,}/u.test(code);
      const time = /[hs]/u.test(code);
      out.push(day && time ? "datetime" : day ? "date" : time ? "time" : null);
    }
  }
  return out;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** A date serial as `YYYY-MM-DD` (and `Thh:mm:ss` when asked), or undefined when it isn't one. */
export function serialDate(
  serial: number,
  show: "date" | "datetime" | "time",
  date1904 = false,
): string | undefined {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2_958_465) return undefined;
  const days = Math.floor(serial);
  // 1900 system: day 1 is 1900-01-01 and Excel counts a 29 February 1900 that never was.
  const base = date1904
    ? Date.UTC(1904, 0, 1)
    : days < 61
      ? Date.UTC(1899, 11, 31)
      : Date.UTC(1899, 11, 30);
  const seconds = Math.round((serial - days) * 86_400);
  const at = new Date(base + days * 86_400_000 + seconds * 1000);
  const day = `${pad(at.getUTCFullYear(), 4)}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
  const time = `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}`;
  if (show === "time") return days === 0 ? time : `${day}T${time}`;
  if (show === "datetime" && seconds > 0) return `${day}T${time}`;
  return day;
}

function columnIndex(ref: string | undefined): number | undefined {
  const letters = ref === undefined ? undefined : /^([A-Z]{1,3})\d*$/u.exec(ref)?.[1];
  if (letters === undefined) return undefined;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function csvCell(value: string): string {
  return /[",;\t\r\n]/u.test(value) || /^\s|\s$/u.test(value)
    ? `"${value.replace(/"/gu, '""')}"`
    : value;
}

/** The rows of the first worksheet, each a list of cell texts. */
export function readXlsxRows(bytes: Uint8Array, limits: XlsxLimits = XLSX_LIMITS): string[][] {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = directory(buf, limits);
  const workbook = part(buf, entries, "xl/workbook.xml", limits);
  const rels = part(buf, entries, "xl/_rels/workbook.xml.rels", limits);
  if (workbook === undefined || rels === undefined) throw BAD_ZIP();
  const first = /<sheet\b[^>]*>/u.exec(workbook)?.[0];
  const relId = first === undefined ? undefined : attr(first, "r:id");
  if (relId === undefined) {
    throw new XlsxError("xlsx_no_sheet", "The workbook has no worksheet to import.");
  }
  let target: string | undefined;
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/gu)) {
    if (attr(m[0], "Id") === relId) target = attr(m[0], "Target");
  }
  if (target === undefined) throw BAD_ZIP();
  const sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//u, "")}`;
  const sheet = part(buf, entries, sheetPath, limits);
  if (sheet === undefined) throw BAD_ZIP();
  const strings = sharedStrings(part(buf, entries, "xl/sharedStrings.xml", limits));
  const styles = dateStyles(part(buf, entries, "xl/styles.xml", limits));
  const date1904 = /<workbookPr\b[^>]*\sdate1904\s*=\s*["'](1|true)["']/u.test(workbook);
  const data = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/u.exec(sheet)?.[1] ?? "";
  const rows: string[][] = [];
  for (const rowMatch of data.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/gu)) {
    const declared = Number(attr(rowMatch[0], "r"));
    const index = Number.isInteger(declared) && declared >= 1 ? declared - 1 : rows.length;
    if (index >= limits.maxRows) break;
    while (rows.length < index) rows.push([]);
    const cells: string[] = [];
    let next = 0;
    for (const c of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gu)) {
      const head = `<c${c[1] ?? ""}>`;
      const col = columnIndex(attr(head, "r")) ?? next;
      next = col + 1;
      if (col >= limits.maxColumns) continue;
      const body = c[2] ?? "";
      const type = attr(head, "t") ?? "n";
      const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/u.exec(body)?.[1];
      let value = "";
      if (type === "s") {
        const i = Number(v);
        value = Number.isInteger(i) && i >= 0 ? (strings[i] ?? "") : "";
      } else if (type === "inlineStr")
        value = texts(/<is\b[^>]*>([\s\S]*?)<\/is>/u.exec(body)?.[1] ?? "");
      else if (type === "b") value = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
      else if (v !== undefined) {
        value = unescapeXml(v);
        const style = Number(attr(head, "s") ?? "0");
        const show = styles[style] ?? null;
        if (type === "n" && show !== null)
          value = serialDate(Number(value), show, date1904) ?? value;
      }
      while (cells.length < col) cells.push("");
      cells[col] = value;
    }
    rows[index] = cells;
  }
  // Trailing empty rows dropped (Excel often writes formatted but empty ones).
  while (rows.length > 0 && (rows.at(-1) ?? []).every((x) => x === "")) rows.pop();
  return rows;
}

/** The first worksheet as CSV text for core's `parseCsv`; throws `XlsxError`. */
export function xlsxToCsv(bytes: Uint8Array, limits: XlsxLimits = XLSX_LIMITS): string {
  const rows = readXlsxRows(bytes, limits);
  if (rows.length === 0) {
    throw new XlsxError("xlsx_empty", "The workbook's first sheet is empty.");
  }
  const width = Math.max(...rows.map((r) => r.length));
  return rows
    .map((r) => Array.from({ length: width }, (_, i) => csvCell(r[i] ?? "")).join(","))
    .join("\r\n");
}
