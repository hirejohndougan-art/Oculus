/**
 * Unfinished wizards (roadmap T-179, D-385): what a guided, one-question-at-
 * a-time wizard has been told so far, saved after every step so the person
 * can stop and pick it up later ("Unfinished wizards").
 *
 * A draft belongs to the person who started it, on one site, and nobody
 * else ever reads it: it may hold staff-only answers (a donor's address)
 * typed before the record exists. What it holds is the admin's: the step
 * reached, the answers as the form keeps them, and the questions answered
 * "not sure". Nothing in a draft is a record: saving the record at the end
 * goes through the ordinary record save, with its checks, permissions,
 * approval step and change log, exactly as the full form does.
 *
 * Checked here: the wizard's key, the draft's label (one line), and the
 * contents' shape and size. The answers themselves are not interpreted on
 * the server; they are checked when the record is saved.
 */
import { type Validated } from "./issues.js";
import { IssueList } from "./plain-data.js";

/** The most unfinished wizards one person keeps on one site. */
export const MAX_OWN_WIZARD_DRAFTS = 100;
export const MAX_WIZARD_LABEL = 200;
/** The most bytes (UTF-8) a draft's contents take as JSON. */
export const MAX_WIZARD_CONTENTS = 200_000;
/** The most questions a draft may hold as answered "not sure". */
export const MAX_WIZARD_NOT_SURE = 500;

/** What a wizard draft holds, beyond its wizard, label and owner. */
export interface WizardDraftContents {
  /** The key of the step the person reached. */
  readonly step: string;
  /** The answers, as the admin's form keeps them. */
  readonly answers: Readonly<Record<string, unknown>>;
  /** The keys of the questions answered "not sure". */
  readonly notSure: readonly string[];
}

const KEY = /^[a-z][a-z0-9_-]{0,79}$/;
const WIZARD = /^[a-z][a-z0-9-]{0,39}$/;
const CONTROL = /\p{Cc}/u;

/** Whether `value` names a wizard: lowercase letters, digits and hyphens, at most 40. */
export function isWizardKey(value: unknown): value is string {
  return typeof value === "string" && WIZARD.test(value);
}

/** The draft's label as kept: one line of 1 to 200 characters, spaces folded; or undefined. */
export function wizardDraftLabel(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (text === "" || text.length > MAX_WIZARD_LABEL || CONTROL.test(text)) return undefined;
  return text;
}

function plainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

// eslint-disable-next-line no-control-regex -- refusing NUL is the point
const NUL_OR_LONE = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/**
 * Whether every string and key in `value` can be kept as PostgreSQL's
 * jsonb keeps text (no NUL, no lone surrogate), at most 64 levels deep.
 */
function storable(value: unknown, depth: number): boolean {
  if (depth > 64) return false;
  if (typeof value === "string") return !NUL_OR_LONE.test(value);
  if (typeof value !== "object" || value === null) return true;
  if (Array.isArray(value)) return value.every((v) => storable(v, depth + 1));
  return Object.entries(value).every(([k, v]) => !NUL_OR_LONE.test(k) && storable(v, depth + 1));
}

/** Checks a draft's contents as sent: `{ step, answers, notSure }`. Never throws. */
export function validateWizardDraftContents(input: unknown): Validated<WizardDraftContents> {
  const issues = new IssueList();
  if (!plainObject(input)) {
    issues.add([], "invalid_contents", "A wizard draft is { step, answers, notSure }.");
    return { ok: false, issues: issues.items };
  }
  for (const key of Object.keys(input)) {
    if (key !== "step" && key !== "answers" && key !== "notSure") {
      issues.add([key], "unknown_property", "Not a property of a wizard draft.");
    }
  }
  const { step, answers, notSure } = input;
  if (typeof step !== "string" || !KEY.test(step)) {
    issues.add(["step"], "invalid_step", "The step is a key of up to 80 lowercase characters.");
  }
  if (!plainObject(answers)) {
    issues.add(["answers"], "invalid_answers", "The answers are an object.");
  }
  if (!Array.isArray(notSure)) {
    issues.add(["notSure"], "not_a_list", "notSure is a list of question keys (or empty).");
  } else if (notSure.length > MAX_WIZARD_NOT_SURE) {
    issues.add(["notSure"], "too_many", "Too many questions answered “not sure”.");
  } else {
    const seen = new Set<string>();
    notSure.forEach((k, i) => {
      if (typeof k !== "string" || !KEY.test(k) || seen.has(k)) {
        issues.add(["notSure", i], "invalid_key", "Each is a question's key, once.");
      } else seen.add(k);
    });
  }
  if (issues.count > 0) return { ok: false, issues: issues.items };
  if (!storable(input, 0)) {
    issues.add(
      [],
      "invalid_text",
      "An answer holds a character that can't be kept (a NUL or half of a pair): remove it.",
    );
    return { ok: false, issues: issues.items };
  }
  let text: string;
  try {
    text = JSON.stringify(input);
  } catch {
    issues.add([], "invalid_contents", "The draft can't be kept as JSON.");
    return { ok: false, issues: issues.items };
  }
  if (new TextEncoder().encode(text).length > MAX_WIZARD_CONTENTS) {
    issues.add([], "too_large", "The draft is too large to keep: use the full form.");
    return { ok: false, issues: issues.items };
  }
  // A fresh copy from the JSON: no prototypes, no shared references.
  const copy = JSON.parse(text) as WizardDraftContents;
  return {
    ok: true,
    value: Object.freeze({
      step: copy.step,
      answers: copy.answers,
      notSure: Object.freeze([...copy.notSure]),
    }),
  };
}
