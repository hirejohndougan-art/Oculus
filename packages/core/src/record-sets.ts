/**
 * Saved sets of records (roadmap T-147a, D-353): a named list of records,
 * hand-picked or from a search, kept by the person who made it, for
 * themselves or shared with the staff of one site (as saved reports, D-326).
 *
 * What a set holds is checked here: its name (one line), an optional
 * description, the search it came from (one line, as the admin's search box
 * had it), and its record IDs (each once, at most `MAX_SET_RECORDS`). Who
 * sees which of its records is the service's: a reader sees only the records
 * they may view, so a shared set never shows anyone more than they could see.
 */
import { type Validated } from "./issues.js";
import { IssueList } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";

export const MAX_SET_RECORDS = 5_000;
export const MAX_SET_NAME = 200;
export const MAX_SET_TEXT = 2_000;
/** The most sets one person keeps. */
export const MAX_OWN_SETS = 200;

/** What a set holds, beyond its name and owner (stored as its definition). */
export interface RecordSetContents {
  readonly description?: string;
  /** The search it came from, as typed. */
  readonly query?: string;
  readonly recordIds: readonly RecordId[];
}

const LINE_BREAKS = /[\r\n\u2028\u2029]/;
const CONTROL = /\p{Cc}/u;

/** The set's name as kept: one line of 1 to 200 characters, spaces folded; or undefined. */
export function recordSetName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (text === "" || text.length > MAX_SET_NAME || CONTROL.test(text)) return undefined;
  return text;
}

/** Checks a set's contents as sent: `{ description?, query?, recordIds }`. Never throws. */
export function validateRecordSetContents(input: unknown): Validated<RecordSetContents> {
  const issues = new IssueList();
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    issues.add([], "invalid_set", "A set is { description?, query?, recordIds }.");
    return { ok: false, issues: issues.items };
  }
  const d = input as Record<string, unknown>;
  for (const key of Object.keys(d)) {
    if (key !== "description" && key !== "query" && key !== "recordIds") {
      issues.add([key], "unknown_property", "Not a property of a set.");
    }
  }
  if (d.description !== undefined) {
    if (
      typeof d.description !== "string" ||
      d.description.trim() === "" ||
      d.description.length > MAX_SET_TEXT ||
      /[^\P{Cc}\t\n\r]/u.test(d.description)
    ) {
      issues.add(
        ["description"],
        "invalid_text",
        `The description is text of at most ${String(MAX_SET_TEXT)} characters; leave it out when there is none.`,
      );
    }
  }
  if (d.query !== undefined) {
    if (
      typeof d.query !== "string" ||
      d.query.length > MAX_SET_TEXT ||
      LINE_BREAKS.test(d.query) ||
      CONTROL.test(d.query)
    ) {
      issues.add(["query"], "invalid_query", "The search is one line of at most 2,000 characters.");
    }
  }
  const ids = d.recordIds;
  if (!Array.isArray(ids)) {
    issues.add(["recordIds"], "not_a_list", "recordIds is a list of record IDs (or empty).");
  } else if (ids.length > MAX_SET_RECORDS) {
    issues.add(
      ["recordIds"],
      "too_many",
      `A set holds at most ${String(MAX_SET_RECORDS)} records.`,
    );
  } else {
    const seen = new Set<string>();
    ids.forEach((id, i) => {
      if (!isRecordId(id)) issues.add(["recordIds", i], "invalid_id", "Each is a record ID.");
      else if (seen.has(id))
        issues.add(["recordIds", i], "duplicate", "A record is in a set once.");
      else seen.add(id);
    });
  }
  if (issues.count > 0) return { ok: false, issues: issues.items };
  return {
    ok: true,
    value: Object.freeze({
      ...(d.description === undefined ? {} : { description: d.description as string }),
      ...(d.query === undefined ? {} : { query: d.query as string }),
      recordIds: Object.freeze([...(ids as RecordId[])]),
    }),
  };
}
