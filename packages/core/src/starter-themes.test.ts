// The five starter themes (T-081a): each is a theme file D-132's install
// check accepts as uploaded, none starts a site with a contrast warning,
// and Plain Access is the accessibility floor the others are measured
// against.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_STARTER_THEME_KEY,
  FLOOR_STARTER_THEME_KEY,
  STARTER_THEMES,
  starterTheme,
  starterThemeFile,
} from "./starter-themes.js";
import {
  MAX_THEME_FILE_LENGTH,
  MIN_TEXT_CONTRAST,
  THEME_CONTRAST_PAIRS,
  contrastRatio,
  contrastReport,
  effectiveTheme,
  parseTheme,
  type Theme,
} from "./themes.js";
import * as core from "./index.js";

/** The least contrast among a theme's text pairs (4.5:1 minimum ones). */
function leastTextContrast(theme: Theme): number {
  return Math.min(
    // The pairs of this theme's header style (S-117: a plain header is checked on the page, a bar on its own colour).
    ...THEME_CONTRAST_PAIRS.filter(
      (pair) =>
        pair.minimum === MIN_TEXT_CONTRAST &&
        (pair.headerStyles === undefined || pair.headerStyles.includes(theme.header.style)),
    ).map((pair) => contrastRatio(theme.colors[pair.foreground], theme.colors[pair.background])),
  );
}

function floor(): Theme {
  const theme = starterTheme(FLOOR_STARTER_THEME_KEY);
  if (theme === undefined) throw new Error("no floor theme");
  return theme;
}

describe("the starter themes", () => {
  it("are the five the roadmap names, Reading Room (the default) first", () => {
    expect(STARTER_THEMES.map((theme) => theme.name)).toEqual([
      "Reading Room",
      "Library Stacks",
      "Plain Access",
      "Finding Aid First",
      "Museum Label",
    ]);
    expect(STARTER_THEMES[0]?.key).toBe(DEFAULT_STARTER_THEME_KEY);
    expect(new Set(STARTER_THEMES.map((theme) => theme.key)).size).toBe(5);
  });

  it.each(STARTER_THEMES.map((theme) => [theme.key, theme] as const))(
    "%s passes the install check as an uploaded file, unchanged",
    (_key, theme) => {
      const file = starterThemeFile(theme);
      expect(file.length).toBeLessThanOrEqual(MAX_THEME_FILE_LENGTH);
      const parsed = parseTheme(file);
      expect(parsed.ok ? [] : parsed.issues).toEqual([]);
      if (parsed.ok) expect(parsed.value).toEqual(theme);
      expect(theme.format).toBe("oculus-theme");
      expect(theme.formatVersion).toBe(1);
      expect(theme.license).toBe("MIT");
    },
  );

  it.each(STARTER_THEMES.map((theme) => [theme.key, theme] as const))(
    "%s starts a site with no contrast problem and no warning",
    (_key, theme) => {
      const report = contrastReport(effectiveTheme(theme, {}).colors);
      expect(report.problems).toEqual([]);
      expect(report.warnings).toEqual([]);
    },
  );

  it("are frozen, so no caller can change a starter for everyone", () => {
    for (const theme of STARTER_THEMES) {
      expect(Object.isFrozen(theme)).toBe(true);
      expect(Object.isFrozen(theme.colors)).toBe(true);
    }
    expect(Object.isFrozen(STARTER_THEMES)).toBe(true);
  });

  it("finds a starter by key, and nothing for any other key", () => {
    expect(starterTheme("museum-label")?.name).toBe("Museum Label");
    expect(starterTheme("Museum-Label")).toBeUndefined();
    expect(starterTheme("constructor")).toBeUndefined();
    expect(starterTheme("")).toBeUndefined();
  });

  it("keep the design notes' colours (tools/theme-generator/themes.py)", () => {
    expect(starterTheme("reading-room")?.colors.accent).toBe("#f0792d");
    expect(starterTheme("library-stacks")?.colors.accent).toBe("#6b1d2a");
    expect(starterTheme("plain-access")?.colors.link).toBe("#00419e");
    expect(starterTheme("finding-aid-first")?.colors.accent).toBe("#0b4f8a");
    expect(starterTheme("museum-label")?.colors.page).toBe("#f6f5f2");
    expect(starterTheme("museum-label")?.text.navigationCase).toBe("uppercase");
  });

  it("name the design notes' fonts, all bundled since T-081b", () => {
    const fonts = Object.fromEntries(STARTER_THEMES.map((t) => [t.key, t.fonts]));
    expect(fonts).toEqual({
      "reading-room": { heading: "roboto", body: "open-sans", mono: "system-mono" },
      "library-stacks": { heading: "lora", body: "nunito-sans", mono: "system-mono" },
      "plain-access": {
        heading: "atkinson-hyperlegible",
        body: "atkinson-hyperlegible",
        mono: "system-mono",
      },
      "finding-aid-first": {
        heading: "ibm-plex-sans",
        body: "ibm-plex-sans",
        mono: "ibm-plex-mono",
      },
      "museum-label": { heading: "cormorant-garamond", body: "inter", mono: "system-mono" },
    });
  });

  it("are exported from core", () => {
    expect(core.STARTER_THEMES).toBe(STARTER_THEMES);
    expect(core.starterTheme).toBe(starterTheme);
  });
});

describe("Plain Access, the accessibility floor", () => {
  it("has every text pair at WCAG AAA (7:1) or better", () => {
    expect(leastTextContrast(floor())).toBeGreaterThanOrEqual(7);
  });

  it("has the largest text and the thickest borders of the starters", () => {
    for (const theme of STARTER_THEMES) {
      expect(theme.text.baseSize).toBeLessThanOrEqual(floor().text.baseSize);
      expect(theme.shape.borderWidth).toBeLessThanOrEqual(floor().shape.borderWidth);
    }
    expect(floor().text.baseSize).toBeGreaterThanOrEqual(20);
  });

  it("has more text contrast than any other starter, each of which still meets AA", () => {
    for (const theme of STARTER_THEMES) {
      const least = leastTextContrast(theme);
      expect(least).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(least).toBeLessThanOrEqual(leastTextContrast(floor()));
    }
  });

  it("stacks the item and entity pages (one column reflows best at 400% zoom)", () => {
    expect(floor().layouts.item).toBe("stack");
    expect(floor().layouts.entity).toBe("stack");
  });
});
