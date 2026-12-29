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
import {
  isOrganizationId,
  isRecordId,
  validateControlledTerm,
  type ControlledTerm,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql, type Sql } from "./sql.js";
import { termKey } from "./vocabularies.js";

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
 * or `runNow` (due at once). Made more often, it is next due within its new
 * interval, not at the end of the old one (S-1828). Undefined when there is no such link or its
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
                         ELSE least(next_run_at, clock_timestamp()
                           + make_interval(mins => ${change.everyMinutes ?? null}::integer)) END,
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

/**
 * A link's address and sealed key, to read one record from the other
 * install when a person compares a conflict's two versions (T-162d). STAFF
 * ONLY: the caller has checked the person is a system manager.
 */
export async function readSyncLinkSecret(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<{ readonly baseUrl: string; readonly remoteKeyBox: Buffer } | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return undefined;
  const [row] = await db.rows<{ base_url: string; remote_key_box: Buffer }>(sql`
    SELECT base_url, remote_key_box FROM public.sync_links
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
  return row === undefined
    ? undefined
    : Object.freeze({ baseUrl: row.base_url, remoteKeyBox: Buffer.from(row.remote_key_box) });
}

/** A person's choice settling one conflict (T-162d, D-492, 0571). */
export interface SyncResolution {
  readonly id: RecordId;
  /** Which version is kept: this install's (`here`) or the other's (`there`). */
  readonly keep: "here" | "there";
  /** Each side's state when the person chose (a content hash, or `deleted`). */
  readonly localHash: string;
  readonly remoteHash: string;
  readonly chosenBy: string;
  readonly chosenAt: string;
}

/** One record whose copy keeps failing, as a person sees it (T-162d). */
export interface StoredSyncFailure {
  readonly recordId: RecordId;
  readonly failures: number;
  readonly code: string;
  readonly failedAt: string;
}

/** The link's choices waiting for a run. */
export async function readSyncResolutions(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
): Promise<readonly SyncResolution[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(linkId)) return Object.freeze([]);
  const rows = await db.rows<{
    id: string;
    keep: string;
    localHash: string;
    remoteHash: string;
    chosenBy: string;
    chosenAt: string;
  }>(sql`
    SELECT record_id::text AS id, keep, local_hash AS "localHash", remote_hash AS "remoteHash",
           chosen_by::text AS "chosenBy", ${STAMP(sql`chosen_at`)} AS "chosenAt"
    FROM public.sync_resolutions
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
    ORDER BY record_id`);
  return Object.freeze(
    rows
      .filter(
        (r): r is typeof r & { id: RecordId; keep: "here" | "there" } =>
          isRecordId(r.id) && (r.keep === "here" || r.keep === "there"),
      )
      .map((r) => Object.freeze({ ...r })),
  );
}

/**
 * Keeps a person's choice for one conflict (replacing an earlier one) and
 * forgets the record's failed copies, so it is tried again, and makes the
 * link due (T-162d). The caller has checked the conflict is stored with
 * exactly these states.
 */
export async function chooseSyncResolution(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  choice: {
    readonly id: string;
    readonly keep: "here" | "there";
    readonly localHash: string;
    readonly remoteHash: string;
    readonly chosenBy: string;
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.sync_resolutions
      (organization_id, link_id, record_id, keep, local_hash, remote_hash, chosen_by)
    VALUES (${organizationId}::uuid, ${linkId}::uuid, ${choice.id}::uuid, ${choice.keep},
            ${choice.localHash}, ${choice.remoteHash}, ${choice.chosenBy}::uuid)
    ON CONFLICT (organization_id, link_id, record_id) DO UPDATE SET
      keep = EXCLUDED.keep, local_hash = EXCLUDED.local_hash,
      remote_hash = EXCLUDED.remote_hash, chosen_by = EXCLUDED.chosen_by,
      chosen_at = clock_timestamp()`);
  await clearSyncFailures(db, organizationId, linkId, [choice.id]);
  // Due now (a link that is off stays off; its choice waits).
  await db.execute(sql`
    UPDATE public.sync_links SET next_run_at = least(next_run_at, clock_timestamp())
    WHERE organization_id = ${organizationId}::uuid AND id = ${linkId}::uuid`);
}

/** Forgets these records' choices (no longer what either side holds). */
export async function dropSyncResolutions(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  recordIds: readonly string[],
): Promise<void> {
  if (recordIds.length === 0) return;
  await db.execute(sql`
    DELETE FROM public.sync_resolutions
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
      AND record_id = ANY(${recordIds}::uuid[])`);
}

/** The link's copies that keep failing, worst first (at most 1,000). */
export async function listSyncFailures(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
): Promise<readonly StoredSyncFailure[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(linkId)) return Object.freeze([]);
  const rows = await db.rows<StoredSyncFailure & { recordId: string }>(sql`
    SELECT record_id::text AS "recordId", failures, code,
           ${STAMP(sql`failed_at`)} AS "failedAt"
    FROM public.sync_failures
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
    ORDER BY failures DESC, failed_at DESC, record_id
    LIMIT ${MAX_SYNC_CONFLICTS_KEPT}::integer`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}

/** Forgets one record's failed copies, so the next run tries it again (T-162d). */
export async function retrySyncFailure(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  recordId: string,
): Promise<boolean> {
  return (
    (await db.execute(sql`
      DELETE FROM public.sync_failures
      WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
        AND record_id = ${recordId}::uuid`)) === 1
  );
}

/** A copy the receiving side holds for review, or was rejected there (S-497, D-750, 0837). */
export interface SyncReview {
  readonly id: RecordId;
  /** Where it is reviewed. */
  readonly side: "here" | "there";
  /** `busy`: another change of the record waits for review there first. */
  readonly state: "waiting" | "rejected" | "busy";
  /** What each side held when it was asked. */
  readonly localHash: string;
  readonly remoteHash: string;
  readonly firstAt: string;
}

/** The link's copies held for review, the longest unasked first. */
export async function readSyncReviews(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
): Promise<readonly SyncReview[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(linkId)) return Object.freeze([]);
  const rows = await db.rows<SyncReview>(sql`
    SELECT record_id::text AS id, side, state, local_hash AS "localHash",
           remote_hash AS "remoteHash", ${STAMP(sql`first_at`)} AS "firstAt"
    FROM public.sync_reviews
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
    ORDER BY asked_at, record_id`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}

/**
 * Notes the copies this run asked about and forgets those named in `gone`
 * (copied, or no longer what either side holds). A copy already noted with
 * the same two versions keeps when it first waited.
 */
export async function writeSyncReviews(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  noted: readonly Omit<SyncReview, "firstAt">[],
  gone: readonly string[],
): Promise<void> {
  const forget = gone.filter((id) => !noted.some((n) => n.id === id));
  if (forget.length > 0) {
    await db.execute(sql`
      DELETE FROM public.sync_reviews
      WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
        AND record_id = ANY(${forget}::uuid[])`);
  }
  if (noted.length === 0) return;
  await db.execute(sql`
    INSERT INTO public.sync_reviews
      (organization_id, link_id, record_id, side, state, local_hash, remote_hash)
    SELECT ${organizationId}::uuid, ${linkId}::uuid, n.id, n.side, n.state, n.lh, n.rh
    FROM unnest(${noted.map((n) => n.id)}::uuid[], ${noted.map((n) => n.side)}::text[],
                ${noted.map((n) => n.state)}::text[], ${noted.map((n) => n.localHash)}::text[],
                ${noted.map((n) => n.remoteHash)}::text[]) AS n(id, side, state, lh, rh)
    ON CONFLICT (organization_id, link_id, record_id) DO UPDATE SET
      first_at = CASE WHEN sync_reviews.local_hash = EXCLUDED.local_hash
                       AND sync_reviews.remote_hash = EXCLUDED.remote_hash
                      THEN sync_reviews.first_at ELSE clock_timestamp() END,
      side = EXCLUDED.side, state = EXCLUDED.state, local_hash = EXCLUDED.local_hash,
      remote_hash = EXCLUDED.remote_hash, asked_at = clock_timestamp()`);
}

/** A copy left part-way while its files arrive (T-162c4a, D-490, 0552). */
export interface SyncPartialCopy {
  readonly id: RecordId;
  /** Which side received the copy. */
  readonly side: "here" | "there";
  /** The receiver's content hash after the part-way copy. */
  readonly hash: string;
}

/** The link's copies left part-way. */
export async function readSyncPartials(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
): Promise<readonly SyncPartialCopy[]> {
  const rows = await db.rows<{ id: string; side: string; hash: string }>(sql`
    SELECT record_id::text AS id, side, partial_hash AS hash FROM public.sync_partial_copies
    WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
    ORDER BY record_id`);
  return Object.freeze(
    rows
      .filter(
        (r): r is { id: RecordId; side: "here" | "there"; hash: string } =>
          isRecordId(r.id) && (r.side === "here" || r.side === "there"),
      )
      .map((r) => Object.freeze({ id: r.id, side: r.side, hash: r.hash })),
  );
}

/**
 * Notes copies left part-way (replacing what was noted for those records)
 * and forgets those named in `done` (finished, or no longer to be finished).
 */
export async function writeSyncPartials(
  db: Queryable,
  organizationId: OrganizationId,
  linkId: string,
  noted: readonly SyncPartialCopy[],
  done: readonly string[],
): Promise<void> {
  const gone = done.filter((id) => !noted.some((n) => n.id === id));
  if (gone.length > 0) {
    await db.execute(sql`
      DELETE FROM public.sync_partial_copies
      WHERE organization_id = ${organizationId}::uuid AND link_id = ${linkId}::uuid
        AND record_id = ANY(${gone}::uuid[])`);
  }
  if (noted.length === 0) return;
  await db.execute(sql`
    INSERT INTO public.sync_partial_copies (organization_id, link_id, record_id, side, partial_hash)
    SELECT ${organizationId}::uuid, ${linkId}::uuid, e.id, e.side, e.hash
    FROM unnest(${noted.map((n) => n.id)}::uuid[], ${noted.map((n) => n.side)}::text[],
      ${noted.map((n) => n.hash)}::text[]) AS e(id, side, hash)
    ON CONFLICT (organization_id, link_id, record_id) DO UPDATE
      SET side = EXCLUDED.side, partial_hash = EXCLUDED.partial_hash,
          noted_at = clock_timestamp()`);
}

/**
 * The files of these records as a sync carries them (T-162c4a, D-490): per
 * record, each file's content hash, size and name; one read. STAFF ONLY
 * (the caller has checked the records are the key's set's).
 */
export async function readSyncRecordFiles(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly RecordId[],
): Promise<
  ReadonlyMap<
    RecordId,
    readonly {
      readonly id: string;
      readonly sha256: string;
      readonly size: number;
      readonly name: string;
    }[]
  >
> {
  const out = new Map<
    RecordId,
    { readonly id: string; readonly sha256: string; readonly size: number; readonly name: string }[]
  >();
  if (!isOrganizationId(organizationId)) throw new Error("not an organization ID");
  const ids = recordIds.filter((id) => isRecordId(id));
  if (ids.length === 0) return out;
  const rows = await db.rows<{
    record_id: string;
    id: string;
    sha256: string;
    byte_size: number | string;
    original_name: string;
  }>(sql`
    SELECT record_id::text AS record_id, id::text AS id, sha256, byte_size, original_name
    FROM public.stored_files
    WHERE organization_id = ${organizationId}::uuid AND record_id = ANY(${ids}::uuid[])
    ORDER BY record_id, sha256, id`);
  for (const r of rows) {
    if (!isRecordId(r.record_id)) continue;
    const list = out.get(r.record_id) ?? [];
    list.push(
      Object.freeze({
        id: r.id,
        sha256: r.sha256,
        size: Number(r.byte_size),
        name: r.original_name,
      }),
    );
    out.set(r.record_id, list);
  }
  return out;
}

/** One stored term as a sync carries it beside a record (T-162c4b, D-491). */
export interface SyncTerm {
  /** The stored term's permanent ID (a version 4 UUID). */
  readonly id: string;
  readonly term: ControlledTerm;
}

/**
 * The organization's stored terms these records use (T-162c4b, D-491), per
 * record, through the usage index (by term key); one read. STAFF ONLY.
 */
export async function readSyncRecordTerms(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly RecordId[],
): Promise<ReadonlyMap<RecordId, readonly SyncTerm[]>> {
  const out = new Map<RecordId, SyncTerm[]>();
  if (!isOrganizationId(organizationId)) throw new Error("not an organization ID");
  const ids = recordIds.filter((id) => isRecordId(id));
  if (ids.length === 0) return out;
  const rows = await db.rows<{
    record_id: string;
    id: string;
    vocabulary: string | null;
    uri: string | null;
    label: string;
  }>(sql`
    SELECT DISTINCT rt.record_id::text AS record_id, t.id::text AS id, t.vocabulary, t.uri, t.label
    FROM public.record_terms rt
    JOIN public.terms t ON t.organization_id = rt.organization_id AND t.term_key = rt.term_key
    WHERE rt.organization_id = ${organizationId}::uuid AND rt.record_id = ANY(${ids}::uuid[])
    ORDER BY 1, 2`);
  for (const r of rows) {
    if (!isRecordId(r.record_id)) continue;
    const term = validateControlledTerm({
      label: r.label,
      ...(r.vocabulary === null ? {} : { vocabulary: r.vocabulary }),
      ...(r.uri === null ? {} : { uri: r.uri }),
    });
    // A stored row that no longer validates doesn't travel.
    if (!term.ok) continue;
    const list = out.get(r.record_id) ?? [];
    list.push(Object.freeze({ id: r.id, term: term.value }));
    out.set(r.record_id, list);
  }
  return out;
}

/** The term keys one record uses now (its usage index). */
export async function readRecordTermKeys(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<ReadonlySet<string>> {
  const rows = await db.rows<{ term_key: string }>(sql`
    SELECT DISTINCT term_key FROM public.record_terms
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  return new Set(rows.map((r) => r.term_key));
}

/**
 * Adds stored terms that arrived with a copy, each under the ID it has on
 * the other install (T-162c4b, D-491), only where this organization has
 * neither that ID nor that term already (a term here is never changed or
 * renumbered by a sync). Only terms whose key is in `allowedKeys` (the ones
 * the copied record uses) are added. Answers how many were added.
 */
export async function addSyncTerms(
  db: Queryable,
  organizationId: OrganizationId,
  terms: readonly SyncTerm[],
  allowedKeys: ReadonlySet<string>,
): Promise<number> {
  const rows: {
    id: string;
    vocabulary: string | null;
    uri: string | null;
    label: string;
    key: string;
  }[] = [];
  for (const t of terms) {
    const key = termKey(t.term);
    if (!key.ok || !allowedKeys.has(key.value)) continue;
    if (rows.some((r) => r.id === t.id || r.key === key.value)) continue;
    rows.push({
      id: t.id,
      vocabulary: t.term.vocabulary ?? null,
      uri: t.term.uri ?? null,
      label: t.term.label,
      key: key.value,
    });
  }
  if (rows.length === 0) return 0;
  return db.execute(sql`
    INSERT INTO public.terms (organization_id, id, vocabulary, uri, label, term_key)
    SELECT ${organizationId}::uuid, e.id, e.vocabulary, e.uri, e.label, e.key
    FROM unnest(${rows.map((r) => r.id)}::uuid[], ${rows.map((r) => r.vocabulary)}::text[],
      ${rows.map((r) => r.uri)}::text[], ${rows.map((r) => r.label)}::text[],
      ${rows.map((r) => r.key)}::text[]) AS e(id, vocabulary, uri, label, key)
    ON CONFLICT DO NOTHING`);
}

/** What a link's sealed key is bound to: it opens only for this organization's link. */
export function syncLinkKeyContext(organizationId: string, linkId: string): string {
  return `oculus sync link ${organizationId} ${linkId}`;
}
