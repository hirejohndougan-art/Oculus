/**
 * The standard public pages every Oculus site has (T-205, D-1010; John,
 * 2026-12-25), by key: which are the site's own (edited like any other),
 * which Oculus draws itself, and which a site may hide. A list alone, so
 * the public pages can load it with nothing else. The rules that keep them
 * are in standard-pages.ts.
 *
 * `name` is what the admin and a refusal call the page, in English; the
 * catalogs have it in other languages (`standard_pages.name.<key>`).
 */
export type StandardPageKind =
  /** A page of the site's own, at a fixed address. */
  | "own"
  /** A list or form Oculus draws at a fixed address. */
  | "built_in"
  /** One layout for every record of a kind. */
  | "record"
  /** Shown only when it is needed: page not found, password, restricted. */
  | "system";

const page = <const K extends string, const T extends StandardPageKind>(
  key: K,
  kind: T,
  name: string,
  address = "",
) => Object.freeze({ key, kind, name, address });

/** Every standard page, in the order the admin lists them. `address` is "" where there is no one address. */
export const STANDARD_PAGES = Object.freeze([
  page("home", "built_in", "Home", "/"),
  page("browse", "built_in", "Browse", "/browse"),
  page("search", "built_in", "Search", "/search"),
  page("collections", "own", "Collections", "/our-collections"),
  page("subjects", "built_in", "Subjects", "/subjects"),
  page("people", "built_in", "People", "/people"),
  page("places", "built_in", "Places", "/places"),
  page("about", "own", "About", "/about"),
  page("contact", "own", "Contact", "/contact"),
  page("reading", "own", "How to read our records", "/how-to-read-our-records"),
  page("privacy", "own", "Privacy", "/privacy"),
  page("terms", "own", "Terms of use", "/terms-of-use"),
  page("accessibility", "own", "Accessibility", "/accessibility"),
  page("news", "built_in", "News", "/news"),
  page("events", "built_in", "Events", "/events"),
  page("books", "built_in", "Books", "/books"),
  page("newspapers", "built_in", "Newspapers", "/newspapers"),
  page("dictionary", "built_in", "Dictionary", "/dictionary"),
  page("deed", "built_in", "Deed of gift", "/deed-of-gift"),
  page("item", "record", "Item"),
  page("collection", "record", "Collection or finding aid"),
  page("entity", "record", "Person, group or place"),
  page("not_found", "system", "Page not found"),
  page("password", "system", "Password"),
  page("restricted", "system", "Restricted"),
]);
export type StandardPage = (typeof STANDARD_PAGES)[number];
export type StandardPageKey = StandardPage["key"];

/** The standard pages a site may hide; the others are always on. */
export const HIDEABLE_PAGE_KEYS = Object.freeze([
  "news",
  "events",
  "books",
  "newspapers",
  "dictionary",
  "deed",
] as const);
export type HideablePageKey = (typeof HIDEABLE_PAGE_KEYS)[number];

export function isHideablePageKey(value: unknown): value is HideablePageKey {
  return (HIDEABLE_PAGE_KEYS as readonly unknown[]).includes(value);
}

/** The standard page of this key. */
export function standardPage(key: string): StandardPage | undefined {
  return STANDARD_PAGES.find((p) => p.key === key);
}

/** The hidden pages a stored list names; anything else in it counts for nothing. */
export function hiddenPagesOf(stored: unknown): ReadonlySet<HideablePageKey> {
  return new Set(Array.isArray(stored) ? stored.filter(isHideablePageKey) : []);
}

/** The standard pages of a site's own, by their fixed addresses. */
export type KeptPage = Extract<StandardPage, { readonly kind: "own" }>;
export const KEPT_PAGES: readonly KeptPage[] = Object.freeze(
  STANDARD_PAGES.filter((p): p is KeptPage => p.kind === "own"),
);

/** The standard page whose fixed address this is (as stored: lower case, no trailing slash). */
export function keptPageAt(address: string): KeptPage | undefined {
  return KEPT_PAGES.find((p) => p.address === address);
}
