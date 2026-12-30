/**
 * What the plain builder (S-2970; John, 2026-12-27: "the backend is
 * confusing"; its tabs since S-3240) shows for a page, header or footer: the
 * exhibit's or the site's pages, to open, add and put in order; where its
 * header and footer are changed; and, for an exhibit's opening page, its name
 * in the menu and swapping in a page the site already has. Each change is a
 * save of the draft, like any other.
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
}

export interface PlainPage {
  readonly id: string;
  readonly name: string;
}

export interface Plain {
  /** The exhibit's name, or the site's. */
  readonly name: string;
  /** Where the link at the top left goes, and what it says. */
  readonly leave: string;
  readonly leaveTo: string;
  /** Where the header is changed, with the page now open under it; undefined: it has none of its own yet. */
  readonly header?: string;
  /** Where the footer is; left out for someone who may not change it. */
  readonly footer?: string;
  /** Where the site's colors and fonts are chosen; an exhibit's are chosen in the builder. */
  readonly theme?: string;
  /** From a header or footer: the page to go back to, and its ID; "" when there is none. */
  readonly page: string;
  readonly shown: string;
  /** Puts one of the exhibit's story pages at that place among them. */
  readonly move?: (pageId: string, to: number) => Promise<void>;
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

/**
 * The exhibit with a page at that place among its story pages. Its menu
 * follows: the links to its pages change places among themselves, wherever
 * they stand, when they were in the pages' order before. One put in an order
 * of its own is left as it is.
 */
export function reordered(exhibit: Exhibit, pageId: string, to: number): Exhibit {
  const { pageIds, menu } = exhibit;
  const from = pageIds.indexOf(pageId);
  if (from < 0 || to < 0 || to >= pageIds.length || to === from) return exhibit;
  const next = pageIds.toSpliced(from, 1).toSpliced(to, 0, pageId);
  const pageOf = (item: NonNullable<Exhibit["menu"]>[number]) =>
    item.link?.type === "page" && pageIds.includes(item.link.pageId) ? item.link.pageId : undefined;
  const linked = (menu ?? []).filter((item) => pageOf(item) !== undefined);
  const by = (order: readonly string[]) =>
    [...linked].sort((a, b) => order.indexOf(pageOf(a) ?? "") - order.indexOf(pageOf(b) ?? ""));
  if (menu === undefined || by(pageIds).some((item, i) => item !== linked[i]))
    return { ...exhibit, pageIds: next };
  const turns = by(next)[Symbol.iterator]();
  return {
    ...exhibit,
    pageIds: next,
    menu: menu.map((item) => (pageOf(item) === undefined ? item : (turns.next().value ?? item))),
  };
}

export async function plainOf(options: {
  readonly site: EditedSite;
  readonly id: Target;
  readonly siteName: string;
  /** The exhibit a builder of the site's footer was opened from. */
  readonly from?: string;
  /** The page a header or footer was opened from, shown with it. */
  readonly page?: string;
}): Promise<Plain> {
  const { site, id, siteName } = options;
  const at = `/sites/${encodeURIComponent(site.siteId)}/design`;
  const builder = (page: string) => `${at}/pages/${encodeURIComponent(page)}/builder`;
  /** The page that is open, or was before the header or footer. */
  const back = isPart(id) ? options.page : id;
  const under = (href: string) =>
    back === undefined
      ? href
      : `${href}${href.includes("?") ? "&" : "?"}page=${encodeURIComponent(back)}`;
  const exhibitId = site.exhibitOf(id) ?? (id === "footer" ? options.from : undefined);
  if (exhibitId === undefined) {
    const { parts, total } = await someParts(
      site.siteId,
      { kind: "page", exhibit: "none" },
      LISTED,
    );
    const shown = back ?? parts[0]?.id ?? "";
    const place = (page: { readonly id: string; readonly name: string }): PlainPlace => ({
      id: page.id,
      name: page.name,
      href: builder(page.id),
      here: page.id === id,
    });
    const open = isPart(id) ? undefined : site.page(id);
    return {
      name: siteName,
      leave: isPart(id) && back === undefined ? `${at}/headers-footers` : `${at}/pages`,
      leaveTo: t("builder.plain.design"),
      header: under(`${at}/headers-footers/header/builder`),
      footer: under(`${at}/headers-footers/footer/builder`),
      theme: `${at}/themes`,
      page: back === undefined && parts[0] === undefined ? `${at}/pages` : builder(shown),
      shown,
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
    leave: `${at}/exhibits`,
    leaveTo: t("builder.plain.exhibits"),
    // One shown with the site's header is given its own first.
    ...(exhibit.header === undefined ? {} : { header: under(`${home}/header/builder`) }),
    ...(site.exhibitOnly
      ? {}
      : {
          footer: under(
            `${at}/headers-footers/footer/builder?exhibit=${encodeURIComponent(exhibitId)}`,
          ),
        }),
    page: builder(back ?? exhibit.coverPageId),
    shown: back ?? exhibit.coverPageId,
    move: (pageId, to) => change((now) => reordered(now, pageId, to)),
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
