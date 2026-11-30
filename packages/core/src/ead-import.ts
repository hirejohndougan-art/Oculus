/**
 * Planning an EAD import (T-059c1, D-107, D-141): what a finding aid read by
 * `readEad` would become, as archival unit drafts under one template, and
 * the dry-run report staff confirm before anything is saved.
 *
 * Pure: no reading, no saving. The service (T-059c2) saves the drafts the
 * plan holds, as drafts, never published, never over existing records.
 *
 * **Mapping** (D-107's table, by the DACS field keys of `EAD_DACS_FIELDS`):
 * each value goes to the template field with that key when the template has
 * it with a kind that can hold it; anything else is listed in the report as
 * not imported (the original file is kept with the import, so nothing in it
 * is lost).
 *
 * - `unitid` → `reference_code` (an identifier of the type staff choose, or
 *   text); further `unitid`s are reported.
 * - `unittitle` → the record's title (a unit with none takes its date's
 *   words, else "Untitled", reported).
 * - `unitdate` → `date` / `bulk_date` as EDTF when D-008's safe conversion
 *   allows (`eadDateEdtf`); otherwise the words go to `notes`, reported.
 * - `physdesc` → `extent`; `origination` → `creators`; `langmaterial` →
 *   `languages`; `repository` → `repository`; `container`s and `physloc` →
 *   `storage_location`; `controlaccess` → `subjects` (and `geogname` →
 *   `places`); `dao` → a `link` field keyed `digital_objects`.
 * - Description notes → their DACS long-text fields; `abstract` →
 *   `scope_and_content` when the unit has no `scopecontent`, else `notes`.
 * - Terms keep an LC URI only when it checks as one (`validateControlledTerm`);
 *   any other URI is dropped (reported) and the term is a local one.
 *
 * **Staff-only stays staff-only.** A note EAD marks `audience="internal"`,
 * or any note of a unit so marked (or under one), goes only to a staff-only
 * field: when its own field is public it goes to `notes` if that is
 * staff-only, else it isn't imported (reported). Values that aren't notes
 * of such a unit are imported as usual and the unit is flagged `staffOnly`,
 * so the report and the admin say not to publish it.
 *
 * **Required fields.** Each draft is checked against the template as the
 * service will (`checkRecordAgainstTemplate`, archival units may leave
 * inherited fields to the units above). A value the check refuses is left
 * out and reported. A required field still missing is filled only when
 * staff chose `fillMissing`, and only for text, long text (with
 * `MISSING_TEXT`) and dates (`XXXX`, EDTF's unknown year); any other
 * missing required field blocks the import (`blocked`), named per unit.
 *
 * Messages quote only what the file itself says, for the staff who
 * uploaded it. Never throws for a bad file or template: refuses with issues.
 */
import {
  eadDateEdtf,
  eadUnits,
  EAD_DACS_FIELDS,
  type EadAccessPoint,
  type EadDate,
  type EadName,
  type EadNote,
  type EadUnit,
  type EadUnitInTree,
} from "./ead-model.js";
import type { EadLevelChange, EadNotice, EadRead } from "./ead-read.js";
import { issue, type Issue, type Validated } from "./issues.js";
import { shown, type JsonValue } from "./plain-data.js";
import { newRecordId } from "./record-id.js";
import {
  MAX_TITLE_LENGTH,
  validateRecord,
  type ArchivalLevel,
  type FieldValue,
} from "./records.js";
import { LEVEL_RANK, canFileUnder } from "./arrangement.js";
import {
  MAX_LONG_TEXT_LENGTH,
  MAX_TEXT_LENGTH,
  checkRecordAgainstTemplate,
  validateTemplate,
  webUrlProblem,
  type FieldDefinition,
  type FieldKind,
  type FieldTemplate,
} from "./templates.js";
import { validateControlledTerm } from "./vocabularies.js";

/** What a required text field gets when staff chose to fill missing ones. */
export const MISSING_TEXT = "Not given in the imported finding aid.";
/** What a required date gets: EDTF's unknown year. */
export const MISSING_DATE = "XXXX";
/** The template field key `dao` links go to, when the template has it as a link field. */
export const DIGITAL_OBJECTS_FIELD = "digital_objects";
/** At most this many entries in each of the plan's own lists (as `MAX_EAD_NOTICES`). */
export const MAX_IMPORT_NOTICES = 2000;

export interface EadImportOptions {
  /** The template every unit will follow; it must apply to archival units. */
  readonly template: FieldTemplate;
  /**
   * The identifier type `unitid`s are imported as, when the template's
   * `reference_code` is an identifier field (D-107: staff choose one, such
   * as a legacy code). Without one, `unitid`s aren't imported (reported).
   */
  readonly identifierType?: string;
  /** Fill missing required text, long text and dates (see the module header). */
  readonly fillMissing?: boolean;
}

/** One unit to create. */
export interface EadImportUnit {
  /** Indexes from the top, as `eadUnits` gives them: [] for archdesc. */
  readonly path: readonly number[];
  /** The index in `units` of the unit above; null for the top unit. */
  readonly parent: number | null;
  readonly level: ArchivalLevel;
  readonly title: string;
  readonly fields: Readonly<Record<string, FieldValue>>;
  /** Identifiers the record must hold for its identifier fields (D-038), current. */
  readonly identifiers: readonly { readonly type: string; readonly value: string }[];
  /** EAD marked it (or a unit above) staff-only: don't publish it. */
  readonly staffOnly: boolean;
  /** Required fields filled with `MISSING_TEXT` or `MISSING_DATE`. */
  readonly filled: readonly string[];
  /** Required fields still missing: the import is blocked while any unit has one. */
  readonly missing: readonly string[];
}

/** A name a unit gives (creator or access point), for matching against agent records. */
export interface EadImportName {
  readonly label: string;
  readonly identifier?: string;
  /** How many units give it. */
  readonly units: number;
}

export interface EadImportReport {
  readonly version: EadRead["report"]["version"];
  readonly namespaced: boolean;
  /** The file's `eadid` / `recordid`, if any. */
  readonly fileId: string | undefined;
  readonly unitCount: number;
  readonly byLevel: Readonly<Partial<Record<ArchivalLevel, number>>>;
  /** From reading the file. */
  readonly unmapped: readonly EadNotice[];
  readonly levelChanges: readonly EadLevelChange[];
  /** From reading the file, then from mapping (paths as `/units/<path>/<what>`). */
  readonly warnings: readonly EadNotice[];
  /** Names the units give: D-107 lists them so staff can make agent records. */
  readonly names: readonly EadImportName[];
  /** Notices past the caps, counted but not listed (the file's and the plan's). */
  readonly omitted: number;
  readonly staffOnlyUnits: number;
  /** True when some unit is still missing a required field: nothing can be imported. */
  readonly blocked: boolean;
}

export interface EadImportPlan {
  /** Top down: every unit comes after the unit above it. */
  readonly units: readonly EadImportUnit[];
  readonly report: EadImportReport;
}

interface Target {
  readonly field: FieldDefinition;
}

function fail(path: readonly (string | number)[], code: string, message: string) {
  return { ok: false as const, issues: [issue(path, code, message)] };
}

/** Text cut to `max` characters (never in the middle of a surrogate pair). */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

class Notices {
  readonly items: EadNotice[] = [];
  omitted = 0;
  add(path: string, code: string, message: string): void {
    if (this.items.length >= MAX_IMPORT_NOTICES) this.omitted += 1;
    else this.items.push(Object.freeze({ path, code, message }));
  }
}

function unitPath(path: readonly number[]): string {
  return `/units/${path.length === 0 ? "top" : path.join("/")}`;
}

/** A term for a controlled-term field: with its LC URI when that checks, else local. */
function term(
  label: string,
  identifier: string | undefined,
  source: string | undefined,
  where: string,
  notices: Notices,
): { label: string; uri?: string; vocabulary?: string } | undefined {
  const text = cut(label, MAX_TEXT_LENGTH);
  if (identifier !== undefined && webUrlProblem(identifier) === undefined) {
    const named = source?.toLowerCase();
    const vocabularies = ["lcsh", "lcnaf", "lcgft"];
    const order = named !== undefined && vocabularies.includes(named) ? [named] : vocabularies;
    for (const vocabulary of order) {
      const checked = validateControlledTerm({ label: text, uri: identifier, vocabulary });
      if (checked.ok) return { label: text, uri: identifier, vocabulary };
    }
    notices.add(
      where,
      "uri_not_kept",
      `The URI of ${shown(text)} isn't a Library of Congress URI Oculus checks, so the term is imported as a local term.`,
    );
  }
  const local = validateControlledTerm({ label: text });
  if (!local.ok) {
    notices.add(where, "term_not_kept", `${shown(text)} can't be a term, so it isn't imported.`);
    return undefined;
  }
  return { label: text };
}

/** The template's field for a DACS key, when its kind is one of `kinds`. */
function target(
  fields: ReadonlyMap<string, FieldDefinition>,
  key: string,
  kinds: readonly FieldKind[],
): Target | undefined {
  const field = fields.get(key);
  return field !== undefined && kinds.includes(field.kind) ? { field } : undefined;
}

/** The note kind → DACS key table, from `EAD_DACS_FIELDS` (the first key for a kind). */
const KEY_FOR_NOTE: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const m of EAD_DACS_FIELDS) {
    if (m.ead.includes("/") || m.ead === "controlaccess") continue;
    const keys = map.get(m.ead) ?? [];
    keys.push(m.field);
    map.set(m.ead, keys);
  }
  return map;
})();

function noteText(note: EadNote): string {
  const body = note.paragraphs.join("\n\n");
  return note.head === undefined ? body : `${note.head}\n\n${body}`;
}

function dateWords(date: EadDate): string {
  return date.normal === undefined ? date.text : `${date.text} (normal: ${date.normal})`;
}

/** Builds one unit's values before the template check. */
class UnitValues {
  readonly values = new Map<string, JsonValue[]>();
  readonly identifiers: { type: string; value: string }[] = [];
  constructor(
    readonly fields: ReadonlyMap<string, FieldDefinition>,
    readonly where: string,
    readonly notices: Notices,
  ) {}

  push(key: string, value: JsonValue): void {
    const list = this.values.get(key) ?? [];
    list.push(value);
    this.values.set(key, list);
  }

  /** Long text into `key`, or into staff `notes` when `staffOnly` and `key` is public. */
  text(key: string, text: string, staffOnly: boolean, what: string): void {
    let field = this.fields.get(key);
    if (field !== undefined && !["long_text", "text"].includes(field.kind)) field = undefined;
    if (field !== undefined && staffOnly && field.visibility !== "staff") field = undefined;
    if (field === undefined) {
      const notes = this.fields.get("notes");
      if (
        notes?.kind === "long_text" &&
        (!staffOnly || notes.visibility === "staff") &&
        key !== "notes"
      ) {
        this.push("notes", `${what}: ${text}`);
        return;
      }
      this.notices.add(
        this.where,
        staffOnly ? "staff_only_not_kept" : "no_field",
        staffOnly
          ? `${what} is marked staff-only and the template has no staff-only field for it, so it isn't imported.`
          : `The template has no field for ${what}, so it isn't imported.`,
      );
      return;
    }
    this.push(key, text);
  }

  /** The record's fields, each value as its field takes it (one, a list, or joined text). */
  build(): Record<string, FieldValue> {
    const out: Record<string, FieldValue> = {};
    for (const [key, list] of this.values) {
      const field = this.fields.get(key);
      if (field === undefined || list.length === 0) continue;
      const texts = list.filter((x): x is string => typeof x === "string");
      if (field.kind === "long_text") {
        out[key] = cut(texts.join("\n\n"), field.maxLength ?? MAX_LONG_TEXT_LENGTH);
      } else if (field.kind === "text" && !field.repeatable) {
        out[key] = cut(texts.join("; "), field.maxLength ?? MAX_TEXT_LENGTH);
      } else if (field.repeatable) {
        out[key] = list;
      } else {
        const [first] = list;
        if (first !== undefined) out[key] = first;
        if (list.length > 1) {
          this.notices.add(
            this.where,
            "extra_values",
            `${shown(field.label)} takes one value; ${String(list.length - 1)} more weren't imported.`,
          );
        }
      }
    }
    return out;
  }
}

function mapUnit(
  unit: EadUnit,
  staffOnly: boolean,
  fields: ReadonlyMap<string, FieldDefinition>,
  options: EadImportOptions,
  where: string,
  notices: Notices,
  names: Map<string, { label: string; identifier?: string; units: Set<string> }>,
): UnitValues {
  const v = new UnitValues(fields, where, notices);

  // unitid
  const ref = target(fields, "reference_code", ["identifier", "text"]);
  const [firstId, ...moreIds] = unit.identifiers;
  if (firstId !== undefined) {
    if (ref?.field.kind === "identifier") {
      if (options.identifierType === undefined) {
        notices.add(
          where,
          "no_identifier_type",
          "Choose an identifier type for the file's unit IDs to import them.",
        );
      } else {
        v.push("reference_code", { type: options.identifierType, value: firstId });
        v.identifiers.push({ type: options.identifierType, value: firstId });
      }
    } else if (ref !== undefined) {
      v.push("reference_code", firstId);
    } else {
      notices.add(where, "no_field", "The template has no field for the unit ID.");
    }
    if (moreIds.length > 0) {
      v.text("notes", `Other unit IDs: ${moreIds.join("; ")}`, false, "Other unit IDs");
    }
  }

  if (unit.repository !== undefined) {
    if (target(fields, "repository", ["text"]) !== undefined) v.push("repository", unit.repository);
    else v.text("notes", unit.repository, false, "Repository");
  }

  // Dates: the first inclusive one to `date`, the first bulk one to `bulk_date`.
  const used = new Set<string>();
  for (const date of unit.dates) {
    const key = date.type === "bulk" ? "bulk_date" : "date";
    const edtf = eadDateEdtf(date);
    if (!used.has(key) && target(fields, key, ["date"]) !== undefined && edtf.ok) {
      used.add(key);
      v.push(key, edtf.value.edtf);
      if (edtf.value.note !== undefined) {
        v.text("notes", edtf.value.note, false, "Date as written");
      }
      continue;
    }
    if (!edtf.ok) {
      notices.add(
        where,
        "date_kept_as_text",
        `${shown(date.text)} isn't a date Oculus can read safely, so it is kept as text in the notes.`,
      );
    }
    v.text("notes", dateWords(date), false, "Date as written");
  }

  for (const extent of unit.extents) {
    const text = "text" in extent ? extent.text : `${extent.quantity} ${extent.unit}`;
    if (target(fields, "extent", ["text", "long_text"]) !== undefined) v.push("extent", text);
    else v.text("notes", text, false, "Extent");
  }

  const creators = target(fields, "creators", ["controlled_term"]);
  for (const name of unit.creators) {
    noteName(names, name, where);
    if (creators === undefined) {
      v.text("notes", name.label, false, "Creator");
      continue;
    }
    const t = term(name.label, name.identifier, name.source, where, notices);
    if (t !== undefined) v.push("creators", t);
  }

  const languages = target(fields, "languages", ["controlled_term"]);
  for (const language of unit.languages) {
    if (languages === undefined) {
      v.text("notes", language.label, false, "Language");
      continue;
    }
    const t = term(language.label, undefined, undefined, where, notices);
    if (t !== undefined) v.push("languages", t);
  }

  const storage = [
    ...unit.containers.map((c) => (c.type === undefined ? c.value : `${c.type} ${c.value}`)),
    ...unit.physicalLocations,
  ];
  if (storage.length > 0) {
    const text = storage.join("; ");
    const field = fields.get("storage_location");
    if (field !== undefined && (field.kind === "text" || field.kind === "long_text")) {
      v.push("storage_location", text);
    } else {
      v.text("notes", text, false, "Location");
    }
  }

  const hasScope = unit.notes.some((n) => n.kind === "scopecontent");
  for (const abstract of unit.abstracts) {
    v.text(hasScope ? "notes" : "scope_and_content", abstract, staffOnly, "Abstract");
  }

  for (const note of unit.notes) {
    const keys = KEY_FOR_NOTE.get(note.kind) ?? ["notes"];
    const key = keys.find((k) => fields.has(k)) ?? keys[0] ?? "notes";
    v.text(key, noteText(note), staffOnly || note.internal, `The ${note.kind} note`);
  }

  const subjects = target(fields, "subjects", ["controlled_term"]);
  const places = target(fields, "places", ["place"]);
  for (const point of unit.accessPoints) {
    if (["persname", "corpname", "famname", "name"].includes(point.element)) {
      noteName(names, point, where);
    }
    if (point.element === "geogname" && places !== undefined) {
      const place: Record<string, JsonValue> = { label: cut(point.label, MAX_TEXT_LENGTH) };
      if (point.identifier !== undefined && webUrlProblem(point.identifier) === undefined) {
        place.uri = point.identifier;
      }
      v.push("places", place);
      continue;
    }
    if (subjects === undefined) {
      v.text("notes", point.label, false, "Access point");
      continue;
    }
    const t = term(point.label, point.identifier, point.source, where, notices);
    if (t !== undefined) v.push("subjects", t);
  }

  const links = target(fields, DIGITAL_OBJECTS_FIELD, ["link"]);
  for (const link of unit.links) {
    if (links === undefined) {
      v.text("notes", link.url, false, "Digital object");
      continue;
    }
    const value: Record<string, JsonValue> = { url: link.url };
    if (link.label !== undefined) value.label = cut(link.label, MAX_TEXT_LENGTH);
    v.push(DIGITAL_OBJECTS_FIELD, value);
  }
  return v;
}

function noteName(
  names: Map<string, { label: string; identifier?: string; units: Set<string> }>,
  name: EadName | EadAccessPoint,
  where: string,
): void {
  const key = name.identifier ?? `label:${name.label.toLowerCase()}`;
  const known = names.get(key);
  if (known !== undefined) {
    known.units.add(where);
    return;
  }
  names.set(key, {
    label: name.label,
    ...(name.identifier === undefined ? {} : { identifier: name.identifier }),
    units: new Set([where]),
  });
}

const LEVELS_BY_RANK: readonly ArchivalLevel[] = (Object.keys(LEVEL_RANK) as ArchivalLevel[]).sort(
  (a, b) => LEVEL_RANK[a] - LEVEL_RANK[b],
);

/**
 * Levels that Oculus's arrangement accepts (`canFileUnder`): EAD often puts
 * series under a collection, which Oculus ranks the other way. Bottom up, a
 * unit is raised to a level that can hold all its children (the top unit
 * to a fonds, so a collection holding series becomes a fonds; a lower unit
 * to the deepest level that fits); top down, a child that still
 * can't go under its parent is lowered to the highest level that can. Each
 * change is reported (`level_adjusted`). `units` are top down, as `eadUnits`.
 */
function fitLevels(units: readonly EadUnitInTree[], notices: Notices): ArchivalLevel[] {
  const levels = units.map((u) => u.unit.level);
  const index = new Map(units.map((u, i) => [u.path.join("/"), i]));
  const parentOf = units.map((u) =>
    u.path.length === 0 ? -1 : (index.get(u.path.slice(0, -1).join("/")) ?? -1),
  );
  const childrenOf = units.map((): number[] => []);
  parentOf.forEach((p, c) => {
    if (p >= 0) childrenOf[p]?.push(c);
  });
  for (let i = units.length - 1; i >= 0; i -= 1) {
    const level = levels[i];
    if (level === undefined) continue;
    const children = (childrenOf[i] ?? []).map((c) => levels[c]);
    const fits = (candidate: ArchivalLevel) =>
      children.every((c) => c === undefined || canFileUnder(c, candidate));
    if (fits(level)) continue;
    // The top unit becomes a fonds (EAD's collection over series is
    // Oculus's fonds); a unit lower down, the deepest level that fits.
    const candidates = LEVELS_BY_RANK.filter((l) => LEVEL_RANK[l] < LEVEL_RANK[level] && fits(l));
    const raised = parentOf[i] === -1 ? candidates[0] : candidates.at(-1);
    if (raised !== undefined) levels[i] = raised;
  }
  for (let i = 0; i < units.length; i += 1) {
    const parent = parentOf[i] ?? -1;
    const level = levels[i];
    const above = parent < 0 ? undefined : levels[parent];
    if (level === undefined || above === undefined || canFileUnder(level, above)) continue;
    const lowered = LEVELS_BY_RANK.find((l) => canFileUnder(l, above));
    if (lowered !== undefined) levels[i] = lowered;
  }
  units.forEach((u, i) => {
    const level = levels[i];
    if (level !== undefined && level !== u.unit.level) {
      notices.add(
        unitPath(u.path),
        "level_adjusted",
        `A ${u.unit.level} here can't hold or sit under its neighbours in Oculus's arrangement, so it is imported as a ${level}.`,
      );
    }
  });
  return levels;
}

/** Fields the check refuses, keyed by field key (the record's own issues). */
function refusedKeys(issues: readonly Issue[]): { refused: Set<string>; missing: Set<string> } {
  const refused = new Set<string>();
  const missing = new Set<string>();
  for (const i of issues) {
    if (i.path[0] !== "fields" || typeof i.path[1] !== "string") continue;
    if (i.code === "required") missing.add(i.path[1]);
    else refused.add(i.path[1]);
  }
  return { refused, missing };
}

/**
 * The plan for importing `read` (from `readEad`) under `options.template`
 * (see the module header). Refuses an invalid template, one not for
 * archival units, or an identifier type that isn't an identifier code.
 */
export function planEadImport(read: EadRead, options: EadImportOptions): Validated<EadImportPlan> {
  try {
    const template = validateTemplate(options.template);
    if (!template.ok) {
      return fail(["template"], "invalid_template", "The template is not valid.");
    }
    if (!template.value.appliesTo.includes("archival_unit")) {
      return fail(
        ["template"],
        "wrong_template",
        `The template ${shown(template.value.key)} is not for archival units.`,
      );
    }
    if (
      options.identifierType !== undefined &&
      (typeof options.identifierType !== "string" ||
        !/^[a-z][a-z0-9_]{0,63}$/.test(options.identifierType))
    ) {
      return fail(["identifierType"], "invalid_identifier_type", "That isn't an identifier type.");
    }
    const fields = new Map(template.value.fields.map((f) => [f.key, f]));
    const notices = new Notices();
    const names = new Map<string, { label: string; identifier?: string; units: Set<string> }>();
    const inTree = eadUnits(read.findingAid);
    const indexOf = new Map<string, number>();
    const units: EadImportUnit[] = [];
    const byLevel: Partial<Record<ArchivalLevel, number>> = {};
    let staffOnlyUnits = 0;
    // A placeholder organization and record ID: the check needs a record;
    // the service makes the real ones.
    const organizationId = template.value.organizationId;
    const stamp = "2026-01-01T00:00:00.000Z";
    const levels = fitLevels(inTree, notices);
    for (const [position, { unit, path, internal }] of inTree.entries()) {
      const level = levels[position] ?? unit.level;
      const where = unitPath(path);
      const values = mapUnit(unit, internal, fields, options, where, notices, names);
      let title = unit.title;
      if (title === undefined) {
        title = unit.dates[0]?.text ?? "Untitled";
        notices.add(where, "no_title", `This unit has no title; it is called ${shown(title)}.`);
      }
      title = cut(title, MAX_TITLE_LENGTH);
      let built = values.build();
      const filled: string[] = [];
      let missing: string[] = [];
      // Up to three rounds: drop refused values, then fill or name what's missing.
      for (let round = 0; round < 3; round += 1) {
        const record = validateRecord({
          kind: "archival_unit",
          id: newRecordId(),
          organizationId,
          templateKey: template.value.key,
          level,
          title,
          createdAt: stamp,
          updatedAt: stamp,
          fields: built,
        });
        if (!record.ok) {
          return fail(
            ["units", ...path],
            "invalid_unit",
            `A unit at ${where} can't be a record: ${record.issues[0]?.message ?? ""}`,
          );
        }
        const checked = checkRecordAgainstTemplate(record.value, template.value, {
          // The service checks identifiers and places against the database.
          checkers: { identifier: () => [], place: () => [] },
          allowMissingInherited: true,
        });
        const { refused, missing: absent } = refusedKeys(checked);
        if (refused.size === 0 && absent.size === 0) break;
        if (refused.size > 0) {
          built = Object.fromEntries(Object.entries(built).filter(([key]) => !refused.has(key)));
          for (const key of refused) {
            notices.add(
              where,
              "value_refused",
              `The value for ${shown(fields.get(key)?.label ?? key)} doesn't fit the template, so it isn't imported.`,
            );
          }
          continue;
        }
        missing = [];
        built = { ...built };
        for (const key of absent) {
          const field = fields.get(key);
          if (options.fillMissing === true && field !== undefined) {
            if (field.kind === "text" || field.kind === "long_text") {
              built[key] = field.repeatable ? [MISSING_TEXT] : MISSING_TEXT;
              filled.push(key);
              continue;
            }
            if (field.kind === "date") {
              built[key] = field.repeatable ? [MISSING_DATE] : MISSING_DATE;
              filled.push(key);
              continue;
            }
          }
          missing.push(key);
        }
        if (missing.length > 0) break;
      }
      const identifiers = values.identifiers.filter(
        (id) =>
          Object.hasOwn(built, "reference_code") &&
          JSON.stringify(built.reference_code) === JSON.stringify(id),
      );
      const parentKey = path.slice(0, -1).join("/");
      const parent = path.length === 0 ? null : (indexOf.get(parentKey) ?? null);
      indexOf.set(path.join("/"), units.length);
      byLevel[level] = (byLevel[level] ?? 0) + 1;
      if (internal) staffOnlyUnits += 1;
      units.push(
        Object.freeze({
          path: Object.freeze([...path]),
          parent,
          level,
          title,
          fields: Object.freeze(built),
          identifiers: Object.freeze(identifiers.map((i) => Object.freeze({ ...i }))),
          staffOnly: internal,
          filled: Object.freeze(filled.sort()),
          missing: Object.freeze(missing.sort()),
        }),
      );
    }
    const report: EadImportReport = Object.freeze({
      version: read.report.version,
      namespaced: read.report.namespaced,
      fileId: read.findingAid.header.id,
      unitCount: units.length,
      byLevel: Object.freeze(byLevel),
      unmapped: read.report.unmapped,
      levelChanges: read.report.levelChanges,
      warnings: Object.freeze([...read.report.warnings, ...notices.items]),
      names: Object.freeze(
        [...names.values()].slice(0, MAX_IMPORT_NOTICES).map((n) =>
          Object.freeze({
            label: n.label,
            ...(n.identifier === undefined ? {} : { identifier: n.identifier }),
            units: n.units.size,
          }),
        ),
      ),
      omitted: read.report.omitted + notices.omitted + Math.max(0, names.size - MAX_IMPORT_NOTICES),
      staffOnlyUnits,
      blocked: units.some((u) => u.missing.length > 0),
    });
    return { ok: true, value: Object.freeze({ units: Object.freeze(units), report }) };
  } catch {
    return fail([], "unreadable", "The finding aid could not be planned for import.");
  }
}
