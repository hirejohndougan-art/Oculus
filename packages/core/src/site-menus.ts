/**
 * A site's menus as data (T-084c, D-159): the main menu in the header and
 * the footer's, each an ordered list of links with a label. Pure: the
 * service stores them (a draft, then live, D-149) and the public pages draw
 * them (T-080), escaping every label as text.
 *
 * A link is one of:
 * - `home`: the site's home page;
 * - `record`: an item, collection or other record of the organization, by
 *   ID (the pages show it only while it is public on the site, D-080; an
 *   unpublished one is left out, never named);
 * - `search`: a search on the site, by its words;
 * - `page`: one of the site's own pages, by its ID (T-084d2, D-161; the
 *   service checks the page exists, and the public pages leave out a link
 *   to one that doesn't);
 * - `url`: a web address, `http:` or `https:` only, with no user name or
 *   password in it (never `javascript:`, `data:` or the like), at most
 *   2,000 characters.
 *
 * Labels are plain text: 1 to 60 characters after NFC, no control or
 * format characters, never markup (drawn as text). At most 30 links a
 * menu. Nothing else is accepted: unknown keys are refused.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import { isRecordId } from "./record-id.js";

export const MENU_NAMES = Object.freeze(["main", "footer"] as const);
export type MenuName = (typeof MENU_NAMES)[number];

export const MAX_MENU_ITEMS = 30;
export const MAX_MENU_LABEL = 60;
export const MAX_MENU_URL = 2000;
export const MAX_MENU_SEARCH = 200;

export type MenuLink =
  | { readonly type: "home" }
  | { readonly type: "record"; readonly recordId: string }
  | { readonly type: "search"; readonly query: string }
  | { readonly type: "page"; readonly pageId: string }
  | { readonly type: "url"; readonly url: string };

export interface MenuItem {
  readonly label: string;
  readonly link: MenuLink;
}

export type SiteMenus = Readonly<Record<MenuName, readonly MenuItem[]>>;

/** A site with no menus yet. */
export const EMPTY_MENUS: SiteMenus = Object.freeze({
  main: Object.freeze([]),
  footer: Object.freeze([]),
});

const LIMITS = {
  maxDepth: 5,
  maxValues: 2 * MAX_MENU_ITEMS * 6 + 10,
  maxStringLength: MAX_MENU_URL,
  maxKeyLength: 20,
  maxTotalChars: 2 * MAX_MENU_ITEMS * (MAX_MENU_URL + 200),
};

/** Control and format characters (bidi overrides, zero-width joiners and the like). */
const UNSAFE = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

/** Plain text (NFC, trimmed, 1 to `max` characters, no control or format characters); site-pages.ts uses it too. */
export function checkPlainText(
  value: unknown,
  max: number,
  path: (string | number)[],
  issues: Issue[],
  what: string,
): string | undefined {
  if (typeof value !== "string") {
    issues.push(issue(path, "not_text", `${what} is text.`));
    return undefined;
  }
  const text = value.normalize("NFC").trim();
  if (text === "") {
    issues.push(issue(path, "empty", `${what} can't be empty.`));
    return undefined;
  }
  if (Array.from(text).length > max) {
    issues.push(issue(path, "too_long", `${what} is at most ${String(max)} characters.`));
    return undefined;
  }
  if (UNSAFE.test(text)) {
    issues.push(issue(path, "invalid_text", `${what} can't hold control or invisible characters.`));
    return undefined;
  }
  return text;
}

/** A web address a menu may link to: http(s), no credentials, a host, within the limit. */
export function isMenuUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_MENU_URL) return false;
  if (UNSAFE.test(value) || /\s/.test(value) || value.includes("\\")) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.username === "" &&
    url.password === "" &&
    url.hostname !== ""
  );
}

/** Refuses any key not in `allowed` (`unknown_key`). */
export function onlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: (string | number)[],
  issues: Issue[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key))
      issues.push(issue([...path, key], "unknown_key", `"${key}" isn't part of a menu.`));
  }
}

/** One link (home, record, search or url), checked; site-pages.ts uses it too. */
export function checkMenuLink(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): MenuLink | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A link is { type, … }."));
    return undefined;
  }
  switch (value.type) {
    case "home":
      onlyKeys(value, ["type"], path, issues);
      return Object.freeze({ type: "home" });
    case "record":
      onlyKeys(value, ["type", "recordId"], path, issues);
      if (!isRecordId(value.recordId)) {
        issues.push(issue([...path, "recordId"], "invalid_record", "Link to a record by its ID."));
        return undefined;
      }
      return Object.freeze({ type: "record", recordId: value.recordId });
    case "search": {
      onlyKeys(value, ["type", "query"], path, issues);
      const query = checkPlainText(
        value.query,
        MAX_MENU_SEARCH,
        [...path, "query"],
        issues,
        "A search",
      );
      return query === undefined ? undefined : Object.freeze({ type: "search", query });
    }
    case "page":
      onlyKeys(value, ["type", "pageId"], path, issues);
      if (!isRecordId(value.pageId)) {
        issues.push(issue([...path, "pageId"], "invalid_page", "Link to a page by its ID."));
        return undefined;
      }
      return Object.freeze({ type: "page", pageId: value.pageId });
    case "url":
      onlyKeys(value, ["type", "url"], path, issues);
      if (!isMenuUrl(value.url)) {
        issues.push(
          issue(
            [...path, "url"],
            "invalid_url",
            "A web address starts with https:// (or http://), names a site and holds no user name or password.",
          ),
        );
        return undefined;
      }
      return Object.freeze({ type: "url", url: value.url });
    default:
      issues.push(
        issue(
          [...path, "type"],
          "unknown_link",
          "A link is to home, a record, a search, a page or a web address.",
        ),
      );
      return undefined;
  }
}

/** Checks a site's menus (untrusted) and returns a frozen copy, or every problem. Never throws. */
export function validateSiteMenus(input: unknown): Validated<SiteMenus> {
  try {
    const issues: Issue[] = [];
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    if (!isPlainObject(data)) {
      return {
        ok: false,
        issues: [issue([], "not_an_object", "A site's menus are { main, footer }.")],
      };
    }
    onlyKeys(data, MENU_NAMES, [], issues);
    const out: Record<MenuName, MenuItem[]> = { main: [], footer: [] };
    for (const name of MENU_NAMES) {
      const list = data[name];
      if (list === undefined) continue;
      if (!Array.isArray(list)) {
        issues.push(issue([name], "not_a_list", `"${name}" is a list of links.`));
        continue;
      }
      if (list.length > MAX_MENU_ITEMS) {
        issues.push(
          issue([name], "too_many", `A menu holds at most ${String(MAX_MENU_ITEMS)} links.`),
        );
        continue;
      }
      list.forEach((item: unknown, index) => {
        const path = [name, index];
        if (!isPlainObject(item)) {
          issues.push(issue(path, "not_an_object", "A menu link is { label, link }."));
          return;
        }
        onlyKeys(item, ["label", "link"], path, issues);
        const label = checkPlainText(
          item.label,
          MAX_MENU_LABEL,
          [...path, "label"],
          issues,
          "A label",
        );
        const link = checkMenuLink(item.link, [...path, "link"], issues);
        if (label !== undefined && link !== undefined)
          out[name].push(Object.freeze({ label, link }));
      });
    }
    if (issues.length > 0) return { ok: false, issues };
    return {
      ok: true,
      value: Object.freeze({ main: Object.freeze(out.main), footer: Object.freeze(out.footer) }),
    };
  } catch {
    return {
      ok: false,
      issues: [issue([], "unreadable", "These menus could not be read as plain data.")],
    };
  }
}

/** The record IDs the menus link to (for the service to check they are the organization's). */
export function menuRecordIds(menus: SiteMenus): readonly string[] {
  const ids = new Set<string>();
  for (const name of MENU_NAMES) {
    for (const item of menus[name]) if (item.link.type === "record") ids.add(item.link.recordId);
  }
  return [...ids];
}

/** The page IDs the menus link to (for the service to check the pages exist). */
export function menuPageIds(menus: SiteMenus): readonly string[] {
  const ids = new Set<string>();
  for (const name of MENU_NAMES) {
    for (const item of menus[name]) if (item.link.type === "page") ids.add(item.link.pageId);
  }
  return [...ids];
}
