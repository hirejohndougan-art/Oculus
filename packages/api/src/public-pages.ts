/**
 * The public sites' server-built pages: the site's look, the shared layout
 * and the page-not-found page (T-080a, D-147); the site's menus in the
 * layout and its own pages at their addresses (T-084d3, D-159, D-161). Later parts add the item,
 * collection, finding-aid, search and browse, entity, restricted and
 * password pages on the same layout.
 *
 * - **The look** is read through the public reader only
 *   (`readPublicSiteLook`, 0150): the site's name, its theme and adjustments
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
 * - **Legal pages** (T-088d, D-170): the footer links, on every page, to
 *   each of the site's live pages at a legal page's fixed place (privacy,
 *   terms of use, accessibility), with the fixed label, in fixed order.
 * - **Page not found** (D-133): for a request on a public host that asks
 *   for a page (`wantsPage`), every other path nothing answers gets the
 *   same 404 page, byte for byte; a request for data gets the JSON 404 as
 *   before.
 * - **The password page and the restricted page** (T-080f1, D-152): what
 *   every page request on a locked or restricted site gets, whatever its
 *   path. They name the site only, never a record (D-133), and are `403`.
 * - **The gate** (T-080f3, D-152; `gate`, given to `buildServer` as
 *   `publicGate`): before every route and the page-not-found page, a site
 *   whose public access is `password` (and no valid visitor cookie) or
 *   `restricted` answers that page, or one JSON `403` (`site_locked`,
 *   `site_restricted`) for data, the same for every path. `/site.css`,
 *   `/site/logo` and the unlock post stay served. The setting and the
 *   unlocks are read on the writer's pool (`accessDb`), never the reader's.
 * - **The unlock** (`POST /site/unlock`): an 8 KiB HTML form on the site's
 *   own host (the server's Origin check), the site's password and the path
 *   to go back to; the right one sets `__Host-oculus_visitor` (7 days) and
 *   answers `303` to `safeReturnPath`; otherwise the password page says why.
 */
import { createHash } from "node:crypto";
import {
  DEED_FORM_LIMITS,
  VISITOR_UNLOCK_SECONDS,
  cleanFileName,
  contrastReport,
  isRecordId,
  DEFAULT_STARTER_THEME_KEY,
  effectiveTheme,
  starterTheme,
  isPageAddress,
  noticeRunning,
  legalPagesAmong,
  validateSiteHeaderFooter,
  validateSiteMenus,
  validateSitePage,
  validateTheme,
  validateThemeAdjustments,
  type HeaderFooterBlock,
  type MenuItem,
  type SitePage,
  type Theme,
  type ThemeColorRole,
  type RecordId,
  type ThemeFont,
} from "@oculus/core";
import {
  DEED_FORM_FILE_MAX_BYTES,
  MAX_PUBLIC_SEARCH_OFFSET,
  MAX_PUBLIC_SEARCH_QUERY,
  facetsOfSearch,
  isDecade,
  isFacetValue,
  readPublicRecord,
  readPublicRecordContents,
  searchShownOnSite,
  readPublicRecordsNaming,
  readPublicRecordFiles,
  readPublicSiteLook,
  isDatabaseTimeout,
  listShownOnSite,
  readPublicAccess,
  unlockSiteForVisitor,
  visitorUnlocked,
  readPublicSitePage,
  type FacetCount,
  type PublicSearchFilters,
  type SearchFacets,
  type Database,
  type PublicSiteLook,
  type ShownRecord,
  type PublicFile,
  type PublicSitePage,
} from "@oculus/db";
import { OCULUS_COOKIES, readOculusCookie } from "./cookies.js";
import type { PublicGateAnswer, PublicGateRequest } from "./server.js";
import {
  DEED_FORM_ACTOR,
  shownScanState,
  type FileStore,
  type RecordService,
  type ServiceContext,
} from "@oculus/service";
import { StreamCounter } from "./download-limits.js";
import {
  FormSeal,
  answersFromForm,
  deedFormPage,
  deedReceivedPage,
  type DeedFormState,
} from "./deed-form-page.js";
import { SIGN_SCRIPT } from "./deed-sign-script.js";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import {
  html,
  pageBodyWith,
  pageReply,
  scriptAsset,
  wantsPage,
  type PageReply,
  type SafeHtml,
} from "./pages.js";
import { editorBar, landingPath, type EditorPasses } from "./editor-bar.js";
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
import type { OculusRequest, OculusRoute, OculusReply } from "./routes.js";
import { MIN_DOWNLOAD_BYTES, MIN_DOWNLOAD_WINDOW_MS, type ApiLogRecord } from "./staff-api.js";

/** The drawing pad's script, made once. */
const SIGN_ASSET = scriptAsset(SIGN_SCRIPT);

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
  /** The footer's links to the site's live legal pages (T-088d, D-170). */
  readonly legal?: readonly DrawnLink[];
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

/**
 * The footer's links to the site's live legal pages (T-088d, D-170): each
 * of `LEGAL_PAGES` whose fixed place a live page holds, in that order, with
 * its fixed label. Only addresses that are page addresses count.
 */
function legalOf(stored: PublicSiteLook): readonly DrawnLink[] {
  const addresses = Object.values(stored.pageAddresses ?? {}).filter((a) => isPageAddress(a));
  return Object.freeze(
    legalPagesAmong(addresses).map((l) => Object.freeze({ label: l.label, href: l.address })),
  );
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

/** Parts listed on one page of an archival unit's contents (T-080c). */
export const CONTENTS_PAGE = 25;
/** A finding aid's tree: at most this many parts, this many levels deep. */
export const TREE_PARTS = 100;
export const TREE_DEPTH = 3;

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

// Maps, not objects: a name outside the list (`constructor`) finds nothing.
const SPACING: ReadonlyMap<string, number> = new Map([
  ["compact", 0.75],
  ["regular", 1],
  ["roomy", 1.35],
]);
const RULES: ReadonlyMap<string, string> = new Map([
  ["none", "none"],
  ["thin", "1px solid"],
  ["thick", "4px solid"],
  ["double", "4px double"],
]);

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
  const legal = legalOf(stored);
  const base = {
    siteName: stored.siteName,
    logo,
    ...(menus === undefined ? {} : { menus }),
    ...(headerFooter === undefined ? {} : { headerFooter }),
    ...(notice === undefined ? {} : { notice }),
    ...(legal.length === 0 ? {} : { legal }),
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
  const space = SPACING.get(look.shape.spacing) ?? 1;
  const unit = (n: number) => `${(n * space).toFixed(3)}rem`;
  const rule = (name: string) => RULES.get(name) ?? "none";
  const font = (name: string): string => {
    // T-081b's stacks (the bundled family first); a name outside D-132's
    // list (`constructor`) finds no text there, and nothing is written.
    const stack: unknown = fontStack(name as ThemeFont);
    if (typeof stack !== "string") throw new Error("not a font");
    return stack;
  };
  const weight = (value: number): string => {
    if (!Number.isInteger(value) || value < 100 || value > 900) throw new Error("not a weight");
    return String(value);
  };
  return [
    ...fontFaces([look.fonts.heading, look.fonts.body, look.fonts.mono]),
    ":root{color-scheme:light}",
    `html{font-size:${px(look.text.baseSize, 16, 22)}}`,
    `body{margin:0;background:${color(c.page)};color:${color(c.text)};font-family:${font(look.fonts.body)};line-height:1.6}`,
    `h1,h2,h3{color:${color(c.heading)};font-family:${font(look.fonts.heading)};font-weight:${weight(look.text.headingWeight)};text-transform:${look.text.headingCase === "uppercase" ? "uppercase" : "none"};line-height:1.25}`,
    `a{color:${color(c.link)};text-decoration:underline}`,
    `a:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    `code,pre{font-family:${font(look.fonts.mono)}}`,
    `.skip{position:absolute;left:-10000px;top:0;background:${color(c.accent)};color:${color(c.onAccent)};padding:${unit(0.5)}}`,
    ".skip:focus{left:0;z-index:1}",
    `.site-header{background:${color(c.headerBackground)};color:${color(c.headerText)};padding:${unit(1)} ${unit(1.25)};border-bottom:${rule(look.header.rule)} ${color(c.border)};display:flex;gap:${unit(1)};align-items:center;${look.header.style === "centered" ? "justify-content:center;text-align:center" : ""}}`,
    `.site-header a{color:${color(c.headerTitle)};text-decoration:none;font-family:${font(look.fonts.heading)};font-size:1.4rem;font-weight:${weight(look.text.headingWeight)}}`,
    ".site-logo{max-height:3.5rem;width:auto;height:auto}",
    `main{max-width:62rem;margin:0 auto;padding:${unit(2)} ${unit(1.25)}}`,
    `.panel{background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(1.25)}}`,
    `.muted{color:${color(c.muted)}}`,
    `.site-footer{background:${color(c.footerBackground)};color:${color(c.footerText)};border-top:${rule(look.footer.rule)} ${color(c.border)};padding:${unit(1.25)};font-size:0.9rem}`,
    `.site-footer a{color:${color(c.footerText)}}`,
    ".site-header{flex-wrap:wrap}.site-header .site-blocks{flex-basis:100%}",
    `.site-blocks p{margin:${unit(0.25)} 0}`,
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
    // Contents of an archival unit (T-080c): a list, a grid or a tree.
    `.contents.grid{list-style:none;padding:0;display:grid;gap:${unit(0.75)};grid-template-columns:repeat(auto-fill,minmax(14rem,1fr))}`,
    `.contents.grid li{background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.75)}}`,
    `.tree{padding-left:${unit(1.25)}}`,
    `.pager{display:flex;gap:${unit(1)};margin-top:${unit(1)}}`,
    `.browse{padding-left:${unit(1.25)}}`,
    `label{display:block;font-weight:600;margin-bottom:${unit(0.25)}}`,
    `input[type=password]{font:inherit;color:${color(c.text)};background:${color(c.inputBackground)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.5)};width:100%;max-width:24rem;box-sizing:border-box}`,
    `input:focus-visible,button:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    `input[aria-invalid=true]{border-color:${color(c.highlight)};border-width:2px}`,
    `button{font:inherit;font-weight:600;color:${color(c.onAccent)};background:${color(c.accent)};border:0;border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.5)} ${unit(1.25)};margin-top:${unit(0.75)};cursor:pointer}`,
    `.error{color:${color(c.highlight)};font-weight:600}`,
    `.site-nav ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)} ${unit(1.25)}}`,
    `.site-header .site-nav a{font-size:1rem;font-weight:400;text-transform:${look.text.navigationCase === "uppercase" ? "uppercase" : "none"};text-decoration:underline}`,
    `.site-footer .site-nav{margin-bottom:${unit(0.75)}}`,
    `.site-footer .site-nav[aria-label="Legal"] ul{gap:${unit(0.25)} ${unit(1)};font-size:0.85rem}`,
    `.page-links{padding-left:1.25rem}`,
    // The edit bar (T-087a, D-166): the skip link's checked pair of colours.
    `.editor-bar{background:${color(c.accent)};color:${color(c.onAccent)};display:flex;flex-wrap:wrap;gap:${unit(0.5)} ${unit(1.25)};align-items:center;padding:${unit(0.5)} ${unit(1.25)}}`,
    ".editor-bar p,.editor-bar form{margin:0}",
    `.editor-bar a,.editor-bar button{color:${color(c.onAccent)};text-decoration:underline;font:inherit}`,
    `.editor-bar button{background:transparent;border:1px solid ${color(c.onAccent)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.125)} ${unit(0.5)};cursor:pointer}`,
    `.editor-bar a:focus-visible,.editor-bar button:focus-visible{outline:3px solid ${color(c.onAccent)};outline-offset:2px}`,
    // The deed of gift form (T-067c1): fields, problems beside them, and the honeypot out of sight.
    `.field{margin:${unit(1)} 0}.field label,.field legend{display:block;font-weight:700}`,
    `.field input[type=text],.field input[type=email],.field input[type=tel],.field input[type=date],.field textarea,.items input{width:100%;max-width:40rem;box-sizing:border-box;padding:${unit(0.4)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};background:${color(c.inputBackground)};color:${color(c.text)};border-radius:${px(look.shape.corner, 0, 12)}}`,
    `.problem{color:${color(c.highlight)};font-weight:700}`,
    ".trap{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}",
    // The signature pad (T-067c2a): as wide as the fields, never wider than the screen; drawing doesn't scroll.
    `.sign-pad{display:block;width:100%;max-width:40rem;height:auto;aspect-ratio:10/3;box-sizing:border-box;touch-action:none;background:${color(c.inputBackground)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)};margin:${unit(0.5)} 0}`,
    // Steps and the language choice (T-067c2b).
    `.step{margin:${unit(1)} 0}.step-count{font-weight:700}.step-nav{display:flex;gap:${unit(0.75)};margin-top:${unit(1)}}`,
    `.languages ul{list-style:none;margin:0 0 ${unit(1)};padding:0;display:flex;flex-wrap:wrap;gap:${unit(1)}}.languages [aria-current]{font-weight:700;text-decoration:none}`,
    "[hidden]{display:none!important}",
    // Files sent with the form (T-067c2c2).
    `.files input[type=file]{display:block;margin:${unit(0.5)} 0}.file-list{margin:${unit(0.5)} 0;padding-left:${unit(1.25)}}.file-list button{margin-left:${unit(0.5)};padding:${unit(0.2)} ${unit(0.6)}}.file-status{min-height:1.6em}`,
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
        <!--oculus-editor-bar-->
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
          ${nav("Legal", look.legal)}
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
    { editPageId: page.id },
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

/**
 * Logo streams one client address may have open at once (Stage 2 review):
 * more than a published file's four, since every visitor behind one address
 * loads the logo with a page, but never without end.
 */
export const MAX_LOGO_STREAMS = 16;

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
        ${contents === undefined ? "" : contentsHtml(look, view.recordId, contents)}
        ${naming === undefined ? "" : namingHtml(view.recordId, naming)}
      </article>`,
    }),
  );
}

/** One record on the browse page: its address and public title. */
export interface BrowseEntry {
  readonly id: string;
  readonly title: string;
  /** Its public type and date, when its public output has them. */
  readonly type?: string;
  readonly date?: string;
}

/** How many records a browse page lists. */
export const BROWSE_PAGE_SIZE = 20;

/**
 * The site's browse page (T-080d1): the records it shows, most recently
 * changed first, each linking to its page, and a link to the next page.
 * Every title is the record's public title, escaped.
 */
export function browsePage(
  look: Look,
  entries: readonly BrowseEntry[],
  next: string | undefined,
  first: boolean,
): PageReply {
  const list =
    entries.length === 0
      ? html`<p class="muted">
          ${first ? "Nothing has been published here yet." : "There are no more records."}
        </p>`
      : entryList(entries, "browse");
  return pageReply(
    200,
    layout(look, {
      title: first ? "Browse" : "Browse, more",
      main: html`<h1>Browse the collection</h1>
        <p class="muted">Recently added and changed records first.</p>
        <nav aria-label="Records">${list}</nav>
        ${
          next === undefined
            ? ""
            : html`<p><a href="/browse?before=${next}" rel="next">More records</a></p>`
        }
        ${first ? "" : html`<p><a href="/browse">Back to the start</a></p>`}`,
    }),
  );
}

/** How many hits a search page lists. */
export const SEARCH_PAGE_SIZE = 20;
/** The last search page there is: no further than `MAX_PUBLIC_SEARCH_OFFSET` hits in. */
export const MAX_SEARCH_PAGE = Math.floor(MAX_PUBLIC_SEARCH_OFFSET / SEARCH_PAGE_SIZE) + 1;

/** What the search page shows: nothing asked yet, a search too long to run, or hits. */
export type SearchOutcome =
  | { readonly kind: "form" }
  | { readonly kind: "too_long"; readonly query: string }
  | {
      readonly kind: "hits";
      readonly query: string;
      readonly filters: PublicSearchFilters;
      readonly entries: readonly BrowseEntry[];
      readonly page: number;
      readonly more: boolean;
      /** Counts of the hits' facet values (T-080d3); left out when they couldn't be read. */
      readonly facets?: SearchFacets;
    };

/** The address of a search: the words, the facets chosen, and the page past the first. */
export function searchHref(query: string, filters: PublicSearchFilters, page = 1): string {
  const parts: string[] = [];
  if (query !== "") parts.push(`q=${encodeURIComponent(query)}`);
  if (filters.type !== undefined) parts.push(`type=${encodeURIComponent(filters.type)}`);
  if (filters.subject !== undefined) parts.push(`subject=${encodeURIComponent(filters.subject)}`);
  if (filters.decade !== undefined) parts.push(`decade=${String(filters.decade)}`);
  if (page > 1) parts.push(`page=${String(page)}`);
  return parts.length === 0 ? "/search" : `/search?${parts.join("&")}`;
}

const DCMI_TYPE = "http://purl.org/dc/dcmitype/";

/** A facet value as a visitor reads it: a DCMI type's name, a decade as "1950s". */
function facetLabel(facet: keyof PublicSearchFilters, value: string | number): string {
  if (facet === "decade") return `${String(value)}s`;
  const text = String(value);
  return facet === "type" && text.startsWith(DCMI_TYPE)
    ? text.slice(DCMI_TYPE.length).replace(/([a-z])([A-Z])/g, "$1 $2")
    : text;
}

const FACET_HEADINGS: Readonly<Record<keyof PublicSearchFilters, string>> = Object.freeze({
  type: "Type",
  subject: "Subject",
  decade: "Date",
});

function facetPanel(query: string, filters: PublicSearchFilters, facets: SearchFacets): SafeHtml {
  const groups: [keyof PublicSearchFilters, readonly FacetCount[]][] = [
    ["type", facets.types],
    ["subject", facets.subjects],
    ["decade", facets.decades],
  ];
  const shown = groups.filter(
    ([facet, counts]) => filters[facet] === undefined && counts.length > 0,
  );
  if (shown.length === 0) return html``;
  return html`<nav aria-label="Narrow the results" class="facets">
    <h2>Narrow the results</h2>
    ${shown.map(
      ([facet, counts]) =>
        html`<h3>${FACET_HEADINGS[facet]}</h3>
          <ul>
            ${counts.map((c) => {
              const value = facet === "decade" ? Number(c.value) : c.value;
              return html`<li>
                <a href="${searchHref(query, { ...filters, [facet]: value })}"
                  >${facetLabel(facet, value)}</a
                >
                <span class="muted">(${c.count})</span>
              </li>`;
            })}
          </ul>`,
    )}
  </nav>`;
}

/** The facets chosen in `filters`, with their values, in a fixed order. */
function chosenOf(filters: PublicSearchFilters): [keyof PublicSearchFilters, string | number][] {
  return (["type", "subject", "decade"] as const).flatMap((facet) => {
    const value = filters[facet];
    return value === undefined
      ? []
      : [[facet, value] as [keyof PublicSearchFilters, string | number]];
  });
}

/** `filters` without `facet`. */
function without(
  filters: PublicSearchFilters,
  facet: keyof PublicSearchFilters,
): PublicSearchFilters {
  return Object.fromEntries(Object.entries(filters).filter(([key]) => key !== facet));
}

function chosenFilters(query: string, filters: PublicSearchFilters): SafeHtml {
  const chosen = chosenOf(filters);
  if (chosen.length === 0) return html``;
  return html`<ul class="chosen" aria-label="Chosen">
    ${chosen.map(
      ([facet, value]) =>
        html`<li>
          ${FACET_HEADINGS[facet]}: ${facetLabel(facet, value)}
          <a href="${searchHref(query, without(filters, facet))}">Remove</a>
        </li>`,
    )}
  </ul>`;
}

function entryList(entries: readonly BrowseEntry[], className: string): SafeHtml {
  return html`<ul class="${className}">
    ${entries.map(
      (e) =>
        html`<li>
          <a href="/records/${e.id}">${e.title}</a>
          ${
            e.type === undefined && e.date === undefined
              ? ""
              : html`<span class="muted"
                  >${[e.type, e.date].filter((x) => x !== undefined).join(", ")}</span
                >`
          }
        </li>`,
    )}
  </ul>`;
}

/**
 * The site's search page (T-080d2): a search form (no script) and, for a
 * search, the matching records the site shows, best match first, each
 * linking to its page, with a link to the next page. What the visitor typed
 * comes back only escaped, in the form and the heading.
 */
export function searchPage(look: Look, outcome: SearchOutcome): PageReply {
  const query = outcome.kind === "form" ? "" : outcome.query;
  const filters = outcome.kind === "hits" ? outcome.filters : {};
  // The chosen facets go with the next search, so typing new words keeps them.
  const kept = chosenOf(filters).map(
    ([facet, value]) => html`<input type="hidden" name="${facet}" value="${String(value)}" />`,
  );
  const form = html`<form action="/search" method="get" role="search">
    <label for="q">Search the collection</label>
    <input id="q" name="q" type="search" maxlength="${MAX_PUBLIC_SEARCH_QUERY}" value="${query}" />
    ${kept}
    <button type="submit">Search</button>
  </form>`;
  let results: SafeHtml | string = "";
  if (outcome.kind === "too_long") {
    results = html`<p role="status">
      That search is too long. Use at most ${MAX_PUBLIC_SEARCH_QUERY} characters.
    </p>`;
  } else if (outcome.kind === "hits") {
    const { entries, page, more, facets } = outcome;
    const heading = query === "" ? "Results" : `Results for “${query}”`;
    results = html`<h2>${heading}${page > 1 ? html`, page ${page}` : ""}</h2>
      ${chosenFilters(query, filters)}
      ${
        entries.length === 0
          ? html`<p class="muted" role="status">
              ${page === 1 ? "No records match that search." : "There are no more results."}
            </p>`
          : html`<nav aria-label="Results">${entryList(entries, "browse")}</nav>`
      }
      ${
        more && page < MAX_SEARCH_PAGE
          ? html`<p>
              <a href="${searchHref(query, filters, page + 1)}" rel="next">More results</a>
            </p>`
          : ""
      }
      ${
        page > 1
          ? html`<p><a href="${searchHref(query, filters)}">Back to the first results</a></p>`
          : ""
      }
      ${facets === undefined || page > 1 ? "" : facetPanel(query, filters, facets)}`;
  }
  const title =
    outcome.kind !== "hits" ? "Search" : query === "" ? "Search results" : `Search: ${query}`;
  return pageReply(
    200,
    layout(look, {
      title,
      main: html`<h1>Search</h1>
        ${form} ${results}
        <p><a href="/browse">Browse every record</a></p>`,
    }),
  );
}

/**
 * The facets chosen in a search's address: one value of each at most, each a
 * value the index could hold (`isFacetValue`; a decade as a multiple of 10).
 */
export function parseSearchFilters(
  query: Readonly<Record<string, unknown>>,
): PublicSearchFilters | "bad" {
  // `null`: given, but not as one text (repeated, say).
  const one = (name: string): string | undefined | null => {
    const raw = query[name];
    if (raw === undefined) return undefined;
    return typeof raw === "string" ? raw : null;
  };
  const type = one("type");
  const subject = one("subject");
  const decadeText = one("decade");
  if (type === null || subject === null || decadeText === null) return "bad";
  if (type !== undefined && !isFacetValue(type)) return "bad";
  if (subject !== undefined && !isFacetValue(subject)) return "bad";
  let decade: number | undefined;
  if (decadeText !== undefined) {
    if (!/^(0|[1-9][0-9]{0,2}0)$/.test(decadeText)) return "bad";
    decade = Number(decadeText);
    if (!isDecade(decade)) return "bad";
  }
  return {
    ...(type === undefined ? {} : { type }),
    ...(subject === undefined ? {} : { subject }),
    ...(decade === undefined ? {} : { decade }),
  };
}

/** A search page number in a URL: 1 to `MAX_SEARCH_PAGE`, no leading zero. */
export function parseSearchPage(value: string | undefined): number | "bad" {
  if (value === undefined) return 1;
  if (!/^[1-9][0-9]{0,2}$/.test(value)) return "bad";
  const page = Number(value);
  return page > MAX_SEARCH_PAGE ? "bad" : page;
}

/** A browse paging point in a URL: `<stamp>_<record ID>`, from a listed (public) record. */
const BROWSE_POINT =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)_([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;

export function parseBrowsePoint(value: string | undefined): ShownRecord | "bad" | undefined {
  if (value === undefined) return undefined;
  const m = BROWSE_POINT.exec(value);
  if (m?.[1] === undefined || m[2] === undefined || Number.isNaN(Date.parse(m[1]))) return "bad";
  return { stamp: m[1], id: m[2] };
}

/** The longest return path the password form carries back. */
export const RETURN_PATH_MAX = 2048;

/**
 * Where a visitor goes after unlocking a site: a path on this same host
 * (with its query), or `/`. Anything that could leave the host (`//x`,
 * `/\x`, a scheme, a backslash or a control character anywhere), or is
 * too long, is `/`: never an open redirect.
 */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > RETURN_PATH_MAX) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  // Browsers read a backslash as "/", and URL parsers drop tabs and newlines.
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (ch === "\\" || code < 0x20 || code === 0x7f) return "/";
  }
  let url: URL;
  try {
    url = new URL(value, "http://site.invalid");
  } catch {
    return "/";
  }
  if (url.origin !== "http://site.invalid") return "/";
  // "/.//x" is "//x" once dot segments go: checked again after parsing.
  const path = `${url.pathname}${url.search}`;
  return path.startsWith("//") || path.length > RETURN_PATH_MAX ? "/" : path;
}

/** What the password page tells the visitor, besides asking. */
export type PasswordPageState =
  | { readonly kind: "ask" }
  | { readonly kind: "wrong" }
  | { readonly kind: "throttled"; readonly retryAfterSeconds: number };

/**
 * The password page (D-152, D-133): what every page request on a site with
 * a password gets until the visitor has entered it, whatever the path, so
 * it never tells whether anything is there. It names the site only. The
 * form posts the password and the path to come back to (`safeReturnPath`)
 * to `/site/unlock` on the same host (the page's policy allows forms to
 * this origin only). `403`, not `401`: there is no HTTP authentication
 * scheme to name in `WWW-Authenticate` (RFC 9110 §15.5.2).
 */
export function passwordPage(
  look: Look,
  options: { readonly state: PasswordPageState; readonly returnTo: string },
): PageReply {
  const state = options.state;
  const returnTo = safeReturnPath(options.returnTo);
  let error: SafeHtml | string = "";
  if (state.kind === "wrong") {
    error = html`<p class="error" id="password-error">
      That password isn't right. Check it and try again.
    </p>`;
  } else if (state.kind === "throttled") {
    const seconds = Number.isFinite(state.retryAfterSeconds)
      ? Math.max(1, Math.ceil(state.retryAfterSeconds))
      : 60;
    const minutes = Math.ceil(seconds / 60);
    error = html`<p class="error" id="password-error">
      Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}, then try again.
    </p>`;
  }
  const invalid =
    state.kind === "ask" ? "" : html` aria-invalid="true" aria-describedby="password-error"`;
  return pageReply(
    403,
    layout(look, {
      title: `${state.kind === "ask" ? "" : "Error: "}This site needs a password`,
      main: html`<h1>This site needs a password</h1>
        <div class="panel">
          <p>
            ${look.siteName} shares this site with a small group of people. Enter the password you
            were given.
          </p>
          ${error}
          <form method="post" action="/site/unlock">
            <input type="hidden" name="return" value="${returnTo}" />
            <label for="site-password">Password</label>
            <input
              type="password"
              id="site-password"
              name="password"
              autocomplete="current-password"
              maxlength="1024"
              required${invalid}
            />
            <button type="submit">Open the site</button>
          </form>
          <p class="muted">Don't have it? Ask ${look.siteName} for it.</p>
        </div>`,
    }),
  );
}

/**
 * The restricted page (D-152, D-133): what every page request on a site a
 * site manager has closed to the public gets, whatever the path. The same
 * bytes for every path; it names the site only, never a record, and links
 * nowhere inside the site (all of it is closed). `403`.
 */
export function restrictedPage(look: Look): PageReply {
  return pageReply(
    403,
    layout(look, {
      title: "This site is restricted",
      main: html`<h1>This site is restricted</h1>
        <div class="panel">
          <p>
            ${look.siteName} has limited who can see this site. If you think you should be able to,
            ask ${look.siteName}.
          </p>
        </div>`,
    }),
  );
}

/** Where the password page's form posts (D-152). */
export const UNLOCK_PATH = "/site/unlock";

/** A gate answer as a route's result: the page, or a fixed refusal with its JSON code. */
function answerOf(answer: PublicGateAnswer): PageReply {
  if ("page" in answer) return answer.page;
  throw new Refusal(answer.status, answer.json.error);
}

export interface PublicPageOptions {
  /** The public reader's pool (D-080). */
  readonly db: Database;
  /**
   * The writer's pool, for a site's public access and visitors' unlocks
   * (T-080f3, D-152): a visitor's try writes counters and an unlock, which
   * the public reader can't. Without it there is no gate (tests of pages
   * alone); `buildAdminServer` always gives it.
   */
  readonly accessDb?: Database;
  readonly sites: readonly PublicSite[];
  /** The files folder, and the scanner's limit while scanning is on, for the logo. */
  readonly files?: {
    readonly store: FileStore;
    readonly scanLimitBytes?: number;
    /** Limits on the logo's streams (defaults: `MAX_LOGO_STREAMS` a client, the staff side's minimum rate); tests change them. */
    readonly logoStreams?: {
      readonly perClient?: number;
      readonly minBytes?: number;
      readonly windowMs?: number;
    };
  };
  readonly log?: (record: ApiLogRecord) => void;
  readonly rateLimits?: Partial<Record<RateBucket, number>>;
  readonly clock?: () => number;
  /**
   * The public record routes' limiter (`publicApiRoutes({ limiter })`), so
   * pages, the stylesheet and the logo count against the same per-client
   * `public` limit as record reads (D-147). Left out: one of its own.
   */
  readonly limiter?: SessionRateLimiter;
  readonly timeLimitMs?: number;
  /** The public pool's read slots, shared with the record reads and OAI-PMH. */
  readonly slots?: ReadSlots;
  /**
   * The staff connection, only to list which records a site shows (its
   * stored OAI datestamps, S-041) for the browse page (T-080d1); each is
   * then read through the public reader; and to search the public search
   * index (T-080d2) for IDs, each read the same way. Left out, `/browse`
   * and `/search` are 404.
   */
  readonly listDb?: Database;
  /** The bundled font files (T-081b); read from `packages/api/fonts` when not given. */
  readonly fonts?: PublicFonts;
  /**
   * The edit bar (T-087a, D-166): the passes the staff API makes, and the
   * admin's origin its links lead to. Without it no bar is ever shown.
   */
  readonly editor?: { readonly passes: EditorPasses; readonly adminOrigin: string };
  /**
   * The online deed of gift form (T-067c1): the service's form operations,
   * run as `system:deed-form`. Left out, no form is served.
   */
  readonly deedForms?: Pick<
    RecordService,
    | "deedFormForSite"
    | "submitDeedForm"
    | "mayAddDeedFormFile"
    | "addDeedFormFile"
    | "heldDeedFormFiles"
    | "removeDeedFormFile"
  >;
  /** The form seal's key (tests); a fresh random key per process otherwise. */
  readonly formSeal?: FormSeal;
}

/** The header carrying the form page's seal on a file upload or removal (T-067c2c2). */
export const FORM_SEAL_HEADER = "x-oculus-form-seal";
/** The header naming the file block a file is sent to. */
export const FILE_BLOCK_HEADER = "x-oculus-file-block";
/** Files sent (or taken off) per client address per hour (D-158), counted here. */
export const DEED_FORM_FILE_SENDS_PER_HOUR = 60;

/** The key a form's held files are kept under: the SHA-256 of its page's seal (D-158). */
export function formKeyOf(sealToken: string): string {
  return createHash("sha256").update(sealToken).digest("hex");
}

/** A refusal the form's script shows as it is: a code and plain words. */
function fileProblem(
  reply: { status(code: number): unknown },
  status: number,
  code: string,
  message: string,
): { readonly error: string; readonly message: string } {
  reply.status(status);
  return { error: code, message };
}

/** HTTP statuses for the service's file codes; anything else is 422. */
const FILE_STATUS: Readonly<Record<string, number>> = {
  not_permitted: 403,
  unknown_deed_template: 404,
  unknown_file: 404,
  unknown_block: 400,
  invalid_form: 400,
  invalid_file_name: 400,
  invalid_media_type: 400,
  file_too_large: 413,
  too_large_to_scan: 413,
  too_many_files: 413,
  form_files_too_large: 413,
  file_type_not_accepted: 415,
  files_unavailable: 503,
  quota_exceeded: 507,
  disk_full: 507,
};

/** The service's first problem, as `fileProblem` (its words are written for people). */
function serviceProblem(
  reply: { status(code: number): unknown },
  issues: readonly { readonly code: string; readonly message: string }[],
): { readonly error: string; readonly message: string } {
  const first = issues[0];
  const code = first?.code ?? "refused";
  return fileProblem(reply, FILE_STATUS[code] ?? 422, code, first?.message ?? "Not taken.");
}

/** A sent file's name (`x-oculus-file-name`, percent-encoded UTF-8); "untitled" when unusable. */
function fileNameOf(request: OculusRequest): string {
  const raw = request.headers["x-oculus-file-name"];
  if (typeof raw !== "string" || raw.length > 2048) return "untitled";
  try {
    return cleanFileName(decodeURIComponent(raw)) ?? "untitled";
  } catch {
    return "untitled";
  }
}

/** Deed forms taken per client address per hour, and per site per day (D-150), counted here. */
class FormCounter {
  readonly #counts = new Map<string, number[]>();
  readonly #clock: () => number;
  constructor(clock: () => number) {
    this.#clock = clock;
  }
  /** Whether one more is allowed under `limit` in `windowMs`; counts it when it is. */
  take(key: string, limit: number, windowMs: number): boolean {
    const now = this.#clock();
    const recent = (this.#counts.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      this.#counts.set(key, recent);
      return false;
    }
    recent.push(now);
    this.#counts.set(key, recent);
    // Bounded: the oldest key goes when there are too many.
    if (this.#counts.size > 50_000) {
      const oldest = this.#counts.keys().next().value;
      if (oldest !== undefined) this.#counts.delete(oldest);
    }
    return true;
  }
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
  /** The gate for `buildServer({ publicGate })` (T-080f3); `undefined` without `accessDb`. */
  readonly gate:
    ((request: PublicGateRequest) => Promise<PublicGateAnswer | undefined>) | undefined;
  /**
   * A page's body as sent on a public host (`buildServer({ pageBody })`):
   * with the edit bar for an editor of the host's site (D-166), else without.
   */
  readonly pageBody: (
    request: { readonly protocol: string; readonly host: string; readonly cookie: unknown },
    page: PageReply,
  ) => string;
} {
  const byOrigin = new Map(options.sites.map((site) => [site.origin, site]));
  const limiter =
    options.limiter ??
    new SessionRateLimiter({ ...DEFAULT_RATE_LIMITS, ...options.rateLimits }, options.clock);
  const log = options.log ?? (() => undefined);
  const clock = options.clock ?? Date.now;
  const seal = options.formSeal ?? new FormSeal();
  const counter = new FormCounter(clock);
  const timeLimit = options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs };
  const slots = options.slots ?? new ReadSlots(PUBLIC_POOL_SIZE);
  const logoLimits = options.files?.logoStreams;
  const perClient = logoLimits?.perClient ?? MAX_LOGO_STREAMS;
  const logoStreams = new StreamCounter({
    minBytes: logoLimits?.minBytes ?? MIN_DOWNLOAD_BYTES,
    windowMs: logoLimits?.windowMs ?? MIN_DOWNLOAD_WINDOW_MS,
  });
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
   * A listed record as its own page reads it (D-080): `undefined` when it
   * isn't public on the site now, so a record that stopped being public
   * since the last pass is left out.
   */
  const entryOf = async (site: PublicSite, id: string): Promise<BrowseEntry | undefined> => {
    if (!isRecordId(id)) return undefined;
    const result = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
      baseUrl: `${site.origin}/records/`,
      ...timeLimit,
    });
    if (!result.ok) return undefined;
    const dc = result.value.dublinCore as Readonly<Record<string, readonly string[]>>;
    const type = dc.type?.[0];
    const date = dc.date?.[0];
    return {
      id,
      title: dc.title?.[0] ?? "Untitled",
      ...(type === undefined ? {} : { type }),
      ...(date === undefined ? {} : { date }),
    };
  };

  const failed = (operation: string, error: unknown): Refusal => {
    log({
      event: "service_error",
      operation,
      name: isDatabaseTimeout(error)
        ? "timeout"
        : error instanceof Error
          ? error.constructor.name.slice(0, 40)
          : "unknown",
    });
    return new Refusal(503, isDatabaseTimeout(error) ? "busy" : "unavailable");
  };

  /**
   * One page of the published records that name agent or place `recordId`
   * (T-080e): candidates from 0153, each listed only when its own public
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

  /** The site a request's host names, if it is one of the public sites. */
  const siteAt = (protocol: string, host: string): PublicSite | undefined => {
    let origin: string | undefined;
    try {
      const url = new URL(`${protocol}://${host}`);
      // As the routes read it (`originOf`): a Host that carries a path is no site's.
      origin =
        url.username === "" && url.password === "" && url.pathname === "/" ? url.origin : undefined;
    } catch {
      origin = undefined;
    }
    return origin === undefined ? undefined : byOrigin.get(origin);
  };

  /** The look for a locked site's pages; the default one (named) when it can't be read. */
  const lookFor = async (site: PublicSite): Promise<Look | undefined> => {
    const stored = await read(site);
    return stored === undefined ? undefined : lookOf(stored, logoServed(stored), now());
  };

  /**
   * What a locked or restricted site answers for any path (D-152): the
   * password or restricted page for a page request, one JSON 403 for data;
   * the plain JSON when the look can't be read.
   */
  const closedAnswer = async (
    site: PublicSite,
    effective: "password" | "restricted",
    request: { readonly accept: string | undefined; readonly path: string },
    state: PasswordPageState = { kind: "ask" },
    returnTo?: string,
  ): Promise<PublicGateAnswer> => {
    const json: PublicGateAnswer = {
      status: 403,
      json: { error: effective === "password" ? "site_locked" : "site_restricted" },
    };
    if (!wantsPage(request.accept)) return json;
    const look = await lookFor(site);
    if (look === undefined) return json;
    return {
      page:
        effective === "password"
          ? passwordPage(look, { state, returnTo: returnTo ?? request.path })
          : restrictedPage(look),
    };
  };

  const accessDb = options.accessDb;
  const gate =
    accessDb === undefined
      ? undefined
      : async (request: PublicGateRequest): Promise<PublicGateAnswer | undefined> => {
          const site = siteAt(request.protocol, request.host);
          if (site === undefined) return undefined;
          // Served while locked: the page's own look, and the form's post.
          if (
            (request.method === "GET" || request.method === "HEAD") &&
            (request.path === "/site.css" || request.path === "/site/logo")
          ) {
            return undefined;
          }
          if (request.method === "POST" && request.path === UNLOCK_PATH) return undefined;
          const state = await readPublicAccess(accessDb, site.organizationId, site.siteId);
          // A site that can't be found any more: closed, never open.
          if (state === undefined) return closedAnswer(site, "restricted", request);
          if (state.effective === "open") return undefined;
          if (state.effective === "password") {
            const token = readOculusCookie(request.cookie, OCULUS_COOKIES.visitor);
            if (await visitorUnlocked(accessDb, site.organizationId, site.siteId, token)) {
              return undefined;
            }
          }
          return closedAnswer(site, state.effective, request);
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

  const siteOf = (request: OculusRequest): PublicSite => {
    const origin = originOf(request);
    const site = origin === undefined ? undefined : byOrigin.get(origin);
    if (site === undefined) throw new Refusal(404, "not_found");
    if (!limiter.take(clientKey(request.ip), "public")) throw new Refusal(429, "rate_limited");
    return site;
  };

  /**
   * Where a file sent from the form goes (T-067c2c2): the site's offered
   * form, a seal this server made for it (opened at most 24 hours ago; the
   * 15-second wait applies to sending the form, not its files), the file
   * block named, within the per-address limit. A problem as plain words.
   */
  const fileTarget = async (
    request: OculusRequest,
  ): Promise<
    | {
        readonly forms: NonNullable<PublicPageOptions["deedForms"]>;
        readonly store: FileStore;
        readonly context: ServiceContext;
        readonly target: {
          readonly siteId: string;
          readonly templateId: string;
          readonly formKey: string;
          readonly blockId: string;
        };
      }
    | { readonly status: number; readonly error: string; readonly message: string }
  > => {
    const site = siteOf(request);
    const forms = options.deedForms;
    const store = options.files?.store;
    if (forms === undefined) throw new Refusal(404, "not_found");
    if (store === undefined) {
      return {
        status: 503,
        error: "files_unavailable",
        message: "Files can't be taken here. Please send them to the organization separately.",
      };
    }
    const context = { organizationId: site.organizationId, actor: DEED_FORM_ACTOR };
    const form = await forms.deedFormForSite(context, site.siteId, request.params.templateId ?? "");
    if (!form.ok) throw new Refusal(404, "not_found");
    const token = request.headers[FORM_SEAL_HEADER];
    const sealed =
      typeof token === "string"
        ? seal.check(
            token,
            {
              siteId: site.siteId,
              templateId: form.value.templateId,
              version: form.value.approvedVersion,
            },
            clock(),
          )
        : "broken";
    if (typeof token !== "string" || (sealed !== "ok" && sealed !== "too_soon")) {
      return {
        status: 403,
        error: "form_expired",
        message: "This form was opened too long ago. Reload the page and add the files again.",
      };
    }
    if (!counter.take(`files:${clientKey(request.ip)}`, DEED_FORM_FILE_SENDS_PER_HOUR, 3_600_000)) {
      return {
        status: 429,
        error: "too_many_files",
        message: "Too many files have been sent from here. Please send the rest separately.",
      };
    }
    return {
      forms,
      store,
      context,
      target: {
        siteId: site.siteId,
        templateId: form.value.templateId,
        formKey: formKeyOf(token),
        blockId: (request.headers[FILE_BLOCK_HEADER] ?? "").slice(0, 40),
      },
    };
  };

  const editor = options.editor;

  /** The edit bar's page: a pass that can't be taken (run out, used, another site's). */
  const passRefused = async (site: PublicSite): Promise<PageReply> => {
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    const look = lookOf(stored, logoServed(stored), now());
    return pageReply(
      403,
      layout(look, {
        title: "This link has run out",
        main: html`<h1>This link has run out</h1>
          <div class="panel">
            <p>
              Links that open the site for editing work once, for a few minutes. Open the site again
              from its Design in the admin.
            </p>
            <p><a href="/">Go to the home page of ${look.siteName}</a></p>
          </div>`,
      }),
    );
  };

  return {
    routes: [
      {
        // The edit bar (T-087a, D-166): a pass from the admin becomes the
        // bar's cookie on this host, then on to the page asked for.
        method: "GET",
        path: "/site/editor",
        handler: async (request, reply) => {
          const site = siteOf(request);
          if (editor === undefined) throw new Refusal(404, "not_found");
          const pass = request.query.pass;
          if (!editor.passes.takePass(pass, site.siteId)) return passRefused(site);
          const to = request.query.to;
          const landing = (typeof to === "string" ? landingPath(to) : undefined) ?? "/";
          reply.setCookie(OCULUS_COOKIES.editor, editor.passes.barCookie(site.siteId));
          reply.status(303).header("location", landing);
          return {};
        },
      },
      {
        // "Hide this bar": a form post from the bar, back to the home page.
        method: "POST",
        path: "/site/editor/leave",
        form: true,
        handler: (request, reply) => {
          siteOf(request);
          reply.clearCookie(OCULUS_COOKIES.editor);
          reply.status(303).header("location", "/");
          return {};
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
          return siteCss(lookOf(stored, logoServed(stored), now()));
        },
      },
      {
        // The site's records, newest change first (T-080d1): a page only.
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
        path: "/browse",
        handler: async (request) => {
          const site = siteOf(request);
          const listDb = options.listDb;
          if (listDb === undefined || !wantsPage(request.headers.accept)) {
            throw new Refusal(404, "not_found");
          }
          const raw = request.query.before;
          const before = parseBrowsePoint(typeof raw === "string" ? raw : undefined);
          if (before === "bad" || Array.isArray(raw)) throw new Refusal(404, "not_found");
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          if (!slots.take()) throw new Refusal(503, "busy");
          const entries: BrowseEntry[] = [];
          let last: ShownRecord | undefined;
          let more: boolean | undefined;
          try {
            // Listed a page and one at a time, then each read as its own
            // page reads it: a record that stopped being public since the
            // last pass is left out.
            const shown = await listShownOnSite(listDb, site.organizationId, site.siteId, {
              ...(before === undefined ? {} : { before }),
              limit: BROWSE_PAGE_SIZE + 1,
            });
            more = shown.length > BROWSE_PAGE_SIZE;
            for (const candidate of shown.slice(0, BROWSE_PAGE_SIZE)) {
              last = candidate;
              const entry = await entryOf(site, candidate.id);
              if (entry !== undefined) entries.push(entry);
            }
          } catch (error) {
            throw failed("browse", error);
          } finally {
            slots.give();
          }
          const next = more && last !== undefined ? `${last.stamp}_${last.id}` : undefined;
          return browsePage(
            lookOf(stored, logoServed(stored), now()),
            entries,
            next,
            before === undefined,
          );
        },
      },
      {
        // Search what the site shows (T-080d2, D-153; facets T-080d3, D-155): a page only.
        method: "GET",
        path: "/search",
        handler: async (request) => {
          const site = siteOf(request);
          const listDb = options.listDb;
          if (listDb === undefined || !wantsPage(request.headers.accept)) {
            throw new Refusal(404, "not_found");
          }
          const rawQuery = request.query.q;
          const rawPage = request.query.page;
          if (Array.isArray(rawQuery) || Array.isArray(rawPage)) {
            throw new Refusal(404, "not_found");
          }
          const query = typeof rawQuery === "string" ? rawQuery.trim() : "";
          // eslint-disable-next-line no-control-regex
          if (/[\u0000-\u001f\u007f]/.test(query)) throw new Refusal(404, "not_found");
          const page = parseSearchPage(typeof rawPage === "string" ? rawPage : undefined);
          if (page === "bad") throw new Refusal(404, "not_found");
          const filters = parseSearchFilters(request.query);
          if (filters === "bad") throw new Refusal(404, "not_found");
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const look = lookOf(stored, logoServed(stored), now());
          const narrowed =
            filters.type !== undefined ||
            filters.subject !== undefined ||
            filters.decade !== undefined;
          if (query === "" && !narrowed) return searchPage(look, { kind: "form" });
          if (query.length > MAX_PUBLIC_SEARCH_QUERY) {
            return searchPage(look, { kind: "too_long", query });
          }
          if (!slots.take()) throw new Refusal(503, "busy");
          const entries: BrowseEntry[] = [];
          let more: boolean;
          let facets: SearchFacets | undefined;
          try {
            // IDs only from the index, a page and one more; each then read
            // as its own page reads it.
            const ids = await searchShownOnSite(listDb, site.organizationId, site.siteId, query, {
              limit: SEARCH_PAGE_SIZE + 1,
              offset: (page - 1) * SEARCH_PAGE_SIZE,
              filters,
              ...timeLimit,
            });
            more = ids.length > SEARCH_PAGE_SIZE;
            for (const id of ids.slice(0, SEARCH_PAGE_SIZE)) {
              const entry = await entryOf(site, id);
              if (entry !== undefined) entries.push(entry);
            }
            // The facets on the first page only (T-080d3, D-155).
            if (page === 1 && entries.length > 0) {
              facets = await facetsOfSearch(listDb, site.organizationId, site.siteId, query, {
                filters,
                ...timeLimit,
              });
            }
          } catch (error) {
            throw failed("search", error);
          } finally {
            slots.give();
          }
          return searchPage(look, {
            kind: "hits",
            query,
            filters,
            entries,
            page,
            more,
            ...(facets === undefined ? {} : { facets }),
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
          // Counted per client from here until the reply is over, and kept
          // to the minimum rate, as a published file is (T-058a, S-035).
          const client = `client:${clientKey(request.ip)}`;
          if (logoStreams.count(client) >= perClient) {
            throw new Refusal(429, "too_many_downloads");
          }
          const release = logoStreams.hold([client]);
          try {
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
              body: logoStreams.wrap([], open),
              size: logo.size,
              mediaType: logo.mediaType,
              fileName: "logo",
              disposition: "inline",
              ended: release,
            });
          } catch (error) {
            release();
            throw error;
          }
        },
      },
      ...(accessDb === undefined
        ? []
        : [
            {
              // A visitor's try at a site's password (D-152): an 8 KiB HTML
              // form post on the site's own host (the server's Origin check
              // holds it to this origin). The right password: a new token
              // in the host-only cookie and a 303 back to the page asked
              // for (`safeReturnPath`). Otherwise the password page says why.
              method: "POST" as const,
              path: UNLOCK_PATH,
              form: true,
              credentials: true,
              handler: async (request: OculusRequest, reply: OculusReply) => {
                const site = siteOf(request);
                const body = request.body as Record<string, unknown> | undefined;
                const password = body?.password;
                const back = safeReturnPath(body?.return);
                const pageRequest = { accept: request.headers.accept, path: back };
                const done = await unlockSiteForVisitor(accessDb, {
                  organizationId: site.organizationId,
                  siteId: site.siteId,
                  password: typeof password === "string" ? password : "",
                  address: request.ip,
                });
                if (done.ok) {
                  reply.setCookie(OCULUS_COOKIES.visitor, done.token, {
                    maxAgeSeconds: VISITOR_UNLOCK_SECONDS,
                  });
                  reply.status(303).header("location", back);
                  return undefined;
                }
                switch (done.code) {
                  case "not_locked":
                    reply.status(303).header("location", back);
                    return undefined;
                  case "unknown_site":
                  case "restricted":
                    return answerOf(await closedAnswer(site, "restricted", pageRequest));
                  case "throttled":
                    reply.header("retry-after", String(Math.max(1, done.retryAfterSeconds)));
                    return answerOf(
                      await closedAnswer(
                        site,
                        "password",
                        pageRequest,
                        { kind: "throttled", retryAfterSeconds: done.retryAfterSeconds },
                        back,
                      ),
                    );
                  case "busy":
                    throw new Refusal(503, "busy");
                  default:
                    return answerOf(
                      await closedAnswer(site, "password", pageRequest, { kind: "wrong" }, back),
                    );
                }
              },
            },
          ]),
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
      // The drawing pad's script (T-067c2a): the only script a public page loads.
      {
        method: "GET",
        path: "/deed-of-gift/sign.js",
        handler: (request) => {
          siteOf(request);
          if (options.deedForms === undefined) throw new Refusal(404, "not_found");
          return SIGN_ASSET;
        },
      },
      // Files sent with the online deed form (T-067c2c2, D-158): one at a
      // time from the form's script, held for the page's seal, as JSON.
      {
        method: "POST",
        path: "/deed-of-gift/:templateId/files",
        upload: { maxBytes: DEED_FORM_FILE_MAX_BYTES },
        handler: async (request, reply) => {
          const site = siteOf(request);
          const sent = await fileTarget(request);
          if ("error" in sent) return fileProblem(reply, sent.status, sent.error, sent.message);
          const { forms, store, context, target } = sent;
          const upload = request.upload;
          if (upload === undefined) throw new Refusal(400, "bad_body");
          const declared = upload.declaredBytes;
          if (declared === 0) return fileProblem(reply, 400, "empty_file", "The file is empty.");
          const check = await forms.mayAddDeedFormFile(context, target, {
            ...(declared === undefined ? {} : { declaredBytes: declared }),
          });
          if (!check.ok) return serviceProblem(reply, check.issues);
          const received = await store.receive(site.organizationId, upload.chunks(), {
            signal: request.signal,
            usedBytes: check.value.usedBytes,
            maxBytes: check.value.maxFileBytes,
          });
          if (!received.ok) {
            switch (received.code) {
              case "empty_file":
                return fileProblem(reply, 400, "empty_file", "The file is empty.");
              case "quota_exceeded":
              case "disk_full":
                return fileProblem(
                  reply,
                  507,
                  "no_room",
                  `Files can't be taken now. Please send them to the organization separately.`,
                );
              default:
                return fileProblem(reply, 413, "file_too_large", "Each file can be at most 25 MB.");
            }
          }
          const result = await forms.addDeedFormFile(context, target, received.file, {
            name: fileNameOf(request),
            ...(typeof request.headers["x-oculus-file-type"] === "string"
              ? { claimedType: request.headers["x-oculus-file-type"].slice(0, 255) }
              : {}),
            clientAddress: request.ip,
          });
          if (!result.ok) return serviceProblem(reply, result.issues);
          reply.status(result.value.created ? 201 : 200);
          const file = result.value.file;
          return { file: { id: file.id, name: file.name, size: file.size } };
        },
      },
      {
        method: "DELETE",
        path: "/deed-of-gift/:templateId/files/:fileId",
        handler: async (request, reply) => {
          const sent = await fileTarget(request);
          if ("error" in sent) return fileProblem(reply, sent.status, sent.error, sent.message);
          const result = await sent.forms.removeDeedFormFile(
            sent.context,
            sent.target.formKey,
            request.params.fileId ?? "",
          );
          if (!result.ok) return serviceProblem(reply, result.issues);
          return { removed: true };
        },
      },
      // The online deed of gift form (T-067c1, D-150): shown, then taken.
      {
        method: "GET",
        path: "/deed-of-gift/:templateId",
        handler: async (request) => {
          const site = siteOf(request);
          const forms = options.deedForms;
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const look = lookOf(stored, logoServed(stored), clock());
          const form =
            forms === undefined
              ? undefined
              : await forms.deedFormForSite(
                  { organizationId: site.organizationId, actor: DEED_FORM_ACTOR },
                  site.siteId,
                  request.params.templateId ?? "",
                );
          // Anything not offered: the page-not-found page (D-133).
          if (!form?.ok) return notFoundPage(look);
          const now = clock();
          const key = {
            siteId: site.siteId,
            templateId: form.value.templateId,
            version: form.value.approvedVersion,
          };
          return deedFormPage(
            look,
            { ...form.value, seal: seal.seal(key, now) },
            new Date(now).toISOString().slice(0, 10),
          );
        },
      },
      {
        method: "POST",
        path: "/deed-of-gift/:templateId",
        form: true,
        handler: async (request) => {
          const site = siteOf(request);
          const forms = options.deedForms;
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const look = lookOf(stored, logoServed(stored), clock());
          const context = { organizationId: site.organizationId, actor: DEED_FORM_ACTOR };
          const form =
            forms === undefined
              ? undefined
              : await forms.deedFormForSite(context, site.siteId, request.params.templateId ?? "");
          if (forms === undefined || !form?.ok) return notFoundPage(look);
          const body = request.body;
          const fields: Record<string, string> =
            typeof body === "object" && body !== null && !Array.isArray(body)
              ? Object.fromEntries(
                  Object.entries(body as Record<string, unknown>).filter(
                    (e): e is [string, string] => typeof e[1] === "string",
                  ),
                )
              : {};
          const now = clock();
          const today = new Date(now).toISOString().slice(0, 10);
          const key = {
            siteId: site.siteId,
            templateId: form.value.templateId,
            version: form.value.approvedVersion,
          };
          // The seal as sent, when it is good: the page shown again keeps it, so
          // the files held for it (T-067c2c2, D-158) stay with the form.
          const sealed = seal.check(fields.seal, key, now);
          const kept = sealed === "ok" || sealed === "too_soon" ? fields.seal : undefined;
          const again = async (problems: Record<string, string[]>, status: 422 | 429 = 422) => {
            const held =
              kept === undefined
                ? undefined
                : await forms.heldDeedFormFiles(context, formKeyOf(kept));
            const state: DeedFormState = {
              ...form.value,
              seal: kept ?? seal.seal(key, now),
              fields,
              problems,
              files: held?.ok === true ? held.value : [],
            };
            return deedFormPage(look, state, today, status);
          };
          // The honeypot: a person never fills it in.
          if ((fields.website ?? "") !== "") {
            return again({ "": ["This form couldn't be sent. Try again."] });
          }
          if (sealed === "too_soon") {
            return again({ "": ["Please read the form before signing it, then send it again."] });
          }
          if (sealed !== "ok") {
            return again({
              "": [
                "This form was opened too long ago, or on another page. Check your answers and send it again.",
              ],
            });
          }
          if (
            !counter.take(
              `client:${clientKey(request.ip)}`,
              DEED_FORM_LIMITS.perAddressPerHour,
              3_600_000,
            ) ||
            !counter.take(`site:${site.siteId}`, DEED_FORM_LIMITS.perSitePerDay, 86_400_000)
          ) {
            return again(
              {
                "": [
                  `Too many forms have been sent from here. Please contact ${form.value.organizationName} instead.`,
                ],
              },
              429,
            );
          }
          const result = await forms.submitDeedForm(context, {
            siteId: site.siteId,
            templateId: form.value.templateId,
            answers: answersFromForm(form.value.template, fields),
            ...(kept === undefined ? {} : { formKey: formKeyOf(kept) }),
            clientAddress: request.ip,
            userAgent: (request.headers["user-agent"] ?? "").slice(0, 500),
          });
          if (!result.ok) {
            const problems: Record<string, string[]> = {};
            for (const issue of result.issues) {
              const block =
                issue.path[0] === "answers" && typeof issue.path[1] === "string"
                  ? issue.path[1]
                  : "";
              (problems[block] ??= []).push(issue.message);
            }
            return again(problems);
          }
          return deedReceivedPage(
            look,
            { title: form.value.template.title, organizationName: form.value.organizationName },
            result.value,
          );
        },
      },
    ],
    hooks: {
      async item(site, view) {
        const stored = await read(site);
        if (stored === undefined) return undefined;
        const look = lookOf(stored, logoServed(stored), now());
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
        return stored === undefined
          ? undefined
          : notFoundPage(lookOf(stored, logoServed(stored), now()));
      },
    },
    gate,
    pageBody(request, page) {
      const site = editor === undefined ? undefined : siteAt(request.protocol, request.host);
      if (editor === undefined || site === undefined) return pageBodyWith(page);
      const cookie = readOculusCookie(
        typeof request.cookie === "string" ? request.cookie : undefined,
        OCULUS_COOKIES.editor,
      );
      if (!editor.passes.barShown(cookie, site.siteId)) return pageBodyWith(page);
      return pageBodyWith(
        page,
        editorBar({
          adminOrigin: editor.adminOrigin,
          siteId: site.siteId,
          ...(page.editPageId === undefined ? {} : { pageId: page.editPageId }),
        }),
      );
    },
    async notFoundPage(request) {
      if (!wantsPage(request.accept)) return undefined;
      const site = siteAt(request.protocol, request.host);
      if (site === undefined) return undefined;
      // Braked like every public read; past it, the plain JSON 404.
      if (!limiter.take(clientKey(request.ip), "public")) return undefined;
      const stored = await read(site);
      // The site's name can't be read: the plain JSON 404 rather than a half page.
      if (stored === undefined) return undefined;
      const look = lookOf(stored, logoServed(stored), now());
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
