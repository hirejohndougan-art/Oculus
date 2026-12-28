/**
 * Public sites at a path on the admin's own host (D-230): shared hosting
 * where every site lives at `https://oculus.example.org/<name>/` and the
 * staff admin at `https://oculus.example.org/`, with no subdomain per site.
 *
 * `OCULUS_PATH_SITES='archives=<site id>,cemetery=<site id>'` (cgi.ts only).
 * Oculus itself still serves each public site on a host of its own (D-090):
 * here every name gets a stand-in origin, `https://<name>.path-site.invalid`
 * (`.invalid` is reserved and never resolves), added to `OCULUS_ORIGINS` and
 * `OCULUS_PUBLIC_SITES`. A request for `/<name>/…` is handed to the server
 * with that stand-in host and the name taken off its path; its answer comes
 * back with the name put in front of the root-relative addresses in its
 * links, styles and redirects, and the stand-in origin replaced by
 * `<admin origin>/<name>` in every answer (the admin's "View public site"
 * included). Everything else (the admin, `/api`) is passed on unchanged.
 *
 * The trade-off, accepted for the Dickinson install (John, 2026-12-02):
 * public pages share the admin's origin, so the staff session cookie
 * (`__Host-`, which must be `Path=/`) is sent with them, and their
 * `'self'` in the Content-Security-Policy covers `/api`. What stands between
 * a public page and the staff routes is that policy (no inline script, only
 * Oculus's own script files), the CSRF header every staff change needs, and
 * uploaded files being served sandboxed (`FILE_CSP`). D-052's separate host
 * is still the default everywhere else.
 */
import {
  MAX_PATH_SITE_NAME,
  RESERVED_PATH_SITE_NAMES,
  isPathSiteNameShape,
  isSiteId,
} from "@oculus/core";
import { listStoredPathSites, type Queryable } from "@oculus/db";
import { OCULUS_COOKIES } from "./cookies.js";

/**
 * A public site's own cookies (S-413, D-423): a visitor's unlock, their
 * sign-in (T-172c), the edit
 * bar, closed popups, the search view, the language chosen (S-1422). On its own host each is the site's
 * alone; path sites share the admin's host, and a `__Host-` cookie must be
 * `Path=/`, so in the browser each is named by its site
 * (`__Host-oculus_visitor-archives`): unlocking or opening the bar on one
 * path site never reaches another. The server still reads and writes the
 * plain names; the routing renames them both ways.
 */
export const PATH_SITE_COOKIES: readonly string[] = Object.freeze([
  OCULUS_COOKIES.visitor,
  OCULUS_COOKIES.visitorSession,
  OCULUS_COOKIES.visitorCode,
  OCULUS_COOKIES.visitorProvider,
  OCULUS_COOKIES.editor,
  OCULUS_COOKIES.popups,
  OCULUS_COOKIES.searchView,
  OCULUS_COOKIES.language,
  OCULUS_COOKIES.insights,
  OCULUS_COOKIES.insightsChoice,
]);

/** A site cookie's name in the browser for a path site (S-413). */
export function pathSiteCookieName(name: string, site: Pick<PathSite, "name">): string {
  return `${name}-${site.name}`;
}

/**
 * The Cookie header a path site's request goes on with (S-413): its own
 * site cookies under their plain names; any plain one (from before, or
 * planted) and other sites' left out. Everything else unchanged.
 */
export function pathSiteCookieHeader(header: string, site: Pick<PathSite, "name">): string {
  const kept: string[] = [];
  for (const pair of header.split(";")) {
    const eq = pair.indexOf("=");
    const name = (eq < 0 ? pair : pair.slice(0, eq)).replace(/^[ \t]+|[ \t]+$/g, "");
    const value = eq < 0 ? "" : pair.slice(eq + 1).replace(/^[ \t]+|[ \t]+$/g, "");
    if (PATH_SITE_COOKIES.includes(name)) continue;
    const own = PATH_SITE_COOKIES.find((plain) => name === pathSiteCookieName(plain, site));
    if (own !== undefined) {
      kept.push(`${own}=${value}`);
      continue;
    }
    // Another site's (a site cookie's name, a dash, a name): not this site's.
    if (PATH_SITE_COOKIES.some((plain) => name.startsWith(`${plain}-`))) continue;
    if (name !== "") kept.push(eq < 0 ? name : `${name}=${value}`);
  }
  return kept.join("; ");
}

/** A Set-Cookie line from a path site's answer, its site cookie named by the site (S-413). */
function pathSiteSetCookie(line: string, site: Pick<PathSite, "name">): string {
  const eq = line.indexOf("=");
  if (eq < 0) return line;
  const name = line.slice(0, eq);
  return PATH_SITE_COOKIES.includes(name)
    ? `${pathSiteCookieName(name, site)}${line.slice(eq)}`
    : line;
}

export const PATH_SITES_ENV = "OCULUS_PATH_SITES";
const ADMIN_ORIGIN_ENV = "OCULUS_ADMIN_ORIGIN";

/** The stand-in hosts' shared ending: `.invalid` never resolves (RFC 6761). */
export const PATH_SITE_HOST_SUFFIX = ".path-site.invalid";

/** The name rules (shape, length, reserved names) are core's (D-289). */
export { RESERVED_PATH_SITE_NAMES };

export interface PathSite {
  /** The name in the address (`archives`). */
  readonly name: string;
  readonly siteId: string;
  /** The stand-in origin the server serves the site on. */
  readonly standIn: string;
  /** Where visitors find it: `<admin origin>/<name>`. */
  readonly base: string;
}

/** A former name (S-197): links under it are sent on to the site's name now. */
export interface PathSiteFormer {
  readonly name: string;
  readonly to: PathSite;
}

export interface PathSites {
  readonly adminOrigin: string;
  readonly sites: readonly PathSite[];
  /** Former names kept in Oculus (S-197, D-289); none from the settings file. */
  readonly formers?: readonly PathSiteFormer[];
}

/** A name as Oculus stores it (`site_public_paths`, S-197): current, or a former one. */
export interface StoredPathSiteName {
  readonly name: string;
  readonly siteId: string;
  readonly current: boolean;
}

/** The admin's own https origin from `OCULUS_ADMIN_ORIGIN`, or undefined. */
export function adminOriginForPaths(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const text = env[ADMIN_ORIGIN_ENV]?.trim() ?? "";
  try {
    const url = new URL(text);
    return url.origin === text && url.protocol === "https:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

function pathSite(adminOrigin: string, name: string, siteId: string): PathSite {
  return Object.freeze({
    name,
    siteId,
    standIn: `https://${name}${PATH_SITE_HOST_SUFFIX}`,
    base: `${adminOrigin}/${name}`,
  });
}

/**
 * The settings file's path sites with the names kept in Oculus added
 * (S-197, D-289). The settings file wins on a clash: a stored name it
 * lists, or a stored name for a site it lists, is left out. A stored name
 * that breaks the rules (a name Oculus has since reserved, say) is left
 * out too, never served. Former names are kept only while they point at a
 * site served here and no site's name now is the same. Without
 * `OCULUS_ADMIN_ORIGIN` there is nothing to put the names under, so the
 * stored ones are left out.
 */
export function withStoredPathSites(
  env: Readonly<Record<string, string | undefined>>,
  fromEnv: PathSites | undefined,
  stored: readonly StoredPathSiteName[],
): PathSites | undefined {
  const adminOrigin = fromEnv?.adminOrigin ?? adminOriginForPaths(env);
  if (adminOrigin === undefined || stored.length === 0) return fromEnv;
  const sites: PathSite[] = [...(fromEnv?.sites ?? [])];
  const names = new Set(sites.map((s) => s.name));
  const siteIds = new Set(sites.map((s) => s.siteId));
  const usable = (n: string): boolean =>
    isPathSiteNameShape(n) && !RESERVED_PATH_SITE_NAMES.has(n) && !names.has(n);
  for (const row of stored) {
    if (!row.current || !usable(row.name) || !isSiteId(row.siteId) || siteIds.has(row.siteId)) {
      continue;
    }
    sites.push(pathSite(adminOrigin, row.name, row.siteId));
    names.add(row.name);
    siteIds.add(row.siteId);
  }
  const formers: PathSiteFormer[] = [];
  for (const row of stored) {
    if (row.current || !usable(row.name)) continue;
    // Only to a name Oculus keeps: a site the settings file lists is moved there.
    const to = sites.find(
      (s) => s.siteId === row.siteId && !(fromEnv?.sites ?? []).some((e) => e.name === s.name),
    );
    if (to === undefined) continue;
    formers.push(Object.freeze({ name: row.name, to }));
    names.add(row.name);
  }
  return Object.freeze({
    adminOrigin,
    sites: Object.freeze(sites),
    formers: Object.freeze(formers),
  });
}

/** `OCULUS_PATH_SITES`, checked; undefined when it isn't set. Throws when it is wrong. */
export function pathSitesFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): PathSites | undefined {
  const raw = env[PATH_SITES_ENV];
  if (raw === undefined || raw.trim() === "") return undefined;
  const adminOrigin = adminOriginForPaths(env);
  if (adminOrigin === undefined) {
    throw new Error(
      `${PATH_SITES_ENV} needs ${ADMIN_ORIGIN_ENV} set to the admin's own https origin: the sites live under it.`,
    );
  }
  const seen = new Set<string>();
  const sites: PathSite[] = [];
  for (const entry of raw.split(",").map((e) => e.trim())) {
    const at = entry.lastIndexOf("=");
    const name = at < 0 ? "" : entry.slice(0, at).trim();
    const siteId = at < 0 ? "" : entry.slice(at + 1).trim();
    if (!isPathSiteNameShape(name) || !isSiteId(siteId)) {
      throw new Error(
        `${PATH_SITES_ENV} entries are <name>=<site id>: the name lower case letters and digits joined by hyphens (at most ${String(MAX_PATH_SITE_NAME)}), the site ID a lowercase UUID; refusing ${JSON.stringify(entry)}`,
      );
    }
    if (RESERVED_PATH_SITE_NAMES.has(name)) {
      throw new Error(
        `${PATH_SITES_ENV}: "${name}" is used by Oculus itself (the admin or the server); choose another name.`,
      );
    }
    if (seen.has(name)) throw new Error(`${PATH_SITES_ENV}: "${name}" is listed twice`);
    seen.add(name);
    sites.push(pathSite(adminOrigin, name, siteId));
  }
  return Object.freeze({ adminOrigin, sites: Object.freeze(sites) });
}

/**
 * What the admin and the connector need to know about path sites (S-197,
 * S-198): where the names go (`<admin origin>/`), and the names the
 * settings file holds, which win on a clash. Only behind the PHP front
 * (one-request mode), the only place path sites are served (D-230).
 */
export interface PathSiteSettings {
  /** `<admin origin>/`: a site named `library` is at `<base>library/`. */
  readonly base: string;
  readonly fixed: readonly { readonly name: string; readonly siteId: string }[];
}

/**
 * Whether names kept in Oculus can be served here: the admin's own https
 * origin to put them under, and the public reader every public site needs
 * (D-080). The settings file's names follow their own rules (D-230).
 */
export function servesPathSites(env: Readonly<Record<string, string | undefined>>): boolean {
  return (
    adminOriginForPaths(env) !== undefined && (env[PUBLIC_READER_URL_ENV]?.trim() ?? "") !== ""
  );
}

/** The public reader's connection setting (public-sites.ts's `PUBLIC_DATABASE_URL_ENV`). */
const PUBLIC_READER_URL_ENV = "OCULUS_PUBLIC_DATABASE_URL";

export function pathSiteSettings(
  env: Readonly<Record<string, string | undefined>>,
  servingMode: string | undefined,
): PathSiteSettings | undefined {
  if (servingMode !== "one-request" || !servesPathSites(env)) return undefined;
  const origin = adminOriginForPaths(env);
  if (origin === undefined) return undefined;
  let fixed: PathSiteSettings["fixed"] = [];
  try {
    fixed = (pathSitesFromEnv(env)?.sites ?? []).map((s) =>
      Object.freeze({ name: s.name, siteId: s.siteId }),
    );
  } catch {
    // A wrong setting stops every request before this is read (cgi.ts).
  }
  return Object.freeze({ base: `${origin}/`, fixed: Object.freeze(fixed) });
}

/**
 * The path sites for one request or cron run (S-197, D-289): the settings
 * file's, with the names kept in Oculus read from `db` (one small query).
 * When they can't be read (the database update that adds them isn't
 * installed yet, say) the settings file's are used alone and the reason
 * goes to `err` (the host's log), never to a visitor.
 */
export async function loadPathSites(
  env: Readonly<Record<string, string | undefined>>,
  fromEnv: PathSites | undefined,
  db: Queryable,
  err: (line: string) => void,
): Promise<PathSites | undefined> {
  // Without a public reader the server refuses to start with any public
  // site listed (D-080), so stored names would stop every request, the
  // admin's too: they are served only where the reader is set up.
  if (!servesPathSites(env)) return fromEnv;
  try {
    return withStoredPathSites(env, fromEnv, await listStoredPathSites(db));
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    err(
      `Oculus could not read the sites' public addresses${code === "" ? "" : ` (${code})`}; using ${PATH_SITES_ENV} alone.`,
    );
    return fromEnv;
  }
}

/**
 * The server's settings with the stand-in origins added to `OCULUS_ORIGINS`
 * and mapped to their sites in `OCULUS_PUBLIC_SITES` (after any listed there).
 */
export function withPathSites(
  env: Readonly<Record<string, string | undefined>>,
  paths: PathSites,
): Record<string, string | undefined> {
  const joined = (existing: string | undefined, more: readonly string[]): string =>
    [...(existing ?? "").split(","), ...more]
      .map((e) => e.trim())
      .filter((e) => e !== "")
      .join(",");
  return {
    ...env,
    OCULUS_ORIGINS: joined(
      env.OCULUS_ORIGINS,
      paths.sites.map((s) => s.standIn),
    ),
    OCULUS_PUBLIC_SITES: joined(
      env.OCULUS_PUBLIC_SITES,
      paths.sites.map((s) => `${s.standIn}=${s.siteId}`),
    ),
  };
}

export type PathRoute =
  | { readonly kind: "other" }
  | { readonly kind: "redirect"; readonly location: string }
  | {
      readonly kind: "site";
      readonly site: PathSite;
      readonly url: string;
      readonly headers: Record<string, string>;
    };

/**
 * Where a request goes: `/<name>` alone is sent on to `/<name>/`; under
 * `/<name>/` it is the site's, with the name taken off the path, the
 * stand-in as its host, and an `Origin` or `Referer` on the admin's origin
 * moved onto the stand-in (the server's Origin check compares them with the
 * host it was asked for). Anything else is the admin's, unchanged.
 */
export function routePathSite(
  paths: PathSites,
  url: string,
  headers: Readonly<Record<string, string>>,
): PathRoute {
  const q = url.search(/[?#]/);
  const path = q < 0 ? url : url.slice(0, q);
  const rest = q < 0 ? "" : url.slice(q);
  for (const site of paths.sites) {
    const prefix = `/${site.name}`;
    if (path === prefix) return { kind: "redirect", location: `${prefix}/${rest}` };
    if (!path.startsWith(`${prefix}/`)) continue;
    const out: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers)) {
      const lower = name.toLowerCase();
      if (lower === "host") continue;
      if (lower === "origin" && value === paths.adminOrigin) {
        out[lower] = site.standIn;
      } else if (lower === "referer" && value.startsWith(`${site.base}/`)) {
        out[lower] = site.standIn + value.slice(site.base.length);
      } else if (lower === "cookie") {
        // This site's own cookies only, by their plain names (S-413).
        const cookies = pathSiteCookieHeader(value, site);
        if (cookies !== "") out[lower] = cookies;
      } else {
        out[lower] = value;
      }
    }
    out.host = new URL(site.standIn).host;
    return { kind: "site", site, url: url.slice(prefix.length), headers: out };
  }
  // A former name (S-197): the same path under the site's name now.
  for (const former of paths.formers ?? []) {
    const prefix = `/${former.name}`;
    if (path !== prefix && !path.startsWith(`${prefix}/`)) continue;
    const below = path === prefix ? "/" : path.slice(prefix.length);
    return { kind: "redirect", location: `/${former.to.name}${below}${rest}` };
  }
  return { kind: "other" };
}

/** What a body is, for rewriting: `html`, `css`, other `text` (JSON, XML, plain), or not text. */
function bodyKind(contentType: string): "html" | "css" | "text" | undefined {
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type === "text/html") return "html";
  if (type === "text/css") return "css";
  if (
    type.startsWith("text/") ||
    type === "application/json" ||
    type.endsWith("+json") ||
    type === "application/xml" ||
    type.endsWith("+xml") ||
    type === "application/javascript" ||
    type === "application/manifest+json"
  ) {
    return "text";
  }
  return undefined;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Every stand-in origin in `text` as the address visitors use, also where it
 * is encoded inside another address: a share button's link holds the page's
 * (S-1555), and it sent people to a host that doesn't exist.
 */
export function replaceStandIns(paths: PathSites, text: string): string {
  let out = text;
  for (const site of paths.sites) {
    for (const [from, to] of [
      [site.standIn, site.base],
      [encodeURIComponent(site.standIn), encodeURIComponent(site.base)],
    ] as const) {
      if (out.includes(from)) out = out.split(from).join(to);
    }
  }
  return out;
}

/**
 * A root-relative address (`/x`, not `//x`) under the site's name; one
 * already under it is left alone (an editor may have pasted a full path).
 */
function prefixed(site: PathSite, address: string): string {
  if (!address.startsWith("/") || address.startsWith("//")) return address;
  if (address === `/${site.name}` || address.startsWith(`/${site.name}/`)) return address;
  return `/${site.name}${address}`;
}

/** A public page's HTML with its root-relative links, sources, forms and style urls under the site's name. */
export function prefixHtml(site: PathSite, html: string): string {
  const name = escapeRegExp(site.name);
  const attribute = new RegExp(
    `(\\s(?:href|src|action|formaction|poster|data|cite|background|data-zoom|data-original|data-choices|data-w-zoom-script)\\s*=\\s*)(["'])\\/(?!\\/|${name}(?:[/"'?#]))`,
    "gi",
  );
  let out = html.replace(attribute, `$1$2/${site.name}/`);
  out = out.replace(
    /(\ssrcset\s*=\s*)(["'])([^"']*)\2/gi,
    (_m, lead: string, quote: string, list: string) =>
      `${lead}${quote}${list
        .split(",")
        .map((candidate) => {
          const trimmed = candidate.trimStart();
          const space = candidate.slice(0, candidate.length - trimmed.length);
          return space + prefixed(site, trimmed);
        })
        .join(",")}${quote}`,
  );
  return prefixCss(site, out);
}

/** `url(/x)` in styles under the site's name. */
export function prefixCss(site: PathSite, css: string): string {
  const name = escapeRegExp(site.name);
  const url = new RegExp(`url\\((\\s*)(["']?)\\/(?!\\/|${name}(?:[/"')?#]))`, "gi");
  return css.replace(url, `url($1$2/${site.name}/`);
}

export interface Answer {
  readonly status: number;
  readonly headers: Record<string, string | string[]>;
  readonly body: Buffer;
}

/**
 * An answer as visitors must see it: for a site's request, its redirects and
 * its pages' and styles' root-relative addresses under the site's name; for
 * every request, the stand-in origins replaced in redirects and text bodies.
 * A compressed body is left as it is (the server doesn't compress).
 */
export function rewriteAnswer(
  paths: PathSites,
  site: PathSite | undefined,
  answer: Answer,
): Answer {
  const headers: Record<string, string | string[]> = {};
  let contentType = "";
  let encoded = false;
  for (const [name, value] of Object.entries(answer.headers)) {
    const lower = name.toLowerCase();
    if (lower === "content-type") contentType = String(value);
    if (lower === "content-encoding" && String(value).toLowerCase() !== "identity") encoded = true;
    if (lower === "set-cookie" && site !== undefined) {
      headers[name] = Array.isArray(value)
        ? value.map((v) => pathSiteSetCookie(v, site))
        : pathSiteSetCookie(value, site);
      continue;
    }
    if (lower === "location") {
      const one = (v: string): string => {
        const moved = replaceStandIns(paths, v);
        return site === undefined || moved !== v ? moved : prefixed(site, v);
      };
      headers[name] = Array.isArray(value) ? value.map(one) : one(value);
      continue;
    }
    headers[name] = value;
  }
  const kind = bodyKind(contentType);
  if (kind === undefined || encoded || answer.body.length === 0) {
    return { status: answer.status, headers, body: answer.body };
  }
  const text = answer.body.toString("utf8");
  let out = replaceStandIns(paths, text);
  if (site !== undefined && kind === "html") out = prefixHtml(site, out);
  if (site !== undefined && kind === "css") out = prefixCss(site, out);
  if (out === text) return { status: answer.status, headers, body: answer.body };
  // The length changed: the front controller sets it again (index.php drops ours).
  const sized = Object.fromEntries(
    Object.entries(headers).filter(([name]) => name.toLowerCase() !== "content-length"),
  );
  return { status: answer.status, headers: sized, body: Buffer.from(out, "utf8") };
}

/**
 * The robots.txt at the root of the admin's host (S-173). Crawlers read
 * robots.txt only at a host's root (RFC 9309 §2.3), so each site's own
 * (`/<name>/robots.txt`) is never seen. This one gathers them: the admin is
 * disallowed, each site allowed under its name with its own Disallow rules
 * put under that name, and each site's sitemap listed. `perSite` is each
 * site's own robots.txt as the server wrote it (stand-in origins and all).
 */
export function rootRobotsTxt(
  paths: PathSites,
  perSite: readonly { readonly site: PathSite; readonly text: string }[],
): string {
  const rules: string[] = ["User-agent: *", "Disallow: /"];
  const sitemaps: string[] = [];
  for (const { site, text } of perSite) {
    rules.push(`Allow: /${site.name}/`);
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/#.*$/, "").trim();
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      const field = line.slice(0, colon).trim().toLowerCase();
      const value = line.slice(colon + 1).trim();
      if (field === "disallow" && value.startsWith("/")) {
        rules.push(`Disallow: /${site.name}${value}`);
      } else if (field === "disallow" && value === "") {
        // An empty Disallow allows everything: the Allow above says that.
      } else if (field === "sitemap" && value !== "") {
        sitemaps.push(`Sitemap: ${replaceStandIns(paths, value)}`);
      }
    }
  }
  return [...rules, ...(sitemaps.length === 0 ? [] : ["", ...sitemaps]), ""].join("\n");
}

/** Whether a request is for the admin host's own `/robots.txt`. */
export function isRootRobots(url: string): boolean {
  const q = url.search(/[?#]/);
  return (q < 0 ? url : url.slice(0, q)) === "/robots.txt";
}
