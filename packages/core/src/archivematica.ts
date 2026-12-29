/**
 * Two-way Archivematica (T-144b6, D-548): the pure parts of sending a bag
 * to an organization's own Archivematica and linking what it preserved
 * back to Oculus's files. No I/O (saxes is loaded, as D-377's XML reader
 * loads it, only when a METS is read); the background pass (packages/
 * service's archivematica.ts) does the I/O.
 *
 * - **The transfer file** is a "zipped bag": Oculus's bag (D-547, a tar)
 *   copied entry by entry into a ZIP of stored (uncompressed) entries,
 *   every one with ZIP64 sizes and a data descriptor, so no size limit is
 *   reached and the file can be written in resumable steps (each entry's
 *   CRC-32 and size follow its bytes; the central directory comes last,
 *   from the entries the pass committed). ZIP is the one archive kind
 *   Archivematica's documentation and users name for zipped bags; tar is
 *   not named, so Oculus doesn't rely on it.
 * - **The requests**: the Dashboard API's `POST /api/v2beta/package` starts
 *   the transfer from a transfer source location (its UUID and the path in
 *   it, base64), then `GET /api/transfer/status/<uuid>/` and
 *   `GET /api/ingest/status/<uuid>/` follow it; the Storage Service's
 *   `GET /api/v2/file/<uuid>/` reads the stored AIP (and its related DIP)
 *   and `…/extract_file/?relative_path_to_file=` reads the AIP's METS.
 *   Both APIs take `Authorization: ApiKey <user>:<key>`.
 * - **Linking** reads the AIP's METS: each original file's PREMIS object
 *   (its UUID, original name and digest), matched to the payload path
 *   Oculus wrote it at (`<record ID>/files/<name>`) or, failing that, to
 *   its SHA-256.
 *
 * D-548 records which of these facts were checked against Archivematica's
 * published API specification and which come from how the API is known to
 * work and were not checked (the paths and the `path` encoding): they are
 * all in this one module, so a correction is made in one place.
 */
import { createRequire } from "node:module";

// ---------------------------------------------------------------------------
// ZIP (APPNOTE.TXT 6.3): stored entries, ZIP64 everywhere, data descriptors.

/** The largest name written into the ZIP, in bytes. */
export const MAX_ZIP_NAME_BYTES = 1024;

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const DESCRIPTOR = 0x08074b50;
const ZIP64_END = 0x06064b50;
const ZIP64_LOCATOR = 0x07064b50;
const END = 0x06054b50;
/** Version 4.5: ZIP64. */
const VERSION = 45;
/** Bit 3 (sizes and CRC in a data descriptor) and bit 11 (UTF-8 names). */
const FLAGS = 0x0808;
const MAX32 = 0xffffffff;
const MAX16 = 0xffff;

/** One entry as the central directory needs it. */
export interface ZipEntry {
  readonly name: string;
  readonly offset: number;
  readonly size: number;
  readonly crc32: number;
}

/** MS-DOS time and date of `at` (UTC), as ZIP stores them. */
export function dosTime(at: Date): { readonly time: number; readonly date: number } {
  const year = Math.min(Math.max(at.getUTCFullYear(), 1980), 2107);
  return {
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
  };
}

function u64(buffer: Uint8Array, at: number, value: number): void {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  view.setBigUint64(at, BigInt(value), true);
}

function nameBytes(name: string): Uint8Array {
  const bytes = new TextEncoder().encode(name);
  if (bytes.length === 0 || bytes.length > MAX_ZIP_NAME_BYTES) {
    throw new RangeError("a ZIP entry name must be 1 to 1024 bytes");
  }
  return bytes;
}

/**
 * The local header of a stored entry whose CRC and sizes follow in a data
 * descriptor: they are zero here, the sizes marked as ZIP64.
 */
export function zipLocalHeader(name: string, at: Date): Uint8Array {
  const n = nameBytes(name);
  const out = new Uint8Array(30 + n.length + 20);
  const view = new DataView(out.buffer);
  const { time, date } = dosTime(at);
  view.setUint32(0, LOCAL, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, FLAGS, true);
  view.setUint16(8, 0, true); // stored
  view.setUint16(10, time, true);
  view.setUint16(12, date, true);
  view.setUint32(14, 0, true);
  view.setUint32(18, MAX32, true);
  view.setUint32(22, MAX32, true);
  view.setUint16(26, n.length, true);
  view.setUint16(28, 20, true);
  out.set(n, 30);
  // The ZIP64 extra field: both sizes, zero (they are in the descriptor).
  const extra = 30 + n.length;
  view.setUint16(extra, 0x0001, true);
  view.setUint16(extra + 2, 16, true);
  return out;
}

/** The data descriptor after an entry's bytes: its CRC-32 and both sizes, 8 bytes each. */
export function zipDataDescriptor(crc32: number, size: number): Uint8Array {
  const out = new Uint8Array(24);
  const view = new DataView(out.buffer);
  view.setUint32(0, DESCRIPTOR, true);
  view.setUint32(4, crc32 >>> 0, true);
  u64(out, 8, size);
  u64(out, 16, size);
  return out;
}

/** An entry's bytes in the file: local header, data, descriptor. */
export function zipEntryLength(name: string, size: number): number {
  return 30 + nameBytes(name).length + 20 + size + 24;
}

/** One central directory record (sizes and offset in its ZIP64 extra field). */
export function zipCentralRecord(entry: ZipEntry, at: Date): Uint8Array {
  const n = nameBytes(entry.name);
  const out = new Uint8Array(46 + n.length + 28);
  const view = new DataView(out.buffer);
  const { time, date } = dosTime(at);
  view.setUint32(0, CENTRAL, true);
  view.setUint16(4, (3 << 8) | VERSION, true); // made on Unix
  view.setUint16(6, VERSION, true);
  view.setUint16(8, FLAGS, true);
  view.setUint16(10, 0, true);
  view.setUint16(12, time, true);
  view.setUint16(14, date, true);
  view.setUint32(16, entry.crc32 >>> 0, true);
  view.setUint32(20, MAX32, true);
  view.setUint32(24, MAX32, true);
  view.setUint16(28, n.length, true);
  view.setUint16(30, 28, true);
  view.setUint16(32, 0, true); // comment
  view.setUint16(34, 0, true); // disk
  view.setUint16(36, 0, true); // internal attributes
  view.setUint32(38, (0o100644 << 16) >>> 0, true); // a plain file, rw-r--r--
  view.setUint32(42, MAX32, true);
  out.set(n, 46);
  const extra = 46 + n.length;
  view.setUint16(extra, 0x0001, true);
  view.setUint16(extra + 2, 24, true);
  u64(out, extra + 4, entry.size);
  u64(out, extra + 12, entry.size);
  u64(out, extra + 20, entry.offset);
  return out;
}

/** The ZIP64 end record, its locator and the end record, after the central directory. */
export function zipEnd(count: number, directoryOffset: number, directorySize: number): Uint8Array {
  const out = new Uint8Array(56 + 20 + 22);
  const view = new DataView(out.buffer);
  view.setUint32(0, ZIP64_END, true);
  u64(out, 4, 44);
  view.setUint16(12, (3 << 8) | VERSION, true);
  view.setUint16(14, VERSION, true);
  view.setUint32(16, 0, true);
  view.setUint32(20, 0, true);
  u64(out, 24, count);
  u64(out, 32, count);
  u64(out, 40, directorySize);
  u64(out, 48, directoryOffset);
  const end64 = directoryOffset + directorySize;
  view.setUint32(56, ZIP64_LOCATOR, true);
  view.setUint32(60, 0, true);
  u64(out, 64, end64);
  view.setUint32(72, 1, true);
  view.setUint32(76, END, true);
  view.setUint16(80, 0, true);
  view.setUint16(82, 0, true);
  view.setUint16(84, Math.min(count, MAX16), true);
  view.setUint16(86, Math.min(count, MAX16), true);
  view.setUint32(88, MAX32, true);
  view.setUint32(92, MAX32, true);
  view.setUint16(96, 0, true);
  return out;
}

// ---------------------------------------------------------------------------
// Settings.

/** A field of the settings that is wrong, and why (a code). */
export interface SettingProblem {
  readonly field: string;
  readonly code: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether `value` is a UUID as Archivematica writes them (any version, lower case). */
export function isArchivematicaUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * The address of a Dashboard or Storage Service as kept: HTTPS, no user,
 * password, query or fragment, a path ending without `/` (`""` at the
 * root). `undefined` when it isn't one.
 */
export function archivematicaBase(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 300 || /[\s\\]/.test(value)) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return undefined;
  if (url.search !== "" || url.hash !== "" || value.includes("?") || value.includes("#")) {
    return undefined;
  }
  if (url.hostname === "") return undefined;
  const path = url.pathname.replace(/\/+$/, "");
  if (!/^(\/[A-Za-z0-9._~-]+)*$/.test(path)) return undefined;
  return `${url.origin}${path}`;
}

/** An Archivematica user name: printable, no colon (it is joined to the key by one). */
export function isArchivematicaUser(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9@.+_-]{1,150}$/.test(value);
}

/** An API key: Archivematica's are 40 hex digits; any 8 to 256 plain characters are taken. */
export function isArchivematicaKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._-]{8,256}$/.test(value);
}

/** A processing configuration's name, such as `automated` or `default`. */
export function isProcessingConfig(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

/**
 * The folder, inside the transfer source location, that Oculus's transfer
 * folder is ("" when the location is that folder itself): plain segments.
 */
export function isLocationPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 200 &&
    (value === "" || /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/.test(value))
  );
}

/** The last four characters of a key, the only part of it ever shown again. */
export function keyHint(key: string): string {
  return key.slice(-4);
}

// ---------------------------------------------------------------------------
// The requests.

/**
 * Why a request failed, in a word. `not_connected` is the only one that
 * says the other server never got the request (no connection was made).
 */
export class ArchivematicaTransportError extends Error {
  constructor(readonly code: "not_connected" | "not_allowed" | "timeout" | "too_large" | "failed") {
    super(code);
    this.name = "ArchivematicaTransportError";
  }
}

/** The `Authorization` header both APIs take. */
export function archivematicaAuthorization(user: string, key: string): string {
  return `ApiKey ${user}:${key}`;
}

/** The Dashboard request that starts a transfer and approves it. */
export function packageRequest(input: {
  readonly base: string;
  readonly name: string;
  readonly locationUuid: string;
  readonly relativePath: string;
  readonly processingConfig: string;
  readonly accession: string;
}): { readonly url: string; readonly body: Readonly<Record<string, unknown>> } {
  const path = `${input.locationUuid}:${input.relativePath}`;
  return {
    url: `${input.base}/api/v2beta/package`,
    body: {
      name: input.name,
      type: "zipped bag",
      path: base64(path),
      accession: input.accession,
      processing_config: input.processingConfig,
      auto_approve: true,
    },
  };
}

function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** The Dashboard's status of a transfer or of an ingest (a SIP). */
export function unitStatusUrl(base: string, unit: "transfer" | "ingest", uuid: string): string {
  return `${base}/api/${unit}/status/${uuid}/`;
}

/** The Storage Service's record of a package. */
export function storedPackageUrl(base: string, uuid: string): string {
  return `${base}/api/v2/file/${uuid}/`;
}

/** One file of a stored package (the AIP's METS). */
export function extractFileUrl(base: string, uuid: string, relativePath: string): string {
  return `${base}/api/v2/file/${uuid}/extract_file/?relative_path_to_file=${encodeURIComponent(relativePath)}`;
}

/** What Oculus does with a unit's status. */
export type UnitState = "processing" | "waiting_for_person" | "complete" | "failed" | "rejected";

/** A transfer's or ingest's status reply: its state, and the SIP's UUID once a transfer is done. */
export function readUnitStatus(
  json: unknown,
):
  | { readonly state: UnitState; readonly sipUuid: string | null; readonly backlog: boolean }
  | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  const { status, sip_uuid: sip } = json as { status?: unknown; sip_uuid?: unknown };
  if (typeof status !== "string") return undefined;
  const state: UnitState | undefined =
    status === "COMPLETE"
      ? "complete"
      : status === "FAILED"
        ? "failed"
        : status === "REJECTED"
          ? "rejected"
          : status === "USER_INPUT"
            ? "waiting_for_person"
            : status === "PROCESSING"
              ? "processing"
              : undefined;
  if (state === undefined) return undefined;
  const backlog = sip === "BACKLOG";
  return { state, sipUuid: isArchivematicaUuid(sip) ? sip : null, backlog };
}

/** A stored package as the Storage Service describes it, the parts Oculus uses. */
export interface StoredPackage {
  readonly uuid: string;
  readonly type: string;
  readonly status: string;
  readonly currentPath: string;
  /** The UUIDs of its related packages (an AIP's DIP, a DIP's AIP). */
  readonly related: readonly string[];
}

/** Reads `GET /api/v2/file/<uuid>/`'s reply; `undefined` when it isn't one. */
export function readStoredPackage(json: unknown): StoredPackage | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  const j = json as Record<string, unknown>;
  const uuid = j.uuid;
  const type = j.package_type;
  const status = j.status;
  const path = j.current_path;
  if (!isArchivematicaUuid(uuid) || typeof type !== "string" || typeof status !== "string") {
    return undefined;
  }
  const related: string[] = [];
  if (Array.isArray(j.related_packages)) {
    for (const r of j.related_packages.slice(0, 100)) {
      // A resource URI (`/api/v2/file/<uuid>/`) or a bare UUID.
      const m = typeof r === "string" ? /([0-9a-f-]{36})\/?$/.exec(r) : null;
      if (m !== null && isArchivematicaUuid(m[1])) related.push(m[1]);
    }
  }
  return {
    uuid,
    type,
    status,
    currentPath: typeof path === "string" ? path : "",
    related,
  };
}

/**
 * Where an AIP's METS is inside it: `<name>-<uuid>/data/METS.<uuid>.xml`,
 * the AIP's folder name being its stored file's name without the
 * extension Archivematica's compression gives it. `undefined` when the
 * stored path doesn't end in that folder's name.
 */
export function aipMetsPath(currentPath: string, aipUuid: string): string | undefined {
  const last = currentPath.replace(/\/+$/, "").split("/").pop() ?? "";
  const folder = last.replace(/\.(7z|zip|tar\.gz|tgz|tar\.bz2|tar)$/i, "");
  if (!folder.endsWith(`-${aipUuid}`) || /[\\]/.test(folder) || folder.startsWith(".")) {
    return undefined;
  }
  return `${folder}/data/METS.${aipUuid}.xml`;
}

// ---------------------------------------------------------------------------
// The AIP's METS.

/** An original file Archivematica preserved, as its METS describes it. */
export interface PreservedFile {
  /** Archivematica's UUID of the file. */
  readonly uuid: string;
  /**
   * Its place in Oculus's bag payload (`<record ID>/files/<name>`), when
   * its original name has one.
   */
  readonly payloadPath: string | null;
  /** Its SHA-256, when the METS gives one. */
  readonly sha256: string | null;
}

/**
 * The payload path of an original name such as
 * `%transferDirectory%objects/data/<record ID>/files/file-1.jpg`: the
 * placeholder, then any `objects/`, `data/` or bag folder before the
 * record's ID, are dropped. Only `<record ID>/files/<name>` is a path.
 */
export function payloadPathOf(originalName: string): string | null {
  let path = originalName.replace(/^%(transferDirectory|SIPDirectory)%/, "").replace(/^\/+/, "");
  for (;;) {
    const m = /^(objects|data|oculus-bag-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8})\//.exec(path);
    if (m === null) break;
    path = path.slice(m[0].length);
  }
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/files\/[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(
    path,
  )
    ? path
    : null;
}

/** The deepest nesting a METS is read to. */
const MAX_METS_DEPTH = 256;
/** The longest text kept from one element (a name, a UUID, a digest). */
const MAX_METS_TEXT = 4096;
/** The most PREMIS objects read from one METS. */
export const MAX_METS_OBJECTS = 2_000_000;

let saxes: typeof import("saxes") | undefined;
function saxesModule(): typeof import("saxes") {
  saxes ??= createRequire(import.meta.url)("saxes") as typeof import("saxes");
  return saxes;
}

class MetsStop extends Error {}

/**
 * Reads an AIP's METS as it arrives, a chunk at a time, keeping only what
 * linking needs: the `ADMID`s of the `original` file group's files and,
 * for each PREMIS file object, its administrative section, UUID, original
 * name and SHA-256. A METS of hundreds of megabytes (one PREMIS object and
 * its tool output per file) is read without holding it or a tree of it in
 * memory. Namespaces are not checked (METS with PREMIS 2 or 3), only local
 * names. As D-107's reader: a DOCTYPE with an internal subset is refused,
 * an unknown entity is an error, nothing is fetched. UTF-8 only (what
 * Archivematica writes).
 */
export class MetsReader {
  private readonly parser: InstanceType<typeof import("saxes").SaxesParser>;
  private readonly decoder = new TextDecoder("utf-8", { fatal: true });
  private problem: string | undefined;
  private readonly names: string[] = [];
  private readonly originals = new Set<string>();
  private grouped = false;
  private originalGroupDepth = -1;
  private amd = "";
  private readonly found: { amd: string; file: PreservedFile }[] = [];
  /** The PREMIS object being read, and at what depth. */
  private object:
    | {
        depth: number;
        uuid?: string;
        idType: string;
        idValue: string;
        name: string;
        algorithm: string;
        digest: string;
        sha256: string | null;
      }
    | undefined;
  private capture: "idType" | "idValue" | "name" | "algorithm" | "digest" | undefined;
  private first = true;

  /**
   * `keep`, when given, says which files are worth keeping while reading
   * (those Oculus sent): the others are dropped at once, so memory follows
   * what was sent, not the size of the AIP.
   */
  constructor(private readonly keep?: (file: PreservedFile) => boolean) {
    const parser = new (saxesModule().SaxesParser)({ xmlns: true });
    this.parser = parser;
    const stop = (code: string): never => {
      this.problem ??= code;
      throw new MetsStop(code);
    };
    parser.on("error", () => stop("not_well_formed"));
    parser.on("doctype", (declared: string) => {
      if (declared.replace(/"[^"]*"|'[^']*'/g, "").includes("[")) stop("doctype_subset");
    });
    parser.on("opentag", (tag) => {
      const name = tag.local;
      if (this.names.length >= MAX_METS_DEPTH || name.length > 256) stop("too_deep");
      this.names.push(name);
      const depth = this.names.length;
      const attribute = (local: string): string => {
        for (const a of Object.values(tag.attributes)) {
          if (typeof a !== "string" && a.local === local) return a.value;
        }
        return "";
      };
      if (name === "fileGrp" && attribute("USE") === "original") {
        this.grouped = true;
        if (this.originalGroupDepth === -1) this.originalGroupDepth = depth;
      } else if (name === "file" && this.originalGroupDepth !== -1) {
        for (const id of attribute("ADMID").split(/\s+/)) if (id !== "") this.originals.add(id);
      } else if (name === "amdSec") {
        this.amd = attribute("ID");
      } else if (name === "object" && this.object === undefined) {
        const type = attribute("type");
        if (type === "" || /(^|:)file$/.test(type)) {
          this.object = {
            depth,
            idType: "",
            idValue: "",
            name: "",
            algorithm: "",
            digest: "",
            sha256: null,
          };
        }
      } else if (this.object !== undefined) {
        const parent = this.names[depth - 2];
        if (name === "objectIdentifier") {
          this.object.idType = "";
          this.object.idValue = "";
        } else if (name === "objectIdentifierType" && parent === "objectIdentifier") {
          this.capture = "idType";
        } else if (name === "objectIdentifierValue" && parent === "objectIdentifier") {
          this.capture = "idValue";
        } else if (name === "originalName" && depth === this.object.depth + 1) {
          this.capture = "name";
        } else if (name === "fixity") {
          this.object.algorithm = "";
          this.object.digest = "";
        } else if (name === "messageDigestAlgorithm" && parent === "fixity") {
          this.capture = "algorithm";
        } else if (name === "messageDigest" && parent === "fixity") {
          this.capture = "digest";
        }
      }
    });
    const text = (value: string): void => {
      const o = this.object;
      const field = this.capture;
      if (o === undefined || field === undefined) return;
      if (o[field].length + value.length > MAX_METS_TEXT) stop("text_too_long");
      o[field] += value;
    };
    parser.on("text", text);
    // A digest or name in a CDATA section is text as well.
    parser.on("cdata", text);
    parser.on("closetag", () => {
      const name = this.names.pop() ?? "";
      const depth = this.names.length + 1;
      this.capture = undefined;
      if (name === "fileGrp" && depth === this.originalGroupDepth) this.originalGroupDepth = -1;
      if (name === "amdSec") this.amd = "";
      const o = this.object;
      if (o === undefined) return;
      if (name === "objectIdentifier") {
        const value = o.idValue.trim().toLowerCase();
        if (o.idType.trim().toUpperCase() === "UUID" && isArchivematicaUuid(value)) o.uuid = value;
      } else if (name === "fixity") {
        const algorithm = o.algorithm.trim().toLowerCase().replace(/-/g, "");
        const digest = o.digest.trim().toLowerCase();
        if (algorithm === "sha256" && /^[0-9a-f]{64}$/.test(digest)) o.sha256 = digest;
      } else if (name === "object" && depth === o.depth) {
        this.object = undefined;
        if (o.uuid === undefined) return;
        const file = { uuid: o.uuid, payloadPath: payloadPathOf(o.name.trim()), sha256: o.sha256 };
        if (this.keep !== undefined && !this.keep(file)) return;
        if (this.found.length >= MAX_METS_OBJECTS) stop("too_many_objects");
        this.found.push({ amd: this.amd, file });
      }
    });
  }

  private feed(text: string): void {
    if (this.problem !== undefined) return;
    let t = text;
    if (this.first && t.length > 0) {
      this.first = false;
      if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
    }
    try {
      this.parser.write(t);
    } catch (error) {
      this.problem ??= error instanceof MetsStop ? error.message : "not_well_formed";
    }
  }

  /** Whether reading has already failed (the rest need not be read). */
  get failed(): boolean {
    return this.problem !== undefined;
  }

  /** Reads the next bytes of the METS. */
  write(chunk: Uint8Array): void {
    if (this.problem !== undefined) return;
    let text: string;
    try {
      text = this.decoder.decode(chunk, { stream: true });
    } catch {
      this.problem = "not_utf8";
      return;
    }
    this.feed(text);
  }

  /**
   * The original files: those of the `original` file group (through their
   * administrative sections), or every PREMIS file object when the METS
   * has no such group; or why the METS couldn't be read.
   */
  end():
    | { readonly ok: true; readonly files: PreservedFile[] }
    | { readonly ok: false; readonly code: string } {
    if (this.problem === undefined) {
      try {
        this.feed(this.decoder.decode());
      } catch {
        this.problem = "not_utf8";
      }
    }
    if (this.problem === undefined) {
      try {
        this.parser.close();
      } catch (error) {
        this.problem = error instanceof MetsStop ? error.message : "not_well_formed";
      }
    }
    if (this.problem !== undefined) return { ok: false, code: this.problem };
    const seen = new Set<string>();
    const files: PreservedFile[] = [];
    for (const { amd, file } of this.found) {
      if (this.grouped && !this.originals.has(amd)) continue;
      if (seen.has(file.uuid)) continue;
      seen.add(file.uuid);
      files.push(file);
    }
    return { ok: true, files };
  }
}

/** Reads a whole METS (in memory): for tests and small ones. */
export function readMets(input: string | Uint8Array): ReturnType<MetsReader["end"]> {
  const reader = new MetsReader();
  reader.write(typeof input === "string" ? new TextEncoder().encode(input) : input);
  return reader.end();
}

/** One of Oculus's payload files sent in the transfer. */
export interface SentFile {
  readonly payloadPath: string;
  readonly sha256: string;
}

/**
 * Matches the preserved originals to what Oculus sent: by payload path
 * first, then by SHA-256 when exactly one sent file and one preserved
 * file have it. Each sent file is matched at most once.
 */
export function matchPreserved(
  sent: readonly SentFile[],
  preserved: readonly PreservedFile[],
): { readonly sent: SentFile; readonly uuid: string }[] {
  const byPath = new Map(sent.map((s) => [s.payloadPath, s]));
  const matched = new Map<string, string>();
  const used = new Set<string>();
  for (const p of preserved) {
    const s = p.payloadPath === null ? undefined : byPath.get(p.payloadPath);
    // A path whose content Archivematica says differs is not the file sent.
    if (s !== undefined && p.sha256 !== null && p.sha256 !== s.sha256) continue;
    if (s !== undefined && !matched.has(s.payloadPath)) {
      matched.set(s.payloadPath, p.uuid);
      used.add(p.uuid);
    }
  }
  const count = <T>(items: readonly T[], key: (t: T) => string | null): Map<string, number> => {
    const m = new Map<string, number>();
    for (const i of items) {
      const k = key(i);
      if (k !== null) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };
  const sentBySum = count(sent, (s) => s.sha256);
  const preservedBySum = count(preserved, (p) => p.sha256);
  const bySum = new Map(sent.map((s) => [s.sha256, s]));
  for (const p of preserved) {
    if (used.has(p.uuid) || p.sha256 === null) continue;
    if (sentBySum.get(p.sha256) !== 1 || preservedBySum.get(p.sha256) !== 1) continue;
    const s = bySum.get(p.sha256);
    if (s === undefined || matched.has(s.payloadPath)) continue;
    matched.set(s.payloadPath, p.uuid);
    used.add(p.uuid);
  }
  return sent.flatMap((s) => {
    const uuid = matched.get(s.payloadPath);
    return uuid === undefined ? [] : [{ sent: s, uuid }];
  });
}
