/**
 * Volunteer translations, the first part (T-139d): the message catalog as a
 * file a volunteer can fill in, and the check of the file that comes back.
 *
 * Nothing here installs anything. `exportTranslations` writes every English
 * message with the translation so far; `importTranslations` reads a file
 * back as DATA (never run, never trusted), checks each message against
 * English (`catalogProblems`' rules) and returns the messages that pass and
 * the problems of those that don't. What passes is a proposal: a reviewer
 * reads it, and only a change made in the repository ships it (the
 * "reviewed before it ships" of T-139d). System settings › Languages is the
 * screen for both (S-469).
 */
import { languageTag } from "./languages.js";
import { catalogProblems, type MessageCatalog } from "./messages.js";

/** The format's name, written in every file. */
export const TRANSLATION_FORMAT = "oculus-translations-1";

/** What a file may hold: a hostile file stops at these. */
export const TRANSLATION_LIMITS = Object.freeze({
  // Every word of Oculus with its translation is about 2.2 million (S-469).
  fileChars: 6_000_000,
  entries: 20_000,
  textChars: 5_000,
});

export interface TranslationEntry {
  readonly key: string;
  /** The English message, for the translator to read; ignored when a file comes back. */
  readonly english: string;
  /** The translation; empty while untranslated. */
  readonly text: string;
}

/** A catalog as a file for a volunteer: JSON, one entry for each English message, in key order. */
export function exportTranslations(
  language: string,
  english: MessageCatalog,
  current: MessageCatalog = {},
): string {
  const tag = languageTag(language);
  if (tag === undefined || tag === "en") {
    throw new TypeError("Choose the language to translate into, other than English.");
  }
  const entries: TranslationEntry[] = Object.keys(english)
    .sort()
    .map((key) => ({
      key,
      english: english[key] ?? "",
      text: Object.hasOwn(current, key) ? (current[key] ?? "") : "",
    }));
  return `${JSON.stringify({ format: TRANSLATION_FORMAT, language: tag, entries }, null, 2)}\n`;
}

export type TranslationImport =
  | {
      readonly ok: true;
      readonly language: string;
      /** The messages that passed every check, as a catalog. */
      readonly catalog: MessageCatalog;
      /** Entries left empty (not translated yet). */
      readonly untranslated: number;
      /** Messages refused, each with the reason. */
      readonly problems: readonly string[];
    }
  | { readonly ok: false; readonly problems: readonly string[] };

/** Whether text holds a control character other than a line break or tab. */
function hasControl(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0x09 || code === 0x0a || code === 0x0d) continue;
    if (code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029) return true;
  }
  return false;
}

/** Reads a file a volunteer sent back; see the module's note on what the result is. */
export function importTranslations(source: string, english: MessageCatalog): TranslationImport {
  if (typeof source !== "string" || source.length > TRANSLATION_LIMITS.fileChars) {
    return { ok: false, problems: ["The file is too large."] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return { ok: false, problems: ["The file isn't JSON."] };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, problems: ["The file isn't a translations file."] };
  }
  const file = parsed as { format?: unknown; language?: unknown; entries?: unknown };
  if (file.format !== TRANSLATION_FORMAT) {
    return { ok: false, problems: [`The file's format isn't ${TRANSLATION_FORMAT}.`] };
  }
  const language = typeof file.language === "string" ? languageTag(file.language) : undefined;
  if (language === undefined || language === "en") {
    return { ok: false, problems: ["The file's language isn't a language to translate into."] };
  }
  if (!Array.isArray(file.entries) || file.entries.length > TRANSLATION_LIMITS.entries) {
    return { ok: false, problems: ["The file's entries are missing or too many."] };
  }
  const problems: string[] = [];
  const picked = new Map<string, string>();
  let untranslated = 0;
  for (const [index, raw] of (file.entries as unknown[]).entries()) {
    const at = `entry ${String(index + 1)}`;
    const entry = raw as { key?: unknown; text?: unknown } | null;
    if (typeof entry !== "object" || entry === null || typeof entry.key !== "string") {
      problems.push(`${at}: no key`);
      continue;
    }
    const key = entry.key;
    if (!Object.hasOwn(english, key)) {
      problems.push(`${at}: ${JSON.stringify(key.slice(0, 80))} isn't a message of Oculus`);
      continue;
    }
    if (picked.has(key)) {
      problems.push(`${key}: given more than once`);
      continue;
    }
    if (typeof entry.text !== "string") {
      problems.push(`${key}: the text isn't text`);
      continue;
    }
    if (entry.text.trim() === "") {
      untranslated += 1;
      continue;
    }
    if (entry.text.length > TRANSLATION_LIMITS.textChars || hasControl(entry.text)) {
      problems.push(`${key}: too long, or holds control characters`);
      continue;
    }
    const one = catalogProblems(english, { [key]: entry.text });
    if (one.length > 0) {
      problems.push(...one);
      continue;
    }
    picked.set(key, entry.text);
  }
  return {
    ok: true,
    language,
    catalog: Object.freeze(Object.fromEntries(picked)),
    untranslated,
    problems,
  };
}

/** One message a proposal would add or change, for the reviewer to read. */
export interface TranslationChange {
  readonly key: string;
  readonly english: string;
  /** The translation now, undefined when there is none. */
  readonly before: string | undefined;
  readonly after: string;
}

/**
 * What a checked proposal (`importTranslations`' catalog) would change in a
 * language's current catalog, in key order: new translations and different
 * ones; a message the proposal repeats unchanged is left out. This is the
 * reviewer's list (T-139d); nothing is applied.
 */
export function translationChanges(
  english: MessageCatalog,
  current: MessageCatalog,
  proposed: MessageCatalog,
): TranslationChange[] {
  const changes: TranslationChange[] = [];
  for (const key of Object.keys(proposed).sort()) {
    const after = proposed[key];
    if (after === undefined || !Object.hasOwn(english, key)) continue;
    const before = Object.hasOwn(current, key) ? current[key] : undefined;
    if (before === after) continue;
    changes.push({ key, english: english[key] ?? "", before, after });
  }
  return changes;
}
