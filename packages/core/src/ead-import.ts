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
import { shown, withoutBadText, type JsonValue } from "./plain-data.js";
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
  MAX_REPEATS,
  MAX_SHORT_TEXT_LENGTH,
  MAX_TEXT_LENGTH,
  checkRecordAgainstTemplate,
  fillCalculatedFields,
  indexTemplates,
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
/** The first line of a staff-only unit's staff notes (when the template has staff-only notes). */
export const STAFF_ONLY_NOTE =
  'Staff-only in the imported finding aid (audience="internal"): check this record before publishing it.';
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
  /**
   * What this unit lost, short lines (at most `MAX_DROPPED_PER_UNIT`), kept
   * even when the report's own lists are past their caps (S-069b2).
   */
  readonly dropped: readonly string[];
  /** How many more it lost than `dropped` names. */
  readonly droppedMore: number;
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
  // A cut that lands after a space would leave text ending in one, which a
  // title and a single line refuse.
  return text.slice(0, end).trimEnd();
}

/** `value` and everything in it, frozen: a caller can't change a draft the report describes. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

/** What a unit lost: these notices are listed before routine ones when the list overflows (S-069b2 f). */
const LOSS_CODES: ReadonlySet<string> = new Set(["value_refused", "staff_only_not_kept"]);
/** Codes of notices that say a value of the unit wasn't imported or was shortened. */
const DROP_CODES: ReadonlySet<string> = new Set([
  "value_refused",
  "staff_only_not_kept",
  "no_field",
  "text_cut",
  "extra_values",
  "uri_not_kept",
  "term_not_kept",
]);
/** At most this many dropped values are named for each unit; the rest are counted. */
export const MAX_DROPPED_PER_UNIT = 8;
const MAX_DROPPED_LENGTH = 200;

class Notices {
  private readonly routine: EadNotice[] = [];
  private readonly losses: EadNotice[] = [];
  private order: EadNotice[] = [];
  private routineOmitted = 0;
  private lossOmitted = 0;
  /** What each unit lost, kept whatever the lists' caps (S-069b2 f): a short list and a count. */
  private readonly dropped = new Map<string, { list: string[]; more: number }>();

  add(path: string, code: string, message: string): void {
    const notice = Object.freeze({ path, code, message });
    const loss = LOSS_CODES.has(code);
    const list = loss ? this.losses : this.routine;
    if (list.length >= MAX_IMPORT_NOTICES) {
      if (loss) this.lossOmitted += 1;
      else this.routineOmitted += 1;
    } else {
      list.push(notice);
      this.order.push(notice);
    }
    if (DROP_CODES.has(code)) {
      const entry = this.dropped.get(path) ?? { list: [], more: 0 };
      if (entry.list.length < MAX_DROPPED_PER_UNIT) {
        const line = `${code}: ${message}`;
        entry.list.push(
          line.length > MAX_DROPPED_LENGTH ? `${line.slice(0, MAX_DROPPED_LENGTH)}…` : line,
        );
      } else entry.more += 1;
      this.dropped.set(path, entry);
    }
  }

  /**
   * Under the cap: every notice in the order it was made. Past it: the
   * losses first (a value refused, staff-only text not kept), then routine
   * notices up to the cap, so what a person must act on is never the part
   * that is only counted.
   */
  get items(): EadNotice[] {
    if (this.order.length <= MAX_IMPORT_NOTICES && this.lossOmitted + this.routineOmitted === 0) {
      return this.order;
    }
    const room = Math.max(0, MAX_IMPORT_NOTICES - this.losses.length);
    return [...this.losses, ...this.routine.slice(0, room)];
  }

  get omitted(): number {
    const listed = this.items.length;
    return (
      this.losses.length + this.routine.length - listed + this.lossOmitted + this.routineOmitted
    );
  }

  droppedFor(path: string): { readonly list: readonly string[]; readonly more: number } {
    return this.dropped.get(path) ?? { list: [], more: 0 };
  }
}

/**
 * `text` made to fit what a `text` or `long_text` field takes: no control or
 * direction-changing characters, one line for `text`, cut to the limit
 * (S-069b2 h). The same text if nothing needed changing.
 */
function fitText(text: string, field: FieldDefinition): string {
  let value = withoutBadText(text);
  if (field.kind === "text") value = value.replace(/[\u0085\u2028\u2029\s]+/g, " ").trim();
  const max =
    field.kind === "long_text"
      ? (field.maxLength ?? MAX_LONG_TEXT_LENGTH)
      : (field.maxLength ?? MAX_TEXT_LENGTH);
  return cut(value, max);
}

/** `text` cut to `max` characters, with the cut reported: nothing is shortened silently. */
function cutNoted(
  text: string,
  max: number,
  what: string,
  where: string,
  notices: Notices,
): string {
  if (text.length <= max) return text;
  notices.add(
    where,
    "text_cut",
    `${what} is longer than ${String(max)} characters, so only its start is imported; the whole text is in the original file.`,
  );
  return cut(text, max);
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
  const text = cutNoted(label, MAX_SHORT_TEXT_LENGTH, "A name or term", where, notices);
  if (identifier !== undefined) {
    if (webUrlProblem(identifier) === undefined) {
      // The vocabulary the file names first, then the others: a names URI
      // under source="lcsh" is still a Library of Congress URI.
      const named = source?.toLowerCase();
      const vocabularies = ["lcsh", "lcnaf", "lcgft"];
      const order =
        named !== undefined && vocabularies.includes(named)
          ? [named, ...vocabularies.filter((v) => v !== named)]
          : vocabularies;
      for (const vocabulary of order) {
        const checked = validateControlledTerm({ label: text, uri: identifier, vocabulary });
        if (checked.ok) return { label: text, uri: identifier, vocabulary };
      }
    }
    // Whatever it was (an authority file number, another site's address):
    // said, never dropped silently.
    notices.add(
      where,
      "uri_not_kept",
      `The identifier ${shown(identifier)} of ${shown(text)} isn't a Library of Congress URI Oculus checks, so the term is imported as a local term.`,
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
    // D-141: a value with no field of its own says what it was.
    this.push(key, key === "notes" ? `${what}: ${text}` : text);
  }

  /** The record's fields, each value as its field takes it (one, a list, or joined text). */
  build(): Record<string, FieldValue> {
    const out: Record<string, FieldValue> = {};
    for (const [key, list] of this.values) {
      const field = this.fields.get(key);
      if (field === undefined || list.length === 0) continue;
      const texts = list.filter((x): x is string => typeof x === "string");
      const textMax =
        field.kind === "long_text"
          ? (field.maxLength ?? MAX_LONG_TEXT_LENGTH)
          : field.kind === "text"
            ? (field.maxLength ?? MAX_TEXT_LENGTH)
            : undefined;
      if (textMax !== undefined && !field.repeatable) {
        // One value: paragraphs for long text, one line for text.
        out[key] = cutNoted(
          texts.join(field.kind === "long_text" ? "\n\n" : "; "),
          textMax,
          `The text for ${shown(field.label)}`,
          this.where,
          this.notices,
        );
      } else if (field.repeatable) {
        // Each text of a repeatable text field is cut to fit, as one value is.
        const fitted =
          textMax === undefined
            ? list
            : texts.map((text) =>
                cutNoted(
                  text,
                  textMax,
                  `A value for ${shown(field.label)}`,
                  this.where,
                  this.notices,
                ),
              );
        // The same value twice is one value (a name given as creator and as
        // access point); the template refuses a list with duplicates whole.
        const seen = new Set<string>();
        const unique = fitted.filter((value) => {
          const text = JSON.stringify(value);
          if (seen.has(text)) return false;
          seen.add(text);
          return true;
        });
        if (unique.length > MAX_REPEATS) {
          this.notices.add(
            this.where,
            "extra_values",
            `${shown(field.label)} takes at most ${String(MAX_REPEATS)} values; ${String(unique.length - MAX_REPEATS)} more weren't imported.`,
          );
        }
        out[key] = unique.slice(0, MAX_REPEATS);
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

  // A staff-only unit's title, identifiers, names and links go to their
  // usual fields (D-141), so the draft itself says what it is, where the
  // template has a staff-only notes field to say it in.
  if (staffOnly) {
    const notes = fields.get("notes");
    if (notes?.kind === "long_text" && notes.visibility === "staff") {
      v.push("notes", STAFF_ONLY_NOTE);
    }
  }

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
      v.text("notes", moreIds.join("; "), false, "Other unit IDs");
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
    // Where things are is staff-only (D-040, D-290): a staff export writes
    // containers unmarked, so read back they stay out of public fields.
    if (field?.visibility === "staff" && (field.kind === "text" || field.kind === "long_text")) {
      v.push("storage_location", text);
    } else {
      v.text("notes", text, true, "Location");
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
      const place: Record<string, JsonValue> = {
        label: cutNoted(point.label, MAX_SHORT_TEXT_LENGTH, "A place name", where, notices),
      };
      if (point.identifier !== undefined) {
        if (webUrlProblem(point.identifier) === undefined) place.uri = point.identifier;
        else {
          notices.add(
            where,
            "uri_not_kept",
            `The identifier ${shown(point.identifier)} of ${shown(point.label)} isn't a web address, so it isn't imported.`,
          );
        }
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
    if (link.label !== undefined) {
      value.label = cutNoted(link.label, MAX_SHORT_TEXT_LENGTH, "A link's label", where, notices);
    }
    v.push(DIGITAL_OBJECTS_FIELD, value);
  }
  return v;
}

function noteName(
  names: Map<string, { label: string; identifier?: string; units: Set<string> }>,
  name: EadName | EadAccessPoint,
  where: string,
): void {
  const key =
    name.identifier === undefined
      ? `label:${name.label.toLowerCase()}`
      : `identifier:${name.identifier}`;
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
 * Levels that Oculus's arrangement accepts (`canFileUnder`): fonds, then
 * series, collection, file and item, each under a higher one (series and
 * files also under their own kind), a fonds under nothing and an item
 * holding nothing. EAD often puts series under a collection, and marks
 * parts of a fonds as fonds-level too (subfonds, record groups). In order:
 *
 * 1. a fonds that isn't the top unit becomes a series, and an item that
 *    holds units becomes a file (neither can stay, whatever is around it);
 * 2. bottom up, a unit that can't hold its children is raised to the
 *    deepest level that can (the top unit to a fonds, so a collection
 *    holding series becomes a fonds);
 * 3. top down, a child that still can't go under its parent is lowered to
 *    the highest level that can (a net: step 2 leaves none).
 *
 * The result always passes the arrangement's rules. Each change is reported
 * (`level_adjusted`). `units` are top down, as `eadUnits`.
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
  for (let i = 0; i < units.length; i += 1) {
    if (levels[i] === "fonds" && parentOf[i] !== -1) levels[i] = "series";
    if (levels[i] === "item" && (childrenOf[i] ?? []).length > 0) levels[i] = "file";
  }
  for (let i = units.length - 1; i >= 0; i -= 1) {
    const level = levels[i];
    if (level === undefined) continue;
    const children = (childrenOf[i] ?? []).map((c) => levels[c]);
    const fits = (candidate: ArchivalLevel) =>
      children.every((c) => c === undefined || canFileUnder(c, candidate));
    if (fits(level)) continue;
    const top = parentOf[i] === -1;
    const candidates = LEVELS_BY_RANK.filter(
      (l) => LEVEL_RANK[l] < LEVEL_RANK[level] && (top || l !== "fonds") && fits(l),
    );
    // The top unit becomes a fonds (EAD's collection over series is
    // Oculus's fonds); a unit lower down, the deepest level that fits.
    const raised = top ? candidates[0] : candidates.at(-1);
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

interface Refusals {
  /** Field key → the indexes of the list values refused, or "all" for the whole field. */
  readonly refused: Map<string, Set<number> | "all">;
  /** Required fields with no value at all. */
  readonly missing: Set<string>;
  /** A problem that names no field (a whole-record rule): nothing was checked field by field. */
  readonly other: string | undefined;
}

/** What the template check refuses, by field (the record's own issues). */
function refusedKeys(issues: readonly Issue[]): Refusals {
  const refused = new Map<string, Set<number> | "all">();
  const missing = new Set<string>();
  let other: string | undefined;
  for (const i of issues) {
    const key = i.path[1];
    if (i.path[0] !== "fields" || typeof key !== "string") {
      other ??= i.message;
      continue;
    }
    // "required" on the field itself is a missing field; deeper (a term
    // with no vocabulary where the template wants one) it is a refused value.
    if (i.code === "required" && i.path.length === 2) {
      missing.add(key);
      continue;
    }
    const index = i.path[2];
    const known = refused.get(key);
    if (typeof index !== "number" || known === "all") refused.set(key, "all");
    else refused.set(key, (known ?? new Set<number>()).add(index));
  }
  for (const key of refused.keys()) missing.delete(key);
  return { refused, missing, other };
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
    // Checked once here and indexed: every unit is then checked against the
    // index, not against a template validated again for each one (with a
    // template of thousands of list options that was most of a plan's time).
    const registry = indexTemplates([template.value]);
    if (!registry.ok) {
      return fail(["template"], "invalid_template", "The template is not valid.");
    }
    const fields = new Map(template.value.fields.map((f) => [f.key, f]));
    const notices = new Notices();
    const names = new Map<string, { label: string; identifier?: string; units: Set<string> }>();
    const inTree = eadUnits(read.findingAid);
    const indexOf = new Map<string, number>();
    const unitIds = new Map<string, string>();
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
      // One line: the reader folds tabs and line breaks, but Unicode's own
      // line and paragraph separators stay, and a title refuses them.
      title = title.replace(/[\u0085\u2028\u2029\s]+/g, " ").trim();
      if (title === "") title = "Untitled";
      title = cutNoted(title, MAX_TITLE_LENGTH, "The title", where, notices);
      let built = values.build();
      const filled: string[] = [];
      const filledBefore = new Set<string>();
      let missing: string[] = [];
      // Drop refused values, fill or name what's missing, and check again
      // until the draft passes or a required field can't be had. A round
      // either drops a field for good or fills one that is never filled
      // twice, so the rounds end; the cap is only a guard.
      const refuse = (message: string): Validated<never> =>
        fail(
          ["units", ...path],
          "invalid_unit",
          `A unit at ${where} can't be a record: ${message}`,
        );
      // Fields whose refused real text was already tidied once: a second
      // refusal drops the value, so the rounds end.
      const tidied = new Set<string>();
      const check = (): Refusals | Validated<never> => {
        // A record has limits of its own (values and text in all). A unit
        // past them loses its largest field, reported, until it fits: one
        // huge unit doesn't refuse the whole file.
        for (;;) {
          const record = validateRecord({
            kind: "archival_unit",
            id: newRecordId(),
            organizationId,
            templateKey: template.value.key,
            level,
            title,
            createdAt: stamp,
            updatedAt: stamp,
            // Smart forms (T-194, D-612): calculated fields fill themselves.
            fields: fillCalculatedFields(template.value, built),
          });
          if (record.ok) {
            return refusedKeys(
              checkRecordAgainstTemplate(record.value, registry.value, {
                // The service checks identifiers and places against the database.
                checkers: { identifier: () => [], place: () => [] },
                allowMissingInherited: true,
              }),
            );
          }
          const reason = record.issues[0]?.message ?? "";
          const entries = Object.entries(built);
          // Too many values: the longest list. Otherwise (too much text):
          // whatever is largest written out.
          const tooMany = record.issues[0]?.code === "too_many_values";
          let largest: string | undefined;
          let size = 0;
          for (const [key, value] of entries) {
            if (tooMany && !(Array.isArray(value) && value.length > 1)) continue;
            const length = tooMany ? (value as unknown[]).length : JSON.stringify(value).length;
            if (length > size) {
              largest = key;
              size = length;
            }
          }
          if (largest === undefined) {
            for (const [key, value] of entries) {
              const length = JSON.stringify(value).length;
              if (length > size) {
                largest = key;
                size = length;
              }
            }
          }
          if (largest === undefined) return refuse(reason);
          const gone = largest;
          const value = built[gone];
          const label = shown(fields.get(gone)?.label ?? gone);
          // Half of a list or of a long text is kept; only a value that
          // can't be halved goes whole, and it is then never "filled".
          let smaller: FieldValue | undefined;
          if (Array.isArray(value) && value.length > 1) {
            smaller = value.slice(0, Math.ceil(value.length / 2));
          } else if (typeof value === "string" && value.length > 1000) {
            smaller = cut(value, Math.ceil(value.length / 2));
          }
          built = Object.fromEntries(entries.filter(([key]) => key !== gone));
          if (smaller !== undefined && smaller !== "") {
            built[gone] = smaller;
            notices.add(
              where,
              "text_cut",
              `This unit holds more than one record can (${reason}), so only the first half of ${label} is imported; the rest is in the original file.`,
            );
          } else {
            filledBefore.add(gone);
            notices.add(
              where,
              "value_refused",
              `This unit holds more than one record can (${reason}), so the value for ${label} isn't imported.`,
            );
          }
        }
      };
      let settled = false;
      for (let round = 0; round <= fields.size * 4 + 8 && !settled; round += 1) {
        const result = check();
        if ("ok" in result) return result;
        const { refused, missing: absent } = result;
        missing = [];
        if (refused.size === 0 && absent.size === 0) {
          if (result.other !== undefined) return refuse(result.other);
          settled = true;
          break;
        }
        if (refused.size > 0) {
          const next: Record<string, FieldValue> = {};
          for (const [key, value] of Object.entries(built)) {
            const bad = refused.get(key);
            if (bad === undefined) {
              next[key] = value;
              continue;
            }
            // A real text the template refuses (stray control characters, a
            // line break in a one-line field, too long) is tidied to fit
            // once, not replaced by a placeholder (S-069b2 h).
            const field = fields.get(key);
            if (
              !tidied.has(key) &&
              !filled.includes(key) &&
              field !== undefined &&
              (field.kind === "text" || field.kind === "long_text")
            ) {
              const state = { changed: false };
              const fix = (v: FieldValue, index: number): FieldValue => {
                if (typeof v !== "string" || (bad !== "all" && !bad.has(index))) return v;
                const fitted = fitText(v, field);
                if (fitted !== v && fitted !== "") state.changed = true;
                return fitted !== "" ? fitted : v;
              };
              const repaired = Array.isArray(value) ? value.map(fix) : fix(value, 0);
              if (state.changed) {
                tidied.add(key);
                next[key] = repaired;
                notices.add(
                  where,
                  "value_adjusted",
                  `A value for ${shown(field.label)} didn't fit the template as the file gave it, so it was tidied (control characters, line breaks or length); the original is in the file.`,
                );
                continue;
              }
            }
            // Only the refused values of a list go; the rest stay.
            const rest =
              bad !== "all" && Array.isArray(value) ? value.filter((_, i) => !bad.has(i)) : [];
            const label = shown(fields.get(key)?.label ?? key);
            if (rest.length > 0) {
              next[key] = rest;
              notices.add(
                where,
                "value_refused",
                `${String(bad === "all" ? 0 : bad.size)} of the values for ${label} don't fit the template, so they aren't imported.`,
              );
              continue;
            }
            // A placeholder the template refuses (a short maximum length, a
            // pattern) is not a filled field.
            const at = filled.indexOf(key);
            if (at >= 0) filled.splice(at, 1);
            notices.add(
              where,
              "value_refused",
              `The value for ${label} doesn't fit the template, so it isn't imported.`,
            );
          }
          built = next;
          continue;
        }
        let filledNow = false;
        built = { ...built };
        for (const key of absent) {
          const field = fields.get(key);
          // Never fill a field whose placeholder the template already refused.
          const canFill =
            options.fillMissing === true && field !== undefined && !filledBefore.has(key);
          if (canFill && (field.kind === "text" || field.kind === "long_text")) {
            built[key] = field.repeatable ? [MISSING_TEXT] : MISSING_TEXT;
          } else if (canFill && field.kind === "date") {
            built[key] = field.repeatable ? [MISSING_DATE] : MISSING_DATE;
          } else {
            missing.push(key);
            continue;
          }
          filled.push(key);
          filledBefore.add(key);
          filledNow = true;
        }
        // Nothing more to try: what is still missing blocks the import.
        if (!filledNow) settled = true;
      }
      if (!settled) {
        // Unreachable while the count above holds; if it ever doesn't, the
        // draft is blocked rather than passed unchecked.
        const result = check();
        if ("ok" in result) return result;
        missing = [...new Set([...result.refused.keys(), ...result.missing])];
      }
      // The identifiers the record must hold: those its reference code
      // still names (one value, or a list when the field is repeatable).
      const kept = Object.hasOwn(built, "reference_code")
        ? new Set(
            (Array.isArray(built.reference_code)
              ? built.reference_code
              : [built.reference_code]
            ).map((value) => JSON.stringify(value)),
          )
        : new Set<string>();
      const identifiers = values.identifiers.filter((id) => kept.has(JSON.stringify(id)));
      for (const id of identifiers) {
        const text = JSON.stringify(id);
        const first = unitIds.get(text);
        if (first === undefined) unitIds.set(text, where);
        else {
          notices.add(
            where,
            "duplicate_unit_id",
            `The unit ID ${shown(id.value)} is also the unit ID at ${first}; a record's identifier must be its own, so the import will be refused until one is changed or the IDs are imported as text.`,
          );
        }
      }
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
          fields: deepFreeze(built),
          identifiers: Object.freeze(identifiers.map((i) => Object.freeze({ ...i }))),
          staffOnly: internal,
          filled: Object.freeze(filled.sort()),
          missing: Object.freeze(missing.sort()),
          dropped: Object.freeze(notices.droppedFor(where).list.slice()),
          droppedMore: notices.droppedFor(where).more,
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
