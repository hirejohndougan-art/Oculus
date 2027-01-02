/**
 * What a site's pages, header and footer are drawn with (S-551, D-761): the
 * limits, the addresses, the legal pages' places, a notice's time. No check
 * of a stored document is here: those are `@oculus/core/site-checks`
 * (site-pages.ts, site-header-footer.ts and what they load), read only when
 * a design is saved, or when a stored one carries no mark that it passed.
 */
import type { SiteHeaderFooter, SiteNotice } from "./site-header-footer.js";
import type { SitePage, SitePages } from "./site-pages.js";

/**
 * A site has as many pages, global blocks and exhibits as its people want,
 * and an exhibit as many pages (T-208d, D-1033). What is held to a size is
 * one of them: the most characters a page or global block is saved with, so
 * no single page is too heavy to open.
 */
export const MAX_PART_SIZE = 500_000;
export const MAX_PAGE_BLOCKS = 50;
/**
 * The most records' pictures, and the most site images, one builder page
 * shows (T-131t review): the public host reads this many of each for a page,
 * so a builder page may not ask for more and lose some without a word.
 */
export const MAX_PAGE_PICTURES = 40;
export const MAX_PAGE_TITLE = 120;
export const MAX_PAGE_ADDRESS = 100;
export const MAX_PAGE_SEGMENTS = 4;
export const MAX_HEADING = 200;
export const MAX_PARAGRAPHS = 50;
export const MAX_PARAGRAPH = 5000;
export const MAX_IMAGE_DESCRIPTION = 250;
export const MAX_IMAGE_CAPTION = 500;
export const MAX_BLOCK_LINKS = 20;
export const MAX_BLOCK_LINK_LABEL = 60;
export const MAX_GLOBAL_BLOCK_BLOCKS = 20;
export const MAX_GLOBAL_BLOCK_NAME = 80;
export const MAX_POPUP_TITLE = 80;

/**
 * First segments a page's address may never use: the public pages' own
 * paths (T-080 and its parts, the deed form, OAI-PMH, IIIF, `/r/<id>`, the short
 * address of a label's QR code, T-166), the staff
 * side's, and names browsers and robots ask every host for.
 */
export const RESERVED_PAGE_SEGMENTS: ReadonlySet<string> = new Set([
  "api",
  "admin",
  "assets",
  "browse",
  "collections",
  "deed-of-gift",
  "events",
  "favicon",
  "files",
  "fonts",
  "health",
  "iiif",
  "items",
  "news",
  "oai",
  "pages",
  "places",
  "people",
  "r",
  "records",
  "robots",
  "search",
  "sign-in",
  "site",
  "sitemap",
  "static",
  "subjects",
  "unlock",
]);

export const MAX_SEARCH_LABEL = 60;
export const MAX_GRID_ITEMS = 48;
export const MAX_RECENT_ITEMS = 12;
/** The most records a "Random items" block shows (S-189b). */
export const MAX_RANDOM_ITEMS = 12;
/** The record kinds a "Random items" block may keep to (S-189b); left out, any. */
export const RANDOM_KINDS = Object.freeze([
  "object",
  "archival_unit",
  "agent",
  "place",
  "event",
] as const);
export type RandomKind = (typeof RANDOM_KINDS)[number];
export const MAX_FILMSTRIP_ITEMS = 12;
export const MAX_POSTCARD_MESSAGE = 500;
export const MAX_MAP_PLACES = 50;

/** Whether a page is built in the page builder, today's or Blueprint's. */
export function isBuilderPage(page: SitePage): boolean {
  return page.layout !== undefined || page.blueprint !== undefined;
}

export const MAX_EXHIBIT_SUMMARY = 1000;

/**
 * What a header has besides its elements (T-206b, T-209a): its picture, the
 * home page's own one, and whether its menu stays in view. Copied with the
 * header wherever that is made again, so none is lost on the way.
 */
export function headerSettings(header: HeaderSettings): HeaderSettings {
  const { picture, homePicture, sticky } = header;
  return {
    ...(picture === undefined ? {} : { picture }),
    ...(homePicture === undefined ? {} : { homePicture }),
    ...(sticky === undefined ? {} : { sticky }),
  };
}
type HeaderSettings = Pick<SiteHeaderFooter["header"], "picture" | "homePicture" | "sticky">;

/** A site with no pages yet. */
export const EMPTY_PAGES: SitePages = Object.freeze({ pages: Object.freeze([]) });

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The home page's address (D-222): a page here is what the site shows at `/`. */
export const HOME_PAGE_ADDRESS = "/";

/**
 * An address a site's own page may have: a page address (`isPageAddress`)
 * or the home page's, `/` (D-222). Exhibits, legal pages and the sitemap's
 * page list keep to `isPageAddress`.
 */
export function isSitePageAddress(value: unknown): value is string {
  return value === HOME_PAGE_ADDRESS || isPageAddress(value);
}

/** A page address as stored: `/` and 1 to 4 lower-case segments, not reserved. */
export function isPageAddress(value: unknown): value is string {
  return typeof value === "string" && addressOk(value);
}

export function addressOk(value: string): boolean {
  if (value.length < 2 || value.length > MAX_PAGE_ADDRESS) return false;
  if (!value.startsWith("/")) return false;
  const segments = value.slice(1).split("/");
  if (segments.length > MAX_PAGE_SEGMENTS) return false;
  if (!segments.every((s) => SEGMENT.test(s))) return false;
  return !RESERVED_PAGE_SEGMENTS.has(segments[0] ?? "");
}

/** The legal pages' fixed places (T-088d, D-170), in the order the footer lists them. */
export const LEGAL_PAGES = Object.freeze([
  Object.freeze({ kind: "privacy", address: "/privacy", label: "Privacy" }),
  Object.freeze({ kind: "terms", address: "/terms-of-use", label: "Terms of use" }),
  Object.freeze({ kind: "accessibility", address: "/accessibility", label: "Accessibility" }),
] as const);

/**
 * Where "How to read our records" is (S-426): the footer and the item pages
 * link to it while a live page is there. reading-page.ts, which the admin
 * loads without this file, has the same address (its test holds them equal).
 */
export const READING_PAGE_ADDRESS = "/how-to-read-our-records";

export type LegalPage = (typeof LEGAL_PAGES)[number];
export type LegalPageKind = LegalPage["kind"];

/** The legal page whose fixed place `address` is (as stored: lower case, no trailing slash). */
export function legalPageAt(address: string): LegalPage | undefined {
  return LEGAL_PAGES.find((l) => l.address === address);
}

/**
 * The legal pages among `addresses` (the site's page addresses), in
 * `LEGAL_PAGES` order: the footer's links to them.
 */
export function legalPagesAmong(addresses: Iterable<string>): readonly LegalPage[] {
  const have = new Set(addresses);
  return LEGAL_PAGES.filter((l) => have.has(l.address));
}

export const MAX_HEADER_FOOTER_BLOCKS = 10;

/** The longest a notice's text may be. */
export const MAX_NOTICE_TEXT = 300;

const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?Z$/;

/**
 * A UTC instant as `toISOString` writes it, or undefined: only the written
 * form (no offsets, no other formats Date.parse takes), a real date and time
 * (2026-02-30 and 24:00 refused), years 2000 to 9999.
 */
export function noticeInstant(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const m = INSTANT.exec(value);
  if (m === null) return undefined;
  const [, y, mo, d, h, mi, sec = "00", ms = "0"] = m;
  const year = Number(y);
  if (year < 2000) return undefined;
  const time = Date.UTC(
    year,
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(sec),
    Number(ms.padEnd(3, "0")),
  );
  const date = new Date(time);
  if (
    Number.isNaN(time) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== Number(mo) - 1 ||
    date.getUTCDate() !== Number(d) ||
    date.getUTCHours() !== Number(h) ||
    date.getUTCMinutes() !== Number(mi) ||
    date.getUTCSeconds() !== Number(sec)
  ) {
    return undefined;
  }
  return date.toISOString();
}

/** Whether a checked notice shows at `now` (milliseconds since 1970): start ≤ now < end. */
export function noticeRunning(notice: SiteNotice | undefined, now: number): boolean {
  if (notice === undefined) return false;
  return Date.parse(notice.startsAt) <= now && now < Date.parse(notice.endsAt);
}

/** A site with an empty header and footer. */
export const EMPTY_HEADER_FOOTER: SiteHeaderFooter = Object.freeze({
  header: Object.freeze({ blocks: Object.freeze([]) }),
  footer: Object.freeze({ blocks: Object.freeze([]) }),
});

/** The longest tab label (S-213). */
export const MAX_ITEM_TAB_LABEL = 60;

// ---------------------------------------------------------------------------
// The standard public pages every Oculus site has (T-205, D-1010; John,
// 2026-12-25), by key: which are the site's own (edited like any other),
// which Oculus draws itself, and which a site may hide. Here, and not in a
// file of its own, because the public pages load it at start-up (S-188's
// budget). The rules that keep them are in standard-pages.ts. `name` is what
// the admin and a refusal call the page, in English; the catalogs have it in
// other languages.

export type StandardPageKind =
  /** A page of the site's own, at a fixed address. */
  | "own"
  /** A list or form Oculus draws at a fixed address. */
  | "built_in"
  /** One layout for every record of a kind. */
  | "record"
  /** Shown only when it is needed: page not found, password, restricted. */
  | "system";

const page = <const K extends string, const T extends StandardPageKind>(
  key: K,
  kind: T,
  name: string,
  address = "",
) => Object.freeze({ key, kind, name, address });

/** Every standard page, in the order the admin lists them. `address` is "" where there is no one address. */
export const STANDARD_PAGES = Object.freeze([
  page("home", "built_in", "Home", "/"),
  page("browse", "built_in", "Browse", "/browse"),
  page("search", "built_in", "Search", "/search"),
  page("collections", "own", "Collections", "/our-collections"),
  page("subjects", "built_in", "Subjects", "/subjects"),
  page("people", "built_in", "People", "/people"),
  page("places", "built_in", "Places", "/places"),
  // Every place and item with a position, on a map that moves (S-3120).
  page("map", "built_in", "Map", "/map"),
  page("about", "own", "About", "/about"),
  page("contact", "own", "Contact", "/contact"),
  page("reading", "own", "How to read our records", "/how-to-read-our-records"),
  page("privacy", "own", "Privacy", "/privacy"),
  page("terms", "own", "Terms of use", "/terms-of-use"),
  page("accessibility", "own", "Accessibility", "/accessibility"),
  // The published exhibits (T-207e).
  page("exhibits", "built_in", "Exhibits", "/exhibits"),
  page("news", "built_in", "News", "/news"),
  page("events", "built_in", "Events", "/events"),
  page("books", "built_in", "Books", "/books"),
  page("newspapers", "built_in", "Newspapers", "/newspapers"),
  page("dictionary", "built_in", "Dictionary", "/dictionary"),
  page("lessons", "built_in", "Lessons", "/lessons"),
  // Other organizations' records, once a partner is turned on (T-216).
  page("partners", "built_in", "Partner collections", "/partners"),
  page("deed", "built_in", "Deed of gift", "/deed-of-gift"),
  page("item", "record", "Item"),
  page("collection", "record", "Collection or finding aid"),
  page("entity", "record", "Person, group or place"),
  page("not_found", "system", "Page not found"),
  page("password", "system", "Password"),
  page("restricted", "system", "Restricted"),
]);
export type StandardPage = (typeof STANDARD_PAGES)[number];
export type StandardPageKey = StandardPage["key"];

/** Whether a built page may link to this one (S-3720): one Oculus makes on every site, never hidden. */
export function isAlwaysThere(key: string): boolean {
  return (
    STANDARD_PAGES.some(
      (p) => p.key === key && p.kind === "built_in" && /^\/[a-z]/.test(p.address),
    ) && !(HIDEABLE_PAGE_KEYS as readonly string[]).includes(key)
  );
}

/** The standard pages a site may hide; the others are always on. */
export const HIDEABLE_PAGE_KEYS = Object.freeze([
  "map",
  "exhibits",
  "news",
  "events",
  "books",
  "newspapers",
  "dictionary",
  "lessons",
  "partners",
  "deed",
] as const);
export type HideablePageKey = (typeof HIDEABLE_PAGE_KEYS)[number];

export function isHideablePageKey(value: unknown): value is HideablePageKey {
  return (HIDEABLE_PAGE_KEYS as readonly unknown[]).includes(value);
}

/** The standard page of this key. */
export function standardPage(key: string): StandardPage | undefined {
  return STANDARD_PAGES.find((p) => p.key === key);
}

/** The hidden pages a stored list names; anything else in it counts for nothing. */
export function hiddenPagesOf(stored: unknown): ReadonlySet<HideablePageKey> {
  return new Set(Array.isArray(stored) ? stored.filter(isHideablePageKey) : []);
}

/** The standard pages of a site's own, by their fixed addresses. */
export type KeptPage = Extract<StandardPage, { readonly kind: "own" }>;
export const KEPT_PAGES: readonly KeptPage[] = Object.freeze(
  STANDARD_PAGES.filter((p): p is KeptPage => p.kind === "own"),
);

/** Where they are. */
export const KEPT_PAGE_ADDRESSES: readonly string[] = Object.freeze(
  KEPT_PAGES.map((p) => p.address),
);

/** The standard page whose fixed address this is (as stored: lower case, no trailing slash). */
export function keptPageAt(address: string): KeptPage | undefined {
  return KEPT_PAGES.find((p) => p.address === address);
}
