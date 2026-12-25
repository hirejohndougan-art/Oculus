/**
 * Node's compile cache for one-request mode (S-997, D-990).
 *
 * One-request mode starts Node for every request, and most of what is left
 * of a start is compiling the same one-file server again (S-268). Node can
 * keep the compiled code in a folder and read it back. What it reads back is
 * run as Oculus's own code, so the folder must be this account's alone:
 * never the shared temporary folder, never a link, never one that anybody
 * else may read or write. Anything wrong with it means no cache, never an
 * error: the request is answered as before, only slower.
 */
import { lstatSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { enableCompileCache } from "node:module";
import { isAbsolute, join } from "node:path";

/** Set to `off` in oculus.env to compile the server at every start, as before S-997. */
export const COMPILE_CACHE_ENV = "OCULUS_COMPILE_CACHE";

/** Kept code older than this is made afresh, so what an older Node or install left goes too. */
export const COMPILE_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** The folder's place, `.oculus-compile-cache` in the home folder; undefined when off or with no home. */
export function compileCacheDirOf(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  if ((env[COMPILE_CACHE_ENV] ?? "").trim().toLowerCase() === "off") return undefined;
  const home = env.HOME?.trim() ?? "";
  return isAbsolute(home) ? join(home, ".oculus-compile-cache") : undefined;
}

/** Whether `dir` is a real folder of this account that nobody else can read or change. */
function oursAlone(dir: string): boolean {
  // Without accounts and modes (Windows) this can't be told, so no cache.
  if (typeof process.getuid !== "function") return false;
  const stats = lstatSync(dir);
  return stats.isDirectory() && stats.uid === process.getuid() && (stats.mode & 0o077) === 0;
}

/** Turns the cache on for what this process loads from now on; whether it did. Never throws. */
export function useCompileCache(env: Readonly<Record<string, string | undefined>>): boolean {
  try {
    const dir = compileCacheDirOf(env);
    if (dir === undefined) return false;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!oursAlone(dir)) return false;
    return enableCompileCache(dir).directory !== undefined;
  } catch {
    return false;
  }
}

/** Removes kept code past its age (cron); how many of Node's folders or files went. */
export function sweepCompileCache(
  env: Readonly<Record<string, string | undefined>>,
  now: number = Date.now(),
): number {
  let removed = 0;
  try {
    const dir = compileCacheDirOf(env);
    if (dir === undefined || !oursAlone(dir)) return 0;
    for (const version of readdirSync(dir, { withFileTypes: true })) {
      if (!version.isDirectory()) continue;
      const folder = join(dir, version.name);
      const names = readdirSync(folder);
      let left = names.length;
      for (const name of names) {
        const path = join(folder, name);
        if (now - lstatSync(path).mtimeMs < COMPILE_CACHE_MAX_AGE_MS) continue;
        rmSync(path, { force: true });
        left -= 1;
        removed += 1;
      }
      // A folder of a Node version that is gone; the one in use is made again.
      if (left === 0) rmSync(folder, { recursive: true, force: true });
    }
  } catch {
    // No folder, or a request is writing to it: the next run looks again.
  }
  return removed;
}
