/**
 * Volunteer transcription (T-140, D-504). Pure: what a volunteer sends for
 * one page, checked before the service stores it for review.
 *
 * A volunteer gives a name and an email address (no account), the page's
 * text, and whether they may be credited by name. The email address is
 * staff-only, always: it is never shown on a public page, never in a
 * credit, never in an export. Nothing a volunteer sends is public until
 * staff approve it.
 */
import { normalizeEmail, validateDisplayName } from "./accounts.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

/** The most characters one page's transcription holds (as a page's text, T-117a). */
export const MAX_TRANSCRIPTION_TEXT = 100_000;
/** A volunteer's name: 1 to 100 characters. */
export const MAX_VOLUNTEER_NAME = 100;
/** A reviewer's note: at most 1,000 characters. */
export const MAX_REVIEW_NOTE = 1_000;
/** Where a page's transcription stands, as the public progress bar counts it. */
export const TRANSCRIPTION_PAGE_STATES = ["open", "needs_review", "done"] as const;
export type TranscriptionPageState = (typeof TRANSCRIPTION_PAGE_STATES)[number];

export interface VolunteerTranscription {
  readonly name: string;
  readonly email: string;
  /** Not yet cleaned: the service keeps it as a page's text is kept. */
  readonly text: string;
  /** Whether the volunteer may be credited by name when it is approved. */
  readonly credit: boolean;
}

/** What a volunteer sends `{ name, email, text, credit }` (untrusted), checked. */
export function validateVolunteerTranscription(value: unknown): Validated<VolunteerTranscription> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [
        issue([], "invalid_transcription", "A transcription is { name, email, text, credit }."),
      ],
    };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!["name", "email", "text", "credit"].includes(key)) {
      issues.push(issue([key], "unknown_field", "Only name, email, text and credit are sent."));
    }
  }
  const rawName = typeof value.name === "string" ? value.name.trim() : undefined;
  const name = rawName === undefined ? undefined : validateDisplayName(rawName);
  if (name === undefined || Array.from(name).length > MAX_VOLUNTEER_NAME) {
    issues.push(
      issue(
        ["name"],
        "invalid_name",
        `Your name is 1 to ${String(MAX_VOLUNTEER_NAME)} characters on one line.`,
      ),
    );
  }
  const email = typeof value.email === "string" ? normalizeEmail(value.email.trim()) : undefined;
  if (email === undefined) {
    issues.push(
      issue(["email"], "invalid_email", "Give an email address such as name@example.org."),
    );
  }
  const text = value.text;
  if (typeof text !== "string" || text.trim() === "" || text.length > 2 * MAX_TRANSCRIPTION_TEXT) {
    issues.push(
      issue(
        ["text"],
        "invalid_text",
        `Type what the page says: at most ${MAX_TRANSCRIPTION_TEXT.toLocaleString("en-US")} characters.`,
      ),
    );
  }
  const credit = value.credit ?? false;
  if (typeof credit !== "boolean") {
    issues.push(issue(["credit"], "invalid_credit", "Say yes or no to being credited."));
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      name: name ?? "",
      email: email ?? "",
      text: text as string,
      credit: credit as boolean,
    }),
  };
}

/**
 * The share of an item's pages done, 0 to 100, for its progress bar:
 * `done` pages over all pages (rounded down, so 100 means every page).
 */
export function transcriptionProgress(pages: number, done: number): number {
  if (!Number.isSafeInteger(pages) || pages <= 0 || !Number.isSafeInteger(done) || done <= 0) {
    return 0;
  }
  return Math.floor((Math.min(done, pages) * 100) / pages);
}
