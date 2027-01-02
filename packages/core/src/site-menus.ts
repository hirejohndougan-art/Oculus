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
 * - `standard`: one of the standard pages (T-205c), by its key: a list
 *   Oculus draws (Browse, News) or a page of the site's own at a fixed
 *   address (Contact, Privacy). It follows the page, and the public pages
 *   leave it out while the site hides the page or has not published it.
 *   Menus only: a page's own links don't have it;
 * - `url`: a web address, `http:` or `https:` only, with no user name or
 *   password in it (never `javascript:`, `data:` or the like), at most
 *   2,000 characters.
 *
 * **Secondary menus** (T-206c, D-1042): `more`, each `{ id, name, items }`,
 * by the main menu's rules (drop-downs, standard pages left out while they
 * are hidden). An ID stays the menu's whatever it is called, so a header or
 * a page that shows it (a `nav-menu` element) follows a new name; names are
 * all different, since a screen reader tells the menus apart by them.
 *
 * Labels are plain text: 1 to 60 characters after NFC, no control or
 * format characters, never markup (drawn as text). At most 30 links a
 * menu. Nothing else is accepted: unknown keys are refused.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import { isRecordId } from "./record-id.js";
import { STANDARD_PAGES, type StandardPage, type StandardPageKey } from "./site-page-parts.js";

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

/** The standard pages a menu may link to: those with an address, Home apart (it has a link type of its own). */
export const MENU_STANDARD_PAGES: readonly StandardPage[] = Object.freeze(
  STANDARD_PAGES.filter((p) => p.address !== "" && p.key !== "home"),
);

/** Where a menu's link may go: anywhere a page's link may, or to a standard page (T-205c). */
export type SiteMenuLink = MenuLink | { readonly type: "standard"; readonly page: StandardPageKey };

/** One link of a site's menu. */
export interface SiteMenuEntry {
  readonly label: string;
  readonly link: SiteMenuLink;
}

/** At most this many sub-items under one main-menu item, and links in all of a menu (T-131v). */
export const MAX_MENU_SUBITEMS = 12;
export const MAX_MENU_LINKS = 100;

/**
 * A menu's item (T-131v, D-516): a link; in the main menu it may also hold
 * one level of sub-items (links), and then it may be only a heading that
 * opens them (no link of its own).
 */
export interface SiteMenuItem {
  readonly label: string;
  /** Left out on a heading that only opens its sub-items. */
  readonly link?: SiteMenuLink;
  /** Its drop-down's links, one level only; left out when it has none. */
  readonly children?: readonly SiteMenuEntry[];
}

/** A menu besides the main one and the footer's (T-206c). */
export interface SecondaryMenu {
  readonly id: string;
  readonly name: string;
  readonly items: readonly SiteMenuItem[];
}

export type SiteMenus = Readonly<Record<MenuName, readonly SiteMenuItem[]>> & {
  /** Left out when the site has none. */
  readonly more?: readonly SecondaryMenu[];
};

/** A secondary menu's ID: never the word for one of the two every site has. */
export const SECONDARY_MENU_ID = /^m[a-z0-9]{7,15}$/;
/** They are all read with every public page, so a site has at most this many. */
export const MAX_SECONDARY_MENUS = 20;
export const MAX_MENU_NAME = 60;

/** Every menu of a site, with where it is and, for a secondary one, its name. */
export function everyMenu(menus: SiteMenus): readonly {
  readonly path: readonly (string | number)[];
  readonly name?: string;
  readonly items: readonly SiteMenuItem[];
}[] {
  return [
    ...MENU_NAMES.map((name) => ({ path: [name], items: menus[name] })),
    ...(menus.more ?? []).map((menu, m) => ({
      path: ["more", m, "items"],
      name: menu.name,
      items: menu.items,
    })),
  ];
}

/** Every link in a menu's items, sub-items included, each with where it is (`[i]`, `[i, "children", j]`). */
export function menuItemLinks(
  items: readonly SiteMenuItem[],
): readonly { readonly path: readonly (string | number)[]; readonly item: SiteMenuEntry }[] {
  const out: { path: (string | number)[]; item: SiteMenuEntry }[] = [];
  items.forEach((item, i) => {
    if (item.link !== undefined)
      out.push({ path: [i], item: { label: item.label, link: item.link } });
    item.children?.forEach((child, j) => {
      out.push({ path: [i, "children", j], item: child });
    });
  });
  return out;
}

/** A site with no menus yet. */
export const EMPTY_MENUS: SiteMenus = Object.freeze({
  main: Object.freeze([]),
  footer: Object.freeze([]),
});

const LIMITS = {
  maxDepth: 9,
  // Every key counts with its value: a link is 9 of them, and a drop-down 2 more (S-1922).
  maxValues: (2 + MAX_SECONDARY_MENUS) * (MAX_MENU_LINKS * 9 + MAX_MENU_ITEMS * 2 + 10),
  maxStringLength: MAX_MENU_URL,
  maxKeyLength: 20,
  maxTotalChars: 400_000,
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

/** One link of a menu or a built page, checked: a standard page (T-205c), or what `checkMenuLink` allows. */
export function checkSiteMenuLink(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): SiteMenuLink | undefined {
  if (!isPlainObject(value) || value.type !== "standard") return checkMenuLink(value, path, issues);
  onlyKeys(value, ["type", "page"], path, issues);
  const page = MENU_STANDARD_PAGES.find((p) => p.key === value.page);
  if (page === undefined) {
    issues.push(
      issue(
        [...path, "page"],
        "invalid_standard_page",
        `Choose one of the standard pages: ${MENU_STANDARD_PAGES.map((p) => p.key).join(", ")}.`,
      ),
    );
    return undefined;
  }
  return Object.freeze({ type: "standard", page: page.key });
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
        issues: [issue([], "not_an_object", "A site's menus are { main, footer, more }.")],
      };
    }
    onlyKeys(data, [...MENU_NAMES, "more"], [], issues);
    /** One link `{ label, link }`, checked. */
    const linkItem = (item: unknown, path: (string | number)[]): SiteMenuEntry | undefined => {
      if (!isPlainObject(item)) {
        issues.push(issue(path, "not_an_object", "A menu link is { label, link }."));
        return undefined;
      }
      onlyKeys(item, ["label", "link"], path, issues);
      const label = checkPlainText(
        item.label,
        MAX_MENU_LABEL,
        [...path, "label"],
        issues,
        "A label",
      );
      const link = checkSiteMenuLink(item.link, [...path, "link"], issues);
      return label === undefined || link === undefined ? undefined : Object.freeze({ label, link });
    };
    /** One menu's items, checked; `dropDowns`: whether they may hold sub-items. */
    const menu = (
      list: unknown,
      at: readonly (string | number)[],
      dropDowns: boolean,
    ): readonly SiteMenuItem[] => {
      const out: SiteMenuItem[] = [];
      if (list === undefined) return Object.freeze(out);
      if (!Array.isArray(list)) {
        issues.push(issue([...at], "not_a_list", `"${String(at[0])}" is a list of links.`));
        return out;
      }
      if (list.length > MAX_MENU_ITEMS) {
        issues.push(
          issue([...at], "too_many", `A menu holds at most ${String(MAX_MENU_ITEMS)} links.`),
        );
        return out;
      }
      let links = 0;
      list.forEach((item: unknown, index) => {
        const path = [...at, index];
        if (!isPlainObject(item)) {
          issues.push(issue(path, "not_an_object", "A menu link is { label, link }."));
          return;
        }
        if (item.children === undefined) {
          const checked = linkItem(item, path);
          links += 1;
          if (checked !== undefined) out.push(checked);
          return;
        }
        // A drop-down (T-131v): never the footer's, one level, a heading or a link with its links.
        onlyKeys(item, ["label", "link", "children"], path, issues);
        if (!dropDowns) {
          issues.push(
            issue([...path, "children"], "no_sub_items", "The footer's menu has no drop-downs."),
          );
          return;
        }
        const label = checkPlainText(
          item.label,
          MAX_MENU_LABEL,
          [...path, "label"],
          issues,
          "A label",
        );
        const link =
          item.link === undefined
            ? undefined
            : checkSiteMenuLink(item.link, [...path, "link"], issues);
        const kids = item.children;
        if (!Array.isArray(kids) || kids.length === 0 || kids.length > MAX_MENU_SUBITEMS) {
          issues.push(
            issue(
              [...path, "children"],
              "invalid_sub_items",
              `A drop-down holds 1 to ${String(MAX_MENU_SUBITEMS)} links.`,
            ),
          );
          return;
        }
        const children: SiteMenuEntry[] = [];
        kids.forEach((child: unknown, j) => {
          const childPath = [...path, "children", j];
          if (isPlainObject(child) && child.children !== undefined) {
            issues.push(
              issue(
                [...childPath, "children"],
                "too_deep",
                "A drop-down's links can't have drop-downs of their own.",
              ),
            );
            return;
          }
          const checked = linkItem(child, childPath);
          if (checked !== undefined) children.push(checked);
        });
        links += kids.length + (item.link === undefined ? 0 : 1);
        if (
          label === undefined ||
          (item.link !== undefined && link === undefined) ||
          children.length !== kids.length
        ) {
          return;
        }
        out.push(
          Object.freeze({
            label,
            ...(link === undefined ? {} : { link }),
            children: Object.freeze(children),
          }),
        );
      });
      if (links > MAX_MENU_LINKS) {
        issues.push(
          issue(
            [...at],
            "too_many",
            `A menu holds at most ${String(MAX_MENU_LINKS)} links in all.`,
          ),
        );
      }
      return Object.freeze(out);
    };
    const main = menu(data.main, ["main"], true);
    const footer = menu(data.footer, ["footer"], false);
    const more: SecondaryMenu[] = [];
    const others = data.more ?? [];
    if (!Array.isArray(others) || others.length > MAX_SECONDARY_MENUS) {
      issues.push(
        issue(
          ["more"],
          "too_many_menus",
          `The secondary menus are a list of at most ${String(MAX_SECONDARY_MENUS)}.`,
        ),
      );
    } else {
      const ids = new Set<string>();
      const names = new Set<string>();
      others.forEach((other: unknown, m) => {
        const path = ["more", m];
        if (!isPlainObject(other)) {
          issues.push(issue(path, "not_an_object", "A secondary menu is { id, name, items }."));
          return;
        }
        onlyKeys(other, ["id", "name", "items"], path, issues);
        const { id } = other;
        if (typeof id !== "string" || !SECONDARY_MENU_ID.test(id) || ids.has(id)) {
          issues.push(
            issue(
              [...path, "id"],
              "invalid_menu_id",
              'Each secondary menu has an ID of its own: "m" and 7 to 15 small letters and digits.',
            ),
          );
        } else ids.add(id);
        const name = checkPlainText(
          other.name,
          MAX_MENU_NAME,
          [...path, "name"],
          issues,
          "A menu's name",
        );
        const same = name?.toLocaleLowerCase("en");
        if (same !== undefined && names.has(same)) {
          issues.push(
            issue(
              [...path, "name"],
              "menu_name_taken",
              "Two menus have this name. Give each its own, so people can tell them apart.",
            ),
          );
        }
        if (same !== undefined) names.add(same);
        const items = menu(other.items, [...path, "items"], true);
        if (typeof id === "string" && name !== undefined)
          more.push(Object.freeze({ id, name, items }));
      });
    }
    if (issues.length > 0) return { ok: false, issues };
    return {
      ok: true,
      value: Object.freeze({
        main,
        footer,
        ...(more.length === 0 ? {} : { more: Object.freeze(more) }),
      }),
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
  for (const { items } of everyMenu(menus)) {
    for (const { item } of menuItemLinks(items)) {
      if (item.link.type === "record") ids.add(item.link.recordId);
    }
  }
  return [...ids];
}

/** The page IDs the menus link to (for the service to check the pages exist). */
export function menuPageIds(menus: SiteMenus): readonly string[] {
  const ids = new Set<string>();
  for (const { items } of everyMenu(menus)) {
    for (const { item } of menuItemLinks(items)) {
      if (item.link.type === "page") ids.add(item.link.pageId);
    }
  }
  return [...ids];
}
