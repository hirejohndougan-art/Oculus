/**
 * Syncs with other installs (T-162c3, D-488; migration 0494): the links a
 * system manager makes, the run's lease and outcome, and per link what both
 * installs agreed on, the copies that keep failing and the conflicts found.
 * Loaded on demand (`@oculus/db/on-demand`, D-273).
 *
 * STAFF ONLY: a link's sealed key leaves here only through `claimDueSyncLink`
 * (the background run, which opens it with the secret key); every list a
 * person reads names its last four characters at most.
 */
import { isOrganizationId, isRecordId, type OrganizationId, type RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql, type Sql } from "./sql.js";

// The writer's grants for these tables are written in roles.ts (S-362).

/** The most links one organization keeps. */
export const MAX_SYNC_LINKS = 20;
/** How long a run holds its link before another may take it (a run that died). */
export const SYNC_LEASE_SECONDS = 600;
/** The most conflicts kept per link (the plan lists them all; a person needs the first ones). */
export const MAX_SYNC_CONFLICTS_KEPT = 1000;

export const SYNC_LINK_DIRECTIONS = ["both", "pull", "push"] as const;
export type SyncLinkDirection = (typeof SYNC_LINK_DIRECTIONS)[number];

/** A link as a system manager sees it: never its key. */
export interface SyncLinkRow {
  readonly id: string;
  readonly name: string;
  readonly baseUrl: string;
  readonly remoteKeyHint: string;
  readonly syncKeyId: string;
  readonly direction: SyncLinkDirection;
  readonly everyMinutes: number;
  readonly enabled: boolean;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly nextRunAt: string;
  readonly lastRunAt: string | null;
  readonly lastOutcome: "done" | "more" | "failed" | null;
  readonly lastReport: Readonly<Record<string, unknown>> | null;
  readonly conflicts: number;
  readonly version: number;
}

/** A link a run took: what it needs to act on both sides. */
export interface ClaimedSyncLink {
  readonly organizationId: OrganizationId;
  readonly id: string;
  readonly name: string;
  readonly baseUrl: string;
  readonly remoteKeyBox: Buffer;
  readonly direction: SyncLinkDirection;
  readonly everyMinutes: number;
  /** This install's key the run acts as: its set and maker, or undefined when revoked. */
  readonly localKey:
    { readonly id: string; readonly setId: string; readonly createdBy: string } | undefined;
}

export interface StoredSyncConflict {
  readonly recordId: RecordId;
  readonly localVersion: number;
  readonly localHash: string;
  readonly remoteVersion: number;
  readonly remoteHash: string;
  readonly agreedHash: string | null;
  readonly foundAt: string;
}

const STAMP = (column: Sql) =>
  sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const COLUMNS = sql`l.id::text AS id, l.name, l.base_url AS "baseUrl",
  l.remote_key_hint AS "remoteKeyHint", l.sync_key_id::text AS "syncKeyId", l.direction,
  l.every_minutes AS "everyMinutes", l.enabled, l.created_by::text AS "createdBy",
  ${STAMP(sql`l.created_at`)} AS "createdAt", ${STAMP(sql`l.next_run_at`)} AS "nextRunAt",
  ${STAMP(sql`l.last_run_at`)} AS "lastRunAt", l.last_outcome AS "lastOutcome",
  l.last_report AS "lastReport",
  (SELECT count(*)::integer FROM public.sync_conflicts c
    WHERE c.organization_id = l.organization_id AND c.link_id = l.id) AS conflicts,
  l.version`;

function freeze(row: SyncLinkRow): SyncLinkRow {
  return Object.freeze({ ...row });
}

/** The organization's links, by name. */
export async function listSyncLinks(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly SyncLinkRow[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<SyncLinkRow>(sql`
    SELECT ${COLUMNS} FROM public.sync_links l
    WHERE l.organization_id = ${organizationId}::uuid
    ORDER BY l.name COLLATE "C", l.id
    LIMIT ${MAX_SYNC_LINKS}::integer`);
  return Object.freeze(rows.map(freeze));
}

/** One link of the organization; undefined when there is none. */
export async function readSyncLink(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<SyncLinkRow | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return undefined;
  const [row] = await db.rows<SyncLinkRow>(sql`
    SELECT ${COLUMNS} FROM public.sync_links l
    WHERE l.organization_id = ${organizationId}::uuid AND l.id = ${id}::uuid`);
  return row === undefined ? undefined : freeze(row);
}

/** Saves a new link; undefined when the organization has `MAX_SYNC_LINKS` already. */
export async function insertSyncLink(
  db: Queryable,
  link: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly name: string;
    readonly baseUrl: string;
    readonly remoteKeyBox: Buffer;
    readonly remoteKeyHint: string;
    readonly syncKeyId: string;
    readonly direction: SyncLinkDirection;
    readonly everyMinutes: number;
    readonly createdBy: string;
  },
): Promise<SyncLinkRow | undefined> {
  // One maker at a time per organization, so the count holds.
  await db.rows(sql`SELECT pg_advisory_xact_lock(488, hashtext(${link.organizationId}::text))`);
  const [count] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.sync_links
    WHERE organization_id = ${link.organizationId}::uuid`);
  if ((count?.n ?? 0) >= MAX_SYNC_LINKS) return undefined;
  await db.execute(sql`
    INSERT INTO public.sync_links
      (organization_id, id, name, base_url, remote_key_box, remote_key_hint, sync_key_id,
       direction, every_minutes, created_by)
    VALUES (${link.organizationId}::uuid, ${link.id}::uuid, ${link.name}, ${link.baseUrl},
            ${link.remoteKeyBox}, ${link.remoteKeyHint}, ${link.syncKeyId}::uuid,
            ${link.direction}, ${link.everyMinutes}::integer, ${link.createdBy}::uuid)`);
  return readSyncLink(db, link.organizationId, link.id);
}

/**
 * Changes a link at its version: turned on or off, its direction, how often,
 * or `runNow` (due at once). Undefined when there is no such link or its
 * version moved on.
 */
export async function updateSyncLink(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  expectedVersion: number,
  change: {
    readonly enabled?: boolean;
    readonly direction?: SyncLinkDirection;
    readonly everyMinutes?: number;
    readonly runNow?: boolean;
  },
): Promise<SyncLinkRow | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return undefined;
  const touched = await db.execute(sql`
    UPDATE public.sync_links SET
      enabled = coalesce(${change.enabled ?? null}::boolean, enabled),
      direction = coalesce(${change.direction ?? null}::text, direction),
      every_minutes = coalesce(${change.everyMinutes ?? null}::integer, every_minutes),
      next_run_at = CASE WHEN ${change.runNow === true}::boolean THEN clock_timestamp()
                         ELSE next_run_at END,
      version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND version = ${expectedVersion}::integer`);
  return touched === 1 ? readSyncLink(db, organizationId, id) : undefined;
}

/** Removes a link and everything kept for it; false when there was none. */
export async function deleteSyncLink(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return false;
  return (
    (await db.execute(sql`
      DELETE FROM public.sync_links
      WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`)) === 1
  );
}

/**
 * Takes the link that has waited longest past its time, of any
 * organization, for one run: leased for `SYNC_LEASE_SECONDS` (a run that
 * dies leaves it to the next after that). Undefined when none is due.
 */
export async function claimDueSyncLink(db: Queryable): Promise<ClaimedSyncLink | undefined> {
  const [row] = await db.rows<{
    organization_id: string;
    id: string;
    name: string;
    base_url: string;
    remote_key_box: Buffer;
    direction: SyncLinkDirection;
    every_minutes: number;
    key_id: string | null;
    set_id: string | null;
    key_maker: string | null;
  }>(sql`
    WITH due AS (
      SELECT organization_id, id FROM public.sync_links
      WHERE enabled AND next_run_at <= clock_timestamp()
        AND (running_until IS NULL OR running_until < clock_timestamp())
      ORDER BY next_run_at, id
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    ), taken AS (
      UPDATE public.sync_links l
      SET running_until = clock_timestamp() + make_interval(secs => ${SYNC_LEASE_SECONDS}::integer)
      FROM due WHERE l.organization_id = due.organization_id AND l.id = due.id
      RETURNING l.*
    )
    SELECT t.organization_id::text AS organization_id, t.id::text AS id, t.name,
           t.base_url, t.remote_key_box, t.direction, t.every_minutes,
           k.id::text AS key_id, k.set_id::text AS set_id, k.created_by::text AS key_maker
    FROM taken t
    LEFT JOIN public.sync_keys k
      ON k.organization_id = t.organization_id AND k.id = t.sync_key_id
     AND k.revoked_at IS NULL`);
  if (row === undefined || !isOrganizationId(row.organization_id)) return undefined;
  return Object.freeze({
    organizationId: row.organization_id,
    id: row.id,
    name: row.name,
    baseUrl: row.base_url,
    remoteKeyBox: Buffer.from(row.remote_key_box),
    direction: row.direction,
    everyMinutes: row.every_minutes,
    localKey:
      row.key_id !== null && row.set_id !== null && row.key_maker !== null
        ? Object.freeze({ id: row.key_id, setId: row.set_id, createdBy: row.key_maker })
        : undefined,
  });
}

/**
 * Ends a run: what it did, and when the link is next due (in a minute when
 * more copies wait, else after its interval). The lease is given back.
 */
export async function finishSyncRun(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  outcome: "done" | "more" | "failed",
  report: Readonly<Record<string, unknown>>,
): Promise<void> {
  await db.execute(sql`
    UPDATE public.sync_links SET
      running_until = NULL,
      last_run_at = clock_timestamp(),
      last_outcome = ${outcome},
      last_report = ${JSON.stringify(report)}::jsonb,
      next_run_at = clock_timestamp() + CASE WHEN ${outcome} = 'more'
        THEN interval '1 minute' ELSE make_interval(mins => every_minutes) END
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
}

/** What both installs agreed on, per record, for the link. */
export async function readSyncAgreed(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
): Promise<readonly { readonly id: RecordId; readonly hash: string }[]> {
  const rows = await db.rows<{ id: string; hash: string }>(sql`
    SELECT record_id::text AS id, hash FROM public.sync_agreed
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
    ORDER BY record_id`);
  return Object.freeze(
    rows.filter((r): r is { id: RecordId; hash: string } => isRecordId(r.id)).map((r) => r),
  );
}

/** Records what both installs now hold for these records (D-359's `agreed`). */
export async function writeSyncAgreed(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  entries: readonly { readonly id: string; readonly hash: string }[],
): Promise<void> {
  if (entries.length === 0) return;
  await db.execute(sql`
    INSERT INTO public.sync_agreed (organization_id, link_id, record_id, hash)
    SELECT ${organizationId}::uuid, ${linkId}::uuid, e.id, e.hash
    FROM unnest(${entries.map((e) => e.id)}::uuid[], ${entries.map((e) => e.hash)}::text[])
      AS e(id, hash)
    ON CONFLICT (organization_id, link_id, record_id) DO UPDATE SET hash = EXCLUDED.hash`);
}

/** How many times in a row each failing record's copy failed, for the link. */
export async function readSyncFailures(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
): Promise<ReadonlyMap<RecordId, number>> {
  const rows = await db.rows<{ id: string; failures: number }>(sql`
    SELECT record_id::text AS id, failures FROM public.sync_failures
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid`);
  const out = new Map<RecordId, number>();
  for (const r of rows) if (isRecordId(r.id)) out.set(r.id, r.failures);
  return out;
}

/** Counts one more failed copy of the record (a code word, never the content). */
export async function noteSyncFailure(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  recordId: string,
  code: string,
): Promise<void> {
  const word = /^[a-z0-9_]{1,60}$/.test(code) ? code : "failed";
  await db.execute(sql`
    INSERT INTO public.sync_failures (organization_id, link_id, record_id, failures, code)
    VALUES (${organizationId}::uuid, ${linkId}::uuid, ${recordId}::uuid, 1, ${word})
    ON CONFLICT (organization_id, link_id, record_id) DO UPDATE
      SET failures = public.sync_failures.failures + 1, code = EXCLUDED.code,
          failed_at = clock_timestamp()`);
}

/** Forgets the failures of records whose copy went through. */
export async function clearSyncFailures(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  recordIds: readonly string[],
): Promise<void> {
  if (recordIds.length === 0) return;
  await db.execute(sql`
    DELETE FROM public.sync_failures
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
      AND record_id = ANY(${recordIds}::uuid[])`);
}

/** Replaces the link's conflicts with what this run found (at most `MAX_SYNC_CONFLICTS_KEPT`). */
export async function replaceSyncConflicts(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  conflicts: readonly {
    readonly id: string;
    readonly localVersion: number;
    readonly localHash: string;
    readonly remoteVersion: number;
    readonly remoteHash: string;
    readonly agreedHash: string | null;
  }[],
): Promise<void> {
  const kept = conflicts.slice(0, MAX_SYNC_CONFLICTS_KEPT);
  await db.execute(sql`
    DELETE FROM public.sync_conflicts
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
      AND NOT (record_id = ANY(${kept.map((c) => c.id)}::uuid[]))`);
  if (kept.length === 0) return;
  // A conflict already known keeps when it was found.
  await db.execute(sql`
    INSERT INTO public.sync_conflicts
      (organization_id, link_id, record_id, local_version, local_hash, remote_version,
       remote_hash, agreed_hash)
    SELECT ${organizationId}::uuid, ${linkId}::uuid, c.id, c.lv, c.lh, c.rv, c.rh, c.ah
    FROM unnest(${kept.map((c) => c.id)}::uuid[], ${kept.map((c) => c.localVersion)}::integer[],
                ${kept.map((c) => c.localHash)}::text[], ${kept.map((c) => c.remoteVersion)}::integer[],
                ${kept.map((c) => c.remoteHash)}::text[], ${kept.map((c) => c.agreedHash)}::text[])
      AS c(id, lv, lh, rv, rh, ah)
    ON CONFLICT (organization_id, link_id, record_id) DO UPDATE SET
      local_version = EXCLUDED.local_version, local_hash = EXCLUDED.local_hash,
      remote_version = EXCLUDED.remote_version, remote_hash = EXCLUDED.remote_hash,
      agreed_hash = EXCLUDED.agreed_hash`);
}

/** The link's conflicts as the last run found them, oldest first. */
export async function listSyncConflicts(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
): Promise<readonly StoredSyncConflict[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(linkId)) return Object.freeze([]);
  const rows = await db.rows<StoredSyncConflict & { recordId: string }>(sql`
    SELECT record_id::text AS "recordId", local_version AS "localVersion",
           local_hash AS "localHash", remote_version AS "remoteVersion",
           remote_hash AS "remoteHash", agreed_hash AS "agreedHash",
           ${STAMP(sql`found_at`)} AS "foundAt"
    FROM public.sync_conflicts
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
    ORDER BY found_at, record_id
    LIMIT ${MAX_SYNC_CONFLICTS_KEPT}::integer`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}
