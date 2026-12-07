/**
 * Request bodies spooled to a file by the PHP front (S-199, D-282).
 *
 * On shared hosting every request reaches Oculus through
 * deploy/siteground/index.php. Until S-199 the front read the whole body,
 * base64-encoded it into one JSON string and handed that to `cgi.js` (or to
 * the always-running app, S-186b), which parsed it and decoded it again: one
 * file held four or five times over in PHP and in Node, so a 6 MB PDF ran
 * the host's per-process memory out (`std::bad_alloc`, "JavaScript heap out
 * of memory", 2026-12-04).
 *
 * Now the front copies any body over `INLINE_BODY_BYTES` into a file of its
 * own in the body folder (outside `public_html`, mode 600 in a folder of
 * mode 700) in small pieces, and passes the file's path (`bodyFile`)
 * instead of the bytes. Oculus streams the file into the route, so neither
 * PHP nor Node holds more than a piece of it at once, whatever its size.
 * The front deletes the file when the request ends; `sweepSpooledBodies`
 * (run by cron) deletes any it left behind (the PHP process killed).
 *
 * The path comes from the front, but it is checked as if it didn't: only a
 * file named like the front's (`body-` and 32 hex digits) directly in this
 * install's body folder, opened without following a link, a plain file with
 * one name, owned by this account and readable by nobody else. So the
 * always-running app's token (D-254) can't be turned into a way to read
 * another file (the settings file, the files folder) as an upload.
 */
import { constants, type Stats } from "node:fs";
import { randomBytes } from "node:crypto";
import { lstat, mkdir, open, readdir, realpath, unlink, type FileHandle } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { Readable } from "node:stream";

/** The setting naming the body folder; default `~/.oculus-bodies`. */
export const BODY_DIR_ENV = "OCULUS_BODY_DIR";

/** Bodies up to this size stay inline (base64 in the request); larger ones are spooled. */
export const INLINE_BODY_BYTES = 256 * 1024;

/** The front's file names: `body-`, 32 hex digits, `.tmp` (index.php). */
export const BODY_FILE_NAME = /^body-[0-9a-f]{32}\.tmp$/;

/** Spooled bodies older than this are left over from a request that ended badly. */
export const SPOOLED_BODY_MAX_AGE_MS = 6 * 60 * 60 * 1000;

/** The body folder: `OCULUS_BODY_DIR`, else `.oculus-bodies` in the home folder. */
export function bodyDirOf(env: Readonly<Record<string, string | undefined>>): string {
  const own = env[BODY_DIR_ENV]?.trim() ?? "";
  if (own !== "") return own;
  const home = env.HOME?.trim() ?? "";
  return join(home === "" ? homedir() : home, ".oculus-bodies");
}

/** A spooled body, open: its bytes as a stream, read once. */
export interface SpooledBody {
  readonly size: number;
  readonly stream: Readable;
  /** Closes the file, read or not (idempotent). */
  readonly close: () => Promise<void>;
}

export type SpooledBodyResult =
  | { readonly ok: true; readonly body: SpooledBody }
  | { readonly ok: false; readonly reason: string };

function refused(reason: string): SpooledBodyResult {
  return { ok: false, reason };
}

/** The account this process runs as; undefined where there is none (Windows). */
function ownUid(): number | undefined {
  return typeof process.getuid === "function" ? process.getuid() : undefined;
}

/** A folder or file only this account may change (and, for a file, read). */
function ownedPrivately(stats: Stats, bits: number): boolean {
  const uid = ownUid();
  if (uid !== undefined && stats.uid !== uid) return false;
  return (stats.mode & bits) === 0;
}

/**
 * Opens the spooled body the front named, after every check above. Never
 * throws: a refusal says why in words for the log, never with the path.
 */
export async function openSpooledBody(path: unknown, bodyDir: string): Promise<SpooledBodyResult> {
  if (typeof path !== "string" || path.length > 4096 || !isAbsolute(path)) {
    return refused("not an absolute path");
  }
  const name = basename(path);
  if (!BODY_FILE_NAME.test(name) || join(dirname(path), name) !== path) {
    return refused("not a body file's name");
  }
  let dir: string;
  let given: string;
  try {
    dir = await realpath(bodyDir);
    given = await realpath(dirname(path));
  } catch {
    return refused("no body folder");
  }
  if (given !== dir) return refused("not in the body folder");
  try {
    const dirStats = await lstat(dir);
    // Nobody else may put a file or a link here (mode 700 by the front).
    if (!dirStats.isDirectory() || !ownedPrivately(dirStats, 0o022)) {
      return refused("the body folder is not this account's alone");
    }
  } catch {
    return refused("no body folder");
  }
  let handle: FileHandle | undefined;
  try {
    // O_NOFOLLOW: a link in the file's place is refused, never followed;
    // O_NONBLOCK: a pipe in its place can't hold the request (refused below).
    handle = await open(
      join(dir, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const stats = await handle.stat();
    if (!stats.isFile() || stats.nlink !== 1 || !ownedPrivately(stats, 0o077)) {
      await handle.close();
      return refused("not a private plain file");
    }
    const open_ = handle;
    let closed = false;
    const stream = open_.createReadStream({ autoClose: true, highWaterMark: 64 * 1024 });
    const close = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      stream.destroy();
      await open_.close().catch(() => undefined);
    };
    return { ok: true, body: { size: stats.size, stream, close } };
  } catch {
    await handle?.close().catch(() => undefined);
    return refused("could not be opened");
  }
}

/**
 * Deletes spooled bodies older than `maxAgeMs` from the body folder (only
 * files named like the front's, never a link's target). Returns how many.
 * Never throws: a folder that isn't there has nothing to sweep.
 */
export async function sweepSpooledBodies(
  bodyDir: string,
  now: number = Date.now(),
  maxAgeMs: number = SPOOLED_BODY_MAX_AGE_MS,
): Promise<number> {
  let names: string[];
  try {
    const stats = await lstat(bodyDir);
    if (!stats.isDirectory()) return 0;
    names = await readdir(bodyDir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (!BODY_FILE_NAME.test(name)) continue;
    const path = join(bodyDir, name);
    try {
      const stats = await lstat(path);
      if (now - stats.mtimeMs < maxAgeMs) continue;
      await unlink(path);
      removed++;
    } catch {
      // Gone already, or not ours to delete.
    }
  }
  return removed;
}

/**
 * Writes a large answer's body to a new private file in the body folder
 * (S-199, D-282), for index.php to send a piece at a time and delete: the
 * answer then never goes base64 into JSON, in Node or in PHP. The file's
 * path, or undefined when it can't be written (the answer then goes inline,
 * as before). The folder is made mode 700 when missing, and used only when
 * it is this account's alone; the file is new (never over another, never
 * through a link) and mode 600.
 */
export async function spoolAnswer(bodyDir: string, bytes: Uint8Array): Promise<string | undefined> {
  if (!isAbsolute(bodyDir)) return undefined;
  let path: string | undefined;
  try {
    await mkdir(bodyDir, { recursive: true, mode: 0o700 });
    const dir = await realpath(bodyDir);
    const stats = await lstat(dir);
    if (!stats.isDirectory() || !ownedPrivately(stats, 0o022)) return undefined;
    path = join(dir, `body-${randomBytes(16).toString("hex")}.tmp`);
    const handle = await open(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      await handle.writeFile(bytes);
    } finally {
      await handle.close();
    }
    return path;
  } catch {
    if (path !== undefined) await unlink(path).catch(() => undefined);
    return undefined;
  }
}
