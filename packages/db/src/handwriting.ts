/**
 * Handwriting read on another computer, in the database (T-217, D-1475;
 * 1475): the pages staff chose, the drafts that came back, and how they were
 * judged. STAFF ONLY: nothing public and no search reads any of it. Who may
 * do what is the service's to say. Loaded on first use.
 */
import { randomUUID } from "node:crypto";
import type { OrganizationId, RecordId, SiteId, UserId } from "@oculus/core";
import type {
  CorrectedLine,
  HandwritingLine,
  HandwritingReading,
  ReadingErrors,
} from "@oculus/core/handwriting";
import type { Queryable } from "./client.js";
import { sql, type Sql } from "./sql.js";

export type HandwritingState = "waiting" | "draft" | "approved" | "rejected";
/** The most pages one list holds. */
export const MAX_HANDWRITING_LISTED = 200;
/** The most pictures of one record added at once. */
export const MAX_HANDWRITING_ADDED = 200;

export interface HandwritingPage {
  readonly id: string;
  readonly version: number;
  readonly state: HandwritingState;
  /** The record the picture is a file of, and the one it shows, when that is another. */
  readonly recordId: RecordId;
  readonly recordTitle: string;
  readonly shownRecordId: RecordId | null;
  readonly shownTitle: string | null;
  readonly fileId: string;
  readonly fileName: string;
  readonly languages: string;
  readonly addedAt: string;
  readonly engine: string | null;
  readonly readAt: string | null;
  readonly reviewedAt: string | null;
  readonly note: string | null;
  readonly errors: ReadingErrors | null;
}

export interface HandwritingDraft extends HandwritingPage {
  readonly width: number;
  readonly height: number;
  readonly lines: readonly HandwritingLine[];
  /** What a person has made of it so far, if anything. */
  readonly corrected: readonly CorrectedLine[] | null;
}

interface PageRow extends Record<string, unknown> {
  id: string;
  version: number;
  state: HandwritingState;
  record_id: RecordId;
  record_title: string;
  shown_id: RecordId | null;
  shown_title: string | null;
  file_id: string;
  file_name: string;
  languages: string;
  added_at: string;
  engine: string | null;
  read_at: string | null;
  reviewed_at: string | null;
  note: string | null;
  characters: number | null;
  wrong_characters: number | null;
  words: number | null;
  wrong_words: number | null;
}

/** A time as text a browser reads. */
const instant = (at: Sql): Sql =>
  sql`to_char(${at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const COLUMNS = sql`h.id::text AS id, h.version, h.state, h.record_id::text AS record_id,
  r.title AS record_title, s.id::text AS shown_id, s.title AS shown_title,
  h.file_id::text AS file_id, f.original_name AS file_name, h.languages,
  ${instant(sql`h.added_at`)} AS added_at, h.engine, ${instant(sql`h.read_at`)} AS read_at,
  ${instant(sql`h.reviewed_at`)} AS reviewed_at, h.note, h.characters, h.wrong_characters,
  h.words, h.wrong_words`;
const FROM = sql`public.handwriting_pages h
  JOIN public.records r ON r.organization_id = h.organization_id AND r.id = h.record_id
  JOIN public.stored_files f ON f.organization_id = h.organization_id AND f.id = h.file_id
  LEFT JOIN public.records s ON s.organization_id = r.organization_id AND s.id = r.represents_id`;

const pageOf = (row: PageRow): HandwritingPage => ({
  id: row.id,
  version: row.version,
  state: row.state,
  recordId: row.record_id,
  recordTitle: row.record_title,
  shownRecordId: row.shown_id,
  shownTitle: row.shown_title,
  fileId: row.file_id,
  fileName: row.file_name,
  languages: row.languages,
  addedAt: row.added_at,
  engine: row.engine,
  readAt: row.read_at,
  reviewedAt: row.reviewed_at,
  note: row.note,
  errors:
    row.characters === null ||
    row.wrong_characters === null ||
    row.words === null ||
    row.wrong_words === null
      ? null
      : {
          characters: row.characters,
          wrongCharacters: row.wrong_characters,
          words: row.words,
          wrongWords: row.wrong_words,
        },
});

/** Leaves out a marked record's pages, and those of its scans, for whoever may not see them (D-605). */
const seen = (marked: boolean): Sql =>
  marked
    ? sql`true`
    : sql`NOT public.record_nagpra_hides(r)
        AND (s.id IS NULL OR NOT public.record_nagpra_hides(s))`;

/** A site's pages in one state: the oldest first while they wait, the newest first once judged. */
export async function listHandwriting(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  state: HandwritingState,
  options: { readonly marked: boolean; readonly limit?: number; readonly offset?: number },
): Promise<readonly HandwritingPage[]> {
  const judged = state === "approved" || state === "rejected";
  const rows = await db.rows<PageRow>(sql`
    SELECT ${COLUMNS} FROM ${FROM}
    WHERE h.organization_id = ${organizationId}::uuid AND h.site_id = ${siteId}::uuid
      AND h.state = ${state} AND ${seen(options.marked)}
    ORDER BY CASE WHEN ${judged} THEN h.reviewed_at END DESC, h.added_at, h.id
    LIMIT ${options.limit ?? MAX_HANDWRITING_LISTED} OFFSET ${options.offset ?? 0}`);
  return rows.map(pageOf);
}

export interface HandwritingCounts {
  readonly counts: Readonly<Record<HandwritingState, number>>;
  /** Every approved page's errors together, by what read them. */
  readonly engines: readonly (ReadingErrors & {
    readonly engine: string;
    readonly pages: number;
  })[];
}

/** How many pages stand where, and how each program and model has done. */
export async function countHandwriting(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<HandwritingCounts> {
  const states = await db.rows<{ state: HandwritingState; pages: number }>(sql`
    SELECT state, count(*)::integer AS pages FROM public.handwriting_pages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
    GROUP BY state`);
  const engines = await db.rows<{
    engine: string;
    pages: number;
    characters: number;
    wrong_characters: number;
    words: number;
    wrong_words: number;
  }>(sql`
    SELECT engine, count(*)::integer AS pages, sum(characters)::integer AS characters,
           sum(wrong_characters)::integer AS wrong_characters, sum(words)::integer AS words,
           sum(wrong_words)::integer AS wrong_words
    FROM public.handwriting_pages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND state = 'approved'
    GROUP BY engine ORDER BY count(*) DESC, engine LIMIT 20`);
  const of = (state: HandwritingState) => states.find((s) => s.state === state)?.pages ?? 0;
  return {
    counts: {
      waiting: of("waiting"),
      draft: of("draft"),
      approved: of("approved"),
      rejected: of("rejected"),
    },
    engines: engines.map((e) => ({
      engine: e.engine,
      pages: e.pages,
      characters: e.characters,
      wrongCharacters: e.wrong_characters,
      words: e.words,
      wrongWords: e.wrong_words,
    })),
  };
}

/** One page, with its draft when it has one; `lock` holds it until the caller's transaction ends. */
export async function readHandwriting(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  options: { readonly marked: boolean; readonly lock?: boolean },
): Promise<HandwritingPage | HandwritingDraft | undefined> {
  const [row] = await db.rows<
    PageRow & {
      width: number | null;
      height: number | null;
      lines: HandwritingLine[] | null;
      corrected: CorrectedLine[] | null;
    }
  >(sql`
    SELECT ${COLUMNS}, h.width, h.height, h.lines, h.corrected FROM ${FROM}
    WHERE h.organization_id = ${organizationId}::uuid AND h.site_id = ${siteId}::uuid
      AND h.id = ${id}::uuid AND ${seen(options.marked)}
    ${options.lock === true ? sql`FOR UPDATE OF h` : sql``}`);
  if (row === undefined) return undefined;
  const page = pageOf(row);
  return row.lines === null || row.width === null || row.height === null
    ? page
    : {
        ...page,
        width: row.width,
        height: row.height,
        lines: row.lines,
        corrected: row.corrected,
      };
}

/**
 * A record's own pictures and those of its scans, that aren't open already or
 * checked by a person: those first, so asking again goes on to the pictures
 * past the most taken at once (S-2041).
 */
export async function addHandwriting(
  tx: Queryable,
  at: { readonly organizationId: OrganizationId; readonly siteId: SiteId; readonly actor: UserId },
  recordId: RecordId,
  languages: string,
  options: { readonly marked: boolean },
): Promise<{ readonly added: number; readonly pictures: number }> {
  const files = await tx.rows<{ record_id: string; file_id: string; open: boolean }>(sql`
    SELECT r.id::text AS record_id, f.id::text AS file_id,
           (EXISTS (SELECT 1 FROM public.handwriting_pages h
                    WHERE h.organization_id = f.organization_id AND h.file_id = f.id
                      AND h.state IN ('waiting', 'draft'))
            OR EXISTS (SELECT 1 FROM public.file_texts t
                       WHERE t.organization_id = f.organization_id AND t.file_id = f.id
                         AND t.source = 'person')) AS open
    FROM public.records r
    JOIN public.stored_files f ON f.organization_id = r.organization_id AND f.record_id = r.id
    LEFT JOIN public.records s ON s.organization_id = r.organization_id AND s.id = r.represents_id
    WHERE r.organization_id = ${at.organizationId}::uuid AND r.site_id = ${at.siteId}::uuid
      AND (r.id = ${recordId}::uuid
           OR (r.represents_id = ${recordId}::uuid AND r.kind = 'digital_asset'))
      AND f.media_type LIKE 'image/%' AND f.media_type <> 'image/svg+xml'
      AND ${seen(options.marked)}
    ORDER BY open, (r.id = ${recordId}::uuid) DESC, r.created_at, r.id, f.id
    LIMIT ${MAX_HANDWRITING_ADDED}`);
  let added = 0;
  for (const file of files) {
    if (file.open) continue;
    const rows = await tx.rows(sql`
      INSERT INTO public.handwriting_pages
        (organization_id, id, site_id, record_id, file_id, languages, added_by)
      VALUES (${at.organizationId}::uuid, ${randomUUID()}::uuid, ${at.siteId}::uuid,
              ${file.record_id}::uuid, ${file.file_id}::uuid, ${languages}, ${at.actor}::uuid)
      ON CONFLICT DO NOTHING RETURNING 1`);
    added += rows.length;
  }
  return { added, pictures: files.length };
}

/** Takes a page that isn't judged yet off the list (locked by the caller). */
export async function deleteHandwriting(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.handwriting_pages
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND state IN ('waiting', 'draft')`);
}

/** Keeps a machine's reading as the page's draft, in place of an earlier one (locked by the caller). */
export async function writeReading(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
  reading: HandwritingReading,
): Promise<void> {
  await tx.execute(sql`
    UPDATE public.handwriting_pages
    SET state = 'draft', engine = ${reading.engine}, width = ${reading.width},
        height = ${reading.height}, lines = ${JSON.stringify(reading.lines)}::jsonb,
        corrected = NULL, read_at = clock_timestamp(), version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND state IN ('waiting', 'draft')`);
}

/** Keeps what a person has made of a draft so far (locked by the caller). */
export async function writeCorrected(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
  lines: readonly CorrectedLine[],
): Promise<void> {
  await tx.execute(sql`
    UPDATE public.handwriting_pages
    SET corrected = ${JSON.stringify(lines)}::jsonb, version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid AND state = 'draft'`);
}

/** Judges a draft (locked by the caller): approved with how it did, or rejected. */
export async function judgeHandwriting(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
  by: UserId,
  how:
    | {
        readonly state: "approved";
        readonly corrected: readonly CorrectedLine[];
        readonly errors: ReadingErrors;
      }
    | { readonly state: "rejected"; readonly note: string | null },
): Promise<void> {
  const errors = how.state === "approved" ? how.errors : undefined;
  await tx.execute(sql`
    UPDATE public.handwriting_pages
    SET state = ${how.state}, reviewed_by = ${by}::uuid, reviewed_at = clock_timestamp(),
        note = ${how.state === "rejected" ? how.note : null},
        corrected = coalesce(${
          how.state === "approved" ? JSON.stringify(how.corrected) : null
        }::jsonb, corrected),
        characters = ${errors?.characters ?? null}, wrong_characters = ${errors?.wrongCharacters ?? null},
        words = ${errors?.words ?? null}, wrong_words = ${errors?.wrongWords ?? null},
        version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid AND state = 'draft'`);
}
