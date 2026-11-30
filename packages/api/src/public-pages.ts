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
  DEFAULT_STARTER_THEME_KEY,
  effectiveTheme,
  starterTheme,
  isPageAddress,
  isRecordId,
  noticeRunning,
  validateSiteHeaderFooter,
  validateSiteMenus,
  validateSitePage,
  validateNewsPost,
  validateSiteEvent,
  isNewsSlug,
  type NewsPost,
  type SiteEvent,
  validateTheme,
  validateThemeAdjustments,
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
  readPublicEvent,
  readPublicEvents,
  readPublicNews,
  readPublicNewsPost,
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
  /** The site's header and footer as drawn (T-084f2): links that may be shown only. */
  readonly headerFooter?: {
    readonly header: readonly DrawnBlock[];
    readonly footer: readonly DrawnBlock[];
  };
  /** The site's dated notice, only while it runs (T-088b, D-168): plain text. */
  readonly notice?: string;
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

/** The notice's text while it runs at `now`; none when core refuses the document. */
function noticeOf(stored: PublicSiteLook, now: number): string | undefined {
  if (stored.headerFooter === null || stored.headerFooter === undefined) return undefined;
  const checked = validateSiteHeaderFooter(stored.headerFooter);
  if (!checked.ok || !noticeRunning(checked.value.notice, now)) return undefined;
  return checked.value.notice?.text;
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

/** The look a site draws with: its checked theme and adjustments, or the default. */
export function lookOf(stored: PublicSiteLook, logoShown: boolean, now = Date.now()): Look {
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
  const notice = noticeOf(stored, now);
  const base = {
    siteName: stored.siteName,
    logo,
    ...(menus === undefined ? {} : { menus }),
    ...(headerFooter === undefined ? {} : { headerFooter }),
    ...(notice === undefined ? {} : { notice }),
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
    // News and events lists (T-088j2).
    `.news-list{list-style:none;padding:0}.news-list li{margin:0 0 ${unit(1.25)}}.news-list h2{margin:0 0 ${unit(0.25)}}`,
    `.pager{display:flex;gap:${unit(1.25)};margin-top:${unit(1.25)}}`,
    // The dated notice (T-088b): the text colour on the surface, a pair the contrast check holds at 4.5:1.
    `.site-notice{background:${color(c.surface)};color:${color(c.text)};border-bottom:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.highlight)};padding:${unit(0.5)} ${unit(1.25)};font-weight:600}`,
    ".site-notice p{margin:0;max-width:62rem}",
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
        ${
          look.notice === undefined
            ? ""
            : html`<aside class="site-notice" aria-label="Notice">
                <p>${look.notice}</p>
              </aside>`
        }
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

/** What a news or events address asks for (T-088j2), or undefined when it isn't one. */
export type NewsAddress =
  | { readonly kind: "news"; readonly page: number }
  | { readonly kind: "post"; readonly slug: string }
  | { readonly kind: "events"; readonly page: number }
  | { readonly kind: "event"; readonly id: string };

/** The most pages of news or events reached by `?page=`. */
export const MAX_NEWS_PAGES = 50;

/**
 * `/news`, `/news/<slug>`, `/events` and `/events/<id>` (a trailing slash
 * ignored); the lists take `?page=N` (1 to `MAX_NEWS_PAGES`), once. Anything
 * else under them, a malformed or repeated page, or a page on one item, is
 * undefined: the same page-not-found page as every unknown path.
 */
export function newsAddressOf(url: string | undefined): NewsAddress | undefined {
  if (url === undefined) return undefined;
  const [rawPath = "", query = ""] = url.split("#", 1)[0]?.split("?", 2) ?? [];
  let path: string;
  try {
    path = decodeURIComponent(rawPath);
  } catch {
    return undefined;
  }
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  const parts = path.split("/").slice(1);
  if (parts[0] !== "news" && parts[0] !== "events") return undefined;
  const params = new URLSearchParams(query);
  const pages = params.getAll("page");
  if (pages.length > 1) return undefined;
  let page = 1;
  if (pages.length === 1) {
    const text = pages[0] ?? "";
    if (!/^[1-9][0-9]{0,2}$/.test(text) || Number(text) > MAX_NEWS_PAGES) return undefined;
    page = Number(text);
  }
  if (parts.length === 1) return { kind: parts[0] === "news" ? "news" : "events", page };
  if (parts.length !== 2 || pages.length > 0) return undefined;
  const item = parts[1] ?? "";
  if (parts[0] === "news") return isNewsSlug(item) ? { kind: "post", slug: item } : undefined;
  return isRecordId(item) ? { kind: "event", id: item } : undefined;
}

/** A post's day, written out ("1 December 2026"). */
export function newsDay(date: string): string {
  const p = partsOf(new Date(`${date}T00:00:00Z`), "UTC", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return `${p.day ?? ""} ${p.month ?? ""} ${p.year ?? ""}`;
}

/** The parts of `date` in `zone` that `options` asks for, by type. */
function partsOf(
  date: Date,
  zone: string,
  options: Intl.DateTimeFormatOptions,
): Partial<Record<Intl.DateTimeFormatPartTypes, string>> {
  const out: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zone }).formatToParts(
    date,
  )) {
    out[part.type] = part.value;
  }
  return out;
}

/** "Thursday 10 December 2026" in `zone`, put together from parts (ICU's punctuation varies). */
function dayIn(date: Date, zone: string): string {
  const p = partsOf(date, zone, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return `${p.weekday ?? ""} ${p.day ?? ""} ${p.month ?? ""} ${p.year ?? ""}`;
}

/** "18:00" in `zone`. */
function timeIn(date: Date, zone: string): string {
  const p = partsOf(date, zone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${p.hour ?? ""}:${p.minute ?? ""}`;
}

/** An event's time in the organization's zone ("Thursday 10 December 2026, 12:00 to 13:30 CST"). */
export function eventTime(event: SiteEvent, timeZone: string): string {
  let zone = timeZone;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
  } catch {
    zone = "UTC";
  }
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  // The zone's short name as American English writes it ("CST"; British English gives "GMT-6").
  const name =
    new Intl.DateTimeFormat("en-US", { timeZoneName: "short", timeZone: zone })
      .formatToParts(end)
      .find((p) => p.type === "timeZoneName")?.value ?? zone;
  const first = `${dayIn(start, zone)}, ${timeIn(start, zone)}`;
  return dayIn(start, zone) === dayIn(end, zone)
    ? `${first} to ${timeIn(end, zone)} ${name}`
    : `${first} to ${dayIn(end, zone)}, ${timeIn(end, zone)} ${name}`;
}

function pager(base: string, page: number, more: boolean): SafeHtml | string {
  if (page <= 1 && !more) return "";
  return html`<nav class="pager" aria-label="Pages">
    ${page > 1 ? html`<a href="${base}?page=${page - 1}" rel="prev">Newer</a>` : ""}
    ${
      more && page < MAX_NEWS_PAGES
        ? html`<a href="${base}?page=${page + 1}" rel="next">Older</a>`
        : ""
    }
  </nav>`;
}

/** The site's news (T-088j2): one page of published posts, newest first. */
export function newsListPage(
  look: Look,
  list: { readonly posts: readonly NewsPost[]; readonly page: number; readonly more: boolean },
): PageReply {
  const items = list.posts.map(
    (post) =>
      html`<li>
        <h2><a href="/news/${post.slug}">${post.title}</a></h2>
        <p class="muted"><time datetime="${post.date}">${newsDay(post.date)}</time></p>
        <p>${post.paragraphs[0] ?? ""}</p>
      </li>`,
  );
  return pageReply(
    200,
    layout(look, {
      title: "News",
      main: html`<h1>News</h1>
        ${
          list.posts.length === 0
            ? html`<p>There is no news yet.</p>`
            : html`<ul class="news-list">
                ${items}
              </ul>`
        }
        ${pager("/news", list.page, list.more)}`,
    }),
  );
}

/** One published news post (T-088j2). */
export function newsPostPage(look: Look, post: NewsPost): PageReply {
  return pageReply(
    200,
    layout(look, {
      title: post.title,
      main: html`<article>
        <h1>${post.title}</h1>
        <p class="muted"><time datetime="${post.date}">${newsDay(post.date)}</time></p>
        ${post.paragraphs.map((p) => html`<p>${p}</p>`)}
        <p><a href="/news">All news</a></p>
      </article>`,
    }),
  );
}

/** The site's coming events (T-088j2): published ones not yet over, soonest first. */
export function eventsListPage(
  look: Look,
  list: {
    readonly events: readonly { readonly id: string; readonly event: SiteEvent }[];
    readonly page: number;
    readonly more: boolean;
    readonly timeZone: string;
  },
): PageReply {
  const items = list.events.map(
    ({ id, event }) =>
      html`<li>
        <h2><a href="/events/${id}">${event.title}</a></h2>
        <p>
          <time datetime="${event.startsAt}">${eventTime(event, list.timeZone)}</time>${
            event.place === undefined ? "" : html`<br />${event.place}`
          }
        </p>
      </li>`,
  );
  return pageReply(
    200,
    layout(look, {
      title: "Events",
      main: html`<h1>Events</h1>
        ${
          list.events.length === 0
            ? html`<p>There are no events coming up.</p>`
            : html`<ul class="news-list">
                ${items}
              </ul>`
        }
        ${pager("/events", list.page, list.more)}`,
    }),
  );
}

/** One published event (T-088j2), its time in the organization's zone. */
export function eventPage(look: Look, event: SiteEvent, timeZone: string): PageReply {
  return pageReply(
    200,
    layout(look, {
      title: event.title,
      main: html`<article>
        <h1>${event.title}</h1>
        <p><time datetime="${event.startsAt}">${eventTime(event, timeZone)}</time></p>
        ${event.place === undefined ? "" : html`<p>${event.place}</p>`}
        ${event.paragraphs.map((p) => html`<p>${p}</p>`)}
        <p><a href="/events">All events</a></p>
      </article>`,
    }),
  );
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
  /** The bundled font files (T-081b); read from `packages/api/fonts` when not given. */
  readonly fonts?: PublicFonts;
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
  /** The clock the notice is shown by (T-088b); the rate limiter's too. */
  const now = (): number => (options.clock ?? Date.now)();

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

  /**
   * A news or events page (T-088j2): published posts and events only, each
   * checked by core again (one core refuses is left out of a list, and its
   * own address is the page-not-found page). `undefined`: nothing there.
   */
  const newsPage = async (
    site: PublicSite,
    look: Look,
    address: NewsAddress,
  ): Promise<PageReply | undefined | "unavailable"> => {
    if (!slots.take()) return "unavailable";
    try {
      const at = { organizationId: site.organizationId, siteId: site.siteId };
      switch (address.kind) {
        case "news": {
          const list = await readPublicNews(
            options.db,
            at.organizationId,
            at.siteId,
            address.page,
            timeLimit,
          );
          if (list === undefined) return undefined;
          if (address.page > 1 && list.posts.length === 0) return undefined;
          const posts = list.posts.flatMap((doc) => {
            const post = validateNewsPost(doc);
            return post.ok ? [post.value] : [];
          });
          return newsListPage(look, { posts, page: address.page, more: list.more });
        }
        case "post": {
          const doc = await readPublicNewsPost(
            options.db,
            at.organizationId,
            at.siteId,
            address.slug,
            timeLimit,
          );
          const post = doc === undefined ? undefined : validateNewsPost(doc);
          return post?.ok === true && post.value.slug === address.slug
            ? newsPostPage(look, post.value)
            : undefined;
        }
        case "events": {
          const list = await readPublicEvents(
            options.db,
            at.organizationId,
            at.siteId,
            new Date(now()),
            address.page,
            timeLimit,
          );
          if (list === undefined) return undefined;
          if (address.page > 1 && list.events.length === 0) return undefined;
          const events = list.events.flatMap(({ id, document }) => {
            const event = validateSiteEvent(document);
            return event.ok ? [{ id, event: event.value }] : [];
          });
          return eventsListPage(look, {
            events,
            page: address.page,
            more: list.more,
            timeZone: list.timeZone,
          });
        }
        case "event": {
          const found = await readPublicEvent(
            options.db,
            at.organizationId,
            at.siteId,
            address.id,
            timeLimit,
          );
          const event = found === undefined ? undefined : validateSiteEvent(found.document);
          return found !== undefined && event?.ok === true
            ? eventPage(look, event.value, found.timeZone)
            : undefined;
        }
      }
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicNews",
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
          return siteCss(lookOf(stored, logoServed(stored), now()));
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
        return stored === undefined
          ? undefined
          : itemPage(lookOf(stored, logoServed(stored), now()), view);
      },
      async notFound(site) {
        const stored = await read(site);
        return stored === undefined
          ? undefined
          : notFoundPage(lookOf(stored, logoServed(stored), now()));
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
      const look = lookOf(stored, logoServed(stored), now());
      // The site's news and events (T-088j2, D-176)?
      const news = newsAddressOf(request.url);
      if (news !== undefined) {
        const drawn = await newsPage(site, look, news);
        if (drawn === "unavailable") return undefined;
        return drawn ?? notFoundPage(look);
      }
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
