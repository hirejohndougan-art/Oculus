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
  type RecordId,
  contrastReport,
  DEFAULT_STARTER_THEME_KEY,
  effectiveTheme,
  starterTheme,
  isPageAddress,
  isRecordId,
  validateSiteHeaderFooter,
  validateSiteMenus,
  validateSitePage,
  validateTheme,
  validateThemeAdjustments,
  validateSiteSearchSettings,
  DEFAULT_SITE_SEARCH,
  type SiteSearchSettings,
  type HeaderFooterBlock,
  type MenuItem,
  type SitePage,
  type Theme,
  type ThemeColorRole,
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
  readPublicRecordContents,
  readPublicRecordsNaming,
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
import {
  FONT_FILE_NAMES,
  fontFaces,
  fontStack,
  loadPublicFonts,
  type PublicFonts,
} from "./public-fonts.js";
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
  /**
   * The site's search and sharing settings (T-088c2, D-169): asked not to
   * be indexed, and its description. Absent: the defaults.
   */
  readonly search?: SiteSearchSettings;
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

/** Parts listed on one page of an archival unit's contents (T-080c). */
export const CONTENTS_PAGE = 25;
/** A finding aid's tree: at most this many parts, this many levels deep. */
export const TREE_PARTS = 100;
export const TREE_DEPTH = 3;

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

/** The starter a site with no theme draws with (T-081c): Reading Room. */
function defaultTheme(): Theme {
  const theme = starterTheme(DEFAULT_STARTER_THEME_KEY);
  // Only a mistake in core's starters can get here; core's tests run every one.
  if (theme === undefined) throw new Error("The default starter theme is missing.");
  return theme;
}
const DEFAULT_THEME = defaultTheme();

/**
 * The look of a site that has chosen no theme, or whose theme core no
 * longer accepts: the default starter, Reading Room (T-081c), which passes
 * D-132's contrast check with no pair near the line (core's tests).
 */
export const DEFAULT_LOOK: Omit<Look, "siteName" | "logo"> = Object.freeze({
  colors: DEFAULT_THEME.colors,
  fonts: DEFAULT_THEME.fonts,
  text: DEFAULT_THEME.text,
  shape: DEFAULT_THEME.shape,
  header: DEFAULT_THEME.header,
  footer: DEFAULT_THEME.footer,
  layouts: DEFAULT_THEME.layouts,
});

const SPACING: Readonly<Record<string, number>> = { compact: 0.75, regular: 1, roomy: 1.35 };
const RULES: Readonly<Record<string, string>> = {
  none: "none",
  thin: "1px solid",
  thick: "4px solid",
  double: "4px double",
};

/**
 * The site's search and sharing settings as its pages use them (T-088c2,
 * D-169): the defaults before any were saved; stored ones core refuses ask
 * not to be indexed, with no description (the manager may have asked).
 */
function searchOf(stored: PublicSiteLook): SiteSearchSettings {
  if (stored.search === null || stored.search === undefined) return DEFAULT_SITE_SEARCH;
  const checked = validateSiteSearchSettings(stored.search);
  return checked.ok ? checked.value : { indexing: "ask_not", description: "" };
}

/** A site's `robots.txt` (RFC 9309) for its search settings. */
export function robotsTxt(search: SiteSearchSettings, origin?: string): string {
  return search.indexing === "ask_not"
    ? [
        "# This site asks search engines not to index it: its pages say noindex.",
        "User-agent: *",
        "Disallow: /records/*/files/",
        "Disallow: /iiif/",
        "Disallow: /site/images/",
        "",
      ].join("\n")
    : [
        "User-agent: *",
        "Allow: /",
        ...(origin === undefined ? [] : ["", `Sitemap: ${origin}/sitemap.txt`]),
        "",
      ].join("\n");
}

/** The most addresses one sitemap holds (sitemaps.org: 50,000 a file). */
export const MAX_SITEMAP_URLS = 50_000;

/**
 * A site's sitemap (T-088c4a, D-169), in the sitemaps.org text format: one
 * address a line, UTF-8; its home page, its own pages and the records public
 * on it, at most `MAX_SITEMAP_URLS`, pages first. Only addresses: no title,
 * no date. Plain text rather than XML, which the server sends only through
 * checked makers (D-058).
 */
export function sitemapText(
  origin: string,
  pageAddresses: readonly string[],
  recordIds: readonly string[],
): string {
  const urls = [
    `${origin}/`,
    ...[...new Set(pageAddresses)]
      .filter((a) => isPageAddress(a))
      .sort()
      .map((a) => `${origin}${a}`),
    ...recordIds.filter((id) => isRecordId(id)).map((id) => `${origin}/records/${id}`),
  ].slice(0, MAX_SITEMAP_URLS);
  return `${urls.join("\n")}\n`;
}

/** The longest description a page gives (D-169's limit for the site's own). */
const PAGE_DESCRIPTION_LENGTH = 300;

/** A value as one line of a description: spaces collapsed, cut at a word within the limit. */
export function descriptionText(value: string): string {
  const line = value.replace(/\s+/g, " ").trim();
  const points = Array.from(line);
  if (points.length <= PAGE_DESCRIPTION_LENGTH) return line;
  const cut = points.slice(0, PAGE_DESCRIPTION_LENGTH - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > PAGE_DESCRIPTION_LENGTH / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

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
    search: searchOf(stored),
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
    ...fontFaces([look.fonts.heading, look.fonts.body, look.fonts.mono]),
    ":root{color-scheme:light}",
    `html{font-size:${px(look.text.baseSize, 16, 22)}}`,
    `body{margin:0;background:${color(c.page)};color:${color(c.text)};font-family:${fontStack(look.fonts.body)};line-height:1.6}`,
    `h1,h2,h3{color:${color(c.heading)};font-family:${fontStack(look.fonts.heading)};font-weight:${String(look.text.headingWeight)};text-transform:${look.text.headingCase === "uppercase" ? "uppercase" : "none"};line-height:1.25}`,
    `a{color:${color(c.link)};text-decoration:underline}`,
    `a:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    `code,pre{font-family:${fontStack(look.fonts.mono)}}`,
    `.skip{position:absolute;left:-10000px;top:0;background:${color(c.accent)};color:${color(c.onAccent)};padding:${unit(0.5)}}`,
    ".skip:focus{left:0;z-index:1}",
    `.site-header{background:${color(c.headerBackground)};color:${color(c.headerText)};padding:${unit(1)} ${unit(1.25)};border-bottom:${rule(look.header.rule)} ${color(c.border)};display:flex;gap:${unit(1)};align-items:center;${look.header.style === "centered" ? "justify-content:center;text-align:center" : ""}}`,
    `.site-header a{color:${color(c.headerTitle)};text-decoration:none;font-family:${fontStack(look.fonts.heading)};font-size:1.4rem;font-weight:${String(look.text.headingWeight)}}`,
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
    // The item page (T-080b): side by side on wide screens, stacked otherwise.
    `.item-body{display:grid;gap:${unit(1.5)}}`,
    "@media (min-width:48rem){.layout-side .item-body{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}}",
    `dl.fields{margin:0}dl.fields dt{font-weight:700;margin-top:${unit(0.75)}}dl.fields dd{margin:0}`,
    `.files{padding-left:${unit(1.25)}}`,
    // Contents of an archival unit (T-080c): a list, a grid or a tree.
    `.contents.grid{list-style:none;padding:0;display:grid;gap:${unit(0.75)};grid-template-columns:repeat(auto-fill,minmax(14rem,1fr))}`,
    `.contents.grid li{background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.75)}}`,
    `.tree{padding-left:${unit(1.25)}}`,
    `.pager{display:flex;gap:${unit(1)};margin-top:${unit(1)}}`,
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
  page: {
    readonly title: string;
    readonly main: SafeHtml;
    /**
     * How the page is shared and listed (T-088c2, D-169): its own address
     * (canonical and `og:url`), and a description of its own (else the
     * site's).
     */
    readonly share?: { readonly url?: string; readonly description?: string };
  },
): SafeHtml {
  const search = look.search ?? DEFAULT_SITE_SEARCH;
  const description = descriptionText(page.share?.description ?? search.description);
  const url = page.share?.url;
  const head = html`${search.indexing === "ask_not" ? html`<meta name="robots" content="noindex" />` : ""}
    ${description === "" ? "" : html`<meta name="description" content="${description}" />`}
    ${url === undefined ? "" : html`<link rel="canonical" href="${url}" />`}
    <meta property="og:site_name" content="${look.siteName}" />
    <meta property="og:title" content="${page.title}" />
    <meta property="og:type" content="website" />
    ${url === undefined ? "" : html`<meta property="og:url" content="${url}" />`}
    ${description === "" ? "" : html`<meta property="og:description" content="${description}" />`}`;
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
        ${head}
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
export function sitePage(
  look: Look,
  page: SitePage,
  found: PublicSitePage,
  images: ReadonlyMap<string, PageImage> = new Map(),
): PageReply {
  const records = new Set(found.publicRecords);
  const blocks = page.blocks.map((block) => {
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
  });
  return pageReply(
    200,
    layout(look, {
      title: page.title,
      main: html`<h1>${page.title}</h1>
        ${blocks}`,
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
/** A part of an archival unit as its page lists it: only parts whose public output read. */
export interface ContentsPart {
  readonly id: string;
  readonly title: string;
  readonly parts?: readonly ContentsPart[];
}

/** An archival unit's contents (T-080c): one page of its parts, or a tree of them. */
export interface UnitContents {
  readonly kind: "list" | "tree";
  readonly parts: readonly ContentsPart[];
  /** The list's page (from 1), and whether pages come before and after it. */
  readonly page: number;
  readonly previous: boolean;
  readonly next: boolean;
  /** The tree stopped at its limit: not every part is shown. */
  readonly cut: boolean;
}

function treeHtml(parts: readonly ContentsPart[]): SafeHtml {
  return html`<ul class="tree">
    ${parts.map(
      (p) =>
        html`<li>
          <a href="/records/${p.id}">${p.title}</a>${
            p.parts === undefined || p.parts.length === 0 ? "" : treeHtml(p.parts)
          }
        </li>`,
    )}
  </ul>`;
}

/** The contents section of an archival unit's page. */
function contentsHtml(look: Look, recordId: string, contents: UnitContents): SafeHtml {
  if (contents.parts.length === 0 && !contents.previous) return html``;
  const listClass = look.layouts.collection === "grid" ? "contents grid" : "contents";
  const body =
    contents.kind === "tree"
      ? html`${treeHtml(contents.parts)}
        ${contents.cut ? html`<p class="muted">Not every part is shown here.</p>` : ""}`
      : html`<ul class="${listClass}">
            ${contents.parts.map((p) => html`<li><a href="/records/${p.id}">${p.title}</a></li>`)}
          </ul>
          ${contents.parts.length === 0 ? html`<p class="muted">No more parts.</p>` : ""}
          ${
            contents.previous || contents.next
              ? html`<nav aria-label="Pages of the contents" class="pager">
                  ${
                    contents.previous
                      ? html`<a href="/records/${recordId}?page=${contents.page - 1}" rel="prev"
                          >Previous page</a
                        >`
                      : ""
                  }
                  <span>Page ${contents.page}</span>
                  ${
                    contents.next
                      ? html`<a href="/records/${recordId}?page=${contents.page + 1}" rel="next"
                          >Next page</a
                        >`
                      : ""
                  }
                </nav>`
              : ""
          }`;
  return html`<section class="panel" aria-labelledby="item-contents">
    <h2 id="item-contents">${contents.kind === "tree" ? "Finding aid" : "Contents"}</h2>
    ${body}
  </section>`;
}

/** The published records that name a person, group or place (T-080e): one page of them. */
export interface EntityNaming {
  /** "person", "organization", "family" or "place". */
  readonly noun: string;
  readonly records: readonly ContentsPart[];
  readonly page: number;
  readonly previous: boolean;
  readonly next: boolean;
}

function namingHtml(recordId: string, naming: EntityNaming): SafeHtml {
  if (naming.records.length === 0 && !naming.previous) return html``;
  return html`<section class="panel" aria-labelledby="item-naming">
    <h2 id="item-naming">Records that name this ${naming.noun}</h2>
    <ul class="contents">
      ${naming.records.map((p) => html`<li><a href="/records/${p.id}">${p.title}</a></li>`)}
    </ul>
    ${naming.records.length === 0 ? html`<p class="muted">No more records.</p>` : ""}
    ${
      naming.previous || naming.next
        ? html`<nav aria-label="Pages of the records" class="pager">
            ${
              naming.previous
                ? html`<a href="/records/${recordId}?page=${naming.page - 1}" rel="prev"
                    >Previous page</a
                  >`
                : ""
            }
            <span>Page ${naming.page}</span>
            ${
              naming.next
                ? html`<a href="/records/${recordId}?page=${naming.page + 1}" rel="next"
                    >Next page</a
                  >`
                : ""
            }
          </nav>`
        : ""
    }
  </section>`;
}

export function itemPage(
  look: Look,
  view: PublicItemView,
  contents?: UnitContents,
  naming?: EntityNaming,
): PageReply {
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
  // Shared and listed by its own address and description (T-088c2).
  const about = view.dublinCore.description?.find((v) => v.trim() !== "");
  const share = /^https?:\/\//.test(view.id)
    ? { url: view.id, ...(about === undefined ? {} : { description: about }) }
    : about === undefined
      ? undefined
      : { description: about };
  return pageReply(
    200,
    layout(look, {
      title,
      ...(share === undefined ? {} : { share }),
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
        ${contents === undefined ? "" : contentsHtml(look, view.recordId, contents)}
        ${naming === undefined ? "" : namingHtml(view.recordId, naming)}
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
  /** The bundled font files (T-081b); read from `packages/api/fonts` when not given. */
  readonly fonts?: PublicFonts;
  /**
   * The records public on a site's host as of the background count
   * (`PublicSubjects.shownFor`, T-088c4a): its sitemap lists them. Left out,
   * or null for a site not counted yet, the sitemap lists the site's pages
   * only.
   */
  readonly shownRecords?: (origin: string) => readonly string[] | null | undefined;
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
  const fonts = options.fonts ?? loadPublicFonts();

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
        page.blocks.flatMap((b) =>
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

  /** A part's title from its public output; `undefined` when its output doesn't read (D-114's holds, a missing mapping …). */
  const partTitle = async (site: PublicSite, id: string): Promise<string | undefined> => {
    if (!isRecordId(id)) return undefined;
    const out = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
      baseUrl: `${site.origin}/records/`,
      ...timeLimit,
    });
    return out.ok ? (out.value.dublinCore.title?.[0] ?? "Untitled") : undefined;
  };

  /**
   * An archival unit's contents (T-080c): a tree (fonds and collections,
   * when the theme's finding-aid layout is a tree) of at most
   * `TREE_PARTS` parts `TREE_DEPTH` levels deep, or one page of
   * `CONTENTS_PAGE` parts. Only parts whose own public output reads are
   * shown. `undefined` for a record that isn't a published archival unit
   * here, or when the reads can't be made now.
   */
  const unitContents = async (
    site: PublicSite,
    recordId: string,
    look: Look,
    page: number,
  ): Promise<UnitContents | undefined> => {
    if (!isRecordId(recordId)) return undefined;
    if (!slots.take()) return undefined;
    try {
      const first = await readPublicRecordContents(
        options.db,
        site.organizationId,
        site.siteId,
        recordId,
        { offset: 0, limit: 1, ...timeLimit },
      );
      if (first === undefined) return undefined;
      const tree =
        look.layouts.findingAid === "tree" &&
        (first.level === "fonds" || first.level === "collection");
      if (!tree) {
        const contents = await readPublicRecordContents(
          options.db,
          site.organizationId,
          site.siteId,
          recordId,
          { offset: (page - 1) * CONTENTS_PAGE, limit: CONTENTS_PAGE, ...timeLimit },
        );
        if (contents === undefined) return undefined;
        const parts: ContentsPart[] = [];
        for (const child of contents.children) {
          const title = await partTitle(site, child.id);
          if (title !== undefined) parts.push({ id: child.id, title });
        }
        return { kind: "list", parts, page, previous: page > 1, next: contents.more, cut: false };
      }
      let budget = TREE_PARTS;
      let cut = false;
      const level = async (id: RecordId, depth: number): Promise<ContentsPart[]> => {
        const contents = await readPublicRecordContents(
          options.db,
          site.organizationId,
          site.siteId,
          id,
          { offset: 0, limit: Math.max(1, Math.min(budget, 200)), ...timeLimit },
        );
        if (contents === undefined) return [];
        if (contents.more) cut = true;
        const parts: ContentsPart[] = [];
        for (const child of contents.children) {
          if (budget <= 0) {
            cut = true;
            break;
          }
          const title = await partTitle(site, child.id);
          if (title === undefined) continue;
          budget -= 1;
          const below =
            child.hasChildren && depth < TREE_DEPTH ? await level(child.id, depth + 1) : [];
          if (child.hasChildren && depth >= TREE_DEPTH) cut = true;
          parts.push({ id: child.id, title, ...(below.length > 0 ? { parts: below } : {}) });
        }
        return parts;
      };
      const parts = await level(recordId, 1);
      return { kind: "tree", parts, page: 1, previous: false, next: false, cut };
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicContents",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return undefined;
    } finally {
      slots.give();
    }
  };

  /**
   * One page of the published records that name agent or place `recordId`
   * (T-080e): candidates from 0093, each listed only when its own public
   * output links to the agent or place (a link in a staff-only field, or to
   * a record its output may not link to, isn't). `undefined` for anything
   * that isn't a published agent or place here.
   */
  const entityNaming = async (
    site: PublicSite,
    recordId: string,
    page: number,
  ): Promise<EntityNaming | undefined> => {
    if (!isRecordId(recordId)) return undefined;
    if (!slots.take()) return undefined;
    try {
      const naming = await readPublicRecordsNaming(
        options.db,
        site.organizationId,
        site.siteId,
        recordId,
        { offset: (page - 1) * CONTENTS_PAGE, limit: CONTENTS_PAGE, ...timeLimit },
      );
      if (naming === undefined) return undefined;
      const link = `${site.origin}/records/${recordId}`;
      const records: ContentsPart[] = [];
      for (const id of naming.records) {
        const out = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
          baseUrl: `${site.origin}/records/`,
          ...timeLimit,
        });
        if (!out.ok) continue;
        const published = JSON.stringify([out.value.dublinCore, out.value.jsonLd]);
        if (!published.includes(JSON.stringify(link).slice(1, -1))) continue;
        records.push({ id, title: out.value.dublinCore.title?.[0] ?? "Untitled" });
      }
      const noun =
        naming.kind === "place"
          ? "place"
          : naming.agentType === "organization" || naming.agentType === "family"
            ? naming.agentType
            : "person";
      return { noun, records, page, previous: page > 1, next: naming.more };
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicNaming",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return undefined;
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
        // What search engines are asked (T-088c2, D-169). Asked not to
        // index, pages stay open to crawling so their noindex tag is seen;
        // files, images and manifests, which carry no tag, are closed.
        method: "GET",
        path: "/robots.txt",
        handler: async (request, reply) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          reply.type("text/plain; charset=utf-8");
          return robotsTxt(searchOf(stored), site.origin);
        },
      },
      {
        // The site's sitemap (T-088c4a, D-169): none while it asks not to be indexed.
        method: "GET",
        path: "/sitemap.txt",
        handler: async (request, reply) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          if (searchOf(stored).indexing === "ask_not") throw new Refusal(404, "not_found");
          const records = options.shownRecords?.(site.origin) ?? [];
          reply.type("text/plain; charset=utf-8");
          return sitemapText(site.origin, Object.values(stored.pageAddresses ?? {}), records);
        },
      },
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
        // A bundled font (T-081b): an exact name from the table, from memory.
        method: "GET",
        path: "/site/fonts/:file",
        handler: (request) => {
          siteOf(request);
          const name = request.params.file ?? "";
          const body = FONT_FILE_NAMES.includes(name) ? fonts.get(name) : undefined;
          if (body === undefined) throw new Refusal(404, "not_found");
          return fileReply({
            body,
            size: body.byteLength,
            mediaType: "font/woff2",
            fileName: name,
            disposition: "inline",
          });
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
        if (stored === undefined) return undefined;
        const look = lookOf(stored, logoServed(stored));
        // A shared item's parts stay with its home site.
        const contents =
          view.sharedFrom === undefined
            ? await unitContents(site, view.recordId, look, view.contentsPage ?? 1)
            : undefined;
        // A person, group or place: the records that name it (T-080e).
        const naming =
          view.sharedFrom === undefined && contents === undefined
            ? await entityNaming(site, view.recordId, view.contentsPage ?? 1)
            : undefined;
        return itemPage(look, view, contents, naming);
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
