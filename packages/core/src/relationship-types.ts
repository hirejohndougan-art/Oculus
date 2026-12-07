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
import { issue, type Issue, type Validated } from "./issues.js";
import {
  isOrganizationId,
  mixedOrganizationsIssue,
  oneOrganization,
  type OrganizationId,
} from "./organizations.js";
import { types } from "node:util";
import { isPlainObject } from "./issues.js";
import { IssueList, readPlainData, shown, type JsonValue } from "./plain-data.js";
import { RECORD_KINDS, type RecordKind } from "./records.js";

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
