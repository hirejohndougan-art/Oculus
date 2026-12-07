/**
 * Collection management events (roadmap T-159a, decision D-331): dated
 * things that happened to a record or a collection, as ArchivesSpace
 * records them: processed, rehoused, digitized, conserved, appraised,
 * reviewed for restrictions, cataloged, or another of the organization's
 * own, with who did it, when, the outcome and notes.
 *
 * Distinct from the change log (what changed in the data, T-029) and from
 * T-144's preservation history (what happened to files). Events are never
 * changed or deleted: a mistake is put right by a later event (`corrects`
 * names the one it puts right).
 *
 * `validateCollectionEvent` checks one event whole: `id`, `organizationId`,
 * `recordId`, `type` (one of `COLLECTION_EVENT_TYPES`, or `other` with a
 * `label`), `on` (the day it happened, `YYYY-MM-DD`, not after `today`),
 * `agentId` (who did it, when that is a person or organization in the
 * catalog; optional), `by` (who did it in words, when not; optional),
 * `outcome` (one line), `note`, `corrects` (an earlier event's ID).
 *
 * STAFF ONLY: events name staff and outside people and hold notes. Nothing
 * here reaches public output.
 */
import { randomUUID } from "node:crypto";
import { type Validated } from "./issues.js";
import { isOrganizationId, type OrganizationId } from "./organizations.js";
import { IssueList, type JsonValue } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import { MAX_STORAGE_NOTE_LENGTH, guarded, isIsoDay, readTop, unknownKeys } from "./storage.js";

declare const collectionEventIdBrand: unique symbol;
export type CollectionEventId = string & { readonly [collectionEventIdBrand]: true };

export const COLLECTION_EVENT_TYPES = [
  "processed",
  "rehoused",
  "digitized",
  "conserved",
  "appraised",
  "restrictions_reviewed",
  "cataloged",
  "other",
] as const;
export type CollectionEventType = (typeof COLLECTION_EVENT_TYPES)[number];

export const MAX_EVENT_LINE = 200;

export interface CollectionEvent {
  readonly id: CollectionEventId;
  readonly organizationId: OrganizationId;
  readonly recordId: RecordId;
  readonly type: CollectionEventType;
  /** The organization's own name for an `other` event ("Pest inspection"). */
  readonly label?: string;
  readonly on: string;
  readonly agentId?: RecordId;
  readonly by?: string;
  readonly outcome?: string;
  readonly note?: string;
  readonly corrects?: CollectionEventId;
}

const KEYS = [
  "id",
  "organizationId",
  "recordId",
  "type",
  "label",
  "on",
  "agentId",
  "by",
  "outcome",
  "note",
  "corrects",
] as const;

const LIMITS = {
  maxDepth: 1,
  maxValues: 20,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 4 * MAX_EVENT_LINE + MAX_STORAGE_NOTE_LENGTH + 1_000,
} as const;

const ONE_LINE_BREAKS = /[\t\n\r\u2028\u2029]/;

export function newCollectionEventId(): CollectionEventId {
  return randomUUID() as CollectionEventId;
}

export function isCollectionEventId(value: unknown): value is CollectionEventId {
  return isRecordId(value);
}

function checkLine(
  value: JsonValue | undefined,
  key: string,
  what: string,
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add([key], "invalid_text", `The ${what} is text; leave it out when there is none.`);
    return;
  }
  if (value !== value.trim())
    issues.add([key], "untrimmed", `The ${what} starts or ends with spaces.`);
  if (value.length > MAX_EVENT_LINE) {
    issues.add(
      [key],
      "too_long",
      `The ${what} can be at most ${String(MAX_EVENT_LINE)} characters.`,
    );
  }
  if (ONE_LINE_BREAKS.test(value)) issues.add([key], "line_break", `The ${what} is one line.`);
}

/** Checks one event whole (D-331). `today` is the organization's day, `YYYY-MM-DD`. */
export function validateCollectionEvent(input: unknown, today: string): Validated<CollectionEvent> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "An event must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, KEYS, "an event", issues);
    if (!isCollectionEventId(d.id)) {
      issues.add(["id"], "invalid_id", "The event ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId is an organization ID.",
      );
    }
    if (!isRecordId(d.recordId)) {
      issues.add(["recordId"], "invalid_id", "recordId is the record the event happened to.");
    }
    if (!(COLLECTION_EVENT_TYPES as readonly unknown[]).includes(d.type)) {
      issues.add(["type"], "invalid_type", `type is one of: ${COLLECTION_EVENT_TYPES.join(", ")}.`);
    }
    checkLine(d.label, "label", "name of the event", issues);
    if (d.type === "other" && d.label === undefined) {
      issues.add(["label"], "required", "Name an event of another kind.");
    }
    if (d.type !== "other" && d.label !== undefined) {
      issues.add(["label"], "not_allowed", "Only an event of another kind is named.");
    }
    if (!isIsoDay(d.on)) {
      issues.add(["on"], "invalid_date", "The day it happened is written YYYY-MM-DD.");
    } else if (isIsoDay(today) && d.on > today) {
      issues.add(["on"], "future_date", "An event is recorded once it has happened.");
    }
    if (d.agentId !== undefined && !isRecordId(d.agentId)) {
      issues.add(["agentId"], "invalid_id", "agentId is a person or organization record.");
    }
    checkLine(d.by, "by", "name of who did it", issues);
    if (d.agentId !== undefined && d.by !== undefined) {
      issues.add(["by"], "not_allowed", "Give who did it as a record or in words, not both.");
    }
    checkLine(d.outcome, "outcome", "outcome", issues);
    if (d.note !== undefined) {
      if (typeof d.note !== "string" || d.note.trim().length === 0) {
        issues.add(["note"], "invalid_text", "The note is text; leave it out when there is none.");
      } else if (d.note.length > MAX_STORAGE_NOTE_LENGTH) {
        issues.add(
          ["note"],
          "too_long",
          `The note can be at most ${String(MAX_STORAGE_NOTE_LENGTH)} characters.`,
        );
      }
    }
    if (d.corrects !== undefined && !isCollectionEventId(d.corrects)) {
      issues.add(
        ["corrects"],
        "invalid_id",
        "corrects is the ID of the event this one puts right.",
      );
    }
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as CollectionEvent };
  }, "The event could not be read as plain data.");
}
