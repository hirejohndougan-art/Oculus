/**
 * Imports kept for the host's background job (S-1468; migration 1452): put
 * there by a request whose process ends with its answer, done a part at a
 * time by the runner (api import-job-runner.ts). Nothing here decides who
 * may do what. Loaded through `@oculus/db/on-demand`, never at start-up.
 */
import type { OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** What only one import of can wait or run for an organization at a time. */
export type ImportJobWhat = "ead" | "newspaper" | "omeka";
export type ImportJobKind = "read" | "upload" | "import";
export type ImportJobState = "waiting" | "done" | "stopped" | "failed";

/** How long a part holds its job between two signs of life. */
export const IMPORT_CLAIM_MINUTES = 5;
/** How many parts in a row may get nowhere before the job is given up. */
export const IMPORT_JOB_TRIES = 3;

export interface StoredImportJob {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly what: ImportJobWhat;
  readonly kind: ImportJobKind;
  readonly siteId: string | null;
  readonly actor: string;
  readonly sessionId: string | null;
  readonly input: Readonly<Record<string, unknown>>;
  readonly state: ImportJobState;
  readonly stopping: boolean;
  readonly done: number;
  readonly total: number;
  /** What the next part goes on from. */
  readonly progress: Readonly<Record<string, unknown>>;
  readonly code: string | null;
  readonly result: unknown;
  readonly tries: number;
  /** A part is at work now. */
  readonly working: boolean;
  readonly createdAt: string;
  readonly finishedAt: string | null;
}

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
const COLUMNS = sql`j.id::text AS id, j.organization_id::text AS "organizationId", j.what, j.kind,
  j.site_id::text AS "siteId", j.actor, j.session_id::text AS "sessionId", j.input, j.state,
  j.stopping, j.done, j.total, j.progress, j.code, j.result, j.tries,
  coalesce(j.claimed_until > clock_timestamp(), false) AS working,
  to_char(j.created_at AT TIME ZONE 'UTC', ${ISO}) AS "createdAt",
  to_char(j.finished_at AT TIME ZONE 'UTC', ${ISO}) AS "finishedAt"`;

type Row = {
  -readonly [K in keyof StoredImportJob]: StoredImportJob[K];
};

/** Keeps a new job; false when the organization has one of `what` waiting already. */
export async function insertImportJob(
  db: Queryable,
  job: Pick<
    StoredImportJob,
    "id" | "organizationId" | "what" | "kind" | "siteId" | "actor" | "sessionId" | "input"
  > & { readonly content?: Uint8Array | undefined; readonly sealed?: Uint8Array | undefined },
): Promise<boolean> {
  await db.execute(sql`
    DELETE FROM public.import_jobs
    WHERE organization_id = ${job.organizationId}::uuid
      AND finished_at < clock_timestamp() - interval '30 days'`);
  const n = await db.execute(sql`
    INSERT INTO public.import_jobs
      (organization_id, id, what, kind, site_id, actor, session_id, input, content, sealed)
    VALUES (${job.organizationId}::uuid, ${job.id}::uuid, ${job.what}, ${job.kind},
      ${job.siteId}::uuid, ${job.actor}, ${job.sessionId}::uuid,
      ${JSON.stringify(job.input)}::jsonb, ${job.content ?? null}::bytea,
      ${job.sealed ?? null}::bytea)
    ON CONFLICT (organization_id, what) WHERE finished_at IS NULL DO NOTHING`);
  return n > 0;
}

/** The organization's newest job of `what`, waiting or ended. */
export async function newestImportJob(
  db: Queryable,
  organizationId: OrganizationId,
  what: ImportJobWhat,
): Promise<StoredImportJob | undefined> {
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.import_jobs j
    WHERE j.organization_id = ${organizationId}::uuid AND j.what = ${what}
    ORDER BY j.created_at DESC, j.id LIMIT 1`);
  return row;
}

/** One person's jobs of `what`, waiting or ended within the hour, newest first. */
export async function importJobsOf(
  db: Queryable,
  organizationId: OrganizationId,
  what: ImportJobWhat,
  actor: string,
): Promise<readonly StoredImportJob[]> {
  return db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.import_jobs j
    WHERE j.organization_id = ${organizationId}::uuid AND j.what = ${what} AND j.actor = ${actor}
      AND (j.finished_at IS NULL OR j.finished_at > clock_timestamp() - interval '1 hour')
    ORDER BY j.created_at DESC, j.id LIMIT 50`);
}

/**
 * Asks a waiting job to stop: at once when none of it was done, else the
 * background job ends it at its next look. False when it isn't waiting.
 */
export async function stopImportJob(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<boolean> {
  const n = await db.execute(sql`
    UPDATE public.import_jobs
    SET stopping = true,
        state = CASE WHEN started_at IS NULL THEN 'stopped' ELSE state END,
        finished_at = CASE WHEN started_at IS NULL THEN clock_timestamp() END,
        content = CASE WHEN started_at IS NULL THEN NULL ELSE content END,
        sealed = CASE WHEN started_at IS NULL THEN NULL ELSE sealed END
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid AND finished_at IS NULL`);
  return n > 0;
}

/** Takes the job whose turn it is for one part; undefined when none waits. */
export async function claimImportJob(
  db: Queryable,
  claim: string,
): Promise<StoredImportJob | undefined> {
  const [row] = await db.rows<Row>(sql`
    UPDATE public.import_jobs AS j
    SET claim = ${claim}::uuid,
        claimed_until = clock_timestamp() + make_interval(mins => ${IMPORT_CLAIM_MINUTES}::integer),
        turn_at = clock_timestamp(), tries = tries + 1,
        started_at = coalesce(started_at, clock_timestamp())
    WHERE (j.organization_id, j.id) = (
      SELECT w.organization_id, w.id FROM public.import_jobs w
      WHERE w.finished_at IS NULL
        AND (w.claimed_until IS NULL OR w.claimed_until <= clock_timestamp())
      ORDER BY w.turn_at, w.id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING ${COLUMNS}`);
  return row;
}

/** A finding aid's file and a sealed key, for the part at work only. */
export async function importJobSecrets(
  db: Queryable,
  job: Pick<StoredImportJob, "organizationId" | "id">,
  claim: string,
): Promise<
  { readonly content: Uint8Array | null; readonly sealed: Uint8Array | null } | undefined
> {
  const [row] = await db.rows<{ content: Uint8Array | null; sealed: Uint8Array | null }>(sql`
    SELECT content, sealed FROM public.import_jobs
    WHERE organization_id = ${job.organizationId}::uuid AND id = ${job.id}::uuid
      AND claim = ${claim}::uuid`);
  return row;
}

export interface ImportJobNote {
  readonly done: number;
  readonly total: number;
  /** Left out: as it was. */
  readonly progress?: Readonly<Record<string, unknown>> | undefined;
}

/**
 * The part at work says how far it is and holds its job on, or, with `rest`,
 * lets it go for the next part. `advanced`: something was done, so the parts
 * that got nowhere count from here. Undefined when the job isn't this part's
 * any more; else whether it was asked to stop.
 */
export async function noteImportJob(
  db: Queryable,
  job: Pick<StoredImportJob, "organizationId" | "id">,
  claim: string,
  note: ImportJobNote,
  options: { readonly rest?: boolean; readonly advanced?: boolean } = {},
): Promise<{ readonly stopping: boolean } | undefined> {
  const rest = options.rest === true;
  const [row] = await db.rows<{ stopping: boolean }>(sql`
    UPDATE public.import_jobs
    SET done = ${note.done}::integer, total = ${note.total}::integer,
        progress = coalesce(${note.progress === undefined ? null : JSON.stringify(note.progress)}::jsonb,
          progress),
        tries = CASE WHEN ${options.advanced === true}::boolean THEN 0 ELSE tries END,
        claim = CASE WHEN ${rest}::boolean THEN NULL ELSE claim END,
        claimed_until = CASE WHEN ${rest}::boolean THEN NULL ELSE
          clock_timestamp() + make_interval(mins => ${IMPORT_CLAIM_MINUTES}::integer) END
    WHERE organization_id = ${job.organizationId}::uuid AND id = ${job.id}::uuid
      AND claim = ${claim}::uuid AND finished_at IS NULL
    RETURNING stopping`);
  return row;
}

/** Ends the job, its file and key gone. False when it isn't this part's any more. */
export async function endImportJob(
  db: Queryable,
  job: Pick<StoredImportJob, "organizationId" | "id">,
  claim: string,
  end: {
    readonly state: Exclude<ImportJobState, "waiting">;
    readonly code: string | null;
    readonly result?: unknown;
  },
): Promise<boolean> {
  const n = await db.execute(sql`
    UPDATE public.import_jobs
    SET state = ${end.state}, code = ${end.code},
        result = ${end.result === undefined ? null : JSON.stringify(end.result)}::jsonb,
        finished_at = clock_timestamp(), claim = NULL, claimed_until = NULL,
        content = NULL, sealed = NULL
    WHERE organization_id = ${job.organizationId}::uuid AND id = ${job.id}::uuid
      AND claim = ${claim}::uuid AND finished_at IS NULL`);
  return n > 0;
}
