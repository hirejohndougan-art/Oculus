/**
 * Links between records (roadmap T-015, decisions D-039 and D-045).
 *
 * A `record_link` field (templates.ts) holds `{ recordId, label }`: a link
 * from one record to another of the same organization, such as an item's
 * creator on the Authorities list (an agent record), the event a photograph
 * shows, or a related record. A place value's optional `recordId` is the
 * same kind of link, to a place record.
 *
 * `makeRecordLinkChecker(records)` makes the checker for both, from the
 * organization's records (a list or a lookup from `indexRecords`, which
 * refuses a set mixing organizations, D-030). Pass it as
 * `checkers.record_link` and `checkers.place`. For each value it checks:
 *
 * - the record being checked belongs to the organization the checker was made
 *   for (`wrong_organization_checker`), so one organization's records never
 *   vouch for another's links;
 * - the record linked to is in the set and valid (`unknown_record`; an ID
 *   used twice or a record that isn't valid is `unusable_record`), so a link
 *   can never point at another organization's record, whose ID is simply not
 *   in the set;
 * - its kind is one the field allows (`wrong_record_kind`): a place
 *   record for a place value, one of `recordKinds` for a `record_link`;
 * - it is not the record itself (`self_link`).
 *
 * Messages never quote the linked record's title or values, and never say
 * whether an ID belongs to another organization: an ID that isn't this
 * organization's is "not found", whatever it is.
 *
 * The checker belongs to the organization of the set it was made from, read
 * from every entry, valid or not, or to the `organizationId` given for an
 * empty set (records of another organization than the one given are
 * refused). One made from an empty set with no organization belongs to
 * none: it refuses every value that names a record (`no_organization_checker`;
 * a place with only a name needs no record), and nothing
 * that accepts a checker trusts it (T-015a review).
 *
 * The checker holds a snapshot of each record's ID, kind and organization
 * only, taken when it is made: make it again after records are added,
 * removed or changed kind. `publicOutput` reads the same snapshot (through
 * `linkTargetKind`) to decide whether a link may name the record it points
 * at: only one made by this function, for the record's own organization,
 * can.
 *
 * **Public sites show nothing of a link they can't follow** (D-045). A
 * `record_link` whose record is unpublished, held back by a deed (D-043),
 * another organization's, or can't be vouched for (any other checker) puts
 * nothing in public output: no ID, no label, no placeholder, since a label
 * copied from the record (a donor's name, a private item's title) would
 * reveal it. The public view (`publicView`) holds no `record_link` values
 * at all. Staff views (the effective record) keep every link. A link whose
 * record no longer exists (`unknown_record` from this checker) is left out
 * the same way when publishing, and `publicOutput` reports it to staff as
 * `link_target_missing` in `staffWarnings` rather than refusing the record;
 * saving it is still refused (S-011c).
 *
 * **A place value naming a place record shows its name only when vouched
 * for** (D-048): the checker given as `checkers.place` (to `effectiveRecord`
 * and to `publicOutput`) must be one made here, for the record's own
 * organization, holding that record as a place. Then the name (and gazetteer
 * URI) is shown even when the place record isn't published, never its ID or
 * a link. Otherwise the whole value is left out of the public view and
 * output: it may be another kind of value, such as a record link's label,
 * left in a field a template edit made a place.
 *
 * A template edit that narrows a field's `recordKinds` is reported by
 * `templateChanges` as `record_kind_removed` when given this checker
 * (`options.linkChecker`); labels that no longer match the linked record's
 * title are listed by `findStaleLinkLabels` (link-label-report.ts, staff
 * only). Both are T-015a (D-055).
 *
 * Checkers never throw, and return frozen lists of problems whose paths are
 * relative to the value (`["recordId"]`).
 */
import { types } from "node:util";
import { issue, isPlainObject, type Issue, type Validated } from "./issues.js";
import { RECORD_KINDS, type RecordKind } from "./records.js";
import { isRecordId, type RecordId } from "./record-id.js";
import {
  isOrganizationId,
  mixedOrganizationsIssue,
  oneOrganization,
  organizationIdOf,
  type OrganizationId,
} from "./organizations.js";
import { IssueList, readPlainData, shown, type JsonValue } from "./plain-data.js";
import { recordSet } from "./effective.js";
import type { FieldProblem, FieldValueChecker } from "./templates.js";
import { markLinkChecker } from "./record-link-brand.js";

export { isOtherOrganizationsLinkChecker, linkTargetKind } from "./record-link-brand.js";

const NONE: readonly FieldProblem[] = Object.freeze([]);

function problem(
  code: string,
  message: string,
  path: readonly string[] = [],
): readonly FieldProblem[] {
  return Object.freeze([Object.freeze({ code, message, path: Object.freeze([...path]) })]);
}

const UNREADABLE = problem("unreadable", "This value could not be read as plain data.");

/** An own data property of a plain object, or undefined. Never runs a getter. */
function own(value: unknown, key: string): unknown {
  if (!isPlainObject(value)) return undefined;
  const d = Object.getOwnPropertyDescriptor(value, key);
  return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
}

/** The kinds a field's values may link to. */
function allowedKinds(field: unknown): readonly RecordKind[] | undefined {
  const kind = own(field, "kind");
  if (kind === "place") return ["place"];
  if (kind !== "record_link") return undefined;
  const listed = own(field, "recordKinds");
  if (listed === undefined) return RECORD_KINDS;
  return Array.isArray(listed) ? (listed as RecordKind[]) : [];
}

/**
 * Make the checker for `record_link` values and for the `recordId` of place
 * values, from the organization's records: a list, or a lookup from
 * `indexRecords`. A set that holds records of more than one organization, or
 * can't be read, makes no checker (the issue `indexRecords` gives). See the
 * module header for what it checks. Never throws.
 *
 * The checker's organization is the set's, read from every entry, valid or
 * not, so a set of another organization's invalid records still makes that
 * organization's checker. Give `organizationId` to say whose records these
 * must be: a set of another organization is refused (`wrong_organization`,
 * naming nothing), and an empty set then makes that organization's checker,
 * which holds no records. A checker made from an empty set without
 * `organizationId` belongs to no organization: it refuses every link, and
 * nothing that accepts a checker trusts it for anything.
 */
export function makeRecordLinkChecker(
  records: unknown,
  organizationId?: unknown,
  relations?: ReadonlyMap<string, RelationshipType>,
): Validated<FieldValueChecker> {
  if (organizationId !== undefined && !isOrganizationId(organizationId)) {
    return {
      ok: false,
      issues: [
        Object.freeze({
          path: Object.freeze(["organizationId"]),
          code: "invalid_organization",
          message: "Give a valid organization ID.",
        }),
      ],
    };
  }
  const found = recordSet(records);
  if (!found.ok) return found;
  if (
    organizationId !== undefined &&
    found.value.organizationId !== undefined &&
    found.value.organizationId !== organizationId
  ) {
    return {
      ok: false,
      issues: [
        Object.freeze({
          path: Object.freeze([]),
          code: "wrong_organization",
          message:
            "These records belong to another organization, so they can't make this organization's record link checker.",
        }),
      ],
    };
  }
  const owner: OrganizationId | undefined = found.value.organizationId ?? organizationId;
  const kinds = new Map<RecordId, RecordKind | undefined>();
  for (const [id, record] of found.value.byId) kinds.set(id, record?.kind);

  const checker: FieldValueChecker = (value, field, record) => {
    try {
      // The type says a record, but callers may pass anything at run time.
      if (typeof (record as unknown) !== "object" || (record as unknown) === null) {
        return UNREADABLE;
      }
      if (owner !== undefined && organizationIdOf(record) !== owner) {
        return problem(
          "wrong_organization_checker",
          "This record link checker was made from another organization's records, so it can't check this record's links.",
        );
      }
      const allowed = allowedKinds(field);
      if (allowed === undefined) {
        return problem(
          "wrong_checker",
          "The record link checker is for record_link and place values only.",
        );
      }
      if (!isPlainObject(value)) {
        return problem("not_an_object", "A link to a record must be an object with a recordId.");
      }
      const target = own(value, "recordId");
      // A place may name no place record; a record_link must name one.
      if (target === undefined && own(field, "kind") === "place") return NONE;
      // A checker of no organization vouches for no record (a name-only
      // place, above, needs none).
      if (owner === undefined) {
        return problem(
          "no_organization_checker",
          "This record link checker was made from no records and for no organization, so it can't check any link.",
        );
      }
      if (!isRecordId(target)) {
        return problem("invalid_id", "recordId must be a record ID.", ["recordId"]);
      }
      if (target === own(record, "id")) {
        return problem("self_link", "A record can't link to itself.", ["recordId"]);
      }
      if (!kinds.has(target)) {
        return problem(
          "unknown_record",
          "There is no record with this ID in this organization's records.",
          ["recordId"],
        );
      }
      const kind = kinds.get(target);
      if (kind === undefined) {
        return problem(
          "unusable_record",
          "The record this links to can't be used: its ID is used twice, or it isn't valid.",
          ["recordId"],
        );
      }
      if (!allowed.includes(kind)) {
        return problem(
          "wrong_record_kind",
          `This field links to ${allowed.join(" or ")} records, not ${kind} records.`,
          ["recordId"],
        );
      }
      // The relationship type (T-155b1, D-318): one of the organization's,
      // and allowed between these two kinds of record.
      // A checker made without the types (the public output, which reads
      // only what was checked when it was saved) leaves the relation as saved.
      const relation = own(value, "relation");
      if (relation !== undefined && relations !== undefined) {
        const found = typeof relation === "string" ? relations.get(relation) : undefined;
        // Another organization's type vouches for nothing here (D-030).
        const type = found?.organizationId === owner ? found : undefined;
        if (type === undefined) {
          return problem("unknown_relation", "There is no such relationship type here.", [
            "relation",
          ]);
        }
        const from = own(record, "kind");
        if (
          (type.fromKinds !== undefined && !type.fromKinds.includes(from as RecordKind)) ||
          (type.toKinds !== undefined && !type.toKinds.includes(kind))
        ) {
          return problem(
            "wrong_relation_kinds",
            `"${type.label}" doesn't link a ${String(from)} record to a ${kind} record.`,
            ["relation"],
          );
        }
      }
      return NONE;
    } catch {
      return UNREADABLE;
    }
  };
  markLinkChecker(checker, owner, kinds);
  return { ok: true, value: checker };
}

// ---------------------------------------------------------------------------
// Relationship types (T-155b1, D-318), kept with the link checker so one-request
// mode loads no module more (D-273).
/**
 * Relationship types (T-155b1, D-318): the organization's two-way kinds of
 * link between records, as CollectiveAccess's relationship types. Each has a
 * key, a label for each direction ("photographed" from the photographer to
 * the photograph, "photographed by" back), and optionally the record kinds
 * allowed at each end. A `record_link` value may name one as `relation`
 * (templates.ts); the record link checker (record-links.ts) checks the name
 * and the kinds at both ends when it is given the organization's types.
 *
 * `indexRelationshipTypes` validates a whole list once into a frozen map
 * (keys unique, one organization). Nothing here throws on bad input.
 */

/**
 * Untrusted input read once into plain data (no Proxies, getters or
 * prototypes), and its own keys as a null-prototype view. (Kept here, not
 * taken from storage.ts: storage is staff-only, D-040.)
 */
function readInput(
  input: unknown,
  issues: IssueList,
): { copy: JsonValue; data: Readonly<Record<string, JsonValue | undefined>> } | undefined {
  if (types.isProxy(input) || !isPlainObject(input)) {
    issues.add([], "not_an_object", "A relationship type must be a plain object.");
    return undefined;
  }
  const read = readPlainData(input, [], LIMITS, issues);
  if (read === undefined || !isPlainObject(read)) return undefined;
  const copy = JSON.parse(JSON.stringify(read)) as Record<string, JsonValue>;
  const data = Object.create(null) as Record<string, JsonValue | undefined>;
  for (const key of Object.keys(copy)) data[key] = copy[key];
  return { copy: Object.freeze(copy), data };
}

export interface RelationshipType {
  readonly organizationId: OrganizationId;
  /** Lowercase letters, digits and `_`, starting with a letter; never changes. */
  readonly key: string;
  /** Read from the record that holds the link: "photographed". */
  readonly label: string;
  /** Read from the record linked to: "photographed by". */
  readonly inverseLabel: string;
  /** The kinds of record that may hold such a link. Left out: any. */
  readonly fromKinds?: readonly RecordKind[];
  /** The kinds of record such a link may point to. Left out: any. */
  readonly toKinds?: readonly RecordKind[];
  readonly note?: string;
}

export const RELATIONSHIP_KEY = /^[a-z][a-z0-9_]{0,63}$/;
export const MAX_RELATIONSHIP_LABEL = 100;
export const MAX_RELATIONSHIP_TYPES = 500;

const KEYS = ["organizationId", "key", "label", "inverseLabel", "fromKinds", "toKinds", "note"];
const LIMITS = {
  maxDepth: 2,
  maxValues: 40,
  maxStringLength: 2000,
  maxKeyLength: 64,
  maxTotalChars: 4000,
} as const;
const BREAKS = /[\t\n\r\u2028\u2029]/;

function label(value: JsonValue | undefined, path: string, issues: IssueList): void {
  if (typeof value !== "string" || value.trim() === "") {
    issues.add([path], "required", "Each direction needs a label.");
  } else if (value !== value.trim() || BREAKS.test(value)) {
    issues.add([path], "invalid_label", "A label is one line, with no spaces at either end.");
  } else if (value.length > MAX_RELATIONSHIP_LABEL) {
    issues.add(
      [path],
      "too_long",
      `A label can be at most ${String(MAX_RELATIONSHIP_LABEL)} characters.`,
    );
  }
}

function kinds(value: JsonValue | undefined, path: string, issues: IssueList): void {
  if (value === undefined) return;
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((k) => !(RECORD_KINDS as readonly unknown[]).includes(k)) ||
    new Set(value).size !== value.length
  ) {
    issues.add(
      [path],
      "invalid_kinds",
      `Give one or more different record kinds: ${RECORD_KINDS.join(", ")}.`,
    );
  }
}

/** Check one relationship type from untrusted input. Never throws. */
export function validateRelationshipType(input: unknown): Validated<RelationshipType> {
  try {
    const issues = new IssueList();
    const view = readInput(input, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    for (const key of Object.keys(d)) {
      if (!KEYS.includes(key)) {
        issues.add(
          [key],
          "unknown_property",
          `${shown(key)} is not a property of a relationship type.`,
        );
      }
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(["organizationId"], "invalid_organization", "Give the organization's ID.");
    }
    if (typeof d.key !== "string" || !RELATIONSHIP_KEY.test(d.key)) {
      issues.add(
        ["key"],
        "invalid_key",
        "A key is lowercase letters, digits and _, starting with a letter, at most 64 characters.",
      );
    }
    label(d.label, "label", issues);
    label(d.inverseLabel, "inverseLabel", issues);
    kinds(d.fromKinds, "fromKinds", issues);
    kinds(d.toKinds, "toKinds", issues);
    if (d.note !== undefined && (typeof d.note !== "string" || d.note.trim() === "")) {
      issues.add(["note"], "invalid_note", "A note is text; leave it out when there is none.");
    }
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: view.copy as unknown as RelationshipType };
  } catch {
    return unreadable("This relationship type could not be read as plain data.");
  }
}

function unreadable(message: string): { ok: false; issues: readonly Issue[] } {
  return { ok: false, issues: [issue([], "unreadable", message)] };
}

/** The organization's types by key, checked whole. Never throws. */
export function indexRelationshipTypes(
  input: unknown,
): Validated<ReadonlyMap<string, RelationshipType>> {
  try {
    if (types.isProxy(input) || !Array.isArray(input)) {
      return { ok: false, issues: [issue([], "not_a_list", "Give the types as a list.")] };
    }
    if (input.length > MAX_RELATIONSHIP_TYPES) {
      return {
        ok: false,
        issues: [
          issue([], "too_many", `At most ${String(MAX_RELATIONSHIP_TYPES)} relationship types.`),
        ],
      };
    }
    const list = [...(input as unknown[])];
    const byKey = new Map<string, RelationshipType>();
    const issues: Issue[] = [];
    list.forEach((given, i) => {
      const checked = validateRelationshipType(given);
      if (!checked.ok) {
        for (const f of checked.issues) issues.push(issue([i, ...f.path], f.code, f.message));
        return;
      }
      if (byKey.has(checked.value.key)) {
        issues.push(
          issue(
            [i, "key"],
            "duplicate_key",
            `Two relationship types have the key ${shown(checked.value.key)}.`,
          ),
        );
        return;
      }
      byKey.set(checked.value.key, checked.value);
    });
    if (issues.length > 0) return { ok: false, issues };
    if (oneOrganization([...byKey.values()]) === "mixed") {
      return { ok: false, issues: [mixedOrganizationsIssue([], "These relationship types")] };
    }
    return { ok: true, value: byKey };
  } catch {
    return unreadable("These relationship types could not be read as plain data.");
  }
}

/** True for a value that could be a relationship type's key. */
export function isRelationshipKey(value: unknown): value is string {
  return typeof value === "string" && RELATIONSHIP_KEY.test(value);
}
