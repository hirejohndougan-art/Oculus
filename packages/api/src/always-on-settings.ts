/**
 * The always-running app's settings and the facts the front and the app
 * compare (S-186b, D-254): the shared token, which version of Oculus a copy
 * is, and which files folder it uses. Kept apart from always-on.ts so the
 * host check can read them without building a server.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ALWAYS_ON_TOKEN_ENV = "OCULUS_ALWAYS_ON_TOKEN";
export const ALWAYS_ON_URL_ENV = "OCULUS_ALWAYS_ON_URL";
export const ALWAYS_ON_TOKEN_HEADER = "x-oculus-always-on-token";
export const ALWAYS_ON_ANSWER_PATH = "/oculus-always-on/answer";
export const ALWAYS_ON_HEALTH_PATH = "/oculus-always-on/health";
/** At least this many characters (letters and digits: about 190 bits). */
export const MIN_TOKEN_LENGTH = 32;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{32,256}$/;
export const DEFAULT_ALWAYS_ON_PORT = 3000;
/** The front's file of the install's files folder (file-store.ts's STORE_MARKER). */
const STORE_MARKER = ".oculus-store-id";
const SHA = /^[0-9a-f]{40}$/;

/** The token from the settings, checked; undefined (with the reason) when it can't be used. */
export function alwaysOnToken(
  env: Readonly<Record<string, string | undefined>>,
): { readonly token: string } | { readonly problem: string } {
  const token = env[ALWAYS_ON_TOKEN_ENV]?.trim() ?? "";
  if (token === "") return { problem: `${ALWAYS_ON_TOKEN_ENV} is not set` };
  if (!TOKEN_SHAPE.test(token)) {
    return {
      problem: `${ALWAYS_ON_TOKEN_ENV} must be ${String(MIN_TOKEN_LENGTH)} to 256 letters, digits, - or _`,
    };
  }
  return { token };
}

/** Whether `given` is the token, in time that doesn't depend on where they differ. */
export function tokenMatches(token: string, given: string | string[] | undefined): boolean {
  if (typeof given !== "string") return false;
  const a = createHash("sha256").update(token).digest();
  const b = createHash("sha256").update(given).digest();
  return timingSafeEqual(a, b);
}

/**
 * The commit a copy of Oculus was checked out at (`.git/HEAD`, detached as
 * update.sh leaves it, or a branch's ref), else `OCULUS_VERSION` when it is
 * a commit; null when neither says. The front (index.php) reads its own copy
 * the same way.
 */
export function codeVersionOf(
  root: string,
  env: Readonly<Record<string, string | undefined>> = {},
): string | null {
  try {
    const head = readFileSync(join(root, ".git", "HEAD"), "utf8").trim();
    if (SHA.test(head)) return head;
    const ref = /^ref: (refs\/[A-Za-z0-9._/-]{1,200})$/.exec(head)?.[1];
    if (ref !== undefined && !ref.includes("..")) {
      const loose = join(root, ".git", ref);
      if (existsSync(loose)) {
        const sha = readFileSync(loose, "utf8").trim();
        if (SHA.test(sha)) return sha;
      }
      const packed = readFileSync(join(root, ".git", "packed-refs"), "utf8");
      for (const line of packed.split("\n")) {
        const [sha, name] = line.trim().split(" ");
        if (name === ref && sha !== undefined && SHA.test(sha)) return sha;
      }
    }
  } catch {
    // No checkout: the setting below, or unknown.
  }
  const given = env.OCULUS_VERSION?.trim().toLowerCase() ?? "";
  return SHA.test(given) ? given : null;
}

/** Which install a files folder belongs to: 16 hex digits of its marker, null without one. */
export function filesIdOf(filesDir: string | undefined): string | null {
  if (filesDir === undefined || filesDir.trim() === "") return null;
  try {
    const marker = readFileSync(join(filesDir, STORE_MARKER));
    if (marker.length === 0 || marker.length > 4096) return null;
    return createHash("sha256").update(marker).digest("hex").slice(0, 16);
  } catch {
    return null;
  }
}

/** The repository root this file runs from (packages/api/dist, or src in tests). */
export const RUNNING_ROOT = realpathOr(
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".."),
);

export function realpathOr(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
