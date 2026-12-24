/**
 * The Omeka S import's mapping file (T-092, D-526): which Oculus field each
 * Omeka property's values go to. Generated with sensible defaults from the
 * properties a snapshot uses (`defaultOmekaMapping`), shown to the admin,
 * who may change it, and checked against the template every time it is used
 * (`validateOmekaMapping`).
 *
 * A property goes to one of:
 * - `title`: the record's title (its first value; any other values go to the
 *   staff notes, labelled, and the report says so);
 * - `rights`: the rights setting below;
 * - `field`: a template field for its text values (`text`, `long_text` or
 *   `date`), with optionally a `link` field for its address values
 *   (`uriField`) and a `record_link` field for its links to other Omeka
 *   resources (`resourceField`).
 *
 * **Never dropped.** A property the mapping leaves out, a value of a kind its
 * target has no field for, a value that doesn't fit its field (a date that
 * isn't EDTF) and every private value (`is_public: false`) go to the staff
 * notes field as `Label: value` lines, and the report lists them.
 * Properties Oculus has no field for get one: `newFields`, added to the
 * template before the import (long text, repeatable), public unless the
 * admin makes them staff only.
 *
 * **Rights (Q-29, John 2026-12-14: A).** A rights value that is a supported
 * rights address becomes the record's statement (`{ uri }`). A text the
 * setting's `statements` names (compared without case or outer spaces)
 * becomes that statement with the words as its note. Any other text is kept
 * in `rights.noteField` (by default a new public field "Rights (from
 * Omeka)"), never turned into CC0 or another license.
 *
 * Pure. Never throws.
 */
import { isDublinCoreTerm } from "./dublin-core.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { isOmekaTerm, type OmekaResourceShape } from "./omeka-resources.js";
import { isTemplateKey } from "./records.js";
import { normalizeRightsUri } from "./rights.js";
import {
  MAX_LABEL_LENGTH,
  isFieldKey,
  type FieldDefinition,
  type FieldKind,
  type FieldTemplate,
  type FieldVisibility,
} from "./templates.js";

export const OMEKA_MAPPING_FORMAT = "oculus-omeka-mapping";
export const OMEKA_MAPPING_VERSION = 1;
/** The most properties a mapping names, new fields it adds and rights texts it maps. */
export const MAX_OMEKA_MAPPED_PROPERTIES = 1000;
export const MAX_OMEKA_NEW_FIELDS = 100;
export const MAX_OMEKA_RIGHTS_STATEMENTS = 100;
/** The default rights note field, added when the template has no such field. */
export const OMEKA_RIGHTS_NOTE_FIELD = "omeka_rights";
export const OMEKA_RIGHTS_NOTE_LABEL = "Rights (from Omeka)";
/** The default field for media kept as links or text (YouTube, oEmbed, HTML). */
export const OMEKA_MEDIA_FIELD = "omeka_media";
export const OMEKA_MEDIA_LABEL = "Online media (from Omeka)";
/** The staff notes field the starter template has. */
export const OMEKA_STAFF_NOTES_FIELD = "staff_notes";

export type OmekaPropertyTarget =
  | { readonly to: "title" }
  | { readonly to: "rights" }
  | {
      readonly to: "field";
      /** At least one of the three. */
      readonly field?: string;
      readonly uriField?: string;
      readonly resourceField?: string;
    };

/** A field the import adds to the template: long text, repeatable. */
export interface OmekaNewField {
  readonly key: string;
  readonly label: string;
  readonly visibility: FieldVisibility;
}

export interface OmekaRightsSetting {
  /** Where a rights text that isn't a statement is kept. */
  readonly noteField: string;
  /** Rights texts (as Omeka has them) to statement addresses. */
  readonly statements: Readonly<Record<string, string>>;
}

export interface OmekaMapping {
  readonly format: typeof OMEKA_MAPPING_FORMAT;
  readonly version: typeof OMEKA_MAPPING_VERSION;
  /** The template the items' records use. */
  readonly templateKey: string;
  readonly newFields: readonly OmekaNewField[];
  readonly properties: Readonly<Record<string, OmekaPropertyTarget>>;
  /** A staff-only long text field: private values and what fits nowhere else. */
  readonly staffNotesField: string;
  readonly rights: OmekaRightsSetting;
  /**
   * Where media with no file of their own go on the item's record, one line
   * each: a YouTube, oEmbed or web address as `Title: address`, HTML media
   * as its words only (tags taken out, never run). Long text, repeatable.
   */
  readonly mediaField: string;
}

/**
 * How a property is used across a snapshot's items (and item sets and media).
 * Public values only: a private one goes to the staff notes whatever the
 * mapping says, so it needs no field.
 */
export interface OmekaPropertyUse {
  readonly term: string;
  readonly label: string;
  /** Resources that have it. */
  readonly resources: number;
  readonly literals: number;
  readonly uris: number;
  readonly links: number;
}

/** Counts each property's use over `resources`, labelled from `labels` (term → label). */
export function omekaPropertyUses(
  resources: Iterable<OmekaResourceShape>,
  labels: ReadonlyMap<string, string> = new Map(),
): OmekaPropertyUse[] {
  const uses = new Map<
    string,
    { resources: number; literals: number; uris: number; links: number }
  >();
  for (const r of resources) {
    for (const [term, values] of Object.entries(r.values)) {
      const u = uses.get(term) ?? { resources: 0, literals: 0, uris: 0, links: 0 };
      u.resources += 1;
      for (const v of values) {
        if (!v.public) continue;
        if (v.kind === "literal") u.literals += 1;
        else if (v.kind === "uri") u.uris += 1;
        else u.links += 1;
      }
      uses.set(term, u);
    }
  }
  return [...uses.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([term, u]) => Object.freeze({ term, label: labels.get(term) ?? labelOf(term), ...u }));
}

/** `bibo:shortTitle` → "Short title". */
function labelOf(term: string): string {
  const local = term.slice(term.indexOf(":") + 1);
  const words = local
    .replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .replace(/[_.-]+/gu, " ")
    .trim()
    .toLowerCase();
  const label = words.length === 0 ? term : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
  return label.slice(0, MAX_LABEL_LENGTH);
}

/** `foaf:givenName` → `omeka_foaf_given_name` (at most 64 characters, unique in `taken`). */
function newFieldKey(term: string, taken: ReadonlySet<string>): string {
  const base = `omeka_${term}`
    .replace(/([a-z0-9])([A-Z])/gu, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/gu, "_")
    .replace(/_+/gu, "_")
    .replace(/_$/u, "")
    .slice(0, 60);
  let key = base;
  for (let n = 2; taken.has(key); n += 1)
    key = `${base.slice(0, 60 - String(n).length)}_${String(n)}`;
  return key;
}

const TEXT_KINDS: readonly FieldKind[] = ["text", "long_text", "date"];

function dctermOf(field: FieldDefinition): string | undefined {
  return field.standards?.find((s) => s.standard === "dcterms")?.element;
}

/**
 * The mapping Oculus suggests for `uses` and `template`: Dublin Core title
 * and rights to the record's own; each other Dublin Core term to the
 * template's public field citing that term (text, link and linked-record
 * fields alike); everything else to a new field of its own. The rights note
 * field is added when the template has none.
 */
export function defaultOmekaMapping(
  uses: readonly OmekaPropertyUse[],
  template: FieldTemplate,
): OmekaMapping {
  const taken = new Set(template.fields.map((f) => f.key));
  const newFields: OmekaNewField[] = [];
  const properties: Record<string, OmekaPropertyTarget> = {};
  const addField = (term: string, label: string): string => {
    const key = newFieldKey(term, taken);
    taken.add(key);
    newFields.push(Object.freeze({ key, label, visibility: "public" as const }));
    return key;
  };
  const hasRights = template.fields.some((f) => f.key === "rights" && f.kind === "rights");
  for (const use of uses.slice(0, MAX_OMEKA_MAPPED_PROPERTIES)) {
    // Every value is private: a public field of its own would only stand empty.
    if (use.literals + use.uris + use.links === 0) continue;
    if (use.term === "dcterms:title") {
      properties[use.term] = { to: "title" };
      continue;
    }
    if (use.term === "dcterms:rights" && hasRights) {
      properties[use.term] = { to: "rights" };
      continue;
    }
    const local = use.term.startsWith("dcterms:") ? use.term.slice(8) : undefined;
    const citing =
      local !== undefined && isDublinCoreTerm(local)
        ? template.fields.filter((f) => f.visibility === "public" && dctermOf(f) === local)
        : [];
    const textField = citing.find((f) => TEXT_KINDS.includes(f.kind));
    const uriField = citing.find((f) => f.kind === "link");
    const resourceField = citing.find((f) => f.kind === "record_link");
    // Text values need a text field: one of its own when the template has none.
    const needsText =
      use.literals > 0 ||
      (use.uris > 0 && uriField === undefined) ||
      (use.links > 0 && resourceField === undefined);
    // Past the most fields one import adds, a property is left out: its values
    // go to the staff notes and the report names it.
    if (textField === undefined && needsText && newFields.length >= MAX_OMEKA_NEW_FIELDS - 2) {
      continue;
    }
    const field = textField?.key ?? (needsText ? addField(use.term, use.label) : undefined);
    properties[use.term] = Object.freeze({
      to: "field" as const,
      ...(field === undefined ? {} : { field }),
      ...(uriField === undefined ? {} : { uriField: uriField.key }),
      ...(resourceField === undefined ? {} : { resourceField: resourceField.key }),
    });
  }
  const hasNote = template.fields.some(
    (f) => f.key === OMEKA_RIGHTS_NOTE_FIELD && (f.kind === "text" || f.kind === "long_text"),
  );
  if (!hasNote && !taken.has(OMEKA_RIGHTS_NOTE_FIELD)) {
    taken.add(OMEKA_RIGHTS_NOTE_FIELD);
    newFields.push(
      Object.freeze({
        key: OMEKA_RIGHTS_NOTE_FIELD,
        label: OMEKA_RIGHTS_NOTE_LABEL,
        visibility: "public" as const,
      }),
    );
  }
  const hasMedia = template.fields.some(
    (f) => f.key === OMEKA_MEDIA_FIELD && f.kind === "long_text" && f.repeatable,
  );
  if (!hasMedia && !taken.has(OMEKA_MEDIA_FIELD)) {
    taken.add(OMEKA_MEDIA_FIELD);
    newFields.push(
      Object.freeze({
        key: OMEKA_MEDIA_FIELD,
        label: OMEKA_MEDIA_LABEL,
        visibility: "public" as const,
      }),
    );
  }
  return Object.freeze({
    format: OMEKA_MAPPING_FORMAT,
    version: OMEKA_MAPPING_VERSION,
    templateKey: template.key,
    newFields: Object.freeze(newFields),
    properties: Object.freeze(properties),
    staffNotesField: OMEKA_STAFF_NOTES_FIELD,
    rights: Object.freeze({ noteField: OMEKA_RIGHTS_NOTE_FIELD, statements: Object.freeze({}) }),
    mediaField: OMEKA_MEDIA_FIELD,
  });
}

function newFieldDefinition(f: OmekaNewField): FieldDefinition {
  return Object.freeze({
    key: f.key,
    label: f.label,
    help: "Brought over from Omeka S.",
    kind: "long_text" as const,
    required: false,
    repeatable: true,
    inherited: false,
    visibility: f.visibility,
  });
}

/** The template's field definitions for a mapping's new fields. */
export function omekaNewFieldDefinitions(mapping: OmekaMapping): FieldDefinition[] {
  return mapping.newFields.map(newFieldDefinition);
}

/** The template with the mapping's new fields added (none replaced). */
export function templateWithOmekaFields(
  template: FieldTemplate,
  mapping: OmekaMapping,
): FieldTemplate {
  const have = new Set(template.fields.map((f) => f.key));
  const added = omekaNewFieldDefinitions(mapping).filter((f) => !have.has(f.key));
  return added.length === 0
    ? template
    : Object.freeze({ ...template, fields: Object.freeze([...template.fields, ...added]) });
}

/** The used properties the mapping leaves out: their values go to the staff notes. */
export function unmappedOmekaProperties(
  mapping: OmekaMapping,
  uses: readonly OmekaPropertyUse[],
): OmekaPropertyUse[] {
  return uses.filter((u) => !Object.hasOwn(mapping.properties, u.term));
}

function own(o: Record<string, unknown>, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(o, key);
  return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
}

/**
 * Reads a mapping (parsed JSON, perhaps changed by the admin) and checks it
 * against `template`, the template its records will use: every field it
 * names exists (in the template or its new fields) and is of a kind that
 * takes those values, new fields don't clash, the staff notes field is
 * staff only, and every statement address is a supported one.
 */
export function validateOmekaMapping(
  input: unknown,
  template: FieldTemplate,
): Validated<OmekaMapping> {
  const issues: Issue[] = [];
  const bad = (path: (string | number)[], code: string, message: string): void => {
    if (issues.length < 100) issues.push(issue(path, code, message));
  };
  if (!isPlainObject(input) || own(input, "format") !== OMEKA_MAPPING_FORMAT) {
    return { ok: false, issues: [issue([], "not_a_mapping", "This isn't an Omeka mapping file.")] };
  }
  if (own(input, "version") !== OMEKA_MAPPING_VERSION) {
    return {
      ok: false,
      issues: [
        issue(
          ["version"],
          "unsupported_version",
          "This mapping was made by another version of Oculus.",
        ),
      ],
    };
  }
  for (const key of Object.keys(input)) {
    if (
      ![
        "format",
        "version",
        "templateKey",
        "newFields",
        "properties",
        "staffNotesField",
        "rights",
        "mediaField",
      ].includes(key)
    ) {
      bad([key], "unknown_setting", `${key.slice(0, 64)} isn't part of a mapping.`);
    }
  }
  const templateKey = own(input, "templateKey");
  if (!isTemplateKey(templateKey) || templateKey !== template.key) {
    bad(["templateKey"], "other_template", "The mapping is for another template.");
  }
  // New fields.
  const byKey = new Map<string, FieldDefinition>(template.fields.map((f) => [f.key, f]));
  const newFields: OmekaNewField[] = [];
  const newIn = own(input, "newFields");
  if (!Array.isArray(newIn) || newIn.length > MAX_OMEKA_NEW_FIELDS) {
    bad(
      ["newFields"],
      "invalid_new_fields",
      `newFields is a list of at most ${String(MAX_OMEKA_NEW_FIELDS)} fields.`,
    );
  } else {
    (newIn as unknown[]).forEach((f, i) => {
      const key = isPlainObject(f) ? own(f, "key") : undefined;
      const label = isPlainObject(f) ? own(f, "label") : undefined;
      const visibility = isPlainObject(f) ? own(f, "visibility") : undefined;
      if (!isFieldKey(key)) {
        bad(
          ["newFields", i, "key"],
          "invalid_field_key",
          "A new field's key is 1 to 64 lower case letters, digits and underscores.",
        );
      } else if (byKey.has(key)) {
        bad(["newFields", i, "key"], "field_exists", `The template already has a field ${key}.`);
      } else if (
        typeof label !== "string" ||
        label.trim() === "" ||
        label.length > MAX_LABEL_LENGTH
      ) {
        bad(
          ["newFields", i, "label"],
          "invalid_label",
          "A new field needs a label of at most 200 characters.",
        );
      } else if (visibility !== "public" && visibility !== "staff") {
        bad(
          ["newFields", i, "visibility"],
          "invalid_visibility",
          "A new field is public or staff.",
        );
      } else {
        const field = Object.freeze({ key, label: label.trim(), visibility });
        newFields.push(field);
        byKey.set(key, newFieldDefinition(field));
      }
    });
  }
  const fieldOf = (
    path: (string | number)[],
    key: unknown,
    kinds: readonly FieldKind[],
    what: string,
  ): string | undefined => {
    const def = typeof key === "string" ? byKey.get(key) : undefined;
    if (def === undefined) {
      bad(path, "unknown_field", `${what}: the template has no such field.`);
      return undefined;
    }
    if (!kinds.includes(def.kind)) {
      bad(path, "wrong_field_kind", `${what}: ${def.label} can't take these values.`);
      return undefined;
    }
    return def.key;
  };
  // Properties.
  const properties: Record<string, OmekaPropertyTarget> = {};
  const propsIn = own(input, "properties");
  const hasRights = byKey.get("rights")?.kind === "rights";
  if (!isPlainObject(propsIn) || Object.keys(propsIn).length > MAX_OMEKA_MAPPED_PROPERTIES) {
    bad(["properties"], "invalid_properties", "properties names each Omeka property's target.");
  } else {
    for (const term of Object.keys(propsIn)) {
      const t = own(propsIn, term);
      const path = ["properties", term];
      if (!isOmekaTerm(term)) {
        bad(path, "invalid_term", "That isn't an Omeka property term such as dcterms:title.");
        continue;
      }
      const to = isPlainObject(t) ? own(t, "to") : undefined;
      if (to === "title") {
        properties[term] = Object.freeze({ to });
      } else if (to === "rights") {
        if (!hasRights) bad(path, "no_rights_field", "The template has no rights field.");
        else properties[term] = Object.freeze({ to });
      } else if (to === "field" && isPlainObject(t)) {
        const fieldIn = own(t, "field");
        const field =
          fieldIn === undefined
            ? undefined
            : fieldOf([...path, "field"], fieldIn, TEXT_KINDS, term);
        const uriIn = own(t, "uriField");
        const resIn = own(t, "resourceField");
        const uriField =
          uriIn === undefined ? undefined : fieldOf([...path, "uriField"], uriIn, ["link"], term);
        const resourceField =
          resIn === undefined
            ? undefined
            : fieldOf([...path, "resourceField"], resIn, ["record_link"], term);
        if (fieldIn === undefined && uriIn === undefined && resIn === undefined) {
          bad(path, "no_field", `${term}: name at least one field.`);
        } else if (
          (fieldIn === undefined || field !== undefined) &&
          (uriIn === undefined || uriField !== undefined) &&
          (resIn === undefined || resourceField !== undefined)
        ) {
          properties[term] = Object.freeze({
            to: "field",
            ...(field === undefined ? {} : { field }),
            ...(uriField === undefined ? {} : { uriField }),
            ...(resourceField === undefined ? {} : { resourceField }),
          });
        }
      } else {
        bad(path, "invalid_target", 'A property goes to "title", "rights" or a "field".');
      }
    }
  }
  const staffNotesField = own(input, "staffNotesField");
  const notes = typeof staffNotesField === "string" ? byKey.get(staffNotesField) : undefined;
  if (notes?.kind !== "long_text" || notes.visibility !== "staff") {
    bad(
      ["staffNotesField"],
      "invalid_staff_notes",
      "The staff notes field must be a staff-only long text field of the template.",
    );
  }
  const rightsIn = own(input, "rights");
  let rights: OmekaRightsSetting | undefined;
  if (!isPlainObject(rightsIn)) {
    bad(["rights"], "invalid_rights", "rights names the note field and any statements.");
  } else {
    const noteField = fieldOf(
      ["rights", "noteField"],
      own(rightsIn, "noteField"),
      ["text", "long_text"],
      "The rights note",
    );
    const statementsIn = own(rightsIn, "statements");
    const statements: Record<string, string> = {};
    if (
      !isPlainObject(statementsIn) ||
      Object.keys(statementsIn).length > MAX_OMEKA_RIGHTS_STATEMENTS
    ) {
      bad(
        ["rights", "statements"],
        "invalid_statements",
        "statements maps rights texts to statement addresses.",
      );
    } else {
      for (const words of Object.keys(statementsIn)) {
        const normalized = normalizeRightsUri(own(statementsIn, words));
        if (words.trim() === "" || words.length > 500) {
          bad(
            ["rights", "statements", words.slice(0, 64)],
            "invalid_rights_text",
            "A rights text is 1 to 500 characters.",
          );
        } else if (!normalized.ok) {
          bad(
            ["rights", "statements", words],
            "unsupported_rights",
            `${words}: that isn't a supported rights statement or license address.`,
          );
        } else {
          statements[words] = normalized.value.uri;
        }
      }
    }
    if (noteField !== undefined)
      rights = Object.freeze({ noteField, statements: Object.freeze(statements) });
  }
  const mediaIn = own(input, "mediaField");
  const media = typeof mediaIn === "string" ? byKey.get(mediaIn) : undefined;
  if (media?.kind !== "long_text" || !media.repeatable) {
    bad(
      ["mediaField"],
      "invalid_media_field",
      "The media field must be a repeatable long text field of the template.",
    );
  }
  if (issues.length > 0 || rights === undefined) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      format: OMEKA_MAPPING_FORMAT,
      version: OMEKA_MAPPING_VERSION,
      templateKey: template.key,
      newFields: Object.freeze(newFields),
      properties: Object.freeze(properties),
      staffNotesField: staffNotesField as string,
      rights,
      mediaField: mediaIn as string,
    }),
  };
}

/** The statement a rights text maps to, by the setting (case and outer spaces aside). */
export function omekaRightsStatement(
  setting: OmekaRightsSetting,
  words: string,
): string | undefined {
  const wanted = words.trim().toLowerCase();
  for (const [text, uri] of Object.entries(setting.statements)) {
    if (text.trim().toLowerCase() === wanted) return uri;
  }
  return undefined;
}
