/**
 * Updates from GitHub (T-106, D-207): the project's GitHub Releases as a
 * source of update packages, a check in the background and on demand, the
 * notice system managers see, and the download of a release into the
 * waiting update.
 *
 * **Trust stays with the signature (D-092).** GitHub being reachable, a
 * release existing or its text never makes anything trusted. A release is
 * offered only when the manifest published beside its package
 * (`oculus-<v>.update.json` and `oculus-<v>.update.sig`, written by
 * `npm run release -- pack`) passes `checkSignedManifest`, the same check a
 * package's own manifest passes, by a key in `OCULUS_UPDATE_KEYS`, and says
 * the version the release's tag says. What the notice shows (version, date,
 * notes, whether it changes the database) comes from that signed manifest,
 * never from GitHub's release text. The package itself is downloaded into
 * the updates folder and checked by `UpdateManager.verifyInto`, exactly as
 * an uploaded one; installing and rolling back are D-092's own.
 *
 * **Outbound requests.** HTTPS only, to `api.github.com` and GitHub's
 * release-asset hosts only (`GITHUB_HOSTS`), on port 443, with every
 * redirect checked again and at most `MAX_REDIRECTS` of them; every address
 * the name resolves to must be a public one (`publicAddress`), so a
 * poisoned or internal name can't point the server at itself or its
 * network. The optional token (`OCULUS_UPDATE_GITHUB_TOKEN`, for a private
 * fork) is sent to `api.github.com` only, never to a redirect's host, and
 * never logged. Every reply is size-capped and time-limited; a download is
 * capped at the asset's size and the largest package Oculus accepts, stops
 * when it stalls, is paced, and resumes from where it stopped.
 */
import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import { constants } from "node:fs";
import { mkdir, open, readFile, rename, stat, truncate, writeFile } from "node:fs/promises";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import {
  MAX_MANIFEST_BYTES,
  MAX_SIGNATURE_BYTES,
  PackageError,
  checkSignedManifest,
  compareVersions,
  isVersion,
  type TrustedKey,
} from "./update-package.js";
import {
  RUNNING_ROOT,
  UpdateRefusal,
  migrationsOf,
  releaseVersion,
  type UpdateManager,
} from "./update-manager.js";

export const UPDATE_SOURCE_ENV = "OCULUS_UPDATE_SOURCE";
export const UPDATE_GITHUB_TOKEN_ENV = "OCULUS_UPDATE_GITHUB_TOKEN";
export const UPDATE_CHECK_HOURS_ENV = "OCULUS_UPDATE_CHECK_HOURS";
export const UPDATE_PRERELEASES_ENV = "OCULUS_UPDATE_PRERELEASES";

/** This project's own repository: the default source (John, 2026-12-01). */
export const DEFAULT_UPDATE_REPOSITORY = "hirejohndougan-art/Oculus";

/** The only hosts a request may go to, redirects included. */
export const GITHUB_HOSTS: readonly string[] = Object.freeze([
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);
/** The only host the token is sent to. */
const API_HOST = "api.github.com";

export const MAX_REDIRECTS = 5;
/** The release list's reply. */
export const MAX_LIST_BYTES = 2 * 1024 * 1024;
/** A whole check (the list and the two control files) must end within this. */
export const CHECK_TIMEOUT_MS = 60_000;
/** On-demand checks at most this often. */
export const CHECK_NOW_MIN_MS = 60_000;
/** A download must end within this. */
export const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
/** A download that receives nothing for this long stops (and can resume). */
export const DOWNLOAD_STALL_MS = 60_000;
/** Downloads are paced to at most this many bytes a second. */
export const DOWNLOAD_BYTES_PER_SECOND = 8 * 1024 * 1024;
/** Releases looked at per check, newest first (GitHub lists newest first). */
const RELEASES_PER_PAGE = 30;
/**
 * Candidates refused in one check before it gives up. One refused only
 * because its key isn't trusted here (a test release, not ticked as a
 * pre-release, D-209) doesn't count (S-159): the check looks further, up
 * to `MAX_LOOKED_AT` candidates and within its time limit, so test releases
 * newer than a stable one never hide it.
 */
const MAX_CANDIDATES = 3;
/** Candidates whose manifests are fetched in one check, at most. */
const MAX_LOOKED_AT = RELEASES_PER_PAGE;
/** The available release's signed manifest and its signature, kept beside `github-check.json` (S-143). */
const PROOF_MANIFEST = "github-check.manifest.json";
const PROOF_SIGNATURE = "github-check.manifest.sig";

/** A release's files that couldn't be fetched just now: nothing wrong with the release itself (S-1868). */
const PASSING_TROUBLE: ReadonlySet<string> = new Set([
  "timed_out",
  "github_unreachable",
  "github_unavailable",
  "github_rate_limited",
]);

/** Dismissals kept (one per person). */
const MAX_DISMISSALS = 1000;

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const TOKEN = /^[A-Za-z0-9_]{20,255}$/;
const TAG = /^v?((?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5}))$/;

// ------------------------------------------------------------------ settings

export interface GitHubSourceSettings {
  readonly owner: string;
  readonly repo: string;
  /** Read-only, for a private fork; never logged or shown. */
  readonly token?: string;
  readonly intervalMs: number;
  readonly prereleases: boolean;
}

/**
 * The source from the environment, or `undefined` when checking is off
 * (`OCULUS_UPDATE_SOURCE=off`). Throws, naming the variable but never its
 * value, for a malformed setting.
 */
export function githubSourceFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): GitHubSourceSettings | undefined {
  const source = env[UPDATE_SOURCE_ENV]?.trim() ?? "";
  if (source === "off") return undefined;
  const text = source === "" ? `github:${DEFAULT_UPDATE_REPOSITORY}` : source;
  const match = /^github:([^/]+)\/([^/]+)$/.exec(text);
  const owner = match?.[1];
  const repo = match?.[2];
  if (
    owner === undefined ||
    repo === undefined ||
    !OWNER.test(owner) ||
    !REPO.test(repo) ||
    repo === "." ||
    repo === ".."
  ) {
    throw new Error(`${UPDATE_SOURCE_ENV} must be github:<owner>/<repository> or off.`);
  }
  const token = env[UPDATE_GITHUB_TOKEN_ENV]?.trim() ?? "";
  if (token !== "" && !TOKEN.test(token)) {
    throw new Error(`${UPDATE_GITHUB_TOKEN_ENV} must be a GitHub token (letters, digits and _).`);
  }
  const hoursText = env[UPDATE_CHECK_HOURS_ENV]?.trim() ?? "";
  const hours = hoursText === "" ? 24 : Number(hoursText);
  if (!/^\d{1,3}$/.test(hoursText === "" ? "24" : hoursText) || hours < 1 || hours > 168) {
    throw new Error(`${UPDATE_CHECK_HOURS_ENV} must be a whole number of hours from 1 to 168.`);
  }
  const pre = env[UPDATE_PRERELEASES_ENV]?.trim() ?? "";
  if (pre !== "" && pre !== "on" && pre !== "off") {
    throw new Error(`${UPDATE_PRERELEASES_ENV} must be on or off.`);
  }
  return Object.freeze({
    owner,
    repo,
    ...(token === "" ? {} : { token }),
    intervalMs: hours * 60 * 60 * 1000,
    prereleases: pre === "on",
  });
}

// ----------------------------------------------------------------- addresses

// Two lists: Node's BlockList matches an IPv4 address against IPv6 rules
// for its mapped form, which would make every IPv4 address look mapped.
const NOT_PUBLIC_V4 = new BlockList();
const NOT_PUBLIC_V6 = new BlockList();
for (const [base, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  NOT_PUBLIC_V4.addSubnet(base, bits, "ipv4");
}
for (const [base, bits] of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96],
  ["::", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  NOT_PUBLIC_V6.addSubnet(base, bits, "ipv6");
}

/**
 * Whether an address is one a request to GitHub may reach: not private,
 * loopback, link-local, shared, documentation, multicast or reserved, and
 * not an IPv6 form that carries an IPv4 address (mapped, compatible, NAT64,
 * 6to4), which are refused whole rather than unpacked.
 */
export function publicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  return family === 4
    ? !NOT_PUBLIC_V4.check(address, "ipv4")
    : !NOT_PUBLIC_V6.check(address, "ipv6");
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/** `dns.lookup` that refuses a name resolving to any address that isn't public. */
export function publicLookup(hostname: string, options: LookupOptions, done: LookupCallback): void {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error !== null) {
      done(error, []);
      return;
    }
    const list = addresses;
    if (list.length === 0 || list.some((a) => !publicAddress(a.address))) {
      const refused: NodeJS.ErrnoException = new Error("not a public address");
      refused.code = "EOCULUSPRIVATEADDRESS";
      done(refused, []);
      return;
    }
    if (options.all === true) {
      done(null, list);
    } else {
      const [first] = list;
      if (first === undefined) return;
      done(null, first.address, first.family);
    }
  });
}

// ----------------------------------------------------------------- transport

/** A reply's status, headers (lower-case names) and body. */
export interface HttpReply {
  readonly status: number;
  header(name: string): string | undefined;
  readonly body: AsyncIterable<Buffer>;
  /** Stops reading and frees the connection. */
  close(): void;
}

/** One GET, no redirects followed (the client checks and follows them). */
export type HttpGet = (
  url: URL,
  headers: Readonly<Record<string, string>>,
  signal: AbortSignal,
) => Promise<HttpReply>;

/** The real transport: Node's HTTPS with `publicLookup`, no agent pooling, no proxy. */
export const httpsGet: HttpGet = (url, headers, signal) =>
  new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: "GET",
        headers,
        lookup: publicLookup,
        agent: false,
        signal,
        // Longer than the download's stall limit, which names the problem (review).
        timeout: 2 * DOWNLOAD_STALL_MS,
      },
      (res) => {
        resolve({
          status: res.statusCode ?? 0,
          header: (name) => {
            const value = res.headers[name.toLowerCase()];
            return Array.isArray(value) ? value.join(", ") : value;
          },
          body: res,
          close: () => {
            res.destroy();
          },
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });

// -------------------------------------------------------------------- client

export interface ReleaseAsset {
  readonly id: number;
  readonly name: string;
  readonly size: number;
}

export interface ReleaseInfo {
  readonly version: string;
  readonly prerelease: boolean;
  readonly publishedAt: string | null;
  readonly assets: readonly ReleaseAsset[];
}

function refusal(code: string, message: string): UpdateRefusal {
  return new UpdateRefusal(code, 502, message);
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One release from GitHub's list, or `undefined` when it isn't usable (a draft, a tag that isn't a version, odd fields). */
function releaseOf(value: unknown): ReleaseInfo | undefined {
  if (!plainObject(value)) return undefined;
  if (value.draft !== false) return undefined;
  if (typeof value.prerelease !== "boolean") return undefined;
  const tag = typeof value.tag_name === "string" ? TAG.exec(value.tag_name) : null;
  const version = tag?.[1];
  if (version === undefined) return undefined;
  const published =
    typeof value.published_at === "string" && !Number.isNaN(Date.parse(value.published_at))
      ? new Date(value.published_at).toISOString()
      : null;
  if (!Array.isArray(value.assets)) return undefined;
  const assets: ReleaseAsset[] = [];
  for (const a of value.assets as unknown[]) {
    if (!plainObject(a)) continue;
    const { id, name, size } = a;
    if (
      typeof id === "number" &&
      Number.isSafeInteger(id) &&
      id > 0 &&
      typeof name === "string" &&
      name.length <= 255 &&
      typeof size === "number" &&
      Number.isSafeInteger(size) &&
      size >= 0
    ) {
      assets.push(Object.freeze({ id, name, size }));
    }
  }
  return Object.freeze({
    version,
    prerelease: value.prerelease,
    publishedAt: published,
    assets: Object.freeze(assets),
  });
}

/** The three files a release must carry for `version`. */
export function releaseAssetNames(version: string): {
  readonly package: string;
  readonly manifest: string;
  readonly signature: string;
} {
  return {
    package: `oculus-${version}.zip`,
    manifest: `oculus-${version}.update.json`,
    signature: `oculus-${version}.update.sig`,
  };
}

export interface GitHubReleasesOptions {
  readonly owner: string;
  readonly repo: string;
  readonly token?: string;
  /** The transport (default `httpsGet`; tests give a fake server). */
  readonly get?: HttpGet;
  readonly clock?: () => number;
  /** Waits (pacing); tests give one that doesn't. */
  readonly sleep?: (ms: number) => Promise<void>;
  readonly bytesPerSecond?: number;
  readonly stallMs?: number;
}

export interface DownloadOptions {
  readonly signal: AbortSignal;
  readonly maxBytes: number;
  readonly step?: (name: string) => void;
}

export class GitHubReleases {
  readonly owner: string;
  readonly repo: string;
  private readonly token: string | undefined;
  private readonly get: HttpGet;
  private readonly clock: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly bytesPerSecond: number;
  private readonly stallMs: number;

  constructor(options: GitHubReleasesOptions) {
    if (!OWNER.test(options.owner) || !REPO.test(options.repo)) {
      throw new TypeError("GitHubReleases: a malformed repository.");
    }
    this.owner = options.owner;
    this.repo = options.repo;
    this.token = options.token;
    this.get = options.get ?? httpsGet;
    this.clock = options.clock ?? Date.now;
    this.sleep =
      options.sleep ??
      ((ms) =>
        new Promise((done) => {
          setTimeout(done, ms).unref();
        }));
    this.bytesPerSecond = options.bytesPerSecond ?? DOWNLOAD_BYTES_PER_SECOND;
    this.stallMs = options.stallMs ?? DOWNLOAD_STALL_MS;
  }

  /** `owner/repo`, for the screen. */
  get name(): string {
    return `${this.owner}/${this.repo}`;
  }

  private apiUrl(path: string): URL {
    return new URL(
      `https://${API_HOST}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}${path}`,
    );
  }

  /**
   * A GET that follows redirects only to GitHub's hosts over HTTPS on the
   * default port, at most `MAX_REDIRECTS` times. The token goes to the API
   * host only. Answers the final reply, whatever its status.
   */
  async request(
    first: URL,
    accept: string,
    signal: AbortSignal,
    extra: Readonly<Record<string, string>> = {},
  ): Promise<HttpReply> {
    let url = first;
    for (let hop = 0; ; hop++) {
      checkUrl(url);
      const headers: Record<string, string> = {
        Accept: accept,
        "User-Agent": "Oculus-updates",
        ...extra,
      };
      if (url.hostname === API_HOST) {
        headers["X-GitHub-Api-Version"] = "2022-11-28";
        if (this.token !== undefined) headers.Authorization = `Bearer ${this.token}`;
      }
      let reply: HttpReply;
      try {
        reply = await this.get(url, headers, signal);
      } catch (error) {
        if (signal.aborted) throw refusal("timed_out", "GitHub didn't answer in time.");
        const code = (error as { code?: unknown }).code;
        if (code === "EOCULUSPRIVATEADDRESS") {
          throw refusal("private_address", "GitHub's name led to an address that isn't public.");
        }
        throw refusal("github_unreachable", "GitHub couldn't be reached.");
      }
      if (![301, 302, 303, 307, 308].includes(reply.status)) return reply;
      const location = reply.header("location");
      reply.close();
      if (hop >= MAX_REDIRECTS) throw refusal("too_many_redirects", "GitHub redirected too often.");
      if (location === undefined || location.length > 4096) {
        throw refusal("bad_redirect", "GitHub's redirect had no usable address.");
      }
      try {
        url = new URL(location, url);
      } catch {
        throw refusal("bad_redirect", "GitHub's redirect had no usable address.");
      }
    }
  }

  /** A whole reply's body, refused past `max` bytes (by its length header or as it arrives). */
  private async readAll(reply: HttpReply, max: number, signal: AbortSignal): Promise<Buffer> {
    try {
      const length = contentLength(reply);
      if (length !== undefined && length > max)
        throw refusal("too_large", "The reply is too large.");
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of guarded(reply.body, signal)) {
        total += chunk.length;
        if (total > max) throw refusal("too_large", "The reply is too large.");
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } catch (error) {
      if (error instanceof UpdateRefusal) throw error;
      throw refusal(
        signal.aborted ? "timed_out" : "github_unreachable",
        "GitHub's reply didn't arrive.",
      );
    } finally {
      reply.close();
    }
  }

  private statusRefusal(reply: HttpReply): UpdateRefusal {
    reply.close();
    if (reply.status === 403 || reply.status === 429) {
      return refusal("github_rate_limited", "GitHub asked Oculus to wait. It tries again later.");
    }
    if (reply.status === 404) {
      return refusal("github_not_found", "GitHub has no such repository or file.");
    }
    return refusal("github_unavailable", `GitHub answered ${String(reply.status)}.`);
  }

  /** The repository's releases, newest first, as GitHub lists them; unusable ones left out. */
  async releases(signal: AbortSignal): Promise<ReleaseInfo[]> {
    const reply = await this.request(
      this.apiUrl(`/releases?per_page=${String(RELEASES_PER_PAGE)}`),
      "application/vnd.github+json",
      signal,
    );
    if (reply.status !== 200) throw this.statusRefusal(reply);
    const bytes = await this.readAll(reply, MAX_LIST_BYTES, signal);
    let parsed: unknown;
    try {
      parsed = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw refusal("bad_release_list", "GitHub's list of releases can't be read.");
    }
    if (!Array.isArray(parsed)) {
      throw refusal("bad_release_list", "GitHub's list of releases can't be read.");
    }
    return (parsed as unknown[]).map(releaseOf).filter((r): r is ReleaseInfo => r !== undefined);
  }

  /**
   * One file of the repository's add-on directory (T-123c, D-283):
   * `directory/<path>` on `ref`, through the contents API as raw bytes, at
   * most `max`, with the same hosts, redirects, token rule and limits as
   * every other request here. `path` is letters, digits, `-`, `_`, `.` and
   * `/` only, never `..`.
   */
  async directoryFile(
    path: string,
    ref: string,
    max: number,
    signal: AbortSignal,
  ): Promise<Buffer> {
    if (
      !/^[a-z0-9][a-z0-9._/-]{0,199}$/.test(path) ||
      path.split("/").some((part) => part === "" || part === "." || part === "..") ||
      !/^[A-Za-z0-9._/-]{1,100}$/.test(ref)
    ) {
      throw refusal("bad_path", "That isn't a file of the directory.");
    }
    const url = this.apiUrl(`/contents/directory/${path}`);
    url.searchParams.set("ref", ref);
    const reply = await this.request(url, "application/vnd.github.raw", signal);
    if (reply.status !== 200) throw this.statusRefusal(reply);
    return this.readAll(reply, max, signal);
  }

  private assetUrl(asset: ReleaseAsset): URL {
    return this.apiUrl(`/releases/assets/${String(asset.id)}`);
  }

  /** A small asset's bytes (a manifest or signature), at most `max`. */
  async smallAsset(asset: ReleaseAsset, max: number, signal: AbortSignal): Promise<Buffer> {
    if (asset.size > max) throw refusal("too_large", "A release file is larger than allowed.");
    const reply = await this.request(this.assetUrl(asset), "application/octet-stream", signal);
    if (reply.status !== 200) throw this.statusRefusal(reply);
    return this.readAll(reply, max, signal);
  }

  /**
   * Downloads the package asset into `file`, resuming a partial file from
   * an earlier try with a range request when it is shorter than the asset.
   * Refuses an asset larger than `maxBytes`, a reply longer than the
   * asset, and a download that stalls or runs past its deadline (the
   * partial file is kept for the next try). The bytes are checked by the
   * update manager afterwards, never here.
   */
  async download(asset: ReleaseAsset, file: string, options: DownloadOptions): Promise<void> {
    const size = asset.size;
    if (size > options.maxBytes) {
      throw refusal("too_large", "The release's package is larger than Oculus accepts.");
    }
    let have: number;
    try {
      const info = await stat(file);
      have = info.isFile() ? info.size : 0;
    } catch {
      have = 0;
    }
    if (have > size) {
      await truncate(file, 0);
      have = 0;
    }
    if (have === size && size > 0) return;
    const stall = new AbortController();
    const signal = AbortSignal.any([options.signal, stall.signal]);
    const reply = await this.request(
      this.assetUrl(asset),
      "application/octet-stream",
      signal,
      have > 0 ? { Range: `bytes=${String(have)}-` } : {},
    );
    const watch = { stalled: false };
    let timer: NodeJS.Timeout | undefined;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        watch.stalled = true;
        stall.abort();
        reply.close();
      }, this.stallMs);
      timer.unref();
    };
    try {
      let start: number;
      if (reply.status === 206 && have > 0) {
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(reply.header("content-range") ?? "");
        if (
          range === null ||
          Number(range[1]) !== have ||
          Number(range[2]) !== size - 1 ||
          Number(range[3]) !== size
        ) {
          throw refusal("bad_range", "GitHub's partial reply didn't continue the download.");
        }
        start = have;
      } else if (reply.status === 200) {
        start = 0;
      } else {
        throw this.statusRefusal(reply);
      }
      const length = contentLength(reply);
      if (length !== undefined && length !== size - start) {
        throw refusal("wrong_size", "GitHub's reply isn't the size the release says.");
      }
      const handle = await open(
        file,
        constants.O_WRONLY |
          constants.O_CREAT |
          (process.platform === "win32" ? 0 : constants.O_NOFOLLOW),
        0o600,
      );
      try {
        if (start === 0) await handle.truncate(0);
        let at = start;
        const began = this.clock();
        let sent = 0;
        options.step?.("downloading");
        arm();
        for await (const chunk of guarded(reply.body, signal)) {
          arm();
          if (at + chunk.length > size) {
            throw refusal("too_large", "GitHub sent more than the release's size.");
          }
          await handle.write(chunk, 0, chunk.length, at);
          at += chunk.length;
          sent += chunk.length;
          // Paced: never faster than bytesPerSecond on average.
          const ahead = (sent / this.bytesPerSecond) * 1000 - (this.clock() - began);
          if (ahead > 50) await this.sleep(ahead);
        }
        if (at !== size) {
          throw refusal("incomplete", "The download stopped early. It resumes on the next try.");
        }
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (watch.stalled) {
        throw refusal("stalled", "The download stopped arriving. It resumes on the next try.");
      }
      if (options.signal.aborted) {
        throw refusal("timed_out", "The download took too long. It resumes on the next try.");
      }
      if (error instanceof UpdateRefusal) throw error;
      throw refusal("incomplete", "The download stopped early. It resumes on the next try.");
    } finally {
      clearTimeout(timer);
      reply.close();
    }
  }
}

/**
 * A body's chunks that stop as soon as `signal` aborts, even while the
 * sender is silent (a stalled or endless reply can't hold a check open).
 */
async function* guarded(body: AsyncIterable<Buffer>, signal: AbortSignal): AsyncGenerator<Buffer> {
  const iterator = body[Symbol.asyncIterator]();
  const aborted = new Promise<never>((_, reject) => {
    const fail = () => {
      reject(new Error("aborted"));
    };
    if (signal.aborted) fail();
    else signal.addEventListener("abort", fail, { once: true });
  });
  aborted.catch(() => undefined);
  try {
    for (;;) {
      const next = await Promise.race([iterator.next(), aborted]);
      if (next.done === true) return;
      yield next.value;
    }
  } finally {
    void iterator.return?.().catch(() => undefined);
  }
}

function contentLength(reply: HttpReply): number | undefined {
  const text = reply.header("content-length");
  if (text === undefined) return undefined;
  return /^\d{1,15}$/.test(text) ? Number(text) : undefined;
}

/** HTTPS, a GitHub host, the default port, no credentials in the address. */
function checkUrl(url: URL): void {
  if (url.protocol !== "https:") throw refusal("not_https", "GitHub's address must be HTTPS.");
  if (
    !GITHUB_HOSTS.includes(url.hostname.toLowerCase()) ||
    url.hostname !== url.hostname.toLowerCase()
  ) {
    throw refusal("not_github", "A redirect pointed outside GitHub.");
  }
  if (url.port !== "" || url.username !== "" || url.password !== "") {
    throw refusal("not_github", "A redirect pointed outside GitHub.");
  }
}

// ------------------------------------------------------------------- checker

/** A newer release whose signed manifest was checked. */
export interface AvailableRelease {
  readonly version: string;
  readonly builtAt: string;
  /** The signed manifest's notes: plain text, never GitHub's release text. */
  readonly notes: string;
  readonly keyId: string;
  readonly publishedAt: string | null;
  readonly prerelease: boolean;
  /** Migrations it brings that the running release lacks. */
  readonly newMigrations: readonly string[];
  readonly changesDatabase: boolean;
  readonly packageAsset: ReleaseAsset;
}

export interface CheckState {
  /** `owner/repo`. */
  readonly source: string;
  readonly intervalHours: number;
  readonly prereleases: boolean;
  readonly runningVersion: string | null;
  readonly lastCheckedAt: string | null;
  /** A fixed code when the last check failed, else `null`. */
  readonly lastError: string | null;
  readonly available: AvailableRelease | null;
  readonly checking: boolean;
}

/** What a system manager's notice shows. */
export interface UpdateNotice {
  readonly version: string;
  readonly builtAt: string;
  readonly publishedAt: string | null;
  readonly notes: string;
  readonly changesDatabase: boolean;
}

export interface UpdateCheckerOptions {
  readonly releases: GitHubReleases;
  readonly keys: readonly TrustedKey[];
  /** The updates folder, where the last result and dismissals are kept; memory only without it. */
  readonly home?: string;
  readonly runningRoot?: string;
  readonly intervalMs?: number;
  readonly prereleases?: boolean;
  readonly maxPackageBytes: number;
  readonly clock?: () => number;
  readonly random?: () => number;
  readonly log?: (event: string, fields: Readonly<Record<string, string>>) => void;
  /** How long a check may take (default `CHECK_TIMEOUT_MS`; tests). */
  readonly checkTimeoutMs?: number;
}

interface Stored {
  readonly lastCheckedAt: string | null;
  readonly lastError: string | null;
  readonly available: AvailableRelease | null;
}

function isAsset(v: unknown): v is ReleaseAsset {
  return (
    plainObject(v) &&
    typeof v.id === "number" &&
    Number.isSafeInteger(v.id) &&
    v.id > 0 &&
    typeof v.name === "string" &&
    typeof v.size === "number" &&
    Number.isSafeInteger(v.size) &&
    v.size >= 0
  );
}

function isAvailable(v: unknown): v is AvailableRelease {
  return (
    plainObject(v) &&
    isVersion(v.version) &&
    typeof v.builtAt === "string" &&
    typeof v.notes === "string" &&
    v.notes.length <= 4000 &&
    typeof v.keyId === "string" &&
    (v.publishedAt === null || typeof v.publishedAt === "string") &&
    typeof v.prerelease === "boolean" &&
    Array.isArray(v.newMigrations) &&
    (v.newMigrations as unknown[]).every((m) => typeof m === "string") &&
    typeof v.changesDatabase === "boolean" &&
    isAsset(v.packageAsset)
  );
}

/**
 * The running version for the check: the release file a package carries
 * (D-092), or, for a copy run from the repository (the desktop version,
 * D-209), the root `package.json`'s version when it has been set to a real
 * one (`0.0.0` means a development build). Only the check uses the second:
 * installing still needs a release from the updates folder.
 */
export async function runningVersionOf(root: string): Promise<string | null> {
  const released = await releaseVersion(root);
  if (released !== null) return released;
  try {
    const parsed: unknown = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    if (plainObject(parsed) && parsed.name === "oculus" && isVersion(parsed.version)) {
      return parsed.version === "0.0.0" ? null : parsed.version;
    }
  } catch {
    // No package.json: a development build.
  }
  return null;
}

export class UpdateChecker {
  readonly releases: GitHubReleases;
  private readonly keys: readonly TrustedKey[];
  private readonly home: string | undefined;
  private readonly runningRoot: string;
  readonly intervalMs: number;
  readonly prereleases: boolean;
  private readonly maxPackageBytes: number;
  private readonly clock: () => number;
  private readonly random: () => number;
  private readonly log: (event: string, fields: Readonly<Record<string, string>>) => void;
  private readonly checkTimeoutMs: number;
  private stored: Stored = { lastCheckedAt: null, lastError: null, available: null };
  /** The available release's signed manifest and signature, kept beside the result (S-143). */
  private proof: { readonly manifest: Buffer; readonly signature: Buffer } | null = null;
  private dismissed = new Map<string, string>();
  private loaded: Promise<void> | undefined;
  private running: Promise<void> | undefined;
  private runningVersion: string | null = null;
  private lastDemandAt = -Infinity;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private abort: AbortController | undefined;

  constructor(options: UpdateCheckerOptions) {
    this.releases = options.releases;
    this.keys = options.keys;
    this.home = options.home;
    this.runningRoot = options.runningRoot ?? RUNNING_ROOT;
    this.intervalMs = options.intervalMs ?? 24 * 60 * 60 * 1000;
    this.prereleases = options.prereleases ?? false;
    this.maxPackageBytes = options.maxPackageBytes;
    this.clock = options.clock ?? Date.now;
    this.random = options.random ?? Math.random;
    this.log =
      options.log ??
      (() => {
        // No log by default.
      });
    this.checkTimeoutMs = options.checkTimeoutMs ?? CHECK_TIMEOUT_MS;
  }

  // --------------------------------------------------------------- storage

  private file(name: string): string | undefined {
    return this.home === undefined ? undefined : join(this.home, name);
  }

  /** Reads the last result and the dismissals kept in the updates folder (once). */
  load(): Promise<void> {
    this.loaded ??= (async () => {
      this.runningVersion = await runningVersionOf(this.runningRoot);
      const checkFile = this.file("github-check.json");
      if (checkFile !== undefined) {
        try {
          const parsed: unknown = JSON.parse(await readFile(checkFile, "utf8"));
          if (plainObject(parsed)) {
            // S-143: the kept release is believed only if its signed manifest,
            // kept beside it, still passes `checkSignedManifest` with today's
            // keys (a key removed since drops it); version, build date, notes
            // and key come from that manifest, never from the JSON.
            const available = isAvailable(parsed.available)
              ? await this.recheck(parsed.available)
              : null;
            this.stored = {
              lastCheckedAt: typeof parsed.lastCheckedAt === "string" ? parsed.lastCheckedAt : null,
              lastError: typeof parsed.lastError === "string" ? parsed.lastError : null,
              // A release no longer newer than the running one (installed since) is dropped.
              available:
                available !== null &&
                (this.runningVersion === null ||
                  compareVersions(available.version, this.runningVersion) > 0)
                  ? available
                  : null,
            };
          }
        } catch {
          // Nothing kept yet.
        }
      }
      const noticeFile = this.file("update-notices.json");
      if (noticeFile !== undefined) {
        try {
          const parsed: unknown = JSON.parse(await readFile(noticeFile, "utf8"));
          if (plainObject(parsed) && plainObject(parsed.dismissed)) {
            for (const [user, version] of Object.entries(parsed.dismissed)) {
              if (/^[0-9a-f-]{36}$/.test(user) && isVersion(version)) {
                this.dismissed.set(user, version);
              }
            }
          }
        } catch {
          // Nothing kept yet.
        }
      }
    })();
    return this.loaded;
  }

  /** The kept release rebuilt from its kept signed manifest, or `null` when that doesn't check out. */
  private async recheck(kept: AvailableRelease): Promise<AvailableRelease | null> {
    try {
      const manifestBytes = await this.readKept(PROOF_MANIFEST, MAX_MANIFEST_BYTES);
      const signatureBytes = await this.readKept(PROOF_SIGNATURE, MAX_SIGNATURE_BYTES);
      if (manifestBytes === null || signatureBytes === null) {
        this.log("update_check_kept_refused", {});
        return null;
      }
      // A kept pre-release isn't offered once pre-releases are turned off (S-143's review).
      if (kept.prerelease && !this.prereleases) return null;
      const { manifest, keyId } = checkSignedManifest(manifestBytes, signatureBytes, this.keys);
      if (manifest.version !== kept.version) return null;
      const have = await migrationsOf(this.runningRoot);
      const newMigrations = manifest.migrations.filter((m) => !have.includes(m));
      this.proof = { manifest: manifestBytes, signature: signatureBytes };
      return Object.freeze({
        version: manifest.version,
        builtAt: manifest.builtAt,
        notes: manifest.notes,
        keyId,
        publishedAt: kept.publishedAt,
        prerelease: kept.prerelease,
        newMigrations: Object.freeze(newMigrations),
        changesDatabase: newMigrations.length > 0,
        packageAsset: kept.packageAsset,
      });
    } catch {
      this.log("update_check_kept_refused", {});
      return null;
    }
  }

  /** A kept file's bytes, refused past `max` or when it isn't a regular file; `null` when missing. */
  private async readKept(name: string, max: number): Promise<Buffer | null> {
    const file = this.file(name);
    if (file === undefined) return null;
    let handle;
    try {
      // O_NONBLOCK: a named pipe can't hang the load (S-143's review).
      handle = await open(
        file,
        constants.O_RDONLY |
          (process.platform === "win32" ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK),
      );
    } catch {
      return null;
    }
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > max) return null;
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  }

  private async save(name: string, value: unknown): Promise<void> {
    const file = this.file(name);
    if (file === undefined || this.home === undefined) return;
    try {
      await mkdir(this.home, { recursive: true, mode: 0o700 });
      const temp = `${file}.${randomBytes(6).toString("hex")}`;
      const data = value instanceof Uint8Array ? value : JSON.stringify(value, null, 1) + "\n";
      await writeFile(temp, data, { mode: 0o600 });
      await rename(temp, file);
    } catch {
      this.log("update_check_not_saved", {});
    }
  }

  // ----------------------------------------------------------------- state

  /** The last check's result (after `load`). */
  async state(): Promise<CheckState> {
    await this.load();
    return {
      source: this.releases.name,
      intervalHours: Math.round(this.intervalMs / 3_600_000),
      prereleases: this.prereleases,
      runningVersion: this.runningVersion,
      lastCheckedAt: this.stored.lastCheckedAt,
      lastError: this.stored.lastError,
      available: this.stored.available,
      checking: this.running !== undefined,
    };
  }

  /** The notice for one system manager: the available release, unless they dismissed that version. */
  async notice(userId: string): Promise<UpdateNotice | null> {
    await this.load();
    const a = this.stored.available;
    if (a === null || this.dismissed.get(userId) === a.version) return null;
    return Object.freeze({
      version: a.version,
      builtAt: a.builtAt,
      publishedAt: a.publishedAt,
      notes: a.notes,
      changesDatabase: a.changesDatabase,
    });
  }

  /** Hides `version`'s notice for this person (a newer version shows again). */
  async dismiss(userId: string, version: unknown): Promise<void> {
    await this.load();
    if (!isVersion(version)) {
      throw new UpdateRefusal("invalid_version", 422, "Name the version to hide.");
    }
    this.dismissed.delete(userId);
    this.dismissed.set(userId, version);
    while (this.dismissed.size > MAX_DISMISSALS) {
      const oldest = this.dismissed.keys().next().value;
      if (oldest === undefined) break;
      this.dismissed.delete(oldest);
    }
    await this.save("update-notices.json", { dismissed: Object.fromEntries(this.dismissed) });
  }

  // ----------------------------------------------------------------- check

  /** Checks now, at most once a minute (`too_soon`, 429, otherwise). */
  async checkNow(): Promise<CheckState> {
    if (this.clock() - this.lastDemandAt < CHECK_NOW_MIN_MS) {
      throw new UpdateRefusal(
        "too_soon",
        429,
        "Oculus checked a moment ago. Try again in a minute.",
      );
    }
    this.lastDemandAt = this.clock();
    await this.check();
    return this.state();
  }

  /** One check; a check already running is joined, not repeated. Never throws. */
  check(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.running ??= (async () => {
      const abort = new AbortController();
      this.abort = abort;
      try {
        await this.load();
        if (!abort.signal.aborted) await this.checkOnce(abort);
      } finally {
        this.running = undefined;
        this.abort = undefined;
      }
    })();
    return this.running;
  }

  private async checkOnce(abort: AbortController): Promise<void> {
    const timer = setTimeout(() => {
      abort.abort();
    }, this.checkTimeoutMs);
    timer.unref();
    const at = new Date(this.clock()).toISOString();
    try {
      this.runningVersion = await runningVersionOf(this.runningRoot);
      const running = this.runningVersion;
      if (running === null) {
        // A development build has no version to compare with.
        this.stored = { lastCheckedAt: at, lastError: "development_build", available: null };
        this.proof = null;
        return;
      }
      const list = await this.releases.releases(abort.signal);
      const candidates = list
        .filter((r) => this.prereleases || !r.prerelease)
        .filter((r) => compareVersions(r.version, running) > 0)
        .sort((a, b) => compareVersions(b.version, a.version))
        .slice(0, MAX_LOOKED_AT);
      let available: AvailableRelease | null = null;
      let lastRefusal: string | null = null;
      let proof: typeof this.proof = null;
      let refused = 0;
      for (const release of candidates) {
        try {
          ({ available, proof } = await this.trusted(release, running, abort.signal));
          break;
        } catch (error) {
          const code =
            error instanceof UpdateRefusal || error instanceof PackageError ? error.code : "failed";
          lastRefusal = code;
          this.log("update_release_refused", { version: release.version, code });
          // The release found before is still listed, and only its files
          // couldn't be fetched just now: it stays (S-1868).
          const kept = this.stored.available;
          const still = abort.signal.aborted ? candidates : [release];
          if (PASSING_TROUBLE.has(code) && still.some((r) => r.version === kept?.version)) {
            available = kept;
            proof = this.proof;
            break;
          }
          if (abort.signal.aborted) break;
          // S-159: a key not trusted here (a test release) doesn't count.
          if (code !== "unknown_key") refused += 1;
          if (refused >= MAX_CANDIDATES) break;
        }
      }
      this.stored = {
        lastCheckedAt: at,
        lastError: available === null || available === this.stored.available ? lastRefusal : null,
        available,
      };
      this.proof = proof;
      if (available !== null) this.log("update_available", { version: available.version });
    } catch (error) {
      const code = error instanceof UpdateRefusal ? error.code : "failed";
      this.log("update_check_failed", { code });
      // The last good result stays; only the error and time change.
      this.stored = { ...this.stored, lastCheckedAt: at, lastError: code };
    } finally {
      clearTimeout(timer);
      // The proof first, so a kept result never names a release without it (S-143).
      if (this.stored.available !== null && this.proof !== null) {
        await this.save(PROOF_MANIFEST, this.proof.manifest);
        await this.save(PROOF_SIGNATURE, this.proof.signature);
      }
      await this.save("github-check.json", this.stored);
    }
  }

  /**
   * A candidate release becomes available only when its manifest, published
   * beside the package, is signed by a trusted key (`checkSignedManifest`,
   * D-092's own check) and says the tag's version.
   */
  private async trusted(
    release: ReleaseInfo,
    running: string,
    signal: AbortSignal,
  ): Promise<{
    available: AvailableRelease;
    proof: { readonly manifest: Buffer; readonly signature: Buffer };
  }> {
    const names = releaseAssetNames(release.version);
    const find = (name: string) => release.assets.find((a) => a.name === name);
    const pkg = find(names.package);
    const manifestAsset = find(names.manifest);
    const signatureAsset = find(names.signature);
    if (pkg === undefined || manifestAsset === undefined || signatureAsset === undefined) {
      throw new UpdateRefusal("not_signed", 422, "The release doesn't carry a signed package.");
    }
    if (pkg.size < 22) {
      throw new UpdateRefusal("bad_package", 422, "The release's package is empty.");
    }
    if (pkg.size > this.maxPackageBytes) {
      throw new UpdateRefusal(
        "too_large",
        422,
        "The release's package is larger than Oculus accepts.",
      );
    }
    const manifestBytes = await this.releases.smallAsset(manifestAsset, MAX_MANIFEST_BYTES, signal);
    const signatureBytes = await this.releases.smallAsset(
      signatureAsset,
      MAX_SIGNATURE_BYTES,
      signal,
    );
    const { manifest, keyId } = checkSignedManifest(manifestBytes, signatureBytes, this.keys);
    if (manifest.version !== release.version) {
      throw new UpdateRefusal(
        "wrong_version",
        422,
        "The release's signed manifest is for another version.",
      );
    }
    if (compareVersions(manifest.version, running) <= 0) {
      throw new UpdateRefusal("not_newer", 422, "The release isn't newer than the running one.");
    }
    const have = await migrationsOf(this.runningRoot);
    const newMigrations = manifest.migrations.filter((m) => !have.includes(m));
    const available = Object.freeze({
      version: manifest.version,
      builtAt: manifest.builtAt,
      notes: manifest.notes,
      keyId,
      publishedAt: release.publishedAt,
      prerelease: release.prerelease,
      newMigrations: Object.freeze(newMigrations),
      changesDatabase: newMigrations.length > 0,
      packageAsset: pkg,
    });
    return { available, proof: { manifest: manifestBytes, signature: signatureBytes } };
  }

  // -------------------------------------------------------------- download

  /**
   * Starts downloading the available release `version` into the updates
   * folder and checking it as an uploaded package (one job of `manager`).
   * Only the release this checker found and trusted can be downloaded.
   */
  async startDownload(manager: UpdateManager, version: unknown): Promise<void> {
    await this.load();
    const a = this.stored.available;
    if (a === null || a.version !== version) {
      throw new UpdateRefusal(
        "not_available",
        409,
        "That version isn't the update available from GitHub. Check again.",
      );
    }
    const asset = a.packageAsset;
    const maxBytes = this.maxPackageBytes;
    manager.startDownload(a.version, async (file, step) => {
      const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
      try {
        await this.releases.download(asset, file, { signal, maxBytes, step });
      } catch (error) {
        this.log("update_download_failed", {
          version: a.version,
          code: error instanceof UpdateRefusal ? error.code : "failed",
        });
        throw error;
      }
    });
  }

  // ----------------------------------------------------------------- timer

  /**
   * Checks in the background: first a few minutes after the start (so the
   * start is never delayed), then every `intervalMs` with up to a tenth of
   * it either way as jitter, so servers don't all ask at once.
   */
  start(firstAfterMs?: number): void {
    if (this.timer !== undefined || this.stopped) return;
    const first = firstAfterMs ?? 2 * 60_000 + Math.floor(this.random() * 8 * 60_000);
    const schedule = (ms: number) => {
      this.timer = setTimeout(() => {
        void this.check().finally(() => {
          if (!this.stopped) {
            schedule(Math.floor(this.intervalMs * (0.9 + 0.2 * this.random())));
          }
        });
      }, ms);
      this.timer.unref();
    };
    schedule(first);
  }

  /** Stops the timer and any check in progress. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    this.abort?.abort();
    await this.running?.catch(() => undefined);
  }
}

/**
 * The checker from the environment: `undefined` when checking is off
 * (`OCULUS_UPDATE_SOURCE=off`) or no update keys are set (nothing could be
 * trusted). Throws, naming the variable, for a malformed setting.
 */
export function updateCheckerFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  extra: {
    readonly keys: readonly TrustedKey[] | undefined;
    readonly home?: string;
    readonly maxPackageBytes: number;
    readonly runningRoot?: string;
    readonly get?: HttpGet;
    readonly log?: (event: string, fields: Readonly<Record<string, string>>) => void;
  },
): UpdateChecker | undefined {
  const settings = githubSourceFromEnv(env);
  if (settings === undefined || extra.keys === undefined || extra.keys.length === 0) {
    return undefined;
  }
  return new UpdateChecker({
    releases: new GitHubReleases({
      owner: settings.owner,
      repo: settings.repo,
      ...(settings.token === undefined ? {} : { token: settings.token }),
      ...(extra.get === undefined ? {} : { get: extra.get }),
    }),
    keys: extra.keys,
    ...(extra.home === undefined ? {} : { home: extra.home }),
    ...(extra.runningRoot === undefined ? {} : { runningRoot: extra.runningRoot }),
    ...(extra.log === undefined ? {} : { log: extra.log }),
    intervalMs: settings.intervalMs,
    prereleases: settings.prereleases,
    maxPackageBytes: extra.maxPackageBytes,
  });
}
