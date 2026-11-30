/**
 * The public sites' server-built pages: the site's look, the shared layout
 * and the page-not-found page (T-080a, D-147); the site's menus in the
 * layout and its own pages at their addresses (T-084d3, D-159, D-161). Later parts add the item,
 * collection, finding-aid, search and browse, entity, restricted and
 * password pages on the same layout.
 *
 * - **The look** is read through the public reader only
 *   (`readPublicSiteLook`, 0086): the site's name, its theme and adjustments
 *   (checked by core again, `validateTheme`, `validateThemeAdjustments`,
 *   and the contrast check on the colours it will draw with) and its logo.
 *   A theme or adjustment core refuses, or a site that has chosen none,
 *   gets `DEFAULT_LOOK`, which passes the same check. Read again for every
 *   request: nothing is cached, so a change shows at once.
 * - **The stylesheet** (`GET /site.css`) is written by the server from
 *   those checked values only (D-132: `#rrggbb` colours, fonts from a closed
 *   list, sizes from fixed ranges), never from text a person typed; pages
 *   link it and have no inline style (their policy allows none).
 * - **The logo** (`GET /site/logo`) is sent, as an image, only when the
 *   virus scan rules would let staff open it (D-113), and the page shows it
 *   only then, with its description as its alternative text (D-027).
 * - **The layout** (`layout`): a skip link, a banner with the site's name
 *   (and logo), the main region, a footer; the page's language is English
 *   for now. No script anywhere: the pages read without it.
 * - **The menus** (D-159), read with the look and checked by core again:
 *   the main menu in the banner, the footer menu in the footer. A link to a
 *   record is drawn only while the record is public on the site, a link to
 *   a page only while the page is live; the others are left out, never
 *   named. Menus core refuses are drawn as none.
 * - **The site's own pages** (D-161): a path no route answers is looked up
 *   among the site's live pages (lower case, a trailing slash ignored) and,
 *   when one is there, drawn from its blocks with status 200: headings and
 *   paragraphs as text, lists of links as the menus' links, and an image
 *   block (T-084d4) as the first image of a digital asset whose public
 *   output may be read on the site and whose file the public file rules
 *   serve (T-058a: the same reads and the same scan check), with the
 *   block's description as its alternative text; an image block with no
 *   such image is left out, never named.
 * - **Page images** (`GET /site/images/:recordId/:fileId`, T-084d4): such
 *   a file sent `inline` so an `<img>` can show it (the download route
 *   sends every file as an attachment); only raster images the file
 *   replies allow inline, under the same checks, and 404 otherwise.
 * - **The header and footer** (T-084f2, D-161), read with the look and
 *   checked by core again: the header's blocks under the site's name, the
 *   footer's above its menu, on every page; links as the menus' (a record
 *   not public on the site, or a page not live, left out). A stored header
 *   and footer core refuses are drawn as none.
 * - **Page not found** (D-133): for a request on a public host that asks
 *   for a page (`wantsPage`), every other path nothing answers gets the
 *   same 404 page, byte for byte; a request for data gets the JSON 404 as
 *   before.
 */
import {
  contrastReport,
  effectiveTheme,
  isPageAddress,
  isRecordId,
  validateSiteHeaderFooter,
  validateSiteMenus,
  validateGlobalBlock,
  validateSitePage,
  validateTheme,
  validateThemeAdjustments,
  type HeaderFooterBlock,
  type MenuItem,
  type PageBlock,
  type SitePage,
  type Theme,
  type ThemeColorRole,
  type ThemeFont,
} from "@oculus/core";
import {
  readPublicRecord,
  readPublicRecordFiles,
  readPublicSiteLook,
  readPublicSitePage,
  type Database,
  type PublicSiteLook,
  type PublicFile,
  type PublicSitePage,
} from "@oculus/db";
import { shownScanState, type FileStore } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import { html, pageReply, wantsPage, type PageReply, type SafeHtml } from "./pages.js";
import {
  clientKey,
  originOf,
  publicFileServed,
  ReadSlots,
  PUBLIC_POOL_SIZE,
  type PublicItemView,
  type PublicPageHooks,
} from "./public-api.js";
import { MANIFEST_IMAGE_TYPES, TERM_LABELS } from "./iiif.js";
import type { PublicSite } from "./public-sites.js";
import { DEFAULT_RATE_LIMITS, SessionRateLimiter, type RateBucket } from "./rate-limit.js";
import type { OculusRequest, OculusRoute } from "./routes.js";
import type { ApiLogRecord } from "./staff-api.js";

/** A link as a public page draws it: its label and where it goes on (or off) the site. */
export interface DrawnLink {
  readonly label: string;
  readonly href: string;
}

/** What a page is drawn with: checked colours and fonts, and the theme's other settings. */
export interface Look {
  readonly siteName: string;
  readonly colors: Readonly<Record<ThemeColorRole, string>>;
  readonly fonts: Theme["fonts"];
  readonly text: Theme["text"];
  readonly shape: Theme["shape"];
  readonly header: Theme["header"];
  readonly footer: Theme["footer"];
  /** The layout chosen for each page template (D-132). */
  readonly layouts: Theme["layouts"];
  /** The logo's alternative text, when the logo may be shown. */
  readonly logo:
    | {
        readonly description: string;
        readonly width: number;
        readonly height: number;
        readonly version: number;
      }
    | undefined;
  /** The site's menus as drawn (T-084d3): links that may be shown only. */
  readonly menus?: { readonly main: readonly DrawnLink[]; readonly footer: readonly DrawnLink[] };
  /** The site's header and footer as drawn (T-084f2): links that may be shown only. */
  readonly headerFooter?: {
    readonly header: readonly DrawnBlock[];
    readonly footer: readonly DrawnBlock[];
  };
}

/** A header, footer or page block ready to draw: its links already those that may be shown. */
export type DrawnBlock =
  | { readonly type: "heading"; readonly level: 2 | 3; readonly text: string }
  | { readonly type: "text"; readonly paragraphs: readonly string[] }
  | { readonly type: "links"; readonly links: readonly DrawnLink[] };

/** A block as drawn: its links filtered as the menus' are. */
function drawnBlock(
  block: HeaderFooterBlock,
  publicRecords: ReadonlySet<string>,
  pageAddresses: Readonly<Record<string, string>>,
): DrawnBlock {
  return block.type === "links"
    ? { type: "links", links: drawnLinks(block.items, publicRecords, pageAddresses) }
    : block;
}

/** Headings and paragraphs as text, links as a list; an empty list of links is nothing. */
function blockHtml(block: DrawnBlock): SafeHtml | string {
  switch (block.type) {
    case "heading":
      return block.level === 3 ? html`<h3>${block.text}</h3>` : html`<h2>${block.text}</h2>`;
    case "text":
      return html`${block.paragraphs.map((p) => html`<p>${p}</p>`)}`;
    case "links":
      if (block.links.length === 0) return "";
      return html`<ul class="page-links">
        ${block.links.map((l) => html`<li><a href="${l.href}">${l.label}</a></li>`)}
      </ul>`;
  }
}

/** The header's or footer's blocks; nothing when it has none to show. */
function blocksHtml(blocks: readonly DrawnBlock[] | undefined): SafeHtml | string {
  if (blocks === undefined || blocks.length === 0) return "";
  return html`<div class="site-blocks">${blocks.map(blockHtml)}</div>`;
}

/** The site's stored header and footer as drawn; none when core refuses them. */
function headerFooterOf(stored: PublicSiteLook): Look["headerFooter"] {
  if (stored.headerFooter === null || stored.headerFooter === undefined) return undefined;
  const checked = validateSiteHeaderFooter(stored.headerFooter);
  if (!checked.ok) return undefined;
  const records = new Set(stored.publicRecords ?? []);
  const addresses = stored.pageAddresses ?? {};
  return Object.freeze({
    header: Object.freeze(
      checked.value.header.blocks.map((b) => drawnBlock(b, records, addresses)),
    ),
    footer: Object.freeze(
      checked.value.footer.blocks.map((b) => drawnBlock(b, records, addresses)),
    ),
  });
}

/**
 * Where a link goes, or `undefined` when it may not be shown: a record that
 * isn't public on the site, a page that isn't live (D-159, D-161).
 */
export function hrefOf(
  link: MenuItem["link"],
  publicRecords: ReadonlySet<string>,
  pageAddresses: Readonly<Record<string, string>>,
): string | undefined {
  switch (link.type) {
    case "home":
      return "/";
    case "record":
      return publicRecords.has(link.recordId) ? `/records/${link.recordId}` : undefined;
    case "page": {
      const address = Object.hasOwn(pageAddresses, link.pageId)
        ? pageAddresses[link.pageId]
        : undefined;
      return address !== undefined && isPageAddress(address) ? address : undefined;
    }
    case "search":
      return `/search?q=${encodeURIComponent(link.query)}`;
    case "url":
      return link.url;
  }
}

/** The links of a list that may be shown, in order. */
export function drawnLinks(
  items: readonly MenuItem[],
  publicRecords: ReadonlySet<string>,
  pageAddresses: Readonly<Record<string, string>>,
): readonly DrawnLink[] {
  const out: DrawnLink[] = [];
  for (const item of items) {
    const href = hrefOf(item.link, publicRecords, pageAddresses);
    if (href !== undefined) out.push(Object.freeze({ label: item.label, href }));
  }
  return Object.freeze(out);
}

/** The site's stored menus as drawn: checked by core again; none when core refuses them. */
function menusOf(stored: PublicSiteLook): Look["menus"] {
  if (stored.menus === null || stored.menus === undefined) return undefined;
  const menus = validateSiteMenus(stored.menus);
  if (!menus.ok) return undefined;
  const records = new Set(stored.publicRecords ?? []);
  const addresses = stored.pageAddresses ?? {};
  return Object.freeze({
    main: drawnLinks(menus.value.main, records, addresses),
    footer: drawnLinks(menus.value.footer, records, addresses),
  });
}

/**
 * The look of a site that has chosen no theme, or whose theme core no
 * longer accepts: plain, high contrast, system fonts. It passes D-132's
 * contrast check (tested).
 */
export const DEFAULT_LOOK: Omit<Look, "siteName" | "logo"> = Object.freeze({
  colors: Object.freeze({
    page: "#ffffff",
    surface: "#f6f6f4",
    text: "#1b1b1b",
    heading: "#111111",
    muted: "#555555",
    accent: "#1f4e79",
    onAccent: "#ffffff",
    highlight: "#8a3b00",
    link: "#1f4e79",
    border: "#c8c8c4",
    inputBorder: "#6b6b6b",
    inputBackground: "#ffffff",
    headerBackground: "#1f2a36",
    headerText: "#ffffff",
    headerTitle: "#ffffff",
    footerBackground: "#eeeeea",
    footerText: "#1b1b1b",
    placeholderBackground: "#e4e4df",
    placeholderText: "#333333",
  }),
  fonts: Object.freeze({ heading: "system-serif", body: "system-sans", mono: "system-mono" }),
  text: Object.freeze({
    baseSize: 18,
    headingWeight: 700,
    headingCase: "none",
    navigationCase: "none",
  }),
  shape: Object.freeze({ corner: 4, borderWidth: 1, shadow: "none", spacing: "regular" }),
  header: Object.freeze({ style: "bar", rule: "none" }),
  footer: Object.freeze({ rule: "thin" }),
  layouts: Object.freeze({
    item: "side",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "side",
    notFound: "standard",
    restricted: "standard",
    password: "standard",
  }),
});

/** Font stacks for D-132's closed list (the bundled fonts first, when served; system fonts after). */
const FONT_STACKS: Readonly<Record<ThemeFont, string>> = {
  roboto: 'Roboto, "Helvetica Neue", Arial, sans-serif',
  "open-sans": '"Open Sans", "Helvetica Neue", Arial, sans-serif',
  "system-sans": 'system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
  "system-serif": 'Georgia, "Times New Roman", serif',
  "system-mono": 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
};

const SPACING: Readonly<Record<string, number>> = { compact: 0.75, regular: 1, roomy: 1.35 };
const RULES: Readonly<Record<string, string>> = {
  none: "none",
  thin: "1px solid",
  thick: "4px solid",
  double: "4px double",
};

/** The look a site draws with: its checked theme and adjustments, or the default. */
export function lookOf(stored: PublicSiteLook, logoShown: boolean): Look {
  const logo =
    stored.logo !== null && logoShown
      ? {
          description: stored.logo.description,
          width: stored.logo.width,
          height: stored.logo.height,
          version: stored.logo.version,
        }
      : undefined;
  const menus = menusOf(stored);
  const headerFooter = headerFooterOf(stored);
  const base = {
    siteName: stored.siteName,
    logo,
    ...(menus === undefined ? {} : { menus }),
    ...(headerFooter === undefined ? {} : { headerFooter }),
  };
  if (stored.theme === null) return Object.freeze({ ...DEFAULT_LOOK, ...base });
  const theme = validateTheme(stored.theme);
  const adjustments = validateThemeAdjustments(stored.adjustments ?? {});
  if (!theme.ok || !adjustments.ok) return Object.freeze({ ...DEFAULT_LOOK, ...base });
  const effective = effectiveTheme(theme.value, adjustments.value);
  // Never drawn below the contrast minimum, whatever was stored.
  if (contrastReport(effective.colors).problems.length > 0) {
    return Object.freeze({ ...DEFAULT_LOOK, ...base });
  }
  return Object.freeze({
    ...base,
    colors: effective.colors,
    fonts: effective.fonts,
    text: theme.value.text,
    shape: theme.value.shape,
    header: theme.value.header,
    footer: theme.value.footer,
    layouts: theme.value.layouts,
  });
}

const HEX = /^#[0-9a-f]{6}$/;
const color = (value: string): string => {
  // Checked by core already; checked again here, since this goes into CSS.
  if (!HEX.test(value)) throw new Error("not a colour");
  return value;
};
const px = (value: number, min: number, max: number): string => {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error("not a size");
  return `${String(value)}px`;
};

/** The site's stylesheet, from checked values only (never text a person typed). */
export function siteCss(look: Look): string {
  const c = look.colors;
  const space = SPACING[look.shape.spacing] ?? 1;
  const unit = (n: number) => `${(n * space).toFixed(3)}rem`;
  const rule = (name: string) => RULES[name] ?? "none";
  return [
    ":root{color-scheme:light}",
    `html{font-size:${px(look.text.baseSize, 16, 22)}}`,
    `body{margin:0;background:${color(c.page)};color:${color(c.text)};font-family:${FONT_STACKS[look.fonts.body]};line-height:1.6}`,
    `h1,h2,h3{color:${color(c.heading)};font-family:${FONT_STACKS[look.fonts.heading]};font-weight:${String(look.text.headingWeight)};text-transform:${look.text.headingCase === "uppercase" ? "uppercase" : "none"};line-height:1.25}`,
    `a{color:${color(c.link)};text-decoration:underline}`,
    `a:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    `code,pre{font-family:${FONT_STACKS[look.fonts.mono]}}`,
    `.skip{position:absolute;left:-10000px;top:0;background:${color(c.accent)};color:${color(c.onAccent)};padding:${unit(0.5)}}`,
    ".skip:focus{left:0;z-index:1}",
    `.site-header{background:${color(c.headerBackground)};color:${color(c.headerText)};padding:${unit(1)} ${unit(1.25)};border-bottom:${rule(look.header.rule)} ${color(c.border)};display:flex;gap:${unit(1)};align-items:center;${look.header.style === "centered" ? "justify-content:center;text-align:center" : ""}}`,
    `.site-header a{color:${color(c.headerTitle)};text-decoration:none;font-family:${FONT_STACKS[look.fonts.heading]};font-size:1.4rem;font-weight:${String(look.text.headingWeight)}}`,
    ".site-logo{max-height:3.5rem;width:auto;height:auto}",
    `main{max-width:62rem;margin:0 auto;padding:${unit(2)} ${unit(1.25)}}`,
    `.panel{background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(1.25)}}`,
    `.muted{color:${color(c.muted)}}`,
    `.site-footer{background:${color(c.footerBackground)};color:${color(c.footerText)};border-top:${rule(look.footer.rule)} ${color(c.border)};padding:${unit(1.25)};font-size:0.9rem}`,
    `.site-footer a{color:${color(c.footerText)}}`,
    `.site-nav ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)} ${unit(1.25)}}`,
    `.site-header .site-nav a{font-size:1rem;font-weight:400;text-transform:${look.text.navigationCase === "uppercase" ? "uppercase" : "none"};text-decoration:underline}`,
    `.site-footer .site-nav{margin-bottom:${unit(0.75)}}`,
    `.page-links{padding-left:1.25rem}`,
    ".site-header{flex-wrap:wrap}.site-header .site-blocks{flex-basis:100%}",
    `.site-blocks p{margin:${unit(0.25)} 0}`,
    `.site-header .site-blocks a{font-family:inherit;font-size:1rem;font-weight:400;text-decoration:underline}`,
    `.site-header .site-blocks h2,.site-header .site-blocks h3{color:${color(c.headerTitle)};font-size:1.1rem;margin:${unit(0.25)} 0}`,
    `.site-footer .site-blocks h2,.site-footer .site-blocks h3{color:${color(c.footerText)};font-size:1rem;margin:${unit(0.5)} 0 ${unit(0.25)}}`,
    `.page-image{margin:${unit(1.25)} 0}.page-image img{max-width:100%;height:auto}`,
    `.page-image figcaption{color:${color(c.muted)};font-size:0.9rem}`,
    // A page's popup (T-088g): a box at the foot of the window, never over the whole page.
    `.site-popup{position:fixed;inset:auto ${unit(1)} ${unit(1)} auto;max-width:min(28rem,calc(100vw - 2rem));max-height:60vh;overflow:auto;margin:0;background:${color(c.surface)};color:${color(c.text)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(1)}}`,
    `.site-popup h2{margin-top:0;font-size:1.2rem}`,
    `.site-popup button{font:inherit;padding:${unit(0.5)} ${unit(1)};background:${color(c.accent)};color:${color(c.onAccent)};border:0;border-radius:${px(look.shape.corner, 0, 12)};cursor:pointer}`,
    // The item page (T-080b): side by side on wide screens, stacked otherwise.
    `.item-body{display:grid;gap:${unit(1.5)}}`,
    "@media (min-width:48rem){.layout-side .item-body{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}}",
    `dl.fields{margin:0}dl.fields dt{font-weight:700;margin-top:${unit(0.75)}}dl.fields dd{margin:0}`,
    `.files{padding-left:${unit(1.25)}}`,
    "",
  ].join("\n");
}

/** A menu as a navigation landmark; nothing when it has no links to show. */
function nav(name: string, links: readonly DrawnLink[] | undefined): SafeHtml | string {
  if (links === undefined || links.length === 0) return "";
  return html`<nav class="site-nav" aria-label="${name}">
    <ul>
      ${links.map((l) => html`<li><a href="${l.href}">${l.label}</a></li>`)}
    </ul>
  </nav>`;
}

/** A whole page on the site's layout. */
export function layout(
  look: Look,
  page: { readonly title: string; readonly main: SafeHtml },
): SafeHtml {
  const logo =
    look.logo === undefined
      ? ""
      : html`<img
          class="site-logo"
          src="/site/logo?v=${look.logo.version}"
          alt="${look.logo.description}"
          width="${look.logo.width}"
          height="${look.logo.height}"
        />`;
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${page.title} · ${look.siteName}</title>
        <link rel="stylesheet" href="/site.css" />
      </head>
      <body>
        <a class="skip" href="#main">Skip to the main content</a>
        <header class="site-header" role="banner">
          ${logo}<a href="/">${look.siteName}</a>${nav("Main", look.menus?.main)}
          ${blocksHtml(look.headerFooter?.header)}
        </header>
        <main id="main" tabindex="-1">${page.main}</main>
        <footer class="site-footer" role="contentinfo">
          ${blocksHtml(look.headerFooter?.footer)} ${nav("Footer", look.menus?.footer)}
          <p>${look.siteName}</p>
        </footer>
      </body>
    </html> `;
}

/** A stored file's ID (as T-058a's download route checks it). */
const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The most image blocks' records read for one page (T-084d4). */
export const MAX_PAGE_IMAGES = 20;

/** An image block's picture: the record's file to show (T-084d4). */
export interface PageImage {
  readonly recordId: string;
  readonly fileId: string;
}

/** One of the site's own pages (D-161), drawn from its checked blocks. */
/**
 * The page's blocks with each placed global block's blocks in its place
 * (T-088f1, D-172). A global block is drawn only as the read gave it for
 * this page (`found.globals`) and only if core accepts it whole and its ID
 * is the one placed; otherwise it is left out, never drawn half-checked.
 */
export function pageBlocksWithGlobals(page: SitePage, found: PublicSitePage): PageBlock[] {
  const blocksOf = globalBlocksOf(found);
  return page.blocks.flatMap((block) =>
    block.type === "global" ? [...blocksOf(block.globalId)] : [block],
  );
}

/** A global block's blocks by ID, each checked once by core; none for one refused or missing. */
function globalBlocksOf(found: PublicSitePage): (id: string) => readonly PageBlock[] {
  const checked = new Map<string, readonly PageBlock[] | undefined>();
  return (id) => {
    if (!checked.has(id)) {
      const stored = Object.hasOwn(found.globals, id) ? found.globals[id] : undefined;
      const global = stored === undefined ? undefined : validateGlobalBlock(stored);
      checked.set(
        id,
        global?.ok === true && global.value.id === id ? global.value.blocks : undefined,
      );
    }
    return checked.get(id) ?? [];
  };
}

/**
 * The blocks of the page's popup (T-088g, D-177): its global block's, or
 * none when it has no popup or its global block can't be drawn.
 */
export function popupBlocks(page: SitePage, found: PublicSitePage): readonly PageBlock[] {
  return page.popup === undefined ? [] : globalBlocksOf(found)(page.popup.globalId);
}

export function sitePage(
  look: Look,
  page: SitePage,
  found: PublicSitePage,
  images: ReadonlyMap<string, PageImage> = new Map(),
): PageReply {
  const records = new Set(found.publicRecords);
  const draw = (block: PageBlock) => {
    switch (block.type) {
      case "heading":
      case "text":
      case "links":
        return blockHtml(drawnBlock(block, records, found.pageAddresses));
      case "image": {
        const image = records.has(block.recordId) ? images.get(block.recordId) : undefined;
        if (image === undefined) return "";
        return html`<figure class="page-image">
          <img
            src="/site/images/${image.recordId}/${image.fileId}"
            alt="${block.description}"
          />${block.caption === undefined ? "" : html`<figcaption>${block.caption}</figcaption>`}
        </figure>`;
      }
    }
  };
  const blocks = pageBlocksWithGlobals(page, found).map(draw);
  // The page's popup (T-088g, D-177): a non-modal box after the page's own
  // content, so it is read after it and covers nothing for screen readers;
  // its Close button needs no script (`method="dialog"`).
  const shown = popupBlocks(page, found);
  const popup =
    page.popup === undefined || shown.length === 0
      ? ""
      : html`<dialog open class="site-popup" aria-labelledby="site-popup-title">
          <h2 id="site-popup-title">${page.popup.title}</h2>
          ${shown.map(draw)}
          <form method="dialog"><button type="submit">Close</button></form>
        </dialog>`;
  return pageReply(
    200,
    layout(look, {
      title: page.title,
      main: html`<h1>${page.title}</h1>
        ${blocks}${popup}`,
    }),
  );
}

/**
 * The address a request's path asks for, as pages store theirs (lower
 * case, no trailing slash, no query), or `undefined` when it can't be one.
 */
export function addressOf(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  const path = url.split(/[?#]/, 1)[0] ?? "";
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  const trimmed = decoded.length > 1 && decoded.endsWith("/") ? decoded.slice(0, -1) : decoded;
  const address = trimmed.toLowerCase();
  return isPageAddress(address) ? address : undefined;
}

/** The page-not-found page (D-133): the same for every path nothing answers. */
export function notFoundPage(look: Look): PageReply {
  return pageReply(
    404,
    layout(look, {
      title: "Page not found",
      main: html`<h1>Page not found</h1>
        <div class="panel">
          <p>
            There is nothing at this address. It may have been mistyped, or the page may have moved.
          </p>
          <p><a href="/">Go to the home page of ${look.siteName}</a></p>
        </div>`,
    }),
  );
}

/** A value as the page shows it: a link for an http(s) address, else text. */
function valueHtml(value: string): SafeHtml {
  return /^https?:\/\/[^\s"<>]+$/i.test(value)
    ? html`<a href="${value}">${value}</a>`
    : html`${value}`;
}

/** "14 KB", "3.1 MB": a file's size for people. */
function sizeText(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} bytes`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit] ?? "TB"}`;
}

/** What kind of file it is, in words, by its sniffed type. */
function kindText(mediaType: string): string {
  if (mediaType.startsWith("image/")) return `${mediaType.slice(6).toUpperCase()} image`;
  if (mediaType === "application/pdf") return "PDF";
  if (mediaType.startsWith("audio/")) return "Audio";
  if (mediaType.startsWith("video/")) return "Video";
  if (mediaType === "text/plain") return "Text";
  return "File";
}

/**
 * A public record's page (T-080b): its title, its public Dublin Core values
 * with their labels, its files to download (and its IIIF manifest when it
 * has images), and where a shared item comes from. Only `publicOutput`'s
 * public forms reach it (never `staffWarnings`); every value is escaped.
 */
export function itemPage(look: Look, view: PublicItemView): PageReply {
  const titles = view.dublinCore.title ?? [];
  const title = titles[0] ?? "Untitled";
  const terms = Object.entries(view.dublinCore).filter(
    (entry): entry is [string, readonly string[]] =>
      entry[0] !== "title" &&
      Object.hasOwn(TERM_LABELS, entry[0]) &&
      Array.isArray(entry[1]) &&
      entry[1].length > 0,
  );
  const fields =
    terms.length === 0
      ? html``
      : html`<dl class="fields">
          ${terms.map(
            ([term, values]) =>
              html`<dt>${TERM_LABELS[term] ?? term}</dt>
                ${values.map((v) => html`<dd>${valueHtml(v)}</dd>`)}`,
          )}
        </dl>`;
  const images = view.files.some((f) => MANIFEST_IMAGE_TYPES.has(f.mediaType));
  const files =
    view.files.length === 0
      ? html``
      : html`<section class="panel" aria-labelledby="item-files">
          <h2 id="item-files">Files</h2>
          <ul class="files">
            ${view.files.map(
              (f, n) =>
                html`<li>
                  <a href="${f.url}" download>Download file ${n + 1}</a>
                  <span class="muted">(${kindText(f.mediaType)}, ${sizeText(f.size)})</span>
                </li>`,
            )}
          </ul>
          ${
            images
              ? html`<p>
                  <a href="/iiif/${view.recordId}/manifest">IIIF manifest</a>
                  <span class="muted">for viewers that show IIIF images</span>
                </p>`
              : ""
          }
        </section>`;
  const layoutName = look.layouts.item === "stack" ? "stack" : "side";
  return pageReply(
    200,
    layout(look, {
      title,
      main: html`<article class="item layout-${layoutName}">
        <h1>${titles.length > 1 ? titles.join(" / ") : title}</h1>
        ${
          view.sharedFrom === undefined
            ? ""
            : html`<p class="muted">
                Shared from ${view.sharedFrom.site}, ${view.sharedFrom.organization}
              </p>`
        }
        <div class="item-body">
          <section class="panel" aria-labelledby="item-about">
            <h2 id="item-about">About this item</h2>
            ${terms.length === 0 ? html`<p class="muted">No description has been published.</p>` : fields}
          </section>
          ${files}
        </div>
      </article>`,
    }),
  );
}

export interface PublicPageOptions {
  /** The public reader's pool (D-080). */
  readonly db: Database;
  readonly sites: readonly PublicSite[];
  /** The files folder, and the scanner's limit while scanning is on, for the logo. */
  readonly files?: { readonly store: FileStore; readonly scanLimitBytes?: number };
  readonly log?: (record: ApiLogRecord) => void;
  readonly rateLimits?: Partial<Record<RateBucket, number>>;
  readonly clock?: () => number;
  readonly timeLimitMs?: number;
  /** The public pool's read slots, shared with the record reads and OAI-PMH. */
  readonly slots?: ReadSlots;
}

/**
 * The public pages' routes (the stylesheet and the logo) and the
 * page-not-found page for `buildServer({ notFoundPage })`.
 */
export function publicPages(options: PublicPageOptions): {
  readonly routes: OculusRoute[];
  /** The pages `publicApiRoutes` answers with when a page is asked for (T-080b). */
  readonly hooks: PublicPageHooks;
  readonly notFoundPage: (request: {
    readonly protocol: string;
    readonly host: string;
    readonly accept: string | undefined;
    readonly ip: string;
    readonly url?: string;
  }) => Promise<PageReply | undefined>;
} {
  const byOrigin = new Map(options.sites.map((site) => [site.origin, site]));
  const limiter = new SessionRateLimiter(
    { ...DEFAULT_RATE_LIMITS, ...options.rateLimits },
    options.clock,
  );
  const log = options.log ?? (() => undefined);
  const timeLimit = options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs };
  const slots = options.slots ?? new ReadSlots(PUBLIC_POOL_SIZE);

  /** Whether the logo may be sent and shown: as staff may open a file (D-113). */
  const logoServed = (stored: PublicSiteLook): boolean => {
    if (stored.logo === null || options.files === undefined) return false;
    const scanLimit = options.files.scanLimitBytes;
    const state = shownScanState(
      scanLimit !== undefined,
      stored.logo.scan,
      scanLimit === undefined ? undefined : { bytes: stored.logo.size, scanLimit },
    );
    return (
      state === "clean" ||
      state === "not_scanned" ||
      state === "not_yet_scanned" ||
      state === "too_large_to_scan"
    );
  };

  /** The site's look; `undefined` when it can't be read now (no slot free, a fault). */
  const read = async (site: PublicSite): Promise<PublicSiteLook | undefined> => {
    // A read slot or none at all: requests never queue behind slow reads (S-037).
    if (!slots.take()) return undefined;
    try {
      return await readPublicSiteLook(options.db, site.organizationId, site.siteId, timeLimit);
    } catch (error) {
      log({
        event: "service_error",
        operation: "readPublicSiteLook",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return undefined;
    } finally {
      slots.give();
    }
  };

  /**
   * The record's image files the public may see on the site: its public
   * output must read (every rule of `readPublicRecord`), then its files as
   * the download route lists them, images only, the scan rules applied.
   * Run while holding a read slot.
   */
  const publicImages = async (
    site: PublicSite,
    recordId: string,
    scanLimitBytes: number | undefined,
  ): Promise<readonly PublicFile[]> => {
    if (!isRecordId(recordId)) return [];
    const output = await readPublicRecord(options.db, site.organizationId, site.siteId, recordId, {
      baseUrl: `${site.origin}/records/`,
      ...timeLimit,
    });
    if (!output.ok) return [];
    const listed = await readPublicRecordFiles(
      options.db,
      site.organizationId,
      site.siteId,
      recordId,
      timeLimit,
    );
    return listed.filter(
      (f) => MANIFEST_IMAGE_TYPES.has(f.mediaType) && publicFileServed(f, scanLimitBytes),
    );
  };

  /**
   * The picture of each image block whose record is public on the site: its
   * first image file the public file rules serve (T-084d4). At most
   * `MAX_PAGE_IMAGES` records are read for a page.
   */
  const pageImages = async (
    site: PublicSite,
    page: SitePage,
    found: PublicSitePage,
  ): Promise<ReadonlyMap<string, PageImage> | "unavailable"> => {
    const out = new Map<string, PageImage>();
    const files = options.files;
    if (files === undefined) return out;
    const records = new Set(found.publicRecords);
    const wanted = [
      ...new Set(
        [...pageBlocksWithGlobals(page, found), ...popupBlocks(page, found)].flatMap((b) =>
          b.type === "image" && records.has(b.recordId) ? [b.recordId] : [],
        ),
      ),
    ].slice(0, MAX_PAGE_IMAGES);
    if (wanted.length === 0) return out;
    if (!slots.take()) return "unavailable";
    try {
      for (const recordId of wanted) {
        const [file] = await publicImages(site, recordId, files.scanLimitBytes);
        if (file !== undefined) out.set(recordId, Object.freeze({ recordId, fileId: file.id }));
      }
      return out;
    } catch (error) {
      log({
        event: "service_error",
        operation: "pageImages",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  /** The site's live page at `address`; "unavailable" when it can't be read now. */
  const readPage = async (
    site: PublicSite,
    address: string,
  ): Promise<PublicSitePage | undefined | "unavailable"> => {
    if (!slots.take()) return "unavailable";
    try {
      return await readPublicSitePage(
        options.db,
        site.organizationId,
        site.siteId,
        address,
        timeLimit,
      );
    } catch (error) {
      log({
        event: "service_error",
        operation: "readPublicSitePage",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  const siteOf = (request: OculusRequest): PublicSite => {
    const origin = originOf(request);
    const site = origin === undefined ? undefined : byOrigin.get(origin);
    if (site === undefined) throw new Refusal(404, "not_found");
    if (!limiter.take(clientKey(request.ip), "public")) throw new Refusal(429, "rate_limited");
    return site;
  };

  return {
    routes: [
      {
        method: "GET",
        path: "/site.css",
        handler: async (request, reply) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          reply.type("text/css; charset=utf-8");
          return siteCss(lookOf(stored, logoServed(stored)));
        },
      },
      {
        method: "GET",
        path: "/site/logo",
        handler: async (request) => {
          const site = siteOf(request);
          const files = options.files;
          if (files === undefined) throw new Refusal(404, "not_found");
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const logo = stored.logo;
          if (logo === null || !logoServed(stored)) throw new Refusal(404, "not_found");
          const open = await files.store.openContent(site.organizationId, logo.sha256, logo.size);
          if (open === undefined) {
            log({ event: "service_error", operation: "publicLogo", name: "missing_copy" });
            throw new Refusal(503, "unavailable");
          }
          return fileReply({
            body: open,
            size: logo.size,
            mediaType: logo.mediaType,
            fileName: "logo",
            disposition: "inline",
          });
        },
      },
      {
        // An image of a site's page, shown inline (T-084d4).
        method: "GET",
        path: "/site/images/:recordId/:fileId",
        handler: async (request) => {
          const site = siteOf(request);
          const files = options.files;
          if (files === undefined) throw new Refusal(404, "not_found");
          const recordId = request.params.recordId ?? "";
          const fileId = request.params.fileId ?? "";
          if (!isRecordId(recordId) || !FILE_ID.test(fileId)) throw new Refusal(404, "not_found");
          if (!slots.take()) throw new Refusal(503, "busy");
          let file: PublicFile | undefined;
          try {
            file = (await publicImages(site, recordId, files.scanLimitBytes)).find(
              (f) => f.id === fileId,
            );
          } catch (error) {
            log({
              event: "service_error",
              operation: "pageImage",
              name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
            });
            throw new Refusal(503, "unavailable");
          } finally {
            slots.give();
          }
          if (file === undefined) throw new Refusal(404, "not_found");
          const open = await files.store.openContent(site.organizationId, file.sha256, file.size);
          if (open === undefined) {
            log({ event: "service_error", operation: "pageImage", name: "missing_copy" });
            throw new Refusal(503, "unavailable");
          }
          return fileReply({
            body: open,
            size: file.size,
            mediaType: file.mediaType,
            fileName: "image",
            disposition: "inline",
          });
        },
      },
    ],
    hooks: {
      async item(site, view) {
        const stored = await read(site);
        return stored === undefined
          ? undefined
          : itemPage(lookOf(stored, logoServed(stored)), view);
      },
      async notFound(site) {
        const stored = await read(site);
        return stored === undefined ? undefined : notFoundPage(lookOf(stored, logoServed(stored)));
      },
    },
    async notFoundPage(request) {
      if (!wantsPage(request.accept)) return undefined;
      let origin: string | undefined;
      try {
        const url = new URL(`${request.protocol}://${request.host}`);
        origin = url.username === "" && url.password === "" ? url.origin : undefined;
      } catch {
        origin = undefined;
      }
      const site = origin === undefined ? undefined : byOrigin.get(origin);
      if (site === undefined) return undefined;
      // Braked like every public read; past it, the plain JSON 404.
      if (!limiter.take(clientKey(request.ip), "public")) return undefined;
      const stored = await read(site);
      // The site's name can't be read: the plain JSON 404 rather than a half page.
      if (stored === undefined) return undefined;
      const look = lookOf(stored, logoServed(stored));
      // One of the site's own pages (T-084d3, D-161)?
      const address = addressOf(request.url);
      if (address !== undefined) {
        const found = await readPage(site, address);
        if (found === "unavailable") return undefined;
        if (found !== undefined) {
          const page = validateSitePage(found.page);
          // A stored page core refuses is never drawn as it is.
          if (page.ok && page.value.address === address) {
            const images = await pageImages(site, page.value, found);
            if (images === "unavailable") return undefined;
            return sitePage(look, page.value, found, images);
          }
        }
      }
      return notFoundPage(look);
    },
  };
}
