/**
 * An Omeka S snapshot uploaded as a ZIP file (S-525, D-842): its folder
 * (`snapshot.json`, the page files and `files/`, core's omeka-snapshot.ts)
 * unpacked into a new folder of the organization's import workspace.
 *
 * The ZIP is an upload and is treated as hostile:
 *
 * - **No name in it is ever a path here.** A name only says which part of a
 *   snapshot an entry is: the manifest, page N of a resource, or the original
 *   of media N. The file written is named by that, never by the entry. A name
 *   that tries to leave its folder (`..`, an absolute path, a backslash, a
 *   drive) refuses the whole file, as do a link, a device and a name given
 *   twice; anything a snapshot doesn't have is refused too, but for the few
 *   files macOS and Windows add on their own, which are skipped.
 * - **Nothing unpacks past what was agreed.** The number of entries, the size
 *   of the directory, each part's size and the total are checked before
 *   anything is written, against the limits and against the manifest, which
 *   is read first; entries may not overlap (the way one small file is made to
 *   unpack many times over); and unpacking an entry stops at the size it
 *   declares, whatever its data goes on to say. Free disk space is checked.
 * - **What is written is what the manifest names**: every page and every
 *   original, no fewer and no more; each original's SHA-256 is the
 *   manifest's; each page is a JSON list.
 *
 * Read as ordinary ZIP tools write them: stored or deflated, with or without
 * data descriptors, extra fields and ZIP64, the snapshot at the top or inside
 * folders. Encrypted and split archives are refused. Any refusal removes what
 * was unpacked; the caller puts the folder in place only once all of it is
 * there. One entry is read at a time, an original as a stream.
 *
 * Refusals are codes only, never a name from the file.
 */
import { createHash } from "node:crypto";
import { mkdir, open, rm, statfs, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { crc32, createInflateRaw } from "node:zlib";
import {
  MAX_OMEKA_PAGES,
  OMEKA_MANIFEST_FILE,
  OMEKA_RESOURCES,
  omekaOriginalFile,
  omekaPageFile,
  validateOmekaManifest,
  type OmekaResource,
  type OmekaSnapshotManifest,
} from "@oculus/core/omeka";
import { DEFAULT_OMEKA_FILE_BYTES, MAX_OMEKA_PAGE_BYTES } from "./omeka-snapshot-read.js";

export type SnapshotZipRefusal =
  /** Not a ZIP file, or one that is damaged. */
  | "not_zip"
  /** The ZIP itself is larger than is taken. */
  | "file_too_large"
  /** Password protected, split, or packed in a way Oculus doesn't read. */
  | "unsupported_zip"
  /** A path out of its folder, a link, the same name twice, or overlapping entries. */
  | "unsafe_zip"
  | "too_many_files"
  | "unpacks_too_large"
  /** No manifest, or one that can't be read. */
  | "not_a_snapshot"
  /** Something a snapshot doesn't have. */
  | "unexpected_file"
  /** A page or an original the manifest names is missing, or isn't what it names. */
  | "incomplete_snapshot"
  | "disk_full"
  | "stopped";

export class SnapshotZipError extends Error {
  constructor(readonly code: SnapshotZipRefusal) {
    super(code);
    this.name = "SnapshotZipError";
  }
}

export interface SnapshotZipLimits {
  readonly maxEntries: number;
  /** Bytes of everything unpacked. */
  readonly maxTotalBytes: number;
  readonly maxManifestBytes: number;
  readonly maxPageBytes: number;
  readonly maxOriginalBytes: number;
}

/** The largest ZIP taken: an archive of a few thousand items is several gigabytes. */
export const MAX_SNAPSHOT_ZIP_BYTES = 16 * 2 ** 30;

export const SNAPSHOT_ZIP_LIMITS: SnapshotZipLimits = Object.freeze({
  // One import's 200,000 media, their pages, and room for folders.
  maxEntries: 250_000,
  maxTotalBytes: 32 * 2 ** 30,
  maxManifestBytes: 64 * 2 ** 20,
  maxPageBytes: MAX_OMEKA_PAGE_BYTES,
  maxOriginalBytes: DEFAULT_OMEKA_FILE_BYTES,
});

/** Disk space left free after unpacking. */
export const SNAPSHOT_FREE_MARGIN = 256 * 2 ** 20;
const MAX_DIRECTORY_BYTES = 64 * 2 ** 20;

const END = 0x06054b50;
const END_SIZE = 22;
const END64 = 0x06064b50;
const END64_SIZE = 56;
const LOCATOR64 = 0x07064b50;
const LOCATOR64_SIZE = 20;
const CENTRAL = 0x02014b50;
const CENTRAL_SIZE = 46;
const LOCAL = 0x04034b50;
const LOCAL_SIZE = 30;
const ENCRYPTED = 0x0001 | 0x0040 | 0x2000;
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;

function refuse(code: SnapshotZipRefusal): never {
  throw new SnapshotZipError(code);
}

interface Entry {
  readonly name: string;
  readonly nameBytes: number;
  readonly method: number;
  readonly crc: number;
  readonly packed: number;
  readonly size: number;
  readonly offset: number;
}

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const { bytesRead } = await file.read(buffer, done, length - done, position + done);
    if (bytesRead === 0) refuse("not_zip");
    done += bytesRead;
  }
  return buffer;
}

/** An 8-byte number that is a safe whole number, or a refusal. */
function big(buffer: Buffer, at: number): number {
  const value = buffer.readBigUInt64LE(at);
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : refuse("not_zip");
}

interface Directory {
  readonly count: number;
  readonly size: number;
  readonly offset: number;
}

/** Where the ZIP's directory is, from the record that ends the file. */
async function findDirectory(file: FileHandle, fileSize: number): Promise<Directory> {
  if (fileSize < END_SIZE) refuse("not_zip");
  const length = Math.min(fileSize, END_SIZE + 0xffff);
  const tail = await readAt(file, fileSize - length, length);
  let at = -1;
  for (let i = tail.length - END_SIZE; i >= 0; i -= 1) {
    // Its comment, if any, must be what ends the file.
    if (tail.readUInt32LE(i) === END && i + END_SIZE + tail.readUInt16LE(i + 20) === length) {
      at = i;
      break;
    }
  }
  if (at < 0) refuse("not_zip");
  const end = fileSize - length + at;
  if (tail.readUInt16LE(at + 4) !== 0 || tail.readUInt16LE(at + 6) !== 0) refuse("unsupported_zip");
  let found: Directory = {
    count: tail.readUInt16LE(at + 10),
    size: tail.readUInt32LE(at + 12),
    offset: tail.readUInt32LE(at + 16),
  };
  let before = end;
  if (found.count === 0xffff || found.size === 0xffffffff || found.offset === 0xffffffff) {
    // ZIP64: the real numbers are in a record of their own, named just before.
    if (end < LOCATOR64_SIZE) refuse("not_zip");
    const locator = await readAt(file, end - LOCATOR64_SIZE, LOCATOR64_SIZE);
    if (locator.readUInt32LE(0) === LOCATOR64) {
      const place = big(locator, 8);
      if (place + END64_SIZE > end - LOCATOR64_SIZE) refuse("not_zip");
      const record = await readAt(file, place, END64_SIZE);
      if (record.readUInt32LE(0) !== END64) refuse("not_zip");
      if (record.readUInt32LE(16) !== 0 || record.readUInt32LE(20) !== 0) refuse("unsupported_zip");
      found = { count: big(record, 32), size: big(record, 40), offset: big(record, 48) };
      before = place;
    }
  }
  if (found.offset + found.size > before) refuse("not_zip");
  return found;
}

/** An entry's sizes and place, from its ZIP64 field where the plain ones are full. */
function wide(
  extra: Buffer,
  plain: { size: number; packed: number; offset: number },
): { size: number; packed: number; offset: number } {
  const full = 0xffffffff;
  if (plain.size !== full && plain.packed !== full && plain.offset !== full) return plain;
  let at = 0;
  while (at + 4 <= extra.length) {
    const id = extra.readUInt16LE(at);
    const length = extra.readUInt16LE(at + 2);
    if (at + 4 + length > extra.length) return refuse("not_zip");
    if (id === 1) {
      const field = extra.subarray(at + 4, at + 4 + length);
      let from = 0;
      const next = (value: number): number => {
        if (value !== full) return value;
        if (from + 8 > field.length) return refuse("not_zip");
        from += 8;
        return big(field, from - 8);
      };
      const size = next(plain.size);
      const packed = next(plain.packed);
      return { size, packed, offset: next(plain.offset) };
    }
    at += 4 + length;
  }
  return refuse("not_zip");
}

/** Whether a name stays in its own folder, however it is unpacked. */
function staysInside(name: string): boolean {
  // eslint-disable-next-line no-control-regex -- control characters are what it finds.
  if (name === "" || /[\\:\u0000-\u001f\u007f]/u.test(name) || name.startsWith("/")) return false;
  const parts = (name.endsWith("/") ? name.slice(0, -1) : name).split("/");
  return parts.every((part) => part !== "" && part !== "." && part !== "..");
}

/** A file an operating system adds to folders and ZIPs on its own. */
function added(name: string): boolean {
  const parts = name.split("/");
  const last = parts.at(-1) ?? "";
  return (
    parts.includes("__MACOSX") ||
    last.startsWith("._") ||
    [".DS_Store", "Thumbs.db", "desktop.ini"].includes(last)
  );
}

/** The ZIP's files (folders and the files systems add left out), each name checked. */
async function readEntries(
  file: FileHandle,
  fileSize: number,
  limits: SnapshotZipLimits,
): Promise<Entry[]> {
  const directory = await findDirectory(file, fileSize);
  if (directory.count > limits.maxEntries || directory.size > MAX_DIRECTORY_BYTES) {
    refuse("too_many_files");
  }
  const central = await readAt(file, directory.offset, directory.size);
  const all: Entry[] = [];
  const kept: Entry[] = [];
  const names = new Set<string>();
  let at = 0;
  for (let i = 0; i < directory.count; i += 1) {
    if (at + CENTRAL_SIZE > central.length || central.readUInt32LE(at) !== CENTRAL) {
      refuse("not_zip");
    }
    const nameEnd = at + CENTRAL_SIZE + central.readUInt16LE(at + 28);
    const extraEnd = nameEnd + central.readUInt16LE(at + 30);
    const next = extraEnd + central.readUInt16LE(at + 32);
    if (next > central.length) refuse("not_zip");
    const name = central.toString("utf8", at + CENTRAL_SIZE, nameEnd);
    const method = central.readUInt16LE(at + 10);
    if ((central.readUInt16LE(at + 8) & ENCRYPTED) !== 0) refuse("unsupported_zip");
    if (method !== 0 && method !== 8) refuse("unsupported_zip");
    const { size, packed, offset } = wide(central.subarray(nameEnd, extraEnd), {
      size: central.readUInt32LE(at + 24),
      packed: central.readUInt32LE(at + 20),
      offset: central.readUInt32LE(at + 42),
    });
    if (method === 0 && size !== packed) refuse("not_zip");
    const attributes = central.readUInt32LE(at + 38);
    const type = (attributes >>> 16) & S_IFMT;
    if (!staysInside(name) || names.has(name)) refuse("unsafe_zip");
    // A link, a device or a pipe, whatever system the ZIP says it is from.
    if (type !== 0 && type !== S_IFREG && type !== S_IFDIR) refuse("unsafe_zip");
    names.add(name);
    const nameBytes = nameEnd - at - CENTRAL_SIZE;
    const entry = {
      name,
      nameBytes,
      method,
      crc: central.readUInt32LE(at + 16),
      packed,
      size,
      offset,
    };
    all.push(entry);
    const folder = name.endsWith("/") || type === S_IFDIR;
    if (folder && size !== 0) refuse("unsafe_zip");
    if (!folder && !added(name)) kept.push(entry);
    at = next;
  }
  if (at !== central.length) refuse("not_zip");
  // Each entry has its own bytes: none inside another, none in the directory.
  let free = 0;
  for (const entry of [...all].sort((a, b) => a.offset - b.offset)) {
    if (entry.offset < free) refuse("unsafe_zip");
    free = entry.offset + LOCAL_SIZE + entry.nameBytes + entry.packed;
    if (free > directory.offset) refuse("unsafe_zip");
  }
  return kept;
}

/** One entry's unpacked bytes, never more than it declares, checked at the end. */
async function* unpacked(
  file: FileHandle,
  entry: Entry,
  signal: AbortSignal,
): AsyncGenerator<Buffer> {
  const header = await readAt(file, entry.offset, LOCAL_SIZE);
  if (header.readUInt32LE(0) !== LOCAL) refuse("not_zip");
  const start = entry.offset + LOCAL_SIZE + header.readUInt16LE(26) + header.readUInt16LE(28);
  async function* packed(): AsyncGenerator<Buffer> {
    let at = 0;
    while (at < entry.packed) {
      if (signal.aborted) refuse("stopped");
      const piece = await readAt(file, start + at, Math.min(256 * 1024, entry.packed - at));
      at += piece.length;
      yield piece;
    }
  }
  let size = 0;
  let crc = 0;
  const inflate = entry.method === 8 ? createInflateRaw() : undefined;
  let source: AsyncIterable<Buffer> = packed();
  if (inflate !== undefined) {
    const input = Readable.from(packed());
    // What stops the reading stops the unpacking.
    input.on("error", (error) => inflate.destroy(error));
    source = input.pipe(inflate) as AsyncIterable<Buffer>;
  }
  try {
    for await (const piece of source) {
      if (signal.aborted) refuse("stopped");
      size += piece.length;
      if (size > entry.size) refuse("unsafe_zip");
      crc = crc32(piece, crc);
      yield piece;
    }
  } catch (error) {
    if (error instanceof SnapshotZipError) throw error;
    refuse("not_zip");
  } finally {
    inflate?.destroy();
  }
  if (size !== entry.size || crc !== entry.crc) refuse("not_zip");
}

async function whole(file: FileHandle, entry: Entry, signal: AbortSignal): Promise<Buffer> {
  const pieces: Buffer[] = [];
  for await (const piece of unpacked(file, entry, signal)) pieces.push(piece);
  return Buffer.concat(pieces);
}

const PAGE = /^([a-z_]+)\/page-(\d{4,9})\.json$/u;
const ORIGINAL = /^files\/([1-9]\d{0,14})$/u;

/** The parts of a snapshot a ZIP holds, by what they are. */
interface Parts {
  readonly manifest: Entry;
  readonly pages: ReadonlyMap<string, Entry>;
  readonly originals: ReadonlyMap<number, Entry>;
}

function partsOf(entries: readonly Entry[]): Parts {
  // At the top, or inside the folder that was zipped.
  const manifests = entries.filter(
    (e) => e.name === OMEKA_MANIFEST_FILE || e.name.endsWith(`/${OMEKA_MANIFEST_FILE}`),
  );
  const [manifest] = manifests;
  if (manifest === undefined || manifests.length > 1) return refuse("not_a_snapshot");
  const folder = manifest.name.slice(0, -OMEKA_MANIFEST_FILE.length);
  const pages = new Map<string, Entry>();
  const originals = new Map<number, Entry>();
  for (const entry of entries) {
    if (entry === manifest) continue;
    const name = entry.name.startsWith(folder) ? entry.name.slice(folder.length) : "";
    const page = PAGE.exec(name);
    const original = ORIGINAL.exec(name);
    if (original !== null) originals.set(Number(original[1]), entry);
    else if (
      page !== null &&
      (OMEKA_RESOURCES as readonly string[]).includes(page[1] ?? "") &&
      Number(page[2]) <= MAX_OMEKA_PAGES &&
      omekaPageFile(page[1] as OmekaResource, Number(page[2])) === name
    ) {
      pages.set(name, entry);
    } else refuse("unexpected_file");
  }
  return { manifest, pages, originals };
}

export interface UnpackOptions {
  readonly signal?: AbortSignal;
  readonly limits?: SnapshotZipLimits;
  /** Told after each part: how many are unpacked of how many. */
  readonly onProgress?: (done: number, total: number) => void;
  /** For tests: the bytes free where `target` is. */
  readonly freeBytes?: (dir: string) => Promise<number>;
}

const freeOn = async (dir: string): Promise<number> => {
  const { bavail, bsize } = await statfs(dir);
  return bavail * bsize;
};

/**
 * Unpacks the snapshot in the ZIP at `zipPath` into `target`, a folder made
 * here (refused if it is there already), and answers its manifest. Throws
 * `SnapshotZipError`, with `target` removed, for anything the header names.
 */
export async function unpackSnapshotZip(
  zipPath: string,
  target: string,
  options: UnpackOptions = {},
): Promise<OmekaSnapshotManifest> {
  const limits = options.limits ?? SNAPSHOT_ZIP_LIMITS;
  const signal = options.signal ?? new AbortController().signal;
  const file = await open(zipPath, "r");
  let made = false;
  try {
    const { size: fileSize } = await file.stat();
    const parts = partsOf(await readEntries(file, fileSize, limits));
    if (parts.manifest.size > limits.maxManifestBytes) refuse("unpacks_too_large");
    const text = await whole(file, parts.manifest, signal);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.toString("utf8"));
    } catch {
      refuse("not_a_snapshot");
    }
    const checked = validateOmekaManifest(parsed);
    if (!checked.ok) return refuse("not_a_snapshot");
    const manifest = checked.value;

    // Exactly the parts the manifest names, each as large as it may be.
    const pages: { name: string; resource: OmekaResource; entry: Entry }[] = [];
    for (const resource of OMEKA_RESOURCES) {
      for (let page = 1; page <= manifest.resources[resource].pages; page += 1) {
        const name = omekaPageFile(resource, page);
        const entry = parts.pages.get(name) ?? refuse("incomplete_snapshot");
        if (entry.size > limits.maxPageBytes) refuse("unpacks_too_large");
        pages.push({ name, resource, entry });
      }
    }
    if (pages.length !== parts.pages.size) refuse("unexpected_file");
    const originals = Object.entries(manifest.files).map(([id, kept]) => {
      const entry = parts.originals.get(Number(id)) ?? refuse("incomplete_snapshot");
      if (entry.size > limits.maxOriginalBytes) refuse("unpacks_too_large");
      if (entry.size !== kept.bytes) refuse("incomplete_snapshot");
      return { name: omekaOriginalFile(Number(id)), sha256: kept.sha256, entry };
    });
    if (originals.length !== parts.originals.size) refuse("unexpected_file");
    const total = [...pages, ...originals].reduce(
      (sum, part) => sum + part.entry.size,
      parts.manifest.size,
    );
    if (total > limits.maxTotalBytes) refuse("unpacks_too_large");

    await mkdir(target, { mode: 0o700 });
    made = true;
    if ((await (options.freeBytes ?? freeOn)(target)) < total + SNAPSHOT_FREE_MARGIN) {
      refuse("disk_full");
    }
    for (const folder of new Set(pages.map((p) => p.resource))) {
      await mkdir(join(target, folder), { mode: 0o700 });
    }
    await mkdir(join(target, "files"), { mode: 0o700 });

    let done = 0;
    const count = pages.length + originals.length;
    const next = () => options.onProgress?.((done += 1), count);
    for (const page of pages) {
      const body = await whole(file, page.entry, signal);
      let list: unknown;
      try {
        list = JSON.parse(body.toString("utf8"));
      } catch {
        refuse("incomplete_snapshot");
      }
      if (!Array.isArray(list)) refuse("incomplete_snapshot");
      await writeNew(join(target, page.name), [body]);
      next();
    }
    for (const original of originals) {
      const hash = createHash("sha256");
      const pieces = async function* () {
        for await (const piece of unpacked(file, original.entry, signal)) {
          hash.update(piece);
          yield piece;
        }
      };
      await writeNew(join(target, original.name), pieces());
      if (hash.digest("hex") !== original.sha256) refuse("incomplete_snapshot");
      next();
    }
    // The manifest last: a folder without one is no snapshot.
    await writeNew(join(target, OMEKA_MANIFEST_FILE), [Buffer.from(JSON.stringify(manifest))]);
    return manifest;
  } catch (error) {
    if (made) await rm(target, { recursive: true, force: true });
    if ((error as { code?: unknown }).code === "ENOSPC") throw new SnapshotZipError("disk_full");
    throw error;
  } finally {
    await file.close();
  }
}

/** Writes a file that isn't there yet, private to Oculus. */
async function writeNew(
  path: string,
  pieces: Iterable<Buffer> | AsyncIterable<Buffer>,
): Promise<void> {
  const out = await open(path, "wx", 0o600);
  try {
    for await (const piece of pieces) await out.writeFile(piece);
  } finally {
    await out.close();
  }
}
