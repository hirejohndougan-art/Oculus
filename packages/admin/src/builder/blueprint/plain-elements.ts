/**
 * What can be put on a page, as the builder lists it on the left (S-3240;
 * John, 2026-12-29: "you also make the user hunt for the widgets … let the
 * widgets all show on the left"): every element, in groups named for what
 * someone wants to do, those used most first. Pure.
 */
import type { Add } from "./plain-parts";

/** One tile: an element by its name, or a small arrangement of several (`piece:`). */
export type Tile = string;
const PIECE = "piece:";
export const pieceTile = (add: Add): Tile => `${PIECE}${add}`;
/** The arrangement a tile stands for; undefined for a single element. */
export const pieceIn = (tile: Tile): Add | undefined =>
  tile.startsWith(PIECE) ? (tile.slice(PIECE.length) as Add) : undefined;

export const GROUPS = [
  [
    "most",
    [
      pieceTile("words"),
      "heading",
      "image",
      pieceTile("photo_words"),
      "gallery",
      "video",
      pieceTile("timeline"),
      pieceTile("map"),
      "button-group",
      "page-sources",
    ],
  ],
  // What a header or footer is for.
  ["top", ["site-logo", "nav-menu", "site-link"]],
  [
    "archive",
    [
      "featured-record",
      "collection-items",
      "collection-outline",
      "collections-list",
      "browse-facets",
      "recently-added",
      "random-items",
      "browse-by-decade",
      "people-list",
      "records-map",
      "filmstrip",
      "postcard",
      "arrivals-board",
      "recording",
      "file-download",
    ],
  ],
  ["exhibits", ["story-cards", "exhibit-pages", "exhibit-card", "credits"]],
  [
    "photos",
    [
      "image-carousel",
      "slides",
      "before-after",
      "hotspot",
      "image-swap",
      "hover-card",
      "image-box",
      "image-accordion",
      "scrolling-image",
      "logo-carousel",
      "device-mockup",
    ],
  ],
  [
    "words",
    [
      "blockquote",
      "icon-list",
      "icon-box",
      "icon",
      "dual-heading",
      "text-path",
      pieceTile("sources"),
      "process-steps",
      "how-to",
      "tabs",
      "accordion",
      "toggle",
      "content-reveal",
      "content-toggle",
      "alert",
      "tooltip",
      "table-of-contents",
    ],
  ],
  ["numbers", ["data-table", "chart", "counter", "stats-grid", "progress-bar", "progress-ring"]],
  [
    "visiting",
    [
      "visiting-details",
      "business-hours",
      "site-form",
      "team-member",
      "social-icons",
      "share-buttons",
    ],
  ],
  ["layout", ["section", "inner-section", "container", "divider", "spacer", "menu-anchor"]],
  [
    "way",
    [
      "site-search",
      "search-form",
      "site-title",
      "breadcrumbs",
      "sitemap",
      "back-to-top",
      "progress-tracker",
      "copyright",
    ],
  ],
  [
    "promotion",
    [
      "call-to-action",
      "testimonial",
      "testimonial-carousel",
      "rating",
      "review-box",
      "price-list",
      "price-table",
      "comparison-table",
      "flip-box",
      "notification-bar",
    ],
  ],
] as const satisfies readonly (readonly [string, readonly Tile[]])[];
export type Group = (typeof GROUPS)[number][0] | "rest";

/** An element as the builder's settings have it. */
export interface Element {
  readonly name: string;
  readonly title: string;
  readonly icon: string;
  readonly keywords?: readonly string[];
}
export interface TileShown {
  readonly tile: Tile;
  readonly title: string;
  readonly icon: string;
}

/** The element whose place and drawing a small arrangement takes. */
const STANDS_FOR: Readonly<Record<Add, string>> = {
  words: "text-editor",
  photo_words: "image",
  timeline: "timeline",
  map: "places-map",
  sources: "text-editor",
};
/** Those that are the element itself, only with something in it to start from. */
const STARTED = new Set<string>(["text-editor", "timeline", "places-map"]);

/**
 * The groups with what can go here, those with these words in their name,
 * their other names or their keywords. One in no group is shown last, so a
 * new element is never missing.
 */
export function shownGroups(
  elements: readonly Element[],
  pieceTitle: (add: Add) => string,
  words = "",
  inPart = false,
): readonly { readonly id: Group; readonly tiles: readonly TileShown[] }[] {
  const wanted = words.trim().toLowerCase();
  const by = new Map(elements.map((e) => [e.name, e]));
  const listed = new Set<string>(STARTED);
  const fits = (title: string, e: Element) =>
    wanted === "" ||
    [title, e.title, e.name, ...(e.keywords ?? [])].some((w) => w.toLowerCase().includes(wanted));
  const shown = (tile: Tile): TileShown | undefined => {
    const add = pieceIn(tile);
    const e = by.get(add === undefined ? tile : STANDS_FOR[add]);
    if (add === undefined) listed.add(tile);
    if (e === undefined) return undefined;
    const title = add === undefined ? e.title : pieceTitle(add);
    return fits(title, e) ? { tile, title, icon: e.icon } : undefined;
  };
  // On a page there is no top or bottom to add to: a menu is one more way to find the way.
  const top: readonly Tile[] = inPart ? [] : GROUPS[1][1];
  const groups: { id: Group; tiles: readonly TileShown[] }[] = GROUPS.map(([id, tiles]) => ({
    id,
    tiles: (id === "way" ? [...tiles, ...top] : id === "top" && !inPart ? [] : tiles).flatMap(
      (tile: Tile) => shown(tile) ?? [],
    ),
  }));
  const rest = elements.filter((e) => !listed.has(e.name));
  groups.push({ id: "rest", tiles: rest.flatMap((e) => shown(e.name) ?? []) });
  return groups.filter((g) => g.tiles.length > 0);
}
