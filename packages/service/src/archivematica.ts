/**
 * Two-way Archivematica (T-144b6, D-548; John's answer 7): a finished bag
 * (D-547) sent to the organization's own Archivematica as a "zipped bag"
 * transfer, and what Archivematica preserved linked back to each file
 * Oculus sent, as AtoM does: the AIP's UUID, the file's UUID in it, and
 * the access package's (DIP) when the Storage Service has one. Loaded on
 * first use (S-188).
 *
 * **Sending.** A system manager asks for a finished bag to be sent. The
 * background job (only: never inside a request) copies the bag's tar into
 * a ZIP in the transfer folder the operator set (`OCULUS_ARCHIVEMATICA_
 * TRANSFER_DIR`, a folder Archivematica reads as a transfer source
 * location), in committed, resumable steps as the bags are built, then
 * asks the Dashboard to start the transfer from that location with the
 * organization's processing configuration, approved at once.
 *
 * **Following and linking.** Each run asks the Dashboard how the transfer
 * and then the ingest are going (at most every 4 minutes), says so when
 * Archivematica waits for a person's choice on its dashboard, and once the
 * AIP is stored reads its METS from the Storage Service and links each
 * original Archivematica preserved to the record's file it came from (by
 * the payload path Oculus wrote, or else by SHA-256). The DIP is looked
 * for for 30 days. The ZIP is deleted once the AIP is stored, or when the
 * transfer fails.
 *
 * **Care with the other server.** Requests go only to HTTPS hosts the
 * operator lists (`OCULUS_ARCHIVEMATICA_HOSTS`), public addresses only
 * unless the operator allows private ones, no redirect followed, a time
 * limit on each request and a size limit on each reply (the transport in
 * packages/api). The keys are sealed with `OCULUS_SECRET_KEY` and go only
 * in the `Authorization` header. A send whose outcome isn't known is never
 * made again (Archivematica may have it): the transfer fails as
 * `send_unknown` and the person checks the dashboard.
 *
 * STAFF ONLY: system managers change the settings, send bags and see the
 * transfers. It never says a file is "preserved" by Oculus (D-542):
 * Archivematica's own AIP is what is linked.
 */
import { createHash, randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, rename, statfs, unlink, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { issue, type OrganizationId, type RecordId } from "@oculus/core";
import {
  aipMetsPath,
  archivematicaAuthorization,
  archivematicaBase,
  extractFileUrl,
  isArchivematicaKey,
  isArchivematicaUser,
  isArchivematicaUuid,
  isLocationPath,
  isProcessingConfig,
  keyHint,
  matchPreserved,
  packageRequest,
  MetsReader,
  readStoredPackage,
  readUnitStatus,
  storedPackageUrl,
  unitStatusUrl,
  zipCentralRecord,
  zipDataDescriptor,
  zipEnd,
  zipLocalHeader,
  MAX_ZIP_NAME_BYTES,
  ArchivematicaTransportError,
} from "@oculus/core/archivematica";
import type { Database, Queryable, SecretKeyring } from "@oculus/db";
import {
  askForTransfer,
  earlierSends,
  organizationsWithArchivematica,
  type EarlierSend,
  claimTransfer,
  clearSendTried,
  commitTransferStep,
  failTransfer,
  finishLinked,
  finishTransferFile,
  listTransfers,
  markIngesting,
  markLinking,
  markSendTried,
  markTransferFileRemoved,
  fullBagsOn,
  markSent,
  markWaitingForPerson,
  openSecret,
  readArchivematicaConnection,
  readArchivematicaSettings,
  readBag,
  readTransfer,
  releaseTransfer,
  renewTransferLease,
  sealSecret,
  sentPayloadFiles,
  setTransferDip,
  stopDipWatch,
  transferFilePage,
  transferFilesToRemove,
  transferWorkWaiting,
  archivematicaKeyContext,
  writeArchivematicaSettings,
  type ArchivematicaConnection,
  type ArchivematicaSettings,
  type Transfer,
  type TransferFileRow,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The job that sends and follows transfers (D-063's `system:` actors). */
export const ARCHIVEMATICA_ACTOR = "system:archivematica";
/** How long one pass may spend in a cron run. */
export const ARCHIVEMATICA_PASS_MS = 10_000;
/** No step is started with less than this left of the pass. */
const MIN_LEFT_MS = 2_000;
/** How often Archivematica is asked how a transfer is going, in seconds. */
export const POLL_SECONDS = 240;
/** How often the Storage Service is asked for a DIP after linking, in seconds. */
const DIP_POLL_SECONDS = 6 * 60 * 60;
/** How long a DIP is looked for after the files are linked, in days. */
export const DIP_DAYS = 30;
/** Runs in a row without progress (no step committed, no answer) before a transfer fails. */
const MAX_ATTEMPTS = 12;
/** How long Archivematica may take from the send to the stored AIP. */
const MAX_PROCESSING_MS = 7 * 24 * 60 * 60 * 1000;
/** How long a stored AIP may take to show in the Storage Service. */
const MAX_STORING_MS = 2 * 24 * 60 * 60 * 1000;
/** The largest METS read (streamed, never held whole). */
export const MAX_METS_BYTES = 1024 * 1024 * 1024;
/** How long a request may take; the pass may run over its budget by this much. */
const REQUEST_MS = 30_000;
/** How long the METS may take to arrive (a large AIP's runs to hundreds of megabytes). */
const METS_MS = 300_000;
/** Room left free in the transfer folder beyond what the next entry needs. */
const SPARE_BYTES = 64 * 1024 * 1024;
/** A step of the transfer file is committed after this many entries, or this many bytes. */
const STEP_ENTRIES = 200;
const STEP_BYTES = 256 * 1024 * 1024;
/** Holding the transfer: renewed when this long has passed since the last renewal. */
const RENEW_EVERY_MS = 60_000;
/** Bytes read from the bag at a time. */
const CHUNK = 1024 * 1024;
const BLOCK = 512;

/** A reply from Archivematica. */
export interface ArchivematicaReply {
  readonly status: number;
  /** The parsed JSON body, when it was JSON. */
  readonly json?: unknown;
}

/**
 * The requests to Archivematica (packages/api's transport; a fake in
 * tests). Throws an `ArchivematicaTransportError` when a request can't be
 * made or answered.
 */
export interface ArchivematicaClient {
  json(
    method: "GET" | "POST",
    url: string,
    authorization: string,
    body: unknown,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<ArchivematicaReply>;
  /**
   * A file, streamed: on a 200, each chunk is handed to `chunk` as it
   * arrives (never more than `maxBytes` in all), until `chunk` returns
   * false (the rest isn't wanted); the status either way.
   */
  download(
    url: string,
    authorization: string,
    signal: AbortSignal,
    timeoutMs: number,
    maxBytes: number,
    chunk: (bytes: Uint8Array) => boolean,
  ): Promise<ArchivematicaReply>;
}

export interface ArchivematicaPassOptions {
  /**
   * The transfer folder Archivematica reads (undefined: none can be copied):
   * the organization's own when its transfer was asked for there (S-540), else
   * the shared one, where each organization has a folder inside.
   */
  readonly dir: (transfer: {
    readonly organizationId: OrganizationId;
    readonly ownFolder: boolean;
  }) => string | undefined;
  /** The bag folder (D-547's `bags/` in the backup folder). */
  readonly bagDir: () => string | undefined;
  readonly client: ArchivematicaClient;
  readonly keyring: SecretKeyring;
  readonly signal?: AbortSignal;
  /** How long the pass may spend (default `ARCHIVEMATICA_PASS_MS`). */
  readonly budgetMs?: number;
  /** Tests only: the clock, in milliseconds. */
  readonly now?: () => number;
}

export interface ArchivematicaPassResult {
  /** Transfers looked at. */
  readonly looked: number;
  /** Transfers sent to Archivematica this pass. */
  readonly sent: number;
  /** Transfers whose files were linked this pass. */
  readonly linked: number;
  readonly failed: number;
}

/** The settings as the screens see them, and whether the server can send at all. */
export interface ArchivematicaSettingsView extends ArchivematicaSettings {
  /** The operator set a usable transfer folder. */
  readonly folderSet: boolean;
  /**
   * Another organization with Archivematica on uses the same transfer folder
   * (S-540): its Archivematica could read this one's bags, so none is sent.
   */
  readonly folderShared: boolean;
}

/** How a bag is sent (S-540). */
export interface SendBagChoices {
  /** Send it though it was sent before (Archivematica then keeps a second package). */
  readonly again?: boolean;
  /** Whether an organization has a transfer folder of its own (default: none has). */
  readonly ownFolder?: (organizationId: string) => boolean;
}

export interface ArchivematicaSettingsInput {
  readonly enabled: unknown;
  readonly dashboardUrl: unknown;
  readonly dashboardUser: unknown;
  /** A new key, or left out (undefined) to keep the saved one. */
  readonly dashboardKey?: unknown;
  readonly storageUrl: unknown;
  readonly storageUser: unknown;
  readonly storageKey?: unknown;
  readonly locationUuid: unknown;
  readonly locationPath: unknown;
  readonly processingConfig: unknown;
  readonly version: unknown;
}

/** A transfer as the screens see them. */
export interface TransferView {
  readonly id: string;
  readonly bagId: string;
  readonly bagName: string;
  readonly contents: "public" | "full";
  readonly state: Transfer["state"];
  readonly waitingForPerson: boolean;
  readonly askedAt: string;
  readonly sentAt: string | null;
  readonly transferUuid: string | null;
  readonly aipUuid: string | null;
  readonly dipUuid: string | null;
  readonly lookingForDip: boolean;
  readonly sentFiles: number | null;
  readonly linkedFiles: number | null;
  readonly finishedAt: string | null;
  readonly failure: string | null;
}

export interface ArchivematicaOperations {
  /** The settings (never a key). System managers only. */
  archivematicaSettings(
    context: unknown,
    folderSet: boolean,
    ownFolder?: SendBagChoices["ownFolder"],
  ): Promise<ServiceResult<ArchivematicaSettingsView>>;
  /**
   * Saves them when `version` is the one saved now; the keys sealed.
   * `hostAllowed` is the operator's list of hosts. System managers only.
   */
  saveArchivematicaSettings(
    context: unknown,
    input: ArchivematicaSettingsInput,
    keyring: SecretKeyring,
    hostAllowed: (url: string) => boolean,
  ): Promise<ServiceResult<ArchivematicaSettings>>;
  /**
   * Asks for a finished bag to be sent. Refused as `already_sent` when it was
   * sent before, unless `again`, and as `folder_shared` while another
   * organization's Archivematica reads the same folder (S-540). System
   * managers only.
   */
  sendBagToArchivematica(
    context: unknown,
    bagId: unknown,
    twoStep: boolean,
    choices?: SendBagChoices,
  ): Promise<ServiceResult<TransferView>>;
  /** The bags sent before, or that may have been (S-540). System managers only. */
  listBagsSentBefore(context: unknown): Promise<ServiceResult<readonly EarlierSend[]>>;
  /** The organization's transfers, newest first. System managers only. */
  listArchivematicaTransfers(context: unknown): Promise<ServiceResult<readonly TransferView[]>>;
  /** One pass of the background job (no context: it runs as `ARCHIVEMATICA_ACTOR`). */
  runArchivematica(options: ArchivematicaPassOptions): Promise<ArchivematicaPassResult>;
}

const NOT_PERMITTED = (): ServiceRefusal => ({
  ok: false,
  issues: [issue([], "not_permitted", NOT_PERMITTED_MESSAGE)],
});
const refusal = (path: string, code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue([path], code, message)],
});

function view(t: Transfer): TransferView {
  return Object.freeze({
    id: t.id,
    bagId: t.bagId,
    bagName: t.bagName,
    contents: t.contents,
    state: t.state,
    waitingForPerson: t.waitingForPerson,
    askedAt: t.askedAt,
    sentAt: t.sentAt,
    transferUuid: t.transferUuid,
    aipUuid: t.aipUuid,
    dipUuid: t.dipUuid,
    lookingForDip:
      t.state === "done" &&
      t.dipUuid === null &&
      t.dipUntil !== null &&
      Date.parse(t.dipUntil) > Date.now(),
    sentFiles: t.sentFiles,
    linkedFiles: t.linkedFiles,
    finishedAt: t.finishedAt,
    failure: t.failure,
  });
}

/**
 * The unfinished and finished transfer file's names, in the organization's
 * folder: the bag's name and the transfer's ID (a bag sent again, after a
 * transfer that failed, gets a file of its own).
 */
export function transferFileName(
  t: { readonly bagName: string; readonly id: string },
  finished: boolean,
): string {
  const name = `${t.bagName}--${t.id}.zip`;
  return finished ? name : `${name}.part`;
}

/** The path Archivematica finds the transfer file at, inside its transfer source location. */
export function transferRelativePath(
  locationPath: string,
  t: {
    readonly organizationId: string;
    readonly bagName: string;
    readonly id: string;
    /** In the organization's own folder (S-540): straight in it, nothing of others beside. */
    readonly ownFolder?: boolean;
  },
): string {
  return [locationPath, t.ownFolder === true ? "" : t.organizationId, transferFileName(t, true)]
    .filter((p) => p !== "")
    .join("/");
}

/** Stops the transfer: it fails, for this fixed reason. */
class TransferFailure extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "TransferFailure";
  }
}

/** This run no longer holds the transfer (its lease ran out and another run took it). */
class Lost extends Error {}

function writeFailure(error: unknown): TransferFailure {
  if (error instanceof TransferFailure) return error;
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return new TransferFailure(code === "ENOSPC" || code === "EDQUOT" ? "no_room" : "write_failed");
}

async function readExactly(handle: FileHandle, into: Buffer, position: number): Promise<void> {
  let done = 0;
  while (done < into.length) {
    const { bytesRead } = await handle.read(into, done, into.length - done, position + done);
    if (bytesRead === 0) throw new TransferFailure("bag_damaged");
    done += bytesRead;
  }
}

function field(block: Buffer, at: number, length: number): string {
  const raw = block.subarray(at, at + length);
  const end = raw.indexOf(0);
  return raw.subarray(0, end === -1 ? raw.length : end).toString("utf8");
}

function octal(block: Buffer, at: number, length: number): number {
  const text = field(block, at, length).trim();
  if (!/^[0-7]{1,12}$/.test(text)) throw new TransferFailure("bag_damaged");
  return parseInt(text, 8);
}

/** One entry of the bag's tar: where its bytes start, and the next entry's header. */
interface TarEntry {
  readonly path: string;
  readonly size: number;
  readonly dataAt: number;
  readonly next: number;
  readonly file: boolean;
}

/**
 * Reads the tar entry at `at` (D-286's writer: ustar headers, a pax header
 * holding only `size` for large entries); `undefined` at the archive's end.
 * Every header's checksum and magic are checked; a damaged one stops.
 */
async function tarEntryAt(
  handle: FileHandle,
  at: number,
  total: number,
): Promise<TarEntry | undefined> {
  const block = Buffer.alloc(BLOCK);
  let paxSize: number | undefined;
  for (;;) {
    if (at + BLOCK > total) throw new TransferFailure("bag_damaged");
    await readExactly(handle, block, at);
    if (block.every((b) => b === 0)) return undefined;
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : (block[i] ?? 0);
    if (octal(block, 148, 8) !== sum || field(block, 257, 6) !== "ustar") {
      throw new TransferFailure("bag_damaged");
    }
    const type = String.fromCharCode(block[156] ?? 0);
    const headerSize = octal(block, 124, 12);
    at += BLOCK;
    if (type === "x") {
      if (headerSize > 4096 || at + headerSize > total) throw new TransferFailure("bag_damaged");
      const records = Buffer.alloc(headerSize);
      await readExactly(handle, records, at);
      for (const line of records.toString("utf8").split("\n")) {
        const m = /^\d+ size=(\d{1,16})$/.exec(line);
        if (m !== null) paxSize = Number(m[1]);
        else if (line !== "") throw new TransferFailure("bag_damaged");
      }
      at += headerSize + ((BLOCK - (headerSize % BLOCK)) % BLOCK);
      continue;
    }
    const prefix = field(block, 345, 155);
    const name = field(block, 0, 100);
    const path = prefix === "" ? name : `${prefix}/${name}`;
    const size = paxSize ?? headerSize;
    if (!Number.isSafeInteger(size) || at + size > total) throw new TransferFailure("bag_damaged");
    if (path.startsWith("/") || path.split("/").some((s) => s === ".." || s === "")) {
      // A directory entry ends in "/": only its last segment may be empty.
      if (!(type === "5" && /^[^/].*\/$/.test(path) && !path.split("/").includes(".."))) {
        throw new TransferFailure("bag_damaged");
      }
    }
    if (type !== "0" && type !== "\0" && type !== "5") throw new TransferFailure("bag_damaged");
    return {
      path,
      size,
      dataAt: at,
      next: at + size + ((BLOCK - (size % BLOCK)) % BLOCK),
      file: type !== "5",
    };
  }
}

const PAYLOAD =
  /^oculus-bag-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}\/data\/(([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/files\/[A-Za-z0-9_][A-Za-z0-9._-]{0,127})$/;

export function archivematicaOperations(db: Database, run: Runner): ArchivematicaOperations {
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

  interface Place {
    readonly organizationId: OrganizationId;
    readonly ownFolder: boolean;
  }

  /**
   * Where the organization's transfer files go: its own folder as it is
   * (S-540; the operator made it), or its folder in the shared one, made when
   * missing; never a link.
   */
  async function orgFolder(dir: string, t: Place): Promise<string> {
    const path = t.ownFolder ? dir : join(dir, t.organizationId);
    if (!t.ownFolder) {
      try {
        await mkdir(path, { mode: 0o750 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw writeFailure(error);
      }
    }
    const stat = await lstat(path).catch(() => undefined);
    if (stat === undefined || stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new TransferFailure("folder_unusable");
    }
    return path;
  }

  /** Deletes a file; whether it is gone (also when it never was there). */
  async function removed(path: string): Promise<boolean> {
    return unlink(path).then(
      () => true,
      (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT",
    );
  }

  /** Deletes the transfer's file (finished or not) from the transfer folder; whether it is gone. */
  async function removeTransferFile(
    dir: string,
    t: Place & { bagName: string; id: string },
  ): Promise<boolean> {
    const folder = t.ownFolder ? dir : join(dir, t.organizationId);
    const part = await removed(join(folder, transferFileName(t, false)));
    const whole = await removed(join(folder, transferFileName(t, true)));
    return part && whole;
  }

  /**
   * Deletes a finished transfer's file and records that it is gone. One that
   * can't be deleted now is not: it may hold staff data, so a later pass
   * tries again.
   */
  async function removeAndMark(
    dir: string | undefined,
    t: Place & { id: string; bagName: string },
  ): Promise<void> {
    // Without the folder now (a passing problem), nothing is marked: the
    // next pass tries again.
    if (dir === undefined) return;
    if (!(await removeTransferFile(dir, t))) return;
    await markTransferFileRemoved(db, t.organizationId, t.id);
  }

  /**
   * Whether another organization with Archivematica on would use the same
   * transfer folder (S-540): neither has one of its own.
   */
  async function folderShared(
    tx: Queryable,
    organizationId: OrganizationId,
    ownFolder: (organizationId: string) => boolean,
  ): Promise<boolean> {
    if (ownFolder(organizationId)) return false;
    return (await organizationsWithArchivematica(tx)).some(
      (other) => other !== organizationId && !ownFolder(other),
    );
  }

  /** What one step of the pass decided. */
  type Next =
    | { readonly kind: "again" } // go on with the next state in this claim
    | { readonly kind: "later"; readonly seconds: number; readonly progressed: boolean }
    | { readonly kind: "fail"; readonly code: string }
    | { readonly kind: "finished" };

  return {
    async archivematicaSettings(context, folderSet, ownFolder = () => false) {
      return managed("archivematicaSettings", context, async (tx, who) => ({
        ok: true,
        value: Object.freeze({
          ...(await readArchivematicaSettings(tx, who.organizationId)),
          folderSet,
          folderShared: await folderShared(tx, who.organizationId, ownFolder),
        }),
      }));
    },

    async saveArchivematicaSettings(context, input, keyring, hostAllowed) {
      return managed("saveArchivematicaSettings", context, async (tx, who) => {
        const problems: { path: string; code: string; message: string }[] = [];
        const need = (ok: boolean, path: string, code: string, message: string): void => {
          if (!ok) problems.push({ path, code, message });
        };
        need(
          typeof input.enabled === "boolean",
          "enabled",
          "invalid_value",
          "enabled is true or false.",
        );
        const dashboardUrl = archivematicaBase(input.dashboardUrl);
        const storageUrl = archivematicaBase(input.storageUrl);
        need(
          dashboardUrl !== undefined,
          "dashboardUrl",
          "invalid_url",
          "The Dashboard's address starts with https:// and has no user, password, query or fragment.",
        );
        need(
          storageUrl !== undefined,
          "storageUrl",
          "invalid_url",
          "The Storage Service's address starts with https:// and has no user, password, query or fragment.",
        );
        if (dashboardUrl !== undefined) {
          need(
            hostAllowed(dashboardUrl),
            "dashboardUrl",
            "host_not_allowed",
            "This server doesn't allow that host: its operator lists it in OCULUS_ARCHIVEMATICA_HOSTS.",
          );
        }
        if (storageUrl !== undefined) {
          need(
            hostAllowed(storageUrl),
            "storageUrl",
            "host_not_allowed",
            "This server doesn't allow that host: its operator lists it in OCULUS_ARCHIVEMATICA_HOSTS.",
          );
        }
        need(
          isArchivematicaUser(input.dashboardUser),
          "dashboardUser",
          "invalid_value",
          "The Dashboard user name is 1 to 150 letters, digits or @.+_-.",
        );
        need(
          isArchivematicaUser(input.storageUser),
          "storageUser",
          "invalid_value",
          "The Storage Service user name is 1 to 150 letters, digits or @.+_-.",
        );
        need(
          input.dashboardKey === undefined || isArchivematicaKey(input.dashboardKey),
          "dashboardKey",
          "invalid_value",
          "The Dashboard's API key is 8 to 256 letters, digits or ._-.",
        );
        need(
          input.storageKey === undefined || isArchivematicaKey(input.storageKey),
          "storageKey",
          "invalid_value",
          "The Storage Service's API key is 8 to 256 letters, digits or ._-.",
        );
        need(
          isArchivematicaUuid(input.locationUuid),
          "locationUuid",
          "invalid_value",
          "The transfer source location is its UUID, as the Storage Service shows it.",
        );
        need(
          isLocationPath(input.locationPath),
          "locationPath",
          "invalid_value",
          "The folder's path in the location is plain folder names joined by /, or empty.",
        );
        need(
          isProcessingConfig(input.processingConfig),
          "processingConfig",
          "invalid_value",
          "The processing configuration's name is 1 to 64 letters, digits, _ or -.",
        );
        const version = input.version;
        need(
          typeof version === "number" && Number.isInteger(version) && version >= 0,
          "version",
          "invalid_value",
          "version is the version saved now.",
        );
        if (problems.length > 0 || dashboardUrl === undefined || storageUrl === undefined) {
          return { ok: false, issues: problems.map((p) => issue([p.path], p.code, p.message)) };
        }
        // A saved key never follows a changed address: it is entered again.
        const before = await readArchivematicaSettings(tx, who.organizationId);
        if (before.version > 0) {
          const missing: { path: string; message: string }[] = [];
          if (dashboardUrl !== before.dashboardUrl && input.dashboardKey === undefined) {
            missing.push({
              path: "dashboardKey",
              message: "Enter the Dashboard's key again for its new address.",
            });
          }
          if (storageUrl !== before.storageUrl && input.storageKey === undefined) {
            missing.push({
              path: "storageKey",
              message: "Enter the Storage Service's key again for its new address.",
            });
          }
          if (missing.length > 0) {
            return {
              ok: false,
              issues: missing.map((p) => issue([p.path], "required", p.message)),
            };
          }
        }
        const seal = (value: unknown, which: "dashboard" | "storage") =>
          typeof value === "string"
            ? {
                sealed: sealSecret(
                  keyring,
                  Buffer.from(value, "utf8"),
                  archivematicaKeyContext(who.organizationId, which),
                ),
                hint: keyHint(value),
              }
            : null;
        const saved = await writeArchivematicaSettings(
          tx,
          who.organizationId,
          {
            enabled: input.enabled as boolean,
            dashboardUrl,
            dashboardUser: input.dashboardUser as string,
            dashboardKey: seal(input.dashboardKey, "dashboard"),
            storageUrl,
            storageUser: input.storageUser as string,
            storageKey: seal(input.storageKey, "storage"),
            locationUuid: input.locationUuid as string,
            locationPath: input.locationPath as string,
            processingConfig: input.processingConfig as string,
          },
          version as number,
          who.actor,
        );
        if (saved === "conflict") {
          return refusal("version", "conflict", "The settings were changed since you opened them.");
        }
        if (saved === "key_required") {
          return refusal("dashboardKey", "required", "Both API keys are needed the first time.");
        }
        return { ok: true, value: saved };
      });
    },

    async sendBagToArchivematica(context, bagId, twoStep, choices = {}) {
      return managed("sendBagToArchivematica", context, async (tx, who) => {
        const settings = await readArchivematicaSettings(tx, who.organizationId);
        if (!settings.enabled) {
          return refusal("", "archivematica_off", "Archivematica isn't set up and turned on.");
        }
        const bag =
          typeof bagId === "string" ? await readBag(tx, who.organizationId, bagId) : undefined;
        if (bag === undefined) return refusal("bagId", "unknown_bag", "There is no such bag.");
        if (bag.state !== "done") {
          return refusal("bagId", "bag_not_ready", "Only a finished bag can be sent.");
        }
        // A full bag holds staff data: only while full bags are on, and
        // only by someone with a two-step method in use (as its download).
        if (bag.contents === "full") {
          if (!(await fullBagsOn(tx, who.organizationId))) {
            return refusal("bagId", "full_bags_off", "Full bags are turned off.");
          }
          if (!twoStep) {
            return refusal(
              "bagId",
              "two_step_required",
              "Sending a full bag needs a two-step method in use.",
            );
          }
        }
        const ownFolder = choices.ownFolder ?? (() => false);
        if (await folderShared(tx, who.organizationId, ownFolder)) {
          return refusal(
            "",
            "folder_shared",
            "Another organization's Archivematica reads the same transfer folder, so it could read this organization's bags. The server's operator gives each organization its own.",
          );
        }
        // Archivematica would keep a second package of the same bag.
        if (choices.again !== true) {
          const [earlier] = await earlierSends(tx, who.organizationId, bag.id);
          if (earlier !== undefined) {
            return refusal(
              "again",
              "already_sent",
              "This bag was sent before: Archivematica would keep a second package of it. Confirm to send it again.",
            );
          }
        }
        const id = randomUUID();
        const asked = await askForTransfer(tx, {
          organizationId: who.organizationId,
          id,
          bagId: bag.id,
          bagName: bag.name,
          contents: bag.contents,
          askedBy: who.actor,
          ownFolder: ownFolder(who.organizationId),
        });
        if (asked === "busy") {
          return refusal(
            "",
            "transfer_in_progress",
            "A bag is being sent already; send another once it is finished.",
          );
        }
        return { ok: true, value: view(asked) };
      });
    },

    async listBagsSentBefore(context) {
      return managed("listBagsSentBefore", context, async (tx, who) => ({
        ok: true,
        value: await earlierSends(tx, who.organizationId),
      }));
    },

    async listArchivematicaTransfers(context) {
      return managed("listArchivematicaTransfers", context, async (tx, who) => ({
        ok: true,
        value: Object.freeze((await listTransfers(tx, who.organizationId)).map(view)),
      }));
    },

    async runArchivematica(options) {
      const clock = options.now ?? Date.now;
      const started = clock();
      const budget = options.budgetMs ?? ARCHIVEMATICA_PASS_MS;
      const left = (): number => budget - (clock() - started);
      const signal = options.signal ?? new AbortController().signal;
      const aborted = (): boolean => signal.aborted;
      let looked = 0;
      let sent = 0;
      let linked = 0;
      let failed = 0;
      if (!(await transferWorkWaiting(db))) return { looked, sent, linked, failed };
      const seen: string[] = [];

      /** A request's time limit: fixed, not what is left of the pass (it may run over by this much). */
      const timeout = (): number => REQUEST_MS;

      /** Copies the bag into the transfer file until it is done or time runs out. */
      async function copy(t: Transfer, dir: string): Promise<Next> {
        const bagDir = options.bagDir();
        const bag = await readBag(db, t.organizationId, t.bagId);
        if (bag?.state !== "done" || bag.bytes === null || bagDir === undefined) {
          return { kind: "fail", code: "bag_gone" };
        }
        const folder = await orgFolder(dir, t);
        const tar = await open(
          join(bagDir, `${bag.name}.tar`),
          fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW,
        ).catch(() => undefined);
        if (tar === undefined) return { kind: "fail", code: "bag_gone" };
        let zip: FileHandle | undefined;
        try {
          const tarStat = await tar.stat();
          if (!tarStat.isFile() || tarStat.size !== bag.bytes)
            return { kind: "fail", code: "bag_gone" };
          const partPath = join(folder, transferFileName(t, false));
          const zipPath = join(folder, transferFileName(t, true));
          // Still held before anything is renamed or cut back (a run whose
          // lease ran out never does).
          if (!(await renewTransferLease(db, t))) throw new Lost();
          // A run killed after it renamed the finished file but before it
          // recorded that: the file goes back to being unfinished, and the
          // central directory is written again from what was committed.
          const partThere = await lstat(partPath).catch(() => undefined);
          const zipThere = await lstat(zipPath).catch(() => undefined);
          if (partThere === undefined && zipThere?.isFile() === true) {
            await rename(zipPath, partPath).catch((error: unknown) => {
              throw writeFailure(error);
            });
          }
          zip = await open(
            partPath,
            fsConstants.O_RDWR | fsConstants.O_CREAT | fsConstants.O_NOFOLLOW,
            0o640,
          ).catch((error: unknown) => {
            throw writeFailure(error);
          });
          const zipStat = await zip.stat();
          if (!zipStat.isFile() || zipStat.nlink !== 1)
            return { kind: "fail", code: "write_failed" };
          if (zipStat.size < t.zipBytes) return { kind: "fail", code: "file_lost" };
          if (zipStat.size > t.zipBytes) await zip.truncate(t.zipBytes);
          const out = zip;
          let zipAt = t.zipBytes;
          let tarAt = t.tarOffset;
          let position = t.entries;
          let renewedAt = clock();
          const held = async (): Promise<void> => {
            if (clock() - renewedAt < RENEW_EVERY_MS) return;
            if (!(await renewTransferLease(db, t))) throw new Lost();
            renewedAt = clock();
          };
          const put = async (bytes: Uint8Array): Promise<void> => {
            await held();
            let done = 0;
            try {
              while (done < bytes.length) {
                const { bytesWritten } = await out.write(bytes, done, bytes.length - done, zipAt);
                if (bytesWritten <= 0) throw new TransferFailure("write_failed");
                done += bytesWritten;
                zipAt += bytesWritten;
              }
            } catch (error) {
              throw writeFailure(error);
            }
          };
          // Every entry carries the time the bag was asked to be sent, whichever run wrote it.
          const at = new Date(t.askedAt);
          let step: TransferFileRow[] = [];
          let stepBytes = 0;
          let committedSomething = false;
          const commit = async (): Promise<void> => {
            try {
              await out.sync();
            } catch (error) {
              throw writeFailure(error);
            }
            if (
              !(await commitTransferStep(db, t, { tarOffset: tarAt, zipBytes: zipAt, files: step }))
            ) {
              throw new Lost();
            }
            committedSomething = true;
            step = [];
            stepBytes = 0;
          };
          for (;;) {
            const entry = await tarEntryAt(tar, tarAt, tarStat.size);
            if (entry === undefined) break;
            if (!entry.file) {
              tarAt = entry.next;
              continue;
            }
            if (
              Buffer.byteLength(entry.path, "utf8") > MAX_ZIP_NAME_BYTES ||
              entry.path.length > 300
            ) {
              throw new TransferFailure("bag_damaged");
            }
            const free = await statfs(folder).catch(() => undefined);
            if (free !== undefined && free.bavail * free.bsize < entry.size + SPARE_BYTES) {
              throw new TransferFailure("no_room");
            }
            const payload = PAYLOAD.exec(entry.path);
            const offset = zipAt;
            await put(zipLocalHeader(entry.path, at));
            let crc = 0;
            const sha = payload === null ? undefined : createHash("sha256");
            const buffer = Buffer.alloc(Math.min(CHUNK, Math.max(1, entry.size)));
            let done = 0;
            while (done < entry.size) {
              const want = Math.min(buffer.length, entry.size - done);
              const slice = buffer.subarray(0, want);
              await readExactly(tar, slice, entry.dataAt + done);
              crc = crc32(slice, crc);
              sha?.update(slice);
              await put(slice);
              done += want;
            }
            await put(zipDataDescriptor(crc, entry.size));
            position++;
            step.push({
              position,
              name: entry.path,
              offset,
              size: entry.size,
              crc32: crc >>> 0,
              payload:
                payload === null || sha === undefined
                  ? null
                  : {
                      path: payload[1] ?? "",
                      recordId: (payload[2] ?? "") as RecordId,
                      sha256: sha.digest("hex"),
                    },
            });
            stepBytes += entry.size;
            tarAt = entry.next;
            if (step.length >= STEP_ENTRIES || stepBytes >= STEP_BYTES) await commit();
            if (left() < MIN_LEFT_MS || signal.aborted) {
              if (step.length > 0) await commit();
              return { kind: "later", seconds: 0, progressed: committedSomething };
            }
          }
          if (step.length > 0) await commit();
          // The central directory, from the committed entries, and the end.
          const directoryAt = zipAt;
          let count = 0;
          let after = 0;
          for (;;) {
            const page = await transferFilePage(db, t, after);
            if (page.length === 0) break;
            const parts = page.map((f) =>
              zipCentralRecord(
                { name: f.name, offset: f.offset, size: f.size, crc32: f.crc32 },
                at,
              ),
            );
            await put(Buffer.concat(parts));
            count += page.length;
            after = page[page.length - 1]?.position ?? after;
          }
          await put(zipEnd(count, directoryAt, zipAt - directoryAt));
          try {
            await out.sync();
          } catch (error) {
            throw writeFailure(error);
          }
          const sentFiles = (await sentPayloadFiles(db, t)).length;
          if (!(await renewTransferLease(db, t))) throw new Lost();
          await rename(partPath, zipPath).catch((error: unknown) => {
            throw writeFailure(error);
          });
          if (!(await finishTransferFile(db, t, zipAt, sentFiles))) throw new Lost();
          // Sent by the next run, with its whole time ahead of it.
          return { kind: "later", seconds: 0, progressed: true };
        } finally {
          await zip?.close().catch(() => undefined);
          await tar.close().catch(() => undefined);
        }
      }

      /** What a refused or failed answer means, as a failure code. */
      const refusedCode = (status: number): string =>
        status === 401 || status === 403
          ? "key_refused"
          : status === 404
            ? "not_found"
            : status >= 500
              ? "archivematica_error"
              : "refused";

      async function send(t: Transfer, c: ArchivematicaConnection, auth: string): Promise<Next> {
        if (t.sendTriedAt !== null) return { kind: "fail", code: "send_unknown" };
        if (!(await markSendTried(db, t))) throw new Lost();
        const request = packageRequest({
          base: c.dashboardUrl,
          name: t.bagName,
          locationUuid: c.locationUuid,
          relativePath: transferRelativePath(c.locationPath, t),
          processingConfig: c.processingConfig,
          accession: `oculus:bag:${t.bagId}`,
        });
        let reply: ArchivematicaReply;
        try {
          reply = await options.client.json(
            "POST",
            request.url,
            auth,
            request.body,
            signal,
            timeout(),
          );
        } catch (error) {
          if (
            error instanceof ArchivematicaTransportError &&
            (error.code === "not_connected" || error.code === "not_allowed")
          ) {
            // It never reached Archivematica: try again next run.
            await clearSendTried(db, t);
            return { kind: "later", seconds: POLL_SECONDS, progressed: false };
          }
          return { kind: "fail", code: "send_unknown" };
        }
        if (reply.status === 200 || reply.status === 201 || reply.status === 202) {
          const id = (reply.json as { id?: unknown } | undefined)?.id;
          if (!isArchivematicaUuid(id)) return { kind: "fail", code: "send_unknown" };
          if (!(await markSent(db, t, id))) throw new Lost();
          sent++;
          return { kind: "later", seconds: POLL_SECONDS, progressed: true };
        }
        return {
          kind: "fail",
          code: reply.status >= 500 ? "send_unknown" : refusedCode(reply.status),
        };
      }

      /** Asks how a transfer or ingest is going. */
      async function follow(
        t: Transfer,
        c: ArchivematicaConnection,
        auth: string,
        unit: "transfer" | "ingest",
      ): Promise<Next> {
        const uuid = unit === "transfer" ? t.transferUuid : t.aipUuid;
        if (uuid === null) return { kind: "fail", code: "send_unknown" };
        const sentAt = t.sentAt === null ? clock() : Date.parse(t.sentAt);
        const tooLong = clock() - sentAt > MAX_PROCESSING_MS;
        let reply: ArchivematicaReply;
        try {
          reply = await options.client.json(
            "GET",
            unitStatusUrl(c.dashboardUrl, unit, uuid),
            auth,
            undefined,
            signal,
            timeout(),
          );
        } catch {
          return tooLong
            ? { kind: "fail", code: "timed_out" }
            : { kind: "later", seconds: POLL_SECONDS, progressed: false };
        }
        if (reply.status === 401 || reply.status === 403)
          return { kind: "fail", code: "key_refused" };
        // Shortly after a start, the unit may not be known yet.
        if (reply.status === 400 || reply.status === 404) {
          return tooLong
            ? { kind: "fail", code: `${unit}_not_found` }
            : { kind: "later", seconds: POLL_SECONDS, progressed: true };
        }
        if (reply.status !== 200) {
          return tooLong
            ? { kind: "fail", code: "timed_out" }
            : { kind: "later", seconds: POLL_SECONDS, progressed: false };
        }
        const status = readUnitStatus(reply.json);
        // A page that isn't Archivematica's own (a proxy's, while it is being
        // looked after) is a missed answer, not its end.
        if (status === undefined) {
          return tooLong
            ? { kind: "fail", code: "unexpected_reply" }
            : { kind: "later", seconds: POLL_SECONDS, progressed: false };
        }
        if (status.state === "failed") return { kind: "fail", code: `${unit}_failed` };
        if (status.state === "rejected") return { kind: "fail", code: `${unit}_rejected` };
        if (status.state === "complete") {
          if (unit === "transfer") {
            if (status.backlog) return { kind: "fail", code: "in_backlog" };
            if (status.sipUuid === null) {
              return tooLong
                ? { kind: "fail", code: "timed_out" }
                : { kind: "later", seconds: POLL_SECONDS, progressed: true };
            }
            if (!(await markIngesting(db, t, status.sipUuid))) throw new Lost();
            return { kind: "later", seconds: POLL_SECONDS, progressed: true };
          }
          if (!(await markLinking(db, t))) throw new Lost();
          return { kind: "again" };
        }
        const waiting = status.state === "waiting_for_person";
        if (waiting !== t.waitingForPerson) await markWaitingForPerson(db, t, waiting);
        if (tooLong) return { kind: "fail", code: "timed_out" };
        return { kind: "later", seconds: POLL_SECONDS, progressed: true };
      }

      /** The DIP related to the AIP, if the Storage Service has one stored. */
      async function dipOf(
        c: ArchivematicaConnection,
        auth: string,
        related: readonly string[],
      ): Promise<string | null> {
        for (const uuid of related.slice(0, 5)) {
          const reply = await options.client.json(
            "GET",
            storedPackageUrl(c.storageUrl, uuid),
            auth,
            undefined,
            signal,
            timeout(),
          );
          if (reply.status !== 200) continue;
          const pkg = readStoredPackage(reply.json);
          if (pkg?.type === "DIP" && pkg.uuid === uuid && pkg.status === "UPLOADED") return uuid;
        }
        return null;
      }

      async function link(t: Transfer, c: ArchivematicaConnection, auth: string): Promise<Next> {
        const aip = t.aipUuid;
        if (aip === null) return { kind: "fail", code: "send_unknown" };
        const storedAt = t.storedAt === null ? clock() : Date.parse(t.storedAt);
        const tooLong = clock() - storedAt > MAX_STORING_MS;
        const wait: Next = tooLong
          ? { kind: "fail", code: "aip_not_found" }
          : { kind: "later", seconds: POLL_SECONDS, progressed: true };
        let reply: ArchivematicaReply;
        try {
          reply = await options.client.json(
            "GET",
            storedPackageUrl(c.storageUrl, aip),
            auth,
            undefined,
            signal,
            timeout(),
          );
        } catch {
          return tooLong ? wait : { kind: "later", seconds: POLL_SECONDS, progressed: false };
        }
        if (reply.status === 401 || reply.status === 403)
          return { kind: "fail", code: "key_refused" };
        if (reply.status === 404) return wait;
        if (reply.status !== 200) {
          return tooLong ? wait : { kind: "later", seconds: POLL_SECONDS, progressed: false };
        }
        const pkg = readStoredPackage(reply.json);
        if (pkg?.uuid !== aip) {
          return tooLong
            ? { kind: "fail", code: "unexpected_reply" }
            : { kind: "later", seconds: POLL_SECONDS, progressed: false };
        }
        if (pkg.type !== "AIP") return { kind: "fail", code: "not_an_aip" };
        if (pkg.status !== "UPLOADED") return wait;
        const metsPath = aipMetsPath(pkg.currentPath, aip);
        if (metsPath === undefined) return { kind: "fail", code: "mets_not_found" };
        // Only what was sent is kept while the METS is read.
        const sentFiles = await sentPayloadFiles(db, t);
        const sentPaths = new Set(sentFiles.map((f) => f.path));
        const sentSums = new Set(sentFiles.map((f) => f.sha256));
        const reader = new MetsReader(
          (f) =>
            (f.payloadPath !== null && sentPaths.has(f.payloadPath)) ||
            (f.sha256 !== null && sentSums.has(f.sha256)),
        );
        // The download may take minutes: the lease is renewed first.
        if (!(await renewTransferLease(db, t))) throw new Lost();
        let mets: ArchivematicaReply;
        try {
          mets = await options.client.download(
            extractFileUrl(c.storageUrl, aip, metsPath),
            auth,
            signal,
            METS_MS,
            MAX_METS_BYTES,
            (bytes) => {
              reader.write(bytes);
              return !reader.failed;
            },
          );
        } catch (error) {
          if (error instanceof ArchivematicaTransportError && error.code === "too_large") {
            return { kind: "fail", code: "mets_too_large" };
          }
          return tooLong ? wait : { kind: "later", seconds: POLL_SECONDS, progressed: false };
        }
        // 202: the Storage Service is still unpacking it.
        if (mets.status === 202) return wait;
        if (mets.status === 404) return { kind: "fail", code: "mets_not_found" };
        if (mets.status !== 200) {
          return tooLong ? wait : { kind: "later", seconds: POLL_SECONDS, progressed: false };
        }
        const read = reader.end();
        if (!read.ok) return { kind: "fail", code: "mets_unreadable" };
        const preserved = read.files;
        const matched = matchPreserved(
          sentFiles.map((s) => ({ payloadPath: s.path, sha256: s.sha256 })),
          preserved,
        );
        const byPath = new Map(sentFiles.map((s) => [s.path, s]));
        const links = matched.flatMap((m) => {
          const s = byPath.get(m.sent.payloadPath);
          return s === undefined
            ? []
            : [{ recordId: s.recordId, sha256: s.sha256, fileUuid: m.uuid }];
        });
        const dip = await dipOf(c, auth, pkg.related).catch(() => null);
        if (!(await renewTransferLease(db, t))) throw new Lost();
        if (!(await finishLinked(db, t, links, dip, DIP_DAYS))) throw new Lost();
        linked++;
        await removeAndMark(options.dir(t), t);
        return { kind: "finished" };
      }

      async function watchDip(
        t: Transfer,
        c: ArchivematicaConnection,
        auth: string,
      ): Promise<Next> {
        const aip = t.aipUuid;
        if (aip === null || t.dipUntil === null || Date.parse(t.dipUntil) < clock()) {
          await stopDipWatch(db, t);
          return { kind: "finished" };
        }
        let reply: ArchivematicaReply;
        try {
          reply = await options.client.json(
            "GET",
            storedPackageUrl(c.storageUrl, aip),
            auth,
            undefined,
            signal,
            timeout(),
          );
        } catch {
          return { kind: "later", seconds: DIP_POLL_SECONDS, progressed: true };
        }
        const pkg = reply.status === 200 ? readStoredPackage(reply.json) : undefined;
        if (pkg?.uuid === aip) {
          const dip = await dipOf(c, auth, pkg.related).catch(() => null);
          if (dip !== null) {
            if (!(await setTransferDip(db, t, dip))) throw new Lost();
            return { kind: "finished" };
          }
        }
        return { kind: "later", seconds: DIP_POLL_SECONDS, progressed: true };
      }

      while (left() >= MIN_LEFT_MS && !signal.aborted) {
        const claimed = await claimTransfer(db, seen);
        if (claimed === undefined) break;
        let t = claimed;
        seen.push(t.id);
        looked++;
        let next: Next;
        // After the send, only Archivematica's own time limits end a
        // transfer: a few missed answers (an outage) never do.
        const sentAtClaim = t.state !== "copying" && t.state !== "sending";
        const outOfTime = (): boolean =>
          clock() - Date.parse(t.sentAt ?? t.askedAt) > MAX_PROCESSING_MS + MAX_STORING_MS;
        try {
          // Runs killed before they could say anything count as well (one
          // large file, a host that stops a long run): without this it would
          // start again for ever, and no other bag could be sent.
          if (t.attempts > MAX_ATTEMPTS && t.state !== "done" && (!sentAtClaim || outOfTime())) {
            throw new TransferFailure(
              sentAtClaim
                ? "timed_out"
                : t.state === "copying"
                  ? "no_progress"
                  : t.sendTriedAt === null
                    ? "unreachable"
                    : "send_unknown",
            );
          }
          // Full bags turned off since it was asked for: not sent, as none is made.
          if (
            !sentAtClaim &&
            t.sendTriedAt === null &&
            t.contents === "full" &&
            !(await fullBagsOn(db, t.organizationId))
          ) {
            throw new TransferFailure("full_bags_off");
          }
          const c = await readArchivematicaConnection(db, t.organizationId);
          if (c?.enabled !== true) {
            if (t.state === "done") {
              await stopDipWatch(db, t);
              next = { kind: "finished" };
            } else {
              next = { kind: "fail", code: "archivematica_off" };
            }
          } else {
            const dashboardKey = openSecret(
              options.keyring,
              c.dashboardKeySealed,
              archivematicaKeyContext(t.organizationId, "dashboard"),
            );
            const storageKey = openSecret(
              options.keyring,
              c.storageKeySealed,
              archivematicaKeyContext(t.organizationId, "storage"),
            );
            if (dashboardKey === undefined || storageKey === undefined) {
              next = { kind: "fail", code: "keys_unreadable" };
            } else {
              const dashboardAuth = archivematicaAuthorization(
                c.dashboardUser,
                dashboardKey.toString("utf8"),
              );
              const storageAuth = archivematicaAuthorization(
                c.storageUser,
                storageKey.toString("utf8"),
              );
              for (;;) {
                if (t.state === "copying") {
                  const dir = options.dir(t);
                  next =
                    dir === undefined
                      ? { kind: "fail", code: "folder_unusable" }
                      : await copy(t, dir);
                } else if (t.state === "sending") {
                  next = await send(t, c, dashboardAuth);
                } else if (t.state === "transferring") {
                  next = await follow(t, c, dashboardAuth, "transfer");
                } else if (t.state === "ingesting") {
                  next = await follow(t, c, dashboardAuth, "ingest");
                } else if (t.state === "linking") {
                  next = await link(t, c, storageAuth);
                } else if (t.state === "done") {
                  next = await watchDip(t, c, storageAuth);
                } else {
                  next = { kind: "finished" };
                }
                if (next.kind !== "again" || left() < MIN_LEFT_MS || aborted()) break;
                const again = await claimFresh(t);
                if (again === undefined) throw new Lost();
                t = again;
              }
              if (next.kind === "again") next = { kind: "later", seconds: 0, progressed: true };
            }
          }
        } catch (error) {
          if (error instanceof Lost) continue;
          next =
            error instanceof TransferFailure
              ? { kind: "fail", code: error.code }
              : { kind: "later", seconds: 60, progressed: false };
        }
        const sentAlready = t.state !== "copying" && t.state !== "sending";
        if (sentAlready && t.state !== "done") {
          // Archivematica may be working on it: turning the connection off
          // for a while, or keys that can't be opened (a rotated secret key),
          // wait, and so does an unexpected error, until the time limit.
          const tooLong = outOfTime();
          const passing =
            next.kind === "fail" &&
            (next.code === "archivematica_off" || next.code === "keys_unreadable");
          const stuck = next.kind === "later" && !next.progressed;
          if ((passing || stuck) && tooLong) next = { kind: "fail", code: "timed_out" };
          else if (passing) next = { kind: "later", seconds: POLL_SECONDS, progressed: false };
        }
        if (
          next.kind === "later" &&
          !next.progressed &&
          !sentAlready &&
          t.attempts >= MAX_ATTEMPTS
        ) {
          next = { kind: "fail", code: t.state === "copying" ? "no_progress" : "unreachable" };
        }
        if (next.kind === "fail" && t.state === "done") {
          // A finished transfer can't fail: it stops looking for its DIP.
          await stopDipWatch(db, t);
          next = { kind: "finished" };
        }
        if (next.kind === "fail") {
          const triedToSend = t.state !== "copying";
          if (await failTransfer(db, t, next.code)) {
            failed++;
            // Before any send its file goes at once; after one, it is kept
            // 14 days (Archivematica may still be copying it).
            if (!triedToSend) await removeAndMark(options.dir(t), t);
          }
        } else if (next.kind === "later") {
          await releaseTransfer(db, t, next.seconds, next.progressed);
        } else {
          await releaseTransfer(db, t, POLL_SECONDS, true);
        }
      }
      // Transfer files no transfer needs any longer.
      if (left() >= MIN_LEFT_MS && !aborted()) {
        for (const gone of await transferFilesToRemove(db)) {
          await removeAndMark(options.dir(gone), gone);
        }
      }
      return { looked, sent, linked, failed };

      /** The transfer as stored now, still held by this run (its token kept). */
      async function claimFresh(t: Transfer): Promise<Transfer | undefined> {
        const fresh = await readTransfer(db, t.organizationId, t.id);
        if (fresh?.leaseToken !== t.leaseToken) return undefined;
        return fresh;
      }
    },
  };
}
