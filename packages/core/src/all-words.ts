/**
 * Every word of Oculus, the staff admin's too (S-467): for the admin (its
 * build, its development server, its tests) and the translations script. Its
 * own entry point, `@oculus/core/all-words`, so the server's one-file bundles
 * hold only the words the server writes (`@oculus/core/i18n`).
 */
import type { MessageCatalog } from "./messages.js";
import { EN } from "./catalogs/en.js";
import { EN_BUILDER } from "./catalogs/en-builder.js";
import { loadCatalog } from "./catalogs/load.js";

/** Every English message, the page builder's included. */
export const ALL_ENGLISH: MessageCatalog = /*#__PURE__*/ Object.freeze(
  /*#__PURE__*/ Object.assign({}, EN, EN_BUILDER),
);

/** The admin screens' English words (en-admin.ts), as a chunk of their own (D-450). */
export async function loadEnglishAdmin(): Promise<MessageCatalog> {
  return (await import("./catalogs/en-admin.js")).EN_ADMIN;
}

/** Everything translated into a language so far (`es`, `es-MX`), or undefined where nothing is. */
export async function loadWholeCatalog(language: string): Promise<MessageCatalog | undefined> {
  const words = await loadCatalog(language);
  if (words === undefined) return undefined;
  const [{ ES_ADMIN }, { ES_LATE }] = await Promise.all([
    import("./catalogs/es-admin.js"),
    import("./catalogs/es-late.js"),
  ]);
  return Object.freeze({ ...words, ...ES_ADMIN, ...ES_LATE });
}
