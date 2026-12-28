/**
 * A site's redirects from old links (T-088a, D-167). Pure: the service
 * stores them (live, not drafted) and the site's public host answers a
 * path nothing else answers with a permanent redirect to its target.
 *
 * **From** is an old path on the site's own public host, such as an Omeka S
 * link `/s/archive/item/123`. It is matched as a path only: the query and
 * fragment are dropped, percent-escapes decoded, a trailing `/` dropped,
 * and letter case kept (old links are copied, not typed). A whole old
 * address (`https://old.example.org/s/archive/item/123`) is taken as its
 * path. `/` itself is never redirected (it is the home page).
 *
 * **To** is a path on the same site: it starts with one `/` and never `//`
 * or `/\` (either would let a browser leave the site, an open redirect,
 * OWASP ASVS V5.1.5), and holds no backslash, space or control character.
 * Letters outside ASCII are percent-escaped when it is read, so the
 * `Location` header is always plain ASCII. A whole address, even this
 * site's, is refused: a redirect never names a host.
 *
 * Both are at most 500 characters; a redirect from a path to itself is
 * refused.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const MAX_REDIRECT_PATH = 500;
/** At most this many redirects a site (an Omeka S site's items, with room). */
export const MAX_SITE_REDIRECTS = 20_000;

export interface SiteRedirect {
  readonly from: string;
  readonly to: string;
}

/** A control character (C0, DEL or C1) or a backslash. */
function unsafeFrom(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || ch === "\\") return true;
  }
  return false;
}

/**
 * The path a request or an old link is matched by, or `undefined` when it
 * isn't one: `/` first, the query and fragment dropped, percent-escapes
 * decoded, no trailing `/` (except `/` itself), at most 500 characters, no
 * control character or backslash.
 */
export function redirectFromPath(raw: string): string | undefined {
  let path = raw.trim();
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      return undefined;
    }
  }
  path = path.split(/[?#]/u, 1)[0] ?? "";
  if (!path.startsWith("/")) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  // One by one: a pattern's cost grows with the square of an address's slashes,
  // and every address not found comes here (S-1500).
  let end = decoded.length;
  while (end > 0 && decoded[end - 1] === "/") end -= 1;
  const trimmed = decoded.slice(0, end);
  const out = trimmed === "" ? "/" : trimmed.normalize("NFC");
  if (out.length > MAX_REDIRECT_PATH || unsafeFrom(out)) return undefined;
  return out;
}

/**
 * The target as it is sent in `Location`, or `undefined` when it isn't a
 * path on the same site: letters outside ASCII percent-escaped; then only
 * printable ASCII, starting with one `/`, never `//` or `/\`.
 */
export function redirectTarget(raw: string): string | undefined {
  const text = raw.trim();
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code > 0x7e) {
      // A lone surrogate can't be escaped: not a path.
      if (code >= 0xd800 && code <= 0xdfff) return undefined;
      out += encodeURIComponent(ch);
    } else {
      out += ch;
    }
  }
  if (out.length === 0 || out.length > MAX_REDIRECT_PATH) return undefined;
  if (!/^[!-~]+$/u.test(out)) return undefined;
  if (!out.startsWith("/") || out.startsWith("//") || out.includes("\\")) return undefined;
  return out;
}

/** The path part of a target, as `redirectFromPath` reads it (to refuse a loop). */
function targetPath(to: string): string | undefined {
  return redirectFromPath(to);
}

/** A redirect `{ from, to }` (untrusted), checked and normalized. */
export function validateSiteRedirect(value: unknown): Validated<SiteRedirect> {
  if (!isPlainObject(value)) {
    return { ok: false, issues: [issue([], "invalid_redirect", "A redirect is { from, to }.")] };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (key !== "from" && key !== "to") {
      issues.push(issue([key], "unknown_field", "A redirect has only from and to."));
    }
  }
  const rawFrom = value.from;
  const rawTo = value.to;
  const from = typeof rawFrom === "string" ? redirectFromPath(rawFrom) : undefined;
  if (from === undefined || from === "/") {
    issues.push(
      issue(
        ["from"],
        "invalid_from",
        from === "/"
          ? "The home page can't be redirected."
          : `The old link is a path on this site's address, such as /s/archive/item/123, at most ${String(MAX_REDIRECT_PATH)} characters.`,
      ),
    );
  }
  const to = typeof rawTo === "string" ? redirectTarget(rawTo) : undefined;
  if (to === undefined) {
    issues.push(
      issue(
        ["to"],
        "invalid_to",
        typeof rawTo === "string" && /^[a-z][a-z0-9+.-]*:|^\s*\/\s*[/\\]/iu.test(rawTo.trim())
          ? "A redirect goes to a path on this site, such as /items/123, never to a whole web address."
          : `The new address is a path on this site starting with /, such as /items/123, with no spaces, at most ${String(MAX_REDIRECT_PATH)} characters.`,
      ),
    );
  }
  if (issues.length > 0) return { ok: false, issues };
  if (from !== undefined && to !== undefined && targetPath(to) === from) {
    return {
      ok: false,
      issues: [issue(["to"], "redirect_loop", "A redirect can't go to the old link itself.")],
    };
  }
  return { ok: true, value: Object.freeze({ from: from ?? "", to: to ?? "" }) };
}
