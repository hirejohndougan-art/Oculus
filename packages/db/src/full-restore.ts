/**
 * Restoring a downloaded backup (T-130d, D-287): `npm run restore -- …`.
 *
 * - **Parts** (`<backup>.part-001-of-003`, T-130b) are joined first: every
 *   part from 1 to the count must be in the same folder, each named the
 *   same way; the joined file is checked like any other.
 * - **A database backup** (`.oculus-backup`) goes to `db:restore`'s own
 *   restore (D-064): into an empty database, as a plain role, checked
 *   against its manifest, everyone signed out.
 * - **A full backup** (`.oculus-full.tar`, D-286) is checked whole before
 *   anything changes: every header, every name (plain, relative, under
 *   `oculus-full/`, only the entries a full backup has), the manifest naming
 *   exactly the entries there with their sizes and SHA-256s, and every
 *   original's content against its own name. A tampered, damaged or
 *   unexpected file changes nothing. Then the database is restored as above
 *   and the stored files are written into an empty files folder
 *   (`--files-into`), never over anything, each checked again as it is
 *   written. `--database-only` restores just the database. The files' disk
 *   must have room for them before the database is touched; if they still
 *   can't all be put back, `files_unfinished` says that the database is
 *   already in and what to do (S-1852).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, readdir, rm, statfs, type FileHandle } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { trackPath } from "./backup-cleanup.js";
import { hashEntry, listArchive, type ArchiveEntry } from "./backup-archive.js";
import { openDatabase } from "./client.js";
import {
  databaseIdentity,
  insertFileStoreEpoch,
  lockFileStoreLease,
  readFileStoreBinding,
} from "./stored-files.js";
import { restore, type RestoreOptions, type RestoreResult } from "./backup.js";
import {
  FULL_FORMAT,
  FULL_FORMAT_VERSION,
  FULL_ROOT,
  FullBackupError,
  storedFileParts,
  type FullManifest,
} from "./full-backup.js";

const PART_NAME = /^(.+)\.part-(\d{3,6})-of-(\d{3,6})$/;
const SHA = /^[0-9a-f]{64}$/;
const FIXED = new Set([
  `${FULL_ROOT}/README.txt`,
  `${FULL_ROOT}/database.oculus-backup`,
  `${FULL_ROOT}/settings.txt`,
]);
const MANIFEST = `${FULL_ROOT}/MANIFEST.json`;
const DATABASE = `${FULL_ROOT}/database.oculus-backup`;

/** Whether `name` is one part of a backup downloaded in parts. */
export function partOf(name: string): { base: string; part: number; count: number } | undefined {
  const m = PART_NAME.exec(name);
  if (m === null) return undefined;
  const part = Number(m[2]);
  const count = Number(m[3]);
  if (part < 1 || count < 1 || part > count || (m[2] ?? "").length !== (m[3] ?? "").length) {
    return undefined;
  }
  return { base: m[1] ?? "", part, count };
}

/**
 * Joins the parts of the backup `onePart` belongs to into `into` (which must
 * not exist). Every part from 1 to the count must be there.
 */
export async function joinParts(
  onePart: string,
  into: string,
  signal?: AbortSignal,
): Promise<void> {
  const dir = dirname(onePart);
  const me = partOf(basename(onePart));
  if (me === undefined) throw new FullBackupError("bad_file", "not a part of a backup");
  const width = Math.max(3, String(me.count).length);
  const names = new Set(await readdir(dir));
  const out = await open(into, "wx", 0o600);
  try {
    let at = 0;
    for (let i = 1; i <= me.count; i++) {
      const name = `${me.base}.part-${String(i).padStart(width, "0")}-of-${String(me.count).padStart(width, "0")}`;
      if (!names.has(name)) {
        throw new FullBackupError(
          "bad_file",
          `part ${String(i)} of ${String(me.count)} (${name}) is missing from ${dir}`,
        );
      }
      const part = await open(join(dir, name), fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
      try {
        const chunk = Buffer.alloc(1024 * 1024);
        let from = 0;
        for (;;) {
          signal?.throwIfAborted();
          const { bytesRead } = await part.read(chunk, 0, chunk.length, from);
          if (bytesRead === 0) break;
          await writeAll(out, chunk.subarray(0, bytesRead), at);
          at += bytesRead;
          from += bytesRead;
        }
      } finally {
        await part.close();
      }
    }
    await out.sync();
  } catch (error) {
    await out.close();
    await rm(into, { force: true });
    throw error;
  }
  await out.close();
}

async function writeAll(out: FileHandle, data: Buffer, position: number): Promise<void> {
  let done = 0;
  while (done < data.length) {
    const { bytesWritten } = await out.write(data, done, data.length - done, position + done);
    done += bytesWritten;
  }
}

/** Whether a file is a tar archive (ustar's magic at 257). */
export async function isArchive(file: string): Promise<boolean> {
  const handle = await open(file, "r");
  try {
    const magic = Buffer.alloc(6);
    const { bytesRead } = await handle.read(magic, 0, 6, 257);
    return bytesRead === 6 && magic.toString("latin1") === "ustar\0";
  } finally {
    await handle.close();
  }
}

/** Where a stored file's entry goes in the files folder, or undefined for one a full backup never has. */
export function storedFileTarget(path: string): { readonly parts: readonly string[] } | undefined {
  const prefix = `${FULL_ROOT}/files/`;
  if (!path.startsWith(prefix)) return undefined;
  const parts = storedFileParts(path.slice(prefix.length));
  return parts === undefined ? undefined : { parts };
}

/** The manifest, when it has a full backup's shape (each entry's fields typed). */
function manifestOf(value: unknown): FullManifest {
  if (typeof value !== "object" || value === null) throw bad("not an Oculus full backup");
  const m = value as Record<string, unknown>;
  if (m.format !== FULL_FORMAT || !Array.isArray(m.entries)) {
    throw bad("not an Oculus full backup");
  }
  const entries = (m.entries as unknown[]).map((e) => {
    const x = (typeof e === "object" && e !== null ? e : {}) as Record<string, unknown>;
    if (typeof x.path !== "string" || typeof x.bytes !== "number" || typeof x.sha256 !== "string") {
      throw bad("the manifest has a malformed entry");
    }
    return { path: x.path, bytes: x.bytes, sha256: x.sha256 };
  });
  return {
    format: FULL_FORMAT,
    formatVersion: typeof m.formatVersion === "number" ? m.formatVersion : -1,
    createdAt: typeof m.createdAt === "string" ? m.createdAt : "",
    entries,
    skipped: typeof m.skipped === "number" ? m.skipped : 0,
    ...(Array.isArray(m.damaged)
      ? { damaged: (m.damaged as unknown[]).filter((d) => typeof d === "string") }
      : {}),
  };
}

export interface CheckedFullBackup {
  readonly manifest: FullManifest;
  readonly entries: readonly ArchiveEntry[];
}

const bad = (message: string): FullBackupError => new FullBackupError("bad_archive", message);

/** Checks a full backup whole, changing nothing (see the module's header). */
export async function checkFullBackup(
  file: string,
  signal?: AbortSignal,
): Promise<CheckedFullBackup> {
  const handle = await open(file, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const entries = await listArchive(handle).catch((error: unknown) => {
      throw bad(error instanceof Error ? error.message : "a damaged archive");
    });
    const last = entries.at(-1);
    if (last?.path !== MANIFEST) throw bad("the manifest isn't the archive's last entry");
    if (last.size > 512 * 1024 * 1024) throw bad("the manifest is too large");
    const raw = Buffer.alloc(last.size);
    let done = 0;
    while (done < raw.length) {
      const { bytesRead } = await handle.read(raw, done, raw.length - done, last.offset + done);
      if (bytesRead === 0) throw bad("the archive ends early");
      done += bytesRead;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString("utf8"));
    } catch {
      throw bad("the manifest can't be read");
    }
    const manifest = manifestOf(parsed);
    if (manifest.formatVersion !== FULL_FORMAT_VERSION) {
      throw bad(
        `a full backup of format ${String(manifest.formatVersion)}, which this Oculus can't read`,
      );
    }
    const listed = entries.slice(0, -1);
    if (manifest.entries.length !== listed.length) {
      throw bad("the manifest doesn't list exactly the archive's entries");
    }
    for (const [i, e] of listed.entries()) {
      const m = manifest.entries[i];
      if (m?.path !== e.path || m.bytes !== e.size || !SHA.test(m.sha256)) {
        throw bad(`the manifest doesn't match the archive at ${e.path}`);
      }
      if (!FIXED.has(e.path) && storedFileTarget(e.path) === undefined) {
        throw bad(`an entry a full backup never has: ${e.path}`);
      }
    }
    for (const path of FIXED) {
      if (!listed.some((e) => e.path === path)) throw bad(`${path} is missing`);
    }
    // A name that is also another's folder could only fail halfway through
    // writing the files: refused here, before anything changes.
    // Compared without case: a restore onto a disk that ignores case
    // (macOS, Windows) would otherwise meet two names as one.
    const names = new Set<string>();
    for (const e of listed) {
      const lower = e.path.toLowerCase();
      if (names.has(lower)) throw bad(`${e.path} differs from another name only by case`);
      names.add(lower);
    }
    for (const e of listed) {
      const parts = e.path.toLowerCase().split("/");
      for (let i = 1; i < parts.length; i++) {
        if (names.has(parts.slice(0, i).join("/"))) {
          throw bad(`${e.path} is inside a name that is a file in the backup`);
        }
      }
    }
    // Named by the backup as damaged already when it was made (S-1440).
    const damaged = new Set(manifest.damaged ?? []);
    for (const [i, e] of listed.entries()) {
      const sha = await hashEntry(handle, e, signal);
      if (sha !== manifest.entries[i]?.sha256) {
        throw bad(`${e.path} has changed since the backup was made (its checksum differs)`);
      }
      const target = storedFileTarget(e.path);
      if (target?.parts[1] === "sha256" && target.parts.at(-1) !== sha && !damaged.has(e.path)) {
        throw bad(`${e.path} isn't the file its name says (its checksum differs)`);
      }
    }
    return { manifest, entries };
  } finally {
    await handle.close();
  }
}

/** Copies one entry's bytes to a new file (0600, never over one), checking its SHA-256 again. */
async function copyOut(
  archive: FileHandle,
  entry: ArchiveEntry,
  target: string,
  sha256: string,
  signal?: AbortSignal,
): Promise<void> {
  const out = await open(target, "wx", 0o600);
  const hash = createHash("sha256");
  try {
    const chunk = Buffer.alloc(1024 * 1024);
    let at = 0;
    while (at < entry.size) {
      signal?.throwIfAborted();
      const { bytesRead } = await archive.read(
        chunk,
        0,
        Math.min(chunk.length, entry.size - at),
        entry.offset + at,
      );
      if (bytesRead === 0) throw bad("the archive ends early");
      const piece = chunk.subarray(0, bytesRead);
      hash.update(piece);
      await writeAll(out, piece, at);
      at += bytesRead;
    }
    await out.sync();
  } finally {
    await out.close();
  }
  if (hash.digest("hex") !== sha256) {
    await rm(target, { force: true });
    throw bad(`${entry.path} changed while it was restored`);
  }
}

/** Refuses a files folder that has anything in it; makes it (0700) when missing. */
export async function emptyFilesFolder(dir: string): Promise<void> {
  try {
    const stat = await lstat(dir);
    if (!stat.isDirectory()) {
      throw new FullBackupError("files_not_empty", `${dir} is not a folder`);
    }
    if ((await readdir(dir)).length > 0) {
      throw new FullBackupError(
        "files_not_empty",
        `${dir} isn't empty: stored files are put back only into an empty folder, never over others`,
      );
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await mkdir(dir, { recursive: true, mode: 0o700 });
  }
}

export interface FullRestoreOptions extends Omit<RestoreOptions, "file" | "migrationsDir"> {
  readonly file: string;
  /** The empty folder stored files go into; required unless `databaseOnly`. */
  readonly filesInto?: string;
  readonly databaseOnly?: boolean;
  /** Free bytes on the files folder's disk (tests); default from statfs. */
  readonly freeBytes?: number;
  /** Restores the database (tests); default backup.ts's `restore`. */
  readonly restoreDatabase?: (options: RestoreOptions) => Promise<RestoreResult>;
}

export interface FullRestoreResult {
  readonly database: RestoreResult;
  readonly files: number;
  readonly bytes: number;
  /** Originals put back as the backup had them, already damaged when it was made. */
  readonly damaged: number;
}

/**
 * Ties the files just put back to the database just restored (S-1440), as
 * `npm run files:adopt` would: the folder's marker, which a backup leaves
 * out, names the install the database holds, and a new `adopt` epoch says
 * no earlier removal counts towards a clean-up. Without it Oculus refuses
 * to start on the folder. The marker's form is the file store's
 * (service `file-store.ts`). Nothing for a database that never had a folder.
 */
async function bindRestoredFiles(connectionString: string, dir: string): Promise<void> {
  const db = openDatabase(connectionString, { max: 1 });
  try {
    const storeId = await readFileStoreBinding(db);
    if (storeId === undefined) return;
    const identity = await databaseIdentity(db);
    const epoch = randomUUID();
    await db.transaction(async (tx) => {
      await lockFileStoreLease(tx);
      await insertFileStoreEpoch(tx, epoch, "adopt", identity);
    });
    const marker = await open(join(dir, ".oculus-store-id"), "wx", 0o600);
    try {
      await marker.writeFile(`${storeId}\n${identity}\n${epoch}\n`);
      await marker.sync();
    } finally {
      await marker.close();
    }
  } finally {
    await db.close();
  }
}

/** Checks a full backup, then restores its database and its stored files. */
export async function restoreFullBackup(options: FullRestoreOptions): Promise<FullRestoreResult> {
  const { file, signal } = options;
  if (options.databaseOnly !== true && options.filesInto === undefined) {
    throw new FullBackupError(
      "bad_file",
      "say where the stored files go (--files-into <empty folder>), or --database-only",
    );
  }
  const checked = await checkFullBackup(file, signal);
  if (options.filesInto !== undefined && options.databaseOnly !== true) {
    await emptyFilesFolder(options.filesInto);
    let free = options.freeBytes;
    if (free === undefined) {
      const disk = await statfs(options.filesInto);
      free = disk.bavail * disk.bsize;
    }
    const needed = checked.entries
      .filter((e) => storedFileTarget(e.path) !== undefined)
      .reduce((sum, e) => sum + e.size, 0);
    if (free < needed) {
      throw new FullBackupError(
        "not_enough_space",
        `${options.filesInto} has ${String(free)} bytes free, and the stored files need ${String(needed)}. Nothing was restored`,
      );
    }
  }
  const dbEntry = checked.entries.find((e) => e.path === DATABASE);
  const dbSha = checked.manifest.entries.find((e) => e.path === DATABASE)?.sha256;
  if (dbEntry === undefined || dbSha === undefined) throw bad("the database is missing");
  const tempDir = options.tempDir ?? dirname(file);
  const dbFile = join(tempDir, `.oculus-restore-${randomBytes(6).toString("hex")}.oculus-backup`);
  // A copy of the whole database: removed even when the process is told to exit now.
  const untrack = trackPath(dbFile);
  const archive = await open(file, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    await copyOut(archive, dbEntry, dbFile, dbSha, signal);
    const run = options.restoreDatabase ?? restore;
    const database = await run({
      connectionString: options.connectionString,
      file: dbFile,
      ...(options.allowSuperuser === undefined ? {} : { allowSuperuser: options.allowSuperuser }),
      ...(options.noPrivileges === undefined ? {} : { noPrivileges: options.noPrivileges }),
      ...(options.hostManagedSchema === undefined
        ? {}
        : { hostManagedSchema: options.hostManagedSchema }),
      ...(options.env === undefined ? {} : { env: options.env }),
      ...(options.tempDir === undefined ? {} : { tempDir: options.tempDir }),
      ...(signal === undefined ? {} : { signal }),
      ...(options.onCommitted === undefined ? {} : { onCommitted: options.onCommitted }),
      ...(options.log === undefined ? {} : { log: options.log }),
      ...(options.toolRunner === undefined ? {} : { toolRunner: options.toolRunner }),
    });
    let files = 0;
    let bytes = 0;
    if (options.filesInto !== undefined && options.databaseOnly !== true) {
      try {
        for (const [i, e] of checked.entries.entries()) {
          const target = storedFileTarget(e.path);
          const sha = checked.manifest.entries[i]?.sha256;
          if (target === undefined || sha === undefined) continue;
          const path = join(options.filesInto, ...target.parts);
          await mkdir(dirname(path), { recursive: true, mode: 0o700 });
          await copyOut(archive, e, path, sha, signal);
          files++;
          bytes += e.size;
        }
        // A test's stand-in restores no database to tie them to.
        if (options.restoreDatabase === undefined) {
          await bindRestoredFiles(options.connectionString, options.filesInto);
        }
      } catch (error) {
        const { code } = error as { code?: unknown };
        const why =
          signal?.aborted === true
            ? "the restore was stopped"
            : typeof code === "string"
              ? code
              : (error as Error).message;
        throw new FullBackupError(
          "files_unfinished",
          `the database was restored and checked, but its stored files were not all put back into ${options.filesInto} (${why}). Don't start Oculus on them: drop the database and create a new empty one, empty that folder, and restore again`,
          { cause: error },
        );
      }
    }
    const damaged = files === 0 ? 0 : (checked.manifest.damaged ?? []).length;
    return { database, files, bytes, damaged };
  } finally {
    await archive.close();
    await rm(dbFile, { force: true });
    untrack();
  }
}
