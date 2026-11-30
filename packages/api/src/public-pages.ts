/**
 * The public sites' server-built pages: the site's look, the shared layout
 * and the page-not-found page (T-080a, D-147). Later parts add the item,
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
 * - **Page not found** (D-133): for a request on a public host that asks
 *   for a page (`wantsPage`), every path nothing answers gets the same 404
 *   page, byte for byte; a request for data gets the JSON 404 as before.
 */
import {
  isRecordId,
  type RecordId,
  contrastReport,
  effectiveTheme,
  validateTheme,
  validateThemeAdjustments,
  type Theme,
  type ThemeColorRole,
  type ThemeFont,
} from "@oculus/core";
import {
  readPublicRecord,
  readPublicRecordContents,
  readPublicRecordsNaming,
  readPublicSiteLook,
  type Database,
  type PublicSiteLook,
} from "@oculus/db";
import { shownScanState, type FileStore } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import { html, pageReply, wantsPage, type PageReply, type SafeHtml } from "./pages.js";
import {
  clientKey,
  originOf,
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
}

/** Parts listed on one page of an archival unit's contents (T-080c). */
export const CONTENTS_PAGE = 25;
/** A finding aid's tree: at most this many parts, this many levels deep. */
export const TREE_PARTS = 100;
export const TREE_DEPTH = 3;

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
  const base = { siteName: stored.siteName, logo };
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
        <header class="site-header" role="banner">${logo}<a href="/">${look.siteName}</a></header>
        <main id="main" tabindex="-1">${page.main}</main>
        <footer class="site-footer" role="contentinfo"><p>${look.siteName}</p></footer>
      </body>
    </html> `;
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
      return notFoundPage(lookOf(stored, logoServed(stored)));
    },
  };
}
