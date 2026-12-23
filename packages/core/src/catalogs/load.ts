/**
 * The catalogs other than English, loaded when a language needs one (T-139c,
 * T-139b): `import()` keeps each out of the admin's main chunk and out of
 * what one-request mode loads at start-up.
 */
import type { MessageCatalog } from "../messages.js";

/** Languages with a draft catalog that a fluent speaker still has to review. */
export const TRANSLATED_LANGUAGES: readonly string[] = Object.freeze(["es"]);

/**
 * Languages whose catalog is a draft no fluent speaker has reviewed. A site
 * must not offer one to its visitors until a reviewer takes it off this list
 * (T-139c, T-139d).
 */
export const LANGUAGES_AWAITING_REVIEW: readonly string[] = Object.freeze(["es"]);

/**
 * The catalog for a language tag (`es`, `es-MX`), or undefined where there is
 * none: the words the server writes (public pages, emails). The staff admin's
 * are in `@oculus/core/all-words` (S-467), which the server never loads.
 */
export async function loadCatalog(language: string): Promise<MessageCatalog | undefined> {
  const primary = language.toLowerCase().split("-")[0];
  if (primary === "es") return (await import("./es.js")).ES;
  return undefined;
}
