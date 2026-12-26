/**
 * A public site's own addresses, as visitors reach them: the home page, and
 * the short, permanent address a printed QR code holds. The labels, the signs
 * for exhibits and the admin's links to a public site all make them here.
 */

/** Path segments a site's address may have (`/archives`, D-230): plain, lower-case. */
const PLAIN_PATH = /^(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/;

/**
 * The site's public home address (`<origin>/`, or `<origin>/<name>/` for a
 * site at a path on the admin's host, D-230), or undefined when the value
 * isn't a bare http(s) origin, optionally with one path of plain segments
 * (no query, fragment, credentials or trailing slash).
 */
export function publicHomeAddress(origin: string | null | undefined): string | undefined {
  if (typeof origin !== "string" || origin === "") return undefined;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    if (url.origin === origin) return `${url.origin}/`;
    const path = origin.slice(url.origin.length);
    if (!PLAIN_PATH.test(path)) return undefined;
    if (`${url.origin}${url.pathname}` !== origin || url.search !== "" || url.hash !== "") {
      return undefined;
    }
    return `${url.origin}${path}/`;
  } catch {
    return undefined;
  }
}

/**
 * What a QR code for a record, a page or an exhibit holds: `/r/<id>` under the
 * site's public address (D-498, D-1091), or undefined when the site has none.
 * It says nothing of whether the thing is published: `/r/<id>` answers the
 * same for an unpublished one as for an ID nobody has.
 */
export function publicCodeAddress(
  origin: string | null | undefined,
  id: string,
): string | undefined {
  const home = publicHomeAddress(origin?.replace(/\/+$/, ""));
  return home === undefined ? undefined : `${home}r/${id}`;
}

/** The ID in a QR code's address (`publicCodeAddress`), or undefined for any other text. */
export function idOfCodeAddress(text: string): string | undefined {
  const found =
    /^(https?:\/\/\S+)\/r\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/?$/.exec(
      text,
    );
  return found !== null && publicHomeAddress(found[1]) !== undefined ? found[2] : undefined;
}
