/**
 * BagIt export (T-144b5, D-547): bags (RFC 8493) of a record, a collection
 * or a whole site, asked for by a system manager and built by the
 * background job only, in resumable steps, into a private folder the
 * caller names (the backup folder's `bags/`). Loaded on first use (S-188).
 *
 * **What a bag holds.** A tar file that unpacks to one folder, the bag's
 * name, with `bagit.txt`, `bag-info.txt`, SHA-512 and SHA-256 manifests
 * and tag manifests, and under `data/<record ID>/` each record's:
 * - `dc.xml`: its Dublin Core (`oai_dc`), as the public site gives it; in a
 *   full bag, a record that isn't public has one for staff (S-593);
 * - `mets.xml` (S-593, D-773): METS 1.12, naming the folder's files, what
 *   each is, and their size and SHA-256;
 * - `record.jsonld` (public bags: the public JSON-LD) or `record.json`
 *   (full bags: the record as stored, every field);
 * - `files/`: its files (a digital asset's), each checked against the
 *   SHA-256 made at upload as it is copied, and `files.json` naming each
 *   one and any left out, and why;
 * - `premis.xml`: the files' preservation history (PREMIS 3.0, D-545);
 * - `ead.xml` (S-539; a collection's top unit only): its finding aid (EAD
 *   2002), the public one in a public bag, the staff one in a full bag;
 *   `ead.json` says why when it couldn't be made;
 * - `shared-from.json` (S-539; public bags): for a record the site shows
 *   from another site, the site and organization it belongs to.
 *
 * The bag itself has a `mets.xml` naming every record's, and a `premis.xml`
 * saying what the bag is and when Oculus made it (S-593), both tag files.
 *
 * **Public or full (John's answer 6).** A public bag holds what one public
 * site shows: every record read through the public reader (D-080, so a
 * record not public there is left out), only files the site would send
 * as they are (no original under a largest public side, D-432; none a
 * virus scan holds back, D-113), no uploaded names, and people in the
 * history named as the organization. A full bag, only while the
 * organization has full bags turned on, holds every record as stored,
 * every file (but those a scan holds back) and the whole history.
 *
 * **Shared hosting.** The job builds at most `BAG_PASS_MS` a cron run, a
 * record at a time, never starting one with less than three seconds left
 * (a record with one very large file is finished in the run that started
 * it). Each record's step is written to the file, flushed, and only then
 * committed with its checksums; a run that resumes cuts the file back to
 * what was committed, so a killed run's half-written step is written again.
 *
 * STAFF ONLY: system managers ask for, list and download bags.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  statfs,
  unlink,
  type FileHandle,
} from "node:fs/promises";
import { join } from "node:path";
import {
  MAX_EAD_EXPORT_BYTES,
  isRecordId,
  isSiteId,
  issue,
  withEadSettings,
  writeEad,
  type OrganizationId,
  type PublicOutput,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import {
  ARCHIVE_END,
  archivePadding,
  entryHeader,
  listStoredFiles,
  isDatabaseTimeout,
  readOrganization,
  readPublicFindingAid,
  readPublicRecord,
  readPublicRecordFiles,
  readDublinCoreMapping,
  readSharedPublicRecord,
  readSharedScanFiles,
  readStoredRecord,
  scanState,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  BAG_ENTRY_PAGE,
  askForBag as insertBag,
  askForBagCheck,
  bagChecks,
  bagDownloadLogged,
  bagEntryPage,
  bagListed,
  bagManifestBytes,
  bagRecordsDone,
  bagWorkWaiting,
  bagsToRemove,
  claimBag,
  claimBagCheck,
  commitBagRecord,
  failBag,
  fileHistory,
  finishBag,
  fullBagsOn,
  insertBagEvent,
  keptBagNames,
  listBagRecords,
  listBags as readBags,
  markBagRemoved,
  readBag,
  readBagSettings,
  readOrganizationSetup,
  releaseBag,
  renewBagLease,
  rereadBag,
  saveBagCheck,
  waitingBagRecords,
  writeBagSettings,
  type Bag,
  type BagCheck,
  type BagContents,
  type BagEntryRow,
  type BagScope,
  type BagSettings,
  type FileHistory,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { BagProblem } from "./bag-check.js";
import type { FileStore } from "./file-store.js";
import type { FileScanQueue } from "./file-scans.js";
import { shownScanState } from "./files.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The job that builds bags (D-063's `system:` actors). */
export const BAG_ACTOR = "system:bags";
/** How long one pass may spend in a cron run. */
export const BAG_PASS_MS = 15_000;
/** No record is started with less than this left of the pass. */
const MIN_LEFT_MS = 3_000;
/** Runs in a row that may take a bag up without writing a record before it fails. */
const MAX_ATTEMPTS = 8;
/** Records asked for at a time. */
const BATCH = 20;
/** Room left free in the bag folder beyond what the next step needs. */
const SPARE_BYTES = 64 * 1024 * 1024;
/** The largest metadata file written (a record's JSON, its PREMIS). */
const MAX_METADATA_BYTES = 32 * 1024 * 1024;
/** The software that writes the bags, as `Bag-Software-Agent` names it. */
export const BAG_SOFTWARE = "Oculus (https://github.com/hirejohndougan-art/oculus)";

/** A bag as the screens see it. */
export interface BagView {
  readonly id: string;
  readonly name: string;
  readonly scope: BagScope;
  readonly recordId: string | null;
  readonly siteId: string | null;
  readonly contents: BagContents;
  readonly state: Bag["state"];
  readonly askedAt: string;
  readonly finishedAt: string | null;
  readonly records: number;
  readonly payloadFiles: number;
  readonly payloadBytes: number;
  readonly bytes: number | null;
  readonly failure: string | null;
  /** Its latest check (S-593), when one was asked for. */
  readonly check: Omit<BagCheck, "bagId"> | null;
}

export interface BagCheckPassOptions {
  /** The bag folder, as `buildBags` is given it. */
  readonly dir: BagPassOptions["dir"];
  readonly signal?: AbortSignal;
  /** How long the pass may spend (default `BAG_PASS_MS`). */
  readonly budgetMs?: number;
  /** Tests only: the clock, in milliseconds. */
  readonly now?: () => number;
}

export interface BagRequestInput {
  readonly scope: unknown;
  readonly recordId?: unknown;
  readonly siteId?: unknown;
  readonly contents: unknown;
}

export interface BagPassOptions {
  /**
   * The folder bags are written to (made 0700 when missing); undefined:
   * none can be built. A function is called only when there is work.
   */
  readonly dir: string | undefined | (() => string | undefined);
  /** The public origin of a site on this server (`https://…`, no slash), if it has one. */
  readonly siteOrigin: (organizationId: OrganizationId, siteId: string) => string | undefined;
  readonly signal?: AbortSignal;
  /** How long the pass may spend (default `BAG_PASS_MS`). */
  readonly budgetMs?: number;
  /** Tests only: the clock, in milliseconds. */
  readonly now?: () => number;
}

export interface BagPassResult {
  /** Records written this pass. */
  readonly records: number;
  /** Bags finished this pass. */
  readonly finished: number;
  /** Bags failed this pass. */
  readonly failed: number;
  /** Finished bags let go of (older than the keeping time). */
  readonly removed: number;
}

export interface BagOperations {
  /** The organization's full-bags setting. System managers only. */
  bagSettings(context: unknown): Promise<ServiceResult<BagSettings>>;
  /** Saves it, when `version` is the one saved now. System managers only. */
  saveBagSettings(
    context: unknown,
    input: { readonly fullBags: unknown; readonly version: unknown },
  ): Promise<ServiceResult<BagSettings>>;
  /** Asks the background job for a bag. System managers only. */
  askForBag(
    context: unknown,
    input: BagRequestInput,
    siteOrigin: (organizationId: OrganizationId, siteId: string) => string | undefined,
  ): Promise<ServiceResult<BagView>>;
  /** The organization's bags, newest first. System managers only. */
  listBags(context: unknown): Promise<ServiceResult<readonly BagView[]>>;
  /**
   * A finished bag to download: its name (the file is `<name>.tar` in the
   * bag folder) and size; logs `downloaded` when `first`. System managers only.
   */
  bagToDownload(
    context: unknown,
    id: string,
    first: boolean,
  ): Promise<
    ServiceResult<{ readonly name: string; readonly bytes: number; readonly contents: BagContents }>
  >;
  /** Asks the background job to check a finished bag (S-593). System managers only. */
  askToCheckBag(context: unknown, id: string): Promise<ServiceResult<{ readonly id: string }>>;
  /** One pass of checking the bags asked for; how many checks ended. */
  checkBags(options: BagCheckPassOptions): Promise<{ readonly finished: number }>;
  /** One pass of the background job (no context: it runs as `BAG_ACTOR`). */
  buildBags(options: BagPassOptions): Promise<BagPassResult>;
}

const NOT_PERMITTED = (): ServiceRefusal => ({
  ok: false,
  issues: [issue([], "not_permitted", NOT_PERMITTED_MESSAGE)],
});
const refusal = (path: string, code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue([path], code, message)],
});

function view(bag: Bag, check?: BagCheck): BagView {
  return Object.freeze({
    id: bag.id,
    name: bag.name,
    scope: bag.scope,
    recordId: bag.recordId,
    siteId: bag.siteId,
    contents: bag.contents,
    state: bag.state,
    askedAt: bag.askedAt,
    finishedAt: bag.finishedAt,
    records: bag.records,
    payloadFiles: bag.payloadFiles,
    payloadBytes: bag.payloadBytes,
    bytes: bag.bytes,
    failure: bag.failure,
    check:
      check === undefined
        ? null
        : Object.freeze({
            state: check.state,
            askedAt: check.askedAt,
            finishedAt: check.finishedAt,
            done: check.done,
            total: check.total,
            problems: check.problems,
            problemCount: check.problemCount,
            tooLarge: check.tooLarge,
            failure: check.failure,
          }),
  });
}

/** The unfinished file's name and the finished one's, in the bag folder. */
export function bagFileName(name: string, finished: boolean): string {
  return finished ? `${name}.tar` : `${name}.tar.part`;
}

/** Fails a step: the bag can't be built, for this fixed reason. */
class BagFailure extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "BagFailure";
  }
}

/** One entry being written into the bag. */
interface Written {
  readonly entries: BagEntryRow[];
  readonly files: number;
  readonly bytes: number;
}

/** A write that failed: out of room (disk or quota) or any other error. */
function writeFailure(error: unknown): BagFailure {
  if (error instanceof BagFailure) return error;
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return new BagFailure(code === "ENOSPC" || code === "EDQUOT" ? "no_room" : "write_failed");
}

/** Holding the bag: renewed when this long has passed since the last renewal, before more is written. */
const RENEW_EVERY_MS = 60_000;

/**
 * Writes tar entries into the bag's unfinished file from `offset` on. Before
 * writing after a pause of `RENEW_EVERY_MS` it renews the run's lease (and
 * stops with `lost` when another run has the bag), so a run whose lease ran
 * out never writes over the run that took the bag over.
 */
class TarWriter {
  private renewedAt: number;

  constructor(
    private readonly handle: FileHandle,
    public offset: number,
    private readonly root: string,
    private readonly hold: () => Promise<boolean>,
    private readonly clock: () => number = Date.now,
    private readonly mtime = Math.floor(Date.now() / 1000),
  ) {
    this.renewedAt = clock();
  }

  private async held(): Promise<void> {
    if (this.clock() - this.renewedAt < RENEW_EVERY_MS) return;
    if (!(await this.hold())) throw new BagFailure("lost");
    this.renewedAt = this.clock();
  }

  private async put(bytes: Uint8Array): Promise<void> {
    await this.held();
    let done = 0;
    try {
      while (done < bytes.length) {
        const { bytesWritten } = await this.handle.write(
          bytes,
          done,
          bytes.length - done,
          this.offset,
        );
        if (bytesWritten <= 0) throw new BagFailure("write_failed");
        done += bytesWritten;
        this.offset += bytesWritten;
      }
    } catch (error) {
      throw writeFailure(error);
    }
  }

  private header(path: string, size: number): Buffer {
    return entryHeader(`${this.root}/${path}`, size, this.mtime);
  }

  /** A whole entry from bytes in memory. */
  async text(path: string, body: Uint8Array): Promise<BagEntryRow> {
    await this.put(this.header(path, body.length));
    await this.put(body);
    await this.put(Buffer.alloc(archivePadding(body.length)));
    return {
      path,
      bytes: body.length,
      sha256: createHash("sha256").update(body).digest("hex"),
      sha512: createHash("sha512").update(body).digest("hex"),
    };
  }

  /**
   * An entry of `size` bytes from `chunks` (text made as it is read, such
   * as a manifest): its checksums. Throws if `chunks` gives another size.
   */
  async generated(
    path: string,
    size: number,
    chunks: AsyncIterable<Uint8Array>,
  ): Promise<BagEntryRow> {
    const h256 = createHash("sha256");
    const h512 = createHash("sha512");
    let seen = 0;
    await this.put(this.header(path, size));
    for await (const chunk of chunks) {
      seen += chunk.length;
      if (seen > size) break;
      h256.update(chunk);
      h512.update(chunk);
      await this.put(chunk);
    }
    if (seen !== size) throw new BagFailure("manifest_changed");
    await this.put(Buffer.alloc(archivePadding(size)));
    return { path, bytes: size, sha256: h256.digest("hex"), sha512: h512.digest("hex") };
  }

  /**
   * A stored file's entry from `chunks`, which must be exactly `size` bytes
   * whose SHA-256 is `sha256`. When they aren't (`changed`) or the copy
   * can't be read to its end (`unreadable`), the file is cut back to where
   * the entry began and the file is left out. A write that fails stops the
   * bag (`write_failed`, `no_room`): it is never taken for a bad copy.
   */
  async stream(
    path: string,
    size: number,
    sha256: string,
    chunks: AsyncIterable<Uint8Array>,
  ): Promise<BagEntryRow | "changed" | "unreadable"> {
    const start = this.offset;
    const h256 = createHash("sha256");
    const h512 = createHash("sha512");
    let seen = 0;
    let unreadable = false;
    await this.put(this.header(path, size));
    const reading = chunks[Symbol.asyncIterator]();
    for (;;) {
      let next: IteratorResult<Uint8Array>;
      try {
        next = await reading.next();
      } catch {
        unreadable = true;
        break;
      }
      if (next.done === true) break;
      seen += next.value.length;
      if (seen > size) break;
      h256.update(next.value);
      h512.update(next.value);
      await this.put(next.value);
    }
    const sum = !unreadable && seen === size ? h256.digest("hex") : "";
    if (sum !== sha256) {
      try {
        await this.handle.truncate(start);
      } catch (error) {
        throw writeFailure(error);
      }
      this.offset = start;
      return unreadable ? "unreadable" : "changed";
    }
    await this.put(Buffer.alloc(archivePadding(size)));
    return { path, bytes: size, sha256: sum, sha512: h512.digest("hex") };
  }

  /** Bytes as they are (the archive's end). */
  async raw(bytes: Uint8Array): Promise<void> {
    await this.put(bytes);
  }

  async sync(): Promise<void> {
    try {
      await this.handle.sync();
    } catch (error) {
      throw writeFailure(error);
    }
  }
}

function json(value: unknown): Uint8Array {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length > MAX_METADATA_BYTES) throw new BagFailure("metadata_too_large");
  return bytes;
}

/** Whether a file in this scan state may be read (D-113): never pending, failed or infected. */
function readable(
  scanning: boolean,
  stored: Parameters<typeof shownScanState>[1],
  bytes: number,
  scanLimit: number | undefined,
): boolean {
  const state = shownScanState(
    scanning,
    stored,
    scanning && scanLimit !== undefined ? { bytes, scanLimit } : undefined,
  );
  return (
    state === "clean" ||
    state === "not_scanned" ||
    state === "not_yet_scanned" ||
    state === "too_large_to_scan"
  );
}

/** A finding aid's XML, or why there is none. */
export type EadResult =
  { readonly ok: true; readonly xml: string } | { readonly ok: false; readonly code: string };
export type StaffEad = (
  organizationId: OrganizationId,
  actor: string,
  recordId: RecordId,
) => Promise<EadResult>;

export function bagOperations(
  db: Database,
  run: Runner,
  store: FileStore | undefined,
  scans: FileScanQueue | undefined,
  warn: (code: string) => void = () => undefined,
  /** The staff finding aid (EAD 2002) as the person `actor` may export it: a full collection bag's. */
  staffEad: StaffEad = () => Promise.resolve({ ok: false, code: "not_available" }),
): BagOperations {
  const scanning = scans !== undefined && store !== undefined;
  const scanLimit = scans?.maxBytes;

  /** Runs `work` for a system manager of the context's organization. */
  const managed = <T>(
    operation: string,
    context: unknown,
    work: (
      tx: Queryable,
      who: { organizationId: OrganizationId; actor: string },
    ) => Promise<ServiceResult<T>>,
  ) =>
    run(operation, context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      if (!access.value.systemManager) return NOT_PERMITTED();
      return work(tx, who);
    });

  /** What a bag of the organization says it is, for `bag-info.txt`. */
  async function describe(bag: Bag): Promise<{
    organization: string;
    address: string | null;
    email: string | null;
  }> {
    const found = await readOrganization(db, bag.organizationId);
    const setup = await readOrganizationSetup(db, bag.organizationId);
    return {
      organization: found?.ok === true ? found.value.name : "",
      address: setup?.contactAddress ?? null,
      email: setup?.contactEmail ?? null,
    };
  }

  /** The record files' histories, for `premis.xml`. */
  async function histories(
    organizationId: OrganizationId,
    recordId: RecordId,
    fileIds: readonly string[],
  ): Promise<FileHistory[]> {
    const out: FileHistory[] = [];
    for (const id of fileIds) {
      const found = await fileHistory(db, organizationId, recordId, id);
      if (found !== undefined) out.push(found);
    }
    return out;
  }

  /** Copies one stored file into the bag; `undefined` and why when it can't. */
  async function copyFile(
    tar: TarWriter,
    organizationId: OrganizationId,
    path: string,
    file: { readonly sha256: string; readonly size: number },
    dir: string,
  ): Promise<BagEntryRow | "missing_copy" | "checksum_mismatch" | "unreadable_copy"> {
    if (store === undefined) return "missing_copy";
    const free = await statfs(dir).catch(() => undefined);
    if (free !== undefined && free.bavail * free.bsize < file.size + SPARE_BYTES) {
      throw new BagFailure("no_room");
    }
    const opener = await store.openContent(organizationId, file.sha256, file.size);
    if (opener === undefined) return "missing_copy";
    const stream = opener();
    try {
      const written = await tar.stream(path, file.size, file.sha256, stream);
      return written === "changed"
        ? "checksum_mismatch"
        : written === "unreadable"
          ? "unreadable_copy"
          : written;
    } finally {
      stream.destroy();
    }
  }

  /** The unit's public finding aid on the bag's site, as its "Download EAD" gives it. */
  async function publicEad(
    organizationId: OrganizationId,
    siteId: SiteId,
    recordId: RecordId,
    baseUrl: string,
  ): Promise<EadResult> {
    try {
      const read = await readPublicFindingAid(db, organizationId, siteId, recordId, {
        staffDb: db,
        baseUrl,
      });
      if (!read.ok) return { ok: false, code: read.issues[0]?.code ?? "not_available" };
      const generatedAt = new Date().toISOString();
      const written = writeEad(
        withEadSettings(read.value.findingAid, read.value.settings, generatedAt),
        { version: "ead2002", generatedAt },
      );
      if (!written.ok) return { ok: false, code: written.issues[0]?.code ?? "not_available" };
      return { ok: true, xml: written.value.xml };
    } catch (error) {
      if (isDatabaseTimeout(error)) return { ok: false, code: "timeout" };
      throw error;
    }
  }

  /** The finding aid's entry; one that can't be made is said so, never failing the bag. */
  function eadEntry(tar: TarWriter, base: string, ead: EadResult): Promise<BagEntryRow> {
    const bytes = ead.ok ? Buffer.from(ead.xml, "utf8") : undefined;
    if (bytes !== undefined && bytes.length <= MAX_EAD_EXPORT_BYTES) {
      return tar.text(`${base}/ead.xml`, bytes);
    }
    return tar.text(`${base}/ead.json`, json({ leftOut: ead.ok ? "too_large" : ead.code }));
  }

  /**
   * A record as the bag's site shows it, and whose files it carries: the
   * site's own (or one its organization shows there), or, as the public
   * pages find it (S-539), one shared into the site or a scan of one, read
   * for its home site by its home site's rules.
   */
  async function shownRecord(
    organizationId: OrganizationId,
    siteId: SiteId,
    recordId: RecordId,
    origin: string,
    siteOrigin: (organizationId: OrganizationId, siteId: string) => string | undefined,
  ): Promise<
    | {
        readonly output: PublicOutput;
        readonly home: { readonly organizationId: OrganizationId; readonly siteId: SiteId };
        readonly from?: { readonly organization: string; readonly site: string };
      }
    | undefined
  > {
    const baseUrl = `${origin}/records/`;
    const own = await readPublicRecord(db, organizationId, siteId, recordId, { baseUrl });
    if (own.ok) return { output: own.value, home: { organizationId, siteId } };
    const shared = (id: RecordId) =>
      readSharedPublicRecord(db, organizationId, siteId, id, {
        baseUrlFor: (h) => `${siteOrigin(h.organizationId, h.siteId) ?? origin}/records/`,
      });
    const item = await shared(recordId);
    if (item.ok) {
      const { home, output } = item.value;
      return {
        output,
        home,
        from: { organization: home.organizationName, site: home.siteName },
      };
    }
    const scan = await readSharedScanFiles(db, organizationId, siteId, recordId);
    if (scan === undefined) return undefined;
    const represented = await shared(scan.home.itemId);
    if (!represented.ok) return undefined;
    const { organizationName, siteName } = represented.value.home;
    const { organizationId: homeOrganization, siteId: homeSite } = scan.home;
    const homeOrigin = siteOrigin(homeOrganization, homeSite) ?? origin;
    const atHome = await readPublicRecord(db, homeOrganization, homeSite, recordId, {
      baseUrl: `${homeOrigin}/records/`,
    });
    if (!atHome.ok) return undefined;
    return {
      output: atHome.value,
      home: { organizationId: homeOrganization, siteId: homeSite },
      from: { organization: organizationName, site: siteName },
    };
  }

  /** Writes one record's step; nothing written for a record left out. */
  async function writeRecord(
    bag: Bag,
    recordId: RecordId,
    tar: TarWriter,
    dir: string,
    siteOrigin: (organizationId: OrganizationId, siteId: string) => string | undefined,
    organization: string,
  ): Promise<Written | undefined> {
    const o = bag.organizationId;
    const base = `data/${recordId}`;
    const entries: BagEntryRow[] = [];
    let files = 0;
    let bytes = 0;
    /** The record's METS file (S-593), written last: it names the others. */
    const describeRecord = async (title: string, kind: string, by: string): Promise<void> => {
      const { recordMets } = await import("@oculus/core/mets");
      const about = (e: BagEntryRow, mediaType: string) => ({
        path: e.path.slice(base.length + 1),
        mediaType,
        bytes: e.bytes,
        sha256: e.sha256,
      });
      const at = (name: string) => entries.find((e) => e.path === `${base}/${name}`);
      const kinds = [
        ["dc.xml", "DC", "application/xml"],
        ["ead.xml", "EAD", "application/xml"],
        ["record.jsonld", { other: "Oculus public JSON-LD" }, "application/ld+json"],
        ["record.json", { other: "Oculus record" }, "application/json"],
        ["shared-from.json", { other: "Oculus sharing" }, "application/json"],
        ["ead.json", { other: "Oculus finding aid note" }, "application/json"],
        ["files.json", { other: "Oculus file list" }, "application/json"],
      ] as const;
      const descriptive = kinds.flatMap(([name, type, mediaType]) => {
        const e = at(name);
        return e === undefined ? [] : [{ ...about(e, mediaType), type }];
      });
      const history = at("premis.xml");
      const xml = recordMets({
        id: `urn:uuid:${recordId}`,
        title,
        kind,
        createdAt: `${new Date().toISOString().slice(0, 19)}Z`,
        organization: by,
        software: BAG_SOFTWARE,
        descriptive,
        ...(history === undefined
          ? {}
          : { history: { ...about(history, "application/xml"), type: "PREMIS" as const } }),
        files: entries
          .filter((e) => e.path.startsWith(`${base}/files/`))
          .map((e) => about(e, mediaTypes.get(e.path) ?? "application/octet-stream")),
      });
      add(await tar.text(`${base}/mets.xml`, Buffer.from(xml, "utf8")));
    };
    /** Each copied file's media type, by its path in the bag. */
    const mediaTypes = new Map<string, string>();
    const add = (e: BagEntryRow): void => {
      entries.push(e);
      files++;
      bytes += e.bytes;
    };
    if (bag.contents === "public") {
      const siteId = bag.siteId;
      const origin = siteId === null ? undefined : siteOrigin(o, siteId);
      if (siteId === null || !isSiteId(siteId) || origin === undefined) {
        throw new BagFailure("site_not_public");
      }
      const shown = await shownRecord(o, siteId, recordId, origin, siteOrigin);
      if (shown === undefined) return undefined;
      // Whose record it is: its files, checksums and history are its home's.
      const home = shown.home;
      add(await tar.text(`${base}/dc.xml`, Buffer.from(shown.output.oaiDcXml, "utf8")));
      add(await tar.text(`${base}/record.jsonld`, json(shown.output.jsonLd)));
      if (shown.from !== undefined) {
        add(await tar.text(`${base}/shared-from.json`, json(shown.from)));
      }
      if (bag.scope === "collection" && recordId === bag.recordId) {
        const ead = await publicEad(o, siteId, recordId, `${origin}/records/`);
        add(await eadEntry(tar, base, ead));
      }
      // As the public site: a file a virus scan holds back isn't there at all.
      const found = (
        await readPublicRecordFiles(db, home.organizationId, home.siteId, recordId)
      ).filter((f) => readable(scanning, f.scan, f.size, scanLimit));
      const listed: unknown[] = [];
      const copied: string[] = [];
      // An image under a largest public side or a watermark: the public
      // never gets its original (D-432), so neither does a public bag.
      const held = (f: (typeof found)[number]): string | undefined =>
        !f.mediaType.startsWith("image/")
          ? undefined
          : f.largestSide !== undefined
            ? "largest_public_side"
            : f.watermark !== undefined
              ? "watermark"
              : undefined;
      const sent = found.filter((f) => held(f) === undefined);
      const names = payloadNamesOf(
        sent.map((f) => ({ mediaType: f.mediaType })),
        false,
      );
      for (const f of found) {
        let left = held(f);
        let entry: Awaited<ReturnType<typeof copyFile>> | undefined;
        const name = names[sent.indexOf(f)] ?? "file.bin";
        if (left === undefined) {
          entry = await copyFile(tar, home.organizationId, `${base}/files/${name}`, f, dir);
          if (typeof entry === "string") left = entry;
        }
        if (entry !== undefined && typeof entry !== "string") {
          add(entry);
          mediaTypes.set(entry.path, f.mediaType);
          copied.push(f.id);
          listed.push({
            path: `files/${name}`,
            id: f.id,
            sha256: f.sha256,
            bytes: f.size,
            mediaType: f.mediaType,
          });
        } else {
          // Only what the public sees of a file left out: no checksum or size.
          listed.push({ id: f.id, mediaType: f.mediaType, leftOut: left });
        }
      }
      if (found.length > 0) {
        add(await tar.text(`${base}/files.json`, json({ files: listed })));
      }
      if (copied.length > 0) {
        const { premisOfHistories } = await import("./premis-history.js");
        const xml = premisOfHistories(await histories(home.organizationId, recordId, copied), {
          public: {
            organization: (shown.from?.organization ?? organization) || "The organization",
          },
        });
        add(await tar.text(`${base}/premis.xml`, Buffer.from(xml, "utf8")));
      }
      // Only what the public Dublin Core says of it (its kind is staff's word).
      await describeRecord(
        shown.output.dublinCore.title?.[0] ?? recordId,
        "record",
        shown.from?.organization ?? organization,
      );
      return { entries, files, bytes };
    }
    // A full bag: the record as stored.
    const stored = await readStoredRecord(db, o, recordId);
    if (stored === undefined) return undefined;
    if (!stored.ok) return unreadable(o, recordId, stored.issues, tar, dir);
    const record = stored.value.record;
    const siteId = (record as { readonly siteId?: string | null }).siteId ?? null;
    const origin = siteId === null ? undefined : siteOrigin(o, siteId);
    if (siteId !== null && isSiteId(siteId) && origin !== undefined) {
      const read = await readPublicRecord(db, o, siteId, recordId, {
        baseUrl: `${origin}/records/`,
      });
      if (read.ok) add(await tar.text(`${base}/dc.xml`, Buffer.from(read.value.oaiDcXml, "utf8")));
    }
    if (entries.length === 0) {
      // Not public, so it has no public Dublin Core: the staff's own (S-593).
      const { staffDublinCore } = await import("@oculus/core/staff-dublin-core");
      const mapping = await readDublinCoreMapping(db, o, record.templateKey);
      const xml = staffDublinCore(record, mapping?.mapping);
      add(await tar.text(`${base}/dc.xml`, Buffer.from(xml, "utf8")));
    }
    add(await tar.text(`${base}/record.json`, json({ record, version: stored.value.version })));
    if (bag.scope === "collection" && recordId === bag.recordId) {
      add(await eadEntry(tar, base, await staffEad(o, bag.askedBy, recordId)));
    }
    const own = await fullFiles(o, recordId, tar, dir);
    for (const e of own.entries) add(e);
    for (const [path, type] of own.mediaTypes) mediaTypes.set(path, type);
    await describeRecord(record.title, record.kind, organization);
    return { entries, files, bytes };
  }

  /**
   * A full bag's record that no longer reads by today's rules: never left out
   * without a word. Its row as the database has it, why it can't be read, and
   * its files.
   */
  async function unreadable(
    o: OrganizationId,
    recordId: RecordId,
    issues: readonly { readonly code: string; readonly path: readonly (string | number)[] }[],
    tar: TarWriter,
    dir: string,
  ): Promise<Written> {
    warn("bag_record_unreadable");
    const base = `data/${recordId}`;
    const entries: BagEntryRow[] = [];
    const [row] = await db.rows<{ row: unknown }>(sql`
      SELECT to_jsonb(r) AS row FROM public.records r
      WHERE r.organization_id = ${o}::uuid AND r.id = ${recordId}::uuid`);
    entries.push(
      await tar.text(
        `${base}/record.json`,
        json({
          unreadable: issues.slice(0, 50).map((i) => ({ path: i.path, code: i.code })),
          row: row?.row ?? null,
        }),
      ),
    );
    entries.push(...(await fullFiles(o, recordId, tar, dir)).entries);
    return { entries, files: entries.length, bytes: entries.reduce((n, e) => n + e.bytes, 0) };
  }

  /** A full bag's files of one record: each copied or said why not, `files.json` and `premis.xml`. */
  async function fullFiles(
    o: OrganizationId,
    recordId: RecordId,
    tar: TarWriter,
    dir: string,
  ): Promise<{
    readonly entries: readonly BagEntryRow[];
    readonly mediaTypes: Map<string, string>;
  }> {
    const base = `data/${recordId}`;
    const entries: BagEntryRow[] = [];
    const mediaTypes = new Map<string, string>();
    const found = await listStoredFiles(db, o, recordId);
    const names = payloadNamesOf(found, true);
    const listed: unknown[] = [];
    const copied: string[] = [];
    for (const [i, f] of found.entries()) {
      const name = names[i] ?? `file-${String(i + 1)}.bin`;
      let left: string | undefined;
      if (!readable(scanning, await scanState(db, o, f.sha256), f.size, scanLimit))
        left = "virus_scan";
      let entry: Awaited<ReturnType<typeof copyFile>> | undefined;
      if (left === undefined) {
        entry = await copyFile(tar, o, `${base}/files/${name}`, f, dir);
        if (typeof entry === "string") left = entry;
      }
      const about = {
        id: f.id,
        name: f.name,
        sha256: f.sha256,
        bytes: f.size,
        mediaType: f.mediaType,
        addedAt: f.createdAt,
      };
      if (entry !== undefined && typeof entry !== "string") {
        entries.push(entry);
        mediaTypes.set(entry.path, f.mediaType);
        copied.push(f.id);
        listed.push({ path: `files/${name}`, ...about });
      } else {
        listed.push({ ...about, leftOut: left });
      }
    }
    if (found.length > 0)
      entries.push(await tar.text(`${base}/files.json`, json({ files: listed })));
    if (copied.length > 0) {
      const { premisOfHistories } = await import("./premis-history.js");
      const xml = premisOfHistories(await histories(o, recordId, copied));
      entries.push(await tar.text(`${base}/premis.xml`, Buffer.from(xml, "utf8")));
    }
    return { entries, mediaTypes };
  }

  let payloadNamesOf: (
    files: readonly { readonly name?: string | null; readonly mediaType: string }[],
    keep: boolean,
  ) => string[] = () => [];

  /** Opens the bag's unfinished file, cut back to what was committed. */
  async function openPart(dir: string, bag: Bag): Promise<FileHandle> {
    const path = join(dir, bagFileName(bag.name, false));
    const handle = await open(
      path,
      fsConstants.O_RDWR | fsConstants.O_CREAT | fsConstants.O_NOFOLLOW,
      0o600,
    ).catch(() => {
      throw new BagFailure("write_failed");
    });
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink !== 1) throw new BagFailure("write_failed");
      if (stat.size < bag.writtenBytes) throw new BagFailure("file_lost");
      if (stat.size > bag.writtenBytes) await handle.truncate(bag.writtenBytes);
      return handle;
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  /** The folder, made 0700 when missing; never a link. */
  async function folder(dir: string | undefined): Promise<string | undefined> {
    if (dir === undefined) return undefined;
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const stat = await lstat(dir);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return undefined;
      return dir;
    } catch {
      return undefined;
    }
  }

  /** Files in the bag folder no bag row keeps (a crash, a failed clean-up), a day old: deleted. */
  async function sweep(dir: string): Promise<void> {
    const kept = await keptBagNames(db);
    const day = Date.now() - 24 * 60 * 60 * 1000;
    for (const entry of await readdir(dir)) {
      const m = /^(oculus-bag-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8})\.tar(\.part)?$/.exec(entry);
      if (m === null || kept.has(m[1] ?? "")) continue;
      const stat = await lstat(join(dir, entry)).catch(() => undefined);
      if (stat?.isFile() !== true || stat.mtimeMs > day) continue;
      await removeFile(dir, entry).catch(() => undefined);
    }
  }

  /** Makes a rename in the folder last (best effort: not every file system allows it). */
  async function syncFolder(dir: string): Promise<void> {
    const folderHandle = await open(dir, fsConstants.O_RDONLY).catch(() => undefined);
    if (folderHandle === undefined) return;
    await folderHandle.sync().catch(() => undefined);
    await folderHandle.close().catch(() => undefined);
  }

  async function removeFile(dir: string, name: string): Promise<void> {
    await unlink(join(dir, name)).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    });
  }

  return {
    async bagSettings(context) {
      return managed("bagSettings", context, async (tx, who) => ({
        ok: true,
        value: await readBagSettings(tx, who.organizationId),
      }));
    },

    async saveBagSettings(context, input) {
      return managed("saveBagSettings", context, async (tx, who) => {
        if (typeof input.fullBags !== "boolean") {
          return refusal("fullBags", "invalid_value", "fullBags is true or false.");
        }
        if (
          typeof input.version !== "number" ||
          !Number.isInteger(input.version) ||
          input.version < 0
        ) {
          return refusal("version", "invalid_value", "version is the version saved now.");
        }
        const saved = await writeBagSettings(
          tx,
          who.organizationId,
          input.fullBags,
          input.version,
          who.actor,
        );
        if (saved === "conflict") {
          return refusal(
            "version",
            "conflict",
            "The setting was changed meanwhile; read it again.",
          );
        }
        return { ok: true, value: saved };
      });
    },

    async askForBag(context, input, siteOrigin) {
      return managed("askForBag", context, async (tx, who) => {
        const scope = input.scope;
        if (scope !== "record" && scope !== "collection" && scope !== "site") {
          return refusal("scope", "invalid_value", "scope is record, collection or site.");
        }
        const contents = input.contents;
        if (contents !== "public" && contents !== "full") {
          return refusal("contents", "invalid_value", "contents is public or full.");
        }
        let recordId: RecordId | null = null;
        if (scope !== "site") {
          if (!isRecordId(input.recordId)) {
            return refusal("recordId", "invalid_id", "A record ID is a lowercase version 4 UUID.");
          }
          const rows = await tx.rows<{ kind: string }>(sql`
            SELECT kind FROM public.records
            WHERE organization_id = ${who.organizationId}::uuid AND id = ${input.recordId}::uuid`);
          const kind = rows[0]?.kind;
          if (kind === undefined)
            return refusal("recordId", "unknown_record", "There is no such record.");
          if (scope === "collection" && kind !== "archival_unit") {
            return refusal("recordId", "not_a_collection", "A collection is an archival unit.");
          }
          recordId = input.recordId;
        } else if (input.recordId !== undefined && input.recordId !== null) {
          return refusal("recordId", "invalid_value", "A site's bag names no record.");
        }
        let siteId: string | null = null;
        if (contents === "public") {
          if (!isSiteId(input.siteId)) {
            return refusal(
              "siteId",
              "invalid_id",
              "A public bag names the site whose view it holds.",
            );
          }
          const sites = await tx.rows<{ id: string }>(sql`
            SELECT id::text FROM public.sites
            WHERE organization_id = ${who.organizationId}::uuid AND id = ${input.siteId}::uuid`);
          if (sites.length === 0)
            return refusal("siteId", "unknown_site", "There is no such site.");
          if (siteOrigin(who.organizationId, input.siteId) === undefined) {
            return refusal(
              "siteId",
              "site_not_public",
              "This site has no public address on this server, so nothing on it is public yet.",
            );
          }
          siteId = input.siteId;
        } else {
          if (input.siteId !== undefined && input.siteId !== null) {
            return refusal("siteId", "invalid_value", "A full bag holds every site's records.");
          }
          const settings = await readBagSettings(tx, who.organizationId);
          if (!settings.fullBags) {
            return refusal(
              "contents",
              "full_bags_off",
              "Full bags are turned off: turn them on in the bag settings first.",
            );
          }
        }
        const { bagName } = await import("@oculus/core/bagit");
        const asked = await insertBag(tx, {
          organizationId: who.organizationId,
          id: randomUUID(),
          scope,
          recordId,
          siteId,
          contents,
          name: bagName(new Date(), randomBytes(4).toString("hex")),
          askedBy: who.actor,
        });
        if (asked === "busy") {
          return refusal(
            "",
            "bag_in_progress",
            "A bag is being made; ask for the next when it is done.",
          );
        }
        return { ok: true, value: view(asked) };
      });
    },

    async listBags(context) {
      return managed("listBags", context, async (tx, who) => {
        const checks = await bagChecks(tx, who.organizationId);
        const bags = await readBags(tx, who.organizationId);
        return {
          ok: true,
          value: Object.freeze(bags.map((bag) => view(bag, checks.get(bag.id)))),
        };
      });
    },

    async askToCheckBag(context, id) {
      return managed("askToCheckBag", context, async (tx, who) => {
        const bag = await readBag(tx, who.organizationId, id);
        if (bag === undefined) return refusal("id", "unknown_bag", "There is no such bag.");
        if (bag.state !== "done") {
          return refusal("id", "bag_not_ready", "Only a finished bag can be checked.");
        }
        if (!(await askForBagCheck(tx, who.organizationId, bag.id, who.actor))) {
          return refusal("id", "check_in_progress", "This bag is being checked already.");
        }
        return { ok: true, value: Object.freeze({ id: bag.id }) };
      });
    },

    async checkBags(options) {
      const now = options.now ?? Date.now;
      const budget = Math.max(0, options.budgetMs ?? BAG_PASS_MS);
      const deadline = now() + budget;
      const minLeft = Math.min(MIN_LEFT_MS, Math.floor(budget * 0.3));
      const goOn = (): boolean => options.signal?.aborted !== true && deadline - now() > minLeft;
      let finished = 0;
      while (goOn()) {
        const check = await claimBagCheck(db);
        if (check === undefined) break;
        const { done, total, problems, problemCount, tooLarge } = check;
        const before = { done, total, problems, problemCount, tooLarge };
        const fail = async (failure: string): Promise<void> => {
          if (await saveBagCheck(db, check, { ...before, state: "failed", failure })) finished++;
        };
        const dir = typeof options.dir === "function" ? options.dir() : options.dir;
        if (check.bagState !== "done" || dir === undefined) {
          await fail("bag_gone");
          continue;
        }
        // Taken up again and again and getting nowhere (one file too large
        // to read in a run): said, rather than tried for ever.
        if (check.attempts > MAX_ATTEMPTS) {
          await fail("no_progress");
          continue;
        }
        const { BagOpenError, checkBag, openBag } = await import("./bag-check.js");
        try {
          const bag = await openBag(join(dir, bagFileName(check.bagName, true)));
          try {
            const report = await checkBag(
              bag,
              { done, problems: problems as readonly BagProblem[], problemCount },
              goOn,
            );
            const state = !report.finished
              ? "waiting"
              : report.problemCount === 0
                ? "passed"
                : "problems";
            const saved = await saveBagCheck(db, check, { ...report, state });
            if (saved && report.finished) finished++;
          } finally {
            await bag.close();
          }
        } catch (error) {
          if (error instanceof BagOpenError) await fail(error.code);
          else {
            // Not the bag's fault: taken up again by a later run.
            await saveBagCheck(db, check, { ...before, state: "waiting" }).catch(() => false);
            throw error;
          }
        }
      }
      return { finished };
    },

    async bagToDownload(context, id, first) {
      return managed("bagToDownload", context, async (tx, who) => {
        const bag = await readBag(tx, who.organizationId, id);
        if (bag === undefined) return refusal("id", "unknown_bag", "There is no such bag.");
        if (bag.state !== "done" || bag.bytes === null) {
          return refusal("id", "bag_not_ready", "This bag isn't ready to download.");
        }
        if (bag.contents === "full" && !(await fullBagsOn(tx, who.organizationId))) {
          return refusal("id", "full_bags_off", "Full bags are turned off.");
        }
        if (first && !(await bagDownloadLogged(tx, bag, who.actor))) {
          await insertBagEvent(tx, who.organizationId, bag.id, "downloaded", who.actor);
        }
        return { ok: true, value: { name: bag.name, bytes: bag.bytes, contents: bag.contents } };
      });
    },

    async buildBags(options) {
      const now = options.now ?? Date.now;
      const budget = Math.max(0, options.budgetMs ?? BAG_PASS_MS);
      const deadline = now() + budget;
      // A short pass (a server that stays up) keeps most of its time for work.
      const minLeft = Math.min(MIN_LEFT_MS, Math.floor(budget * 0.3));
      const result = { records: 0, finished: 0, failed: 0, removed: 0 };
      // Nothing to do (most runs): no folder is looked at or made.
      if (!(await bagWorkWaiting(db))) return result;
      const dir = await folder(typeof options.dir === "function" ? options.dir() : options.dir);
      if (dir === undefined) return result;
      const bagit = await import("@oculus/core/bagit");
      payloadNamesOf = bagit.payloadNames;
      // Finished bags past their keeping time (or full bags, once they are
      // turned off). One that can't be deleted now is tried next time and
      // never stops the rest.
      for (const old of await bagsToRemove(db)) {
        try {
          await removeFile(dir, bagFileName(old.name, true));
          await markBagRemoved(db, old);
          result.removed++;
        } catch {
          warn("bag_not_removed");
        }
      }
      await sweep(dir).catch(() => undefined);
      while (!options.signal?.aborted && deadline - now() > minLeft) {
        const bag = await claimBag(db);
        if (bag === undefined) break;
        let handle: FileHandle | undefined;
        try {
          // Taken up again and again without a record written (a record
          // too large for one run, killed each time): it fails, rather than
          // being tried for ever ahead of every other bag.
          if (bag.attempts > MAX_ATTEMPTS) throw new BagFailure("no_progress");
          // Full bags turned off since it was asked for: not made.
          if (bag.contents === "full" && !(await fullBagsOn(db, bag.organizationId))) {
            throw new BagFailure("full_bags_off");
          }
          if (!(await bagListed(db, bag))) {
            const listed = await db.transaction((tx) => listBagRecords(tx, bag));
            if (listed === "none") throw new BagFailure("nothing_to_bag");
            if (listed === "too_many") throw new BagFailure("too_many_records");
          }
          // A run stopped after its file was finished and renamed, before the
          // database heard: the finished file is the bag.
          if (await bagRecordsDone(db, bag)) {
            const finished = await lstat(join(dir, bagFileName(bag.name, true))).catch(
              () => undefined,
            );
            if (finished?.isFile() === true && finished.size > bag.writtenBytes) {
              if (await finishBag(db, bag, finished.size)) result.finished++;
              continue;
            }
          }
          handle = await openPart(dir, bag);
          const tar = new TarWriter(handle, bag.writtenBytes, bag.name, () =>
            renewBagLease(db, bag),
          );
          const about = await describe(bag);
          let more = true;
          while (!options.signal?.aborted && deadline - now() > minLeft) {
            const next = await waitingBagRecords(db, bag, BATCH);
            if (next.length === 0) {
              more = false;
              break;
            }
            for (const recordId of next) {
              if (options.signal?.aborted || deadline - now() <= minLeft) break;
              const step = await writeRecord(
                bag,
                recordId,
                tar,
                dir,
                options.siteOrigin,
                about.organization,
              );
              await tar.sync();
              const kept = await db.transaction((tx) =>
                commitBagRecord(
                  tx,
                  bag,
                  recordId,
                  step?.entries ?? [],
                  tar.offset,
                  { files: step?.files ?? 0, bytes: step?.bytes ?? 0 },
                  step !== undefined,
                ),
              );
              // Taken from this run (its lease ran out): stop writing.
              if (!kept) throw new BagFailure("lost");
              result.records++;
            }
          }
          if (more) {
            // Closed before another run may take the bag up.
            await handle.close();
            handle = undefined;
            await releaseBag(db, bag);
            break;
          }
          // A bag must hold something (bagit-python refuses one with no data/).
          const counted = (await rereadBag(db, bag)) ?? bag;
          if (counted.payloadFiles === 0) throw new BagFailure("nothing_public");
          const size = await writeTags(counted, tar, about);
          await tar.sync();
          await handle.close();
          handle = undefined;
          await rename(
            join(dir, bagFileName(bag.name, false)),
            join(dir, bagFileName(bag.name, true)),
          );
          await syncFolder(dir);
          if (await finishBag(db, bag, size)) result.finished++;
        } catch (error) {
          await handle?.close().catch(() => undefined);
          handle = undefined;
          if (!(error instanceof BagFailure)) {
            // Not the bag's fault (a dropped connection, a slow read): it is
            // taken up again by a later run; `attempts` ends one that never
            // gets further.
            await releaseBag(db, bag).catch(() => undefined);
            throw error;
          }
          if (error.code === "lost") break;
          if (await failBag(db, bag, error.code)) {
            await removeFile(dir, bagFileName(bag.name, false)).catch(() => undefined);
            result.failed++;
          }
        }
      }
      return result;

      /** Writes the tag files, the manifests streamed page by page, and the archive's end. */
      async function writeTags(
        bag: Bag,
        tar: TarWriter,
        about: { organization: string; address: string | null; email: string | null },
      ): Promise<number> {
        const what =
          bag.scope === "site"
            ? bag.contents === "public"
              ? "Everything public on one of the organization's sites, records shared into it included"
              : "Every record of the organization"
            : bag.scope === "collection"
              ? "A collection, everything filed under it and its finding aid"
              : "One record and its files";
        const description = `${what}, ${
          bag.contents === "public"
            ? "as the public sees it"
            : "with every field and file (a full bag)"
        }.`;
        const info = bagit.bagInfoTxt({
          sourceOrganization: about.organization,
          organizationAddress: about.address,
          contactEmail: about.email,
          externalDescription: description,
          externalIdentifier:
            bag.scope === "site"
              ? bag.contents === "public"
                ? `oculus:site:${bag.siteId ?? ""}`
                : `oculus:organization:${bag.organizationId}`
              : `oculus:record:${bag.recordId ?? ""}`,
          baggedAt: new Date(),
          payloadBytes: bag.payloadBytes,
          payloadFiles: bag.payloadFiles,
          contents: bag.contents,
          scope: bag.scope,
          software: BAG_SOFTWARE,
        });
        const written: BagEntryRow[] = [
          await tar.text("bagit.txt", Buffer.from(bagit.BAGIT_TXT, "utf8")),
          await tar.text("bag-info.txt", Buffer.from(info, "utf8")),
          ...(await writeBagMets(bag, tar, about.organization, description)),
        ];
        for (const algorithm of bagit.BAG_ALGORITHMS) {
          const size = await bagManifestBytes(db, bag, algorithm);
          written.push(
            await tar.generated(`manifest-${algorithm}.txt`, size, manifestChunks(bag, algorithm)),
          );
        }
        for (const algorithm of bagit.BAG_ALGORITHMS) {
          await tar.text(
            `tagmanifest-${algorithm}.txt`,
            Buffer.from(bagit.manifest(written, algorithm), "utf8"),
          );
        }
        await tar.raw(ARCHIVE_END);
        return tar.offset;
      }

      /** The bag's own PREMIS and METS files (S-593): what it is, and where each record is. */
      async function writeBagMets(
        bag: Bag,
        tar: TarWriter,
        organization: string,
        description: string,
      ): Promise<BagEntryRow[]> {
        const { writePremis } = await import("@oculus/core/premis");
        const { BAG_METS_END, bagMetsRecord, bagMetsStart } = await import("@oculus/core/mets");
        const createdAt = `${new Date().toISOString().slice(0, 19)}Z`;
        const agents = [
          { id: "software:oculus", type: "software" as const, name: "Oculus" },
          {
            id: "organization",
            type: "organization" as const,
            name: organization || "The organization",
          },
        ];
        const premis = await tar.text(
          "premis.xml",
          Buffer.from(
            writePremis({
              representations: [
                {
                  id: bag.name,
                  properties: [
                    { name: "contents", value: description },
                    { name: "records", value: String(bag.records) },
                    { name: "payload files", value: String(bag.payloadFiles) },
                    { name: "payload bytes", value: String(bag.payloadBytes) },
                  ],
                },
              ],
              objects: [],
              events: [
                {
                  id: `${bag.name}/creation`,
                  type: "creation",
                  at: createdAt,
                  outcome: "success",
                  detail:
                    "The bag was written from the organization's records and stored files, each file's SHA-256 compared with the one made at upload as it was copied.",
                  agents: [
                    { id: "software:oculus", role: "executing program" },
                    { id: "organization", role: "implementer" },
                  ],
                  objects: [],
                  representations: [bag.name],
                },
              ],
              agents,
            }),
            "utf8",
          ),
        );
        const start = Buffer.from(
          bagMetsStart({
            name: bag.name,
            description,
            createdAt,
            organization,
            software: BAG_SOFTWARE,
            history: { ...premis, type: "PREMIS", mediaType: "application/xml" },
          }),
          "utf8",
        );
        const end = Buffer.from(BAG_METS_END, "utf8");
        async function* lines(): AsyncGenerator<Uint8Array> {
          let after = "";
          for (;;) {
            const page = await bagEntryPage(db, bag, after);
            const records = page.flatMap((e) => {
              const id = /^data\/([^/]+)\/mets\.xml$/.exec(e.path)?.[1];
              return id === undefined ? [] : [bagMetsRecord(e.path, id)];
            });
            if (records.length > 0) yield Buffer.from(records.join(""), "utf8");
            after = page[page.length - 1]?.path ?? after;
            if (page.length < BAG_ENTRY_PAGE) return;
          }
        }
        // Read twice: a tar file says each entry's size before its bytes.
        let size = start.length + end.length;
        for await (const chunk of lines()) size += chunk.length;
        const mets = await tar.generated(
          "mets.xml",
          size,
          (async function* () {
            yield start;
            yield* lines();
            yield end;
          })(),
        );
        return [premis, mets];
      }

      /** A payload manifest's lines, a page of entries at a time, in path order. */
      async function* manifestChunks(
        bag: Bag,
        algorithm: "sha256" | "sha512",
      ): AsyncGenerator<Uint8Array> {
        let after = "";
        for (;;) {
          const page = await bagEntryPage(db, bag, after);
          if (page.length === 0) return;
          yield Buffer.from(
            page.map((e) => `${e[algorithm]}  ${bagit.manifestPath(e.path)}\n`).join(""),
            "utf8",
          );
          after = page[page.length - 1]?.path ?? after;
          if (page.length < BAG_ENTRY_PAGE) return;
        }
      }
    },
  };
}
