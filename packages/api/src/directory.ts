/**
 * The add-on directory (T-123c, D-283, D-519): one list of checked themes
 * and packs kept in the repository's `directory/` folder, its index signed
 * with the publisher's update keys (the same keys and the same one
 * signature check as releases, D-207's `verifySignedBytes`), each file
 * listed with its SHA-256 and size.
 *
 * Nothing is fetched in the background or by a visitor: a system manager
 * opens the directory (one request for the index and one for its
 * signature) or installs from it (those two again, then one for the file),
 * all from the one fixed address the release check uses (GitHub's API for
 * `OCULUS_UPDATE_SOURCE`'s repository), through `GitHubReleases`'s client:
 * HTTPS only, GitHub's hosts only (redirects too), public addresses only,
 * size and time limits. The index's signature is checked before its bytes
 * are parsed; a file's SHA-256 and size before it is handed on. The server
 * then runs the full install check again (core's `parsePack` or
 * `validateTheme`, through the service): this check is never trusted in
 * place of it.
 */
import { createHash } from "node:crypto";
import { GitHubReleases, githubSourceFromEnv, type HttpGet } from "./update-github.js";
import { UpdateRefusal } from "./update-manager.js";
import { PackageError, verifySignedBytes, type TrustedKey } from "./update-package.js";

export const DIRECTORY_FORMAT = "oculus-directory";
export const DIRECTORY_FORMAT_VERSION = 1;
export const DIRECTORY_INDEX = "index.json";
export const DIRECTORY_SIGNATURE = "index.sig";
/** The index's largest size, and the signature's. */
export const MAX_INDEX_BYTES = 512 * 1024;
export const MAX_DIRECTORY_SIGNATURE_BYTES = 1024;
export const MAX_DIRECTORY_ENTRIES = 500;
/** A file's largest size by kind: a pack (core's MAX_PACK_FILE_LENGTH in UTF-8, at most 4 bytes a unit) and a theme. */
export const MAX_ENTRY_BYTES = Object.freeze({ pack: 4 * 262_144, theme: 4 * 16_384 });
/** One look at the directory, or one install, in all. */
export const DIRECTORY_TIMEOUT_MS = 30_000;
export const DIRECTORY_KINDS = Object.freeze(["pack", "theme"] as const);
export type DirectoryKind = (typeof DIRECTORY_KINDS)[number];

export interface DirectoryEntry {
  readonly kind: DirectoryKind;
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  /** Where the file is, under `directory/`: `packs/<key>.json` or `themes/<key>.json`. */
  readonly file: string;
  readonly sha256: string;
  readonly bytes: number;
}

export interface DirectoryIndex {
  readonly entries: readonly DirectoryEntry[];
  /** The key that signed it. */
  readonly keyId: string;
}

function refused(code: string, message: string): UpdateRefusal {
  return new UpdateRefusal(code, 502, message);
}

const KEY = /^[a-z][a-z0-9-]{1,39}$/;
const VERSION = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** Letters, digits, spaces and plain punctuation, as a theme's name (D-132). */
const PLAIN_TEXT = /^[\p{L}\p{M}\p{N}\p{Zs}.,;:!?'’"“”()&/–—-]+$/u;

function plainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function text(value: unknown, max: number): value is string {
  return (
    typeof value === "string" && value.length > 0 && value.length <= max && PLAIN_TEXT.test(value)
  );
}

function entryOf(value: unknown): DirectoryEntry | undefined {
  if (!plainObject(value)) return undefined;
  const allowed = ["kind", "key", "name", "version", "description", "file", "sha256", "bytes"];
  if (Object.keys(value).some((k) => !allowed.includes(k))) return undefined;
  const kind = DIRECTORY_KINDS.find((k) => k === value.kind);
  if (kind === undefined) return undefined;
  if (typeof value.key !== "string" || !KEY.test(value.key)) return undefined;
  if (!text(value.name, 60)) return undefined;
  if (value.description !== undefined && !text(value.description, 500)) return undefined;
  if (typeof value.version !== "string" || !VERSION.test(value.version)) return undefined;
  // The file is where its kind and key say, never anywhere else.
  if (value.file !== `${kind}s/${value.key}.json`) return undefined;
  if (typeof value.sha256 !== "string" || !SHA256.test(value.sha256)) return undefined;
  if (
    typeof value.bytes !== "number" ||
    !Number.isSafeInteger(value.bytes) ||
    value.bytes < 1 ||
    value.bytes > MAX_ENTRY_BYTES[kind]
  ) {
    return undefined;
  }
  return Object.freeze({
    kind,
    key: value.key,
    name: value.name,
    version: value.version,
    ...(value.description === undefined ? {} : { description: value.description }),
    file: value.file,
    sha256: value.sha256,
    bytes: value.bytes,
  });
}

/**
 * The index's bytes made trusted: the signature by a trusted key checked
 * first, then the exact shape (an entry that isn't exactly right refuses
 * the whole index: the publisher signed it, so a bad entry is a bad
 * release of the directory). Throws `UpdateRefusal`.
 */
export function checkSignedIndex(
  indexBytes: Buffer,
  signatureBytes: Buffer,
  trusted: readonly TrustedKey[],
): DirectoryIndex {
  if (indexBytes.length > MAX_INDEX_BYTES)
    throw refused("too_large", "The directory is too large.");
  let keyId: string;
  try {
    keyId = verifySignedBytes(indexBytes, signatureBytes, trusted);
  } catch (error) {
    const code = error instanceof PackageError ? error.code : "bad_signature";
    throw refused(
      code === "unknown_key" ? "unknown_key" : "bad_signature",
      code === "unknown_key"
        ? "The directory wasn't signed by a key this server trusts."
        : "The directory's signature isn't valid.",
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(indexBytes.toString("utf8"));
  } catch {
    throw refused("bad_index", "The directory can't be read.");
  }
  if (
    !plainObject(parsed) ||
    Object.keys(parsed).length !== 3 ||
    parsed.format !== DIRECTORY_FORMAT ||
    parsed.formatVersion !== DIRECTORY_FORMAT_VERSION ||
    !Array.isArray(parsed.entries) ||
    parsed.entries.length > MAX_DIRECTORY_ENTRIES
  ) {
    throw refused("bad_index", "The directory can't be read.");
  }
  const entries: DirectoryEntry[] = [];
  const seen = new Set<string>();
  for (const raw of parsed.entries as unknown[]) {
    const entry = entryOf(raw);
    if (entry === undefined || seen.has(`${entry.kind}:${entry.key}`)) {
      throw refused("bad_index", "The directory can't be read.");
    }
    seen.add(`${entry.kind}:${entry.key}`);
    entries.push(entry);
  }
  return Object.freeze({ entries: Object.freeze(entries), keyId });
}

/** What the routes use: the directory itself, or a stand-in that loads it when first asked. */
export interface DirectoryReader {
  /** Where it is read from, for the screen. */
  readonly name: string;
  list(): Promise<DirectoryIndex>;
  fetch(
    kind: DirectoryKind,
    key: string,
  ): Promise<{ readonly entry: DirectoryEntry; readonly text: string }>;
}

export interface AddOnDirectoryOptions {
  readonly source: Pick<GitHubReleases, "directoryFile" | "name">;
  /** The update keys (`updateKeysFromEnv`). */
  readonly keys: readonly TrustedKey[];
  /** The branch or tag the directory is read from (default `main`). */
  readonly ref?: string;
  readonly timeoutMs?: number;
}

/** The directory a system manager opens and installs from. */
export class AddOnDirectory implements DirectoryReader {
  private readonly source: AddOnDirectoryOptions["source"];
  private readonly keys: readonly TrustedKey[];
  private readonly ref: string;
  private readonly timeoutMs: number;

  constructor(options: AddOnDirectoryOptions) {
    this.source = options.source;
    this.keys = options.keys;
    this.ref = options.ref ?? "main";
    this.timeoutMs = options.timeoutMs ?? DIRECTORY_TIMEOUT_MS;
  }

  /** Where it is read from, for the screen. */
  get name(): string {
    return this.source.name;
  }

  private async within<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);
    timer.unref();
    try {
      return await Promise.race([
        work(controller.signal),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener("abort", () => {
            reject(refused("timed_out", "The directory didn't answer in time."));
          });
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async index(signal: AbortSignal): Promise<DirectoryIndex> {
    const [indexBytes, signatureBytes] = await Promise.all([
      this.source.directoryFile(DIRECTORY_INDEX, this.ref, MAX_INDEX_BYTES, signal),
      this.source.directoryFile(
        DIRECTORY_SIGNATURE,
        this.ref,
        MAX_DIRECTORY_SIGNATURE_BYTES,
        signal,
      ),
    ]);
    return checkSignedIndex(indexBytes, signatureBytes, this.keys);
  }

  /** The signed index's entries. Throws `UpdateRefusal`. */
  list(): Promise<DirectoryIndex> {
    return this.within((signal) => this.index(signal));
  }

  /**
   * One entry's file as text, its size and SHA-256 those the signed index
   * lists. Throws `UpdateRefusal` (`not_listed` when the index has no such
   * entry, `sha256_mismatch`, `too_large`, …).
   */
  fetch(
    kind: DirectoryKind,
    key: string,
  ): Promise<{ readonly entry: DirectoryEntry; readonly text: string }> {
    return this.within(async (signal) => {
      const listed = await this.index(signal);
      const entry = listed.entries.find((e) => e.kind === kind && e.key === key);
      if (entry === undefined) {
        throw new UpdateRefusal("not_listed", 404, "The directory lists no such theme or pack.");
      }
      const bytes = await this.source.directoryFile(entry.file, this.ref, entry.bytes, signal);
      if (bytes.length !== entry.bytes) {
        throw refused("size_mismatch", "The file isn't the size the directory lists.");
      }
      if (createHash("sha256").update(bytes).digest("hex") !== entry.sha256) {
        throw refused("sha256_mismatch", "The file isn't the one the directory lists.");
      }
      let decoded: string;
      try {
        decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw refused("bad_file", "The file isn't text.");
      }
      return Object.freeze({ entry, text: decoded });
    });
  }
}

/**
 * The directory from the environment, or `undefined` without update keys
 * or with `OCULUS_UPDATE_SOURCE=off` (nothing could be trusted, or the
 * server isn't to reach out). The same repository as the release check.
 */
export function directoryFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  keys: readonly TrustedKey[] | undefined,
  get?: HttpGet,
): AddOnDirectory | undefined {
  const settings = githubSourceFromEnv(env);
  if (settings === undefined || keys === undefined || keys.length === 0) return undefined;
  return new AddOnDirectory({
    source: new GitHubReleases({
      owner: settings.owner,
      repo: settings.repo,
      ...(settings.token === undefined ? {} : { token: settings.token }),
      ...(get === undefined ? {} : { get }),
    }),
    keys,
  });
}
