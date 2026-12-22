// The fonts a theme or a builder page may use: apart from themes.ts, with no Node imports,
// so the admin can read it. themes.ts re-exports it.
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
