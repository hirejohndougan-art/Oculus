/**
 * Validation results.
 *
 * Validators never throw on bad input and never "fix" it silently. They
 * return every problem they find, each with the path to the bad value, a
 * stable code that software can check, and a plain-English message for the
 * person who has to fix it.
 */

/** One problem found while validating. */
export interface Issue {
  /** Where the problem is, e.g. `["fields", "date"]`. Empty for the whole value. */
  readonly path: readonly (string | number)[];
  /** A stable, machine-readable code such as `"required"` or `"too_long"`. */
  readonly code: string;
  /** A plain-English explanation. */
  readonly message: string;
}

/** The result of validating untrusted input. */
export type Validated<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly Issue[] };

export function issue(path: readonly (string | number)[], code: string, message: string): Issue {
  return { path, code, message };
}

/** True for a plain object (`{}`), not an array, null, class instance or function. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Text safety helpers (T-180): here, with no Node imports, so the admin can reach them
// through "@oculus/core/edtf-text" without pulling node:util into the browser.
// Characters never allowed in stored text: C0 controls other than tab, line
// feed and carriage return; DEL; C1 controls; direction marks, overrides and
// isolates, which can make text display differently from what it says;
// invisible zero-width space, word joiner and byte-order mark; and the
// non-characters U+FFFE and U+FFFF. Zero-width joiner and non-joiner (U+200C,
// U+200D) are allowed: several scripts and emoji need them.
const BAD_TEXT =
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff\ufffe\uffff]/;
/** A high surrogate not followed by a low one, or a low one not after a high one. */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/**
 * `text` without the characters `textProblem` refuses. For importers that
 * report what they removed; validators never call this.
 */
export function withoutBadText(text: string): string {
  return text
    .replace(new RegExp(BAD_TEXT.source, "g"), "")
    .replace(new RegExp(LONE_SURROGATE.source, "g"), "");
}

/** Why a piece of text can't be stored, or undefined if it's fine. */
export function textProblem(text: string): string | undefined {
  if (BAD_TEXT.test(text)) return "contains invisible control or direction-changing characters";
  if (LONE_SURROGATE.test(text)) return "contains a broken character (a lone surrogate)";
  return undefined;
}

/** Characters JSON.stringify leaves as-is that could still hide or reorder text in a message. */
const UNSAFE_IN_MESSAGE =
  /[\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\ufffe\uffff]/g;

/** `String(value)`, or what kind of thing it is when it can't be text (`{"toString": 1}`). */
function asText(value: unknown): string {
  try {
    return String(value);
  } catch {
    return Array.isArray(value) ? "a list" : "a group";
  }
}

/**
 * Show a key or value in a message: quoted, shortened, and with every control,
 * invisible or direction-changing character written as an escape like \u202e.
 * Accepts anything, so a bad stored value can't make reporting throw.
 */
export function shown(value: unknown, max = 60): string {
  const text = typeof value === "string" ? value : asText(value);
  const short = text.length > max ? `${text.slice(0, max)}…` : text;
  return JSON.stringify(short).replace(
    UNSAFE_IN_MESSAGE,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}
