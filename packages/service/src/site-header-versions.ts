/**
 * Bringing back a version of a header and its menus (T-209b, D-1093;
 * storage: migration 1100). A version may name what the site no longer has:
 * a page taken off, a record deleted, an image removed. Those are left out,
 * and counted, so any version can be brought back; nothing is ever put in
 * their place. The rest is checked and saved as any other change of the
 * draft is (themes.ts), never straight to what visitors see. Loaded on
 * demand (S-188's start-up budget). Pure: the caller looks up what is missing.
 */
import {
  MAX_MENU_ITEMS,
  headerSettings,
  menuItemLinks,
  validateSiteMenus,
  type ExhibitParts,
  type HeaderPicture,
  type Issue,
  type SiteHeaderFooter,
  type SiteMenuItem,
  type SiteMenuLink,
  type SiteMenus,
  type Validated,
} from "@oculus/core";
import {
  checkExhibitParts,
  exhibitLinks,
  exhibitPictures,
  headerFooterLinks,
  headerPictures,
  validateSiteHeaderFooter,
} from "@oculus/core/site-checks";

type SiteHeader = SiteHeaderFooter["header"];

/** A version of the site's own, or of an exhibit's, as core reads it. */
export interface HeaderVersion {
  readonly header: SiteHeader;
  readonly menus: SiteMenus;
}

/** What the site no longer has, of what a version names. */
export interface Missing {
  readonly pages: ReadonlySet<string>;
  readonly records: ReadonlySet<string>;
  readonly media: ReadonlySet<string>;
}

/** Everything a version names, to look up. */
export interface Named {
  readonly pages: readonly string[];
  readonly records: readonly string[];
  readonly media: readonly string[];
}

const both = (document: unknown): { readonly header: unknown; readonly menus: unknown } => {
  const { header, menus } = (document ?? {}) as { header?: unknown; menus?: unknown };
  return { header, menus };
};

/** The site's own version, checked. */
export function siteVersion(document: unknown): Validated<HeaderVersion> {
  const { header, menus } = both(document);
  const read = validateSiteHeaderFooter({ header });
  if (!read.ok) return read;
  const lists = validateSiteMenus(menus);
  if (!lists.ok) return lists;
  return { ok: true, value: { header: read.value.header, menus: lists.value } };
}

/** An exhibit's version, checked, as the exhibit keeps it. */
export function exhibitVersion(document: unknown): Validated<ExhibitParts> {
  const { header, menus } = both(document);
  const { main, more } = (menus ?? {}) as { main?: unknown; more?: unknown };
  const issues: Issue[] = [];
  const parts = checkExhibitParts(
    {
      header,
      ...(main === undefined ? {} : { menu: main }),
      ...(more === undefined ? {} : { more }),
    },
    [],
    issues,
  );
  return issues.length > 0 || parts.header === undefined
    ? { ok: false, issues }
    : { ok: true, value: parts };
}

function named(
  links: readonly SiteMenuLink[],
  pictures: { readonly mediaIds: readonly string[]; readonly recordIds: readonly string[] },
): Named {
  return {
    pages: links.flatMap((l) => (l.type === "page" ? [l.pageId] : [])),
    records: [
      ...links.flatMap((l) => (l.type === "record" ? [l.recordId] : [])),
      ...pictures.recordIds,
    ],
    media: pictures.mediaIds,
  };
}

export function namedInSite({ header, menus }: HeaderVersion): Named {
  const value: SiteHeaderFooter = { header, footer: { blocks: [] } };
  const lists = [menus.main, menus.footer, ...(menus.more ?? []).map((m) => m.items)];
  return named(
    [
      ...headerFooterLinks(value).map((l) => l.link),
      ...lists.flatMap((items) => menuItemLinks(items).map((l) => l.item.link)),
    ],
    headerPictures(value),
  );
}

export const namedInExhibit = (parts: ExhibitParts): Named =>
  named(
    exhibitLinks(parts).map((l) => l.link),
    exhibitPictures(parts),
  );

/** A copy without these keys. */
export const omit = (value: object, ...keys: readonly string[]): object =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

/** Counts what is left out as it goes. */
class Without {
  left = 0;
  readonly #missing: Missing;
  readonly #ids: readonly string[];
  constructor(missing: Missing) {
    this.#missing = missing;
    this.#ids = [...missing.pages, ...missing.records, ...missing.media];
  }

  #gone(link: SiteMenuLink | undefined): boolean {
    return (
      (link?.type === "page" && this.#missing.pages.has(link.pageId)) ||
      (link?.type === "record" && this.#missing.records.has(link.recordId))
    );
  }

  /**
   * A menu without its dead links; what was under one takes its place, and an
   * empty heading goes. Where that would be more than a menu holds, a dead
   * link's words stay as the heading of what is under it (S-1923).
   */
  menu(items: readonly SiteMenuItem[]): readonly SiteMenuItem[] {
    interface Kept {
      readonly item: SiteMenuItem;
      /** What takes its place, when there is room. */
      readonly instead?: readonly SiteMenuItem[];
    }
    const all = items.flatMap((item): readonly Kept[] => {
      const { children, link, ...rest } = item;
      const kept = children?.filter((child) => !this.#gone(child.link));
      this.left += (children?.length ?? 0) - (kept?.length ?? 0);
      const under = kept === undefined || kept.length === 0 ? undefined : kept;
      if (this.#gone(link)) {
        this.left += 1;
        return under === undefined ? [] : [{ item: { ...rest, children: under }, instead: under }];
      }
      if (link === undefined && under === undefined) return [];
      return [
        {
          item: {
            ...rest,
            ...(link === undefined ? {} : { link }),
            ...(under === undefined ? {} : { children: under }),
          },
        },
      ];
    });
    const loose = all.flatMap(({ item, instead }) => instead ?? [item]);
    return loose.length > MAX_MENU_ITEMS ? all.map(({ item }) => item) : loose;
  }

  /** Whether something of an element names what is gone. */
  #names(value: unknown): boolean {
    const text = JSON.stringify(value);
    return this.#ids.some((id) => text.includes(id));
  }

  #elements(elements: readonly unknown[]): readonly unknown[] {
    return elements.flatMap((element) => {
      const one = element as {
        readonly elType: string;
        readonly settings?: object;
        readonly elements?: readonly unknown[];
      };
      if (one.elType === "widget" || one.elements === undefined) {
        if (!this.#names(one)) return [one];
        this.left += 1;
        return [];
      }
      return [
        {
          ...one,
          // A box that is itself a link stays, leading nowhere (S-1452).
          ...(one.settings === undefined ? {} : { settings: this.#settings(one.settings) }),
          elements: this.#elements(one.elements),
        },
      ];
    });
  }

  /** A box's own settings but those that name what is gone. */
  #settings(settings: object): object {
    const gone = Object.entries(settings).flatMap(([key, value]) =>
      this.#names(value) ? [key] : [],
    );
    this.left += gone.length;
    return gone.length === 0 ? settings : omit(settings, ...gone);
  }

  /** The same for a header of the builder before this one: its sections, columns and boxes stay. */
  #nodes(nodes: readonly unknown[]): readonly unknown[] {
    return nodes.flatMap((node) => {
      const one = node as { readonly kind: string; readonly children?: readonly unknown[] };
      if (one.children !== undefined) return [{ ...one, children: this.#nodes(one.children) }];
      if (!this.#names(one)) return [one];
      this.left += 1;
      return [];
    });
  }

  header<T extends SiteHeader>(header: T): T {
    const blocks = header.blocks.flatMap((block): SiteHeader["blocks"][number][] => {
      if (block.type !== "links") return [block];
      const items = block.items.filter((item) => !this.#gone(item.link));
      this.left += block.items.length - items.length;
      return items.length === 0 ? [] : [{ ...block, items }];
    });
    const { picture, homePicture, sticky } = headerSettings(header);
    const lost = ({ mediaId, recordId }: HeaderPicture): boolean => {
      const gone =
        (mediaId !== undefined && this.#missing.media.has(mediaId)) ||
        (recordId !== undefined && this.#missing.records.has(recordId));
      if (gone) this.left += 1;
      return gone;
    };
    const { blueprint, layout } = header;
    const rest = omit(header, "picture", "homePicture", "sticky");
    return {
      ...rest,
      blocks,
      ...(blueprint === undefined
        ? {}
        : { blueprint: { ...blueprint, elements: this.#elements(blueprint.elements) } }),
      ...(layout === undefined
        ? {}
        : { layout: { ...layout, sections: this.#nodes(layout.sections) } }),
      // Without its image there is no picture, never the falling icons nobody chose.
      ...(picture === undefined
        ? {}
        : { picture: lost(picture) ? { kind: "none" as const } : picture }),
      // And the home page has the header every page has.
      ...(homePicture === undefined || lost(homePicture) ? {} : { homePicture }),
      ...(sticky === undefined ? {} : { sticky }),
    } as unknown as T;
  }
}

/** The site's version without what is gone, and how many things that was. */
export function siteVersionWithout(
  version: HeaderVersion,
  missing: Missing,
): { readonly version: HeaderVersion; readonly left: number } {
  const without = new Without(missing);
  const { main, footer, more } = version.menus;
  const header = without.header(version.header);
  const menus: SiteMenus = {
    main: without.menu(main),
    footer: without.menu(footer),
    ...(more === undefined
      ? {}
      : { more: more.map((m) => ({ ...m, items: without.menu(m.items) })) }),
  };
  return { version: { header, menus }, left: without.left };
}

/** The same for an exhibit's. */
export function exhibitVersionWithout(
  parts: ExhibitParts,
  missing: Missing,
): { readonly parts: ExhibitParts; readonly left: number } {
  const without = new Without(missing);
  const { header, menu, more } = parts;
  const kept: ExhibitParts = {
    ...(header === undefined ? {} : { header: without.header(header) }),
    ...(menu === undefined ? {} : { menu: without.menu(menu) }),
    ...(more === undefined
      ? {}
      : { more: more.map((m) => ({ ...m, items: without.menu(m.items) })) }),
  };
  return { parts: kept, left: without.left };
}
