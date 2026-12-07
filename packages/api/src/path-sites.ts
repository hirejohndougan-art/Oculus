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
import { isSiteId } from "@oculus/core";
import { RESERVED_PAGE_SEGMENTS } from "@oculus/core";

export const PATH_SITES_ENV = "OCULUS_PATH_SITES";
const ADMIN_ORIGIN_ENV = "OCULUS_ADMIN_ORIGIN";

/** The stand-in hosts' shared ending: `.invalid` never resolves (RFC 6761). */
export const PATH_SITE_HOST_SUFFIX = ".path-site.invalid";

/** A site's name in the address: lower case letters and digits, joined by single hyphens. */
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_NAME = 40;

/**
 * Names a site may not take: the admin's own first segments (its pages and
 * files), the server's, and what public pages already reserve.
 */
export const RESERVED_PATH_SITE_NAMES: ReadonlySet<string> = new Set([
  ...RESERVED_PAGE_SEGMENTS,
  "accessions",
  "audit",
  "claude-connections",
  "connect-claude",
  "deed-templates",
  "deeds",
  "donor-links",
  "donors",
  "forgot",
  "health",
  "icon-192",
  "icon-512",
  "icon-maskable-512",
  "index",
  "invitation",
  "loans",
  // public_html's copies of the sites' fixed files (S-186a, D-254).
  "oculus-cache",
  "manifest",
  "react-aria",
  "reset",
  "roles",
  "settings",
  "signed-forms",
  "sites",
  "two-step",
  "units",
]);

export interface PathSite {
  /** The name in the address (`archives`). */
  readonly name: string;
  readonly siteId: string;
  /** The stand-in origin the server serves the site on. */
  readonly standIn: string;
  /** Where visitors find it: `<admin origin>/<name>`. */
  readonly base: string;
}

export interface PathSites {
  readonly adminOrigin: string;
  readonly sites: readonly PathSite[];
}

/** `OCULUS_PATH_SITES`, checked; undefined when it isn't set. Throws when it is wrong. */
export function pathSitesFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): PathSites | undefined {
  const raw = env[PATH_SITES_ENV];
  if (raw === undefined || raw.trim() === "") return undefined;
  const adminText = env[ADMIN_ORIGIN_ENV]?.trim() ?? "";
  let adminOrigin: string | undefined;
  try {
    const url = new URL(adminText);
    if (url.origin === adminText && url.protocol === "https:") adminOrigin = url.origin;
  } catch {
    adminOrigin = undefined;
  }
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
    if (!NAME.test(name) || name.length > MAX_NAME || !isSiteId(siteId)) {
      throw new Error(
        `${PATH_SITES_ENV} entries are <name>=<site id>: the name lower case letters and digits joined by hyphens (at most ${String(MAX_NAME)}), the site ID a lowercase UUID; refusing ${JSON.stringify(entry)}`,
      );
    }
    if (RESERVED_PATH_SITE_NAMES.has(name)) {
      throw new Error(
        `${PATH_SITES_ENV}: "${name}" is used by Oculus itself (the admin or the server); choose another name.`,
      );
    }
    if (seen.has(name)) throw new Error(`${PATH_SITES_ENV}: "${name}" is listed twice`);
    seen.add(name);
    sites.push(
      Object.freeze({
        name,
        siteId,
        standIn: `https://${name}${PATH_SITE_HOST_SUFFIX}`,
        base: `${adminOrigin}/${name}`,
      }),
    );
  }
  return Object.freeze({ adminOrigin, sites: Object.freeze(sites) });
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
      } else {
        out[lower] = value;
      }
    }
    out.host = new URL(site.standIn).host;
    return { kind: "site", site, url: url.slice(prefix.length), headers: out };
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

/** Every stand-in origin in `text` as the address visitors use. */
export function replaceStandIns(paths: PathSites, text: string): string {
  let out = text;
  for (const site of paths.sites) {
    if (out.includes(site.standIn)) out = out.split(site.standIn).join(site.base);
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
    `(\\s(?:href|src|action|formaction|poster|data|cite|background|data-zoom|data-original|data-choices)\\s*=\\s*)(["'])\\/(?!\\/|${name}(?:[/"'?#]))`,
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
