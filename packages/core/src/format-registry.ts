/**
 * The format-risk registry's starting list (S-590, D-770): every format the
 * built-in table (file-formats.ts) can name, by its key, with the reason for
 * its risk class. The key is the format's PRONOM identifier or, where it has
 * none, its media type. The class itself is the table's (`PUID_RISKS`, and
 * `UNNUMBERED_RISKS` here), so the two never disagree; an organization's
 * system managers put their own marks over it (migration 0780).
 *
 * A reason is a code, put in words by the admin's catalog. The classes and
 * reasons are Oculus's own, guided by the Library of Congress Recommended
 * Formats Statement: a planning aid, never a verdict on a file.
 *
 * Pure: no I/O, no clock.
 */
import { PUID_RISKS, isPuid, type FormatRisk } from "./file-formats.js";

/** Why a format is classed as it is. */
export const FORMAT_REASONS = [
  "open_standard",
  "lossless_sound",
  "plain_text",
  "pdf_a",
  "loses_detail",
  "documented",
  "pdf",
  "office",
  "codecs",
  "web",
  "one_company",
  "old",
  "few_readers",
  "package",
  "same_kind",
  "not_listed",
] as const;
export type FormatReason = (typeof FORMAT_REASONS)[number];

/** A class a format can be marked with (never "unidentified": that is a file's, not a format's). */
export type MarkableRisk = Exclude<FormatRisk, "unidentified">;
export const MARKABLE_RISKS: readonly MarkableRisk[] = Object.freeze([
  "preferred",
  "acceptable",
  "at_risk",
]);

export function isMarkableRisk(value: unknown): value is MarkableRisk {
  return typeof value === "string" && (MARKABLE_RISKS as readonly string[]).includes(value);
}

/** One format of the starting list. */
export interface RegistryFormat {
  /** The PUID, or the media type where the format has none. */
  readonly key: string;
  readonly puid: string | null;
  /** The media type it is usually served as. */
  readonly mediaType: string;
  readonly name: string;
  readonly version: string | null;
  readonly risk: MarkableRisk;
  readonly reason: FormatReason;
}

/** Formats with no PRONOM identifier in the built-in table, by media type. */
const UNNUMBERED: readonly (readonly [string, string, MarkableRisk, FormatReason])[] = [
  ["image/tiff", "BigTIFF", "acceptable", "few_readers"],
  ["image/webp", "WebP", "acceptable", "documented"],
  ["image/avif", "AV1 Image File Format", "at_risk", "few_readers"],
  ["application/pdf", "Portable Document Format", "acceptable", "pdf"],
  ["application/vnd.oasis.opendocument.text", "OpenDocument Text", "acceptable", "office"],
  [
    "application/vnd.oasis.opendocument.spreadsheet",
    "OpenDocument Spreadsheet",
    "acceptable",
    "office",
  ],
  [
    "application/vnd.oasis.opendocument.presentation",
    "OpenDocument Presentation",
    "acceptable",
    "office",
  ],
  ["application/rtf", "Rich Text Format", "acceptable", "office"],
  ["image/svg+xml", "Scalable Vector Graphics", "acceptable", "web"],
];

const EXIF = "Exchangeable Image File Format (Compressed)";
const JFIF = "JPEG File Interchange Format";
const PDFA = "Acrobat PDF/A - Portable Document Format";
const PNG = "Portable Network Graphics";
const BMP = "Windows Bitmap";

/** PUID, media type, name, version, reason. */
const NUMBERED: readonly (readonly [string, string, string, string | null, FormatReason])[] = [
  ["fmt/353", "image/tiff", "Tagged Image File Format", null, "open_standard"],
  ["x-fmt/392", "image/jp2", "JP2 (JPEG 2000 part 1)", null, "open_standard"],
  ["fmt/11", "image/png", PNG, "1.0", "open_standard"],
  ["fmt/12", "image/png", PNG, "1.1", "open_standard"],
  ["fmt/13", "image/png", PNG, "1.2", "open_standard"],
  ["fmt/95", "application/pdf", PDFA, "1a", "pdf_a"],
  ["fmt/354", "application/pdf", PDFA, "1b", "pdf_a"],
  ["fmt/476", "application/pdf", PDFA, "2a", "pdf_a"],
  ["fmt/477", "application/pdf", PDFA, "2b", "pdf_a"],
  ["fmt/478", "application/pdf", PDFA, "2u", "pdf_a"],
  ["fmt/479", "application/pdf", PDFA, "3a", "pdf_a"],
  ["fmt/480", "application/pdf", PDFA, "3b", "pdf_a"],
  ["fmt/481", "application/pdf", PDFA, "3u", "pdf_a"],
  ["fmt/1", "audio/wav", "Broadcast WAVE", "0 Generic", "lossless_sound"],
  ["fmt/2", "audio/wav", "Broadcast WAVE", "1 Generic", "lossless_sound"],
  ["fmt/527", "audio/wav", "Broadcast WAVE", "2 Generic", "lossless_sound"],
  ["fmt/6", "audio/wav", "Waveform Audio", null, "lossless_sound"],
  ["fmt/141", "audio/wav", "Waveform Audio (PCMWAVEFORMAT)", null, "lossless_sound"],
  ["fmt/142", "audio/wav", "Waveform Audio (WAVEFORMATEX)", null, "lossless_sound"],
  ["fmt/143", "audio/wav", "Waveform Audio (WAVEFORMATEXTENSIBLE)", null, "lossless_sound"],
  ["x-fmt/135", "audio/aiff", "Audio Interchange File Format", null, "lossless_sound"],
  ["fmt/279", "audio/flac", "FLAC (Free Lossless Audio Codec)", null, "lossless_sound"],
  ["x-fmt/111", "text/plain", "Plain Text File", null, "plain_text"],
  ["fmt/101", "application/xml", "Extensible Markup Language", "1.0", "plain_text"],
  ["fmt/3", "image/gif", "Graphics Interchange Format", "87a", "documented"],
  ["fmt/4", "image/gif", "Graphics Interchange Format", "89a", "documented"],
  ["fmt/41", "image/jpeg", "Raw JPEG Stream", null, "loses_detail"],
  ["fmt/42", "image/jpeg", JFIF, "1.00", "loses_detail"],
  ["fmt/43", "image/jpeg", JFIF, "1.01", "loses_detail"],
  ["fmt/44", "image/jpeg", JFIF, "1.02", "loses_detail"],
  ["x-fmt/398", "image/jpeg", EXIF, "2.0", "loses_detail"],
  ["x-fmt/390", "image/jpeg", EXIF, "2.1", "loses_detail"],
  ["x-fmt/391", "image/jpeg", EXIF, "2.2", "loses_detail"],
  ["fmt/645", "image/jpeg", EXIF, "2.2.1", "loses_detail"],
  ["fmt/1507", "image/jpeg", EXIF, "2.3.x", "loses_detail"],
  ["fmt/151", "image/jpx", "JPX (JPEG 2000 part 2)", null, "few_readers"],
  ["fmt/337", "video/mj2", "MJ2 (Motion JPEG 2000)", null, "few_readers"],
  ["fmt/566", "image/webp", "WebP", "Lossy", "loses_detail"],
  ["fmt/567", "image/webp", "WebP", "Lossless", "documented"],
  ["fmt/568", "image/webp", "WebP", "Extended", "documented"],
  ["fmt/14", "application/pdf", "Acrobat PDF 1.0 - Portable Document Format", "1.0", "pdf"],
  ["fmt/15", "application/pdf", "Acrobat PDF 1.1 - Portable Document Format", "1.1", "pdf"],
  ["fmt/16", "application/pdf", "Acrobat PDF 1.2 - Portable Document Format", "1.2", "pdf"],
  ["fmt/17", "application/pdf", "Acrobat PDF 1.3 - Portable Document Format", "1.3", "pdf"],
  ["fmt/18", "application/pdf", "Acrobat PDF 1.4 - Portable Document Format", "1.4", "pdf"],
  ["fmt/19", "application/pdf", "Acrobat PDF 1.5 - Portable Document Format", "1.5", "pdf"],
  ["fmt/20", "application/pdf", "Acrobat PDF 1.6 - Portable Document Format", "1.6", "pdf"],
  ["fmt/276", "application/pdf", "Acrobat PDF 1.7 - Portable Document Format", "1.7", "pdf"],
  ["fmt/1129", "application/pdf", "PDF 2.0 - Portable Document Format", "2.0", "pdf"],
  ["x-fmt/136", "audio/x-aiff", "Audio Interchange File Format (compressed)", null, "codecs"],
  ["fmt/203", "audio/ogg", "Ogg Vorbis Codec Compressed Multimedia File", null, "loses_detail"],
  ["fmt/946", "audio/ogg", "Ogg Opus Codec Compressed Multimedia File", null, "loses_detail"],
  ["fmt/947", "audio/ogg", "Ogg FLAC Compressed Multimedia File", null, "codecs"],
  ["fmt/945", "video/ogg", "Ogg Theora Video", null, "codecs"],
  ["fmt/944", "application/ogg", "Ogg Multimedia Container", null, "codecs"],
  ["fmt/573", "video/webm", "WebM", null, "codecs"],
  ["fmt/569", "video/x-matroska", "Matroska", null, "codecs"],
  ["x-fmt/384", "video/quicktime", "Quicktime", null, "codecs"],
  ["fmt/199", "video/mp4", "MPEG-4 Media File", null, "codecs"],
  ["fmt/134", "audio/mpeg", "MPEG 1/2 Audio Layer 3", null, "loses_detail"],
  [
    "fmt/412",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "Microsoft Word for Windows",
    "2007 onwards",
    "office",
  ],
  [
    "fmt/214",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Microsoft Excel for Windows",
    "2007 onwards",
    "office",
  ],
  [
    "fmt/215",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "Microsoft Powerpoint for Windows",
    "2007 onwards",
    "office",
  ],
  ["fmt/189", "application/zip", "Microsoft Office Open XML", "2007 onwards", "office"],
  ["fmt/483", "application/epub+zip", "ePub format", null, "web"],
  ["fmt/91", "image/svg+xml", "Scalable Vector Graphics", "1.0", "web"],
  ["fmt/92", "image/svg+xml", "Scalable Vector Graphics", "1.1", "web"],
  ["fmt/96", "text/html", "Hypertext Markup Language", null, "web"],
  ["fmt/471", "text/html", "Hypertext Markup Language", "5", "web"],
  ["fmt/1101", "image/heic", "High Efficiency Image File Format", null, "few_readers"],
  ["x-fmt/92", "image/vnd.adobe.photoshop", "Adobe Photoshop", null, "one_company"],
  [
    "fmt/996",
    "image/vnd.adobe.photoshop",
    "Adobe Photoshop Large Document Format",
    null,
    "one_company",
  ],
  ["fmt/115", "image/bmp", BMP, "2.0", "old"],
  ["fmt/116", "image/bmp", BMP, "3.0", "old"],
  ["fmt/118", "image/bmp", BMP, "4.0", "old"],
  ["fmt/119", "image/bmp", BMP, "5.0", "old"],
  ["x-fmt/418", "image/vnd.microsoft.icon", "Icon file format", null, "one_company"],
  ["fmt/255", "image/vnd.djvu", "DjVu File Format", null, "few_readers"],
  ["fmt/5", "video/x-msvideo", "Audio/Video Interleaved Format", null, "old"],
  ["fmt/357", "video/3gpp", "3GPP Audio/Video File", null, "old"],
  ["x-fmt/263", "application/zip", "ZIP Format", null, "package"],
  ["x-fmt/266", "application/gzip", "GZIP Format", null, "package"],
  ["fmt/484", "application/x-7z-compressed", "7Zip format", null, "package"],
  ["fmt/111", "application/x-ole-storage", "OLE2 Compound Document Format", null, "old"],
];

function classOf(puid: string): MarkableRisk {
  const risk = Object.hasOwn(PUID_RISKS, puid) ? PUID_RISKS[puid] : undefined;
  return isMarkableRisk(risk) ? risk : "at_risk";
}

/** The starting list, in the order it is written. */
export const FORMAT_REGISTRY: readonly RegistryFormat[] = Object.freeze([
  ...NUMBERED.map(([puid, mediaType, name, version, reason]) =>
    Object.freeze({ key: puid, puid, mediaType, name, version, risk: classOf(puid), reason }),
  ),
  ...UNNUMBERED.map(([key, name, risk, reason]) =>
    Object.freeze({ key, puid: null, mediaType: key, name, version: null, risk, reason }),
  ),
]);

const BY_KEY: ReadonlyMap<string, RegistryFormat> = new Map(FORMAT_REGISTRY.map((f) => [f.key, f]));

const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

/** A format's key: a PUID, or a media type. */
export function isFormatKey(value: unknown): value is string {
  return typeof value === "string" && (isPuid(value) || MEDIA_TYPE.test(value));
}

/**
 * Why a format identified as `risk` is classed so: the list's reason, or,
 * for a format it doesn't hold, that it was classed as others of its kind
 * or, at risk, that nobody has looked at it yet.
 */
export function formatReason(key: string, risk: FormatRisk): FormatReason {
  const listed = BY_KEY.get(key);
  if (listed?.risk === risk) return listed.reason;
  return risk === "at_risk" ? "not_listed" : "same_kind";
}
