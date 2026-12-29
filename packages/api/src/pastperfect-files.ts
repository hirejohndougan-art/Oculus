/**
 * The files of a PastPerfect import (S-554), from one upload to tables: the
 * exported CSV, tab-delimited or Excel (.xlsx) files, or the data folder's
 * .dbf tables, each with its .fpt memo file beside it.
 *
 * The upload is a short JSON head (`&head=N` says how many bytes), then the
 * files' bytes one after another in the order the head lists them. A file
 * that can't be read is said, with why, and the others are read.
 */
import { createHash } from "node:crypto";
import {
  PASTPERFECT_CATALOGS,
  PASTPERFECT_LIMITS,
  guessPastPerfectKind,
  isInKindTable,
  isPastPerfectKind,
  type PastPerfectCatalog,
  type PastPerfectKind,
  type PastPerfectTable,
} from "@oculus/core/pastperfect";
import { parseCsv } from "@oculus/core/spreadsheet-import";
import { ARCHIVAL_LEVELS, isTemplateKey, type ArchivalLevel } from "@oculus/core";
import { CONTROL, DbfError, looksLikeDbf, readDbf } from "./dbf-read.js";
import { Refusal } from "./errors.js";
import { XLSX_LIMITS, XlsxError, looksLikeXlsx, xlsxToCsv } from "./xlsx-read.js";

/** The most bytes one import's files hold, together. */
export const MAX_PASTPERFECT_BYTES = 32 * 1024 * 1024;
export const MAX_PASTPERFECT_HEAD = 256 * 1024;
export const MAX_PASTPERFECT_FILES = 60;

/** What the person chose, sent with the files on every call. */
export interface PastPerfectChoices {
  /** The template each catalog's records use, and the people's (`agents`). */
  readonly templates: Readonly<Partial<Record<PastPerfectCatalog | "agents", string>>>;
  /** What a file is, when its name and headings didn't say (or said wrong); "" leaves it out. */
  readonly kinds: Readonly<Record<string, PastPerfectKind | "">>;
  /** Columns the person sent to a field, by catalog; "" keeps them in the notes. */
  readonly columns: Readonly<Partial<Record<PastPerfectCatalog, Readonly<Record<string, string>>>>>;
  /** Contacts to make new though someone here has their name or email, by row. */
  readonly separate: readonly number[];
  readonly level: ArchivalLevel;
  readonly currency: string;
}

export interface PastPerfectFile {
  readonly name: string;
  readonly kind: PastPerfectKind | null;
  readonly rows: number;
  /** Why it can't be read. */
  readonly problem?: string;
  /** Its memo file wasn't sent, so its long texts would be missing. */
  readonly memoMissing?: true;
}

export interface PastPerfectUpload {
  readonly choices: PastPerfectChoices;
  readonly files: readonly PastPerfectFile[];
  readonly tables: readonly { readonly kind: PastPerfectKind; readonly table: PastPerfectTable }[];
  /** The files' own hash, whatever was chosen. */
  readonly sha256: string;
}

const bad = (): never => {
  throw new Refusal(400, "bad_body");
};
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const shortText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length <= max;

/** The head as choices and the list of files; anything it can't be is a bad request. */
function readHead(input: unknown): {
  readonly files: readonly { readonly name: string; readonly size: number }[];
  readonly choices: PastPerfectChoices;
} {
  if (!isObject(input)) return bad();
  const { files, templates = {}, kinds = {}, columns = {}, separate = [] } = input;
  const { level = "collection", currency = "USD" } = input;
  const known = ["files", "templates", "kinds", "columns", "separate", "level", "currency"];
  if (Object.keys(input).some((k) => !known.includes(k))) return bad();
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_PASTPERFECT_FILES) {
    return bad();
  }
  const listed = files.map((f: unknown) => {
    if (!isObject(f) || !shortText(f.name, 255) || f.name === "") return bad();
    if (typeof f.size !== "number" || !Number.isInteger(f.size) || f.size < 0) return bad();
    return { name: f.name, size: f.size };
  });
  if (new Set(listed.map((f) => f.name.toLowerCase())).size !== listed.length) return bad();
  if (!isObject(templates) || !isObject(kinds) || !isObject(columns)) return bad();
  for (const [key, template] of Object.entries(templates)) {
    if (key !== "agents" && !(PASTPERFECT_CATALOGS as readonly string[]).includes(key))
      return bad();
    if (typeof template !== "string" || !isTemplateKey(template)) return bad();
  }
  for (const kind of Object.values(kinds))
    if (kind !== "" && !isPastPerfectKind(kind)) return bad();
  for (const [catalog, chosen] of Object.entries(columns)) {
    if (!(PASTPERFECT_CATALOGS as readonly string[]).includes(catalog) || !isObject(chosen)) {
      return bad();
    }
    const entries = Object.entries(chosen);
    if (entries.length > PASTPERFECT_LIMITS.maxColumns) return bad();
    if (entries.some(([column, field]) => column.length > 200 || !shortText(field, 64)))
      return bad();
  }
  if (
    !Array.isArray(separate) ||
    separate.length > PASTPERFECT_LIMITS.maxRows ||
    !separate.every((n) => typeof n === "number" && Number.isInteger(n))
  ) {
    return bad();
  }
  if (!(ARCHIVAL_LEVELS as readonly unknown[]).includes(level)) return bad();
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return bad();
  return {
    files: listed,
    choices: {
      templates: templates,
      kinds: kinds as PastPerfectChoices["kinds"],
      columns: columns,
      separate: separate as number[],
      level: level as ArchivalLevel,
      currency,
    },
  };
}

const base = (name: string): string =>
  (name.split(/[\\/]/).pop() ?? "").replace(/\.[^.]*$/, "").toLowerCase();

/** One file as a table, or why not. */
function tableOf(
  name: string,
  bytes: Uint8Array,
  memo: Uint8Array | undefined,
): (PastPerfectTable & { readonly memoMissing: boolean }) | { readonly problem: string } {
  try {
    if (looksLikeDbf(name, bytes)) {
      const { memoMissing, ...table } = readDbf(bytes, PASTPERFECT_LIMITS, memo);
      return { name, ...table, memoMissing };
    }
    // Excel's old format, which PastPerfect 5 writes: a compound file, or a bare workbook.
    const oldExcel =
      (bytes[0] === 0xd0 && bytes[1] === 0xcf) || (bytes[0] === 0x09 && (bytes[1] ?? 9) <= 8);
    if (oldExcel) {
      return {
        problem:
          "This is an old Excel workbook (.xls). Open it in Excel, save it as .xlsx or CSV, and choose that file.",
      };
    }
    let text: string;
    if (looksLikeXlsx(bytes)) {
      text = xlsxToCsv(bytes, {
        ...XLSX_LIMITS,
        maxRows: PASTPERFECT_LIMITS.maxRows + 2,
        maxColumns: PASTPERFECT_LIMITS.maxColumns,
      });
    } else if (/\.(csv|txt|tab|tsv)$/i.test(name)) {
      // Excel's "Unicode Text": two bytes a character, said by its first two (S-1726).
      const wide =
        bytes[0] === 0xff && bytes[1] === 0xfe
          ? "utf-16le"
          : bytes[0] === 0xfe && bytes[1] === 0xff
            ? "utf-16be"
            : undefined;
      try {
        text = new TextDecoder(wide ?? "utf-8", { fatal: wide === undefined }).decode(bytes);
      } catch {
        // PastPerfect writes Windows text.
        text = new TextDecoder("windows-1252").decode(bytes);
      }
    } else {
      return { problem: "Oculus reads .dbf, .xlsx, .csv and tab-delimited .txt files." };
    }
    // Old exports hold stray control characters, which say nothing.
    const table = parseCsv(text.replace(CONTROL, ""), PASTPERFECT_LIMITS);
    if (!table.ok) return { problem: table.issues.map((i) => i.message).join(" ") };
    return { name, ...table.value, memoMissing: false };
  } catch (error) {
    if (error instanceof DbfError || error instanceof XlsxError) return { problem: error.message };
    throw error;
  }
}

/** The upload's bytes, `head` of them the choices, as tables. */
export function readPastPerfectUpload(bytes: Uint8Array, head: number): PastPerfectUpload {
  if (head < 2 || head >= bytes.length) return bad();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(bytes.buffer, bytes.byteOffset, head).toString("utf8"));
  } catch {
    return bad();
  }
  const { files: listed, choices } = readHead(parsed);
  const contents = new Map<string, Uint8Array>();
  const hash = createHash("sha256");
  let at = head;
  for (const { name, size } of listed) {
    if (at + size > bytes.length) return bad();
    contents.set(name, bytes.subarray(at, at + size));
    at += size;
  }
  if (at !== bytes.length) return bad();
  // The same files in another order are the same files.
  for (const [name, content] of [...contents].sort(([a], [b]) => (a < b ? -1 : 1))) {
    hash.update(`${name.toLowerCase()}\u0000${String(content.length)}\u0000`).update(content);
  }
  const memos = new Map(
    [...contents].filter(([name]) => /\.fpt$/i.test(name)).map(([name, c]) => [base(name), c]),
  );
  const files: PastPerfectFile[] = [];
  const tables: { kind: PastPerfectKind; table: PastPerfectTable }[] = [];
  let rows = 0;
  for (const [name, content] of contents) {
    if (/\.(fpt|cdx|idx)$/i.test(name)) continue;
    const table = tableOf(name, content, memos.get(base(name)));
    if ("problem" in table) {
      files.push({ name, kind: null, rows: 0, problem: table.problem });
      continue;
    }
    const chosen = Object.hasOwn(choices.kinds, name) ? choices.kinds[name] : undefined;
    const kind = chosen === "" ? undefined : (chosen ?? guessPastPerfectKind(name, table.header));
    // Money and gifts in kind are two tables of donations; any other table comes once.
    const again =
      kind !== undefined &&
      tables.some((t) => t.kind === kind && isInKindTable(t.table.name) === isInKindTable(name));
    rows += table.rows.length;
    const tooMany = rows > PASTPERFECT_LIMITS.maxRows * 2;
    files.push({
      name,
      kind: kind ?? null,
      rows: table.rows.length,
      ...(again
        ? {
            problem:
              "Another file holds the same PastPerfect table: say what this one is, or leave it out.",
          }
        : tooMany
          ? { problem: "These files hold more rows than one import takes." }
          : {}),
      ...(table.memoMissing ? { memoMissing: true } : {}),
    });
    if (kind !== undefined && !again && !tooMany) tables.push({ kind, table });
  }
  return { choices, files, tables, sha256: hash.digest("hex") };
}
