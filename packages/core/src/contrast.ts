/**
 * Colour contrast (WCAG 2.2), with no Node built-ins, so the admin's
 * browser code can run the page builder's accessibility check (T-131r).
 * themes.ts re-exports these. With them, the pairs of a theme's colors that
 * are checked, which Design's Colors shows as a color is chosen (S-2830).
 */
import type { ThemeColorRole } from "./theme-color-roles.js";
import type { ThemeHeaderStyle } from "./themes.js";

/** WCAG 2.2 AA, 1.4.3: the least contrast for text. */
export const MIN_TEXT_CONTRAST = 4.5;
/** WCAG 2.2 AA, 1.4.11: the least contrast for the boundary of a control. */
export const MIN_UI_CONTRAST = 3;
/** A text pair under this contrast passes but warns: close to the line (D-027's "borderline"). */
export const WARN_TEXT_CONTRAST = 5;
/** An input-border pair under this contrast passes but warns. */
export const WARN_UI_CONTRAST = 3.3;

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

/**
 * Every colour pair a theme is checked for: what is drawn on what, and the
 * least contrast it needs. Links are always underlined in running text
 * (T-080), so a link need not stand apart from text by colour alone.
 * `border` has no pair: it edges panels, cards and the header's and footer's
 * rules, which carry no meaning of their own (WCAG 1.4.11 asks 3:1 of what
 * is needed to tell a control or its state, not of decoration); a control's
 * own edge is `inputBorder`. `accent` has only its text pair (`onAccent`):
 * it fills buttons and the skip link, which their words identify, and the
 * public pages draw no focus ring in it (T-077a: rings are drawn in `text`
 * on the page and on panels, and in the header's and footer's own text
 * colours there, all checked above), so a brand's bright accent needn't
 * reach 3:1 against the page.
 */
export const THEME_CONTRAST_PAIRS: readonly {
  readonly foreground: ThemeColorRole;
  readonly background: ThemeColorRole;
  readonly minimum: number;
  /** When set, the pair is checked only for a theme with one of these header styles (S-117). */
  readonly headerStyles?: readonly ThemeHeaderStyle[];
}[] = [
  ...(["text", "heading", "muted", "link", "highlight"] as const).flatMap((foreground) =>
    (["page", "surface"] as const).map((background) => ({
      foreground,
      background,
      minimum: MIN_TEXT_CONTRAST,
    })),
  ),
  { foreground: "text", background: "inputBackground", minimum: MIN_TEXT_CONTRAST },
  { foreground: "onAccent", background: "accent", minimum: MIN_TEXT_CONTRAST },
  // The header's own colour is drawn by every style but `plain` (S-117).
  {
    foreground: "headerText",
    background: "headerBackground",
    minimum: MIN_TEXT_CONTRAST,
    headerStyles: ["bar", "centered", "sidebar"],
  },
  {
    foreground: "headerTitle",
    background: "headerBackground",
    minimum: MIN_TEXT_CONTRAST,
    headerStyles: ["bar", "centered", "sidebar"],
  },
  { foreground: "footerText", background: "footerBackground", minimum: MIN_TEXT_CONTRAST },
  {
    foreground: "placeholderText",
    background: "placeholderBackground",
    minimum: MIN_TEXT_CONTRAST,
  },
  { foreground: "inputBorder", background: "inputBackground", minimum: MIN_UI_CONTRAST },
  { foreground: "inputBorder", background: "surface", minimum: MIN_UI_CONTRAST },
  // Where the public pages draw them (T-077a, from T-080's stylesheet): a box
  // to type in stands on the page itself too (the password page), and a box
  // with a problem is edged in the highlight.
  { foreground: "inputBorder", background: "page", minimum: MIN_UI_CONTRAST },
  { foreground: "highlight", background: "inputBackground", minimum: MIN_UI_CONTRAST },
  // The `plain` header has no bar of its own (S-117): its text and title are
  // drawn on the page's colour, so they are checked there, for that style only.
  {
    foreground: "headerText",
    background: "page",
    minimum: MIN_TEXT_CONTRAST,
    headerStyles: ["plain"],
  },
  {
    foreground: "headerTitle",
    background: "page",
    minimum: MIN_TEXT_CONTRAST,
    headerStyles: ["plain"],
  },
];

/** The pairs that apply to a theme with this header style (a bar, the usual one, when none is given). */
export function pairsFor(headerStyle: ThemeHeaderStyle = "bar"): typeof THEME_CONTRAST_PAIRS {
  return THEME_CONTRAST_PAIRS.filter(
    (pair) => pair.headerStyles === undefined || pair.headerStyles.includes(headerStyle),
  );
}

/** A colour pair's contrast, found too low (`problem`) or close to the line (`warning`). */
export interface ContrastFinding {
  readonly foreground: ThemeColorRole;
  readonly background: ThemeColorRole;
  readonly ratio: number;
  readonly minimum: number;
}

export interface ContrastReport {
  /** Pairs under the minimum: saving is refused. */
  readonly problems: readonly ContrastFinding[];
  /** Pairs that pass but are close to the minimum: saved, with a warning. */
  readonly warnings: readonly ContrastFinding[];
}

/**
 * Every checked pair (`THEME_CONTRAST_PAIRS`) of a whole set of colours:
 * the ones under their minimum, and the ones that pass but sit under
 * `WARN_TEXT_CONTRAST` (text) or `WARN_UI_CONTRAST` (input borders).
 */
export function contrastReport(
  colors: Readonly<Record<ThemeColorRole, string>>,
  headerStyle?: ThemeHeaderStyle,
): ContrastReport {
  const problems: ContrastFinding[] = [];
  const warnings: ContrastFinding[] = [];
  for (const pair of pairsFor(headerStyle)) {
    const ratio = contrastRatio(colors[pair.foreground], colors[pair.background]);
    const finding = Object.freeze({ ...pair, ratio });
    if (ratio < pair.minimum) problems.push(finding);
    else if (ratio < (pair.minimum === MIN_UI_CONTRAST ? WARN_UI_CONTRAST : WARN_TEXT_CONTRAST)) {
      warnings.push(finding);
    }
  }
  return Object.freeze({ problems: Object.freeze(problems), warnings: Object.freeze(warnings) });
}
