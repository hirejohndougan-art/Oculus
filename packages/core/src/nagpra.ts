/**
 * The NAGPRA mark on records (T-171b1, D-602; D-503's design, research in
 * docs/reports/2026-12-14-nagpra.md). Pure: the service stores it.
 *
 * A record may be marked **possibly NAGPRA-related**, with a category from
 * 43 CFR Part 10: human remains, an associated or unassociated funerary
 * object, a sacred object, an object of cultural patrimony, or undetermined.
 * A marked record, and every scan of it, is never public; its handling
 * instructions (storage, treatment, handling, from consultation) are shown
 * with it. Seeing the mark takes `nagpra.view`, changing it `nagpra.edit`.
 *
 * This is not legal advice: a museum's staff and the consulting parties
 * decide what the law requires; Oculus keeps the records and enforces the
 * restrictions staff set.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const NAGPRA_CATEGORIES = [
  "human_remains",
  "associated_funerary_object",
  "unassociated_funerary_object",
  "sacred_object",
  "cultural_patrimony",
  "undetermined",
] as const;
export type NagpraCategory = (typeof NAGPRA_CATEGORIES)[number];

export function isNagpraCategory(value: unknown): value is NagpraCategory {
  return typeof value === "string" && (NAGPRA_CATEGORIES as readonly string[]).includes(value);
}

/** A note or handling instructions: at most this many characters. */
export const MAX_NAGPRA_TEXT = 4_000;

export interface NagpraMarkInput {
  readonly category: NagpraCategory;
  /** A staff note (where the identification came from, who to consult); empty for none. */
  readonly note: string;
  /** Storage, treatment and handling instructions from consultation; empty for none. */
  readonly handling: string;
}

/** C0 and C1 control characters and DEL, but newlines and tabs. */
function hasControl(text: string): boolean {
  for (const ch of text) {
    if (ch === "\n" || ch === "\r" || ch === "\t") continue;
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/** A mark as sent (untrusted): `{ category, note?, handling? }`, checked and normalized. */
export function validateNagpraMark(value: unknown): Validated<NagpraMarkInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [issue([], "invalid_mark", "A mark is { category, note?, handling? }.")],
    };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!["category", "note", "handling"].includes(key)) {
      issues.push(issue([key], "unknown_field", "Only category, note and handling are given."));
    }
  }
  if (!isNagpraCategory(value.category)) {
    issues.push(
      issue(
        ["category"],
        "invalid_category",
        "The category is human remains, an associated or unassociated funerary object, a sacred object, an object of cultural patrimony, or undetermined.",
      ),
    );
  }
  const text = (key: "note" | "handling"): string => {
    const v = value[key];
    if (v === undefined || v === null) return "";
    if (typeof v !== "string" || hasControl(v)) {
      issues.push(issue([key], "invalid_text", `The ${key} is plain text.`));
      return "";
    }
    const t = v.normalize("NFC").replace(/\r\n?/gu, "\n").trim();
    if (Array.from(t).length > MAX_NAGPRA_TEXT) {
      issues.push(
        issue(
          [key],
          "too_long",
          `The ${key} is at most ${MAX_NAGPRA_TEXT.toLocaleString("en-US")} characters.`,
        ),
      );
      return "";
    }
    return t;
  };
  const note = text("note");
  const handling = text("handling");
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({ category: value.category as NagpraCategory, note, handling }),
  };
}
