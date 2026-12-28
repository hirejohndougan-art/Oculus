/**
 * Today's checks of a record about to be written (T-030, T-032, D-065,
 * D-067), shared by `restoreVersion` and the service layer's saves: the
 * record against the current version of its template and record type, with
 * the organization's checkers built from what is stored now, and its place
 * in the arrangement.
 *
 * **The checks stay true until COMMIT.** Before reading anything they check
 * against, they lock it for the rest of the transaction:
 * - the template's and the record type's versions, with the shared
 *   `definition_lock` (0008): a new version of either waits for the save to
 *   commit, or the save sees it;
 * - the organization's identifier types, `FOR SHARE`: an edit or deletion of
 *   a type waits;
 * - every record it links to, its parent and its represented record,
 *   `FOR KEY SHARE`, in ID order: none can be deleted before the save
 *   commits (a deletion takes `FOR UPDATE`), and a record's kind never
 *   changes (D-063), so the link checker's answer holds.
 * The arrangement (a parent's level, loops) is covered by the organization's
 * `arrangement_lock`, which the writer takes before calling these checks
 * whenever a unit gets a parent or its parent or level changes (D-065).
 *
 * Every problem is returned, not only the first. Staff-only.
 */
import {
  MAX_ARRANGEMENT_DEPTH,
  canFileItemIn,
  canFileUnder,
  checkRecordAgainstTemplate,
  filedUnder,
  checkRecordType,
  identifierFieldIssues,
  isOrganizationId,
  isRecordId,
  issue,
  makeIdentifierChecker,
  makeRecordLinkChecker,
  indexRelationshipTypes,
  indexTemplates,
  sameJson,
  fillCalculatedFields,
  hiddenFields,
  validateRecord,
  type ArchivalLevel,
  type CatalogRecord,
  type FieldTemplate,
  type Issue,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import {
  keepForMany,
  lockArrangement,
  lockDefinition,
  manyRecords,
  readRecordType,
  readRecordsForChecks,
  readTemplate,
} from "./catalog.js";
import type { Queryable } from "./client.js";
import { readIdentifierTypes, readRecordIdentifiers } from "./identifiers.js";
import { sql } from "./sql.js";

/**
 * The record with its calculated fields filled in from its template as it
 * is now (T-194, D-612), before a save's checks, so a calculated value is
 * never typed and never stale. A record whose template has no calculation,
 * or can't be read (the checks then refuse it), comes back as it was.
 */
export async function withCalculatedFields(
  db: Queryable,
  record: CatalogRecord,
): Promise<CatalogRecord> {
  const template = await readTemplate(db, record.organizationId, record.templateKey);
  if (!template?.ok) return record;
  const t = template.value.template;
  if (!t.fields.some((f) => f.calculate !== undefined)) return record;
  const fields = fillCalculatedFields(t, record.fields);
  if (fields === record.fields) return record;
  const valid = validateRecord({ ...record, fields });
  return valid.ok ? valid.value : record;
}

/**
 * Makes `db` a transaction for making many records that follow one template
 * (S-122, D-841; `ManyRecords`, catalog.ts, says what that takes and gives):
 * takes the locks `recordCheckIssues` takes, in its order, once. False, with
 * nothing kept, when the template can't be read: the saves then say so.
 */
export async function beginManyRecords(
  db: Queryable,
  organizationId: OrganizationId,
  templateKey: string,
): Promise<boolean> {
  await lockArrangement(db, organizationId);
  await lockDefinition(db, organizationId, "template", templateKey);
  const template = await readTemplate(db, organizationId, templateKey);
  if (!template?.ok) return false;
  const templates = indexTemplates([template.value.template]);
  if (!templates.ok) return false;
  const { types, relations } = await lockedTypes(db, organizationId);
  keepForMany(db, {
    organizationId,
    templateKey,
    template: template.value,
    templates: templates.value,
    identifierTypes: types,
    relations,
    made: new Map(),
    making: undefined,
  });
  return true;
}

/** The organization's identifier types and relationship types, locked until the transaction ends. */
async function lockedTypes(db: Queryable, org: OrganizationId) {
  await db.rows(sql`
    SELECT 1 FROM public.identifier_types WHERE organization_id = ${org}::uuid
    ORDER BY key COLLATE "C"
    FOR SHARE`);
  const types = await readIdentifierTypes(db, org);
  // A link's relation is checked against the organization's types (T-155b1, D-318).
  const relations = indexRelationshipTypes(
    (await readRelationshipTypes(db, org, { lock: true })).map((t) => t.definition),
  );
  return { types, relations };
}

/** How `recordCheckIssues` checks and reports. */
export interface RecordCheckOptions {
  /**
   * `fixed`: every message from core's checks is replaced by fixed text
   * (code and path kept), for a restore, whose refusal must not quote old
   * values (D-065). `own`: core's messages as they are, for a save of the
   * person's own input.
   */
  readonly messages: "fixed" | "own";
  /**
   * For a restore: the confirmed field keys of the `public_field_restored`
   * list (D-065). Absent: that rule isn't checked (a save of the person's own
   * input, who sees which fields are public in the editor).
   */
  readonly confirmedPublic?: ReadonlySet<string>;
  /**
   * Check identifier fields against the numbers the record holds now
   * (`identifierFieldIssues`). The service checks them itself after saving
   * the record's identifiers in the same transaction.
   */
  readonly identifierFields: boolean;
  /**
   * Records the person may not view (T-041, D-072): a link to one of them is
   * checked as a link to a record that doesn't exist (`unknown_record`), so
   * the answer never shows whether it exists or what kind it is.
   */
  readonly hiddenLinks?: ReadonlySet<RecordId>;
  /**
   * The unit's parent is one the person may not view (T-042 review): it is
   * checked as a parent that doesn't exist (`missing_parent`, fixed text),
   * so its level never shows in a `wrong_level` message.
   */
  readonly hiddenParent?: boolean;
}

/**
 * Issues from core's checks with their messages replaced by fixed text, code
 * and path kept (D-065, as S-007 did for publicOutput): core's messages may
 * quote values (`"X" is not a …`, an old number that doesn't fit a format),
 * and a restore's refusal must not become a way to read old versions.
 */
export function fixedMessages(
  list: readonly Issue[],
  prefix: readonly (string | number)[],
): Issue[] {
  return list.map((i) =>
    issue([...prefix, ...i.path], i.code, FIXED_MESSAGES[i.code] ?? GENERIC_MESSAGE),
  );
}

function ownMessages(list: readonly Issue[], prefix: readonly (string | number)[]): Issue[] {
  return list.map((i) => issue([...prefix, ...i.path], i.code, i.message));
}

const GENERIC_MESSAGE =
  "The old version's value here doesn't pass today's checks. Open the old version to see it, then fix it in the editor.";

const FIXED_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  unknown_field: "This field is not in the template now.",
  required: "This field is required now, and the old version has no value for it.",
  identifier_not_held: "This field shows a number the record doesn't hold now.",
  unknown_record: "The record this links to doesn't exist now.",
  wrong_record_kind: "The record this links to is not of a kind this field allows now.",
  not_canonical: "This rights statement is not written in today's accepted form.",
  not_an_option: "This value is not one of the field's options now.",
  wrong_template: "Today's template is not for this kind of record.",
  unknown_record_type: "The record type this version used doesn't exist now.",
  wrong_kind: "The record type is for another kind of record now.",
});

/** The IDs a record's fields link to (`record_link` and place `recordId` values). */
export function linkedIds(record: CatalogRecord): RecordId[] {
  const ids = new Set<RecordId>();
  for (const value of Object.values(record.fields)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
      const id = (item as Readonly<Record<string, unknown>>).recordId;
      if (isRecordId(id)) ids.add(id);
    }
  }
  return [...ids];
}

/**
 * Every problem `candidate` has against today's rules, as it would be
 * written over `stored` (`undefined` for a new record); empty when it
 * passes. Takes the locks in the module header first. Run in a transaction.
 */
export async function recordCheckIssues(
  db: Queryable,
  candidate: CatalogRecord,
  stored: CatalogRecord | undefined,
  options: RecordCheckOptions,
): Promise<Issue[]> {
  const org = candidate.organizationId;
  const problems: Issue[] = [];
  const report = options.messages === "fixed" ? fixedMessages : ownMessages;

  // The records it points at, as they are now (and itself, for self-links),
  // locked so none is deleted before this transaction ends.
  const parentId = filedUnder(candidate);
  const represents = candidate.kind === "digital_asset" ? candidate.represents : undefined;
  const wanted = new Set<RecordId>([candidate.id, ...linkedIds(candidate)]);
  if (parentId !== undefined) wanted.add(parentId);
  if (represents !== undefined) wanted.add(represents);
  const ids = [...wanted].sort();
  const many = manyRecords(db, org);
  // One of many that points only at a unit made here: no other transaction
  // can see that unit, and it is known.
  const above = parentId === undefined ? undefined : many?.made.get(parentId);
  const known =
    many !== undefined &&
    stored === undefined &&
    ids.every((id) => id === candidate.id || (id === parentId && above !== undefined));
  let others: Record<string, unknown>[];
  if (known) {
    others = above === undefined ? [] : [above.record as unknown as Record<string, unknown>];
  } else {
    await db.rows(sql`
      SELECT 1 FROM public.records
      WHERE organization_id = ${org}::uuid AND id = ANY(${ids}::uuid[])
      ORDER BY id
      FOR KEY SHARE`);
    others = await readRecordsForChecks(db, org, ids);
  }
  const found = new Map(others.map((r) => [r.id as string, r]));

  // The template as it is now, with the organization's checkers.
  const templateKey = candidate.templateKey;
  await lockDefinition(db, org, "template", templateKey);
  const template = await readTemplate(db, org, templateKey);
  if (template === undefined) {
    problems.push(
      issue(
        ["templateKey"],
        "unknown_template",
        stored === undefined || options.messages === "own"
          ? "The organization has no template with this key."
          : "The template this version used no longer exists.",
      ),
    );
  } else if (!template.ok) {
    problems.push(...fixedMessages(template.issues, ["templateKey"]));
  } else {
    const { types, relations } =
      many === undefined
        ? await lockedTypes(db, org)
        : { types: many.identifierTypes, relations: many.relations };
    const identifier = types.ok ? makeIdentifierChecker(types.value, org) : types;
    const hidden = options.hiddenLinks;
    if (!relations.ok) problems.push(...fixedMessages(relations.issues, ["relationshipTypes"]));
    const links = makeRecordLinkChecker(
      hidden === undefined || hidden.size === 0
        ? others
        : others.filter((r) => !hidden.has(r.id as RecordId)),
      org,
      relations.ok ? relations.value : new Map(),
    );
    if (!identifier.ok || !links.ok) {
      // Without the checkers the fields can't be checked; say why, and go on
      // with every other check.
      if (!identifier.ok) problems.push(...fixedMessages(identifier.issues, ["identifierTypes"]));
      if (!links.ok) problems.push(...fixedMessages(links.issues, []));
    } else {
      problems.push(
        ...report(
          checkRecordAgainstTemplate(candidate, many?.templates ?? template.value.template, {
            // A field its show-when rule hides keeps only what it held (T-194);
            // a restore puts back what the version held there, staff only (S-1651).
            ...(options.messages === "fixed"
              ? { previousFields: candidate.fields }
              : stored === undefined
                ? {}
                : { previousFields: stored.fields }),
            checkers: {
              identifier: identifier.value,
              record_link: links.value,
              place: links.value,
            },
            allowMissingInherited: candidate.kind === "archival_unit",
          }),
          [],
        ),
      );
    }
    if (options.confirmedPublic !== undefined && stored !== undefined) {
      const confirmed = options.confirmedPublic;
      const toConfirm = publicValueIssues(candidate, stored, template.value.template);
      const keys = new Set(toConfirm.map((i) => String(i.path[1])));
      const same = keys.size === confirmed.size && [...keys].every((key) => confirmed.has(key));
      if (!same) problems.push(...toConfirm);
    }
    if (options.identifierFields) {
      const held = await readRecordIdentifiers(db, org, candidate.id);
      if (held === undefined) {
        problems.push(issue(["id"], "unknown_record", "The organization has no such record."));
      } else if (!held.ok) {
        problems.push(...fixedMessages(held.issues, ["identifiers"]));
      } else {
        problems.push(
          ...report(identifierFieldIssues(candidate, template.value.template, held.value), []),
        );
      }
    }
  }

  // Its record type as it is now.
  if (candidate.recordTypeKey !== undefined) {
    await lockDefinition(db, org, "record_type", candidate.recordTypeKey);
    const type = await readRecordType(db, org, candidate.recordTypeKey);
    if (type === undefined) {
      problems.push(
        issue(
          ["recordTypeKey"],
          "unknown_record_type",
          options.messages === "own"
            ? "The organization has no record type with this key."
            : "The record type this version used no longer exists.",
        ),
      );
    } else if (!type.ok) {
      problems.push(...fixedMessages(type.issues, ["recordTypeKey"]));
    } else {
      problems.push(...report(checkRecordType(candidate, type.value.recordType), []));
    }
  }

  // A represented record that exists.
  if (represents !== undefined && !found.has(represents)) {
    problems.push(
      issue(
        ["represents"],
        "unknown_record",
        options.messages === "own"
          ? "The organization has no record with this ID."
          : "The record this version represents no longer exists.",
      ),
    );
  }

  // The arrangement, when the unit is new or its parent or level changes.
  if (candidate.kind === "archival_unit") {
    if (stored === undefined) {
      problems.push(
        ...(await arrangementIssues(db, candidate, undefined, found, options.hiddenParent)),
      );
    } else if (stored.kind === "archival_unit") {
      problems.push(
        ...(await arrangementIssues(db, candidate, stored, found, options.hiddenParent)),
      );
    }
  }
  // The collection an item is filed in (S-373a, D-373).
  if (candidate.kind === "object" && candidate.parentId !== undefined) {
    const before = stored?.kind === "object" ? stored.parentId : undefined;
    if (stored === undefined || before !== candidate.parentId) {
      problems.push(...itemCollectionIssues(candidate.parentId, found, options.hiddenParent));
    }
  }
  return problems;
}

/**
 * Problems filing an item in the unit `parentId` (S-373a, D-373): it must be
 * an archival unit of the organization (one the person may view; a hidden
 * one answers as a missing one), at any level but `item`. Loops can't
 * happen (nothing is filed in an item) and the depth limit is the
 * arrangement guard's (0006), which counts the item as one level more.
 */
function itemCollectionIssues(
  parentId: RecordId,
  found: ReadonlyMap<string, Record<string, unknown>>,
  hiddenParent = false,
): Issue[] {
  const parent = hiddenParent ? undefined : found.get(parentId);
  if (parent?.kind !== "archival_unit") {
    return [
      issue(
        ["parentId"],
        "missing_parent",
        "There is no collection (archival unit) with this ID in the organization.",
      ),
    ];
  }
  if (!canFileItemIn(parent.level as ArchivalLevel)) {
    return [
      issue(
        ["parentId"],
        "wrong_level",
        "An item can be filed in a fonds, series, collection or file, not in another item.",
      ),
    ];
  }
  return [];
}

/**
 * Restored values that land in fields public today and differ from what the
 * record holds now (D-065). A field may have been staff-only when the old
 * value was stored and made public since, after the value was removed, so
 * the made-public confirmation (D-031, T-005a) never covered it: restoring
 * it must not publish it silently. The simplest safe rule: every such value
 * is listed, and the restore waits for `confirmMadePublic` naming exactly
 * those fields. The title isn't in the rule: it is always public (core's
 * public views always carry it), so an old title was never staff-only.
 */
function publicValueIssues(
  candidate: CatalogRecord,
  stored: CatalogRecord,
  template: FieldTemplate,
): Issue[] {
  const problems: Issue[] = [];
  const moved = candidate.templateKey !== stored.templateKey;
  // A value its show-when rule hides is staff only (T-194): one that stays
  // hidden needs no confirmation, and one the restore shows again does (S-1650).
  const hiddenThen = hiddenFields(template, candidate.fields);
  const hiddenNow = hiddenFields(template, stored.fields);
  for (const field of template.fields) {
    if (field.visibility !== "public" || !Object.hasOwn(candidate.fields, field.key)) continue;
    if (hiddenThen.has(field.key)) continue;
    const value = candidate.fields[field.key];
    const now = Object.hasOwn(stored.fields, field.key) ? stored.fields[field.key] : undefined;
    // Restoring a version under another template is a move (T-012a): a value
    // unchanged from today's was stored under that template, where it may
    // have been staff, so it is listed too.
    const shown = !moved && now !== undefined && !hiddenNow.has(field.key);
    if (value === undefined || (shown && sameJson(value, now))) continue;
    problems.push(
      issue(
        ["fields", field.key],
        "public_field_restored",
        hiddenNow.has(field.key)
          ? `${field.label} is hidden from the public now and restoring would show its value. Confirm that this value may be published.`
          : `${field.label} is public now and restoring would change its value. Confirm that this value may be published (it may have been staff-only when it was stored).`,
      ),
    );
  }
  return problems;
}

/** At most this many descendants are walked to check the depth of a moved unit. */
export const MAX_DESCENDANTS_WALKED = 100_000;

function tooDeep(): Issue {
  return issue(
    ["parentId"],
    "too_deep",
    `Filed there, its tree would be more than ${String(MAX_ARRANGEMENT_DEPTH)} levels deep.`,
  );
}

/**
 * Problems filing the unit where `unit` has it, as the tree is now. `stored`
 * is the unit as stored (`undefined` for a new one, which has no children).
 */
async function arrangementIssues(
  db: Queryable,
  unit: CatalogRecord & { kind: "archival_unit" },
  stored: (CatalogRecord & { kind: "archival_unit" }) | undefined,
  found: ReadonlyMap<string, Record<string, unknown>>,
  hiddenParent = false,
): Promise<Issue[]> {
  const org = unit.organizationId;
  const problems: Issue[] = [];
  const parentChanged = stored === undefined || unit.parentId !== stored.parentId;
  const levelChanged = stored !== undefined && unit.level !== stored.level;
  if (levelChanged) {
    // Its children stay where they are: they must still fit under it.
    // Units filed under it by level; items (objects, D-373) as `null`,
    // which fit under any level but `item`.
    const children = await db.rows<{ level: ArchivalLevel | null }>(sql`
      SELECT DISTINCT level FROM public.records
      WHERE organization_id = ${org}::uuid AND parent_id = ${unit.id}::uuid`);
    for (const child of children) {
      if (child.level === null) {
        if (!canFileItemIn(unit.level)) {
          problems.push(
            issue(
              ["level"],
              "wrong_level",
              "Items are filed in this unit, so it can't be an item.",
            ),
          );
        }
        continue;
      }
      if (!canFileUnder(child.level, unit.level)) {
        problems.push(
          issue(
            ["level"],
            "wrong_level",
            `This unit holds a ${child.level} now, which can't be filed under a ${unit.level}.`,
          ),
        );
      }
    }
  }
  if (unit.parentId === undefined || (!parentChanged && !levelChanged)) {
    return problems;
  }
  const parent = hiddenParent ? undefined : found.get(unit.parentId);
  if (parent?.kind !== "archival_unit") {
    problems.push(
      issue(
        ["parentId"],
        "missing_parent",
        stored === undefined
          ? "There is no archival unit with this ID in the organization."
          : "The unit it would be filed under doesn't exist, or is not an archival unit.",
      ),
    );
    return problems;
  }
  if (!canFileUnder(unit.level, parent.level as ArchivalLevel)) {
    problems.push(
      issue(
        ["parentId"],
        "wrong_level",
        `A ${unit.level} can't be filed under a ${String(parent.level)}.`,
      ),
    );
  }
  if (!parentChanged) return problems;
  // A new unit under one made here: how deep that one sits is known, and
  // nothing is above it but what this transaction made.
  const above =
    stored === undefined ? manyRecords(db, org)?.made.get(unit.parentId)?.depth : undefined;
  if (above !== undefined) {
    if (above + 1 > MAX_ARRANGEMENT_DEPTH) problems.push(tooDeep());
    return problems;
  }
  // The new parent's ancestors, up to the top or the depth limit, stopping
  // at the unit itself (a loop).
  const up = await db.rows<{ id: string }>(sql`
    WITH RECURSIVE up(id, parent_id, depth) AS (
      SELECT id, parent_id, 1 FROM public.records
      WHERE organization_id = ${org}::uuid AND id = ${unit.parentId}::uuid
      UNION ALL
      SELECT r.id, r.parent_id, up.depth + 1
      FROM up JOIN public.records r ON r.organization_id = ${org}::uuid AND r.id = up.parent_id
      WHERE up.depth <= ${MAX_ARRANGEMENT_DEPTH}::integer AND up.id <> ${unit.id}::uuid
    )
    SELECT id::text AS id FROM up`);
  if (up.some((row) => row.id === unit.id)) {
    problems.push(
      issue(
        ["parentId"],
        "loop",
        "The unit it would be filed under is inside this unit, so it would be filed inside itself.",
      ),
    );
    return problems;
  }
  // Whether its own descendants would then sit too deep: walk down only as
  // far as the room left below it, and at most MAX_DESCENDANTS_WALKED rows
  // (the walk stops as soon as one unit past the room is found). A new unit
  // has no descendants.
  const room = MAX_ARRANGEMENT_DEPTH - (up.length + 1);
  if (room < 0) {
    problems.push(tooDeep());
    return problems;
  }
  if (stored === undefined) return problems;
  const [below] = await db.rows<{ deeper: boolean | null; walked: number }>(sql`
    WITH RECURSIVE down(id, depth) AS (
      SELECT id, 1 FROM public.records
      WHERE organization_id = ${org}::uuid AND parent_id = ${unit.id}::uuid
      UNION ALL
      SELECT r.id, down.depth + 1
      FROM down JOIN public.records r ON r.organization_id = ${org}::uuid AND r.parent_id = down.id
      WHERE down.depth <= ${room}::integer
    ), walked AS (
      SELECT depth FROM down LIMIT ${MAX_DESCENDANTS_WALKED + 1}::integer
    )
    SELECT bool_or(depth > ${room}::integer) AS deeper, count(*)::integer AS walked FROM walked`);
  if (below?.deeper === true) {
    problems.push(tooDeep());
  } else if ((below?.walked ?? 0) > MAX_DESCENDANTS_WALKED) {
    problems.push(
      issue(
        ["parentId"],
        "too_many_descendants",
        `This unit holds more than ${String(MAX_DESCENDANTS_WALKED)} units, too many to check here; move it in smaller steps.`,
      ),
    );
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Stored relationship types (T-155b1, D-318), kept here (the record checks
// read them) so one-request mode loads no module more (D-273).
/**
 * Stored relationship types (T-155b1, D-318): the rows of
 * `0331_relationship_types.sql`. Core checks each type and the whole list
 * (`validateRelationshipType`, `indexRelationshipTypes`); who may change
 * them is the service's. These functions only read and write, in the
 * caller's transaction, within one organization.
 */

/** The writer's privileges (roles.ts): types are made and changed, never deleted. */
export const RELATIONSHIP_TYPE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({ relationship_types: ["INSERT", "UPDATE"] });

export interface StoredRelationshipType {
  readonly definition: unknown;
  readonly version: number;
}

/** The organization's types, by key, as stored. */
export async function readRelationshipTypes(
  db: Queryable,
  organizationId: OrganizationId,
  options: {
    /** Keep them as read until the transaction ends (a record save checks links against them). */
    readonly lock?: boolean;
  } = {},
): Promise<readonly StoredRelationshipType[]> {
  if (!isOrganizationId(organizationId)) return [];
  const rows = await db.rows<{ definition: unknown; version: number }>(
    options.lock === true
      ? sql`
          SELECT definition, version FROM public.relationship_types
          WHERE organization_id = ${organizationId}::uuid
          ORDER BY key COLLATE "C"
          FOR SHARE`
      : sql`
          SELECT definition, version FROM public.relationship_types
          WHERE organization_id = ${organizationId}::uuid
          ORDER BY key COLLATE "C"`,
  );
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}

/** Saves one type (a new one when `expectedVersion` is 0); `undefined` on a version conflict. */
export async function saveRelationshipType(
  db: Queryable,
  organizationId: OrganizationId,
  key: string,
  definition: unknown,
  userId: string,
  expectedVersion: number,
): Promise<number | undefined> {
  const rows =
    expectedVersion === 0
      ? await db.rows<{ version: number }>(sql`
          INSERT INTO public.relationship_types (organization_id, key, definition, updated_by)
          VALUES (${organizationId}::uuid, ${key}, ${JSON.stringify(definition)}::jsonb,
                  ${userId}::uuid)
          ON CONFLICT (organization_id, key) DO NOTHING
          RETURNING version`)
      : await db.rows<{ version: number }>(sql`
          UPDATE public.relationship_types
          SET definition = ${JSON.stringify(definition)}::jsonb, version = version + 1,
              updated_by = ${userId}::uuid
          WHERE organization_id = ${organizationId}::uuid AND key = ${key}
            AND version = ${expectedVersion}
          RETURNING version`);
  return rows[0]?.version;
}
