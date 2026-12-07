/**
 * Public-site themes (T-077, D-132): a theme is data, never code.
 *
 * A theme is one JSON file of settings, every one from a closed list: named
 * colours (`#rrggbb` only), fonts named from the fonts Oculus bundles (never
 * a URL), text sizes and weights, corner shape, border width, shadow and
 * spacing from fixed choices, a header style, and one layout choice for
 * each of the eight page templates. There is nothing in it that a browser
 * or the server could run or fetch: no CSS, no HTML, no script, no URL, no
 * image, no font file. The server turns a checked theme into CSS custom
 * properties from a fixed stylesheet it owns (T-080); anything a theme
 * can't express needs a plugin, which runs code and is decided apart (P-001).
 *
 * `validateTheme` is the check before a system manager installs a theme
 * (D-025): the file read as plain data within size limits, every key known
 * and every value from its list (unknown keys and a newer format refused,
 * never ignored), and every text colour readable on the background it is
 * used on (WCAG 2.2 AA: 4.5:1 for text, 3:1 for input borders against the
 * surfaces they sit on, success criteria 1.4.3 and 1.4.11). A theme that
 * fails is refused with every problem named.
 *
 * Naming: "templates" stay the record field templates (D-012); public page
 * layouts are **page templates**.
 */
import { IssueList, readPlainData, type ReadLimits } from "./plain-data.js";
import { isPlainObject, type Issue, type Validated } from "./issues.js";

/** The `format` every theme file names. */
export const THEME_FORMAT = "oculus-theme";
/** The only theme format version this Oculus reads; a newer one is refused. */
export const THEME_FORMAT_VERSION = 1;

/** The eight page templates a public site renders (T-080). */
export const PAGE_TEMPLATES = [
  "item",
  "collection",
  "findingAid",
  "search",
  "entity",
  "notFound",
  "restricted",
  "password",
] as const;
export type PageTemplate = (typeof PAGE_TEMPLATES)[number];

/** The layout choices of each page template; the first is the default. */
export const PAGE_TEMPLATE_LAYOUTS: Readonly<Record<PageTemplate, readonly string[]>> = {
  item: ["side", "stack"],
  collection: ["list", "grid"],
  findingAid: ["tree", "outline"],
  // `research`: the search opens in its Research view (S-203, D-268).
  search: ["list", "grid", "research"],
  entity: ["side", "stack"],
  notFound: ["standard"],
  restricted: ["standard"],
  password: ["standard"],
};

/** The named colours of a theme. Every one is required. */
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

export const THEME_SHADOWS = ["none", "soft", "offset"] as const;
export const THEME_SPACINGS = ["compact", "regular", "roomy"] as const;
export const THEME_HEADER_STYLES = ["bar", "plain", "centered", "sidebar"] as const;
export type ThemeHeaderStyle = (typeof THEME_HEADER_STYLES)[number];
export const THEME_RULES = ["none", "thin", "thick", "double"] as const;
export const THEME_CASES = ["none", "uppercase"] as const;
export const THEME_HEADING_WEIGHTS = [400, 500, 600, 700, 800, 900] as const;
/** Licenses a theme may be under (it is data, so content licenses too; D-002). */
export const THEME_LICENSES = [
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "CC0-1.0",
  "CC-BY-4.0",
] as const;

/** WCAG 2.2 AA, 1.4.3: the least contrast for text. */
export const MIN_TEXT_CONTRAST = 4.5;
/** WCAG 2.2 AA, 1.4.11: the least contrast for the boundary of a control. */
export const MIN_UI_CONTRAST = 3;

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
function pairsFor(headerStyle: ThemeHeaderStyle = "bar"): typeof THEME_CONTRAST_PAIRS {
  return THEME_CONTRAST_PAIRS.filter(
    (pair) => pair.headerStyles === undefined || pair.headerStyles.includes(headerStyle),
  );
}

export interface Theme {
  readonly format: typeof THEME_FORMAT;
  readonly formatVersion: typeof THEME_FORMAT_VERSION;
  /** A stable name for the theme, lowercase letters, digits and dashes. */
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  readonly license: (typeof THEME_LICENSES)[number];
  readonly colors: Readonly<Record<ThemeColorRole, string>>;
  readonly fonts: {
    readonly heading: ThemeFont;
    readonly body: ThemeFont;
    readonly mono: ThemeFont;
  };
  readonly text: {
    /** The body text size in CSS pixels, 16 to 22. */
    readonly baseSize: number;
    readonly headingWeight: (typeof THEME_HEADING_WEIGHTS)[number];
    readonly headingCase: (typeof THEME_CASES)[number];
    readonly navigationCase: (typeof THEME_CASES)[number];
  };
  readonly shape: {
    /** Corner radius in CSS pixels, 0 to 12. */
    readonly corner: number;
    /** Border width in CSS pixels, 1 to 4. */
    readonly borderWidth: number;
    readonly shadow: (typeof THEME_SHADOWS)[number];
    readonly spacing: (typeof THEME_SPACINGS)[number];
  };
  readonly header: {
    readonly style: (typeof THEME_HEADER_STYLES)[number];
    readonly rule: (typeof THEME_RULES)[number];
  };
  readonly footer: { readonly rule: (typeof THEME_RULES)[number] };
  readonly layouts: Readonly<Record<PageTemplate, string>>;
}

/** The largest theme file accepted, in UTF-16 units of its JSON text. */
export const MAX_THEME_FILE_LENGTH = 16_384;

const READ_LIMITS: ReadLimits = {
  maxDepth: 3,
  maxValues: 200,
  maxStringLength: 500,
  maxKeyLength: 40,
  maxTotalChars: MAX_THEME_FILE_LENGTH,
};

const KEY_PATTERN = /^[a-z][a-z0-9-]{1,39}$/;
const VERSION_PATTERN = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/;
/** Letters, digits, spaces and plain punctuation: no markup, no control or format characters. */
const PLAIN_TEXT = /^[\p{L}\p{M}\p{N}\p{Zs}.,;:!?'’"“”()&/–—-]+$/u;

/** Reads a theme file's text (JSON) and checks it; never throws. */
export function parseTheme(text: unknown): Validated<Theme> {
  if (typeof text !== "string") {
    return refused([], "not_text", "A theme file is JSON text.");
  }
  if (text.length > MAX_THEME_FILE_LENGTH) {
    return refused(
      [],
      "too_large",
      `A theme file is at most ${String(MAX_THEME_FILE_LENGTH)} characters.`,
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return refused([], "not_json", "This theme file isn't valid JSON.");
  }
  return validateTheme(value);
}

/**
 * Checks an untrusted theme (already parsed) and returns a frozen copy, or
 * every problem found. Never throws.
 */
export function validateTheme(input: unknown): Validated<Theme> {
  try {
    return checkTheme(input);
  } catch {
    return refused([], "unreadable", "This theme could not be read as plain data.");
  }
}

function refused(
  path: readonly (string | number)[],
  code: string,
  message: string,
): Validated<never> {
  return { ok: false, issues: [{ path, code, message }] };
}

const TOP_KEYS = [
  "format",
  "formatVersion",
  "key",
  "name",
  "version",
  "description",
  "license",
  "colors",
  "fonts",
  "text",
  "shape",
  "header",
  "footer",
  "layouts",
] as const;

function checkTheme(input: unknown): Validated<Theme> {
  const issues = new IssueList(100);
  const data = readPlainData(input, [], READ_LIMITS, issues);
  if (data === undefined) return { ok: false, issues: issues.items };
  if (!isPlainObject(data)) return refused([], "not_an_object", "A theme is one JSON object.");
  // The format first: a file of another kind or a newer format says only that.
  if (data.format !== THEME_FORMAT) {
    return refused(["format"], "not_a_theme", `A theme file says "format": "${THEME_FORMAT}".`);
  }
  if (
    typeof data.formatVersion === "number" &&
    Number.isSafeInteger(data.formatVersion) &&
    data.formatVersion > THEME_FORMAT_VERSION
  ) {
    return refused(
      ["formatVersion"],
      "newer_format",
      "This theme is for a newer Oculus. Update Oculus, or ask for a version of the theme for this one.",
    );
  }
  if (data.formatVersion !== THEME_FORMAT_VERSION) {
    return refused(
      ["formatVersion"],
      "invalid_format_version",
      `"formatVersion" must be ${String(THEME_FORMAT_VERSION)}.`,
    );
  }
  unknownKeys(data, TOP_KEYS, [], issues);

  const key = data.key;
  if (typeof key !== "string" || !KEY_PATTERN.test(key)) {
    issues.add(
      ["key"],
      "invalid_key",
      '"key" is 2 to 40 lowercase letters, digits and dashes, starting with a letter.',
    );
  }
  const name = plainText(data.name, ["name"], 60, true, issues);
  plainText(data.description, ["description"], 500, false, issues);
  const version = data.version;
  if (typeof version !== "string" || !VERSION_PATTERN.test(version)) {
    issues.add(["version"], "invalid_version", '"version" is three numbers, like "1.0.0".');
  }
  const license = oneOf(data.license, THEME_LICENSES, ["license"], issues);

  const colors = section(data.colors, ["colors"], THEME_COLOR_ROLES, issues);
  const colorValues: Partial<Record<ThemeColorRole, string>> = {};
  if (colors !== undefined) {
    for (const role of THEME_COLOR_ROLES) {
      const value = colors[role];
      if (typeof value !== "string" || !COLOR_PATTERN.test(value)) {
        issues.add(
          ["colors", role],
          "invalid_color",
          `"${role}" is a colour written #rrggbb, in lowercase (like #1d4f73).`,
        );
      } else {
        colorValues[role] = value;
      }
    }
  }

  const fonts = section(data.fonts, ["fonts"], ["heading", "body", "mono"], issues);
  if (fonts !== undefined) {
    for (const use of ["heading", "body", "mono"] as const) {
      oneOf(fonts[use], THEME_FONTS, ["fonts", use], issues);
    }
  }

  const text = section(
    data.text,
    ["text"],
    ["baseSize", "headingWeight", "headingCase", "navigationCase"],
    issues,
  );
  if (text !== undefined) {
    wholeNumber(text.baseSize, 16, 22, ["text", "baseSize"], issues);
    oneOf(text.headingWeight, THEME_HEADING_WEIGHTS, ["text", "headingWeight"], issues);
    oneOf(text.headingCase, THEME_CASES, ["text", "headingCase"], issues);
    oneOf(text.navigationCase, THEME_CASES, ["text", "navigationCase"], issues);
  }

  const shape = section(
    data.shape,
    ["shape"],
    ["corner", "borderWidth", "shadow", "spacing"],
    issues,
  );
  if (shape !== undefined) {
    wholeNumber(shape.corner, 0, 12, ["shape", "corner"], issues);
    wholeNumber(shape.borderWidth, 1, 4, ["shape", "borderWidth"], issues);
    oneOf(shape.shadow, THEME_SHADOWS, ["shape", "shadow"], issues);
    oneOf(shape.spacing, THEME_SPACINGS, ["shape", "spacing"], issues);
  }

  const header = section(data.header, ["header"], ["style", "rule"], issues);
  if (header !== undefined) {
    oneOf(header.style, THEME_HEADER_STYLES, ["header", "style"], issues);
    oneOf(header.rule, THEME_RULES, ["header", "rule"], issues);
  }
  const footer = section(data.footer, ["footer"], ["rule"], issues);
  if (footer !== undefined) oneOf(footer.rule, THEME_RULES, ["footer", "rule"], issues);

  const layouts = section(data.layouts, ["layouts"], PAGE_TEMPLATES, issues);
  if (layouts !== undefined) {
    for (const page of PAGE_TEMPLATES) {
      oneOf(layouts[page], PAGE_TEMPLATE_LAYOUTS[page], ["layouts", page], issues);
    }
  }

  // Contrast only between colours that are themselves valid.
  const headerStyle = THEME_HEADER_STYLES.find((style) => style === header?.style);
  for (const problem of contrastProblems(colorValues, headerStyle))
    issues.add(problem.path, problem.code, problem.message);

  if (issues.count > 0 || name === undefined || license === undefined) {
    return { ok: false, issues: issues.items };
  }
  // The checked copy (readPlainData's), never the caller's object.
  return { ok: true, value: data as unknown as Theme };
}

/**
 * Problems with the colours' contrast, for every pair both of whose colours
 * are given as `#rrggbb`; a colour in any other form is skipped (its own
 * check refuses it), so this never throws on unchecked input.
 */
export function contrastProblems(
  colors: Partial<Record<ThemeColorRole, string>>,
  headerStyle?: ThemeHeaderStyle,
): readonly Issue[] {
  const problems: Issue[] = [];
  for (const pair of pairsFor(headerStyle)) {
    const foreground = colors[pair.foreground];
    const background = colors[pair.background];
    if (foreground === undefined || background === undefined) continue;
    if (!COLOR_PATTERN.test(foreground) || !COLOR_PATTERN.test(background)) continue;
    const ratio = contrastRatio(foreground, background);
    if (ratio < pair.minimum) {
      problems.push({
        path: ["colors", pair.foreground],
        code: "low_contrast",
        message: `"${pair.foreground}" (${foreground}) on "${pair.background}" (${background}) has a contrast of ${ratio.toFixed(2)}:1; it needs at least ${String(pair.minimum)}:1 to be readable (WCAG 2.2 AA).`,
      });
    }
  }
  return problems;
}

/** One sRGB channel (0–255) as linear light, as WCAG 2.2 defines relative luminance. */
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

function unknownKeys(
  object: Readonly<Record<string, unknown>>,
  known: readonly string[],
  path: readonly string[],
  issues: IssueList,
): void {
  for (const key of Object.keys(object)) {
    if (!known.includes(key)) {
      issues.add(
        [...path, key],
        "unknown_key",
        // The key is in the path, never in the words: it is the file's text.
        "This isn't a theme setting. A theme holds only the settings its format lists; anything else needs a plugin.",
      );
    }
  }
}

function section(
  value: unknown,
  path: readonly string[],
  keys: readonly string[],
  issues: IssueList,
): Readonly<Record<string, unknown>> | undefined {
  if (!isPlainObject(value)) {
    issues.add([...path], "missing_section", `"${path.join(".")}" is required and is an object.`);
    return undefined;
  }
  unknownKeys(value, keys, path, issues);
  return value;
}

function oneOf<T extends string | number>(
  value: unknown,
  choices: readonly T[],
  path: readonly string[],
  issues: IssueList,
): T | undefined {
  if ((choices as readonly unknown[]).includes(value)) return value as T;
  issues.add(
    [...path],
    "not_a_choice",
    `"${path.join(".")}" must be one of: ${choices.map((c) => JSON.stringify(c)).join(", ")}.`,
  );
  return undefined;
}

function wholeNumber(
  value: unknown,
  least: number,
  most: number,
  path: readonly string[],
  issues: IssueList,
): void {
  if (typeof value !== "number" || !Number.isInteger(value) || value < least || value > most) {
    issues.add(
      [...path],
      "out_of_range",
      `"${path.join(".")}" is a whole number from ${String(least)} to ${String(most)}.`,
    );
  }
}

function plainText(
  value: unknown,
  path: readonly string[],
  longest: number,
  required: boolean,
  issues: IssueList,
): string | undefined {
  if (value === undefined && !required) return undefined;
  if (
    typeof value !== "string" ||
    value.trim() !== value ||
    value.length === 0 ||
    value.length > longest ||
    !PLAIN_TEXT.test(value)
  ) {
    issues.add(
      [...path],
      "invalid_text",
      `"${path.join(".")}" is plain text of 1 to ${String(longest)} characters: letters, digits, spaces and ordinary punctuation, nothing else.`,
    );
    return undefined;
  }
  return value;
}

// ---------------------------------------------------------------------------
// A site's adjustments (T-079a, D-135): its own colours and fonts over the
// theme it chose (D-025: kept apart, so a theme update never overwrites them).

/** A text pair under this contrast passes but warns: close to the line (D-027's "borderline"). */
export const WARN_TEXT_CONTRAST = 5;
/** An input-border pair under this contrast passes but warns. */
export const WARN_UI_CONTRAST = 3.3;

/**
 * A site's own colours, fonts and page layouts over its theme: only the
 * ones it changed. A layout is one of its page template's choices
 * (`PAGE_TEMPLATE_LAYOUTS`, T-084e).
 */
export interface ThemeAdjustments {
  readonly colors?: Readonly<Partial<Record<ThemeColorRole, string>>>;
  readonly fonts?: Readonly<Partial<Theme["fonts"]>>;
  readonly layouts?: Readonly<Partial<Record<PageTemplate, string>>>;
}

/** What a theme with a site's adjustments draws with. */
export interface EffectiveTheme {
  readonly colors: Readonly<Record<ThemeColorRole, string>>;
  readonly fonts: Theme["fonts"];
  /** Each page template's layout: the site's choice, or the theme's (T-084e). */
  readonly layouts: Readonly<Record<PageTemplate, string>>;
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

const ADJUSTMENT_LIMITS: ReadLimits = {
  maxDepth: 3,
  maxValues: 60,
  maxStringLength: 40,
  maxKeyLength: 40,
  maxTotalChars: 4_096,
};

/** Checks a site's adjustments (untrusted) and returns a frozen copy; never throws. */
export function validateThemeAdjustments(input: unknown): Validated<ThemeAdjustments> {
  try {
    const issues = new IssueList(50);
    const data = readPlainData(input, [], ADJUSTMENT_LIMITS, issues);
    if (data === undefined) return { ok: false, issues: issues.items };
    if (!isPlainObject(data)) {
      return refused(
        [],
        "not_an_object",
        "A site's theme adjustments are { colors?, fonts?, layouts? }.",
      );
    }
    unknownKeys(data, ["colors", "fonts", "layouts"], [], issues);
    if (data.colors !== undefined) {
      if (!isPlainObject(data.colors)) {
        issues.add(["colors"], "not_an_object", '"colors" names colours by their role.');
      } else {
        unknownKeys(data.colors, THEME_COLOR_ROLES, ["colors"], issues);
        for (const [role, value] of Object.entries(data.colors)) {
          if (!(THEME_COLOR_ROLES as readonly string[]).includes(role)) continue;
          if (typeof value !== "string" || !COLOR_PATTERN.test(value)) {
            issues.add(
              ["colors", role],
              "invalid_color",
              `"${role}" is a colour written #rrggbb, in lowercase (like #1d4f73).`,
            );
          }
        }
      }
    }
    if (data.fonts !== undefined) {
      if (!isPlainObject(data.fonts)) {
        issues.add(["fonts"], "not_an_object", '"fonts" names fonts by their use.');
      } else {
        unknownKeys(data.fonts, ["heading", "body", "mono"], ["fonts"], issues);
        for (const [use, value] of Object.entries(data.fonts)) {
          if (!["heading", "body", "mono"].includes(use)) continue;
          oneOf(value, THEME_FONTS, ["fonts", use], issues);
        }
      }
    }
    if (data.layouts !== undefined) {
      if (!isPlainObject(data.layouts)) {
        issues.add(["layouts"], "not_an_object", '"layouts" names layouts by page template.');
      } else {
        unknownKeys(data.layouts, PAGE_TEMPLATES, ["layouts"], issues);
        for (const [page, value] of Object.entries(data.layouts)) {
          if (!(PAGE_TEMPLATES as readonly string[]).includes(page)) continue;
          oneOf(value, PAGE_TEMPLATE_LAYOUTS[page as PageTemplate], ["layouts", page], issues);
        }
      }
    }
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: data };
  } catch {
    return refused([], "unreadable", "These adjustments could not be read as plain data.");
  }
}

/** The theme's colours and fonts with the site's adjustments over them. */
export function effectiveTheme(theme: Theme, adjustments: ThemeAdjustments): EffectiveTheme {
  return Object.freeze({
    colors: Object.freeze({ ...theme.colors, ...adjustments.colors }),
    fonts: Object.freeze({ ...theme.fonts, ...adjustments.fonts }),
    layouts: Object.freeze({ ...theme.layouts, ...adjustments.layouts }),
  });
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
