/**
 * Public submissions: what visitors send through a site's forms (T-088h1,
 * D-173; migration 0239). Reads return the stored answers as they are; the
 * service checks them with core (`validateFormAnswers`) before writing and
 * again when reading. Staff only: nothing here is a public reader function.
 * Nothing here decides who may do what.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type FormAnswers,
  type FormKind,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0239's table (D-067 allow-list, roles.ts). */
export const PUBLIC_SUBMISSION_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made when a form is sent; only its status changes; never deleted here.
    public_submissions: Object.freeze(["INSERT", "UPDATE"]),
    // Spent form seals (S-399, D-400; migration 0434): added, never changed.
    spent_form_seals: Object.freeze(["INSERT"]),
  });

export const SUBMISSION_STATUSES = Object.freeze(["new", "read", "archived"] as const);
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export function isSubmissionStatus(value: unknown): value is SubmissionStatus {
  return typeof value === "string" && (SUBMISSION_STATUSES as readonly string[]).includes(value);
}

/** A submission as stored (its answers not yet checked again). */
export interface StoredSubmission {
  readonly id: string;
  readonly siteId: string;
  readonly pageId: string;
  readonly kind: string;
  readonly answers: unknown;
  readonly receivedAt: string;
  readonly status: string;
  readonly statusChangedBy: string | null;
  readonly statusChangedAt: string | null;
}

interface Row {
  id: string;
  site_id: string;
  page_id: string;
  kind: string;
  answers: unknown;
  received_at: string;
  status: string;
  status_changed_by: string | null;
  status_changed_at: string | null;
}

function stored(row: Row): StoredSubmission {
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    pageId: row.page_id,
    kind: row.kind,
    answers: row.answers,
    receivedAt: row.received_at,
    status: row.status,
    statusChangedBy: row.status_changed_by,
    statusChangedAt: row.status_changed_at,
  });
}

/**
 * Holds the site's submission lock until the transaction ends, so two
 * submissions never both pass the daily cap (`countRecentSubmissions`).
 */
export async function lockSiteSubmissions(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<void> {
  await db.rows(
    sql`SELECT pg_advisory_xact_lock(173, hashtext(${organizationId}::text || ' ' || ${siteId}::text))`,
  );
}

/** Which public form a seal was spent on (migration 0434). */
export type SealForm = "site_form" | "deed_form" | "item_message" | "transcription";

/** A seal's key as 0434 stores it: a site form's nonce, or the deed form's form key. */
export function isSealKey(value: unknown): value is string {
  return typeof value === "string" && /^(?:[0-9a-f]{32}|[0-9a-f]{64})$/.test(value);
}

/**
 * Spends a form's seal (S-399, D-400): true when this call spent it, false
 * when it was spent already. Made in the caller's transaction, so it stands
 * or falls with the submission it carried; a second transaction spending the
 * same seal waits for the first and then finds it spent.
 */
export async function spendFormSeal(
  db: Queryable,
  organizationId: OrganizationId,
  form: SealForm,
  sealKey: string,
): Promise<boolean> {
  if (!isSealKey(sealKey)) throw new Error("not a seal's key");
  const rows = await db.rows<{ seal_key: string }>(sql`
    INSERT INTO public.spent_form_seals (organization_id, form, seal_key)
    VALUES (${organizationId}::uuid, ${form}, ${sealKey})
    ON CONFLICT DO NOTHING
    RETURNING seal_key`);
  return rows.length === 1;
}

/** How many submissions the site has taken since `since`. */
export async function countRecentSubmissions(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  since: Date,
): Promise<number> {
  const [row] = await db.rows<{ n: string }>(sql`
    SELECT count(*) AS n FROM public.public_submissions
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND received_at >= ${since.toISOString()}::timestamptz`);
  return Number(row?.n ?? 0);
}

/** Stores a submission (already checked); returns when it arrived. */
export async function insertSubmission(
  db: Queryable,
  submission: {
    readonly id: string;
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly pageId: string;
    readonly kind: FormKind;
    readonly answers: FormAnswers;
  },
): Promise<{ readonly receivedAt: string }> {
  const [row] = await db.rows<{ received_at: string }>(sql`
    INSERT INTO public.public_submissions (id, organization_id, site_id, page_id, kind, answers)
    VALUES (${submission.id}::uuid, ${submission.organizationId}::uuid,
            ${submission.siteId}::uuid, ${submission.pageId}::uuid, ${submission.kind},
            ${JSON.stringify(submission.answers)}::jsonb)
    RETURNING to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS received_at`);
  if (row === undefined) throw new Error("the submission was not stored");
  return Object.freeze({ receivedAt: row.received_at });
}

/**
 * Where a listing goes on from: the last one listed. Times are UTC with
 * microseconds (`2026-11-30T17:00:00.123456Z`), as stored, so paging never
 * skips or repeats a row.
 */
export interface SubmissionCursor {
  readonly receivedAt: string;
  readonly id: string;
}

/** The site's submissions, newest first, `limit` of them after `before`, optionally of one status. */
export async function listSubmissions(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: {
    readonly status?: SubmissionStatus;
    readonly before?: SubmissionCursor;
    readonly limit: number;
  },
): Promise<readonly StoredSubmission[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return [];
  const status = options.status ?? null;
  const beforeAt = options.before?.receivedAt ?? null;
  const beforeId = options.before?.id ?? null;
  const rows = await db.rows<Row>(sql`
    SELECT id, site_id, page_id, kind, answers,
           to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS received_at, status,
           status_changed_by::text AS status_changed_by,
           to_char(status_changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS status_changed_at
    FROM public.public_submissions
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND (${status}::text IS NULL OR status = ${status}::text)
      AND (${beforeAt}::timestamptz IS NULL
           OR (received_at, id) < (${beforeAt}::timestamptz, ${beforeId}::uuid))
    ORDER BY received_at DESC, id DESC
    LIMIT ${options.limit}`);
  return Object.freeze(rows.map(stored));
}

/** One of the site's submissions; `lock`: FOR UPDATE. */
export async function readSubmission(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredSubmission | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(id)) return undefined;
  const [row] = await db.rows<Row>(
    options.lock === true
      ? sql`SELECT id, site_id, page_id, kind, answers,
                   to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS received_at, status,
                   status_changed_by::text AS status_changed_by,
                   to_char(status_changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS status_changed_at
            FROM public.public_submissions
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
              AND id = ${id}::uuid
            FOR UPDATE`
      : sql`SELECT id, site_id, page_id, kind, answers,
                   to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS received_at, status,
                   status_changed_by::text AS status_changed_by,
                   to_char(status_changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS status_changed_at
            FROM public.public_submissions
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
              AND id = ${id}::uuid`,
  );
  return row === undefined ? undefined : stored(row);
}

/** Sets a submission's status, naming who; returns the row as changed. */
export async function setSubmissionStatus(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  status: SubmissionStatus,
  changedBy: UserId,
): Promise<StoredSubmission | undefined> {
  const [row] = await db.rows<Row>(sql`
    UPDATE public.public_submissions
    SET status = ${status}, status_changed_by = ${changedBy}::uuid,
        status_changed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid
    RETURNING id, site_id, page_id, kind, answers,
              to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS received_at, status,
              status_changed_by::text AS status_changed_by,
              to_char(status_changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS status_changed_at`);
  return row === undefined ? undefined : stored(row);
}

// ---------------------------------------------------------------------------
// Draft records made from submissions (T-165, D-505; migration 0555)

/** The writer's grants on 0555's table (D-067 allow-list, roles.ts). */
export const SUBMISSION_RECORD_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Added when a draft is made; gone with its record.
    submission_records: Object.freeze(["INSERT"]),
  });

/** Ties a submission to the draft record made from it. */
export async function insertSubmissionRecord(
  tx: Queryable,
  organizationId: OrganizationId,
  submissionId: string,
  recordId: string,
  madeBy: UserId,
): Promise<void> {
  if (!isOrganizationId(organizationId) || !isRecordId(submissionId) || !isRecordId(recordId)) {
    throw new TypeError("not an ID");
  }
  await tx.execute(sql`
    INSERT INTO public.submission_records (organization_id, submission_id, record_id, made_by)
    VALUES (${organizationId}::uuid, ${submissionId}::uuid, ${recordId}::uuid, ${madeBy}::uuid)`);
}

/**
 * Which of these submissions a record was made from (S-1756): one question
 * for a whole page of them, so a screen asks for a card's records only when
 * there are some.
 */
export async function submissionsWithRecords(
  db: Queryable,
  organizationId: OrganizationId,
  submissionIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (!isOrganizationId(organizationId) || submissionIds.length === 0) return new Set();
  if (!submissionIds.every((id) => isRecordId(id))) throw new TypeError("not an ID");
  const rows = await db.rows<{ id: string }>(sql`
    SELECT DISTINCT submission_id::text AS id FROM public.submission_records
    WHERE organization_id = ${organizationId}::uuid
      AND submission_id = ANY (${[...submissionIds]}::uuid[])`);
  return new Set(rows.map((r) => r.id));
}

/** The records made from a submission (those not since deleted), oldest first. */
export async function listSubmissionRecords(
  db: Queryable,
  organizationId: OrganizationId,
  submissionId: string,
): Promise<readonly { readonly recordId: string; readonly madeAt: string }[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(submissionId)) return [];
  const rows = await db.rows<{ record_id: string; made_at: string }>(sql`
    SELECT record_id::text AS record_id,
           to_char(made_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS made_at
    FROM public.submission_records
    WHERE organization_id = ${organizationId}::uuid AND submission_id = ${submissionId}::uuid
    ORDER BY made_at, record_id
    LIMIT 100`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ recordId: r.record_id, madeAt: r.made_at })),
  );
}
