/**
 * The files a spreadsheet names matched to the files the person chose
 * (T-116): by name, capitals aside; a name written without its ending
 * matches the one chosen file that has it. Nothing is guessed: a name two
 * chosen files have (in two folders) matches neither.
 */
import type { FileRow } from "./sheetApi";

export interface FileSend {
  readonly row: number;
  readonly name: string;
  readonly file: File;
  /** The record it goes to, once the row has one. */
  readonly recordId?: string;
}

export interface FileMatches {
  readonly sends: readonly FileSend[];
  /** Names no chosen file has. */
  readonly missing: readonly { readonly row: number; readonly name: string }[];
  /** Names more than one chosen file has. */
  readonly twice: readonly { readonly row: number; readonly name: string }[];
  /** Chosen files no row names. */
  readonly unused: readonly File[];
}

const key = (name: string): string => name.normalize("NFC").trim().toLowerCase();
const stem = (name: string): string => key(name).replace(/\.[^.]+$/, "");

export function matchSheetFiles(rows: readonly FileRow[], files: readonly File[]): FileMatches {
  const byName = new Map<string, File[]>();
  const byStem = new Map<string, File[]>();
  const add = (map: Map<string, File[]>, k: string, file: File) => {
    const list = map.get(k);
    if (list === undefined) map.set(k, [file]);
    else list.push(file);
  };
  for (const file of files) {
    add(byName, key(file.name), file);
    add(byStem, stem(file.name), file);
  }
  const sends: FileSend[] = [];
  const missing: { row: number; name: string }[] = [];
  const twice: { row: number; name: string }[] = [];
  const used = new Set<File>();
  for (const { row, recordId, files: names } of rows) {
    for (const name of names ?? []) {
      const found = byName.get(key(name)) ?? byStem.get(key(name)) ?? [];
      const [file] = found;
      if (file === undefined) missing.push({ row, name });
      else if (found.length > 1) {
        twice.push({ row, name });
        for (const f of found) used.add(f);
      } else {
        used.add(file);
        sends.push({ row, name, file, ...(recordId === undefined ? {} : { recordId }) });
      }
    }
  }
  return { sends, missing, twice, unused: files.filter((f) => !used.has(f)) };
}
