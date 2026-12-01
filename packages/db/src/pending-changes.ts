/**
 * Proposed changes of published records while the approval step is on
 * (T-035b1, D-140, migration 0121). STAFF ONLY. The service decides who may
 * propose, see, approve or reject; this module only stores and reads.
 */
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's privileges (roles.ts): proposed, then decided once; never deleted. */
export const PENDING_CHANGE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    pending_record_changes: Object.freeze(["INSERT", "UPDATE"]),
  });

export type PendingChangeState = "pending" | "approved" | "rejected" | "withdrawn";

export interface PendingChange {
  readonly id: string;
  readonly recordId: string;
  readonly baseVersion: number;
  /** The update as it was asked: `{ draft, options }` (options without the expected version). */
  readonly request: {
    readonly draft: unknown;
    readonly options: Readonly<Record<string, unknown>>;
  };
  readonly reason: string | null;
  readonly proposedBy: string;
  readonly proposedAt: string;
  readonly state: PendingChangeState;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly decisionReason: string | null;
  readonly appliedVersion: number | null;
  /** The record's title and home site now (null once the record is deleted). */
  readonly recordTitle: string | null;
  readonly siteId: string | null;
}

interface Row {
  id: string;
  record_id: string;
  base_version: number;
  request: { draft?: unknown; options?: unknown };
  reason: string | null;
  proposed_by: string;
  proposed_at: string;
  state: PendingChangeState;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  applied_version: number | null;
  record_title?: string | null;
  site_id?: string | null;
}

const COLUMNS = sql`
  p.id::text AS id, p.record_id::text AS record_id, p.base_version, p.request, p.reason,
  p.proposed_by::text AS proposed_by,
  to_char(p.proposed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS proposed_at,
  p.state, p.decided_by::text AS decided_by,
  to_char(p.decided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS decided_at,
  p.decision_reason, p.applied_version, r.title AS record_title, r.site_id::text AS site_id`;

/** The changes with their record's title and site, as they are now. */
const FROM = sql`public.pending_record_changes p
  LEFT JOIN public.records r ON r.organization_id = p.organization_id AND r.id = p.record_id`;

function fromRow(row: Row): PendingChange {
  const given = row.request.options;
  const options: Readonly<Record<string, unknown>> =
    typeof given === "object" && given !== null && !Array.isArray(given)
      ? (given as Record<string, unknown>)
      : {};
  return Object.freeze({
    id: row.id,
    recordId: row.record_id,
    baseVersion: row.base_version,
    request: Object.freeze({ draft: row.request.draft, options: Object.freeze({ ...options }) }),
    reason: row.reason,
    proposedBy: row.proposed_by,
    proposedAt: row.proposed_at,
    state: row.state,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    decisionReason: row.decision_reason,
    appliedVersion: row.applied_version,
    recordTitle: row.record_title ?? null,
    siteId: row.site_id ?? null,
  });
}

function checkOrganization(organizationId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** The most a change's request may take as stored (0121's CHECK: its `jsonb` as text). */
export const MAX_PENDING_REQUEST_BYTES = 4_194_304;

function requestText(draft: unknown, options: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({ draft, options });
}

/**
 * Whether the request would be over `limit` bytes as stored (S-086 item 6):
 * measured by the database as 0121's CHECK measures it (`jsonb` prints
 * differently from `JSON.stringify`), so a proposal over the cap is answered
 * plainly before it is stored, not refused by the CHECK.
 */
export async function pendingRequestTooLarge(
  db: Queryable,
  draft: unknown,
  options: Readonly<Record<string, unknown>>,
  limit: number = MAX_PENDING_REQUEST_BYTES,
): Promise<boolean> {
  const text = requestText(draft, options);
  // Over the limit already as compact JSON: `jsonb` prints the same text
  // with spaces added (and numbers in full), never shorter.
  if (Buffer.byteLength(text, "utf8") > limit) return true;
  const rows = await db.rows<{ size: number }>(
    sql`SELECT octet_length(${text}::jsonb::text)::integer AS size`,
  );
  return (rows[0]?.size ?? 0) > limit;
}

/**
 * Stores a proposed change, pending. `undefined` when another change of the
 * record is already waiting (0121's one-waiting index).
 */
export async function insertPendingChange(
  tx: Queryable,
  change: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly recordId: string;
    readonly baseVersion: number;
    readonly draft: unknown;
    readonly options: Readonly<Record<string, unknown>>;
    readonly reason: string | null;
    readonly proposedBy: string;
  },
): Promise<PendingChange | undefined> {
  checkOrganization(change.organizationId);
  if (!isRecordId(change.id) || !isRecordId(change.recordId) || !isUserId(change.proposedBy)) {
    throw new TypeError("Not an ID.");
  }
  const request = requestText(change.draft, change.options);
  const rows = await tx.rows<{ id: string }>(sql`
    INSERT INTO public.pending_record_changes AS p (organization_id, id, record_id, base_version,
      request, reason, proposed_by)
    VALUES (${change.organizationId}::uuid, ${change.id}::uuid, ${change.recordId}::uuid,
      ${change.baseVersion}::integer, ${request}::jsonb, ${change.reason},
      ${change.proposedBy}::uuid)
    ON CONFLICT (organization_id, record_id) WHERE state = 'pending' DO NOTHING
    RETURNING p.id::text AS id`);
  if (rows[0] === undefined) return undefined;
  return readPendingChange(tx, change.organizationId, change.id);
}

/** One change by its ID (locked `FOR UPDATE` with `lock`); `undefined` for any other. */
export async function readPendingChange(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<PendingChange | undefined> {
  checkOrganization(organizationId);
  if (!isRecordId(id)) return undefined;
  const query = sql`SELECT ${COLUMNS} FROM ${FROM}
    WHERE p.organization_id = ${organizationId}::uuid AND p.id = ${id}::uuid`;
  const rows = await db.rows<Row>(options.lock === true ? sql`${query} FOR UPDATE OF p` : query);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/** The most changes one list reads. */
export const MAX_PENDING_LIST = 200;

/**
 * The organization's waiting changes, oldest first (or one record's, with
 * `recordId`), a page at a time. A cursor that isn't one of the
 * organization's changes gives none.
 */
export async function listPendingChanges(
  db: Queryable,
  organizationId: OrganizationId,
  options: {
    readonly recordId?: string;
    readonly state?: PendingChangeState;
    /** Only the changes after this one (by when proposed, then ID): the next page. */
    readonly after?: string;
    /** At most this many (at most `MAX_PENDING_LIST`, which is the default). */
    readonly limit?: number;
  } = {},
): Promise<readonly PendingChange[]> {
  checkOrganization(organizationId);
  if (options.recordId !== undefined && !isRecordId(options.recordId)) return [];
  if (options.after !== undefined && !isRecordId(options.after)) return [];
  const state = options.state ?? "pending";
  const limit = Math.max(
    1,
    Math.min(MAX_PENDING_LIST, Math.trunc(options.limit ?? MAX_PENDING_LIST)),
  );
  const after = options.after ?? null;
  // The cursor's change is read whatever its state now (changes are never
  // deleted), so a page goes on after one decided meanwhile.
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM ${FROM}
    WHERE p.organization_id = ${organizationId}::uuid AND p.state = ${state}
      AND (${options.recordId ?? null}::uuid IS NULL OR p.record_id = ${options.recordId ?? null}::uuid)
      AND (${after}::uuid IS NULL OR (p.proposed_at, p.id) > (
        SELECT c.proposed_at, c.id FROM public.pending_record_changes c
        WHERE c.organization_id = ${organizationId}::uuid AND c.id = ${after}::uuid))
    ORDER BY p.proposed_at, p.id
    LIMIT ${limit}::integer`);
  return Object.freeze(rows.map(fromRow));
}

/** Decides a waiting change (the database stamps when); `false` if it wasn't waiting. */
export async function decidePendingChange(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
  decision: {
    readonly state: "approved" | "rejected" | "withdrawn";
    readonly decidedBy: string;
    readonly reason: string | null;
    readonly appliedVersion?: number;
  },
): Promise<boolean> {
  checkOrganization(organizationId);
  if (!isRecordId(id) || !isUserId(decision.decidedBy)) return false;
  const changed = await tx.execute(sql`
    UPDATE public.pending_record_changes
    SET state = ${decision.state}, decided_by = ${decision.decidedBy}::uuid,
        decision_reason = ${decision.reason},
        applied_version = ${decision.appliedVersion ?? null}::integer
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid AND state = 'pending'`);
  return changed === 1;
}
