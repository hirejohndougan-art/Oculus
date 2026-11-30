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
 *     http(s) address).
 *
 * **Global blocks** (T-088f1, D-172): `globals`, at most 50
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
export const MAX_GLOBAL_BLOCKS = 50;
export const MAX_GLOBAL_BLOCK_BLOCKS = 20;
export const MAX_GLOBAL_BLOCK_NAME = 80;
export const MAX_POPUP_TITLE = 80;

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

export const PAGE_BLOCK_TYPES = Object.freeze(["heading", "text", "image", "links"] as const);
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
  | { readonly type: "links"; readonly items: readonly MenuItem[] };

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
  readonly blocks: readonly SitePageBlock[];
  /** Left out when the page has none. */
  readonly popup?: PagePopup;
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
    default:
      issues.push(
        issue(
          [...path, "type"],
          "unknown_block",
          "A block is a heading, text, an image or a list of links.",
        ),
      );
      return undefined;
  }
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

function checkPage(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): SitePage | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A page is { id, title, address, blocks }."));
    return undefined;
  }
  onlyKeys(value, ["id", "title", "address", "blocks", "popup"], path, issues);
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
    const block =
      isPlainObject(b) && b.type === "global"
        ? checkPlacement(b, at, issues)
        : checkBlock(b, at, issues);
    if (block !== undefined) blocks.push(block);
  });
  const popup =
    value.popup === undefined ? undefined : checkPopup(value.popup, [...path, "popup"], issues);
  if (!isRecordId(id) || title === undefined || address === undefined) return undefined;
  if (blocks.length !== list.length) return undefined;
  if (value.popup !== undefined && popup === undefined) return undefined;
  return Object.freeze({
    id,
    title,
    address,
    blocks: Object.freeze(blocks),
    ...(popup === undefined ? {} : { popup }),
  });
}

/** Checks a site's pages (untrusted) and returns a frozen copy, or every problem. Never throws. */
export function validateSitePages(input: unknown): Validated<SitePages> {
  try {
    const issues: Issue[] = [];
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    if (!isPlainObject(data)) {
      return {
        ok: false,
        issues: [issue([], "not_an_object", "A site's pages are { pages, globals }.")],
      };
    }
    onlyKeys(data, ["pages", "globals"], [], issues);
    const globalList = data.globals ?? [];
    if (!Array.isArray(globalList)) {
      return { ok: false, issues: [issue(["globals"], "not_a_list", '"globals" is a list.')] };
    }
    if (globalList.length > MAX_GLOBAL_BLOCKS) {
      return {
        ok: false,
        issues: [
          issue(
            ["globals"],
            "too_many",
            `A site holds at most ${String(MAX_GLOBAL_BLOCKS)} global blocks.`,
          ),
        ],
      };
    }
    const globals: GlobalBlock[] = [];
    const globalIds = new Set<string>();
    const globalNames = new Set<string>();
    globalList.forEach((g: unknown, i) => {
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
    // A link to a page must be to one of these pages; a placed global
    // block must be one of these global blocks.
    const linksIn = (blocks: readonly SitePageBlock[], at: (string | number)[]) => {
      blocks.forEach((block, b) => {
        if (block.type === "global") {
          if (!globalIds.has(block.globalId)) {
            issues.push(
              issue(
                [...at, b, "globalId"],
                "unknown_global",
                "This site has no such global block.",
              ),
            );
          }
          return;
        }
        if (block.type !== "links") return;
        block.items.forEach((item, i) => {
          if (item.link.type === "page" && !ids.has(item.link.pageId)) {
            issues.push(
              issue(
                [...at, b, "items", i, "link", "pageId"],
                "unknown_page",
                "This site has no such page.",
              ),
            );
          }
        });
      });
    };
    pages.forEach((page, p) => {
      linksIn(page.blocks, ["pages", p, "blocks"]);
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
      linksIn(global.blocks, ["globals", g, "blocks"]);
    });
    if (issues.length > 0) return { ok: false, issues };
    return {
      ok: true,
      value: Object.freeze({
        pages: Object.freeze(pages),
        ...(globals.length === 0 ? {} : { globals: Object.freeze(globals) }),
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

/** The IDs of the global blocks a page places, in order, each once. */
export function placedGlobalIds(page: SitePage): readonly string[] {
  const ids = new Set<string>();
  for (const block of page.blocks) if (block.type === "global") ids.add(block.globalId);
  if (page.popup !== undefined) ids.add(page.popup.globalId);
  return [...ids];
}

function recordIdsIn(blocks: readonly SitePageBlock[], ids: Set<string>): void {
  for (const block of blocks) {
    if (block.type === "image") ids.add(block.recordId);
    if (block.type === "links") {
      for (const item of block.items) if (item.link.type === "record") ids.add(item.link.recordId);
    }
  }
}

/**
 * The record IDs the pages and global blocks use, in images and links (for
 * the service to check they are the organization's).
 */
export function pageRecordIds(pages: SitePages): readonly string[] {
  const ids = new Set<string>();
  for (const page of pages.pages) recordIdsIn(page.blocks, ids);
  for (const global of pages.globals ?? []) recordIdsIn(global.blocks, ids);
  return [...ids];
}

/** The page at `address` (as a request gives it: trailing slash and case ignored), if any. */
export function pageAt(pages: SitePages, address: string): SitePage | undefined {
  const wanted = (
    address.length > 1 && address.endsWith("/") ? address.slice(0, -1) : address
  ).toLowerCase();
  return pages.pages.find((p) => p.address === wanted);
}

/** The page IDs the pages' and global blocks' links blocks link to (each must be one of the site's pages). */
export function pageLinkIds(pages: SitePages): readonly string[] {
  const ids = new Set<string>();
  const blockLists = [...pages.pages, ...(pages.globals ?? [])].map((p) => p.blocks);
  for (const blocks of blockLists) {
    for (const block of blocks) {
      if (block.type !== "links") continue;
      for (const item of block.items) if (item.link.type === "page") ids.add(item.link.pageId);
    }
  }
  return [...ids];
}
