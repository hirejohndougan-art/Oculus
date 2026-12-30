/**
 * The staff items list (T-046, D-083): an organization's records, a page at
 * a time, newest change first or by title, narrowed by home sites, workflow
 * state and record type. The admin's Item records screen shows it when no
 * search words are given (with words it uses staff search, search.ts).
 *
 * ===========================================================================
 * STAFF ONLY, like search.ts: titles and states of unpublished records.
 * Never for a public site.
 * ===========================================================================
 *
 * **Every filter is in the SQL**, so neither a page, its length nor its
 * `next` says anything about records outside them: the service passes the
 * home sites the person may see every record of (D-074, D-079), and the
 * filters only narrow. **Pages are offsets** (at most `MAX_LIST_OFFSET`),
 * not a cursor of the last row's sort key, so no title or time is ever sent
 * back in a request: a record changed between two pages may show twice or
 * be skipped, which a staff list can live with. Every query names one
 * organization (D-019).
 */
import {
  isOrganizationId,
  isRecordId,
  isRecordTypeKey,
  isSiteId,
  isWorkflowState,
  issue,
  type OrganizationId,
  type RecordId,
  type RecordKind,
  type SiteId,
  type Validated,
  type WorkflowState,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import {
  isRecordListSort,
  recordOrder,
  usualDescending,
  type RecordListSort,
} from "./record-order.js";
import { isKindList } from "./search.js";
import { sql } from "./sql.js";

/** One record as the items list shows it. */
export interface ListedRecord {
  readonly recordId: RecordId;
  readonly title: string;
  readonly kind: string;
  readonly recordTypeKey: string | null;
  readonly siteId: string | null;
  readonly state: WorkflowState;
  readonly version: number;
  readonly updatedAt: string;
}

export interface RecordList {
  readonly records: readonly ListedRecord[];
  /** Present when there are more: the offset of the next page. */
  readonly next?: number;
  /** With `count`: how many there are on every page together. */
  readonly total?: number;
}

export interface RecordListOptions {
  /** Only records whose home site is one of these; `"all"` for every record (on no site too). */
  readonly sites: "all" | readonly SiteId[];
  readonly state?: WorkflowState;
  readonly recordType?: string;
  /** Only records of these kinds (S-1793). */
  readonly kinds?: readonly RecordKind[];
  /** The column it is ordered by, `updated` by default. */
  readonly sort?: RecordListSort;
  /** The other way round; left out, the column's usual way (`usualDescending`). */
  readonly descending?: boolean;
  /** Count them all too (S-3500): asked only by the screen that shows how many pages there are. */
  readonly count?: boolean;
  /** Rows to skip (0 to `MAX_LIST_OFFSET`). */
  readonly offset?: number;
  /** 1 to `MAX_LIST_LIMIT`, default 50. */
  readonly limit?: number;
}

export const MAX_LIST_LIMIT = 100;
/**
 * The deepest page: far past any catalog's end, so every record can be paged
 * to (S-3500; it was 10,000). The caller's `statement_timeout` guards the cost.
 */
export const MAX_LIST_OFFSET = 1_000_000;

function refused<T>(path: readonly string[], code: string, message: string): Validated<T> {
  return { ok: false, issues: [issue(path, code, message)] };
}

/**
 * STAFF ONLY: the organization's records on `sites`, filtered and sorted.
 * Refused, with nothing read: `invalid_organization`, `invalid_sites`,
 * `invalid_state`, `invalid_record_type`, `invalid_sort`, `invalid_offset`,
 * `invalid_limit`.
 */
export async function listRecords(
  db: Queryable,
  organizationId: OrganizationId,
  options: RecordListOptions,
): Promise<Validated<RecordList>> {
  if (!isOrganizationId(organizationId)) {
    return refused(["organizationId"], "invalid_organization", "Not an organization ID.");
  }
  const { sites, state, recordType, kinds } = options;
  const sort: unknown = options.sort ?? "updated";
  const offset = options.offset ?? 0;
  const limit = options.limit ?? 50;
  if (sites !== "all" && (!Array.isArray(sites) || !sites.every((s) => isSiteId(s)))) {
    return refused(["sites"], "invalid_sites", 'sites is "all" or a list of site IDs.');
  }
  if (state !== undefined && !isWorkflowState(state)) {
    return refused(["state"], "invalid_state", "state is a workflow state.");
  }
  if (recordType !== undefined && !isRecordTypeKey(recordType)) {
    return refused(["recordType"], "invalid_record_type", "recordType is a record type key.");
  }
  if (kinds !== undefined && !isKindList(kinds)) {
    return refused(["kinds"], "invalid_kinds", "kinds is a list of record kinds.");
  }
  if (!isRecordListSort(sort)) {
    return refused(["sort"], "invalid_sort", "sort is updated, title, kind or state.");
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_LIST_OFFSET) {
    return refused(
      ["offset"],
      "invalid_offset",
      `The offset is a whole number from 0 to ${String(MAX_LIST_OFFSET)}.`,
    );
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) {
    return refused(
      ["limit"],
      "invalid_limit",
      `The limit is a whole number from 1 to ${String(MAX_LIST_LIMIT)}.`,
    );
  }
  const all = sites === "all";
  const order = recordOrder(sort, options.descending ?? usualDescending(sort));
  const wanted = sql`r.organization_id = ${organizationId}::uuid
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND (${state ?? null}::text IS NULL OR r.workflow_state = ${state ?? null}::text)
      AND (${recordType ?? null}::text IS NULL OR r.record_type_key = ${recordType ?? null}::text)
      AND (${kinds === undefined}::boolean OR r.kind = ANY(${kinds ?? []}::text[]))`;
  const rows = await db.rows<{
    id: string;
    title: string;
    kind: string;
    record_type_key: string | null;
    site_id: string | null;
    workflow_state: string;
    version: number;
    updated_at: string;
  }>(sql`
    SELECT r.id::text AS id, r.title, r.kind, r.record_type_key, r.site_id::text AS site_id,
           r.workflow_state, r.version,
           to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at
    FROM public.records r
    WHERE ${wanted}
    ${order}
    OFFSET ${offset}::integer
    LIMIT ${limit + 1}::integer`);
  const records = rows.slice(0, limit).map((row): ListedRecord => {
    if (!isRecordId(row.id) || !isWorkflowState(row.workflow_state)) {
      throw new Error("A stored record row doesn't read as a record.");
    }
    return Object.freeze({
      recordId: row.id,
      title: row.title,
      kind: row.kind,
      recordTypeKey: row.record_type_key,
      siteId: row.site_id,
      state: row.workflow_state,
      version: row.version,
      updatedAt: row.updated_at,
    });
  });
  const more = rows.length > limit && offset + limit <= MAX_LIST_OFFSET;
  const total =
    options.count === true
      ? Number(
          (
            await db.rows<{ n: string }>(
              sql`SELECT count(*)::text AS n FROM public.records r WHERE ${wanted}`,
            )
          )[0]?.n ?? 0,
        )
      : undefined;
  return {
    ok: true,
    value: Object.freeze({
      records: Object.freeze(records),
      ...(more ? { next: offset + limit } : {}),
      ...(total === undefined ? {} : { total }),
    }),
  };
}

/** One record type as the admin lists it. */
export interface RecordTypeSummary {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly kind: string;
  readonly defaultTemplateKey: string;
  /** The artifact icon chosen for it (T-124i), left out when none. */
  readonly icon?: string;
  /** Its current version: what an edit starts from (T-047b1). */
  readonly version: number;
}

/**
 * The organization's record types at their current versions, by key (at
 * most 1000). The definitions are read as stored and only the listed
 * properties of well-formed ones are returned; a type that no longer reads
 * is left out (the editor offers only types it can use).
 */
export async function listRecordTypes(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly RecordTypeSummary[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  const rows = await db.rows<{ key: string; definition: unknown; version: number }>(sql`
    SELECT DISTINCT ON (key) key, definition, version
    FROM public.record_type_versions
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY key, version DESC
    LIMIT 1000`);
  const out: RecordTypeSummary[] = [];
  for (const row of rows) {
    const d = row.definition;
    if (typeof d !== "object" || d === null || Array.isArray(d)) continue;
    const def = d as Record<string, unknown>;
    const { label, kind, defaultTemplateKey, description, icon, organizationId: org } = def;
    if (
      org !== organizationId ||
      def.key !== row.key ||
      typeof label !== "string" ||
      typeof kind !== "string" ||
      typeof defaultTemplateKey !== "string"
    ) {
      continue;
    }
    out.push(
      Object.freeze({
        key: row.key,
        label,
        kind,
        defaultTemplateKey,
        version: row.version,
        ...(typeof description === "string" ? { description } : {}),
        ...(typeof icon === "string" ? { icon } : {}),
      }),
    );
  }
  return Object.freeze(out);
}

/** The most records one report reads (T-143a): past it, the report says it stopped short. */
export const MAX_REPORT_SCAN = 10_000;

/** One record as a report reads it (T-143a): its own stored values, never inherited ones. */
export interface ReportRecordRow {
  readonly recordId: RecordId;
  readonly title: string;
  readonly templateKey: string;
  readonly state: WorkflowState;
  readonly updatedAt: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

/**
 * STAFF ONLY (T-143a, D-296): the records of one record type on `sites`,
 * oldest first, at most `MAX_REPORT_SCAN`, with their stored values of
 * `fieldKeys` only, for a
 * report the service runs with the person's own reads. `more` says there
 * were more than were read. Refused, with nothing read, as `listRecords`.
 */
export async function readReportRecords(
  db: Queryable,
  organizationId: OrganizationId,
  options: {
    readonly sites: "all" | readonly SiteId[];
    readonly recordType: string;
    readonly state?: WorkflowState;
    /** The field keys the report uses: only these values are read (memory on shared hosting). */
    readonly fieldKeys: readonly string[];
  },
): Promise<Validated<{ records: readonly ReportRecordRow[]; more: boolean }>> {
  if (!isOrganizationId(organizationId)) {
    return refused(["organizationId"], "invalid_organization", "Not an organization ID.");
  }
  const { sites, state, recordType } = options;
  if (sites !== "all" && (!Array.isArray(sites) || !sites.every((s) => isSiteId(s)))) {
    return refused(["sites"], "invalid_sites", 'sites is "all" or a list of site IDs.');
  }
  if (state !== undefined && !isWorkflowState(state)) {
    return refused(["state"], "invalid_state", "state is a workflow state.");
  }
  if (!isRecordTypeKey(recordType)) {
    return refused(["recordType"], "invalid_record_type", "recordType is a record type key.");
  }
  const keys = options.fieldKeys;
  if (!Array.isArray(keys) || keys.length > 64 || !keys.every((k) => typeof k === "string")) {
    return refused(["fieldKeys"], "invalid_field_keys", "At most 64 field keys.");
  }
  const all = sites === "all";
  const rows = await db.rows<{
    id: string;
    title: string;
    template_key: string;
    workflow_state: string;
    updated_at: string;
    fields: unknown;
  }>(sql`
    SELECT r.id::text AS id, r.title, r.template_key, r.workflow_state,
           (SELECT pg_catalog.jsonb_object_agg(k, r.fields -> k)
              FROM pg_catalog.unnest(${[...keys]}::text[]) AS k
             WHERE r.fields ? k) AS fields,
           to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND (${state ?? null}::text IS NULL OR r.workflow_state = ${state ?? null}::text)
      AND r.record_type_key = ${recordType}::text
    ORDER BY r.created_at, r.id
    LIMIT ${MAX_REPORT_SCAN + 1}::integer`);
  const records = rows.slice(0, MAX_REPORT_SCAN).map((row): ReportRecordRow => {
    if (!isRecordId(row.id) || !isWorkflowState(row.workflow_state)) {
      throw new Error("A stored record row doesn't read as a record.");
    }
    const fields =
      row.fields !== null && typeof row.fields === "object" && !Array.isArray(row.fields)
        ? (row.fields as Record<string, unknown>)
        : {};
    return Object.freeze({
      recordId: row.id,
      title: row.title,
      templateKey: row.template_key,
      state: row.workflow_state,
      updatedAt: row.updated_at,
      fields,
    });
  });
  return { ok: true, value: { records, more: rows.length > MAX_REPORT_SCAN } };
}
