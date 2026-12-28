/**
 * What the plain builder (S-2970; John, 2026-12-27: "the backend is
 * confusing") shows beside a page, header or footer: the exhibit's or the
 * site's other pages and its header and footer, to open; adding a page; and,
 * for an exhibit's opening page, its name in the menu and swapping in a page
 * the site already has. Each change is a save of the draft, like any other.
 */
import { EMPTY_BUILT } from "../../pages";
import { t } from "../../../i18n";
import { labelOf, slugOf, withExhibitPage, type Exhibit } from "../../../sitedesign/exhibits";
import {
  namedParts,
  readPart,
  savePages,
  someParts,
  type PartView,
} from "../../../sitedesign/pageLists";
import { freeAddress } from "../../../sitedesign/startingWords";
import type { SitePage } from "../../../sitedesign/types";
import { isPart, type EditedSite, type Target } from "./site";

/** One place to go to from the builder. */
export interface PlainPlace {
  readonly id: string;
  readonly name: string;
  readonly href: string;
  readonly here: boolean;
  readonly note?: string;
}

export interface PlainPage {
  readonly id: string;
  readonly name: string;
}

export interface Plain {
  /** The exhibit's name, or the site's. */
  readonly name: string;
  /** Where Leave goes. */
  readonly leave: string;
  readonly every: readonly PlainPlace[];
  readonly pages: readonly PlainPlace[];
  /** Every page, when there are more than those listed. */
  readonly all?: string;
  /** Makes an empty page and says where it is built. */
  readonly addPage: (title: string) => Promise<string>;
  readonly kind: "page" | "opening" | "header" | "footer";
  /** The footer is open from an exhibit, or is the site's anyway. */
  readonly inExhibit: boolean;
  /** Where the menus are changed. */
  readonly menus: string;
  /** This page's name in the exhibit's menu; undefined when it has none of its own there. */
  readonly menuName?: string;
  readonly renameInMenu?: (label: string) => Promise<void>;
  /** For an opening page: the site's own pages with these words, and putting one in its place. */
  readonly find?: (words: string) => Promise<readonly PlainPage[]>;
  readonly swap?: (pageId: string) => Promise<string>;
}

/** How many of the site's pages are listed beside one. */
const LISTED = 30;

const labelled = (exhibit: Exhibit, pageId: string): string | undefined => {
  const own = (link?: { readonly type: string; readonly pageId?: string }) =>
    link?.type === "page" && link.pageId === pageId;
  for (const item of exhibit.menu ?? []) {
    if (own(item.link)) return item.label;
    const child = item.children?.find((c) => own(c.link));
    if (child !== undefined) return child.label;
  }
  return undefined;
};

/** The exhibit with this page called something else in its menu. */
export function renamed(exhibit: Exhibit, pageId: string, label: string): Exhibit {
  const words = labelOf(label);
  if (words === "" || exhibit.menu === undefined) return exhibit;
  const own = (link?: { readonly type: string; readonly pageId?: string }) =>
    link?.type === "page" && link.pageId === pageId;
  return {
    ...exhibit,
    menu: exhibit.menu.map((item) => ({
      ...item,
      ...(own(item.link) ? { label: words } : {}),
      ...(item.children === undefined
        ? {}
        : {
            children: item.children.map((c) => (own(c.link) ? { ...c, label: words } : c)),
          }),
    })),
  };
}

/**
 * The exhibit with a page of the site as its opening page. The one it had
 * stays in it as the first story page, called `was` in the menu; what led to
 * it as the start leads to the new one.
 */
export function swapped(exhibit: Exhibit, pageId: string, was: string): Exhibit {
  const { coverPageId, pageIds, menu } = exhibit;
  if (pageId === coverPageId || pageIds.includes(pageId)) return exhibit;
  const link = { type: "page", pageId } as const;
  const start = (menu ?? []).map((item) =>
    item.link?.type === "page" && item.link.pageId === coverPageId ? { ...item, link } : item,
  );
  const next = withExhibitPage(
    { ...exhibit, ...(menu === undefined ? {} : { menu: start }), coverPageId: pageId },
    { id: coverPageId, title: was },
  );
  return { ...next, pageIds: [coverPageId, ...pageIds] };
}

export async function plainOf(options: {
  readonly site: EditedSite;
  readonly id: Target;
  readonly siteName: string;
  /** The exhibit a builder of the site's footer was opened from. */
  readonly from?: string;
}): Promise<Plain> {
  const { site, id, siteName } = options;
  const at = `/sites/${encodeURIComponent(site.siteId)}/design`;
  const builder = (page: string) => `${at}/pages/${encodeURIComponent(page)}/builder`;
  const exhibitId = site.exhibitOf(id) ?? (id === "footer" ? options.from : undefined);
  if (exhibitId === undefined) {
    const { parts, total } = await someParts(
      site.siteId,
      { kind: "page", exhibit: "none" },
      LISTED,
    );
    const place = (page: { readonly id: string; readonly name: string }): PlainPlace => ({
      id: page.id,
      name: page.name,
      href: builder(page.id),
      here: page.id === id,
    });
    const open = isPart(id) ? undefined : site.page(id);
    return {
      name: siteName,
      leave: isPart(id) ? `${at}/headers-footers` : `${at}/pages`,
      every: [
        {
          id: "header",
          name: t("builder.plain.header"),
          note: t("builder.plain.top"),
          href: `${at}/headers-footers/header/builder`,
          here: id === "header",
        },
        {
          id: "footer",
          name: t("builder.plain.footer"),
          note: t("builder.plain.bottom"),
          href: `${at}/headers-footers/footer/builder`,
          here: id === "footer",
        },
      ],
      pages: [
        // The one that is open is always listed.
        ...(open === undefined || parts.some((p) => p.id === id)
          ? []
          : [place({ id: open.id, name: open.title })]),
        ...parts.map(place),
      ],
      ...(total > parts.length ? { all: `${at}/pages` } : {}),
      addPage: async (title) => {
        const address = await freeAddress(site.siteId, `/${slugOf(title) || "page"}`);
        const page: SitePage = {
          id: crypto.randomUUID(),
          title,
          address,
          blocks: [],
          blueprint: EMPTY_BUILT,
          // Left out when the site is published, until it is ready.
          draft: true,
        };
        await savePages(site.siteId, { pages: [page], versions: { [page.id]: 0 } });
        return builder(page.id);
      },
      kind: id === "header" || id === "footer" ? id : "page",
      inExhibit: false,
      menus: `${at}/menus`,
    };
  }

  const read = (): Promise<PartView<Exhibit>> => readPart<Exhibit>(site.siteId, exhibitId);
  const { document: exhibit } = await read();
  const ids = [exhibit.coverPageId, ...exhibit.pageIds];
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100)
    for (const p of await namedParts(site.siteId, { ids: ids.slice(i, i + 100) }))
      names.set(p.id, p.name);
  const home = `${at}/exhibits/${encodeURIComponent(exhibitId)}`;
  const opening = id === exhibit.coverPageId;
  /** Changes the exhibit as it is by now. */
  const change = async (to: (now: Exhibit) => Exhibit, pages: readonly SitePage[] = []) => {
    const now = await read();
    await savePages(site.siteId, {
      exhibits: [to(now.document)],
      ...(pages.length === 0 ? {} : { pages }),
      versions: {
        [exhibitId]: now.version,
        ...Object.fromEntries(pages.map((p) => [p.id, 0])),
      },
    });
  };
  const menuName = isPart(id) ? undefined : labelled(exhibit, id);
  return {
    name: exhibit.title,
    leave: `${home}/overview`,
    every: [
      {
        id: "header",
        name: t("builder.plain.header"),
        note: t("builder.plain.top"),
        // One shown with the site's header is given its own on its Header tab first.
        href: exhibit.header === undefined ? `${home}/header` : `${home}/header/builder`,
        here: id === "header",
      },
      ...(site.exhibitOnly
        ? []
        : [
            {
              id: "footer",
              name: t("builder.plain.footer"),
              note: t("builder.plain.bottom"),
              href: `${at}/headers-footers/footer/builder?exhibit=${encodeURIComponent(exhibitId)}`,
              here: id === "footer",
            },
          ]),
    ],
    pages: ids.map((page) => ({
      id: page,
      name: page === exhibit.coverPageId ? t("builder.plain.opening") : (names.get(page) ?? "…"),
      href: builder(page),
      here: page === id,
    })),
    addPage: async (title) => {
      const cover = await readPart<SitePage>(site.siteId, exhibit.coverPageId);
      const base = `${cover.document.address}/${slugOf(title) || "page"}`.slice(0, 95);
      const page: SitePage = {
        id: crypto.randomUUID(),
        title,
        address: await freeAddress(site.siteId, base.replace(/-+$/, "")),
        blocks: [],
        blueprint: EMPTY_BUILT,
      };
      await change((now) => withExhibitPage(now, { id: page.id, title }), [page]);
      return builder(page.id);
    },
    kind: id === "header" || id === "footer" ? id : opening ? "opening" : "page",
    inExhibit: true,
    menus: `${home}/menus`,
    ...(menuName === undefined
      ? {}
      : {
          menuName,
          renameInMenu: (label: string) => change((now) => renamed(now, id, label)),
        }),
    // Which of the site's pages are an exhibit's is a site manager's to say (T-207f).
    ...(!opening || site.exhibitOnly
      ? {}
      : {
          find: async (words: string) =>
            (
              await someParts(site.siteId, { kind: "page", exhibit: "none", find: words }, LISTED)
            ).parts.map((p) => ({ id: p.id, name: p.name })),
          swap: async (pageId: string) => {
            await change((now) => swapped(now, pageId, names.get(now.coverPageId) ?? ""));
            return builder(pageId);
          },
        }),
  };
}
