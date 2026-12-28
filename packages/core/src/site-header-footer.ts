/**
 * A site's one header and one footer as data (T-084f1, D-161): each a short
 * list of blocks drawn on every public page, the header's under the site's
 * name and logo, the footer's with its menu. Pure: the service stores them
 * (a draft, then live, D-149) and the public pages draw them (T-084f2),
 * escaping every value as text.
 *
 * `{ header: { blocks }, footer: { blocks } }`, each at most 10 blocks of the
 * pages' `heading`, `text` and `links` kinds (site-pages.ts: plain text, links
 * as the menus'). The header's picture is a setting of its own
 * (`header.picture`, T-206b), and so are the home page's own picture and
 * whether the menu stays in view (T-209a). Nothing else is accepted: unknown keys and block types are
 * refused.
 *
 * **The notice** (T-088b, D-168): at most one dated notice, `notice: { text,
 * startsAt, endsAt }`, shown above the header on every public page while
 * it runs (`startsAt` ≤ now < `endsAt`). The text is plain (1 to
 * `MAX_NOTICE_TEXT` characters, no control or format characters, drawn as
 * text); the times are UTC instants written `YYYY-MM-DDTHH:MM[:SS[.sss]]Z`,
 * real dates from 2000 to 9999, stored as `toISOString` writes them, the
 * end after the start. `notice: null` or none: no notice. It is drafted and
 * published with the header and footer (D-149's `header_footer` part).
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import {
  MAX_HEADER_FOOTER_BLOCKS,
  MAX_ITEM_TAB_LABEL,
  MAX_NOTICE_TEXT,
  headerSettings,
  noticeInstant,
} from "./site-page-parts.js";
import { checkPlainText, onlyKeys } from "./site-menus.js";
import { isRecordId } from "./record-id.js";
import { checkBlock, PAGE_BLOCK_TYPES, type PageBlock } from "./site-pages.js";
import { checkLayout, layoutWidgets, widgetPaths, type PageLayout } from "./builder-layout.js";
import { builderBlockLinks, type BuilderBlock } from "./builder-blocks.js";
import { richTextLinks } from "./rich-text.js";
import { elementBlocks } from "./blueprint/blocks.js";
import { checkBlueprintPage } from "./blueprint/check.js";
import {
  EXHIBIT_HEADER_ELEMENTS,
  HEADER_ELEMENTS,
  HEADER_FOOTER_ELEMENTS,
} from "./blueprint/oculus-widgets.js";
import { layoutWithMainMenu, withMainMenu } from "./blueprint/main-menu.js";
import type { BlueprintPage } from "./blueprint/types.js";
import { checkPageParts, type PageParts } from "./page-parts.js";

export { HEADER_FOOTER_ELEMENTS };
export {
  EMPTY_HEADER_FOOTER,
  MAX_HEADER_FOOTER_BLOCKS,
  MAX_ITEM_TAB_LABEL,
  MAX_NOTICE_TEXT,
  headerSettings,
  noticeInstant,
  noticeRunning,
} from "./site-page-parts.js";

export const HEADER_FOOTER_PARTS = Object.freeze(["header", "footer"] as const);
export type HeaderFooterPart = (typeof HEADER_FOOTER_PARTS)[number];

/** The kinds a header or footer holds (T-085a: never the collection blocks). */
export const HEADER_FOOTER_BLOCK_TYPES: ReadonlySet<string> = new Set(["heading", "text", "links"]);

/** The blocks a header or footer may hold. */
export type HeaderFooterBlock = Extract<PageBlock, { readonly type: "heading" | "text" | "links" }>;

/** A dated notice above the header (T-088b, D-168). */
export interface SiteNotice {
  readonly text: string;
  /** When it starts showing: a UTC instant as `toISOString` writes it. */
  readonly startsAt: string;
  /** When it stops showing (not shown at this instant), after `startsAt`. */
  readonly endsAt: string;
}

/**
 * A header or footer built in the page builder (T-131p, D-514): its layout
 * holds the header's own widgets (the logo and site name, a menu, a search
 * box) and the plain ones (headings, text, links, formatted text, buttons,
 * spacers, dividers, icon lists), never collection blocks, pictures or
 * forms. Its `blocks` are then empty.
 */
export const HEADER_FOOTER_WIDGET_TYPES: ReadonlySet<string> = new Set([
  "heading",
  "text",
  "links",
  "richtext",
  "button",
  "spacer",
  "divider",
  "icons",
  "logo",
  "menu",
  "sitesearch",
]);
/** At most this many sections in a header or footer's layout. */
export const MAX_HEADER_FOOTER_SECTIONS = 4;
export const MAX_SITE_SEARCH_LABEL = 60;

/**
 * The header's picture (T-206b, D-1041): a band above, behind or below the
 * rest of the header, on every page. `header.picture`; left out, it is what
 * every site had before: today's falling icons above the header, 160 pixels
 * high and 96 on a phone.
 */
export const HEADER_PICTURE_KINDS = Object.freeze(["icons", "image", "color", "none"] as const);
export const HEADER_PICTURE_PLACES = Object.freeze(["above", "behind", "below"] as const);
/** As wide as the screen, or as the page's content. */
export const HEADER_PICTURE_WIDTHS = Object.freeze(["screen", "page"] as const);
/** The theme's colors a plain band can have: those the theme uses for areas, so it follows the theme. */
export const HEADER_PICTURE_COLORS = Object.freeze([
  "accent",
  "highlight",
  "surface",
  "border",
  "headerBackground",
  "footerBackground",
] as const);
/** How high it can be, in pixels, and how high it is on a computer and a phone when nobody says. */
export const HEADER_PICTURE_HEIGHTS = Object.freeze({ min: 40, max: 480, usual: 160, phone: 96 });
export const MAX_HEADER_PICTURE_DESCRIPTION = 250;

export interface HeaderPicture {
  readonly kind: (typeof HEADER_PICTURE_KINDS)[number];
  /** One of the site's own images, for the kind `image`. */
  readonly mediaId?: string;
  /** Or a record's own picture (S-2950): shown only while the record is public on the site. */
  readonly recordId?: string;
  /** What the image shows; left out when it is only decoration (`decorative`). */
  readonly description?: string;
  readonly decorative?: true;
  /** For the kind `color`. */
  readonly color?: (typeof HEADER_PICTURE_COLORS)[number];
  readonly height?: number;
  readonly phoneHeight?: number;
  /** Left out: `screen`. */
  readonly width?: (typeof HEADER_PICTURE_WIDTHS)[number];
  /** Left out: `above`. */
  readonly place?: (typeof HEADER_PICTURE_PLACES)[number];
}

function checkHeaderPicture(
  value: unknown,
  issues: Issue[],
  key: "picture" | "homePicture",
): HeaderPicture | undefined {
  if (value === undefined || value === null) return undefined;
  const path = ["header", key];
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A header's picture is { kind, … }."));
    return undefined;
  }
  const before = issues.length;
  const kind = HEADER_PICTURE_KINDS.find((k) => k === value.kind);
  if (kind === undefined) {
    issues.push(
      issue(
        [...path, "kind"],
        "invalid_kind",
        `A header's picture is one of: ${HEADER_PICTURE_KINDS.join(", ")}.`,
      ),
    );
    return undefined;
  }
  const own =
    kind === "image"
      ? ["mediaId", "recordId", "description", "decorative"]
      : kind === "color"
        ? ["color"]
        : [];
  const shape = kind === "none" ? [] : ["height", "phoneHeight", "width", "place"];
  onlyKeys(value, ["kind", ...own, ...shape], path, issues);
  /** A setting that is one of a few words, or left out. */
  const oneOf = <T extends string>(key: string, words: readonly T[]): T | undefined => {
    if (value[key] === undefined) return undefined;
    const found = words.find((w) => w === value[key]);
    if (found === undefined)
      issues.push(issue([...path, key], "invalid_value", `Choose one of: ${words.join(", ")}.`));
    return found;
  };
  const size = (key: string): number | undefined => {
    const n = value[key];
    if (n === undefined) return undefined;
    const { min, max } = HEADER_PICTURE_HEIGHTS;
    if (typeof n === "number" && Number.isInteger(n) && n >= min && n <= max) return n;
    issues.push(
      issue(
        [...path, key],
        "invalid_height",
        `A height is a whole number of pixels from ${String(min)} to ${String(max)}.`,
      ),
    );
    return undefined;
  };
  const height = size("height");
  const phoneHeight = size("phoneHeight");
  const width = oneOf("width", HEADER_PICTURE_WIDTHS);
  const place = oneOf("place", HEADER_PICTURE_PLACES);
  const color = oneOf("color", HEADER_PICTURE_COLORS);
  if (kind === "color" && value.color === undefined)
    issues.push(issue([...path, "color"], "missing", "Choose the band's color."));
  let description: string | undefined;
  if (kind === "image") {
    const id = value.recordId ?? value.mediaId;
    if (!isRecordId(id) || (value.recordId !== undefined && value.mediaId !== undefined))
      issues.push(
        issue(
          [...path, "mediaId"],
          "invalid_media",
          "Choose one of the site's images, or a record's picture.",
        ),
      );
    if (value.decorative !== undefined && value.decorative !== true)
      issues.push(
        issue([...path, "decorative"], "invalid_value", "Decorative is true, or left out."),
      );
    if (value.decorative === true) {
      if (value.description !== undefined)
        issues.push(
          issue(
            [...path, "description"],
            "described_decoration",
            "A picture that is only decoration has no description.",
          ),
        );
    } else {
      description = checkPlainText(
        value.description ?? "",
        MAX_HEADER_PICTURE_DESCRIPTION,
        [...path, "description"],
        issues,
        "The picture's description, for people who can't see it,",
      );
    }
  }
  if (issues.length > before) return undefined;
  return Object.freeze({
    kind,
    ...(kind !== "image"
      ? {}
      : value.recordId === undefined
        ? { mediaId: value.mediaId as string }
        : { recordId: value.recordId as string }),
    ...(description === undefined ? {} : { description }),
    ...(value.decorative === true ? { decorative: true as const } : {}),
    ...(color === undefined ? {} : { color }),
    ...(height === undefined ? {} : { height }),
    ...(phoneHeight === undefined ? {} : { phoneHeight }),
    ...(width === undefined ? {} : { width }),
    ...(place === undefined ? {} : { place }),
  });
}

/** The header's own widgets (T-131p). */
export type HeaderWidgetBlock =
  /** The site's logo (when it has one) and name, linking home. */
  | { readonly type: "logo" }
  /** One of the site's menus: the main menu (with the phone's Menu button) or the footer's. */
  | { readonly type: "menu"; readonly menu: "main" | "footer" }
  /** A search box for the whole site. */
  | { readonly type: "sitesearch"; readonly label?: string };

/** What a built header or footer's widgets are. */
export type HeaderFooterWidget =
  | HeaderFooterBlock
  | Extract<PageBlock, { readonly type: "richtext" }>
  | Extract<BuilderBlock, { readonly type: "button" | "spacer" | "divider" | "icons" }>
  | HeaderWidgetBlock;

/** One header or footer widget's settings as a block, checked (the layout check's block check). */
export function checkHeaderFooterWidget(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): PageBlock | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A widget is { type, … }."));
    return undefined;
  }
  if (typeof value.type !== "string" || !HEADER_FOOTER_WIDGET_TYPES.has(value.type)) {
    issues.push(
      issue(
        [...path, "type"],
        "not_here",
        "A header or footer holds the logo, a menu, a search box, headings, text, links, buttons, spacers, dividers and icon lists; pictures, forms and collection blocks go on pages.",
      ),
    );
    return undefined;
  }
  switch (value.type) {
    case "logo":
      onlyKeys(value, ["type"], path, issues);
      return Object.freeze({ type: "logo" }) as unknown as PageBlock;
    case "menu": {
      onlyKeys(value, ["type", "menu"], path, issues);
      if (value.menu !== "main" && value.menu !== "footer") {
        issues.push(
          issue([...path, "menu"], "invalid_menu", "A menu is the main menu or the footer's."),
        );
        return undefined;
      }
      return Object.freeze({ type: "menu", menu: value.menu }) as unknown as PageBlock;
    }
    case "sitesearch": {
      onlyKeys(value, ["type", "label"], path, issues);
      if (value.label === undefined)
        return Object.freeze({ type: "sitesearch" }) as unknown as PageBlock;
      const label = checkPlainText(
        value.label,
        MAX_SITE_SEARCH_LABEL,
        [...path, "label"],
        issues,
        "A search box's label",
      );
      return label === undefined
        ? undefined
        : (Object.freeze({ type: "sitesearch", label }) as unknown as PageBlock);
    }
    default:
      return checkBlock(value, path, issues);
  }
}

/** A built header's or footer's widgets as blocks, in reading order. */
export function headerFooterWidgets(layout: PageLayout): readonly HeaderFooterWidget[] {
  return layoutWidgets(layout).map(
    (w) => ({ ...w.settings, type: w.widget }) as unknown as HeaderFooterWidget,
  );
}

/** A header's or footer's `blueprint`, checked, or undefined with its problems added at `path`. */
export function checkHeaderFooterBlueprint(
  value: unknown,
  path: (string | number)[],
  part: HeaderFooterPart,
  issues: Issue[],
  /** An exhibit's header, which may also hold its link back to the main site (T-207c). */
  exhibit = false,
): BlueprintPage | undefined {
  const found: Issue[] = [];
  const checked = checkBlueprintPage(value, {
    checkBlock: checkHeaderFooterWidget,
    refuse: (widget) =>
      // Pictures may be in headers (T-206b), not in the footer.
      (part === "footer"
        ? HEADER_FOOTER_ELEMENTS
        : exhibit
          ? EXHIBIT_HEADER_ELEMENTS
          : HEADER_ELEMENTS
      ).has(widget)
        ? undefined
        : widget === "site-link"
          ? "Only an exhibit's header has a link back to the main site."
          : "A header or footer holds the logo, a menu, a search box, headings, text, buttons, lists, social icons, a copyright line, spacers and dividers, and a header pictures, slides, icons, boxes, opening hours and notices too; forms and collection widgets go on pages.",
  });
  if (!checked.ok) found.push(...checked.issues);
  else {
    if (checked.value.elements.length > MAX_HEADER_FOOTER_SECTIONS) {
      found.push(
        issue(
          ["elements"],
          "too_many_sections",
          `A ${part} holds at most ${String(MAX_HEADER_FOOTER_SECTIONS)} sections.`,
        ),
      );
    }
    for (const b of elementBlocks(checked.value.elements)) {
      // A header's pictures are an element's own, or in its list of slides or
      // logos; one behind an element (`background`, `_background` …) is refused.
      const picture = b.block.type === "image" || b.block.type === "media";
      const setting = b.path[b.path.lastIndexOf("settings") + 1];
      const own = ["image", "slides", "gallery", "logos"].includes(String(setting));
      if (picture && !(part === "header" && own)) {
        found.push(
          issue(["elements", ...b.path], "not_here", `A ${part} can't have a background picture.`),
        );
      }
    }
  }
  issues.push(...found.map((i) => ({ ...i, path: [...path, ...i.path] })));
  return checked.ok && found.length === 0 ? checked.value : undefined;
}

export type SiteHeaderFooter = Readonly<
  Record<
    HeaderFooterPart,
    {
      readonly blocks: readonly HeaderFooterBlock[];
      readonly layout?: PageLayout;
      /** Built with Blueprint's editor (T-199d, D-634), in place of `layout`. */
      readonly blueprint?: BlueprintPage;
      /** The header's picture (T-206b); the footer never has one. */
      readonly picture?: HeaderPicture;
      /**
       * The picture on the home page, or an exhibit's main page, in place of
       * `picture` (T-209a, D-1092): a tall one there, say, and a slim header
       * elsewhere. Left out, that page has the header every page has.
       */
      readonly homePicture?: HeaderPicture;
      /** The menu stays at the top of the screen as visitors scroll (T-209a); left out, it scrolls away. */
      readonly sticky?: true;
    }
  >
> & {
  /** The notice above the header, if any (T-088b). */
  readonly notice?: SiteNotice;
  /** The item page's tab labels, if the site renamed them (S-213, D-305). */
  readonly itemTabs?: ItemTabLabels;
  /** How the site arranged the pages Oculus draws (T-205f, page-parts.ts). */
  readonly pageParts?: PageParts;
};

/**
 * The item page's two tab labels as a site renames them (S-213, D-305):
 * plain text of 1 to `MAX_ITEM_TAB_LABEL` characters, drawn escaped. In
 * `about`, `{type}` stands for the item's type in words ("photograph"); a
 * label left out keeps the default ("About this {type}", "Technical
 * details").
 */
export interface ItemTabLabels {
  readonly about?: string;
  readonly details?: string;
}

function checkItemTabs(value: unknown, issues: Issue[]): ItemTabLabels | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isPlainObject(value)) {
    issues.push(issue(["itemTabs"], "not_an_object", "The tab labels are { about, details }."));
    return undefined;
  }
  onlyKeys(value, ["about", "details"], ["itemTabs"], issues);
  const out: { about?: string; details?: string } = {};
  for (const key of ["about", "details"] as const) {
    if (value[key] === undefined) continue;
    const text = checkPlainText(
      value[key],
      MAX_ITEM_TAB_LABEL,
      ["itemTabs", key],
      issues,
      "A tab label",
    );
    if (text !== undefined) out[key] = text;
  }
  return out.about === undefined && out.details === undefined ? undefined : Object.freeze(out);
}

function checkNotice(value: unknown, issues: Issue[]): SiteNotice | undefined {
  if (value === null || value === undefined) return undefined;
  if (!isPlainObject(value)) {
    issues.push(issue(["notice"], "not_an_object", "A notice is { text, startsAt, endsAt }."));
    return undefined;
  }
  onlyKeys(value, ["text", "startsAt", "endsAt"], ["notice"], issues);
  const text = checkPlainText(value.text, MAX_NOTICE_TEXT, ["notice", "text"], issues, "A notice");
  const startsAt = noticeInstant(value.startsAt);
  const endsAt = noticeInstant(value.endsAt);
  for (const [key, found] of [
    ["startsAt", startsAt],
    ["endsAt", endsAt],
  ] as const) {
    if (found === undefined) {
      issues.push(
        issue(
          ["notice", key],
          "invalid_notice_time",
          "A notice's start and end are dates and times, such as 2026-12-24T14:00:00.000Z.",
        ),
      );
    }
  }
  if (
    startsAt !== undefined &&
    endsAt !== undefined &&
    Date.parse(endsAt) <= Date.parse(startsAt)
  ) {
    issues.push(issue(["notice", "endsAt"], "ends_before_start", "A notice ends after it starts."));
    return undefined;
  }
  if (text === undefined || startsAt === undefined || endsAt === undefined) return undefined;
  return Object.freeze({ text, startsAt, endsAt });
}

const LIMITS = {
  // A built header's layout nests sections › columns › boxes › widgets › settings (T-131p).
  maxDepth: 40,
  maxValues: 5_000,
  maxStringLength: 5000,
  maxKeyLength: 40,
  maxTotalChars: 200_000,
};

/**
 * Checks a site's header and footer (untrusted) and returns a frozen copy, or
 * every problem. Never throws. `exhibit`: it is an exhibit's header alone.
 */
export function validateSiteHeaderFooter(
  input: unknown,
  { exhibit = false }: { readonly exhibit?: boolean } = {},
): Validated<SiteHeaderFooter> {
  try {
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    if (!isPlainObject(data)) {
      return {
        ok: false,
        issues: [issue([], "not_an_object", "A site's header and footer are { header, footer }.")],
      };
    }
    const issues: Issue[] = [];
    onlyKeys(data, [...HEADER_FOOTER_PARTS, "notice", "itemTabs", "pageParts"], [], issues);
    const notice = checkNotice(data.notice, issues);
    const itemTabs = checkItemTabs(data.itemTabs, issues);
    const pageParts = checkPageParts(data.pageParts, ["pageParts"], issues, checkBlock);
    const out: Record<HeaderFooterPart, HeaderFooterBlock[]> = { header: [], footer: [] };
    const layouts: Partial<Record<HeaderFooterPart, PageLayout>> = {};
    const blueprints: Partial<Record<HeaderFooterPart, BlueprintPage>> = {};
    let picture: HeaderPicture | undefined;
    let homePicture: HeaderPicture | undefined;
    let sticky = false;
    for (const part of HEADER_FOOTER_PARTS) {
      const value = data[part];
      if (value === undefined) continue;
      if (!isPlainObject(value)) {
        issues.push(issue([part], "not_an_object", `The ${part} is { blocks }.`));
        continue;
      }
      onlyKeys(
        value,
        [
          "blocks",
          ...(exhibit ? [] : ["layout"]),
          "blueprint",
          ...(part === "header" ? ["picture", "homePicture", "sticky"] : []),
        ],
        [part],
        issues,
      );
      if (part === "header") {
        picture = checkHeaderPicture(value.picture, issues, "picture");
        homePicture = checkHeaderPicture(value.homePicture, issues, "homePicture");
        sticky = value.sticky === true;
        if (value.sticky !== undefined && typeof value.sticky !== "boolean") {
          issues.push(
            issue([part, "sticky"], "invalid_value", "A menu that stays in view is true or false."),
          );
        }
      }
      const list = value.blocks ?? [];
      if (value.blueprint !== undefined) {
        if ((Array.isArray(list) && list.length > 0) || value.layout !== undefined) {
          issues.push(
            issue(
              [part, "blueprint"],
              "blocks_with_layout",
              `A ${part} built in the page builder keeps everything in its elements; its blocks list is empty.`,
            ),
          );
        }
        const built = checkHeaderFooterBlueprint(
          value.blueprint,
          [part, "blueprint"],
          part,
          issues,
          exhibit,
        );
        if (built !== undefined) blueprints[part] = built;
        continue;
      }
      if (value.layout !== undefined) {
        // Built in the page builder (T-131p): its widgets are in its layout.
        if (Array.isArray(list) && list.length > 0) {
          issues.push(
            issue(
              [part, "blocks"],
              "blocks_with_layout",
              `A ${part} built in the page builder keeps its widgets in its layout; its blocks list is empty.`,
            ),
          );
        }
        const layout = checkLayout(
          value.layout,
          [part, "layout"],
          issues,
          checkHeaderFooterWidget,
          {
            globals: false,
          },
        );
        if (layout !== undefined && layout.sections.length > MAX_HEADER_FOOTER_SECTIONS) {
          issues.push(
            issue(
              [part, "layout", "sections"],
              "too_many_sections",
              `A ${part} holds at most ${String(MAX_HEADER_FOOTER_SECTIONS)} sections.`,
            ),
          );
        } else if (layout !== undefined) {
          layouts[part] = layout;
        }
        continue;
      }
      if (!Array.isArray(list) || list.length > MAX_HEADER_FOOTER_BLOCKS) {
        issues.push(
          issue(
            [part, "blocks"],
            "invalid_blocks",
            `The ${part} holds a list of at most ${String(MAX_HEADER_FOOTER_BLOCKS)} blocks.`,
          ),
        );
        continue;
      }
      list.forEach((b: unknown, i) => {
        const path = [part, "blocks", i];
        if (
          isPlainObject(b) &&
          typeof b.type === "string" &&
          (PAGE_BLOCK_TYPES as readonly string[]).includes(b.type) &&
          !HEADER_FOOTER_BLOCK_TYPES.has(b.type)
        ) {
          issues.push(
            issue(
              [...path, "type"],
              "not_here",
              b.type === "form"
                ? "A header or footer holds headings, text and links; a form goes on a page."
                : "A header or footer holds headings, text and links; the logo is its picture, and collection blocks go on pages.",
            ),
          );
          return;
        }
        const block = checkBlock(b, path, issues);
        if (
          block !== undefined &&
          (block.type === "heading" || block.type === "text" || block.type === "links")
        ) {
          out[part].push(block);
        }
      });
    }
    if (issues.length > 0) return { ok: false, issues };
    return {
      ok: true,
      value: Object.freeze({
        header: Object.freeze({
          blocks: Object.freeze(out.header),
          ...(layouts.header === undefined ? {} : { layout: layouts.header }),
          ...(blueprints.header === undefined ? {} : { blueprint: blueprints.header }),
          ...(picture === undefined ? {} : { picture }),
          ...(homePicture === undefined ? {} : { homePicture }),
          ...(sticky ? { sticky: true as const } : {}),
        }),
        footer: Object.freeze({
          blocks: Object.freeze(out.footer),
          ...(layouts.footer === undefined ? {} : { layout: layouts.footer }),
          ...(blueprints.footer === undefined ? {} : { blueprint: blueprints.footer }),
        }),
        ...(notice === undefined ? {} : { notice }),
        ...(itemTabs === undefined ? {} : { itemTabs }),
        ...(pageParts === undefined ? {} : { pageParts }),
      }),
    };
  } catch {
    return {
      ok: false,
      issues: [issue([], "unreadable", "This header and footer could not be read as plain data.")],
    };
  }
}

/**
 * A header and footer with the main menu in the header, whatever was sent
 * (T-206a): the standard header draws it by itself, and a built one without
 * it gets it back where the standard one has it. The problem, when a header
 * has no room for it.
 */
export function headerWithMainMenu(value: SiteHeaderFooter): Validated<SiteHeaderFooter> {
  const { header } = value;
  const blueprint = header.blueprint === undefined ? undefined : withMainMenu(header.blueprint);
  const layout = header.layout === undefined ? undefined : layoutWithMainMenu(header.layout);
  if (blueprint === header.blueprint && layout === header.layout) return { ok: true, value };
  const again = validateSiteHeaderFooter({
    ...value,
    header: {
      blocks: [],
      ...(blueprint === undefined ? {} : { blueprint }),
      ...(layout === undefined ? {} : { layout }),
      ...headerSettings(header),
    },
  });
  return again.ok
    ? again
    : {
        ok: false,
        issues: [
          issue(
            ["header"],
            "main_menu_needed",
            "The main menu is always in the header, and there is no room left for it. Take something else out, or put the menu back.",
          ),
        ],
      };
}

/** The site images and the records whose pictures a header shows (T-206b), for the service and the public pages. */
export function headerPictures(value: SiteHeaderFooter): {
  readonly mediaIds: readonly string[];
  readonly recordIds: readonly string[];
} {
  const { picture, homePicture, blueprint } = value.header;
  const blocks = elementBlocks(blueprint?.elements ?? []).map((b) => b.block);
  return {
    mediaIds: [
      ...new Set([
        ...[picture, homePicture].flatMap((p) => (p?.mediaId === undefined ? [] : [p.mediaId])),
        ...blocks.flatMap((b) => (b.type === "media" ? [b.mediaId] : [])),
      ]),
    ],
    recordIds: [
      ...new Set([
        ...[picture, homePicture].flatMap((p) => (p?.recordId === undefined ? [] : [p.recordId])),
        ...blocks.flatMap((b) => (b.type === "image" ? [b.recordId] : [])),
      ]),
    ],
  };
}

/** Every link in the header and footer, with where it is (for the service's checks). */
export function headerFooterLinks(
  value: SiteHeaderFooter,
): readonly { readonly path: readonly (string | number)[]; readonly link: HeaderFooterLink }[] {
  const out: { path: (string | number)[]; link: HeaderFooterLink }[] = [];
  for (const part of HEADER_FOOTER_PARTS) {
    const { layout, blueprint } = value[part];
    if (blueprint !== undefined) {
      for (const { block, path } of elementBlocks(blueprint.elements)) {
        const at = [part, "blueprint", "elements", ...path];
        for (const l of widgetLinks(block as HeaderFooterWidget))
          out.push({ path: at, link: l.link });
      }
      continue;
    }
    if (layout !== undefined) {
      // A built header or footer (T-131p): each widget's links, where they are in its settings.
      const paths = widgetPaths(layout);
      headerFooterWidgets(layout).forEach((widget, w) => {
        const at = [part, "layout", ...(paths[w] ?? []), "settings"];
        for (const { path, link } of widgetLinks(widget)) {
          out.push({ path: [...at, ...path], link });
        }
      });
      continue;
    }
    value[part].blocks.forEach((block, b) => {
      if (block.type !== "links") return;
      block.items.forEach((item, i) => {
        out.push({ path: [part, "blocks", b, "items", i, "link"], link: item.link });
      });
    });
  }
  // The links added to the pages Oculus draws (T-205f).
  for (const [key, entries] of Object.entries(value.pageParts ?? {})) {
    entries.forEach((entry, e) => {
      if (!("block" in entry) || entry.block.type !== "links") return;
      entry.block.items.forEach((item, i) => {
        out.push({
          path: ["pageParts", key, e, "block", "items", i, "link"],
          link: item.link,
        });
      });
    });
  }
  return out;
}

type HeaderFooterLink = Extract<HeaderFooterBlock, { type: "links" }>["items"][number]["link"];

/** A built header or footer widget's links, each with where it is in the widget's settings. */
function widgetLinks(
  widget: HeaderFooterWidget,
): readonly { readonly path: readonly (string | number)[]; readonly link: HeaderFooterLink }[] {
  switch (widget.type) {
    case "links":
      return widget.items.map((item, i) => ({ path: ["items", i, "link"], link: item.link }));
    case "button":
      return builderBlockLinks(widget).map((l) => ({ path: ["link"], link: l.link }));
    case "richtext":
      return richTextLinks(widget.content).map((l) => ({
        path: ["content"],
        link: l.link,
      }));
    default:
      return [];
  }
}
