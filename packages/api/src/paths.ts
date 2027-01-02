/**
 * Path refusals and the 405 route table (D-051).
 *
 * `pathProblem` refuses, before any handler runs, a request path that:
 * - doesn't start with `/` (absolute-form `http://host/...` and `*` included)
 * - holds a backslash, NUL or other control character, raw or encoded
 * - holds an encoded slash, backslash, NUL or dot (`%2F`, `%5C`, `%00`, `%2E`),
 *   or is still percent-encoded after one decoding (double encoding)
 * - percent-encodes a letter, digit, `-`, `_` or `~` (`/item%73`): these
 *   never need encoding, so only a client hiding a path from a check sends them
 * - has a `.` or `..` segment, or an empty segment (`//`) anywhere but the end
 * - isn't valid percent-encoded UTF-8
 *
 * `RouteTable` records every route's method and URL pattern so the not-found
 * handler can tell an unknown path (404) from a known path asked with the
 * wrong method (405, with `Allow`). Patterns are kept to what it can match
 * exactly: static segments, whole-segment `:name` parameters and a final `*`.
 * Any other find-my-way syntax (regular expressions, several parameters in
 * one segment, `::` escapes) is refused when the route is added.
 */

/** The path part of a request target: everything before `?` or `#`. */
export function pathOf(rawUrl: string): string {
  const end = rawUrl.search(/[?#]/);
  return end === -1 ? rawUrl : rawUrl.slice(0, end);
}

/** Where the reports shared outside Oculus are (T-176b2): what follows it is a secret. */
export const SHARED_REPORT_PREFIX = "/shared-report/";

/** The path as it is logged: never the secret of a shared report's link (T-176b2). */
export function loggedPath(rawUrl: string): string {
  const path = pathOf(rawUrl);
  if (path.startsWith(PREVIEW_PREFIX)) return `${PREVIEW_PREFIX}…`;
  return path.startsWith(SHARED_REPORT_PREFIX) ? `${SHARED_REPORT_PREFIX}…` : path;
}

/** Where an unpublished exhibit's preview link is (T-207l): what follows it is a secret. */
const PREVIEW_PREFIX = "/preview/";
/** The secret of a preview link's address, or undefined for any other address. */
export function previewSecret(rawUrl: string | undefined): string | undefined {
  return /^\/preview\/([A-Za-z0-9_-]{43})(?=[/?#]|$)/.exec(rawUrl ?? "")?.[1];
}
/**
 * What only a preview's pages load is asked for under the link, so it is
 * drawn from the draft: the path of the route that answers it, or undefined.
 */
export function underPreview(rawUrl: string): string | undefined {
  const secret = previewSecret(rawUrl);
  if (secret === undefined || rawUrl.length > 2048) return undefined;
  const rest = rawUrl.slice(PREVIEW_PREFIX.length + secret.length);
  return /^\/site\/(?:(?:page-styles|exhibit-styles)\/[0-9a-z.-]+|images\/[0-9a-f-]{36}\/[0-9a-f-]{36})(?=[?#]|$)/.test(
    rest,
  )
    ? rest
    : undefined;
}
/** A preview's stylesheet: the pictures of records it names, asked for under the link too. */
export function previewCss(css: string, secret: string): string {
  return css.replace(
    /url\((\s*)(["']?)(?=\/site\/images\/)/gi,
    `url($1$2${PREVIEW_PREFIX}${secret}`,
  );
}

/**
 * An exhibit's touch screen (T-207q, D-1090) is at `/touch` under its main
 * page, and everything it loads is under that address too, for a tablet
 * locked to it. Its pages are drawn by public-touch.ts; an item, a picture,
 * a stylesheet, a font or a script there is answered by its usual route:
 * this gives that route's path, or undefined for any other request. Only
 * what a public page shows is on the list: never a form, an account or data.
 */
export function underTouch(rawUrl: string): string | undefined {
  const at = rawUrl.indexOf("/touch/");
  if (at < 1 || rawUrl.length > 2048 || !TOUCH_BASE.test(rawUrl.slice(0, at))) return undefined;
  const rest = rawUrl.slice(at + "/touch".length);
  const item = TOUCH_ITEM.exec(rest)?.[1];
  if (item !== undefined) return `/records/${item}`;
  return TOUCH_ASSET.test(pathOf(rest)) ? rest : undefined;
}
/** The address everything of a touch screen's is under (`/exhibits/railroads/touch`), for one `underTouch` answered. */
export function touchRootOf(rawUrl: string): string {
  return rawUrl.slice(0, rawUrl.indexOf("/touch/") + "/touch".length);
}
/** A stylesheet for a touch screen: the pictures and fonts of this host it names, under its address. */
export function touchCss(css: string, root: string): string {
  return css.replace(/url\((\s*)(["']?)\/(?!\/)/gi, `url($1$2${root}/`);
}
const TOUCH_BASE = /^(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){1,4}$/;
const TOUCH_ITEM = /^\/items\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?(?:[?#]|$)/;
const TOUCH_ASSET =
  /^\/(?:site\.css|favicon\.ico|oculus-icon\.svg|apple-touch-icon\.png|site\/(?:logo|(?:blueprint|in-person|touch|exhibit-cards)\.css|(?:zoom|tags|touch|exhibit-cards|cards)\.js|(?:page-styles|exhibit-styles|blueprint|fonts|media|artifact-icons)\/[A-Za-z0-9._-]+|images\/[0-9a-f-]{36}\/[0-9a-f-]{36})|records\/[0-9a-f-]{36}\/files\/[0-9a-f-]{36}(?:\/play|\/tracks\/[0-9a-f-]{36}|\/iiif\/[^/]+(?:\/[^/]+){0,3})?)$/;

// eslint-disable-next-line no-control-regex -- control characters are what this refuses.
const CONTROL = /[\u0000-\u001f\u007f]/;
const ENCODED_FORBIDDEN = /%(?:2f|5c|00|2e)/i;
const STILL_ENCODED = /%[0-9a-f]{2}/i;
// %30-%39 digits, %41-%5A and %61-%7A letters, %2D "-", %5F "_", %7E "~".
const ENCODED_UNRESERVED = /%(?:3[0-9]|4[1-9a-f]|5[0-9a]|6[1-9a-f]|7[0-9a]|2d|5f|7e)/i;

/** Why a request path is refused, or `undefined` when it is acceptable. */
export function pathProblem(rawUrl: string | undefined): string | undefined {
  if (!rawUrl?.startsWith("/")) return "not an origin-form path";
  const path = pathOf(rawUrl);
  if (path.includes("\\")) return "backslash";
  if (CONTROL.test(path)) return "control character";
  if (ENCODED_FORBIDDEN.test(path)) return "encoded slash, backslash, NUL or dot";
  if (ENCODED_UNRESERVED.test(path)) return "encoded unreserved character";
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return "bad percent-encoding";
  }
  if (decoded.includes("\\") || CONTROL.test(decoded)) return "backslash or control character";
  if (STILL_ENCODED.test(decoded)) return "double encoding";
  const segments = decoded.split("/");
  for (let i = 1; i < segments.length; i++) {
    const segment = segments[i];
    if (segment === "." || segment === "..") return "dot segment";
    if (segment === "" && i < segments.length - 1) return "empty segment";
  }
  return undefined;
}

/** Files no page is, and what only a program looking for a way in asks for. */
const NO_PAGE =
  /\.(?!html?$)[a-z0-9]{1,5}$|(?:^|\/)(?:\.|wp-|cgi-bin|phpmyadmin|vendor\/|apple-touch-icon)/i;

/**
 * The address a visitor tried, as it is counted when nothing answers it
 * (S-2860): its path alone, never its query, and only one that could be a
 * page's and names no one (no `@`, nothing encoded, at most 120 characters).
 */
export function missedAddress(rawUrl: string | undefined): string | undefined {
  const path = pathOf(rawUrl ?? "").replace(/\/+$/, "");
  return /^\/[A-Za-z0-9._~/-]{1,119}$/.test(path) && !NO_PAGE.test(path) ? path : undefined;
}

type Segment =
  | { readonly kind: "static"; readonly text: string }
  | { readonly kind: "param" }
  | { readonly kind: "wildcard" };

const PARAM_NAME = /^:[A-Za-z_][A-Za-z0-9_]*$/;

function compilePattern(url: string): readonly Segment[] {
  if (!url.startsWith("/")) throw new Error(`route URL must start with "/": ${url}`);
  const parts = url.split("/").slice(1);
  return parts.map((part, index): Segment => {
    if (part === "*" && index === parts.length - 1) return { kind: "wildcard" };
    if (PARAM_NAME.test(part)) return { kind: "param" };
    if (/[:*()]/.test(part)) {
      throw new Error(
        `route URL ${url} uses router syntax the HTTP layer doesn't support ` +
          `(only static segments, whole-segment :name parameters and a final *)`,
      );
    }
    return { kind: "static", text: part };
  });
}

function matches(pattern: readonly Segment[], segments: readonly string[], maxParamLength: number) {
  for (let i = 0; i < pattern.length; i++) {
    const part = pattern[i];
    if (part === undefined) return false;
    const segment = segments[i];
    if (segment === undefined) return false;
    if (part.kind === "wildcard") return true;
    if (
      part.kind === "static"
        ? segment !== part.text
        : segment === "" || segment.length > maxParamLength
    ) {
      return false;
    }
  }
  return segments.length === pattern.length;
}

/**
 * Which routes could answer `rawUrl` (S-1423), for a server that will be
 * asked for that one address: its static segments are the address's, and a
 * parameter takes anything. Every route for an address that can't be read or
 * has a segment longer than a parameter may be, which the router refuses by
 * the routes beside it: never a guess.
 */
export function routesFor<R extends { readonly path: string }>(
  routes: readonly R[],
  rawUrl: string,
  maxParamLength: number,
): readonly R[] {
  if (
    pathOf(rawUrl)
      .split("/")
      .some((segment) => segment.length > maxParamLength)
  )
    return routes;
  let asked: string[][];
  try {
    asked = [rawUrl, underTouch(rawUrl), underPreview(rawUrl)]
      .filter((url) => url !== undefined)
      .map((url) => decodeURIComponent(pathOf(url)).split("/").slice(1));
  } catch {
    return routes;
  }
  return routes.filter((route) => {
    const pattern = compilePattern(route.path);
    return asked.some((segments) => {
      for (let i = 0; i < pattern.length; i++) {
        const part = pattern[i];
        const segment = segments[i];
        if (part === undefined || segment === undefined) return false;
        if (part.kind === "wildcard") return true;
        if (part.kind === "static" && segment !== part.text) return false;
      }
      return segments.length === pattern.length;
    });
  });
}

export class RouteTable {
  readonly #routes = new Map<string, { pattern: readonly Segment[]; methods: Set<string> }>();
  readonly #maxParamLength: number;

  constructor(maxParamLength: number) {
    this.#maxParamLength = maxParamLength;
  }

  /** Records a route; throws for URL syntax the table can't match exactly. */
  add(methods: string | readonly string[], url: string): void {
    let entry = this.#routes.get(url);
    if (entry === undefined) {
      entry = { pattern: compilePattern(url), methods: new Set() };
      this.#routes.set(url, entry);
    }
    for (const method of typeof methods === "string" ? [methods] : methods) {
      entry.methods.add(method.toUpperCase());
      if (method.toUpperCase() === "GET") entry.methods.add("HEAD");
    }
  }

  /** Every method some route accepts for this (already checked) path, sorted. */
  allowedMethods(path: string): string[] {
    let segments: string[];
    try {
      segments = decodeURIComponent(path).split("/").slice(1);
    } catch {
      return [];
    }
    const allowed = new Set<string>();
    for (const { pattern, methods } of this.#routes.values()) {
      if (matches(pattern, segments, this.#maxParamLength)) {
        for (const method of methods) allowed.add(method);
      }
    }
    return [...allowed].sort();
  }
}
