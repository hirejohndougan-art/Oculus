/**
 * The admin's words in the person's language (T-139a, D-387): `t(key,
 * values)` gives a message of the catalog for the language the admin shows
 * (the page's `lang`, set from the person's choice once T-139b adds it),
 * falling back to English and then to the key. The result is plain text:
 * React escapes it as any other.
 */
import { EN, translate, type MessageCatalog, type MessageValues } from "@oculus/core/i18n";

/** The catalogs the admin carries, by language. Spanish joins with T-139b. */
const CATALOGS: Readonly<Record<string, MessageCatalog>> = { en: EN };

/** The language the admin shows now. */
export function adminLanguage(): string {
  const lang = typeof document === "undefined" ? "" : document.documentElement.lang;
  return lang === "" ? "en" : lang.toLowerCase();
}

export function t(key: string, values?: MessageValues): string {
  const language = adminLanguage();
  const own = (tag: string) => (Object.hasOwn(CATALOGS, tag) ? CATALOGS[tag] : undefined);
  const catalog = own(language) ?? own(language.split("-")[0] ?? "") ?? EN;
  return translate(key, language, catalog, EN, values);
}
