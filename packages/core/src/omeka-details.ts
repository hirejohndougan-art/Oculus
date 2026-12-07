/**
 * The Omeka details left in staff notes, moved to public fields (S-183,
 * D-281).
 *
 * The first items copied by hand from the Society's Omeka S archive
 * (2026-12-04) kept Omeka's identifier, type, format, language, publisher,
 * spatial and temporal coverage, rights holder and LCSH subject addresses in
 * each record's staff-only notes, because the `item` template had no field
 * for them. This module names the public fields that hold them
 * (`OMEKA_DETAIL_FIELDS`, each with its DCMI Metadata Term) and plans, for
 * one record, which lines of its staff notes move to which field
 * (`planOmekaDetails`).
 *
 * The rules, so that nothing staff-only reaches the public by accident:
 * - only a whole line of the form `Label: value` whose label names one of
 *   these fields moves (`Identifier: DS24C41N0116`, `dcterms:spatial:
 *   Dickinson; League City`, `- Rights holder: …`); every other line of the
 *   note, including `Rights:` (Q-29, John's question, stays as it is), stays
 *   in the staff notes, word for word;
 * - a line moves only when every value on it fits the target field (the
 *   template's own check, `valueFitsField`), the field is public and of the
 *   kind expected, and the record doesn't already hold a different value in
 *   a field that takes one value; otherwise the whole line stays and the
 *   plan says why;
 * - a value already in the field is not added twice; the line still leaves
 *   the notes (it is public already).
 *
 * Pure: it reads text and a template, and writes nothing. The service runs
 * it against each record (`@oculus/service`'s omeka-details), and the save
 * goes through the ordinary record save, so the published/private rules
 * (D-076, the approval step D-140) apply as to any edit. Never throws.
 */
import type { DublinCoreTerm } from "./dublin-core.js";
import type { JsonValue } from "./plain-data.js";
import { valueFitsField, type FieldDefinition, type FieldTemplate } from "./templates.js";

/** One field the details go to. */
export interface OmekaDetailField {
  readonly key: string;
  readonly label: string;
  readonly kind: "text" | "link";
  readonly term: DublinCoreTerm;
  readonly help: string;
  /** Labels (normalized, see `normalizedLabel`) that name this field in a note. */
  readonly names: readonly string[];
}

/** The fields, in the order they are added to a template. */
export const OMEKA_DETAIL_FIELDS: readonly OmekaDetailField[] = Object.freeze(
  [
    {
      key: "identifier",
      label: "Identifier",
      kind: "text",
      term: "identifier",
      help: "The item's own number, such as DS24C41N0116.",
      names: ["identifier", "identifiers", "item identifier", "item number"],
    },
    {
      key: "resource_type",
      label: "Type",
      kind: "text",
      term: "type",
      help: "The kind of item, such as Still Image or Text.",
      names: ["type", "types", "resource type", "dcmi type"],
    },
    {
      key: "format",
      label: "Format",
      kind: "text",
      term: "format",
      help: "The file format or physical medium, such as image/jpeg or Photograph.",
      names: ["format", "formats"],
    },
    {
      key: "language",
      label: "Language",
      kind: "text",
      term: "language",
      help: "The language of the item, such as English or en.",
      names: ["language", "languages"],
    },
    {
      key: "publisher",
      label: "Publisher",
      kind: "text",
      term: "publisher",
      help: "Who made the item available.",
      names: ["publisher", "publishers"],
    },
    {
      key: "spatial",
      label: "Place covered",
      kind: "text",
      term: "spatial",
      help: "A place the item is about, such as Dickinson.",
      names: ["spatial", "spatial coverage", "coverage spatial"],
    },
    {
      key: "temporal",
      label: "Time period",
      kind: "text",
      term: "temporal",
      help: "A period the item is about, such as 1940s.",
      names: ["temporal", "temporal coverage", "coverage temporal"],
    },
    {
      key: "rights_holder",
      label: "Rights holder",
      kind: "text",
      term: "rightsHolder",
      help: "Who owns or manages the rights in the item.",
      names: ["rights holder", "rights holders", "rightsholder"],
    },
    {
      key: "subject_uri",
      label: "Subject heading (LCSH)",
      kind: "link",
      term: "subject",
      help: "A Library of Congress Subject Heading's address, such as https://id.loc.gov/authorities/subjects/sh85110434.",
      names: [
        "lcsh",
        "lcsh subject",
        "lcsh subjects",
        "lcsh heading",
        "lcsh headings",
        "lcsh uri",
        "lcsh uris",
        "lcsh subject uri",
        "lcsh subject uris",
        "subject lcsh",
        "subjects lcsh",
        "subject uri",
        "subject uris",
      ],
    },
  ].map((f) => Object.freeze({ ...f, names: Object.freeze(f.names) }) as OmekaDetailField),
);

const BY_NAME: ReadonlyMap<string, OmekaDetailField> = new Map(
  OMEKA_DETAIL_FIELDS.flatMap((f) => f.names.map((n) => [n, f] as const)),
);

/** The template field for one detail: public, repeatable, with its Dublin Core term. */
export function omekaDetailFieldDefinition(field: OmekaDetailField): FieldDefinition {
  return Object.freeze({
    key: field.key,
    label: field.label,
    help: field.help,
    kind: field.kind,
    required: false,
    repeatable: true,
    inherited: false,
    visibility: "public",
    standards: Object.freeze([
      Object.freeze({
        standard: "dcterms",
        element: field.term,
        uri: `http://purl.org/dc/terms/${field.term}`,
      }),
    ]),
  });
}

/**
 * A label as compared: lower case, `dcterms:`/`dc:` and a leading `Omeka`
 * dropped, `_` and `-` as spaces. `alsoInBrackets` keeps what is in
 * brackets ("Subject (LCSH)" → "subject lcsh"); without it, bracketed text
 * is dropped ("Rights holder (dcterms:rightsHolder)" → "rights holder").
 */
export function normalizedLabel(label: string, alsoInBrackets: boolean): string {
  let s = label.toLowerCase();
  s = alsoInBrackets ? s.replace(/[()[\]]/g, " ") : s.replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
  s = s.replace(/\b(?:dcterms|dc)\s*[:.]\s*/g, " ");
  s = s.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return s.replace(/^omeka(?: s)?(?: item)? /, "");
}

/** The field a note's label names, if any. */
export function omekaDetailFieldNamed(label: string): OmekaDetailField | undefined {
  return BY_NAME.get(normalizedLabel(label, true)) ?? BY_NAME.get(normalizedLabel(label, false));
}

/** One line of a note that names a field. */
export interface OmekaDetailLine {
  /** The line's index in the note (0-based, split on line breaks). */
  readonly line: number;
  readonly field: OmekaDetailField;
  /** The values read from it, as the field stores them; `undefined` when unreadable. */
  readonly values: readonly JsonValue[] | undefined;
}

const LINE =
  /^\s*(?:[-*•]\s*)?((?:(?:dcterms|dc)\s*:\s*)?(?:[^:()]|\([^():]{0,40}:?[^():]{0,40}\)){1,80}?)\s*:\s*(.*?)\s*$/i;
/** Control characters (but tab), lone surrogates and non-characters: never moved (public output refuses them). */
const NOT_PLAIN =
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  /[\u0000-\u0008\u000a-\u001f\u007f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const URL = /https?:\/\/[^\s<>"'()[\]]+/gi;

/** The lines of a note that name a detail field, with their values. */
export function findOmekaDetailLines(notes: string): readonly OmekaDetailLine[] {
  const out: OmekaDetailLine[] = [];
  const lines = notes.split(/\r\n|\r|\n/);
  lines.forEach((text, line) => {
    const m = LINE.exec(text);
    if (m === null) return;
    const field = omekaDetailFieldNamed(m[1] ?? "");
    if (field === undefined) return;
    out.push(Object.freeze({ line, field, values: valuesOf(field, m[2] ?? "") }));
  });
  return Object.freeze(out);
}

function valuesOf(field: OmekaDetailField, text: string): readonly JsonValue[] | undefined {
  const parts = text
    .split(/\s*;\s*|\s+\|\s+/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
  if (parts.length === 0 || NOT_PLAIN.test(text)) return undefined;
  if (field.kind === "text") return Object.freeze(parts);
  const links: JsonValue[] = [];
  for (const part of parts) {
    const urls = [...part.matchAll(URL)].map((u) => u[0].replace(/[.,]+$/, ""));
    if (urls.length === 0) return undefined;
    if (urls.length > 1) {
      // Several addresses in one part: each on its own, only if nothing else is there.
      if (part.replace(URL, "").replace(/[\s,]/g, "") !== "") return undefined;
      for (const url of urls) links.push(Object.freeze({ url }));
      continue;
    }
    const url = urls[0] ?? "";
    const label = part
      .replace(URL, "")
      .replace(/[<>()[\]]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s:–—-]+|[\s:–—-]+$/g, "")
      .trim();
    links.push(Object.freeze(label === "" ? { url } : { url, label }));
  }
  return Object.freeze(links);
}

/** Why a line naming a field stays in the staff notes. */
export type KeptReason =
  | "no_field" // the template has no field with that key
  | "not_public" // the field is staff-only
  | "wrong_kind" // the field is of another kind than expected
  | "unreadable" // a value doesn't fit the field (too long, not an address …)
  | "one_value" // the field takes one value and the line has several
  | "has_value"; // the field takes one value and holds a different one

/** What moves for one record. */
export interface OmekaDetailsPlan {
  /** The values each field gains (only the new ones), in note order. */
  readonly moves: readonly { readonly field: string; readonly values: readonly JsonValue[] }[];
  /** The lines that stay, with why. */
  readonly kept: readonly {
    readonly line: number;
    readonly field: string;
    readonly reason: KeptReason;
  }[];
  /** The record's fields after the move (every other field as it was). */
  readonly fields: Readonly<Record<string, JsonValue>>;
  /** True when anything changes: a value added or a line taken out of the notes. */
  readonly changed: boolean;
}

const same = (a: JsonValue, b: JsonValue): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The move for one record: its `fields` (as stored), its template, and the
 * key of the staff-notes field. The notes field must be a staff-only
 * text field holding text, or nothing moves. Never throws.
 */
export function planOmekaDetails(
  fields: Readonly<Record<string, JsonValue>>,
  template: FieldTemplate,
  notesKey: string,
): OmekaDetailsPlan {
  const nothing: OmekaDetailsPlan = Object.freeze({
    moves: Object.freeze([]),
    kept: Object.freeze([]),
    fields,
    changed: false,
  });
  try {
    const notesField = template.fields.find((f) => f.key === notesKey);
    const notes = Object.hasOwn(fields, notesKey) ? fields[notesKey] : undefined;
    if (
      notesField?.visibility !== "staff" ||
      (notesField.kind !== "long_text" && notesField.kind !== "text") ||
      notesField.repeatable ||
      typeof notes !== "string"
    ) {
      return nothing;
    }
    const found = findOmekaDetailLines(notes);
    if (found.length === 0) return nothing;
    const next: Record<string, JsonValue> = { ...fields };
    const added = new Map<string, JsonValue[]>();
    const kept: { line: number; field: string; reason: KeptReason }[] = [];
    const gone = new Set<number>();
    for (const { line, field, values } of found) {
      const keep = (reason: KeptReason): void => {
        kept.push(Object.freeze({ line, field: field.key, reason }));
      };
      const def = template.fields.find((f) => f.key === field.key);
      if (def === undefined) {
        keep("no_field");
        continue;
      }
      if (def.visibility !== "public") {
        keep("not_public");
        continue;
      }
      const kindFits =
        field.kind === "link"
          ? def.kind === "link"
          : def.kind === "text" || def.kind === "long_text";
      if (!kindFits) {
        keep("wrong_kind");
        continue;
      }
      if (values === undefined) {
        keep("unreadable");
        continue;
      }
      if (!values.every((v) => valueFitsField(v, { ...def, repeatable: false }))) {
        keep("unreadable");
        continue;
      }
      const current = Object.hasOwn(next, def.key) ? next[def.key] : undefined;
      if (def.repeatable) {
        const list = Array.isArray(current) ? [...(current as JsonValue[])] : [];
        const fresh = values.filter(
          (v, i) => !list.some((x) => same(x, v)) && values.findIndex((y) => same(y, v)) === i,
        );
        const merged = [...list, ...fresh];
        if (!valueFitsField(merged, def) && merged.length > 0) {
          keep("unreadable");
          continue;
        }
        if (fresh.length > 0) {
          next[def.key] = merged;
          added.set(def.key, [...(added.get(def.key) ?? []), ...fresh]);
        }
        gone.add(line);
        continue;
      }
      // A field that takes one value: one value, and only into an empty field.
      const [only] = values;
      if (values.length !== 1 || only === undefined) {
        keep("one_value");
        continue;
      }
      if (current === undefined || current === null || current === "") {
        next[def.key] = only;
        added.set(def.key, [only]);
        gone.add(line);
      } else if (same(current, only)) {
        gone.add(line);
      } else {
        keep("has_value");
      }
    }
    if (gone.size === 0) {
      return Object.freeze({ ...nothing, kept: Object.freeze(kept) });
    }
    const remaining = tidy(
      notes
        .split(/\r\n|\r|\n/)
        .filter((_, i) => !gone.has(i))
        .join("\n"),
    );
    const after =
      remaining === ""
        ? Object.fromEntries(Object.entries(next).filter(([key]) => key !== notesKey))
        : { ...next, [notesKey]: remaining };
    return Object.freeze({
      moves: Object.freeze(
        [...added].map(([field, values]) =>
          Object.freeze({ field, values: Object.freeze(values) }),
        ),
      ),
      kept: Object.freeze(kept),
      fields: Object.freeze(after),
      changed: true,
    });
  } catch {
    return nothing;
  }
}

/** Blank lines at the ends dropped, and runs of blank lines made one. */
function tidy(text: string): string {
  return text
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
