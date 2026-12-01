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

/** A page: made only by `pageReply`, sent only by the server. */
export interface PageReply {
  readonly status: number;
  readonly body: string;
}

const made = new WeakSet<object>();
const PAGE_STATUSES: ReadonlySet<number> = new Set([200, 401, 403, 404]);

/** Whether `value` is a reply `pageReply` made (a copy or a look-alike isn't). */
export function isPageReply(value: unknown): value is PageReply {
  return typeof value === "object" && value !== null && made.has(value);
}

/** A whole page (`<!doctype html>` first), with its status: 200, 401, 403 or 404. */
export function pageReply(status: 200 | 401 | 403 | 404, page: SafeHtml): PageReply {
  if (!PAGE_STATUSES.has(status)) throw new TypeError("A page is a 200, 401, 403 or 404.");
  if (!SafeHtml.is(page)) throw new TypeError("A page is html`` markup.");
  const body = page.toString();
  if (!body.startsWith("<!doctype html>"))
    throw new TypeError("A page starts with <!doctype html>.");
  const reply = Object.freeze({ status, body });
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
