/**
 * The accessibility check run when a site's design is published (T-083,
 * D-027, D-162). It looks at the whole design as it will be live (menus,
 * pages, header and footer, and the logo's text description) and reports
 * findings of two kinds:
 *
 * - **serious**: the site would break WCAG 2.1 AA and publishing is
 *   refused until it is fixed: an image (or the logo) whose text
 *   description says nothing (a file name, a camera number, "image"), a
 *   link whose label has no letter or digit for a screen reader to read;
 * - **minor**: likely problems that can't be confirmed automatically; the
 *   editor sees them and may publish anyway: vague link text ("click
 *   here"), one label for two different links, a link to an address that
 *   can't work for visitors or isn't secure, a skipped heading level, a
 *   heading with nothing to read, a caption that repeats the description,
 *   long text in capitals, two pages with the same title.
 *
 * Not about accessibility but checked at the same moment (T-102, D-213): a
 * legal page (D-170) that still holds the approved starter wording's
 * `[placeholders]` is serious; other bracketed text on one is a warning.
 *
 * So are the blanks a new site starts with (S-3740): any still on a page or
 * in the header or footer is a warning, and publishing can go on.
 *
 * What the stored parts' own checks already guarantee is not repeated
 * here: colour contrast (checked whenever a theme or a site's colours are
 * saved or published, D-135), a description on every image and the logo
 * (required), a label on every link (required), and 44 × 44 px targets
 * (the public stylesheet's job, not anything an editor types).
 *
 * Pure and total: never throws, never reads anything but its input.
 */
import { PART_GROUNDS, checkElementsAccessibility } from "./blueprint/accessibility.js";
import { elementBlocks } from "./blueprint/blocks.js";
import { hiddenElements } from "./blueprint/walk.js";
import type { BlueprintPage } from "./blueprint/types.js";
import type { SiteHeaderFooter } from "./site-header-footer.js";
import {
  everyMenu,
  type MenuName,
  type SiteMenuEntry,
  type SiteMenuLink,
  type SiteMenus,
} from "./site-menus.js";
import { legalPlaceholdersLeft } from "./legal-starters.js";
import { blanksInBlocks, blanksInElements } from "./starter-blanks.js";
import { legalPageAt } from "./site-page-parts.js";
export { LEGAL_STARTER_PLACEHOLDERS, legalPlaceholdersLeft } from "./legal-starters.js";
import { pageBlocks, type SitePageBlock, type SitePages } from "./site-pages.js";
import { layoutWidgets, widgetPaths } from "./builder-layout.js";
import { checkLayoutAccessibility } from "./builder-accessibility.js";
import { richTextLinks } from "./rich-text.js";
import { builderBlockLinks, builderBlockPictures } from "./builder-blocks.js";
import { headerFooterWidgets } from "./site-header-footer.js";
import type { ThemeColorRole } from "./themes.js";

export type AccessibilitySeverity = "serious" | "minor";

export interface AccessibilityFinding {
  readonly severity: AccessibilitySeverity;
  /** A stable code such as `image_description_unhelpful`. */
  readonly code: string;
  /** Where it is, with list positions, e.g. `["pages", 0, "blocks", 2, "description"]`. */
  readonly path: readonly (string | number)[];
  /**
   * The same place named so it survives reordering where it can (a page
   * by its ID), for confirming a warning: e.g. `pages/<id>/blocks/2`.
   */
  readonly key: string;
  /** Plain English, naming the place. */
  readonly message: string;
}

/** The design as it will be live. */
export interface DesignForAccessibility {
  readonly menus: SiteMenus;
  readonly pages: SitePages;
  readonly headerFooter: SiteHeaderFooter;
  /** The live logo's text description, when the site has a logo. */
  readonly logoDescription?: string;
  /**
   * What builder pages are drawn with (T-131e): the site's effective
   * colours and body text size; left out, their own choices aren't checked.
   */
  readonly theme?: {
    readonly colors: Readonly<Record<ThemeColorRole, string>>;
    readonly baseSize: number;
  };
  /** By page ID, the colours of those in an exhibit with its own (T-207h). */
  readonly pageColors?: ReadonlyMap<string, Readonly<Record<ThemeColorRole, string>>>;
  /** Whether the site has Advanced design on (T-131f): builder findings are then warnings. */
  readonly advancedDesign?: boolean;
  /**
   * Of `pages`, those with a title another of the site's pages has, when
   * `pages` is only some of the site's (T-208a).
   */
  readonly takenTitles?: ReadonlySet<string>;
}

/** Lower case, letters and digits only, single spaces. */
function plain(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const READABLE = /[\p{L}\p{N}]/u;

/** Descriptions that describe nothing. */
const EMPTY_DESCRIPTIONS: ReadonlySet<string> = new Set([
  "alt",
  "alt text",
  "alternative text",
  "banner",
  "blank",
  "decorative",
  "description",
  "graphic",
  "icon",
  "image",
  "image of",
  "img",
  "logo",
  "n a",
  "na",
  "no description",
  "none",
  "photo",
  "photo of",
  "photograph",
  "pic",
  "picture",
  "picture of",
  "placeholder",
  "scan",
  "spacer",
  "tbd",
  "test",
  "todo",
  "untitled",
]);

const FILE_NAME = /^\S+\.(?:jpe?g|jpe|png|gif|webp|tiff?|heic|heif|bmp|svg|jp2|jpx|avif)$/iu;
/** A camera's or scanner's own name for a file, and nothing else: `IMG_1234`, `PXL_20240101_120000`. */
const CAMERA_NAME = /^(?:img|dsc|dscn|dscf|pxl|scan|screenshot)[\s_-]*\d[\d\s_-]*$/iu;

/** Why a text description says nothing, or `undefined` when it may be fine. */
function unhelpfulDescription(description: string): string | undefined {
  const text = description.trim();
  if (!READABLE.test(text)) return "has no words in it";
  if (FILE_NAME.test(text) || CAMERA_NAME.test(text)) return "is a file name";
  if (EMPTY_DESCRIPTIONS.has(plain(text))) return `only says "${text}"`;
  return undefined;
}

/** Link text that says nothing about where it goes (WCAG 2.4.4). */
const VAGUE_LABELS: ReadonlySet<string> = new Set([
  "click",
  "click here",
  "continue",
  "details",
  "go",
  "here",
  "info",
  "learn more",
  "link",
  "more",
  "more info",
  "more information",
  "read more",
  "see more",
  "this",
  "this link",
]);

const TEST_HOSTS = /(?:^|\.)(?:localhost|local|test|example|invalid|internal|lan|home\.arpa)$/u;
const EXAMPLE_HOSTS = /(?:^|\.)example\.(?:com|net|org)$/u;

/** Whether an IPv4 or IPv6 literal host can't be reached by visitors. */
function privateAddress(host: string): boolean {
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1).toLowerCase();
    return v6 === "::1" || v6 === "::" || /^f[cd]/u.test(v6) || /^fe[89ab]/u.test(v6);
  }
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/u.test(p))) return false;
  const [a, b] = parts.map(Number) as [number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** A comparable form of where a link goes. */
function destination(link: SiteMenuLink): string {
  switch (link.type) {
    case "home":
      return "home";
    case "record":
      return `record:${link.recordId.toLowerCase()}`;
    case "page":
      return `page:${link.pageId.toLowerCase()}`;
    case "search":
      return `search:${plain(link.query)}`;
    case "url":
      return `url:${link.url}`;
    case "standard":
      return `standard:${link.page}`;
  }
}

class Findings {
  readonly list: AccessibilityFinding[] = [];

  add(
    severity: AccessibilitySeverity,
    code: string,
    path: readonly (string | number)[],
    key: string,
    message: string,
  ): void {
    this.list.push(Object.freeze({ severity, code, path: Object.freeze([...path]), key, message }));
  }
}

/** Checks a list of links (a menu or a links block). */
function checkLinks(
  out: Findings,
  items: readonly SiteMenuEntry[],
  path: readonly (string | number)[],
  key: string,
  where: string,
  /** Each item's own index in its list, when `items` leaves some of the list out (a menu's headings). */
  indexes?: readonly number[],
): void {
  const seen = new Map<string, string>();
  items.forEach((item, n) => {
    const i = indexes?.[n] ?? n;
    const at = [...path, i];
    const atKey = `${key}/${String(i)}`;
    const name = `${where}, link ${String(i + 1)} ("${item.label}")`;
    const label = plain(item.label);
    if (!READABLE.test(item.label)) {
      out.add(
        "serious",
        "link_no_name",
        [...at, "label"],
        atKey,
        `${name}: the label has no letters or numbers, so a screen reader has nothing to say for it. Give it words that say where it goes.`,
      );
    } else if (VAGUE_LABELS.has(label)) {
      out.add(
        "minor",
        "link_text_vague",
        [...at, "label"],
        atKey,
        `${name}: the label doesn't say where the link goes, and people using screen readers often hear links out of context. Consider naming the place.`,
      );
    }
    if (READABLE.test(item.label)) {
      const to = destination(item.link);
      const before = seen.get(label);
      if (before === undefined) seen.set(label, to);
      else if (before !== to) {
        out.add(
          "minor",
          "link_labels_clash",
          [...at, "label"],
          atKey,
          `${name}: another link here has the same label but goes somewhere else. Give each a label of its own.`,
        );
      }
    }
    if (item.link.type === "url") {
      let url: URL | undefined;
      try {
        url = new URL(item.link.url);
      } catch {
        url = undefined;
      }
      const host = url?.hostname.toLowerCase().replace(/\.$/u, "") ?? "";
      if (
        url === undefined ||
        host === "" ||
        TEST_HOSTS.test(host) ||
        EXAMPLE_HOSTS.test(host) ||
        privateAddress(host)
      ) {
        out.add(
          "minor",
          "link_may_be_broken",
          [...at, "link", "url"],
          atKey,
          `${name}: the address points at a test or private-network address, which visitors can't reach.`,
        );
      } else if (url.protocol === "http:") {
        out.add(
          "minor",
          "link_not_secure",
          [...at, "link", "url"],
          atKey,
          `${name}: the address starts with http:, not https:. Many browsers warn visitors before opening it; use the https: address if the site has one.`,
        );
      }
    }
  });
}

const CAPITALS_MIN_LETTERS = 20;

/** Checks the blocks of a page, a header or a footer. */
function checkBlocks(
  out: Findings,
  // A placed global block (T-088f1) has nothing of its own to check: its
  // blocks are checked once, with the global blocks below.
  blocks: readonly SitePageBlock[],
  path: readonly (string | number)[],
  key: string,
  where: string,
  headingsFromTwo: boolean,
  // A builder page's widgets (T-131e): each one's own place and key, and its name.
  places?: readonly { readonly path: readonly (string | number)[]; readonly key: string }[],
): void {
  let sawLevelTwo = false;
  blocks.forEach((block, i) => {
    const place = places?.[i];
    const at = place === undefined ? [...path, i] : [...place.path];
    const atKey = place === undefined ? `${key}/${String(i)}` : place.key;
    const name = `${where}, ${place === undefined ? "block" : "widget"} ${String(i + 1)}`;
    switch (block.type) {
      case "heading": {
        if (!READABLE.test(block.text)) {
          out.add(
            "minor",
            "heading_not_descriptive",
            [...at, "text"],
            atKey,
            `${name}: the heading has no letters or numbers, so it says nothing to people who move through the page by headings.`,
          );
        }
        if (block.level === 2) sawLevelTwo = true;
        else if (headingsFromTwo && !sawLevelTwo) {
          out.add(
            "minor",
            "heading_skipped",
            [...at, "level"],
            atKey,
            `${name}: a smaller heading comes before any main heading on the page, so the page's outline skips a level. Make it a main heading, or put one before it.`,
          );
          sawLevelTwo = true;
        }
        return;
      }
      case "text": {
        block.paragraphs.forEach((paragraph, p) => {
          const letters = paragraph.match(/\p{L}/gu) ?? [];
          if (
            letters.length >= CAPITALS_MIN_LETTERS &&
            paragraph === paragraph.toUpperCase() &&
            paragraph !== paragraph.toLowerCase()
          ) {
            out.add(
              "minor",
              "text_all_capitals",
              [...at, "paragraphs", p],
              `${atKey}/${String(p)}`,
              `${name}, paragraph ${String(p + 1)}: long text in capitals is harder to read, and some screen readers spell it out letter by letter.`,
            );
          }
        });
        return;
      }
      // One of the site's own pictures only warns: pages were published with
      // some before they were checked (S-1899).
      case "media":
      case "image": {
        const why = unhelpfulDescription(block.description);
        if (why !== undefined) {
          out.add(
            block.type === "media" ? "minor" : "serious",
            "image_description_unhelpful",
            [...at, "description"],
            atKey,
            `${name}: the image's text description ${why}. Say what the picture shows for people who can't see it.`,
          );
        } else if (
          block.caption !== undefined &&
          plain(block.caption) !== "" &&
          plain(block.caption) === plain(block.description)
        ) {
          out.add(
            "minor",
            "image_caption_repeats",
            [...at, "caption"],
            atKey,
            `${name}: the caption repeats the text description, so screen readers read it twice. Let the description say what the picture shows and the caption add to it.`,
          );
        }
        return;
      }
      case "links":
        checkLinks(out, block.items, [...at, "items"], atKey, name);
        return;
      case "richtext":
        // Formatted text's links (T-131o): checked as a links block's, by their words.
        checkLinks(
          out,
          richTextLinks(block.content).map((l) => ({ label: l.text.trim(), link: l.link })),
          [...at, "content"],
          atKey,
          name,
        );
        return;
      case "button":
        checkLinks(out, builderBlockLinks(block), at, atKey, name);
        return;
      case "hero":
      case "gallery": {
        // A picture's description, as an image block's (T-131n).
        const pictures = builderBlockPictures(block);
        pictures.forEach((picture, p) => {
          const why = unhelpfulDescription(picture.description);
          if (why === undefined) return;
          const where = block.type === "hero" ? ["picture"] : ["items", p];
          out.add(
            "serious",
            "image_description_unhelpful",
            [...at, ...where, "description"],
            `${atKey}/${String(p)}`,
            `${name}: a picture's text description ${why}. Say what the picture shows for people who can't see it.`,
          );
        });
        if (block.type === "hero" && block.button !== undefined) {
          checkLinks(out, [block.button], [...at, "button"], `${atKey}/button`, name);
        }
        return;
      }
      case "video":
        if (block.transcript === undefined) {
          out.add(
            "minor",
            "video_no_transcript",
            [...at, "transcript"],
            atKey,
            `${name}: the video has no link to its captions or a transcript. People who can't hear it, or can't play it, need one.`,
          );
        }
        return;
    }
  });
}

/**
 * A legal page's words still in `[square brackets]` (T-102, D-213): the
 * approved starter wording's own placeholders are serious (LEGAL_PAGES.md:
 * the page must not be publishable while any remain); any other bracketed
 * text there is a warning, since it may be one edited only in part.
 */
function checkLegalPlaceholders(
  out: Findings,
  page: SitePages["pages"][number],
  i: number,
  where: string,
): void {
  const left = legalPlaceholdersLeft(page);
  const places = [...new Set(left.map((p) => p.block))];
  for (const place of places) {
    const here = left.filter((p) => p.block === place);
    const path = place === "title" ? ["pages", i, "title"] : ["pages", i, "blocks", place];
    const key =
      place === "title" ? `pages/${page.id}/title` : `pages/${page.id}/blocks/${String(place)}`;
    const what = place === "title" ? "its title" : `block ${String(place + 1)}`;
    const starter = here.filter((p) => p.starter).map((p) => p.text);
    const other = here.filter((p) => !p.starter).map((p) => p.text);
    if (starter.length > 0) {
      out.add(
        "serious",
        "legal_placeholder_left",
        path,
        key,
        `${where} (${page.address}), ${what}: the starter wording's ${starter.join(", ")} ${starter.length === 1 ? "is" : "are"} still there. Fill in or remove every word in square brackets before publishing.`,
      );
    }
    if (other.length > 0) {
      out.add(
        "minor",
        "legal_brackets_left",
        path,
        key,
        `${where} (${page.address}), ${what}: ${other.join(", ")} ${other.length === 1 ? "is" : "are"} in square brackets. Check ${other.length === 1 ? "it isn't" : "they aren't"} wording from the starter still to fill in.`,
      );
    }
  }
}

/** The blanks a new site starts with that are still there (S-3740). */
function checkBlanks(
  out: Findings,
  blanks: readonly string[],
  path: (string | number)[],
  key: string,
  where: string,
): void {
  if (blanks.length === 0) return;
  out.add(
    "minor",
    "blank_left",
    path,
    key,
    `${where} still has ${blanks.length === 1 ? "a blank" : "blanks"} to fill in, and visitors will see ${blanks.length === 1 ? "it" : "them"}: ${blanks.join(", ")}`,
  );
}

/**
 * A page of Blueprint's editor (T-199d): what it shows, as blocks. A picture
 * marked as decoration, or behind an element, needs no description.
 */
function checkElements(
  out: Findings,
  blueprint: BlueprintPage,
  path: (string | number)[],
  key: string,
  where: string,
  isPage: boolean,
  design: DesignForAccessibility,
  part?: "header" | "footer",
): void {
  if (design.theme !== undefined) {
    const { colors, baseSize } = design.theme;
    for (const f of checkElementsAccessibility({
      elements: blueprint.elements,
      colors,
      baseSize,
      ...(part === undefined ? {} : { ground: PART_GROUNDS[part] }),
    })) {
      // Advanced design (T-199f): the lock is off, so these are warnings.
      out.add(
        design.advancedDesign === true ? "minor" : f.severity,
        f.code,
        [...path, "elements", ...f.path],
        `${key}/${f.elementId}/${f.what.replaceAll(" ", "-")}`,
        `${where}, ${f.message}`,
      );
    }
  }
  // What is hidden on the live site is checked when it is shown there.
  const hidden = hiddenElements(blueprint.elements);
  const shown = elementBlocks(blueprint.elements).filter(
    (b) => b.decoration !== true && !hidden.has(b.elementId),
  );
  checkBlocks(
    out,
    shown.map((b) => b.block),
    path,
    key,
    where,
    isPage,
    shown.map((b) => ({
      path: [...path, "elements", ...b.path],
      key: `${key}/${b.elementId}`,
    })),
  );
}

/**
 * Checks the design as it will be live. Serious findings come first, in
 * the order of the design; both kinds are frozen.
 */
export function checkDesignAccessibility(
  design: DesignForAccessibility,
): readonly AccessibilityFinding[] {
  const out = new Findings();
  if (design.logoDescription !== undefined) {
    const why = unhelpfulDescription(design.logoDescription);
    if (why !== undefined) {
      out.add(
        "serious",
        "image_description_unhelpful",
        ["logo", "description"],
        "logo",
        `The logo's text description ${why}. Give the name it shows (usually the organization's or the site's name).`,
      );
    }
  }
  const menuNames = { main: "Main menu", footer: "Footer menu" } as const;
  for (const { path, name: called, items } of everyMenu(design.menus)) {
    const name = path.join("/");
    const where = called === undefined ? menuNames[name as MenuName] : `Menu "${called}"`;
    // The menu's own links, then each drop-down's (T-131v); a heading needs words too.
    const linked = items.flatMap((item, i) =>
      item.link === undefined ? [] : [{ i, item: { label: item.label, link: item.link } }],
    );
    checkLinks(
      out,
      linked.map((l) => l.item),
      ["menus", ...path],
      `menus/${name}`,
      where,
      linked.map((l) => l.i),
    );
    items.forEach((item, i) => {
      if (item.children === undefined) return;
      if (item.link === undefined && !READABLE.test(item.label)) {
        out.add(
          "serious",
          "link_no_name",
          ["menus", ...path, i, "label"],
          `menus/${name}/${String(i)}`,
          `${where}, drop-down ${String(i + 1)}: its heading has no letters or numbers, so a screen reader has nothing to say for it.`,
        );
      }
      checkLinks(
        out,
        item.children,
        ["menus", ...path, i, "children"],
        `menus/${name}/${String(i)}/children`,
        `${where}, drop-down "${item.label}"`,
      );
    });
  }
  const titles = new Map<string, string>();
  design.pages.pages.forEach((page, i) => {
    const own = design.pageColors?.get(page.id);
    const theme =
      design.theme === undefined || own === undefined
        ? design.theme
        : { ...design.theme, colors: own };
    const where = `Page "${page.title}"`;
    const title = plain(page.title);
    const before = titles.get(title);
    if (before === undefined) titles.set(title, page.id);
    if (before !== undefined || design.takenTitles?.has(page.id) === true) {
      out.add(
        "minor",
        "page_title_duplicate",
        ["pages", i, "title"],
        `pages/${page.id}/title`,
        `${where} (${page.address}): another page has the same title. Each page's title is the first thing a screen reader says and what a browser tab shows; give it one of its own.`,
      );
    }
    if (page.blueprint !== undefined) {
      checkElements(
        out,
        page.blueprint,
        ["pages", i, "blueprint"],
        `pages/${page.id}/blueprint`,
        where,
        true,
        theme === undefined ? design : { ...design, theme },
      );
    } else if (page.layout === undefined) {
      checkBlocks(out, page.blocks, ["pages", i, "blocks"], `pages/${page.id}/blocks`, where, true);
    } else {
      // A builder page (T-131e): its widgets in reading order, as blocks.
      const layout = page.layout;
      const widgets = layoutWidgets(layout);
      const places = widgetPaths(layout).map((p, w) => ({
        path: ["pages", i, "layout", ...p, "settings"],
        key: `pages/${page.id}/layout/${widgets[w]?.id ?? String(w)}`,
      }));
      checkBlocks(
        out,
        pageBlocks(page),
        ["pages", i, "layout"],
        `pages/${page.id}/layout`,
        where,
        true,
        places,
      );
      if (theme !== undefined) {
        for (const f of checkLayoutAccessibility({
          layout,
          colors: theme.colors,
          baseSize: theme.baseSize,
          advancedDesign: design.advancedDesign === true,
          path: ["pages", i, "layout"],
          key: `pages/${page.id}/layout`,
          where,
        })) {
          out.add(f.severity, f.code, f.path, f.key, f.message);
        }
      }
    }
    checkLegalPlaceholders(out, page, i, where);
    if (legalPageAt(page.address) === undefined) {
      checkBlanks(
        out,
        page.blueprint === undefined
          ? blanksInBlocks(pageBlocks(page))
          : blanksInElements(page.blueprint),
        ["pages", i],
        `pages/${page.id}/blanks`,
        `${where} (${page.address})`,
      );
    }
  });
  // The global blocks (T-088f1, D-172): shown on every page that places
  // them, or as a page's popup (T-088g), so checked like a page's blocks
  // (merge train, 2026-11-30: they were left out).
  (design.pages.globals ?? []).forEach((global, i) => {
    checkBlocks(
      out,
      global.blocks,
      ["pages", "globals", i, "blocks"],
      `globals/${global.id}/blocks`,
      `Global block "${global.name}"`,
      false,
    );
  });
  const hfNames = { header: "Header", footer: "Footer" } as const;
  for (const part of ["header", "footer"] as const) {
    const { layout: built, blueprint, blocks } = design.headerFooter[part];
    checkBlanks(
      out,
      blueprint !== undefined
        ? blanksInElements(blueprint)
        : blanksInBlocks(
            built === undefined
              ? blocks
              : (headerFooterWidgets(built) as unknown as readonly SitePageBlock[]),
          ),
      ["headerFooter", part],
      `headerFooter/${part}/blanks`,
      hfNames[part],
    );
    if (blueprint !== undefined) {
      checkElements(
        out,
        blueprint,
        ["headerFooter", part, "blueprint"],
        `headerFooter/${part}/blueprint`,
        hfNames[part],
        false,
        design,
        part,
      );
      continue;
    }
    if (built === undefined) {
      checkBlocks(
        out,
        design.headerFooter[part].blocks,
        ["headerFooter", part, "blocks"],
        `headerFooter/${part}/blocks`,
        hfNames[part],
        false,
      );
      continue;
    }
    // A header or footer built in the page builder (T-131p): its widgets as blocks.
    const widgets = layoutWidgets(built);
    checkBlocks(
      out,
      headerFooterWidgets(built) as unknown as readonly SitePageBlock[],
      ["headerFooter", part, "layout"],
      `headerFooter/${part}/layout`,
      hfNames[part],
      false,
      widgetPaths(built).map((p, w) => ({
        path: ["headerFooter", part, "layout", ...p, "settings"],
        key: `headerFooter/${part}/layout/${widgets[w]?.id ?? String(w)}`,
      })),
    );
    // Its colours and sizes, as a page's are (T-131t review), on the header's or footer's own ground.
    if (design.theme !== undefined) {
      for (const f of checkLayoutAccessibility({
        layout: built,
        colors: design.theme.colors,
        baseSize: design.theme.baseSize,
        advancedDesign: design.advancedDesign === true,
        path: ["headerFooter", part, "layout"],
        key: `headerFooter/${part}/layout`,
        where: hfNames[part],
        ground: PART_GROUNDS[part],
      })) {
        out.add(f.severity, f.code, f.path, f.key, f.message);
      }
    }
  }
  const serious = out.list.filter((f) => f.severity === "serious");
  const minor = out.list.filter((f) => f.severity === "minor");
  return Object.freeze([...serious, ...minor]);
}
