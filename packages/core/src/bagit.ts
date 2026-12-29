/**
 * BagIt bags (T-144b5, D-547): the tag files of a bag as RFC 8493 (The
 * BagIt File Packaging Format, V1.0, October 2018) defines them, the names
 * Oculus gives payload files, and Oculus's own BagIt profile (BagIt
 * Profiles Specification 1.4.0). Pure functions, no Node built-ins beyond
 * text; the background job (packages/api's bag builder) writes the bytes.
 *
 * What the RFC asks, checked against it on 2026-12-14 (D-542) and
 * 2026-12-15 (D-547):
 * - `bagit.txt` is exactly two lines, in order: `BagIt-Version: 1.0` and
 *   `Tag-File-Character-Encoding: UTF-8`.
 * - A payload manifest line is `checksum filepath`; in a file path only CR,
 *   LF and `%` are percent-encoded. Every payload manifest lists every
 *   payload file exactly once. Bags carry SHA-512 and SHA-256 manifests
 *   (tools MUST support both; SHA-512 SHOULD be the default).
 * - Each tag manifest MUST list every payload manifest, MUST NOT list any
 *   tag manifest, and SHOULD list the other tag files (Oculus lists
 *   `bagit.txt`, `bag-info.txt`, and the bag's `mets.xml` and
 *   `premis.xml`, S-593).
 * - `bag-info.txt` keeps its order; `Bagging-Date` is YYYY-MM-DD,
 *   `Payload-Oxum` is `OctetCount.StreamCount`, `Bag-Size` a size with an
 *   abbreviation such as MB or GB; none of the three is repeated.
 *
 * Oculus's payload names are plain ASCII (letters, digits, `.`, `_`, `-`),
 * so a bag unpacks the same on every file system (no Unicode
 * normalization trap, no percent-encoding needed in practice); the name a
 * file was uploaded with is kept in the record's JSON and its PREMIS.
 */

/** The BagIt version Oculus writes. */
export const BAGIT_VERSION = "1.0";

/** `bagit.txt`, exactly. */
export const BAGIT_TXT = `BagIt-Version: ${BAGIT_VERSION}\nTag-File-Character-Encoding: UTF-8\n`;

/** The checksum algorithms of every bag's manifests, SHA-512 first (RFC 8493 §2.4). */
export const BAG_ALGORITHMS = ["sha512", "sha256"] as const;
export type BagAlgorithm = (typeof BAG_ALGORITHMS)[number];

/** The URI of Oculus's BagIt profile, as each bag's `BagIt-Profile-Identifier` names it. */
export const BAG_PROFILE_ID =
  "https://raw.githubusercontent.com/hirejohndougan-art/oculus/main/docs/bagit/oculus-bag-profile-v1.0.json";

/** What a bag holds: what the public sees, or everything (John's answer 6). */
export type BagContents = "public" | "full";
/** What a bag is of. */
export type BagScope = "record" | "collection" | "site";

/**
 * Oculus's BagIt profile (BagIt Profiles Specification 1.4.0). The same
 * JSON is in docs/bagit/oculus-bag-profile-v1.0.json, served at
 * `BAG_PROFILE_ID`; a test keeps the two the same and checks the profile
 * and Oculus's bags with the profile validator where it is installed.
 */
export const BAG_PROFILE = Object.freeze({
  "BagIt-Profile-Info": {
    "BagIt-Profile-Identifier": BAG_PROFILE_ID,
    "BagIt-Profile-Version": "1.4.0",
    "Source-Organization": "Oculus (open-source collections platform)",
    "External-Description":
      "The bags Oculus writes of a record, a collection or a whole site: each record's Dublin Core, JSON, METS and PREMIS 3.0 history, and its files, with a METS and a PREMIS file of the whole bag, and SHA-512 and SHA-256 manifests and tag manifests.",
    Version: "1.1",
  },
  "Bag-Info": {
    "Source-Organization": { required: true, repeatable: false },
    "Bagging-Date": { required: true, repeatable: false },
    "Payload-Oxum": { required: true, repeatable: false },
    "Bag-Size": { required: true, repeatable: false },
    "External-Identifier": { required: true, repeatable: false },
    "External-Description": { required: true, repeatable: false },
    "Bag-Software-Agent": { required: true, repeatable: false },
    "Oculus-Bag-Contents": { required: true, repeatable: false, values: ["public", "full"] },
    "Oculus-Bag-Scope": {
      required: true,
      repeatable: false,
      values: ["record", "collection", "site"],
    },
    "Organization-Address": { required: false, repeatable: false },
    "Contact-Email": { required: false, repeatable: false },
  },
  "Manifests-Required": ["sha512", "sha256"],
  "Manifests-Allowed": ["sha512", "sha256"],
  "Tag-Manifests-Required": ["sha512", "sha256"],
  "Tag-Manifests-Allowed": ["sha512", "sha256"],
  "Tag-Files-Allowed": [
    "bagit.txt",
    "bag-info.txt",
    "manifest-*.txt",
    "tagmanifest-*.txt",
    "mets.xml",
    "premis.xml",
  ],
  "Allow-Fetch.txt": false,
  "Data-Empty": false,
  Serialization: "optional",
  "Accept-Serialization": ["application/x-tar"],
  "Accept-BagIt-Version": ["1.0"],
});

/** A bag's name, which is also the one folder its tar file unpacks to. */
const BAG_NAME = /^oculus-bag-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$/;

/** Whether `name` is the shape of a bag's name (`oculus-bag-<UTC time>-<8 hex>`). */
export function isBagName(name: unknown): name is string {
  return typeof name === "string" && BAG_NAME.test(name);
}

/** A bag's name for `at` and eight hex digits. */
export function bagName(at: Date, hex: string): string {
  if (!/^[0-9a-f]{8}$/.test(hex)) throw new RangeError("Not eight hex digits.");
  const stamp = at
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.[0-9]{3}Z$/, "Z");
  return `oculus-bag-${stamp}-${hex}`;
}

/** One file of a bag: its path inside the bag (no bag folder) and its checksums. */
export interface BagEntry {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly sha512: string;
}

/** RFC 8493 §2.1.3: CR, LF and `%` percent-encoded in a manifest's file path. */
export function manifestPath(path: string): string {
  return path.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

const HEX = { sha256: /^[0-9a-f]{64}$/, sha512: /^[0-9a-f]{128}$/ } as const;

/** A manifest (payload or tag): one `checksum path` line per entry, by path. */
export function manifest(entries: readonly BagEntry[], algorithm: BagAlgorithm): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const entry of [...entries].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  )) {
    if (seen.has(entry.path)) throw new RangeError("A path listed twice.");
    seen.add(entry.path);
    const sum = entry[algorithm];
    if (!HEX[algorithm].test(sum)) throw new RangeError("Not a checksum.");
    lines.push(`${sum}  ${manifestPath(entry.path)}\n`);
  }
  return lines.join("");
}

/** `Bag-Size`: decimal units, as the RFC's examples ("42600 MB, 42.6 GB"). */
export function bagSize(bytes: number): string {
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw new RangeError("Not a size.");
  const units = ["bytes", "KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  const shown =
    unit === 0 ? String(value) : value.toFixed(value < 10 ? 2 : 1).replace(/\.?0+$/, "");
  return `${shown} ${units[unit] ?? "bytes"}`;
}

/** What `bag-info.txt` says. */
export interface BagInfo {
  readonly sourceOrganization: string;
  readonly organizationAddress?: string | null;
  readonly contactEmail?: string | null;
  readonly externalDescription: string;
  /** The bag's own identifier: the record, collection or site it is of. */
  readonly externalIdentifier: string;
  /** When it was made; written as the UTC day. */
  readonly baggedAt: Date;
  readonly payloadBytes: number;
  readonly payloadFiles: number;
  readonly contents: BagContents;
  readonly scope: BagScope;
  /** `Bag-Software-Agent`, Oculus and its version when known. */
  readonly software: string;
}

/** One value on one line: control characters (line breaks among them) become spaces. */
function oneLine(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** `bag-info.txt`, in a fixed order (the RFC keeps the order as written). */
export function bagInfoTxt(info: BagInfo): string {
  if (!Number.isSafeInteger(info.payloadFiles) || info.payloadFiles < 0) {
    throw new RangeError("Not a count.");
  }
  const lines: [string, string][] = [
    ["Source-Organization", oneLine(info.sourceOrganization) || "Unnamed organization"],
  ];
  const address = info.organizationAddress == null ? "" : oneLine(info.organizationAddress);
  if (address !== "") lines.push(["Organization-Address", address]);
  const email = info.contactEmail == null ? "" : oneLine(info.contactEmail);
  if (email !== "") lines.push(["Contact-Email", email]);
  lines.push(
    ["External-Description", oneLine(info.externalDescription)],
    ["External-Identifier", oneLine(info.externalIdentifier)],
    ["Bagging-Date", info.baggedAt.toISOString().slice(0, 10)],
    ["Payload-Oxum", `${String(info.payloadBytes)}.${String(info.payloadFiles)}`],
    ["Bag-Size", bagSize(info.payloadBytes)],
    ["Bag-Software-Agent", oneLine(info.software)],
    ["BagIt-Profile-Identifier", BAG_PROFILE_ID],
    ["Oculus-Bag-Contents", info.contents],
    ["Oculus-Bag-Scope", info.scope],
  );
  return lines.map(([label, value]) => `${label}: ${value}\n`).join("");
}

/** File extensions by media type, for payload names when no name is kept. */
const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/tiff": ".tif",
  "image/webp": ".webp",
  "image/bmp": ".bmp",
  "image/jp2": ".jp2",
  "image/heic": ".heic",
  "image/svg+xml": ".svg",
  "application/pdf": ".pdf",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/flac": ".flac",
  "audio/ogg": ".ogg",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
  "text/plain": ".txt",
  "text/csv": ".csv",
  "application/xml": ".xml",
  "application/json": ".json",
  "application/zip": ".zip",
};

/** The longest payload file name, in bytes (ustar's name field holds 100). */
export const MAX_PAYLOAD_NAME = 96;

/** Plain ASCII: letters, digits, `.`, `_` and `-`; never starting with `.` or `-`. */
function asciiPart(text: string, max: number): string {
  const plain = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._-]+/, "")
    .slice(0, max)
    .replace(/[._-]+$/, "");
  return plain;
}

/**
 * Payload file names for one record's files, in order, each unique within
 * the record. With `keepNames` (full bags) a plain-ASCII form of the name
 * the file was uploaded with; otherwise (public bags, where the uploaded
 * name is staff data) `file-<n>` and an extension from the media type.
 */
export function payloadNames(
  files: readonly { readonly name?: string | null; readonly mediaType: string }[],
  keepNames: boolean,
): string[] {
  const taken = new Set<string>();
  /** The number a name was last tried with, so many files of one name stay quick. */
  const last = new Map<string, number>();
  return files.map((file, i) => {
    let stem: string;
    let ext: string;
    // Only the last part of a name that looks like a path.
    const given = keepNames && file.name != null ? (file.name.split(/[/\\]/).pop() ?? "") : "";
    const dot = given.lastIndexOf(".");
    const givenExt = dot > 0 ? asciiPart(given.slice(dot + 1), 10).toLowerCase() : "";
    if (given !== "" && asciiPart(dot > 0 ? given.slice(0, dot) : given, 60) !== "") {
      stem = asciiPart(dot > 0 ? given.slice(0, dot) : given, 60);
      ext = givenExt === "" ? (EXTENSIONS[file.mediaType] ?? "") : `.${givenExt}`;
    } else {
      stem = `file-${String(i + 1)}`;
      ext = EXTENSIONS[file.mediaType] ?? ".bin";
    }
    // Names Windows keeps for devices (CON, NUL, COM1…) unpack nowhere there.
    // What follows a dot doesn't help: `nul.old.txt` is the device too.
    stem = stem.replace(/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?=\.|$)/i, "$1-file");
    let name = `${stem}${ext}`;
    const wanted = name.toLowerCase();
    let n = last.get(wanted) ?? 1;
    while (taken.has(name.toLowerCase())) name = `${stem}-${String(++n)}${ext}`;
    last.set(wanted, n);
    taken.add(name.toLowerCase());
    return name;
  });
}

/** Whether `path` is a path a bag of Oculus's may hold (relative, plain, no `..`). */
export function bagPathOk(path: string): boolean {
  if (path.length === 0 || path.length > 200) return false;
  return path
    .split("/")
    .every((p) => /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(p) && p !== "." && p !== "..");
}

/** The tag files written last, which the tag manifests list (all but themselves). */
export function tagFiles(
  info: BagInfo,
  payload: readonly BagEntry[],
): { readonly path: string; readonly text: string }[] {
  return [
    { path: "bagit.txt", text: BAGIT_TXT },
    { path: "bag-info.txt", text: bagInfoTxt(info) },
    ...BAG_ALGORITHMS.map((algorithm) => ({
      path: `manifest-${algorithm}.txt`,
      text: manifest(payload, algorithm),
    })),
  ];
}
