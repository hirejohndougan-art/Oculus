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
