/**
 * Names typed as plain text, for reconciling them with authorities
 * (roadmap T-138e2, D-303): one template's records on the sites a person
 * sees, with the text in one of its fields and the record IDs already in
 * one of its link fields.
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

/** The most records read at once; past it the reply says it was cut short. */
export const MAX_NAME_RECORDS = 20_000;

export interface NamedRecord {
  readonly recordId: RecordId;
  readonly title: string;
  readonly state: WorkflowState;
  readonly version: number;
  /** The field's text values (one, or each entry of a list), as stored. */
  readonly names: readonly string[];
  /** The record IDs already in the link field. */
  readonly linked: readonly string[];
  /** The labels of those links, as stored. */
  readonly linkedLabels: readonly string[];
}

export interface NamedRecords {
  readonly records: readonly NamedRecord[];
  readonly truncated: boolean;
}

/**
 * STAFF ONLY: the records of `templateKey` on `sites` whose `textField`
 * holds text, with that text and what `linkField` links to, by title.
 * Throws on malformed arguments (the service checks them first).
 */
export async function recordsWithNames(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly SiteId[],
  templateKey: string,
  textField: string,
  linkField: string,
  /** Leave out records whose link field already links somewhere (in the query, before the limit). */
  excludeLinked = false,
): Promise<NamedRecords> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (sites !== "all" && (!Array.isArray(sites) || !sites.every((s) => isSiteId(s)))) {
    throw new TypeError('sites is "all" or a list of site IDs.');
  }
  if (!isTemplateKey(templateKey) || !isFieldKey(textField) || !isFieldKey(linkField)) {
    throw new TypeError("Not a template or field key.");
  }
  const all = sites === "all";
  const rows = await db.rows<{
    id: string;
    title: string;
    workflow_state: string;
    version: number;
    names: string[] | null;
    linked: string[] | null;
    linked_labels: string[] | null;
  }>(sql`
    SELECT r.id::text AS id, r.title, r.workflow_state, r.version,
           ARRAY(SELECT jsonb_path_query(r.fields -> ${textField}::text,
                                         'lax $[*] ? (@.type() == "string")') #>> '{}') AS names,
           ARRAY(SELECT jsonb_path_query(r.fields -> ${linkField}::text,
                                         'lax $[*].recordId ? (@.type() == "string")') #>> '{}') AS linked,
           ARRAY(SELECT jsonb_path_query(r.fields -> ${linkField}::text,
                                         'lax $[*].label ? (@.type() == "string")') #>> '{}') AS linked_labels
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.template_key = ${templateKey}::text
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND jsonb_path_exists(r.fields -> ${textField}::text, 'lax $[*] ? (@.type() == "string")')
      AND NOT (${excludeLinked}::boolean AND coalesce(jsonb_path_exists(
        r.fields -> ${linkField}::text, 'lax $[*] ? (@.recordId.type() == "string")'), false))
    ORDER BY lower(r.title), r.title, r.id
    LIMIT ${MAX_NAME_RECORDS + 1}::integer`);
  const records = rows.slice(0, MAX_NAME_RECORDS).map((row): NamedRecord => {
    if (!isRecordId(row.id) || !isWorkflowState(row.workflow_state)) {
      throw new Error("A stored record row doesn't read as a record.");
    }
    return Object.freeze({
      recordId: row.id,
      title: row.title,
      state: row.workflow_state,
      version: row.version,
      names: Object.freeze([...(row.names ?? [])]),
      linked: Object.freeze([...(row.linked ?? [])]),
      linkedLabels: Object.freeze([...(row.linked_labels ?? [])]),
    });
  });
  return Object.freeze({
    records: Object.freeze(records),
    truncated: rows.length > MAX_NAME_RECORDS,
  });
}
