/**
 * What the Design screen reads and sends (T-084a): the server's shapes for
 * themes (D-132), a site's theme settings (D-135) and its logo (D-138), and
 * the theme's closed lists with their names for people. The server checks
 * everything again; these lists only build the form.
 */
import type { PageLayout } from "@oculus/core/builder";
import type { BlueprintPage } from "@oculus/core/blueprint";

/** A theme's named colours (core's THEME_COLOR_ROLES), in its order. */
export const COLOR_ROLES = [
  "page",
  "surface",
  "text",
  "heading",
  "muted",
  "accent",
  "onAccent",
  "highlight",
  "link",
  "border",
  "inputBorder",
  "inputBackground",
  "headerBackground",
  "headerText",
  "headerTitle",
  "footerBackground",
  "footerText",
  "placeholderBackground",
  "placeholderText",
] as const;
export type ColorRole = (typeof COLOR_ROLES)[number];

export const COLOR_LABELS: Readonly<Record<ColorRole, string>> = {
  page: "Page background",
  surface: "Card and panel background",
  text: "Body text",
  heading: "Headings",
  muted: "Quiet text (captions, dates)",
  accent: "Accent (buttons, current page)",
  onAccent: "Text on the accent",
  highlight: "Highlight",
  link: "Links",
  border: "Borders",
  inputBorder: "Search box and field borders",
  inputBackground: "Search box and field background",
  headerBackground: "Header background",
  headerText: "Header text and menu",
  headerTitle: "Site name in the header",
  footerBackground: "Footer background",
  footerText: "Footer text",
  placeholderBackground: "Image placeholder background",
  placeholderText: "Image placeholder text",
};

/** The fonts a theme may name (core's THEME_FONTS), with names for people. */
export const FONTS: Readonly<Record<string, string>> = {
  roboto: "Roboto",
  "open-sans": "Open Sans",
  "atkinson-hyperlegible": "Atkinson Hyperlegible",
  lora: "Lora",
  "nunito-sans": "Nunito Sans",
  "ibm-plex-sans": "IBM Plex Sans",
  "ibm-plex-mono": "IBM Plex Mono",
  "cormorant-garamond": "Cormorant Garamond",
  inter: "Inter",
  "system-sans": "The reader's own plain font",
  "system-serif": "The reader's own serif font",
  "system-mono": "The reader's own fixed-width font",
};

export const FONT_USES = ["heading", "body", "mono"] as const;
export type FontUse = (typeof FONT_USES)[number];

export const FONT_LABELS: Readonly<Record<FontUse, string>> = {
  heading: "Headings font",
  body: "Body text font",
  mono: "Fixed-width font (identifiers, codes)",
};

/** A theme colour as D-132 allows it: `#` and six lower- or upper-case hex digits. */
export function isColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

/** The public page templates (core's PAGE_TEMPLATES) and their layout choices (D-132). */
export const PAGE_TEMPLATE_KEYS = [
  "item",
  "collection",
  "findingAid",
  "search",
  "entity",
  "notFound",
  "restricted",
  "password",
] as const;
export type PageTemplateKey = (typeof PAGE_TEMPLATE_KEYS)[number];

export const PAGE_TEMPLATE_CHOICES: Readonly<Record<PageTemplateKey, readonly string[]>> = {
  item: ["side", "stack"],
  collection: ["list", "grid"],
  findingAid: ["tree", "outline"],
  search: ["list", "grid", "research"],
  entity: ["side", "stack"],
  notFound: ["standard"],
  restricted: ["standard"],
  password: ["standard"],
};

export const PAGE_TEMPLATE_LABELS: Readonly<Record<PageTemplateKey, string>> = {
  item: "An item's page",
  collection: "A collection's page",
  findingAid: "A finding aid",
  search: "Search and browse results",
  entity: "A person's, group's or place's page",
  notFound: "Page not found",
  restricted: "Restricted site",
  password: "Site password",
};

export const LAYOUT_LABELS: Readonly<Record<string, string>> = {
  side: "Pictures beside the details",
  stack: "Pictures above the details",
  list: "A list",
  grid: "A grid of pictures",
  tree: "A tree you can open and close",
  outline: "A plain outline",
  research: "Research view first (a table with filters)",
  standard: "Standard",
};

export interface ThemeAdjustments {
  readonly colors?: Readonly<Partial<Record<ColorRole, string>>>;
  readonly fonts?: Readonly<Partial<Record<FontUse, string>>>;
  readonly layouts?: Readonly<Partial<Record<PageTemplateKey, string>>>;
}

export interface Theme {
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  readonly colors: Readonly<Record<ColorRole, string>>;
  readonly fonts: Readonly<Record<FontUse, string>>;
}

export interface InstalledTheme {
  readonly theme: Theme;
  readonly revision: number;
  readonly installedAt: string;
}

export interface ContrastFinding {
  readonly foreground: string;
  readonly background: string;
  readonly ratio: number;
  readonly minimum: number;
}

export interface SiteThemeView {
  readonly themeKey: string;
  readonly adjustments: ThemeAdjustments;
  readonly version: number;
  readonly effective: {
    readonly colors: Readonly<Record<ColorRole, string>>;
    readonly fonts: Readonly<Record<FontUse, string>>;
    /** Missing from a server that predates T-084e. */
    readonly layouts?: Readonly<Partial<Record<PageTemplateKey, string>>>;
  };
  readonly warnings: readonly ContrastFinding[];
  /** The stored colours and fonts can't be read by this version: shown as none, replaced by the next save. */
  readonly unreadableAdjustments?: boolean;
}

/** The site's stored theme is missing or can't be read: choose another theme and save (T-084a2b2). */
export interface SiteThemeUnreadable {
  readonly unreadableTheme: true;
  readonly themeKey: string;
  readonly version: number;
}

export interface SiteLogo {
  readonly id: string;
  readonly size: number;
  readonly mediaType: string;
  readonly width: number;
  readonly height: number;
  readonly description: string;
  readonly version: number;
  readonly setAt: string;
  readonly scan: string;
}

/** One of a site's own images (T-088e3, D-171). */
export interface SiteMedia {
  readonly id: string;
  readonly size: number;
  readonly mediaType: string;
  readonly width: number;
  readonly height: number;
  readonly description: string;
  /** Pass it as If-Match when changing the description. */
  readonly version: number;
  readonly setAt: string;
  /** Its virus scan (D-113): shown only when "clean" or "not_scanned". */
  readonly scan: string;
}

/** A draft of the site's theme settings (T-084b). */
export interface ThemeDraftView {
  readonly settings: SiteThemeView;
  readonly basedOn: number;
  readonly changedAt: string;
}

/** A link in one of the site's menus (T-084c, D-159; core's site-menus.ts). */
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

export const MENU_NAMES = ["main", "footer"] as const;
export type MenuName = (typeof MENU_NAMES)[number];

/** A menu's item (T-131v): a link; in the main menu it may hold a drop-down, and be only its heading. */
export interface SiteMenuItem {
  readonly label: string;
  readonly link?: MenuLink;
  readonly children?: readonly MenuItem[];
}

export type SiteMenus = Readonly<Record<MenuName, readonly SiteMenuItem[]>>;
export const MAX_MENU_ITEMS = 30;
export const MAX_MENU_SUBITEMS = 12;
export const MAX_MENU_LABEL = 60;

/** The site's live menus (`GET /api/sites/:id/menus`). */
export interface SiteMenusView {
  readonly menus: SiteMenus;
  readonly version: number;
}

/** A draft of the site's menus (T-084c). */
export interface MenusDraftView {
  readonly menus: SiteMenus;
  readonly version: number;
  readonly basedOn: number;
  readonly changedAt: string;
}

/** A block of a site's page (T-084d, D-161; core's site-pages.ts). */
export type PageBlock =
  | { readonly type: "heading"; readonly level: 2 | 3; readonly text: string }
  | { readonly type: "text"; readonly paragraphs: readonly string[] }
  | {
      readonly type: "image";
      readonly recordId: string;
      readonly description: string;
      readonly caption?: string;
    }
  | {
      readonly type: "media";
      readonly mediaId: string;
      readonly description: string;
      readonly caption?: string;
    }
  | { readonly type: "links"; readonly items: readonly MenuItem[] }
  | { readonly type: "form"; readonly kind: FormKind; readonly intro?: string }
  | CollectionBlock;

/** The collection blocks' kinds (T-085). */
export type CollectionBlockType =
  | "search"
  | "facets"
  | "items"
  | "tree"
  | "featured"
  | "recent"
  // The theme blocks (T-086a).
  | "decades"
  | "filmstrip"
  | "departures"
  | "postcard"
  | "map"
  // Every record with a position, clustered, with filters (S-494).
  | "recordmap"
  // The site's collections as cards (S-370).
  | "collections"
  // A few public records at random (S-189b).
  | "random"
  // A holding institution's visiting details (S-492).
  | "institution"
  // The people the site names (T-201).
  | "personnel"
  // A record's recordings to play, or its files to download (T-200d3).
  | "recordfiles";

/** A collection block (T-085, core's site-pages.ts): settings only; drawn by the public pages. */
export type CollectionBlock =
  | { readonly type: "search"; readonly label?: string }
  | { readonly type: "facets"; readonly heading?: string }
  | { readonly type: "items"; readonly recordId: string; readonly count: number }
  | { readonly type: "tree"; readonly recordId: string }
  | {
      readonly type: "featured";
      readonly recordId: string;
      readonly description: string;
      readonly caption?: string;
    }
  | { readonly type: "recent"; readonly heading?: string; readonly count: number }
  // The theme blocks (T-086a).
  | { readonly type: "decades"; readonly heading?: string }
  | { readonly type: "collections"; readonly heading?: string }
  | {
      readonly type: "random";
      readonly heading?: string;
      readonly count: number;
      readonly kind?: RandomKind;
    }
  | {
      readonly type: "filmstrip";
      readonly heading?: string;
      readonly frames: readonly { readonly recordId: string }[];
    }
  | { readonly type: "departures"; readonly heading?: string; readonly count: number }
  | {
      readonly type: "postcard";
      readonly recordId: string;
      readonly description: string;
      readonly message?: string;
    }
  // The map (T-086b1).
  | {
      readonly type: "map";
      readonly heading?: string;
      readonly places: readonly { readonly recordId: string }[];
    }
  // Every record public on the site with a position (S-494, D-639).
  | { readonly type: "recordmap"; readonly heading?: string; readonly linkedPlaces?: true }
  // A published "Holding institution" record's visiting details (S-492).
  | { readonly type: "institution"; readonly recordId: string; readonly heading?: string }
  // The site's listed people (T-201).
  | { readonly type: "personnel"; readonly heading?: string; readonly group?: string }
  // A public record's recordings, or its files to download (T-200d3).
  | {
      readonly type: "recordfiles";
      readonly recordId: string;
      readonly show: "play" | "download";
      readonly heading?: string;
    };

/** Core's limits for the collection and theme blocks (site-pages.ts). */
export const MAX_SEARCH_LABEL = 60;
export const MAX_GRID_ITEMS = 48;
export const MAX_RECENT_ITEMS = 12;
/** A "Random items" block's most records, and the kinds it may keep to (S-189b). */
export const MAX_RANDOM_ITEMS = 12;
export const RANDOM_KINDS = ["object", "archival_unit", "agent", "place", "event"] as const;
export type RandomKind = (typeof RANDOM_KINDS)[number];
export const MAX_FILMSTRIP_ITEMS = 12;
export const MAX_POSTCARD_MESSAGE = 500;
export const MAX_MAP_PLACES = 50;

/** A page block placing one of the site's global blocks (T-088f1, D-172). */
export interface GlobalPlacement {
  readonly type: "global";
  readonly globalId: string;
}

/** A block on a page: a block, or a global block placed. */
export type SitePageBlock = PageBlock | GlobalPlacement;

/** The forms a page may hold (T-088h1, core's site-forms.ts), at most one a page. */
export const FORM_KINDS = ["contact", "research_request", "donation_offer"] as const;
export type FormKind = (typeof FORM_KINDS)[number];

/** The longest a form's introduction may be (core's `MAX_FORM_INTRO`). */
export const MAX_FORM_INTRO = 1000;

export interface SitePage {
  readonly id: string;
  readonly title: string;
  readonly address: string;
  readonly blocks: readonly SitePageBlock[];
  /** A global block shown over the page in a closable box (T-088g, D-177). */
  readonly popup?: { readonly globalId: string; readonly title: string };
  /** A builder page's layout (T-131b, D-247): its blocks are then empty. */
  readonly layout?: PageLayout;
  /** A page of Blueprint's editor (T-199d, D-634), in place of `layout`. */
  readonly blueprint?: BlueprintPage;
}

export const MAX_POPUP_TITLE = 80;

export interface SitePages {
  readonly pages: readonly SitePage[];
  /** The site's global blocks (T-088f, D-172); left out when it has none. */
  readonly globals?: readonly GlobalBlock[];
  /** The site's exhibits (T-088i1, core's site-pages.ts): kept as read until the Exhibits tab edits them. */
  readonly exhibits?: readonly unknown[];
}

/** A named list of blocks, edited once and placed on many pages (T-088f, D-172). */
export interface GlobalBlock {
  readonly id: string;
  readonly name: string;
  readonly blocks: readonly PageBlock[];
}

export const MAX_GLOBAL_BLOCKS = 50;
export const MAX_GLOBAL_BLOCK_BLOCKS = 20;
export const MAX_GLOBAL_BLOCK_NAME = 80;

export const MAX_PAGES = 50;

/**
 * The legal pages' fixed places (T-088d, D-170; core's `LEGAL_PAGES`): a
 * page at one of these addresses is that legal page, linked from the
 * footer of every public page while it is published.
 */
export const LEGAL_PAGES = [
  { kind: "privacy", address: "/privacy", label: "Privacy", title: "Privacy notice" },
  { kind: "terms", address: "/terms-of-use", label: "Terms of use", title: "Terms of use" },
  {
    kind: "accessibility",
    address: "/accessibility",
    label: "Accessibility",
    title: "Accessibility statement",
  },
] as const;
export const MAX_PAGE_BLOCKS = 50;
export const MAX_PAGE_TITLE = 120;
export const MAX_PAGE_ADDRESS = 100;

/** The site's live pages (`GET /api/sites/:id/pages`). */
export interface SitePagesView {
  readonly pages: SitePages;
  readonly version: number;
}

/** A draft of the site's pages (T-084d). */
export interface PagesDraftView {
  readonly pages: SitePages;
  readonly version: number;
  readonly basedOn: number;
  readonly changedAt: string;
}

/** A dated notice above the header (T-088b, D-168): times are UTC instants. */
export interface SiteNotice {
  readonly text: string;
  readonly startsAt: string;
  readonly endsAt: string;
}

/** The longest a notice's text may be (core's `MAX_NOTICE_TEXT`). */
export const MAX_NOTICE_TEXT = 300;

/** A header or footer: plain blocks, or built in the page builder (today's or Blueprint's). */
export interface BuiltPart {
  readonly blocks: readonly PageBlock[];
  readonly layout?: PageLayout;
  readonly blueprint?: BlueprintPage;
}

/** A site's header and footer (T-084f, D-161): headings, text and links, and the notice. */
export interface SiteHeaderFooter {
  /** A part built in the page builder has a layout and no blocks (T-131p). */
  readonly header: BuiltPart;
  readonly footer: BuiltPart;
  /** Absent: no notice (and from a server before T-088b). */
  readonly notice?: SiteNotice | null;
  /** The item page's tab labels, if renamed (S-213): `{type}` stands for the item's type. */
  readonly itemTabs?: { readonly about?: string; readonly details?: string };
}

export const MAX_HEADER_FOOTER_BLOCKS = 10;

/** The site's live header and footer (`GET /api/sites/:id/header-footer`). */
export interface SiteHeaderFooterView {
  readonly headerFooter: SiteHeaderFooter;
  readonly version: number;
}

/** A draft of the site's header and footer (T-084f). */
export interface HeaderFooterDraftView {
  readonly headerFooter: SiteHeaderFooter;
  readonly version: number;
  readonly basedOn: number;
  readonly changedAt: string;
}

/** The site's design drafts (T-084b): the parts with a draft. */
export interface SiteDesignDraft {
  readonly theme: ThemeDraftView | null;
  /** Absent from a server before T-084c. */
  readonly menus?: MenusDraftView | null;
  /** Absent from a server before T-084d. */
  readonly pages?: PagesDraftView | null;
  /** Absent from a server before T-084f. */
  readonly headerFooter?: HeaderFooterDraftView | null;
  /** The field toggles (T-082); absent from a server before T-082a. */
  readonly fieldDisplay?: FieldDisplayDraftView | null;
  /** The drafts' version (S-413, D-423): publish and discard send it as If-Match. */
  readonly tag?: string;
}

/** The fields a site's public pages leave out (T-082, D-164): template key → field keys. */
export interface SiteFieldDisplay {
  readonly hidden: Readonly<Record<string, readonly string[]>>;
}

/** A template's public field, as the toggles list it (staff fields never are). */
export interface FieldDisplayField {
  readonly key: string;
  readonly label: string;
  /** False for the rights statement, which always shows. */
  readonly hideable: boolean;
}

export interface FieldDisplayTemplate {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly FieldDisplayField[];
}

/** `GET /api/sites/:id/field-display`: the live toggles and what may be hidden. */
export interface SiteFieldDisplayView {
  readonly display: SiteFieldDisplay;
  readonly version: number;
  readonly templates: readonly FieldDisplayTemplate[];
}

/** A draft of the toggles (the `page_templates` part). */
export interface FieldDisplayDraftView {
  readonly display: SiteFieldDisplay;
  readonly version: number;
  readonly basedOn: number;
  readonly changedAt: string;
}
