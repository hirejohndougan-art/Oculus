/**
 * Field templates (PLATFORM_PLAN.md §1, decision D-010).
 *
 * A template says which fields a kind of record has: their keys, labels,
 * help text and kinds, which are required, which repeat, which are staff
 * only, which are inherited down the archival hierarchy, and which standard
 * element each one maps to. Templates are data, not code, because admins
 * edit them in the browser. So a template is untrusted input too:
 * `validateTemplate` checks one strictly before anything uses it.
 *
 * `checkRecordAgainstTemplate` then checks a record's `fields` against its
 * template: unknown fields, missing required fields, single values given as
 * lists (and the reverse), and each value's shape for its kind.
 *
 * Field kinds and the value each stores:
 * - `text`: one line of text, trimmed.
 * - `long_text`: text that may run over several lines and paragraphs.
 * - `date`: an EDTF date as text, checked with `parseEdtf` (D-008).
 * - `list`: one choice from the options the template lists (a pick list).
 *   Several choices is a repeatable `list` field.
 * - `controlled_term`: `{ label, uri?, vocabulary? }`, a term from a
 *   vocabulary such as LCSH, or a local term with no URI. A term with no
 *   vocabulary is a local term (D-014), so it is allowed wherever `local`
 *   is. A field's `vocabularies` may list only the codes in
 *   `VOCABULARY_CODES` (vocabularies.ts).
 * - `identifier`: `{ type, value }`, such as an accession number. The type
 *   and a field's `identifierTypes` follow the identifier type key rule
 *   (`isIdentifierTypeKey`, D-031): no hyphens. The number itself lives in
 *   the record's `RecordIdentifiers`; the field only says which of its
 *   current identifiers it shows, and must name one exactly
 *   (`identifierFieldIssues`, identifier-fields.ts, D-038).
 * - `link`: `{ url, label? }`, a web link (http or https).
 * - `rights`: `{ uri, note? }`, a rights statement or license URI. One per
 *   record: the kind is only allowed in a single, public, non-repeating field
 *   with the key `rights`, the field the publish rule reads (rights.ts,
 *   D-011, D-015). The note is kept staff-side and is not published (D-016,
 *   superseding D-015); still keep donor names and contact details out of
 *   it, and put private rights notes in a separate staff field.
 * - `place`: `{ label, uri?, recordId? }`, a place by name, with a gazetteer
 *   URI (GNIS) or the ID of a place record if known.
 * - `record_link`: `{ recordId, label, relation?, role?, date?, note? }`
 *   (relation: a relationship type's key, T-155b1; role, an EDTF date and a
 *   staff note on the link, T-155c), a link to another record of the
 *   same organization, such as a creator on the Authorities list (an agent
 *   record) or a related record (T-015, D-039). `label` is the name this
 *   record shows staff for it; publicly a link shows only when the linked
 *   record may be named, and otherwise nothing at all (D-045). A field's `recordKinds` may limit the kinds it links to (left
 *   out: any kind).
 *
 * Only the structure of the last six is checked here. Whether a term is in
 * its vocabulary (T-009), an identifier type exists and is unique (T-004), a
 * rights URI is a known statement (T-007) or a linked record exists, is of
 * the right kind and belongs to the same organization (T-015) is for those
 * modules: they plug in through `TemplateCheckOptions.checkers`.
 * The ready-made ones are in `field-checkers.ts` (D-015),
 * `vocabularies.ts` (D-014) and `record-links.ts` (D-039). The rights and
 * controlled term checkers run by default. The identifier checker needs the
 * organization's identifier types and the record link checker its records,
 * so the caller must pass them (`makeIdentifierChecker`,
 * `makeRecordLinkChecker`): without one, identifier and record link values
 * are refused with `unchecked`, never accepted unchecked. A place's
 * `recordId` is checked by the record link checker when one is given as
 * `checkers.place`; without it the place is accepted, but public output
 * never links it.
 *
 * A field is `required` (the record must have a value) and/or `repeatable`
 * (the value is a list of one or more values; otherwise it is one value).
 * An empty value is left out, never stored as "", null or [].
 *
 * `visibility` has no default: every field says `public` or `staff`, so a
 * template can't make a field public by leaving something out. Staff-only
 * fields must never reach public output (T-010).
 *
 * **A record names its template** (`templateKey`, D-029). The checks take
 * either one template or a registry from `indexTemplates`, the organization's
 * templates validated once and found by key. Either way, a record whose
 * `templateKey` names a different template than the one given is refused
 * (`template_mismatch`), never checked against it: a record moved silently
 * to another template could have its staff values published under a key the
 * other template makes public.
 *
 * **A template belongs to one organization** (`organizationId`, D-019,
 * D-030, T-019a). Each organization has its own templates, so a template of
 * another organization is never used for a record: `templateOfRecord` (and
 * so the record check, `effectiveRecord` and `publicOutput`) refuses it with
 * `wrong_organization`, and `indexTemplates` refuses a list holding two
 * organizations' templates (`mixed_organizations`). Presets (presets.ts)
 * have no organization; `templateFromPreset` makes an organization's copy.
 */
import { issue, isPlainObject, type Issue, type Validated } from "./issues.js";
import {
  FORBIDDEN_KEYS,
  IssueList,
  readPlainData,
  shown,
  type JsonValue,
  type ReadLimits,
} from "./plain-data.js";
import { parseEdtf } from "./edtf.js";
import {
  MAX_FIELD_NUMBER,
  NEW_FIELD_KINDS,
  checkNewKindValue,
  isNewFieldKind,
} from "./field-kinds.js";
import { checkRightsValue } from "./field-checkers.js";
import { RIGHTS_FIELD_KEY } from "./rights.js";
// vocabularies.ts imports this module too. Neither reads the other's exports
// while the modules load, only when their functions run, so the order in
// which they load doesn't matter.
import { VOCABULARY_CODES, controlledTermChecker } from "./vocabularies.js";
import { isRecordId } from "./record-id.js";
import { IDENTIFIER_TYPE_KEY_RULE, isIdentifierTypeKey } from "./identifiers.js";
import {
  RECORD_KINDS,
  isRecordKind,
  isTemplateKey,
  validateRecord,
  type CatalogRecord,
  type RecordKind,
} from "./records.js";
import { types } from "node:util";
import {
  isOrganizationId,
  mixedOrganizationsIssue,
  oneOrganization,
  organizationIdOf,
  type OrganizationId,
} from "./organizations.js";

export const FIELD_KINDS = [
  "text",
  "long_text",
  "date",
  "list",
  "controlled_term",
  "identifier",
  "link",
  "rights",
  "place",
  "record_link",
  // T-155d1 (D-318): fields that repeat together, as one value.
  "group",
  // T-192a (D-335): see field-kinds.ts.
  ...NEW_FIELD_KINDS,
] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/** The kinds a group's subfields may be (T-155d1): plain values, never links (D-045). */
export const GROUP_SUBFIELD_KINDS = ["text", "long_text", "date", "list"] as const;
export type GroupSubfieldKind = (typeof GROUP_SUBFIELD_KINDS)[number];
/** The most subfields one group may have. */
export const MAX_SUBFIELDS = 20;

/** One field inside a group (T-155d1): its key, label, kind and whether it is required. */
export interface GroupSubfield {
  readonly key: string;
  readonly label: string;
  readonly kind: GroupSubfieldKind;
  readonly required?: boolean;
  /** `list` subfields only, and required there. */
  readonly options?: readonly ListOption[];
  /** `text` and `long_text` subfields only. */
  readonly maxLength?: number;
}

export const FIELD_VISIBILITIES = ["public", "staff"] as const;
/** `public`: may be published. `staff`: never leaves the staff catalog. */
export type FieldVisibility = (typeof FIELD_VISIBILITIES)[number];

/** The standard element a field maps to, e.g. DACS 2.4 or Dublin Core `date`. */
export interface StandardMapping {
  /** Short code for the standard: `dacs`, `spectrum`, `dcterms` … */
  readonly standard: string;
  /** The element within it, e.g. `2.4 Date` or `date`. */
  readonly element: string;
  /** The element's published URI, if it has one. */
  readonly uri?: string;
}

/** One choice in a `list` field. */
export interface ListOption {
  /** What is stored in the record. */
  readonly value: string;
  /** What people see. */
  readonly label: string;
}

export interface FieldDefinition {
  /** Stable key used in `record.fields`; never changes once records use it. */
  readonly key: string;
  readonly label: string;
  /** Help shown beside the field in the editor. */
  readonly help?: string;
  readonly kind: FieldKind;
  readonly required: boolean;
  readonly repeatable: boolean;
  readonly visibility: FieldVisibility;
  /** Lower levels of the archival hierarchy take this value unless they set their own (T-008). */
  readonly inherited: boolean;
  readonly standards?: readonly StandardMapping[];
  /** `list` fields only, and required there: the choices. */
  readonly options?: readonly ListOption[];
  /** `controlled_term` fields only: the vocabularies a term may come from. */
  readonly vocabularies?: readonly string[];
  /** `identifier` fields only: the identifier types allowed. */
  readonly identifierTypes?: readonly string[];
  /** `text` and `long_text` fields only: a lower length limit than the default. */
  readonly maxLength?: number;
  /** `number` fields only: the smallest and largest value allowed (T-192a). */
  readonly min?: number;
  readonly max?: number;
  /** `record_link` fields only: the record kinds a value may link to. Left out: any kind. */
  readonly recordKinds?: readonly RecordKind[];
  /**
   * `date` fields only, and only public ones (S-214, D-304): the public
   * search offers its values as a sort ("<label>, oldest first"). Left out:
   * not offered.
   */
  readonly sortable?: boolean;
  /**
   * `money`, `email` and `phone` fields only (S-296, D-463): the
   * organization chose to let this field be public (an organization's own
   * contact line, a price in a sales catalogue). Without it such a field is
   * staff only, whatever else the template says; with it the field may be
   * made `public`, which a template save confirms as `made_public`.
   */
  readonly publicOptIn?: boolean;
  /**
   * `group` fields only, and required there (T-155d1, D-318): the fields
   * that make up one value, e.g. a measurement's dimension, value and unit.
   */
  readonly subfields?: readonly GroupSubfield[];
  /**
   * Smart forms (T-194, D-612): the field is shown, required and published
   * only while another field of the template passes a test. While it is
   * hidden it keeps any value it already had, staff only and flagged, never
   * deleted, and can't take a new one.
   */
  readonly showWhen?: ShowWhen;
  /**
   * Smart forms (T-194, D-612): the field fills itself from other fields of
   * the template. Its value is worked out, never typed; the server fills it
   * on every save and refuses any other value.
   */
  readonly calculate?: Calculation;
  /**
   * `text` and `long_text` fields only (S-468, D-792): this field holds
   * another field's value, or the title, in another language. It is as
   * public, as inherited and as hidden as its original, and goes out with it:
   * the page shows the visitor's language, and the exports carry each value
   * with its language. Always written by a person, never by a machine.
   */
  readonly translationOf?: TranslationOf;
}

/** What a field translates (S-468, D-792). */
export interface TranslationOf {
  /** A field of the same template, or `RECORD_TITLE` for the record's title. */
  readonly field: string;
  /** The language tag this value is written in, lower case (`es`, `es-mx`). */
  readonly language: string;
}

/** What `translationOf.field` says for the record's own title: no field key can start with `@`. */
export const RECORD_TITLE = "@title";

/** The tests a `showWhen` rule may make on another field (T-194, D-612). */
export const SHOW_WHEN_TESTS = ["filled", "empty", "equals", "not_equals", "one_of"] as const;
export type ShowWhenTest = (typeof SHOW_WHEN_TESTS)[number];

/** "Show this field only when …" (T-194, D-612). */
export interface ShowWhen {
  /** Another field of the same template. */
  readonly field: string;
  readonly test: ShowWhenTest;
  /** `equals` and `not_equals` only: the value to compare with. */
  readonly value?: string | number | boolean;
  /** `one_of` only: the values, 1 to MAX_SHOW_WHEN_VALUES. */
  readonly values?: readonly string[];
}

/**
 * The calculations a field may make (T-194, D-612):
 * - `sum`: the total of 2 to 20 `number` fields (an extent from boxes), in a `number` field.
 * - `years_between`: whole years from one day-precise date to another (an age), in a `number` field.
 * - `days_between`: days from one day-precise date to another (a duration), in a `number` field.
 * - `join`: 2 to 10 fields' values joined, the empty ones skipped (a display title from parts), in a `text` or `long_text` field.
 */
export const CALCULATIONS = ["sum", "years_between", "days_between", "join"] as const;
export type CalculationKind = (typeof CALCULATIONS)[number];

/** "This field fills itself from …" (T-194, D-612). */
export interface Calculation {
  readonly kind: CalculationKind;
  /** Other fields of the same template, in order (from, to for the date calculations). */
  readonly fields: readonly string[];
  /** `join` only: what goes between the parts, at most 10 characters; a space when left out. */
  readonly separator?: string;
}

/** The most values a `one_of` test may list. */
export const MAX_SHOW_WHEN_VALUES = 50;

export interface FieldTemplate {
  /** Stable key for the template, e.g. `dacs-archival-unit`. Unique within its organization. */
  readonly key: string;
  /** The organization the template belongs to (D-030). Never changes. */
  readonly organizationId: OrganizationId;
  readonly label: string;
  readonly description?: string;
  /** The record kinds this template can describe. */
  readonly appliesTo: readonly RecordKind[];
  readonly fields: readonly FieldDefinition[];
  /**
   * Simpler record forms for some roles (T-155e, D-318): each lists the
   * roles it is for and the fields they see. A screen is a convenience, not
   * a permission: the server still checks every field on every save, a
   * hidden field keeps its value, and "Show all fields" shows the rest.
   */
  readonly screens?: readonly TemplateScreen[];
}

/** One simpler record form (T-155e): which fields the listed roles see. */
export interface TemplateScreen {
  /** Unique within the template: 1 to 64 lower case letters, digits and underscores. */
  readonly key: string;
  readonly label: string;
  /** Built-in roles or custom role keys; a role is in at most one screen. */
  readonly roles: readonly string[];
  /** The template's field keys, in the order the form shows them; every required field is among them. */
  readonly fields: readonly string[];
}

/** The most screens one template may have. */
export const MAX_TEMPLATE_SCREENS = 10;
/** The most roles one screen may list. */
export const MAX_SCREEN_ROLES = 20;
const SCREEN_ROLE = /^[a-z][a-z_]{0,39}$/;

// ---------------------------------------------------------------------------
// Limits.

export const MAX_TEMPLATE_FIELDS = 200;
export const MAX_LABEL_LENGTH = 200;
export const MAX_HELP_LENGTH = 2000;
export const MAX_LIST_OPTIONS = 500;
/** Vocabularies or identifier types a field may list. */
export const MAX_ALLOWED_CODES = 100;
export const MAX_STANDARD_MAPPINGS = 20;
/** The longest a `text` value may be, unless the field sets a lower `maxLength`. */
export const MAX_TEXT_LENGTH = 1000;
/** The longest a `long_text` value may be (the same as any text in a record). */
export const MAX_LONG_TEXT_LENGTH = 100_000;
/** The most values a repeatable field may hold. */
export const MAX_REPEATS = 500;
export const MAX_URL_LENGTH = 2000;
/** The longest an identifier value, a term label or a place name may be. */
export const MAX_SHORT_TEXT_LENGTH = 500;

/** All the options in all a template's list fields together. */
export const MAX_TEMPLATE_OPTIONS = 10_000;

// Room for a template at every per-item limit: up to 200 fields of about 400
// values each without options (80,000), plus 10,000 options of 5 values each
// (50,000). Text: 10,000 options with two 200-character parts (4,000,000),
// plus help text and labels on every field.
const TEMPLATE_READ_LIMITS: ReadLimits = {
  // 7: a group's subfield's list options sit one level deeper than a
  // field's (template › fields › field › subfields › subfield › options ›
  // option; T-155d1). The value and character caps are unchanged.
  maxDepth: 7,
  maxValues: 150_000,
  maxStringLength: MAX_HELP_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 5_000_000,
};

/** The same rule `validateRecord` applies to keys in `fields`. */
const FIELD_KEY = /^[a-z][a-z0-9_]{0,63}$/;
/**
 * Template keys, standard codes and vocabulary codes. Identifier types follow
 * the identifier type key rule instead (`isIdentifierTypeKey`, no hyphens).
 */
const CODE = /^[a-z][a-z0-9_-]{0,63}$/;
/** A code that matches CODE and isn't a prototype key (`constructor`, `prototype`). */
function isCode(value: unknown): value is string {
  return typeof value === "string" && CODE.test(value) && !FORBIDDEN_KEYS.has(value);
}
const LINE_BREAKS = /[\t\n\r\u2028\u2029]/;

const TEMPLATE_KEYS: ReadonlySet<string> = new Set([
  "key",
  "organizationId",
  "label",
  "description",
  "appliesTo",
  "fields",
  "screens",
]);
const SCREEN_KEYS: ReadonlySet<string> = new Set(["key", "label", "roles", "fields"]);
const FIELD_PROPS: ReadonlySet<string> = new Set([
  "key",
  "label",
  "help",
  "kind",
  "required",
  "repeatable",
  "visibility",
  "inherited",
  "standards",
  "options",
  "vocabularies",
  "identifierTypes",
  "maxLength",
  "min",
  "max",
  "recordKinds",
  "sortable",
  "publicOptIn",
  "subfields",
  "showWhen",
  "calculate",
  "translationOf",
]);
const TRANSLATION_KEYS: ReadonlySet<string> = new Set(["field", "language"]);
/** The tags `languageTag` (languages.ts) gives back; not imported, as start-up loads this file and not that one. */
const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/;
/**
 * The kinds a field may be marked sortable for (S-214, D-304; T-192c, D-377).
 * Money, email and phone are staff only, so never public, so never here.
 */
export const SORTABLE_FIELD_KINDS: readonly FieldKind[] = Object.freeze([
  "date",
  "number",
  "measurement",
  "duration",
]);
/** The most fields one template may mark sortable (each is a sort choice on the public search). */
export const MAX_SORTABLE_FIELDS = 5;

/** Properties that only some kinds may have. */
const KIND_ONLY: ReadonlyMap<string, readonly FieldKind[]> = new Map<string, readonly FieldKind[]>([
  ["options", ["list"]],
  ["vocabularies", ["controlled_term"]],
  ["identifierTypes", ["identifier"]],
  ["maxLength", ["text", "long_text"]],
  ["min", ["number"]],
  ["max", ["number"]],
  ["recordKinds", ["record_link"]],
  ["subfields", ["group"]],
  // S-214, T-192c: the kinds whose values sort.
  ["sortable", SORTABLE_FIELD_KINDS],
  // S-296: only the kinds that are staff only unless opted in.
  ["publicOptIn", ["money", "email", "phone"]],
  ["translationOf", ["text", "long_text"]],
]);

export function isFieldKind(value: unknown): value is FieldKind {
  return (FIELD_KINDS as readonly unknown[]).includes(value);
}

/** True if `key` can be used as a field key in a template and in `record.fields`. */
export function isFieldKey(key: unknown): key is string {
  return typeof key === "string" && FIELD_KEY.test(key) && !FORBIDDEN_KEYS.has(key);
}

/**
 * Why `text` isn't an acceptable web address, or undefined if it is. Only
 * http and https, with a host and no user name or password (which would be
 * published with the link). Backslashes are refused: browsers and servers
 * read them differently (`https://example.org\@evil.example/`).
 *
 * This is a check on what is stored, not a fetch guard. It does not block
 * internal hosts (`localhost`, `10.0.0.1`, `169.254.169.254`), so anything
 * that later fetches these URLs (a link checker) must do its own SSRF checks.
 */
export function webUrlProblem(text: string): string | undefined {
  if (text.length > MAX_URL_LENGTH) {
    return `is longer than ${String(MAX_URL_LENGTH)} characters`;
  }
  if (!/^https?:\/\/[^\s/?#\\]/.test(text) || /[\s\\]/.test(text)) {
    return "must be a web address starting with http:// or https://, with no spaces or backslashes";
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return "is not a valid web address";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "must be a web address starting with http:// or https://";
  }
  if (url.username !== "" || url.password !== "") {
    return "must not contain a user name or password";
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Validating a template.

/**
 * Check an untrusted template (from the admin editor, an import or a stored
 * row) and return a frozen copy, or every problem found. Never throws.
 */
export function validateTemplate(input: unknown): Validated<FieldTemplate> {
  return readTemplate(input, IDENTIFIER_CODE);
}

/**
 * Read a template stored before identifier type codes followed the
 * identifier type key rule (D-031): as `validateTemplate`, but an
 * `identifierTypes` list may still hold hyphenated codes. Use it only to read
 * an existing template, such as the old side of `templateChanges`, so it can
 * be fixed; new and edited templates go through `validateTemplate`, which
 * refuses them. Never throws.
 */
export function validateLegacyTemplate(input: unknown): Validated<FieldTemplate> {
  return readTemplate(input, LEGACY_IDENTIFIER_CODE);
}

/** The most templates `legacyTemplateIssues` looks through at once. */
export const MAX_TEMPLATE_SET = 10_000;

/** A stored template that `validateTemplate` would refuse. */
export interface LegacyTemplateProblem {
  /** Where it is in the list given. */
  readonly index: number;
  /** Its key, when it has a readable one. */
  readonly key?: string;
  /**
   * True when it is valid except for identifier type codes the key rule
   * (D-031) no longer allows: fix those codes and save it again
   * (`templateChanges` reads it). False when it is invalid for other reasons too.
   */
  readonly fixable: boolean;
  /** The identifier type codes that no longer follow the rule. */
  readonly identifierTypes: readonly string[];
}

/**
 * Find stored templates that `validateTemplate` refuses, such as ones whose
 * `identifierTypes` hold hyphenated codes from before D-031, so an upgrade
 * can have them re-saved before the records using them stop being checked
 * and published. The list must be one organization's templates
 * (`mixed_organizations`); a template with no `organizationId` is reported
 * as not fixable. Never throws.
 */
export function legacyTemplateIssues(
  templates: unknown,
): Validated<readonly LegacyTemplateProblem[]> {
  try {
    if (types.isProxy(templates) || !Array.isArray(templates)) {
      return { ok: false, issues: [issue([], "not_a_list", "The templates must be a list.")] };
    }
    const length = templates.length;
    if (length > MAX_TEMPLATE_SET) {
      return {
        ok: false,
        issues: [
          issue(
            [],
            "too_many",
            `At most ${String(MAX_TEMPLATE_SET)} templates can be checked at once.`,
          ),
        ],
      };
    }
    // One organization's templates at a time (D-030): a list naming two
    // organizations is refused, so the report never shows another
    // organization's keys or codes. An entry with no readable organization
    // is reported as not fixable.
    const items: unknown[] = [];
    const owners = new Set<OrganizationId>();
    for (let i = 0; i < length; i += 1) {
      const slot = Object.getOwnPropertyDescriptor(templates, i);
      const item: unknown = slot !== undefined && "value" in slot ? slot.value : undefined;
      items.push(item);
      const owner = organizationIdOf(item);
      if (owner !== undefined) owners.add(owner);
    }
    if (owners.size > 1) {
      return { ok: false, issues: [mixedOrganizationsIssue([], "These templates")] };
    }
    const out: LegacyTemplateProblem[] = [];
    for (let i = 0; i < length; i += 1) {
      const item = items[i];
      if (validateTemplate(item).ok) continue;
      const legacy = validateLegacyTemplate(item);
      // Read from a safe copy, so a template invalid for other reasons still
      // shows which of its codes the key rule refuses.
      const copy =
        legacy.ok || types.isProxy(item) || !isPlainObject(item)
          ? undefined
          : readPlainData(item, [], TEMPLATE_READ_LIMITS, new IssueList());
      const view = legacy.ok
        ? legacy.value
        : copy !== undefined && isPlainObject(copy)
          ? ownOnly(copy)
          : undefined;
      const codes: string[] = [];
      const fieldList: unknown = view?.fields;
      if (Array.isArray(fieldList)) {
        for (const f of fieldList as unknown[]) {
          if (!isPlainObject(f)) continue;
          const listed: unknown = Object.hasOwn(f, "identifierTypes")
            ? f.identifierTypes
            : undefined;
          if (!Array.isArray(listed)) continue;
          for (const c of listed as unknown[]) {
            if (isCode(c) && !isIdentifierTypeKey(c) && !codes.includes(c)) codes.push(c);
          }
        }
      }
      const key: unknown = view?.key;
      out.push(
        Object.freeze({
          index: i,
          ...(isCode(key) ? { key } : {}),
          fixable: legacy.ok,
          identifierTypes: Object.freeze(codes),
        }),
      );
    }
    return { ok: true, value: Object.freeze(out) };
  } catch {
    return {
      ok: false,
      issues: [issue([], "unreadable", "These templates could not be read as plain data.")],
    };
  }
}

function readTemplate(input: unknown, identifierCode: CodeRule): Validated<FieldTemplate> {
  try {
    return checkTemplate(input, identifierCode);
  } catch {
    return {
      ok: false,
      issues: [issue([], "unreadable", "This template could not be read as plain data.")],
    };
  }
}

function checkTemplate(input: unknown, identifierCode: CodeRule): Validated<FieldTemplate> {
  if (types.isProxy(input) || !isPlainObject(input)) {
    return {
      ok: false,
      issues: [issue([], "not_an_object", "A template must be a plain object.")],
    };
  }
  const issues = new IssueList();
  const copy = readPlainData(input, [], TEMPLATE_READ_LIMITS, issues);
  if (copy === undefined || !isPlainObject(copy)) return { ok: false, issues: issues.items };
  const t = ownOnly(copy);

  unknownProps(t, TEMPLATE_KEYS, [], "a template", issues);
  if (!isTemplateKey(t.key)) {
    issues.add(
      ["key"],
      "invalid_key",
      "The template key is 1 to 64 lower case letters, digits, hyphens and underscores, starting with a letter.",
    );
  }
  if (!isOrganizationId(t.organizationId)) {
    issues.add(
      ["organizationId"],
      "invalid_organization",
      "Every template belongs to one organization: organizationId must be an organization ID.",
    );
  }
  checkLabel(t.label, ["label"], "The template", issues);
  if (t.description !== undefined) checkHelp(t.description, ["description"], issues);
  checkAppliesTo(t.appliesTo, issues);

  const fields = t.fields;
  if (!Array.isArray(fields) || fields.length === 0) {
    issues.add(["fields"], "required", "A template needs a list of at least one field.");
  } else if (fields.length > MAX_TEMPLATE_FIELDS) {
    issues.add(
      ["fields"],
      "too_many",
      `A template can have at most ${String(MAX_TEMPLATE_FIELDS)} fields.`,
    );
  } else {
    const seen = new Set<string>();
    let options = 0;
    let reported = false;
    let sortable = 0;
    (fields as readonly JsonValue[]).forEach((field, i) => {
      if (issues.full) return;
      if (isPlainObject(field) && field.sortable === true) {
        sortable += 1;
        if (sortable === MAX_SORTABLE_FIELDS + 1) {
          issues.add(
            ["fields", i, "sortable"],
            "too_many_sortable",
            `A template can offer at most ${String(MAX_SORTABLE_FIELDS)} fields as sorts.`,
          );
        }
      }
      if (
        isPlainObject(field) &&
        (Object.hasOwn(field, "options") || Object.hasOwn(field, "subfields"))
      ) {
        const list = field.options;
        options += Array.isArray(list) ? list.length : 0;
        // A group's list subfields count toward the same cap (T-155d1).
        const subs = field.subfields;
        if (Array.isArray(subs)) {
          for (const sub of subs) {
            const subOptions = isPlainObject(sub) ? sub.options : undefined;
            options += Array.isArray(subOptions) ? subOptions.length : 0;
          }
        }
        if (options > MAX_TEMPLATE_OPTIONS && !reported) {
          reported = true;
          issues.add(
            ["fields", i, "options"],
            "too_many_options",
            `All the list fields together can have at most ${String(MAX_TEMPLATE_OPTIONS)} options; this field goes over.`,
          );
        }
      }
      const key = checkField(field, ["fields", i], issues, identifierCode);
      if (key === undefined) return;
      if (seen.has(key)) {
        issues.add(["fields", i, "key"], "duplicate_key", `Two fields use the key ${shown(key)}.`);
      }
      seen.add(key);
    });
  }

  if (t.screens !== undefined && issues.count === 0) {
    checkScreens(t.screens, fields as readonly JsonValue[], issues);
  }
  if (issues.count === 0) checkSmartRules(fields as readonly JsonValue[], issues);
  if (issues.count === 0) checkTranslations(fields as readonly JsonValue[], issues);

  if (issues.count > 0) return { ok: false, issues: issues.items };
  // The copy is plain, frozen data, and every property was checked above.
  return { ok: true, value: copy as unknown as FieldTemplate };
}

/**
 * The screens of a template whose fields already passed (T-155e): unique
 * keys, each role in one screen only, field keys of this template listed
 * once, and every required field shown, so a role using the screen can
 * always save.
 */
function checkScreens(value: JsonValue, fields: readonly JsonValue[], issues: IssueList): void {
  if (!Array.isArray(value)) {
    issues.add(["screens"], "not_a_list", "screens must be a list, or be left out.");
    return;
  }
  if (value.length > MAX_TEMPLATE_SCREENS) {
    issues.add(
      ["screens"],
      "too_many",
      `A template can have at most ${String(MAX_TEMPLATE_SCREENS)} screens.`,
    );
    return;
  }
  const fieldKeys = new Set<string>();
  const required: string[] = [];
  for (const f of fields) {
    if (!isPlainObject(f) || typeof f.key !== "string") continue;
    fieldKeys.add(f.key);
    if (f.required === true) required.push(f.key);
  }
  const keys = new Set<string>();
  const roleOwner = new Map<string, number>();
  (value as readonly JsonValue[]).forEach((item, i) => {
    const path = ["screens", i];
    if (!isPlainObject(item)) {
      issues.add(path, "not_an_object", "A screen must be an object.");
      return;
    }
    const screen = ownOnly(item);
    unknownProps(screen, SCREEN_KEYS, path, "a screen", issues);
    if (!isFieldKey(screen.key)) {
      issues.add(
        [...path, "key"],
        "invalid_key",
        "A screen's key is 1 to 64 lower case letters, digits and underscores, starting with a letter.",
      );
    } else if (keys.has(screen.key)) {
      issues.add(
        [...path, "key"],
        "duplicate_key",
        `Two screens use the key ${shown(screen.key)}.`,
      );
    } else {
      keys.add(screen.key);
    }
    checkLabel(screen.label, [...path, "label"], "A screen", issues);
    const roles = screen.roles;
    if (!Array.isArray(roles) || roles.length === 0) {
      issues.add([...path, "roles"], "required", "A screen lists at least one role.");
    } else if (roles.length > MAX_SCREEN_ROLES) {
      issues.add(
        [...path, "roles"],
        "too_many",
        `A screen can list at most ${String(MAX_SCREEN_ROLES)} roles.`,
      );
    } else {
      (roles as readonly JsonValue[]).forEach((role, r) => {
        if (typeof role !== "string" || !SCREEN_ROLE.test(role) || FORBIDDEN_KEYS.has(role)) {
          issues.add(
            [...path, "roles", r],
            "invalid_role",
            "A role is a built-in role or a custom role's key.",
          );
          return;
        }
        const owner = roleOwner.get(role);
        if (owner === i) {
          issues.add([...path, "roles", r], "duplicate", `${shown(role)} is listed twice.`);
        } else if (owner !== undefined) {
          issues.add(
            [...path, "roles", r],
            "role_in_two_screens",
            `${shown(role)} already has a screen; a role has at most one screen per template.`,
          );
        } else {
          roleOwner.set(role, i);
        }
      });
    }
    const shownFields = screen.fields;
    if (!Array.isArray(shownFields) || shownFields.length === 0) {
      issues.add([...path, "fields"], "required", "A screen shows at least one field.");
      return;
    }
    if (shownFields.length > MAX_TEMPLATE_FIELDS) {
      issues.add(
        [...path, "fields"],
        "too_many",
        "A screen lists more fields than a template has.",
      );
      return;
    }
    const listed = new Set<string>();
    (shownFields as readonly JsonValue[]).forEach((key, k) => {
      if (typeof key !== "string" || !fieldKeys.has(key)) {
        issues.add(
          [...path, "fields", k],
          "unknown_field",
          "A screen lists only this template's fields.",
        );
      } else if (listed.has(key)) {
        issues.add([...path, "fields", k], "duplicate", `${shown(key)} is listed twice.`);
      } else {
        listed.add(key);
      }
    });
    for (const key of required) {
      if (!listed.has(key)) {
        issues.add(
          [...path, "fields"],
          "missing_required",
          `The screen must show the required field ${shown(key)}, or nobody using it could save.`,
        );
      }
    }
  });
}

/**
 * The screen a person sees for a record of this template (T-155e): the one
 * screen that lists every role they hold where the record is, or none (the
 * full form) when they hold no role there, hold a role no screen lists, or
 * hold roles of two screens. A system manager always gets the full form
 * (pass no roles). A screen only chooses what the form shows first.
 */
export function screenFor(
  template: FieldTemplate,
  roles: readonly string[],
): TemplateScreen | undefined {
  const screens = template.screens;
  if (screens === undefined || screens.length === 0 || roles.length === 0) return undefined;
  let found: TemplateScreen | undefined;
  for (const role of roles) {
    const screen = screens.find((s) => s.roles.includes(role));
    if (screen === undefined) return undefined;
    if (found !== undefined && found !== screen) return undefined;
    found = screen;
  }
  return found;
}

function checkAppliesTo(value: JsonValue | undefined, issues: IssueList): void {
  if (!Array.isArray(value) || value.length === 0) {
    issues.add(
      ["appliesTo"],
      "required",
      `appliesTo must list at least one record kind: ${RECORD_KINDS.join(", ")}.`,
    );
    return;
  }
  const seen = new Set<string>();
  (value as readonly JsonValue[]).forEach((kind, i) => {
    if (!isRecordKind(kind)) {
      issues.add(["appliesTo", i], "invalid_kind", `Record kinds are: ${RECORD_KINDS.join(", ")}.`);
    } else if (seen.has(kind)) {
      issues.add(["appliesTo", i], "duplicate", `${kind} is listed twice.`);
    } else {
      seen.add(kind);
    }
  });
}

/** Checks one field definition; returns its key if the key itself is usable. */
function checkField(
  value: JsonValue,
  path: readonly (string | number)[],
  issues: IssueList,
  identifierCode: CodeRule,
): string | undefined {
  if (!isPlainObject(value)) {
    issues.add(path, "not_an_object", "Each field must be an object.");
    return undefined;
  }
  const f = ownOnly(value);
  unknownProps(f, FIELD_PROPS, path, "a field", issues);

  let key: string | undefined;
  if (isFieldKey(f.key)) {
    key = f.key;
  } else {
    issues.add(
      [...path, "key"],
      "invalid_field_key",
      "Field keys are 1 to 64 lower case letters, digits and underscores, starting with a letter.",
    );
  }
  checkLabel(f.label, [...path, "label"], "Each field", issues);
  if (f.help !== undefined) checkHelp(f.help, [...path, "help"], issues);
  for (const flag of ["required", "repeatable", "inherited"] as const) {
    if (typeof f[flag] !== "boolean") {
      issues.add([...path, flag], "required", `${flag} must be true or false.`);
    }
  }
  if (!(FIELD_VISIBILITIES as readonly unknown[]).includes(f.visibility)) {
    issues.add(
      [...path, "visibility"],
      "invalid_visibility",
      'visibility must be "public" or "staff". It has no default, so no field is made public by mistake.',
    );
  }
  if (f.standards !== undefined) checkStandards(f.standards, [...path, "standards"], issues);

  const kind = f.kind;
  if (!isFieldKind(kind)) {
    issues.add([...path, "kind"], "invalid_kind", `Field kinds are: ${FIELD_KINDS.join(", ")}.`);
    return key;
  }
  for (const [prop, kinds] of KIND_ONLY) {
    if (f[prop] !== undefined && !kinds.includes(kind)) {
      issues.add(
        [...path, prop],
        "not_for_kind",
        `${prop} is only for ${kinds.join(" and ")} fields, not ${kind}.`,
      );
    }
  }
  if (f.sortable !== undefined) {
    if (typeof f.sortable !== "boolean") {
      issues.add([...path, "sortable"], "required", "sortable must be true or false.");
    } else if (f.sortable && f.visibility !== "public") {
      // S-214: the sort keys go into the public search index, so only a
      // public field's values may.
      issues.add(
        [...path, "sortable"],
        "sortable_not_public",
        "Only a public field can be offered as a sort on the public site.",
      );
    }
  }
  if (kind === "rights" || f.key === RIGHTS_FIELD_KEY) checkRightsField(f, kind, path, issues);
  if (kind === "list") checkOptions(f.options, [...path, "options"], issues);
  if (kind === "group") checkSubfields(f.subfields, [...path, "subfields"], issues);
  if (kind === "controlled_term" && f.vocabularies !== undefined) {
    checkCodes(f.vocabularies, [...path, "vocabularies"], "vocabulary", issues);
    checkVocabularyCodes(f.vocabularies, [...path, "vocabularies"], issues);
  }
  if (kind === "identifier" && f.identifierTypes !== undefined) {
    checkCodes(
      f.identifierTypes,
      [...path, "identifierTypes"],
      "identifier type",
      issues,
      identifierCode,
    );
  }
  if (kind === "record_link" && f.recordKinds !== undefined) {
    checkRecordKinds(f.recordKinds, [...path, "recordKinds"], issues);
  }
  if ((kind === "text" || kind === "long_text") && f.maxLength !== undefined) {
    const cap = kind === "text" ? MAX_TEXT_LENGTH : MAX_LONG_TEXT_LENGTH;
    if (typeof f.maxLength !== "number" || !Number.isInteger(f.maxLength) || f.maxLength < 1) {
      issues.add([...path, "maxLength"], "invalid_number", "maxLength must be a whole number.");
    } else if (f.maxLength > cap) {
      issues.add(
        [...path, "maxLength"],
        "too_large",
        `maxLength for ${kind} can be at most ${String(cap)}.`,
      );
    }
  }
  if (kind === "number") checkNumberLimits(f, path, issues);
  if (f.publicOptIn !== undefined && typeof f.publicOptIn !== "boolean") {
    issues.add([...path, "publicOptIn"], "required", "publicOptIn must be true or false.");
  }
  if (STAFF_ONLY_KINDS.has(kind) && f.visibility === "public" && f.publicOptIn !== true) {
    // T-192a (D-335): money is a finances value (T-142), and an email
    // address or phone number is often a person's own; neither is published
    // unless the field opts in (S-296, D-463).
    issues.add(
      [...path, "visibility"],
      "kind_staff_only",
      `A ${kind} field is staff only unless it opts in to being public (publicOptIn: true).`,
    );
  }
  return key;
}

const SUBFIELD_PROPS: ReadonlySet<string> = new Set([
  "key",
  "label",
  "kind",
  "required",
  "options",
  "maxLength",
]);

/** A group's subfields (T-155d1): 1 to MAX_SUBFIELDS, keys unique, plain kinds only. */
function checkSubfields(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_SUBFIELDS) {
    issues.add(path, "invalid_subfields", `A group needs 1 to ${String(MAX_SUBFIELDS)} subfields.`);
    return;
  }
  const keys = new Set<string>();
  (value as readonly JsonValue[]).forEach((item, i) => {
    const at = [...path, i];
    if (!isPlainObject(item)) {
      issues.add(at, "not_an_object", "Each subfield must be an object.");
      return;
    }
    const f = ownOnly(item);
    unknownProps(f, SUBFIELD_PROPS, at, "a subfield", issues);
    if (!isFieldKey(f.key)) {
      issues.add([...at, "key"], "invalid_field_key", "Subfield keys are like field keys.");
    } else if (keys.has(f.key)) {
      issues.add([...at, "key"], "duplicate_key", `Two subfields are called ${shown(f.key)}.`);
    } else {
      keys.add(f.key);
    }
    checkLabel(f.label, [...at, "label"], "Each subfield", issues);
    if (!(GROUP_SUBFIELD_KINDS as readonly unknown[]).includes(f.kind)) {
      issues.add(
        [...at, "kind"],
        "invalid_kind",
        `A subfield's kind is one of: ${GROUP_SUBFIELD_KINDS.join(", ")}.`,
      );
    }
    if (f.required !== undefined && typeof f.required !== "boolean") {
      issues.add([...at, "required"], "required", "required must be true or false.");
    }
    if (f.kind === "list") checkOptions(f.options, [...at, "options"], issues);
    else if (f.options !== undefined) {
      issues.add([...at, "options"], "not_for_kind", "options are only for list subfields.");
    }
    if (f.maxLength !== undefined) {
      const cap =
        f.kind === "text" ? MAX_TEXT_LENGTH : f.kind === "long_text" ? MAX_LONG_TEXT_LENGTH : 0;
      if (
        typeof f.maxLength !== "number" ||
        !Number.isInteger(f.maxLength) ||
        f.maxLength < 1 ||
        f.maxLength > cap
      ) {
        issues.add(
          [...at, "maxLength"],
          "invalid_number",
          "maxLength is a whole number, for text subfields only.",
        );
      }
    }
  });
}

/** A subfield as a field definition of its own, to check its value with the field checks. */
export function subfieldDefinition(group: FieldDefinition, sub: GroupSubfield): FieldDefinition {
  // Null-prototype, as valueFitsField's own copy: a missing setting reads as undefined.
  return Object.assign(Object.create(null) as object, {
    key: sub.key,
    label: sub.label,
    kind: sub.kind,
    required: sub.required === true,
    repeatable: false,
    visibility: group.visibility,
    inherited: false,
    ...(sub.options === undefined ? {} : { options: sub.options }),
    ...(sub.maxLength === undefined ? {} : { maxLength: sub.maxLength }),
  });
}

/** Kinds whose fields are staff only unless they opt in (D-335; S-296, D-463). */
const STAFF_ONLY_KINDS: ReadonlySet<FieldKind> = new Set<FieldKind>(["money", "email", "phone"]);

/** A number field's `min` and `max`: finite numbers within the kind's range, min not above max. */
function checkNumberLimits(
  f: Readonly<Record<string, JsonValue | undefined>>,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  let ok = true;
  for (const prop of ["min", "max"] as const) {
    const v = f[prop];
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > MAX_FIELD_NUMBER) {
      issues.add([...path, prop], "invalid_number", `${prop} must be a number.`);
      ok = false;
    }
  }
  if (ok && typeof f.min === "number" && typeof f.max === "number" && f.min > f.max) {
    issues.add([...path, "max"], "min_above_max", "max can't be less than min.");
  }
}

/**
 * The publish rule reads one rights value from `fields.rights` and publishes
 * its URI; the note is not published (D-011, D-015, D-016). So the `rights` kind and the key `rights`
 * go together, the field holds one value, and it is public. Duplicate keys
 * are refused elsewhere, so a template has at most one rights field.
 */
function checkRightsField(
  f: Readonly<Record<string, JsonValue | undefined>>,
  kind: FieldKind,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (kind !== "rights") {
    issues.add(
      [...path, "kind"],
      "rights_key_kind",
      `The field ${shown(RIGHTS_FIELD_KEY)} must have the kind rights, because publishing reads it as the record's rights.`,
    );
    return;
  }
  if (f.key !== RIGHTS_FIELD_KEY) {
    issues.add(
      [...path, "key"],
      "rights_kind_key",
      `A rights field must use the key ${shown(RIGHTS_FIELD_KEY)}, so a template has one and publishing finds it.`,
    );
  }
  if (f.repeatable === true) {
    issues.add(
      [...path, "repeatable"],
      "rights_repeatable",
      "A record has one rights value, so the rights field can't repeat.",
    );
  }
  if (f.visibility === "staff") {
    issues.add(
      [...path, "visibility"],
      "rights_not_public",
      'The rights field is published with the record, so its visibility must be "public". Keep private rights notes in a separate staff field.',
    );
  }
}

function checkOptions(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (!Array.isArray(value) || value.length === 0) {
    issues.add(path, "required", "A list field needs at least one option.");
    return;
  }
  if (value.length > MAX_LIST_OPTIONS) {
    issues.add(path, "too_many", `A list can have at most ${String(MAX_LIST_OPTIONS)} options.`);
    return;
  }
  const seen = new Set<string>();
  (value as readonly JsonValue[]).forEach((option, i) => {
    if (!isPlainObject(option)) {
      issues.add([...path, i], "not_an_object", "Each option must be { value, label }.");
      return;
    }
    const o = ownOnly(option);
    unknownProps(o, new Set(["value", "label"]), [...path, i], "an option", issues);
    const problem = lineProblem(o.value, MAX_LABEL_LENGTH);
    if (problem !== undefined) {
      issues.add([...path, i, "value"], "invalid_option", `The option value ${problem}.`);
    } else if (typeof o.value === "string") {
      if (seen.has(o.value)) {
        issues.add([...path, i, "value"], "duplicate", `${shown(o.value)} is listed twice.`);
      }
      seen.add(o.value);
    }
    checkLabel(o.label, [...path, i, "label"], "Each option", issues);
  });
}

/** A `record_link` field's `recordKinds`: 1 to 6 distinct record kinds. */
function checkRecordKinds(
  value: JsonValue,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (!Array.isArray(value) || value.length === 0 || value.length > RECORD_KINDS.length) {
    issues.add(
      path,
      "invalid_list",
      `recordKinds must list 1 to ${String(RECORD_KINDS.length)} record kinds (${RECORD_KINDS.join(", ")}), or be left out to allow any.`,
    );
    return;
  }
  const seen = new Set<string>();
  (value as readonly JsonValue[]).forEach((kind, i) => {
    if (!isRecordKind(kind)) {
      issues.add([...path, i], "invalid_kind", `Record kinds are: ${RECORD_KINDS.join(", ")}.`);
    } else if (seen.has(kind)) {
      issues.add([...path, i], "duplicate", `${kind} is listed twice.`);
    } else {
      seen.add(kind);
    }
  });
}

/** Codes that are well formed but not a vocabulary Oculus knows (D-014). */
function checkVocabularyCodes(
  value: JsonValue,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (!Array.isArray(value)) return;
  const known: readonly string[] = VOCABULARY_CODES;
  (value as readonly JsonValue[]).forEach((code, i) => {
    if (isCode(code) && !known.includes(code)) {
      issues.add(
        [...path, i],
        "unknown_vocabulary",
        `${shown(code)} is not a vocabulary Oculus knows (${known.join(", ")}).`,
      );
    }
  });
}

/** How a kind of code is checked, and the rule in words. */
interface CodeRule {
  readonly test: (value: unknown) => value is string;
  readonly rule: string;
}
const GENERAL_CODE: CodeRule = {
  test: isCode,
  rule: "lower case letters, digits, hyphens and underscores, starting with a letter",
};
/** The identifier type key rule (D-031): a template can name only a type that could exist. */
const IDENTIFIER_CODE: CodeRule = { test: isIdentifierTypeKey, rule: IDENTIFIER_TYPE_KEY_RULE };
/** Stored templates only: the old rule, hyphens allowed (`validateLegacyTemplate`). */
const LEGACY_IDENTIFIER_CODE: CodeRule = GENERAL_CODE;

function checkCodes(
  value: JsonValue,
  path: readonly (string | number)[],
  what: string,
  issues: IssueList,
  rule: CodeRule = GENERAL_CODE,
): void {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ALLOWED_CODES) {
    issues.add(
      path,
      "invalid_list",
      `This must list 1 to ${String(MAX_ALLOWED_CODES)} ${what} codes, or be left out to allow any.`,
    );
    return;
  }
  const seen = new Set<string>();
  (value as readonly JsonValue[]).forEach((code, i) => {
    if (!rule.test(code)) {
      issues.add(
        [...path, i],
        "invalid_code",
        `${/^[aeiou]/.test(what) ? "An" : "A"} ${what} code is ${rule.rule}.`,
      );
    } else if (seen.has(code)) {
      issues.add([...path, i], "duplicate", `${shown(code)} is listed twice.`);
    } else {
      seen.add(code);
    }
  });
}

function checkStandards(
  value: JsonValue,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_STANDARD_MAPPINGS) {
    issues.add(
      path,
      "invalid_list",
      `standards must list 1 to ${String(MAX_STANDARD_MAPPINGS)} mappings, or be left out.`,
    );
    return;
  }
  const seen = new Set<string>();
  (value as readonly JsonValue[]).forEach((mapping, i) => {
    if (!isPlainObject(mapping)) {
      issues.add(
        [...path, i],
        "not_an_object",
        "Each mapping must be { standard, element, uri? }.",
      );
      return;
    }
    const m = ownOnly(mapping);
    unknownProps(m, new Set(["standard", "element", "uri"]), [...path, i], "a mapping", issues);
    if (!isCode(m.standard)) {
      issues.add(
        [...path, i, "standard"],
        "invalid_code",
        "The standard is a short code such as dacs, spectrum or dcterms.",
      );
    }
    const problem = lineProblem(m.element, MAX_LABEL_LENGTH);
    if (problem !== undefined) {
      issues.add([...path, i, "element"], "invalid_element", `The element ${problem}.`);
    }
    if (m.uri !== undefined) checkUrl(m.uri, [...path, i, "uri"], issues);
    if (typeof m.standard === "string" && typeof m.element === "string") {
      // JSON keeps the two parts apart whatever characters they contain.
      const pair = JSON.stringify([m.standard, m.element]);
      if (seen.has(pair)) {
        issues.add([...path, i], "duplicate", "This mapping is listed twice.");
      }
      seen.add(pair);
    }
  });
}

function checkLabel(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  who: string,
  issues: IssueList,
): void {
  const problem = lineProblem(value, MAX_LABEL_LENGTH);
  if (problem !== undefined)
    issues.add(path, "invalid_label", `${who} needs a label that ${problem}.`);
}

function checkHelp(value: JsonValue, path: readonly (string | number)[], issues: IssueList): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(path, "invalid_text", "This must be text, or be left out.");
  } else if (value.length > MAX_HELP_LENGTH) {
    issues.add(path, "too_long", `This can be at most ${String(MAX_HELP_LENGTH)} characters.`);
  }
}

// ---------------------------------------------------------------------------
// The template registry: an organization's templates, found by key.

/** The most templates one registry from `indexTemplates` may hold. */
export const MAX_REGISTRY_TEMPLATES = 1000;

/**
 * An organization's templates, each validated once and found by its key,
 * from `indexTemplates`. Opaque and frozen: one consistent snapshot, which
 * must be built again after any template is edited. Anything else passed as
 * one is not a registry.
 */
export interface TemplateRegistry {
  /** How many templates it holds. */
  readonly size: number;
}

/** Registries made by `indexTemplates`, with their validated templates by key. */
const REGISTRIES = new WeakMap<object, ReadonlyMap<string, FieldTemplate>>();

/** True when `template` and `record` belong to the same organization. */
function sameOrganization(template: FieldTemplate, record: CatalogRecord): boolean {
  return oneOrganization([template, record]) === template.organizationId;
}

// Names no template key: the template is another organization's, and its
// keys are that organization's business (S-008).
const WRONG_ORGANIZATION = () =>
  issue(
    ["organizationId"],
    "wrong_organization",
    "The template belongs to another organization than this record. Each organization uses only its own templates.",
  );

/**
 * Validate a list of templates once and index them by key, for
 * `checkRecordAgainstTemplate`, `effectiveRecord` and `publicOutput`. Each
 * template is validated (copied) now, so later changes to the caller's
 * objects are not seen. Any invalid template, a key used twice, a hole,
 * getter or Proxy refuses the whole list: a registry that quietly left one
 * out could not say which template a record follows. The keys come from the
 * templates themselves, never from a separate map that could disagree with
 * them. All the templates must belong to one organization
 * (`mixed_organizations`, checked first, so no issue ever quotes another
 * organization's template): a registry is one organization's templates.
 * Never throws.
 */
export function indexTemplates(templates: unknown): Validated<TemplateRegistry> {
  try {
    if (types.isProxy(templates) || !Array.isArray(templates)) {
      return refused([], "not_a_list", "The templates must be given as a list.");
    }
    const length = templates.length;
    if (length > MAX_REGISTRY_TEMPLATES) {
      return refused(
        [],
        "too_many",
        `A registry can hold at most ${String(MAX_REGISTRY_TEMPLATES)} templates.`,
      );
    }
    // Read each slot as a plain data property, so a getter can't run. The
    // organization is checked before any template is validated, so a list
    // mixing in another organization's templates gets no message naming
    // their keys (S-009a). An entry that doesn't say whose it is counts as
    // mixed only beside others; alone, validation says what is wrong.
    const items: unknown[] = [];
    for (let i = 0; i < length; i += 1) {
      const slot = Object.getOwnPropertyDescriptor(templates, i);
      items.push(slot !== undefined && "value" in slot ? slot.value : undefined);
    }
    if (items.length > 1 && oneOrganization(items) === "mixed") {
      return { ok: false, issues: [mixedOrganizationsIssue([], "These templates")] };
    }
    const byKey = new Map<string, FieldTemplate>();
    const owners: FieldTemplate[] = [];
    const issues = new IssueList();
    for (let i = 0; i < length && !issues.full; i += 1) {
      const given = items[i];
      const checked = validateTemplate(given);
      if (!checked.ok) {
        for (const found of checked.issues) {
          issues.add([i, ...found.path], found.code, found.message);
        }
        continue;
      }
      const key = checked.value.key;
      if (byKey.has(key)) {
        issues.add(
          [i, "key"],
          "duplicate_key",
          `More than one template has the key ${shown(key)}.`,
        );
        continue;
      }
      byKey.set(key, checked.value);
      owners.push(checked.value);
    }
    if (issues.count > 0) return { ok: false, issues: issues.items };
    if (oneOrganization(owners) === "mixed") {
      return { ok: false, issues: [mixedOrganizationsIssue([], "These templates")] };
    }
    const registry: TemplateRegistry = Object.freeze({ size: byKey.size });
    REGISTRIES.set(registry, byKey);
    return { ok: true, value: registry };
  } catch {
    return refused([], "unreadable", "The templates could not be read as plain data.");
  }
}

/** True if `value` is a registry made by `indexTemplates`. */
export function isTemplateRegistry(value: unknown): value is TemplateRegistry {
  return typeof value === "object" && value !== null && REGISTRIES.has(value);
}

/**
 * The validated template with `key` in a registry from `indexTemplates`, or
 * undefined when `registry` is not one or holds no such key. For
 * `record-types.ts` (not exported from the package). Never throws.
 */
export function registeredTemplate(registry: unknown, key: string): FieldTemplate | undefined {
  if (!isTemplateRegistry(registry)) return undefined;
  return REGISTRIES.get(registry)?.get(key);
}

/**
 * The organization whose templates a registry from `indexTemplates` holds,
 * or undefined when `registry` is not one or is empty. For `record-types.ts`
 * (not exported from the package). Never throws.
 */
export function templateRegistryOrganization(registry: unknown): OrganizationId | undefined {
  if (!isTemplateRegistry(registry)) return undefined;
  for (const template of REGISTRIES.get(registry)?.values() ?? []) return template.organizationId;
  return undefined;
}

function refused(
  path: readonly (string | number)[],
  code: string,
  message: string,
): { readonly ok: false; readonly issues: readonly Issue[] } {
  return { ok: false, issues: [issue(path, code, message)] };
}

/**
 * The record's `templateKey`. Every record names one (T-012b): a record with
 * no own `templateKey` property is refused (`no_template_key`), and an own
 * property that is undefined, a getter or anything not a valid key is
 * refused (`invalid_template_key`), so a record is never checked against a
 * template it doesn't name. For this module, `effective.ts` and
 * `public-output.ts` (not exported from the package). Never runs a getter;
 * never throws.
 */
export function storedTemplateKey(record: unknown): Validated<string> {
  try {
    if (typeof record !== "object" || record === null || types.isProxy(record)) {
      return refused([], "invalid_record", "This is not a record. Check it with validateRecord.");
    }
    const d = Object.getOwnPropertyDescriptor(record, "templateKey");
    if (d === undefined) {
      return refused(
        ["templateKey"],
        "no_template_key",
        "This record doesn't say which template it follows, so its template can't be found. Give it a templateKey.",
      );
    }
    const value: unknown = "value" in d ? d.value : undefined;
    if (!("value" in d) || !isTemplateKey(value)) {
      return refused(
        ["templateKey"],
        "invalid_template_key",
        "The record's templateKey is not a valid template key, so its template can't be found.",
      );
    }
    return { ok: true, value };
  } catch {
    return refused([], "unreadable", "The record's template could not be found.");
  }
}

/**
 * The validated template `record` follows: from a registry, the one its
 * `templateKey` names; otherwise `given`, validated, which must have the
 * record's `templateKey` as its key. Either way the template
 * must belong to the record's organization (`wrong_organization`). For this module,
 * `effective.ts` and `public-output.ts` (not exported from the package).
 * The organization is checked before any key is looked up or compared, so
 * the answer never says which keys another organization's templates or
 * registry hold, and no message names another organization's key (S-008).
 * Messages name template keys only, never a record's title or values.
 * Never throws.
 */
export function templateOfRecord(record: CatalogRecord, given: unknown): Validated<FieldTemplate> {
  try {
    const key = storedTemplateKey(record);
    if (!key.ok) return key;
    const stored = key.value;
    const registered = isTemplateRegistry(given) ? REGISTRIES.get(given) : undefined;
    if (registered !== undefined) {
      // A registry is one organization's templates. Refuse another
      // organization's before looking anything up in it, so the answer
      // doesn't depend on which keys it holds.
      const owner = templateRegistryOrganization(given);
      if (owner !== undefined && owner !== organizationIdOf(record)) {
        return { ok: false, issues: [WRONG_ORGANIZATION()] };
      }
      const template = registered.get(stored);
      if (template === undefined) {
        return refused(
          ["templateKey"],
          "unknown_template",
          `There is no template with the key ${shown(stored)} in the registry.`,
        );
      }
      if (!sameOrganization(template, record)) {
        return { ok: false, issues: [WRONG_ORGANIZATION()] };
      }
      return { ok: true, value: template };
    }
    const checked = validateTemplate(given);
    if (!checked.ok) {
      return refused(
        [],
        "invalid_template",
        "The template is not valid, so the record can't be checked against it. Check it with validateTemplate.",
      );
    }
    // The organization first: a mismatch message names the template's key,
    // which must never be another organization's (S-008).
    if (!sameOrganization(checked.value, record)) {
      return { ok: false, issues: [WRONG_ORGANIZATION()] };
    }
    if (checked.value.key !== stored) {
      return refused(
        ["templateKey"],
        "template_mismatch",
        `This record follows the template ${shown(stored)}, not ${shown(checked.value.key)}, so it can't be checked against that one.`,
      );
    }
    return checked;
  } catch {
    return refused([], "unreadable", "The record's template could not be found.");
  }
}

// ---------------------------------------------------------------------------
// Checking a record against its template.

/** A problem a plugged-in checker found, relative to the value it was given. */
export interface FieldProblem {
  readonly code: string;
  readonly message: string;
  /** Where inside the value, e.g. `["uri"]`. Empty or missing for the whole value. */
  readonly path?: readonly (string | number)[];
}

/**
 * Extra checks for one field kind, run on each value after its structure
 * passed. This is how identifier types (T-004), rights statements (T-007),
 * vocabularies (T-009) and place records plug in. Returns no problems for a
 * good value. A checker that throws or returns something else makes the
 * value fail with `check_failed`, never pass.
 */
export type FieldValueChecker = (
  value: JsonValue,
  field: FieldDefinition,
  record: CatalogRecord,
) => readonly FieldProblem[];

export interface TemplateCheckOptions {
  /**
   * Checkers by field kind. One given here replaces the default for its kind
   * (`rights` has one). Leaving a kind out, or giving `undefined`, keeps the
   * default, so a default can't be switched off by accident; to skip a check
   * on purpose, pass a checker that returns `[]`. Values of the `identifier`
   * and `record_link` kinds are refused (`unchecked`) unless a checker is
   * given.
   */
  readonly checkers?: Readonly<Partial<Record<FieldKind, FieldValueChecker | undefined>>>;
  /**
   * Don't report a missing required field that is `inherited`, because a
   * unit higher up may supply it. Use when saving one unit; check the
   * effective record (T-008) with this off.
   */
  readonly allowMissingInherited?: boolean;
  /**
   * Smart forms (T-194, D-612): check the template's show-when and
   * calculation rules. On unless `false`; turned off only by checks of a
   * partial set of values (a public view, inherited values), which can't
   * see every field a rule reads.
   */
  readonly smartRules?: boolean;
  /**
   * The record's values as stored before this save (T-194): a field its
   * show-when rule hides may keep exactly the value it had here. Left out
   * for a new record, when no hidden field may hold a value.
   */
  readonly previousFields?: Readonly<Record<string, JsonValue>>;
}

/**
 * Check a record's `fields` against its template. The record must already
 * be validated (`validateRecord`). The template is validated again here, so
 * a template that never went through `validateTemplate` fails closed with
 * `invalid_template` instead of letting values through. Returns every
 * problem found, or an empty list. Never throws.
 *
 * In place of the template, a registry from `indexTemplates` may be given:
 * the template is then the one the record's `templateKey` names
 * (`unknown_template` if the registry doesn't have it; a record with no
 * `templateKey` is not a valid record, `invalid_record`). A template given directly must have the record's `templateKey`
 * as its key (`template_mismatch`).
 * The template must belong to the record's organization
 * (`wrong_organization`, D-030).
 *
 * Optional settings, in the template and in `options`, are read only as own
 * properties, so a polluted `Object.prototype` can't change them.
 */
export function checkRecordAgainstTemplate(
  record: CatalogRecord,
  untrustedTemplate: FieldTemplate | TemplateRegistry,
  options: TemplateCheckOptions = {},
): Issue[] {
  const issues = new IssueList();
  try {
    // The record is validated here too, so a hand-made record (a templateKey
    // that is missing, undefined or a getter, say) is refused.
    const valid = validateRecord(record);
    if (!valid.ok) {
      issues.add(
        [],
        "invalid_record",
        "The record is not valid, so it can't be checked against a template. Check it with validateRecord.",
      );
      return issues.items;
    }
    record = valid.value;
    const found = templateOfRecord(record, untrustedTemplate);
    if (!found.ok) return [...found.issues];
    const template = found.value;
    const settings: CheckSettings = {
      allowMissingInherited: ownValue(options, "allowMissingInherited") === true,
      checkers: ownValue(options, "checkers"),
    };
    if (!template.appliesTo.includes(record.kind)) {
      issues.add(
        ["kind"],
        "wrong_template",
        `The template ${shown(template.key)} is not for ${record.kind} records.`,
      );
      return issues.items;
    }
    // Null-prototype copies: an optional setting that isn't there reads as
    // undefined, never as something inherited.
    const fields = template.fields.map(
      (f) => Object.freeze(Object.assign(Object.create(null) as object, f)) as FieldDefinition,
    );
    const byKey = new Map<string, FieldDefinition>();
    for (const field of fields) byKey.set(field.key, field);
    // Smart forms (T-194, D-612): a hidden field is never required.
    const smart = ownValue(options, "smartRules") !== false && hasSmartRules(template);
    const hidden: ReadonlySet<string> = smart
      ? hiddenFields(template, record.fields)
      : new Set<string>();
    if (smart) {
      checkSmartValues(
        template,
        record.fields,
        ownValue(options, "previousFields"),
        hidden,
        issues,
      );
    }

    for (const key of Object.keys(record.fields)) {
      if (!byKey.has(key)) {
        issues.add(
          ["fields", key],
          "unknown_field",
          `${shown(key)} is not a field in the template ${shown(template.key)}.`,
        );
      }
    }

    for (const field of fields) {
      if (issues.full) break;
      const path = ["fields", field.key];
      const value = Object.hasOwn(record.fields, field.key) ? record.fields[field.key] : undefined;
      if (value === undefined) {
        if (
          field.required &&
          !hidden.has(field.key) &&
          !(field.inherited && settings.allowMissingInherited)
        ) {
          issues.add(path, "required", `${shown(field.label)} is required.`);
        }
        continue;
      }
      if (value === null) {
        issues.add(path, "empty_value", `${shown(field.label)} is empty. Leave it out instead.`);
        continue;
      }
      if (field.repeatable) {
        checkRepeated(value, field, path, record, settings, issues);
      } else if (Array.isArray(value)) {
        issues.add(path, "not_repeatable", `${shown(field.label)} takes one value, not a list.`);
      } else {
        checkOne(value, field, path, record, settings, issues);
      }
    }
  } catch {
    issues.add([], "unreadable", "This record could not be checked against its template.");
  }
  return issues.items;
}

function checkRepeated(
  value: JsonValue,
  field: FieldDefinition,
  path: readonly (string | number)[],
  record: CatalogRecord,
  settings: CheckSettings,
  issues: IssueList,
): void {
  if (!Array.isArray(value)) {
    issues.add(path, "not_a_list", `${shown(field.label)} repeats, so its value must be a list.`);
    return;
  }
  const list = value as readonly JsonValue[];
  if (list.length === 0) {
    issues.add(
      path,
      "empty_value",
      `${shown(field.label)} is an empty list. Leave it out instead.`,
    );
    return;
  }
  if (list.length > MAX_REPEATS) {
    issues.add(
      path,
      "too_many",
      `${shown(field.label)} can hold at most ${String(MAX_REPEATS)} values.`,
    );
    return;
  }
  const seen = new Set<string>();
  list.forEach((item, i) => {
    if (issues.full) return;
    const before = issues.count;
    if (item === null || Array.isArray(item)) {
      issues.add([...path, i], "invalid_value", "Each value in the list must be a single value.");
      return;
    }
    checkOne(item, field, [...path, i], record, settings, issues);
    if (issues.count > before) return;
    // Exact repeats only: the same object with its keys in another order
    // isn't caught, which is harmless.
    const text = JSON.stringify(item);
    if (seen.has(text)) issues.add([...path, i], "duplicate", "This value is listed twice.");
    seen.add(text);
  });
}

function checkOne(
  value: JsonValue,
  field: FieldDefinition,
  path: readonly (string | number)[],
  record: CatalogRecord,
  settings: CheckSettings,
  issues: IssueList,
): void {
  const before = issues.count;
  checkShape(value, field, path, issues);
  if (issues.count > before) return;
  const given = ownValue(settings.checkers, field.kind);
  const checker = given === undefined ? defaultChecker(field.kind) : given;
  if (checker === undefined) {
    const needs = CHECKER_REQUIRED.get(field.kind);
    if (needs !== undefined) {
      issues.add(
        path,
        "unchecked",
        `${shown(field.label)} can't be checked without ${needs}, so it can't be accepted.`,
      );
    }
    return;
  }
  let problems: unknown;
  try {
    problems =
      typeof checker === "function"
        ? (checker as FieldValueChecker)(value, field, record)
        : undefined;
  } catch {
    problems = undefined;
  }
  if (!Array.isArray(problems)) {
    issues.add(path, "check_failed", `${shown(field.label)} could not be checked.`);
    return;
  }
  for (const p of problems as readonly unknown[]) {
    if (
      !isPlainObject(p) ||
      typeof p.code !== "string" ||
      typeof p.message !== "string" ||
      (p.path !== undefined && !Array.isArray(p.path))
    ) {
      issues.add(path, "check_failed", `${shown(field.label)} could not be checked.`);
      return;
    }
    const sub = (p.path ?? []) as readonly unknown[];
    const parts = sub.filter(
      (x): x is string | number => typeof x === "string" || Number.isInteger(x),
    );
    if (parts.length !== sub.length) {
      issues.add(path, "check_failed", `${shown(field.label)} could not be checked.`);
      return;
    }
    issues.add([...path, ...parts], p.code, p.message);
  }
}

/**
 * True when `value` has the structure `field` takes as it is now: a list of
 * 1 to MAX_REPEATS values for a repeatable field, one value otherwise, each
 * passing the built-in check for the field's kind. No checkers run. For
 * `effective.ts` and the EAD staff export (T-059b), so a value stored under
 * an older version of the field (a record link kept in a field since made
 * text) never reaches a public view. Never throws.
 */
export function valueFitsField(value: JsonValue, field: FieldDefinition): boolean {
  try {
    // A null-prototype copy, as checkRecordAgainstTemplate uses: an optional
    // setting that isn't there reads as undefined, never as something inherited.
    const def = Object.freeze(
      Object.assign(Object.create(null) as object, field),
    ) as FieldDefinition;
    const issues = new IssueList();
    const one = (item: JsonValue): void => {
      if (item === null || Array.isArray(item)) {
        issues.add([], "invalid_value", "not a single value");
        return;
      }
      checkShape(item, def, [], issues);
    };
    if (def.repeatable) {
      if (!Array.isArray(value) || value.length === 0 || value.length > MAX_REPEATS) return false;
      for (const item of value as readonly JsonValue[]) one(item);
    } else {
      one(value);
    }
    return issues.count === 0;
  } catch {
    return false;
  }
}

/** The built-in structure check for one value of `field`'s kind. */
function checkShape(
  value: JsonValue,
  field: FieldDefinition,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  const label = shown(field.label);
  if (isNewFieldKind(field.kind)) {
    checkNewKindValue(field.kind, value, field, path, label, issues);
    return;
  }
  switch (field.kind) {
    case "text": {
      const max = field.maxLength ?? MAX_TEXT_LENGTH;
      const problem = lineProblem(value, max);
      if (problem !== undefined) issues.add(path, "invalid_text", `${label} ${problem}.`);
      return;
    }
    case "long_text": {
      const max = field.maxLength ?? MAX_LONG_TEXT_LENGTH;
      if (typeof value !== "string") {
        issues.add(path, "not_text", `${label} must be text.`);
      } else if (value.trim().length === 0) {
        issues.add(path, "empty_value", `${label} is empty. Leave it out instead.`);
      } else if (value.length > max) {
        issues.add(path, "too_long", `${label} can be at most ${String(max)} characters.`);
      }
      return;
    }
    case "date": {
      const parsed = parseEdtf(value);
      if (!parsed.ok) {
        const first = parsed.issues[0];
        issues.add(
          path,
          "invalid_date",
          `${label} must be an EDTF date such as 1909, 1909~ or 195X${first === undefined ? "" : `: ${first.message}`}`,
        );
      }
      return;
    }
    case "list": {
      const allowed = (field.options ?? []).some((o) => o.value === value);
      if (!allowed) {
        issues.add(path, "not_an_option", `${label} must be one of the template's options.`);
      }
      return;
    }
    case "controlled_term": {
      const v = objectValue(value, ["label", "uri", "vocabulary"], path, label, issues);
      if (v === undefined) return;
      requiredLine(v.label, [...path, "label"], "The term", issues);
      if (v.uri !== undefined) checkUrl(v.uri, [...path, "uri"], issues);
      if (v.vocabulary !== undefined) {
        checkAllowedCode(
          v.vocabulary,
          field.vocabularies,
          [...path, "vocabulary"],
          "vocabulary",
          issues,
        );
      } else if (field.vocabularies !== undefined && !field.vocabularies.includes("local")) {
        // No vocabulary means a local term (D-014).
        issues.add(
          [...path, "vocabulary"],
          "required",
          `This field takes terms from ${field.vocabularies.join(", ")}, not local terms, so the term needs its vocabulary.`,
        );
      }
      return;
    }
    case "identifier": {
      const v = objectValue(value, ["type", "value"], path, label, issues);
      if (v === undefined) return;
      checkAllowedCode(
        v.type,
        field.identifierTypes,
        [...path, "type"],
        "identifier type",
        issues,
        IDENTIFIER_CODE,
      );
      requiredLine(v.value, [...path, "value"], "The identifier", issues);
      return;
    }
    case "link": {
      const v = objectValue(value, ["url", "label"], path, label, issues);
      if (v === undefined) return;
      if (v.url === undefined) issues.add([...path, "url"], "required", "A link needs a url.");
      else checkUrl(v.url, [...path, "url"], issues);
      if (v.label !== undefined)
        requiredLine(v.label, [...path, "label"], "The link label", issues);
      return;
    }
    case "rights": {
      const v = objectValue(value, ["uri", "note"], path, label, issues);
      if (v === undefined) return;
      if (v.uri === undefined) {
        issues.add(
          [...path, "uri"],
          "required",
          "A rights value needs the statement or license URI.",
        );
      } else {
        checkUrl(v.uri, [...path, "uri"], issues);
      }
      if (v.note !== undefined) checkHelp(v.note, [...path, "note"], issues);
      return;
    }
    case "place": {
      const v = objectValue(value, ["label", "uri", "recordId"], path, label, issues);
      if (v === undefined) return;
      requiredLine(v.label, [...path, "label"], "The place", issues);
      if (v.uri !== undefined) checkUrl(v.uri, [...path, "uri"], issues);
      if (v.recordId !== undefined && !isRecordId(v.recordId)) {
        issues.add([...path, "recordId"], "invalid_id", "recordId must be a record ID.");
      }
      return;
    }
    case "group": {
      const subs = field.subfields ?? [];
      const v = objectValue(
        value,
        subs.map((sub) => sub.key),
        path,
        label,
        issues,
      );
      if (v === undefined) return;
      let any = false;
      for (const sub of subs) {
        const item = v[sub.key];
        if (item === undefined) {
          if (sub.required === true) {
            issues.add([...path, sub.key], "required", `${shown(sub.label)} is required.`);
          }
          continue;
        }
        any = true;
        checkShape(item, subfieldDefinition(field, sub), [...path, sub.key], issues);
      }
      if (!any) issues.add(path, "empty_group", `${label} needs at least one value.`);
      return;
    }
    case "record_link": {
      const v = objectValue(
        value,
        ["recordId", "label", "relation", "role", "date", "note"],
        path,
        label,
        issues,
      );
      if (v === undefined) return;
      // Details on the link (T-155c, D-318): a role, a date, a note. Public
      // output writes none of them; the note is staff-only wherever it goes.
      if (v.role !== undefined) requiredLine(v.role, [...path, "role"], "The link's role", issues);
      if (v.date !== undefined && !parseEdtf(v.date).ok) {
        issues.add(
          [...path, "date"],
          "invalid_date",
          "The link's date is an EDTF date, such as 1921 or 1921-05.",
        );
      }
      if (
        v.note !== undefined &&
        (typeof v.note !== "string" || v.note.trim() === "" || v.note.length > 2000)
      ) {
        issues.add(
          [...path, "note"],
          "invalid_text",
          "The link's note is text of at most 2,000 characters; leave it out when there is none.",
        );
      }
      // T-155b1 (D-318): the relationship type, checked against the
      // organization's types by the record link checker.
      if (
        v.relation !== undefined &&
        (typeof v.relation !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(v.relation))
      ) {
        issues.add(
          [...path, "relation"],
          "invalid_relation",
          "relation is a relationship type's key.",
        );
      }
      if (v.recordId === undefined) {
        issues.add(
          [...path, "recordId"],
          "required",
          "A record link needs the ID of the record it links to.",
        );
      } else if (!isRecordId(v.recordId)) {
        issues.add([...path, "recordId"], "invalid_id", "recordId must be a record ID.");
      }
      requiredLine(v.label, [...path, "label"], "The link's label", issues);
      return;
    }
    default:
      // Unreachable for a validated template; fail closed if it ever happens.
      issues.add(
        path,
        "invalid_kind",
        "This field's kind is unknown, so no value can be accepted.",
      );
  }
}

/**
 * The checker that runs when the caller gives none for the kind (D-014,
 * D-015). A function, not a table built at load time, because
 * vocabularies.ts and this module import each other.
 */
function defaultChecker(kind: FieldKind): FieldValueChecker | undefined {
  if (kind === "rights") return checkRightsValue;
  if (kind === "controlled_term") return controlledTermChecker;
  return undefined;
}
/**
 * Kinds whose values are refused when no checker is given, because no default
 * can exist, with what the checker needs.
 */
const CHECKER_REQUIRED: ReadonlyMap<FieldKind, string> = new Map<FieldKind, string>([
  [
    "identifier",
    "the organization's identifier types. Pass checkers.identifier (makeIdentifierChecker)",
  ],
  [
    "record_link",
    "the organization's records, to find the record it links to. Pass checkers.record_link (makeRecordLinkChecker)",
  ],
]);

interface CheckSettings {
  readonly allowMissingInherited: boolean;
  readonly checkers: unknown;
}

/** `obj[key]` if it is an own property of an object, otherwise undefined. */
function ownValue(obj: unknown, key: string): unknown {
  if (typeof obj !== "object" || obj === null || !Object.hasOwn(obj, key)) return undefined;
  return (obj as Record<string, unknown>)[key];
}

function objectValue(
  value: JsonValue,
  allowed: readonly string[],
  path: readonly (string | number)[],
  label: string,
  issues: IssueList,
): Readonly<Record<string, JsonValue | undefined>> | undefined {
  if (!isPlainObject(value)) {
    issues.add(path, "not_an_object", `${label} must be { ${allowed.join(", ")} }.`);
    return undefined;
  }
  const v = ownOnly(value);
  const before = issues.count;
  unknownProps(v, new Set(allowed), path, `${label}'s value`, issues);
  return issues.count > before ? undefined : v;
}

function requiredLine(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  who: string,
  issues: IssueList,
): void {
  const problem = lineProblem(value, MAX_SHORT_TEXT_LENGTH);
  if (problem !== undefined) issues.add(path, "invalid_text", `${who} ${problem}.`);
}

function checkAllowedCode(
  value: JsonValue | undefined,
  allowed: readonly string[] | undefined,
  path: readonly (string | number)[],
  what: string,
  issues: IssueList,
  rule: CodeRule = GENERAL_CODE,
): void {
  if (value === undefined) {
    issues.add(path, "required", `This value needs a ${what}.`);
  } else if (!rule.test(value)) {
    issues.add(path, "invalid_code", `The ${what} is a code of ${rule.rule}.`);
  } else if (allowed !== undefined && !allowed.includes(value)) {
    issues.add(
      path,
      "not_allowed",
      `${shown(value)} is not a ${what} this field allows (${allowed.join(", ")}).`,
    );
  }
}

function checkUrl(value: JsonValue, path: readonly (string | number)[], issues: IssueList): void {
  const problem = typeof value === "string" ? webUrlProblem(value) : "must be text";
  if (problem !== undefined) issues.add(path, "invalid_url", `The web address ${problem}.`);
}

// ---------------------------------------------------------------------------

/** Why `value` isn't one trimmed, non-empty line of at most `max` characters. */
function lineProblem(value: JsonValue | undefined, max: number): string | undefined {
  if (typeof value !== "string" || value.length === 0) return "must be text, and not empty";
  if (value.trim().length === 0) return "is only spaces";
  if (value !== value.trim()) return "starts or ends with spaces";
  if (LINE_BREAKS.test(value)) return "must be one line, with no tabs or line breaks";
  if (value.length > max) return `can be at most ${String(max)} characters`;
  return undefined;
}

function unknownProps(
  obj: Readonly<Record<string, JsonValue | undefined>>,
  allowed: ReadonlySet<string>,
  path: readonly (string | number)[],
  what: string,
  issues: IssueList,
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      issues.add([...path, key], "unknown_property", `${shown(key)} is not a property of ${what}.`);
    }
  }
}

/** A view of `obj` where anything not an own property reads as undefined. */
function ownOnly(
  obj: Readonly<Record<string, JsonValue>>,
): Readonly<Record<string, JsonValue | undefined>> {
  const view = Object.create(null) as Record<string, JsonValue | undefined>;
  for (const key of Object.keys(obj)) view[key] = obj[key];
  return view;
}

// ---------------------------------------------------------------------------
// Smart forms (T-194, D-612): fields shown only when another field passes a
// test, and fields that fill themselves. Rules are data in the template,
// checked here, and evaluated by the same functions in the editor, imports
// and the server's check. Kept in this module (not one of its own) so the
// one-request start-up loads no extra module.

const SHOW_WHEN_KEYS: ReadonlySet<string> = new Set(["field", "test", "value", "values"]);
const CALCULATION_KEYS: ReadonlySet<string> = new Set(["kind", "fields", "separator"]);
/** Kinds whose value `equals` and `not_equals` compare: one plain value each. */
const COMPARABLE_KINDS: ReadonlySet<FieldKind> = new Set<FieldKind>([
  "text",
  "list",
  "number",
  "yes_no",
]);
/** Kinds a `one_of` test reads: text values. */
const ONE_OF_KINDS: ReadonlySet<FieldKind> = new Set<FieldKind>(["text", "list"]);
/** Kinds a `join` may take parts from: values that read as one line of text. */
const JOIN_PART_KINDS: ReadonlySet<FieldKind> = new Set<FieldKind>([
  "text",
  "list",
  "date",
  "number",
]);
const MAX_SEPARATOR_LENGTH = 10;
const CALCULATION_SOURCES: Readonly<Record<CalculationKind, readonly [number, number]>> = {
  sum: [2, 20],
  years_between: [2, 2],
  days_between: [2, 2],
  join: [2, 10],
};

/**
 * The smart rules of fields that already passed one by one: each rule names
 * another field of the template of a kind its test or calculation can read;
 * no rule chain loops back; a calculated field is one value, not inherited,
 * and isn't itself a source of a calculation.
 */
function checkSmartRules(fields: readonly JsonValue[], issues: IssueList): void {
  const byKey = new Map<string, Readonly<Record<string, JsonValue | undefined>>>();
  for (const f of fields) {
    if (isPlainObject(f) && typeof f.key === "string") byKey.set(f.key, ownOnly(f));
  }
  const calculated = new Set<string>();
  for (const f of byKey.values()) {
    if (f.calculate !== undefined && typeof f.key === "string") calculated.add(f.key);
  }
  fields.forEach((raw, i) => {
    if (issues.full || !isPlainObject(raw)) return;
    const f = ownOnly(raw);
    const path = ["fields", i];
    const key = typeof f.key === "string" ? f.key : "";
    if (f.showWhen !== undefined) {
      checkShowWhen(f.showWhen, key, byKey, [...path, "showWhen"], issues);
      if (key === RIGHTS_FIELD_KEY || f.kind === "rights") {
        issues.add(
          [...path, "showWhen"],
          "not_for_rights",
          "The rights field is always shown, so it can't have a show-when rule.",
        );
      }
    }
    if (f.calculate !== undefined) {
      checkCalculation(f, byKey, calculated, [...path, "calculate"], issues);
    }
  });
  if (issues.count > 0) return;
  // A show-when chain must end: a field can't depend, through others, on itself.
  const state = new Map<string, "open" | "done">();
  const loops = (key: string): boolean => {
    const at = state.get(key);
    if (at === "done") return false;
    if (at === "open") return true;
    state.set(key, "open");
    const rule = byKey.get(key)?.showWhen;
    const next = isPlainObject(rule) && typeof rule.field === "string" ? rule.field : undefined;
    const found = next !== undefined && loops(next);
    state.set(key, "done");
    return found;
  };
  fields.forEach((raw, i) => {
    if (issues.full || !isPlainObject(raw) || typeof raw.key !== "string") return;
    if (raw.showWhen !== undefined && state.get(raw.key) === undefined && loops(raw.key)) {
      issues.add(
        ["fields", i, "showWhen"],
        "rule_loop",
        `${shown(raw.key)}'s show-when rule leads back to itself through other fields.`,
      );
    }
  });
}

/**
 * The fields that translate another (S-468, D-792), after each field passed
 * by itself: the original is a one-value text of this template and isn't
 * itself a translation, there is one translation per language, and the
 * translation follows the original in everything that decides who sees it.
 */
function checkTranslations(fields: readonly JsonValue[], issues: IssueList): void {
  const byKey = new Map<string, Readonly<Record<string, JsonValue | undefined>>>();
  for (const f of fields) {
    if (isPlainObject(f) && typeof f.key === "string") byKey.set(f.key, ownOnly(f));
  }
  const seen = new Set<string>();
  [...byKey.values()].forEach((f, i) => {
    if (issues.full || f.translationOf === undefined) return;
    const path = ["fields", i, "translationOf"];
    const refuse = (
      code: string,
      message: string,
      at: readonly (string | number)[] = path,
    ): void => {
      issues.add(at, code, message);
    };
    if (!isPlainObject(f.translationOf)) {
      refuse("not_an_object", "translationOf must be { field, language }, or be left out.");
      return;
    }
    const of = ownOnly(f.translationOf);
    unknownProps(of, TRANSLATION_KEYS, path, "a translation", issues);
    if (typeof of.language !== "string" || !LANGUAGE_TAG.test(of.language)) {
      refuse(
        "invalid_language",
        "language must be a language tag in lower case, such as es or es-mx.",
        [...path, "language"],
      );
      return;
    }
    const field = typeof of.field === "string" ? of.field : "";
    const title = field === RECORD_TITLE;
    const original = field === f.key ? undefined : byKey.get(field);
    if (!title && (original === undefined || original.translationOf !== undefined)) {
      refuse(
        "unknown_original",
        "A translation must name another field of this template that isn't itself a translation, or the title.",
        [...path, "field"],
      );
      return;
    }
    const pair = `${field}\u0000${of.language}`;
    if (seen.has(pair)) {
      refuse(
        "duplicate_translation",
        `Two fields translate ${shown(title ? "the title" : of.field)} into ${of.language}.`,
      );
    }
    seen.add(pair);
    // A list has no one value to translate: each language's could differ in number.
    if (
      f.repeatable === true ||
      original?.repeatable === true ||
      original?.calculate !== undefined ||
      f.kind !== (title ? "text" : original?.kind)
    ) {
      refuse(
        "not_translatable",
        "A translation and its original are the same kind of text, typed by a person, with one value each.",
      );
    }
    if (
      f.visibility !== (title ? "public" : original?.visibility) ||
      f.inherited !== (title ? false : original?.inherited)
    ) {
      refuse(
        "differs_from_original",
        "A translation is as public and as inherited as its original (the title is public, and never inherited).",
      );
    }
    if (
      f.required === true ||
      f.showWhen !== undefined ||
      f.calculate !== undefined ||
      f.standards !== undefined
    ) {
      refuse(
        "follows_original",
        "A translation is never required and has no rules or standards of its own: it follows its original.",
      );
    }
  });
}

function checkShowWhen(
  value: JsonValue,
  self: string,
  byKey: ReadonlyMap<string, Readonly<Record<string, JsonValue | undefined>>>,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (!isPlainObject(value)) {
    issues.add(path, "not_an_object", "showWhen must be an object, or be left out.");
    return;
  }
  const rule = ownOnly(value);
  unknownProps(rule, SHOW_WHEN_KEYS, path, "a show-when rule", issues);
  const source = typeof rule.field === "string" ? byKey.get(rule.field) : undefined;
  if (source === undefined || rule.field === self) {
    issues.add(
      [...path, "field"],
      "unknown_field",
      "A show-when rule names another field of this template.",
    );
    return;
  }
  const test = rule.test;
  if (!(SHOW_WHEN_TESTS as readonly unknown[]).includes(test)) {
    issues.add([...path, "test"], "invalid_test", `test is one of: ${SHOW_WHEN_TESTS.join(", ")}.`);
    return;
  }
  const kind = source.kind as FieldKind;
  const label = shown(typeof source.label === "string" ? source.label : "");
  if (test === "equals" || test === "not_equals") {
    if (!COMPARABLE_KINDS.has(kind)) {
      issues.add(
        [...path, "test"],
        "not_for_kind",
        `${label} is a ${kind} field; equals compares text, list, number and yes/no fields only.`,
      );
      return;
    }
    const v = rule.value;
    const fits =
      kind === "number"
        ? typeof v === "number" && Number.isFinite(v)
        : kind === "yes_no"
          ? typeof v === "boolean"
          : typeof v === "string" &&
            v.length > 0 &&
            v.length <= MAX_SHORT_TEXT_LENGTH &&
            (kind !== "list" || listHas(source, v));
    if (!fits) {
      issues.add(
        [...path, "value"],
        "invalid_value",
        kind === "list"
          ? `value must be one of ${label}'s options.`
          : `value must be a ${kind === "yes_no" ? "yes or no (true or false)" : kind} value.`,
      );
    }
    if (rule.values !== undefined) {
      issues.add([...path, "values"], "not_for_test", "values is only for the one_of test.");
    }
    return;
  }
  if (test === "one_of") {
    if (!ONE_OF_KINDS.has(kind)) {
      issues.add(
        [...path, "test"],
        "not_for_kind",
        `${label} is a ${kind} field; one_of reads text and list fields only.`,
      );
      return;
    }
    const list = rule.values;
    if (!Array.isArray(list) || list.length === 0 || list.length > MAX_SHOW_WHEN_VALUES) {
      issues.add(
        [...path, "values"],
        "invalid_values",
        `values lists 1 to ${String(MAX_SHOW_WHEN_VALUES)} values.`,
      );
    } else {
      (list as readonly JsonValue[]).forEach((v, n) => {
        if (
          typeof v !== "string" ||
          v.length === 0 ||
          v.length > MAX_SHORT_TEXT_LENGTH ||
          (kind === "list" && !listHas(source, v))
        ) {
          issues.add(
            [...path, "values", n],
            "invalid_value",
            kind === "list"
              ? `Each value must be one of ${label}'s options.`
              : "Each value is text.",
          );
        }
      });
    }
    if (rule.value !== undefined) {
      issues.add([...path, "value"], "not_for_test", "value is only for equals and not_equals.");
    }
    return;
  }
  if (rule.value !== undefined || rule.values !== undefined) {
    issues.add(path, "not_for_test", "The filled and empty tests take no value.");
  }
}

function listHas(field: Readonly<Record<string, JsonValue | undefined>>, value: string): boolean {
  const options = field.options;
  return (
    Array.isArray(options) &&
    (options as readonly JsonValue[]).some((o) => isPlainObject(o) && o.value === value)
  );
}

function checkCalculation(
  f: Readonly<Record<string, JsonValue | undefined>>,
  byKey: ReadonlyMap<string, Readonly<Record<string, JsonValue | undefined>>>,
  calculated: ReadonlySet<string>,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  const value = f.calculate;
  if (!isPlainObject(value)) {
    issues.add(path, "not_an_object", "calculate must be an object, or be left out.");
    return;
  }
  const calc = ownOnly(value);
  unknownProps(calc, CALCULATION_KEYS, path, "a calculation", issues);
  const kind = calc.kind;
  if (!(CALCULATIONS as readonly unknown[]).includes(kind)) {
    issues.add(
      [...path, "kind"],
      "invalid_calculation",
      `kind is one of: ${CALCULATIONS.join(", ")}.`,
    );
    return;
  }
  const ck = kind as CalculationKind;
  const target = f.kind as FieldKind;
  const wants: readonly FieldKind[] = ck === "join" ? ["text", "long_text"] : ["number"];
  if (!wants.includes(target)) {
    issues.add(
      path,
      "not_for_kind",
      `A ${ck} calculation fills a ${wants.join(" or ")} field, not a ${target} field.`,
    );
  }
  if (f.repeatable === true || f.inherited === true) {
    issues.add(
      path,
      "calculated_one_value",
      "A calculated field holds one value of its own: it can't repeat or be inherited.",
    );
  }
  if (calc.separator !== undefined) {
    if (ck !== "join") {
      issues.add([...path, "separator"], "not_for_calculation", "separator is only for join.");
    } else if (
      typeof calc.separator !== "string" ||
      calc.separator.length > MAX_SEPARATOR_LENGTH ||
      LINE_BREAKS.test(calc.separator)
    ) {
      issues.add(
        [...path, "separator"],
        "invalid_separator",
        `separator is at most ${String(MAX_SEPARATOR_LENGTH)} characters on one line.`,
      );
    }
  }
  const [least, most] = CALCULATION_SOURCES[ck];
  const sources = calc.fields;
  if (!Array.isArray(sources) || sources.length < least || sources.length > most) {
    issues.add(
      [...path, "fields"],
      "invalid_fields",
      least === most
        ? `A ${ck} calculation reads exactly ${String(least)} fields.`
        : `A ${ck} calculation reads ${String(least)} to ${String(most)} fields.`,
    );
    return;
  }
  const seen = new Set<string>();
  (sources as readonly JsonValue[]).forEach((key, n) => {
    const at = [...path, "fields", n];
    const source = typeof key === "string" ? byKey.get(key) : undefined;
    if (source === undefined || key === f.key) {
      issues.add(at, "unknown_field", "A calculation reads other fields of this template.");
      return;
    }
    const k = key as string;
    if (seen.has(k)) {
      issues.add(at, "duplicate", `${shown(k)} is listed twice.`);
      return;
    }
    seen.add(k);
    if (calculated.has(k)) {
      issues.add(
        at,
        "calculated_source",
        `${shown(k)} is calculated itself, so it can't be read here.`,
      );
      return;
    }
    const sk = source.kind as FieldKind;
    const ok =
      ck === "sum"
        ? sk === "number"
        : ck === "join"
          ? JOIN_PART_KINDS.has(sk) && source.repeatable !== true
          : sk === "date" && source.repeatable !== true;
    if (!ok) {
      issues.add(
        at,
        "not_for_kind",
        ck === "sum"
          ? `${shown(k)} isn't a number field, so it can't be added up.`
          : ck === "join"
            ? `${shown(k)} must be a text, list, date or number field holding one value.`
            : `${shown(k)} must be a date field holding one value.`,
      );
    }
  });
}

/** True when the template has any smart rule (T-194). */
export function hasSmartRules(template: FieldTemplate): boolean {
  return template.fields.some((f) => f.showWhen !== undefined || f.calculate !== undefined);
}

function isFilled(value: JsonValue | undefined): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return (value as readonly JsonValue[]).some((v) => isFilled(v));
  return true;
}

function scalarItems(value: JsonValue | undefined): readonly JsonValue[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? (value as readonly JsonValue[]) : [value];
}

function passes(rule: ShowWhen, value: JsonValue | undefined): boolean {
  switch (rule.test) {
    case "filled":
      return isFilled(value);
    case "empty":
      return !isFilled(value);
    case "equals":
      return scalarItems(value).some((v) => v === rule.value);
    case "not_equals":
      return !scalarItems(value).some((v) => v === rule.value);
    case "one_of": {
      const wanted = new Set(rule.values ?? []);
      return scalarItems(value).some((v) => typeof v === "string" && wanted.has(v));
    }
    default:
      return false;
  }
}

/**
 * The keys of the fields a record's values hide (T-194, D-612): a field is
 * hidden when its show-when test fails on the other field's value, and a
 * hidden field counts as empty for any rule that reads it. Rules that
 * don't make sense (a template that never passed `validateTemplate`) hide
 * nothing more than a loop-free walk finds. Never throws.
 */
export function hiddenFields(
  template: FieldTemplate,
  fields: Readonly<Record<string, JsonValue>>,
): ReadonlySet<string> {
  const hidden = new Set<string>();
  try {
    const byKey = new Map(template.fields.map((f) => [f.key, f]));
    const memo = new Map<string, boolean>();
    const isHidden = (key: string, depth: number): boolean => {
      const known = memo.get(key);
      if (known !== undefined) return known;
      const field = byKey.get(key);
      const rule = field?.showWhen;
      let result = false;
      // A translation is hidden with its original (S-468).
      const original = field?.translationOf?.field;
      if (original !== undefined && depth <= byKey.size) {
        result = byKey.has(original) && isHidden(original, depth + 1);
      } else if (rule !== undefined && depth <= byKey.size) {
        const sourceHidden = isHidden(rule.field, depth + 1);
        const value =
          sourceHidden || !Object.hasOwn(fields, rule.field) ? undefined : fields[rule.field];
        result = !passes(rule, value);
      }
      memo.set(key, result);
      return result;
    };
    for (const f of template.fields) if (isHidden(f.key, 0)) hidden.add(f.key);
  } catch {
    // Hide nothing more: the check refuses a template it can't read.
  }
  return hidden;
}

const DAY_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function dayNumber(value: JsonValue | undefined): number | undefined {
  if (typeof value !== "string") return undefined;
  const m = DAY_DATE.exec(value);
  if (m === null) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    return undefined;
  }
  return t / 86_400_000;
}

function joinPart(value: JsonValue | undefined, field: FieldDefinition | undefined): string {
  if (value === undefined || value === null || field === undefined) return "";
  if (field.kind === "list" && typeof value === "string") {
    return (field.options ?? []).find((o) => o.value === value)?.label ?? value;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * What a calculated field holds for these values (T-194, D-612), or
 * undefined when there is nothing to work out (no source has a value, a
 * date isn't day-precise, the result would be out of range). Hidden
 * sources count as empty. Never throws.
 */
export function calculatedValue(
  field: FieldDefinition,
  template: FieldTemplate,
  fields: Readonly<Record<string, JsonValue>>,
  hidden: ReadonlySet<string> = hiddenFields(template, fields),
): JsonValue | undefined {
  try {
    const calc = field.calculate;
    if (calc === undefined) return undefined;
    const byKey = new Map(template.fields.map((f) => [f.key, f]));
    const read = (key: string): JsonValue | undefined =>
      hidden.has(key) || !Object.hasOwn(fields, key) ? undefined : fields[key];
    switch (calc.kind) {
      case "sum": {
        let total = 0;
        let any = false;
        for (const key of calc.fields) {
          for (const v of scalarItems(read(key))) {
            if (typeof v === "number" && Number.isFinite(v)) {
              total += v;
              any = true;
            }
          }
        }
        if (!any) return undefined;
        const rounded = Math.round(total * 1e6) / 1e6;
        return Number.isFinite(rounded) && Math.abs(rounded) <= 1e12 ? rounded : undefined;
      }
      case "years_between":
      case "days_between": {
        const [fromKey, toKey] = calc.fields;
        if (fromKey === undefined || toKey === undefined) return undefined;
        const from = read(fromKey);
        const to = read(toKey);
        const a = dayNumber(from);
        const b = dayNumber(to);
        if (a === undefined || b === undefined || b < a) return undefined;
        if (calc.kind === "days_between") return b - a;
        const fm = DAY_DATE.exec(from as string);
        const tm = DAY_DATE.exec(to as string);
        if (fm === null || tm === null) return undefined;
        let years = Number(tm[1]) - Number(fm[1]);
        if (`${tm[2] ?? ""}${tm[3] ?? ""}` < `${fm[2] ?? ""}${fm[3] ?? ""}`) years -= 1;
        return years;
      }
      case "join": {
        const parts = calc.fields
          .map((key) => joinPart(read(key), byKey.get(key)))
          .filter((p) => p.length > 0);
        if (parts.length === 0) return undefined;
        return parts.join(calc.separator ?? " ");
      }
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

/**
 * The values with every shown calculated field filled in (T-194, D-612):
 * its worked-out value, or left out when there is nothing to work out.
 * Hidden fields keep whatever they hold, calculated or not; nothing else
 * changes. What the editor, imports and the service run before a save, so
 * the server's check finds the same values. Never throws; a template with no
 * calculation gives the same object back.
 */
export function fillCalculatedFields(
  template: FieldTemplate,
  fields: Readonly<Record<string, JsonValue>>,
): Readonly<Record<string, JsonValue>> {
  try {
    const calculated = template.fields.filter((f) => f.calculate !== undefined);
    if (calculated.length === 0) return fields;
    const hidden = hiddenFields(template, fields);
    const out: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
    for (const key of Object.keys(fields)) out[key] = fields[key] as JsonValue;
    let changed = false;
    for (const f of calculated) {
      if (hidden.has(f.key)) continue;
      const value = calculatedValue(f, template, fields, hidden);
      const had = Object.hasOwn(out, f.key);
      if (value === undefined) {
        if (had) {
          Reflect.deleteProperty(out, f.key);
          changed = true;
        }
      } else if (!had || JSON.stringify(out[f.key]) !== JSON.stringify(value)) {
        out[f.key] = value;
        changed = true;
      }
    }
    return changed ? Object.freeze({ ...out }) : fields;
  } catch {
    return fields;
  }
}

/** Words for a show-when rule, for the check's messages. */
function ruleWords(rule: ShowWhen, source: FieldDefinition | undefined): string {
  const label = shown(source?.label ?? rule.field);
  switch (rule.test) {
    case "filled":
      return `${label} is empty`;
    case "empty":
      return `${label} has a value`;
    case "equals":
      return `${label} isn't ${shown(String(rule.value))}`;
    case "not_equals":
      return `${label} is ${shown(String(rule.value))}`;
    default:
      return `${label} isn't one of the values the rule names`;
  }
}

/**
 * The smart rules' part of the record check (T-194, D-612): a hidden field
 * may only keep the value it had (`previous`; none for a new record), and a
 * shown calculated field must hold what its calculation works out.
 */
function checkSmartValues(
  template: FieldTemplate,
  fields: Readonly<Record<string, JsonValue>>,
  previous: unknown,
  hidden: ReadonlySet<string>,
  issues: IssueList,
): void {
  const byKey = new Map(template.fields.map((f) => [f.key, f]));
  for (const f of template.fields) {
    if (issues.full) return;
    const path = ["fields", f.key];
    const has = Object.hasOwn(fields, f.key);
    if (hidden.has(f.key)) {
      if (!has) continue;
      const before = ownValue(previous, f.key);
      if (before === undefined || JSON.stringify(before) !== JSON.stringify(fields[f.key])) {
        const rule = f.showWhen;
        issues.add(
          path,
          "hidden_field",
          `${shown(f.label)} is hidden while ${rule === undefined ? "its rule fails" : ruleWords(rule, byKey.get(rule.field))}, so it can't take a new value.`,
        );
      }
      continue;
    }
    if (f.calculate === undefined) continue;
    const expected = calculatedValue(f, template, fields, hidden);
    const value = has ? fields[f.key] : undefined;
    if (expected === undefined) {
      if (value !== undefined) {
        issues.add(
          path,
          "calculated_mismatch",
          `${shown(f.label)} fills itself, and there is nothing to work it out from yet. Leave it out.`,
        );
      }
    } else if (value === undefined || JSON.stringify(value) !== JSON.stringify(expected)) {
      issues.add(
        path,
        "calculated_mismatch",
        `${shown(f.label)} fills itself: it should be ${shown(typeof expected === "string" ? expected : JSON.stringify(expected))}.`,
      );
    }
  }
}
