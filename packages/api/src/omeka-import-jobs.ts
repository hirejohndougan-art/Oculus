/**
 * The Omeka S import's work on the server (T-099a, D-526, D-528): one
 * workspace per organization in the import folder (`OCULUS_OMEKA_DIR`), and
 * the jobs that run in it, for the admin screen's routes.
 *
 * The folder of an organization (`<root>/<organization ID>/`) holds:
 *
 * ```
 * snapshot/        the snapshot (T-091), read or resumed by a read job
 * earlier/         the snapshot a read from the start takes the place of, until
 *                  that read ends: its originals are used again (T-100)
 * mapping.json     the mapping the admin saved (T-092); the default until then
 * copies.json      a person's answers on records copied by hand before (S-1005)
 * report.json      the last import's report, kept for download
 * ```
 *
 * While an uploaded export is taken in (S-525, D-842) it also holds
 * `upload-<random>.zip`, `incoming-<random>/` (the export being unpacked)
 * and, for a moment, `replaced-<random>/` (the snapshot it takes the place
 * of). A server stopped meanwhile leaves them; the next upload clears them.
 *
 * - **Who.** Every step is for system managers only (`myAccess`), and the
 *   import itself runs through the service as the person who started it
 *   (T-093c's port), so every permission and check still applies.
 * - **One job at a time per organization**, `MAX_RUNNING_OMEKA_JOBS` in the
 *   process, and one on every server using the database (`hold`, S-602). A
 *   job is a read (address and key; the key is held in memory
 *   for that read only and never written anywhere), an upload (an offline
 *   export's ZIP, received and unpacked in place of a read, omeka-snapshot-zip.ts)
 *   or an import. Its stage,
 *   progress and outcome are kept in memory; a stop is asked with `stop`.
 *   Both resume: a read on the same snapshot carries on where it was, an
 *   import run again finds what it made by Omeka ID.
 *   Where the process ends with its answer, a job is kept for the host's
 *   background job instead (S-1468, import-queue.ts), which does it a part at
 *   a time (`runPart`); a read's key is then kept sealed until it ends.
 * - **The dry run** (`dryRun`) reads the snapshot and the mapping and
 *   answers the plan's report: counts, unmapped properties, problems, and
 *   what the read itself couldn't do.
 *   Nothing is written to the catalogue.
 * - **Copied by hand before** (S-1005, D-992): the dry run lists the records
 *   whose staff notes name an Omeka item, each a likely match a person says
 *   yes or no to (`saveCopies`). The import isn't started while any is
 *   unanswered (`copies_unanswered`), and leaves the confirmed ones as they are.
 * - **Limits**: the snapshot is loaded page by page, keeping parsed items
 *   only; past `MAX_OMEKA_LOADED` resources of a kind it is refused
 *   (`snapshot_too_large`) before anything is planned.
 */
import {
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { randomBytes } from "node:crypto";
import type { HoldImport, ImportHold } from "./import-lock.js";
import {
  laterOf,
  partOver,
  type ImportPart,
  type ImportPartEnd,
  type ImportQueue,
} from "./import-queue.js";
import { basename, join } from "node:path";
import { isOrganizationId, issue, type FieldTemplate } from "@oculus/core";
import {
  OMEKA_MANIFEST_FILE,
  defaultOmekaMapping,
  omekaBasePath,
  omekaNewFieldDefinitions,
  omekaPageFile,
  omekaPropertyUses,
  parseOmekaClass,
  parseOmekaItem,
  parseOmekaItemSet,
  parseOmekaMedia,
  parseOmekaProperty,
  parseOmekaSite,
  omekaCopiesOf,
  planOmekaImport,
  readOmekaCopyAnswers,
  validateOmekaManifest,
  validateOmekaMapping,
  withOmekaCopyAnswers,
  type OmekaCopyAnswer,
  type OmekaCopyPlanned,
  type OmekaImportPlan,
  type OmekaImportReport,
  type OmekaItem,
  type OmekaItemSet,
  type OmekaKnownRecords,
  type OmekaLikelyCopy,
  type OmekaMapping,
  type OmekaMedia,
  type OmekaResource,
  type OmekaSite,
  type OmekaSnapshotManifest,
} from "@oculus/core/omeka";
import type {
  FileStore,
  RecordService,
  ServiceContext,
  ServiceRefusal,
  ServiceResult,
} from "@oculus/service";
import {
  runOmekaImport,
  serviceOmekaImportPort,
  type OmekaImportPort,
  type OmekaImportResult,
  type OmekaPortService,
} from "@oculus/service/omeka-import";
import { untilAborted } from "./abortable.js";
import {
  readOmekaSnapshot,
  type OmekaReadOptions,
  type OmekaReadProgress,
  type OmekaReadResult,
} from "./omeka-snapshot-read.js";

import {
  MAX_SNAPSHOT_ZIP_BYTES,
  SNAPSHOT_FREE_MARGIN,
  SnapshotZipError,
  unpackSnapshotZip,
  type SnapshotZipLimits,
} from "./omeka-snapshot-zip.js";

/** Jobs running at once in the process. */
export const MAX_RUNNING_OMEKA_JOBS = 2;
/** The most resources of one kind a snapshot loaded for a plan may hold. */
export const MAX_OMEKA_LOADED = {
  items: 50_000,
  item_sets: 5_000,
  media: 200_000,
  properties: 10_000,
  resource_classes: 10_000,
  sites: 1_000,
} as const;
/** The template the import uses when no mapping was saved (the starter's). */
export const OMEKA_IMPORT_DEFAULT_TEMPLATE = "item";

const SNAPSHOT = "snapshot";
const EARLIER = "earlier";
const MAPPING = "mapping.json";
const REPORT = "report.json";
const COPIES = "copies.json";

/** The snapshot's parsed resources, what a plan needs of them. */
export interface LoadedOmekaSnapshot {
  readonly manifest: OmekaSnapshotManifest;
  readonly items: readonly OmekaItem[];
  readonly itemSets: readonly OmekaItemSet[];
  readonly media: readonly OmekaMedia[];
  readonly sites: readonly OmekaSite[];
  readonly labels: ReadonlyMap<string, string>;
  /** Resource classes' labels, by ID. */
  readonly classes: ReadonlyMap<number, string>;
  /** Resources that couldn't be read as Omeka resources, by kind: left out. */
  readonly unreadable: Readonly<Record<string, number>>;
}

export type LoadRefusal = "no_snapshot" | "unreadable_snapshot" | "snapshot_too_large";

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

/**
 * Reads a snapshot folder into the parsed resources a plan takes, a page at
 * a time. Refused when there is no snapshot, it can't be read, or it holds
 * more than `MAX_OMEKA_LOADED`.
 */
export async function loadOmekaSnapshot(
  dir: string,
): Promise<{ ok: true; value: LoadedOmekaSnapshot } | { ok: false; code: LoadRefusal }> {
  let manifestInput: unknown;
  try {
    manifestInput = await readJson(join(dir, OMEKA_MANIFEST_FILE));
  } catch (error) {
    const missing = (error as { code?: unknown }).code === "ENOENT";
    return { ok: false, code: missing ? "no_snapshot" : "unreadable_snapshot" };
  }
  const manifest = validateOmekaManifest(manifestInput);
  if (!manifest.ok) return { ok: false, code: "unreadable_snapshot" };
  const unreadable: Record<string, number> = {};
  const load = async <T>(
    resource: OmekaResource & keyof typeof MAX_OMEKA_LOADED,
    parse: (input: unknown) => T | undefined,
  ): Promise<T[] | LoadRefusal> => {
    const out: T[] = [];
    const pages = manifest.value.resources[resource].pages;
    for (let page = 1; page <= pages; page += 1) {
      let entries: unknown;
      try {
        entries = await readJson(join(dir, omekaPageFile(resource, page)));
      } catch {
        return "unreadable_snapshot";
      }
      if (!Array.isArray(entries)) return "unreadable_snapshot";
      for (const entry of entries as unknown[]) {
        const parsed = parse(entry);
        if (parsed === undefined) unreadable[resource] = (unreadable[resource] ?? 0) + 1;
        else out.push(parsed);
        if (out.length > MAX_OMEKA_LOADED[resource]) return "snapshot_too_large";
      }
    }
    return out;
  };
  const properties = await load("properties", parseOmekaProperty);
  if (typeof properties === "string") return { ok: false, code: properties };
  const classes = await load("resource_classes", parseOmekaClass);
  if (typeof classes === "string") return { ok: false, code: classes };
  const sites = await load("sites", parseOmekaSite);
  if (typeof sites === "string") return { ok: false, code: sites };
  const itemSets = await load("item_sets", parseOmekaItemSet);
  if (typeof itemSets === "string") return { ok: false, code: itemSets };
  const items = await load("items", parseOmekaItem);
  if (typeof items === "string") return { ok: false, code: items };
  const media = await load("media", parseOmekaMedia);
  if (typeof media === "string") return { ok: false, code: media };
  return {
    ok: true,
    value: {
      manifest: manifest.value,
      items,
      itemSets,
      media,
      sites,
      labels: new Map(properties.map((p) => [p.term, p.label] as const)),
      classes: new Map(classes.map((c) => [c.id, c.label] as const)),
      unreadable,
    },
  };
}

export type OmekaJobKind = "read" | "upload" | "import";
export type OmekaJobState = "running" | "done" | "stopped" | "failed";

/** What the screen shows of the organization's import. */
export interface OmekaImportStatus {
  /** The folder is set up (`OCULUS_OMEKA_DIR`). */
  readonly configured: boolean;
  /** Not set up because the folder named is in the files folder (S-602). */
  readonly folderProblem?: "in_files";
  /** The snapshot's manifest, when there is one (its source never holds a key). */
  readonly snapshot: {
    readonly source: string;
    readonly startedAt: string;
    readonly finishedAt: string | null;
    readonly counts: Readonly<Record<string, number>>;
    readonly files: number;
    readonly problemCount: number;
  } | null;
  /** A mapping was saved (else the default is used). */
  readonly mappingSaved: boolean;
  /** The last import's report is kept for download. */
  readonly reportKept: boolean;
  /** The job running now, or the last one since the server started. */
  readonly job: {
    readonly kind: OmekaJobKind;
    readonly state: OmekaJobState;
    readonly stopping: boolean;
    readonly startedAt: string;
    readonly finishedAt: string | null;
    readonly done: number;
    readonly total: number;
    /** Why a read or import ended early (a code), if it did. */
    readonly code: string | null;
    /** The host's background job does it, a part at a time, every few minutes (S-1468). */
    readonly background: boolean;
  } | null;
}

/** The report kept for download after an import. */
export interface OmekaImportRunReport {
  readonly format: "oculus-omeka-import-report";
  readonly source: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly plan: OmekaImportReport;
  readonly result: OmekaImportResult;
}

/** The dry run's answer: the plan's report, nothing written. */
export interface OmekaDryRun {
  readonly templateKey: string;
  readonly report: OmekaImportReport;
  readonly unreadable: Readonly<Record<string, number>>;
  /** False while the snapshot's read is unfinished: the plan covers what was read. */
  readonly snapshotFinished: boolean;
  /** The Omeka site read, and when that read ended. */
  readonly source: string;
  readonly readAt: string | null;
  /** What the read couldn't do, by its code. */
  readonly readProblems: readonly { readonly code: string; readonly count: number }[];
  /** Kinds of which Omeka said it has more than were read. */
  readonly short: readonly {
    readonly resource: string;
    readonly read: number;
    readonly total: number;
  }[];
  /** Records here that may be the same items, copied by hand before (S-1005). */
  readonly copies: readonly OmekaLikelyCopy[];
}

/** What a read couldn't do, for the dry run's report. */
function readTrouble(m: OmekaSnapshotManifest): Pick<OmekaDryRun, "readProblems" | "short"> {
  const codes = new Map<string, number>();
  for (const p of m.problems) codes.set(p.code, (codes.get(p.code) ?? 0) + 1);
  return {
    readProblems: [...codes].map(([code, count]) => ({ code, count })),
    short: Object.entries(m.resources).flatMap(([resource, p]) =>
      p.done && p.total !== undefined && p.total > p.count
        ? [{ resource, read: p.count, total: p.total }]
        : [],
    ),
  };
}

export interface OmekaReadInput {
  readonly address?: unknown;
  readonly keyIdentity?: unknown;
  readonly keyCredential?: unknown;
  readonly allowPrivate?: unknown;
  readonly pauseMs?: unknown;
  readonly perPage?: unknown;
  readonly downloadFiles?: unknown;
  /** Reads the site from the start, in place of the snapshot there is (T-100). */
  readonly fresh?: unknown;
}

export type OmekaImportService = OmekaPortService &
  Pick<RecordService, "myAccess" | "findOmekaCopies"> &
  Partial<Pick<RecordService, "noteImport">>;
/** An offline export's ZIP as it arrives (S-525). */
export interface OmekaUploadInput {
  readonly chunks: AsyncIterable<Uint8Array>;
  readonly declaredBytes?: number | undefined;
  /** Put it in place of the snapshot there is; without it one is refused (`snapshot_exists`). */
  readonly replace: boolean;
}

export interface OmekaImportsOptions {
  /** `OCULUS_OMEKA_DIR`; undefined when not set up (every step then `not_configured`). */
  readonly root: string | undefined;
  /** Why the folder named can't be used, for the status. */
  readonly folderProblem?: "in_files" | undefined;
  /** One job at a time across servers (S-602); left out (tests), only in this process. */
  readonly hold?: HoldImport | undefined;
  /** The jobs kept for the host's background job (S-1468); left out, there are none. */
  readonly queue?: ImportQueue | undefined;
  readonly service: OmekaImportService;
  readonly files: Pick<FileStore, "receive" | "discard"> & Partial<Pick<FileStore, "maxFileBytes">>;
  /** For tests: the reader (the real one checks addresses). */
  readonly read?: (options: OmekaReadOptions) => Promise<OmekaReadResult>;
  readonly now?: () => Date;
  /** For tests: the limits an uploaded export is held to, and the disk space free. */
  readonly upload?: {
    readonly maxBytes?: number;
    readonly limits?: SnapshotZipLimits;
    readonly freeBytes?: (dir: string) => Promise<number>;
  };
}

export interface OmekaImports {
  status(context: ServiceContext): Promise<ServiceResult<OmekaImportStatus>>;
  startRead(
    context: ServiceContext,
    input: OmekaReadInput,
  ): Promise<ServiceResult<OmekaImportStatus>>;
  /**
   * Takes an offline export (S-525): answers once the ZIP has arrived whole;
   * it is then checked and unpacked in the background, and becomes the
   * organization's snapshot only when all of it is right.
   */
  startUpload(
    context: ServiceContext,
    input: OmekaUploadInput,
  ): Promise<ServiceResult<OmekaImportStatus>>;
  readMapping(context: ServiceContext): Promise<ServiceResult<OmekaMapping>>;
  saveMapping(context: ServiceContext, mapping: unknown): Promise<ServiceResult<OmekaMapping>>;
  dryRun(context: ServiceContext): Promise<ServiceResult<OmekaDryRun>>;
  /** Keeps a person's answers on the dry run's likely matches (S-1005); how many are kept. */
  saveCopies(context: ServiceContext, answers: unknown): Promise<ServiceResult<{ kept: number }>>;
  startImport(context: ServiceContext): Promise<ServiceResult<OmekaImportStatus>>;
  stop(context: ServiceContext): Promise<ServiceResult<OmekaImportStatus>>;
  report(context: ServiceContext): Promise<ServiceResult<OmekaImportRunReport>>;
  /** One part of a job kept for the background job (S-1468). */
  runPart(part: ImportPart): Promise<ImportPartEnd>;
  /** Waits for the organization's running job to end (tests and shutdown). */
  settled(organizationId: string): Promise<void>;
}

interface Job {
  readonly kind: OmekaJobKind;
  state: OmekaJobState;
  readonly controller: AbortController;
  readonly startedAt: string;
  finishedAt: string | null;
  done: number;
  total: number;
  code: string | null;
  promise: Promise<void>;
}

const refuse = (path: (string | number)[], code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue(path, code, message)],
});

const LOAD_MESSAGES: Record<LoadRefusal, string> = {
  no_snapshot: "Read the Omeka site first: there is no snapshot yet.",
  unreadable_snapshot: "The snapshot can't be read. Read the Omeka site again.",
  snapshot_too_large: "The snapshot holds more than one import can take.",
};

const freeSpace = async (dir: string): Promise<number> => {
  const { bavail, bsize } = await statfs(dir);
  return bavail * bsize;
};

async function writeWhole(path: string, text: string): Promise<void> {
  const temporary = `${path}.${randomBytes(6).toString("hex")}.part`;
  await writeFile(temporary, text, { mode: 0o600 });
  await rename(temporary, path);
}

const temporaryName = (kind: "upload" | "incoming" | "replaced"): string =>
  `${kind}-${randomBytes(8).toString("hex")}${kind === "upload" ? ".zip" : ""}`;
const LEFT_OVER = /^(?:upload-[0-9a-f]{16}\.zip|(?:incoming|replaced)-[0-9a-f]{16})$/u;

/** What the parts of one import made and changed, added up (S-1468). */
type OmekaPartsMade = Pick<
  OmekaImportResult,
  "created" | "updated" | "filesAttached" | "linked" | "published"
>;
const NONE_MADE: OmekaPartsMade = {
  created: 0,
  updated: 0,
  filesAttached: 0,
  linked: 0,
  published: 0,
};
const addMade = (a: OmekaPartsMade, b: OmekaPartsMade): OmekaPartsMade => ({
  created: a.created + b.created,
  updated: a.updated + b.updated,
  filesAttached: a.filesAttached + b.filesAttached,
  linked: a.linked + b.linked,
  published: a.published + b.published,
});

/** The port, telling of each thing it saves: what a next part finds done. */
function tellingPort(port: OmekaImportPort, saved: () => void): OmekaImportPort {
  const told = async <T extends { readonly ok: boolean }>(work: Promise<T>): Promise<T> => {
    const result = await work;
    if (result.ok) saved();
    return result;
  };
  return {
    prepare: (plan) => port.prepare(plan),
    findByOmekaId: (id) => port.findByOmekaId(id),
    read: (id) => port.read(id),
    redirectsBefore: () => port.redirectsBefore(),
    create: (draft, id) => told(port.create(draft, id)),
    update: (id, version, draft) => told(port.update(id, version, draft)),
    attach: (id, version, file) => told(port.attach(id, version, file)),
    publish: (id, version) => told(port.publish(id, version)),
    orderScans: async (id, scans) => {
      const result = await port.orderScans(id, scans);
      if (result.ok && result.value) saved();
      return result;
    },
    saveRedirects: (redirects) => told(port.saveRedirects(redirects)),
  };
}

/** Clears what an upload left when the server stopped, but `keep`; a snapshot moved aside goes back. */
async function clearLeftOvers(dir: string, keep?: string): Promise<void> {
  for (const name of await readdir(dir)) {
    if (!LEFT_OVER.test(name) || name === keep) continue;
    if (name.startsWith("replaced-")) {
      // Moved aside and nothing put in its place: it is still the snapshot.
      const back = await rename(join(dir, name), join(dir, SNAPSHOT)).then(
        () => true,
        () => false,
      );
      if (back) continue;
    }
    await rm(join(dir, name), { recursive: true, force: true });
  }
}

/** The upload written to `path`, a new file, stopped past `max` bytes. */
async function receive(
  path: string,
  chunks: AsyncIterable<Uint8Array>,
  max: number,
  signal: AbortSignal,
): Promise<void> {
  const file = await open(path, "wx", 0o600);
  try {
    let size = 0;
    for await (const chunk of untilAborted(chunks, signal)) {
      size += chunk.byteLength;
      if (size > max) throw new SnapshotZipError("file_too_large");
      await file.writeFile(chunk);
    }
  } finally {
    await file.close();
  }
}

/** Puts the unpacked folder in place as the snapshot; the one there was goes only then. */
async function putInPlace(dir: string, incoming: string): Promise<void> {
  const aside = join(dir, temporaryName("replaced"));
  const there = await rename(join(dir, SNAPSHOT), aside).then(
    () => true,
    (error: unknown) => {
      if ((error as { code?: unknown }).code === "ENOENT") return false;
      throw error;
    },
  );
  try {
    await rename(incoming, join(dir, SNAPSHOT));
  } catch (error) {
    if (there) await rename(aside, join(dir, SNAPSHOT));
    throw error;
  }
  if (there) await rm(aside, { recursive: true, force: true });
}

/**
 * Moves the snapshot aside so a read starts from nothing (T-100). The one
 * kept aside stays the last whole one, when a read from the start is itself
 * started again.
 */
async function moveAside(dir: string): Promise<void> {
  const aside = join(dir, EARLIER);
  if (await isFolder(aside)) await rm(join(dir, SNAPSHOT), { recursive: true, force: true });
  else {
    await rename(join(dir, SNAPSHOT), aside).catch((error: unknown) => {
      if ((error as { code?: unknown }).code !== "ENOENT") throw error;
    });
  }
}

/** Puts the snapshot kept aside back: the read that was to replace it got nowhere. */
async function putBack(dir: string): Promise<void> {
  if (!(await isFolder(join(dir, EARLIER)))) return;
  await rm(join(dir, SNAPSHOT), { recursive: true, force: true });
  await rename(join(dir, EARLIER), join(dir, SNAPSHOT));
}

const isFolder = (path: string): Promise<boolean> =>
  stat(path).then(
    (found) => found.isDirectory(),
    () => false,
  );

/** JSON with object keys sorted, to compare definitions. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Checks a saved mapping against the template. A new field an earlier
 * import already added (the same definition) is taken out of the template
 * first, so a re-run's mapping still checks; the plan adds it back, and
 * the import's setup finds nothing to add.
 */
export function checkSavedMapping(
  saved: unknown,
  template: FieldTemplate,
): ReturnType<typeof validateOmekaMapping> {
  const listed =
    typeof saved === "object" &&
    saved !== null &&
    "newFields" in saved &&
    Array.isArray(saved.newFields)
      ? (saved as { newFields: unknown[] }).newFields
      : [];
  const keys = new Set(
    listed
      .map((f) => (typeof f === "object" && f !== null && "key" in f ? f.key : undefined))
      .filter((k): k is string => typeof k === "string"),
  );
  const base = { ...template, fields: template.fields.filter((f) => !keys.has(f.key)) };
  const checked = validateOmekaMapping(saved, base);
  if (!checked.ok) return checked;
  const planned = new Map(omekaNewFieldDefinitions(checked.value).map((f) => [f.key, f] as const));
  for (const field of template.fields) {
    const wanted = planned.get(field.key);
    if (wanted !== undefined && canonical(wanted) !== canonical(field)) {
      return validateOmekaMapping(saved, template);
    }
  }
  return { ok: true, value: checked.value };
}

/** The template a plan starts from: without the new fields the mapping adds. */
function baseTemplate(template: FieldTemplate, mapping: OmekaMapping): FieldTemplate {
  const keys = new Set(mapping.newFields.map((f) => f.key));
  return { ...template, fields: template.fields.filter((f) => !keys.has(f.key)) };
}

const own = (o: OmekaReadInput, key: keyof OmekaReadInput): unknown =>
  Object.getOwnPropertyDescriptor(o, key)?.value as unknown;

/** The import's workspace and jobs (see the module header). */
export function omekaImports(options: OmekaImportsOptions): OmekaImports {
  const { root, service } = options;
  const now = options.now ?? (() => new Date());
  const read = options.read ?? readOmekaSnapshot;
  const jobs = new Map<string, Job>();
  const running = (): number => [...jobs.values()].filter((j) => j.state === "running").length;

  /** The organization's folder, after checking the person is a system manager. */
  const folder = async (context: ServiceContext): Promise<ServiceResult<string>> => {
    const access = await service.myAccess(context);
    if (!access.ok) return access;
    if (!access.value.systemManager) {
      return refuse([], "not_permitted", "Only system managers import from Omeka S.");
    }
    if (root === undefined) {
      return refuse([], "not_configured", "Set OCULUS_OMEKA_DIR to a folder for imports first.");
    }
    if (!isOrganizationId(context.organizationId)) {
      return refuse(["organizationId"], "invalid_organization", "Not an organization.");
    }
    const dir = join(root, context.organizationId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    return { ok: true, value: dir };
  };

  const exists = async (path: string): Promise<boolean> => {
    try {
      await readFile(path);
      return true;
    } catch {
      return false;
    }
  };

  const statusOf = async (organizationId: string, dir: string): Promise<OmekaImportStatus> => {
    let snapshot: OmekaImportStatus["snapshot"] = null;
    try {
      const m = validateOmekaManifest(await readJson(join(dir, SNAPSHOT, OMEKA_MANIFEST_FILE)));
      if (m.ok) {
        const counts: Record<string, number> = {};
        for (const [k, v] of Object.entries(m.value.resources)) counts[k] = v.count;
        snapshot = {
          source: m.value.source,
          startedAt: m.value.startedAt,
          finishedAt: m.value.finishedAt,
          counts,
          files: Object.keys(m.value.files).length,
          problemCount: m.value.problemCount,
        };
      }
    } catch {
      snapshot = null;
    }
    const here = jobs.get(organizationId);
    const kept = await options.queue?.newest(organizationId, "omeka");
    const which = laterOf(here, kept);
    const job = which === "here" ? here : undefined;
    return Object.freeze({
      configured: true,
      snapshot,
      mappingSaved: await exists(join(dir, MAPPING)),
      reportKept: await exists(join(dir, REPORT)),
      job:
        which === "kept" && kept !== undefined
          ? {
              kind: kept.kind,
              state: kept.state === "waiting" ? ("running" as const) : kept.state,
              stopping: kept.state === "waiting" && kept.stopping,
              startedAt: kept.createdAt,
              finishedAt: kept.finishedAt,
              done: kept.done,
              total: kept.total,
              code: kept.code,
              background: true,
            }
          : job === undefined
            ? null
            : {
                kind: job.kind,
                state: job.state,
                stopping: job.state === "running" && job.controller.signal.aborted,
                startedAt: job.startedAt,
                finishedAt: job.finishedAt,
                done: job.done,
                total: job.total,
                code: job.code,
                background: false,
              },
    });
  };

  const busy = (organizationId: string): ServiceRefusal | undefined => {
    if (jobs.get(organizationId)?.state === "running") {
      return refuse([], "job_running", "An Omeka read or import is running; wait or stop it.");
    }
    if (running() >= MAX_RUNNING_OMEKA_JOBS) {
      return refuse([], "server_busy", "Other imports are running; try again in a while.");
    }
    return undefined;
  };

  /** Whether one is kept for the background job and hasn't ended. */
  const waits = async (organizationId: string): Promise<boolean> =>
    (await options.queue?.newest(organizationId, "omeka"))?.state === "waiting";
  const JOB_RUNNING = (): ServiceRefusal =>
    refuse([], "job_running", "An Omeka read or import is running; wait or stop it.");

  /** The organization's turn to run a job, here and on every other server. */
  const take = async (
    organizationId: string,
  ): Promise<{ ok: true; held: ImportHold | undefined } | ServiceRefusal> => {
    const taken = busy(organizationId);
    if (taken !== undefined) return taken;
    const held = options.hold === undefined ? null : await options.hold(organizationId, "omeka");
    if (held === undefined) {
      return refuse(
        [],
        "running_elsewhere",
        "An Omeka read or import is running on another of this install's servers; wait for it.",
      );
    }
    if (await waits(organizationId)) {
      await held?.release();
      return JOB_RUNNING();
    }
    return { ok: true, held: held ?? undefined };
  };

  /** Keeps a job for the background job, in the turn taken for it. */
  const keep = async (
    context: ServiceContext,
    dir: string,
    held: ImportHold | undefined,
    kind: OmekaJobKind,
    input: Readonly<Record<string, unknown>>,
    secret?: string,
  ): Promise<ServiceResult<OmekaImportStatus>> => {
    try {
      const kept = await options.queue?.add(context, "omeka", kind, input, secret);
      if (kept !== true) return JOB_RUNNING();
    } finally {
      await held?.release();
    }
    return { ok: true, value: await statusOf(context.organizationId, dir) };
  };

  const start = (
    organizationId: string,
    kind: OmekaJobKind,
    held: ImportHold | undefined,
    work: (job: Job) => Promise<void>,
    /** Who hears how it ended, unless it was stopped (T-202d). */
    tell?: ServiceContext,
  ) => {
    const job: Job = {
      kind,
      state: "running",
      controller: new AbortController(),
      startedAt: now().toISOString(),
      finishedAt: null,
      done: 0,
      total: 0,
      code: null,
      promise: Promise.resolve(),
    };
    jobs.set(organizationId, job);
    held?.lost.addEventListener("abort", () => {
      job.controller.abort();
    });
    job.promise = (async () => {
      try {
        await work(job);
      } catch {
        job.state = "failed";
        job.code = "internal_error";
      }
      // Stopped because its turn was lost, not because someone asked.
      if (held?.lost.aborted === true && job.state === "stopped") job.code = "lock_lost";
      await held?.release();
      job.finishedAt = now().toISOString();
      if (tell !== undefined && job.state !== "stopped") {
        await service
          .noteImport?.(tell, { what: "omeka", ok: job.state === "done" })
          .catch(() => undefined);
      }
    })();
  };

  /** The template and mapping a plan uses: the saved mapping, else the default. */
  const mappingFor = async (
    context: ServiceContext,
    dir: string,
    loaded: LoadedOmekaSnapshot,
  ): Promise<ServiceResult<{ mapping: OmekaMapping; template: FieldTemplate }>> => {
    let saved: unknown;
    try {
      saved = await readJson(join(dir, MAPPING));
    } catch {
      saved = undefined;
    }
    const key =
      typeof saved === "object" && saved !== null && "templateKey" in saved
        ? String(saved.templateKey)
        : OMEKA_IMPORT_DEFAULT_TEMPLATE;
    const template = await service.readTemplate(context, key);
    if (!template.ok) return template;
    if (saved === undefined) {
      const uses = omekaPropertyUses(
        [...loaded.items, ...loaded.itemSets, ...loaded.media],
        loaded.labels,
      );
      return {
        ok: true,
        value: {
          mapping: defaultOmekaMapping(uses, template.value.template),
          template: template.value.template,
        },
      };
    }
    const checked = checkSavedMapping(saved, template.value.template);
    if (!checked.ok) return { ok: false, issues: checked.issues };
    return {
      ok: true,
      value: {
        mapping: checked.value,
        template: baseTemplate(template.value.template, checked.value),
      },
    };
  };

  const planFor = async (
    context: ServiceContext,
    dir: string,
  ): Promise<
    ServiceResult<{
      plan: OmekaImportPlan;
      loaded: LoadedOmekaSnapshot;
      templateKey: string;
      mapping: OmekaMapping;
    }>
  > => {
    const loaded = await loadOmekaSnapshot(join(dir, SNAPSHOT));
    if (!loaded.ok) return refuse([], loaded.code, LOAD_MESSAGES[loaded.code]);
    const chosen = await mappingFor(context, dir, loaded.value);
    if (!chosen.ok) return chosen;
    const plan = planOmekaImport({
      items: loaded.value.items,
      itemSets: loaded.value.itemSets,
      media: loaded.value.media,
      sites: loaded.value.sites,
      labels: loaded.value.labels,
      classes: loaded.value.classes,
      fileProblems: new Map(
        loaded.value.manifest.problems.flatMap((p) =>
          p.resource === "media" && p.id !== undefined ? [[p.id, p.code] as const] : [],
        ),
      ),
      ...(options.files.maxFileBytes === undefined
        ? {}
        : { maxFileBytes: options.files.maxFileBytes }),
      files: loaded.value.manifest.files,
      mapping: chosen.value.mapping,
      template: chosen.value.template,
    });
    return {
      ok: true,
      value: {
        plan,
        loaded: loaded.value,
        templateKey: chosen.value.mapping.templateKey,
        mapping: chosen.value.mapping,
      },
    };
  };

  /** The answers kept for this Omeka site; none when they are for another, or can't be read. */
  const answersIn = async (dir: string, source: string): Promise<readonly OmekaCopyAnswer[]> => {
    let kept: unknown;
    try {
      kept = await readJson(join(dir, COPIES));
    } catch (error) {
      // Not kept yet. Damaged ones are asked again: nothing is matched by guess.
      if ((error as { code?: unknown }).code === "ENOENT" || error instanceof SyntaxError)
        return [];
      throw error;
    }
    if (typeof kept !== "object" || kept === null) return [];
    const { source: of, answers } = kept as { source?: unknown; answers?: unknown };
    return of === source ? (readOmekaCopyAnswers(answers) ?? []) : [];
  };

  /** The likely matches with a plan, and what the answers make known (S-1005). */
  const copiesFor = async (
    context: ServiceContext,
    dir: string,
    plan: OmekaImportPlan,
    source: string,
  ): Promise<ServiceResult<{ likely: readonly OmekaLikelyCopy[]; known: OmekaKnownRecords }>> => {
    const answers = await answersIn(dir, source);
    const found = await service.findOmekaCopies(
      context,
      answers.filter((a) => a.same).map((a) => a.recordId),
    );
    if (!found.ok) return found;
    const media = new Map<number, { omekaId: number; sha256: string }[]>();
    for (const a of plan.assets) {
      const list = media.get(a.itemOmekaId) ?? [];
      list.push({ omekaId: a.omekaId, sha256: a.file.sha256 });
      media.set(a.itemOmekaId, list);
    }
    const planned: OmekaCopyPlanned[] = [
      ...plan.collections.map((c) => ({ ...c, kind: "item_set" as const, media: [] })),
      ...plan.items.map((i) => ({
        ...i,
        kind: "item" as const,
        media: media.get(i.omekaId) ?? [],
      })),
    ];
    return {
      ok: true,
      value: omekaCopiesOf(planned, found.value.records, new Set(found.value.imported), answers),
    };
  };

  /** What a read, an upload's unpacking and an import need of their job, here or kept. */
  type Work = Pick<Job, "state" | "code" | "done" | "total"> & {
    readonly controller: { readonly signal: AbortSignal };
  };

  /** Reads the Omeka site, or goes on where the snapshot stopped. */
  const readWork = async (
    dir: string,
    readOptions: OmekaReadOptions,
    job: Work,
    advanced: () => void,
  ): Promise<void> => {
    const result = await read({
      ...readOptions,
      earlierFiles: join(dir, EARLIER, "files"),
      signal: job.controller.signal,
      onProgress: (p: OmekaReadProgress) => {
        job.done += 1;
        job.total = Math.max(job.total, p.count);
        advanced();
      },
    });
    if (result.ok) {
      job.state = "done";
      await rm(join(dir, EARLIER), { recursive: true, force: true });
      return;
    }
    // Turned away before it read an item: the snapshot there was is better than none.
    // Refused before it looked (a mistyped address or key), what an earlier read got to
    // is still there and is kept (S-1832).
    const nothingRead =
      result.manifest === undefined
        ? !(await exists(join(dir, SNAPSHOT, OMEKA_MANIFEST_FILE)))
        : result.manifest.resources.items.count === 0;
    if (result.code !== "stopped" && nothingRead) await putBack(dir);
    job.state = result.code === "stopped" ? "stopped" : "failed";
    job.code = result.code;
  };

  const uploadCode = (error: unknown, aborted: boolean): string => {
    const said = (error as { code?: unknown }).code;
    if (error instanceof SnapshotZipError) return error.code;
    if (aborted) return "stopped";
    if (said === "ENOSPC") return "disk_full";
    return said === "payload_too_large" ? "file_too_large" : "upload_failed";
  };

  /** Writes an export's ZIP as it arrives; a refusal when one mustn't be taken. */
  const takeUpload = async (
    dir: string,
    zip: string,
    input: OmekaUploadInput,
    max: number,
    signal: AbortSignal,
  ): Promise<ServiceRefusal | undefined> => {
    await clearLeftOvers(dir);
    if (!input.replace && (await exists(join(dir, SNAPSHOT, OMEKA_MANIFEST_FILE)))) {
      return refuse(
        [],
        "snapshot_exists",
        "There is a snapshot already. Say that the export takes its place.",
      );
    }
    const free = options.upload?.freeBytes ?? freeSpace;
    if ((await free(dir)) < (input.declaredBytes ?? 0) + SNAPSHOT_FREE_MARGIN) {
      throw new SnapshotZipError("disk_full");
    }
    await receive(zip, input.chunks, max, signal);
    return undefined;
  };

  /** Checks and unpacks an export, and puts it in place as the snapshot. */
  const unpackWork = async (
    dir: string,
    zip: string,
    incoming: string,
    job: Work,
  ): Promise<void> => {
    const { signal } = job.controller;
    await unpackSnapshotZip(zip, incoming, {
      signal,
      ...(options.upload?.limits === undefined ? {} : { limits: options.upload.limits }),
      ...(options.upload?.freeBytes === undefined ? {} : { freeBytes: options.upload.freeBytes }),
      onProgress: (done, total) => {
        job.done = done;
        job.total = total;
      },
    });
    if (signal.aborted) throw new SnapshotZipError("stopped");
    await putInPlace(dir, incoming);
    await rm(join(dir, EARLIER), { recursive: true, force: true });
    job.state = "done";
  };

  interface Ready {
    readonly plan: OmekaImportPlan;
    readonly loaded: LoadedOmekaSnapshot;
    readonly templateKey: string;
    readonly known: OmekaKnownRecords;
  }

  /** Everything an import needs before its first record, or why it can't start. */
  const prepareImport = async (
    context: ServiceContext,
    dir: string,
  ): Promise<ServiceResult<Ready>> => {
    const planned = await planFor(context, dir);
    if (!planned.ok) return planned;
    const { plan, loaded, templateKey, mapping } = planned.value;
    if (plan.report.tooMany !== undefined) {
      return refuse([], "snapshot_too_large", LOAD_MESSAGES.snapshot_too_large);
    }
    if (plan.report.templateLacksKinds.length > 0) {
      return refuse(
        ["templateKey"],
        "template_kinds",
        "The template must be for objects, archival units and digital assets: an import makes all three.",
      );
    }
    if (loaded.manifest.finishedAt === null) {
      return refuse([], "snapshot_unfinished", "Finish reading the Omeka site first.");
    }
    const copies = await copiesFor(context, dir, plan, loaded.manifest.source);
    if (!copies.ok) return copies;
    const unanswered = copies.value.likely.filter((c) => c.same === null).length;
    if (unanswered > 0) {
      return refuse(
        [],
        "copies_unanswered",
        `${String(unanswered)} Omeka items may be here already, copied by hand. Do the dry run and say which are the same first.`,
      );
    }
    // The mapping an import used is kept, so a re-run maps the same way
    // even after the import added its new fields to the template.
    if (!(await exists(join(dir, MAPPING)))) {
      await writeWhole(join(dir, MAPPING), JSON.stringify(mapping, null, 2));
    }
    return { ok: true, value: { plan, loaded, templateKey, known: copies.value.known } };
  };

  /** Makes the records; what earlier parts of the same import made is added to its report. */
  const importWork = async (
    context: ServiceContext,
    dir: string,
    ready: Ready,
    job: Work & { readonly startedAt: string },
    earlier: OmekaPartsMade = NONE_MADE,
    advanced: () => void = () => undefined,
  ): Promise<OmekaPartsMade> => {
    const { plan, loaded, templateKey, known } = ready;
    const port = serviceOmekaImportPort({
      service,
      context,
      files: options.files,
      snapshotDir: join(dir, SNAPSHOT),
    });
    job.total = plan.collections.length + plan.items.length + plan.assets.length;
    const part = await runOmekaImport(plan, tellingPort(port, advanced), {
      templateKey,
      basePath: omekaBasePath(loaded.manifest.source),
      siteSlugs: loaded.sites.map((s) => s.slug),
      known,
      signal: job.controller.signal,
      onProgress: (done, total) => {
        job.done = done;
        job.total = total;
      },
    });
    const made = addMade(earlier, part);
    if (part.stopped && partOver(job.controller.signal)) {
      job.state = "stopped";
      return made;
    }
    const result: OmekaImportResult = {
      ...part,
      ...made,
      // Found as an earlier part made them.
      unchanged: Math.max(0, part.unchanged - earlier.created - earlier.updated),
    };
    const report: OmekaImportRunReport = {
      format: "oculus-omeka-import-report",
      source: loaded.manifest.source,
      startedAt: job.startedAt,
      finishedAt: now().toISOString(),
      plan: plan.report,
      result,
    };
    await writeWhole(join(dir, REPORT), JSON.stringify(report, null, 2));
    job.code = result.prepareFailed ?? result.redirectsFailed ?? null;
    job.state = result.stopped ? "stopped" : result.prepareFailed === undefined ? "done" : "failed";
    return made;
  };

  return {
    async status(context) {
      const access = await service.myAccess(context);
      if (!access.ok) return access;
      if (!access.value.systemManager) {
        return refuse([], "not_permitted", "Only system managers import from Omeka S.");
      }
      if (root === undefined) {
        return {
          ok: true,
          value: Object.freeze({
            configured: false,
            ...(options.folderProblem === undefined
              ? {}
              : { folderProblem: options.folderProblem }),
            snapshot: null,
            mappingSaved: false,
            reportKept: false,
            job: null,
          }),
        };
      }
      const dir = await folder(context);
      if (!dir.ok) return dir;
      return { ok: true, value: await statusOf(context.organizationId, dir.value) };
    },

    async startRead(context, input) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      const org = context.organizationId;
      const address = own(input, "address");
      if (typeof address !== "string" || address.trim() === "") {
        return refuse(["address"], "bad_url", "Give the Omeka S site's address.");
      }
      const identity = own(input, "keyIdentity");
      const credential = own(input, "keyCredential");
      const pauseMs = own(input, "pauseMs");
      const perPage = own(input, "perPage");
      const downloadFiles = own(input, "downloadFiles");
      const fresh = own(input, "fresh") === true;
      const readOptions: OmekaReadOptions = {
        address: address.trim(),
        dir: join(dir.value, SNAPSHOT),
        ...(typeof identity === "string" && identity !== "" ? { keyIdentity: identity } : {}),
        ...(typeof credential === "string" && credential !== ""
          ? { keyCredential: credential }
          : {}),
        ...(own(input, "allowPrivate") === true ? { allowPrivate: true } : {}),
        ...(typeof pauseMs === "number" ? { pauseMs } : {}),
        ...(typeof perPage === "number" ? { perPage } : {}),
        ...(downloadFiles === false ? { downloadFiles: false } : {}),
      };
      const secret =
        readOptions.keyIdentity === undefined && readOptions.keyCredential === undefined
          ? undefined
          : JSON.stringify([readOptions.keyIdentity ?? "", readOptions.keyCredential ?? ""]);
      const { queue } = options;
      const later = queue?.later === true;
      if (later && secret !== undefined && !queue.canSeal) {
        return refuse(
          ["keyCredential"],
          "no_secret_key",
          "This server has no secret key to keep the Omeka key safe with until its background job reads the site.",
        );
      }
      const turn = await take(org);
      if (!turn.ok) return turn;
      if (later) {
        // The key goes sealed, and the folder is found again.
        const asked: Record<string, unknown> = { ...readOptions, fresh };
        for (const key of ["dir", "keyIdentity", "keyCredential"]) {
          Reflect.deleteProperty(asked, key);
        }
        return keep(context, dir.value, turn.held, "read", asked, secret);
      }
      start(org, "read", turn.held, async (job) => {
        if (fresh) await moveAside(dir.value);
        await readWork(dir.value, readOptions, job, () => undefined);
      });
      return { ok: true, value: await statusOf(org, dir.value) };
    },

    async startUpload(context, input) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      const org = context.organizationId;
      const max = options.upload?.maxBytes ?? MAX_SNAPSHOT_ZIP_BYTES;
      if ((input.declaredBytes ?? 0) > max) {
        return refuse(["content"], "file_too_large", "The export is too large to upload.");
      }
      const zip = join(dir.value, temporaryName("upload"));
      const incoming = join(dir.value, temporaryName("incoming"));
      const turn = await take(org);
      if (!turn.ok) return turn;
      if (options.queue?.later === true) {
        try {
          const refused = await takeUpload(
            dir.value,
            zip,
            input,
            max,
            new AbortController().signal,
          );
          if (refused === undefined) {
            return await keep(context, dir.value, turn.held, "upload", { zip: basename(zip) });
          }
          await turn.held?.release();
          return refused;
        } catch (error) {
          await rm(zip, { force: true });
          await turn.held?.release();
          return refuse(["content"], uploadCode(error, false), "The export didn't arrive whole.");
        }
      }
      // One that started here while the turn was asked for is seen again; from
      // here to `start` nothing waits, so a second upload, a read or an import
      // for the organization is refused meanwhile.
      const taken = busy(org);
      if (taken !== undefined) {
        await turn.held?.release();
        return taken;
      }
      let arrived: (result: ServiceResult<true>) => void = () => undefined;
      const arrival = new Promise<ServiceResult<true>>((resolve) => {
        arrived = resolve;
      });
      start(org, "upload", turn.held, async (job) => {
        const { signal } = job.controller;
        try {
          const refused = await takeUpload(dir.value, zip, input, max, signal);
          if (refused !== undefined) {
            job.state = "failed";
            job.code = refused.issues[0]?.code ?? "upload_failed";
            arrived(refused);
            return;
          }
          arrived({ ok: true, value: true });
          await unpackWork(dir.value, zip, incoming, job);
        } catch (error) {
          const code = uploadCode(error, signal.aborted);
          job.state = code === "stopped" ? "stopped" : "failed";
          job.code = code;
          arrived(refuse(["content"], code, "The export didn't arrive whole."));
        } finally {
          await rm(zip, { force: true });
          await rm(incoming, { recursive: true, force: true });
        }
      });
      const result = await arrival;
      if (!result.ok) return result;
      return { ok: true, value: await statusOf(org, dir.value) };
    },

    async readMapping(context) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      const loaded = await loadOmekaSnapshot(join(dir.value, SNAPSHOT));
      if (!loaded.ok) return refuse([], loaded.code, LOAD_MESSAGES[loaded.code]);
      const chosen = await mappingFor(context, dir.value, loaded.value);
      if (!chosen.ok) return chosen;
      return { ok: true, value: chosen.value.mapping };
    },

    async saveMapping(context, mapping) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      if (
        jobs.get(context.organizationId)?.state === "running" ||
        (await waits(context.organizationId))
      ) {
        return refuse([], "job_running", "Wait for the running read or import to end.");
      }
      const key =
        typeof mapping === "object" && mapping !== null && "templateKey" in mapping
          ? mapping.templateKey
          : undefined;
      if (typeof key !== "string") {
        return refuse(["templateKey"], "unknown_template", "Name the template the records use.");
      }
      const template = await service.readTemplate(context, key);
      if (!template.ok) return template;
      const checked = checkSavedMapping(mapping, template.value.template);
      if (!checked.ok) return { ok: false, issues: checked.issues };
      await writeWhole(join(dir.value, MAPPING), JSON.stringify(checked.value, null, 2));
      return { ok: true, value: checked.value };
    },

    async dryRun(context) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      const planned = await planFor(context, dir.value);
      if (!planned.ok) return planned;
      const copies = await copiesFor(
        context,
        dir.value,
        planned.value.plan,
        planned.value.loaded.manifest.source,
      );
      if (!copies.ok) return copies;
      return {
        ok: true,
        value: Object.freeze({
          copies: copies.value.likely,
          templateKey: planned.value.templateKey,
          report: planned.value.plan.report,
          unreadable: planned.value.loaded.unreadable,
          snapshotFinished: planned.value.loaded.manifest.finishedAt !== null,
          source: planned.value.loaded.manifest.source,
          readAt: planned.value.loaded.manifest.finishedAt,
          ...readTrouble(planned.value.loaded.manifest),
        }),
      };
    },

    async saveCopies(context, given) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      if (
        jobs.get(context.organizationId)?.state === "running" ||
        (await waits(context.organizationId))
      ) {
        return refuse([], "job_running", "Wait for the running read or import to end.");
      }
      const answers = readOmekaCopyAnswers(given);
      if (answers === undefined || answers.length === 0) {
        return refuse(["answers"], "invalid_answers", "Say of each record whether it is the item.");
      }
      const status = await statusOf(context.organizationId, dir.value);
      const source = status.snapshot?.source;
      if (source === undefined) return refuse([], "no_snapshot", LOAD_MESSAGES.no_snapshot);
      const before = await answersIn(dir.value, source);
      const found = await service.findOmekaCopies(
        context,
        before.map((a) => a.recordId),
      );
      if (!found.ok) return found;
      // Only a match the dry run lists is answered: any other pair isn't one.
      const named = new Set(
        found.value.records.flatMap((r) =>
          r.mentions.map((m) => `${String(m.omekaId)}:${r.recordId}`),
        ),
      );
      const here = new Set(found.value.records.map((r) => r.recordId));
      for (const a of before) {
        if (here.has(a.recordId)) named.add(`${String(a.omekaId)}:${a.recordId}`);
      }
      if (answers.some((a) => !named.has(`${String(a.omekaId)}:${a.recordId}`))) {
        return refuse(["answers"], "unknown_match", "Do the dry run again: the records changed.");
      }
      // An answer on a record deleted since says nothing any more.
      const all = withOmekaCopyAnswers(
        before.filter((a) => here.has(a.recordId)),
        answers,
      );
      if (!all.ok) {
        return refuse(
          ["answers"],
          all.code === "twice" ? "matched_twice" : "too_many_answers",
          all.code === "twice"
            ? "One Omeka item is one record: say no to the others first."
            : "There are more answers than can be kept.",
        );
      }
      await writeWhole(
        join(dir.value, COPIES),
        JSON.stringify({ format: "oculus-omeka-copies", source, answers: all.answers }, null, 2),
      );
      return { ok: true, value: Object.freeze({ kept: all.answers.length }) };
    },

    async startImport(context) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      const org = context.organizationId;
      if ((context.siteId ?? null) === null) {
        return refuse(["siteId"], "site_required", "Choose the site the archive comes into.");
      }
      const turn = await take(org);
      if (!turn.ok) return turn;
      // Its turn is kept only if the import starts.
      const ready = await prepareImport(context, dir.value).catch(async (error: unknown) => {
        await turn.held?.release();
        throw error;
      });
      if (!ready.ok) {
        await turn.held?.release();
        return ready;
      }
      if (options.queue?.later === true) {
        return keep(context, dir.value, turn.held, "import", {});
      }
      start(
        org,
        "import",
        turn.held,
        async (job) => {
          await importWork(context, dir.value, ready.value, job);
        },
        context,
      );
      return { ok: true, value: await statusOf(org, dir.value) };
    },

    async stop(context) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      const job = jobs.get(context.organizationId);
      const kept = await options.queue?.newest(context.organizationId, "omeka");
      if (job?.state === "running") job.controller.abort();
      else if (kept?.state === "waiting") {
        await options.queue?.stop(kept);
        // An export nobody began to unpack isn't left on the disk.
        const now = await options.queue?.newest(context.organizationId, "omeka");
        if (now?.id === kept.id && now.state === "stopped" && kept.kind === "upload") {
          const name = String(kept.input.zip);
          if (LEFT_OVER.test(name)) await rm(join(dir.value, name), { force: true });
        }
      } else return refuse([], "no_job", "No Omeka read or import is running.");
      return { ok: true, value: await statusOf(context.organizationId, dir.value) };
    },

    async report(context) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      try {
        return {
          ok: true,
          value: (await readJson(join(dir.value, REPORT))) as OmekaImportRunReport,
        };
      } catch {
        return refuse([], "no_report", "No import has finished yet.");
      }
    },

    async runPart({ job: kept, context, signal, secret, advanced, note }) {
      const failed = (code: string): ImportPartEnd => ({
        state: "failed",
        code,
        tell: kept.kind === "import",
      });
      // Still theirs to do, and the folder still there.
      const place = await folder(context);
      if (!place.ok) return failed(place.issues[0]?.code ?? "not_permitted");
      const dir = place.value;
      const counts = { done: kept.kind === "read" ? kept.done : 0, total: kept.total };
      const job: Work & { startedAt: string } = {
        controller: { signal },
        state: "running",
        code: null,
        startedAt: kept.createdAt,
        get done() {
          return counts.done;
        },
        set done(n) {
          counts.done = n;
          note(counts.done, counts.total);
        },
        get total() {
          return counts.total;
        },
        set total(n) {
          counts.total = n;
        },
      };
      /** How a part's work ended, or that the next part goes on. */
      const ended = (progress?: Readonly<Record<string, unknown>>): ImportPartEnd =>
        job.state === "stopped" && partOver(signal)
          ? { state: "rest", ...(progress === undefined ? {} : { progress }) }
          : {
              state: job.state === "running" ? "failed" : job.state,
              code: job.code,
              tell: kept.kind === "import" && job.state !== "stopped",
            };
      if (kept.kind === "read") {
        if (kept.input.fresh === true && kept.progress.begun !== true) {
          await moveAside(dir);
        }
        // From here a next part goes on with the snapshot this one makes.
        note(counts.done, counts.total, { begun: true });
        const asked: Record<string, unknown> = { ...kept.input };
        Reflect.deleteProperty(asked, "fresh");
        const [identity = "", credential = ""] =
          secret === undefined ? [] : (JSON.parse(secret) as string[]);
        await readWork(
          dir,
          {
            ...asked,
            address: String(asked.address),
            dir: join(dir, SNAPSHOT),
            ...(identity === "" ? {} : { keyIdentity: identity }),
            ...(credential === "" ? {} : { keyCredential: credential }),
          },
          job,
          advanced,
        );
        return ended({ begun: true });
      }
      if (kept.kind === "upload") {
        const name = String(kept.input.zip);
        const zip = join(dir, name);
        const incoming = join(dir, temporaryName("incoming"));
        if (!LEFT_OVER.test(name)) return failed("upload_failed");
        let gone = false;
        try {
          // What a part cut off by the host left half unpacked.
          await clearLeftOvers(dir, name);
          await unpackWork(dir, zip, incoming, job);
          gone = true;
        } catch (error) {
          job.code = uploadCode(error, signal.aborted);
          job.state = job.code === "stopped" ? "stopped" : "failed";
          // Unpacked again from its start by the next part.
          gone = !(job.state === "stopped" && partOver(signal));
        } finally {
          if (gone) await rm(zip, { force: true });
          await rm(incoming, { recursive: true, force: true });
        }
        return ended();
      }
      const ready = await prepareImport(context, dir);
      if (!ready.ok) return failed(ready.issues[0]?.code ?? "internal_error");
      const earlier = { ...NONE_MADE, ...(kept.progress as Partial<OmekaPartsMade>) };
      const made = await importWork(context, dir, ready.value, job, earlier, advanced);
      return ended({ ...made });
    },

    async settled(organizationId) {
      await jobs.get(organizationId)?.promise;
    },
  };
}
