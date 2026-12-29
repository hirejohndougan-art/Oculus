/**
 * Checking a bag (S-593, D-773): whether a tar file or folder is a complete,
 * unchanged BagIt bag (RFC 8493), and whether its METS and PREMIS files are
 * what they say. Oculus's own bags, and anyone's that keeps to the RFC. Used
 * by the background job for the Bags screen, a piece at a time, and by
 * `npm run bag:check`. Loaded only by them.
 *
 * **What is checked.**
 * - `bagit.txt` says BagIt 0.97 or 1.0 and UTF-8; there is a payload
 *   manifest; every payload manifest lists every payload file, and no file
 *   that isn't there (completeness); `Payload-Oxum` adds up;
 * - every checksum of every manifest and tag manifest (SHA-512, SHA-256,
 *   SHA-1 and MD5), each file read once;
 * - every `mets.xml` and `premis.xml` (in the bag's folder, or a record's)
 *   against its schema (`vendor/schemas/`), and that every file a METS file
 *   names is in the bag with the checksum it gives. XML larger than
 *   `MAX_XML_BYTES` is noted as not checked.
 *
 * It reads only: nothing is unpacked, and a bag's paths never touch the disk
 * (an unsafe one is a problem). Every length in a tar file is checked against
 * the file. At most `MAX_PROBLEMS` problems are kept by name; all are counted.
 */
import { createHash, type Hash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, open, readFile, readdir, type FileHandle } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { parseXml } from "@oculus/core";
import { metsLinks } from "@oculus/core/mets";

export const MAX_PROBLEMS = 100;
/** The most files a bag may hold to be checked here. */
export const MAX_BAG_FILES = 1_000_000;
/** The largest manifest read. */
const MAX_MANIFEST_BYTES = 512 * 1024 * 1024;
/** The largest METS or PREMIS file checked against its schema. */
export const MAX_XML_BYTES = 16 * 1024 * 1024;
/** Documents checked against a schema in one go. */
const XML_BATCH = 50;
const XML_BATCH_BYTES = 4 * 1024 * 1024;

export type BagProblemCode =
  | "not_a_bag"
  | "broken_archive"
  | "too_many_files"
  | "unsafe_path"
  | "listed_twice"
  | "bad_bagit_txt"
  | "no_manifest"
  | "bad_manifest"
  | "missing_file"
  | "not_in_manifest"
  | "manifest_not_in_tag_manifest"
  | "wrong_checksum"
  | "wrong_total"
  | "fetch_not_supported"
  | "unreadable"
  | "bad_xml"
  | "mets_wrong_file";

export interface BagProblem {
  readonly code: BagProblemCode;
  /** The file in the bag it is about, by its path there. */
  readonly path?: string;
  /** What was found, in a few words: which checksum, what a schema says. */
  readonly detail?: string;
}

/** How far a check got, kept between runs. */
export interface BagCheckProgress {
  /** Pieces done: files read, then batches of XML. */
  readonly done: number;
  readonly problems: readonly BagProblem[];
  readonly problemCount: number;
}

export interface BagCheckReport extends BagCheckProgress {
  readonly finished: boolean;
  /** Pieces in all. */
  readonly total: number;
  readonly files: number;
  readonly bytes: number;
  /** METS and PREMIS files looked at, or to be. */
  readonly metadataFiles: number;
  /** Metadata files too large to check against their schema. */
  readonly tooLarge: number;
}

export const NOTHING_CHECKED: BagCheckProgress = Object.freeze({
  done: 0,
  problems: Object.freeze([]),
  problemCount: 0,
});

interface BagFile {
  readonly path: string;
  readonly size: number;
  /** Where it starts in the tar file; its path on disk for a folder. */
  readonly at: number | string;
}

/** A bag opened for reading. */
export interface OpenBag {
  readonly files: ReadonlyMap<string, BagFile>;
  /** Problems found while opening it (an unsafe path, a file twice). */
  readonly problems: readonly BagProblem[];
  read(file: BagFile): AsyncIterable<Uint8Array>;
  close(): Promise<void>;
}

/** Why a file or folder can't be opened as a bag at all. */
export class BagOpenError extends Error {
  constructor(readonly code: "not_a_bag" | "broken_archive" | "too_many_files" | "unreadable") {
    super(code);
    this.name = "BagOpenError";
  }
}

const CHUNK = 256 * 1024;

/** A path a bag may hold: relative, no empty, `.` or `..` part, no control character. */
function safe(path: string): boolean {
  return (
    path !== "" &&
    path.length <= 4096 &&
    !path.startsWith("/") &&
    !/^[A-Za-z]:/.test(path) &&
    // eslint-disable-next-line no-control-regex -- control characters are what is refused
    !/[\u0000-\u001f\u007f\\]/.test(path) &&
    path.split("/").every((p) => p !== "" && p !== "." && p !== "..")
  );
}

// ------------------------------------------------------------------- opening

/** Opens a tar file or an unpacked folder. Throws `BagOpenError` when it can't be a bag. */
export async function openBag(path: string): Promise<OpenBag> {
  const stat = await lstat(path).catch(() => undefined);
  if (stat?.isDirectory() === true) return openFolder(path);
  if (stat?.isFile() === true) return openTar(path, stat.size);
  throw new BagOpenError("not_a_bag");
}

async function openFolder(root: string): Promise<OpenBag> {
  const files = new Map<string, BagFile>();
  const problems: BagProblem[] = [];
  const walk = async (dir: string, prefix: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`;
      const at = join(dir, entry.name);
      if (entry.isDirectory()) await walk(at, `${path}/`);
      // A link could lead anywhere: it is no file of the bag's.
      else if (!entry.isFile() || !safe(path)) problems.push({ code: "unsafe_path", path });
      else {
        if (files.size >= MAX_BAG_FILES) throw new BagOpenError("too_many_files");
        files.set(path, { path, size: (await lstat(at)).size, at });
      }
    }
  };
  await walk(root, "");
  if (!files.has("bagit.txt")) throw new BagOpenError("not_a_bag");
  return {
    files,
    problems,
    async *read(file) {
      const handle = await open(String(file.at), fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
      try {
        yield* chunksOf(handle, 0, file.size);
      } finally {
        await handle.close();
      }
    },
    close: () => Promise.resolve(),
  };
}

async function* chunksOf(handle: FileHandle, at: number, size: number): AsyncIterable<Uint8Array> {
  let done = 0;
  while (done < size) {
    const buffer = Buffer.allocUnsafe(Math.min(CHUNK, size - done));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, at + done);
    if (bytesRead <= 0) throw new Error("The file ended early.");
    done += bytesRead;
    yield buffer.subarray(0, bytesRead);
  }
}

const field = (b: Buffer, at: number, length: number): string => {
  const raw = b.subarray(at, at + length);
  const end = raw.indexOf(0);
  return raw.subarray(0, end < 0 ? raw.length : end).toString("utf8");
};

/** A tar number: octal, or base 256 (GNU) when its first bit is set. */
function tarNumber(b: Buffer, at: number, length: number): number {
  if (((b[at] ?? 0) & 0x80) !== 0) {
    let n = (b[at] ?? 0) & 0x7f;
    for (let i = 1; i < length; i++) n = n * 256 + (b[at + i] ?? 0);
    return n;
  }
  const text = field(b, at, length).trim();
  if (text === "") return 0;
  return /^[0-7]+$/.test(text) ? parseInt(text, 8) : NaN;
}

async function openTar(path: string, size: number): Promise<OpenBag> {
  const handle = await open(path, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW).catch(() => {
    throw new BagOpenError("unreadable");
  });
  try {
    const found = await indexTar(handle, size);
    return {
      ...found,
      read: (file) => chunksOf(handle, Number(file.at), file.size),
      close: () => handle.close(),
    };
  } catch (error) {
    await handle.close();
    throw error instanceof BagOpenError ? error : new BagOpenError("unreadable");
  }
}

/** Every file in the tar, by its path under the one folder the tar holds. */
async function indexTar(
  handle: FileHandle,
  size: number,
): Promise<Pick<OpenBag, "files" | "problems">> {
  const files = new Map<string, BagFile>();
  const problems: BagProblem[] = [];
  let window = Buffer.alloc(0);
  let windowAt = 0;
  /** A piece of the file, from a window read ahead: a bag's small files lie close together. */
  const piece = async (at: number, length: number): Promise<Buffer> => {
    if (at + length > size) throw new BagOpenError("broken_archive");
    if (at < windowAt || at + length > windowAt + window.length) {
      const wanted = Math.min(Math.max(length, 64 * 1024), size - at);
      const next = Buffer.alloc(wanted);
      let done = 0;
      while (done < wanted) {
        const { bytesRead } = await handle.read(next, done, wanted - done, at + done);
        if (bytesRead <= 0) throw new BagOpenError("broken_archive");
        done += bytesRead;
      }
      window = next;
      windowAt = at;
    }
    return window.subarray(at - windowAt, at - windowAt + length);
  };
  let at = 0;
  let root: string | undefined;
  let longName: string | undefined;
  let longSize: number | undefined;
  let ended = false;
  while (at + 512 <= size) {
    const header = Buffer.from(await piece(at, 512));
    if (header.every((b) => b === 0)) {
      ended = true;
      break;
    }
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (header[i] ?? 0);
    if (tarNumber(header, 148, 8) !== sum) {
      throw new BagOpenError(at === 0 ? "not_a_bag" : "broken_archive");
    }
    const type = String.fromCharCode(header[156] ?? 0);
    const said = tarNumber(header, 124, 12);
    const bytes = longSize ?? said;
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new BagOpenError("broken_archive");
    const from = at + 512;
    const next = from + Math.ceil(bytes / 512) * 512;
    if (from + bytes > size) throw new BagOpenError("broken_archive");
    if (type === "x" || type === "L") {
      if (bytes > 64 * 1024) throw new BagOpenError("broken_archive");
      const body = Buffer.from(await piece(from, bytes));
      if (type === "L") longName = field(body, 0, body.length);
      else {
        for (const [key, value] of paxRecords(body)) {
          if (key === "path") longName = value;
          else if (key === "size") longSize = Number(value);
        }
      }
      at = next;
      continue;
    }
    if (type !== "g") {
      const prefix = field(header, 257, 5) === "ustar" ? field(header, 345, 155) : "";
      const short = field(header, 0, 100);
      const name = (longName ?? (prefix === "" ? short : `${prefix}/${short}`)).replace(
        /^\.\//,
        "",
      );
      longName = undefined;
      longSize = undefined;
      const slash = name.indexOf("/");
      const top = slash < 0 ? name : name.slice(0, slash);
      const path = slash < 0 ? "" : name.slice(slash + 1);
      if (type === "0" || type === "\0") {
        root ??= top;
        if (path === "" || top !== root || !safe(path)) {
          problems.push({ code: "unsafe_path", path: name.slice(0, 300) });
        } else if (files.has(path)) problems.push({ code: "listed_twice", path });
        else {
          if (files.size >= MAX_BAG_FILES) throw new BagOpenError("too_many_files");
          files.set(path, { path, size: bytes, at: from });
        }
      } else if (type !== "5") problems.push({ code: "unsafe_path", path: name.slice(0, 300) });
    }
    at = next;
  }
  if (!ended) throw new BagOpenError(files.size === 0 ? "not_a_bag" : "broken_archive");
  if (!files.has("bagit.txt")) throw new BagOpenError("not_a_bag");
  return { files, problems };
}

function* paxRecords(body: Buffer): Iterable<readonly [string, string]> {
  let at = 0;
  while (at < body.length) {
    const space = body.indexOf(32, at);
    const length = space < 0 ? NaN : Number(body.subarray(at, space).toString("latin1"));
    if (!Number.isSafeInteger(length) || length <= space - at || at + length > body.length) return;
    const record = body.subarray(space + 1, at + length - 1).toString("utf8");
    const equals = record.indexOf("=");
    if (equals > 0) yield [record.slice(0, equals), record.slice(equals + 1)];
    at += length;
  }
}

// ------------------------------------------------------------------ checking

const ALGORITHMS: Readonly<Record<string, { readonly name: string; readonly hex: number }>> = {
  sha512: { name: "sha512", hex: 128 },
  sha256: { name: "sha256", hex: 64 },
  sha1: { name: "sha1", hex: 40 },
  md5: { name: "md5", hex: 32 },
};

/** What the bag's own tag files say, read once a run. */
interface Said {
  /** Every checksum the manifests give, by path, as `[algorithm, hex]`. */
  readonly sums: ReadonlyMap<string, readonly (readonly [string, string])[]>;
  readonly problems: readonly BagProblem[];
}

async function whole(bag: OpenBag, path: string, max: number): Promise<Buffer | undefined> {
  const file = bag.files.get(path);
  if (file === undefined || file.size > max) return undefined;
  const parts: Uint8Array[] = [];
  for await (const part of bag.read(file)) parts.push(part);
  return Buffer.concat(parts);
}

/** Reads the bag's tag files and compares what they list with what is there. */
async function readTags(bag: OpenBag): Promise<Said> {
  const problems: BagProblem[] = [...bag.problems];
  const sums = new Map<string, (readonly [string, string])[]>();
  const bagit = (await whole(bag, "bagit.txt", 10_000))?.toString("utf8") ?? "";
  if (
    !/^BagIt-Version: (0\.97|1\.0)\r?\n/.test(bagit) ||
    !/^Tag-File-Character-Encoding: UTF-8\r?$/m.test(bagit)
  ) {
    problems.push({ code: "bad_bagit_txt", path: "bagit.txt" });
  }
  if (bag.files.has("fetch.txt")) problems.push({ code: "fetch_not_supported", path: "fetch.txt" });

  const manifests = [...bag.files.keys()].filter((p) => /^(tag)?manifest-[a-z0-9]+\.txt$/.test(p));
  const payload = manifests.filter((p) => !p.startsWith("tag"));
  if (payload.length === 0) problems.push({ code: "no_manifest" });
  const data = [...bag.files.keys()].filter((p) => p.startsWith("data/"));
  for (const name of manifests) {
    const tags = name.startsWith("tag");
    const algorithm = ALGORITHMS[/-([a-z0-9]+)\.txt$/.exec(name)?.[1] ?? ""];
    const text = (await whole(bag, name, MAX_MANIFEST_BYTES))?.toString("utf8");
    if (algorithm === undefined || text === undefined) {
      problems.push({ code: "bad_manifest", path: name });
      continue;
    }
    const listed = new Set<string>();
    let at = 0;
    while (at < text.length) {
      const end = text.indexOf("\n", at);
      const line = text.slice(at, end < 0 ? text.length : end).replace(/\r$/, "");
      at = end < 0 ? text.length : end + 1;
      if (line === "") continue;
      const m = /^([0-9a-fA-F]+)\s+\*?(.+)$/.exec(line);
      const sum = m?.[1]?.toLowerCase() ?? "";
      const path = (m?.[2] ?? "")
        .replace(/^\.\//, "")
        .replace(/%0D/gi, "\r")
        .replace(/%0A/gi, "\n")
        .replace(/%25/g, "%");
      const right = tags
        ? !path.startsWith("data/") && !path.startsWith("tagmanifest-")
        : path.startsWith("data/");
      if (sum.length !== algorithm.hex || !right || listed.has(path)) {
        problems.push({ code: "bad_manifest", path: name, detail: path.slice(0, 200) });
        continue;
      }
      listed.add(path);
      if (!bag.files.has(path)) {
        problems.push({ code: "missing_file", path, detail: name });
        continue;
      }
      const known = sums.get(path);
      if (known === undefined) sums.set(path, [[algorithm.name, sum]]);
      else known.push([algorithm.name, sum]);
    }
    if (tags) {
      for (const p of payload) {
        if (!listed.has(p)) {
          problems.push({ code: "manifest_not_in_tag_manifest", path: p, detail: name });
        }
      }
    } else {
      for (const p of data) {
        if (!listed.has(p)) problems.push({ code: "not_in_manifest", path: p, detail: name });
      }
    }
  }

  const info = (await whole(bag, "bag-info.txt", 1024 * 1024))?.toString("utf8") ?? "";
  const oxum = /^Payload-Oxum: *([0-9]+)\.([0-9]+)\r?$/m.exec(info);
  if (oxum !== null) {
    const bytes = data.reduce((sum, p) => sum + (bag.files.get(p)?.size ?? 0), 0);
    if (Number(oxum[1]) !== bytes || Number(oxum[2]) !== data.length) {
      problems.push({
        code: "wrong_total",
        path: "bag-info.txt",
        detail: `${String(bytes)}.${String(data.length)}`,
      });
    }
  }
  return { sums, problems };
}

const XML_FILE = /^(?:data\/[^/]+\/)?(mets|premis)\.xml$/;

/**
 * Checks `bag` from where `from` got to, until it is done or `goOn` says to
 * stop (asked between files). Give the report back as `from` to go on.
 */
export async function checkBag(
  bag: OpenBag,
  from: BagCheckProgress = NOTHING_CHECKED,
  goOn: () => boolean = () => true,
): Promise<BagCheckReport> {
  const problems = [...from.problems];
  let problemCount = from.problemCount;
  const add = (p: BagProblem): void => {
    problemCount++;
    if (problems.length < MAX_PROBLEMS) problems.push(p);
  };
  const files = [...bag.files.values()].sort((a, b) =>
    typeof a.at === "number" && typeof b.at === "number" ? a.at - b.at : a.path < b.path ? -1 : 1,
  );
  const xml = files.filter((f) => XML_FILE.test(f.path));
  const small = xml.filter((f) => f.size <= MAX_XML_BYTES);
  const batches = batchesOf(small);
  const total = files.length + batches.length;
  let { done } = from;

  const said = await readTags(bag);
  // Found again by every run; counted by the first.
  if (done === 0) for (const p of said.problems) add(p);

  while (done < files.length && goOn()) {
    const file = files[done];
    if (file === undefined) break;
    const sums = said.sums.get(file.path) ?? [];
    if (sums.length > 0) {
      const hashes = new Map<string, Hash>(sums.map(([name]) => [name, createHash(name)]));
      let read = true;
      try {
        for await (const chunk of bag.read(file)) {
          for (const hash of hashes.values()) hash.update(chunk);
        }
      } catch {
        read = false;
        add({ code: "unreadable", path: file.path });
      }
      if (read) {
        const made = new Map([...hashes].map(([name, hash]) => [name, hash.digest("hex")]));
        const wrong = sums.filter(([name, sum]) => made.get(name) !== sum).map(([name]) => name);
        if (wrong.length > 0) {
          add({ code: "wrong_checksum", path: file.path, detail: wrong.join(", ") });
        }
      }
    }
    done++;
  }
  while (done >= files.length && done < total && goOn()) {
    const batch = batches[done - files.length] ?? [];
    for (const p of await checkXml(bag, batch, said)) add(p);
    done++;
  }
  return {
    done,
    problems,
    problemCount,
    finished: done >= total,
    total,
    files: files.length,
    bytes: files.reduce((sum, f) => sum + f.size, 0),
    metadataFiles: xml.length,
    tooLarge: xml.length - small.length,
  };
}

function batchesOf(files: readonly BagFile[]): BagFile[][] {
  const out: BagFile[][] = [];
  for (const kind of ["mets", "premis"]) {
    let batch: BagFile[] = [];
    let bytes = 0;
    for (const f of files.filter((x) => x.path.endsWith(`${kind}.xml`))) {
      if (batch.length > 0 && (batch.length >= XML_BATCH || bytes + f.size > XML_BATCH_BYTES)) {
        out.push(batch);
        batch = [];
        bytes = 0;
      }
      batch.push(f);
      bytes += f.size;
    }
    if (batch.length > 0) out.push(batch);
  }
  return out;
}

/** Checks METS or PREMIS files against their schema, and a METS file's links against the bag. */
async function checkXml(
  bag: OpenBag,
  batch: readonly BagFile[],
  said: Said,
): Promise<BagProblem[]> {
  const problems: BagProblem[] = [];
  const texts: { readonly path: string; readonly xml: string }[] = [];
  for (const file of batch) {
    const xml = (await whole(bag, file.path, MAX_XML_BYTES).catch(() => undefined))?.toString(
      "utf8",
    );
    // A doctype could name files or grow without end; neither standard has one.
    if (xml === undefined || /<!DOCTYPE/i.test(xml)) {
      problems.push({ code: "bad_xml", path: file.path, detail: "It can't be read safely." });
      continue;
    }
    texts.push({ path: file.path, xml });
  }
  const mets = batch[0]?.path.endsWith("mets.xml") === true;
  for (const found of await schemaProblems(mets ? "mets" : "premis", texts)) problems.push(found);
  if (!mets) return problems;
  for (const { path, xml } of texts) {
    const parsed = parseXml(xml);
    if (!parsed.ok) {
      problems.push({ code: "bad_xml", path, detail: "It isn't well-formed XML." });
      continue;
    }
    const folder = dirname(path) === "." ? "" : `${dirname(path)}/`;
    for (const link of metsLinks(parsed.value)) {
      // `./files/x` and `../<record>/x` name a file here as well.
      const target = posix.normalize(`${folder}${link.path}`);
      const known = said.sums.get(target)?.find(([name]) => name === "sha256")?.[1];
      const wrong =
        !bag.files.has(target) ||
        (link.sha256 !== null && known !== undefined && known !== link.sha256);
      if (wrong) problems.push({ code: "mets_wrong_file", path, detail: link.path.slice(0, 200) });
    }
  }
  return problems;
}

const SCHEMAS = fileURLToPath(new URL("../vendor/schemas/", import.meta.url));
const XLINK_ADDRESS = "http://www.loc.gov/standards/xlink/xlink.xsd";

/** What the standard's schema says is wrong with each document, a line a document. */
async function schemaProblems(
  kind: "mets" | "premis",
  documents: readonly { readonly path: string; readonly xml: string }[],
): Promise<BagProblem[]> {
  if (documents.length === 0) return [];
  // Loaded from its own folder, never bundled: it starts a worker from a file beside it.
  const { validateXML } = createRequire(import.meta.url)(
    "xmllint-wasm",
  ) as typeof import("xmllint-wasm");
  const name = kind === "mets" ? "mets.xsd" : "premis-v3-0.xsd";
  const schema = await readFile(join(SCHEMAS, name), "utf8");
  const result = await validateXML({
    // Plain names, so the answer says which document without the bag's own paths.
    xml: documents.map((d, i) => ({ fileName: `${String(i)}.xml`, contents: d.xml })),
    schema: [{ fileName: name, contents: schema.replace(XLINK_ADDRESS, "xlink-attributes.xsd") }],
    ...(kind === "mets"
      ? {
          preload: [
            {
              fileName: "xlink-attributes.xsd",
              contents: await readFile(join(SCHEMAS, "xlink-attributes.xsd"), "utf8"),
            },
          ],
        }
      : {}),
    initialMemoryPages: 256,
    maxMemoryPages: 8_192,
  });
  if (result.valid) return [];
  const byFile = new Map<string, string>();
  for (const error of result.errors) {
    const file = basename(error.loc?.fileName ?? "");
    if (!byFile.has(file)) byFile.set(file, error.message.trim());
  }
  const out: BagProblem[] = [];
  for (const [i, d] of documents.entries()) {
    const message = byFile.get(`${String(i)}.xml`);
    if (message !== undefined) {
      out.push({
        code: "bad_xml",
        path: d.path,
        detail: message.replace(/\s+/g, " ").slice(0, 300),
      });
    }
  }
  // Something was wrong that names no document: said of the first.
  if (out.length === 0) {
    const [first] = documents;
    if (first !== undefined) {
      const detail = (result.errors[0]?.message ?? "It doesn't follow its schema.").trim();
      out.push({ code: "bad_xml", path: first.path, detail: detail.slice(0, 300) });
    }
  }
  return out;
}
