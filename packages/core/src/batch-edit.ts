/**
 * Batch editing of a set's records (roadmap T-147b, D-353): what one batch
 * does to each record's fields, checked here and worked out per record
 * without touching anything. Saving is never done here: each changed record
 * goes through the ordinary record save (its checks, version, change log and
 * the approval step), one record at a time.
 *
 * An edit names one field by key and does one of four things:
 * - `set`: the field holds `value` (any value a field may hold);
 * - `clear`: the field holds nothing;
 * - `add`: `value` is added to the field's list (once: a value already in it
 *   isn't added again); an empty field becomes a list of it; a field holding
 *   one value that isn't a list is left alone and reported (`not_a_list`);
 * - `replace`: every `find` in the field's text (its own text, or the text
 *   values of its list) becomes `value`, exactly as typed; by default case
 *   and all, with `matchCase: false` in any case, and with `wholeWords:
 *   true` only where it stands as a whole word (no letter, digit or `_`
 *   or accent just before or after it; S-559, D-587). `find` is always plain
 *   text, never a pattern: no regular expression comes from the browser. A
 *   text it changed keeps no space left hanging at an end, and a list no
 *   value it emptied or made the same as another (S-1640). Refused for a
 *   record (`too_long`) when it would lengthen the field's text past
 *   `MAX_REPLACED_CHARS`;
 * - `remove` (T-147c2a): every value in the field's list that is `value`
 *   is taken out, and a field holding `value` alone is emptied. A value
 *   naming a `recordId` (a link) matches any value linking that record, and
 *   one naming a `uri` (a term) any value with that URI, whatever their
 *   labels say; any other value matches only exactly.
 *
 * Whether the result fits the record's template is the save's question: the
 * preview shows the change, and a save the checks refuse changes nothing.
 */
import { type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData, type JsonValue } from "./plain-data.js";

/** The most edits one batch makes to each record. */
export const MAX_BATCH_EDITS = 10;
/** The most records one call previews or saves (a shared host's request). */
export const MAX_BATCH_RECORDS = 25;
/** The most records one preview shows (each read and dry-run saved). */
export const MAX_BATCH_PREVIEW = 10;
/**
 * The most text a field may hold after `replace` (every text value in it
 * added together): a short find and a long replacement can't blow a field up.
 */
export const MAX_REPLACED_CHARS = 200_000;
/** The longest text `replace` looks for. */
export const MAX_BATCH_FIND = 1_000;

export type BatchEditOperation = "set" | "clear" | "add" | "replace" | "remove";

export type BatchFieldEdit =
  | { readonly field: string; readonly op: "set"; readonly value: JsonValue }
  | { readonly field: string; readonly op: "clear" }
  | { readonly field: string; readonly op: "add"; readonly value: JsonValue }
  | { readonly field: string; readonly op: "remove"; readonly value: JsonValue }
  | {
      readonly field: string;
      readonly op: "replace";
      readonly find: string;
      readonly value: string;
      /** Left out or true: only text in the same case (S-559). */
      readonly matchCase?: boolean;
      /** True: only where `find` stands as a whole word (S-559). */
      readonly wholeWords?: boolean;
    };

/** One field's change on one record. */
export interface BatchFieldChange {
  readonly field: string;
  readonly before: JsonValue | null;
  readonly after: JsonValue | null;
}

/** What a batch does to one record's fields. */
export interface BatchRecordOutcome {
  /** The fields after every edit (the record's own object when nothing changed). */
  readonly fields: Readonly<Record<string, JsonValue>>;
  /** The fields that change, in the order of the edits. */
  readonly changes: readonly BatchFieldChange[];
  /** Edits that couldn't apply to this record (`not_a_list`); the others still do. */
  readonly notices: readonly Issue[];
}

const FIELD_KEY = /^[a-z][a-z0-9_]{0,63}$/;
const OPS: ReadonlySet<string> = new Set(["set", "clear", "add", "replace", "remove"]);
/** A value an edit sets or adds: the limits of one record's field, made smaller. */
const VALUE_LIMITS = {
  maxDepth: 8,
  maxValues: 500,
  maxStringLength: 100_000,
  maxKeyLength: 200,
  maxTotalChars: 200_000,
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks a batch's edits as sent: a list of 1 to `MAX_BATCH_EDITS`
 * `{ field, op, value?, find? }`, each field named once. Never throws.
 */
export function validateBatchEdits(input: unknown): Validated<readonly BatchFieldEdit[]> {
  const issues = new IssueList();
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_BATCH_EDITS) {
    issues.add(
      [],
      "invalid_edits",
      `A batch makes 1 to ${String(MAX_BATCH_EDITS)} edits: [{ field, op, value?, find? }].`,
    );
    return { ok: false, issues: issues.items };
  }
  const edits: BatchFieldEdit[] = [];
  const seen = new Set<string>();
  input.forEach((raw: unknown, i) => {
    if (!isObject(raw)) {
      issues.add([i], "invalid_edit", "An edit is { field, op, value?, find? }.");
      return;
    }
    for (const key of Object.keys(raw)) {
      if (!["field", "op", "value", "find", "matchCase", "wholeWords"].includes(key)) {
        issues.add([i, key], "unknown_property", "Not a property of an edit.");
      }
    }
    const field = raw.field;
    const op = raw.op;
    if (typeof field !== "string" || !FIELD_KEY.test(field)) {
      issues.add([i, "field"], "invalid_field", "The field is a field key, such as `subjects`.");
      return;
    }
    if (seen.has(field)) {
      issues.add([i, "field"], "field_twice", "Each field is edited once in a batch.");
      return;
    }
    seen.add(field);
    if (typeof op !== "string" || !OPS.has(op)) {
      issues.add([i, "op"], "invalid_op", "The op is set, clear, add, replace or remove.");
      return;
    }
    const has = (key: string): boolean => Object.prototype.hasOwnProperty.call(raw, key);
    if (op === "clear") {
      if (has("value") || has("find")) {
        issues.add([i], "invalid_edit", "Clearing a field takes no value.");
        return;
      }
      edits.push({ field, op });
      return;
    }
    if (op === "replace") {
      const find = raw.find;
      const value = raw.value;
      if (typeof find !== "string" || find === "" || find.length > MAX_BATCH_FIND) {
        issues.add(
          [i, "find"],
          "invalid_find",
          `Replace looks for text of 1 to ${String(MAX_BATCH_FIND)} characters.`,
        );
        return;
      }
      if (typeof value !== "string" || value.length > MAX_BATCH_FIND) {
        issues.add(
          [i, "value"],
          "invalid_value",
          `Replace puts text of at most ${String(MAX_BATCH_FIND)} characters in its place.`,
        );
        return;
      }
      const matchCase = raw.matchCase;
      const wholeWords = raw.wholeWords;
      if (matchCase !== undefined && typeof matchCase !== "boolean") {
        issues.add([i, "matchCase"], "invalid_edit", "matchCase is true or false.");
        return;
      }
      if (wholeWords !== undefined && typeof wholeWords !== "boolean") {
        issues.add([i, "wholeWords"], "invalid_edit", "wholeWords is true or false.");
        return;
      }
      edits.push({
        field,
        op,
        find,
        value,
        ...(matchCase === false ? { matchCase: false } : {}),
        ...(wholeWords === true ? { wholeWords: true } : {}),
      });
      return;
    }
    if (has("matchCase") || has("wholeWords")) {
      issues.add([i], "invalid_edit", "Only replace matches case or whole words.");
      return;
    }
    if (has("find")) {
      issues.add([i, "find"], "invalid_edit", "Only replace looks for text.");
      return;
    }
    if (!has("value")) {
      issues.add([i, "value"], "value_required", "Setting, adding or removing a value needs it.");
      return;
    }
    const value = readPlainData(raw.value, [i, "value"], VALUE_LIMITS, issues);
    if (value === undefined) return;
    if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) {
      issues.add([i, "value"], "empty_value", "To empty a field, clear it.");
      return;
    }
    edits.push(
      op === "set"
        ? { field, op, value }
        : op === "remove"
          ? { field, op: "remove", value }
          : { field, op: "add", value },
    );
  });
  if (issues.count > 0) return { ok: false, issues: issues.items };
  return { ok: true, value: Object.freeze(edits) };
}

/** Two plain values the same (object keys in any order). */
function same(a: JsonValue, b: JsonValue): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const bl = b as readonly JsonValue[];
    return (a as readonly JsonValue[]).every((v, i) => same(v, bl[i] as JsonValue));
  }
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    const ob = b as Readonly<Record<string, JsonValue>>;
    return ka.every(
      (k) =>
        Object.prototype.hasOwnProperty.call(b, k) &&
        same((a as Readonly<Record<string, JsonValue>>)[k] as JsonValue, ob[k] as JsonValue),
    );
  }
  return false;
}

/**
 * Whether `value` (a field's value, or one of its list) is what a `remove`
 * of `wanted` takes out: the same linked record, the same term URI, or
 * exactly the same value.
 */
function removes(wanted: JsonValue, value: JsonValue): boolean {
  if (isObject(wanted) && isObject(value)) {
    const own = (o: object, key: string): unknown =>
      Object.prototype.hasOwnProperty.call(o, key)
        ? (o as Readonly<Record<string, unknown>>)[key]
        : undefined;
    const recordId = own(wanted, "recordId");
    if (typeof recordId === "string") return own(value, "recordId") === recordId;
    const uri = own(wanted, "uri");
    if (typeof uri === "string" && uri !== "") return own(value, "uri") === uri;
  }
  return same(wanted, value);
}

/**
 * What `edits` do to `fields` (a record's own fields). Pure: `fields` is
 * never changed; when nothing changes, it is returned as it was.
 */
export function applyBatchEdits(
  fields: Readonly<Record<string, JsonValue>>,
  edits: readonly BatchFieldEdit[],
): BatchRecordOutcome {
  const next = new Map<string, JsonValue>(Object.entries(fields));
  const changes: BatchFieldChange[] = [];
  const notices: Issue[] = [];
  for (const edit of edits) {
    const before = next.get(edit.field);
    let after: JsonValue | undefined = before;
    switch (edit.op) {
      case "set":
        after = edit.value;
        break;
      case "clear":
        after = undefined;
        break;
      case "add":
        if (before === undefined) after = [edit.value];
        else if (!Array.isArray(before)) {
          notices.push({
            path: [edit.field],
            code: "not_a_list",
            message: "This field holds one value, not a list: nothing was added.",
          });
        } else if (!(before as readonly JsonValue[]).some((v) => same(v, edit.value))) {
          after = [...(before as readonly JsonValue[]), edit.value];
        }
        break;
      case "remove":
        if (before === undefined) break;
        if (Array.isArray(before)) {
          const kept = (before as readonly JsonValue[]).filter((v) => !removes(edit.value, v));
          if (kept.length !== before.length) after = kept;
        } else if (removes(edit.value, before)) after = undefined;
        break;
      case "replace": {
        const texts =
          typeof before === "string"
            ? [before]
            : Array.isArray(before)
              ? (before as readonly JsonValue[]).filter((v): v is string => typeof v === "string")
              : [];
        const matcher = replaceMatcher(edit);
        // The length the field's text would have, worked out before any of it is built.
        let was = 0;
        let total = 0;
        for (const t of texts) {
          was += t.length;
          total += t.length;
          for (const found of matcher === undefined ? [] : t.matchAll(matcher)) {
            total += edit.value.length - found[0].length;
          }
          if (matcher === undefined) {
            total += (t.split(edit.find).length - 1) * (edit.value.length - edit.find.length);
          }
        }
        if (total > MAX_REPLACED_CHARS && total > was) {
          notices.push({
            path: [edit.field],
            code: "too_long",
            message: "Replacing here would make this field's text too long: nothing was replaced.",
          });
          break;
        }
        // A function, so `$&` and the like in the new text stay as typed.
        const swap = (v: string): string =>
          tidied(
            v,
            matcher === undefined
              ? v.split(edit.find).join(edit.value)
              : v.replace(matcher, () => edit.value),
          );
        if (typeof before === "string") after = swap(before);
        else if (Array.isArray(before)) after = replacedList(before as readonly JsonValue[], swap);
        break;
      }
    }
    if (after === "" || (Array.isArray(after) && after.length === 0)) after = undefined;
    const unchanged =
      after === undefined ? before === undefined : before !== undefined && same(before, after);
    if (unchanged) continue;
    if (after === undefined) next.delete(edit.field);
    else next.set(edit.field, after);
    changes.push({ field: edit.field, before: before ?? null, after: after ?? null });
  }
  if (changes.length === 0) return { fields, changes: [], notices };
  return { fields: Object.fromEntries(next), changes, notices };
}

/**
 * A replaced text without the spaces the replacement left at its ends
 * ("Smith (dec.)" without "(dec.)"), which a one-line field refuses (S-1640).
 * An end that had spaces before keeps what it has.
 */
function tidied(before: string, after: string): string {
  if (after === before) return before;
  const start = before === before.trimStart() ? after.trimStart() : after;
  return before === before.trimEnd() ? start.trimEnd() : start;
}

/**
 * A list with `swap` done to each of its texts: one it empties goes, as a
 * field left empty does, and so does one it makes the same as another in the
 * list ("Dickenson" corrected beside "Dickinson"). Values it doesn't change
 * all stay (S-1640).
 */
function replacedList(
  list: readonly JsonValue[],
  swap: (text: string) => string,
): readonly JsonValue[] {
  const texts = new Set<JsonValue>();
  const swapped = list.map((v) => {
    const now = typeof v === "string" ? swap(v) : v;
    if (now === v) texts.add(v);
    return now;
  });
  return swapped.filter((now, i) => {
    if (typeof now !== "string" || now === list[i]) return true;
    if (now === "" || texts.has(now)) return false;
    texts.add(now);
    return true;
  });
}

/** Characters that mean something in a regular expression, escaped in `find`. */
const PATTERN_CHARS = /[.*+?^${}()|[\]\\/]/g;

/**
 * The matcher for a `replace` that ignores case or wants whole words
 * (S-559): `find` escaped, so it is matched as plain text and can't take
 * long to run; `undefined` for the default (exact text, `split`).
 */
function replaceMatcher(edit: {
  readonly find: string;
  readonly matchCase?: boolean;
  readonly wholeWords?: boolean;
}): RegExp | undefined {
  if (edit.matchCase !== false && edit.wholeWords !== true) return undefined;
  const text = edit.find.replace(PATTERN_CHARS, "\\$&");
  const body =
    edit.wholeWords === true ? `(?<![\\p{L}\\p{M}\\p{N}_])${text}(?![\\p{L}\\p{M}\\p{N}_])` : text;
  return new RegExp(body, edit.matchCase === false ? "giu" : "gu");
}
