/**
 * Normalization rules (S-592, D-772): which preservation copy and which
 * access copy can be made from a format, and which of the server's programs
 * makes it. A preservation copy keeps everything it can in a format chosen
 * to last (a baseline TIFF of an image, a PDF/A of a document); an access
 * copy is a smaller picture to look at or send (JPEG or WebP). The original
 * is never changed.
 *
 * Pure: no I/O, no clock.
 */

export const MASTERS = ["none", "tiff", "pdfa"] as const;
export type MasterKind = (typeof MASTERS)[number];
export const ACCESS_KINDS = ["none", "jpeg", "webp"] as const;
export type AccessKind = (typeof ACCESS_KINDS)[number];

/** What a copy is for. */
export type CopyRole = "preservation" | "access";
/** What a copy is made as. */
export type CopyTarget = Exclude<MasterKind | AccessKind, "none">;

/** Each target's media type and file name ending. */
export const COPY_TARGETS: Readonly<
  Record<CopyTarget, { readonly mediaType: string; readonly extension: string }>
> = Object.freeze({
  tiff: { mediaType: "image/tiff", extension: "tif" },
  pdfa: { mediaType: "application/pdf", extension: "pdf" },
  jpeg: { mediaType: "image/jpeg", extension: "jpg" },
  webp: { mediaType: "image/webp", extension: "webp" },
});

/** Office documents a PDF/A is made from (by LibreOffice). */
export const OFFICE_TYPES: ReadonlySet<string> = new Set([
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  // Word 97, Excel 97 and the rest share this container.
  "application/x-ole-storage",
  "application/rtf",
  "text/rtf",
]);

const PDFA_KEYS = new Set([
  "fmt/95",
  "fmt/354",
  "fmt/476",
  "fmt/477",
  "fmt/478",
  "fmt/479",
  "fmt/480",
  "fmt/481",
]);

function isPicture(mediaType: string): boolean {
  return mediaType.startsWith("image/") && mediaType !== "image/svg+xml";
}

/** The preservation copies a format may have, `none` first. */
export function mastersFor(key: string, mediaType: string): readonly MasterKind[] {
  if (isPicture(mediaType) && mediaType !== "image/tiff") return ["none", "tiff"];
  if (mediaType === "application/pdf" && !PDFA_KEYS.has(key)) return ["none", "pdfa"];
  if (OFFICE_TYPES.has(mediaType)) return ["none", "pdfa"];
  return ["none"];
}

/** The access copies a format may have, `none` first. */
export function accessFor(mediaType: string): readonly AccessKind[] {
  return isPicture(mediaType) ? ACCESS_KINDS : ["none"];
}

/** The server's programs that make copies. */
export type ConversionTool = "ghostscript" | "libreoffice" | "cwebp";
export type ConversionTools = Partial<Readonly<Record<ConversionTool, string>>>;

const SETTINGS: Readonly<Record<ConversionTool, string>> = {
  ghostscript: "OCULUS_GHOSTSCRIPT",
  libreoffice: "OCULUS_LIBREOFFICE",
  cwebp: "OCULUS_CWEBP",
};

/** The programs the operator named by full path; anything else is as if not named. */
export function conversionTools(
  env: Readonly<Record<string, string | undefined>>,
): ConversionTools {
  const out: Partial<Record<ConversionTool, string>> = {};
  for (const [tool, setting] of Object.entries(SETTINGS) as [ConversionTool, string][]) {
    const path = env[setting]?.trim() ?? "";
    // A full path, here or on Windows; never a bare name looked up in PATH.
    if (/^(\/|[A-Za-z]:[\\/])/.test(path) && !/[\0\r\n]/.test(path)) out[tool] = path;
  }
  return Object.freeze(out);
}

/** The program a copy needs, or undefined when Oculus makes it itself. */
export function toolFor(target: CopyTarget, mediaType: string): ConversionTool | undefined {
  if (target === "webp") return "cwebp";
  if (target === "pdfa") return mediaType === "application/pdf" ? "ghostscript" : "libreoffice";
  return undefined;
}

export function isMasterKind(value: unknown): value is MasterKind {
  return typeof value === "string" && (MASTERS as readonly string[]).includes(value);
}
export function isAccessKind(value: unknown): value is AccessKind {
  return typeof value === "string" && (ACCESS_KINDS as readonly string[]).includes(value);
}
