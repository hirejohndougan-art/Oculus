/**
 * What one person writes to another inside Oculus (S-3300, D-1501): words,
 * with items and files beside them. Pure: who may read it is the service's.
 * Its own entry point (`@oculus/core/staff-messages`).
 */
import { isPlainObject, issue, withoutBadText, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import { checkPlainText, onlyKeys } from "./site-menus.js";

export const MAX_STAFF_MESSAGE = 10_000;
/** The most people in one conversation, whoever starts it included. */
export const MAX_STAFF_CONVERSATION = 50;
export const MAX_STAFF_CONVERSATION_NAME = 100;
export const MAX_MESSAGE_ITEMS = 10;
export const MAX_MESSAGE_FILES = 5;
export const MAX_STAFF_FILE_BYTES = 5 * 1024 * 1024;

const LIMITS = {
  maxDepth: 3,
  maxValues: 100,
  maxStringLength: MAX_STAFF_MESSAGE * 2,
  maxKeyLength: 40,
  maxTotalChars: MAX_STAFF_MESSAGE * 3,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isStaffFileId = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);

export interface StaffWords {
  /** May be empty when an item or a file says it. */
  readonly body: string;
  readonly records: readonly RecordId[];
  readonly files: readonly string[];
}

function idsOf<T extends string>(
  value: unknown,
  key: string,
  max: number,
  is: (v: unknown) => v is T,
  issues: Issue[],
): readonly T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max || !value.every(is)) {
    issues.push(
      issue([key], "invalid_attachment", `At most ${String(max)} of these, by their IDs.`),
    );
    return [];
  }
  return Object.freeze([...new Set(value)]);
}

/** Words of several lines, as kept; undefined, with the issue noted, when they can't be. */
export function checkStaffText(
  value: unknown,
  max: number,
  path: (string | number)[],
  issues: Issue[],
  what: string,
): string | undefined {
  if (typeof value !== "string") {
    issues.push(issue(path, "not_text", `${what} is text.`));
    return undefined;
  }
  const text = withoutBadText(value).replace(/\r\n?/g, "\n").normalize("NFC").trim();
  if (text === "") issues.push(issue(path, "empty", `${what} can't be empty.`));
  else if (Array.from(text).length > max) {
    issues.push(issue(path, "too_long", `${what} is at most ${String(max)} characters.`));
  } else return text;
  return undefined;
}

/** `{ body, records?, files? }`, checked; not empty. */
export function checkStaffWords(input: unknown): Validated<StaffWords> {
  const found = new IssueList(20);
  // What can't be stored is taken out of the words, not refused: nobody can see it to remove it.
  const typed =
    isPlainObject(input) && typeof input.body === "string"
      ? { ...input, body: withoutBadText(input.body) }
      : input;
  const data = readPlainData(typed, [], LIMITS, found);
  if (!isPlainObject(data)) {
    return {
      ok: false,
      issues:
        found.items.length > 0
          ? [...found.items]
          : [issue([], "not_an_object", "Send what to say.")],
    };
  }
  const issues: Issue[] = [];
  onlyKeys(data, ["body", "records", "files"], [], issues);
  const records = idsOf(data.records, "records", MAX_MESSAGE_ITEMS, isRecordId, issues);
  const files = idsOf(data.files, "files", MAX_MESSAGE_FILES, isStaffFileId, issues);
  const bare = typeof data.body === "string" && data.body.trim() === "";
  const body =
    bare && records.length + files.length > 0
      ? ""
      : checkStaffText(data.body, MAX_STAFF_MESSAGE, ["body"], issues, "The message");
  return issues.length > 0 || body === undefined
    ? { ok: false, issues }
    : { ok: true, value: Object.freeze({ body, records, files }) };
}

/** A group's name: one line, or none. */
export function checkConversationName(input: unknown): Validated<string> {
  if (input === undefined || input === null || input === "") return { ok: true, value: "" };
  const issues: Issue[] = [];
  const name = checkPlainText(input, MAX_STAFF_CONVERSATION_NAME, ["name"], issues, "The name");
  return issues.length > 0 || name === undefined
    ? { ok: false, issues }
    : { ok: true, value: name };
}
