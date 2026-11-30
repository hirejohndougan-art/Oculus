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
  contrastReport,
  effectiveTheme,
  validateTheme,
  validateThemeAdjustments,
  type Theme,
  type ThemeColorRole,
  type ThemeFont,
} from "@oculus/core";
import { readPublicSiteLook, type Database, type PublicSiteLook } from "@oculus/db";
import {
  DEED_FORM_ACTOR,
  shownScanState,
  type FileStore,
  type RecordService,
} from "@oculus/service";
import { DEED_FORM_LIMITS } from "@oculus/core";
import {
  FormSeal,
  answersFromForm,
  deedFormPage,
  deedReceivedPage,
  type DeedFormState,
} from "./deed-form-page.js";
import { SIGN_SCRIPT } from "./deed-sign-script.js";
import { scriptAsset } from "./pages.js";
import { ZOOM_SCRIPT } from "./zoom-script.js";

/** The drawing pad's script, made once. */
const SIGN_ASSET = scriptAsset(SIGN_SCRIPT);
/** The item page's deep zoom (T-058d, D-163), made once. */
const ZOOM_ASSET = scriptAsset(ZOOM_SCRIPT);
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
    // The item page's images and their deep zoom (T-058d, D-163).
    `.item-images{display:grid;gap:${unit(1.5)};margin-bottom:${unit(1.5)}}`,
    "figure.zoom{margin:0}",
    "figure.zoom>img{display:block;max-width:100%;height:auto}",
    `figure.zoom figcaption{margin-top:${unit(0.5)}}`,
    `.zoom-view{position:relative;overflow:hidden;width:100%;height:min(70vh,40rem);background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};touch-action:pan-y;cursor:grab;user-select:none}`,
    ".zoom-view.zoomed{touch-action:none}",
    `.zoom-view:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    ".zoom-under,.zoom-tile{position:absolute;max-width:none;pointer-events:none}",
    ".zoom-layer{position:absolute;inset:0}",
    `.zoom-tools{display:flex;flex-wrap:wrap;gap:${unit(0.5)};align-items:center;margin-top:${unit(0.5)}}`,
    "@media (prefers-reduced-motion:no-preference){.zoom-tile{transition:opacity .15s}}",
    // The deed of gift form (T-067c1): fields, problems beside them, and the honeypot out of sight.
    `.field{margin:${unit(1)} 0}.field label,.field legend{display:block;font-weight:700}`,
    `.field input[type=text],.field input[type=email],.field input[type=tel],.field input[type=date],.field textarea,.items input{width:100%;max-width:40rem;box-sizing:border-box;padding:${unit(0.4)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};background:${color(c.inputBackground)};color:${color(c.text)};border-radius:${px(look.shape.corner, 0, 12)}}`,
    `.problem{color:${color(c.highlight)};font-weight:700}`,
    ".trap{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}",
    // The signature pad (T-067c2a): as wide as the fields, never wider than the screen; drawing doesn't scroll.
    `.sign-pad{display:block;width:100%;max-width:40rem;height:auto;aspect-ratio:10/3;box-sizing:border-box;touch-action:none;background:${color(c.inputBackground)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)};margin:${unit(0.5)} 0}`,
    `button:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    `button{background:${color(c.accent)};color:${color(c.onAccent)};border:0;border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.6)} ${unit(1.2)};font:inherit;cursor:pointer}`,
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
  const pictures = picturesOf(title, view);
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
        ${pictures}
        <div class="item-body">
          <section class="panel" aria-labelledby="item-about">
            <h2 id="item-about">About this item</h2>
            ${terms.length === 0 ? html`<p class="muted">No description has been published.</p>` : fields}
          </section>
          ${files}
        </div>
        ${
          view.files.some((f) => f.image !== undefined)
            ? html`<script src="/site/zoom.js"></script>`
            : ""
        }
      </article>`,
    }),
    { script: view.files.some((f) => f.image !== undefined) },
  );
}

/** The widest picture an item page shows before zooming (T-058d): a listed size. */
export const PAGE_PICTURE_SIDE = 1200;

/**
 * The item's images (T-058d, D-163): each a plain picture from its IIIF
 * image service (the largest listed size within `PAGE_PICTURE_SIDE`), which
 * `/site/zoom.js` turns into a deep-zoom viewer. Its text description is the
 * item's title (numbered when there are several): no file name ever shows.
 */
function picturesOf(title: string, view: PublicItemView): SafeHtml | "" {
  const shown = view.files.flatMap((f) =>
    f.image === undefined ? [] : [{ file: f, image: f.image }],
  );
  if (shown.length === 0) return "";
  return html`<section class="item-images" aria-label="Images">
    ${shown.map(({ file, image }, n) => {
      const fitting = image.sizes.filter(
        (z) => z.width <= PAGE_PICTURE_SIDE && z.height <= PAGE_PICTURE_SIDE,
      );
      const size = fitting.at(-1) ?? image.sizes[0] ?? { width: 1, height: 1 };
      const alt =
        shown.length === 1 ? title : `${title}, image ${String(n + 1)} of ${String(shown.length)}`;
      return html`<figure
        class="zoom"
        data-zoom="${image.service}"
        data-width="${image.width}"
        data-height="${image.height}"
        data-tile="${image.tileWidth}"
        data-factors="${image.scaleFactors.join(",")}"
      >
        <img
          src="${image.service}/full/${size.width},${size.height}/0/default.jpg"
          alt="${alt}"
          width="${size.width}"
          height="${size.height}"
        />
        <figcaption class="muted">
          ${shown.length === 1 ? "" : `Image ${String(n + 1)} of ${String(shown.length)}. `}<a
            href="${file.url}"
            download
            >Download the full-size image</a
          >
        </figcaption>
      </figure>`;
    })}
  </section>`;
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
  /**
   * The online deed of gift form (T-067c1): the service's form operations,
   * run as `system:deed-form`. Left out, no form is served.
   */
  readonly deedForms?: Pick<RecordService, "deedFormForSite" | "submitDeedForm">;
  /** The form seal's key (tests); a fresh random key per process otherwise. */
  readonly formSeal?: FormSeal;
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
  }) => Promise<PageReply | undefined>;
} {
  const byOrigin = new Map(options.sites.map((site) => [site.origin, site]));
  const limiter = new SessionRateLimiter(
    { ...DEFAULT_RATE_LIMITS, ...options.rateLimits },
    options.clock,
  );
  const log = options.log ?? (() => undefined);
  const clock = options.clock ?? Date.now;
  const seal = options.formSeal ?? new FormSeal();
  const counter = new FormCounter(clock);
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
      // The item page's deep zoom (T-058d, D-163), loaded only by a page showing an image.
      {
        method: "GET",
        path: "/site/zoom.js",
        handler: (request) => {
          siteOf(request);
          return ZOOM_ASSET;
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
          const look = lookOf(stored, logoServed(stored));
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
          const look = lookOf(stored, logoServed(stored));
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
          const again = (problems: Record<string, string[]>, status: 422 | 429 = 422) => {
            const state: DeedFormState = {
              ...form.value,
              seal: seal.seal(key, now),
              fields,
              problems,
            };
            return deedFormPage(look, state, today, status);
          };
          // The honeypot: a person never fills it in.
          if ((fields.website ?? "") !== "") {
            return again({ "": ["This form couldn't be sent. Try again."] });
          }
          const sealed = seal.check(fields.seal, key, now);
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
      return notFoundPage(lookOf(stored, logoServed(stored)));
    },
  };
}
