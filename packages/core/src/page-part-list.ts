/**
 * The parts of the pages Oculus draws itself that a site may arrange
 * (T-205e, T-205f, T-205g): the lists, Search, the record pages, Home and
 * the system pages. For each
 * page, its parts in the order they are drawn when nobody has changed it.
 * `locked`: the page always keeps it. `words`: its wording can be changed, up
 * to that many characters; `site`: that wording must hold `{site}`, so the
 * page goes on naming the site.
 *
 * On its own, with nothing loaded, because the admin's screen reads it in a
 * browser. The checks are in page-parts.ts; what each part draws is in the
 * API's public-pages.ts. A part a page has nothing public for draws nothing.
 */
export interface PagePart {
  readonly key: string;
  readonly locked?: true;
  readonly words?: number;
  readonly site?: true;
  /**
   * It draws nothing any more and isn't offered; an arrangement that names it
   * is still accepted.
   */
  readonly retired?: true;
}

/** A heading or a link's words. */
const HEADING = 80;
/** A sentence or two. */
const SENTENCES = 400;

const lock = (key: string, words?: number): PagePart =>
  Object.freeze({ key, locked: true, ...(words === undefined ? {} : { words }) });
const free = (key: string, words?: number): PagePart =>
  Object.freeze({ key, ...(words === undefined ? {} : { words }) });

/**
 * What every record's page may hold. The cultural labels, what the community
 * said, and the rights, in full and beside the picture, stay on every kind:
 * they say how a record may be used (a rights statement can't be hidden, D-164).
 */
const record = (
  locked: readonly string[],
  keys: readonly string[],
  own: readonly string[] = [],
  last: readonly string[] = [],
): readonly PagePart[] =>
  Object.freeze(
    [
      "picture",
      "title",
      "part_of",
      "download",
      "actions",
      "facts",
      "rights_beside",
      "book_place",
      "photo_tags",
      "save",
      // Under the picture and what is beside it (S-2101).
      "description",
      "labels",
      "community",
      "recordings",
      "about",
      "subjects",
      "rights",
      "citations",
      "details",
      "seen",
      "texts",
      "newspaper",
      ...own,
      "transcribe",
      "messages",
      "reading",
      ...last,
    ]
      .filter((key) => !keys.includes(key))
      .map((key) => {
        const words = RECORD_WORDS.has(key) ? HEADING : undefined;
        return locked.includes(key) || ALWAYS.has(key) ? lock(key, words) : free(key, words);
      }),
  );
const RECORD_WORDS: ReadonlySet<string> = new Set([
  "part_of",
  "about",
  "subjects",
  "rights",
  "citations",
  "details",
  "seen",
  "contents",
  "related",
  "more_from",
]);
const ALWAYS: ReadonlySet<string> = new Set([
  "title",
  "labels",
  "community",
  "rights",
  "rights_beside",
]);

/** A list's page: its title, some words, the list and its page numbers, and what only this one has. */
const list = (...own: readonly { readonly after: string; readonly part: PagePart }[]) => {
  const parts = [
    lock("title", HEADING),
    free("lead", SENTENCES),
    lock("list"),
    lock("page_numbers"),
  ];
  for (const { after, part } of own) {
    parts.splice(parts.findIndex((p) => p.key === after) + 1, 0, part);
  }
  return Object.freeze(parts);
};

export const PAGE_PARTS = Object.freeze({
  browse: list({ after: "lead", part: lock("filters") }),
  // Its title stays too: a page's one main heading is how a screen reader finds its place.
  search: Object.freeze([
    lock("title", HEADING),
    lock("search", HEADING),
    free("lead", SENTENCES),
    lock("heading"),
    lock("advanced"),
    lock("filters"),
    lock("sort"),
    lock("results"),
    lock("page_numbers"),
    free("explore"),
    free("browse_all", HEADING),
  ]),
  subjects: list(),
  people: list(),
  places: list(),
  map: Object.freeze([lock("title", HEADING), free("lead", SENTENCES), lock("list")]),
  // Those that have closed had a place on it (T-207g) until they left the site (S-2940).
  exhibits: list({
    after: "page_numbers",
    part: Object.freeze({ key: "past", words: HEADING, retired: true as const }),
  }),
  news: list(),
  events: list(),
  books: list({ after: "lead", part: free("search", HEADING) }),
  newspapers: list(),
  dictionary: list(
    { after: "lead", part: free("letters") },
    { after: "page_numbers", part: free("word_lists", HEADING) },
  ),
  lessons: list({ after: "lead", part: lock("filters") }),
  // The words saying whose records these are always stay (T-216).
  partners: Object.freeze([
    lock("title", HEADING),
    lock("lead"),
    lock("filters"),
    lock("list"),
    lock("page_numbers"),
  ]),
  deed: Object.freeze([
    lock("title", HEADING),
    free("lead", SENTENCES),
    lock("list"),
    free("contact", HEADING),
  ]),
  home: Object.freeze([
    lock("title"),
    free("lead", SENTENCES),
    lock("search", HEADING),
    free("advanced"),
    free("tries"),
    lock("types", HEADING),
    free("random", HEADING),
    lock("recent", HEADING),
    free("decades", HEADING),
  ]),
  item: record(
    ["picture", "part_of", "description", "facts", "recordings", "about", "citations"],
    [],
    [],
    // Others of its collection (S-1020).
    ["more_from"],
  ),
  collection: record(
    ["description", "facts", "about", "contents"],
    ["book_place", "photo_tags", "newspaper"],
    ["contents"],
  ),
  entity: record(
    ["facts", "about", "related"],
    ["book_place", "photo_tags", "newspaper"],
    ["related", "photos_of"],
  ),
  not_found: Object.freeze([
    lock("title", HEADING),
    lock("message", SENTENCES),
    lock("search", HEADING),
    free("account"),
    lock("home", HEADING),
  ]),
  password: Object.freeze([
    lock("title", HEADING),
    Object.freeze({ key: "message", locked: true, words: SENTENCES, site: true }),
    lock("form"),
    free("ask", SENTENCES),
  ]),
  restricted: Object.freeze([
    lock("title", HEADING),
    Object.freeze({ key: "message", locked: true, words: SENTENCES, site: true }),
  ]),
} satisfies Record<string, readonly PagePart[]>);

/** A page whose parts can be arranged, by its standard page's key. */
export type ArrangedPageKey = keyof typeof PAGE_PARTS;

export function isArrangedPageKey(value: unknown): value is ArrangedPageKey {
  return typeof value === "string" && Object.hasOwn(PAGE_PARTS, value);
}

/**
 * Pages someone sees who may not see the site: what is added to them is
 * plain words, never a link, so they name nothing the site holds.
 */
export const CLOSED_PAGE_KEYS: ReadonlySet<string> = new Set(["password", "restricted"]);

/** The most a site may add to one page. */
export const MAX_ADDED_BLOCKS = 20;
