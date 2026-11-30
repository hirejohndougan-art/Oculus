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
 *   (`/about`, `/visit/hours`), at most 100 characters; never under a path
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
 *   - `links` `{ items }`: 1 to 20 `{ label, link }`, links as the menus'
 *     (site-menus.ts: home, a record, a search, one of the site's pages, an
 *     http(s) address);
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
 *       a short message of at most 500 characters (Postcard).
 *
 * Exhibits (T-088i1, D-175): `exhibits` (left out, none), at most 20, each
 * `{ id, title, coverPageId, pageIds, summary?, opensOn?, closesOn? }`: a
 * story told across the site's own pages. The cover is one of the site's
 * pages (its blocks are the exhibit's cover: a featured record, a postcard,
 * text); `pageIds` are 1 to 30 more of the site's pages in the order they
 * are read. A page belongs to at most one exhibit, as its cover or one of
 * its pages, so its exhibit menu is never ambiguous. `summary` is plain
 * text of at most 1,000 characters; `opensOn` and `closesOn` are days
 * (`YYYY-MM-DD`), the closing day never before the opening one, shown on
 * the cover only (an exhibit is drafted and published with the pages,
 * D-149; its days don't hide it).
 *
 * At most 50 pages a site. Plain text everywhere follows the menus' rule:
 * NFC, trimmed, no control or format characters. Nothing else is
 * accepted: unknown keys and block types are refused.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import { isRecordId } from "./record-id.js";
import { checkMenuLink, checkPlainText, onlyKeys, type MenuItem } from "./site-menus.js";

export const MAX_PAGES = 50;
export const MAX_PAGE_BLOCKS = 50;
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

/**
 * First segments a page's address may never use: the public pages' own
 * paths (T-080 and its parts, the deed form, OAI-PMH, IIIF), the staff
 * side's, and names browsers and robots ask every host for.
 */
export const RESERVED_PAGE_SEGMENTS: ReadonlySet<string> = new Set([
  "api",
  "admin",
  "assets",
  "browse",
  "collections",
  "deed-of-gift",
  "favicon",
  "files",
  "fonts",
  "health",
  "iiif",
  "items",
  "oai",
  "pages",
  "places",
  "people",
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
export const MAX_FILMSTRIP_ITEMS = 12;
export const MAX_POSTCARD_MESSAGE = 500;

export const PAGE_BLOCK_TYPES = Object.freeze([
  "heading",
  "text",
  "image",
  "links",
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
] as const);
export type PageBlockType = (typeof PAGE_BLOCK_TYPES)[number];

export type PageBlock =
  | { readonly type: "heading"; readonly level: 2 | 3; readonly text: string }
  | { readonly type: "text"; readonly paragraphs: readonly string[] }
  | {
      readonly type: "image";
      readonly recordId: string;
      readonly description: string;
      readonly caption?: string;
    }
  | { readonly type: "links"; readonly items: readonly MenuItem[] }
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
    };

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
]);

export interface SitePage {
  readonly id: string;
  readonly title: string;
  readonly address: string;
  readonly blocks: readonly PageBlock[];
}

export interface SitePages {
  readonly pages: readonly SitePage[];
  /** Left out when the site has none (T-088i1). */
  readonly exhibits?: readonly Exhibit[];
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
}

export const MAX_EXHIBITS = 20;
export const MAX_EXHIBIT_PAGES = 30;
export const MAX_EXHIBIT_SUMMARY = 1000;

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

/**
 * One exhibit's own shape, checked (untrusted), without looking its pages
 * up: `validateSitePages` checks those against the site's pages; the
 * public pages check what the database gives them with this alone.
 */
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
    ["id", "title", "coverPageId", "pageIds", "summary", "opensOn", "closesOn"],
    path,
    issues,
  );
  const id = value.id;
  if (!isRecordId(id)) {
    issues.push(issue([...path, "id"], "invalid_id", "An exhibit's ID is a random UUID."));
  }
  const title = checkPlainText(value.title, MAX_PAGE_TITLE, [...path, "title"], issues, "A title");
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
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_EXHIBIT_PAGES) {
    issues.push(
      issue(
        [...path, "pageIds"],
        "invalid_pages",
        `An exhibit leads through 1 to ${String(MAX_EXHIBIT_PAGES)} of the site's pages.`,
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
  if (issues.length > before || !isRecordId(id) || !isRecordId(cover) || title === undefined) {
    return undefined;
  }
  return Object.freeze({
    id,
    title,
    coverPageId: cover,
    pageIds: Object.freeze(pageIds),
    ...(summary === undefined ? {} : { summary }),
    ...(opensOn === undefined ? {} : { opensOn }),
    ...(closesOn === undefined ? {} : { closesOn }),
  });
}

/** Checks one stored exhibit (untrusted) on its own, its pages not looked up. Never throws. */
export function validateExhibit(input: unknown): Validated<Exhibit> {
  try {
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    const issues: Issue[] = [];
    const exhibit = checkExhibitShape(data, [], issues);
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
  if (value.length > MAX_EXHIBITS) {
    issues.push(
      issue(["exhibits"], "too_many", `A site holds at most ${String(MAX_EXHIBITS)} exhibits.`),
    );
    return undefined;
  }
  const out: Exhibit[] = [];
  const ids = new Set<string>();
  const used = new Set<string>();
  value.forEach((e: unknown, i) => {
    const path = ["exhibits", i];
    const exhibit = checkExhibitShape(e, path, issues);
    if (exhibit === undefined) return;
    if (ids.has(exhibit.id)) {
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
    out.push(exhibit);
  });
  return out;
}

/** A site with no pages yet. */
export const EMPTY_PAGES: SitePages = Object.freeze({ pages: Object.freeze([]) });

const LIMITS = {
  maxDepth: 8,
  maxValues: 60_000,
  maxStringLength: MAX_PARAGRAPH,
  maxKeyLength: 20,
  maxTotalChars: 2_000_000,
};

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A page address as stored: `/` and 1 to 4 lower-case segments, not reserved. */
export function isPageAddress(value: unknown): value is string {
  return typeof value === "string" && addressOk(value);
}

function addressOk(value: string): boolean {
  if (value.length < 2 || value.length > MAX_PAGE_ADDRESS) return false;
  if (!value.startsWith("/")) return false;
  const segments = value.slice(1).split("/");
  if (segments.length > MAX_PAGE_SEGMENTS) return false;
  if (!segments.every((s) => SEGMENT.test(s))) return false;
  return !RESERVED_PAGE_SEGMENTS.has(segments[0] ?? "");
}

function checkAddress(value: unknown, path: (string | number)[], issues: Issue[]) {
  if (typeof value !== "string") {
    issues.push(issue(path, "not_text", "An address is text, such as /about."));
    return undefined;
  }
  const address = value.trim().toLowerCase();
  if (addressOk(address)) return address;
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
      `An address starts with / and has up to ${String(MAX_PAGE_SEGMENTS)} parts of letters, digits and single hyphens, such as /about or /visit/hours (at most ${String(MAX_PAGE_ADDRESS)} characters).`,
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
    case "image": {
      onlyKeys(value, ["type", "recordId", "description", "caption"], path, issues);
      const recordId = value.recordId;
      if (!isRecordId(recordId)) {
        issues.push(
          issue([...path, "recordId"], "invalid_record", "Show a record's image by its ID."),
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
      return Object.freeze({
        type: "image",
        recordId,
        description,
        ...(caption === undefined ? {} : { caption }),
      });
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
    default:
      issues.push(
        issue(
          [...path, "type"],
          "unknown_block",
          "A block is a heading, text, an image, a list of links, one of the collection blocks (a search box, browse facets, an item grid, a finding-aid tree, a featured item, recent additions) or one of the theme blocks (a decade bar, a film strip, a departure board, a postcard).",
        ),
      );
      return undefined;
  }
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
  onlyKeys(value, ["id", "title", "address", "blocks"], path, issues);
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
  const blocks: PageBlock[] = [];
  list.forEach((b: unknown, i) => {
    const block = checkBlock(b, [...path, "blocks", i], issues);
    if (block !== undefined) blocks.push(block);
  });
  if (!isRecordId(id) || title === undefined || address === undefined) return undefined;
  if (blocks.length !== list.length) return undefined;
  return Object.freeze({ id, title, address, blocks: Object.freeze(blocks) });
}

/** Checks a site's pages (untrusted) and returns a frozen copy, or every problem. Never throws. */
export function validateSitePages(input: unknown): Validated<SitePages> {
  try {
    const issues: Issue[] = [];
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    if (!isPlainObject(data)) {
      return { ok: false, issues: [issue([], "not_an_object", "A site's pages are { pages }.")] };
    }
    onlyKeys(data, ["pages", "exhibits"], [], issues);
    const list = data.pages ?? [];
    if (!Array.isArray(list)) {
      return { ok: false, issues: [issue(["pages"], "not_a_list", '"pages" is a list.')] };
    }
    if (list.length > MAX_PAGES) {
      return {
        ok: false,
        issues: [issue(["pages"], "too_many", `A site holds at most ${String(MAX_PAGES)} pages.`)],
      };
    }
    const pages: SitePage[] = [];
    const ids = new Set<string>();
    const addresses = new Set<string>();
    list.forEach((p: unknown, i) => {
      const page = checkPage(p, ["pages", i], issues);
      if (page === undefined) return;
      if (ids.has(page.id)) {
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
      ids.add(page.id);
      addresses.add(page.address);
      pages.push(page);
    });
    if (issues.length > 0) return { ok: false, issues };
    // A link to a page must be to one of these pages.
    pages.forEach((page, p) => {
      page.blocks.forEach((block, b) => {
        if (block.type !== "links") return;
        block.items.forEach((item, i) => {
          if (item.link.type === "page" && !ids.has(item.link.pageId)) {
            issues.push(
              issue(
                ["pages", p, "blocks", b, "items", i, "link", "pageId"],
                "unknown_page",
                "This site has no such page.",
              ),
            );
          }
        });
      });
    });
    if (issues.length > 0) return { ok: false, issues };
    const exhibits = checkExhibits(data.exhibits, ids, issues);
    if (exhibits === undefined || issues.length > 0) return { ok: false, issues };
    return {
      ok: true,
      value: Object.freeze({
        pages: Object.freeze(pages),
        ...(exhibits.length === 0 ? {} : { exhibits: Object.freeze(exhibits) }),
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

/** The record IDs the pages use, in images, links and the collection blocks (for the service to check they are the organization's). */
export function pageRecordIds(pages: SitePages): readonly string[] {
  const ids = new Set<string>();
  for (const page of pages.pages) {
    for (const block of page.blocks) {
      if (
        block.type === "image" ||
        block.type === "featured" ||
        block.type === "items" ||
        block.type === "tree" ||
        block.type === "postcard"
      ) {
        ids.add(block.recordId);
      }
      if (block.type === "filmstrip") for (const f of block.frames) ids.add(f.recordId);
      if (block.type === "links") {
        for (const item of block.items)
          if (item.link.type === "record") ids.add(item.link.recordId);
      }
    }
  }
  return [...ids];
}

/** The page at `address` (as a request gives it: trailing slash and case ignored), if any. */
export function pageAt(pages: SitePages, address: string): SitePage | undefined {
  const wanted = (
    address.length > 1 && address.endsWith("/") ? address.slice(0, -1) : address
  ).toLowerCase();
  return pages.pages.find((p) => p.address === wanted);
}

/** The page IDs the pages' links blocks link to (each must be one of the site's pages). */
export function pageLinkIds(pages: SitePages): readonly string[] {
  const ids = new Set<string>();
  for (const page of pages.pages) {
    for (const block of page.blocks) {
      if (block.type !== "links") continue;
      for (const item of block.items) if (item.link.type === "page") ids.add(item.link.pageId);
    }
  }
  return [...ids];
}
