/**
 * The admin's words in the person's language (T-139a, D-387): `t(key,
 * values)` gives a message of the catalog for the language the admin shows
 * (the page's `lang`, set from the person's choice once T-139b adds it),
 * falling back to English and then to the key. The result is plain text:
 * React escapes it as any other.
 */
import {
  CATALOG_LANGUAGES,
  TRANSLATED_LANGUAGES,
  EN_BASE,
  acceptedLanguages,
  bestLanguage,
  directionOf,
  translate,
  type MessageCatalog,
  type MessageValues,
} from "@oculus/core/i18n";

/** Set to true when the admin is built (words-plugin.ts, S-553); not there in the dev server and the tests. */
declare const __OCULUS_WORDS_BY_SCREEN__: boolean | undefined;

/**
 * Whether each screen brings its own words (S-553): in the built admin the
 * first load has only what it shows, and every file fetched later adds its
 * own (`addScreenWords`). In the dev server and the tests the words many
 * places share are here from the start and `loadAdminEnglish` adds the rest.
 */
const BY_SCREEN = typeof __OCULUS_WORDS_BY_SCREEN__ !== "undefined";

/** English, which every other language falls back to. Added to, never changed: the first text for a key stays. */
const ENGLISH: Record<string, string> = BY_SCREEN ? {} : { ...EN_BASE };

/** The catalogs the admin has, by language: English always; others once `loadAdminCatalog` asked for them. */
const CATALOGS: Record<string, Record<string, string>> = { en: ENGLISH };

function addTo(catalog: Record<string, string>, words: MessageCatalog): void {
  for (const [key, text] of Object.entries(words)) {
    if (!Object.hasOwn(catalog, key)) catalog[key] = text;
  }
}

/**
 * Has the English words before the first screen: in the built admin they
 * came with it; elsewhere the admin screens' words are fetched (D-450).
 */
let wholeEnglish: Promise<void> | undefined;
export async function loadAdminEnglish(): Promise<void> {
  if (BY_SCREEN) return;
  wholeEnglish ??= import("@oculus/core/all-words")
    .then((all) => all.loadEnglishAdmin())
    .then((words) => {
      addTo(ENGLISH, words);
    });
  await wholeEnglish;
}

/** Other languages' parts of the words that came so far, by language, not fetched yet. */
const waiting = new Map<string, (() => Promise<MessageCatalog>)[]>();
/** Parts being fetched now. */
const coming = new Set<Promise<void>>();

function fetchPart(language: string, load: () => Promise<MessageCatalog>): void {
  const part: Promise<void> = load()
    .then((words) => {
      addTo((CATALOGS[language] ??= {}), words);
    })
    // Not to be had now: those words show in English.
    .catch(() => undefined)
    .finally(() => coming.delete(part));
  coming.add(part);
}

/**
 * The words of one part of the admin, called by the part itself as it loads
 * (words-plugin.ts writes it): English now, and for each other language how
 * to fetch the same words, which happens at once when that language is the
 * one shown and otherwise only if it is chosen later.
 */
export function addScreenWords(
  english: MessageCatalog,
  others: Readonly<Record<string, () => Promise<MessageCatalog>>> = {},
): void {
  addTo(ENGLISH, english);
  for (const [language, load] of Object.entries(others)) {
    if (Object.hasOwn(CATALOGS, language)) fetchPart(language, load);
    else waiting.set(language, [...(waiting.get(language) ?? []), load]);
  }
}

/** Other languages' words for what loads after a screen: the page builder and the reading page (S-467). */
export const LATE_WORDS: Readonly<Record<string, () => Promise<MessageCatalog>>> = {
  es: async () => (await import("@oculus/core/late-words-es")).ES_LATE,
};

/** Resolves once the words asked for so far have come, so a screen is first drawn in its language. */
export async function screenWordsReady(): Promise<void> {
  while (coming.size > 0) await Promise.all(coming);
}

/**
 * Loads the words of a language other than English, so `t()` can show it: in
 * the built admin those of the screens fetched so far (the rest come with
 * their screens), elsewhere the whole catalog. Languages whose catalog is
 * still a draft aren't offered to people yet (`CATALOG_LANGUAGES` lists only
 * reviewed ones).
 */
export async function loadAdminCatalog(language: string): Promise<void> {
  const primary = language.toLowerCase().split("-")[0] ?? "en";
  if (primary === "en") return;
  if (BY_SCREEN) {
    const parts = waiting.get(primary);
    if (parts !== undefined) {
      waiting.delete(primary);
      CATALOGS[primary] = {};
      for (const load of parts) fetchPart(primary, load);
    }
    await screenWordsReady();
    return;
  }
  if (Object.hasOwn(CATALOGS, primary)) return;
  const { loadWholeCatalog } = await import("@oculus/core/all-words");
  const catalog = await loadWholeCatalog(primary);
  if (catalog !== undefined) CATALOGS[primary] = { ...catalog };
}

/**
 * A key the built admin has no words for (one words-plugin.ts couldn't see
 * being used): it shows as itself, is said in the console (the browser tests
 * fail on it), and the whole catalog is fetched once, so the words are there
 * the next time anything is drawn.
 */
let everything: Promise<void> | undefined;
function missing(key: string): void {
  if (!BY_SCREEN || everything !== undefined) return;
  console.error(`No words for ${key} came with this screen.`);
  everything = import("./allWords")
    .then(({ ALL_WORDS }) => {
      addTo(ENGLISH, ALL_WORDS);
    })
    .catch(() => undefined);
}

/** The language the admin shows now. */
export function adminLanguage(): string {
  const lang = typeof document === "undefined" ? "" : document.documentElement.lang;
  return lang === "" ? "en" : lang.toLowerCase();
}

export function t(key: string, values?: MessageValues): string {
  const language = adminLanguage();
  const own = (tag: string) => (Object.hasOwn(CATALOGS, tag) ? CATALOGS[tag] : undefined);
  const catalog = own(language) ?? own(language.split("-")[0] ?? "") ?? ENGLISH;
  if (!Object.hasOwn(ENGLISH, key)) missing(key);
  return translate(key, language, catalog, ENGLISH, values);
}

/** The languages a person may choose for the admin (those with a catalog). */
export const ADMIN_LANGUAGES: readonly string[] = CATALOG_LANGUAGES;

/**
 * The languages offered here: with `drafts` (a test install for a reviewer,
 * OCULUS_PUBLIC_DRAFT_LANGUAGES=on, S-467), those still awaiting a fluent
 * speaker's review too.
 */
export function offeredLanguages(drafts = false): readonly string[] {
  return drafts ? [...new Set([...CATALOG_LANGUAGES, ...TRANSLATED_LANGUAGES])] : ADMIN_LANGUAGES;
}

/**
 * The admin's language for a person (T-139a4, D-406): their own choice
 * when Oculus has a catalog for it, else their browser's best one it has,
 * else English.
 */
export function chooseAdminLanguage(
  own: string | null | undefined,
  browser: readonly string[],
  drafts = false,
): string {
  // A draft only for a person who chose it, never from the browser alone.
  if (typeof own === "string" && offeredLanguages(drafts).includes(own)) return own;
  const asked = acceptedLanguages(browser.join(","));
  return bestLanguage(asked, CATALOG_LANGUAGES) ?? "en";
}

/** Sets the page's `lang` and `dir` (which `t()` and the layouts follow). */
export function applyAdminLanguage(language: string): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root.lang !== language) root.lang = language;
  const dir = directionOf(language);
  if (root.dir !== dir) root.dir = dir;
}
