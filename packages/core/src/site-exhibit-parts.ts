/**
 * An exhibit's own header and menus (T-207c, D-1052; John, 2026-12-25:
 * "Users can create online exhibits, each with its own header and menu"),
 * kept with the exhibit's words, so they are drafted and published with it:
 *
 * - `header` `{ blocks, blueprint?, picture?, homePicture?, sticky?, back? }`: as a site's
 *   (site-header-footer.ts), and in the page builder also with the link back
 *   to the main site (`site-link`), which it always keeps. `back`: that
 *   link's words in a header not built there;
 * - `menu`: its main menu, by the rules of a site's (site-menus.ts); in its
 *   header, "the main menu" is this one;
 * - `more`: its secondary menus.
 *
 * An exhibit with no `header` (one from before this) is shown with the
 * site's header and menus, as it was. The footer is always the site's.
 */
import type { BlueprintPage } from "./blueprint/types.js";
import { withMainMenu, withSiteLink, withoutSecondaryMenus } from "./blueprint/main-menu.js";
import { isPlainObject, issue, type Issue } from "./issues.js";
import {
  headerFooterLinks,
  headerSettings,
  headerPictures,
  validateSiteHeaderFooter,
  type HeaderFooterBlock,
  type HeaderPicture,
  type SiteHeaderFooter,
} from "./site-header-footer.js";
import {
  MAX_MENU_ITEMS,
  MAX_MENU_LABEL,
  checkPlainText,
  menuItemLinks,
  validateSiteMenus,
  type SecondaryMenu,
  type SiteMenuItem,
  type SiteMenuLink,
} from "./site-menus.js";

export interface ExhibitHeader {
  readonly blocks: readonly HeaderFooterBlock[];
  readonly blueprint?: BlueprintPage;
  readonly picture?: HeaderPicture;
  /** On its main page alone, in place of `picture` (T-209a). */
  readonly homePicture?: HeaderPicture;
  /** Its menu stays in view (T-209a). */
  readonly sticky?: true;
  /** What the link back to the main site says, in a header not built in the page builder. */
  readonly back?: string;
}

/** What an exhibit has of its own besides its words: all of it, or nothing. */
export interface ExhibitParts {
  readonly header?: ExhibitHeader;
  readonly menu?: readonly SiteMenuItem[];
  readonly more?: readonly SecondaryMenu[];
}

export const EXHIBIT_PART_KEYS = Object.freeze(["header", "menu", "more"] as const);

/** An exhibit's header and menus, checked (untrusted); its problems are added at `path`. */
export function checkExhibitParts(
  value: Readonly<Record<string, unknown>>,
  path: readonly (string | number)[],
  issues: Issue[],
): ExhibitParts {
  if (value.header === undefined) {
    for (const key of ["menu", "more"] as const) {
      if (value[key] === undefined) continue;
      issues.push(
        issue(
          [...path, key],
          "header_needed",
          "An exhibit has menus of its own once it has a header of its own.",
        ),
      );
    }
    return {};
  }
  const at = (
    found: readonly Issue[],
    place: (p: readonly (string | number)[]) => Issue["path"],
  ) => {
    for (const i of found) issues.push({ ...i, path: place(i.path) });
  };
  const given = isPlainObject(value.header) ? { ...value.header } : value.header;
  let back: string | undefined;
  if (isPlainObject(given)) {
    if (given.back !== undefined) {
      back = checkPlainText(
        given.back,
        MAX_MENU_LABEL,
        [...path, "header", "back"],
        issues,
        "The words of the link back to the main site",
      );
    }
    delete given.back;
  }
  const read = validateSiteHeaderFooter({ header: given }, { exhibit: true });
  if (!read.ok) at(read.issues, (p) => [...path, ...(p.length === 0 ? ["header"] : p)]);
  const menus = validateSiteMenus({
    main: value.menu ?? [],
    ...(value.more === undefined ? {} : { more: value.more }),
  });
  if (!menus.ok) {
    at(menus.issues, ([first, ...rest]) => [...path, first === "main" ? "menu" : "more", ...rest]);
  }
  if (!read.ok || !menus.ok) return {};
  const { blocks, blueprint } = read.value.header;
  return {
    header: Object.freeze({
      blocks,
      ...(blueprint === undefined ? {} : { blueprint }),
      ...headerSettings(read.value.header),
      ...(back === undefined ? {} : { back }),
    }),
    menu: menus.value.main,
    ...(menus.value.more === undefined ? {} : { more: menus.value.more }),
  };
}

const asSite = (header: ExhibitHeader): SiteHeaderFooter => {
  const { blocks, blueprint } = header;
  return {
    header: {
      blocks,
      ...(blueprint === undefined ? {} : { blueprint }),
      ...headerSettings(header),
    },
    footer: { blocks: [] },
  };
};

/** Every link of an exhibit's header and menus, and where in the exhibit it is. */
export function exhibitLinks(
  parts: ExhibitParts,
): readonly { readonly path: readonly (string | number)[]; readonly link: SiteMenuLink }[] {
  return [
    ...menuItemLinks(parts.menu ?? []).map(({ path, item }) => ({
      path: ["menu", ...path, "link"],
      link: item.link,
    })),
    ...(parts.more ?? []).flatMap((menu, m) =>
      menuItemLinks(menu.items).map(({ path, item }) => ({
        path: ["more", m, "items", ...path, "link"],
        link: item.link,
      })),
    ),
    ...(parts.header === undefined ? [] : headerFooterLinks(asSite(parts.header))),
  ];
}

/** The site images and the records whose pictures its header shows. */
export function exhibitPictures(parts: ExhibitParts): ReturnType<typeof headerPictures> {
  return parts.header === undefined
    ? { mediaIds: [], recordIds: [] }
    : headerPictures(asSite(parts.header));
}

/** A header with what an exhibit's always has: its main menu, and the link back to the main site. */
export function keptExhibitHeader(header: ExhibitHeader): ExhibitHeader {
  const { blueprint } = header;
  if (blueprint === undefined) return header;
  // Both put back: the link back comes first, then the menu.
  const kept = withSiteLink(withMainMenu(blueprint));
  return kept === blueprint ? header : { ...header, blueprint: kept };
}

/**
 * The header a new exhibit starts with: the site's, with the exhibit's menu
 * where the site's was (the same element shows it there), the link back to
 * the main site, and none of the site's own secondary menus. The site's
 * header is in the page builder's form, or not built.
 */
export function startingExhibitHeader(site: SiteHeaderFooter): ExhibitHeader {
  const { blocks, blueprint } = site.header;
  return keptExhibitHeader({
    blocks,
    ...(blueprint === undefined ? {} : { blueprint: withoutSecondaryMenus(blueprint) }),
    ...headerSettings(site.header),
  });
}

/** The menu a new exhibit starts with: its main page, then its others, by their titles. */
export function startingExhibitMenu(
  pages: readonly { readonly id: string; readonly title: string }[],
): readonly SiteMenuItem[] {
  return pages.slice(0, MAX_MENU_ITEMS).map(({ id, title }) => ({
    label: Array.from(title).slice(0, MAX_MENU_LABEL).join("").trim(),
    link: { type: "page", pageId: id },
  }));
}
