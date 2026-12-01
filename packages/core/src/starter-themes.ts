/**
 * The twenty designed themes (T-081a, T-110, D-217): Reading Room (the
 * default, always installed), Library Stacks, Plain Access, Finding Aid
 * First and Museum Label (the five first starters), and Broadsheet, Card
 * Catalog, Gallery Wall, Bayou, Swiss Grid, Timeline, Map Room, Ledger,
 * Railroad Depot, Blueprint, Postcard, Courthouse, Contact Sheet, Coastal
 * Light and Night Archive, as theme files in D-132's format, from the design
 * notes (branch `design/public-site-themes`, `tools/theme-generator/themes.py`
 * and `motifs.py`). Each is checked by `validateTheme` exactly as an
 * uploaded theme is (starter-themes.test.ts), with no pair near the contrast
 * line for its header style, so a site choosing one starts with no warning.
 * What a design drew with code of its own (the decade bar, the map, the film
 * strip, the departure board, the postcard) is a block a site adds in the
 * Pages tab (T-086); each theme's notes (`STARTER_THEME_NOTES`) say which.
 *
 * Fonts: each names the fonts its design gives it, all openly licensed
 * (SIL OFL 1.1), bundled and served by Oculus itself (T-081b, T-110a,
 * D-073), so a theme never names a font Oculus can't serve.
 *
 * Plain Access is the accessibility floor (T-081): the plainest, larger
 * text (20 px), thick borders, square corners, roomy spacing, and every
 * text pair at WCAG AAA (7:1) or better. The others meet AA (D-132's check)
 * and are measured against it in the tests.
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
  fonts: { heading: "lora", body: "nunito-sans", mono: "system-mono" },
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
  fonts: { heading: "atkinson-hyperlegible", body: "atkinson-hyperlegible", mono: "system-mono" },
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
  fonts: { heading: "ibm-plex-sans", body: "ibm-plex-sans", mono: "ibm-plex-mono" },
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
  fonts: { heading: "cormorant-garamond", body: "inter", mono: "system-mono" },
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

// The fifteen other designed themes (T-110a, D-217), in the design's order.
// Mapped from the design: `page` is the content area's colour (Card
// Catalog's paper, Blueprint's blue); a 1 or 2 px header or footer line is
// `thin`, 4 px or more `thick`, a double line `double`; a hard drop shadow
// `offset`; each page template's layout the nearest of PAGE_TEMPLATE_LAYOUTS.

const BROADSHEET = starter({
  key: "broadsheet",
  name: "Broadsheet",
  description: "A newspaper front page: black on white, bold serif headlines and ruled columns.",
  colors: {
    page: "#ffffff",
    surface: "#ffffff",
    text: "#1c1c1c",
    heading: "#111111",
    muted: "#4a4a4a",
    accent: "#111111",
    onAccent: "#ffffff",
    highlight: "#7a1f1f",
    link: "#111111",
    border: "#1c1c1c",
    inputBorder: "#1c1c1c",
    inputBackground: "#ffffff",
    headerBackground: "#ffffff",
    headerText: "#111111",
    headerTitle: "#111111",
    footerBackground: "#ffffff",
    footerText: "#4a4a4a",
    placeholderBackground: "#d9d9d9",
    placeholderText: "#333333",
  },
  fonts: { heading: "playfair-display", body: "source-serif-4", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 0, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "centered", rule: "none" },
  footer: { rule: "double" },
  layouts: {
    item: "stack",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "stack",
    ...STANDARD_PAGES,
  },
});

const CARD_CATALOG = starter({
  key: "card-catalog",
  name: "Card Catalog",
  description: "A library card drawer: a wood-brown header, cream cards and typewriter text.",
  colors: {
    page: "#f4ead2",
    surface: "#fffaf0",
    text: "#2b2118",
    heading: "#2b2118",
    muted: "#5a4632",
    accent: "#2b2118",
    onAccent: "#f4ead2",
    // The design's #b23a2e is 4.96:1 on the cards' paper, under the 5:1
    // warning line (D-135); one step darker clears it (D-217).
    highlight: "#b0392e",
    link: "#5a2a0c",
    border: "#2b2118",
    inputBorder: "#2b2118",
    inputBackground: "#fffaf0",
    headerBackground: "#5b4632",
    headerText: "#f4ead2",
    headerTitle: "#f4ead2",
    footerBackground: "#5b4632",
    footerText: "#f4ead2",
    placeholderBackground: "#d8ccb0",
    placeholderText: "#2b2118",
  },
  fonts: { heading: "zilla-slab", body: "courier-prime", mono: "courier-prime" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 4, borderWidth: 1, shadow: "none", spacing: "regular" },
  // The design's header is the drawer's wood around the cards: a bar of
  // its own colour, as the page here is the cards' paper (D-217).
  header: { style: "bar", rule: "none" },
  footer: { rule: "none" },
  layouts: {
    item: "side",
    collection: "grid",
    findingAid: "tree",
    search: "grid",
    entity: "side",
    ...STANDARD_PAGES,
  },
});

const GALLERY_WALL = starter({
  key: "gallery-wall",
  name: "Gallery Wall",
  description: "A dark gallery: images first on near-black walls, with quiet white type.",
  colors: {
    page: "#141414",
    surface: "#1f1f1f",
    text: "#e8e8e8",
    heading: "#ffffff",
    muted: "#c4c4c4",
    accent: "#ffffff",
    onAccent: "#141414",
    highlight: "#c4c4c4",
    link: "#ffffff",
    border: "#4a4a4a",
    inputBorder: "#8a8a8a",
    inputBackground: "#1f1f1f",
    headerBackground: "#141414",
    headerText: "#ffffff",
    headerTitle: "#ffffff",
    footerBackground: "#141414",
    footerText: "#c4c4c4",
    placeholderBackground: "#3a3a3a",
    placeholderText: "#d0d0d0",
  },
  fonts: { heading: "inter", body: "inter", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 0, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "plain", rule: "none" },
  footer: { rule: "thin" },
  layouts: {
    item: "stack",
    collection: "grid",
    findingAid: "tree",
    search: "grid",
    entity: "stack",
    ...STANDARD_PAGES,
  },
});

const BAYOU = starter({
  key: "bayou",
  name: "Bayou",
  description: "Deep green water and a warm gold accent, soft corners and friendly type.",
  colors: {
    page: "#eef3ee",
    surface: "#ffffff",
    text: "#24332f",
    heading: "#12403a",
    muted: "#44574f",
    accent: "#e6c15a",
    onAccent: "#1d2a12",
    highlight: "#0f4f47",
    link: "#0f4f47",
    border: "#c3d4cc",
    inputBorder: "#6f857c",
    inputBackground: "#ffffff",
    headerBackground: "#12403a",
    headerText: "#ffffff",
    headerTitle: "#ffffff",
    footerBackground: "#12403a",
    footerText: "#dcebe6",
    placeholderBackground: "#c3d4cc",
    placeholderText: "#24332f",
  },
  fonts: { heading: "fraunces", body: "public-sans", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 8, borderWidth: 1, shadow: "none", spacing: "regular" },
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

const SWISS_GRID = starter({
  key: "swiss-grid",
  name: "Swiss Grid",
  description: "A strict black and white grid, one red highlight and heavy sans-serif type.",
  colors: {
    page: "#ffffff",
    surface: "#ffffff",
    text: "#111111",
    heading: "#111111",
    muted: "#4a4a4a",
    accent: "#111111",
    onAccent: "#ffffff",
    highlight: "#c8102e",
    link: "#111111",
    border: "#111111",
    inputBorder: "#111111",
    inputBackground: "#ffffff",
    headerBackground: "#ffffff",
    headerText: "#111111",
    headerTitle: "#111111",
    footerBackground: "#ffffff",
    footerText: "#4a4a4a",
    placeholderBackground: "#d6d6d6",
    placeholderText: "#333333",
  },
  fonts: { heading: "archivo", body: "archivo", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 800, headingCase: "none", navigationCase: "none" },
  shape: { corner: 0, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "plain", rule: "thick" },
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

const TIMELINE = starter({
  key: "timeline",
  name: "Timeline",
  description: "Navy and parchment with a gold accent, for a history told decade by decade.",
  colors: {
    page: "#f7f4ec",
    surface: "#ffffff",
    text: "#26303f",
    heading: "#1b2a4a",
    muted: "#4a5361",
    accent: "#e6c15a",
    onAccent: "#1b2a4a",
    highlight: "#1b2a4a",
    link: "#1b2a4a",
    border: "#c9c2ae",
    inputBorder: "#7a7462",
    inputBackground: "#ffffff",
    headerBackground: "#1b2a4a",
    headerText: "#ffffff",
    headerTitle: "#ffffff",
    footerBackground: "#1b2a4a",
    footerText: "#ffffff",
    placeholderBackground: "#cfc9b8",
    placeholderText: "#333a45",
  },
  fonts: { heading: "work-sans", body: "work-sans", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 800, headingCase: "none", navigationCase: "none" },
  shape: { corner: 0, borderWidth: 1, shadow: "none", spacing: "regular" },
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

const MAP_ROOM = starter({
  key: "map-room",
  name: "Map Room",
  description: "Survey paper, brown ink and a rust accent, for places and maps.",
  colors: {
    page: "#f1ecdf",
    surface: "#ffffff",
    text: "#2d2a24",
    heading: "#2d2a24",
    muted: "#4f493f",
    accent: "#7a2e12",
    onAccent: "#ffffff",
    highlight: "#7a2e12",
    link: "#7a2e12",
    border: "#2d2a24",
    inputBorder: "#2d2a24",
    inputBackground: "#ffffff",
    headerBackground: "#f1ecdf",
    headerText: "#2d2a24",
    headerTitle: "#2d2a24",
    footerBackground: "#2d2a24",
    footerText: "#f1ecdf",
    placeholderBackground: "#cfc8b4",
    placeholderText: "#2d2a24",
  },
  fonts: { heading: "bitter", body: "karla", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 0, borderWidth: 1, shadow: "none", spacing: "regular" },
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

const LEDGER = starter({
  key: "ledger",
  name: "Ledger",
  description: "A bound account book: pale green paper, double rules and dark green ink.",
  colors: {
    page: "#eef2e6",
    surface: "#fbfdf7",
    text: "#1f2a22",
    heading: "#1f2a22",
    muted: "#3d4a40",
    accent: "#1f3d2b",
    onAccent: "#ffffff",
    highlight: "#8a1c1c",
    link: "#1f3d2b",
    border: "#1f3d2b",
    inputBorder: "#1f3d2b",
    inputBackground: "#ffffff",
    headerBackground: "#eef2e6",
    headerText: "#1f2a22",
    headerTitle: "#1f2a22",
    footerBackground: "#eef2e6",
    footerText: "#3d4a40",
    placeholderBackground: "#d3dccb",
    placeholderText: "#1f2a22",
  },
  fonts: { heading: "libre-baskerville", body: "libre-baskerville", mono: "ibm-plex-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 0, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "plain", rule: "double" },
  footer: { rule: "double" },
  layouts: {
    item: "stack",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "stack",
    ...STANDARD_PAGES,
  },
});

const RAILROAD_DEPOT = starter({
  key: "railroad-depot",
  name: "Railroad Depot",
  description: "Station signs: black bars, yellow titles and condensed capitals.",
  colors: {
    page: "#f3efe6",
    surface: "#ffffff",
    text: "#1b1b1b",
    heading: "#111111",
    muted: "#444444",
    accent: "#111111",
    onAccent: "#f4c430",
    highlight: "#6b4e00",
    link: "#111111",
    border: "#111111",
    inputBorder: "#111111",
    inputBackground: "#ffffff",
    headerBackground: "#111111",
    headerText: "#ffffff",
    headerTitle: "#f4c430",
    footerBackground: "#111111",
    footerText: "#ffffff",
    placeholderBackground: "#cfc9bb",
    placeholderText: "#1b1b1b",
  },
  fonts: { heading: "barlow-condensed", body: "barlow", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 800, headingCase: "uppercase", navigationCase: "uppercase" },
  shape: { corner: 0, borderWidth: 3, shadow: "none", spacing: "regular" },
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

const BLUEPRINT = starter({
  key: "blueprint",
  name: "Blueprint",
  description: "White lines on drafting blue and monospace text, for plans and drawings.",
  colors: {
    page: "#14397a",
    surface: "#0e2a5c",
    text: "#ffffff",
    heading: "#ffffff",
    muted: "#cfe0ff",
    accent: "#ffffff",
    onAccent: "#14397a",
    highlight: "#cfe0ff",
    link: "#ffffff",
    border: "#ffffff",
    inputBorder: "#ffffff",
    inputBackground: "#0e2a5c",
    headerBackground: "#14397a",
    headerText: "#ffffff",
    headerTitle: "#ffffff",
    footerBackground: "#14397a",
    footerText: "#cfe0ff",
    placeholderBackground: "#2a4f90",
    placeholderText: "#ffffff",
  },
  fonts: { heading: "space-grotesk", body: "space-mono", mono: "space-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "uppercase" },
  shape: { corner: 0, borderWidth: 2, shadow: "none", spacing: "regular" },
  header: { style: "plain", rule: "thin" },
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

const POSTCARD = starter({
  key: "postcard",
  name: "Postcard",
  description: "Seaside mint and teal with a red stamp accent, and cards with an offset shadow.",
  colors: {
    page: "#d8ece9",
    surface: "#fffdf6",
    text: "#1f3336",
    heading: "#0d5560",
    muted: "#3a5256",
    accent: "#a6321f",
    onAccent: "#ffffff",
    highlight: "#a6321f",
    link: "#0d5560",
    border: "#1f3336",
    inputBorder: "#1f3336",
    inputBackground: "#fffdf6",
    headerBackground: "#d8ece9",
    headerText: "#0d5560",
    headerTitle: "#0d5560",
    footerBackground: "#0d5560",
    footerText: "#ffffff",
    placeholderBackground: "#c7d6d3",
    placeholderText: "#1f3336",
  },
  fonts: { heading: "dm-serif-display", body: "dm-sans", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 400, headingCase: "none", navigationCase: "none" },
  shape: { corner: 4, borderWidth: 1, shadow: "offset", spacing: "regular" },
  header: { style: "plain", rule: "none" },
  footer: { rule: "none" },
  layouts: {
    item: "side",
    collection: "grid",
    findingAid: "tree",
    search: "grid",
    entity: "side",
    ...STANDARD_PAGES,
  },
});

const COURTHOUSE = starter({
  key: "courthouse",
  name: "Courthouse",
  description: "Civic navy and white with serif headings, for public records.",
  colors: {
    page: "#ffffff",
    surface: "#f1f3f6",
    text: "#232a33",
    heading: "#14315c",
    muted: "#4a5462",
    accent: "#14315c",
    onAccent: "#ffffff",
    highlight: "#7a1f2b",
    link: "#14315c",
    border: "#b9c1cc",
    inputBorder: "#6b7684",
    inputBackground: "#ffffff",
    headerBackground: "#ffffff",
    headerText: "#14315c",
    headerTitle: "#14315c",
    footerBackground: "#14315c",
    footerText: "#ffffff",
    placeholderBackground: "#cdd3db",
    placeholderText: "#232a33",
  },
  fonts: { heading: "merriweather", body: "libre-franklin", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 0, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "centered", rule: "none" },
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

const CONTACT_SHEET = starter({
  key: "contact-sheet",
  name: "Contact Sheet",
  description: "A photographer’s proof sheet: grey paper, black frames and images in a grid.",
  colors: {
    page: "#ebebe8",
    surface: "#ffffff",
    text: "#161616",
    heading: "#161616",
    muted: "#444444",
    accent: "#161616",
    onAccent: "#ffffff",
    highlight: "#b3261e",
    link: "#111111",
    border: "#161616",
    inputBorder: "#161616",
    inputBackground: "#ffffff",
    headerBackground: "#ebebe8",
    headerText: "#161616",
    headerTitle: "#161616",
    footerBackground: "#161616",
    footerText: "#ffffff",
    placeholderBackground: "#c4c4c0",
    placeholderText: "#161616",
  },
  fonts: { heading: "manrope", body: "manrope", mono: "jetbrains-mono" },
  text: { baseSize: 16, headingWeight: 800, headingCase: "none", navigationCase: "none" },
  shape: { corner: 0, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "plain", rule: "none" },
  footer: { rule: "none" },
  layouts: {
    item: "side",
    collection: "grid",
    findingAid: "tree",
    search: "grid",
    entity: "side",
    ...STANDARD_PAGES,
  },
});

const COASTAL_LIGHT = starter({
  key: "coastal-light",
  name: "Coastal Light",
  description: "Light blues and greys with a quiet serif heading, calm and open.",
  colors: {
    page: "#f5f8fa",
    surface: "#ffffff",
    text: "#2b3a42",
    heading: "#1c2b33",
    muted: "#51636d",
    accent: "#1f5a73",
    onAccent: "#ffffff",
    highlight: "#51636d",
    link: "#1f5a73",
    border: "#c4d0d7",
    inputBorder: "#6c7f89",
    inputBackground: "#ffffff",
    headerBackground: "#f5f8fa",
    headerText: "#1c2b33",
    headerTitle: "#1c2b33",
    footerBackground: "#f5f8fa",
    footerText: "#51636d",
    placeholderBackground: "#d5e0e6",
    placeholderText: "#2b3a42",
  },
  fonts: { heading: "newsreader", body: "inter", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 500, headingCase: "none", navigationCase: "none" },
  shape: { corner: 4, borderWidth: 1, shadow: "none", spacing: "regular" },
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

const NIGHT_ARCHIVE = starter({
  key: "night-archive",
  name: "Night Archive",
  description: "A dark reading room: slate panels, amber links and the menu in a side column.",
  colors: {
    page: "#10141a",
    surface: "#171d26",
    text: "#d5dbe3",
    heading: "#ffffff",
    muted: "#aab4c0",
    accent: "#ffb454",
    onAccent: "#1a1205",
    highlight: "#ffb454",
    link: "#ffb454",
    border: "#323c4a",
    inputBorder: "#6b7787",
    inputBackground: "#171d26",
    headerBackground: "#171d26",
    headerText: "#d5dbe3",
    headerTitle: "#d5dbe3",
    footerBackground: "#10141a",
    footerText: "#aab4c0",
    placeholderBackground: "#2a3442",
    placeholderText: "#d5dbe3",
  },
  fonts: { heading: "space-grotesk", body: "inter", mono: "system-mono" },
  text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
  shape: { corner: 10, borderWidth: 1, shadow: "none", spacing: "regular" },
  header: { style: "sidebar", rule: "none" },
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

/** Every designed theme, Reading Room (the default) first, then the rest in the design's order. */
export const STARTER_THEMES: readonly Theme[] = Object.freeze([
  READING_ROOM,
  LIBRARY_STACKS,
  PLAIN_ACCESS,
  FINDING_AID_FIRST,
  MUSEUM_LABEL,
  BROADSHEET,
  CARD_CATALOG,
  GALLERY_WALL,
  BAYOU,
  SWISS_GRID,
  TIMELINE,
  MAP_ROOM,
  LEDGER,
  RAILROAD_DEPOT,
  BLUEPRINT,
  POSTCARD,
  COURTHOUSE,
  CONTACT_SHEET,
  COASTAL_LIGHT,
  NIGHT_ARCHIVE,
]);

/**
 * Each theme's notes for the Themes tab (T-110, D-217): what it is made
 * for and which Pages-tab block (T-085, T-086) suits it. Plain text, shown
 * as text; not part of the theme file.
 */
export const STARTER_THEME_NOTES: Readonly<Record<string, string>> = Object.freeze({
  "reading-room": "Always installed, and the theme a new site starts with. Suits every block.",
  "library-stacks":
    "Made for a library site. Pairs well with the Recent additions and Item grid blocks.",
  "plain-access":
    "The accessibility floor: the plainest and most readable, with large text, strong borders and AAA contrast.",
  "finding-aid-first":
    "For research archives. Pairs well with the Finding-aid tree block on the home page.",
  "museum-label": "For exhibits. Pairs well with the Featured item block and the Exhibits tab.",
  broadsheet: "Pairs well with the Recent additions block as the front page's lead stories.",
  "card-catalog": "Pairs well with the Item grid block, like cards in a drawer.",
  "gallery-wall": "Dark and image-led. Pairs well with the Item grid and Featured item blocks.",
  bayou: "Pairs well with the Featured item block.",
  "swiss-grid": "Pairs well with the Item grid block.",
  timeline: "Designed around the Decade bar block: add it to a page in the Pages tab.",
  "map-room":
    "Designed around the Map block: add it to a page in the Pages tab once map tiles are set in System settings.",
  ledger: "Pairs well with the Recent additions block, like a register of new entries.",
  "railroad-depot": "Designed around the Departure board block: add it to a page in the Pages tab.",
  blueprint:
    "Dark blue. The design's grid lines behind the page are not part of the theme (a theme holds no images).",
  postcard: "Designed around the Postcard block: add it to a page in the Pages tab.",
  courthouse: "Pairs well with the Finding-aid tree block, for court and county records.",
  "contact-sheet": "Designed around the Film strip block: add it to a page in the Pages tab.",
  "coastal-light": "Pairs well with the Featured item block.",
  "night-archive": "Dark, with the menu in a side column. Pairs well with the Item grid block.",
});

/** The starter a site draws with when it has chosen no theme, always installed (T-110). */
export const DEFAULT_STARTER_THEME_KEY = "reading-room";

/** The key of the starter that sets the accessibility floor. */
export const FLOOR_STARTER_THEME_KEY = "plain-access";

/** A starter theme by key, or undefined. */
export function starterTheme(key: string): Theme | undefined {
  return STARTER_THEMES.find((theme) => theme.key === key);
}

/** A starter's notes for the Themes tab, or undefined for any other key. */
export function starterThemeNotes(key: string): string | undefined {
  return Object.hasOwn(STARTER_THEME_NOTES, key) ? STARTER_THEME_NOTES[key] : undefined;
}

/** A starter as the theme file a system manager could upload (D-132's JSON). */
export function starterThemeFile(theme: Theme): string {
  return JSON.stringify(theme, null, 2);
}
