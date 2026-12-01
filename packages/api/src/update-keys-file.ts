/**
 * The publisher's public update keys shipped in the repository (S-150,
 * Q-26: B; D-209 amended).
 *
 * `packages/api/update-keys.txt` lists the public Ed25519 keys this
 * project's releases are signed with, one `ed25519:…` key per line, in
 * `OCULUS_UPDATE_KEYS`' format. Lines starting with `#` and blank lines
 * are ignored. It is read only when `OCULUS_UPDATE_KEYS` is unset or empty:
 * the variable always wins, and `OCULUS_UPDATE_KEYS=none` trusts nothing
 * whatever the file says. A fork replaces the file with its own keys.
 *
 * The file lives in the api package so it travels with the code that reads
 * it: the repository (and the desktop version run from it), a release
 * package (release-cli.ts `collectRelease`) and its `node_modules` copy.
 * The keys an install trusts are always the ones in the copy that is
 * **running** (or running the release command), never the ones inside a
 * package being checked: a package can't vouch for itself.
 *
 * Safety rules:
 * - No keys in the file (it ships that way until John adds his) trusts
 *   nothing, as before; so does a missing file.
 * - Anything that isn't a comment, a blank line or one well-formed public
 *   key refuses the whole file, naming the file and line number but never
 *   the line's text. A line shaped like a private key (PEM armour, PKCS#8's
 *   Ed25519 prefix, a JWK's `"d"`) gets its own message, telling the
 *   publisher to take it out of the repository.
 * - The file is read with `O_NOFOLLOW` where the system has it, must be a
 *   regular file and at most `MAX_UPDATE_KEYS_FILE_BYTES` bytes.
 */
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PackageError, parseTrustedKeys, type TrustedKey } from "./update-package.js";

/** The file's name, beside the api package's package.json. */
export const UPDATE_KEYS_FILE_NAME = "update-keys.txt";

/** Where the running copy's file is: `packages/api/update-keys.txt` (from `src/` or `dist/`). */
export const UPDATE_KEYS_FILE = fileURLToPath(
  new URL(`../${UPDATE_KEYS_FILE_NAME}`, import.meta.url),
);

/** Far more than eight keys and their comments need. */
export const MAX_UPDATE_KEYS_FILE_BYTES = 16 * 1024;

/** The word in `OCULUS_UPDATE_KEYS` that trusts nothing, even when the file lists keys. */
export const NO_UPDATE_KEYS = "none";

/**
 * Lines that look like private key material. PKCS#8 DER for Ed25519 starts
 * `30 2e 02 01 00 30 05 06 03 2b 65 70`, which base64 writes `MC4CAQAwBQYDK2Vw`.
 */
const PRIVATE_KEY_SHAPES: readonly RegExp[] = [
  /PRIVATE KEY/,
  /-----BEGIN/,
  /MC4CAQAwBQYDK2Vw/,
  /MFECAQEwBQYDK2Vw/,
  /"d"\s*:/,
];

const KEY_LINE = /^ed25519:[A-Za-z0-9_-]{43}$/;

/**
 * Parses the file's text: the trusted keys, or `undefined` when it lists
 * none. Throws `PackageError` (`bad_key_file` or `private_key_in_file`) for
 * anything else, naming the line number only.
 */
export function parseUpdateKeysFile(
  text: string,
  name: string = UPDATE_KEYS_FILE_NAME,
): readonly TrustedKey[] | undefined {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  // Private-key shapes are looked for everywhere, comments included: a key
  // pasted after a `#` is just as public once committed.
  lines.forEach((line, i) => {
    if (PRIVATE_KEY_SHAPES.some((shape) => shape.test(line))) {
      throw new PackageError(
        "private_key_in_file",
        `${name} line ${String(i + 1)} looks like a private key. Only public keys (ed25519:…) belong there; remove it, and if it was ever committed or pushed, treat that key as stolen (docs/RELEASING.md).`,
      );
    }
  });
  const keys: string[] = [];
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) return;
    if (!KEY_LINE.test(line)) {
      throw new PackageError(
        "bad_key_file",
        `${name} line ${String(i + 1)} isn't a public key: each line is one ed25519:… key, a # comment, or blank.`,
      );
    }
    keys.push(line);
  });
  if (keys.length === 0) return undefined;
  try {
    return parseTrustedKeys(keys.join(","));
  } catch {
    throw new PackageError(
      "bad_key_file",
      `${name} must list one to eight usable public keys, each ed25519: and 43 letters.`,
    );
  }
}

/**
 * Reads and parses the file at `path`: `undefined` when it is missing or
 * lists no keys. Throws `PackageError` for a file that isn't a small regular
 * file or doesn't parse.
 */
export function readUpdateKeysFile(
  path: string = UPDATE_KEYS_FILE,
): readonly TrustedKey[] | undefined {
  let fd: number;
  try {
    // O_NOFOLLOW is missing on Windows (the desktop version): there the
    // regular-file check below still refuses a directory or device.
    // O_NONBLOCK: a named pipe at the path can't hang the start before
    // that check (S-150's review); it changes nothing for a regular file.
    const c = constants as Partial<typeof constants>;
    fd = openSync(path, constants.O_RDONLY | (c.O_NOFOLLOW ?? 0) | (c.O_NONBLOCK ?? 0));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new PackageError("bad_key_file", `${UPDATE_KEYS_FILE_NAME} can't be read.`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) {
      throw new PackageError("bad_key_file", `${UPDATE_KEYS_FILE_NAME} isn't a regular file.`);
    }
    if (stat.size > MAX_UPDATE_KEYS_FILE_BYTES) {
      throw new PackageError("bad_key_file", `${UPDATE_KEYS_FILE_NAME} is too large.`);
    }
    const buffer = Buffer.alloc(MAX_UPDATE_KEYS_FILE_BYTES + 1);
    let length = 0;
    for (;;) {
      const n = readSync(fd, buffer, length, buffer.length - length, null);
      if (n === 0) break;
      length += n;
      if (length > MAX_UPDATE_KEYS_FILE_BYTES) {
        throw new PackageError("bad_key_file", `${UPDATE_KEYS_FILE_NAME} is too large.`);
      }
    }
    return parseUpdateKeysFile(buffer.subarray(0, length).toString("utf8"));
  } finally {
    closeSync(fd);
  }
}

/**
 * The keys an install trusts: `OCULUS_UPDATE_KEYS` when it is set (`none`
 * trusts nothing), otherwise the shipped file. `undefined` means nothing is
 * trusted. Throws `PackageError` for a malformed variable or file, naming
 * the variable or file but never its value.
 */
export function trustedUpdateKeys(
  envValue: string | undefined,
  file: string = UPDATE_KEYS_FILE,
): readonly TrustedKey[] | undefined {
  const text = envValue?.trim() ?? "";
  if (text.toLowerCase() === NO_UPDATE_KEYS) return undefined;
  if (text !== "") return parseTrustedKeys(text);
  return readUpdateKeysFile(file);
}
