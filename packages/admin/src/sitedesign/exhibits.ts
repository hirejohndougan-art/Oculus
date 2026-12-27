/**
 * An exhibit as Design holds it (T-088i2, T-207d): its words, its pages, and
 * its own header and menus (core's site-exhibit-parts.ts), and the small
 * changes the exhibit's workspace makes to it. Pure, so it is tested
 * without a browser; the server checks everything.
 */
import type {
  BuiltPart,
  ColorRole,
  FontUse,
  MenuItem,
  SecondaryMenu,
  SiteMenuItem,
  SiteMenus,
} from "./types";
export { slugOf } from "@oculus/core/blueprint";
import { MAX_MENU_ITEMS, MAX_MENU_LABEL, MAX_MENU_SUBITEMS } from "./types";

/** An exhibit's own header: as a site's, and what its link back says when it isn't built. */
export interface ExhibitHeader extends BuiltPart {
  readonly back?: string;
}

/** Its own colours and fonts, over the site's (T-207h). */
export interface ExhibitLook {
  readonly colors?: Readonly<Partial<Record<ColorRole, string>>>;
  readonly fonts?: Readonly<Partial<Record<FontUse, string>>>;
}

/** One picture of an exhibit's card (core's exhibit-card.ts): a record's, or one of the site's own. */
export interface CardPhoto {
  readonly recordId?: string;
  readonly mediaId?: string;
  readonly description?: string;
  readonly focus?: "top" | "middle" | "bottom";
}

/** An exhibit's card (S-1320): each part left out for what Oculus shows anyway. */
export interface ExhibitCard {
  readonly photos?: readonly CardPhoto[];
  readonly name?: string;
  readonly text?: string;
  readonly button?: string;
  readonly style?: "top" | "side" | "label";
  readonly tone?: "dark" | "light";
  readonly colors?: "site";
}

/** An exhibit as core keeps it (D-175, D-1052). */
export interface Exhibit {
  readonly id: string;
  readonly title: string;
  readonly coverPageId: string;
  readonly pageIds: readonly string[];
  readonly summary?: string;
  readonly opensOn?: string;
  readonly closesOn?: string;
  /** Minutes its touch screen waits before it goes back to the start (T-207q); left out, 2. */
  readonly touchMinutes?: number;
  /** `false`: names in its text don't link to their records by themselves (S-2450). */
  readonly linkNames?: false;
  /** The card people click to open it (S-1320); left out, one made from its words. */
  readonly card?: ExhibitCard;
  /** Its own header and menus; left out, it is shown with the site's. */
  readonly header?: ExhibitHeader;
  readonly menu?: readonly SiteMenuItem[];
  readonly more?: readonly SecondaryMenu[];
  readonly look?: ExhibitLook;
}

/** Core's limit (site-pages.ts). */
export const MAX_EXHIBIT_SUMMARY = 1000;

/** A copy without these of its parts. */
export function without<T extends object, K extends keyof T>(
  value: T,
  ...keys: readonly K[]
): Omit<T, K> {
  const left = Object.entries(value).filter(([key]) => !(keys as readonly string[]).includes(key));
  return Object.fromEntries(left) as Omit<T, K>;
}

/** Words as a menu label: core's length at most. */
export const labelOf = (words: string): string =>
  Array.from(words.trim()).slice(0, MAX_MENU_LABEL).join("").trim();

const leadsTo = (item: { readonly link?: MenuItem["link"] }, pageId: string): boolean =>
  item.link?.type === "page" && item.link.pageId === pageId;

/** A menu without its links to these pages; a heading left with nothing under it goes too. */
export function withoutPages(
  menu: readonly SiteMenuItem[],
  pageIds: ReadonlySet<string>,
): readonly SiteMenuItem[] {
  const gone = (item: { readonly link?: MenuItem["link"] }) =>
    item.link?.type === "page" && pageIds.has(item.link.pageId);
  return menu.flatMap((item): readonly SiteMenuItem[] => {
    const children = item.children?.filter((child) => !gone(child));
    const none = children === undefined || children.length === 0;
    // What was under a link that goes takes its place.
    if (gone(item)) return children ?? [];
    if (item.link === undefined && none) return [];
    if (children === undefined) return [item];
    const rest = without(item, "children");
    return [none ? rest : { ...rest, children }];
  });
}

/** An exhibit with these pages taken out of it, and out of its menus. */
export function withoutExhibitPages(exhibit: Exhibit, pageIds: ReadonlySet<string>): Exhibit {
  const { menu, more } = exhibit;
  return {
    ...exhibit,
    pageIds: exhibit.pageIds.filter((id) => !pageIds.has(id)),
    ...(menu === undefined ? {} : { menu: withoutPages(menu, pageIds) }),
    ...(more === undefined
      ? {}
      : { more: more.map((m) => ({ ...m, items: withoutPages(m.items, pageIds) })) }),
  };
}

/** An exhibit with one more page, last, and a link to it in its menu while there is room. */
export function withExhibitPage(
  exhibit: Exhibit,
  page: { readonly id: string; readonly title: string },
): Exhibit {
  const { menu } = exhibit;
  const label = labelOf(page.title);
  const linked =
    menu === undefined ||
    menu.length >= MAX_MENU_ITEMS ||
    label === "" ||
    menu.some((item) => leadsTo(item, page.id) || item.children?.some((c) => leadsTo(c, page.id)));
  return {
    ...exhibit,
    pageIds: [...exhibit.pageIds, page.id],
    ...(linked ? {} : { menu: [...menu, { label, link: { type: "page", pageId: page.id } }] }),
  };
}

/** Where a site's main menu links to a page: at the top, under an item, or nowhere. */
export function placeInMenu(
  main: readonly SiteMenuItem[],
  pageId: string,
): { readonly at: "top" | "under"; readonly under?: string } | undefined {
  for (const item of main) {
    if (leadsTo(item, pageId)) return { at: "top" };
    if (item.children?.some((child) => leadsTo(child, pageId)) === true)
      return { at: "under", under: item.label };
  }
  return undefined;
}

/** The place exhibits go in the menu a site starts with, in the languages Oculus speaks. */
const EXPLORE = ["explore", "explorar"];
export const isExplore = (item: SiteMenuItem): boolean =>
  EXPLORE.includes(item.label.trim().toLowerCase());

/**
 * The site's menus with a link to an exhibit's main page (T-207d): under
 * Explore, made when the menu has none, or at the top level; one there
 * already moves. Undefined when there is no room.
 */
export function withExhibitLink(
  menus: SiteMenus,
  link: { readonly pageId: string; readonly label: string },
  where: "explore" | "top",
  explore: string,
): SiteMenus | undefined {
  const main = withoutPages(menus.main, new Set([link.pageId]));
  const item: MenuItem = {
    label: labelOf(link.label),
    link: { type: "page", pageId: link.pageId },
  };
  const at = where === "top" ? -1 : main.findIndex(isExplore);
  const there = main[at];
  if (there !== undefined) {
    const children = there.children ?? [];
    if (children.length >= MAX_MENU_SUBITEMS) return undefined;
    const next = { ...there, children: [...children, item] };
    return { ...menus, main: main.map((one, i) => (i === at ? next : one)) };
  }
  if (main.length >= MAX_MENU_ITEMS) return undefined;
  const added = where === "top" ? item : { label: explore, children: [item] };
  return { ...menus, main: [...main, added] };
}
