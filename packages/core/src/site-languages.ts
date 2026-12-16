/**
 * A public site's languages (T-139a4b, D-611): which languages it offers its
 * visitors and which one it shows when nothing else decides. Kept by the
 * database (migration 0446) and checked here before it is stored.
 *
 * Only a language Oculus has a catalog for may be chosen: the reviewed ones
 * (`CATALOG_LANGUAGES`) and the drafts still waiting for a fluent speaker's
 * review (`TRANSLATED_LANGUAGES`). A draft may be kept in the setting, so a
 * site can be ready, but visitors are never offered it until a reviewer
 * takes it off `LANGUAGES_AWAITING_REVIEW` (`visitorLanguages`).
 */
import { issue } from "./issues.js";
import { CATALOG_LANGUAGES, languageTag } from "./languages.js";
import { LANGUAGES_AWAITING_REVIEW, TRANSLATED_LANGUAGES } from "./catalogs/load.js";
import type { Validated } from "./issues.js";

/** A site's languages: those it offers, in the order the switcher lists them, and its default. */
export interface SiteLanguages {
  readonly offered: readonly string[];
  readonly default: string;
}

/** What a site offers before anyone changes it: English alone. */
export const DEFAULT_SITE_LANGUAGES: SiteLanguages = Object.freeze({
  offered: Object.freeze(["en"]),
  default: "en",
});

/** The most languages one site may offer. */
export const MAX_SITE_LANGUAGES = 20;

/** Every language a site may keep in its setting: the reviewed catalogs and the drafts. */
export function siteLanguageChoices(): readonly string[] {
  return Object.freeze([...new Set([...CATALOG_LANGUAGES, ...TRANSLATED_LANGUAGES])]);
}

/** Whether a language's catalog still waits for a fluent speaker's review. */
export function awaitsReview(language: string): boolean {
  return LANGUAGES_AWAITING_REVIEW.includes(language);
}

/**
 * The languages a site's visitors may be shown: those it offers that
 * `available` holds (the reviewed catalogs unless a caller names others),
 * in its order, and its default when that is one of them, else the first,
 * else English.
 */
export function visitorLanguages(
  stored: SiteLanguages | undefined,
  available: readonly string[] = CATALOG_LANGUAGES,
): SiteLanguages {
  const offered = (stored?.offered ?? DEFAULT_SITE_LANGUAGES.offered).filter((l) =>
    available.includes(l),
  );
  if (offered.length === 0) return DEFAULT_SITE_LANGUAGES;
  const fallback = offered[0] ?? "en";
  const chosen = stored?.default;
  return Object.freeze({
    offered: Object.freeze(offered),
    default: chosen !== undefined && offered.includes(chosen) ? chosen : fallback,
  });
}

/**
 * Checks a site's languages as a site manager sends them: `{ offered,
 * default }`, one to twenty distinct languages written as Oculus keeps tags
 * (`es`, `es-mx`), each one with a catalog (`choices`), and the default
 * among them.
 */
export function validateSiteLanguages(
  value: unknown,
  choices: readonly string[] = siteLanguageChoices(),
): Validated<SiteLanguages> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {
      ok: false,
      issues: [
        issue([], "invalid_languages", "Send the site's languages as { offered, default }."),
      ],
    };
  }
  const { offered, default: chosen } = value as { offered?: unknown; default?: unknown };
  if (
    !Array.isArray(offered) ||
    offered.length === 0 ||
    offered.length > MAX_SITE_LANGUAGES ||
    !offered.every((l) => typeof l === "string")
  ) {
    return {
      ok: false,
      issues: [
        issue(
          ["offered"],
          "invalid_offered",
          `Offer between 1 and ${String(MAX_SITE_LANGUAGES)} languages, each a language code such as "en".`,
        ),
      ],
    };
  }
  const tags: string[] = offered;
  for (const [n, tag] of tags.entries()) {
    if (languageTag(tag) !== tag || !choices.includes(tag)) {
      return {
        ok: false,
        issues: [
          issue(
            ["offered", n],
            "unknown_language",
            `Oculus has no words for "${tag.slice(0, 20)}". The languages it has: ${choices.join(", ")}.`,
          ),
        ],
      };
    }
  }
  if (new Set(tags).size !== tags.length) {
    return {
      ok: false,
      issues: [issue(["offered"], "repeated_language", "Name each language once.")],
    };
  }
  if (typeof chosen !== "string" || !tags.includes(chosen)) {
    return {
      ok: false,
      issues: [
        issue(["default"], "invalid_default", "The default must be one of the offered languages."),
      ],
    };
  }
  return { ok: true, value: Object.freeze({ offered: Object.freeze([...tags]), default: chosen }) };
}
