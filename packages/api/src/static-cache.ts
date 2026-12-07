/**
 * Public sites' fixed files served by the web server, without starting Node
 * (S-186a, D-254). On shared hosting (deploy/siteground) every request that
 * reaches Oculus costs a Node process (or, with the always-running app, a
 * proxy hop); the public pages' stylesheet, scripts, fonts and icons are the
 * same for every visitor, so the web server can answer them from a copy.
 *
 * How it fits together:
 * - A page links its stylesheet and scripts with their content's version:
 *   `/site.css?v=<16 hex>`, `/site/zoom.js?v=<16 hex>` (`assetVersion`, the
 *   first 16 hex digits of the SHA-256 of the bytes Oculus sends, before a
 *   path site's rewriting).
 * - The front (cgi.ts and the always-running app, through `answerRequest`)
 *   marks an answer the web server may keep a copy of with the header
 *   `x-oculus-static` (`staticMarkOf`): `versioned` when the asked version
 *   is the content's own (that address can never mean other bytes, so it is
 *   kept for a year), `fixed` for a font, an artifact icon or the Oculus
 *   icon (cleared at each update by update.sh). Only a GET's 200 with no
 *   cookie is marked; anything else (a locked site's refusal, an old
 *   version asked for) is not.
 * - index.php writes a marked answer for a path site into
 *   `public_html/oculus-cache/<name>/…` and `.htaccess` sends the next
 *   request for that address there (served by Apache with the same security
 *   headers), falling back to Oculus whenever no copy exists.
 *
 * Nothing here decides what is public: the copy is of an answer Oculus has
 * already given to an anonymous visitor (no cookie was set), for addresses
 * whose answer is the same for every visitor.
 */
import { createHash } from "node:crypto";

/** The header the front sets on an answer the web server may keep a copy of. */
export const STATIC_MARK_HEADER = "x-oculus-static";

/** A fixed file's version: the first 16 hex digits of its SHA-256. */
export function assetVersion(body: string | Uint8Array): string {
  return createHash("sha256").update(body).digest("hex").slice(0, 16);
}

/** Addresses whose links carry `?v=<version>` (a site's own path, after its name). */
export const VERSIONED_STATIC_PATHS: ReadonlySet<string> = new Set([
  "/site.css",
  "/site/zoom.js",
  "/site/search.js",
]);

/** Fixed files, the same for every site and every visitor (fonts, artifact icons, the Oculus icon). */
const FIXED_STATIC_PATH =
  /^\/(?:site\/fonts\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.woff2|site\/artifact-icons\/[a-z0-9][a-z0-9-]{0,60}\.svg|favicon\.ico|oculus-icon\.svg|apple-touch-icon\.png)$/;

const VERSION_QUERY = /^v=([0-9a-f]{16})$/;

export type StaticMark = "versioned" | "fixed";

/** The cache header for a versioned copy: its address never means other bytes. */
export const VERSIONED_CACHE_CONTROL = "public, max-age=31536000, immutable";

/**
 * Whether an answer to `url` (a site's own address, after its name was
 * taken off) may be kept by the web server, and how.
 */
export function staticMarkOf(input: {
  readonly method: string;
  readonly url: string;
  readonly status: number;
  readonly headers: Readonly<Record<string, string | readonly string[]>>;
  readonly body: Uint8Array;
}): StaticMark | undefined {
  if (input.method !== "GET" || input.status !== 200 || input.body.length === 0) return undefined;
  for (const name of Object.keys(input.headers)) {
    if (name.toLowerCase() === "set-cookie") return undefined;
  }
  const q = input.url.indexOf("?");
  const path = q < 0 ? input.url : input.url.slice(0, q);
  const query = q < 0 ? "" : input.url.slice(q + 1);
  if (path.includes("#") || query.includes("#")) return undefined;
  if (VERSIONED_STATIC_PATHS.has(path)) {
    const asked = VERSION_QUERY.exec(query)?.[1];
    return asked !== undefined && asked === assetVersion(input.body) ? "versioned" : undefined;
  }
  if (query === "" && FIXED_STATIC_PATH.test(path)) return "fixed";
  return undefined;
}

/**
 * The header the front sets on every answer for a path site's address
 * (S-233, D-310): `<name> <owner>`, the site's path name and a stamp of
 * which site holds it now. index.php keeps copies only for the name an
 * answer gives (not the settings file's list, so names kept in Oculus,
 * D-289, get copies too), and clears a name's copies when an answer names
 * another owner for it, or none. It never reaches the browser.
 */
export const PATH_SITE_HEADER = "x-oculus-path-site";

/** Which site holds a path name: 16 hex digits of the SHA-256 of its ID. */
export function pathSiteOwner(siteId: string): string {
  return createHash("sha256").update(`oculus-path-site:${siteId}`).digest("hex").slice(0, 16);
}

/** The value of `PATH_SITE_HEADER` for a site at a path. */
export function pathSiteMark(site: { readonly name: string; readonly siteId: string }): string {
  return `${site.name} ${pathSiteOwner(site.siteId)}`;
}
