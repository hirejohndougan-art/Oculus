/**
 * The Authorities screen's rules (roadmap T-138a, decision D-293): which
 * records are authorities, which "needs attention" filters there are, and
 * the name key that finds likely duplicates.
 *
 * Authorities are the organization's agent, place and event records
 * (D-007), linked from other records by `record_link` values and a place
 * value's `recordId` (D-039). Nothing here reads the database: the db
 * package counts the links in SQL, and these functions decide, from a name
 * alone, what the screen shows.
 *
 * **Likely duplicates** are authorities of the same kind whose names give
 * the same `authorityNameKey`: the same words in any order, ignoring case,
 * accents, punctuation and honorifics ("Dr. John Smith", "Smith, John" and
 * "SMITH JOHN" are one key). Dates and initials stay, because they are how
 * two people of one name are told apart ("Smith, John, 1850-1920" is not
 * "Smith, John, 1901-1980"). It only suggests: T-138d's merge is always a
 * person's choice.
 *
 * **Has a URI** means the authority's own fields hold a web address in one
 * of the authority files in `AUTHORITY_URI_HOSTS` (Library of Congress,
 * VIAF, Wikidata, GNIS, Getty, SNAC, ORCID, ISNI), as a link's `url` or a
 * term's or place's `uri`. Any other web page doesn't count: it doesn't say
 * which person, place or event the record is.
 *
 * STAFF ONLY: the screen built on these lists unpublished records' names.
 */

/** The record kinds the Authorities screen lists (D-007). */
export const AUTHORITY_KINDS = ["agent", "place", "event"] as const;
export type AuthorityKind = (typeof AUTHORITY_KINDS)[number];

export function isAuthorityKind(value: unknown): value is AuthorityKind {
  return (AUTHORITY_KINDS as readonly unknown[]).includes(value);
}

/**
 * The "needs attention" filters: no identifier URI, a link label that no
 * longer matches the authority's name, a likely duplicate, and not linked
 * from any record.
 */
export const AUTHORITY_ATTENTION = ["no_uri", "stale_label", "duplicate", "unused"] as const;
export type AuthorityAttention = (typeof AUTHORITY_ATTENTION)[number];

export function isAuthorityAttention(value: unknown): value is AuthorityAttention {
  return (AUTHORITY_ATTENTION as readonly unknown[]).includes(value);
}

/**
 * The hosts of the authority files whose addresses count as an identifier
 * URI (lower case; a host or any host under it). Kept here so T-138f's
 * look-ups use the same list.
 */
export const AUTHORITY_URI_HOSTS = [
  "id.loc.gov",
  "viaf.org",
  "wikidata.org",
  "geonames.usgs.gov",
  "edits.nationalmap.gov",
  "vocab.getty.edu",
  "snaccooperative.org",
  "orcid.org",
  "isni.org",
] as const;

/**
 * The SQL/JSON path regular expression (`like_regex`, XQuery syntax) that
 * matches an address in one of `AUTHORITY_URI_HOSTS`, for the db package:
 * `http` or `https`, the host or a host under it, then a path.
 */
export function authorityUriPattern(): string {
  const hosts = AUTHORITY_URI_HOSTS.map((h) => h.replaceAll(".", "\\.")).join("|");
  return `^https?://([a-z0-9-]+\\.)*(${hosts})(/|$)`;
}

/** Whether `uri` is an address in one of the authority files (`AUTHORITY_URI_HOSTS`). */
export function isAuthorityUri(uri: unknown): boolean {
  if (typeof uri !== "string" || uri.length > 2000) return false;
  return new RegExp(authorityUriPattern(), "i").test(uri);
}

/** Words dropped from a name before comparing: titles of address, not part of who it is. */
const HONORIFICS = new Set([
  "mr",
  "mrs",
  "ms",
  "miss",
  "mx",
  "dr",
  "rev",
  "reverend",
  "fr",
  "sir",
  "dame",
  "hon",
  "prof",
  "professor",
  "capt",
  "captain",
  "col",
  "colonel",
  "gen",
  "general",
  "lt",
  "sgt",
  "the",
]);

/**
 * A name folded for comparing: Unicode NFKD with the accents dropped, lower
 * case, every run of anything but letters and digits made one space,
 * trimmed. Used for search on the screen and as the base of the name key.
 */
export function foldName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * The key two names of one person, family, organization, place or event
 * share: the folded words without honorifics, sorted, joined by spaces.
 * Empty when nothing is left (a name of punctuation alone), and an empty
 * key is never a duplicate of anything.
 */
export function authorityNameKey(name: string): string {
  const words = foldName(name)
    .split(" ")
    .filter((w) => w !== "" && !HONORIFICS.has(w));
  return words.sort().join(" ");
}

/**
 * The IDs among `authorities` that share a non-empty name key with another
 * of the same kind. Linear in the list.
 */
export function likelyDuplicates<T extends string>(
  authorities: readonly { readonly id: T; readonly kind: string; readonly title: string }[],
): ReadonlySet<T> {
  const groups = new Map<string, T[]>();
  for (const a of authorities) {
    const key = authorityNameKey(a.title);
    if (key === "") continue;
    const group = `${a.kind}\u0000${key}`;
    const list = groups.get(group);
    if (list === undefined) groups.set(group, [a.id]);
    else list.push(a.id);
  }
  const out = new Set<T>();
  for (const ids of groups.values()) {
    if (ids.length > 1) for (const id of ids) out.add(id);
  }
  return out;
}
