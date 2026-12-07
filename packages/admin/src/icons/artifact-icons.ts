/**
 * The Oculus artifact icons (T-124, D-237): 1,100 flat two-tone pictures of
 * archive objects, used for item types, empty screens, menus, wizards and
 * the public sites' browse tiles. Most are drawings of their own; the rest
 * are colour variations of the first 321 drawings, kept until the nightly
 * builds replace them with new drawings. A replaced variation's id stays
 * valid as an alias of the drawing that took its place (D-294), so a type
 * or page that saved it keeps showing an icon.
 *
 * This file and `artifact-icons-data.ts` are written by
 * `tools/artifact-icons/build.py` into both @oculus/core (the public sites)
 * and the admin, which has no dependency on core. Edit the copy in
 * `tools/artifact-icons/` and run the script; never edit either copy.
 *
 * Every picture is fixed markup from the repository, never from a person or
 * a request: no text, links, scripts or styles, only shapes and colours.
 * The icons are decoration beside a visible label, so the SVG carries
 * `aria-hidden="true"` and no title.
 */
import {
  ARTIFACT_ICON_ALIASES,
  ARTIFACT_ICON_LIST,
  ARTIFACT_ICON_PALETTES,
} from "./artifact-icons-data.js";

export interface ArtifactIcon {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  /** The drawing this icon uses (its own id for a drawing). */
  readonly drawing: string;
  /** "" for a drawing's own colours, else the variation's palette. */
  readonly palette: string;
}

/** The icon used when nothing matches. */
export const FALLBACK_ARTIFACT_ICON = "catalog-card";

export const ARTIFACT_ICONS: readonly ArtifactIcon[] = Object.freeze(
  ARTIFACT_ICON_LIST.map(([id, name, category, drawing, palette]) =>
    Object.freeze({ id, name, category, drawing, palette }),
  ),
);

const OWN_IDS: ReadonlyMap<string, ArtifactIcon> = new Map(
  ARTIFACT_ICONS.map((icon) => [icon.id, icon]),
);

/** Every id, a replaced variation's old id included (it gives the drawing that replaced it). */
const BY_ID: ReadonlyMap<string, ArtifactIcon> = new Map([
  ...OWN_IDS,
  ...Object.entries(ARTIFACT_ICON_ALIASES).flatMap(([old, now]): [string, ArtifactIcon][] => {
    const icon = OWN_IDS.get(now);
    return icon === undefined ? [] : [[old, icon]];
  }),
]);

/** True when `id` names one of the icons (or is a replaced variation's old id). */
export function isArtifactIconId(id: string): boolean {
  return BY_ID.has(id);
}

const FALLBACK: ArtifactIcon = Object.freeze({
  id: FALLBACK_ARTIFACT_ICON,
  name: "Catalog card",
  category: "Archive care",
  drawing: FALLBACK_ARTIFACT_ICON,
  palette: "",
});

/** The icon with this id (a replaced variation's gives its new drawing), or the fallback. */
export function artifactIcon(id: string): ArtifactIcon {
  return BY_ID.get(id) ?? FALLBACK;
}

const INK = "#1d3461";
const MID = "#3b5a8f";
const ACCENT = "#f28c28";

// The drawings arrive in a file of their own (D-294): the first screen
// doesn't wait for them, and an icon shows once they are in.
let loaded: Readonly<Record<string, string>> | undefined;
let loading: Promise<void> | undefined;
const listeners = new Set<() => void>();

/** Starts loading the drawings (once); resolves when they are in. */
export function loadArtifactIconDrawings(): Promise<void> {
  loading ??= import("./artifact-icon-drawings.js").then(
    (module) => {
      loaded = module.ARTIFACT_ICON_DRAWINGS;
      for (const listener of listeners) listener();
    },
    () => {
      // A failed download (offline, an update replaced the file): try again next time.
      loading = undefined;
    },
  );
  return loading;
}

/** True once the drawings are in. */
export function artifactIconDrawingsLoaded(): boolean {
  return loaded !== undefined;
}

/** Calls `listener` when the drawings arrive; returns the way to stop. */
export function onArtifactIconDrawings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A drawing's markup ("" for none, or before the drawings are in). */
function drawingOf(id: string): string {
  return loaded?.[id] ?? "";
}

/** The drawing's markup with a variation's colours swapped in. */
function paint(markup: string, palette: string): string {
  const swap = (
    ARTIFACT_ICON_PALETTES as Readonly<Record<string, { ink: string; mid: string; accent: string }>>
  )[palette];
  if (swap === undefined) return markup;
  return markup.replaceAll(INK, swap.ink).replaceAll(MID, swap.mid).replaceAll(ACCENT, swap.accent);
}

/**
 * A whole `<svg>` for the icon (the fallback for an unknown id), `size`
 * pixels square. Decoration only: `aria-hidden="true"`, `focusable="false"`.
 */
export function artifactIconSvg(id: string, size = 48): string {
  const icon = artifactIcon(id);
  const markup = paint(drawingOf(icon.drawing), icon.palette);
  const px = Number.isFinite(size) && size > 0 && size <= 512 ? Math.round(size) : 48;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${String(px)}" height="${String(px)}" ` +
    `aria-hidden="true" focusable="false">${markup}</svg>`
  );
}

/** The icon as a `data:` URL, for an `<img>` where inline SVG isn't wanted. */
export function artifactIconDataUrl(id: string, size = 48): string {
  return `data:image/svg+xml,${encodeURIComponent(artifactIconSvg(id, size))}`;
}

/** Everyday words for collection types, pointing at the icon that fits. */
const SYNONYMS: Readonly<Record<string, string>> = Object.freeze({
  photo: "photograph",
  picture: "photograph",
  image: "photograph",
  snapshot: "photograph",
  portrait: "cabinet-card",
  negative: "glass-plate-negative",
  slide: "lantern-slide",
  correspondence: "letter",
  mail: "envelope",
  document: "letter",
  paper: "letter",
  record: "catalog-card",
  item: "catalog-card",
  object: "archive-box",
  artifact: "archive-box",
  artefact: "archive-box",
  collection: "archive-box",
  fonds: "archive-box",
  series: "folder",
  file: "folder",
  "archival-unit": "folder",
  "digital-asset": "usb-drive",
  digital: "usb-drive",
  agent: "ribbon-badge",
  person: "ribbon-badge",
  people: "ribbon-badge",
  donor: "ribbon-badge",
  organization: "courthouse",
  family: "family-record-book",
  place: "house",
  building: "house",
  event: "calendar",
  map: "map",
  plat: "survey-plat",
  newspaper: "newspaper",
  clipping: "scrapbook",
  book: "book",
  volume: "book",
  textile: "quilt",
  clothing: "uniform-jacket",
  costume: "dress",
  uniform: "uniform-jacket",
  audio: "cassette-tape",
  recording: "vinyl-record",
  "oral-history": "cassette-tape",
  interview: "microphone",
  music: "sheet-music",
  video: "film-reel",
  film: "film-reel",
  movie: "film-reel",
  deed: "deed",
  "deed-of-gift": "deed",
  gift: "deed",
  accession: "accession-tag",
  loan: "steamer-trunk",
  exhibit: "picture-frame",
  exhibition: "picture-frame",
  tool: "hammer",
  furniture: "chair",
  household: "teacup",
  toy: "teddy-bear",
  game: "checkerboard",
  military: "service-cap",
  medal: "medal",
  coin: "coin",
  money: "banknote",
  currency: "banknote",
  jewelry: "brooch",
  jewellery: "brooch",
  cemetery: "gravestone",
  grave: "gravestone",
  church: "church",
  school: "school",
  railroad: "locomotive",
  railway: "locomotive",
  ship: "ship",
  boat: "rowboat",
  vehicle: "car",
  farm: "barn",
  agriculture: "plow",
  oil: "oil-derrick",
  fishing: "fishing-net",
  search: "magnifier",
  site: "atlas",
  "public-site": "atlas",
  report: "report-card",
  form: "census-form",
  survey: "survey-plat",
});

function words(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function singular(word: string): string {
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(ches|shes|xes|sses)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) return word.slice(0, -1);
  return word;
}

const DRAWN_BY_SLUG: ReadonlyMap<string, string> = new Map(
  ARTIFACT_ICONS.filter((icon) => icon.palette === "").map((icon) => [icon.id, icon.id]),
);

function lookup(slug: string): string | undefined {
  if (slug === "") return undefined;
  return DRAWN_BY_SLUG.get(slug) ?? SYNONYMS[slug];
}

/**
 * The icon that best fits a type, category or section name ("Letters",
 * "Oral histories", "Photograph albums"): the whole name, then its words
 * from the last (the head noun in English) to the first, each also tried in
 * the singular. Falls back to the catalog card.
 */
export function artifactIconFor(name: string): string {
  const whole = words(name.slice(0, 200));
  const direct = lookup(whole) ?? lookup(singular(whole));
  if (direct !== undefined) return direct;
  const parts = whole.split("-").filter((part) => part !== "");
  for (let length = Math.min(parts.length, 3); length >= 2; length -= 1) {
    for (let start = parts.length - length; start >= 0; start -= 1) {
      const phrase = parts.slice(start, start + length);
      const head = phrase.slice(0, -1);
      const tried = [...head, ...phrase.slice(-1).map(singular)].join("-");
      const found = lookup(phrase.join("-")) ?? lookup(tried);
      if (found !== undefined) return found;
    }
  }
  for (const part of [...parts].reverse()) {
    const found = lookup(part) ?? lookup(singular(part));
    if (found !== undefined) return found;
  }
  return FALLBACK_ARTIFACT_ICON;
}
