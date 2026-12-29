/**
 * Reading an Omeka S installation's API into a snapshot (T-091, D-526).
 *
 * `readOmekaSnapshot` reads the resources core's `OMEKA_RESOURCES` names,
 * page by page (`?page=N&per_page=M`, sorted by ID), and writes each page
 * as Omeka sent it, then downloads every media's original into `files/`.
 * The manifest (`snapshot.json`) is rewritten after each page, so a read
 * that stops (a stop asked for, a lost connection, the server restarted)
 * resumes where it was when run again on the same folder.
 *
 * - **The API key** (`keyIdentity`, `keyCredential`) is added to each API
 *   request's query and nowhere else: never to the manifest, a page file, a
 *   file request, a problem, an error or a log. An API request that
 *   redirects to another origin is refused (`redirected_away`), so the key
 *   is never sent anywhere but the Omeka site.
 * - **The address** is checked as any outside address (public-download.ts:
 *   http or https, public addresses only, the scheme's own port, every
 *   redirect checked). `allowPrivate` (an admin's confirmation, for a test
 *   install) lifts the public-only checks.
 * - **Paced**: `pauseMs` between any two requests (0 to 60 seconds).
 * - **Originals** are streamed to a temporary file while their SHA-256 is
 *   worked out, and kept under `files/<media id>` only when it matches the
 *   `o:sha256` Omeka recorded. A mismatch, a file Omeka lost (404) or one
 *   that can't be fetched is a problem in the manifest; the read goes on.
 *   One an earlier snapshot holds (`earlierFiles`) with the checksum Omeka
 *   gives is used again, not downloaded again.
 * - **Memory**: one page (at most `MAX_OMEKA_PAGE_BYTES`) at a time.
 *
 * Refusals and problems are codes only, never an address or anything the
 * far server said.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  copyFile,
  link,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import {
  DEFAULT_OMEKA_PAUSE_MS,
  DEFAULT_OMEKA_PER_PAGE,
  MAX_OMEKA_PAGES,
  MAX_OMEKA_PAUSE_MS,
  MAX_OMEKA_PER_PAGE,
  MIN_OMEKA_PER_PAGE,
  OMEKA_MANIFEST_FILE,
  OMEKA_RESOURCES,
  newOmekaManifest,
  omekaOriginalFile,
  omekaPageFile,
  omekaSource,
  validateOmekaManifest,
  withOmekaProblem,
  type OmekaReadProblem,
  type OmekaResource,
  type OmekaSnapshotManifest,
} from "@oculus/core/omeka";
import {
  DownloadError,
  checkedUrl,
  confirmedPrivateGet,
  publicGet,
  startDownload,
  type RawGet,
} from "./public-download.js";

/** The largest API page taken (Omeka's pages of 50 items are well under 1 MB). */
export const MAX_OMEKA_PAGE_BYTES = 32 * 2 ** 20;
/** The largest original taken by default. */
export const DEFAULT_OMEKA_FILE_BYTES = 2 * 2 ** 30;
/** Redirects an API request may follow, each to the same origin. */
const MAX_API_REDIRECTS = 5;
/** Originals downloaded between two saves of the manifest. */
const FILES_PER_SAVE = 25;

export type OmekaReadRefusal =
  | "bad_url"
  | "not_public"
  | "key_incomplete"
  | "invalid_options"
  | "other_source"
  | "unreadable_snapshot"
  | "not_allowed"
  | "not_omeka"
  | "http_error"
  | "not_json"
  | "page_too_large"
  | "too_many_pages"
  | "redirected_away"
  | "unreachable"
  | "disk_full"
  | "stopped";

export interface OmekaReadOptions {
  /** The Omeka S installation's address (its `/api` may be included). */
  readonly address: string;
  /** An Omeka API key, both halves or neither (public data only then). */
  readonly keyIdentity?: string;
  readonly keyCredential?: string;
  /** The snapshot's folder: made if missing; an unfinished read in it resumes. */
  readonly dir: string;
  /** Resources a page asks for (1 to 100). A resumed read keeps its own. */
  readonly perPage?: number;
  /** Milliseconds between two requests (0 to 60,000). */
  readonly pauseMs?: number;
  /** Only when an admin confirmed a private or local address (a test install). */
  readonly allowPrivate?: boolean;
  /** False: read the metadata only. */
  readonly downloadFiles?: boolean;
  readonly maxFileBytes?: number;
  /** An earlier snapshot's `files` folder, whose originals may be used again. */
  readonly earlierFiles?: string;
  readonly signal?: AbortSignal;
  /** For tests: the GET used (the real one checks addresses as described above). */
  readonly get?: RawGet;
  /** For tests: the pause. */
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  readonly now?: () => Date;
  /** Told after each page and each original. */
  readonly onProgress?: (progress: OmekaReadProgress) => void;
}

export interface OmekaReadProgress {
  readonly resource: OmekaResource | "files";
  readonly pages: number;
  readonly count: number;
}

export type OmekaReadResult =
  | { readonly ok: true; readonly manifest: OmekaSnapshotManifest }
  | {
      readonly ok: false;
      readonly code: OmekaReadRefusal;
      /** Where the read got to, saved; run again on the folder to resume. */
      readonly manifest?: OmekaSnapshotManifest;
    };

class ReadStop extends Error {
  constructor(readonly code: OmekaReadRefusal) {
    super(code);
    this.name = "ReadStop";
  }
}

/** Something this server's own disk refused, never the far one. */
class LocalError extends Error {
  constructor(cause: unknown) {
    super("local", { cause });
    this.name = "LocalError";
  }
}

const KEY_PART = /^[A-Za-z0-9_-]{1,200}$/u;

const defaultSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new ReadStop("stopped"));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new ReadStop("stopped"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

async function readBody(reply: IncomingMessage, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of reply as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) {
      reply.destroy();
      throw new ReadStop("page_too_large");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Writes `text` to `path` through a temporary file, so a stop never leaves half a file. */
async function writeWhole(path: string, text: string): Promise<void> {
  const temporary = `${path}.${randomBytes(6).toString("hex")}.part`;
  await writeFile(temporary, text, { mode: 0o600 });
  await rename(temporary, path);
}

async function sha256Of(path: string): Promise<{ sha256: string; bytes: number } | undefined> {
  try {
    const handle = await open(path, "r");
    try {
      const hash = createHash("sha256");
      let bytes = 0;
      for await (const chunk of handle.createReadStream() as AsyncIterable<Buffer>) {
        hash.update(chunk);
        bytes += chunk.length;
      }
      return { sha256: hash.digest("hex"), bytes };
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

/** An earlier snapshot's original put at `target` when it is the one Omeka has now. */
async function useAgain(
  earlier: string,
  target: string,
  expected: string,
): Promise<{ sha256: string; bytes: number } | undefined> {
  const there = await sha256Of(earlier);
  if (there?.sha256 !== expected) return undefined;
  try {
    // The same file under both names while the earlier snapshot may still be put back.
    await link(earlier, target).catch(() => copyFile(earlier, target));
    return there;
  } catch {
    return undefined;
  }
}

function ownString(o: Record<string, unknown>, key: string): string | undefined {
  const d = Object.getOwnPropertyDescriptor(o, key);
  const v = d !== undefined && "value" in d ? (d.value as unknown) : undefined;
  return typeof v === "string" ? v : undefined;
}

function ownId(o: Record<string, unknown>): number | undefined {
  const d = Object.getOwnPropertyDescriptor(o, "o:id");
  const v = d !== undefined && "value" in d ? (d.value as unknown) : undefined;
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : undefined;
}

/**
 * Reads (or resumes reading) an Omeka S installation into the snapshot
 * folder `options.dir`. Never throws for anything the far server does.
 */
export async function readOmekaSnapshot(options: OmekaReadOptions): Promise<OmekaReadResult> {
  const source = omekaSource(options.address);
  if (source === undefined) return { ok: false, code: "bad_url" };
  const allowPrivate = options.allowPrivate === true;
  try {
    checkedUrl(`${source}/api`, undefined, allowPrivate);
  } catch (error) {
    return { ok: false, code: error instanceof DownloadError ? toRefusal(error) : "bad_url" };
  }
  const identity = options.keyIdentity ?? "";
  const credential = options.keyCredential ?? "";
  if ((identity === "") !== (credential === "")) return { ok: false, code: "key_incomplete" };
  if (identity !== "" && (!KEY_PART.test(identity) || !KEY_PART.test(credential))) {
    return { ok: false, code: "key_incomplete" };
  }
  const perPageAsked = options.perPage ?? DEFAULT_OMEKA_PER_PAGE;
  const pauseMs = options.pauseMs ?? DEFAULT_OMEKA_PAUSE_MS;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_OMEKA_FILE_BYTES;
  if (
    !Number.isSafeInteger(perPageAsked) ||
    perPageAsked < MIN_OMEKA_PER_PAGE ||
    perPageAsked > MAX_OMEKA_PER_PAGE ||
    !Number.isSafeInteger(pauseMs) ||
    pauseMs < 0 ||
    pauseMs > MAX_OMEKA_PAUSE_MS ||
    !Number.isSafeInteger(maxFileBytes) ||
    maxFileBytes < 1
  ) {
    return { ok: false, code: "invalid_options" };
  }
  const signal = options.signal ?? new AbortController().signal;
  const get = options.get ?? (allowPrivate ? confirmedPrivateGet : publicGet);
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? (() => new Date());
  const dir = options.dir;
  const manifestPath = join(dir, OMEKA_MANIFEST_FILE);

  // Start, or resume what is in the folder.
  let manifest: OmekaSnapshotManifest;
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    let text: string | undefined;
    try {
      text = await readFile(manifestPath, "utf8");
    } catch (error) {
      if ((error as { code?: unknown }).code !== "ENOENT") throw error;
    }
    if (text === undefined) {
      manifest = newOmekaManifest(source, now().toISOString(), perPageAsked);
      await writeWhole(manifestPath, JSON.stringify(manifest));
    } else {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return { ok: false, code: "unreadable_snapshot" };
      }
      const checked = validateOmekaManifest(parsed);
      if (!checked.ok) return { ok: false, code: "unreadable_snapshot" };
      if (checked.value.source !== source) return { ok: false, code: "other_source" };
      manifest = checked.value;
    }
  } catch {
    return { ok: false, code: "unreadable_snapshot" };
  }
  const perPage = manifest.perPage;
  const save = async (): Promise<void> => {
    await writeWhole(manifestPath, JSON.stringify(manifest));
  };
  let requests = 0;
  const pace = async (): Promise<void> => {
    if (signal.aborted) throw new ReadStop("stopped");
    if (requests > 0 && pauseMs > 0) await sleep(pauseMs, signal);
    requests += 1;
  };

  /** One API page, as parsed JSON, and the total Omeka gave. */
  const apiPage = async (
    resource: OmekaResource,
    page: number,
  ): Promise<{ readonly body: unknown; readonly total: number | undefined }> => {
    const query = new URLSearchParams({
      sort_by: "id",
      sort_order: "asc",
      page: String(page),
      per_page: String(perPage),
    });
    if (identity !== "") {
      query.set("key_identity", identity);
      query.set("key_credential", credential);
    }
    let url = checkedUrl(`${source}/api/${resource}?${query.toString()}`, undefined, allowPrivate);
    const origin = url.origin;
    await pace();
    for (let hop = 0; ; hop += 1) {
      let reply: IncomingMessage;
      try {
        reply = await get(url, signal);
      } catch (error) {
        if (signal.aborted) throw new ReadStop("stopped");
        const code = (error as { code?: unknown }).code;
        throw new ReadStop(code === "EOCULUSPRIVATEADDRESS" ? "not_public" : "unreachable");
      }
      const status = reply.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = reply.headers.location;
        reply.destroy();
        if (hop >= MAX_API_REDIRECTS) throw new ReadStop("redirected_away");
        const next = checkedUrl(location, url, allowPrivate);
        // The key is in the query: never follow it to another origin.
        if (next.origin !== origin) throw new ReadStop("redirected_away");
        url = next;
        continue;
      }
      if (status !== 200) {
        reply.destroy();
        throw new ReadStop(
          status === 401 || status === 403
            ? "not_allowed"
            : status === 404
              ? "not_omeka"
              : "http_error",
        );
      }
      const totalText = reply.headers["omeka-s-total-results"];
      const total =
        typeof totalText === "string" && /^\d{1,15}$/u.test(totalText)
          ? Number(totalText)
          : undefined;
      const bytes = await readBody(reply, MAX_OMEKA_PAGE_BYTES).catch((error: unknown) => {
        // The line dropped inside the page: nothing kept here is damaged (S-1831).
        if (error instanceof ReadStop) throw error;
        throw new ReadStop(signal.aborted ? "stopped" : "unreachable");
      });
      try {
        return { body: JSON.parse(bytes.toString("utf8")) as unknown, total };
      } catch {
        throw new ReadStop("not_json");
      }
    }
  };

  try {
    // The resources, page by page.
    for (const resource of OMEKA_RESOURCES) {
      let progress = manifest.resources[resource];
      while (!progress.done) {
        const page = progress.pages + 1;
        if (page > MAX_OMEKA_PAGES) throw new ReadStop("too_many_pages");
        const { body, total } = await apiPage(resource, page);
        if (!Array.isArray(body)) throw new ReadStop("not_json");
        const entries = body.filter(
          (e: unknown): e is Record<string, unknown> =>
            typeof e === "object" &&
            e !== null &&
            !Array.isArray(e) &&
            ownId(e as Record<string, unknown>) !== undefined,
        );
        if (entries.length !== body.length) {
          manifest = withOmekaProblem(manifest, { code: "entry_without_id", resource });
        }
        if (body.length > 0) {
          await mkdir(join(dir, resource), { recursive: true, mode: 0o700 });
          await writeWhole(join(dir, omekaPageFile(resource, page)), JSON.stringify(entries));
        }
        progress = {
          pages: body.length > 0 ? page : progress.pages,
          count: progress.count + entries.length,
          done: body.length < perPage,
          ...(total === undefined ? {} : { total }),
        };
        manifest = { ...manifest, resources: { ...manifest.resources, [resource]: progress } };
        await save();
        options.onProgress?.({ resource, pages: progress.pages, count: progress.count });
      }
    }

    // The originals.
    if (options.downloadFiles !== false && !manifest.filesDone) {
      await mkdir(join(dir, "files"), { recursive: true, mode: 0o700 });
      let sinceSave = 0;
      let tried = 0;
      // One list added to, not copied for each original.
      const files: Record<string, { readonly bytes: number; readonly sha256: string }> = {
        ...manifest.files,
      };
      manifest = { ...manifest, files };
      const troubled = new Set(
        manifest.problems.flatMap((p) =>
          p.resource === "media" && p.id !== undefined ? [p.id] : [],
        ),
      );
      /** After one original: saved now and then, so a read cut off goes on from here. */
      const handled = async (page: number): Promise<void> => {
        sinceSave += 1;
        if (sinceSave >= FILES_PER_SAVE) {
          sinceSave = 0;
          await save();
        }
        options.onProgress?.({ resource: "files", pages: page, count: tried });
      };
      for (let page = 1; page <= manifest.resources.media.pages; page += 1) {
        let entries: unknown;
        try {
          entries = JSON.parse(await readFile(join(dir, omekaPageFile("media", page)), "utf8"));
        } catch {
          throw new ReadStop("unreadable_snapshot");
        }
        if (!Array.isArray(entries)) throw new ReadStop("unreadable_snapshot");
        for (const entry of entries as unknown[]) {
          if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
          const id = ownId(entry as Record<string, unknown>);
          const address = ownString(entry as Record<string, unknown>, "o:original_url");
          if (id === undefined || address === undefined) continue;
          // Heeded between originals used again too, which ask the site for nothing (S-1831).
          if (signal.aborted) throw new ReadStop("stopped");
          tried += 1;
          const expected = ownString(entry as Record<string, unknown>, "o:sha256")?.toLowerCase();
          const target = join(dir, omekaOriginalFile(id));
          const known = files[String(id)];
          if (known !== undefined) {
            const there = await stat(target).catch(() => undefined);
            if (there?.size === known.bytes) continue;
          } else {
            // Kept before the manifest was saved (a stop between the two).
            const there = await sha256Of(target);
            if (there !== undefined && (expected === undefined || there.sha256 === expected)) {
              files[String(id)] = there;
              manifest = withoutFileProblem(manifest, troubled, id);
              await handled(page);
              continue;
            }
          }
          const again =
            options.earlierFiles === undefined || expected === undefined
              ? undefined
              : await useAgain(join(options.earlierFiles, String(id)), target, expected);
          if (again !== undefined) {
            files[String(id)] = again;
            manifest = withoutFileProblem(manifest, troubled, id);
            await handled(page);
            continue;
          }
          const problem = await downloadOriginal(
            address,
            target,
            expected,
            maxFileBytes,
            allowPrivate,
            signal,
            options.get,
            pace,
          );
          // What this try found takes the place of what an earlier one did (S-1831).
          manifest = withoutFileProblem(manifest, troubled, id);
          if ("code" in problem) {
            manifest = withOmekaProblem(manifest, { code: problem.code, resource: "media", id });
          } else {
            files[String(id)] = problem;
          }
          await handled(page);
        }
      }
      manifest = { ...manifest, filesDone: true };
    }
    manifest = { ...manifest, finishedAt: now().toISOString() };
    await save();
    return { ok: true, manifest };
  } catch (error) {
    const code: OmekaReadRefusal =
      error instanceof ReadStop
        ? error.code
        : error instanceof DownloadError
          ? toRefusal(error)
          : signal.aborted
            ? "stopped"
            : noSpace(error)
              ? "disk_full"
              : "unreadable_snapshot";
    try {
      await save();
    } catch {
      // The last good manifest stays.
    }
    return { ok: false, code, manifest };
  }
}

/** The disk, or this account's share of it, is full. */
function noSpace(error: unknown): boolean {
  return ["ENOSPC", "EDQUOT"].includes(String((error as { code?: unknown }).code));
}

/** The manifest without the problem an earlier try at this original left. */
function withoutFileProblem(
  manifest: OmekaSnapshotManifest,
  troubled: Set<number>,
  id: number,
): OmekaSnapshotManifest {
  if (!troubled.delete(id)) return manifest;
  const problems = manifest.problems.filter((p) => p.resource !== "media" || p.id !== id);
  const gone = manifest.problems.length - problems.length;
  return { ...manifest, problems, problemCount: manifest.problemCount - gone };
}

function toRefusal(error: DownloadError): OmekaReadRefusal {
  switch (error.code) {
    case "bad_url":
      return "bad_url";
    case "not_public":
      return "not_public";
    case "too_many_redirects":
      return "redirected_away";
    default:
      return "unreachable";
  }
}

/**
 * Downloads one original to `target` through a temporary file, checking
 * its SHA-256; answers its entry or a problem code. Throws to stop, and
 * when it can't be written here: a full disk is no fault of the file's.
 */
async function downloadOriginal(
  address: string,
  target: string,
  expected: string | undefined,
  maxBytes: number,
  allowPrivate: boolean,
  signal: AbortSignal,
  get: RawGet | undefined,
  pace: () => Promise<void>,
): Promise<{ readonly bytes: number; readonly sha256: string } | { readonly code: string }> {
  await pace();
  const temporary = `${target}.${randomBytes(6).toString("hex")}.part`;
  try {
    const download = await startDownload(address, {
      signal,
      maxBytes,
      allowPrivate,
      ...(get === undefined ? {} : { get }),
    });
    const hash = createHash("sha256");
    let bytes = 0;
    const local = (error: unknown): never => {
      throw new LocalError(error);
    };
    const out = await open(temporary, "wx", 0o600).catch((error: unknown) => {
      download.close();
      return local(error);
    });
    try {
      for await (const chunk of download.chunks) {
        bytes += chunk.length;
        if (bytes > maxBytes) {
          download.close();
          throw new DownloadError("too_large");
        }
        hash.update(chunk);
        await out.writeFile(chunk).catch(local);
      }
    } finally {
      await out.close();
    }
    const sha256 = hash.digest("hex");
    if (expected !== undefined && sha256 !== expected) {
      await rm(temporary, { force: true });
      return { code: "checksum_mismatch" };
    }
    await rename(temporary, target);
    return { bytes, sha256 };
  } catch (error) {
    await rm(temporary, { force: true });
    if (signal.aborted) throw new ReadStop("stopped");
    if (error instanceof DownloadError) {
      switch (error.code) {
        case "not_found":
          return { code: "file_missing" };
        case "too_large":
          return { code: "file_too_large" };
        case "not_public":
          return { code: "file_not_public" };
        default:
          return { code: "file_unreachable" };
      }
    }
    if (error instanceof ReadStop) throw error;
    if (error instanceof LocalError) throw error.cause;
    return { code: "file_unreachable" };
  }
}

export type { OmekaReadProblem };
