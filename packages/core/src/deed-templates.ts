/**
 * Deed of gift templates (T-069a, D-139; the brief is docs/DEED_TEMPLATES.md).
 *
 * A deed template is data: one JSON document of sections and blocks, every
 * block of a type from a closed list, with fixed wording that may name
 * known merge fields (`{{donor.name}}`), simple conditions on earlier
 * answers, and an optional link from an answer to the accession field it
 * fills. Nothing in it runs: the donor's form (T-067), the builder (T-069e)
 * and the printed PDF (T-069g) render it, escaping every text as text.
 *
 * Two checks:
 * - `validateDeedTemplate`: the shape, for every save of a draft: closed
 *   lists, unique block and option IDs, merge fields Oculus knows (staff-only
 *   ones only in staff-only sections), conditions on an earlier choice
 *   block's own options, each accession field linked from one block of a
 *   type that can fill it, `https` links only, and size limits.
 * - `deedApprovalProblems`: what else must hold before a template can be
 *   approved and sent to donors: a donor-side and a receiving-organization
 *   signature block, the typed-signature choice on every signature block,
 *   the electronic-signature consent agreement before the first signature
 *   (unless paper only), and
 *   every required block reachable.
 *
 * Accessibility (WCAG 2.1 AA, DEED_TEMPLATES.md §1) that the model can
 * hold is held by the shape: every answer block has a label, and a
 * signature block can't be drawn-only once approved. Contrast and the rest
 * are the rendering's (T-067, the site's theme, D-132).
 */
import { IssueList, readPlainData, type ReadLimits } from "./plain-data.js";
import { isPlainObject, type Issue, type Validated } from "./issues.js";

export const DEED_TEMPLATE_FORMAT = "oculus-deed-template";
export const DEED_TEMPLATE_FORMAT_VERSION = 1;

/** The merge fields a template's wording may name (DEED_TEMPLATES.md §1). */
export const DEED_MERGE_FIELDS = [
  "organization.name",
  "organization.address",
  "organization.email",
  "organization.phone",
  "site.name",
  "donor.name",
  "donor.address",
  "donor.email",
  "donor.phone",
  "gift.date",
  "gift.description",
  "accession.number",
  "representative.name",
  "representative.title",
  "today",
] as const;
export type DeedMergeField = (typeof DEED_MERGE_FIELDS)[number];

/** Merge fields only staff-only sections may show. */
export const STAFF_ONLY_MERGE_FIELDS: ReadonlySet<string> = new Set(["accession.number"]);

/** Who signs a signature block. */
export const DEED_SIGNERS = [
  "donor",
  "secondDonor",
  "executor",
  "officer",
  "interviewer",
  "representative",
] as const;
export type DeedSigner = (typeof DEED_SIGNERS)[number];
/** Signers who give: a template needs one of these before approval. */
export const GIVING_SIGNERS: ReadonlySet<string> = new Set([
  "donor",
  "executor",
  "officer",
  "interviewer",
]);

/** The item list's columns; `description` is always one of them. */
export const DEED_ITEM_COLUMNS = [
  "description",
  "format",
  "quantity",
  "date",
  "dateRange",
  "condition",
  "creator",
  "notes",
] as const;

/** The block types (DEED_TEMPLATES.md §1, "Building blocks"). */
export const DEED_BLOCK_TYPES = [
  "heading",
  "text",
  "shortAnswer",
  "longAnswer",
  "name",
  "email",
  "phone",
  "address",
  "date",
  "singleChoice",
  "multipleChoice",
  "agreement",
  "itemList",
  "file",
  "initials",
  "signature",
  "pageBreak",
] as const;
export type DeedBlockType = (typeof DEED_BLOCK_TYPES)[number];

/** The shared clauses (DEED_TEMPLATES.md §2) a block may say it is, so checks can find them. */
export const DEED_CLAUSES = [
  "electronic-signature-consent",
  "ownership",
  "appraisal-and-taxes",
  "restrictions",
  "items-we-dont-keep",
  "use-digitization-display",
  "if-the-organization-closes",
  "later-additions",
  "binding-on-heirs",
  "acceptance",
] as const;

/**
 * The accession fields an answer can fill (T-067 fills them, waiting for
 * staff review), and the block types that may fill each. One block each.
 */
export const DEED_LINK_TARGETS: Readonly<Record<string, readonly DeedBlockType[]>> = Object.freeze({
  "donor.name": ["name"],
  "donor.address": ["address"],
  "donor.email": ["email"],
  "donor.phone": ["phone"],
  "accession.materials": ["itemList", "longAnswer"],
  "accession.restriction": ["singleChoice"],
  "accession.closedUntil": ["date"],
  "accession.rights": ["singleChoice"],
  "accession.disposal": ["singleChoice", "longAnswer"],
});

/** Blocks that take an answer, and so need a label. */
const ANSWER_TYPES: ReadonlySet<DeedBlockType> = new Set([
  "shortAnswer",
  "longAnswer",
  "name",
  "email",
  "phone",
  "address",
  "date",
  "singleChoice",
  "multipleChoice",
  "itemList",
  "file",
  "initials",
]);
const CHOICE_TYPES: ReadonlySet<DeedBlockType> = new Set(["singleChoice", "multipleChoice"]);

/** Show a block only when an earlier choice's answer is (or isn't) one of these options. */
export type DeedCondition =
  | { readonly block: string; readonly is: readonly string[] }
  | { readonly block: string; readonly isNot: readonly string[] };

export interface DeedOption {
  readonly id: string;
  readonly label: string;
}

/** One block. Which properties it has depends on its type (checked by `validateDeedTemplate`). */
export interface DeedBlock {
  readonly id: string;
  readonly type: DeedBlockType;
  readonly text?: string;
  readonly label?: string;
  readonly required?: boolean;
  readonly maxLength?: number;
  readonly phoneFormat?: "us" | "international";
  readonly addressFormat?: "us" | "free";
  readonly today?: boolean;
  readonly options?: readonly DeedOption[];
  readonly columns?: readonly (typeof DEED_ITEM_COLUMNS)[number][];
  readonly signer?: DeedSigner;
  readonly allowTyped?: boolean;
  readonly clause?: (typeof DEED_CLAUSES)[number];
  readonly showIf?: DeedCondition;
  readonly linkTo?: string;
}

export interface DeedSection {
  readonly id: string;
  readonly title: string;
  /** Filled in by staff, never shown to the donor. */
  readonly staffOnly?: boolean;
  readonly blocks: readonly DeedBlock[];
}

export interface DeedTemplate {
  readonly format: typeof DEED_TEMPLATE_FORMAT;
  readonly formatVersion: typeof DEED_TEMPLATE_FORMAT_VERSION;
  readonly title: string;
  /** The form's language, as a language tag (`en`, `es`, `es-MX`). */
  readonly language: string;
  /** For paper only: no electronic-signature consent needed. */
  readonly paperOnly?: boolean;
  readonly sections: readonly DeedSection[];
}

export const MAX_DEED_SECTIONS = 30;
export const MAX_DEED_BLOCKS = 300;
export const MAX_DEED_TEXT_LENGTH = 10_000;
export const MAX_DEED_OPTIONS = 20;

const READ_LIMITS: ReadLimits = {
  maxDepth: 8,
  maxValues: 30_000,
  maxStringLength: MAX_DEED_TEXT_LENGTH,
  maxKeyLength: 40,
  maxTotalChars: 400_000,
};

const ID = /^[a-z][a-z0-9-]{0,39}$/;
// A language, then optionally a script (`zh-Hans`), then a region (`es-MX`, `es-419`).
const LANGUAGE = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$/;
// One quantifier between the braces, so a long "{{   " with no end costs one
// pass, not three nested ones; the name is trimmed afterwards.
const MERGE = /\{\{([^{}]*)\}\}/g;
// The one way to write a link: [words](address), the words on one line with
// no brackets of their own (so a run of "[" costs one pass, too).
const LINK = /\[([^[\]\n]*)\]\(([^)\s]*)\)/g;
// What a link's address may be made of, as written: https, and nothing that
// could end an attribute, start a tag or be filled in later by a merge field.
const LINK_URL = /^https:\/\/[^\s"'<>`{}\\\p{Cc}\p{Cf}\p{Z}]+$/u;

const BLOCK_KEYS: Readonly<Record<DeedBlockType, readonly string[]>> = {
  heading: ["text"],
  text: ["text", "clause"],
  shortAnswer: ["label", "required", "maxLength"],
  longAnswer: ["label", "required", "maxLength"],
  name: ["label", "required"],
  email: ["label", "required"],
  phone: ["label", "required", "phoneFormat"],
  address: ["label", "required", "addressFormat"],
  date: ["label", "required", "today"],
  singleChoice: ["label", "required", "options", "clause"],
  multipleChoice: ["label", "required", "options"],
  agreement: ["text", "required", "clause"],
  itemList: ["label", "required", "columns"],
  file: ["label", "required"],
  initials: ["label", "required"],
  signature: ["label", "signer", "required", "allowTyped", "clause"],
  pageBreak: [],
};
const COMMON_KEYS = ["id", "type", "showIf", "linkTo"];

/** The merge fields named in a text, in order, as written. */
export function mergeFieldsIn(text: string): string[] {
  return [...text.matchAll(MERGE)].map((m) => (m[1] ?? "").trim());
}

/** A link in fixed wording: where it is in the text, its words and its address. */
export interface DeedWordingLink {
  readonly index: number;
  readonly length: number;
  readonly text: string;
  readonly url: string;
}

/**
 * The links written in a text, in order: `[words](address)` and nothing
 * else. Renderers (T-067, T-069e, T-069g) find links with this, so what they
 * turn into a link is exactly what `validateDeedTemplate` checked; everything
 * else in the wording is text. The address is as written: escape it.
 */
export function linksIn(text: string): DeedWordingLink[] {
  return [...text.matchAll(LINK)].map((m) => ({
    index: m.index,
    length: m[0].length,
    text: m[1] ?? "",
    url: m[2] ?? "",
  }));
}

/** A merge field's name for a message: shortened, so a message can't carry a page of someone's text. */
function shown(field: string): string {
  return field.length > 60 ? `${field.slice(0, 60)}…` : field;
}

function refused(
  path: readonly (string | number)[],
  code: string,
  message: string,
): Validated<never> {
  return { ok: false, issues: [{ path, code, message }] };
}

/** Checks a deed template's shape (any draft); never throws. Returns a frozen copy. */
export function validateDeedTemplate(input: unknown): Validated<DeedTemplate> {
  try {
    return check(input);
  } catch {
    return refused([], "unreadable", "This deed template could not be read as plain data.");
  }
}

function check(input: unknown): Validated<DeedTemplate> {
  const issues = new IssueList(200);
  const data = readPlainData(input, [], READ_LIMITS, issues);
  if (data === undefined) return { ok: false, issues: issues.items };
  if (!isPlainObject(data))
    return refused([], "not_an_object", "A deed template is one JSON object.");
  if (data.format !== DEED_TEMPLATE_FORMAT) {
    return refused(
      ["format"],
      "not_a_deed_template",
      `A deed template says "format": "${DEED_TEMPLATE_FORMAT}".`,
    );
  }
  if (typeof data.formatVersion === "number" && data.formatVersion > DEED_TEMPLATE_FORMAT_VERSION) {
    return refused(["formatVersion"], "newer_format", "This deed template is for a newer Oculus.");
  }
  if (data.formatVersion !== DEED_TEMPLATE_FORMAT_VERSION) {
    return refused(
      ["formatVersion"],
      "invalid_format_version",
      `"formatVersion" must be ${String(DEED_TEMPLATE_FORMAT_VERSION)}.`,
    );
  }
  unknownKeys(
    data,
    ["format", "formatVersion", "title", "language", "paperOnly", "sections"],
    [],
    issues,
  );
  plainLine(data.title, ["title"], 120, false, issues);
  if (typeof data.language !== "string" || !LANGUAGE.test(data.language)) {
    issues.add(
      ["language"],
      "invalid_language",
      '"language" is a language tag such as "en" or "es".',
    );
  }
  if (data.paperOnly !== undefined && typeof data.paperOnly !== "boolean") {
    issues.add(["paperOnly"], "invalid_flag", '"paperOnly" is true or false.');
  }
  const sections = data.sections;
  if (!Array.isArray(sections) || sections.length === 0 || sections.length > MAX_DEED_SECTIONS) {
    issues.add(
      ["sections"],
      "invalid_sections",
      `A template has 1 to ${String(MAX_DEED_SECTIONS)} sections.`,
    );
    return { ok: false, issues: issues.items };
  }

  const ids = new Set<string>();
  /** Choice blocks seen so far: their options, and whether they are staff-only. */
  const choices = new Map<string, { options: Set<string>; staffOnly: boolean }>();
  const linked = new Map<string, string>();
  let blockCount = 0;
  sections.forEach((section: unknown, s: number) => {
    const at = ["sections", s];
    if (!isPlainObject(section)) {
      issues.add(at, "not_an_object", "A section is { id, title, staffOnly?, blocks }.");
      return;
    }
    unknownKeys(section, ["id", "title", "staffOnly", "blocks"], at, issues);
    uniqueId(section.id, [...at, "id"], ids, issues);
    if (section.staffOnly !== undefined && typeof section.staffOnly !== "boolean") {
      issues.add([...at, "staffOnly"], "invalid_flag", '"staffOnly" is true or false.');
    }
    const staffOnly = section.staffOnly === true;
    plainLine(section.title, [...at, "title"], 120, staffOnly, issues);
    const blocks = section.blocks;
    if (!Array.isArray(blocks)) {
      issues.add([...at, "blocks"], "invalid_blocks", "A section's blocks are a list.");
      return;
    }
    blocks.forEach((block: unknown, b: number) => {
      blockCount += 1;
      const path = [...at, "blocks", b];
      if (!isPlainObject(block)) {
        issues.add(path, "not_an_object", "A block is an object with an id and a type.");
        return;
      }
      checkBlock(block, path, staffOnly, { ids, choices, linked }, issues);
    });
  });
  if (blockCount > MAX_DEED_BLOCKS) {
    issues.add(
      ["sections"],
      "too_many_blocks",
      `A template has at most ${String(MAX_DEED_BLOCKS)} blocks.`,
    );
  }
  if (issues.count > 0) return { ok: false, issues: issues.items };
  return { ok: true, value: data as unknown as DeedTemplate };
}

function checkBlock(
  block: Readonly<Record<string, unknown>>,
  path: readonly (string | number)[],
  staffOnly: boolean,
  seen: {
    ids: Set<string>;
    choices: Map<string, { options: Set<string>; staffOnly: boolean }>;
    linked: Map<string, string>;
  },
  issues: IssueList,
): void {
  const type = block.type;
  if (typeof type !== "string" || !(DEED_BLOCK_TYPES as readonly string[]).includes(type)) {
    issues.add(
      [...path, "type"],
      "invalid_type",
      `"type" is one of: ${DEED_BLOCK_TYPES.join(", ")}.`,
    );
    return;
  }
  const kind = type as DeedBlockType;
  unknownKeys(block, [...COMMON_KEYS, ...BLOCK_KEYS[kind]], path, issues);
  const id = uniqueId(block.id, [...path, "id"], seen.ids, issues);

  // The condition first: it may only look back, at a choice the donor sees
  // (or, in a staff-only section, at any choice).
  if (block.showIf !== undefined)
    checkCondition(block.showIf, [...path, "showIf"], staffOnly, seen.choices, issues);

  if (BLOCK_KEYS[kind].includes("text")) {
    wording(
      block.text,
      [...path, "text"],
      kind === "heading" ? 200 : MAX_DEED_TEXT_LENGTH,
      staffOnly,
      issues,
    );
  }
  if (ANSWER_TYPES.has(kind) || kind === "signature") {
    plainLine(block.label, [...path, "label"], 200, staffOnly, issues);
  }
  if (
    BLOCK_KEYS[kind].includes("required") &&
    block.required !== undefined &&
    typeof block.required !== "boolean"
  ) {
    issues.add([...path, "required"], "invalid_flag", '"required" is true or false.');
  }
  if (block.maxLength !== undefined) {
    const most = kind === "shortAnswer" ? 2_000 : 10_000;
    if (
      typeof block.maxLength !== "number" ||
      !Number.isInteger(block.maxLength) ||
      block.maxLength < 1 ||
      block.maxLength > most
    ) {
      issues.add(
        [...path, "maxLength"],
        "out_of_range",
        `"maxLength" is a whole number from 1 to ${String(most)}.`,
      );
    }
  }
  if (block.phoneFormat !== undefined)
    oneOf(block.phoneFormat, ["us", "international"], [...path, "phoneFormat"], issues);
  if (block.addressFormat !== undefined)
    oneOf(block.addressFormat, ["us", "free"], [...path, "addressFormat"], issues);
  if (block.today !== undefined && typeof block.today !== "boolean") {
    issues.add([...path, "today"], "invalid_flag", '"today" is true or false.');
  }
  if (block.allowTyped !== undefined && typeof block.allowTyped !== "boolean") {
    issues.add([...path, "allowTyped"], "invalid_flag", '"allowTyped" is true or false.');
  }
  if (block.clause !== undefined) oneOf(block.clause, DEED_CLAUSES, [...path, "clause"], issues);
  if (kind === "signature") oneOf(block.signer, DEED_SIGNERS, [...path, "signer"], issues);
  if (kind === "itemList") {
    const columns = block.columns;
    if (
      !Array.isArray(columns) ||
      !columns.includes("description") ||
      new Set(columns).size !== columns.length ||
      !columns.every((c) => (DEED_ITEM_COLUMNS as readonly unknown[]).includes(c))
    ) {
      issues.add(
        [...path, "columns"],
        "invalid_columns",
        `An item list's columns are some of ${DEED_ITEM_COLUMNS.join(", ")}, each once, "description" always among them.`,
      );
    }
  }
  if (CHOICE_TYPES.has(kind)) {
    const options = block.options;
    const optionIds = new Set<string>();
    if (!Array.isArray(options) || options.length < 2 || options.length > MAX_DEED_OPTIONS) {
      issues.add(
        [...path, "options"],
        "invalid_options",
        `A choice has 2 to ${String(MAX_DEED_OPTIONS)} options.`,
      );
    } else {
      options.forEach((option: unknown, o: number) => {
        const at = [...path, "options", o];
        if (!isPlainObject(option)) {
          issues.add(at, "not_an_object", "An option is { id, label }.");
          return;
        }
        unknownKeys(option, ["id", "label"], at, issues);
        if (typeof option.id !== "string" || !ID.test(option.id) || optionIds.has(option.id)) {
          issues.add(
            [...at, "id"],
            "invalid_id",
            "An option's id is unique in its block: lowercase letters, digits and dashes.",
          );
        } else {
          optionIds.add(option.id);
        }
        wording(option.label, [...at, "label"], 1_000, staffOnly, issues);
      });
    }
    if (id !== undefined) seen.choices.set(id, { options: optionIds, staffOnly });
  }
  if (block.linkTo !== undefined) {
    const target = typeof block.linkTo === "string" ? block.linkTo : "";
    const types = Object.hasOwn(DEED_LINK_TARGETS, target) ? DEED_LINK_TARGETS[target] : undefined;
    if (types === undefined) {
      issues.add(
        [...path, "linkTo"],
        "invalid_link",
        `"linkTo" is one of: ${Object.keys(DEED_LINK_TARGETS).join(", ")}.`,
      );
    } else if (!types.includes(kind)) {
      issues.add(
        [...path, "linkTo"],
        "invalid_link",
        `A ${kind} block can't fill ${target}; a ${types.join(" or ")} block can.`,
      );
    } else if (seen.linked.has(target)) {
      issues.add(
        [...path, "linkTo"],
        "linked_twice",
        `${target} is filled by block "${seen.linked.get(target) ?? ""}" already.`,
      );
    } else {
      seen.linked.set(target, id ?? "");
    }
  }
}

function checkCondition(
  value: unknown,
  path: readonly (string | number)[],
  staffOnly: boolean,
  choices: Map<string, { options: Set<string>; staffOnly: boolean }>,
  issues: IssueList,
): void {
  if (!isPlainObject(value)) {
    issues.add(
      path,
      "invalid_condition",
      "A condition is { block, is: [options] } or { block, isNot: [options] }.",
    );
    return;
  }
  const keys = Object.keys(value).sort().join(",");
  if (keys !== "block,is" && keys !== "block,isNot") {
    issues.add(
      path,
      "invalid_condition",
      "A condition is { block, is: [options] } or { block, isNot: [options] }.",
    );
    return;
  }
  const target = typeof value.block === "string" ? choices.get(value.block) : undefined;
  if (target === undefined) {
    issues.add(
      [...path, "block"],
      "condition_not_earlier",
      "A condition names an earlier single- or multiple-choice block.",
    );
    return;
  }
  if (target.staffOnly && !staffOnly) {
    issues.add(
      [...path, "block"],
      "condition_on_staff_block",
      "A block the donor sees can't depend on a staff-only answer.",
    );
  }
  const list = "is" in value ? value.is : value.isNot;
  if (
    !Array.isArray(list) ||
    list.length === 0 ||
    new Set(list).size !== list.length ||
    !list.every((o) => typeof o === "string" && target.options.has(o))
  ) {
    issues.add(
      path,
      "invalid_condition",
      "A condition lists one or more of that block's own options, each once.",
    );
  }
}

function uniqueId(
  value: unknown,
  path: readonly (string | number)[],
  ids: Set<string>,
  issues: IssueList,
): string | undefined {
  if (typeof value !== "string" || !ID.test(value)) {
    issues.add(
      path,
      "invalid_id",
      "An id is lowercase letters, digits and dashes, starting with a letter (up to 40).",
    );
    return undefined;
  }
  if (ids.has(value)) {
    issues.add(
      path,
      "duplicate_id",
      `"${value}" is used twice; every section and block has its own id.`,
    );
    return undefined;
  }
  ids.add(value);
  return value;
}

/**
 * A title or a label: one line, with the same merge-field rules as wording
 * (renderers fill them in here too) and no links.
 */
function plainLine(
  value: unknown,
  path: readonly (string | number)[],
  longest: number,
  staffOnly: boolean,
  issues: IssueList,
): void {
  if (
    typeof value !== "string" ||
    value.trim() === "" ||
    value.length > longest ||
    /[\r\n\u2028\u2029]/.test(value)
  ) {
    issues.add(path, "invalid_text", `This is one line of 1 to ${String(longest)} characters.`);
    return;
  }
  mergeFields(value, path, staffOnly, issues);
  if (value.includes("](")) {
    issues.add(path, "invalid_link_url", "A title or a label can't hold a link; put it in a text.");
  }
}

/** Merge fields Oculus knows, staff-only ones only where the donor never looks, and no stray braces. */
function mergeFields(
  value: string,
  path: readonly (string | number)[],
  staffOnly: boolean,
  issues: IssueList,
): void {
  for (const field of mergeFieldsIn(value)) {
    if (!(DEED_MERGE_FIELDS as readonly string[]).includes(field)) {
      issues.add(
        path,
        "unknown_merge_field",
        `{{${shown(field)}}} isn't a merge field Oculus knows.`,
      );
    } else if (STAFF_ONLY_MERGE_FIELDS.has(field) && !staffOnly) {
      issues.add(
        path,
        "staff_merge_field",
        `{{${field}}} is for staff only; use it only in a staff-only section.`,
      );
    }
  }
  // A stray "{{" or "}}" is a mistyped merge field, never shown as it is.
  const rest = value.replace(MERGE, "");
  if (rest.includes("{{") || rest.includes("}}")) {
    issues.add(
      path,
      "unknown_merge_field",
      "A merge field is written {{name}}, with both pairs of braces.",
    );
  }
}

/** Fixed wording: merge fields Oculus knows (staff-only ones in staff-only sections), https links only. */
function wording(
  value: unknown,
  path: readonly (string | number)[],
  longest: number,
  staffOnly: boolean,
  issues: IssueList,
): void {
  if (typeof value !== "string" || value.trim() === "" || value.length > longest) {
    issues.add(path, "invalid_text", `This is text of 1 to ${String(longest)} characters.`);
    return;
  }
  mergeFields(value, path, staffOnly, issues);
  const links = linksIn(value);
  for (const link of links) {
    let ok = LINK_URL.test(link.url);
    if (ok) {
      try {
        const url = new URL(link.url);
        ok = url.protocol === "https:" && url.username === "" && url.password === "";
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      issues.add(
        path,
        "invalid_link_url",
        "A link in the wording goes to an https:// address, with no merge fields, quotes or spaces in it.",
      );
    }
  }
  // "](" anywhere else is a link written some other way (a space or a merge
  // field's braces in the address, brackets or a line break in the words):
  // refused, so no renderer has to guess whether it is one.
  const others = value.replace(LINK, "").split("](").length - 1;
  if (others > 0) {
    issues.add(
      path,
      "invalid_link_url",
      "A link is written [words](https://address): the words on one line with no brackets, the address with no spaces.",
    );
  }
}

function oneOf(
  value: unknown,
  choices: readonly string[],
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (typeof value !== "string" || !choices.includes(value)) {
    issues.add(path, "not_a_choice", `This is one of: ${choices.join(", ")}.`);
  }
}

function unknownKeys(
  object: Readonly<Record<string, unknown>>,
  known: readonly string[],
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  for (const key of Object.keys(object)) {
    if (!known.includes(key))
      issues.add([...path, key], "unknown_key", `"${key}" isn't part of this.`);
  }
}

// ---------------------------------------------------------------------------
// Approval

/**
 * What stops a valid template from being approved (empty: it can be):
 * DEED_TEMPLATES.md §1, "Checks before a template can be approved".
 */
export function deedApprovalProblems(template: DeedTemplate): readonly Issue[] {
  const problems: Issue[] = [];
  const all = template.sections.flatMap((section, s) =>
    section.blocks.map((block, b) => ({
      block,
      section,
      path: ["sections", s, "blocks", b] as const,
    })),
  );
  const reachable = reachableBlocks(template);
  const signatures = all.filter((x) => x.block.type === "signature");
  const reachableRequired = (x: (typeof all)[number]) =>
    reachable.has(x.block.id) && x.block.required === true;
  if (
    !signatures.some(
      (x) =>
        GIVING_SIGNERS.has(x.block.signer ?? "") &&
        !x.section.staffOnly &&
        reachableRequired(x) &&
        x.block.showIf === undefined,
    )
  ) {
    problems.push({
      path: ["sections"],
      code: "no_donor_signature",
      message:
        "Add a required signature block for the donor (or executor, officer or interviewer) that every donor sees.",
    });
  }
  if (!signatures.some((x) => x.block.signer === "representative" && reachable.has(x.block.id))) {
    problems.push({
      path: ["sections"],
      code: "no_receiving_signature",
      message:
        "Add a signature block for the receiving organization's representative (staff can sign it later).",
    });
  }
  for (const x of signatures) {
    if (x.block.allowTyped !== true) {
      problems.push({
        path: [...x.path, "allowTyped"],
        code: "no_typed_signature",
        message:
          "Every signature block offers a typed name as well as drawing, for people who can't draw one.",
      });
    }
  }
  if (template.paperOnly !== true) {
    // Any one such block will do: a second copy elsewhere (say, in the
    // staff-only section) doesn't hide a good one.
    const consent = all.findIndex(
      (x) =>
        x.block.type === "agreement" &&
        x.block.clause === "electronic-signature-consent" &&
        x.block.required === true &&
        x.block.showIf === undefined &&
        x.section.staffOnly !== true,
    );
    // Consent comes first: the donor agrees to sign electronically before signing.
    const firstSignature = all.findIndex(
      (x) => x.block.type === "signature" && x.section.staffOnly !== true,
    );
    if (consent === -1) {
      problems.push({
        path: ["sections"],
        code: "no_signature_consent",
        message:
          "Add the electronic-signature consent agreement as a required block every donor sees, or mark the template paper only.",
      });
    } else if (firstSignature !== -1 && firstSignature < consent) {
      problems.push({
        path: [...(all[consent]?.path ?? ["sections"])],
        code: "signature_consent_after_signing",
        message:
          "Move the electronic-signature consent agreement above the first signature block: the donor agrees to sign electronically before signing.",
      });
    }
  }
  for (const x of all) {
    if (x.block.required === true && !reachable.has(x.block.id)) {
      problems.push({
        path: [...x.path, "showIf"],
        code: "unreachable_required",
        message:
          "This required block can never be shown, so the form could never be finished. Change its condition or make it optional.",
      });
    }
  }
  return Object.freeze(problems);
}

/**
 * The IDs of blocks some set of answers can show: a block with no condition,
 * or whose condition's block is shown and has an option that satisfies it.
 * An unanswered choice satisfies neither `is` nor `isNot` (D-139), so
 * `isNot` every option can never be shown.
 */
function reachableBlocks(template: DeedTemplate): ReadonlySet<string> {
  const shown = new Set<string>();
  const options = new Map<string, readonly string[]>();
  for (const section of template.sections) {
    for (const block of section.blocks) {
      if (block.options !== undefined)
        options.set(
          block.id,
          block.options.map((o) => o.id),
        );
      const condition = block.showIf;
      if (condition === undefined) {
        shown.add(block.id);
        continue;
      }
      if (!shown.has(condition.block)) continue;
      const all = options.get(condition.block) ?? [];
      const possible =
        "is" in condition ? condition.is.length > 0 : all.some((o) => !condition.isNot.includes(o));
      if (possible) shown.add(block.id);
    }
  }
  return shown;
}
