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
  cleanFileName,
  contrastReport,
  effectiveTheme,
  validateTheme,
  validateThemeAdjustments,
  type Theme,
  type ThemeColorRole,
  type ThemeFont,
} from "@oculus/core";
import { createHash } from "node:crypto";
import {
  DEED_FORM_FILE_MAX_BYTES,
  readPublicSiteLook,
  type Database,
  type PublicSiteLook,
} from "@oculus/db";
import {
  DEED_FORM_ACTOR,
  shownScanState,
  type FileStore,
  type RecordService,
  type ServiceContext,
} from "@oculus/service";
import { DEED_FORM_LIMITS } from "@oculus/core";
import {
  FormSeal,
  answersFromForm,
  deedFormPage,
  deedReceivedPage,
  deedHandBackPage,
  signScriptPath,
  type DeedFormState,
} from "./deed-form-page.js";
import {
  APPROVED_WORDINGS,
  DEED_FORM_WORDINGS,
  deedFormWords,
  fileProblemWords,
  problemWords,
  type DeedFormWords,
} from "./deed-form-words.js";
import { SIGN_SCRIPT, signScript } from "./deed-sign-script.js";
import { scriptAsset } from "./pages.js";

/** The drawing pad's script, made once. */
const SIGN_ASSET = scriptAsset(SIGN_SCRIPT);
/** The script in every other language there is wording for (T-089), by language. */
const SIGN_ASSETS: Readonly<Record<string, ReturnType<typeof scriptAsset>>> = Object.freeze(
  Object.fromEntries(
    Object.entries(DEED_FORM_WORDINGS)
      .filter(([language]) => language !== "en")
      .map(([language, words]) => [language, scriptAsset(signScript(words.script))]),
  ),
);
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
    // The deed of gift form (T-067c1): fields, problems beside them, and the honeypot out of sight.
    `.field{margin:${unit(1)} 0}.field label,.field legend{display:block;font-weight:700}`,
    `.field input[type=text],.field input[type=email],.field input[type=tel],.field input[type=date],.field textarea,.items input{width:100%;max-width:40rem;box-sizing:border-box;padding:${unit(0.4)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};background:${color(c.inputBackground)};color:${color(c.text)};border-radius:${px(look.shape.corner, 0, 12)}}`,
    `.problem{color:${color(c.highlight)};font-weight:700}`,
    ".trap{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}",
    // The signature pad (T-067c2a): as wide as the fields, never wider than the screen; drawing doesn't scroll.
    `.sign-pad{display:block;width:100%;max-width:40rem;height:auto;aspect-ratio:10/3;box-sizing:border-box;touch-action:none;background:${color(c.inputBackground)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)};margin:${unit(0.5)} 0}`,
    `button:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    // Steps and the language choice (T-067c2b).
    `.step{margin:${unit(1)} 0}.step-count{font-weight:700}.step-nav{display:flex;gap:${unit(0.75)};margin-top:${unit(1)}}`,
    `.languages ul{list-style:none;margin:0 0 ${unit(1)};padding:0;display:flex;flex-wrap:wrap;gap:${unit(1)}}.languages [aria-current]{font-weight:700;text-decoration:none}`,
    "[hidden]{display:none!important}",
    // Files sent with the form (T-067c2c2).
    `.files input[type=file]{display:block;margin:${unit(0.5)} 0}.file-list{margin:${unit(0.5)} 0;padding-left:${unit(1.25)}}.file-list button{margin-left:${unit(0.5)};padding:${unit(0.2)} ${unit(0.6)}}.file-status{min-height:1.6em}`,
    `button{background:${color(c.accent)};color:${color(c.onAccent)};border:0;border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.6)} ${unit(1.2)};font:inherit;cursor:pointer}`,
    "",
  ].join("\n");
}

/** A whole page on the site's layout. */
export function layout(
  look: Look,
  page: {
    readonly title: string;
    readonly main: SafeHtml;
    /** The language of the page's own wording (T-089); English when left out. */
    readonly lang?: string;
    /** The skip link's words in that language. */
    readonly skip?: string;
  },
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
    <html lang="${page.lang ?? "en"}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${page.title} · ${look.siteName}</title>
        <link rel="stylesheet" href="/site.css" />
      </head>
      <body>
        <a class="skip" href="#main">${page.skip ?? "Skip to the main content"}</a>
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
  readonly deedForms?: Pick<
    RecordService,
    | "deedFormForSite"
    | "submitDeedForm"
    | "mayAddDeedFormFile"
    | "addDeedFormFile"
    | "heldDeedFormFiles"
    | "removeDeedFormFile"
    | "deedFormForLink"
  >;
  /** The form seal's key (tests); a fresh random key per process otherwise. */
  readonly formSeal?: FormSeal;
  /**
   * Show the form's own wording in languages whose translation isn't
   * approved yet (T-089): for reading a draft on a test install, never on a
   * live one (`OCULUS_DEED_FORM_DRAFT_WORDING=on`).
   */
  readonly deedFormDraftWording?: boolean;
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

/** A donor's link's secret, from `?t=` on the link's routes (T-067d1); `undefined` elsewhere. */
function linkOf(request: OculusRequest): string | undefined {
  const path = request.path;
  if (path !== "/deed-of-gift/link" && !path.startsWith("/deed-of-gift/link/")) return undefined;
  const value = request.query.t;
  return typeof value === "string" ? value.slice(0, 64) : "";
}

/**
 * Tablet mode (T-067d2): a donor's link opened with `&tablet=1` on a tablet
 * staff hand over in person; after sending, the page asks for the tablet
 * back and shows nothing of what was sent.
 */
function tabletOf(request: OculusRequest): boolean {
  return linkOf(request) !== undefined && request.query.tablet === "1";
}

/** `{ link }` for a request on a link's routes, `{}` otherwise. */
function linkPart(request: OculusRequest): { readonly link?: string } {
  const link = linkOf(request);
  return link === undefined ? {} : { link };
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

/** The service's first problem, as `fileProblem` (its words are written for people), in the form's language where there are words for its code (T-089). */
function serviceProblem(
  reply: { status(code: number): unknown },
  issues: readonly { readonly code: string; readonly message: string }[],
  words: DeedFormWords,
): { readonly error: string; readonly message: string } {
  const first = issues[0];
  const code = first?.code ?? "refused";
  return fileProblem(
    reply,
    FILE_STATUS[code] ?? 422,
    code,
    fileProblemWords(words, code, first?.message ?? "Not taken."),
  );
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

  /** The form page's own wording for a template (T-089): its language's approved wording, else English. */
  const wordsFor = (template: { readonly language: string }): DeedFormWords =>
    deedFormWords(template.language, { drafts: options.deedFormDraftWording === true });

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
        readonly words: DeedFormWords;
        readonly target: {
          readonly siteId: string;
          readonly templateId: string;
          readonly formKey: string;
          readonly blockId: string;
          readonly link?: string;
        };
      }
    | { readonly status: number; readonly error: string; readonly message: string }
  > => {
    const site = siteOf(request);
    const forms = options.deedForms;
    const store = options.files?.store;
    if (forms === undefined) throw new Refusal(404, "not_found");
    const context = { organizationId: site.organizationId, actor: DEED_FORM_ACTOR };
    const form = await formOf(forms, context, site, request);
    if (!form.ok) throw new Refusal(404, "not_found");
    // Problems in the form's own language (T-089), by their code.
    const words = wordsFor(form.value.template);
    if (store === undefined) {
      return {
        status: 503,
        error: "files_unavailable",
        message: fileProblemWords(
          words,
          "files_unavailable",
          "Files can't be taken here. Please send them to the organization separately.",
        ),
      };
    }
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
        message: fileProblemWords(
          words,
          "form_expired",
          "This form was opened too long ago. Reload the page and add the files again.",
        ),
      };
    }
    if (!counter.take(`files:${clientKey(request.ip)}`, DEED_FORM_FILE_SENDS_PER_HOUR, 3_600_000)) {
      return {
        status: 429,
        error: "too_many_files",
        // The address's hourly limit; the service's own `too_many_files` is a form's count.
        message: fileProblemWords(
          words,
          "too_many_sends",
          "Too many files have been sent from here. Please send the rest separately.",
        ),
      };
    }
    return {
      forms,
      store,
      context,
      words,
      target: {
        siteId: site.siteId,
        templateId: form.value.templateId,
        formKey: formKeyOf(token),
        blockId: (request.headers[FILE_BLOCK_HEADER] ?? "").slice(0, 40),
        ...linkPart(request),
      },
    };
  };

  /**
   * The form a request is for: a form the site offers (`/deed-of-gift/:templateId`)
   * or the one a donor's link opens (`/deed-of-gift/link/:token`, T-067d1, D-160).
   */
  const formOf = (
    forms: NonNullable<PublicPageOptions["deedForms"]>,
    context: ServiceContext,
    site: PublicSite,
    request: OculusRequest,
  ) =>
    linkOf(request) === undefined
      ? forms.deedFormForSite(context, site.siteId, request.params.templateId ?? "")
      : forms.deedFormForLink(context, site.siteId, linkOf(request));

  /** Where the form is sent: the address it was opened at. */
  const actionOf = (request: OculusRequest, form: { readonly templateId: string }): string =>
    linkOf(request) === undefined
      ? `/deed-of-gift/${form.templateId}`
      : `/deed-of-gift/link?t=${encodeURIComponent(linkOf(request) ?? "")}${tabletOf(request) ? "&tablet=1" : ""}`;

  /** The form page (T-067c1); anything not offered is the page-not-found page (D-133). */
  const showForm = async (request: OculusRequest): Promise<unknown> => {
    const site = siteOf(request);
    const forms = options.deedForms;
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    const look = lookOf(stored, logoServed(stored));
    const form =
      forms === undefined
        ? undefined
        : await formOf(
            forms,
            { organizationId: site.organizationId, actor: DEED_FORM_ACTOR },
            site,
            request,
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
      {
        ...form.value,
        seal: seal.seal(key, now),
        action: actionOf(request, form.value),
        words: wordsFor(form.value.template),
      },
      new Date(now).toISOString().slice(0, 10),
    );
  };

  /** The form sent: checked, then taken or shown again with its problems (D-150). */
  const takeForm = async (request: OculusRequest): Promise<unknown> => {
    const site = siteOf(request);
    const forms = options.deedForms;
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    const look = lookOf(stored, logoServed(stored));
    const context = { organizationId: site.organizationId, actor: DEED_FORM_ACTOR };
    const form = forms === undefined ? undefined : await formOf(forms, context, site, request);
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
    const words = wordsFor(form.value.template);
    const again = async (problems: Record<string, string[]>, status: 422 | 429 = 422) => {
      const held =
        kept === undefined ? undefined : await forms.heldDeedFormFiles(context, formKeyOf(kept));
      const state: DeedFormState = {
        ...form.value,
        seal: kept ?? seal.seal(key, now),
        fields,
        problems,
        files: held?.ok === true ? held.value : [],
        action: actionOf(request, form.value),
        words,
      };
      return deedFormPage(look, state, today, status);
    };
    // The honeypot: a person never fills it in.
    if ((fields.website ?? "") !== "") {
      return again({ "": [words.notSent] });
    }
    if (sealed === "too_soon") {
      return again({ "": [words.readFirst] });
    }
    if (sealed !== "ok") {
      return again({ "": [words.openedTooLongAgo] });
    }
    if (
      !counter.take(
        `client:${clientKey(request.ip)}`,
        DEED_FORM_LIMITS.perAddressPerHour,
        3_600_000,
      ) ||
      !counter.take(`site:${site.siteId}`, DEED_FORM_LIMITS.perSitePerDay, 86_400_000)
    ) {
      return again({ "": [words.tooManyForms(form.value.organizationName)] }, 429);
    }
    const result = await forms.submitDeedForm(context, {
      siteId: site.siteId,
      templateId: form.value.templateId,
      answers: answersFromForm(form.value.template, fields),
      ...(kept === undefined ? {} : { formKey: formKeyOf(kept) }),
      ...linkPart(request),
      clientAddress: request.ip,
      userAgent: (request.headers["user-agent"] ?? "").slice(0, 500),
    });
    if (!result.ok) {
      const problems: Record<string, string[]> = {};
      const blocks = form.value.template.sections.flatMap((s) => s.blocks);
      for (const issue of result.issues) {
        const block =
          issue.path[0] === "answers" && typeof issue.path[1] === "string" ? issue.path[1] : "";
        // In the form's own language, by the problem's code (T-089).
        const said = problemWords(
          words,
          issue,
          blocks.find((b) => b.id === block),
        );
        if (!(problems[block] ??= []).includes(said)) problems[block].push(said);
      }
      return again(problems);
    }
    if (tabletOf(request)) return deedHandBackPage(look, form.value.organizationName, words);
    return deedReceivedPage(
      look,
      { title: form.value.template.title, organizationName: form.value.organizationName },
      result.value,
      words,
    );
  };

  /** One file sent from the form's script (T-067c2c2, D-158), as JSON. */
  const takeFile = async (request: OculusRequest, reply: OculusReply): Promise<unknown> => {
    const site = siteOf(request);
    const sent = await fileTarget(request);
    if ("error" in sent) return fileProblem(reply, sent.status, sent.error, sent.message);
    const { forms, store, context, target, words } = sent;
    const problem = (status: number, code: string, message: string) =>
      fileProblem(reply, status, code, fileProblemWords(words, code, message));
    const upload = request.upload;
    if (upload === undefined) throw new Refusal(400, "bad_body");
    const declared = upload.declaredBytes;
    if (declared === 0) return problem(400, "empty_file", "The file is empty.");
    const check = await forms.mayAddDeedFormFile(context, target, {
      ...(declared === undefined ? {} : { declaredBytes: declared }),
    });
    if (!check.ok) return serviceProblem(reply, check.issues, words);
    const received = await store.receive(site.organizationId, upload.chunks(), {
      signal: request.signal,
      usedBytes: check.value.usedBytes,
      maxBytes: check.value.maxFileBytes,
    });
    if (!received.ok) {
      switch (received.code) {
        case "empty_file":
          return problem(400, "empty_file", "The file is empty.");
        case "quota_exceeded":
        case "disk_full":
          return problem(
            507,
            "no_room",
            `Files can't be taken now. Please send them to the organization separately.`,
          );
        default:
          return problem(413, "file_too_large", "Each file can be at most 25 MB.");
      }
    }
    const result = await forms.addDeedFormFile(context, target, received.file, {
      name: fileNameOf(request),
      ...(typeof request.headers["x-oculus-file-type"] === "string"
        ? { claimedType: request.headers["x-oculus-file-type"].slice(0, 255) }
        : {}),
      clientAddress: request.ip,
    });
    if (!result.ok) return serviceProblem(reply, result.issues, words);
    reply.status(result.value.created ? 201 : 200);
    const file = result.value.file;
    return { file: { id: file.id, name: file.name, size: file.size } };
  };

  /** One held file taken off before the form is sent. */
  const dropFile = async (request: OculusRequest, reply: OculusReply): Promise<unknown> => {
    const sent = await fileTarget(request);
    if ("error" in sent) return fileProblem(reply, sent.status, sent.error, sent.message);
    const result = await sent.forms.removeDeedFormFile(
      sent.context,
      sent.target.formKey,
      request.params.fileId ?? "",
    );
    if (!result.ok) return serviceProblem(reply, result.issues, sent.words);
    return { removed: true };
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
      // The same script with its words in another language (T-089): only a
      // language whose wording a form here may use; any other is not found.
      ...Object.keys(SIGN_ASSETS).map((language) => ({
        method: "GET" as const,
        path: signScriptPath(language),
        handler: (request: OculusRequest) => {
          siteOf(request);
          if (
            options.deedForms === undefined ||
            !(APPROVED_WORDINGS.has(language) || options.deedFormDraftWording === true)
          ) {
            throw new Refusal(404, "not_found");
          }
          return SIGN_ASSETS[language];
        },
      })),
      // Files sent with the online deed form (T-067c2c2, D-158): one at a
      // time from the form's script, held for the page's seal, as JSON.
      {
        method: "POST",
        path: "/deed-of-gift/:templateId/files",
        upload: { maxBytes: DEED_FORM_FILE_MAX_BYTES },
        handler: takeFile,
      },
      {
        method: "DELETE",
        path: "/deed-of-gift/:templateId/files/:fileId",
        handler: dropFile,
      },
      // The online deed of gift form (T-067c1, D-150): shown, then taken.
      {
        method: "GET",
        path: "/deed-of-gift/:templateId",
        handler: (request) => showForm(request),
      },
      {
        method: "POST",
        path: "/deed-of-gift/:templateId",
        form: true,
        handler: (request) => takeForm(request),
      },
      // The same form opened from a donor's link (T-067d1, D-160): shown,
      // taken once, and its files. The link's secret is in the query string
      // (`?t=`), which the server never logs, never in the path.
      {
        method: "GET",
        path: "/deed-of-gift/link",
        handler: (request) => showForm(request),
      },
      {
        method: "POST",
        path: "/deed-of-gift/link",
        form: true,
        handler: (request) => takeForm(request),
      },
      {
        method: "POST",
        path: "/deed-of-gift/link/files",
        upload: { maxBytes: DEED_FORM_FILE_MAX_BYTES },
        handler: takeFile,
      },
      {
        method: "DELETE",
        path: "/deed-of-gift/link/files/:fileId",
        handler: dropFile,
      },
    ],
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
