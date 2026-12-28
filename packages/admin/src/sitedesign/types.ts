/**
 * What the Design screen reads and sends (T-084a): the server's shapes for
 * themes (D-132), a site's theme settings (D-135) and its logo (D-138), and
 * the theme's closed lists with their names for people. The server checks
 * everything again; these lists only build the form.
 */
import type { HideablePageKey } from "@oculus/core/standard-page-list";
import type { PageLayout } from "@oculus/core/builder";
import type { BlueprintPage } from "@oculus/core/blueprint";
import type { PictureCitation } from "@oculus/core/picture-citation";
import { t } from "../i18n";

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
  get page() {
    return t("admin.sitedesign.types.page_background");
  },
  get surface() {
    return t("admin.sitedesign.types.card_and_panel_background");
  },
  get text() {
    return t("admin.sitedesign.types.body_text");
  },
  get heading() {
    return t("admin.sitedesign.types.headings");
  },
  get muted() {
    return t("admin.sitedesign.types.quiet_text_captions_dates");
  },
  get accent() {
    return t("admin.sitedesign.types.accent_buttons_current_page");
  },
  get onAccent() {
    return t("admin.sitedesign.types.text_on_the_accent");
  },
  get highlight() {
    return t("admin.sitedesign.types.highlight");
  },
  get link() {
    return t("admin.sitedesign.types.links");
  },
  get border() {
    return t("admin.sitedesign.types.borders");
  },
  get inputBorder() {
    return t("admin.sitedesign.types.search_box_and_field_borders");
  },
  get inputBackground() {
    return t("admin.sitedesign.types.search_box_and_field_background");
  },
  get headerBackground() {
    return t("admin.sitedesign.types.header_background");
  },
  get headerText() {
    return t("admin.sitedesign.types.header_text_and_menu");
  },
  get headerTitle() {
    return t("admin.sitedesign.types.site_name_in_the_header");
  },
  get footerBackground() {
    return t("admin.sitedesign.types.footer_background");
  },
  get footerText() {
    return t("admin.sitedesign.types.footer_text");
  },
  get placeholderBackground() {
    return t("admin.sitedesign.types.image_placeholder_background");
  },
  get placeholderText() {
    return t("admin.sitedesign.types.image_placeholder_text");
  },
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
  get "system-sans"() {
    return t("admin.sitedesign.types.the_reader_s_own_plain_font");
  },
  get "system-serif"() {
    return t("admin.sitedesign.types.the_reader_s_own_serif_font");
  },
  get "system-mono"() {
    return t("admin.sitedesign.types.the_reader_s_own_fixed_width");
  },
};

export const FONT_USES = ["heading", "body", "mono"] as const;
export type FontUse = (typeof FONT_USES)[number];

export const FONT_LABELS: Readonly<Record<FontUse, string>> = {
  get heading() {
    return t("admin.sitedesign.types.headings_font");
  },
  get body() {
    return t("admin.sitedesign.types.body_text_font");
  },
  get mono() {
    return t("admin.sitedesign.types.fixed_width_font_identifiers_codes");
  },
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
  get item() {
    return t("admin.sitedesign.types.an_item_s_page");
  },
  get collection() {
    return t("admin.sitedesign.types.a_collection_s_page");
  },
  get findingAid() {
    return t("admin.sitedesign.types.a_finding_aid");
  },
  get search() {
    return t("admin.sitedesign.types.search_and_browse_results");
  },
  get entity() {
    return t("admin.sitedesign.types.a_person_s_group_s_or");
  },
  get notFound() {
    return t("admin.sitedesign.types.page_not_found");
  },
  get restricted() {
    return t("admin.sitedesign.types.restricted_site");
  },
  get password() {
    return t("admin.sitedesign.types.site_password");
  },
};

export const LAYOUT_LABELS: Readonly<Record<string, string>> = {
  get side() {
    return t("admin.sitedesign.types.pictures_beside_the_details");
  },
  get stack() {
    return t("admin.sitedesign.types.pictures_above_the_details");
  },
  get list() {
    return t("admin.sitedesign.types.a_list");
  },
  get grid() {
    return t("admin.sitedesign.types.a_grid_of_pictures");
  },
  get tree() {
    return t("admin.sitedesign.types.a_tree_you_can_open_and");
  },
  get outline() {
    return t("admin.sitedesign.types.a_plain_outline");
  },
  get research() {
    return t("admin.sitedesign.types.research_view_first_a_table_with");
  },
  get standard() {
    return t("admin.sitedesign.types.standard");
  },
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
  readonly header?: { readonly style: string };
  readonly layouts?: Readonly<Partial<Record<PageTemplateKey, string>>>;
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
  /** Where it came from (S-2760); one whose permission is `unsure` is on no live page. */
  readonly citation: PictureCitation;
  /** The folder it is in (S-2810), or null. */
  readonly folderId?: string | null;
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
  | { readonly type: "url"; readonly url: string }
  /** A standard page (T-205c), by its key: a menu's links only. */
  | { readonly type: "standard"; readonly page: string };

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

/** A menu besides the main one and the footer's (T-206c); its ID stays whatever it is called. */
export interface SecondaryMenu {
  readonly id: string;
  readonly name: string;
  readonly items: readonly SiteMenuItem[];
}

export type SiteMenus = Readonly<Record<MenuName, readonly SiteMenuItem[]>> & {
  readonly more?: readonly SecondaryMenu[];
};
/** Core's MAX_SECONDARY_MENUS and MAX_MENU_NAME. */
export const MAX_SECONDARY_MENUS = 20;
export const MAX_MENU_NAME = 60;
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
      /** A tour's stops and route, made in the page builder (T-214). */
      readonly tour?: { readonly by: "walking" | "driving"; readonly route?: string };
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
  /** Elements the page always keeps (T-205a), by ID. */
  readonly locks?: readonly { readonly id: string; readonly name: string }[];
  /** Not ready (T-205b): publishing leaves it out. */
  readonly draft?: true;
  /** What makes it a lesson for a class (T-209d, core's lessons.ts). */
  readonly lesson?: Lesson;
}

export interface Lesson {
  readonly grades: { readonly from: number; readonly to: number };
  readonly subject: string;
  readonly time?: string;
  readonly goals: readonly string[];
  readonly activities: readonly { readonly title: string; readonly text?: string }[];
  readonly records: readonly string[];
}

export const MAX_POPUP_TITLE = 80;

export interface SitePages {
  readonly pages: readonly SitePage[];
  /** The site's global blocks (T-088f, D-172); left out when it has none. */
  readonly globals?: readonly GlobalBlock[];
  /** The site's exhibits (T-088i1, core's site-pages.ts): kept as read until the Exhibits tab edits them. */
  readonly exhibits?: readonly unknown[];
  /** The standard pages the site hides (T-205a, core's standard-page-list.ts). */
  readonly hidden?: readonly HideablePageKey[];
}

/** A named list of blocks, edited once and placed on many pages (T-088f, D-172). */
export interface GlobalBlock {
  readonly id: string;
  readonly name: string;
  readonly blocks: readonly PageBlock[];
}

export const MAX_GLOBAL_BLOCK_BLOCKS = 20;
export const MAX_GLOBAL_BLOCK_NAME = 80;

/**
 * The legal pages' fixed places (T-088d, D-170; core's `LEGAL_PAGES`): a
 * page at one of these addresses is that legal page, linked from the
 * footer of every public page while it is published.
 */
export const LEGAL_PAGES = [
  {
    kind: "privacy",
    address: "/privacy",
    get label() {
      return t("admin.sitedesign.types.privacy");
    },
    get title() {
      return t("admin.sitedesign.types.privacy_notice");
    },
  },
  {
    kind: "terms",
    address: "/terms-of-use",
    get label() {
      return t("admin.sitedesign.types.terms_of_use");
    },
    get title() {
      return t("admin.sitedesign.types.terms_of_use");
    },
  },
  {
    kind: "accessibility",
    address: "/accessibility",
    get label() {
      return t("admin.sitedesign.types.accessibility");
    },
    get title() {
      return t("admin.sitedesign.types.accessibility_statement");
    },
  },
] as const;
export const MAX_PAGE_BLOCKS = 50;
export const MAX_PAGE_TITLE = 120;
export const MAX_PAGE_ADDRESS = 100;

/** The pages' draft in numbers (T-208c): what it holds is read a screenful at a time. */
export interface PagesDraftView {
  readonly version: number;
  readonly basedOn: number;
  readonly changedAt: string;
  /** Pages still marked as drafts: publishing leaves them out. */
  readonly waiting: number;
  /** Everything else new, changed or taken off. */
  readonly changed: number;
  /** Which built-in pages show, or their order, is changed too (S-2800). */
  readonly listed?: boolean;
  /** Publishing would change nothing: only pages still marked as drafts are left. */
  readonly nothing: boolean;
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
  /** The header's picture (T-206b); left out: the falling icons, as they have always been. */
  readonly picture?: HeaderPicture;
  /** On the home page, or an exhibit's main page, in place of `picture` (T-209a). */
  readonly homePicture?: HeaderPicture;
  /** The menu stays in view as visitors scroll (T-209a). */
  readonly sticky?: true;
}

/** What Design sets of a header besides its elements, kept wherever those are saved. */
export function headerSettingsOf(
  header: Partial<BuiltPart> | undefined,
): Pick<BuiltPart, "picture" | "homePicture" | "sticky"> {
  const { picture, homePicture, sticky } = header ?? {};
  return {
    ...(picture === undefined ? {} : { picture }),
    ...(homePicture === undefined ? {} : { homePicture }),
    ...(sticky === undefined ? {} : { sticky }),
  };
}

/** The header's picture: core's HeaderPicture, checked there. */
export interface HeaderPicture {
  readonly kind: "icons" | "image" | "color" | "none";
  readonly mediaId?: string;
  /** Or a record's own picture (S-2950). */
  readonly recordId?: string;
  readonly description?: string;
  readonly decorative?: true;
  readonly color?: string;
  readonly height?: number;
  readonly phoneHeight?: number;
  readonly width?: "screen" | "page";
  readonly place?: "above" | "behind" | "below";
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
  /** How the site arranged the pages Oculus draws (T-205f), by standard page; null in a save: none. */
  readonly pageParts?: Readonly<Record<string, readonly PageEntry[]>> | null;
}

/** One entry of an arranged page: a part of its own, or something the site added. */
export type PageEntry =
  | { readonly part: string; readonly words?: string; readonly off?: true }
  | { readonly block: PageBlock; readonly beside?: "left" | "right" };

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
