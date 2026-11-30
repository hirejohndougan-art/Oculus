/**
 * The public sites' server-built pages: the site's look, the shared layout
 * and the page-not-found page (T-080a, D-147). Later parts add the item,
 * collection, finding-aid, search and browse, entity, restricted and
 * password pages on the same layout.
 *
 * - **The look** is read through the public reader only
 *   (`readPublicSiteLook`, 0140): the site's name, its theme and adjustments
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
import { shownScanState, type FileStore } from "@oculus/service";
import { StreamCounter } from "./download-limits.js";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import { html, pageReply, wantsPage, type PageReply, type SafeHtml } from "./pages.js";
import { clientKey, originOf, ReadSlots, PUBLIC_POOL_SIZE } from "./public-api.js";
import type { PublicSite } from "./public-sites.js";
import { DEFAULT_RATE_LIMITS, SessionRateLimiter, type RateBucket } from "./rate-limit.js";
import type { OculusRequest, OculusRoute } from "./routes.js";
import { MIN_DOWNLOAD_BYTES, MIN_DOWNLOAD_WINDOW_MS, type ApiLogRecord } from "./staff-api.js";

/** What a page is drawn with: checked colours and fonts, and the theme's other settings. */
export interface Look {
  readonly siteName: string;
  readonly colors: Readonly<Record<ThemeColorRole, string>>;
  readonly fonts: Theme["fonts"];
  readonly text: Theme["text"];
  readonly shape: Theme["shape"];
  readonly header: Theme["header"];
  readonly footer: Theme["footer"];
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
});

/** Font stacks for D-132's closed list (the bundled fonts first, when served; system fonts after). */
const FONT_STACKS: Readonly<Record<ThemeFont, string>> = {
  roboto: 'Roboto, "Helvetica Neue", Arial, sans-serif',
  "open-sans": '"Open Sans", "Helvetica Neue", Arial, sans-serif',
  "system-sans": 'system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
  "system-serif": 'Georgia, "Times New Roman", serif',
  "system-mono": 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
};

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
const FONT_STACK: ReadonlyMap<string, string> = new Map(Object.entries(FONT_STACKS));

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
    const stack = FONT_STACK.get(name);
    if (stack === undefined) throw new Error("not a font");
    return stack;
  };
  const weight = (value: number): string => {
    if (!Number.isInteger(value) || value < 100 || value > 900) throw new Error("not a weight");
    return String(value);
  };
  return [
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

/**
 * Logo streams one client address may have open at once (Stage 2 review):
 * more than a published file's four, since every visitor behind one address
 * loads the logo with a page, but never without end.
 */
export const MAX_LOGO_STREAMS = 16;

export interface PublicPageOptions {
  /** The public reader's pool (D-080). */
  readonly db: Database;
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
}

/**
 * The public pages' routes (the stylesheet and the logo) and the
 * page-not-found page for `buildServer({ notFoundPage })`.
 */
export function publicPages(options: PublicPageOptions): {
  readonly routes: OculusRoute[];
  readonly notFoundPage: (request: {
    readonly protocol: string;
    readonly host: string;
    readonly accept: string | undefined;
    readonly ip: string;
  }) => Promise<PageReply | undefined>;
} {
  const byOrigin = new Map(options.sites.map((site) => [site.origin, site]));
  const limiter =
    options.limiter ??
    new SessionRateLimiter({ ...DEFAULT_RATE_LIMITS, ...options.rateLimits }, options.clock);
  const log = options.log ?? (() => undefined);
  const timeLimit = options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs };
  const slots = options.slots ?? new ReadSlots(PUBLIC_POOL_SIZE);
  const logoLimits = options.files?.logoStreams;
  const perClient = logoLimits?.perClient ?? MAX_LOGO_STREAMS;
  const logoStreams = new StreamCounter({
    minBytes: logoLimits?.minBytes ?? MIN_DOWNLOAD_BYTES,
    windowMs: logoLimits?.windowMs ?? MIN_DOWNLOAD_WINDOW_MS,
  });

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
    ],
    async notFoundPage(request) {
      if (!wantsPage(request.accept)) return undefined;
      let origin: string | undefined;
      try {
        const url = new URL(`${request.protocol}://${request.host}`);
        // As the routes read it (`originOf`): a Host that carries a path is no site's.
        origin =
          url.username === "" && url.password === "" && url.pathname === "/"
            ? url.origin
            : undefined;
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
