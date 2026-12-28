/**
 * Format identification (T-144b1, D-543): which format a stored file is,
 * with its PRONOM identifier (PUID) where one applies, and a risk class for
 * preservation planning. Signature matching only (D-004: no AI), on the
 * first `FORMAT_HEAD_BYTES` and last `FORMAT_TAIL_BYTES` of the file, the
 * way PRONOM's own signatures are written (beginning-of-file and
 * end-of-file sequences). Oculus's own table, written from the format
 * specifications and checked against PRONOM's registry (v109 data, as
 * published with opf-fido 1.6.1, 2026-12-14); no PRONOM data is copied in.
 *
 * Where a format's versions can't be told apart cheaply the result names
 * the format with no version, and the PUID of PRONOM's generic entry when
 * it has one, else none. An operator-installed Siegfried (D-543) gives the
 * finer answer when the host has it; this table is the fallback.
 *
 * **Risk classes** are Oculus's own, a planning aid guided by the Library of
 * Congress Recommended Formats Statement, never a verdict on a file:
 * - `preferred`: open, documented, widely read formats archives choose to
 *   keep (baseline TIFF, PNG, JPEG 2000, PDF/A, WAVE, FLAC, plain text, XML);
 * - `acceptable`: common, documented formats that need watching (JPEG, GIF,
 *   PDF that isn't PDF/A, MP3, MP4, Office Open XML, OpenDocument, …);
 * - `at_risk`: proprietary, obsolete or little-supported formats, or a
 *   package whose contents aren't known (HEIC, Photoshop, Word 97, AVI, ZIP);
 * - `unidentified`: no signature matched.
 *
 * Pure: no I/O, no clock.
 */
import { ftypBrand, isUtf16Text } from "./files.js";

export type FormatRisk = "preferred" | "acceptable" | "at_risk" | "unidentified";

export const FORMAT_RISKS: readonly FormatRisk[] = Object.freeze([
  "preferred",
  "acceptable",
  "at_risk",
  "unidentified",
]);

/** What a file was identified as. */
export interface FileFormat {
  /** PRONOM's identifier (`fmt/353`, `x-fmt/392`), or null when none applies. */
  readonly puid: string | null;
  /** The format's name, as PRONOM names it where it has an entry. */
  readonly name: string;
  /** The version, when read; null otherwise. */
  readonly version: string | null;
  /** The media type the format is usually served as. */
  readonly mediaType: string;
  readonly risk: FormatRisk;
}

/** The built-in table's version: a result from an older table is identified again. */
export const FORMAT_TABLE_VERSION = 2;
/** The name the built-in identifier is recorded under. */
export const BUILT_IN_IDENTIFIER = `oculus-signatures ${String(FORMAT_TABLE_VERSION)}`;
/** How much of a file's start the identifier reads. */
export const FORMAT_HEAD_BYTES = 256 * 1024;
/** How much of a file's end the identifier reads (PDF/A's metadata is often there). */
export const FORMAT_TAIL_BYTES = 64 * 1024;

const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

/** A PUID as PRONOM writes them. */
export const PUID_PATTERN = /^(x-)?fmt\/[0-9]{1,5}$/;

export function isPuid(value: unknown): value is string {
  return typeof value === "string" && PUID_PATTERN.test(value);
}

export function isFormatRisk(value: unknown): value is FormatRisk {
  return typeof value === "string" && (FORMAT_RISKS as readonly string[]).includes(value);
}

const UNIDENTIFIED: FileFormat = Object.freeze({
  puid: null,
  name: "Unidentified",
  version: null,
  mediaType: "application/octet-stream",
  risk: "unidentified",
});

function format(
  puid: string | null,
  name: string,
  version: string | null,
  mediaType: string,
  risk: FormatRisk,
): FileFormat {
  return Object.freeze({ puid, name, version, mediaType, risk });
}

/** Bytes as one character each (U+0000 to U+00FF): TextDecoder's "latin1" is windows-1252. */
function text(bytes: Uint8Array, start = 0, end = bytes.length): string {
  const part = bytes.subarray(Math.max(0, start), Math.max(0, Math.min(end, bytes.length)));
  let out = "";
  for (let i = 0; i < part.length; i += 8192) {
    out += String.fromCharCode(...part.subarray(i, i + 8192));
  }
  return out;
}

function startsWith(bytes: Uint8Array, prefix: readonly number[], at = 0): boolean {
  if (bytes.length < at + prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) if (bytes[at + i] !== prefix[i]) return false;
  return true;
}

function u16be(b: Uint8Array, at: number): number {
  return ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
}

function u32le(b: Uint8Array, at: number): number {
  return (
    ((b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16)) +
    (b[at + 3] ?? 0) * 0x1000000
  );
}

/**
 * Identifies a file from its first bytes (`head`, up to
 * `FORMAT_HEAD_BYTES`) and last bytes (`tail`, up to `FORMAT_TAIL_BYTES`;
 * omit it when the head is the whole file).
 */
export function identifyFormat(head: Uint8Array, tail?: Uint8Array): FileFormat {
  const h = head.subarray(0, FORMAT_HEAD_BYTES);
  const t = (tail ?? head).subarray(Math.max(0, (tail ?? head).length - FORMAT_TAIL_BYTES));
  if (h.length === 0) return UNIDENTIFIED;
  return (
    image(h) ??
    audioVideo(h) ??
    container(h, t) ??
    // After what starts with a mark of its own: a PDF's may come up to 1,024
    // bytes in, and so may one packed whole in a ZIP.
    pdf(h, t) ??
    markup(h) ??
    plainText(h) ??
    UNIDENTIFIED
  );
}

function image(h: Uint8Array): FileFormat | undefined {
  if (startsWith(h, [0xff, 0xd8, 0xff])) return jpeg(h);
  if (startsWith(h, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return png(h);
  if (startsWith(h, [0x49, 0x49, 0x2a, 0x00]) || startsWith(h, [0x4d, 0x4d, 0x00, 0x2a])) {
    return format("fmt/353", "Tagged Image File Format", null, "image/tiff", "preferred");
  }
  if (startsWith(h, [0x49, 0x49, 0x2b, 0x00]) || startsWith(h, [0x4d, 0x4d, 0x00, 0x2b])) {
    // BigTIFF has no PRONOM entry in the data this table was checked against.
    return format(null, "BigTIFF", null, "image/tiff", "acceptable");
  }
  const head6 = text(h, 0, 6);
  if (head6 === "GIF87a")
    return format("fmt/3", "Graphics Interchange Format", "87a", "image/gif", "acceptable");
  if (head6 === "GIF89a")
    return format("fmt/4", "Graphics Interchange Format", "89a", "image/gif", "acceptable");
  // JPEG 2000: the signature box, then the file type box's brand.
  if (startsWith(h, [0x00, 0x00, 0x00, 0x0c, 0x6a, 0x50, 0x20, 0x20, 0x0d, 0x0a, 0x87, 0x0a])) {
    const brand = text(h, 20, 24);
    if (brand === "jpx ")
      return format("fmt/151", "JPX (JPEG 2000 part 2)", null, "image/jpx", "acceptable");
    if (brand === "mjp2")
      return format("fmt/337", "MJ2 (Motion JPEG 2000)", null, "video/mj2", "acceptable");
    return format("x-fmt/392", "JP2 (JPEG 2000 part 1)", null, "image/jp2", "preferred");
  }
  if (text(h, 0, 4) === "8BPS") {
    const version = u16be(h, 4);
    if (version === 2)
      return format(
        "fmt/996",
        "Adobe Photoshop Large Document Format",
        null,
        "image/vnd.adobe.photoshop",
        "at_risk",
      );
    return format("x-fmt/92", "Adobe Photoshop", null, "image/vnd.adobe.photoshop", "at_risk");
  }
  if (text(h, 0, 2) === "BM" && h.length >= 18) return bmp(h);
  // ICONDIR: reserved 0, type 1, a count, and its first entry's reserved byte 0.
  if (
    startsWith(h, [0x00, 0x00, 0x01, 0x00]) &&
    h.length >= 22 &&
    u16be(h, 4) !== 0 &&
    h[9] === 0
  ) {
    return format("x-fmt/418", "Icon file format", null, "image/vnd.microsoft.icon", "at_risk");
  }
  if (text(h, 0, 8) === "AT&TFORM")
    return format("fmt/255", "DjVu File Format", null, "image/vnd.djvu", "at_risk");
  if (text(h, 0, 4) === "RIFF" && text(h, 8, 12) === "WEBP") {
    const kind = text(h, 12, 16);
    if (kind === "VP8 ") return format("fmt/566", "WebP", "Lossy", "image/webp", "acceptable");
    if (kind === "VP8L") return format("fmt/567", "WebP", "Lossless", "image/webp", "acceptable");
    if (kind === "VP8X") return format("fmt/568", "WebP", "Extended", "image/webp", "acceptable");
    return format(null, "WebP", null, "image/webp", "acceptable");
  }
  const brand = ftypBrand(h);
  if (brand !== undefined) {
    if (["mif1", "msf1", "heic", "heix", "heim", "heis", "hevc", "hevx"].includes(brand)) {
      return format(
        "fmt/1101",
        "High Efficiency Image File Format",
        null,
        brand.startsWith("he") ? "image/heic" : "image/heif",
        "at_risk",
      );
    }
    if (brand === "avif" || brand === "avis") {
      return format(null, "AV1 Image File Format", null, "image/avif", "at_risk");
    }
  }
  return undefined;
}

/**
 * JPEG: Exif by its version tag (0x9000) as PRONOM's signatures find it,
 * else JFIF by its APP0 version, else PRONOM's raw JPEG stream.
 */
function jpeg(h: Uint8Array): FileFormat {
  if (h[3] === 0xe1 && text(h, 6, 12) === "Exif\0\0") {
    const segmentEnd = Math.min(h.length, 4 + u16be(h, 4));
    const segment = text(h, 12, segmentEnd);
    // Tag 0x9000, type UNDEFINED (7), count 4, the four ASCII digits inline.
    const digitsAfter = (tag: string): string | undefined => {
      const at = segment.indexOf(tag);
      const digits = at < 0 ? "" : segment.slice(at + tag.length, at + tag.length + 4);
      return /^0[0-9]{3}$/.test(digits) ? digits : undefined;
    };
    const big = digitsAfter(String.fromCharCode(0x90, 0, 0, 7, 0, 0, 0, 4));
    const little = digitsAfter(String.fromCharCode(0, 0x90, 7, 0, 4, 0, 0, 0));
    const exif = (text(h, 12, 14) === "MM" ? big : little) ?? big ?? little;
    const name = "Exchangeable Image File Format (Compressed)";
    if (exif === "0200") return format("x-fmt/398", name, "2.0", "image/jpeg", "acceptable");
    if (exif === "0210") return format("x-fmt/390", name, "2.1", "image/jpeg", "acceptable");
    if (exif === "0220") return format("x-fmt/391", name, "2.2", "image/jpeg", "acceptable");
    if (exif === "0221") return format("fmt/645", name, "2.2.1", "image/jpeg", "acceptable");
    if (exif?.startsWith("023") === true) {
      return format("fmt/1507", name, "2.3.x", "image/jpeg", "acceptable");
    }
  }
  if (h[3] === 0xe0 && text(h, 6, 11) === "JFIF\0") {
    const major = h[11];
    const minor = h[12];
    if (major === 1 && minor === 0)
      return format("fmt/42", "JPEG File Interchange Format", "1.00", "image/jpeg", "acceptable");
    if (major === 1 && minor === 1)
      return format("fmt/43", "JPEG File Interchange Format", "1.01", "image/jpeg", "acceptable");
    if (major === 1 && minor === 2)
      return format("fmt/44", "JPEG File Interchange Format", "1.02", "image/jpeg", "acceptable");
  }
  return format("fmt/41", "Raw JPEG Stream", null, "image/jpeg", "acceptable");
}

/** PNG: the version by the chunks each version introduced, as PRONOM's signatures tell them. */
function png(h: Uint8Array): FileFormat {
  const chunks = new Set<string>();
  let at = 8;
  while (at + 8 <= h.length && chunks.size < 1000) {
    const length =
      (h[at] ?? 0) * 0x1000000 +
      (((h[at + 1] ?? 0) << 16) | ((h[at + 2] ?? 0) << 8) | (h[at + 3] ?? 0));
    const type = text(h, at + 4, at + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) break;
    chunks.add(type);
    if (type === "IDAT" || type === "IEND") break;
    at += 12 + length;
  }
  const name = "Portable Network Graphics";
  if (chunks.has("iTXt")) return format("fmt/13", name, "1.2", "image/png", "preferred");
  if (chunks.has("iCCP") || chunks.has("sPLT") || chunks.has("sRGB")) {
    return format("fmt/12", name, "1.1", "image/png", "preferred");
  }
  return format("fmt/11", name, "1.0", "image/png", "preferred");
}

function bmp(h: Uint8Array): FileFormat | undefined {
  const header = u32le(h, 14);
  const name = "Windows Bitmap";
  if (header === 12) return format("fmt/115", name, "2.0", "image/bmp", "at_risk");
  if (header === 40) return format("fmt/116", name, "3.0", "image/bmp", "at_risk");
  if (header === 108) return format("fmt/118", name, "4.0", "image/bmp", "at_risk");
  if (header === 124) return format("fmt/119", name, "5.0", "image/bmp", "at_risk");
  // Any other header size: not a bitmap Oculus knows (text starting "BM", say).
  return undefined;
}

const PDF_VERSIONS: Readonly<Record<string, string>> = Object.freeze({
  "1.0": "fmt/14",
  "1.1": "fmt/15",
  "1.2": "fmt/16",
  "1.3": "fmt/17",
  "1.4": "fmt/18",
  "1.5": "fmt/19",
  "1.6": "fmt/20",
  "1.7": "fmt/276",
  "2.0": "fmt/1129",
});

const PDFA: Readonly<Record<string, string>> = Object.freeze({
  "1a": "fmt/95",
  "1b": "fmt/354",
  "2a": "fmt/476",
  "2b": "fmt/477",
  "2u": "fmt/478",
  "3a": "fmt/479",
  "3b": "fmt/480",
  "3u": "fmt/481",
});

/**
 * PDF: its header's version; PDF/A when its XMP metadata (read in the head
 * or the tail, uncompressed as PDF/A requires) names a part and a
 * conformance level PRONOM has an entry for.
 */
function pdf(h: Uint8Array, t: Uint8Array): FileFormat | undefined {
  const start = text(h, 0, 1024).indexOf("%PDF-");
  if (start < 0) return undefined;
  const version = /^%PDF-([12]\.[0-9])/.exec(text(h, start, start + 8))?.[1] ?? null;
  const claim = pdfaClaim(text(h)) ?? pdfaClaim(text(t));
  if (claim !== undefined && version?.startsWith("1.") === true) {
    const puid = PDFA[claim];
    if (puid !== undefined) {
      return format(
        puid,
        "Acrobat PDF/A - Portable Document Format",
        claim,
        "application/pdf",
        "preferred",
      );
    }
  }
  if (version !== null) {
    const puid = PDF_VERSIONS[version];
    if (puid !== undefined) {
      const name =
        version === "2.0"
          ? "PDF 2.0 - Portable Document Format"
          : `Acrobat PDF ${version} - Portable Document Format`;
      return format(puid, name, version, "application/pdf", "acceptable");
    }
  }
  return format(null, "Portable Document Format", version, "application/pdf", "acceptable");
}

/** "1b", "2u", … from XMP's pdfaid:part and pdfaid:conformance, as attributes or elements. */
function pdfaClaim(s: string): string | undefined {
  if (!s.includes("http://www.aiim.org/pdfa/ns/id/")) return undefined;
  const part = /pdfaid:part\s*(?:=\s*["']|>)\s*([1-4])\s*["'<]/.exec(s)?.[1];
  const level = /pdfaid:conformance\s*(?:=\s*["']|>)\s*([ABUabu])\s*["'<]/.exec(s)?.[1];
  if (part === undefined || level === undefined) return undefined;
  return `${part}${level.toLowerCase()}`;
}

function audioVideo(h: Uint8Array): FileFormat | undefined {
  const four = text(h, 0, 4);
  if (four === "RIFF" && text(h, 8, 12) === "WAVE") return wave(h);
  if (four === "RIFF" && text(h, 8, 12) === "AVI ") {
    return format("fmt/5", "Audio/Video Interleaved Format", null, "video/x-msvideo", "at_risk");
  }
  if (four === "FORM" && text(h, 8, 12) === "AIFF")
    return format("x-fmt/135", "Audio Interchange File Format", null, "audio/aiff", "preferred");
  if (four === "FORM" && text(h, 8, 12) === "AIFC") {
    return format(
      "x-fmt/136",
      "Audio Interchange File Format (compressed)",
      null,
      "audio/x-aiff",
      "acceptable",
    );
  }
  if (four === "fLaC")
    return format("fmt/279", "FLAC (Free Lossless Audio Codec)", null, "audio/flac", "preferred");
  if (four === "OggS") {
    const page = text(h, 0, 512);
    if (page.includes("\x80theora"))
      return format("fmt/945", "Ogg Theora Video", null, "video/ogg", "acceptable");
    if (page.includes("\x01vorbis"))
      return format(
        "fmt/203",
        "Ogg Vorbis Codec Compressed Multimedia File",
        null,
        "audio/ogg",
        "acceptable",
      );
    if (page.includes("OpusHead"))
      return format(
        "fmt/946",
        "Ogg Opus Codec Compressed Multimedia File",
        null,
        "audio/ogg",
        "acceptable",
      );
    if (page.includes("\x7fFLAC"))
      return format(
        "fmt/947",
        "Ogg FLAC Compressed Multimedia File",
        null,
        "audio/ogg",
        "acceptable",
      );
    return format("fmt/944", "Ogg Multimedia Container", null, "application/ogg", "acceptable");
  }
  if (startsWith(h, [0x1a, 0x45, 0xdf, 0xa3])) {
    if (text(h, 0, 64).includes("webm"))
      return format("fmt/573", "WebM", null, "video/webm", "acceptable");
    return format("fmt/569", "Matroska", null, "video/x-matroska", "acceptable");
  }
  // Every brand `ftypBrand` knows but the pictures' (`image` came first).
  const brand = ftypBrand(h);
  if (brand !== undefined) {
    if (brand === "qt  ")
      return format("x-fmt/384", "Quicktime", null, "video/quicktime", "acceptable");
    if (brand.startsWith("3g"))
      return format("fmt/357", "3GPP Audio/Video File", null, "video/3gpp", "at_risk");
    return format(
      "fmt/199",
      "MPEG-4 Media File",
      null,
      brand.startsWith("M4A") || brand.startsWith("M4B") ? "audio/mp4" : "video/mp4",
      "acceptable",
    );
  }
  if (text(h, 4, 8) === "moov" || text(h, 4, 8) === "mdat") {
    return format("x-fmt/384", "Quicktime", null, "video/quicktime", "acceptable");
  }
  if (text(h, 0, 3) === "ID3" || mpegAudioFrames(h)) {
    return format("fmt/134", "MPEG 1/2 Audio Layer 3", null, "audio/mpeg", "acceptable");
  }
  return undefined;
}

/** Two MPEG audio layer III frame headers in a row at the start, as PRONOM's signature asks for several. */
function mpegAudioFrames(h: Uint8Array): boolean {
  const sync = (at: number) =>
    h[at] === 0xff &&
    [0xfb, 0xfa, 0xf3, 0xf2, 0xe3].includes(h[at + 1] ?? 0) &&
    ((h[at + 2] ?? 0) & 0xf0) !== 0xf0;
  if (!sync(0)) return false;
  for (let at = 46; at <= Math.min(h.length - 3, 1440); at++) if (sync(at)) return true;
  return false;
}

/** WAVE: Broadcast WAVE by its `bext` chunk's version, else by the `fmt ` chunk's shape. */
function wave(h: Uint8Array): FileFormat {
  let at = 12;
  let fmtSize: number | undefined;
  let fmtTag: number | undefined;
  let bextVersion: number | undefined;
  for (let n = 0; n < 64 && at + 8 <= h.length; n++) {
    const id = text(h, at, at + 4);
    const size = u32le(h, at + 4);
    if (id === "fmt ") {
      fmtSize = size;
      fmtTag = (h[at + 8] ?? 0) | ((h[at + 9] ?? 0) << 8);
    } else if (id === "bext" && at + 8 + 348 <= h.length) {
      bextVersion = (h[at + 8 + 346] ?? 0) | ((h[at + 8 + 347] ?? 0) << 8);
    } else if (id === "data") {
      break;
    }
    at += 8 + size + (size % 2);
  }
  if (bextVersion === 0)
    return format("fmt/1", "Broadcast WAVE", "0 Generic", "audio/wav", "preferred");
  if (bextVersion === 1)
    return format("fmt/2", "Broadcast WAVE", "1 Generic", "audio/wav", "preferred");
  if (bextVersion === 2)
    return format("fmt/527", "Broadcast WAVE", "2 Generic", "audio/wav", "preferred");
  if (fmtTag === 0xfffe)
    return format(
      "fmt/143",
      "Waveform Audio (WAVEFORMATEXTENSIBLE)",
      null,
      "audio/wav",
      "preferred",
    );
  if (fmtSize === 16 && fmtTag === 1)
    return format("fmt/141", "Waveform Audio (PCMWAVEFORMAT)", null, "audio/wav", "preferred");
  if (fmtSize !== undefined && fmtSize !== 16)
    return format("fmt/142", "Waveform Audio (WAVEFORMATEX)", null, "audio/wav", "preferred");
  return format("fmt/6", "Waveform Audio", null, "audio/wav", "preferred");
}

const OOXML: readonly (readonly [string, FileFormat])[] = Object.freeze([
  [
    "word/",
    format(
      "fmt/412",
      "Microsoft Word for Windows",
      "2007 onwards",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "acceptable",
    ),
  ],
  [
    "xl/",
    format(
      "fmt/214",
      "Microsoft Excel for Windows",
      "2007 onwards",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "acceptable",
    ),
  ],
  [
    "ppt/",
    format(
      "fmt/215",
      "Microsoft Powerpoint for Windows",
      "2007 onwards",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "acceptable",
    ),
  ],
]);

const ODF: Readonly<Record<string, string>> = Object.freeze({
  "application/vnd.oasis.opendocument.text": "OpenDocument Text",
  "application/vnd.oasis.opendocument.spreadsheet": "OpenDocument Spreadsheet",
  "application/vnd.oasis.opendocument.presentation": "OpenDocument Presentation",
});

const LOCAL_HEADER = [0x50, 0x4b, 0x03, 0x04];
const CENTRAL_HEADER = [0x50, 0x4b, 0x01, 0x02];

/** Where `sig` next starts in `b` at or after `from`, or -1. */
function indexOfBytes(b: Uint8Array, sig: readonly number[], from: number): number {
  for (let at = Math.max(0, from); at + sig.length <= b.length; at++) {
    if (b[at] === sig[0] && startsWith(b, sig, at)) return at;
  }
  return -1;
}

/**
 * The names of a ZIP's entries: from the local headers in the head (an
 * entry whose size comes after its data, bit 3, is passed by looking for
 * the next header), and from the central directory's entries in the tail.
 * At most 400 names.
 */
function zipNames(h: Uint8Array, t: Uint8Array): string[] {
  const names: string[] = [];
  let at = 0;
  while (at + 30 <= h.length && names.length < 200 && startsWith(h, LOCAL_HEADER, at)) {
    const flags = (h[at + 6] ?? 0) | ((h[at + 7] ?? 0) << 8);
    const compressed = u32le(h, at + 18);
    const nameLength = (h[at + 26] ?? 0) | ((h[at + 27] ?? 0) << 8);
    const extraLength = (h[at + 28] ?? 0) | ((h[at + 29] ?? 0) << 8);
    names.push(text(h, at + 30, at + 30 + nameLength));
    const dataAt = at + 30 + nameLength + extraLength;
    at = (flags & 0x08) !== 0 ? indexOfBytes(h, LOCAL_HEADER, dataAt) : dataAt + compressed;
    if (at < 0) break;
  }
  let c = indexOfBytes(t, CENTRAL_HEADER, 0);
  while (c >= 0 && c + 46 <= t.length && names.length < 400) {
    const nameLength = (t[c + 28] ?? 0) | ((t[c + 29] ?? 0) << 8);
    const extraLength = (t[c + 30] ?? 0) | ((t[c + 31] ?? 0) << 8);
    const commentLength = (t[c + 32] ?? 0) | ((t[c + 33] ?? 0) << 8);
    names.push(text(t, c + 46, c + 46 + nameLength));
    const next = c + 46 + nameLength + extraLength + commentLength;
    c = startsWith(t, CENTRAL_HEADER, next) ? next : -1;
  }
  return names;
}

function container(h: Uint8Array, t: Uint8Array): FileFormat | undefined {
  if (startsWith(h, [0x50, 0x4b, 0x03, 0x04])) {
    const names = zipNames(h, t);
    const first = names[0];
    if (first === "mimetype") {
      // ODF and EPUB keep their media type, stored, as the first entry's data.
      const nameLength = (h[26] ?? 0) | ((h[27] ?? 0) << 8);
      const extraLength = (h[28] ?? 0) | ((h[29] ?? 0) << 8);
      const size = u32le(h, 18);
      const start = 30 + nameLength + extraLength;
      const type = text(h, start, start + Math.min(size, 100)).trim();
      if (type === "application/epub+zip")
        return format("fmt/483", "ePub format", null, type, "acceptable");
      const odf = Object.hasOwn(ODF, type) ? ODF[type] : undefined;
      if (odf !== undefined) return format(null, odf, null, type, "acceptable");
    }
    if (names.includes("[Content_Types].xml")) {
      for (const [prefix, found] of OOXML) {
        if (names.some((n) => n.startsWith(prefix))) return found;
      }
      return format(
        "fmt/189",
        "Microsoft Office Open XML",
        "2007 onwards",
        "application/zip",
        "acceptable",
      );
    }
    return format("x-fmt/263", "ZIP Format", null, "application/zip", "at_risk");
  }
  if (startsWith(h, [0x50, 0x4b, 0x05, 0x06]))
    return format("x-fmt/263", "ZIP Format", null, "application/zip", "at_risk");
  if (startsWith(h, [0x1f, 0x8b]))
    return format("x-fmt/266", "GZIP Format", null, "application/gzip", "at_risk");
  if (startsWith(h, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]))
    return format("fmt/484", "7Zip format", null, "application/x-7z-compressed", "at_risk");
  if (startsWith(h, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    // Word 97, Excel 97 and the rest share this container; which one is
    // inside needs its directory read (Siegfried's container signatures).
    return format(
      "fmt/111",
      "OLE2 Compound Document Format",
      null,
      "application/x-ole-storage",
      "at_risk",
    );
  }
  if (text(h, 0, 5) === "{\\rtf")
    return format(null, "Rich Text Format", null, "application/rtf", "acceptable");
  return undefined;
}

/** The text after any leading comments (at most 100), each skipped with `indexOf`. */
function afterComments(s: string): string {
  let rest = s;
  for (let n = 0; n < 100 && rest.startsWith("<!--"); n++) {
    const end = rest.indexOf("-->", 4);
    if (end < 0) return "";
    rest = rest.slice(end + 3).trimStart();
  }
  return rest;
}

/** The text after an XML declaration, processing instructions, a doctype and comments. */
function afterProlog(s: string): string {
  let rest = s;
  for (let n = 0; n < 100; n++) {
    rest = afterComments(rest);
    if (rest.startsWith("<?") || rest.startsWith("<!DOCTYPE") || rest.startsWith("<!doctype")) {
      // A doctype with an internal subset ends at "]>": rare; an SVG with
      // one is still found by its root after it.
      const end = rest.indexOf(rest.startsWith("<?") ? "?>" : ">");
      if (end < 0) return "";
      rest = rest.slice(end + (rest.startsWith("<?") ? 2 : 1)).trimStart();
      continue;
    }
    return rest;
  }
  return rest;
}

function markup(h: Uint8Array): FileFormat | undefined {
  let s = text(h, 0, 4096);
  if (s.startsWith("\xef\xbb\xbf")) s = s.slice(3);
  s = s.trimStart();
  const declared = /^<\?xml\s+version\s*=\s*["']1\.0["']/.test(s);
  // The root element: after the XML declaration, a doctype and comments,
  // skipped in one pass each (no pattern that can backtrack).
  const root = afterProlog(s);
  if (/^<svg[\s>]/.test(root)) {
    const version = /<svg[^>]*\sversion\s*=\s*["'](1\.[01])["']/.exec(s)?.[1];
    if (declared && version === "1.1")
      return format("fmt/92", "Scalable Vector Graphics", "1.1", "image/svg+xml", "acceptable");
    if (declared && version === "1.0")
      return format("fmt/91", "Scalable Vector Graphics", "1.0", "image/svg+xml", "acceptable");
    return format(null, "Scalable Vector Graphics", null, "image/svg+xml", "acceptable");
  }
  const page = afterComments(s);
  if (/^<!doctype\s+html[\s>]/i.test(page) || /^<html[\s>]/i.test(root)) {
    if (/^<!doctype\s+html\s*>/i.test(page))
      return format("fmt/471", "Hypertext Markup Language", "5", "text/html", "acceptable");
    return format("fmt/96", "Hypertext Markup Language", null, "text/html", "acceptable");
  }
  if (declared)
    return format("fmt/101", "Extensible Markup Language", "1.0", "application/xml", "preferred");
  return undefined;
}

/** Text: no NUL, and valid UTF-8 (or plain 7-bit) in what was read; or UTF-16 with its mark. */
function plainText(h: Uint8Array): FileFormat | undefined {
  const sample = h.subarray(0, 64 * 1024);
  if (isUtf16Text(sample)) {
    return format("x-fmt/111", "Plain Text File", null, "text/plain", "preferred");
  }
  if (sample.includes(0)) return undefined;
  let controls = 0;
  for (const b of sample)
    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c) controls++;
  if (controls > sample.length / 100) return undefined;
  // A sequence cut by the read's end isn't a sign of anything else.
  let end = sample.length;
  for (let back = 1; back <= 3 && back <= sample.length; back++) {
    const b = sample[sample.length - back] ?? 0;
    if ((b & 0xc0) === 0xc0) {
      end = sample.length - back;
      break;
    }
    if ((b & 0xc0) !== 0x80) break;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample.subarray(0, end));
  } catch {
    return undefined;
  }
  return format("x-fmt/111", "Plain Text File", null, "text/plain", "preferred");
}

/**
 * Every PUID the built-in table gives, with its risk class: a format
 * Siegfried names is classed as the table classes it, and one the table
 * doesn't know is `at_risk` (D-543: little-supported until someone says
 * otherwise).
 */
export const PUID_RISKS: Readonly<Record<string, FormatRisk>> = Object.freeze({
  "fmt/353": "preferred",
  "x-fmt/392": "preferred",
  "fmt/11": "preferred",
  "fmt/12": "preferred",
  "fmt/13": "preferred",
  "fmt/95": "preferred",
  "fmt/354": "preferred",
  "fmt/476": "preferred",
  "fmt/477": "preferred",
  "fmt/478": "preferred",
  "fmt/479": "preferred",
  "fmt/480": "preferred",
  "fmt/481": "preferred",
  "fmt/1": "preferred",
  "fmt/2": "preferred",
  "fmt/527": "preferred",
  "fmt/6": "preferred",
  "fmt/141": "preferred",
  "fmt/142": "preferred",
  "fmt/143": "preferred",
  "x-fmt/135": "preferred",
  "fmt/279": "preferred",
  "x-fmt/111": "preferred",
  "fmt/101": "preferred",
  "fmt/3": "acceptable",
  "fmt/4": "acceptable",
  "fmt/41": "acceptable",
  "fmt/42": "acceptable",
  "fmt/43": "acceptable",
  "fmt/44": "acceptable",
  "x-fmt/398": "acceptable",
  "x-fmt/390": "acceptable",
  "x-fmt/391": "acceptable",
  "fmt/645": "acceptable",
  "fmt/1507": "acceptable",
  "fmt/151": "acceptable",
  "fmt/337": "acceptable",
  "fmt/566": "acceptable",
  "fmt/567": "acceptable",
  "fmt/568": "acceptable",
  "fmt/14": "acceptable",
  "fmt/15": "acceptable",
  "fmt/16": "acceptable",
  "fmt/17": "acceptable",
  "fmt/18": "acceptable",
  "fmt/19": "acceptable",
  "fmt/20": "acceptable",
  "fmt/276": "acceptable",
  "fmt/1129": "acceptable",
  "x-fmt/136": "acceptable",
  "fmt/203": "acceptable",
  "fmt/946": "acceptable",
  "fmt/947": "acceptable",
  "fmt/945": "acceptable",
  "fmt/944": "acceptable",
  "fmt/573": "acceptable",
  "fmt/569": "acceptable",
  "x-fmt/384": "acceptable",
  "fmt/199": "acceptable",
  "fmt/134": "acceptable",
  "fmt/412": "acceptable",
  "fmt/214": "acceptable",
  "fmt/215": "acceptable",
  "fmt/189": "acceptable",
  "fmt/483": "acceptable",
  "fmt/91": "acceptable",
  "fmt/92": "acceptable",
  "fmt/96": "acceptable",
  "fmt/471": "acceptable",
  "fmt/1101": "at_risk",
  "x-fmt/92": "at_risk",
  "fmt/996": "at_risk",
  "fmt/115": "at_risk",
  "fmt/116": "at_risk",
  "fmt/118": "at_risk",
  "fmt/119": "at_risk",
  "x-fmt/418": "at_risk",
  "fmt/255": "at_risk",
  "fmt/5": "at_risk",
  "fmt/357": "at_risk",
  "x-fmt/263": "at_risk",
  "x-fmt/266": "at_risk",
  "fmt/484": "at_risk",
  "fmt/111": "at_risk",
});

/**
 * A PUID's risk class: the table's; for one the table doesn't know, the
 * built-in answer's when that found the same kind of file (the same media
 * type: GeoTIFF for a TIFF, say), else at risk.
 */
function riskOfPuid(puid: string, mediaType: string | null, builtIn: FileFormat): FormatRisk {
  if (Object.hasOwn(PUID_RISKS, puid)) return PUID_RISKS[puid] ?? "at_risk";
  if (builtIn.risk !== "unidentified" && mediaType !== null && builtIn.mediaType === mediaType) {
    return builtIn.risk;
  }
  return "at_risk";
}

/**
 * Reads Siegfried's JSON (`sf -json`) for one file: its first match from
 * PRONOM, or undefined when it found none (`UNKNOWN`) or the answer isn't
 * one Oculus understands: the built-in answer then stands. Siegfried says
 * nothing of risk: the class comes from `PUID_RISKS`.
 */
export function readSiegfriedAnswer(
  json: unknown,
  builtIn: FileFormat,
): (FileFormat & { readonly identifier: string }) | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  const top = json as Record<string, unknown>;
  const files = top.files;
  if (!Array.isArray(files) || files.length !== 1) return undefined;
  const file = files[0] as Record<string, unknown> | null;
  const matches = file?.matches;
  if (!Array.isArray(matches)) return undefined;
  const pronom = matches.find(
    (m): m is Record<string, unknown> =>
      typeof m === "object" && m !== null && (m as Record<string, unknown>).ns === "pronom",
  );
  if (pronom === undefined) return undefined;
  const version = typeof top.siegfried === "string" ? top.siegfried.slice(0, 20) : "";
  const signature = typeof top.signature === "string" ? top.signature.slice(0, 40) : "";
  if (!/^[0-9A-Za-z._-]*$/.test(version) || !/^[0-9A-Za-z ._-]*$/.test(signature)) return undefined;
  const identifier = `siegfried ${version}${signature === "" ? "" : ` (${signature})`}`.trim();
  const id = pronom.id;
  const clean = (v: unknown, max: number): string | null =>
    typeof v === "string" && v.trim() !== "" && !/[\p{Cc}\p{Cf}]/u.test(v)
      ? v.trim().slice(0, max)
      : null;
  // No match, or one Oculus can't read: the built-in answer stands.
  if (!isPuid(id)) return undefined;
  const first = clean(pronom.mime, 127)?.split(",")[0]?.trim() ?? "";
  const mime = MEDIA_TYPE.test(first) ? first : null;
  return Object.freeze({
    puid: id,
    name: clean(pronom.format, 200) ?? id,
    version: clean(pronom.version, 60),
    mediaType: mime ?? builtIn.mediaType,
    risk: riskOfPuid(id, mime, builtIn),
    identifier,
  });
}
