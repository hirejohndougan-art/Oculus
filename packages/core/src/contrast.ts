/**
 * Colour contrast (WCAG 2.2), with no Node built-ins, so the admin's
 * browser code can run the page builder's accessibility check (T-131r).
 * themes.ts re-exports these.
 */

/** WCAG 2.2 AA, 1.4.3: the least contrast for text. */
export const MIN_TEXT_CONTRAST = 4.5;
/** WCAG 2.2 AA, 1.4.11: the least contrast for the boundary of a control. */
export const MIN_UI_CONTRAST = 3;

const COLOR_PATTERN = /^#[0-9a-f]{6}$/;

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** The relative luminance of a `#rrggbb` colour (WCAG 2.2). */
export function relativeLuminance(color: string): number {
  if (!COLOR_PATTERN.test(color)) throw new RangeError("not a #rrggbb colour");
  const r = Number.parseInt(color.slice(1, 3), 16);
  const g = Number.parseInt(color.slice(3, 5), 16);
  const b = Number.parseInt(color.slice(5, 7), 16);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast ratio of two `#rrggbb` colours, 1 to 21 (WCAG 2.2), unrounded. */
export function contrastRatio(a: string, b: string): number {
  const x = relativeLuminance(a);
  const y = relativeLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
