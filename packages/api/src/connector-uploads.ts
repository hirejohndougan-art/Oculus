/**
 * Uploads through the Claude connector (T-128d, D-244), so Claude can add
 * files with nothing done by the person in a browser:
 *
 * - **`upload_from_url`**: Oculus downloads a file from a public web address
 *   (public-download.ts: public addresses only, checked again at every
 *   redirect) and attaches it to a digital asset.
 * - **`make_upload_address`**: a short-lived address (`UPLOAD_ADDRESS_SECONDS`)
 *   for one asset, to which a program (curl on the person's computer, run by
 *   Claude through the desktop app) sends a file's bytes. The address holds a
 *   sealed token (db `sealConnectorUploadAddress`, under the server's key and
 *   bound to the connection named beside it): the asset, the asset's version
 *   and when it ends. No table: nothing to migrate, and it can't be guessed,
 *   changed or moved to another connection.
 *
 * Both are `change` tools: offered at the connection's `build` and `full`
 * access, never `read`. Both act as Claude for the person (the connector's
 * context), so every rule of attaching a file holds exactly as in the admin:
 * the person's permission on the asset, their Claude level, the asset's
 * version, the organization's total, the scanner's size limit, virus
 * scanning and the approval step. The connection is checked again
 * (`liveConnectorGrant`) when the bytes have arrived and before they are
 * attached: one ended meanwhile (disconnected, the person signed out
 * everywhere or was disabled, the connector switched off) attaches nothing.
 * The upload address answers `404 not_found` for anything wrong with the
 * token, the same as for an address that never existed. Every use is in the
 * Claude action log.
 */
import { cleanFileName, isClaimedMediaType, isRecordId, type RecordId } from "@oculus/core";
import {
  liveConnectorGrant,
  openConnectorUploadAddress,
  sealConnectorUploadAddress,
  type ConnectorCaller,
  type Queryable,
  type SecretKeyring,
} from "@oculus/db";
import type { FileStore, RecordService, ServiceContext } from "@oculus/service";
import { outcome, type AssistantTool, type ToolOutcome } from "./assistant-tools.js";
import { DownloadError, startDownload, type RawGet } from "./public-download.js";

/** How long an upload address works. */
export const UPLOAD_ADDRESS_SECONDS = 30 * 60;
/** The longest a server-side download may take, start to end. */
export const DOWNLOAD_TOTAL_MS = 20 * 60_000;
/** The path of the upload address (under the admin's `/api`). */
export const UPLOAD_ADDRESS_PATH = "/api/mcp/uploads";
const UNNAMED = "untitled";

export interface ConnectorUploadDeps {
  readonly db: Queryable;
  readonly files?: FileStore;
  readonly keyring?: SecretKeyring;
  /** The admin's origin, for the address handed out. */
  readonly adminOrigin?: string;
  readonly clock?: () => number;
  /** The download's transport (tests); the real one checks every address. */
  readonly get?: RawGet;
}

/** What an upload address holds. */
export interface UploadAddress {
  readonly grantId: string;
  readonly recordId: RecordId;
  readonly version: number;
  /** When it stops working, in ms since the epoch. */
  readonly expiresAt: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The sealed part: the asset (16 bytes), its version (4) and the end in seconds (4). */
const BODY_BYTES = 24;

const uuidBytes = (id: string): Buffer => Buffer.from(id.replaceAll("-", ""), "hex");
const uuidText = (bytes: Buffer): string => {
  const h = bytes.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

/**
 * The address's two path parts: the connection, in the clear, and the
 * sealed rest, bound to it (each within the router's 100 characters).
 */
export function sealUploadAddress(
  keyring: SecretKeyring,
  address: UploadAddress,
): { readonly grantId: string; readonly token: string } {
  const body = Buffer.alloc(BODY_BYTES);
  uuidBytes(address.recordId).copy(body, 0);
  body.writeUInt32BE(address.version, 16);
  body.writeUInt32BE(Math.floor(address.expiresAt / 1000), 20);
  return {
    grantId: address.grantId,
    token: sealConnectorUploadAddress(keyring, address.grantId, body),
  };
}

/** The address a grant and token hold, if ours, whole and not run out; `undefined` otherwise. */
export function openUploadAddress(
  keyring: SecretKeyring,
  grantId: unknown,
  token: unknown,
  now: number,
): UploadAddress | undefined {
  if (typeof grantId !== "string" || !UUID.test(grantId)) return undefined;
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,100}$/.test(token)) return undefined;
  const body = openConnectorUploadAddress(keyring, grantId, token);
  if (body?.length !== BODY_BYTES) return undefined;
  const recordId = uuidText(body.subarray(0, 16));
  const version = body.readUInt32BE(16);
  const expiresAt = body.readUInt32BE(20) * 1000;
  if (!isRecordId(recordId) || version < 1 || !(expiresAt > now)) return undefined;
  return { grantId, recordId, version, expiresAt };
}

const refusedWith = (code: string, message: string): ToolOutcome => ({
  ok: false,
  code,
  issues: [{ path: [], code, message }],
});

const DOWNLOAD_MESSAGES: Record<DownloadError["code"], string> = {
  bad_url: "That isn't an http or https address Oculus can download from.",
  not_public:
    "That address is on a private network or the server itself (or uses an unusual port), so Oculus won't fetch it.",
  too_many_redirects: "The address redirected too many times.",
  not_found: "The address answered that there is no such file.",
  http_error: "The address didn't send the file (it answered with an error).",
  unreachable: "Oculus couldn't reach the address, or it stopped sending.",
  too_large: "The file is larger than Oculus may store (or than the virus scanner takes).",
};

const RECEIVE_MESSAGES: Record<string, string> = {
  empty_file: "The file was empty.",
  quota_exceeded: "The organization's storage is full.",
  disk_full: "The server's disk is too full.",
  file_too_large: "The file is larger than Oculus may store (or than the virus scanner takes).",
};

/**
 * Streams `chunks` in and attaches them to the asset, as the connector's
 * context. The temporary file is always removed.
 */
export async function attachStream(
  service: RecordService,
  deps: ConnectorUploadDeps,
  context: ServiceContext,
  target: {
    readonly recordId: RecordId;
    readonly expectedVersion: number;
    readonly chunks: AsyncIterable<Uint8Array>;
    readonly name: string | undefined;
    readonly claimedType: string | undefined;
    readonly declaredBytes: number | undefined;
    readonly signal: AbortSignal;
  },
): Promise<ToolOutcome> {
  const files = deps.files;
  if (files === undefined) {
    return refusedWith("files_unavailable", "This server has no files folder set up.");
  }
  const check = await service.mayAttachFile(context, target.recordId, {
    expectedVersion: target.expectedVersion,
    ...(target.declaredBytes === undefined ? {} : { declaredBytes: target.declaredBytes }),
  });
  if (!check.ok) return outcome(check);
  const received = await files.receive(context.organizationId, target.chunks, {
    signal: target.signal,
    usedBytes: check.value.usedBytes,
    maxBytes: check.value.maxFileBytes,
    ...(target.declaredBytes === undefined ? {} : { declaredBytes: target.declaredBytes }),
  });
  if (!received.ok) {
    return refusedWith(received.code, RECEIVE_MESSAGES[received.code] ?? "Not received.");
  }
  // The connection may have ended while the bytes arrived.
  if ((await liveConnectorGrant(deps.db, context.sessionId)) === undefined) {
    await files.discard(received.file).catch(() => undefined);
    return refusedWith("connection_ended", "This connection ended while the file arrived.");
  }
  const name = cleanFileName(target.name ?? "") ?? UNNAMED;
  const claimed =
    target.claimedType !== undefined &&
    target.claimedType !== "application/octet-stream" &&
    isClaimedMediaType(target.claimedType)
      ? target.claimedType
      : undefined;
  const attached = await service.attachFile(context, target.recordId, received.file, {
    expectedVersion: target.expectedVersion,
    name,
    ...(claimed === undefined ? {} : { claimedType: claimed }),
  });
  return outcome(attached, (value) => ({
    file: value.file,
    created: value.created,
    held: value.held,
  }));
}

const RECORD_ID = { type: "string", description: "The digital asset record's ID (a UUID)." };
const VERSION = {
  type: "integer",
  description: "The asset's version as last read (read_record gives it).",
};

const str = (input: Readonly<Record<string, unknown>>, key: string): string | undefined =>
  typeof input[key] === "string" ? input[key] : undefined;

function targetOf(
  input: Readonly<Record<string, unknown>>,
): { recordId: RecordId; version: number } | ToolOutcome {
  const recordId = input.recordId;
  const version = input.expectedVersion;
  if (!isRecordId(recordId)) return refusedWith("invalid_id", "recordId isn't a record ID.");
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    return refusedWith(
      "invalid_version",
      "expectedVersion is the asset's version, a whole number.",
    );
  }
  return { recordId, version };
}

/** The connector's own upload tools, with what they need. */
export function connectorUploadTools(deps: ConnectorUploadDeps): readonly AssistantTool[] {
  const clock = deps.clock ?? Date.now;
  return Object.freeze([
    {
      name: "upload_from_url",
      description:
        "Downloads a file from a public web address (http or https) and attaches it to a digital asset record: Oculus fetches it itself, virus-scans it as any upload, and keeps the name the address gives unless you give one. Make the digital asset first with create_record (kind digital_asset, representsId the record it shows) if there isn't one. Addresses on private networks or the server itself are refused.",
      input_schema: {
        type: "object",
        properties: {
          recordId: RECORD_ID,
          expectedVersion: VERSION,
          url: { type: "string", description: "The file's address." },
          name: { type: "string", description: "The file's name in Oculus (optional)." },
        },
        required: ["recordId", "expectedVersion", "url"],
        additionalProperties: false,
      },
      kind: "change",
      // The address can hold anything: only its host is logged.
      summary: (input) => {
        let host: string;
        try {
          host = new URL(str(input, "url") ?? "").hostname.slice(0, 100);
        } catch {
          host = "";
        }
        return { recordId: str(input, "recordId") ?? "", host };
      },
      run: async (service, context, input) => {
        const target = targetOf(input);
        if ("ok" in target) return target;
        const signal = AbortSignal.timeout(DOWNLOAD_TOTAL_MS);
        let download;
        try {
          // The store's own cap: mayAttachFile in attachStream holds the scanner's.
          download = await startDownload(input.url, {
            signal,
            maxBytes: deps.files?.maxFileBytes ?? 0,
            ...(deps.get === undefined ? {} : { get: deps.get }),
          });
        } catch (error) {
          if (error instanceof DownloadError) {
            return refusedWith(error.code, DOWNLOAD_MESSAGES[error.code]);
          }
          return refusedWith("unreachable", DOWNLOAD_MESSAGES.unreachable);
        }
        try {
          return await attachStream(service, deps, context, {
            recordId: target.recordId,
            expectedVersion: target.version,
            chunks: download.chunks,
            name: str(input, "name") ?? download.name,
            claimedType: download.contentType,
            declaredBytes: download.declaredBytes,
            signal,
          });
        } catch {
          // The far server stopped sending, or the time ran out.
          return refusedWith("unreachable", DOWNLOAD_MESSAGES.unreachable);
        } finally {
          download.close();
        }
      },
    },
    {
      name: "make_upload_address",
      description: `Makes a private address, working for ${String(UPLOAD_ADDRESS_SECONDS / 60)} minutes, to which you can send files for one digital asset record from a computer (each POST one file's bytes, as the answer's example shows; run it through the person's computer when the files are there). Make the digital asset first with create_record if there isn't one. The address is a secret for this connection: don't show it to anyone else.`,
      input_schema: {
        type: "object",
        properties: { recordId: RECORD_ID, expectedVersion: VERSION },
        required: ["recordId", "expectedVersion"],
        additionalProperties: false,
      },
      kind: "change",
      summary: (input) => ({ recordId: str(input, "recordId") ?? "" }),
      run: async (service, context, input) => {
        const target = targetOf(input);
        if ("ok" in target) return target;
        if (deps.keyring === undefined || deps.adminOrigin === undefined) {
          return refusedWith("unavailable", "Upload addresses aren't set up on this server.");
        }
        if (deps.files === undefined) {
          return refusedWith("files_unavailable", "This server has no files folder set up.");
        }
        // Only for an asset the person may attach to now, at this version.
        const check = await service.mayAttachFile(context, target.recordId, {
          expectedVersion: target.version,
        });
        if (!check.ok) return outcome(check);
        const grantId = context.sessionId;
        if (typeof grantId !== "string") {
          return refusedWith("unavailable", "Only the connector makes upload addresses.");
        }
        const expiresAt = clock() + UPLOAD_ADDRESS_SECONDS * 1000;
        const sealed = sealUploadAddress(deps.keyring, {
          grantId,
          recordId: target.recordId,
          version: target.version,
          expiresAt,
        });
        const url = `${new URL(deps.adminOrigin).origin}${UPLOAD_ADDRESS_PATH}/${sealed.grantId}/${sealed.token}`;
        return {
          ok: true,
          value: {
            url,
            expiresAt: new Date(expiresAt).toISOString(),
            maxFileBytes: check.value.maxFileBytes,
            howTo:
              "POST one file's bytes per request, with no Origin header (as curl sends). The name goes percent-encoded in X-Oculus-File-Name.",
            example: `curl --fail-with-body -X POST -H "Content-Type: application/octet-stream" -H "X-Oculus-File-Name: <percent-encoded name>" --data-binary "@<file>" "${url}"`,
            exampleWindows: `curl.exe --fail-with-body -X POST -H "Content-Type: application/octet-stream" -H "X-Oculus-File-Name: <percent-encoded name>" --data-binary "@<file>" "${url}"`,
          },
        };
      },
    },
  ] satisfies AssistantTool[]);
}

/** Who an upload address acts for, when it is whole, live and the connection still is. */
export async function uploadAddressCaller(
  deps: ConnectorUploadDeps,
  grantId: unknown,
  token: unknown,
): Promise<{ address: UploadAddress; who: ConnectorCaller } | undefined> {
  if (deps.keyring === undefined) return undefined;
  const address = openUploadAddress(deps.keyring, grantId, token, (deps.clock ?? Date.now)());
  if (address === undefined) return undefined;
  const who = await liveConnectorGrant(deps.db, address.grantId);
  // A connection since narrowed to read-only can't upload.
  if (who === undefined || who.access === "read") return undefined;
  return { address, who };
}
