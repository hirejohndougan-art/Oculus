/**
 * Signing the directory of themes and packs (S-521, D-519), for the release
 * command (release-cli.ts) and the gate's test of the repository's own
 * `directory/`: never loaded by the server.
 *
 * The index is signed only when it is right: every file in the folder is
 * listed and only those, at its exact size and SHA-256, and passes the check
 * a server runs before it installs one; and only with a key the servers
 * trust, or every one of them would refuse it. The signature is over the
 * index's exact bytes, as a release's manifest is signed (D-092).
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createPublicKey } from "node:crypto";
import { join, relative, sep } from "node:path";
import { parseTheme } from "@oculus/core";
import { parsePack } from "@oculus/core/packs";
import {
  DIRECTORY_INDEX,
  DIRECTORY_SIGNATURE,
  checkSignedIndex,
  type DirectoryIndex,
} from "./directory.js";
import {
  PackageError,
  keyIdOf,
  readSigningKey,
  sha256Hex,
  signManifest,
  type TrustedKey,
} from "./update-package.js";

/** What is in the folder and isn't an entry: the index, its signature and the README. */
const NOT_ENTRIES: ReadonlySet<string> = new Set([
  DIRECTORY_INDEX,
  DIRECTORY_SIGNATURE,
  "README.md",
]);

function filesIn(folder: string, dir = folder): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? filesIn(folder, path)
      : [relative(folder, path).split(sep).join("/")];
  });
}

const refused = (message: string) => new PackageError("bad_directory", message);

/** Refuses a folder that isn't exactly what its index says, or a file a server would refuse. */
function checkFiles(folder: string, index: DirectoryIndex): void {
  const listed = new Set(index.entries.map((e) => e.file));
  const present = filesIn(folder).filter((f) => !NOT_ENTRIES.has(f));
  const extra = present.filter((f) => !listed.has(f));
  if (extra.length > 0) throw refused(`The index doesn't list ${extra.join(", ")}.`);
  for (const entry of index.entries) {
    if (!present.includes(entry.file)) throw refused(`${entry.file} is listed but isn't there.`);
    const bytes = readFileSync(join(folder, entry.file));
    if (bytes.length !== entry.bytes || sha256Hex(bytes) !== entry.sha256) {
      throw refused(
        `${entry.file} isn't the file the index lists (${String(bytes.length)} bytes, SHA-256 ${sha256Hex(bytes)}).`,
      );
    }
    const text = bytes.toString("utf8");
    const checked = entry.kind === "pack" ? parsePack(text) : parseTheme(text);
    if (!checked.ok) {
      throw refused(`${entry.file} would be refused: ${checked.issues[0]?.message ?? "no reason"}`);
    }
    const value = "pack" in checked.value ? checked.value.pack : checked.value;
    if (value.key !== entry.key || value.name !== entry.name || value.version !== entry.version) {
      throw refused(`${entry.file} has another key, name or version than the index gives it.`);
    }
  }
}

/** The folder's index, signed by a trusted key and true of every file. Throws when it isn't. */
export function verifyDirectory(folder: string, trusted: readonly TrustedKey[]): DirectoryIndex {
  let signature: Buffer;
  try {
    signature = readFileSync(join(folder, DIRECTORY_SIGNATURE));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw refused("The directory isn't signed: it has no index.sig.");
  }
  const index = checkSignedIndex(readFileSync(join(folder, DIRECTORY_INDEX)), signature, trusted);
  checkFiles(folder, index);
  return index;
}

/**
 * Checks the folder and writes `index.sig`, the index signed with the
 * private key in `pem`. Nothing is written unless everything passes.
 */
export function signDirectory(
  folder: string,
  pem: string,
  trusted: readonly TrustedKey[],
): DirectoryIndex {
  const privateKey = readSigningKey(pem);
  const keyId = keyIdOf(createPublicKey(privateKey));
  if (!trusted.some((k) => k.keyId === keyId)) {
    throw new PackageError(
      "unknown_key",
      `Servers don't trust this key (ID ${keyId}), so they would refuse the directory. Sign it with one of the keys they have.`,
    );
  }
  const bytes = readFileSync(join(folder, DIRECTORY_INDEX));
  // Git may have changed the line ends in this copy: the signature would be of other bytes than GitHub serves.
  if (bytes.includes(0x0d)) {
    throw refused(
      "index.json has Windows line ends in this copy, but not in the repository. Check it out again with this repository's .gitattributes, then sign it.",
    );
  }
  const signature = signManifest(bytes, privateKey);
  // Read back as a server reads it, before it is written.
  const index = checkSignedIndex(bytes, signature, trusted);
  checkFiles(folder, index);
  writeFileSync(join(folder, DIRECTORY_SIGNATURE), signature);
  return index;
}
