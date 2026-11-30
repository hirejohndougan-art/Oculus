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
import {
  contrastReport,
  effectiveTheme,
  validateTheme,
  validateThemeAdjustments,
  type Theme,
  type ThemeColorRole,
  type ThemeFont,
} from "@oculus/core";
import {
  readPublicAccess,
  readPublicSiteLook,
  unlockSiteForVisitor,
  visitorUnlocked,
  type Database,
  type PublicSiteLook,
} from "@oculus/db";
import { VISITOR_UNLOCK_SECONDS } from "@oculus/core";
import { OCULUS_COOKIES, readOculusCookie } from "./cookies.js";
import type { PublicGateAnswer, PublicGateRequest } from "./server.js";
import { shownScanState, type FileStore } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import { html, pageReply, wantsPage, type PageReply, type SafeHtml } from "./pages.js";
import { clientKey, originOf, ReadSlots, PUBLIC_POOL_SIZE } from "./public-api.js";
import type { PublicSite } from "./public-sites.js";
import { DEFAULT_RATE_LIMITS, SessionRateLimiter, type RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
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
    `label{display:block;font-weight:600;margin-bottom:${unit(0.25)}}`,
    `input[type=password]{font:inherit;color:${color(c.text)};background:${color(c.inputBackground)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.5)};width:100%;max-width:24rem;box-sizing:border-box}`,
    `input:focus-visible,button:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    `input[aria-invalid=true]{border-color:${color(c.highlight)};border-width:2px}`,
    `button{font:inherit;font-weight:600;color:${color(c.onAccent)};background:${color(c.accent)};border:0;border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.5)} ${unit(1.25)};margin-top:${unit(0.75)};cursor:pointer}`,
    `.error{color:${color(c.highlight)};font-weight:600}`,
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
  readonly notFoundPage: (request: {
    readonly protocol: string;
    readonly host: string;
    readonly accept: string | undefined;
    readonly ip: string;
  }) => Promise<PageReply | undefined>;
  /** The gate for `buildServer({ publicGate })` (T-080f3); `undefined` without `accessDb`. */
  readonly gate:
    ((request: PublicGateRequest) => Promise<PublicGateAnswer | undefined>) | undefined;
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

  /** The site a request's host names, if it is one of the public sites. */
  const siteAt = (protocol: string, host: string): PublicSite | undefined => {
    let origin: string | undefined;
    try {
      const url = new URL(`${protocol}://${host}`);
      origin = url.username === "" && url.password === "" ? url.origin : undefined;
    } catch {
      origin = undefined;
    }
    return origin === undefined ? undefined : byOrigin.get(origin);
  };

  /** The look for a locked site's pages; the default one (named) when it can't be read. */
  const lookFor = async (site: PublicSite): Promise<Look | undefined> => {
    const stored = await read(site);
    return stored === undefined ? undefined : lookOf(stored, logoServed(stored));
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
    ],
    gate,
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
