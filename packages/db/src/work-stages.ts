/**
 * Custom working stages (T-193, D-470): the rows of `0549_work_stages.sql`.
 * Core checks a stage set and plans a move (work-stages.ts); who may change
 * a set or move a record is the service's (work-stages.ts there). Loaded on
 * demand.
 *
 * STAFF ONLY: titles of unpublished records, and who moved them.
 */
import { randomUUID } from "node:crypto";
import { isOrganizationId, type OrganizationId, type SiteId, type UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

export interface StoredStageSet {
  readonly id: string;
  readonly kind: string;
  readonly recordType: string | null;
  readonly definition: unknown;
  readonly version: number;
  readonly updatedAt: string;
}

interface SetRow {
  id: string;
  kind: string;
  record_type: string | null;
  definition: unknown;
  version: number;
  updated_at: string;
}

const SET_COLUMNS = sql`id::text, kind, record_type, definition, version,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

function storedSet(row: SetRow): StoredStageSet {
  return Object.freeze({
    id: row.id,
    kind: row.kind,
    recordType: row.record_type,
    definition: row.definition,
    version: row.version,
    updatedAt: row.updated_at,
  });
}

/** Every stage set of the organization (at most `MAX_STAGE_SETS`), by kind and type. */
export async function listStageSets(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly StoredStageSet[]> {
  org(organizationId);
  const rows = await db.rows<SetRow>(sql`
    SELECT ${SET_COLUMNS} FROM public.stage_sets
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY kind, record_type NULLS FIRST, id
    LIMIT 200`);
  return Object.freeze(rows.map(storedSet));
}

/** One stage set, locked FOR UPDATE when asked. */
export async function readStageSet(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredStageSet | undefined> {
  org(organizationId);
  if (!UUID.test(id)) return undefined;
  const [row] = await db.rows<SetRow>(
    options.lock === true
      ? sql`SELECT ${SET_COLUMNS} FROM public.stage_sets
            WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`
      : sql`SELECT ${SET_COLUMNS} FROM public.stage_sets
            WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`,
  );
  return row === undefined ? undefined : storedSet(row);
}

/** Saves a new set; undefined when its ID or its target is taken already. */
export async function insertStageSet(
  db: Queryable,
  set: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly kind: string;
    readonly recordType: string | null;
    readonly definition: unknown;
    readonly updatedBy: UserId | null;
  },
): Promise<StoredStageSet | undefined> {
  org(set.organizationId);
  const [row] = await db.rows<SetRow>(sql`
    INSERT INTO public.stage_sets
      (organization_id, id, kind, record_type, definition, version, updated_by)
    VALUES (${set.organizationId}::uuid, ${set.id}::uuid, ${set.kind}, ${set.recordType},
            ${JSON.stringify(set.definition)}::jsonb, 1, ${set.updatedBy}::uuid)
    ON CONFLICT DO NOTHING
    RETURNING ${SET_COLUMNS}`);
  return row === undefined ? undefined : storedSet(row);
}

/** Saves the next version of a set read at `version`; undefined when its target is taken. */
export async function updateStageSet(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  change: {
    readonly kind: string;
    readonly recordType: string | null;
    readonly definition: unknown;
    readonly version: number;
    readonly updatedBy: UserId | null;
  },
): Promise<StoredStageSet | undefined> {
  org(organizationId);
  const [clash] = await db.rows<{ id: string }>(sql`
    SELECT id::text FROM public.stage_sets
    WHERE organization_id = ${organizationId}::uuid AND id <> ${id}::uuid
      AND kind = ${change.kind} AND coalesce(record_type, '') = ${change.recordType ?? ""}`);
  if (clash !== undefined) return undefined;
  const [row] = await db.rows<SetRow>(sql`
    UPDATE public.stage_sets
    SET kind = ${change.kind}, record_type = ${change.recordType},
        definition = ${JSON.stringify(change.definition)}::jsonb,
        version = ${change.version + 1}::integer, updated_by = ${change.updatedBy}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND version = ${change.version}::integer
    RETURNING ${SET_COLUMNS}`);
  if (row === undefined) throw new Error("The stage set wasn't saved.");
  return storedSet(row);
}

export async function deleteStageSet(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<void> {
  org(organizationId);
  await db.execute(sql`
    DELETE FROM public.stage_sets
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
}

/**
 * How many records of the set are in each stage, on `sites` (`"all"`:
 * every site; records on no site count only then). Stages holding none are
 * left out.
 */
export async function stageCounts(
  db: Queryable,
  organizationId: OrganizationId,
  setId: string,
  sites: "all" | readonly SiteId[],
): Promise<ReadonlyMap<string, number>> {
  org(organizationId);
  if (!UUID.test(setId)) return new Map();
  const all = sites === "all";
  const rows = await db.rows<{ stage_key: string; n: number }>(sql`
    SELECT s.stage_key, count(*)::integer AS n
    FROM public.record_stages s
    JOIN public.records r ON r.organization_id = s.organization_id AND r.id = s.record_id
    WHERE s.organization_id = ${organizationId}::uuid AND s.stage_set_id = ${setId}::uuid
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
    GROUP BY s.stage_key`);
  return new Map(rows.map((r) => [r.stage_key, r.n]));
}

/** How many records are in each of the set's stages, anywhere (for refusing a removal). */
export async function recordsInStages(
  db: Queryable,
  organizationId: OrganizationId,
  setId: string,
  keys: readonly string[] | "any",
): Promise<number> {
  org(organizationId);
  const any = keys === "any";
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.record_stages
    WHERE organization_id = ${organizationId}::uuid AND stage_set_id = ${setId}::uuid
      AND (${any}::boolean OR stage_key = ANY(${any ? [] : [...keys]}::text[]))`);
  return row?.n ?? 0;
}

/** What a stage move reads about one record: its place, values, image and stage. */
export interface RecordStageFacts {
  readonly id: string;
  readonly kind: string;
  readonly recordType: string | null;
  readonly siteId: string | null;
  readonly title: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly hasImage: boolean;
  readonly stage: {
    readonly setId: string;
    readonly key: string;
    readonly enteredAt: string;
  } | null;
}

/**
 * The record and its stage, the stage row locked FOR UPDATE (and the
 * record's row FOR SHARE, so it isn't deleted under the move) unless `lock`
 * is false, for someone only looking (S-1972). `hasImage`:
 * the record is an image's digital asset holding an image file, or a
 * digital asset of it holds one.
 */
export async function recordStageFacts(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
  options: { readonly lock?: boolean } = {},
): Promise<RecordStageFacts | undefined> {
  org(organizationId);
  const lock = options.lock !== false;
  if (!UUID.test(recordId)) return undefined;
  const [row] = await db.rows<{
    id: string;
    kind: string;
    record_type_key: string | null;
    site_id: string | null;
    title: string;
    fields: Record<string, unknown>;
    has_image: boolean;
  }>(sql`
    SELECT r.id::text, r.kind, r.record_type_key, r.site_id::text, r.title, r.fields,
      EXISTS (
        SELECT 1 FROM public.stored_files f
        JOIN public.records a ON a.organization_id = f.organization_id AND a.id = f.record_id
        WHERE f.organization_id = r.organization_id
          AND (a.id = r.id OR a.represents_id = r.id)
          AND f.media_type LIKE 'image/%'
      ) AS has_image
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid
    ${lock ? sql`FOR SHARE OF r` : sql``}`);
  if (row === undefined) return undefined;
  const [stage] = await db.rows<{ stage_set_id: string; stage_key: string; entered_at: string }>(
    sql`SELECT stage_set_id::text, stage_key,
          to_char(entered_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS entered_at
        FROM public.record_stages
        WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
        ${lock ? sql`FOR UPDATE` : sql``}`,
  );
  return Object.freeze({
    id: row.id,
    kind: row.kind,
    recordType: row.record_type_key,
    siteId: row.site_id,
    title: row.title,
    fields: row.fields,
    hasImage: row.has_image,
    stage:
      stage === undefined
        ? null
        : Object.freeze({
            setId: stage.stage_set_id,
            key: stage.stage_key,
            enteredAt: stage.entered_at,
          }),
  });
}

/**
 * Moves a record into `to` of the set (`null`: out of every stage) and adds
 * the move to the change log, in the caller's transaction. The caller has
 * read the record's stage with `recordStageFacts` (which locked it) and
 * checked the move.
 */
export async function setRecordStage(
  db: Queryable,
  move: {
    readonly organizationId: OrganizationId;
    readonly recordId: string;
    readonly setId: string;
    readonly from: string | null;
    readonly to: string | null;
    readonly actorId: UserId;
    readonly note: string | null;
  },
): Promise<void> {
  org(move.organizationId);
  if (move.to === null) {
    await db.execute(sql`
      DELETE FROM public.record_stages
      WHERE organization_id = ${move.organizationId}::uuid AND record_id = ${move.recordId}::uuid`);
  } else {
    await db.execute(sql`
      INSERT INTO public.record_stages
        (organization_id, record_id, stage_set_id, stage_key, entered_by)
      VALUES (${move.organizationId}::uuid, ${move.recordId}::uuid, ${move.setId}::uuid,
              ${move.to}, ${move.actorId}::uuid)
      ON CONFLICT (organization_id, record_id) DO UPDATE
        SET stage_set_id = EXCLUDED.stage_set_id, stage_key = EXCLUDED.stage_key,
            entered_at = clock_timestamp(), entered_by = EXCLUDED.entered_by`);
  }
  await db.execute(sql`
    INSERT INTO public.record_stage_events
      (organization_id, id, record_id, stage_set_id, from_stage, to_stage, actor_id, note)
    VALUES (${move.organizationId}::uuid, ${randomUUID()}::uuid, ${move.recordId}::uuid,
            ${move.setId}::uuid, ${move.from}, ${move.to}, ${move.actorId}::uuid, ${move.note})`);
}

/** A record waiting in a stage. STAFF ONLY. */
export interface StageQueueEntry {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly workflowState: string;
  readonly stageKey: string;
  readonly enteredAt: string;
}

/**
 * The records in `keys` of the set on `sites`, longest waiting first, a
 * page at a time (`limit` + 1 read, so the caller knows of a next page).
 */
export async function stageQueue(
  db: Queryable,
  organizationId: OrganizationId,
  setId: string,
  keys: readonly string[],
  sites: "all" | readonly SiteId[],
  page: { readonly offset: number; readonly limit: number },
): Promise<readonly StageQueueEntry[]> {
  org(organizationId);
  if (!UUID.test(setId) || keys.length === 0) return Object.freeze([]);
  const all = sites === "all";
  const rows = await db.rows<{
    id: string;
    kind: string;
    title: string;
    workflow_state: string;
    stage_key: string;
    entered_at: string;
  }>(sql`
    SELECT r.id::text, r.kind, r.title, r.workflow_state, s.stage_key,
      to_char(s.entered_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS entered_at
    FROM public.record_stages s
    JOIN public.records r ON r.organization_id = s.organization_id AND r.id = s.record_id
    WHERE s.organization_id = ${organizationId}::uuid AND s.stage_set_id = ${setId}::uuid
      AND s.stage_key = ANY(${[...keys]}::text[])
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
    ORDER BY s.entered_at, r.id
    OFFSET ${page.offset}::integer LIMIT ${page.limit + 1}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        kind: r.kind,
        title: r.title,
        workflowState: r.workflow_state,
        stageKey: r.stage_key,
        enteredAt: r.entered_at,
      }),
    ),
  );
}

/** One move in a record's change log. */
export interface StageEvent {
  readonly occurredAt: string;
  readonly setId: string;
  readonly from: string | null;
  readonly to: string | null;
  readonly actorId: string | null;
  readonly actorName: string | null;
  readonly note: string | null;
}

/** The record's last `limit` stage moves, newest first. */
export async function recordStageHistory(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
  limit: number,
): Promise<readonly StageEvent[]> {
  org(organizationId);
  if (!UUID.test(recordId)) return Object.freeze([]);
  const rows = await db.rows<{
    occurred_at: string;
    stage_set_id: string;
    from_stage: string | null;
    to_stage: string | null;
    actor_id: string | null;
    actor_name: string | null;
    note: string | null;
  }>(sql`
    SELECT to_char(e.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS occurred_at,
      e.stage_set_id::text, e.from_stage, e.to_stage, e.actor_id::text,
      u.display_name AS actor_name, e.note
    FROM public.record_stage_events e
    LEFT JOIN public.users u ON u.id = e.actor_id
    WHERE e.organization_id = ${organizationId}::uuid AND e.record_id = ${recordId}::uuid
    ORDER BY e.occurred_at DESC, e.id DESC
    LIMIT ${limit}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        occurredAt: r.occurred_at,
        setId: r.stage_set_id,
        from: r.from_stage,
        to: r.to_stage,
        actorId: r.actor_id,
        actorName: r.actor_name,
        note: r.note,
      }),
    ),
  );
}
