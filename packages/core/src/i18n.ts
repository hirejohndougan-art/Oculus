/**
 * Other languages (T-139a, D-387): message catalogs and formatting
 * (messages.ts), which language to show (languages.ts), and the English
 * catalog (catalogs/en.ts). Its own entry point, `@oculus/core/i18n`, so
 * one-request mode loads it only on the requests that use it (S-188b).
 */
export {
  catalogProblems,
  formatMessage,
  isReadableMessage,
  messageArguments,
  translate,
} from "./messages.js";
export type { MessageCatalog, MessageValue, MessageValues } from "./messages.js";
export {
  CATALOG_LANGUAGES,
  acceptedLanguages,
  bestLanguage,
  directionOf,
  isRightToLeft,
  languageTag,
  visitorLanguage,
} from "./languages.js";
export {
  DEFAULT_SITE_LANGUAGES,
  MAX_SITE_LANGUAGES,
  awaitsReview,
  siteLanguageChoices,
  validateSiteLanguages,
  visitorLanguages,
} from "./site-languages.js";
export type { SiteLanguages } from "./site-languages.js";
export { EN } from "./catalogs/en.js";
export { EN_BASE } from "./catalogs/en-base.js";
export {
  LANGUAGES_AWAITING_REVIEW,
  loadCatalog,
  loadEnglishAdmin,
  TRANSLATED_LANGUAGES,
} from "./catalogs/load.js";
export {
  TRANSLATION_FORMAT,
  TRANSLATION_LIMITS,
  exportTranslations,
  importTranslations,
  translationChanges,
} from "./translations.js";
export type { TranslationChange, TranslationEntry, TranslationImport } from "./translations.js";
