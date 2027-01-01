/**
 * A donor's filled-in deed form (T-067a, D-150; the brief is T-067 in
 * docs/ROADMAP.md and docs/DEED_TEMPLATES.md): their answers checked
 * against the approved template version they were shown, their drawn or
 * typed signatures, and the digest of exactly what was signed.
 *
 * - `validateDeedAnswers(template, answers)`: answers keyed by block ID.
 *   Only blocks a donor sees may be answered: never a staff-only section,
 *   never the receiving organization's signature, never a block whose
 *   condition the answers don't meet (an answer to a hidden block is
 *   refused, not dropped). Every required block the donor sees must be
 *   answered; an agreement that is required must be ticked. Never throws;
 *   returns a frozen copy.
 * - Signatures are either typed (a name: the accessible way, WCAG 2.1 AA)
 *   or drawn: whole-number points in a box of known size, bounded in
 *   strokes and points, so `signatureSvg` can draw them from numbers alone.
 * - `deedSubmissionDigest`: SHA-256 over a canonical JSON of the template
 *   version as shown, the answers, the consent wording and the time, which
 *   the stored record and its PDF (T-067e) both carry.
 *
 * Nothing here is public: answers hold donors' personal details, and every
 * submission is staff-only (D-150).
 */
import { createHash } from "node:crypto";
import { IssueList, readPlainData, type JsonValue, type ReadLimits } from "./plain-data.js";
import { isPlainObject, type Validated } from "./issues.js";
import type { DeedBlock, DeedTemplate } from "./deed-templates.js";

/** A signature drawn with a finger, stylus or mouse: strokes of [x, y, x, y, …] in a width × height box. */
export interface DrawnSignature {
  readonly kind: "drawn";
  readonly width: number;
  readonly height: number;
  readonly strokes: readonly (readonly number[])[];
}

/** A signature typed as a name (the accessible choice). */
export interface TypedSignature {
  readonly kind: "typed";
  readonly name: string;
}

export type DeedSignature = DrawnSignature | TypedSignature;

/** A donor's answers, by block ID, as checked. */
export type DeedAnswers = Readonly<Record<string, JsonValue>>;

/** Bounds on a drawn signature. */
export const SIGNATURE_LIMITS = Object.freeze({
  minSide: 100,
  maxSide: 2000,
  maxStrokes: 64,
  maxPointsPerStroke: 2000,
  maxPoints: 10_000,
});

/** Limits on one item list's rows and an answer's length when the block sets none. */
export const DEED_ANSWER_LIMITS = Object.freeze({
  maxRows: 200,
  maxCell: 1000,
  maxFiles: 20,
  shortAnswer: 200,
  longAnswer: 5000,
  name: 200,
  address: 1000,
  email: 254,
  phone: 40,
  typedName: 200,
});

/**
 * The public form's abuse limits (D-150), for the page that takes answers
 * (T-067c): no outside service, no tracking, nothing stored from a refused
 * attempt.
 */
export const DEED_FORM_LIMITS = Object.freeze({
  /** The largest request body the form's submit takes. */
  maxBodyBytes: 512 * 1024,
  /** A form sent back sooner than this after it was opened is refused (people take longer). */
  minFillSeconds: 15,
  /** How long an opened form stays valid. */
  maxFillHours: 24,
  /** Submissions from one client address (an IPv6 /64) per hour. */
  perAddressPerHour: 5,
  /** Submissions per site per day; past it, the form says to contact the organization. */
  perSitePerDay: 100,
});

const READ_LIMITS: ReadLimits = {
  maxDepth: 6,
  // Room for several drawn signatures at their limit (20,000 numbers each);
  // the request's size limit (DEED_FORM_LIMITS) is the nearer bound.
  maxValues: 150_000,
  maxStringLength: 10_000,
  maxKeyLength: 40,
  maxTotalChars: 400_000,
};

/** An object's own value for a key: never something inherited (a block may be called anything). */
function own(object: Readonly<Record<string, unknown>>, key: string): unknown {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

/** Blank fillers that Unicode counts as letters or symbols. */
const FILLERS = /[\u3164\u2800\u115f\u1160\uffa0\u{1d159}]/gu;
/** Something a reader can see: a letter, a digit, punctuation or a symbol. */
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;
/**
 * True if a text shows nothing to a reader: only spaces, separators,
 * control and format characters, fillers, or marks with nothing to sit on
 * (a lone variation selector or joiner).
 */
function blank(value: string): boolean {
  return !VISIBLE.test(value.replace(FILLERS, ""));
}

const TEXT_TYPES: ReadonlySet<string> = new Set([
  "shortAnswer",
  "longAnswer",
  "name",
  "address",
  "email",
  "phone",
  "date",
  "singleChoice",
]);
const LIST_TYPES: ReadonlySet<string> = new Set(["multipleChoice", "itemList", "file"]);

/** No answer: nothing, null, or the block's own kind of empty ("" for text, [] for a list). */
function unanswered(block: DeedBlock, value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (value === "" && TEXT_TYPES.has(block.type)) ||
    (Array.isArray(value) && value.length === 0 && LIST_TYPES.has(block.type))
  );
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const EMAIL =
  /^[^\s@"<>()[\],;:]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const PHONE = /^\+?[0-9 ().-]{3,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function refused(code: string, message: string): Validated<never> {
  return { ok: false, issues: [{ path: [], code, message }] };
}

/** The blocks a donor sees for these answers, in order (staff-only sections and the receiving signature left out). */
export function visibleDeedBlocks(
  template: DeedTemplate,
  answers: Readonly<Record<string, unknown>>,
): readonly DeedBlock[] {
  const shown: DeedBlock[] = [];
  const seen = new Set<string>();
  for (const section of template.sections) {
    if (section.staffOnly === true) continue;
    for (const block of section.blocks) {
      if (block.type === "signature" && block.signer === "representative") continue;
      const condition = block.showIf;
      if (condition !== undefined) {
        if (!seen.has(condition.block)) continue;
        const answer = own(answers, condition.block);
        const picked = Array.isArray(answer)
          ? answer.filter((a): a is string => typeof a === "string")
          : typeof answer === "string"
            ? [answer]
            : [];
        const matches =
          "is" in condition
            ? picked.some((p) => condition.is.includes(p))
            : picked.length > 0 && picked.every((p) => !condition.isNot.includes(p));
        if (!matches) continue;
      }
      seen.add(block.id);
      shown.push(block);
    }
  }
  return shown;
}

/**
 * Checks a donor's answers to `template` (already checked by
 * `validateDeedTemplate`, and approved). Returns a frozen copy, or every
 * problem; never throws.
 */
export function validateDeedAnswers(
  template: DeedTemplate,
  input: unknown,
): Validated<DeedAnswers> {
  try {
    const issues = new IssueList(100);
    const data = readPlainData(input, [], READ_LIMITS, issues);
    if (data === undefined) return { ok: false, issues: issues.items };
    if (!isPlainObject(data)) return refused("not_an_object", "Answers are one object, by block.");
    const all = new Map(template.sections.flatMap((s) => s.blocks.map((b) => [b.id, b] as const)));
    const visible = visibleDeedBlocks(template, data);
    const shown = new Set(visible.map((b) => b.id));
    for (const key of Object.keys(data)) {
      if (!all.has(key)) issues.add([key], "unknown_block", "This form has no such question.");
      else if (!shown.has(key)) {
        issues.add(
          [key],
          "hidden_block",
          "This question isn't shown for the answers given, so it can't be answered.",
        );
      }
    }
    for (const block of visible) {
      const value = own(data, block.id);
      if (!answerable(block)) {
        if (value !== undefined) checkAnswer(block, value, [block.id], issues);
        continue;
      }
      if (unanswered(block, value)) {
        if (block.required === true) {
          issues.add([block.id], "required", `"${blockName(block)}" needs an answer.`);
        }
        continue;
      }
      checkAnswer(block, value, [block.id], issues);
    }
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: data };
  } catch {
    return refused("unreadable", "These answers could not be read as plain data.");
  }
}

function answerable(block: DeedBlock): boolean {
  return !["heading", "text", "pageBreak"].includes(block.type);
}

function blockName(block: DeedBlock): string {
  return block.label ?? block.text?.slice(0, 60) ?? block.id;
}

function text(
  value: unknown,
  path: readonly (string | number)[],
  longest: number,
  issues: IssueList,
): string | undefined {
  if (typeof value !== "string" || blank(value) || value.length > longest) {
    issues.add(path, "invalid_text", `This is text of 1 to ${String(longest)} characters.`);
    return undefined;
  }
  return value;
}

function oneLine(
  value: unknown,
  path: readonly (string | number)[],
  longest: number,
  issues: IssueList,
): string | undefined {
  const t = text(value, path, longest, issues);
  if (t !== undefined && /[\r\n\u2028\u2029]/.test(t)) {
    issues.add(path, "invalid_text", "This is one line.");
    return undefined;
  }
  return t;
}

function checkAnswer(
  block: DeedBlock,
  value: unknown,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  switch (block.type) {
    case "heading":
    case "text":
    case "pageBreak":
      issues.add(path, "not_a_question", "This part of the form has no answer.");
      return;
    case "shortAnswer":
      oneLine(value, path, block.maxLength ?? DEED_ANSWER_LIMITS.shortAnswer, issues);
      return;
    case "longAnswer":
      text(value, path, block.maxLength ?? DEED_ANSWER_LIMITS.longAnswer, issues);
      return;
    case "name":
      oneLine(value, path, DEED_ANSWER_LIMITS.name, issues);
      return;
    case "address":
      text(value, path, DEED_ANSWER_LIMITS.address, issues);
      return;
    case "email": {
      if (
        typeof value !== "string" ||
        value.length > DEED_ANSWER_LIMITS.email ||
        !EMAIL.test(value)
      ) {
        issues.add(path, "invalid_email", "This is an email address, like name@example.org.");
      }
      return;
    }
    case "phone": {
      const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
      const us = block.phoneFormat === "us";
      if (
        typeof value !== "string" ||
        value.length > DEED_ANSWER_LIMITS.phone ||
        !PHONE.test(value) ||
        (us
          ? !(
              (digits.length === 10 && !value.trim().startsWith("+")) ||
              (digits.length === 11 && digits.startsWith("1"))
            )
          : digits.length < 5 || digits.length > 15)
      ) {
        issues.add(
          path,
          "invalid_phone",
          us ? "This is a US phone number, with its area code." : "This is a phone number.",
        );
      }
      return;
    }
    case "date": {
      const m = typeof value === "string" ? DATE.exec(value) : null;
      const ok =
        m !== null &&
        (() => {
          const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
          return (
            d.getUTCFullYear() === Number(m[1]) &&
            d.getUTCMonth() === Number(m[2]) - 1 &&
            d.getUTCDate() === Number(m[3])
          );
        })();
      if (!ok) issues.add(path, "invalid_date", "This is a date, written YYYY-MM-DD.");
      return;
    }
    case "singleChoice": {
      if (typeof value !== "string" || !(block.options ?? []).some((o) => o.id === value)) {
        issues.add(path, "not_a_choice", "Pick one of the options.");
      }
      return;
    }
    case "multipleChoice": {
      const ids = new Set((block.options ?? []).map((o) => o.id));
      if (
        !Array.isArray(value) ||
        new Set(value).size !== value.length ||
        !value.every((v) => typeof v === "string" && ids.has(v))
      ) {
        issues.add(path, "not_a_choice", "Pick any of the options, each once.");
      }
      return;
    }
    case "agreement": {
      if (typeof value !== "boolean")
        issues.add(path, "invalid_agreement", "Check the box, or leave it.");
      else if (block.required === true && !value)
        issues.add(path, "required", `"${blockName(block)}" must be agreed to.`);
      return;
    }
    case "itemList": {
      const columns = new Set<string>(block.columns ?? ["description"]);
      if (!Array.isArray(value) || value.length > DEED_ANSWER_LIMITS.maxRows) {
        issues.add(
          path,
          "invalid_rows",
          `A list of up to ${String(DEED_ANSWER_LIMITS.maxRows)} rows.`,
        );
        return;
      }
      value.forEach((row, r) => {
        if (!isPlainObject(row)) {
          issues.add([...path, r], "invalid_rows", "Each row is one object of its columns.");
          return;
        }
        for (const [column, cell] of Object.entries(row)) {
          if (!columns.has(column))
            issues.add([...path, r, column], "unknown_column", "This list has no such column.");
          else if (column === "description")
            text(cell, [...path, r, column], DEED_ANSWER_LIMITS.maxCell, issues);
          else if (typeof cell !== "string" || cell.length > DEED_ANSWER_LIMITS.maxCell) {
            issues.add(
              [...path, r, column],
              "invalid_text",
              `Up to ${String(DEED_ANSWER_LIMITS.maxCell)} characters.`,
            );
          }
        }
        if (!("description" in row))
          issues.add([...path, r, "description"], "required", "Each row needs a description.");
      });
      return;
    }
    case "file": {
      if (
        !Array.isArray(value) ||
        value.length > DEED_ANSWER_LIMITS.maxFiles ||
        new Set(value).size !== value.length ||
        !value.every((v) => typeof v === "string" && UUID.test(v))
      ) {
        issues.add(
          path,
          "invalid_files",
          `Up to ${String(DEED_ANSWER_LIMITS.maxFiles)} uploaded files, each once.`,
        );
      }
      return;
    }
    case "initials":
    case "signature":
      // Initials may always be typed; a signature only where the template offers it.
      checkSignature(value, path, block.type === "initials" || block.allowTyped === true, issues);
      return;
  }
}

/** Checks one signature, drawn or (where allowed) typed; also entry and exit signatures (S-631). */
export function checkSignature(
  value: unknown,
  path: readonly (string | number)[],
  typedAllowed: boolean,
  issues: IssueList,
): void {
  if (!isPlainObject(value)) {
    issues.add(path, "invalid_signature", "A signature is drawn or typed.");
    return;
  }
  if (value.kind === "typed") {
    if (!typedAllowed) {
      issues.add(path, "invalid_signature", "This signature is drawn, not typed.");
      return;
    }
    if (Object.keys(value).sort().join(",") !== "kind,name") {
      issues.add(path, "invalid_signature", 'A typed signature is { kind: "typed", name }.');
      return;
    }
    oneLine(value.name, [...path, "name"], DEED_ANSWER_LIMITS.typedName, issues);
    return;
  }
  if (
    value.kind !== "drawn" ||
    Object.keys(value).sort().join(",") !== "height,kind,strokes,width"
  ) {
    issues.add(
      path,
      "invalid_signature",
      'A drawn signature is { kind: "drawn", width, height, strokes }.',
    );
    return;
  }
  const { width, height, strokes } = value;
  const side = (n: unknown): n is number =>
    typeof n === "number" &&
    Number.isInteger(n) &&
    n >= SIGNATURE_LIMITS.minSide &&
    n <= SIGNATURE_LIMITS.maxSide;
  if (!side(width) || !side(height)) {
    issues.add(
      path,
      "invalid_signature",
      `The drawing's box is ${String(SIGNATURE_LIMITS.minSide)} to ${String(SIGNATURE_LIMITS.maxSide)} wide and high.`,
    );
    return;
  }
  if (
    !Array.isArray(strokes) ||
    strokes.length === 0 ||
    strokes.length > SIGNATURE_LIMITS.maxStrokes
  ) {
    issues.add(
      path,
      "invalid_signature",
      `A drawn signature has 1 to ${String(SIGNATURE_LIMITS.maxStrokes)} strokes.`,
    );
    return;
  }
  let points = 0;
  let moved = false;
  for (const stroke of strokes) {
    if (
      !Array.isArray(stroke) ||
      stroke.length < 2 ||
      stroke.length % 2 !== 0 ||
      stroke.length / 2 > SIGNATURE_LIMITS.maxPointsPerStroke
    ) {
      issues.add(path, "invalid_signature", "Each stroke is a list of x, y pairs.");
      return;
    }
    for (let i = 0; i < stroke.length; i += 2) {
      const x: unknown = stroke[i];
      const y: unknown = stroke[i + 1];
      if (
        typeof x !== "number" ||
        typeof y !== "number" ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        x < 0 ||
        y < 0 ||
        x > width ||
        y > height
      ) {
        issues.add(
          path,
          "invalid_signature",
          "Each point is a whole number inside the drawing's box.",
        );
        return;
      }
    }
    points += stroke.length / 2;
    for (let i = 2; i < stroke.length && !moved; i += 2) {
      moved = stroke[i] !== stroke[0] || stroke[i + 1] !== stroke[1];
    }
  }
  if (points > SIGNATURE_LIMITS.maxPoints) {
    issues.add(
      path,
      "invalid_signature",
      `A drawn signature has at most ${String(SIGNATURE_LIMITS.maxPoints)} points.`,
    );
  } else if (!moved) {
    // Taps alone, or a stroke that never leaves its first point, are no signature.
    issues.add(path, "empty_signature", "Draw your signature, or type your name instead.");
  }
}

/**
 * A drawn signature as an SVG document, built from its numbers alone (the
 * only text in it is fixed by this function), for the record, the staff
 * screen and the PDF.
 */
export function signatureSvg(signature: DrawnSignature): string {
  const d = signature.strokes
    .map((stroke) => {
      const parts: string[] = [];
      for (let i = 0; i < stroke.length; i += 2) {
        parts.push(
          `${i === 0 ? "M" : "L"}${String(Math.trunc(stroke[i] ?? 0))} ${String(Math.trunc(stroke[i + 1] ?? 0))}`,
        );
      }
      return parts.join(" ");
    })
    .join(" ");
  const w = String(Math.trunc(signature.width));
  const h = String(Math.trunc(signature.height));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><path d="${d}" fill="none" stroke="#111111" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/**
 * JSON with object keys sorted at every level: the same text for the same
 * data, and never the same text for different data. Anything JSON can't
 * hold as it is (a Date, a Map, a hole or `undefined` in a list, a number
 * that isn't finite, a BigInt, a function) is a RangeError, not a quiet
 * `{}` or `null`; an object's `undefined` properties are left out, as JSON
 * leaves them.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (let i = 0; i < value.length; i += 1) {
      if (!Object.hasOwn(value, i) || value[i] === undefined) throw new RangeError("not JSON");
      items.push(canonicalJson(value[i]));
    }
    return `[${items.join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) throw new RangeError("not JSON");
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  if (typeof value === "string" || typeof value === "boolean" || value === null)
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  throw new RangeError("not JSON");
}

/** What a signed submission's digest covers. */
export interface SignedDeedContent {
  readonly organizationId: string;
  readonly templateId: string;
  readonly templateVersion: number;
  /** The approved version's definition, as shown to the donor. */
  readonly template: DeedTemplate;
  /** The merge fields as filled in when shown (`{{organization.name}}` and the like). */
  readonly merged: Readonly<Record<string, string>>;
  readonly answers: DeedAnswers;
  /** The electronic-signature consent wording the donor agreed to, as shown. */
  readonly consentText: string;
  /** When the server received it (ISO 8601, UTC). */
  readonly signedAt: string;
}

/** SHA-256 (hex) over the canonical JSON of what was signed (D-150). */
export function deedSubmissionDigest(content: SignedDeedContent): string {
  return createHash("sha256")
    .update(canonicalJson({ ...content, v: 1 }), "utf8")
    .digest("hex");
}
