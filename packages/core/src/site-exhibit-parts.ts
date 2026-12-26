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
 * - `more`: its secondary menus;
 * - `look` `{ colors?, fonts? }`: the theme's colours and fonts it changes
 *   (T-207h, D-1063), by the theme's own names; the rest are the site's.
 *   Never the footer's two, which stay the site's. Whether its words can be
 *   read on them is checked with the site's theme, where that is known.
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
import {
  THEME_COLOR_ROLES,
  THEME_FONTS,
  type ThemeColorRole,
  type ThemeFont,
} from "./theme-color-roles.js";

/** The colours an exhibit may have of its own: every one of a theme's but the footer's (T-207h). */
export const EXHIBIT_COLOR_ROLES = Object.freeze(
  THEME_COLOR_ROLES.filter(
    (role): role is ExhibitColorRole => role !== "footerBackground" && role !== "footerText",
  ),
);
export type ExhibitColorRole = Exclude<ThemeColorRole, "footerBackground" | "footerText">;
const FONT_USES = ["heading", "body", "mono"] as const;

/** An exhibit's own colours and fonts, over the site's. */
export interface ExhibitLook {
  readonly colors?: Readonly<Partial<Record<ExhibitColorRole, string>>>;
  readonly fonts?: Readonly<Partial<Record<(typeof FONT_USES)[number], ThemeFont>>>;
}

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
  readonly look?: ExhibitLook;
}

export const EXHIBIT_PART_KEYS = Object.freeze(["header", "menu", "more", "look"] as const);

/** Its colours and fonts, checked (untrusted); undefined when it changes none, or is refused. */
function checkExhibitLook(
  value: unknown,
  path: readonly (string | number)[],
  issues: Issue[],
): ExhibitLook | undefined {
  const before = issues.length;
  if (!isPlainObject(value)) {
    issues.push(
      issue(path, "not_an_object", "An exhibit's colors and fonts are { colors?, fonts? }."),
    );
    return undefined;
  }
  /** The part's own values, each named in `known` and passed by `fits`. */
  const part = (
    key: "colors" | "fonts",
    known: readonly string[],
    fits: (v: unknown) => boolean,
    [code, why]: readonly [string, string],
  ): Readonly<Record<string, string>> => {
    const given = value[key] ?? {};
    if (!isPlainObject(given)) {
      issues.push(issue([...path, key], "not_an_object", `"${key}" is an object of names.`));
      return {};
    }
    const out: Record<string, string> = {};
    for (const [name, v] of Object.entries(given)) {
      if (!known.includes(name)) {
        const site = name === "footerBackground" || name === "footerText";
        issues.push(
          issue(
            [...path, key, name.slice(0, 40)],
            "unknown_key",
            site
              ? "The footer is the main site's, so its colors are too."
              : `An exhibit has no such name in its ${key}.`,
          ),
        );
      } else if (!fits(v)) issues.push(issue([...path, key, name], code, why));
      else out[name] = v as string;
    }
    return Object.freeze(out);
  };
  for (const key of Object.keys(value)) {
    if (key === "colors" || key === "fonts") continue;
    issues.push(
      issue([...path, key.slice(0, 40)], "unknown_key", "An exhibit's look has no such part."),
    );
  }
  const colors = part(
    "colors",
    EXHIBIT_COLOR_ROLES,
    (v) => typeof v === "string" && /^#[0-9a-f]{6}$/.test(v),
    ["invalid_color", "A color is written #rrggbb, in lowercase (like #1d4f73)."],
  );
  const fonts = part("fonts", FONT_USES, (v) => (THEME_FONTS as readonly unknown[]).includes(v), [
    "invalid_choice",
    "Choose one of the fonts Oculus has.",
  ]);
  if (issues.length > before) return undefined;
  const has = (o: object) => Object.keys(o).length > 0;
  return has(colors) || has(fonts)
    ? Object.freeze({ ...(has(colors) ? { colors } : {}), ...(has(fonts) ? { fonts } : {}) })
    : undefined;
}

/** An exhibit's header and menus, checked (untrusted); its problems are added at `path`. */
export function checkExhibitParts(
  value: Readonly<Record<string, unknown>>,
  path: readonly (string | number)[],
  issues: Issue[],
): ExhibitParts {
  if (value.header === undefined) {
    for (const key of ["menu", "more", "look"] as const) {
      if (value[key] === undefined) continue;
      issues.push(
        issue(
          [...path, key],
          "header_needed",
          key === "look"
            ? "An exhibit has colors and fonts of its own once it has a header of its own."
            : "An exhibit has menus of its own once it has a header of its own.",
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
  const look =
    value.look === undefined ? undefined : checkExhibitLook(value.look, [...path, "look"], issues);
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
    ...(look === undefined ? {} : { look }),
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
