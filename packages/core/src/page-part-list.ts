/**
 * The parts of the pages Oculus draws itself that a site may arrange
 * (T-205f): the record pages. For each page, its parts in the order they are
 * drawn when nobody has changed it. `locked`: the page always keeps it.
 * `words`: its wording can be changed, up to that many characters.
 *
 * On its own, with nothing loaded, because the admin's screen reads it in a
 * browser. The checks are in page-parts.ts; what each part draws is in the
 * API's public-pages.ts. A part a page has nothing public for draws nothing.
 */
export interface PagePart {
  readonly key: string;
  readonly locked?: true;
  readonly words?: number;
}

/** A heading or a link's words. */
const HEADING = 80;

const lock = (key: string, words?: number): PagePart =>
  Object.freeze({ key, locked: true, ...(words === undefined ? {} : { words }) });
const free = (key: string, words?: number): PagePart =>
  Object.freeze({ key, ...(words === undefined ? {} : { words }) });

/**
 * What every record's page may hold. The cultural labels, what the community
 * said, and the rights stay on every kind: they say how a record may be used
 * (a rights statement can't be hidden, D-164).
 */
const record = (
  locked: readonly string[],
  keys: readonly string[],
  own: readonly string[] = [],
): readonly PagePart[] =>
  Object.freeze(
    [
      "picture",
      "title",
      "part_of",
      "description",
      "actions",
      "facts",
      "book_place",
      "photo_tags",
      "save",
      "labels",
      "community",
      "recordings",
      "about",
      "subjects",
      "rights",
      "citations",
      "details",
      "texts",
      "newspaper",
      ...own,
      "transcribe",
      "messages",
      "reading",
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
  "contents",
  "related",
]);
const ALWAYS: ReadonlySet<string> = new Set(["title", "labels", "community", "rights"]);

export const PAGE_PARTS = Object.freeze({
  item: record(
    ["picture", "part_of", "description", "facts", "recordings", "about", "citations"],
    [],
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
} satisfies Record<string, readonly PagePart[]>);

/** A page whose parts can be arranged, by its standard page's key. */
export type ArrangedPageKey = keyof typeof PAGE_PARTS;

export function isArrangedPageKey(value: unknown): value is ArrangedPageKey {
  return typeof value === "string" && Object.hasOwn(PAGE_PARTS, value);
}

/** The most a site may add to one page. */
export const MAX_ADDED_BLOCKS = 20;
