/**
 * Two-way Archivematica (T-144b6, D-548; migration 0581, built as 0539 and renumbered by train-M3-14): the
 * organization's Archivematica settings (the API keys sealed), the bags
 * sent as transfers, the entries of each transfer file, the links from a
 * record's file to what Archivematica preserved, and the log. Read and
 * written for the background pass (packages/service's archivematica.ts)
 * and the Archivematica routes. STAFF ONLY: the public reader has no
 * privilege on these tables. Loaded on demand, never at start-up.
 */
import { isOrganizationId, type OrganizationId, type RecordId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";

/** How long a run holds a transfer before another may take it up, in seconds. */
export const TRANSFER_LEASE_SECONDS = 600;
/** Entries of a transfer file read at a time (its central directory, its payload). */
export const TRANSFER_FILE_PAGE = 5_000;

export type TransferState =
  "copying" | "sending" | "transferring" | "ingesting" | "linking" | "done" | "failed";

/** The settings as the screens see them: never a key, only its last four characters. */
export interface ArchivematicaSettings {
  readonly enabled: boolean;
  readonly dashboardUrl: string;
  readonly dashboardUser: string;
  readonly dashboardKeyHint: string;
  readonly storageUrl: string;
  readonly storageUser: string;
  readonly storageKeyHint: string;
  readonly locationUuid: string;
  readonly locationPath: string;
  readonly processingConfig: string;
  /** 0 when never saved. */
  readonly version: number;
  readonly changedAt: string | null;
}

/** The settings with the sealed keys, for the pass. */
export interface ArchivematicaConnection extends ArchivematicaSettings {
  readonly dashboardKeySealed: Buffer;
  readonly storageKeySealed: Buffer;
}

/** What is saved; a key left `null` keeps the one saved. */
export interface ArchivematicaSettingsInput {
  readonly enabled: boolean;
  readonly dashboardUrl: string;
  readonly dashboardUser: string;
  readonly dashboardKey: { readonly sealed: Buffer; readonly hint: string } | null;
  readonly storageUrl: string;
  readonly storageUser: string;
  readonly storageKey: { readonly sealed: Buffer; readonly hint: string } | null;
  readonly locationUuid: string;
  readonly locationPath: string;
  readonly processingConfig: string;
}

export interface Transfer {
  readonly organizationId: OrganizationId;
  readonly id: string;
  readonly bagId: string;
  readonly bagName: string;
  readonly contents: "public" | "full";
  readonly state: TransferState;
  readonly waitingForPerson: boolean;
  readonly askedBy: string;
  readonly askedAt: string;
  readonly attempts: number;
  readonly tarOffset: number;
  readonly zipBytes: number;
  readonly entries: number;
  readonly sendTriedAt: string | null;
  readonly sentAt: string | null;
  readonly transferUuid: string | null;
  readonly aipUuid: string | null;
  readonly storedAt: string | null;
  readonly dipUuid: string | null;
  readonly dipUntil: string | null;
  readonly linkedFiles: number | null;
  readonly sentFiles: number | null;
  readonly finishedAt: string | null;
  readonly failure: string | null;
  readonly leaseToken: string | null;
  /** Its file is in the organization's own transfer folder, not the shared one (S-540, 0762). */
  readonly ownFolder: boolean;
}

/** One entry written into a transfer file. */
export interface TransferFileRow {
  readonly position: number;
  readonly name: string;
  readonly offset: number;
  readonly size: number;
  readonly crc32: number;
  /** A record's file: `<record ID>/files/<name>`, its record and SHA-256. */
  readonly payload: {
    readonly path: string;
    readonly recordId: RecordId;
    readonly sha256: string;
  } | null;
}

/** A link from a record's file to the file Archivematica preserved. */
export interface ArchivematicaLink {
  readonly aipUuid: string;
  readonly fileUuid: string;
  readonly dipUuid: string | null;
  readonly linkedAt: string;
}

/** A time column as ISO text (UTC, milliseconds). */
const AT = {
  asked_at: sql`to_char(asked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS asked_at`,
  changed_at: sql`to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS changed_at`,
  dip_until: sql`to_char(dip_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS dip_until`,
  finished_at: sql`to_char(finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at`,
  linked_at: sql`to_char(linked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS linked_at`,
  send_tried_at: sql`to_char(send_tried_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS send_tried_at`,
  sent_at: sql`to_char(sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS sent_at`,
  stored_at: sql`to_char(stored_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS stored_at`,
} as const;

interface SettingsRow {
  enabled: boolean;
  dashboard_url: string;
  dashboard_user: string;
  dashboard_key_sealed: Buffer;
  dashboard_key_hint: string;
  storage_url: string;
  storage_user: string;
  storage_key_sealed: Buffer;
  storage_key_hint: string;
  location_uuid: string;
  location_path: string;
  processing_config: string;
  version: number;
  changed_at: string;
}

interface TransferRow {
  organization_id: string;
  id: string;
  bag_id: string;
  bag_name: string;
  contents: "public" | "full";
  state: TransferState;
  waiting_for_person: boolean;
  asked_by: string;
  asked_at: string;
  attempts: number;
  tar_offset: string;
  zip_bytes: string;
  entries: number;
  send_tried_at: string | null;
  sent_at: string | null;
  transfer_uuid: string | null;
  aip_uuid: string | null;
  stored_at: string | null;
  dip_uuid: string | null;
  dip_until: string | null;
  linked_files: number | null;
  sent_files: number | null;
  finished_at: string | null;
  failure: string | null;
  lease_token: string | null;
  own_folder: boolean;
}

const TRANSFER_COLUMNS = sql`organization_id::text, id::text, bag_id::text, bag_name, contents,
  state, waiting_for_person, asked_by, ${AT.asked_at}, attempts, tar_offset::text,
  zip_bytes::text, entries, ${AT.send_tried_at}, ${AT.sent_at}, transfer_uuid::text,
  aip_uuid::text, ${AT.stored_at}, dip_uuid::text, ${AT.dip_until}, linked_files,
  sent_files, ${AT.finished_at}, failure, lease_token::text, own_folder`;

function transferOf(row: TransferRow): Transfer {
  return Object.freeze({
    organizationId: row.organization_id as OrganizationId,
    id: row.id,
    bagId: row.bag_id,
    bagName: row.bag_name,
    contents: row.contents,
    state: row.state,
    waitingForPerson: row.waiting_for_person,
    askedBy: row.asked_by,
    askedAt: row.asked_at,
    attempts: row.attempts,
    tarOffset: Number(row.tar_offset),
    zipBytes: Number(row.zip_bytes),
    entries: row.entries,
    sendTriedAt: row.send_tried_at,
    sentAt: row.sent_at,
    transferUuid: row.transfer_uuid,
    aipUuid: row.aip_uuid,
    storedAt: row.stored_at,
    dipUuid: row.dip_uuid,
    dipUntil: row.dip_until,
    linkedFiles: row.linked_files,
    sentFiles: row.sent_files,
    finishedAt: row.finished_at,
    failure: row.failure,
    leaseToken: row.lease_token,
    ownFolder: row.own_folder,
  });
}

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const NEVER_SAVED: ArchivematicaSettings = Object.freeze({
  enabled: false,
  dashboardUrl: "",
  dashboardUser: "",
  dashboardKeyHint: "",
  storageUrl: "",
  storageUser: "",
  storageKeyHint: "",
  locationUuid: "",
  locationPath: "",
  processingConfig: "automated",
  version: 0,
  changedAt: null,
});

async function settingsRow(
  q: Queryable,
  organizationId: OrganizationId,
): Promise<SettingsRow | undefined> {
  org(organizationId);
  const rows = await q.rows<SettingsRow>(sql`
    SELECT enabled, dashboard_url, dashboard_user, dashboard_key_sealed, dashboard_key_hint,
      storage_url, storage_user, storage_key_sealed, storage_key_hint, location_uuid::text,
      location_path, processing_config, version, ${AT.changed_at}
    FROM public.archivematica_settings WHERE organization_id = ${organizationId}::uuid`);
  return rows[0];
}

function settingsOf(row: SettingsRow): ArchivematicaSettings {
  return Object.freeze({
    enabled: row.enabled,
    dashboardUrl: row.dashboard_url,
    dashboardUser: row.dashboard_user,
    dashboardKeyHint: row.dashboard_key_hint,
    storageUrl: row.storage_url,
    storageUser: row.storage_user,
    storageKeyHint: row.storage_key_hint,
    locationUuid: row.location_uuid,
    locationPath: row.location_path,
    processingConfig: row.processing_config,
    version: row.version,
    changedAt: row.changed_at,
  });
}

/** The organization's settings, never a key: off and empty until saved. */
export async function readArchivematicaSettings(
  q: Queryable,
  organizationId: OrganizationId,
): Promise<ArchivematicaSettings> {
  const row = await settingsRow(q, organizationId);
  return row === undefined ? NEVER_SAVED : settingsOf(row);
}

/** The settings with the sealed keys, for the pass; `undefined` when never saved. */
export async function readArchivematicaConnection(
  q: Queryable,
  organizationId: OrganizationId,
): Promise<ArchivematicaConnection | undefined> {
  const row = await settingsRow(q, organizationId);
  if (row === undefined) return undefined;
  return Object.freeze({
    ...settingsOf(row),
    dashboardKeySealed: Buffer.from(row.dashboard_key_sealed),
    storageKeySealed: Buffer.from(row.storage_key_sealed),
  });
}

/**
 * Saves the settings when `version` is the one saved now (0: never saved);
 * `"conflict"` otherwise, `"key_required"` when a key is left out the
 * first time. Logs `settings_changed`.
 */
export async function writeArchivematicaSettings(
  q: Queryable,
  organizationId: OrganizationId,
  input: ArchivematicaSettingsInput,
  version: number,
  actor: string,
): Promise<ArchivematicaSettings | "conflict" | "key_required"> {
  const now = await readArchivematicaSettings(q, organizationId);
  if (now.version !== version) return "conflict";
  let changed: number;
  if (version === 0) {
    if (input.dashboardKey === null || input.storageKey === null) return "key_required";
    changed = await q.execute(sql`
      INSERT INTO public.archivematica_settings (organization_id, enabled, dashboard_url,
        dashboard_user, dashboard_key_sealed, dashboard_key_hint, storage_url, storage_user,
        storage_key_sealed, storage_key_hint, location_uuid, location_path, processing_config,
        version, changed_by)
      VALUES (${organizationId}::uuid, ${input.enabled}, ${input.dashboardUrl},
        ${input.dashboardUser}, ${input.dashboardKey.sealed}, ${input.dashboardKey.hint},
        ${input.storageUrl}, ${input.storageUser}, ${input.storageKey.sealed},
        ${input.storageKey.hint}, ${input.locationUuid}::uuid, ${input.locationPath},
        ${input.processingConfig}, 1, ${actor})
      ON CONFLICT (organization_id) DO NOTHING`);
  } else {
    const dk = input.dashboardKey;
    const sk = input.storageKey;
    changed = await q.execute(sql`
      UPDATE public.archivematica_settings
      SET enabled = ${input.enabled}, dashboard_url = ${input.dashboardUrl},
          dashboard_user = ${input.dashboardUser},
          dashboard_key_sealed = coalesce(${dk?.sealed ?? null}::bytea, dashboard_key_sealed),
          dashboard_key_hint = coalesce(${dk?.hint ?? null}::text, dashboard_key_hint),
          storage_url = ${input.storageUrl}, storage_user = ${input.storageUser},
          storage_key_sealed = coalesce(${sk?.sealed ?? null}::bytea, storage_key_sealed),
          storage_key_hint = coalesce(${sk?.hint ?? null}::text, storage_key_hint),
          location_uuid = ${input.locationUuid}::uuid, location_path = ${input.locationPath},
          processing_config = ${input.processingConfig}, version = version + 1,
          changed_by = ${actor}, changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND version = ${version}`);
  }
  if (changed !== 1) return "conflict";
  await insertArchivematicaEvent(q, organizationId, null, "settings_changed", actor);
  return readArchivematicaSettings(q, organizationId);
}

export type ArchivematicaEventKind =
  "settings_changed" | "asked" | "sent" | "stored" | "linked" | "dip_found" | "failed";

export async function insertArchivematicaEvent(
  q: Queryable,
  organizationId: OrganizationId,
  transferId: string | null,
  kind: ArchivematicaEventKind,
  actor: string,
  detail: string | null = null,
): Promise<void> {
  await q.execute(sql`
    INSERT INTO public.archivematica_events (organization_id, id, transfer_id, kind, detail, actor)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${transferId}::uuid, ${kind}, ${detail},
      ${actor})`);
}

/**
 * Asks for a bag to be sent; `"busy"` while the organization has a
 * transfer unfinished (one at a time). The caller checks the bag.
 */
export async function askForTransfer(
  q: Queryable,
  request: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly bagId: string;
    readonly bagName: string;
    readonly contents: "public" | "full";
    readonly askedBy: string;
    /** Its file goes in the organization's own transfer folder (S-540). */
    readonly ownFolder?: boolean;
  },
): Promise<Transfer | "busy"> {
  org(request.organizationId);
  const rows = await q.rows<TransferRow>(sql`
    INSERT INTO public.archivematica_transfers
      (organization_id, id, bag_id, bag_name, contents, asked_by, own_folder)
    VALUES (${request.organizationId}::uuid, ${request.id}::uuid, ${request.bagId}::uuid,
      ${request.bagName}, ${request.contents}, ${request.askedBy},
      ${request.ownFolder === true}::boolean)
    ON CONFLICT (organization_id) WHERE state NOT IN ('done', 'failed') DO NOTHING
    RETURNING ${TRANSFER_COLUMNS}`);
  const row = rows[0];
  if (row === undefined) return "busy";
  await insertArchivematicaEvent(q, request.organizationId, request.id, "asked", request.askedBy);
  return transferOf(row);
}

/** The organization's transfers, newest first. */
export async function listTransfers(
  q: Queryable,
  organizationId: OrganizationId,
  limit = 50,
): Promise<readonly Transfer[]> {
  org(organizationId);
  const rows = await q.rows<TransferRow>(sql`
    SELECT ${TRANSFER_COLUMNS} FROM public.archivematica_transfers
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY asked_at DESC, id LIMIT ${Math.max(1, Math.min(200, limit))}`);
  return Object.freeze(rows.map(transferOf));
}

/** A bag Archivematica was sent before, or may have been (S-540). */
export interface EarlierSend {
  readonly bagId: string;
  readonly sentAt: string;
  /** `done`: it holds the bag as `aipUuid`; `failed`: it may hold it (its dashboard says). */
  readonly state: "done" | "failed";
  readonly aipUuid: string | null;
}

/**
 * The organization's bags whose last finished transfer reached
 * Archivematica, or may have (a send with no answer), newest first: sending
 * one again makes a second package there. One bag's with `bagId`.
 */
export async function earlierSends(
  q: Queryable,
  organizationId: OrganizationId,
  bagId?: string,
): Promise<readonly EarlierSend[]> {
  org(organizationId);
  if (bagId !== undefined && !V4.test(bagId)) return Object.freeze([]);
  const rows = await q.rows<{
    bag_id: string;
    sent_at: string;
    state: "done" | "failed";
    aip_uuid: string | null;
  }>(sql`
    SELECT b.bag_id::text, b.state, b.aip_uuid::text,
           to_char(b.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS sent_at
    FROM (
      SELECT DISTINCT ON (t.bag_id) t.bag_id, t.state, t.aip_uuid,
             coalesce(t.sent_at, t.send_tried_at, t.asked_at) AS at
      FROM public.archivematica_transfers t
      WHERE t.organization_id = ${organizationId}::uuid AND t.state IN ('done', 'failed')
        AND (t.transfer_uuid IS NOT NULL OR t.failure = 'send_unknown')
        AND (${bagId ?? null}::uuid IS NULL OR t.bag_id = ${bagId ?? null}::uuid)
      ORDER BY t.bag_id, (t.state = 'done') DESC, t.asked_at DESC
    ) b
    ORDER BY b.at DESC, b.bag_id LIMIT 500`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        bagId: r.bag_id,
        sentAt: r.sent_at,
        state: r.state,
        aipUuid: r.aip_uuid,
      }),
    ),
  );
}

/** Every organization of the server with Archivematica on (S-540): who shares a transfer folder. */
export async function organizationsWithArchivematica(
  q: Queryable,
): Promise<readonly OrganizationId[]> {
  const rows = await q.rows<{ id: string }>(sql`
    SELECT organization_id::text AS id FROM public.archivematica_settings
    WHERE enabled ORDER BY organization_id`);
  return Object.freeze(rows.map((r) => r.id as OrganizationId));
}

export async function readTransfer(
  q: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<Transfer | undefined> {
  org(organizationId);
  if (!V4.test(id)) return undefined;
  const rows = await q.rows<TransferRow>(sql`
    SELECT ${TRANSFER_COLUMNS} FROM public.archivematica_transfers
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
  const row = rows[0];
  return row === undefined ? undefined : transferOf(row);
}

/** What the pass looks at: due, not held by another run. */
const DUE = sql`(t.state NOT IN ('done', 'failed')
    OR (t.state = 'done' AND t.dip_uuid IS NULL AND t.dip_until IS NOT NULL
        AND t.dip_until > clock_timestamp()))
  AND t.next_at <= clock_timestamp()
  AND (t.lease_until IS NULL OR t.lease_until < clock_timestamp())`;

/**
 * Finished transfers whose file can go: done (the AIP is stored), failed
 * before any send was tried, or failed more than 14 days ago after one.
 */
const FILE_TO_REMOVE = sql`t.state IN ('done', 'failed') AND t.file_removed_at IS NULL
  AND (t.state = 'done' OR t.send_tried_at IS NULL
       OR t.finished_at < clock_timestamp() - interval '14 days')`;

/** Transfers whose file the pass deletes now (a few at a time). */
export async function transferFilesToRemove(
  q: Queryable,
  limit = 20,
): Promise<
  readonly { organizationId: OrganizationId; id: string; bagName: string; ownFolder: boolean }[]
> {
  const rows = await q.rows<{
    organization_id: string;
    id: string;
    bag_name: string;
    own_folder: boolean;
  }>(sql`
    SELECT organization_id::text, id::text, bag_name, own_folder FROM public.archivematica_transfers t
    WHERE ${FILE_TO_REMOVE} ORDER BY t.finished_at LIMIT ${Math.max(1, Math.min(100, limit))}`);
  return rows.map((r) => ({
    organizationId: r.organization_id as OrganizationId,
    id: r.id,
    bagName: r.bag_name,
    ownFolder: r.own_folder,
  }));
}

/** The transfer's file was deleted from the transfer folder. */
export async function markTransferFileRemoved(
  q: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<void> {
  await q.execute(sql`
    UPDATE public.archivematica_transfers SET file_removed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND file_removed_at IS NULL AND state IN ('done', 'failed')`);
}

/** Whether the pass has anything to do (most runs: no), without touching any file. */
export async function transferWorkWaiting(db: Queryable): Promise<boolean> {
  const rows = await db.rows<{ waiting: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.archivematica_transfers t WHERE ${DUE})
        OR EXISTS (SELECT 1 FROM public.archivematica_transfers t WHERE ${FILE_TO_REMOVE})
      AS waiting`);
  return rows[0]?.waiting === true;
}

/**
 * Takes up the due transfer looked at longest ago, for
 * `TRANSFER_LEASE_SECONDS`, with a new token, counting the attempt;
 * `undefined` when there is none. `skip` leaves out ones this pass has
 * already had.
 */
export async function claimTransfer(
  db: Database,
  skip: readonly string[] = [],
): Promise<Transfer | undefined> {
  const skipped = skip.filter((id) => V4.test(id));
  return db.transaction(async (tx) => {
    const rows = await tx.rows<TransferRow>(sql`
      UPDATE public.archivematica_transfers u
      SET lease_until = clock_timestamp() + make_interval(secs => ${TRANSFER_LEASE_SECONDS}),
          lease_token = gen_random_uuid(), claimed_at = clock_timestamp(),
          attempts = u.attempts + 1
      FROM (
        SELECT organization_id AS o, id AS i FROM public.archivematica_transfers t
        WHERE ${DUE} AND NOT (t.id = ANY(${skipped}::uuid[]))
        ORDER BY t.next_at, t.claimed_at NULLS FIRST, t.id
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      ) AS next
      WHERE u.organization_id = next.o AND u.id = next.i
      RETURNING ${TRANSFER_COLUMNS}`);
    const row = rows[0];
    return row === undefined ? undefined : transferOf(row);
  });
}

/** The row, if this run (its token) still holds it. */
const HELD = (t: Transfer) =>
  sql`organization_id = ${t.organizationId}::uuid AND id = ${t.id}::uuid
    AND lease_token = ${t.leaseToken}::uuid AND lease_until >= clock_timestamp()`;

/** Holds the transfer for another lease; false when this run no longer holds it. */
export async function renewTransferLease(q: Queryable, t: Transfer): Promise<boolean> {
  const n = await q.execute(sql`
    UPDATE public.archivematica_transfers
    SET lease_until = clock_timestamp() + make_interval(secs => ${TRANSFER_LEASE_SECONDS})
    WHERE ${HELD(t)}`);
  return n === 1;
}

/**
 * Lets it go until `afterSeconds` from now; `progressed` (a step was
 * committed, or Archivematica answered) starts the attempts again.
 */
export async function releaseTransfer(
  q: Queryable,
  t: Transfer,
  afterSeconds: number,
  progressed: boolean,
): Promise<void> {
  await q.execute(sql`
    UPDATE public.archivematica_transfers
    SET lease_until = NULL, lease_token = NULL,
        next_at = clock_timestamp() + make_interval(secs => ${Math.max(0, afterSeconds)}),
        attempts = CASE WHEN ${progressed} THEN 0 ELSE attempts END
    WHERE organization_id = ${t.organizationId}::uuid AND id = ${t.id}::uuid
      AND lease_token = ${t.leaseToken}::uuid`);
}

/**
 * Commits a step of the transfer file: its entries, and how far the tar
 * was read and the file written. False when this run no longer holds it.
 */
export async function commitTransferStep(
  db: Database,
  t: Transfer,
  step: {
    readonly tarOffset: number;
    readonly zipBytes: number;
    readonly files: readonly TransferFileRow[];
  },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const n = await tx.execute(sql`
      UPDATE public.archivematica_transfers
      SET tar_offset = ${step.tarOffset}, zip_bytes = ${step.zipBytes},
          entries = entries + ${step.files.length}, attempts = 0
      WHERE ${HELD(t)} AND state = 'copying'`);
    if (n !== 1) return false;
    for (const f of step.files) {
      await tx.execute(sql`
        INSERT INTO public.archivematica_transfer_files (organization_id, transfer_id, position,
          name, local_offset, byte_size, crc32, payload_path, record_id, sha256)
        VALUES (${t.organizationId}::uuid, ${t.id}::uuid, ${f.position}, ${f.name}, ${f.offset},
          ${f.size}, ${f.crc32}, ${f.payload?.path ?? null}, ${f.payload?.recordId ?? null}::uuid,
          ${f.payload?.sha256 ?? null})`);
    }
    return true;
  });
}

/** A page of the transfer file's entries, in order, after `position`. */
export async function transferFilePage(
  q: Queryable,
  t: Transfer,
  after: number,
  limit = TRANSFER_FILE_PAGE,
): Promise<readonly TransferFileRow[]> {
  const rows = await q.rows<{
    position: number;
    name: string;
    local_offset: string;
    byte_size: string;
    crc32: string;
    payload_path: string | null;
    record_id: string | null;
    sha256: string | null;
  }>(sql`
    SELECT position, name, local_offset::text, byte_size::text, crc32::text, payload_path,
      record_id::text, sha256
    FROM public.archivematica_transfer_files
    WHERE organization_id = ${t.organizationId}::uuid AND transfer_id = ${t.id}::uuid
      AND position > ${after}
    ORDER BY position LIMIT ${Math.max(1, Math.min(TRANSFER_FILE_PAGE, limit))}`);
  return rows.map((r) =>
    Object.freeze({
      position: r.position,
      name: r.name,
      offset: Number(r.local_offset),
      size: Number(r.byte_size),
      crc32: Number(r.crc32),
      payload:
        r.payload_path === null || r.record_id === null || r.sha256 === null
          ? null
          : { path: r.payload_path, recordId: r.record_id as RecordId, sha256: r.sha256 },
    }),
  );
}

/** The payload files sent (records' files), for linking. */
export async function sentPayloadFiles(
  q: Queryable,
  t: Transfer,
): Promise<readonly { path: string; recordId: RecordId; sha256: string }[]> {
  const rows = await q.rows<{ payload_path: string; record_id: string; sha256: string }>(sql`
    SELECT payload_path, record_id::text, sha256 FROM public.archivematica_transfer_files
    WHERE organization_id = ${t.organizationId}::uuid AND transfer_id = ${t.id}::uuid
      AND payload_path IS NOT NULL
    ORDER BY position`);
  return rows.map((r) => ({
    path: r.payload_path,
    recordId: r.record_id as RecordId,
    sha256: r.sha256,
  }));
}

/** The transfer file is finished: it is sent next. */
export async function finishTransferFile(
  q: Queryable,
  t: Transfer,
  zipBytes: number,
  sentFiles: number,
): Promise<boolean> {
  const n = await q.execute(sql`
    UPDATE public.archivematica_transfers
    SET state = 'sending', zip_bytes = ${zipBytes}, sent_files = ${sentFiles}, attempts = 0
    WHERE ${HELD(t)} AND state = 'copying'`);
  return n === 1;
}

/** Marks the send as tried, before the request: a run that finds it set never sends again. */
export async function markSendTried(q: Queryable, t: Transfer): Promise<boolean> {
  const n = await q.execute(sql`
    UPDATE public.archivematica_transfers SET send_tried_at = clock_timestamp()
    WHERE ${HELD(t)} AND state = 'sending' AND send_tried_at IS NULL`);
  return n === 1;
}

/** The send never reached Archivematica (no connection was made): it may be tried again. */
export async function clearSendTried(q: Queryable, t: Transfer): Promise<void> {
  await q.execute(sql`
    UPDATE public.archivematica_transfers SET send_tried_at = NULL
    WHERE ${HELD(t)} AND state = 'sending'`);
}

/** Archivematica took the transfer: its UUID. Logs `sent`. */
export async function markSent(q: Queryable, t: Transfer, transferUuid: string): Promise<boolean> {
  const n = await q.execute(sql`
    UPDATE public.archivematica_transfers
    SET state = 'transferring', transfer_uuid = ${transferUuid}::uuid, sent_at = clock_timestamp(),
        attempts = 0
    WHERE ${HELD(t)} AND state = 'sending'`);
  if (n === 1)
    await insertArchivematicaEvent(q, t.organizationId, t.id, "sent", "system:archivematica");
  return n === 1;
}

/** Whether Archivematica waits for a person's choice on its dashboard. */
export async function markWaitingForPerson(
  q: Queryable,
  t: Transfer,
  waiting: boolean,
): Promise<void> {
  await q.execute(sql`
    UPDATE public.archivematica_transfers SET waiting_for_person = ${waiting} WHERE ${HELD(t)}`);
}

/** The transfer became a SIP: its UUID (the AIP's to be). */
export async function markIngesting(q: Queryable, t: Transfer, aipUuid: string): Promise<boolean> {
  const n = await q.execute(sql`
    UPDATE public.archivematica_transfers
    SET state = 'ingesting', aip_uuid = ${aipUuid}::uuid, waiting_for_person = false, attempts = 0
    WHERE ${HELD(t)} AND state = 'transferring'`);
  return n === 1;
}

/** The ingest finished: the AIP is looked for in the Storage Service next. Logs `stored`. */
export async function markLinking(q: Queryable, t: Transfer): Promise<boolean> {
  const n = await q.execute(sql`
    UPDATE public.archivematica_transfers
    SET state = 'linking', stored_at = clock_timestamp(), waiting_for_person = false, attempts = 0
    WHERE ${HELD(t)} AND state = 'ingesting'`);
  if (n === 1) {
    await insertArchivematicaEvent(q, t.organizationId, t.id, "stored", "system:archivematica");
  }
  return n === 1;
}

/**
 * The AIP's files are linked: the links written, the transfer done, its
 * file list let go of, and the DIP looked for until `dipDays` from now
 * when none is known yet. Logs `linked`.
 */
export async function finishLinked(
  db: Database,
  t: Transfer,
  links: readonly { recordId: RecordId; sha256: string; fileUuid: string }[],
  dipUuid: string | null,
  dipDays: number,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const n = await tx.execute(sql`
      UPDATE public.archivematica_transfers
      SET state = 'done', finished_at = clock_timestamp(),
          linked_files = ${new Set(links.map((l) => `${l.recordId}:${l.sha256}`)).size},
          dip_uuid = ${dipUuid}::uuid,
          dip_until = CASE WHEN ${dipUuid}::uuid IS NULL
                           THEN clock_timestamp() + make_interval(days => ${dipDays}) END,
          attempts = 0
      WHERE ${HELD(t)} AND state = 'linking'`);
    if (n !== 1) return false;
    for (const l of links) {
      await tx.execute(sql`
        INSERT INTO public.archivematica_links (organization_id, record_id, sha256, aip_uuid,
          file_uuid, dip_uuid, transfer_id)
        VALUES (${t.organizationId}::uuid, ${l.recordId}::uuid, ${l.sha256}, ${t.aipUuid}::uuid,
          ${l.fileUuid}::uuid, ${dipUuid}::uuid, ${t.id}::uuid)
        ON CONFLICT (organization_id, record_id, sha256, aip_uuid)
        DO UPDATE SET file_uuid = EXCLUDED.file_uuid, dip_uuid = EXCLUDED.dip_uuid,
          transfer_id = EXCLUDED.transfer_id, linked_at = clock_timestamp()`);
    }
    await tx.execute(sql`
      DELETE FROM public.archivematica_transfer_files
      WHERE organization_id = ${t.organizationId}::uuid AND transfer_id = ${t.id}::uuid`);
    await insertArchivematicaEvent(tx, t.organizationId, t.id, "linked", "system:archivematica");
    if (dipUuid !== null) {
      await insertArchivematicaEvent(
        tx,
        t.organizationId,
        t.id,
        "dip_found",
        "system:archivematica",
      );
    }
    return true;
  });
}

/** The DIP was found after the links: it is written on the transfer and its links. */
export async function setTransferDip(db: Database, t: Transfer, dipUuid: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const n = await tx.execute(sql`
      UPDATE public.archivematica_transfers
      SET dip_uuid = ${dipUuid}::uuid, dip_until = NULL
      WHERE ${HELD(t)} AND state = 'done' AND dip_uuid IS NULL`);
    if (n !== 1) return false;
    await tx.execute(sql`
      UPDATE public.archivematica_links SET dip_uuid = ${dipUuid}::uuid
      WHERE organization_id = ${t.organizationId}::uuid AND transfer_id = ${t.id}::uuid`);
    await insertArchivematicaEvent(tx, t.organizationId, t.id, "dip_found", "system:archivematica");
    return true;
  });
}

/** No DIP is looked for any longer (its time ran out). */
export async function stopDipWatch(q: Queryable, t: Transfer): Promise<void> {
  await q.execute(sql`
    UPDATE public.archivematica_transfers SET dip_until = NULL
    WHERE ${HELD(t)} AND state = 'done'`);
}

/** Fails the transfer for a fixed reason; its file list is let go of. Logs `failed`. */
export async function failTransfer(db: Database, t: Transfer, code: string): Promise<boolean> {
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(code)) throw new TypeError("Not a failure code.");
  return db.transaction(async (tx) => {
    const n = await tx.execute(sql`
      UPDATE public.archivematica_transfers
      SET state = 'failed', failure = ${code}, finished_at = clock_timestamp(),
          waiting_for_person = false, lease_until = NULL, lease_token = NULL
      WHERE ${HELD(t)} AND state NOT IN ('done', 'failed')`);
    if (n !== 1) return false;
    await tx.execute(sql`
      DELETE FROM public.archivematica_transfer_files
      WHERE organization_id = ${t.organizationId}::uuid AND transfer_id = ${t.id}::uuid`);
    await insertArchivematicaEvent(
      tx,
      t.organizationId,
      t.id,
      "failed",
      "system:archivematica",
      code,
    );
    return true;
  });
}

/** The links of a record's file (by its content), newest first. */
export async function archivematicaLinksOf(
  q: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  sha256: string,
): Promise<readonly ArchivematicaLink[]> {
  org(organizationId);
  const rows = await q.rows<{
    aip_uuid: string;
    file_uuid: string;
    dip_uuid: string | null;
    linked_at: string;
  }>(sql`
    SELECT aip_uuid::text, file_uuid::text, dip_uuid::text, ${AT.linked_at}
    FROM public.archivematica_links
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
      AND sha256 = ${sha256}
    ORDER BY linked_at DESC LIMIT 20`);
  return rows.map((r) =>
    Object.freeze({
      aipUuid: r.aip_uuid,
      fileUuid: r.file_uuid,
      dipUuid: r.dip_uuid,
      linkedAt: r.linked_at,
    }),
  );
}

/** What an organization's sealed Archivematica key is bound to: it, and which of the two it is. */
export function archivematicaKeyContext(
  organizationId: string,
  which: "dashboard" | "storage",
): string {
  return `archivematica:${organizationId}:${which}`;
}
