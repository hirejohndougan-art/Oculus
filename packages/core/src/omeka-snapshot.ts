/**
 * The Omeka S snapshot (T-091, D-526): what the API read leaves on disk and
 * the import reads, so a dry run and the import see the same data and an
 * offline export in the same shape works too.
 *
 * A snapshot is a folder: `snapshot.json` (the manifest below), one folder
 * per resource holding the API's pages as Omeka sent them
 * (`items/page-0001.json`), and `files/<media id>` for each original.
 *
 * The manifest never holds the API key: `omekaSource` keeps the scheme,
 * host and path of the address and drops everything else (query, fragment,
 * user name and password), and `validateOmekaManifest` refuses a source
 * that holds any of them.
 *
 * Pure: no files, no network. Never throws.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const OMEKA_SNAPSHOT_FORMAT = "oculus-omeka-snapshot";
export const OMEKA_SNAPSHOT_VERSION = 1;
export const OMEKA_MANIFEST_FILE = "snapshot.json";

/**
 * The API resources read, in the order they are read: the definitions
 * first, then item sets, items and media. Sites only for their slugs (old
 * links, T-098); pages and users are out of scope (T-096, T-097 dropped).
 */
export const OMEKA_RESOURCES = [
  "vocabularies",
  "properties",
  "resource_classes",
  "resource_templates",
  "sites",
  "item_sets",
  "items",
  "media",
] as const;
export type OmekaResource = (typeof OMEKA_RESOURCES)[number];

/** The most pages one resource may have (at 50 a page, 500,000 resources). */
export const MAX_OMEKA_PAGES = 10_000;
/** The most problems a manifest keeps; past it only the count goes up. */
export const MAX_OMEKA_PROBLEMS = 1000;
/** Resources a page asks for: 1 to 100 (Omeka's own default is 25). */
export const MIN_OMEKA_PER_PAGE = 1;
export const MAX_OMEKA_PER_PAGE = 100;
export const DEFAULT_OMEKA_PER_PAGE = 50;
/** The pause between two requests, in milliseconds: 0 to 60 seconds. */
export const DEFAULT_OMEKA_PAUSE_MS = 500;
export const MAX_OMEKA_PAUSE_MS = 60_000;

/** How far one resource has been read. */
export interface OmekaResourceProgress {
  /** Pages written so far: the next page to read is `pages + 1`. */
  readonly pages: number;
  /** Resources in those pages. */
  readonly count: number;
  /** True once a short or empty page said there are no more. */
  readonly done: boolean;
  /** What Omeka said the total is (`Omeka-S-Total-Results`), if it did. */
  readonly total?: number;
}

/** One original downloaded and checked. */
export interface OmekaFileEntry {
  readonly bytes: number;
  readonly sha256: string;
}

/** Something the read couldn't do; it went on. Codes only, never an address. */
export interface OmekaReadProblem {
  readonly code: string;
  readonly resource?: OmekaResource;
  /** The Omeka ID of the resource concerned, if one. */
  readonly id?: number;
}

export interface OmekaSnapshotManifest {
  readonly format: typeof OMEKA_SNAPSHOT_FORMAT;
  readonly version: typeof OMEKA_SNAPSHOT_VERSION;
  /** The Omeka S installation: scheme, host and path only (`omekaSource`). */
  readonly source: string;
  /**
   * Resources a page asked for. Fixed for the whole read: a resumed read
   * keeps it, so its pages line up with those already written.
   */
  readonly perPage: number;
  readonly startedAt: string;
  /** When every resource and file was read; null while a read is unfinished. */
  readonly finishedAt: string | null;
  readonly resources: Readonly<Record<OmekaResource, OmekaResourceProgress>>;
  /** Originals by media ID (decimal text). */
  readonly files: Readonly<Record<string, OmekaFileEntry>>;
  /** True once every media page's originals were tried. */
  readonly filesDone: boolean;
  readonly problems: readonly OmekaReadProblem[];
  /** Problems in all, including those past `MAX_OMEKA_PROBLEMS`. */
  readonly problemCount: number;
}

/**
 * The Omeka S installation an address names, as the manifest keeps it:
 * `https://host[:port]/path` with no query, fragment, user name or
 * password, no trailing `/`, and a trailing `/api` dropped (people paste the
 * API's address). Undefined for anything but an http or https address.
 */
export function omekaSource(address: unknown): string | undefined {
  if (typeof address !== "string" || address.length === 0 || address.length > 2000) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (url.hostname === "") return undefined;
  let path = url.pathname.replace(/\/+$/u, "");
  if (/\/api$/iu.test(path)) path = path.slice(0, -4);
  return `${url.protocol}//${url.host}${path}`;
}

/** The file one page of a resource is kept in, relative to the snapshot. */
export function omekaPageFile(resource: OmekaResource, page: number): string {
  return `${resource}/page-${String(page).padStart(4, "0")}.json`;
}

/** The file one original is kept in, relative to the snapshot. */
export function omekaOriginalFile(mediaId: number): string {
  return `files/${String(mediaId)}`;
}

/** A manifest for a read that hasn't started on any resource. */
export function newOmekaManifest(
  source: string,
  startedAt: string,
  perPage: number = DEFAULT_OMEKA_PER_PAGE,
): OmekaSnapshotManifest {
  const resources = {} as Record<OmekaResource, OmekaResourceProgress>;
  for (const r of OMEKA_RESOURCES) resources[r] = { pages: 0, count: 0, done: false };
  return {
    format: OMEKA_SNAPSHOT_FORMAT,
    version: OMEKA_SNAPSHOT_VERSION,
    source,
    perPage,
    startedAt,
    finishedAt: null,
    resources,
    files: {},
    filesDone: false,
    problems: [],
    problemCount: 0,
  };
}

/** The manifest with one more problem (kept while there is room, always counted). */
export function withOmekaProblem(
  manifest: OmekaSnapshotManifest,
  problem: OmekaReadProblem,
): OmekaSnapshotManifest {
  return {
    ...manifest,
    problems:
      manifest.problems.length < MAX_OMEKA_PROBLEMS
        ? [...manifest.problems, problem]
        : manifest.problems,
    problemCount: manifest.problemCount + 1,
  };
}

const SHA256 = /^[0-9a-f]{64}$/u;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/u;
const CODE = /^[a-z][a-z0-9_]{0,63}$/u;

function own(o: Record<string, unknown>, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(o, key);
  return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
}

function count(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
}

/**
 * Reads a manifest from parsed JSON. Refuses anything not of this format
 * and version, and a source that isn't what `omekaSource` would keep (so a
 * key can't hide in it).
 */
export function validateOmekaManifest(input: unknown): Validated<OmekaSnapshotManifest> {
  const issues: Issue[] = [];
  const bad = (path: (string | number)[], code: string, message: string): void => {
    if (issues.length < 50) issues.push(issue(path, code, message));
  };
  if (!isPlainObject(input)) {
    return { ok: false, issues: [issue([], "not_a_manifest", "This isn't an Omeka snapshot.")] };
  }
  if (own(input, "format") !== OMEKA_SNAPSHOT_FORMAT) {
    return {
      ok: false,
      issues: [issue(["format"], "not_a_manifest", "This isn't an Omeka snapshot.")],
    };
  }
  if (own(input, "version") !== OMEKA_SNAPSHOT_VERSION) {
    return {
      ok: false,
      issues: [
        issue(
          ["version"],
          "unsupported_version",
          "This snapshot was made by another version of Oculus.",
        ),
      ],
    };
  }
  const source = own(input, "source");
  if (typeof source !== "string" || omekaSource(source) !== source) {
    bad(["source"], "invalid_source", "The snapshot's source isn't a plain Omeka address.");
  }
  const perPage = own(input, "perPage");
  if (
    typeof perPage !== "number" ||
    !Number.isSafeInteger(perPage) ||
    perPage < MIN_OMEKA_PER_PAGE ||
    perPage > MAX_OMEKA_PER_PAGE
  ) {
    bad(["perPage"], "invalid_per_page", "perPage isn't 1 to 100.");
  }
  const startedAt = own(input, "startedAt");
  if (typeof startedAt !== "string" || !ISO.test(startedAt)) {
    bad(["startedAt"], "invalid_time", "startedAt isn't a UTC time.");
  }
  const finishedAt = own(input, "finishedAt");
  if (finishedAt !== null && (typeof finishedAt !== "string" || !ISO.test(finishedAt))) {
    bad(["finishedAt"], "invalid_time", "finishedAt isn't a UTC time or null.");
  }
  const resourcesIn = own(input, "resources");
  const resources = {} as Record<OmekaResource, OmekaResourceProgress>;
  if (!isPlainObject(resourcesIn)) {
    bad(["resources"], "invalid_resources", "resources is missing.");
  } else {
    for (const key of Object.keys(resourcesIn)) {
      if (!(OMEKA_RESOURCES as readonly string[]).includes(key)) {
        bad(["resources", key], "unknown_resource", `${key} isn't a resource Oculus reads.`);
      }
    }
    for (const r of OMEKA_RESOURCES) {
      const p = own(resourcesIn, r);
      if (!isPlainObject(p)) {
        bad(["resources", r], "invalid_resources", `${r} is missing.`);
        continue;
      }
      const pages = own(p, "pages");
      const n = own(p, "count");
      const done = own(p, "done");
      const total = own(p, "total");
      if (!count(pages, MAX_OMEKA_PAGES) || !count(n, MAX_OMEKA_PAGES * MAX_OMEKA_PER_PAGE)) {
        bad(["resources", r], "invalid_resources", `${r}'s pages or count isn't a count.`);
        continue;
      }
      if (typeof done !== "boolean") {
        bad(["resources", r, "done"], "invalid_resources", `${r}'s done isn't true or false.`);
        continue;
      }
      if (total !== undefined && !count(total, Number.MAX_SAFE_INTEGER)) {
        bad(["resources", r, "total"], "invalid_resources", `${r}'s total isn't a count.`);
        continue;
      }
      resources[r] = { pages, count: n, done, ...(total === undefined ? {} : { total }) };
    }
  }
  const filesIn = own(input, "files");
  const files: Record<string, OmekaFileEntry> = {};
  if (!isPlainObject(filesIn)) {
    bad(["files"], "invalid_files", "files is missing.");
  } else {
    for (const [id, entry] of Object.entries(filesIn)) {
      const bytes = isPlainObject(entry) ? own(entry, "bytes") : undefined;
      const sha = isPlainObject(entry) ? own(entry, "sha256") : undefined;
      if (!/^[1-9]\d{0,14}$/u.test(id) || !count(bytes, Number.MAX_SAFE_INTEGER)) {
        bad(["files", id], "invalid_files", "A file entry isn't a media ID with its size.");
      } else if (typeof sha !== "string" || !SHA256.test(sha)) {
        bad(["files", id, "sha256"], "invalid_files", "A file entry's SHA-256 isn't one.");
      } else {
        files[id] = { bytes, sha256: sha };
      }
    }
  }
  const filesDone = own(input, "filesDone");
  if (typeof filesDone !== "boolean") bad(["filesDone"], "invalid_files", "filesDone is missing.");
  const problemsIn = own(input, "problems");
  const problems: OmekaReadProblem[] = [];
  if (!Array.isArray(problemsIn) || problemsIn.length > MAX_OMEKA_PROBLEMS) {
    bad(["problems"], "invalid_problems", "problems isn't a list.");
  } else {
    problemsIn.forEach((p: unknown, i) => {
      const code = isPlainObject(p) ? own(p, "code") : undefined;
      const resource = isPlainObject(p) ? own(p, "resource") : undefined;
      const id = isPlainObject(p) ? own(p, "id") : undefined;
      if (
        typeof code !== "string" ||
        !CODE.test(code) ||
        (resource !== undefined && !(OMEKA_RESOURCES as readonly unknown[]).includes(resource)) ||
        (id !== undefined && !count(id, Number.MAX_SAFE_INTEGER))
      ) {
        bad(["problems", i], "invalid_problems", "A problem isn't a code with its resource.");
        return;
      }
      problems.push({
        code,
        ...(resource === undefined ? {} : { resource: resource as OmekaResource }),
        ...(id === undefined ? {} : { id }),
      });
    });
  }
  const problemCount = own(input, "problemCount");
  if (!count(problemCount, Number.MAX_SAFE_INTEGER) || problemCount < problems.length) {
    bad(["problemCount"], "invalid_problems", "problemCount isn't a count.");
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      format: OMEKA_SNAPSHOT_FORMAT,
      version: OMEKA_SNAPSHOT_VERSION,
      source: source as string,
      perPage: perPage as number,
      startedAt: startedAt as string,
      finishedAt: finishedAt as string | null,
      resources,
      files,
      filesDone: filesDone as boolean,
      problems,
      problemCount: problemCount as number,
    },
  };
}
