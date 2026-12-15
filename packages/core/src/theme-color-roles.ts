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
