/**
 * The admin's words in the person's language (T-139a, D-387): `t(key,
 * values)` gives a message of the catalog for the language the admin shows
 * (the page's `lang`, set from the person's choice once T-139b adds it),
 * falling back to English and then to the key. The result is plain text:
 * React escapes it as any other.
 */
import {
  CATALOG_LANGUAGES,
  EN_BASE,
  acceptedLanguages,
  loadCatalog,
  loadEnglishAdmin,
  bestLanguage,
  directionOf,
  translate,
  type MessageCatalog,
  type MessageValues,
} from "@oculus/core/i18n";

/**
 * The catalogs the admin has, by language: English always; others are
 * loaded with `loadAdminCatalog` (T-139b), so they stay out of the main chunk.
 */
const CATALOGS: Record<string, MessageCatalog> = { en: EN_BASE };

/**
 * English, which every other language falls back to: the words many places
 * share at first, with the admin screens' words added by `loadAdminEnglish`
 * (a chunk of its own, D-450, so it stays out of the first load) and any a
 * lazily loaded screen adds (`addEnglishWords`).
 */
let english: MessageCatalog = EN_BASE;
let adminEnglishLoaded = false;

/** Fetches the admin screens' English words; the admin does this before its first screen. */
export async function loadAdminEnglish(): Promise<void> {
  if (adminEnglishLoaded) return;
  const words = await loadEnglishAdmin();
  adminEnglishLoaded = true;
  english = Object.freeze({ ...words, ...english });
  CATALOGS.en = english;
}

/**
 * Adds English words a screen loaded with its own chunk (the page builder's,
 * D-515), so `t()` finds them; other languages fall back to them as to any
 * English word. Keys already there are kept.
 */
export function addEnglishWords(words: MessageCatalog): void {
  english = Object.freeze({ ...words, ...english });
  CATALOGS.en = english;
}

/**
 * Loads the catalog of a language other than English (a separate chunk),
 * so `t()` can show it. Languages whose catalog is still a draft aren't
 * offered to people yet (`CATALOG_LANGUAGES` lists only reviewed ones).
 */
export async function loadAdminCatalog(language: string): Promise<void> {
  const primary = language.toLowerCase().split("-")[0] ?? "en";
  if (primary === "en" || Object.hasOwn(CATALOGS, primary)) return;
  const catalog = await loadCatalog(primary);
  if (catalog !== undefined) CATALOGS[primary] = catalog;
}

/** The language the admin shows now. */
export function adminLanguage(): string {
  const lang = typeof document === "undefined" ? "" : document.documentElement.lang;
  return lang === "" ? "en" : lang.toLowerCase();
}

export function t(key: string, values?: MessageValues): string {
  const language = adminLanguage();
  const own = (tag: string) => (Object.hasOwn(CATALOGS, tag) ? CATALOGS[tag] : undefined);
  const catalog = own(language) ?? own(language.split("-")[0] ?? "") ?? english;
  return translate(key, language, catalog, english, values);
}

/** The languages a person may choose for the admin (those with a catalog). */
export const ADMIN_LANGUAGES: readonly string[] = CATALOG_LANGUAGES;

/**
 * The admin's language for a person (T-139a4, D-406): their own choice
 * when Oculus has a catalog for it, else their browser's best one it has,
 * else English.
 */
export function chooseAdminLanguage(
  own: string | null | undefined,
  browser: readonly string[],
): string {
  if (typeof own === "string" && CATALOG_LANGUAGES.includes(own)) return own;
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
