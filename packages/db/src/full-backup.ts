/**
 * A full system backup (T-130c, D-286): the database backup (backup.ts),
 * every stored file and the settings without passwords or keys, in one tar
 * archive with a manifest of checksums:
 *
 *     oculus-full/README.txt                what this is and how to restore it
 *     oculus-full/database.oculus-backup    the database (D-064's own file, checked by itself)
 *     oculus-full/settings.txt              OCULUS_ settings, secrets left out
 *     oculus-full/files/<org>/<area>/…      every stored file: originals (sha256),
 *                                           thumbnails and zoom images (iiif)
 *     oculus-full/MANIFEST.json             last: every entry's size and SHA-256
 *
 * Originals, deed scans, site logos and media are all in the store's
 * `sha256` area (named by their own SHA-256, which a restore checks again);
 * the `incoming` uploads in progress and the `trash` of removed files are
 * left out, as are the store's own marker files (a restored store is bound
 * again by `npm run files:adopt`).
 *
 * The size is worked out first (the database's size on the server plus
 * every file's) and the backup refused with `not_enough_space` when the
 * backup folder's disk has less free than that and a margin. The archive is
 * written to a temporary file (0600) next to the destination, synced, then
 * hard-linked into place, so the destination either doesn't exist or is
 * complete, and is never overwritten.
 *
 * A files folder that isn't the database's own (its marker, `STORE_MARKER`
 * in the service's file-store.ts, is missing or another install's: a disk
 * that isn't there, say) is refused with `files_missing`, since a backup
 * without the files would pass for a good one and push the good ones out
 * (S-1851).
 *
 * **Paused and carried on (S-3190).** With `resumable`, the temporary file
 * keeps one name (`.<name>.partial`) and beside it a journal
 * (`.<name>.journal`) lists every entry that is wholly in it and on the
 * disk. Making the same backup again finds both, cuts the archive back to
 * the last listed entry and carries on after it. The database's copy is the
 * one made at the start; files added since are in the backup too, as with
 * any file added while a backup is made. With neither file there, it starts
 * from the beginning. The journal and the unfinished file are deleted when
 * the backup is finished or fails.
 */
import { createHash, randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import {
  link,
  lstat,
  open,
  readdir,
  readFile,
  rm,
  statfs,
  type FileHandle,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { trackPath } from "./backup-cleanup.js";
import { ARCHIVE_END, entryHeader, padding } from "./backup-archive.js";
import { backup as databaseBackup, BackupError } from "./backup.js";
import { openDatabase } from "./client.js";
import type { BackupProgress } from "./scheduled-backups.js";
import { sql } from "./sql.js";
import { readFileStoreBinding } from "./stored-files.js";

/** A full backup's own refusal (a database backup's are BackupError's). */
export class FullBackupError extends Error {
  constructor(
    readonly code:
      | "not_enough_space"
      | "bad_archive"
      | "files_not_empty"
      | "files_missing"
      | "files_unfinished"
      | "bad_file",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "FullBackupError";
  }
}

/** Thrown when a resumable backup was put aside with its unfinished file kept (S-3190). */
export class FullBackupPaused extends Error {
  constructor() {
    super("the backup was paused");
    this.name = "FullBackupPaused";
  }
}

export const FULL_FORMAT = "oculus-full-backup";
export const FULL_FORMAT_VERSION = 1;
export const FULL_ROOT = "oculus-full";

/** The store's areas a full backup holds (file-store.ts's layout). */
export const STORE_AREAS = Object.freeze(["sha256", "thumbnails", "iiif"] as const);

const ORG = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The most stored files a full backup lists (a guard against a runaway folder). */
export const MAX_FULL_FILES = 5_000_000;
/** Free space kept on top of the estimate: 10 % and 256 MiB. */
const MARGIN_BYTES = 256 * 1024 * 1024;

export interface ManifestEntry {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface FullManifest {
  readonly format: typeof FULL_FORMAT;
  readonly formatVersion: number;
  readonly createdAt: string;
  readonly entries: readonly ManifestEntry[];
  /** Stored files left out because they weren't plain files (a link, say). */
  readonly skipped: number;
  /**
   * Originals whose bytes were no longer what their name says when they were
   * backed up (a failing disk): kept as they are, and named here, so that one
   * of them never keeps the rest from being put back (S-1440).
   */
  readonly damaged?: readonly string[];
}

const SHA = /^[0-9a-f]{64}$/;

/**
 * A stored file's parts (organization, area, the rest) when its place in the
 * files folder is one a full backup holds; undefined otherwise. A restore
 * refuses a backup with any other, so none is ever put in one (S-1440).
 */
export function storedFileParts(rel: string): readonly string[] | undefined {
  const parts = rel.split("/");
  const [org, area, ...rest] = parts;
  if (org === undefined || !ORG.test(org)) return undefined;
  if (area === undefined || !(STORE_AREAS as readonly string[]).includes(area)) return undefined;
  if (rest.length === 0 || rest.length > 6) return undefined;
  if (area === "sha256") {
    const [two, hash] = rest;
    if (rest.length !== 2 || hash === undefined || !SHA.test(hash) || two !== hash.slice(0, 2)) {
      return undefined;
    }
  }
  return parts;
}

interface StoredFile {
  /** Relative to the files folder, with `/`. */
  readonly rel: string;
  readonly abs: string;
  readonly bytes: number;
}

/** Whether an error says only that the file or folder isn't there (any more). */
function isGone(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

/**
 * Every stored file to back up, under `<org>/<area>/…`: plain files only,
 * names of the store's own shape; links and anything else are counted as
 * skipped, never followed, and so is a file or folder removed while the
 * list is made (a picture drawn again, the purge). A folder that is there
 * and can't be read is an error, never an empty one (S-1851).
 */
export async function storedFiles(
  filesDir: string,
  signal?: AbortSignal,
  /** Stop listing after this many (an estimate in a web request); then `partial`. */
  limit = MAX_FULL_FILES,
): Promise<{ files: StoredFile[]; skipped: number; partial?: true }> {
  const files: StoredFile[] = [];
  const state: { partial: boolean } = { partial: false };
  /** Whether the listing reached its limit (read afresh after each await). */
  const capped = (): boolean => state.partial;
  let skipped = 0;
  const walk = async (abs: string, rel: string, depth: number): Promise<void> => {
    signal?.throwIfAborted();
    if (capped()) return;
    const entries = await readdir(abs, { withFileTypes: true }).catch((error: unknown) => {
      if (isGone(error)) return undefined;
      throw error;
    });
    if (entries === undefined) {
      skipped++;
      return;
    }
    for (const e of entries) {
      if (capped()) return;
      if (!NAME.test(e.name)) {
        skipped++;
        continue;
      }
      const childAbs = join(abs, e.name);
      const childRel = `${rel}/${e.name}`;
      if (e.isDirectory() && depth < 6) {
        await walk(childAbs, childRel, depth + 1);
      } else if (e.isFile() && storedFileParts(childRel) !== undefined) {
        const stat = await lstat(childAbs).catch((error: unknown) => {
          if (isGone(error)) return undefined;
          throw error;
        });
        if (stat?.isFile() !== true) {
          skipped++;
          continue;
        }
        files.push({ rel: childRel, abs: childAbs, bytes: stat.size });
        if (files.length >= limit) {
          if (limit === MAX_FULL_FILES) throw new BackupError("write_failed", "too many files");
          state.partial = true;
          return;
        }
      } else {
        skipped++;
      }
    }
  };
  let orgs;
  try {
    orgs = await readdir(filesDir, { withFileTypes: true });
  } catch (error) {
    if (isGone(error)) return { files, skipped };
    throw error;
  }
  for (const org of orgs) {
    if (!org.isDirectory() || !ORG.test(org.name)) continue;
    for (const area of STORE_AREAS) {
      const abs = join(filesDir, org.name, area);
      let stat;
      try {
        stat = await lstat(abs);
      } catch (error) {
        if (isGone(error)) continue;
        throw error;
      }
      if (!stat.isDirectory()) {
        skipped++;
        continue;
      }
      if (state.partial) break;
      await walk(abs, `${org.name}/${area}`, 0);
    }
  }
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return state.partial ? { files, skipped, partial: true } : { files, skipped };
}

/** Names of settings whose value may be a password, a key or a connection with one. */
const SECRET_NAME =
  /(URL|PASSWORD|PASS|SECRET|KEY|TOKEN|CREDENTIAL|AUTH|USER|DSN|COOKIE|SALT|PRIVATE|SMTP|MAIL)/i;

/**
 * The OCULUS_ settings as `NAME=value` lines, with the value of every one
 * that may hold a password, a key or a connection string left out (its name
 * kept, so the restorer knows to set it again).
 */
export function settingsText(env: Readonly<Record<string, string | undefined>>): string {
  const lines = [
    "# Oculus's settings when this backup was made. Passwords, secret keys,",
    "# connection strings and mail settings are left out (marked below): set",
    "# them again on the server you restore to.",
  ];
  for (const name of Object.keys(env).sort()) {
    if (!/^OCULUS_[A-Z0-9_]{1,64}$/.test(name)) continue;
    const value = env[name] ?? "";
    const plain =
      !SECRET_NAME.test(name) &&
      !value.includes("://") &&
      !value.includes("@") &&
      /^[\x20-\x7e]{0,500}$/.test(value);
    lines.push(plain ? `${name}=${value}` : `${name}=(left out: may hold a password or secret)`);
  }
  return lines.join("\n") + "\n";
}

const README = `This is a full backup of an Oculus install: the database, every stored
file and the settings without passwords or secret keys.

It holds every private record, donor detail and account of the install. Keep it
private, and keep a copy somewhere other than the server.

To put it back on a server with Oculus installed (an empty database and an empty
files folder), see "Restoring a backup" in Oculus's staff guide:

    npm run restore -- <this file> --files-into <empty files folder>

MANIFEST.json lists every file in this archive with its size and SHA-256.
`;

export interface FullBackupOptions {
  /** The owner's connection (backup.ts). */
  readonly connectionString: string;
  /** The destination; must not exist. */
  readonly file: string;
  /** The stored files' folder (`OCULUS_FILES_DIR`); left out: no files. */
  readonly filesDir?: string;
  /** The settings written to settings.txt (secrets left out). */
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly signal?: AbortSignal;
  /** The database's size in bytes (tests); default asked of the server. */
  readonly databaseBytes?: number;
  /** Free bytes on the destination's disk (tests); default from statfs. */
  readonly freeBytes?: number;
  /** Makes the database backup (tests). */
  readonly makeDatabase?: (file: string, signal?: AbortSignal) => Promise<void>;
  /** Told how far it is, often: keep it quick. */
  readonly onProgress?: (progress: BackupProgress) => void;
  /** Makes it one that can be put aside and carried on (S-3190). */
  readonly resumable?: {
    /** Asked before each piece of a file: true puts the backup aside (`FullBackupPaused`). */
    readonly pausing: () => boolean;
    /** Asked when `signal` ended it: true keeps the unfinished file. */
    readonly keepWhenStopped: () => boolean;
  };
}

/** The unfinished file and its journal of a resumable backup at `file`. */
export function partialPaths(file: string): { readonly partial: string; readonly journal: string } {
  const at = join(dirname(file), `.${basename(file)}`);
  return { partial: `${at}.partial`, journal: `${at}.journal` };
}

/** Deletes what an unfinished resumable backup at `file` left in the folder. */
export async function removePartial(file: string): Promise<void> {
  const { partial, journal } = partialPaths(file);
  // The journal last: while it is there, the rest is known to be this backup's.
  await removeDatabaseTemps(file);
  await rm(partial, { force: true });
  await rm(journal, { force: true });
}

/** The database copy of a resumable backup and backup.ts's own temporary file for it. */
async function removeDatabaseTemps(file: string): Promise<void> {
  const dir = dirname(file);
  const own = `.${basename(file)}.database`;
  const names = await readdir(dir).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  });
  for (const name of names) {
    if (name === own || (name.startsWith(`.${own}.`) && name.endsWith(".partial"))) {
      await rm(join(dir, name), { force: true });
    }
  }
}

/** How often the database's copy is measured while it is made. */
const MEASURE_MS = 2000;

/**
 * Says how large backup.ts's temporary file for `file` has become while
 * `work` runs: how far a dump will go isn't known, only how far it has come.
 */
export async function measuringDatabase<T>(
  file: string,
  onBytes: ((bytes: number) => void) | undefined,
  work: () => Promise<T>,
): Promise<T> {
  if (onBytes === undefined) return work();
  const prefix = `.${basename(file)}.`;
  const measure = async (): Promise<void> => {
    for (const name of await readdir(dirname(file))) {
      if (!name.startsWith(prefix) || !name.endsWith(".partial")) continue;
      onBytes((await lstat(join(dirname(file), name))).size);
    }
  };
  onBytes(0);
  const timer = setInterval(() => void measure().catch(() => undefined), MEASURE_MS);
  timer.unref();
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}

/** The estimated size of a full backup, in bytes, and what it holds. */
export async function estimateFullBackup(
  connectionString: string | undefined,
  filesDir: string | undefined,
  databaseBytes?: number,
  /** The most files to list (a web request's estimate); beyond it the estimate is `partial`. */
  limit?: number,
): Promise<{ bytes: number; files: number; databaseBytes: number; partial?: true }> {
  let dbBytes = databaseBytes ?? 0;
  if (databaseBytes === undefined && connectionString !== undefined) {
    const db = openDatabase(connectionString, { max: 1 });
    try {
      const rows = await db.rows<{ n: string }>(
        sql`SELECT pg_catalog.pg_database_size(pg_catalog.current_database())::text AS n`,
      );
      dbBytes = Number(rows[0]?.n ?? "0");
    } finally {
      await db.close();
    }
  }
  const listed: { files: StoredFile[]; partial?: true } =
    filesDir === undefined ? { files: [] } : await storedFiles(filesDir, undefined, limit);
  const fileBytes = listed.files.reduce((sum, f) => sum + f.bytes + 3 * 512, 0);
  // The database's dump is on the disk twice while the archive is written
  // (its temporary file, and its copy in the archive).
  return {
    bytes: 2 * dbBytes + fileBytes + 64 * 1024,
    files: listed.files.length,
    databaseBytes: dbBytes,
    ...(listed.partial ? { partial: true as const } : {}),
  };
}

/** The files folder's marker (service `file-store.ts`): the install's ID on its first line. */
const STORE_MARKER = ".oculus-store-id";

/**
 * Refuses a files folder that isn't the one this database's files are in:
 * its marker is gone (the folder is missing, or empty because its disk isn't
 * there) or names another install. A database that never had a files folder
 * has nothing to miss (S-1851).
 */
async function checkFilesFolder(connectionString: string, filesDir: string): Promise<void> {
  const db = openDatabase(connectionString, { max: 1 });
  let bound: string | undefined;
  try {
    bound = await readFileStoreBinding(db).catch((error: unknown) => {
      // A database from before there were stored files.
      if ((error as { code?: unknown }).code === "42P01") return undefined;
      throw error;
    });
  } finally {
    await db.close();
  }
  if (bound === undefined) return;
  let marker = "";
  try {
    const path = join(filesDir, STORE_MARKER);
    if ((await lstat(path)).isFile()) marker = await readFile(path, "utf8");
  } catch (error) {
    if (!isGone(error)) throw error;
  }
  if (marker.split("\n")[0]?.trim() !== bound) {
    throw new FullBackupError(
      "files_missing",
      "the stored files' folder isn't there, or isn't this install's",
    );
  }
}

/** Writes all of `data` at the handle's position, tracking the hash and the count. */
class ArchiveWriter {
  constructor(
    private readonly handle: FileHandle,
    public written = 0,
  ) {}
  async write(data: Buffer): Promise<void> {
    let done = 0;
    while (done < data.length) {
      const { bytesWritten } = await this.handle.write(
        data,
        done,
        data.length - done,
        this.written,
      );
      done += bytesWritten;
      this.written += bytesWritten;
    }
  }
}

/** Copies exactly `bytes` of `source` into the archive, returning its SHA-256. */
async function copyEntry(
  out: ArchiveWriter,
  source: FileHandle,
  bytes: number,
  between: (copied: number) => void,
): Promise<string> {
  const hash = createHash("sha256");
  const chunk = Buffer.alloc(1024 * 1024);
  let at = 0;
  while (at < bytes) {
    between(at);
    const { bytesRead } = await source.read(chunk, 0, Math.min(chunk.length, bytes - at), at);
    if (bytesRead === 0)
      throw new BackupError("write_failed", "a stored file got shorter while it was copied");
    const piece = chunk.subarray(0, bytesRead);
    hash.update(piece);
    await out.write(piece);
    at += bytesRead;
  }
  await out.write(Buffer.alloc(padding(bytes)));
  return hash.digest("hex");
}

async function addBytes(out: ArchiveWriter, path: string, data: Buffer, entries: ManifestEntry[]) {
  await out.write(entryHeader(path, data.length));
  await out.write(data);
  await out.write(Buffer.alloc(padding(data.length)));
  entries.push({
    path,
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
  });
}

async function addFile(
  out: ArchiveWriter,
  path: string,
  abs: string,
  entries: ManifestEntry[],
  between: (copied: number) => void,
): Promise<void> {
  const source = await open(abs, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const stat = await source.stat();
    if (!stat.isFile()) throw new BackupError("write_failed", "a stored file isn't a plain file");
    await out.write(entryHeader(path, stat.size));
    const sha256 = await copyEntry(out, source, stat.size, between);
    entries.push({ path, bytes: stat.size, sha256 });
  } finally {
    await source.close();
  }
}

const JOURNAL_HEAD = JSON.stringify({ format: "oculus-full-journal", version: 1 });
/** The archive is put on the disk and the journal brought up to date this often. */
const JOURNAL_BYTES = 64 * 1024 * 1024;
const JOURNAL_MS = 5000;

interface JournalLine extends ManifestEntry {
  /** Where the entry ends in the archive. */
  readonly end: number;
}

/** A journal's entries, in order; a last line cut short by a killed process is left out. */
function journalEntries(text: string): JournalLine[] | undefined {
  const [head, ...lines] = text.split("\n");
  if (head !== JOURNAL_HEAD) return undefined;
  const entries: JournalLine[] = [];
  let last = 0;
  for (const line of lines) {
    let e: Partial<JournalLine> | null;
    try {
      e = JSON.parse(line) as Partial<JournalLine> | null;
    } catch {
      break;
    }
    if (
      typeof e?.path !== "string" ||
      !e.path.startsWith(`${FULL_ROOT}/`) ||
      typeof e.sha256 !== "string" ||
      !SHA.test(e.sha256) ||
      !Number.isSafeInteger(e.bytes) ||
      !Number.isSafeInteger(e.end) ||
      (e.end ?? 0) <= last
    ) {
      break;
    }
    last = e.end ?? 0;
    entries.push({ path: e.path, bytes: e.bytes ?? 0, sha256: e.sha256, end: last });
  }
  return entries;
}

/** Keeps the journal: entries are listed only once their bytes are on the disk. */
class Journal {
  private listed: number;
  private syncedAt: number;
  private at = Date.now();
  constructor(
    private readonly archive: FileHandle,
    private readonly handle: FileHandle,
    private readonly out: ArchiveWriter,
    private readonly entries: readonly ManifestEntry[],
    private readonly ends: number[],
  ) {
    this.listed = entries.length;
    this.syncedAt = out.written;
  }
  /** Call after each whole entry. */
  async added(): Promise<void> {
    while (this.ends.length < this.entries.length) this.ends.push(this.out.written);
    if (this.out.written - this.syncedAt >= JOURNAL_BYTES || Date.now() - this.at >= JOURNAL_MS) {
      await this.save();
    }
  }
  async save(): Promise<void> {
    if (this.listed === this.ends.length) return;
    await this.archive.sync();
    const lines = this.ends
      .slice(this.listed)
      .map((end, i) => `${JSON.stringify({ ...this.entries[this.listed + i], end })}\n`);
    await this.handle.appendFile(lines.join(""));
    await this.handle.sync();
    this.listed = this.ends.length;
    this.syncedAt = this.out.written;
    this.at = Date.now();
  }
}

/** Opens an unfinished backup and cuts it back to its last whole entry; undefined when there is none. */
async function openPartial(
  file: string,
): Promise<
  { archive: FileHandle; journal: FileHandle; entries: ManifestEntry[]; ends: number[] } | undefined
> {
  const paths = partialPaths(file);
  let lines: JournalLine[] | undefined;
  try {
    if (!(await lstat(paths.journal)).isFile()) return undefined;
    lines = journalEntries(await readFile(paths.journal, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  if (lines === undefined) return undefined;
  const flags = fsConstants.O_RDWR | fsConstants.O_NOFOLLOW;
  let archive: FileHandle;
  try {
    archive = await open(paths.partial, flags);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  let journal: FileHandle | undefined;
  try {
    const { size } = await archive.stat();
    const whole = lines.filter((l) => l.end <= size);
    await archive.truncate(whole.at(-1)?.end ?? 0);
    // Written again whole, so a line cut short is never joined to the next.
    journal = await open(paths.journal, flags | fsConstants.O_APPEND);
    await journal.truncate(0);
    await journal.appendFile(
      [JOURNAL_HEAD, ...whole.map((l) => JSON.stringify(l))].join("\n") + "\n",
    );
    await journal.sync();
    return {
      archive,
      journal,
      entries: whole.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
      ends: whole.map((l) => l.end),
    };
  } catch (error) {
    await journal?.close().catch(() => undefined);
    await archive.close().catch(() => undefined);
    throw error;
  }
}

/** Makes a full backup at `options.file`. */
export async function fullBackup(
  options: FullBackupOptions,
): Promise<{ file: string; manifest: FullManifest; bytes: number }> {
  const { file, signal, resumable, onProgress } = options;
  const dir = dirname(file);
  const stamp = randomBytes(6).toString("hex");
  const paths = partialPaths(file);
  const temp =
    resumable === undefined ? join(dir, `.${basename(file)}.${stamp}.partial`) : paths.partial;
  const dbTemp =
    resumable === undefined
      ? join(dir, `.${basename(file)}.${stamp}.database`)
      : join(dir, `.${basename(file)}.database`);
  try {
    await lstat(file);
    throw new BackupError("exists", "a file with that name already exists");
  } catch (error) {
    if (error instanceof BackupError) throw error;
  }
  const { filesDir } = options;
  // Not for a test's stand-in, which has no database to ask.
  if (filesDir !== undefined && options.databaseBytes === undefined) {
    await checkFilesFolder(options.connectionString, filesDir);
  }
  const listed = async (): Promise<{ files: StoredFile[]; skipped: number }> =>
    filesDir === undefined ? { files: [], skipped: 0 } : storedFiles(filesDir, signal);

  let handle: FileHandle | undefined;
  // Removed on the way out, even when the process is told to exit now. Not an
  // unfinished backup that can be carried on: the next run needs it (S-3190).
  const untrack = [trackPath(dbTemp), ...(resumable === undefined ? [trackPath(temp)] : [])];
  let journalHandle: FileHandle | undefined;
  let journal: Journal | undefined;
  let keep = false;
  const ends: number[] = [];
  const entries: ManifestEntry[] = [];
  try {
    if (resumable !== undefined) {
      const found = await openPartial(file);
      if (found !== undefined) {
        handle = found.archive;
        journalHandle = found.journal;
        entries.push(...found.entries);
        ends.push(...found.ends);
      }
      await removeDatabaseTemps(file);
    }
    const have = new Map(entries.map((e) => [e.path, e]));
    const databasePath = `${FULL_ROOT}/database.oculus-backup`;
    const before = (await listed()).files.filter((f) => !have.has(`${FULL_ROOT}/files/${f.rel}`));
    const estimate = have.has(databasePath)
      ? { bytes: 64 * 1024 }
      : await estimateFullBackup(options.connectionString, undefined, options.databaseBytes);
    const needed = estimate.bytes + before.reduce((sum, f) => sum + f.bytes + 3 * 512, 0);
    let free = options.freeBytes;
    if (free === undefined) {
      const disk = await statfs(dir);
      free = disk.bavail * disk.bsize;
    }
    if (free < needed * 1.1 + MARGIN_BYTES) {
      throw new FullBackupError("not_enough_space", "not enough free space for the full backup");
    }

    // The journal is there from the start, so a backup ended while the
    // database is copied is known to be one to carry on.
    if (resumable !== undefined && handle === undefined) {
      await rm(paths.partial, { force: true });
      await rm(paths.journal, { force: true });
      journalHandle = await open(paths.journal, "wx", 0o600);
      await journalHandle.appendFile(`${JOURNAL_HEAD}\n`);
      handle = await open(temp, "wx", 0o600);
    }
    if (!have.has(databasePath)) {
      const makeDatabase =
        options.makeDatabase ??
        (async (target: string, s?: AbortSignal) => {
          await databaseBackup({
            connectionString: options.connectionString,
            file: target,
            ...(s === undefined ? {} : { signal: s }),
          });
        });
      await measuringDatabase(
        dbTemp,
        onProgress === undefined
          ? undefined
          : (bytesDone) => {
              onProgress({ step: "database", filesDone: 0, bytesDone });
            },
        () => makeDatabase(dbTemp, signal),
      );
    }
    // Listed again now: a file added while the database was read may have its
    // row in the backup, and must be in it too (S-1440). One removed since is
    // still on the disk (the purge waits a week).
    const { files, skipped } = await listed();
    handle ??= await open(temp, "wx", 0o600);
    const out = new ArchiveWriter(handle, ends.at(-1) ?? 0);
    if (journalHandle !== undefined) {
      journal = new Journal(handle, journalHandle, out, entries, ends);
    }

    const databaseSize = have.get(databasePath)?.bytes ?? (await lstat(dbTemp)).size;
    const filePath = (f: StoredFile): string => `${FULL_ROOT}/files/${f.rel}`;
    const kept = files.filter((f) => have.has(filePath(f)));
    let filesDone = kept.length;
    let bytesDone =
      kept.reduce((sum, f) => sum + f.bytes, 0) + (have.has(databasePath) ? databaseSize : 0);
    const bytesTotal = files.reduce((sum, f) => sum + f.bytes, databaseSize);
    /** Between two pieces: stop, put aside, or say how far it is. */
    const between = (copied: number): void => {
      signal?.throwIfAborted();
      if (resumable?.pausing() === true) throw new FullBackupPaused();
      onProgress?.({
        step: "files",
        filesDone,
        filesTotal: files.length,
        bytesDone: Math.min(bytesTotal, bytesDone + copied),
        bytesTotal,
      });
    };

    const text = async (path: string, data: string): Promise<void> => {
      if (have.has(path)) return;
      await addBytes(out, path, Buffer.from(data, "utf8"), entries);
      await journal?.added();
    };
    await text(`${FULL_ROOT}/README.txt`, README);
    if (!have.has(databasePath)) {
      await addFile(out, databasePath, dbTemp, entries, (copied) => {
        // Put aside only once the database is in: its copy can't be carried on.
        signal?.throwIfAborted();
        onProgress?.({
          step: "files",
          filesDone: 0,
          filesTotal: files.length,
          bytesDone: copied,
          bytesTotal,
        });
      });
      bytesDone += databaseSize;
      await journal?.added();
      await journal?.save();
      await rm(dbTemp, { force: true });
    }
    await text(`${FULL_ROOT}/settings.txt`, settingsText(options.env ?? {}));
    let gone = 0;
    for (const f of files) {
      const path = filePath(f);
      if (have.has(path)) continue;
      between(0);
      try {
        await addFile(out, path, f.abs, entries, between);
      } catch (error) {
        // Removed since it was listed (the purge, a thumbnail made again):
        // nothing of it was written yet, so it is left out, as the purge would.
        if (!isGone(error)) throw error;
        gone++;
      }
      filesDone++;
      bytesDone += f.bytes;
      await journal?.added();
    }
    signal?.throwIfAborted();
    if (resumable?.pausing() === true) throw new FullBackupPaused();
    onProgress?.({
      step: "finishing",
      filesDone,
      filesTotal: files.length,
      bytesDone: bytesTotal,
      bytesTotal,
    });
    // An original whose bytes are no longer what its name says.
    const damaged = entries
      .filter((e) => {
        const parts = e.path.split("/");
        return parts[1] === "files" && parts[3] === "sha256" && parts[5] !== e.sha256;
      })
      .map((e) => e.path);
    const manifest: FullManifest = {
      format: FULL_FORMAT,
      formatVersion: FULL_FORMAT_VERSION,
      createdAt: new Date().toISOString(),
      entries,
      skipped: skipped + gone,
      ...(damaged.length === 0 ? {} : { damaged }),
    };
    const manifestBytes = Buffer.from(JSON.stringify(manifest), "utf8");
    await out.write(entryHeader(`${FULL_ROOT}/MANIFEST.json`, manifestBytes.length));
    await out.write(manifestBytes);
    await out.write(Buffer.alloc(padding(manifestBytes.length)));
    await out.write(ARCHIVE_END);
    await handle.sync();
    await handle.close();
    handle = undefined;
    try {
      await link(temp, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new BackupError("exists", "a file with that name already exists");
      }
      throw new BackupError("write_failed", "the backup couldn't be put in place");
    }
    const stat = await lstat(file);
    return { file, manifest, bytes: stat.size };
  } catch (error) {
    if (resumable !== undefined) {
      const paused = error instanceof FullBackupPaused;
      if (paused || (signal?.aborted === true && resumable.keepWhenStopped())) {
        // What couldn't be listed now is only copied again.
        await journal?.save().catch(() => undefined);
        keep = true;
      }
    }
    throw error;
  } finally {
    await handle?.close().catch(() => undefined);
    await journalHandle?.close().catch(() => undefined);
    if (!keep) {
      await rm(temp, { force: true });
      if (resumable !== undefined) await rm(paths.journal, { force: true });
    }
    await rm(dbTemp, { force: true });
    for (const forget of untrack) forget();
  }
}
