/**
 * Forms on a site's pages, and what visitors send through them (T-088h1,
 * D-173). Pure: the page document holds a `form` block (site-pages.ts), the
 * public host draws and takes it (T-088h2), the service stores what is sent
 * in staff-only Public submissions (T-088h1), and the admin shows them
 * (T-088h3).
 *
 * - **Three kinds, fixed fields.** A form is a contact form, a research
 *   request or a donation offer (`FORM_KINDS`); each kind's fields are fixed
 *   here (`FORM_FIELDS`): what a person sees, what is required, how long it
 *   may be. A site chooses the kind and an optional introduction, never the
 *   fields: no form builder, so no field can ask for what an archive
 *   shouldn't collect (D-173).
 * - **Answers** (`validateFormAnswers`) are an object of field keys to
 *   text: only the kind's fields, each required one present, empty ones
 *   left out; NFC, trimmed; one-line fields without line breaks; longer
 *   fields keep line breaks (as `\n`) but no other control characters, no
 *   direction overrides and no broken surrogate halves; characters no one
 *   sees or typed on purpose (a soft hyphen from a web page, the marks a
 *   phone puts around a number) are taken out, never refused, and the
 *   joiners emoji and several scripts need are kept (S-1744); an email address in a
 *   plain `local@domain.tld` shape; a phone number of digits, spaces and
 *   `+ ( ) - .`. Never markup: drawn as text wherever shown.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const FORM_KINDS = Object.freeze(["contact", "research_request", "donation_offer"] as const);
export type FormKind = (typeof FORM_KINDS)[number];

/** How a field is checked (and drawn: `line` and `email` and `phone` one line, `paragraphs` a text area). */
export type FormFieldType = "line" | "email" | "phone" | "paragraphs";

export interface FormField {
  readonly key: string;
  readonly label: string;
  readonly type: FormFieldType;
  readonly required: boolean;
  /** The most characters (code points). */
  readonly max: number;
  /** A hint shown under the field. */
  readonly help?: string;
}

/** The longest introduction a form block may have. */
export const MAX_FORM_INTRO = 1000;
/** The most a whole submission may hold, in characters. */
export const MAX_FORM_ANSWERS_CHARS = 16_000;

const NAME: FormField = Object.freeze({
  key: "name",
  label: "Your name",
  type: "line",
  required: true,
  max: 200,
});
const EMAIL: FormField = Object.freeze({
  key: "email",
  label: "Your email address",
  type: "email",
  required: true,
  max: 254,
  help: "We use it only to reply to you.",
});
const PHONE: FormField = Object.freeze({
  key: "phone",
  label: "Your phone number (optional)",
  type: "phone",
  required: false,
  max: 40,
});

/** Each kind's fields, in the order they are shown. */
export const FORM_FIELDS: Readonly<Record<FormKind, readonly FormField[]>> = Object.freeze({
  contact: Object.freeze([
    NAME,
    EMAIL,
    PHONE,
    Object.freeze({
      key: "message",
      label: "Your message",
      type: "paragraphs",
      required: true,
      max: 5000,
    } as const),
  ]),
  research_request: Object.freeze([
    NAME,
    EMAIL,
    PHONE,
    Object.freeze({
      key: "topic",
      label: "What you are researching",
      type: "line",
      required: true,
      max: 300,
    } as const),
    Object.freeze({
      key: "details",
      label: "What you would like to know or see",
      type: "paragraphs",
      required: true,
      max: 5000,
    } as const),
    Object.freeze({
      key: "records",
      label: "Records or collections you already know of (optional)",
      type: "paragraphs",
      required: false,
      max: 2000,
    } as const),
  ]),
  donation_offer: Object.freeze([
    NAME,
    EMAIL,
    PHONE,
    Object.freeze({
      key: "items",
      label: "What you would like to offer",
      type: "paragraphs",
      required: true,
      max: 5000,
      help: "Describe the items. Please don't send or bring anything until we reply.",
    } as const),
    Object.freeze({
      key: "history",
      label: "How you came to have them (optional)",
      type: "paragraphs",
      required: false,
      max: 5000,
    } as const),
  ]),
});

/** The names people see for each kind. */
export const FORM_KIND_LABELS: Readonly<Record<FormKind, string>> = Object.freeze({
  contact: "Contact form",
  research_request: "Research request",
  donation_offer: "Donation offer",
});

export function isFormKind(value: unknown): value is FormKind {
  return typeof value === "string" && (FORM_KINDS as readonly string[]).includes(value);
}

/** What a visitor sent: field keys to text, empty fields left out. */
export type FormAnswers = Readonly<Record<string, string>>;

// Control and format characters (C0, DEL, C1, direction overrides) and the
// Unicode line and paragraph separators, but not the joiners and tags emoji
// and several scripts are written with (as core's `textProblem`); a line
// break and a tab are handled first where a field allows them.
const BAD = /(?!\u200c|\u200d|[\u{e0020}-\u{e007f}])[\p{Cc}\p{Cf}\u2028\u2029]/u;
// Invisible, harmless and never typed on purpose: they come with pasted and
// autofilled text, and the visitor could not find what was refused (S-1744).
const UNSEEN = /[\u00ad\u061c\u200b\u200e\u200f\u2060\ufeff]/gu;
const EMAIL_SHAPE =
  /^[^\s@"<>()[\]\\,;:]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const PHONE_SHAPE = /^\+?[0-9 ().-]{4,40}$/;

function wellFormed(text: string): boolean {
  // A lone surrogate half can't be encoded (String.prototype.isWellFormed, ES2024).
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return false;
  }
  return true;
}

/** One field's text as kept, or why not (`undefined` text for an empty, optional field). */
function checkField(
  field: FormField,
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): string | undefined {
  if (typeof value !== "string") {
    issues.push(issue(path, "not_text", `"${field.label}" is text.`));
    return undefined;
  }
  if (!wellFormed(value)) {
    issues.push(issue(path, "invalid_text", `"${field.label}" has characters that can't be kept.`));
    return undefined;
  }
  // An address or a number has no invisible characters at all: a phone's own
  // contacts put direction marks around a number.
  const seen = value.replace(
    field.type === "email" || field.type === "phone" ? /\p{Cf}/gu : UNSEEN,
    "",
  );
  let text = seen.normalize("NFC").replace(/\r\n?/g, "\n");
  if (field.type === "paragraphs") {
    text = text
      .split("\n")
      .map((line) => line.replace(/[ \t]+$/u, ""))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  } else {
    text = text.trim();
    if (text.includes("\n")) {
      issues.push(issue(path, "invalid_text", `"${field.label}" is one line.`));
      return undefined;
    }
  }
  const tabsAllowed = field.type === "paragraphs" ? text.replace(/[\n\t]/g, " ") : text;
  if (BAD.test(tabsAllowed)) {
    issues.push(issue(path, "invalid_text", `"${field.label}" has characters that can't be kept.`));
    return undefined;
  }
  if (text === "") {
    if (field.required) issues.push(issue(path, "required", `Please fill in "${field.label}".`));
    return undefined;
  }
  if (Array.from(text).length > field.max) {
    issues.push(
      issue(path, "too_long", `"${field.label}" is at most ${String(field.max)} characters.`),
    );
    return undefined;
  }
  if (field.type === "email" && !EMAIL_SHAPE.test(text)) {
    issues.push(issue(path, "invalid_email", "That doesn't look like an email address."));
    return undefined;
  }
  if (field.type === "phone" && !PHONE_SHAPE.test(text)) {
    issues.push(
      issue(
        path,
        "invalid_phone",
        "A phone number is digits, with spaces or + ( ) - . if you like.",
      ),
    );
    return undefined;
  }
  return text;
}

/**
 * Checks what a visitor sent through a form of `kind` (untrusted) and
 * returns the answers to keep (a frozen object, empty optional fields left
 * out), or every problem by field. Never throws.
 */
export function validateFormAnswers(kind: unknown, input: unknown): Validated<FormAnswers> {
  try {
    if (!isFormKind(kind)) {
      return { ok: false, issues: [issue(["kind"], "unknown_form", "There is no such form.")] };
    }
    if (!isPlainObject(input)) {
      return { ok: false, issues: [issue([], "not_an_object", "A form's answers are an object.")] };
    }
    const fields = FORM_FIELDS[kind];
    const issues: Issue[] = [];
    let total = 0;
    for (const key of Object.keys(input)) {
      if (!fields.some((f) => f.key === key)) {
        issues.push(issue([key.slice(0, 40)], "unknown_field", "This form has no such field."));
      }
      const value: unknown = input[key];
      if (typeof value === "string") total += value.length;
    }
    if (total > MAX_FORM_ANSWERS_CHARS) {
      return { ok: false, issues: [issue([], "too_long", "This is more than a form can take.")] };
    }
    const out: Record<string, string> = {};
    for (const field of fields) {
      const value: unknown = Object.hasOwn(input, field.key) ? input[field.key] : "";
      const text = checkField(field, value, [field.key], issues);
      if (text !== undefined) out[field.key] = text;
    }
    if (issues.length > 0) return { ok: false, issues };
    return { ok: true, value: Object.freeze(out) };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "These answers could not be read.")] };
  }
}
