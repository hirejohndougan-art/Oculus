/**
 * The mark a site's page, global block, exhibit, or header and footer gets
 * once it passed the full check (S-551, D-761). The mark is a hash of the
 * part's exact contents with its kind and the version of the checks, so it
 * says "these very contents passed these very checks", and nothing else can
 * carry it. Hashing is the caller's (this file runs in the browser too).
 *
 * `SITE_CHECK_VERSION` names the checks themselves: a hash of the code in
 * site-pages.ts, site-header-footer.ts and everything they load. Never edit
 * it by hand: `npm run site-checks:version` writes it, and
 * scripts/site-check-version.test.mjs fails when it doesn't match the code.
 */
export const SITE_CHECK_VERSION = "a96a83ba1f4faea9";

/** What is marked, and which check it passed. */
export type SitePartKind = "page" | "global" | "exhibit" | "header_footer";

/**
 * A value as JSON with every object's keys in order, so the same contents
 * always give the same text however they were stored. A key set to
 * undefined counts as left out, as JSON does.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .filter((key) => object[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`)
      .join(",")}}`;
  }
  // JSON.stringify answers undefined for what JSON can't hold (a function).
  return (JSON.stringify(value) as string | undefined) ?? "null";
}

/** The text a part's mark is the hash of. */
export function sitePartText(kind: SitePartKind, value: unknown): string {
  return `${SITE_CHECK_VERSION}\n${kind}\n${canonicalJson(value)}`;
}
