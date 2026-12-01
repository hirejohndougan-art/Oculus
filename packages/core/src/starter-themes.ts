/**
 * The five starter themes (T-081a): Reading Room, Library Stacks, Plain
 * Access, Finding Aid First and Museum Label, as theme files in D-132's
 * format, from the design notes (branch `design/public-site-themes`,
 * `tools/theme-generator/themes.py`). Each is checked by `validateTheme`
 * exactly as an uploaded theme is (starter-themes.test.ts), with no pair
 * near the contrast line, so a site choosing one starts with no warning.
 *
 * Fonts: the design names web fonts Oculus doesn't bundle yet (Lora,
 * Atkinson Hyperlegible, IBM Plex, Cormorant Garamond, Inter, Nunito Sans).
 * Until T-081b bundles them, each stands in as the nearest bundled font or
 * the reader's own system font of the same kind (serif, sans, mono); a
 * theme never names a font Oculus can't serve (D-073).
 *
 * Plain Access is the accessibility floor (T-081): the plainest of the
 * five, larger text (20 px), thick borders, square corners, roomy spacing,
 * and every text pair at WCAG AAA (7:1) or better. The others meet AA
 * (D-132's check) and are measured against it in the tests.
 */
import { validateTheme, type Theme } from "./themes.js";

type ThemeFile = Omit<Theme, "format" | "formatVersion" | "license" | "version">;

function starter(file: ThemeFile): Theme {
  const result = validateTheme({
    format: "oculus-theme",
    formatVersion: 1,
    version: "1.0.0",
    license: "MIT",
    ...file,
  });
  if (!result.ok) {
    // Only a mistake in this file can get here; the tests run every starter.
    throw new Error(`Starter theme "${file.key}" fails the theme check.`);
  }
  return result.value;
}

const STANDARD_PAGES = { notFound: "standard", restricted: "standard", password: "standard" };

/** The default: calm grey, an orange accent, clear sans-serif type. */
const READING_ROOM = starter({
  key: "reading-room",
  name: "Reading Room",
  description: "The archive's default: calm grey, an orange accent, clear type.",
  colors: {
    page: "#e5e9ef",
    surface: "#ffffff",
    text: "#3a3a3a",
    heading: "#111111",
    muted: "#4a5056",
    accent: "#f0792d",
    onAccent: "#1a1a1a",
    highlight: "#8a4310",
    link: "#1d4f73",
    border: "#d7dce2",
    // The design's #8b939c is 3.1:1 on white, under the 3.3:1 warning line
    // (D-135); one step darker clears it with the same look.
    inputBorder: "#767f88",
    inputBackground: "#ffffff",
    headerBackground: "#3c3c3c",
    headerText: "#ffffff",
    headerTitle: "#ffffff",
    footerBackground: "#3c3c3c",
    footerText: "#c9cdd1",
    placeholderBackground: "#c9d0d8",
    placeholderText: "#3c434b",
  },
  fonts: { heading: "roboto", body: "open-sans", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 6, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "bar", rule: "none" },
  footer: { rule: "none" },
  layouts: {
    item: "side",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "side",
    ...STANDARD_PAGES,
  },
});

/** A library's: warm paper, a deep red, serif headings (design: Lora, Nunito Sans). */
const LIBRARY_STACKS = starter({
  key: "library-stacks",
  name: "Library Stacks",
  description: "Warm paper, a deep red and serif headings, for a library.",
  colors: {
    page: "#faf7f2",
    surface: "#ffffff",
    text: "#2a2522",
    heading: "#2a2522",
    muted: "#554c45",
    accent: "#6b1d2a",
    onAccent: "#ffffff",
    highlight: "#6b1d2a",
    link: "#6b1d2a",
    border: "#c9bfb2",
    inputBorder: "#6e635a",
    inputBackground: "#ffffff",
    headerBackground: "#faf7f2",
    headerText: "#6b1d2a",
    headerTitle: "#6b1d2a",
    footerBackground: "#6b1d2a",
    footerText: "#ffffff",
    placeholderBackground: "#ddd5ca",
    placeholderText: "#2a2522",
  },
  fonts: { heading: "system-serif", body: "open-sans", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 8, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "plain", rule: "thin" },
  footer: { rule: "none" },
  layouts: {
    item: "side",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "side",
    ...STANDARD_PAGES,
  },
});

/** The accessibility floor: black on white, large text (design: Atkinson Hyperlegible). */
const PLAIN_ACCESS = starter({
  key: "plain-access",
  name: "Plain Access",
  description: "Black on white, large text and strong borders: the most readable starter.",
  colors: {
    page: "#ffffff",
    surface: "#ffffff",
    text: "#000000",
    heading: "#000000",
    muted: "#222222",
    accent: "#00419e",
    onAccent: "#ffffff",
    highlight: "#000000",
    link: "#00419e",
    border: "#000000",
    inputBorder: "#000000",
    inputBackground: "#ffffff",
    headerBackground: "#ffffff",
    headerText: "#000000",
    headerTitle: "#000000",
    footerBackground: "#000000",
    footerText: "#ffffff",
    placeholderBackground: "#d0d0d0",
    placeholderText: "#000000",
  },
  fonts: { heading: "system-sans", body: "system-sans", mono: "system-mono" },
  text: { baseSize: 20, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 0, borderWidth: 3, shadow: "none", spacing: "roomy" },
  header: { style: "plain", rule: "thick" },
  footer: { rule: "none" },
  layouts: {
    item: "stack",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "stack",
    ...STANDARD_PAGES,
  },
});

/** For archives that lead with their finding aids (design: IBM Plex Sans and Mono). */
const FINDING_AID_FIRST = starter({
  key: "finding-aid-first",
  name: "Finding Aid First",
  description: "Quiet blue and grey with the finding aid's tree up front.",
  colors: {
    page: "#f4f6f8",
    surface: "#ffffff",
    text: "#23292f",
    heading: "#23292f",
    muted: "#55606b",
    accent: "#0b4f8a",
    onAccent: "#ffffff",
    highlight: "#55606b",
    link: "#0b4f8a",
    border: "#c5ccd3",
    inputBorder: "#77828d",
    inputBackground: "#ffffff",
    headerBackground: "#ffffff",
    headerText: "#23292f",
    headerTitle: "#23292f",
    footerBackground: "#ffffff",
    footerText: "#55606b",
    placeholderBackground: "#d5dbe1",
    placeholderText: "#23292f",
  },
  fonts: { heading: "system-sans", body: "system-sans", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 600, headingCase: "none", navigationCase: "none" },
  shape: { corner: 3, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "bar", rule: "thin" },
  footer: { rule: "thin" },
  layouts: {
    item: "side",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "side",
    ...STANDARD_PAGES,
  },
});

/** A museum's: gallery white, serif headings, labels in capitals (design: Cormorant Garamond, Inter). */
const MUSEUM_LABEL = starter({
  key: "museum-label",
  name: "Museum Label",
  description: "Gallery white, serif headings and small capitals, like a wall label.",
  colors: {
    page: "#f6f5f2",
    surface: "#ffffff",
    text: "#1a1a1a",
    heading: "#1a1a1a",
    muted: "#5a5a5a",
    accent: "#1a1a1a",
    onAccent: "#ffffff",
    highlight: "#5a5a5a",
    link: "#1a1a1a",
    border: "#c9c7c0",
    inputBorder: "#6e6c66",
    inputBackground: "#ffffff",
    headerBackground: "#f6f5f2",
    headerText: "#1a1a1a",
    headerTitle: "#1a1a1a",
    footerBackground: "#f6f5f2",
    footerText: "#5a5a5a",
    placeholderBackground: "#dddbd5",
    placeholderText: "#3a3a3a",
  },
  fonts: { heading: "system-serif", body: "system-sans", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "uppercase" },
  shape: { corner: 0, borderWidth: 1, shadow: "soft", spacing: "regular" },
  header: { style: "plain", rule: "none" },
  footer: { rule: "thin" },
  layouts: {
    item: "stack",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "stack",
    ...STANDARD_PAGES,
  },
});

/** The five starter themes, Reading Room (the default) first. */
export const STARTER_THEMES: readonly Theme[] = Object.freeze([
  READING_ROOM,
  LIBRARY_STACKS,
  PLAIN_ACCESS,
  FINDING_AID_FIRST,
  MUSEUM_LABEL,
]);

/** The starter a site draws with when it has chosen no theme. */
export const DEFAULT_STARTER_THEME_KEY = "reading-room";

/** The key of the starter that sets the accessibility floor. */
export const FLOOR_STARTER_THEME_KEY = "plain-access";

/** A starter theme by key, or undefined. */
export function starterTheme(key: string): Theme | undefined {
  return STARTER_THEMES.find((theme) => theme.key === key);
}

/** A starter as the theme file a system manager could upload (D-132's JSON). */
export function starterThemeFile(theme: Theme): string {
  return JSON.stringify(theme, null, 2);
}
