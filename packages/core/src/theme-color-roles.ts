/**
 * A theme's named colours (D-132), with no Node built-ins, so the admin's
 * browser code can use them (the page builder's layout document, T-131g).
 * themes.ts re-exports them.
 */
export const THEME_COLOR_ROLES = [
  "page",
  "surface",
  "text",
  "heading",
  "muted",
  "accent",
  "onAccent",
  "highlight",
  "link",
  "border",
  "inputBorder",
  "inputBackground",
  "headerBackground",
  "headerText",
  "headerTitle",
  "footerBackground",
  "footerText",
  "placeholderBackground",
  "placeholderText",
] as const;
export type ThemeColorRole = (typeof THEME_COLOR_ROLES)[number];

/**
 * The fonts a theme may name: only fonts Oculus serves itself (D-073, each
 * listed with its license in a FONTS.json), so a public page never loads a
 * font from elsewhere (which would tell a font host who reads which page),
 * plus the reader's own system fonts. The bundled ones (T-081b: the starter
 * themes' fonts) are served to the public sites from `packages/api/fonts`;
 * bundling another adds it here with its files.
 */
export const THEME_FONTS = [
  "roboto",
  "open-sans",
  "atkinson-hyperlegible",
  "lora",
  "nunito-sans",
  "ibm-plex-sans",
  "ibm-plex-mono",
  "cormorant-garamond",
  "inter",
  // The fifteen other designed themes' fonts (T-110a, D-217), all SIL OFL 1.1.
  "playfair-display",
  "source-serif-4",
  "zilla-slab",
  "courier-prime",
  "fraunces",
  "public-sans",
  "archivo",
  "work-sans",
  "bitter",
  "karla",
  "libre-baskerville",
  "barlow-condensed",
  "barlow",
  "space-grotesk",
  "space-mono",
  "dm-serif-display",
  "dm-sans",
  "merriweather",
  "libre-franklin",
  "manrope",
  "jetbrains-mono",
  "newsreader",
  "system-sans",
  "system-serif",
  "system-mono",
] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];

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
export function fontFaces(fonts: readonly ThemeFont[], base = ""): string[] {
  const used = [...new Set(fonts)].filter(isBundled);
  return used.flatMap((font) => {
    const info = BUNDLED_FONTS[font];
    return info.weights.map(
      (weight) =>
        `@font-face{font-family:"${info.family}";font-style:normal;font-weight:${String(weight)};font-display:swap;src:url("${base}${FONT_PATH}${fontFileName(font, weight)}") format("woff2")}`,
    );
  });
}
