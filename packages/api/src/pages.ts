/**
 * Server-built HTML pages (T-080a, D-147). D-058 refused HTML replies until
 * server-built public pages had a decision of their own; this is the only
 * way a handler sends one.
 *
 * - **Every value is escaped.** A page is written with the `html` tagged
 *   template: each `${value}` is text (`&`, `<`, `>`, `"` and `'` escaped),
 *   numbers are written as numbers, `null`, `undefined` and `false` as
 *   nothing, arrays one after another, and only a `SafeHtml` that `html`
 *   itself made goes in as markup. Anything else (an object, a function, a
 *   symbol) throws, so no value can reach a page unescaped by mistake.
 *   Attribute values must be quoted in the template (`"${value}"`).
 * - **A page reply** (`pageReply`) is the only way out: the server sends
 *   exactly `PAGE_SECURITY_HEADERS` with it (UTF-8 HTML, nosniff, no
 *   Referer, `no-store`, and a Content-Security-Policy that runs **no
 *   script at all** and loads styles, images and fonts from the page's own
 *   origin only, never inline styles, never framed, forms posted only to the
 *   same origin, no `<base>`), whatever the handler set. A page reply made
 *   any other way (a copy, a look-alike) is refused like any other value.
 */
import {
  VIDEO_FRAME_ORIGINS,
  artifactIconSvg,
  isArtifactIconId,
  redirectTarget,
} from "@oculus/core";

/** Makes a `SafeHtml`: this module's alone (set in the class's static block). */
let make: (text: string) => SafeHtml;

/** Markup made by `html`: only `html` can make one (nothing exported builds it from a string). */
export class SafeHtml {
  readonly #text: string;
  private constructor(text: string) {
    this.#text = text;
  }
  static {
    make = (text) => new SafeHtml(text);
  }
  /** True only for objects really made here (a private-field check). */
  static is(value: unknown): value is SafeHtml {
    return typeof value === "object" && value !== null && #text in value;
  }
  toString(): string {
    return this.#text;
  }
}

/**
 * A page of Blueprint's editor as markup (D-634): core's `drawBlueprint`
 * draws the checked elements, escaping every value itself. The only other
 * maker of markup here, and it takes elements, never text.
 */
export function blueprintMarkup(
  draw: typeof import("@oculus/core/blueprint").drawBlueprint,
  elements: Parameters<typeof draw>[0],
  site: Parameters<typeof draw>[1],
): SafeHtml {
  return make(draw(elements, site));
}

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Text, escaped for HTML text and quoted attribute values. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

function piece(value: unknown): string {
  if (value === null || value === undefined || value === false) return "";
  if (typeof value === "string") return escapeHtml(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Only finite numbers go into a page.");
    return String(value);
  }
  if (SafeHtml.is(value)) return value.toString();
  if (Array.isArray(value)) return value.map(piece).join("");
  throw new TypeError("Only text, numbers, html`` markup and lists of them go into a page.");
}

/** Markup with every interpolated value escaped (see the module header). */
export function html(strings: TemplateStringsArray, ...values: readonly unknown[]): SafeHtml {
  // Called as a tag only: a template's own strings are a frozen array with
  // a frozen `raw` beside it, so text built at run time isn't taken as markup.
  const given: unknown = strings;
  const raw: unknown = (given as { raw?: unknown } | null)?.raw;
  if (
    !Array.isArray(given) ||
    !Object.isFrozen(given) ||
    !Array.isArray(raw) ||
    !Object.isFrozen(raw) ||
    given.length !== values.length + 1
  ) {
    throw new TypeError("html is a template tag: html`…`.");
  }
  let out = strings[0] ?? "";
  for (const [i, value] of values.entries()) {
    out += piece(value) + (strings[i + 1] ?? "");
  }
  return make(out);
}

/** Set on every page reply; handlers can't change them. */
export const PAGE_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "content-type": "text/html; charset=utf-8",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "cache-control": "no-store",
  // A public host answers HTML or JSON by what the request accepts (D-147).
  vary: "Accept",
});

/**
 * The same headers for the one kind of page allowed a script (T-067c2a):
 * scripts from the page's own origin only (`script-src 'self'`), never
 * inline, never another origin's, never `eval`; the script may send
 * requests to its own origin only (`connect-src 'self'`, the deed form's
 * file uploads, T-067c2c2).
 */
export const PAGE_SCRIPT_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  ...PAGE_SECURITY_HEADERS,
  "content-security-policy":
    "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
});

/**
 * The record a public page is about, for the edit bar (S-907a): its ID (in
 * the page's own address already), what the page shows it to be, and for a
 * scan the item its page links to.
 */
export interface EditRecord {
  readonly id: string;
  readonly as:
    "item" | "scan" | "file" | "collection" | "series" | "folder" | "person" | "group" | "place";
  readonly itemId?: string;
}

/** A page: made only by `pageReply` or `redirectReply`, sent only by the server. */
export interface PageReply {
  readonly status: number;
  readonly body: string;
  /** The site page's ID when the page is one of the site's own (T-087a: the edit bar's Edit page). */
  readonly editPageId?: string;
  /** The page is built in the page builder: the edit bar's Edit page opens the builder (T-131q). */
  readonly editInBuilder?: true;
  /** The site's own record the page is about: the edit bar's Edit item (S-907a). Never in the body. */
  readonly editRecord?: EditRecord;
  /** A redirect's target (`redirectReply`): a path on the same site, sent as `Location`. */
  readonly location?: string;
  /**
   * The one other origin the page may load images from (a map's tile
   * provider, T-086b1, D-179): an https origin, checked by `pageReply`.
   */
  readonly imageOrigin?: string;
  /** The page loads a script of this server's own (`PAGE_SCRIPT_SECURITY_HEADERS`); left out for none. */
  readonly script?: true;
  /** The page shows a page of its own site in a frame (T-203: the click map). */
  readonly ownFrames?: true;
  /** The page has a video (T-131n): frames from YouTube's and Vimeo's player addresses only. */
  readonly videos?: true;
  /** The page plays the collection's own recordings (T-141e1): media from this host only. */
  readonly recordings?: true;
  /**
   * The page has a form posted without a script (T-176c). A browser sends
   * `Origin: null` with a form from a `no-referrer` page, which the Origin
   * check (origin.ts) refuses, so this page's Referer stays on this host.
   * `pageReply` sets it for every page whose markup has a POST form (S-677).
   */
  readonly posts?: true;
  /**
   * An embed page (T-167, D-493): the other websites (https origins,
   * checked by `pageReply`) that may show it in a frame, besides the site
   * itself. Left out, the page can't be framed at all.
   */
  readonly frameAncestors?: readonly string[];
  /**
   * The other origins this page's forms may end at (S-655: a visitor's
   * sign-in button answers with a redirect to Google or Microsoft, and
   * browsers hold `form-action` against that too). https, checked by
   * `pageReply`. Left out, only the site itself.
   */
  readonly formOrigins?: readonly string[];
}

/** Sent with a script of this server's own (T-067c2a). */
export const SCRIPT_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "content-type": "text/javascript; charset=utf-8",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cross-origin-resource-policy": "same-origin",
  "cache-control": "no-store",
});

/** A script: made only by `scriptAsset`, from code written in Oculus itself, sent only by the server. */
export interface ScriptAsset {
  readonly code: string;
}

const scripts = new WeakSet<object>();

/**
 * A script of Oculus's own to send (T-067c2a). Only code written in this
 * repository goes here (a constant), never anything read from a request
 * or the database.
 */
export function scriptAsset(code: string, options: { readonly bundle?: true } = {}): ScriptAsset {
  // `bundle`: the old map page's, which holds the packages it uses (T-215).
  const most = options.bundle === true ? 1024 * 1024 : 64 * 1024;
  if (typeof code !== "string" || code.length === 0 || code.length > most) {
    throw new TypeError(`A script is up to ${String(most / 1024)} KiB of code.`);
  }
  const asset = Object.freeze({ code });
  scripts.add(asset);
  return asset;
}

/** Whether `value` is a script `scriptAsset` made. */
export function isScriptAsset(value: unknown): value is ScriptAsset {
  return typeof value === "object" && value !== null && scripts.has(value);
}

/**
 * Where the layout leaves room for the edit bar (T-087a, D-166). Values put
 * into a page are escaped (`<` included), so only the layout's own markup
 * can hold it; `pageBodyWith` replaces the first one when the page is sent.
 */
export const EDITOR_BAR_MARKER = "<!--oculus-editor-bar-->";

/** The page's body as sent: the edit bar in the layout's place for it, or nothing there. */
export function pageBodyWith(page: PageReply, bar?: SafeHtml, tail?: SafeHtml): string {
  if (!isPageReply(page)) throw new TypeError("Not a page reply.");
  if (bar !== undefined && !SafeHtml.is(bar)) throw new TypeError("The bar is html`` markup.");
  if (tail !== undefined && !SafeHtml.is(tail)) throw new TypeError("The tail is html`` markup.");
  const at = page.body.indexOf(EDITOR_BAR_MARKER);
  if (at < 0) return page.body;
  const end = tail === undefined ? -1 : page.body.lastIndexOf("</body>");
  return (
    page.body.slice(0, at) +
    (bar === undefined ? "" : bar.toString()) +
    (tail === undefined || end < at
      ? page.body.slice(at + EDITOR_BAR_MARKER.length)
      : page.body.slice(at + EDITOR_BAR_MARKER.length, end) +
        tail.toString() +
        page.body.slice(end))
  );
}

/**
 * The analytics script's tag, and a page drawn for the click map, in a page
 * as sent (T-203): only Oculus's own markup can hold them, since values put
 * into a page are escaped (`<` included), as with `<form` (S-677).
 */
const INSIGHTS_TAG = /<script\s+src="\/site\/insights\.js\?v=[0-9a-f]{16}"[^>]*>/;
const MAP_TAG = '<template id="oculus-map" ';

/** What Google Analytics needs, as Google lists it for a strict policy (T-203, D-970): on pages that use it only. */
const GOOGLE_SOURCES = "https://*.google-analytics.com https://*.googletagmanager.com";
const googlePolicy = (policy: string): string =>
  policy
    .replace("script-src 'self'", "script-src 'self' https://www.googletagmanager.com")
    .replace(
      "connect-src 'self'",
      `connect-src 'self' ${GOOGLE_SOURCES} https://*.analytics.google.com`,
    )
    .replace("img-src 'self'", `img-src 'self' ${GOOGLE_SOURCES}`);

/**
 * A form posted with POST in a page's markup (S-677): `<form …method="post"…>`,
 * any case, quoted or not. Only Oculus's own markup can hold `<form`, since
 * values put into a page are escaped (`<` included).
 */
const POST_FORM = /<form\b[^>]*\bmethod\s*=\s*["']?post\b/i;

/** Whether page markup holds a form posted with POST (S-677). */
export function hasPostForm(markup: string): boolean {
  return POST_FORM.test(markup);
}

/**
 * A script of this server's own in a page's markup (S-1596), as the site's
 * pages load them. Only Oculus's own markup can hold `<script`, as `<form`.
 */
const OWN_SCRIPT = /<script\s+src="\/site\//;

const HTTPS_ORIGIN =
  /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/;

/**
 * The headers a page is sent with: `PAGE_SECURITY_HEADERS`, except that a
 * page with an `imageOrigin` may load images from that origin too and sends
 * only the site's origin as the Referer to it (a tile provider such as
 * OpenStreetMap asks for one), and a page with a POST form (`posts`, or one
 * in `sent`, the body as sent with the edit bar) sends its Referer, and so
 * its Origin, to this host only (`same-origin`, S-677). Nothing else is
 * loosened.
 */
export function pageSecurityHeaders(
  page: PageReply | undefined,
  sent?: string,
): Readonly<Record<string, string>> {
  // A page with this server's own script (T-067c2a) starts from its headers.
  // So does one with the analytics script, which alone may bring Google's (T-203).
  const tag = page === undefined ? null : INSIGHTS_TAG.exec(sent ?? "");
  const counted = tag?.[0];
  const mapped = page !== undefined && sent?.includes(MAP_TAG) === true;
  const own =
    page?.script === true || counted !== undefined
      ? PAGE_SCRIPT_SECURITY_HEADERS
      : PAGE_SECURITY_HEADERS;
  let policy = own["content-security-policy"] ?? "";
  if (counted !== undefined && /\sdata-google="G-/.test(counted)) {
    policy = googlePolicy(policy);
  }
  // A page drawn for the click map is framed by the site itself; the map's page frames it.
  if (mapped) policy = policy.replace("frame-ancestors 'none'", "frame-ancestors 'self'");
  if (page?.ownFrames === true) policy += "; frame-src 'self'";
  const scripted: Readonly<Record<string, string>> =
    policy === own["content-security-policy"]
      ? own
      : Object.freeze({ ...own, "content-security-policy": policy });
  // A page with a video (T-131n, D-513) may frame the two players' fixed origins, nothing else.
  const base: Readonly<Record<string, string>> =
    page?.videos === true
      ? Object.freeze({
          ...scripted,
          "content-security-policy": `${scripted["content-security-policy"] ?? ""}; frame-src ${VIDEO_FRAME_ORIGINS.join(" ")}`,
        })
      : scripted;
  // A page with a recording (T-141e1, D-523) plays this host's own files, nothing else.
  const played: Readonly<Record<string, string>> =
    page?.recordings === true
      ? Object.freeze({
          ...base,
          "content-security-policy": `${base["content-security-policy"] ?? ""}; media-src 'self'`,
        })
      : base;
  // A page with a POST form (S-677), the edit bar's added on sending (`sent`) included.
  const posts = page?.posts === true || (sent !== undefined && hasPostForm(sent));
  const posting: Readonly<Record<string, string>> = posts
    ? Object.freeze({ ...played, "referrer-policy": "same-origin" })
    : played;
  // An embed page (T-167, D-493) may be framed by its site and the websites it lists, no others.
  const ancestors = page?.frameAncestors;
  const framed: Readonly<Record<string, string>> =
    ancestors !== undefined && ancestors.length > 0 && ancestors.every((a) => HTTPS_ORIGIN.test(a))
      ? Object.freeze({
          ...posting,
          "content-security-policy": (posting["content-security-policy"] ?? "").replace(
            "frame-ancestors 'none'",
            `frame-ancestors 'self' ${ancestors.join(" ")}`,
          ),
        })
      : posting;
  const forms = page?.formOrigins;
  const posted: Readonly<Record<string, string>> =
    forms !== undefined && forms.length > 0 && forms.every((o) => HTTPS_ORIGIN.test(o))
      ? Object.freeze({
          ...framed,
          "content-security-policy": (framed["content-security-policy"] ?? "").replace(
            "form-action 'self'",
            `form-action 'self' ${forms.join(" ")}`,
          ),
        })
      : framed;
  const origin = page?.imageOrigin;
  if (origin === undefined || !HTTPS_ORIGIN.test(origin)) return posted;
  return Object.freeze({
    ...posted,
    "referrer-policy": "strict-origin",
    "content-security-policy": (posted["content-security-policy"] ?? "").replace(
      "img-src 'self'",
      `img-src 'self' ${origin}`,
    ),
  });
}

/** The most websites one embed page names as allowed to frame it (core's MAX_EMBED_ORIGINS). */
const MAX_FRAME_ANCESTORS = 20;

const made = new WeakSet<object>();
const PAGE_STATUSES: ReadonlySet<number> = new Set([200, 401, 403, 404, 422, 429, 503]);

/** Whether `value` is a reply `pageReply` made (a copy or a look-alike isn't). */
export function isPageReply(value: unknown): value is PageReply {
  return typeof value === "object" && value !== null && made.has(value);
}

/**
 * A whole page (`<!doctype html>` first), with its status: 200, 401, 403, 404,
 * 422, 429 or 503 (not ready yet). `imageOrigin` (an https origin, lower case, no path) lets it load
 * images from there too (a map's tiles).
 */
export function pageReply(
  status: 200 | 401 | 403 | 404 | 422 | 429 | 503,
  page: SafeHtml,
  options: {
    readonly editPageId?: string;
    readonly editInBuilder?: boolean;
    readonly editRecord?: EditRecord;
    readonly imageOrigin?: string;
    readonly script?: boolean;
    readonly ownFrames?: boolean;
    readonly videos?: boolean;
    readonly recordings?: boolean;
    readonly posts?: boolean;
    readonly frameAncestors?: readonly string[];
    readonly formOrigins?: readonly string[];
  } = {},
): PageReply {
  if (!PAGE_STATUSES.has(status))
    throw new TypeError("A page is a 200, 401, 403, 404, 422, 429 or 503.");
  if (!SafeHtml.is(page)) throw new TypeError("A page is html`` markup.");
  const body = page.toString();
  if (!body.startsWith("<!doctype html>"))
    throw new TypeError("A page starts with <!doctype html>.");
  const origin = options.imageOrigin;
  if (origin !== undefined && !HTTPS_ORIGIN.test(origin)) {
    throw new TypeError("An image origin is https://host[:port].");
  }
  const ancestors = options.frameAncestors;
  if (
    ancestors !== undefined &&
    (ancestors.length === 0 ||
      ancestors.length > MAX_FRAME_ANCESTORS ||
      !ancestors.every((a) => typeof a === "string" && HTTPS_ORIGIN.test(a)))
  ) {
    throw new TypeError(`Frame ancestors are 1 to ${String(MAX_FRAME_ANCESTORS)} https origins.`);
  }
  const forms = options.formOrigins;
  if (forms !== undefined && !forms.every((o) => typeof o === "string" && HTTPS_ORIGIN.test(o))) {
    throw new TypeError("A form's other origins are https://host[:port].");
  }
  const reply = Object.freeze({
    status,
    body,
    ...(forms === undefined || forms.length === 0
      ? {}
      : { formOrigins: Object.freeze([...forms]) }),
    ...(options.editPageId === undefined ? {} : { editPageId: options.editPageId }),
    ...(options.editInBuilder === true ? { editInBuilder: true as const } : {}),
    ...(options.editRecord === undefined
      ? {}
      : { editRecord: Object.freeze({ ...options.editRecord }) }),
    ...(origin === undefined ? {} : { imageOrigin: origin }),
    // A page that has one may load it, whatever drew it: a popup's search box, a header's slides.
    ...(options.script === true || OWN_SCRIPT.test(body) ? { script: true as const } : {}),
    ...(options.ownFrames === true ? { ownFrames: true as const } : {}),
    ...(options.videos === true ? { videos: true as const } : {}),
    ...(options.recordings === true ? { recordings: true as const } : {}),
    ...(options.posts === true || hasPostForm(body) ? { posts: true as const } : {}),
    ...(ancestors === undefined ? {} : { frameAncestors: Object.freeze([...ancestors]) }),
  });
  made.add(reply);
  return reply;
}

/**
 * A page made here, its markup drawn again (T-207q: an exhibit's touch
 * screen): `redraw` is given the page's own body and answers the new one,
 * from it and `html` markup alone. The new page loads this server's own
 * scripts and nothing of any other host's: no tiles, videos or frames, and
 * it has no edit bar.
 */
export function redrawnPage(page: PageReply, redraw: (body: string) => string): PageReply {
  if (!isPageReply(page)) throw new TypeError("Not a page reply.");
  return pageReply(200, make(redraw(page.body)), {
    script: true,
    ...(page.recordings === true ? { recordings: true } : {}),
  });
}

/**
 * A page made here, as an exhibit's preview link shows it (T-207l): its own
 * body gone through by `redraw`, `head` in its head and `note` first in what
 * is read. It may load what the page could, and it has no edit bar.
 */
export function previewReply(
  page: PageReply,
  how: {
    readonly redraw: (body: string) => string;
    readonly head: SafeHtml;
    readonly note: SafeHtml;
  },
): PageReply {
  if (!isPageReply(page) || page.status !== 200) throw new TypeError("Not a page to preview.");
  const body = how
    .redraw(page.body)
    .replace(EDITOR_BAR_MARKER, "")
    .replace("</head>", () => `${how.head.toString()}</head>`)
    .replace(/<body[^>]*>/, (open) => `${open}${how.note.toString()}`);
  return pageReply(200, make(body), {
    ...(page.imageOrigin === undefined ? {} : { imageOrigin: page.imageOrigin }),
    ...(page.script === true ? { script: true } : {}),
    ...(page.videos === true ? { videos: true } : {}),
    ...(page.recordings === true ? { recordings: true } : {}),
  });
}

/**
 * A redirect to `location`, permanent unless it is told otherwise, a path on the same site (T-088a,
 * D-167): checked again here with core's `redirectTarget` (one `/` first,
 * never `//` or `/\`, printable ASCII only), so nothing else can become a
 * `Location` header. Its small body links to the target for anything that
 * doesn't follow redirects.
 */
export function redirectReply(location: string, status: 301 | 302 = 301): PageReply {
  if (redirectTarget(location) !== location) {
    throw new TypeError("A redirect goes to a path on the same site.");
  }
  const body = html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>Moved</title>
      </head>
      <body>
        <p>This page has moved to <a href="${location}">${location}</a>.</p>
      </body>
    </html>`.toString();
  const reply = Object.freeze({ status, body, location });
  made.add(reply);
  return reply;
}

/**
 * Whether a request asks for a page rather than data: its `Accept` header
 * names `text/html` (as every browser's navigation does) and doesn't prefer
 * `application/json`. Requests with no `Accept`, `*\/*` only, or JSON get
 * the API's JSON replies as before.
 */
export function wantsPage(accept: string | undefined): boolean {
  if (accept === undefined) return false;
  let htmlQ = -1;
  let jsonQ = -1;
  for (const part of accept.toLowerCase().split(",")) {
    const [type = "", ...params] = part.trim().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const weight = q === undefined ? 1 : Number(q.slice(2));
    const w = Number.isFinite(weight) ? weight : 0;
    if (type.trim() === "text/html") htmlQ = Math.max(htmlQ, w);
    if (type.trim() === "application/json") jsonQ = Math.max(jsonQ, w);
  }
  return htmlQ > 0 && htmlQ >= jsonQ;
}

/**
 * An artifact icon's own `<svg>`, drawn inline (the home page's banner,
 * John 2026-12-07): the fixed drawings from @oculus/core, chosen by exact id
 * (anything else is refused), never text from a request or a record. Inline
 * so a page with many icons costs one request, not one per icon.
 */
export function artifactIconHtml(id: string, size = 48): SafeHtml {
  if (!isArtifactIconId(id)) throw new TypeError("Not an artifact icon.");
  return make(artifactIconSvg(id, size));
}
