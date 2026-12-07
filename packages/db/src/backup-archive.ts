/**
 * The tar archive a full system backup is (T-130c, D-286): plain POSIX
 * ustar (IEEE 1003.1-1988) with pax extended headers (POSIX.1-2001) only
 * for an entry too large for ustar's size field, so any `tar` can open it
 * without Oculus. Only regular files are written or read: a reader refuses
 * links, devices, folders' own entries and every name that isn't relative,
 * plain and free of `..`, so nothing it lists can point outside where it is
 * put back.
 *
 * Written by Oculus's own small writer and reader (no dependency): the
 * format is fixed and the reader needs only what the writer makes.
 */
import { createHash } from "node:crypto";
import type { FileHandle } from "node:fs/promises";

export const BLOCK = 512;
/** ustar's size field holds 11 octal digits: up to 8 GiB - 1. */
const USTAR_MAX_SIZE = 0o77777777777;

/** A path in the archive: parts of letters, digits, `.`, `_` and `-`, joined by `/`. */
const PART = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Whether `path` is a name this archive may hold. */
export function archivePathOk(path: string): boolean {
  if (path.length === 0 || path.length > 255) return false;
  const parts = path.split("/");
  return parts.every((p) => PART.test(p) && p !== "." && p !== "..");
}

function octal(value: number, width: number): string {
  return value.toString(8).padStart(width - 1, "0") + "\0";
}

/** Splits a path into ustar's prefix (≤155) and name (≤100), at a `/`. */
function splitName(path: string): { prefix: string; name: string } {
  if (Buffer.byteLength(path) <= 100) return { prefix: "", name: path };
  for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1)) {
    const prefix = path.slice(0, i);
    const name = path.slice(i + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(name) <= 100) return { prefix, name };
  }
  throw new Error("a path too long for the archive");
}

function header(path: string, size: number, type: "0" | "x", mtime: number): Buffer {
  const block = Buffer.alloc(BLOCK);
  const { prefix, name } = splitName(path);
  block.write(name, 0, "utf8");
  block.write(octal(0o600, 8), 100, "ascii");
  block.write(octal(0, 8), 108, "ascii");
  block.write(octal(0, 8), 116, "ascii");
  block.write(octal(size > USTAR_MAX_SIZE ? 0 : size, 12), 124, "ascii");
  block.write(octal(Math.max(0, Math.floor(mtime)), 12), 136, "ascii");
  block.fill(" ", 148, 156);
  block.write(type, 156, "ascii");
  block.write("ustar\0", 257, "ascii");
  block.write("00", 263, "ascii");
  block.write(prefix, 345, "utf8");
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(octal(sum, 7) + " ", 148, "ascii");
  return block;
}

/** A pax record: "<length> <key>=<value>\n", the length counting itself. */
function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let length = Buffer.byteLength(body) + 1;
  while (String(length).length + Buffer.byteLength(body) !== length) {
    length = String(length).length + Buffer.byteLength(body);
  }
  return `${String(length)}${body}`;
}

/** The headers (and pax header) before an entry of `size` bytes. */
export function entryHeader(path: string, size: number, mtime = 0): Buffer {
  if (!archivePathOk(path)) throw new Error("a name the archive can't hold");
  if (!Number.isSafeInteger(size) || size < 0) throw new Error("a bad size");
  if (size <= USTAR_MAX_SIZE) return header(path, size, "0", mtime);
  const records = Buffer.from(paxRecord("size", String(size)), "utf8");
  return Buffer.concat([
    header(
      "PaxHeader/" + path.slice(-80).replace(/^[^A-Za-z0-9_]+/, "x"),
      records.length,
      "x",
      mtime,
    ),
    records,
    Buffer.alloc(padding(records.length)),
    header(path, size, "0", mtime),
  ]);
}

/** The zero bytes after `size` bytes of content, to the next block. */
export function padding(size: number): number {
  return (BLOCK - (size % BLOCK)) % BLOCK;
}

/** The end of an archive: two zero blocks. */
export const ARCHIVE_END = Buffer.alloc(BLOCK * 2);

export interface ArchiveEntry {
  readonly path: string;
  readonly size: number;
  /** Where its content starts in the file. */
  readonly offset: number;
}

export class ArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArchiveError";
  }
}

function field(block: Buffer, start: number, length: number): string {
  const raw = block.subarray(start, start + length);
  const end = raw.indexOf(0);
  return raw.subarray(0, end === -1 ? raw.length : end).toString("utf8");
}

function octalField(block: Buffer, start: number, length: number): number {
  const text = field(block, start, length).trim();
  if (!/^[0-7]{1,12}$/.test(text)) throw new ArchiveError("a malformed number in the archive");
  return parseInt(text, 8);
}

/**
 * Lists an archive's entries, checking every header: the checksum, ustar's
 * magic, regular files and pax size records only, and names
 * `archivePathOk` takes, each once. Reads only the headers.
 */
export async function listArchive(handle: FileHandle): Promise<readonly ArchiveEntry[]> {
  const { size: total } = await handle.stat();
  const entries: ArchiveEntry[] = [];
  const seen = new Set<string>();
  let at = 0;
  let paxSize: number | undefined;
  const block = Buffer.alloc(BLOCK);
  for (;;) {
    if (at + BLOCK > total) throw new ArchiveError("the archive ends early");
    await readExactly(handle, block, at);
    if (block.every((b) => b === 0)) return entries;
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : (block[i] ?? 0);
    if (octalField(block, 148, 8) !== sum) throw new ArchiveError("an archive header is damaged");
    if (field(block, 257, 6) !== "ustar") throw new ArchiveError("not a ustar archive");
    const type = String.fromCharCode(block[156] ?? 0);
    const headerSize = octalField(block, 124, 12);
    at += BLOCK;
    if (type === "x") {
      if (headerSize > 4096 || at + headerSize > total) throw new ArchiveError("a bad pax header");
      const records = Buffer.alloc(headerSize);
      await readExactly(handle, records, at);
      paxSize = undefined;
      for (const line of records.toString("utf8").split("\n")) {
        if (line === "") continue;
        const m = /^\d+ ([a-z.]+)=(.*)$/.exec(line);
        if (m === null) throw new ArchiveError("a bad pax record");
        if (m[1] === "size") {
          if (!/^\d{1,16}$/.test(m[2] ?? "")) throw new ArchiveError("a bad pax size");
          paxSize = Number(m[2]);
        } else {
          throw new ArchiveError("a pax record this archive never has");
        }
      }
      at += headerSize + padding(headerSize);
      continue;
    }
    if (type !== "0" && type !== "\0") {
      throw new ArchiveError("an entry that isn't a plain file (a link or a device)");
    }
    const prefix = field(block, 345, 155);
    const name = field(block, 0, 100);
    const path = prefix === "" ? name : `${prefix}/${name}`;
    if (!archivePathOk(path)) throw new ArchiveError("a name that could point outside");
    if (seen.has(path)) throw new ArchiveError("a name twice in the archive");
    seen.add(path);
    const size = paxSize ?? headerSize;
    paxSize = undefined;
    if (!Number.isSafeInteger(size) || at + size > total)
      throw new ArchiveError("an entry runs past the end");
    entries.push({ path, size, offset: at });
    at += size + padding(size);
  }
}

async function readExactly(handle: FileHandle, into: Buffer, position: number): Promise<void> {
  let done = 0;
  while (done < into.length) {
    const { bytesRead } = await handle.read(into, done, into.length - done, position + done);
    if (bytesRead === 0) throw new ArchiveError("the archive ends early");
    done += bytesRead;
  }
}

/** The SHA-256 of an entry's content, read in chunks. */
export async function hashEntry(
  handle: FileHandle,
  entry: ArchiveEntry,
  signal?: AbortSignal,
): Promise<string> {
  const hash = createHash("sha256");
  const chunk = Buffer.alloc(1024 * 1024);
  let left = entry.size;
  let at = entry.offset;
  while (left > 0) {
    signal?.throwIfAborted();
    const want = Math.min(chunk.length, left);
    const { bytesRead } = await handle.read(chunk, 0, want, at);
    if (bytesRead === 0) throw new ArchiveError("the archive ends early");
    hash.update(chunk.subarray(0, bytesRead));
    left -= bytesRead;
    at += bytesRead;
  }
  return hash.digest("hex");
}
