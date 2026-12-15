/**
 * Finding aid PDFs kept on disk (S-353, D-480): a cache folder under the
 * files folder, keyed as the in-memory cache is (a SHA-256 of the site, the
 * record, the day and the finding aid read, so any change to what the public
 * sees makes a new key), with a size limit. One-request mode (shared
 * hosting) keeps nothing in memory between requests, so without this every
 * download of a large collection drew its PDF again (a second or two).
 *
 * Best effort and never trusted: a file that can't be read, isn't a regular
 * file or doesn't start with `%PDF-` is a miss; a write that fails is
 * ignored; nothing here can make a download fail. Files are written to a
 * temporary name and renamed, so a reader never sees half a PDF, and the
 * oldest (by modification time, which a read moves on) go first when the
 * folder passes its limit. A visitor's text never reaches a path: the key is
 * 64 hex digits or it is refused.
 */
import { randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The most the cache folder holds, in bytes, and in files (default limits). */
export const DISK_PDF_CACHE_BYTES = 64 * 1024 * 1024;
export const DISK_PDF_CACHE_ENTRIES = 200;
/** A temporary file older than this is a crash's leftover. */
const STALE_TEMP_MS = 10 * 60_000;

const KEY = /^[0-9a-f]{64}$/;
const FILE = /^[0-9a-f]{64}\.pdf$/;
const TEMP = /^\.[0-9a-f]{64}\.[0-9a-f]{16}\.tmp$/;

export interface DiskPdfCacheOptions {
  readonly maxBytes?: number;
  readonly maxEntries?: number;
  /** The time, for tests. */
  readonly now?: () => number;
}

export class DiskPdfCache {
  private readonly maxBytes: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  /** `dir` is an absolute path; it is made on the first write. */
  constructor(
    private readonly dir: string,
    options: DiskPdfCacheOptions = {},
  ) {
    this.maxBytes = options.maxBytes ?? DISK_PDF_CACHE_BYTES;
    this.maxEntries = options.maxEntries ?? DISK_PDF_CACHE_ENTRIES;
    this.now = options.now ?? Date.now;
  }

  /** The PDF kept under `key`, or undefined. A hit counts as a use. */
  async get(key: string): Promise<Uint8Array | undefined> {
    if (!KEY.test(key)) return undefined;
    const path = join(this.dir, `${key}.pdf`);
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || stat.size > this.maxBytes) return undefined;
      const body = await readFile(path);
      if (body.length < 5 || body.subarray(0, 5).toString("latin1") !== "%PDF-") return undefined;
      const at = new Date(this.now());
      await utimes(path, at, at).catch(() => undefined);
      return new Uint8Array(body);
    } catch {
      return undefined;
    }
  }

  /** Keeps `pdf` under `key`, then trims the folder to its limits. False when it wasn't kept. */
  async set(key: string, pdf: Uint8Array): Promise<boolean> {
    if (!KEY.test(key) || pdf.byteLength > this.maxBytes || pdf.byteLength < 5) return false;
    try {
      await mkdir(this.dir, { recursive: true, mode: 0o700 });
      const temp = join(this.dir, `.${key}.${randomBytes(8).toString("hex")}.tmp`);
      try {
        await writeFile(temp, pdf, { flag: "wx", mode: 0o600 });
        await rename(temp, join(this.dir, `${key}.pdf`));
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined);
        throw error;
      }
      await this.trim();
      return true;
    } catch {
      return false;
    }
  }

  /** Removes the oldest files until the folder is within its limits, and stale temporary files. */
  async trim(): Promise<void> {
    try {
      const found: { path: string; size: number; at: number }[] = [];
      for (const entry of await readdir(this.dir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const path = join(this.dir, entry.name);
        const stat = await lstat(path).catch(() => undefined);
        if (!stat?.isFile()) continue;
        if (TEMP.test(entry.name)) {
          if (this.now() - stat.mtimeMs > STALE_TEMP_MS) await rm(path, { force: true });
        } else if (FILE.test(entry.name)) {
          found.push({ path, size: stat.size, at: stat.mtimeMs });
        }
      }
      found.sort((a, b) => a.at - b.at || (a.path < b.path ? -1 : 1));
      let bytes = found.reduce((sum, f) => sum + f.size, 0);
      let count = found.length;
      for (const file of found) {
        if (count <= this.maxEntries && bytes <= this.maxBytes) break;
        await rm(file.path, { force: true });
        bytes -= file.size;
        count -= 1;
      }
    } catch {
      // A cache that can't be trimmed is no reason to fail a download.
    }
  }
}
