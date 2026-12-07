/**
 * Names typed as plain text, for reconciling them with authorities
 * (roadmap T-138e2, D-318): one template's records on the sites a person
 * sees, with the text in one of its fields and the record IDs already in
 * one of its link fields, read in chunks (S-276).
 *
 * ===========================================================================
 * STAFF ONLY: titles and field values of unpublished records.
 * ===========================================================================
 *
 * Reads only. The service groups the names (core's `authorityNameKey`) and
 * the admin links each group through the ordinary record save, so every
 * change has its version, the approval step (D-140) and the change log.
 */
import {
  isFieldKey,
  isOrganizationId,
  isRecordId,
  isSiteId,
  isTemplateKey,
  isWorkflowState,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type WorkflowState,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most records kept for grouping; past it the reply says it was cut short. */
export const MAX_NAME_RECORDS = 20_000;

/** Records read per query while scanning (S-276): each statement stays small on a shared host. */
export const NAME_RECORDS_CHUNK = 5_000;

/** The most records scanned in one request (S-276); past it the reply says it was cut short. */
export const MAX_NAME_SCAN = 200_000;

export interface NamedRecord {
  readonly recordId: RecordId;
  readonly title: string;
  readonly state: WorkflowState;
  readonly version: number;
  /** The field's text values (one, or each entry of a list), as stored. */
  readonly names: readonly string[];
  /** The record IDs already in the link field. */
  readonly linked: readonly string[];
  /** The labels of those links, as stored ("" for a link without one), one per ID. */
  readonly linkedLabels: readonly string[];
  /** Whether a change of the record is waiting for review (it can't be saved or proposed now). */
  readonly pendingChange: boolean;
}

export interface NamedRecords {
  readonly records: readonly NamedRecord[];
  /** The last record ID read, to read on from with `after`; absent when there were none. */
  readonly last?: RecordId;
  /** Whether there are more records past this chunk. */
  readonly more: boolean;
}

/**
 * STAFF ONLY: one chunk of the records of `templateKey` on `sites` whose
 * `textField` holds text, with that text and what `linkField` links to, in
 * record ID order after `after` (S-276: the service reads on chunk by
 * chunk, keeping only records with a name still to link, so records
 * already linked never use up its limit). Throws on malformed arguments
 * (the service checks them first).
 */
export async function recordsWithNames(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly SiteId[],
  templateKey: string,
  textField: string,
  linkField: string,
  options: {
    /** Leave out records whose link field already links somewhere (a single link field). */
    readonly excludeLinked?: boolean;
    /** Read records whose ID sorts after this one. */
    readonly after?: RecordId | undefined;
    /** How many to read (1 to `MAX_NAME_RECORDS`; default `NAME_RECORDS_CHUNK`). */
    readonly limit?: number;
  } = {},
): Promise<NamedRecords> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (sites !== "all" && (!Array.isArray(sites) || !sites.every((s) => isSiteId(s)))) {
    throw new TypeError('sites is "all" or a list of site IDs.');
  }
  if (!isTemplateKey(templateKey) || !isFieldKey(textField) || !isFieldKey(linkField)) {
    throw new TypeError("Not a template or field key.");
  }
  const excludeLinked = options.excludeLinked ?? false;
  const after = options.after;
  if (after !== undefined && !isRecordId(after)) throw new TypeError("Not a record ID.");
  const limit = options.limit ?? NAME_RECORDS_CHUNK;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_NAME_RECORDS) {
    throw new TypeError("limit is 1 to MAX_NAME_RECORDS.");
  }
  const all = sites === "all";
  const rows = await db.rows<{
    id: string;
    title: string;
    workflow_state: string;
    version: number;
    names: string[] | null;
    links: unknown[] | null;
    pending: boolean;
  }>(sql`
    SELECT r.id::text AS id, r.title, r.workflow_state, r.version,
           ARRAY(SELECT jsonb_path_query(r.fields -> ${textField}::text,
                                         'lax $[*] ? (@.type() == "string")') #>> '{}') AS names,
           ARRAY(SELECT jsonb_path_query(r.fields -> ${linkField}::text,
                                         'lax $[*] ? (@.recordId.type() == "string")')) AS links,
           EXISTS (SELECT 1 FROM public.pending_record_changes p
                   WHERE p.organization_id = r.organization_id AND p.record_id = r.id
                     AND p.state = 'pending') AS pending
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.template_key = ${templateKey}::text
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND (${after ?? null}::uuid IS NULL OR r.id > ${after ?? null}::uuid)
      AND jsonb_path_exists(r.fields -> ${textField}::text, 'lax $[*] ? (@.type() == "string")')
      AND NOT (${excludeLinked}::boolean AND coalesce(jsonb_path_exists(
        r.fields -> ${linkField}::text, 'lax $[*] ? (@.recordId.type() == "string")'), false))
    ORDER BY r.id
    LIMIT ${limit + 1}::integer`);
  const records = rows.slice(0, limit).map((row): NamedRecord => {
    if (!isRecordId(row.id) || !isWorkflowState(row.workflow_state)) {
      throw new Error("A stored record row doesn't read as a record.");
    }
    const linked: string[] = [];
    const labels: string[] = [];
    for (const link of row.links ?? []) {
      const l = link as { recordId?: unknown; label?: unknown };
      if (typeof l.recordId !== "string") continue;
      linked.push(l.recordId);
      labels.push(typeof l.label === "string" ? l.label : "");
    }
    return Object.freeze({
      recordId: row.id,
      title: row.title,
      state: row.workflow_state,
      version: row.version,
      names: Object.freeze([...(row.names ?? [])]),
      linked: Object.freeze(linked),
      linkedLabels: Object.freeze(labels),
      pendingChange: row.pending,
    });
  });
  const last = records.at(-1)?.recordId;
  return Object.freeze({
    records: Object.freeze(records),
    ...(last === undefined ? {} : { last }),
    more: rows.length > limit,
  });
}
