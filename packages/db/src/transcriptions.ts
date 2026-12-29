/**
 * Volunteer transcription in storage (T-140a, D-504; migration 0554): the
 * records a site opens for transcription, what volunteers send (their email
 * address staff-only), the review, and where each page stands. Nothing here
 * decides who may do what: the service does, after core's checks
 * (`@oculus/core/transcriptions`). Structured transcription (T-140b, D-509;
 * migration 0557): a record opened with columns, and sends kept as tables.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { deleteInBatches, type CleanupBatches } from "./batched-delete.js";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0554's tables, kept in roles.ts so start-up never loads this file. */
export { TRANSCRIPTION_TABLE_PRIVILEGES } from "./roles.js";

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export interface StoredTranscriptionOpening {
  readonly recordId: RecordId;
  readonly siteId: SiteId;
  readonly openedAt: string;
  /** The columns it takes rows in (T-140b), or null for free text. */
  readonly columns: readonly string[] | null;
}

/** A page typed up as rows (T-140b): the columns as they were when it was sent. */
export interface TranscriptionTable {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export interface StoredTranscription {
  readonly id: string;
  readonly siteId: SiteId;
  readonly recordId: RecordId;
  readonly recordTitle: string;
  readonly fileId: string;
  readonly page: number;
  readonly text: string;
  readonly volunteerName: string;
  /** STAFF ONLY. Null once erased at the volunteer's request (S-507). */
  readonly volunteerEmail: string | null;
  readonly credit: boolean;
  readonly receivedAt: string;
  readonly state: "pending" | "approved" | "rejected";
  readonly reviewedBy: UserId | null;
  readonly reviewedAt: string | null;
  readonly reviewNote: string | null;
  /** The rows sent (T-140b), or null for free text. */
  readonly table: TranscriptionTable | null;
  /**
   * The record the file belongs to (T-140d3): the record itself, or the
   * scan (a digital asset that represents it) the page came from. Its
   * page text and image are read through this record.
   */
  readonly fileRecordId: RecordId | null;
  readonly fileMediaType: string | null;
  readonly fileName: string | null;
}

function strings(value: unknown): readonly string[] | null {
  return Array.isArray(value) && value.every((v) => typeof v === "string")
    ? Object.freeze([...value])
    : null;
}

function tableOf(value: unknown): TranscriptionTable | null {
  if (value === null || typeof value !== "object") return null;
  const t = value as { columns?: unknown; rows?: unknown };
  const columns = strings(t.columns);
  if (columns === null || !Array.isArray(t.rows)) return null;
  const rows: (readonly string[])[] = [];
  for (const row of t.rows as unknown[]) {
    const cells = strings(row);
    if (cells === null) return null;
    rows.push(cells);
  }
  return Object.freeze({ columns, rows: Object.freeze(rows) });
}

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
}

/**
 * Whether a record is open for transcription, and on which site. One opened
 * on a site it has since left isn't: it is opened again where it is (S-1741).
 */
export async function readTranscriptionOpening(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<StoredTranscriptionOpening | undefined> {
  org(organizationId);
  if (!isRecordId(recordId)) return undefined;
  const [row] = await db.rows<{ site_id: SiteId; opened_at: string; columns: unknown }>(sql`
    SELECT o.site_id::text AS site_id,
           to_char(o.opened_at AT TIME ZONE 'UTC', ${ISO}) AS opened_at, o.columns
    FROM public.transcription_openings o
    JOIN public.records r ON r.organization_id = o.organization_id AND r.id = o.record_id
      AND r.site_id = o.site_id
    WHERE o.organization_id = ${organizationId}::uuid AND o.record_id = ${recordId}::uuid`);
  return row === undefined
    ? undefined
    : Object.freeze({
        recordId,
        siteId: row.site_id,
        openedAt: row.opened_at,
        columns: strings(row.columns),
      });
}

/**
 * Opens a record for transcription on its site (with the columns it takes
 * rows in, or null for free text; an open record's columns are changed, and
 * one opened on a site it has left is opened on this one), or closes it. Returns whether anything changed.
 */
export async function writeTranscriptionOpening(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  siteId: SiteId | null,
  actor: UserId,
  columns: readonly string[] | null = null,
): Promise<boolean> {
  org(organizationId);
  if (!isRecordId(recordId) || !isUserId(actor)) throw new TypeError("not an ID");
  if (siteId === null) {
    return (
      (await tx.execute(sql`
        DELETE FROM public.transcription_openings
        WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`)) > 0
    );
  }
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  return (
    (await tx.execute(sql`
      INSERT INTO public.transcription_openings
        (organization_id, record_id, site_id, opened_by, columns)
      VALUES (${organizationId}::uuid, ${recordId}::uuid, ${siteId}::uuid, ${actor}::uuid,
              ${columns === null ? null : JSON.stringify(columns)}::jsonb)
      ON CONFLICT (organization_id, record_id) DO UPDATE SET
        columns = EXCLUDED.columns,
        site_id = EXCLUDED.site_id,
        opened_by = CASE WHEN transcription_openings.site_id = EXCLUDED.site_id
                         THEN transcription_openings.opened_by ELSE EXCLUDED.opened_by END,
        opened_at = CASE WHEN transcription_openings.site_id = EXCLUDED.site_id
                         THEN transcription_openings.opened_at ELSE EXCLUDED.opened_at END
      WHERE transcription_openings.columns IS DISTINCT FROM EXCLUDED.columns
         OR transcription_openings.site_id <> EXCLUDED.site_id`)) > 0
  );
}

/**
 * The media type and scan state of a file the public may see as a page of
 * this opened record on the site, or `undefined` when it is none: one of the
 * record's own public files, or of a published digital asset that represents
 * it and is public there (`public_record_files` decides, so a hidden
 * asset's or held file never counts).
 */
export async function publicPageFile(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  fileId: string,
): Promise<{ readonly mediaType: string; readonly scanState: string | null } | undefined> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(recordId) || !isRecordId(fileId)) return undefined;
  const [row] = await db.rows<{ media_type: string; scan_state: string | null }>(sql`
    SELECT f.file ->> 'mediaType' AS media_type, f.file ->> 'scanState' AS scan_state
    FROM public.records r
    CROSS JOIN LATERAL jsonb_array_elements(
      public.public_record_files(${organizationId}::uuid, ${siteId}::uuid, r.id)) AS f(file)
    WHERE r.organization_id = ${organizationId}::uuid
      AND (r.id = ${recordId}::uuid
           OR (r.represents_id = ${recordId}::uuid AND r.kind = 'digital_asset'))
      AND f.file ->> 'id' = ${fileId}
    LIMIT 1`);
  return row === undefined
    ? undefined
    : Object.freeze({ mediaType: row.media_type, scanState: row.scan_state });
}

/** Serializes the work on one page of one file (a send, a review). */
export async function lockTranscriptionPage(
  tx: Queryable,
  organizationId: OrganizationId,
  fileId: string,
  page: number,
): Promise<void> {
  org(organizationId);
  if (!isRecordId(fileId) || !Number.isSafeInteger(page)) throw new TypeError("not a page");
  await tx.rows(sql`SELECT pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(${`transcription-page:${organizationId}:${fileId}:${String(page)}`}, 0))`);
}

/** Whether a record is public on a site now (0553's `record_public_on_site`). */
export async function recordPublicOnSite(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
): Promise<boolean> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(recordId)) return false;
  const [row] = await db.rows<{ public: boolean }>(sql`
    SELECT public.record_public_on_site(r, ${siteId}::uuid) AS public FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid`);
  return row?.public ?? false;
}

/** Serializes a site's incoming transcriptions (for the daily count). */
export async function lockSiteTranscriptions(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<void> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  await tx.rows(sql`SELECT pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(${`transcriptions:${organizationId}:${siteId}`}, 0))`);
}

/** How many transcriptions a site has taken since `since`. */
export async function countRecentTranscriptions(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  since: Date,
): Promise<number> {
  org(organizationId);
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.transcriptions
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND received_at >= ${since.toISOString()}::timestamptz`);
  return row?.n ?? 0;
}

/**
 * How many transcriptions a site has taken since `since` from one volunteer
 * email address (S-507: one sender can't use up the site's day).
 */
export async function countSenderTranscriptions(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  email: string,
  since: Date,
): Promise<number> {
  org(organizationId);
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.transcriptions
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND received_at >= ${since.toISOString()}::timestamptz
      AND volunteer_email = ${email}`);
  return row?.n ?? 0;
}

/**
 * Erases a volunteer's email address from every page they sent on a site
 * (S-507, at their request): the text, the review, the name and the credit
 * stay. Also from those kept with a deletion that can still be undone
 * (S-953). Returns how many sends were changed.
 */
export async function eraseVolunteerEmail(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  email: string,
): Promise<number> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  const living = await tx.execute(sql`
    UPDATE public.transcriptions SET volunteer_email = NULL
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND volunteer_email = ${email}`);
  const erased = sql`SET content = content || '{"volunteer_email": null}'::jsonb
    WHERE organization_id = ${organizationId}::uuid AND kind = 'transcription'
      AND content ->> 'site_id' = ${siteId} AND content ->> 'volunteer_email' = ${email}`;
  return (
    living +
    (await tx.execute(sql`UPDATE public.deletion_file_parts ${erased}`)) +
    (await tx.execute(sql`UPDATE public.deletion_record_parts ${erased}`))
  );
}

/** How long a rejected send is kept after its review (S-507, D-562). */
export const REJECTED_TRANSCRIPTION_DAYS = 90;

/**
 * Deletes rejected sends reviewed more than `REJECTED_TRANSCRIPTION_DAYS`
 * ago (S-507; the hourly cleanup), in batches. 0590 refuses any other delete.
 * Those kept with a removed file or a deletion go too (S-1010): a file taken
 * off by itself may be offered back long after.
 */
export async function deleteOldRejectedTranscriptions(
  db: Queryable,
  batches: CleanupBatches = {},
): Promise<number> {
  const old = sql`t.state = 'rejected'
    AND t.reviewed_at < clock_timestamp() - make_interval(days => ${REJECTED_TRANSCRIPTION_DAYS})`;
  const deleted = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.transcriptions t
      WHERE (t.organization_id, t.id) IN (
          SELECT t.organization_id, t.id FROM public.transcriptions t WHERE ${old} LIMIT ${limit})
        AND ${old}`,
    batches,
  );
  // Read by the kept ones' indexes on their kind (1000).
  const keptOld = sql`p.kind = 'transcription' AND p.content ->> 'state' = 'rejected'
    AND (p.content ->> 'reviewed_at')::timestamptz
        < clock_timestamp() - make_interval(days => ${REJECTED_TRANSCRIPTION_DAYS})`;
  const inFiles = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.deletion_file_parts p
      WHERE (p.organization_id, p.file_id, p.kind, p.part) IN (
          SELECT p.organization_id, p.file_id, p.kind, p.part
          FROM public.deletion_file_parts p WHERE ${keptOld} LIMIT ${limit})
        AND ${keptOld}`,
    batches,
  );
  const inRecords = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.deletion_record_parts p
      WHERE (p.organization_id, p.record_id, p.kind, p.part) IN (
          SELECT p.organization_id, p.record_id, p.kind, p.part
          FROM public.deletion_record_parts p WHERE ${keptOld} LIMIT ${limit})
        AND ${keptOld}`,
    batches,
  );
  return deleted + inFiles + inRecords;
}

/** Stores what a volunteer sent, waiting for review, and marks the page as needing review. */
export async function insertTranscription(
  tx: Queryable,
  organizationId: OrganizationId,
  entry: {
    readonly siteId: SiteId;
    readonly recordId: RecordId;
    readonly fileId: string;
    readonly page: number;
    readonly text: string;
    readonly volunteerName: string;
    readonly volunteerEmail: string;
    readonly credit: boolean;
    readonly table?: TranscriptionTable | null;
  },
): Promise<{ readonly id: string; readonly receivedAt: string }> {
  org(organizationId);
  const id = randomUUID();
  const [row] = await tx.rows<{ received_at: string }>(sql`
    INSERT INTO public.transcriptions
      (organization_id, id, site_id, record_id, file_id, page, text, volunteer_name,
       volunteer_email, credit, table_data)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${entry.siteId}::uuid, ${entry.recordId}::uuid,
            ${entry.fileId}::uuid, ${entry.page}, ${entry.text}, ${entry.volunteerName},
            ${entry.volunteerEmail}, ${entry.credit},
            ${
              entry.table === undefined || entry.table === null
                ? null
                : JSON.stringify({ columns: entry.table.columns, rows: entry.table.rows })
            }::jsonb)
    RETURNING to_char(received_at AT TIME ZONE 'UTC', ${ISO}) AS received_at`);
  await tx.execute(sql`
    INSERT INTO public.transcription_pages (organization_id, file_id, page, record_id, state)
    VALUES (${organizationId}::uuid, ${entry.fileId}::uuid, ${entry.page}, ${entry.recordId}::uuid,
            'needs_review')
    ON CONFLICT (organization_id, file_id, page) DO NOTHING`);
  return Object.freeze({ id, receivedAt: row?.received_at ?? "" });
}

interface Row {
  id: string;
  site_id: SiteId;
  record_id: RecordId;
  record_title: string | null;
  file_id: string;
  page: number;
  text: string;
  volunteer_name: string;
  volunteer_email: string | null;
  credit: boolean;
  received_at: string;
  state: "pending" | "approved" | "rejected";
  reviewed_by: UserId | null;
  reviewed_at: string | null;
  review_note: string | null;
  table_data: unknown;
  file_record_id: RecordId | null;
  file_media_type: string | null;
  file_name: string | null;
}

const COLUMNS = sql`t.id::text AS id, t.site_id::text AS site_id, t.record_id::text AS record_id,
  r.title AS record_title, t.file_id::text AS file_id, t.page, t.text, t.volunteer_name,
  t.volunteer_email, t.credit, to_char(t.received_at AT TIME ZONE 'UTC', ${ISO}) AS received_at,
  t.state, t.reviewed_by::text AS reviewed_by,
  to_char(t.reviewed_at AT TIME ZONE 'UTC', ${ISO}) AS reviewed_at, t.review_note, t.table_data,
  f.record_id::text AS file_record_id, f.media_type AS file_media_type,
  f.original_name AS file_name`;

/** The joins COLUMNS reads from: the record's title and the file's owner, type and name. */
const JOINS = sql`
    LEFT JOIN public.records r ON r.organization_id = t.organization_id AND r.id = t.record_id
    LEFT JOIN public.stored_files f
      ON f.organization_id = t.organization_id AND f.id = t.file_id`;

function stored(row: Row): StoredTranscription {
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    recordId: row.record_id,
    recordTitle: row.record_title ?? "",
    fileId: row.file_id,
    page: row.page,
    text: row.text,
    volunteerName: row.volunteer_name,
    volunteerEmail: row.volunteer_email,
    credit: row.credit,
    receivedAt: row.received_at,
    state: row.state,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    reviewNote: row.review_note,
    table: tableOf(row.table_data),
    fileRecordId: row.file_record_id,
    fileMediaType: row.file_media_type,
    fileName: row.file_name,
  });
}

/**
 * A site's transcriptions in one state, newest first (at most `limit`);
 * `after`: those that come after that one, whatever its state is now (S-1755).
 */
export async function listTranscriptions(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  state: "pending" | "approved" | "rejected",
  limit: number,
  after?: string,
): Promise<readonly StoredTranscription[]> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  if (after !== undefined && !isRecordId(after)) throw new TypeError("not an ID");
  const following =
    after === undefined
      ? sql``
      : sql`AND EXISTS (
          SELECT 1 FROM public.transcriptions a
          WHERE a.organization_id = t.organization_id AND a.site_id = t.site_id
            AND a.id = ${after}::uuid
            AND (t.received_at < a.received_at OR (t.received_at = a.received_at AND t.id > a.id)))`;
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS}
    FROM public.transcriptions t ${JOINS}
    WHERE t.organization_id = ${organizationId}::uuid AND t.site_id = ${siteId}::uuid
      AND t.state = ${state} ${following}
    ORDER BY t.received_at DESC, t.id
    LIMIT ${Math.max(1, Math.min(limit, 500))}`);
  return Object.freeze(rows.map(stored));
}

/** One transcription, optionally under its row lock. */
export async function readTranscription(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredTranscription | undefined> {
  org(organizationId);
  if (!isRecordId(id)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS}
    FROM public.transcriptions t ${JOINS}
    WHERE t.organization_id = ${organizationId}::uuid AND t.id = ${id}::uuid
    ${options.lock === true ? sql`FOR UPDATE OF t` : sql``}`);
  return row === undefined ? undefined : stored(row);
}

/** Records the review of a pending transcription (0554 refuses a second one). */
export async function reviewTranscription(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
  review: {
    readonly state: "approved" | "rejected";
    readonly reviewer: UserId;
    readonly note: string | null;
  },
): Promise<boolean> {
  org(organizationId);
  if (!isRecordId(id) || !isUserId(review.reviewer)) throw new TypeError("not an ID");
  return (
    (await tx.execute(sql`
      UPDATE public.transcriptions
      SET state = ${review.state}, reviewed_by = ${review.reviewer}::uuid,
          reviewed_at = clock_timestamp(), review_note = ${review.note}
      WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
        AND state = 'pending'`)) > 0
  );
}

/** Sets where a page stands: needs review, done, or open again (`null`). */
export async function writeTranscriptionPage(
  tx: Queryable,
  organizationId: OrganizationId,
  page: {
    readonly fileId: string;
    readonly page: number;
    readonly recordId: RecordId;
    readonly state: "needs_review" | "done" | null;
  },
): Promise<void> {
  org(organizationId);
  if (page.state === null) {
    await tx.execute(sql`
      DELETE FROM public.transcription_pages
      WHERE organization_id = ${organizationId}::uuid AND file_id = ${page.fileId}::uuid
        AND page = ${page.page}`);
    return;
  }
  await tx.execute(sql`
    INSERT INTO public.transcription_pages (organization_id, file_id, page, record_id, state)
    VALUES (${organizationId}::uuid, ${page.fileId}::uuid, ${page.page},
            ${page.recordId}::uuid, ${page.state})
    ON CONFLICT (organization_id, file_id, page) DO UPDATE
      SET state = EXCLUDED.state, changed_at = clock_timestamp()`);
}

/** How many of a record's pages need review and how many are done. */
export async function readTranscriptionCounts(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<{ readonly needsReview: number; readonly done: number }> {
  org(organizationId);
  if (!isRecordId(recordId)) return { needsReview: 0, done: 0 };
  const [row] = await db.rows<{ needs_review: number; done: number }>(sql`
    SELECT count(*) FILTER (WHERE state = 'needs_review')::int AS needs_review,
           count(*) FILTER (WHERE state = 'done')::int AS done
    FROM public.transcription_pages
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  return Object.freeze({ needsReview: row?.needs_review ?? 0, done: row?.done ?? 0 });
}

/**
 * The site's credited volunteers and how many of their pages were approved,
 * most first: names only (never an email address), only those who agreed
 * to be credited.
 */
export async function listCreditedVolunteers(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  limit: number,
): Promise<readonly { readonly name: string; readonly pages: number }[]> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  const rows = await db.rows<{ name: string; pages: number }>(sql`
    SELECT t.volunteer_name AS name, count(*)::int AS pages
    FROM public.transcriptions t
    WHERE t.organization_id = ${organizationId}::uuid AND t.site_id = ${siteId}::uuid
      AND t.state = 'approved' AND t.credit
    GROUP BY t.volunteer_name
    ORDER BY count(*) DESC, t.volunteer_name COLLATE "C"
    LIMIT ${Math.max(1, Math.min(limit, 1000))}`);
  return Object.freeze(rows.map((r) => Object.freeze({ name: r.name, pages: r.pages })));
}

/** The record a stored file belongs to, if the file is the organization's. */
export async function fileOwner(
  db: Queryable,
  organizationId: OrganizationId,
  fileId: string,
): Promise<RecordId | undefined> {
  org(organizationId);
  if (!isRecordId(fileId)) return undefined;
  const [row] = await db.rows<{ record_id: RecordId }>(sql`
    SELECT record_id::text AS record_id FROM public.stored_files
    WHERE organization_id = ${organizationId}::uuid AND id = ${fileId}::uuid`);
  return row?.record_id;
}

/**
 * A record's approved tables (T-140b): for each page typed up as rows, the
 * rows of its latest approved transcription, in file and page order (at
 * most `limit` pages).
 */
export async function listApprovedTables(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  limit: number,
): Promise<
  readonly (TranscriptionTable & {
    readonly fileId: string;
    readonly page: number;
    readonly approvedAt: string;
  })[]
> {
  org(organizationId);
  if (!isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<{
    file_id: string;
    page: number;
    approved_at: string;
    table_data: unknown;
  }>(sql`
    SELECT DISTINCT ON (t.file_id, t.page)
           t.file_id::text AS file_id, t.page,
           to_char(t.reviewed_at AT TIME ZONE 'UTC', ${ISO}) AS approved_at, t.table_data
    FROM public.transcriptions t
    WHERE t.organization_id = ${organizationId}::uuid AND t.record_id = ${recordId}::uuid
      AND t.state = 'approved' AND t.table_data IS NOT NULL
    ORDER BY t.file_id, t.page, t.reviewed_at DESC, t.id
    LIMIT ${Math.max(1, Math.min(limit, 1000))}`);
  const out = [];
  for (const row of rows) {
    const table = tableOf(row.table_data);
    if (table === null) continue;
    out.push(
      Object.freeze({ ...table, fileId: row.file_id, page: row.page, approvedAt: row.approved_at }),
    );
  }
  return Object.freeze(out);
}

/** One file a volunteer may type up on the public site (T-140c, D-606). */
export interface TranscribableFile {
  /** The digital asset the file belongs to: the record, or a scan of it. */
  readonly fileRecordId: RecordId;
  readonly fileId: string;
  readonly mediaType: string;
  readonly scanState: string | null;
  /** The highest page with text already, or 0. */
  readonly textPages: number;
  /** Whether the server ever read its pages (OCR), so `textPages` is how many it has (S-1740). */
  readonly machineRead: boolean;
  /** The highest page a volunteer has sent, or 0. */
  readonly sentPages: number;
}

/** At most this many files of one record are offered for transcription. */
export const MAX_TRANSCRIBABLE_FILES = 200;

/**
 * The record's files public on the site (its own, when it is a digital
 * asset, then its scans', each as `public_record_files` gives them, so a
 * hidden or held file never shows), with how many pages each is known to
 * have. Only the files: whether they take text is the service's to say.
 */
export async function listTranscribableFiles(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
): Promise<readonly TranscribableFile[]> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(recordId)) return [];
  const rows = await db.rows<{
    record_id: string;
    file_id: string;
    media_type: string;
    scan_state: string | null;
    text_pages: number | null;
    machine_read: boolean;
    sent_pages: number | null;
  }>(sql`
    SELECT r.id::text AS record_id, f.file ->> 'id' AS file_id,
           f.file ->> 'mediaType' AS media_type, f.file ->> 'scanState' AS scan_state,
           (SELECT max(t.page) FROM public.file_texts t
            WHERE t.organization_id = r.organization_id
              AND t.file_id = (f.file ->> 'id')::uuid) AS text_pages,
           -- The log too: a person's text may have replaced every page's since.
           (EXISTS (SELECT 1 FROM public.file_texts t
                    WHERE t.organization_id = r.organization_id
                      AND t.file_id = (f.file ->> 'id')::uuid AND t.source = 'machine')
            OR EXISTS (SELECT 1 FROM public.file_text_events e
                       WHERE e.organization_id = r.organization_id AND e.record_id = r.id
                         AND e.file_id = (f.file ->> 'id')::uuid AND e.source = 'machine')
           ) AS machine_read,
           (SELECT max(p.page) FROM public.transcription_pages p
            WHERE p.organization_id = r.organization_id
              AND p.file_id = (f.file ->> 'id')::uuid) AS sent_pages
    FROM public.records r
    CROSS JOIN LATERAL jsonb_array_elements(
      public.public_record_files(${organizationId}::uuid, ${siteId}::uuid, r.id))
      WITH ORDINALITY AS f(file, n)
    WHERE r.organization_id = ${organizationId}::uuid
      AND (r.id = ${recordId}::uuid
           OR (r.represents_id = ${recordId}::uuid AND r.kind = 'digital_asset'))
    ORDER BY (r.id = ${recordId}::uuid) DESC, r.created_at, r.id, f.n
    LIMIT ${MAX_TRANSCRIBABLE_FILES}`);
  return rows.map((row) =>
    Object.freeze({
      fileRecordId: row.record_id as RecordId,
      fileId: row.file_id,
      mediaType: row.media_type,
      scanState: row.scan_state,
      textPages: row.text_pages ?? 0,
      machineRead: row.machine_read,
      sentPages: row.sent_pages ?? 0,
    }),
  );
}

/** Where each of a record's pages stands: needs review or done (none: open). */
export async function readTranscriptionPageStates(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<ReadonlyMap<string, "needs_review" | "done">> {
  org(organizationId);
  if (!isRecordId(recordId)) return new Map();
  const rows = await db.rows<{ file_id: string; page: number; state: "needs_review" | "done" }>(sql`
    SELECT file_id::text AS file_id, page, state FROM public.transcription_pages
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  return new Map(rows.map((r) => [`${r.file_id}:${String(r.page)}`, r.state]));
}

/** A record's title, for the public pages that name it once it is checked public there. */
export async function readRecordTitle(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<string | undefined> {
  org(organizationId);
  if (!isRecordId(recordId)) return undefined;
  const [row] = await db.rows<{ title: string }>(sql`
    SELECT title FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ${recordId}::uuid`);
  return row?.title;
}
