/**
 * Proposed changes of published records while the approval step is on
 * (T-035b1, D-140, migration 0121; closed changes and restores, S-086b2b,
 * migration 0148). STAFF ONLY. The service decides who may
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

/**
 * `closed` (0148): ended without anyone's decision, because the change
 * could no longer be applied; `decisionReason` then holds one of
 * `PENDING_CHANGE_CLOSED_REASONS` and `decidedBy` is null.
 */
export type PendingChangeState = "pending" | "approved" | "rejected" | "withdrawn" | "closed";

/** Why a change was closed: the record got another version, was deleted, or its proposer may no longer edit it. */
export const PENDING_CHANGE_CLOSED_REASONS = Object.freeze([
  "record_changed",
  "record_deleted",
  "proposer_lost_access",
] as const);

/**
 * What a proposed copy from another install keeps beside its draft (S-497,
 * D-750): the other install's name and the set it came through (so a newer
 * copy replaces only its own), the copy's content hash as the sync plans it
 * (so the same copy is known when it is offered again), and the stored
 * terms it uses there, added once it is approved.
 */
export interface PendingSyncCopy {
  readonly from: string;
  readonly setId: string;
  readonly hash: string;
  readonly terms: readonly unknown[];
}

export interface PendingChange {
  readonly id: string;
  readonly recordId: string;
  readonly baseVersion: number;
  /**
   * The update as it was asked: `{ draft, options }` (options without the
   * expected version). A proposed restore (S-086b2b) also holds `restore`,
   * the version to restore: approving runs the restore itself, and `draft`
   * is then what the record would hold, for readers to compare.
   */
  readonly request: {
    readonly draft: unknown;
    readonly options: Readonly<Record<string, unknown>>;
    readonly restore?: { readonly version: number };
    /** A copy from another install (S-497): where from, and the stored terms it brings. */
    readonly sync?: PendingSyncCopy;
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
  request: { draft?: unknown; options?: unknown; restore?: unknown; sync?: unknown };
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

/** A stored request's `restore`, if it names a version. */
function restoreOf(given: unknown): { readonly version: number } | undefined {
  if (typeof given !== "object" || given === null) return undefined;
  const version = (given as { version?: unknown }).version;
  return typeof version === "number" && Number.isInteger(version) && version >= 1
    ? Object.freeze({ version })
    : undefined;
}

/** A stored request's `sync`, if it is whole. */
function syncOf(given: unknown): PendingSyncCopy | undefined {
  if (typeof given !== "object" || given === null) return undefined;
  const { from, setId, hash, terms } = given as Readonly<Record<string, unknown>>;
  if (typeof from !== "string" || typeof setId !== "string" || typeof hash !== "string") {
    return undefined;
  }
  return Object.freeze({
    from,
    setId,
    hash,
    terms: Object.freeze(Array.isArray(terms) ? (terms as unknown[]) : []),
  });
}

function fromRow(row: Row): PendingChange {
  const given = row.request.options;
  const options: Readonly<Record<string, unknown>> =
    typeof given === "object" && given !== null && !Array.isArray(given)
      ? (given as Record<string, unknown>)
      : {};
  const restore = restoreOf(row.request.restore);
  const sync = syncOf(row.request.sync);
  return Object.freeze({
    id: row.id,
    recordId: row.record_id,
    baseVersion: row.base_version,
    request: Object.freeze({
      draft: row.request.draft,
      options: Object.freeze({ ...options }),
      ...(restore === undefined ? {} : { restore }),
      ...(sync === undefined ? {} : { sync }),
    }),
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

/** No version (an edit), or a version a restore may name. */
function isRestoreVersion(version: number | undefined): boolean {
  return version === undefined || (Number.isInteger(version) && version >= 1);
}

/**
 * The request as it is stored, and as it is measured: a proposed restore's
 * `restore` (S-086b2b) is part of both, so the cap counts what the row holds.
 */
function requestText(
  draft: unknown,
  options: Readonly<Record<string, unknown>>,
  restoreVersion?: number,
  sync?: PendingSyncCopy,
): string {
  return JSON.stringify({
    draft,
    options,
    ...(restoreVersion === undefined ? {} : { restore: { version: restoreVersion } }),
    ...(sync === undefined ? {} : { sync }),
  });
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
  /** For a proposed restore: the version to restore, stored with the request. */
  restoreVersion?: number,
  /** For a copy from another install: what is stored beside it (S-497). */
  sync?: PendingSyncCopy,
): Promise<boolean> {
  if (!isRestoreVersion(restoreVersion)) throw new TypeError("Not a version.");
  const text = requestText(draft, options, restoreVersion, sync);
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
    /** For a proposed restore: the version to restore. */
    readonly restoreVersion?: number;
    /** For a copy from another install (S-497). */
    readonly sync?: PendingSyncCopy;
  },
): Promise<PendingChange | undefined> {
  checkOrganization(change.organizationId);
  if (!isRecordId(change.id) || !isRecordId(change.recordId) || !isUserId(change.proposedBy)) {
    throw new TypeError("Not an ID.");
  }
  if (!isRestoreVersion(change.restoreVersion)) throw new TypeError("Not a version.");
  const request = requestText(change.draft, change.options, change.restoreVersion, change.sync);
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

/**
 * Whether a copy from another install was rejected (or taken back by its
 * proposer) at this version of the record: the same content, offered again,
 * isn't proposed again (S-497, D-750). A copy a newer one replaced doesn't
 * count: `SYNC_REPLACED` is why it was taken back.
 */
export async function syncCopyRejected(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
  baseVersion: number,
  hash: string,
): Promise<boolean> {
  checkOrganization(organizationId);
  if (!isRecordId(recordId)) return false;
  const rows = await db.rows(sql`
    SELECT 1 AS found FROM public.pending_record_changes
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
      AND base_version = ${baseVersion}::integer AND request->'sync'->>'hash' = ${hash}
      AND (state = 'rejected'
        OR (state = 'withdrawn' AND decision_reason IS DISTINCT FROM ${SYNC_REPLACED}))
    LIMIT 1`);
  return rows.length > 0;
}

/** Why a waiting copy was taken back for a newer one of the same record (S-497). */
export const SYNC_REPLACED = "Replaced by a newer copy from the same install (sync).";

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

/**
 * Names the change this transaction is about to apply (0148): the record's
 * write that follows leaves it waiting, for `decidePendingChange` to mark
 * approved, where any other write of the record closes its waiting change.
 * Transaction-local; an empty `id` takes the name back.
 */
export async function applyingPendingChange(tx: Queryable, id: string): Promise<void> {
  if (id !== "" && !isRecordId(id)) throw new TypeError("Not an ID.");
  await tx.rows(sql`SELECT pg_catalog.set_config('oculus.applying_change', ${id}, true)`);
}

/**
 * Closes a waiting change nobody decided (0148), for a reason the service
 * found (`proposer_lost_access`; the database closes the others itself);
 * `false` if it wasn't waiting.
 */
export async function closePendingChange(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
  reason: "proposer_lost_access",
): Promise<boolean> {
  checkOrganization(organizationId);
  if (!isRecordId(id)) return false;
  const changed = await tx.execute(sql`
    UPDATE public.pending_record_changes
    SET state = 'closed', decision_reason = ${reason}
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid AND state = 'pending'`);
  return changed === 1;
}
