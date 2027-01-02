/**
 * The page set a new site starts with (S-195, D-303): the structure built by
 * hand for the Dickinson Historical Society's archive site, made generic
 * (the standing rule at the top of ROADMAP.md: what one site gets by hand,
 * every new site gets by default). Pure: the service saves it as the new
 * site's design drafts (D-149), so nothing reaches the public site until a
 * manager has filled in the placeholders and published.
 *
 * A home page (S-3720) and twelve more (About, Collections, Research, Timeline, Archivists,
 * Resources, Donate Materials, Contact, "How to read our records", S-426,
 * and the three legal pages; the footer links to the last four by itself),
 * the main and footer menus and a footer. Until it is published, and on a
 * site made before S-3720, the built-in home page (S-189, S-193, T-113)
 * shows. No names, places, images or records:
 * wording in square brackets (`[Your organization's name]`) is for the site
 * to replace, and every collection block draws the site's own public
 * records (search, facets, recent additions, decades).
 *
 * About, Collections, Contact, "How to read our records" and the legal
 * pages are standard pages (T-205a, standard-pages.ts): made in the page
 * builder, with the elements each one always keeps locked. The legal pages
 * have the approved starter wording and are drafts (`SitePage.draft`,
 * T-205b): they hold blanks to fill in, and a publish leaves them out until
 * someone says they are ready.
 *
 * An existing site gets the standard pages it lacks the same way
 * (`missingStandardPages`): each a draft, none in place of a page it has.
 *
 * Every value passes the same checks a manager's own draft does
 * (`validateSitePages`, `validateSiteMenus`, `validateSiteHeaderFooter`);
 * `starter-site.test.ts` holds it to them.
 */
import { PAGE_PARTS } from "./page-part-list.js";
import { convertLayout } from "./blueprint/convert.js";
import type {
  BoxElement,
  LinkValue,
  SectionElement,
  Settings,
  WidgetElement,
} from "./blueprint/types.js";
import { layoutFromBlocks, newNodeId } from "./builder-layout.js";
import {
  LEGAL_TITLES,
  legalStarterBlocks,
  type LegalFeature,
  type LegalKind,
} from "./legal-starter-words.js";
import { readingPage } from "./reading-page.js";
import type { SiteHeaderFooter } from "./site-header-footer.js";
import type { MenuItem, SiteMenuEntry, SiteMenus } from "./site-menus.js";
import {
  KEPT_PAGES,
  LEGAL_PAGES,
  READING_PAGE_ADDRESS,
  type StandardPageKey,
} from "./site-page-parts.js";
import type { PageBlock, PageLock, SitePage, SitePages } from "./site-pages.js";

/** What the public pages draw the same as the simple editor's blocks. */
const PLAIN_LOOK = { spacing: 1, corner: 4, borderWidth: 1 };

/** A standard page in the page builder; `locked` names the blocks it always keeps. */
function standardPage(
  page: { readonly id: string; readonly title: string; readonly address: string },
  blocks: readonly PageBlock[],
  locked: Readonly<Record<number, string>>,
): SitePage {
  const layout = layoutFromBlocks(blocks, (taken) => newNodeId(Math.random, taken));
  // One section, one column, one widget a block, each keeping its ID when converted.
  const [column] = layout.sections[0]?.children ?? [];
  const nodes = column !== undefined && "children" in column ? column.children : [];
  const locks = Object.entries(locked).flatMap(([at, name]): PageLock[] => {
    const id = nodes[Number(at)]?.id;
    return id === undefined ? [] : [{ id, name }];
  });
  return { ...page, blocks: [], blueprint: convertLayout(layout, PLAIN_LOOK), locks };
}

/**
 * A legal page (T-205b), a draft with the starter wording: its text is one
 * box, and the box is what is locked, so any of its paragraphs can go.
 */
export function legalPage(
  page: { readonly id: string; readonly title: string; readonly address: string },
  kind: LegalKind,
  features: ReadonlySet<LegalFeature>,
  { starter = true }: { readonly starter?: boolean } = {},
): SitePage {
  const blocks: readonly PageBlock[] = starter
    ? legalStarterBlocks(kind, features)
    : [{ type: "text", paragraphs: ["[The page's wording]"] }];
  const { blueprint } = standardPage(page, blocks, {});
  const [section] = blueprint?.elements ?? [];
  const box = section?.elements[0] ?? section;
  return {
    ...page,
    blocks: [],
    ...(blueprint === undefined ? {} : { blueprint }),
    ...(box === undefined ? {} : { locks: [{ id: box.id, name: "Legal text" }] }),
    draft: true,
  };
}

/** The starter's pages, by key; each gets its own random ID when a site is made. */
export const STARTER_PAGE_KEYS = Object.freeze([
  "about",
  "collections",
  "research",
  "timeline",
  "archivists",
  "resources",
  "donate",
  "contact",
  "reading",
  "privacy",
  "terms",
  "accessibility",
] as const);
export type StarterPageKey = (typeof STARTER_PAGE_KEYS)[number];

/** A site's starter design: its pages, menus and header and footer. */
export interface StarterSite {
  readonly pages: SitePages;
  readonly menus: SiteMenus;
  readonly headerFooter: SiteHeaderFooter;
}

/**
 * The starter design, with `newId` giving each page its ID (the service
 * passes `randomUUID`: a version 4 UUID, as the admin makes them).
 */
export function starterSite(newId: () => string): StarterSite {
  const ids = Object.fromEntries(STARTER_PAGE_KEYS.map((k) => [k, newId()])) as Record<
    StarterPageKey,
    string
  >;
  const to = (key: StarterPageKey): MenuItem["link"] => ({ type: "page", pageId: ids[key] });
  const pages = [homePage(newId(), ids), ...starterPages(ids)];

  const standard = (label: string, page: StandardPageKey): SiteMenuEntry => ({
    label,
    link: { type: "standard", page },
  });
  // The standard main menu (T-205c; John, 2026-12-25): every permanent page, each in the
  // menu only while it is public. The four optional pages sit where he put them.
  const menus: SiteMenus = {
    main: [
      { label: "Home", link: { type: "home" } },
      standard("Browse", "browse"),
      standard("Search", "search"),
      {
        label: "Explore",
        children: [
          standard("Collections", "collections"),
          standard("Exhibits", "exhibits"),
          standard("Subjects", "subjects"),
          standard("People", "people"),
          standard("Places", "places"),
          standard("Map", "map"),
          standard("Books", "books"),
          standard("Newspapers", "newspapers"),
          standard("Dictionary", "dictionary"),
          standard("Lessons", "lessons"),
          { label: "Research", link: to("research") },
          { label: "Timeline", link: to("timeline") },
        ],
      },
      {
        label: "News & Events",
        children: [standard("News", "news"), standard("Events", "events")],
      },
      {
        label: "About",
        children: [
          standard("About us", "about"),
          standard("Contact", "contact"),
          standard("How to read our records", "reading"),
          standard("Deed of gift", "deed"),
          standard("Privacy", "privacy"),
          standard("Terms of use", "terms"),
          standard("Accessibility", "accessibility"),
          { label: "Archivists", link: to("archivists") },
          { label: "Resources", link: to("resources") },
          { label: "Donate Materials", link: to("donate") },
        ],
      },
    ],
    footer: [
      { label: "About", link: to("about") },
      { label: "Archivists", link: to("archivists") },
      { label: "Resources", link: to("resources") },
      { label: "Donate Materials", link: to("donate") },
      { label: "Contact", link: to("contact") },
    ],
  };

  const headerFooter: SiteHeaderFooter = {
    // The menu stays in view as visitors scroll (T-209a; John, 2026-12-25), on every new site.
    header: { blocks: [], sticky: true },
    footer: {
      blocks: [
        {
          type: "text",
          paragraphs: [
            "[Your organization's name] · [Street address, city, state and postal code] · [Phone number] · [Email address]",
          ],
        },
      ],
    },
    // Page not found with its search box (T-205g), which a site from before that lacks until it
    // arranges the page.
    pageParts: { not_found: PAGE_PARTS.not_found.map(({ key }) => ({ part: key })) },
  };

  return { pages: { pages }, menus, headerFooter };
}

/**
 * The home page a new site starts with (S-3720), made in the page builder so
 * every part of it can be changed: the search box, where to start, its
 * exhibits, some of its items, its newest records, an invitation to donate,
 * and its mission and vision. What has nothing to show yet hides by itself.
 */
function homePage(id: string, ids: Readonly<Record<StarterPageKey, string>>): SitePage {
  let made = 0;
  const nextId = () => `home${String(++made).padStart(3, "0")}`;
  const sides = (top: number, side = 20) => ({ top, right: side, bottom: top, left: side });
  const widget = (widgetType: string, settings: Settings): WidgetElement => ({
    id: nextId(),
    elType: "widget",
    widgetType,
    settings,
  });
  const box = (settings: Settings, ...elements: (WidgetElement | BoxElement)[]): BoxElement => ({
    id: nextId(),
    elType: "container",
    settings,
    elements,
  });
  const section = (
    settings: Settings,
    column: Settings,
    ...elements: (WidgetElement | BoxElement)[]
  ): SectionElement => ({
    id: nextId(),
    elType: "section",
    settings: { gap: "no", padding: sides(56), padding_mobile: sides(36), ...settings },
    elements: [
      {
        id: nextId(),
        elType: "column",
        settings: { _column_size: 100, widgets_space: { size: 20 }, ...column },
        elements,
      },
    ],
  });
  const heading = (title: string, size: number, more: Settings = {}) =>
    widget("heading", {
      title,
      title_typography: { size: { size }, size_mobile: { size: Math.round(size * 0.8) } },
      ...more,
    });
  const words = (text: string) =>
    widget("text-editor", { editor: [{ type: "paragraph", runs: [{ text }] }] });
  const plain = { background: { type: "classic", color: "globals/surface" } };
  const line = {
    border: {
      color: "globals/border",
      style: "solid",
      width: { top: 1, right: 1, bottom: 1, left: 1 },
    },
  };
  const card = (icon: string, title: string, description: string, link: LinkValue["link"]) =>
    widget("icon-box", {
      icon,
      title,
      description,
      link: { link },
      link_scope: "box",
      text_align: "left",
      box_bg: plain.background,
      box_border: line.border,
      box_hover_effect: "lift",
      content_padding: sides(0, 0),
      box_padding: sides(24, 22),
      title_typography: { size: { size: 19 } },
    });
  const statement = (title: string, blank: string) =>
    box(
      { ...plain, ...line, padding: sides(28, 28), gap: { size: 14 }, hide_empty: "yes" },
      heading(title, 24),
      words(blank),
    );
  const elements = [
    // On the footer's colors, which every look has as a readable pair.
    section(
      {
        over_title: "yes",
        background: { type: "classic", color: "globals/footerBackground" },
        text_color: "globals/footerText",
        heading_color: "globals/footerText",
      },
      {
        text_align: "center",
        padding: sides(0, 230),
        padding_tablet: sides(0, 60),
        padding_mobile: sides(0, 0),
      },
      heading("Explore the collection", 40),
      words("Photographs, documents, maps, objects and more."),
      box(
        { ...plain, padding: sides(12, 24) },
        widget("site-search", {
          label: "Search the collection",
          link_color: "globals/link",
          text_color: "globals/text",
        }),
      ),
    ),
    section(
      {},
      { widgets_space: { size: 24 } },
      heading("Start exploring", 32),
      box(
        {
          display: "grid",
          grid_columns: 4,
          grid_columns_tablet: 2,
          grid_columns_mobile: 1,
          gap: { size: 24 },
        },
        card("search", "Browse", "See everything online, by type, date or subject.", {
          type: "standard",
          page: "browse",
        }),
        card("archive", "Our collections", "Materials from families, donors and local groups.", {
          type: "page",
          pageId: ids.collections,
        }),
        card("timeline", "Timeline", "Follow the collection through the years.", {
          type: "page",
          pageId: ids.timeline,
        }),
        card("users", "Plan your research", "Ask for help, or arrange to see an original.", {
          type: "page",
          pageId: ids.research,
        }),
      ),
    ),
    section({ hide_empty: "yes" }, {}, heading("Online exhibits", 32), widget("exhibit-card", {})),
    section(
      { ...plain, hide_empty: "yes" },
      {},
      widget("random-items", {
        heading: "From the collection",
        count: 6,
        kind: "object",
        short_list_mobile: "yes",
      }),
    ),
    section(
      { hide_empty: "yes" },
      {},
      widget("recently-added", {
        heading: "Recently added",
        count: 6,
        short_list_mobile: "yes",
      }),
    ),
    section(
      plain,
      {},
      heading("Do you have a piece of our history?", 32),
      words(
        "The collection grows through people who share their family photographs, letters, documents and keepsakes. Tell us what you have, and someone will contact you.",
      ),
      widget("button-group", {
        buttons: [
          {
            _id: "offer",
            icon: "arrow-right",
            icon_position: "after",
            text: "Offer materials",
            variant: "primary",
            link: { link: { type: "page", pageId: ids.donate } },
          },
        ],
      }),
    ),
    section(
      { hide_empty: "yes" },
      {},
      box(
        { display: "grid", grid_columns: 2, grid_columns_mobile: 1, gap: { size: 24 } },
        statement("Our mission", "[Your mission statement.]"),
        statement("Our vision", "[What your organization hopes for.]"),
      ),
    ),
  ];
  return { id, title: "Home", address: "/", blocks: [], blueprint: { v: 1, elements } };
}

/** Where each of the starter's pages is. */
const STARTER_ADDRESSES: Readonly<Record<StarterPageKey, string>> = {
  about: "/about",
  collections: "/our-collections",
  research: "/research",
  timeline: "/timeline",
  archivists: "/archivists",
  resources: "/resources",
  donate: "/donate-materials",
  contact: "/contact",
  reading: READING_PAGE_ADDRESS,
  privacy: "/privacy",
  terms: "/terms-of-use",
  accessibility: "/accessibility",
};

/** The starter's pages with these IDs, in order; a link to one with no ID is left out, and so is the page. */
function starterPages(
  ids: Readonly<Partial<Record<StarterPageKey, string>>>,
  say?: (key: string) => string,
): SitePage[] {
  const at = (key: StarterPageKey) => ({ id: ids[key] ?? "", address: STARTER_ADDRESSES[key] });
  const links = (...items: readonly (readonly [string, StarterPageKey])[]): PageBlock[] => {
    const known = items.flatMap(([label, key]) => {
      const pageId = ids[key];
      return pageId === undefined ? [] : [{ label, link: { type: "page" as const, pageId } }];
    });
    return known.length === 0 ? [] : [{ type: "links", items: known }];
  };
  const reading = readingPage(say);
  // The forms and the messages about an item are on every new site.
  const features = new Set<LegalFeature>(["forms"]);
  const pages: SitePage[] = [
    standardPage(
      { ...at("about"), title: "About" },
      [
        {
          type: "text",
          paragraphs: [
            "[Your organization's name] collects, preserves and shares the history of [your town or region]. Replace this text with a few sentences about who you are and why your collection matters.",
            "[When the organization began, who started it, and what it cares for today.]",
          ],
        },
        { type: "heading", level: 2, text: "Our mission" },
        { type: "text", paragraphs: ["[Your mission statement.]"] },
        { type: "heading", level: 2, text: "Visit us" },
        {
          type: "text",
          paragraphs: [
            "[Street address, city, state and postal code]",
            "[Opening days and hours, and how to make an appointment]",
          ],
        },
        ...links(["Plan a research visit", "research"], ["Contact us", "contact"]),
      ],
      { 0: "About text", 2: "Mission", 4: "Visit details" },
    ),
    standardPage(
      { ...at("collections"), title: "Collections" },
      [
        {
          type: "text",
          paragraphs: [
            "[A short description of what the collection holds: photographs, documents, maps, objects, recordings, and the years and places they cover.]",
          ],
        },
        { type: "collections" },
        { type: "search", label: "Search the collection" },
        { type: "facets", heading: "Browse the collection" },
        { type: "recent", heading: "Recently added", count: 8 },
      ],
      { 0: "Introduction", 1: "Collection cards" },
    ),
    {
      ...at("research"),
      title: "Research",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "Much of the collection can be searched and viewed on this site. Items that aren't online yet can often be seen in person.",
            "[How researchers can visit: by appointment, opening hours, what to bring, and any fees for copies.]",
          ],
        },
        { type: "search", label: "Search the collection" },
        { type: "heading", level: 2, text: "Ask for help with your research" },
        {
          type: "form",
          kind: "research_request",
          intro:
            "Tell us what you're looking for and we'll reply with what we find or when you can visit.",
        },
      ],
    },
    {
      ...at("timeline"),
      title: "Timeline",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "Browse the collection decade by decade. [Add a few sentences about the key moments in your community's history.]",
          ],
        },
        { type: "decades", heading: "Browse by decade" },
      ],
    },
    {
      ...at("archivists"),
      title: "Archivists",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "[A sentence about the people who care for the collection. Add them under People on the site; each one you mark is listed below. List only people who have agreed to it.]",
          ],
        },
        // Everyone the site lists, by group (T-201): marking someone adds them here.
        { type: "personnel" },
        { type: "heading", level: 2, text: "Volunteer with us" },
        {
          type: "text",
          paragraphs: [
            "[How volunteers help: scanning, describing photographs, transcribing letters, and how to get in touch.]",
          ],
        },
        ...links(["Contact us", "contact"]),
      ],
    },
    {
      ...at("resources"),
      title: "Resources",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "[Guides, links to other archives and libraries, and help for people starting their own research. Add links below.]",
          ],
        },
        ...links(
          ["Our collections", "collections"],
          ["Browse by decade", "timeline"],
          ["Research visits", "research"],
        ),
      ],
    },
    {
      ...at("donate"),
      title: "Donate Materials",
      blocks: [
        {
          type: "text",
          paragraphs: [
            "Do you have photographs, letters, maps or other items about [your town or region]? We'd like to hear from you.",
            "[What the collection accepts, and what it doesn't. Please don't bring or send items before we've talked.]",
          ],
        },
        {
          type: "form",
          kind: "donation_offer",
          intro: "Tell us about the items and we'll be in touch.",
        },
      ],
    },
    standardPage(
      { ...at("contact"), title: "Contact" },
      [
        {
          type: "text",
          paragraphs: [
            "[Street address, city, state and postal code]",
            "[Phone number] · [Email address]",
            "[Opening days and hours]",
          ],
        },
        { type: "form", kind: "contact" },
      ],
      { 0: "Contact details", 1: "Contact form" },
    ),
    standardPage(
      { ...at("reading"), title: reading.title },
      reading.blocks,
      Object.fromEntries(
        reading.blocks.flatMap((block, i) => {
          if (block.type !== "text") return [];
          const heading = reading.blocks[i - 1];
          return [[i, heading?.type === "heading" ? heading.text : "Introduction"]];
        }),
      ),
    ),
    ...LEGAL_PAGES.map(({ kind }) =>
      legalPage({ ...at(kind), title: LEGAL_TITLES[kind] }, kind, features),
    ),
  ];
  return pages.filter((p) => p.id !== "");
}

/** Where a new site's starting pages are, for those that link to one another. */
export const STARTER_PAGE_ADDRESSES: readonly string[] = Object.freeze(
  STARTER_PAGE_KEYS.map((key) => STARTER_ADDRESSES[key]),
);

/**
 * The standard pages of its own a site lacks (T-205b): each as a new site
 * starts with it, a draft, with a link only to a page the site has. Empty
 * for a site that has them all. `say` gives "How to read our records" in
 * another language.
 */
export function missingStandardPages(
  /** Only where they are and their IDs are looked at: those at `STARTER_PAGE_ADDRESSES` will do. */
  pages: { readonly pages: readonly Pick<SitePage, "id" | "address">[] },
  newId: () => string,
  say?: (key: string) => string,
): readonly SitePage[] {
  const have = new Map(pages.pages.map((p) => [p.address, p.id]));
  const lacks = new Set(KEPT_PAGES.map((k) => k.address).filter((a) => !have.has(a)));
  if (lacks.size === 0) return [];
  const ids: Partial<Record<StarterPageKey, string>> = {};
  for (const key of STARTER_PAGE_KEYS) {
    const address = STARTER_ADDRESSES[key];
    const id = have.get(address) ?? (lacks.has(address) ? newId() : undefined);
    if (id !== undefined) ids[key] = id;
  }
  return starterPages(ids, say)
    .filter((p) => lacks.has(p.address))
    .map((p) => ({ ...p, draft: true as const }));
}
