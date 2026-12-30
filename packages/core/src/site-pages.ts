/**
 * A site's own pages as data (T-084d1, D-161): an "About us", a visiting
 * page, a history of the collection. Pure: the service stores them (a
 * draft, then live, D-149) and the public pages draw them at their address
 * (T-084d3), escaping every value as text.
 *
 * A page is `{ id, title, address, blocks }`:
 * - `id`: a random UUID (version 4) the admin makes, kept for the page's
 *   life, so menus can link to it while its address changes;
 * - `title`: plain text, 1 to 120 characters;
 * - `address`: where it is on the site's host, `/` and one to four
 *   segments of lower-case letters, digits and single hyphens
 *   (`/about`, `/visit/hours`), at most 100 characters, or `/` alone for
 *   the site's home page (`HOME_PAGE_ADDRESS`, D-222); never under a path
 *   the public pages already use (`/records`, `/search`, `/site` …,
 *   `RESERVED_PAGE_SEGMENTS`), and two pages never share one;
 * - `blocks`: at most 50, from a closed list:
 *   - `heading` `{ level: 2 | 3, text }` (the title is the page's h1);
 *   - `text` `{ paragraphs }`: 1 to 50 paragraphs of plain text, each at
 *     most 5,000 characters (never markup: drawn as text);
 *   - `image` `{ recordId, description, caption? }`: the record's image,
 *     shown only while the record is public on the site (D-080), with its
 *     required text description (1 to 250 characters) and an optional
 *     caption;
 *   - `media` `{ mediaId, description, caption? }`: one image of the site's
 *     own media (T-088e2, D-171) by its ID, with the image block's
 *     description and caption rules; the service checks it is the site's;
 *   - `links` `{ items }`: 1 to 20 `{ label, link }`, links as the menus'
 *     (site-menus.ts: home, a record, a search, one of the site's pages, an
 *     http(s) address);
 *   - `form` `{ kind, intro? }` (T-088h1, D-173): a contact form, research
 *     request or donation offer with its fixed fields (site-forms.ts) and
 *     an optional plain-text introduction of at most 1,000 characters; at
 *     most one form on a page, and never in a header or footer;
 *   - the collection blocks (T-085), drawn on the server from public output
 *     only, a record's block showing nothing while the record isn't public
 *     on the site (D-080):
 *     - `search` `{ label? }`: a search box sending to the site's `/search`
 *       (the label at most 60 characters; "Search the collection" when
 *       left out);
 *     - `facets` `{ heading? }`: the site's browse facets as links to
 *       searches;
 *     - `items` `{ recordId, count }`: a grid of a collection's or a
 *       fonds' published parts, 1 to 48;
 *     - `tree` `{ recordId }`: a finding aid's published tree;
 *     - `featured` `{ recordId, description, caption? }`: one record with
 *       its image (the description required, D-027, as an image block's)
 *       and its title, linking to it;
 *     - `recent` `{ heading?, count }`: the site's most recently added or
 *       changed records, 1 to 12;
 *     - `collections` `{ heading? }`: the site's published top-level
 *       collections and fonds as cards, each with its picture, its
 *       description shortened and a link to it (S-370);
 *     - `personnel` `{ heading?, group? }`: the people the site lists
 *       (T-201), one group's or every group's, as cards;
 *     - `recordfiles` `{ recordId, show, heading? }`: a public record's
 *       files (T-200d3): its recordings to play, with captions and
 *       transcript (`play`), or all of them to download (`download`);
 *   - the theme blocks (T-086a), drawn the same way:
 *     - `decades` `{ heading? }`: the site's decades as a bar of links to
 *       searches (Timeline);
 *     - `filmstrip` `{ frames, heading? }`: 1 to 12 chosen records
 *       (`frames: [{ recordId }]`, each once), each shown by its first
 *       image, in a row (Contact Sheet);
 *     - `departures` `{ heading?, count }`: the newest records as a
 *       departure board, 1 to 12 (Railroad Depot);
 *     - `postcard` `{ recordId, description, message? }`: one record's image
 *       (the description required, as an image block's) with its title and
 *       a short message of at most 500 characters (Postcard);
 *     - `map` `{ places, heading? }`: 1 to 50 chosen place records
 *       (`places: [{ recordId }]`, each once) as pins on a map of the
 *       install's tile provider, and as a list of links (Map Room, T-086b1,
 *       D-179): a place shows only while public on the site, and only with
 *       its coordinates.
 *
 * **Legal pages** (T-088d, D-170): the privacy notice, the terms of use and
 * the accessibility statement have fixed places, `LEGAL_PAGES`
 * (`/privacy`, `/terms-of-use`, `/accessibility`). A page at one of those
 * addresses is that legal page: nothing else marks it, so there is nothing
 * more to store or check, and the public footer links to each one that is
 * live. Oculus supplies no wording for them (T-088d2, needs John).
 *
 * **Global blocks** (T-088f1, D-172): `globals`, any number of
 * `{ id, name, blocks }`, each a named list of 1 to 20 of the blocks above
 * (a random UUID kept for its life; a name of 1 to 80 characters, never
 * shared by two), edited once and placed on any number of pages by a
 * page block `global` `{ globalId }`. A global block never holds another,
 * and the header and footer don't place them. A page may place only one of
 * the site's global blocks; a global block still placed can't be removed
 * (`unknown_global` on the page that places it). They are drafted and
 * published with the pages (D-149).
 *
 * **A popup** (T-088g, D-177): a page may have `popup` `{ globalId, title }`:
 * one of the site's global blocks shown over the page in a non-modal box
 * with its title (1 to 80 characters, its accessible name), closed with a
 * button that needs no script. The global block must be the site's, as
 * for a placement, so one shown as a popup can't be removed either.
 *
 * Exhibits (T-088i1, D-175): `exhibits` (left out, none), any number, each
 * `{ id, title, coverPageId, pageIds, summary?, opensOn?, closesOn?, touchMinutes?, setup?, card? }`: a
 * story told across the site's own pages. The cover is one of the site's
 * pages (its blocks are the exhibit's cover: a featured record, a postcard,
 * text); `pageIds` are one or more of the site's pages in the order they
 * are read. A page belongs to at most one exhibit, as its cover or one of
 * its pages, so its exhibit menu is never ambiguous. `summary` is plain
 * text of at most 1,000 characters; `opensOn` and `closesOn` are days
 * (`YYYY-MM-DD`), the closing day never before the opening one, shown on
 * the cover only (an exhibit is drafted and published with the pages,
 * D-149; its days don't hide it).
 *
 * A site has any number of pages (T-208d, D-1033); what has a size is each
 * page, global block and exhibit. Plain text everywhere follows the menus' rule:
 * NFC, trimmed, no control or format characters. Nothing else is
 * accepted: unknown keys and block types are refused.
 */
export * from "./site-page-parts.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import {
  checkLayout,
  layoutBlocks,
  layoutFromBlocks,
  widgetPaths,
  type PageLayout,
} from "./builder-layout.js";
import { elementBlocks } from "./blueprint/blocks.js";
import { checkBlueprintPage } from "./blueprint/check.js";
import { HEADER_WIDGETS } from "./blueprint/oculus-widgets.js";
import type { BlueprintPage } from "./blueprint/types.js";
import { checkExhibitCard, type ExhibitCard } from "./exhibit-card.js";
import { pageElements } from "./blueprint/walk.js";
import type { RandomKind } from "./site-page-parts.js";
import {
  EXHIBIT_PART_KEYS,
  checkExhibitParts,
  exhibitLinks,
  type ExhibitHeader,
  type ExhibitLook,
} from "./site-exhibit-parts.js";
import {
  HIDEABLE_PAGE_KEYS,
  isHideablePageKey,
  standardPage,
  type HideablePageKey,
} from "./site-page-parts.js";
import { checkLesson, type Lesson } from "./lessons.js";
import { isRecordId } from "./record-id.js";
import { checkRichText, richTextLinks, type RichBlock } from "./rich-text.js";
import {
  builderBlockLinks,
  builderBlockMediaIds,
  builderBlockPictures,
  builderBlockRecordIds,
  isBuilderBlockType,
  type BuilderBlock,
} from "./builder-blocks.js";
import {
  HOME_PAGE_ADDRESS,
  MAX_BLOCK_LINKS,
  MAX_BLOCK_LINK_LABEL,
  MAX_EXHIBIT_SUMMARY,
  MAX_FILMSTRIP_ITEMS,
  MAX_GLOBAL_BLOCK_BLOCKS,
  MAX_GLOBAL_BLOCK_NAME,
  MAX_GRID_ITEMS,
  MAX_HEADING,
  MAX_IMAGE_CAPTION,
  MAX_IMAGE_DESCRIPTION,
  MAX_MAP_PLACES,
  MAX_PAGE_ADDRESS,
  MAX_PAGE_BLOCKS,
  MAX_PAGE_PICTURES,
  MAX_PAGE_SEGMENTS,
  MAX_PAGE_TITLE,
  MAX_PARAGRAPH,
  MAX_PARAGRAPHS,
  MAX_POPUP_TITLE,
  MAX_POSTCARD_MESSAGE,
  MAX_RANDOM_ITEMS,
  MAX_RECENT_ITEMS,
  MAX_SEARCH_LABEL,
  RANDOM_KINDS,
  RESERVED_PAGE_SEGMENTS,
  addressOk,
  isBuilderPage,
} from "./site-page-parts.js";
import { checkBuilderBlock } from "./builder-block-check.js";
import { FORM_KINDS, MAX_FORM_INTRO, isFormKind, type FormKind } from "./site-forms.js";
import {
  checkMenuLink,
  checkPlainText,
  onlyKeys,
  type MenuItem,
  type SecondaryMenu,
  type SiteMenuItem,
} from "./site-menus.js";
import { isTourWay, routePoints, type TourWay } from "./map-tiles.js";

export const PAGE_BLOCK_TYPES = Object.freeze([
  "heading",
  "text",
  "image",
  "media",
  "links",
  "form",
  "search",
  "facets",
  "items",
  "tree",
  "featured",
  "recent",
  "decades",
  "filmstrip",
  "departures",
  "postcard",
  "map",
  // Every record public on the site that has a position, clustered, with
  // type and decade filters as links (S-494, D-639).
  "recordmap",
  "collections",
  // A few public records at random (S-189b): the home page's "From the collection".
  "random",
  // Formatted text without HTML (T-131o, D-247): rich-text.ts.
  "richtext",
  // A holding institution's contact, hours, access and holdings (S-492).
  "institution",
  // The people the site names: archivists, volunteers, staff (T-201, D-730).
  "personnel",
  // A record's recordings to play, or its files to download (T-200d3).
  "recordfiles",
] as const);
export type PageBlockType = (typeof PAGE_BLOCK_TYPES)[number];

export type PageBlock =
  | { readonly type: "heading"; readonly level: 2 | 3; readonly text: string }
  | { readonly type: "text"; readonly paragraphs: readonly string[] }
  | { readonly type: "richtext"; readonly content: readonly RichBlock[] }
  | {
      readonly type: "image";
      readonly recordId: string;
      readonly description: string;
      readonly caption?: string;
    }
  | {
      readonly type: "media";
      readonly mediaId: string;
      readonly description: string;
      readonly caption?: string;
    }
  | { readonly type: "links"; readonly items: readonly MenuItem[] }
  | { readonly type: "form"; readonly kind: FormKind; readonly intro?: string }
  | { readonly type: "search"; readonly label?: string }
  | { readonly type: "facets"; readonly heading?: string }
  | { readonly type: "items"; readonly recordId: string; readonly count: number }
  | { readonly type: "tree"; readonly recordId: string }
  | {
      readonly type: "featured";
      readonly recordId: string;
      readonly description: string;
      readonly caption?: string;
    }
  | { readonly type: "recent"; readonly heading?: string; readonly count: number }
  | { readonly type: "decades"; readonly heading?: string }
  | { readonly type: "collections"; readonly heading?: string }
  | {
      readonly type: "random";
      readonly heading?: string;
      readonly count: number;
      readonly kind?: RandomKind;
    }
  | {
      readonly type: "filmstrip";
      readonly frames: readonly { readonly recordId: string }[];
      readonly heading?: string;
    }
  | { readonly type: "departures"; readonly heading?: string; readonly count: number }
  | {
      readonly type: "postcard";
      readonly recordId: string;
      readonly description: string;
      readonly message?: string;
    }
  | {
      readonly type: "map";
      readonly places: readonly { readonly recordId: string }[];
      readonly heading?: string;
      /** The places are a tour's stops, in order; `route` as `routePoints` reads it (T-214). */
      readonly tour?: { readonly by: TourWay; readonly route?: string };
    }
  // Every record public on the site that has a position (S-494, D-639);
  // `linkedPlaces`: records with none of their own placed at a place they
  // link to (D-638), off unless the site's manager turns it on.
  | { readonly type: "recordmap"; readonly heading?: string; readonly linkedPlaces?: true }
  // A published "Holding institution" (ISDIAH) record's visiting details (S-492).
  | { readonly type: "institution"; readonly recordId: string; readonly heading?: string }
  // The site's listed people as cards, one group's or every group's (T-201,
  // D-730): `group` is a group's key, or its name as the site writes it.
  | { readonly type: "personnel"; readonly heading?: string; readonly group?: string }
  // A public record's recordings to play, or its files to download (T-200d3).
  | {
      readonly type: "recordfiles";
      readonly recordId: string;
      readonly show: "play" | "download";
      readonly heading?: string;
    }
  // The page builder's own widgets (T-131n, D-513): builder pages only.
  | BuilderBlock;

/** The collection blocks' kinds (T-085): drawn from public output, never in a header or footer. */
export const COLLECTION_BLOCK_TYPES: ReadonlySet<PageBlockType> = new Set([
  "search",
  "facets",
  "items",
  "tree",
  "featured",
  "recent",
  "decades",
  "filmstrip",
  "departures",
  "postcard",
  "map",
  "recordmap",
  "collections",
  "random",
  "institution",
  "personnel",
  "recordfiles",
]);

/** A page block that places one of the site's global blocks (T-088f1). */
export interface GlobalBlockPlacement {
  readonly type: "global";
  readonly globalId: string;
}

/** A block on a page: one of the blocks, or a global block placed. */
export type SitePageBlock = PageBlock | GlobalBlockPlacement;

/** A global block shown over a page in a closable box (T-088g). */
export interface PagePopup {
  readonly globalId: string;
  readonly title: string;
}

export interface SitePage {
  readonly id: string;
  readonly title: string;
  readonly address: string;
  /** The simple editor's blocks; empty on a builder page. */
  readonly blocks: readonly SitePageBlock[];
  /** Left out when the page has none. */
  readonly popup?: PagePopup;
  /** A builder page's layout (T-131b, D-247); left out on a simple-editor page. */
  readonly layout?: PageLayout;
  /** A page built with Blueprint's editor (T-199d, D-634), in place of `layout`. */
  readonly blueprint?: BlueprintPage;
  /** Elements of `blueprint` the page always keeps (T-205a, standard-pages.ts); left out for none. */
  readonly locks?: readonly PageLock[];
  /** Not ready (T-205b): publishing leaves it out, and it stays in the design's draft. */
  readonly draft?: true;
  /** What makes the page a lesson for a class (T-209d, lessons.ts); left out on any other. */
  readonly lesson?: Lesson;
}

/** A locked element: where it is, by its ID, and what to call it. */
export interface PageLock {
  readonly id: string;
  readonly name: string;
}

/** The most elements a page locks. */
export const MAX_PAGE_LOCKS = 20;

/**
 * A page's blocks: the simple editor's, or a builder page's widgets as
 * blocks in reading order (T-131b), for every rule that looks at what a
 * page shows (records, media, page links, global blocks, its one form).
 */
export function pageBlocks(page: SitePage): readonly SitePageBlock[] {
  if (page.blueprint !== undefined)
    return elementBlocks(page.blueprint.elements).map((b) => b.block);
  return page.layout === undefined ? page.blocks : layoutBlocks(page.layout);
}

/** Whether a page shows more records' pictures or site images than `MAX_PAGE_PICTURES` (T-131t). */
export function tooManyPictures(page: SitePage): boolean {
  const records = new Set<string>();
  const media = new Set<string>();
  for (const block of pageBlocks(page)) {
    if (block.type === "image" || block.type === "featured" || block.type === "postcard") {
      records.add(block.recordId);
    }
    if (block.type === "media") media.add(block.mediaId);
    if (isBuilderBlockType(block.type)) {
      for (const p of builderBlockPictures(block as BuilderBlock)) {
        if ("recordId" in p) records.add(p.recordId);
      }
      for (const id of builderBlockMediaIds(block as BuilderBlock)) media.add(id);
    }
  }
  return records.size > MAX_PAGE_PICTURES || media.size > MAX_PAGE_PICTURES;
}

/**
 * The switch-over (T-131u, D-247): every simple-editor page as a builder
 * page that draws the same (core's `layoutFromBlocks`: one section of one
 * full-width column, one widget per block, in order), its popup kept. A
 * page the builder couldn't hold as it is (more pictures than a builder
 * page shows) is left as it is and named in `kept`. Global blocks and
 * exhibits are unchanged.
 */
export function switchedSitePages(
  pages: SitePages,
  makeId: (taken: ReadonlySet<string>) => string,
): {
  readonly pages: SitePages;
  readonly switched: readonly string[];
  readonly kept: readonly string[];
} {
  const switched: string[] = [];
  const kept: string[] = [];
  const list = pages.pages.map((page) => {
    if (isBuilderPage(page)) return page;
    const next: SitePage = { ...page, blocks: [], layout: layoutFromBlocks(page.blocks, makeId) };
    if (tooManyPictures(next)) {
      kept.push(page.id);
      return page;
    }
    switched.push(page.id);
    return Object.freeze(next);
  });
  return { pages: Object.freeze({ ...pages, pages: Object.freeze(list) }), switched, kept };
}

/** A page's `blueprint`, checked, or undefined with its problems added at `path`. */
function checkBlueprint(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): BlueprintPage | undefined {
  const checked = checkBlueprintPage(value, {
    checkBlock: (block, at, found) =>
      isPlainObject(block) && block.type === "global"
        ? checkPlacement(block, at, found)
        : checkBlock(block, at, found),
    refuse: (widget) =>
      HEADER_WIDGETS.has(widget)
        ? widget === "site-link"
          ? "The link back to the main site goes in an exhibit's header."
          : "The logo goes in the site's header or footer."
        : undefined,
  });
  if (checked.ok) return checked.value;
  issues.push(...checked.issues.map((i) => ({ ...i, path: [...path, ...i.path] })));
  return undefined;
}

/** Where each of `pageBlocks(page)` is in the page, as the checks report it. */
function pageBlockPaths(page: SitePage, at: (string | number)[]): (string | number)[][] {
  if (page.blueprint !== undefined) {
    return elementBlocks(page.blueprint.elements).map((b) => [
      ...at,
      "blueprint",
      "elements",
      ...b.path,
    ]);
  }
  if (page.layout === undefined) return page.blocks.map((_, b) => [...at, "blocks", b]);
  return widgetPaths(page.layout).map((path) => [...at, "layout", ...path, "settings"]);
}

/** A named list of blocks, edited once and placed on many pages (T-088f1). */
export interface GlobalBlock {
  readonly id: string;
  readonly name: string;
  readonly blocks: readonly PageBlock[];
}

export interface SitePages {
  readonly pages: readonly SitePage[];
  /** The site's global blocks; left out when it has none. */
  readonly globals?: readonly GlobalBlock[];
  /** Left out when the site has none (T-088i1). */
  readonly exhibits?: readonly Exhibit[];
  /** The standard pages the site hides (T-205a, standard-pages.ts); left out for none. */
  readonly hidden?: readonly HideablePageKey[];
}

/** An exhibit (T-088i1, D-175): a cover page and the pages it leads through, in order. */
export interface Exhibit {
  readonly id: string;
  readonly title: string;
  readonly coverPageId: string;
  readonly pageIds: readonly string[];
  readonly summary?: string;
  readonly opensOn?: string;
  readonly closesOn?: string;
  /** How long its touch screen waits before it goes back to the start (T-207q); left out, 2. */
  readonly touchMinutes?: number;
  /** The step of the wizard it is being made in (S-2950); left out once that is done. */
  readonly setup?: number;
  /** `false`: names in its text don't become links to their records by themselves (S-2450). */
  readonly linkNames?: false;
  /** The card people click to open it (S-1320, exhibit-card.ts); left out, one made from its words. */
  readonly card?: ExhibitCard;
  /** Its own header and menus (T-207c, site-exhibit-parts.ts); left out, the site's. */
  readonly header?: ExhibitHeader;
  readonly menu?: readonly SiteMenuItem[];
  readonly more?: readonly SecondaryMenu[];
  /** Its own colours and fonts, over the site's (T-207h). */
  readonly look?: ExhibitLook;
}

/** The steps an exhibit is made in, the first of which starts it (S-2950). */
export const SETUP_STEPS = Object.freeze([1, 2, 3, 4, 5] as const);

/** The minutes an exhibit's touch screen may wait (T-207q). */
export const TOUCH_MINUTES = Object.freeze([1, 2, 3, 5, 10] as const);

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day written `YYYY-MM-DD`, years 1000 to 9999. */
function isDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = ISO_DAY.exec(value);
  if (m === null) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** What an exhibit says of itself: everything but which pages it leads through. */
export type ExhibitWords = Omit<Exhibit, "coverPageId" | "pageIds">;

/**
 * An exhibit's own words, checked (untrusted). Its pages are rows of their
 * own (T-208a): the public pages check what the database gives them with
 * this alone.
 */
function checkExhibitWords(
  value: Record<string, unknown>,
  path: (string | number)[],
  issues: Issue[],
): ExhibitWords | undefined {
  const before = issues.length;
  const id = value.id;
  if (!isRecordId(id)) {
    issues.push(issue([...path, "id"], "invalid_id", "An exhibit's ID is a random UUID."));
  }
  const title = checkPlainText(value.title, MAX_PAGE_TITLE, [...path, "title"], issues, "A title");
  const summary =
    value.summary === undefined
      ? undefined
      : checkPlainText(
          value.summary,
          MAX_EXHIBIT_SUMMARY,
          [...path, "summary"],
          issues,
          "A summary",
        );
  for (const key of ["opensOn", "closesOn"] as const) {
    if (value[key] !== undefined && !isDay(value[key])) {
      issues.push(
        issue([...path, key], "invalid_day", "A day is written YYYY-MM-DD, such as 2026-11-30."),
      );
    }
  }
  const opensOn = isDay(value.opensOn) ? value.opensOn : undefined;
  const closesOn = isDay(value.closesOn) ? value.closesOn : undefined;
  if (opensOn !== undefined && closesOn !== undefined && closesOn < opensOn) {
    issues.push(
      issue([...path, "closesOn"], "closes_before_opening", "It can't close before it opens."),
    );
  }
  const touchMinutes = TOUCH_MINUTES.find((n) => n === value.touchMinutes);
  if (value.touchMinutes !== undefined && touchMinutes === undefined) {
    issues.push(
      issue(
        [...path, "touchMinutes"],
        "invalid_minutes",
        `A touch screen waits ${TOUCH_MINUTES.join(", ")} minutes.`,
      ),
    );
  }
  if (value.linkNames !== undefined && value.linkNames !== false) {
    issues.push(
      issue([...path, "linkNames"], "not_false", "Leave it out to link names, or send false."),
    );
  }
  const setup = SETUP_STEPS.find((n) => n === value.setup);
  if (value.setup !== undefined && setup === undefined) {
    issues.push(issue([...path, "setup"], "invalid_step", "A step is 1 to 5, or left out."));
  }
  const card = checkExhibitCard(value.card, [...path, "card"], issues);
  const parts = checkExhibitParts(value, path, issues);
  if (issues.length > before || !isRecordId(id) || title === undefined) return undefined;
  return Object.freeze({
    id,
    title,
    ...(summary === undefined ? {} : { summary }),
    ...(opensOn === undefined ? {} : { opensOn }),
    ...(closesOn === undefined ? {} : { closesOn }),
    ...(touchMinutes === undefined ? {} : { touchMinutes }),
    ...(setup === undefined ? {} : { setup }),
    ...(value.linkNames === false ? { linkNames: false as const } : {}),
    ...(card === undefined ? {} : { card }),
    ...parts,
  });
}

/** One exhibit whole, checked (untrusted), without looking its pages up. */
function checkExhibitShape(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): Exhibit | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "An exhibit is { id, title, coverPageId, pageIds }."));
    return undefined;
  }
  const before = issues.length;
  onlyKeys(
    value,
    [
      ...["id", "title", "coverPageId", "pageIds", "summary", "opensOn", "closesOn"],
      "touchMinutes",
      "setup",
      "linkNames",
      "card",
      ...EXHIBIT_PART_KEYS,
    ],
    path,
    issues,
  );
  const words = checkExhibitWords(value, path, issues);
  const cover = value.coverPageId;
  if (!isRecordId(cover)) {
    issues.push(
      issue(
        [...path, "coverPageId"],
        "invalid_page",
        "Choose one of the site's pages as the cover.",
      ),
    );
  }
  const list = value.pageIds;
  const pageIds: string[] = [];
  if (!Array.isArray(list) || list.length === 0) {
    issues.push(
      issue(
        [...path, "pageIds"],
        "invalid_pages",
        "An exhibit leads through at least one of the site's pages.",
      ),
    );
  } else {
    const seen = new Set<string>();
    list.forEach((pageId: unknown, i) => {
      if (!isRecordId(pageId)) {
        issues.push(issue([...path, "pageIds", i], "invalid_page", "Name a page by its ID."));
      } else if (seen.has(pageId) || pageId === cover) {
        issues.push(
          issue(
            [...path, "pageIds", i],
            "duplicate_page",
            "Each page is in an exhibit once, and the cover isn't one of its pages.",
          ),
        );
      } else {
        seen.add(pageId);
        pageIds.push(pageId);
      }
    });
  }
  if (issues.length > before || words === undefined || !isRecordId(cover)) return undefined;
  const { id, title, ...more } = words;
  return Object.freeze({
    id,
    title,
    coverPageId: cover,
    pageIds: Object.freeze(pageIds),
    ...more,
  });
}

/** Checks one stored exhibit's own words (untrusted), as its row holds them. Never throws. */
export function validateExhibitWords(input: unknown): Validated<ExhibitWords> {
  try {
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    if (!isPlainObject(data)) {
      return { ok: false, issues: [issue([], "not_an_object", "An exhibit is { id, title }.")] };
    }
    const issues: Issue[] = [];
    const words = [
      "id",
      "title",
      "summary",
      "opensOn",
      "closesOn",
      "touchMinutes",
      "setup",
      "linkNames",
      "card",
    ];
    onlyKeys(data, [...words, ...EXHIBIT_PART_KEYS], [], issues);
    const exhibit = checkExhibitWords(data, [], issues);
    if (exhibit === undefined || issues.length > 0) return { ok: false, issues };
    return { ok: true, value: exhibit };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "This exhibit could not be read.")] };
  }
}

/** The exhibits of `pages`, each against the site's pages: a page in one exhibit at most. */
function checkExhibits(
  value: unknown,
  pageIds: ReadonlySet<string>,
  issues: Issue[],
): Exhibit[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push(issue(["exhibits"], "not_a_list", '"exhibits" is a list.'));
    return undefined;
  }
  const out: Exhibit[] = [];
  const ids = new Set<string>();
  const used = new Set<string>();
  value.forEach((e: unknown, i) => {
    if (issues.length >= MAX_ISSUES) return;
    const path = ["exhibits", i];
    const exhibit = checkExhibitShape(e, path, issues);
    if (exhibit === undefined) return;
    if (ids.has(exhibit.id) || pageIds.has(exhibit.id)) {
      issues.push(issue([...path, "id"], "duplicate_id", "Two exhibits can't share an ID."));
      return;
    }
    ids.add(exhibit.id);
    const pages: [string, (string | number)[]][] = [
      [exhibit.coverPageId, [...path, "coverPageId"]],
      ...exhibit.pageIds.map((id, n): [string, (string | number)[]] => [
        id,
        [...path, "pageIds", n],
      ]),
    ];
    for (const [pageId, at] of pages) {
      if (!pageIds.has(pageId)) {
        issues.push(issue(at, "unknown_page", "This site has no such page."));
      } else if (used.has(pageId)) {
        issues.push(issue(at, "page_in_two_exhibits", "A page can be in one exhibit only."));
      } else {
        used.add(pageId);
      }
    }
    for (const { path: at, link } of exhibitLinks(exhibit)) {
      if (link.type === "page" && !pageIds.has(link.pageId)) {
        issues.push(
          issue([...path, ...at, "pageId"], "unknown_page", "This site has no such page."),
        );
      }
    }
    out.push(exhibit);
  });
  return out;
}

const LIMITS = {
  // Builder layouts nest sections › columns › boxes › widgets › settings (T-131b).
  // Blueprint's go deeper: an inner section, three Boxes, a list's links (T-199d).
  maxDepth: 40,
  maxValues: 200_000,
  maxStringLength: MAX_PARAGRAPH,
  maxKeyLength: 40,
  maxTotalChars: 2_000_000,
};
/**
 * The same for a whole site's: each page, global block and exhibit has all
 * of it, so how many there are never matters (T-208d).
 */
const EACH_PART = { ...LIMITS, eachAtDepth: 3 };
/** Said once there are this many problems: enough to put right first. */
const MAX_ISSUES = 200;

function checkAddress(value: unknown, path: (string | number)[], issues: Issue[]) {
  if (typeof value !== "string") {
    issues.push(issue(path, "not_text", "An address is text, such as /about."));
    return undefined;
  }
  const address = value.trim().toLowerCase();
  if (address === HOME_PAGE_ADDRESS || addressOk(address)) return address;
  const first = address.slice(1).split("/")[0] ?? "";
  if (address.startsWith("/") && RESERVED_PAGE_SEGMENTS.has(first)) {
    issues.push(
      issue(
        path,
        "reserved_address",
        `Addresses starting /${first} are the public site's own. Choose another.`,
      ),
    );
    return undefined;
  }
  issues.push(
    issue(
      path,
      "invalid_address",
      `An address is / for the home page, or starts with / and has up to ${String(MAX_PAGE_SEGMENTS)} parts of letters, digits and single hyphens, such as /about or /visit/hours (at most ${String(MAX_PAGE_ADDRESS)} characters).`,
    ),
  );
  return undefined;
}

function checkRecordId(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): string | undefined {
  if (isRecordId(value)) return value;
  issues.push(issue(path, "invalid_record", "Name the record by its ID."));
  return undefined;
}

/** A whole number from 1 to `max`. */
function checkCount(
  value: unknown,
  max: number,
  path: (string | number)[],
  issues: Issue[],
): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max) {
    return value;
  }
  issues.push(issue(path, "invalid_count", `Show from 1 to ${String(max)}.`));
  return undefined;
}

/** A map's tour (T-214): how visitors go, and the route line when there is one. */
function checkTour(
  value: unknown,
  path: readonly (string | number)[],
  issues: Issue[],
): { readonly by: TourWay; readonly route?: string } | undefined {
  const at = [...path, "tour"];
  if (!isPlainObject(value)) {
    issues.push(issue(at, "not_an_object", "A tour is { by, route }."));
    return undefined;
  }
  onlyKeys(value, ["by", "route"], at, issues);
  const { by, route } = value;
  if (!isTourWay(by)) {
    issues.push(issue([...at, "by"], "invalid_value", "A tour is walking or driving."));
    return undefined;
  }
  if (route !== undefined && (typeof route !== "string" || routePoints(route) === undefined)) {
    issues.push(issue([...at, "route"], "invalid_route", "This isn't a route."));
    return undefined;
  }
  return Object.freeze({ by, ...(route === undefined || route === "" ? {} : { route }) });
}

/** One block, checked (site-header-footer.ts uses it too). */
export function checkBlock(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): PageBlock | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A block is { type, … }."));
    return undefined;
  }
  switch (value.type) {
    case "heading": {
      onlyKeys(value, ["type", "level", "text"], path, issues);
      const level = value.level;
      if (level !== 2 && level !== 3) {
        issues.push(issue([...path, "level"], "invalid_level", "A heading is level 2 or 3."));
      }
      const text = checkPlainText(value.text, MAX_HEADING, [...path, "text"], issues, "A heading");
      if (text === undefined || (level !== 2 && level !== 3)) return undefined;
      return Object.freeze({ type: "heading", level, text });
    }
    case "richtext": {
      onlyKeys(value, ["type", "content"], path, issues);
      const content = checkRichText(value.content, [...path, "content"], issues);
      if (content === undefined) return undefined;
      return Object.freeze({ type: "richtext", content });
    }
    case "text": {
      onlyKeys(value, ["type", "paragraphs"], path, issues);
      const list = value.paragraphs;
      if (!Array.isArray(list) || list.length === 0 || list.length > MAX_PARAGRAPHS) {
        issues.push(
          issue(
            [...path, "paragraphs"],
            "invalid_paragraphs",
            `A text block holds 1 to ${String(MAX_PARAGRAPHS)} paragraphs.`,
          ),
        );
        return undefined;
      }
      const paragraphs: string[] = [];
      list.forEach((p: unknown, i) => {
        const text = checkPlainText(
          p,
          MAX_PARAGRAPH,
          [...path, "paragraphs", i],
          issues,
          "A paragraph",
        );
        if (text !== undefined) paragraphs.push(text);
      });
      if (paragraphs.length !== list.length) return undefined;
      return Object.freeze({ type: "text", paragraphs: Object.freeze(paragraphs) });
    }
    case "image":
    case "media": {
      const key = value.type === "media" ? "mediaId" : "recordId";
      onlyKeys(value, ["type", key, "description", "caption"], path, issues);
      const recordId = value[key];
      if (!isRecordId(recordId)) {
        issues.push(
          key === "mediaId"
            ? issue([...path, key], "invalid_media", "Show one of the site's images by its ID.")
            : issue([...path, key], "invalid_record", "Show a record's image by its ID."),
        );
      }
      const description = checkPlainText(
        value.description,
        MAX_IMAGE_DESCRIPTION,
        [...path, "description"],
        issues,
        "An image's description",
      );
      const caption =
        value.caption === undefined
          ? undefined
          : checkPlainText(
              value.caption,
              MAX_IMAGE_CAPTION,
              [...path, "caption"],
              issues,
              "A caption",
            );
      if (!isRecordId(recordId) || description === undefined) return undefined;
      if (value.caption !== undefined && caption === undefined) return undefined;
      const rest = { description, ...(caption === undefined ? {} : { caption }) };
      return value.type === "media"
        ? Object.freeze({ type: "media", mediaId: recordId, ...rest })
        : Object.freeze({ type: "image", recordId, ...rest });
    }
    case "links": {
      onlyKeys(value, ["type", "items"], path, issues);
      const list = value.items;
      if (!Array.isArray(list) || list.length === 0 || list.length > MAX_BLOCK_LINKS) {
        issues.push(
          issue(
            [...path, "items"],
            "invalid_links",
            `A list of links holds 1 to ${String(MAX_BLOCK_LINKS)} links.`,
          ),
        );
        return undefined;
      }
      const items: MenuItem[] = [];
      list.forEach((item: unknown, i) => {
        const at = [...path, "items", i];
        if (!isPlainObject(item)) {
          issues.push(issue(at, "not_an_object", "A link is { label, link }."));
          return;
        }
        onlyKeys(item, ["label", "link"], at, issues);
        const label = checkPlainText(
          item.label,
          MAX_BLOCK_LINK_LABEL,
          [...at, "label"],
          issues,
          "A label",
        );
        const link = checkMenuLink(item.link, [...at, "link"], issues);
        if (label !== undefined && link !== undefined) items.push(Object.freeze({ label, link }));
      });
      if (items.length !== list.length) return undefined;
      return Object.freeze({ type: "links", items: Object.freeze(items) });
    }
    case "search": {
      onlyKeys(value, ["type", "label"], path, issues);
      if (value.label === undefined) return Object.freeze({ type: "search" });
      const label = checkPlainText(
        value.label,
        MAX_SEARCH_LABEL,
        [...path, "label"],
        issues,
        "A search box's label",
      );
      return label === undefined ? undefined : Object.freeze({ type: "search", label });
    }
    case "facets":
    case "decades":
    case "collections":
    case "departures":
    case "recent": {
      const type = value.type;
      const counted = type === "recent" || type === "departures";
      onlyKeys(value, counted ? ["type", "heading", "count"] : ["type", "heading"], path, issues);
      const heading =
        value.heading === undefined
          ? undefined
          : checkPlainText(value.heading, MAX_HEADING, [...path, "heading"], issues, "A heading");
      if (value.heading !== undefined && heading === undefined) return undefined;
      const withHeading = heading === undefined ? {} : { heading };
      if (!counted) return Object.freeze({ type, ...withHeading });
      const count = checkCount(value.count, MAX_RECENT_ITEMS, [...path, "count"], issues);
      return count === undefined ? undefined : Object.freeze({ type, ...withHeading, count });
    }
    case "random": {
      onlyKeys(value, ["type", "heading", "count", "kind"], path, issues);
      const heading =
        value.heading === undefined
          ? undefined
          : checkPlainText(value.heading, MAX_HEADING, [...path, "heading"], issues, "A heading");
      if (value.heading !== undefined && heading === undefined) return undefined;
      const count = checkCount(value.count, MAX_RANDOM_ITEMS, [...path, "count"], issues);
      const kind = RANDOM_KINDS.find((k) => k === value.kind);
      if (value.kind !== undefined && kind === undefined) {
        issues.push(
          issue(
            [...path, "kind"],
            "invalid_kind",
            `Keep to one kind of record: ${RANDOM_KINDS.join(", ")}; or leave it out for any.`,
          ),
        );
        return undefined;
      }
      if (count === undefined) return undefined;
      return Object.freeze({
        type: "random",
        ...(heading === undefined ? {} : { heading }),
        count,
        ...(kind === undefined ? {} : { kind }),
      });
    }
    case "items": {
      onlyKeys(value, ["type", "recordId", "count"], path, issues);
      const recordId = checkRecordId(value.recordId, [...path, "recordId"], issues);
      const count = checkCount(value.count, MAX_GRID_ITEMS, [...path, "count"], issues);
      if (recordId === undefined || count === undefined) return undefined;
      return Object.freeze({ type: "items", recordId, count });
    }
    case "tree": {
      onlyKeys(value, ["type", "recordId"], path, issues);
      const recordId = checkRecordId(value.recordId, [...path, "recordId"], issues);
      return recordId === undefined ? undefined : Object.freeze({ type: "tree", recordId });
    }
    case "institution": {
      onlyKeys(value, ["type", "recordId", "heading"], path, issues);
      const recordId = checkRecordId(value.recordId, [...path, "recordId"], issues);
      const heading =
        value.heading === undefined
          ? undefined
          : checkPlainText(value.heading, MAX_HEADING, [...path, "heading"], issues, "A heading");
      if (recordId === undefined || (value.heading !== undefined && heading === undefined)) {
        return undefined;
      }
      return Object.freeze({
        type: "institution",
        recordId,
        ...(heading === undefined ? {} : { heading }),
      });
    }
    case "personnel": {
      onlyKeys(value, ["type", "heading", "group"], path, issues);
      const words = (key: "heading" | "group", what: string) =>
        value[key] === undefined
          ? undefined
          : checkPlainText(value[key], MAX_HEADING, [...path, key], issues, what);
      const heading = words("heading", "A heading");
      const group = words("group", "A group");
      if (
        (value.heading !== undefined && heading === undefined) ||
        (value.group !== undefined && group === undefined)
      ) {
        return undefined;
      }
      return Object.freeze({
        type: "personnel",
        ...(heading === undefined ? {} : { heading }),
        ...(group === undefined ? {} : { group }),
      });
    }
    case "recordfiles": {
      onlyKeys(value, ["type", "recordId", "show", "heading"], path, issues);
      const recordId = checkRecordId(value.recordId, [...path, "recordId"], issues);
      const { show } = value;
      if (show !== "play" && show !== "download") {
        issues.push(issue([...path, "show"], "invalid_choice", "Show is play or download."));
        return undefined;
      }
      const heading =
        value.heading === undefined
          ? undefined
          : checkPlainText(value.heading, MAX_HEADING, [...path, "heading"], issues, "A heading");
      if (recordId === undefined || (value.heading !== undefined && heading === undefined)) {
        return undefined;
      }
      return Object.freeze({
        type: "recordfiles",
        recordId,
        show,
        ...(heading === undefined ? {} : { heading }),
      });
    }
    case "filmstrip": {
      onlyKeys(value, ["type", "frames", "heading"], path, issues);
      const list = value.frames;
      if (!Array.isArray(list) || list.length === 0 || list.length > MAX_FILMSTRIP_ITEMS) {
        issues.push(
          issue(
            [...path, "frames"],
            "invalid_frames",
            `A film strip shows 1 to ${String(MAX_FILMSTRIP_ITEMS)} records.`,
          ),
        );
        return undefined;
      }
      // Each frame is { recordId }, so the public reader's page lookup finds it.
      const frames: { readonly recordId: string }[] = [];
      const seen = new Set<string>();
      list.forEach((frame: unknown, i) => {
        const at = [...path, "frames", i];
        if (!isPlainObject(frame)) {
          issues.push(issue(at, "not_an_object", "A frame is { recordId }."));
          return;
        }
        onlyKeys(frame, ["recordId"], at, issues);
        const recordId = checkRecordId(frame.recordId, [...at, "recordId"], issues);
        if (recordId === undefined) return;
        if (seen.has(recordId)) {
          issues.push(
            issue([...at, "recordId"], "duplicate_record", "Each record shows once in a strip."),
          );
          return;
        }
        seen.add(recordId);
        frames.push(Object.freeze({ recordId }));
      });
      const heading =
        value.heading === undefined
          ? undefined
          : checkPlainText(value.heading, MAX_HEADING, [...path, "heading"], issues, "A heading");
      if (frames.length !== list.length) return undefined;
      if (value.heading !== undefined && heading === undefined) return undefined;
      return Object.freeze({
        type: "filmstrip",
        frames: Object.freeze(frames),
        ...(heading === undefined ? {} : { heading }),
      });
    }
    case "map": {
      onlyKeys(value, ["type", "places", "heading", "tour"], path, issues);
      const list = value.places;
      if (!Array.isArray(list) || list.length === 0 || list.length > MAX_MAP_PLACES) {
        issues.push(
          issue(
            [...path, "places"],
            "invalid_places",
            `A map shows 1 to ${String(MAX_MAP_PLACES)} places.`,
          ),
        );
        return undefined;
      }
      const places: { readonly recordId: string }[] = [];
      const seen = new Set<string>();
      list.forEach((place: unknown, i) => {
        const at = [...path, "places", i];
        if (!isPlainObject(place)) {
          issues.push(issue(at, "not_an_object", "A place is { recordId }."));
          return;
        }
        onlyKeys(place, ["recordId"], at, issues);
        const recordId = checkRecordId(place.recordId, [...at, "recordId"], issues);
        if (recordId === undefined) return;
        if (seen.has(recordId)) {
          issues.push(
            issue([...at, "recordId"], "duplicate_record", "Each place shows once on a map."),
          );
          return;
        }
        seen.add(recordId);
        places.push(Object.freeze({ recordId }));
      });
      const heading =
        value.heading === undefined
          ? undefined
          : checkPlainText(value.heading, MAX_HEADING, [...path, "heading"], issues, "A heading");
      if (places.length !== list.length) return undefined;
      if (value.heading !== undefined && heading === undefined) return undefined;
      const tour = value.tour === undefined ? undefined : checkTour(value.tour, path, issues);
      if (value.tour !== undefined && tour === undefined) return undefined;
      return Object.freeze({
        type: "map",
        places: Object.freeze(places),
        ...(heading === undefined ? {} : { heading }),
        ...(tour === undefined ? {} : { tour }),
      });
    }
    case "recordmap": {
      onlyKeys(value, ["type", "heading", "linkedPlaces"], path, issues);
      const heading =
        value.heading === undefined
          ? undefined
          : checkPlainText(value.heading, MAX_HEADING, [...path, "heading"], issues, "A heading");
      if (value.linkedPlaces !== undefined && value.linkedPlaces !== true) {
        issues.push(
          issue(
            [...path, "linkedPlaces"],
            "invalid_linked_places",
            "Use linked places is true or left out.",
          ),
        );
        return undefined;
      }
      if (value.heading !== undefined && heading === undefined) return undefined;
      return Object.freeze({
        type: "recordmap",
        ...(heading === undefined ? {} : { heading }),
        ...(value.linkedPlaces === true ? { linkedPlaces: true as const } : {}),
      });
    }
    case "postcard": {
      onlyKeys(value, ["type", "recordId", "description", "message"], path, issues);
      const recordId = checkRecordId(value.recordId, [...path, "recordId"], issues);
      const description = checkPlainText(
        value.description,
        MAX_IMAGE_DESCRIPTION,
        [...path, "description"],
        issues,
        "An image's description",
      );
      const message =
        value.message === undefined
          ? undefined
          : checkPlainText(
              value.message,
              MAX_POSTCARD_MESSAGE,
              [...path, "message"],
              issues,
              "A message",
            );
      if (recordId === undefined || description === undefined) return undefined;
      if (value.message !== undefined && message === undefined) return undefined;
      return Object.freeze({
        type: "postcard",
        recordId,
        description,
        ...(message === undefined ? {} : { message }),
      });
    }
    case "featured": {
      onlyKeys(value, ["type", "recordId", "description", "caption"], path, issues);
      const recordId = checkRecordId(value.recordId, [...path, "recordId"], issues);
      const description = checkPlainText(
        value.description,
        MAX_IMAGE_DESCRIPTION,
        [...path, "description"],
        issues,
        "An image's description",
      );
      const caption =
        value.caption === undefined
          ? undefined
          : checkPlainText(
              value.caption,
              MAX_IMAGE_CAPTION,
              [...path, "caption"],
              issues,
              "A caption",
            );
      if (recordId === undefined || description === undefined) return undefined;
      if (value.caption !== undefined && caption === undefined) return undefined;
      return Object.freeze({
        type: "featured",
        recordId,
        description,
        ...(caption === undefined ? {} : { caption }),
      });
    }
    case "form": {
      onlyKeys(value, ["type", "kind", "intro"], path, issues);
      const kind = value.kind;
      if (!isFormKind(kind)) {
        issues.push(
          issue([...path, "kind"], "unknown_form", `A form is one of ${FORM_KINDS.join(", ")}.`),
        );
      }
      const intro =
        value.intro === undefined
          ? undefined
          : checkPlainText(
              value.intro,
              MAX_FORM_INTRO,
              [...path, "intro"],
              issues,
              "An introduction",
            );
      if (!isFormKind(kind) || (value.intro !== undefined && intro === undefined)) return undefined;
      return Object.freeze({ type: "form", kind, ...(intro === undefined ? {} : { intro }) });
    }
    default:
      if (isBuilderBlockType(value.type)) return checkBuilderBlock(value, path, issues);
      issues.push(
        issue(
          [...path, "type"],
          "unknown_block",
          "A block is a heading, text, an image, a list of links, a form, one of the collection blocks (a search box, browse facets, an item grid, a finding-aid tree, a featured item, recent additions) or one of the theme blocks (a decade bar, a film strip, a departure board, a postcard, a map).",
        ),
      );
      return undefined;
  }
}

/** The builder's own widgets (T-131n) go only in a builder page's layout. */
function builderOnly(path: (string | number)[]): Issue {
  return issue(
    path,
    "builder_only",
    "Buttons, spacers, dividers, galleries, videos, accordions, tabs, icon lists and banners go on pages built in the page builder.",
  );
}

/** A page block placing a global block: `{ type: "global", globalId }`. */
function checkPlacement(
  value: Record<string, unknown>,
  path: (string | number)[],
  issues: Issue[],
): GlobalBlockPlacement | undefined {
  onlyKeys(value, ["type", "globalId"], path, issues);
  const globalId = value.globalId;
  if (!isRecordId(globalId)) {
    issues.push(issue([...path, "globalId"], "invalid_global", "Place a global block by its ID."));
    return undefined;
  }
  return Object.freeze({ type: "global", globalId });
}

/** One global block `{ id, name, blocks }`, its blocks checked as a page's (never another global block). */
function checkGlobal(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): GlobalBlock | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A global block is { id, name, blocks }."));
    return undefined;
  }
  onlyKeys(value, ["id", "name", "blocks"], path, issues);
  const id = value.id;
  if (!isRecordId(id)) {
    issues.push(issue([...path, "id"], "invalid_id", "A global block's ID is a random UUID."));
  }
  const name = checkPlainText(
    value.name,
    MAX_GLOBAL_BLOCK_NAME,
    [...path, "name"],
    issues,
    "A global block's name",
  );
  const list = value.blocks;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_GLOBAL_BLOCK_BLOCKS) {
    issues.push(
      issue(
        [...path, "blocks"],
        "invalid_blocks",
        `A global block holds 1 to ${String(MAX_GLOBAL_BLOCK_BLOCKS)} blocks.`,
      ),
    );
    return undefined;
  }
  const blocks: PageBlock[] = [];
  list.forEach((b: unknown, i) => {
    const at = [...path, "blocks", i];
    if (isPlainObject(b) && b.type === "global") {
      issues.push(
        issue([...at, "type"], "nested_global", "A global block can't hold another global block."),
      );
      return;
    }
    if (isPlainObject(b) && isBuilderBlockType(b.type)) {
      issues.push(builderOnly([...at, "type"]));
      return;
    }
    const block = checkBlock(b, at, issues);
    if (block !== undefined) blocks.push(block);
  });
  if (!isRecordId(id) || name === undefined) return undefined;
  if (blocks.length !== list.length) return undefined;
  return Object.freeze({ id, name, blocks: Object.freeze(blocks) });
}

/** A page's popup `{ globalId, title }` (T-088g). */
function checkPopup(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): PagePopup | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A popup is { globalId, title }."));
    return undefined;
  }
  onlyKeys(value, ["globalId", "title"], path, issues);
  const globalId = value.globalId;
  if (!isRecordId(globalId)) {
    issues.push(
      issue([...path, "globalId"], "invalid_global", "A popup shows a global block, by its ID."),
    );
  }
  const title = checkPlainText(
    value.title,
    MAX_POPUP_TITLE,
    [...path, "title"],
    issues,
    "A popup's title",
  );
  if (!isRecordId(globalId) || title === undefined) return undefined;
  return Object.freeze({ globalId, title });
}

/** The standard pages a site hides (T-205a), each once and in the list's own order. */
function checkHidden(value: unknown, issues: Issue[]): readonly HideablePageKey[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push(issue(["hidden"], "not_a_list", '"hidden" is a list.'));
    return [];
  }
  value.slice(0, 50).forEach((key: unknown, i) => {
    if (isHideablePageKey(key)) return;
    const always = typeof key === "string" ? standardPage(key) : undefined;
    issues.push(
      issue(
        ["hidden", i],
        "always_shown",
        always === undefined
          ? `Only these standard pages can be hidden: ${HIDEABLE_PAGE_KEYS.join(", ")}.`
          : `"${always.name}" is a standard page every site shows. It can't be hidden.`,
      ),
    );
  });
  return Object.freeze(HIDEABLE_PAGE_KEYS.filter((key) => value.includes(key)));
}

/** A page's locked elements (T-205a): each one of the page's own, once, with a name. */
function checkLocks(
  value: unknown,
  blueprint: BlueprintPage | undefined,
  path: (string | number)[],
  issues: Issue[],
): readonly PageLock[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_PAGE_LOCKS) {
    issues.push(
      issue(path, "invalid_locks", `A page locks at most ${String(MAX_PAGE_LOCKS)} elements.`),
    );
    return undefined;
  }
  const there = new Set<string>();
  for (const element of pageElements(blueprint?.elements ?? [])) there.add(element.id);
  const locks: PageLock[] = [];
  const seen = new Set<string>();
  value.forEach((lock: unknown, i) => {
    const at = [...path, i];
    if (!isPlainObject(lock)) {
      issues.push(issue(at, "not_an_object", "A locked element is { id, name }."));
      return;
    }
    onlyKeys(lock, ["id", "name"], at, issues);
    const name = checkPlainText(lock.name, MAX_PAGE_TITLE, [...at, "name"], issues, "A name");
    if (name === undefined) return;
    if (typeof lock.id !== "string" || !there.has(lock.id) || seen.has(lock.id)) {
      issues.push(
        issue(
          at,
          "locked_element",
          `"${name}" always stays on this page. You can move it and change its wording, but not remove it.`,
        ),
      );
      return;
    }
    seen.add(lock.id);
    locks.push(Object.freeze({ id: lock.id, name }));
  });
  return locks.length === value.length ? Object.freeze(locks) : undefined;
}

function checkPage(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): SitePage | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A page is { id, title, address, blocks }."));
    return undefined;
  }
  onlyKeys(
    value,
    [
      "id",
      "title",
      "address",
      "blocks",
      "popup",
      "layout",
      "blueprint",
      "locks",
      "draft",
      "lesson",
    ],
    path,
    issues,
  );
  const id = value.id;
  if (!isRecordId(id)) {
    issues.push(issue([...path, "id"], "invalid_id", "A page's ID is a random UUID."));
  }
  const title = checkPlainText(value.title, MAX_PAGE_TITLE, [...path, "title"], issues, "A title");
  const address = checkAddress(value.address, [...path, "address"], issues);
  const list = value.blocks;
  if (!Array.isArray(list) || list.length > MAX_PAGE_BLOCKS) {
    issues.push(
      issue(
        [...path, "blocks"],
        "invalid_blocks",
        `A page holds a list of at most ${String(MAX_PAGE_BLOCKS)} blocks.`,
      ),
    );
    return undefined;
  }
  const blocks: SitePageBlock[] = [];
  list.forEach((b: unknown, i) => {
    const at = [...path, "blocks", i];
    if (isPlainObject(b) && isBuilderBlockType(b.type)) {
      issues.push(builderOnly([...at, "type"]));
      return;
    }
    const block =
      isPlainObject(b) && b.type === "global"
        ? checkPlacement(b, at, issues)
        : checkBlock(b, at, issues);
    if (block !== undefined) blocks.push(block);
  });
  const popup =
    value.popup === undefined ? undefined : checkPopup(value.popup, [...path, "popup"], issues);
  let layout: PageLayout | undefined;
  if (value.layout !== undefined) {
    if (list.length > 0) {
      issues.push(
        issue(
          [...path, "blocks"],
          "blocks_with_layout",
          "A builder page keeps its widgets in its layout; its blocks list is empty.",
        ),
      );
      return undefined;
    }
    layout = checkLayout(value.layout, [...path, "layout"], issues, checkBlock);
    if (layout === undefined) return undefined;
    blocks.push(...layoutBlocks(layout));
  }
  let blueprint: BlueprintPage | undefined;
  if (value.blueprint !== undefined) {
    if (list.length > 0 || layout !== undefined) {
      issues.push(
        issue(
          [...path, "blueprint"],
          "blocks_with_layout",
          "A page built in the page builder keeps everything in its elements; its blocks list is empty.",
        ),
      );
      return undefined;
    }
    blueprint = checkBlueprint(value.blueprint, [...path, "blueprint"], issues);
    if (blueprint === undefined) return undefined;
    blocks.push(...elementBlocks(blueprint.elements).map((b) => b.block));
  }
  const built = layout !== undefined || blueprint !== undefined;
  if (blocks.filter((b) => b.type === "form").length > 1) {
    issues.push(issue([...path, "blocks"], "one_form", "A page holds at most one form."));
    return undefined;
  }
  const locks =
    value.locks === undefined
      ? undefined
      : checkLocks(value.locks, blueprint, [...path, "locks"], issues);
  if (value.locks !== undefined && locks === undefined) return undefined;
  if (value.draft !== undefined && value.draft !== true) {
    issues.push(issue([...path, "draft"], "invalid_draft", '"draft" is true, or left out.'));
    return undefined;
  }
  const lesson =
    value.lesson === undefined ? undefined : checkLesson(value.lesson, [...path, "lesson"], issues);
  if (value.lesson !== undefined && lesson === undefined) return undefined;
  if (!isRecordId(id) || title === undefined || address === undefined) return undefined;
  if (!built && blocks.length !== list.length) return undefined;
  if (value.popup !== undefined && popup === undefined) return undefined;
  return Object.freeze({
    id,
    title,
    address,
    blocks: built ? Object.freeze([]) : Object.freeze(blocks),
    ...(popup === undefined ? {} : { popup }),
    ...(layout === undefined ? {} : { layout }),
    ...(blueprint === undefined ? {} : { blueprint }),
    ...(locks === undefined || locks.length === 0 ? {} : { locks }),
    ...(value.draft === true ? { draft: true as const } : {}),
    ...(lesson === undefined ? {} : { lesson }),
  });
}

/** What else a site has, when only some of its pages are checked (T-208a). */
export interface KnownParts {
  /** The IDs of its other pages, for links and exhibits. */
  readonly pageIds: ReadonlySet<string>;
  /** The IDs of its other global blocks. */
  readonly globalIds: ReadonlySet<string>;
}

/**
 * Checks a site's pages (untrusted) and returns a frozen copy, or every
 * problem. With `known`, `input` holds only the pages, global blocks and
 * exhibits being changed: a link may also go to a page `known` names. Never
 * throws.
 */
export function validateSitePages(input: unknown, known?: KnownParts): Validated<SitePages> {
  try {
    const issues: Issue[] = [];
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], EACH_PART, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    if (!isPlainObject(data)) {
      return {
        ok: false,
        issues: [
          issue([], "not_an_object", "A site's pages are { pages, globals, exhibits, hidden }."),
        ],
      };
    }
    onlyKeys(data, ["pages", "globals", "exhibits", "hidden"], [], issues);
    const hidden = checkHidden(data.hidden, issues);
    const globalList = data.globals ?? [];
    if (!Array.isArray(globalList)) {
      return { ok: false, issues: [issue(["globals"], "not_a_list", '"globals" is a list.')] };
    }
    const globals: GlobalBlock[] = [];
    const globalIds = new Set<string>();
    const globalNames = new Set<string>();
    globalList.forEach((g: unknown, i) => {
      if (issues.length >= MAX_ISSUES) return;
      const global = checkGlobal(g, ["globals", i], issues);
      if (global === undefined) return;
      if (globalIds.has(global.id)) {
        issues.push(
          issue(["globals", i, "id"], "duplicate_id", "Two global blocks can't share an ID."),
        );
        return;
      }
      const nameKey = global.name.toLowerCase();
      if (globalNames.has(nameKey)) {
        issues.push(
          issue(
            ["globals", i, "name"],
            "duplicate_name",
            `Another global block is already named ${global.name}.`,
          ),
        );
        return;
      }
      globalIds.add(global.id);
      globalNames.add(nameKey);
      globals.push(global);
    });
    const list = data.pages ?? [];
    if (!Array.isArray(list)) {
      return { ok: false, issues: [issue(["pages"], "not_a_list", '"pages" is a list.')] };
    }
    const pages: SitePage[] = [];
    const ids = new Set<string>();
    const addresses = new Set<string>();
    list.forEach((p: unknown, i) => {
      if (issues.length >= MAX_ISSUES) return;
      const page = checkPage(p, ["pages", i], issues);
      if (page === undefined) return;
      if (ids.has(page.id) || globalIds.has(page.id)) {
        issues.push(issue(["pages", i, "id"], "duplicate_id", "Two pages can't share an ID."));
        return;
      }
      if (addresses.has(page.address)) {
        issues.push(
          issue(
            ["pages", i, "address"],
            "duplicate_address",
            `Another page already has the address ${page.address}.`,
          ),
        );
        return;
      }
      if (isBuilderPage(page) && tooManyPictures(page)) {
        issues.push(
          issue(
            ["pages", i, page.layout === undefined ? "blueprint" : "layout"],
            "too_many_pictures",
            `A page shows at most ${String(MAX_PAGE_PICTURES)} records' pictures and ${String(MAX_PAGE_PICTURES)} site images.`,
          ),
        );
        return;
      }
      ids.add(page.id);
      addresses.add(page.address);
      pages.push(page);
    });
    if (issues.length > 0) return { ok: false, issues };
    // A link to a page must be to one of these pages; a placed global
    // block must be one of these global blocks.
    for (const id of known?.pageIds ?? []) ids.add(id);
    for (const id of known?.globalIds ?? []) globalIds.add(id);
    const linksIn = (
      blocks: readonly SitePageBlock[],
      pathOf: (b: number) => (string | number)[],
    ) => {
      blocks.forEach((block, b) => {
        const at = pathOf(b);
        if (block.type === "global") {
          if (!globalIds.has(block.globalId)) {
            issues.push(
              issue([...at, "globalId"], "unknown_global", "This site has no such global block."),
            );
          }
          return;
        }
        if (block.type === "richtext") {
          block.content.forEach((part, c) => {
            const lines = part.type === "paragraph" ? [part.runs] : part.items;
            lines.forEach((runs, l) => {
              runs.forEach((run, r) => {
                if (run.link?.type === "page" && !ids.has(run.link.pageId)) {
                  issues.push(
                    issue(
                      [
                        ...at,
                        "content",
                        c,
                        ...(part.type === "paragraph" ? ["runs"] : ["items", l]),
                        r,
                        "link",
                        "pageId",
                      ],
                      "unknown_page",
                      "This site has no such page.",
                    ),
                  );
                }
              });
            });
          });
          return;
        }
        if (isBuilderBlockType(block.type)) {
          const fieldOf: Readonly<Record<string, readonly (string | number)[]>> = {
            button: ["link"],
            hero: ["button", "link"],
            video: ["transcript"],
          };
          for (const item of builderBlockLinks(block as BuilderBlock)) {
            if (item.link.type === "page" && !ids.has(item.link.pageId)) {
              issues.push(
                issue(
                  [...at, ...(fieldOf[block.type] ?? []), "pageId"],
                  "unknown_page",
                  "This site has no such page.",
                ),
              );
            }
          }
          return;
        }
        if (block.type !== "links") return;
        block.items.forEach((item, i) => {
          if (item.link.type === "page" && !ids.has(item.link.pageId)) {
            issues.push(
              issue(
                [...at, "items", i, "link", "pageId"],
                "unknown_page",
                "This site has no such page.",
              ),
            );
          }
        });
      });
    };
    pages.forEach((page, p) => {
      const paths = pageBlockPaths(page, ["pages", p]);
      linksIn(pageBlocks(page), (b) => paths[b] ?? ["pages", p]);
      if (page.popup !== undefined && !globalIds.has(page.popup.globalId)) {
        issues.push(
          issue(
            ["pages", p, "popup", "globalId"],
            "unknown_global",
            "This site has no such global block.",
          ),
        );
      }
    });
    globals.forEach((global, g) => {
      linksIn(global.blocks, (b) => ["globals", g, "blocks", b]);
    });
    if (issues.length > 0) return { ok: false, issues };
    const exhibits = checkExhibits(data.exhibits, ids, issues);
    if (exhibits === undefined || issues.length > 0) return { ok: false, issues };
    return {
      ok: true,
      value: Object.freeze({
        pages: Object.freeze(pages),
        ...(globals.length === 0 ? {} : { globals: Object.freeze(globals) }),
        ...(exhibits.length === 0 ? {} : { exhibits: Object.freeze(exhibits) }),
        ...(hidden.length === 0 ? {} : { hidden }),
      }),
    };
  } catch {
    return {
      ok: false,
      issues: [issue([], "unreadable", "These pages could not be read as plain data.")],
    };
  }
}

/**
 * Checks one stored page (untrusted) on its own, as `validateSitePages`
 * checks each page, except that its links to other pages aren't looked up
 * (the public pages draw only those whose address they know). Never throws.
 */
export function validateSitePage(input: unknown): Validated<SitePage> {
  try {
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    const issues: Issue[] = [];
    const page = checkPage(data, [], issues);
    if (page === undefined || issues.length > 0) return { ok: false, issues };
    return { ok: true, value: page };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "This page could not be read.")] };
  }
}

/**
 * Checks a builder page's layout (untrusted) on its own, as a page's is
 * checked (T-131c2: a stored revision, an imported section). Never throws.
 */
export function validatePageLayout(input: unknown): Validated<PageLayout> {
  try {
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    const issues: Issue[] = [];
    const layout = checkLayout(data, [], issues, checkBlock);
    if (layout === undefined || issues.length > 0) return { ok: false, issues };
    return { ok: true, value: layout };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "This layout could not be read.")] };
  }
}

/** The same for a page of Blueprint's editor (T-199d): a stored revision, a saved template. Never throws. */
export function validateBlueprint(input: unknown): Validated<BlueprintPage> {
  try {
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    const issues: Issue[] = [];
    const blueprint = checkBlueprint(data, [], issues);
    if (blueprint === undefined) return { ok: false, issues };
    return { ok: true, value: blueprint };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "This page could not be read.")] };
  }
}

/**
 * Checks one stored global block (untrusted) on its own, as
 * `validateSitePages` checks each, for the public pages (T-088f1): its
 * links to pages aren't looked up. Never throws.
 */
export function validateGlobalBlock(input: unknown): Validated<GlobalBlock> {
  try {
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    const issues: Issue[] = [];
    const global = checkGlobal(data, [], issues);
    if (global === undefined || issues.length > 0) return { ok: false, issues };
    return { ok: true, value: global };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "This global block could not be read.")] };
  }
}

/**
 * `nested_form` for every form block inside a global block (S-399): a form
 * is taken only through the page that holds it (its seal names that page),
 * so one placed by a global block is never drawn or taken. Checked when the
 * pages are saved, not when read: a stored document from before this check
 * still reads, and the public pages leave its global block's form out.
 */
export function formsInGlobals(pages: SitePages): Issue[] {
  const issues: Issue[] = [];
  (pages.globals ?? []).forEach((global, g) => {
    global.blocks.forEach((block, b) => {
      if (block.type === "form") {
        issues.push(
          issue(
            ["globals", g, "blocks", b, "type"],
            "nested_form",
            "A form goes on a page of its own, not in a global block.",
          ),
        );
      }
    });
  });
  return issues;
}

/**
 * Where Oculus answers with a list of its own before it looks for a page of
 * the site's. Its other lists give way to one (Exhibits, Lessons and the rest).
 */
const OCULUS_FIRST: ReadonlySet<string> = new Set(["/books", "/dictionary"]);

/**
 * `reserved_address` for every page put where no visitor would ever see it
 * (S-1928). Checked when the pages are saved, not when read, and never for one
 * that is there already in `before`: it can still be changed, or moved.
 */
export function behindOculusPages(pages: SitePages, before: readonly SitePages[]): Issue[] {
  const there = new Set(before.flatMap((b) => b.pages.map((p) => `${p.id} ${p.address}`)));
  return pages.pages.flatMap((page, p) =>
    OCULUS_FIRST.has(page.address) && !there.has(`${page.id} ${page.address}`)
      ? [
          issue(
            ["pages", p, "address"],
            "reserved_address",
            `Oculus always shows its own list at ${page.address}, so nobody would see this page. Choose another address.`,
          ),
        ]
      : [],
  );
}

/** The IDs of the global blocks a page places, in order, each once. */
export function placedGlobalIds(page: SitePage): readonly string[] {
  const ids = new Set<string>();
  for (const block of pageBlocks(page)) if (block.type === "global") ids.add(block.globalId);
  if (page.popup !== undefined) ids.add(page.popup.globalId);
  return [...ids];
}

function recordIdsIn(blocks: readonly SitePageBlock[], ids: Set<string>): void {
  for (const block of blocks) {
    if (
      block.type === "image" ||
      block.type === "featured" ||
      block.type === "items" ||
      block.type === "tree" ||
      block.type === "postcard" ||
      block.type === "institution" ||
      block.type === "recordfiles"
    ) {
      ids.add(block.recordId);
    }
    if (block.type === "filmstrip") for (const f of block.frames) ids.add(f.recordId);
    if (block.type === "map") for (const p of block.places) ids.add(p.recordId);
    if (block.type === "links") {
      for (const item of block.items) if (item.link.type === "record") ids.add(item.link.recordId);
    }
    if (block.type === "richtext") {
      for (const l of richTextLinks(block.content)) {
        if (l.link.type === "record") ids.add(l.link.recordId);
      }
    }
    if (isBuilderBlockType(block.type)) {
      for (const id of builderBlockRecordIds(block as BuilderBlock)) ids.add(id);
    }
  }
}

/**
 * The record IDs the pages and global blocks use, in images and links (for
 * the service to check they are the organization's).
 */
export function pageRecordIds(pages: SitePages): readonly string[] {
  const ids = new Set<string>();
  for (const page of pages.pages) {
    recordIdsIn(pageBlocks(page), ids);
    for (const id of page.lesson?.records ?? []) ids.add(id);
  }
  for (const global of pages.globals ?? []) recordIdsIn(global.blocks, ids);
  return [...ids];
}

/** The site media IDs the pages and global blocks show (each must be one of the site's, D-171). */
export function pageMediaIds(pages: SitePages): readonly string[] {
  const ids = new Set<string>();
  const lists = [...pages.pages.map(pageBlocks), ...(pages.globals ?? []).map((g) => g.blocks)];
  for (const blocks of lists) {
    for (const block of blocks) {
      if (block.type === "media") ids.add(block.mediaId);
      if (isBuilderBlockType(block.type)) {
        for (const id of builderBlockMediaIds(block as BuilderBlock)) ids.add(id);
      }
    }
  }
  return [...ids];
}

/** Every ID written anywhere in a document, each once: what it may name, to be looked up. */
export function idsNamed(document: unknown): readonly string[] {
  const text = JSON.stringify(document) as string | undefined;
  return [
    ...new Set(
      text?.match(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g) ?? [],
    ),
  ];
}

/** The page at `address` (as a request gives it: trailing slash and case ignored), if any. */
export function pageAt(pages: SitePages, address: string): SitePage | undefined {
  const wanted = (
    address.length > 1 && address.endsWith("/") ? address.slice(0, -1) : address
  ).toLowerCase();
  return pages.pages.find((p) => p.address === wanted);
}

/** The page's form block (at most one, T-088h1), if it has one. */
export function pageForm(
  page: SitePage,
): Extract<PageBlock, { readonly type: "form" }> | undefined {
  for (const block of pageBlocks(page)) if (block.type === "form") return block;
  return undefined;
}

/** The page IDs the pages' and global blocks' links blocks link to (each must be one of the site's pages). */
export function pageLinkIds(pages: SitePages): readonly string[] {
  const ids = new Set<string>();
  const blockLists = [
    ...pages.pages.map((p) => pageBlocks(p)),
    ...(pages.globals ?? []).map((g) => g.blocks),
  ];
  for (const blocks of blockLists) {
    for (const block of blocks) {
      if (block.type === "richtext") {
        for (const l of richTextLinks(block.content)) {
          if (l.link.type === "page") ids.add(l.link.pageId);
        }
      }
      if (isBuilderBlockType(block.type)) {
        for (const item of builderBlockLinks(block as BuilderBlock)) {
          if (item.link.type === "page") ids.add(item.link.pageId);
        }
      }
      if (block.type !== "links") continue;
      for (const item of block.items) if (item.link.type === "page") ids.add(item.link.pageId);
    }
  }
  return [...ids];
}
