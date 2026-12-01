// The twenty designed themes (T-081a, T-110a, D-217): each is a theme file
// D-132's install check accepts as uploaded, none starts a site with a
// contrast problem or warning for its own header style, every font it names
// is bundled, and Plain Access is the accessibility floor the others are
// measured against.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_STARTER_THEME_KEY,
  FLOOR_STARTER_THEME_KEY,
  STARTER_THEMES,
  STARTER_THEME_NOTES,
  starterTheme,
  starterThemeFile,
  starterThemeNotes,
} from "./starter-themes.js";
import {
  MAX_THEME_FILE_LENGTH,
  MIN_TEXT_CONTRAST,
  THEME_CONTRAST_PAIRS,
  THEME_FONTS,
  THEME_HEADER_STYLES,
  validateTheme,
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
  it("are the twenty designed themes, Reading Room (the default) first, the five first starters next", () => {
    expect(STARTER_THEMES.map((theme) => theme.name)).toEqual([
      "Reading Room",
      "Library Stacks",
      "Plain Access",
      "Finding Aid First",
      "Museum Label",
      "Broadsheet",
      "Card Catalog",
      "Gallery Wall",
      "Bayou",
      "Swiss Grid",
      "Timeline",
      "Map Room",
      "Ledger",
      "Railroad Depot",
      "Blueprint",
      "Postcard",
      "Courthouse",
      "Contact Sheet",
      "Coastal Light",
      "Night Archive",
    ]);
    expect(STARTER_THEMES[0]?.key).toBe(DEFAULT_STARTER_THEME_KEY);
    expect(new Set(STARTER_THEMES.map((theme) => theme.key)).size).toBe(20);
    expect(new Set(STARTER_THEMES.map((theme) => theme.name)).size).toBe(20);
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
    "%s starts a site with no contrast problem and no warning, for its own header style",
    (_key, theme) => {
      const report = contrastReport(effectiveTheme(theme, {}).colors, theme.header.style);
      expect(report.problems).toEqual([]);
      expect(report.warnings).toEqual([]);
    },
  );

  it.each(STARTER_THEMES.map((theme) => [theme.key, theme] as const))(
    "%s passes the install check for the header style it offers, and so does every pair it draws on",
    (_key, theme) => {
      // validateTheme checks the pairs of the theme's own header style
      // (S-117); the plain header's are checked on the page, a bar's,
      // centred or sidebar header's on its own colour.
      const result = validateTheme(JSON.parse(starterThemeFile(theme)));
      expect(result.ok ? [] : result.issues).toEqual([]);
      expect(THEME_HEADER_STYLES).toContain(theme.header.style);
      const pairs = THEME_CONTRAST_PAIRS.filter(
        (pair) => pair.headerStyles === undefined || pair.headerStyles.includes(theme.header.style),
      );
      for (const pair of pairs) {
        expect(
          contrastRatio(theme.colors[pair.foreground], theme.colors[pair.background]),
        ).toBeGreaterThanOrEqual(pair.minimum);
      }
    },
  );

  it("name only fonts Oculus serves (T-110a), never the reader's own for headings or body text", () => {
    for (const theme of STARTER_THEMES) {
      for (const font of Object.values(theme.fonts)) {
        expect(THEME_FONTS).toContain(font);
      }
      // Headings and body text never fall back to the reader's own fonts.
      expect(theme.fonts.heading.startsWith("system-")).toBe(false);
      expect(theme.fonts.body.startsWith("system-")).toBe(false);
    }
  });

  it("each have notes for the Themes tab, as plain text, and nothing else has", () => {
    expect(Object.keys(STARTER_THEME_NOTES).sort()).toEqual(
      STARTER_THEMES.map((theme) => theme.key).sort(),
    );
    for (const theme of STARTER_THEMES) {
      const notes = starterThemeNotes(theme.key);
      expect(notes).toMatch(/^[\p{L}\p{N} .,;:'()-]+$/u);
      expect(notes?.length ?? 0).toBeLessThanOrEqual(200);
    }
    expect(Object.isFrozen(STARTER_THEME_NOTES)).toBe(true);
    expect(starterThemeNotes("constructor")).toBeUndefined();
    expect(starterThemeNotes("toString")).toBeUndefined();
    expect(starterThemeNotes("nope")).toBeUndefined();
  });

  it("point the themes drawn around a block of their own to that block (T-086)", () => {
    expect(starterThemeNotes("timeline")).toContain("Decade bar");
    expect(starterThemeNotes("map-room")).toContain("Map block");
    expect(starterThemeNotes("railroad-depot")).toContain("Departure board");
    expect(starterThemeNotes("postcard")).toContain("Postcard block");
    expect(starterThemeNotes("contact-sheet")).toContain("Film strip");
  });

  it("keep the design's colours, but for the one change D-217 lists", () => {
    // Card Catalog's highlight, one step darker than the design's #b23a2e
    // (4.96:1 on its paper, under the 5:1 warning line).
    expect(starterTheme("card-catalog")?.colors.highlight).toBe("#b0392e");
    expect(contrastRatio("#b23a2e", "#f4ead2")).toBeLessThan(5);
    expect(starterTheme("broadsheet")?.colors.highlight).toBe("#7a1f1f");
    expect(starterTheme("bayou")?.colors.accent).toBe("#e6c15a");
    expect(starterTheme("railroad-depot")?.colors.headerTitle).toBe("#f4c430");
    expect(starterTheme("blueprint")?.colors.page).toBe("#14397a");
    expect(starterTheme("night-archive")?.colors.link).toBe("#ffb454");
    expect(starterTheme("card-catalog")?.header.style).toBe("bar");
    expect(starterTheme("night-archive")?.header.style).toBe("sidebar");
    expect(starterTheme("swiss-grid")?.header.rule).toBe("thick");
    expect(starterTheme("ledger")?.footer.rule).toBe("double");
    expect(starterTheme("postcard")?.shape.shadow).toBe("offset");
    expect(starterTheme("railroad-depot")?.text.headingCase).toBe("uppercase");
  });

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

  it("name the design notes' fonts, all bundled since T-081b and T-110a", () => {
    const fonts = Object.fromEntries(STARTER_THEMES.slice(0, 5).map((t) => [t.key, t.fonts]));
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
    expect(core.STARTER_THEME_NOTES).toBe(STARTER_THEME_NOTES);
    expect(core.starterThemeNotes).toBe(starterThemeNotes);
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
