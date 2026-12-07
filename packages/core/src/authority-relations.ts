/**
 * Relationships between authorities, from both sides (T-138c1, D-297).
 *
 * An agent record made from the `isaar-cpf-agent` preset holds its
 * relationships to other agents as `record_link` fields, one per kind
 * (ISAAR(CPF) 5.3, DACS 12): `parents`, `children`, `spouses`, `siblings`,
 * `member_of`, `members`, `predecessors`, `successors` and `related_agents`.
 * Each kind has an inverse (`AUTHORITY_RELATIONS`): a parent's `children`
 * link is the child's parent, so staff need to record it once, on either
 * record.
 *
 * `authorityRelations(record, records)` lists one record's relationships
 * from both sides: the links it holds, and the links other records of its
 * organization hold to it, each named from this record's side (the child
 * the parent's record names shows on the child's record as "Parent"). The
 * same relationship recorded on both records is listed once, as the
 * record's own link. Links to itself, to records of another organization or
 * to records not in the set are left out; so are values that aren't links.
 *
 * **Staff only.** The list reads every field of every record given, staff
 * fields included, and names other records by their titles: it is for the
 * admin's Authorities screen, never for public output. A public page shows
 * a published record's own public link fields through `publicOutput`, which
 * applies D-045 (nothing of a link to an unpublished record); the inverse
 * side may be shown publicly only from the other record's public field, the
 * other record published too (T-138g). The family and membership kinds
 * start staff-only in the preset (D-010).
 *
 * Pure, never throws for the records' contents.
 */
import { isRecordId, type RecordId } from "./record-id.js";
import type { FieldValue, RecordKind } from "./records.js";
import type { OrganizationId } from "./organizations.js";

/**
 * What `authorityRelations` reads of a record: a `CatalogRecord` is one, and
 * so is the db's lighter row with only the relationship fields.
 */
export interface RelationRecord {
  readonly id: RecordId;
  readonly kind: RecordKind;
  readonly organizationId: OrganizationId;
  readonly title: string;
  readonly fields: Readonly<Record<string, FieldValue>>;
}

/** One kind of relationship: its field, the inverse field, and its names. */
export interface AuthorityRelationKind {
  /** The field holding the links, as the record holding them sees them. */
  readonly field: string;
  /** The field that holds the same relationship seen from the other record. */
  readonly inverse: string;
  /** What the other record is to this one, for one link: "Parent". */
  readonly label: string;
}

/** The built-in kinds, in the order the Authorities screen lists them. */
export const AUTHORITY_RELATIONS: readonly AuthorityRelationKind[] = Object.freeze(
  (
    [
      ["parents", "children", "Parent"],
      ["children", "parents", "Child"],
      ["spouses", "spouses", "Spouse"],
      ["siblings", "siblings", "Sibling"],
      ["member_of", "members", "Member of"],
      ["members", "member_of", "Member"],
      ["predecessors", "successors", "Predecessor"],
      ["successors", "predecessors", "Successor"],
      ["related_agents", "related_agents", "Related"],
    ] as const
  ).map(([field, inverse, label]) => Object.freeze({ field, inverse, label })),
);

const BY_FIELD: ReadonlyMap<string, AuthorityRelationKind> = new Map(
  AUTHORITY_RELATIONS.map((k) => [k.field, k]),
);

/** At most this many relationships are listed for one record. */
export const MAX_LISTED_RELATIONS = 500;

/** One relationship of a record, named from its side. */
export interface AuthorityRelation {
  /** The field it is listed under on this record (`parents` for a parent). */
  readonly field: string;
  /** What the other record is to this one: "Parent". */
  readonly label: string;
  readonly otherId: RecordId;
  /** The other record's title (staff only). */
  readonly otherTitle: string;
  /** `own`: this record holds the link; `other`: the other record does. */
  readonly recordedOn: "own" | "other";
}

export interface AuthorityRelations {
  readonly relations: readonly AuthorityRelation[];
  /** More than `MAX_LISTED_RELATIONS` were found; the rest are left out. */
  readonly truncated: boolean;
}

/** The record IDs (and labels) a field's value links to; anything else is skipped. */
function linksIn(value: unknown): { id: RecordId; label: string }[] {
  const values = Array.isArray(value) ? (value as unknown[]) : [value];
  const out: { id: RecordId; label: string }[] = [];
  for (const v of values) {
    if (typeof v !== "object" || v === null || Array.isArray(v)) continue;
    const id = Object.getOwnPropertyDescriptor(v, "recordId");
    const label = Object.getOwnPropertyDescriptor(v, "label");
    const idValue: unknown = id !== undefined && "value" in id ? id.value : undefined;
    const labelValue: unknown = label !== undefined && "value" in label ? label.value : undefined;
    if (isRecordId(idValue)) {
      out.push({ id: idValue, label: typeof labelValue === "string" ? labelValue : "" });
    }
  }
  return out;
}

function fieldOf(record: RelationRecord, key: string): unknown {
  const slot = Object.getOwnPropertyDescriptor(record.fields, key);
  return slot !== undefined && "value" in slot ? (slot.value as unknown) : undefined;
}

/**
 * `record`'s relationships to other agents, from both sides (see the module
 * header). `records` is the organization's agent records (others are
 * skipped); it may include `record` itself.
 */
export function authorityRelations(
  record: RelationRecord,
  records: readonly RelationRecord[],
): AuthorityRelations {
  const found: AuthorityRelation[] = [];
  const seen = new Set<string>();
  let truncated = false;
  const titles = new Map<RecordId, string>();
  for (const r of records) {
    if (r.kind === "agent" && r.organizationId === record.organizationId) titles.set(r.id, r.title);
  }
  const add = (relation: AuthorityRelation): void => {
    const key = `${relation.field}\u0000${relation.otherId}`;
    if (seen.has(key)) return;
    if (found.length >= MAX_LISTED_RELATIONS) {
      truncated = true;
      return;
    }
    seen.add(key);
    found.push(Object.freeze(relation));
  };
  if (record.kind !== "agent") return Object.freeze({ relations: Object.freeze([]), truncated });
  // Its own links first, so a relationship recorded on both sides is "own".
  for (const kind of AUTHORITY_RELATIONS) {
    for (const link of linksIn(fieldOf(record, kind.field))) {
      if (link.id === record.id || !titles.has(link.id)) continue;
      add({
        field: kind.field,
        label: kind.label,
        otherId: link.id,
        otherTitle: titles.get(link.id) ?? "",
        recordedOn: "own",
      });
    }
  }
  for (const other of records) {
    if (other.kind !== "agent" || other.id === record.id) continue;
    if (other.organizationId !== record.organizationId) continue;
    for (const kind of AUTHORITY_RELATIONS) {
      if (!linksIn(fieldOf(other, kind.field)).some((l) => l.id === record.id)) continue;
      const mine = BY_FIELD.get(kind.inverse);
      if (mine === undefined) continue;
      add({
        field: mine.field,
        label: mine.label,
        otherId: other.id,
        otherTitle: other.title,
        recordedOn: "other",
      });
    }
  }
  return Object.freeze({ relations: Object.freeze(found), truncated });
}
