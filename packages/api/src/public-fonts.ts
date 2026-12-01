/**
 * The fonts the public sites draw with (T-081b, D-073, D-132).
 *
 * - **Only fonts Oculus serves itself.** A theme names its fonts from core's
 *   closed list (`THEME_FONTS`); the bundled ones are files in
 *   `packages/api/fonts` (Latin subsets from @fontsource, unmodified), each
 *   listed with its SHA-256 and its SIL Open Font License text in the
 *   `FONTS.json` beside it, which the gate's license check reads. A public
 *   page never loads a font from anywhere else, so no font host learns who
 *   reads which page.
 * - **The stylesheet** (`fontFaces`) declares only the fonts the site's look
 *   uses, each at the weights bundled (400, 600 and 700 where the family
 *   has them; Atkinson Hyperlegible, Courier Prime and Space Mono have no
 *   600, DM Serif Display only 400), with `font-display: swap` so text shows at
 *   once in the fallback. Every stack ends in system fonts of the same kind.
 * - **The files** (`GET /site/fonts/:file`, public-pages.ts) are read once
 *   into memory (`loadPublicFonts`), by name from `BUNDLED_FONTS` only: the
 *   route answers an exact name in that table and nothing else, so no
 *   request reaches the file system. They go out through `fileReply`, so
 *   as `application/octet-stream` with the file replies' headers (browsers
 *   load fonts whatever their type; `font/woff2` isn't one of the types a
 *   stored file may be shown as, and isn't added for this).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ThemeFont } from "@oculus/core";

/** A font Oculus bundles: every font a theme may name but the reader's own. */
export type BundledFont = Exclude<ThemeFont, `system-${string}`>;

/** The weights bundled for each font. */
export type FontWeight = 400 | 600 | 700;

interface BundledFontInfo {
  /** The family name the stylesheet declares (quoted there). */
  readonly family: string;
  readonly weights: readonly FontWeight[];
  /** What the browser falls back to: system fonts of the same kind. */
  readonly fallback: string;
}

const SANS = '"Helvetica Neue", Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const ALL: readonly FontWeight[] = [400, 600, 700];

/** Every bundled font: its family, weights and fallback (one entry per bundled `THEME_FONTS` name). */
export const BUNDLED_FONTS: Readonly<Record<BundledFont, BundledFontInfo>> = Object.freeze({
  roboto: { family: "Roboto", weights: ALL, fallback: SANS },
  "open-sans": { family: "Open Sans", weights: ALL, fallback: SANS },
  "atkinson-hyperlegible": {
    family: "Atkinson Hyperlegible",
    weights: [400, 700],
    fallback: SANS,
  },
  lora: { family: "Lora", weights: ALL, fallback: SERIF },
  "nunito-sans": { family: "Nunito Sans", weights: ALL, fallback: SANS },
  "ibm-plex-sans": { family: "IBM Plex Sans", weights: ALL, fallback: SANS },
  "ibm-plex-mono": { family: "IBM Plex Mono", weights: ALL, fallback: MONO },
  "cormorant-garamond": { family: "Cormorant Garamond", weights: ALL, fallback: SERIF },
  inter: { family: "Inter", weights: ALL, fallback: SANS },
  // The fifteen other designed themes' fonts (T-110a, D-217): 400, 600 and
  // 700 where the family has them (Courier Prime and Space Mono have no 600,
  // DM Serif Display only 400).
  "playfair-display": { family: "Playfair Display", weights: ALL, fallback: SERIF },
  "source-serif-4": { family: "Source Serif 4", weights: ALL, fallback: SERIF },
  "zilla-slab": { family: "Zilla Slab", weights: ALL, fallback: SERIF },
  "courier-prime": { family: "Courier Prime", weights: [400, 700], fallback: MONO },
  fraunces: { family: "Fraunces", weights: ALL, fallback: SERIF },
  "public-sans": { family: "Public Sans", weights: ALL, fallback: SANS },
  archivo: { family: "Archivo", weights: ALL, fallback: SANS },
  "work-sans": { family: "Work Sans", weights: ALL, fallback: SANS },
  bitter: { family: "Bitter", weights: ALL, fallback: SERIF },
  karla: { family: "Karla", weights: ALL, fallback: SANS },
  "libre-baskerville": { family: "Libre Baskerville", weights: ALL, fallback: SERIF },
  "barlow-condensed": { family: "Barlow Condensed", weights: ALL, fallback: SANS },
  barlow: { family: "Barlow", weights: ALL, fallback: SANS },
  "space-grotesk": { family: "Space Grotesk", weights: ALL, fallback: SANS },
  "space-mono": { family: "Space Mono", weights: [400, 700], fallback: MONO },
  "dm-serif-display": { family: "DM Serif Display", weights: [400], fallback: SERIF },
  "dm-sans": { family: "DM Sans", weights: ALL, fallback: SANS },
  merriweather: { family: "Merriweather", weights: ALL, fallback: SERIF },
  "libre-franklin": { family: "Libre Franklin", weights: ALL, fallback: SANS },
  manrope: { family: "Manrope", weights: ALL, fallback: SANS },
  "jetbrains-mono": { family: "JetBrains Mono", weights: ALL, fallback: MONO },
  newsreader: { family: "Newsreader", weights: ALL, fallback: SERIF },
});

/** The reader's own fonts. */
const SYSTEM_STACKS: Readonly<Record<Exclude<ThemeFont, BundledFont>, string>> = Object.freeze({
  "system-sans": 'system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
  "system-serif": SERIF,
  "system-mono": MONO,
});

function isBundled(font: ThemeFont): font is BundledFont {
  return Object.hasOwn(BUNDLED_FONTS, font);
}

/** The CSS `font-family` value for a theme font: the bundled family first, then system fonts. */
export function fontStack(font: ThemeFont): string {
  if (isBundled(font)) {
    const info = BUNDLED_FONTS[font];
    return `"${info.family}", ${info.fallback}`;
  }
  return SYSTEM_STACKS[font];
}

/** A bundled font file's name, as in FONTS.json and the route. */
export function fontFileName(font: BundledFont, weight: FontWeight): string {
  return `${font}-latin-${String(weight)}-normal.woff2`;
}

/** Every bundled file's name. */
export const FONT_FILE_NAMES: readonly string[] = Object.freeze(
  (Object.keys(BUNDLED_FONTS) as BundledFont[]).flatMap((font) =>
    BUNDLED_FONTS[font].weights.map((weight) => fontFileName(font, weight)),
  ),
);

/** Where the public pages serve the font files. */
export const FONT_PATH = "/site/fonts/";

/**
 * The `@font-face` rules for the bundled fonts among `fonts` (each once,
 * every weight bundled); system fonts need none. Built from the table
 * above only, never from stored text.
 */
export function fontFaces(fonts: readonly ThemeFont[]): string[] {
  const used = [...new Set(fonts)].filter(isBundled);
  return used.flatMap((font) => {
    const info = BUNDLED_FONTS[font];
    return info.weights.map(
      (weight) =>
        `@font-face{font-family:"${info.family}";font-style:normal;font-weight:${String(weight)};font-display:swap;src:url("${FONT_PATH}${fontFileName(font, weight)}") format("woff2")}`,
    );
  });
}

/** The bundled fonts' folder, from this file (dist or src, both one level under packages/api). */
export const DEFAULT_FONTS_DIR = join(fileURLToPath(new URL(".", import.meta.url)), "..", "fonts");

/** The font files by name, read into memory. */
export type PublicFonts = ReadonlyMap<string, Uint8Array>;

/**
 * Reads the bundled font files from `dir`, by the names in `BUNDLED_FONTS`
 * only. A file that is missing or unreadable is left out (its route answers
 * 404, and the page falls back to the system fonts in its stack).
 */
export function loadPublicFonts(dir: string = DEFAULT_FONTS_DIR): PublicFonts {
  const fonts = new Map<string, Uint8Array>();
  for (const name of FONT_FILE_NAMES) {
    try {
      fonts.set(name, readFileSync(join(dir, name)));
    } catch {
      // Left out: see above.
    }
  }
  return fonts;
}
