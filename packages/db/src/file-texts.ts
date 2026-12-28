/**
 * The text on a file's pages (T-117a, D-384): the rows of
 * `0427_file_texts.sql`. Who may do what, and what a text may hold, are the
 * service's (packages/service `file-texts.ts`). Every read and write names
 * one organization and one file of one record. Loaded on demand
 * (`@oculus/db/on-demand`, S-188's start-up budget); the writer's
 * privileges are in roles.ts.
 *
 * STAFF ONLY: nothing here may reach a public reply (T-117e decides what of
 * the text marked public does, and only for a published file).
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most pages one file lists: every page a file may have (the table's limit). */
export const MAX_FILE_TEXT_PAGES = 10000;

export interface StoredPageTextSummary {
  readonly fileId: string;
  readonly page: number;
  readonly source: "machine" | "person";
  /** Tesseract's codes, joined with "+": "eng", "eng+spa". */
  readonly languages: string;
  readonly engine: string | null;
  readonly confidence: number | null;
  readonly public: boolean;
  readonly version: number;
  /** How many characters the text has. */
  readonly length: number;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface StoredPageText extends StoredPageTextSummary {
  readonly text: string;
}

export interface PageTextToSave {
  readonly organizationId: OrganizationId;
  readonly fileId: string;
  readonly page: number;
  readonly text: string;
  readonly source: "machine" | "person";
  readonly languages: string;
  readonly engine: string | null;
  readonly confidence: number | null;
  readonly public: boolean;
  /** `user:<id>` or `system:<name>`. */
  readonly savedBy: string;
}

interface Row {
  file_id: string;
  page: number;
  source: "machine" | "person";
  languages: string;
  engine: string | null;
  confidence: number | null;
  public: boolean;
  version: number;
  length: number;
  saved_by: string;
  saved_at: string;
  text?: string;
}

const SUMMARY = sql`t.file_id::text AS file_id, t.page, t.source, t.languages, t.engine,
  t.confidence, t.public, t.version, char_length(t.text) AS length, t.saved_by,
  to_char(t.saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at`;

function summary(row: Row): StoredPageTextSummary {
  return Object.freeze({
    fileId: row.file_id,
    page: row.page,
    source: row.source,
    languages: row.languages,
    engine: row.engine,
    confidence: row.confidence,
    public: row.public,
    version: row.version,
    length: row.length,
    savedBy: row.saved_by,
    savedAt: row.saved_at,
  });
}

/** The pages with text of one file of one record, in page order, without their text. */
export async function readFileTexts(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  fileId: string,
): Promise<readonly StoredPageTextSummary[]> {
  if (!isRecordId(recordId) || !isRecordId(fileId)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT ${SUMMARY} FROM public.file_texts t
    JOIN public.stored_files f ON f.organization_id = t.organization_id AND f.id = t.file_id
    WHERE t.organization_id = ${organizationId}::uuid AND t.file_id = ${fileId}::uuid
      AND f.record_id = ${recordId}::uuid
    ORDER BY t.page
    LIMIT ${MAX_FILE_TEXT_PAGES}`);
  return Object.freeze(rows.map(summary));
}

/** One page's text of one file of one record; `undefined` when it has none. */
export async function readFileText(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  fileId: string,
  page: number,
  options: { readonly lock?: boolean } = {},
): Promise<StoredPageText | undefined> {
  if (!isRecordId(recordId) || !isRecordId(fileId) || !Number.isSafeInteger(page)) {
    return undefined;
  }
  const [row] = await db.rows<Row>(sql`
    SELECT ${SUMMARY}, t.text FROM public.file_texts t
    JOIN public.stored_files f ON f.organization_id = t.organization_id AND f.id = t.file_id
    WHERE t.organization_id = ${organizationId}::uuid AND t.file_id = ${fileId}::uuid
      AND t.page = ${page} AND f.record_id = ${recordId}::uuid
    ${options.lock === true ? sql`FOR UPDATE OF t` : sql``}`);
  return row === undefined ? undefined : Object.freeze({ ...summary(row), text: row.text ?? "" });
}

/**
 * Saves a page's text: a new row when `expectedVersion` is 0, else the row
 * at that version replaced. `conflict` when the page has text (for 0) or
 * another version; `person_kept` when a machine's text would replace a
 * person's (the table's guard refuses it too); `missing_file` when the
 * file has gone.
 */
export async function saveFileText(
  db: Queryable,
  text: PageTextToSave,
  expectedVersion: number,
): Promise<
  | { readonly ok: true; readonly value: StoredPageTextSummary }
  | { readonly ok: false; readonly code: "conflict" | "person_kept" | "missing_file" }
> {
  try {
    if (expectedVersion === 0) {
      const [row] = await db.rows<Row>(sql`
        INSERT INTO public.file_texts AS t
          (organization_id, file_id, page, text, source, languages, engine, confidence,
           public, saved_by)
        VALUES (${text.organizationId}::uuid, ${text.fileId}::uuid, ${text.page}, ${text.text},
                ${text.source}, ${text.languages}, ${text.engine}, ${text.confidence},
                ${text.public}, ${text.savedBy})
        ON CONFLICT DO NOTHING
        RETURNING ${SUMMARY}`);
      return row === undefined
        ? { ok: false, code: "conflict" }
        : { ok: true, value: summary(row) };
    }
    const [row] = await db.rows<Row>(sql`
      UPDATE public.file_texts AS t
      SET text = ${text.text}, source = ${text.source}, languages = ${text.languages},
          engine = ${text.engine}, confidence = ${text.confidence}, public = ${text.public},
          saved_by = ${text.savedBy}
      WHERE t.organization_id = ${text.organizationId}::uuid
        AND t.file_id = ${text.fileId}::uuid AND t.page = ${text.page}
        AND t.version = ${expectedVersion}
      RETURNING ${SUMMARY}`);
    return row === undefined ? { ok: false, code: "conflict" } : { ok: true, value: summary(row) };
  } catch (error) {
    const failure = error as { code?: unknown; constraint?: unknown } | null;
    if (failure?.constraint === "file_texts_person_kept") return { ok: false, code: "person_kept" };
    if (failure?.code === "23503") return { ok: false, code: "missing_file" };
    // The version's ceiling (a million saves of one page): refused as a conflict, not a fault.
    if (failure?.code === "23514") return { ok: false, code: "conflict" };
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Files that want their text read (T-117b, D-401; 0435's file_text_wanted)

/** Why a file's text wasn't read (0435's `problem`). */
export type FileTextProblem = "too_large" | "unreadable" | "no_language" | "failed" | "timeout";

/** What the staff screens show of a file's note: waiting, or why it isn't read. */
export interface FileTextReading {
  readonly requestedAt: string;
  /** Languages asked for; null: the record's home site's when it is read. */
  readonly languages: string | null;
  readonly attempts: number;
  readonly problem: FileTextProblem | null;
}

/** A note the OCR pass may read now, with what it needs to read it. */
export interface WantedFileText {
  readonly organizationId: OrganizationId;
  readonly fileId: string;
  readonly recordId: RecordId;
  readonly sha256: string;
  readonly bytes: number;
  readonly mediaType: string;
  /** The note's languages, else the home site's, else "eng". */
  readonly languages: string;
  /** Asked for by a person (`user:…`) or noted when the file was added (`system:…`). */
  readonly requestedBy: string;
  /** The note's stamp: a later request replaces it, and the pass's result is then dropped. */
  readonly requestedAt: string;
  readonly attempts: number;
  /** Its first pages an earlier try has dealt with already (S-1721). */
  readonly pagesRead: number;
}

/** How many times a `failed` or `timeout` note is tried before it waits for a person. */
export const FILE_TEXT_ATTEMPTS = 3;

/**
 * Notes `fileId` as wanting its text read (again): a person's request
 * (`user:<id>`) replaces any note there, its tries and problem cleared; a
 * system's (`system:<name>`) never replaces one.
 */
export async function wantFileText(
  db: Queryable,
  organizationId: OrganizationId,
  fileId: string,
  languages: string | null,
  requestedBy: string,
): Promise<FileTextReading | undefined> {
  if (!isRecordId(fileId)) return undefined;
  const replace = requestedBy.startsWith("user:");
  const [row] = await db.rows<ReadingRow>(sql`
    INSERT INTO public.file_text_wanted AS w (organization_id, file_id, languages, requested_by)
    VALUES (${organizationId}::uuid, ${fileId}::uuid, ${languages}, ${requestedBy})
    ON CONFLICT (organization_id, file_id) DO UPDATE
      SET languages = EXCLUDED.languages, requested_by = EXCLUDED.requested_by,
          requested_at = clock_timestamp(), attempts = 0, tried_at = NULL, problem = NULL,
          claimed_until = NULL, backlog = false, pages_read = 0
      WHERE ${replace}::boolean
    RETURNING ${READING}`);
  return row === undefined ? undefined : reading(row);
}

interface ReadingRow {
  requested_at: string;
  languages: string | null;
  attempts: number;
  problem: FileTextProblem | null;
}

const READING = sql`to_char(w.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS requested_at,
  w.languages, w.attempts, w.problem`;

function reading(row: ReadingRow): FileTextReading {
  return Object.freeze({
    requestedAt: row.requested_at,
    languages: row.languages,
    attempts: row.attempts,
    problem: row.problem,
  });
}

/** A file's note, when it has one (staff only). */
export async function readFileTextReading(
  db: Queryable,
  organizationId: OrganizationId,
  fileId: string,
): Promise<FileTextReading | undefined> {
  if (!isRecordId(fileId)) return undefined;
  const [row] = await db.rows<ReadingRow>(sql`
    SELECT ${READING} FROM public.file_text_wanted w
    WHERE w.organization_id = ${organizationId}::uuid AND w.file_id = ${fileId}::uuid`);
  return row === undefined ? undefined : reading(row);
}

/** One file of a record as the Text tab lists it (S-624): what of its pages has text, and its note. */
export interface RecordFileTextState {
  readonly fileId: string;
  /** Pages that have text. */
  readonly pages: number;
  /** Of those, pages a person wrote or checked. */
  readonly checked: number;
  readonly reading: FileTextReading | null;
}

/** The most files `readRecordFileTextStates` lists (a record's file list's limit). */
export const RECORD_TEXT_FILES = 1000;

/**
 * Every file of one record with its pages' text counted and its note
 * (S-624), in one read (staff only): the files that take text are the
 * caller's to choose. At most `RECORD_TEXT_FILES` files, oldest first.
 */
export async function readRecordFileTextStates(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly (RecordFileTextState & { readonly mediaType: string })[]> {
  if (!isRecordId(recordId)) return [];
  const rows = await db.rows<
    {
      file_id: string;
      media_type: string;
      pages: number;
      checked: number;
    } & { [K in keyof ReadingRow]: ReadingRow[K] | null }
  >(sql`
    SELECT f.id::text AS file_id, f.media_type,
      (SELECT count(*)::integer FROM public.file_texts t
        WHERE t.organization_id = f.organization_id AND t.file_id = f.id) AS pages,
      (SELECT count(*)::integer FROM public.file_texts t
        WHERE t.organization_id = f.organization_id AND t.file_id = f.id
          AND t.source = 'person') AS checked,
      ${READING}
    FROM public.stored_files f
    LEFT JOIN public.file_text_wanted w
      ON w.organization_id = f.organization_id AND w.file_id = f.id
    WHERE f.organization_id = ${organizationId}::uuid AND f.record_id = ${recordId}::uuid
    ORDER BY f.created_at, f.id
    LIMIT ${RECORD_TEXT_FILES}::integer`);
  return Object.freeze(
    rows.map((row) =>
      Object.freeze({
        fileId: row.file_id,
        mediaType: row.media_type,
        pages: row.pages,
        checked: row.checked,
        reading:
          row.requested_at === null
            ? null
            : reading({
                requested_at: row.requested_at,
                languages: row.languages,
                attempts: row.attempts ?? 0,
                problem: row.problem,
              }),
      }),
    ),
  );
}

/**
 * How long a pass's claim on a note lasts (S-415): longer than any page's
 * reading, and made anew as a long file's pages are saved (`keepReadPages`).
 */
export const FILE_TEXT_CLAIM_MS = 30 * 60_000;

/**
 * The most files read at once, by every server and run of the background job
 * together (S-1721): on a shared host a run starts every few minutes, and a
 * scanned book takes longer than that.
 */
export const MAX_FILE_TEXTS_AT_ONCE = 2;

/**
 * Up to `limit` notes the pass may read now, oldest first, of files of the
 * given media types that a virus scan found clean or that were stored with
 * no scanner: never tried, or `failed` or `timeout` fewer than
 * `FILE_TEXT_ATTEMPTS` times and not in the last `retryAfterMs`. Across
 * organizations (the background job's own read).
 *
 * Each one is claimed for `claimMs` in the same statement (S-415, D-443):
 * taken with FOR UPDATE SKIP LOCKED and passed over while another server's
 * claim lasts, so two servers never read the same note at once. None while
 * `MAX_FILE_TEXTS_AT_ONCE` claims last.
 */
export async function wantedFileTexts(
  db: Queryable,
  mediaTypes: readonly string[],
  limit: number,
  retryAfterMs: number,
  claimMs: number = FILE_TEXT_CLAIM_MS,
): Promise<readonly WantedFileText[]> {
  const rows = await db.rows<{
    organization_id: string;
    file_id: string;
    record_id: string;
    sha256: string;
    byte_size: string | number;
    media_type: string;
    languages: string;
    requested_by: string;
    requested_at: string;
    attempts: number;
    pages_read: number;
  }>(sql`
    WITH picked AS (
    SELECT w.organization_id, w.file_id,
           f.record_id::text AS record_id, f.sha256, f.byte_size, f.media_type,
           coalesce(w.languages, s.languages, 'eng') AS languages, w.requested_by,
           w.requested_at, w.attempts, w.backlog, w.pages_read
    FROM public.file_text_wanted w
    JOIN public.stored_files f ON f.organization_id = w.organization_id AND f.id = w.file_id
    JOIN public.records r ON r.organization_id = f.organization_id AND r.id = f.record_id
    LEFT JOIN public.site_ocr_languages s
      ON s.organization_id = r.organization_id AND s.site_id = r.site_id
    LEFT JOIN public.file_scans fs ON fs.organization_id = f.organization_id AND fs.sha256 = f.sha256
    WHERE f.media_type = ANY (${[...mediaTypes]}::text[])
      -- Never handed to the decoders before a scan found it clean (or with
      -- no scanner, never scanned): not pending, failed, infected or
      -- released (independent review). A pending one waits for its scan.
      AND (fs.sha256 IS NULL OR (fs.state = 'clean' AND fs.released_at IS NULL))
      -- The partial index's own condition (0457), so the look stays on it.
      AND (w.problem IS NULL OR w.problem IN ('failed', 'timeout'))
      AND (w.problem IS NULL
           OR (w.attempts < ${FILE_TEXT_ATTEMPTS}
               AND w.tried_at < clock_timestamp() - make_interval(secs => ${retryAfterMs / 1000})))
      -- Another server's claim (S-415) still lasting: passed over.
      AND (w.claimed_until IS NULL OR w.claimed_until < clock_timestamp())
      -- Enough files being read already (S-1721).
      AND (SELECT count(*) FROM public.file_text_wanted busy
           WHERE (busy.problem IS NULL OR busy.problem IN ('failed', 'timeout'))
             AND busy.claimed_until >= clock_timestamp()) < ${MAX_FILE_TEXTS_AT_ONCE}
    -- A whole backlog asked for at once (S-619) after every other note.
    ORDER BY w.backlog, w.requested_at, w.organization_id, w.file_id
    LIMIT ${Math.max(1, Math.min(100, Math.trunc(limit)))}
    FOR UPDATE OF w SKIP LOCKED
    ), claimed AS (
      UPDATE public.file_text_wanted w
      SET claimed_until = clock_timestamp() + make_interval(secs => ${Math.max(1, claimMs) / 1000})
      FROM picked p
      WHERE w.organization_id = p.organization_id AND w.file_id = p.file_id
      RETURNING w.organization_id, w.file_id
    )
    SELECT p.organization_id::text AS organization_id, p.file_id::text AS file_id, p.record_id,
           p.sha256, p.byte_size, p.media_type, p.languages, p.requested_by,
           to_char(p.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS requested_at,
           p.attempts, p.pages_read
    FROM picked p
    JOIN claimed c ON c.organization_id = p.organization_id AND c.file_id = p.file_id
    ORDER BY p.backlog, p.requested_at, p.organization_id, p.file_id`);
  const out: WantedFileText[] = [];
  for (const row of rows) {
    if (!isOrganizationId(row.organization_id) || !isRecordId(row.record_id)) continue;
    out.push(
      Object.freeze({
        organizationId: row.organization_id,
        fileId: row.file_id,
        recordId: row.record_id,
        sha256: row.sha256,
        bytes: Number(row.byte_size),
        mediaType: row.media_type,
        languages: row.languages,
        requestedBy: row.requested_by,
        requestedAt: row.requested_at,
        attempts: row.attempts,
        pagesRead: row.pages_read,
      }),
    );
  }
  return Object.freeze(out);
}

/**
 * Says how many of a file's first pages the pass has dealt with, and makes
 * its claim last from now (S-1721); in the transaction that saves them, which
 * holds the note (`holdWantedFileText`).
 */
export async function keepReadPages(
  db: Queryable,
  want: Pick<WantedFileText, "organizationId" | "fileId" | "requestedAt">,
  pages: number,
  claimMs: number = FILE_TEXT_CLAIM_MS,
): Promise<void> {
  await db.execute(sql`
    UPDATE public.file_text_wanted w
    SET pages_read = greatest(w.pages_read, ${pages}::integer),
        claimed_until = clock_timestamp() + make_interval(secs => ${Math.max(1, claimMs) / 1000})
    WHERE w.organization_id = ${want.organizationId}::uuid AND w.file_id = ${want.fileId}::uuid
      AND to_char(w.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = ${want.requestedAt}`);
}

/** Drops a note, unless a later request replaced it meanwhile. */
export async function dropWantedFileText(
  db: Queryable,
  want: Pick<WantedFileText, "organizationId" | "fileId" | "requestedAt">,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.file_text_wanted w
    WHERE w.organization_id = ${want.organizationId}::uuid AND w.file_id = ${want.fileId}::uuid
      AND to_char(w.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = ${want.requestedAt}`);
}

/**
 * Drops a file's note noted by Oculus itself (`system:…`, as when the file
 * was added), so its text isn't read by machine over text brought with it
 * (the newspaper import's ALTO, T-118b2). A person's request is kept.
 */
export async function dropSystemFileTextNote(
  db: Queryable,
  organizationId: OrganizationId,
  fileId: string,
): Promise<void> {
  if (!isRecordId(fileId)) return;
  await db.execute(sql`
    DELETE FROM public.file_text_wanted w
    WHERE w.organization_id = ${organizationId}::uuid AND w.file_id = ${fileId}::uuid
      AND w.requested_by LIKE 'system:%'`);
}

/**
 * Whether the note is still there as the pass claimed it (not dropped, as
 * the newspaper import does when a file came with its text, nor replaced),
 * held (`FOR UPDATE`) until the transaction ends, so the pass saves its
 * reading only for a note that still wants it (T-118b2's review).
 */
export async function holdWantedFileText(
  db: Queryable,
  want: Pick<WantedFileText, "organizationId" | "fileId" | "requestedAt">,
): Promise<boolean> {
  const rows = await db.rows(sql`
    SELECT 1 FROM public.file_text_wanted w
    WHERE w.organization_id = ${want.organizationId}::uuid AND w.file_id = ${want.fileId}::uuid
      AND to_char(w.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = ${want.requestedAt}
    FOR UPDATE`);
  return rows.length > 0;
}

/**
 * What an `unreadable` answer of the built-in engine since S-994 leaves in
 * `attempts` at least (S-1003): below it, the answer may only have been the
 * host's memory running out, and the file is asked for once more.
 */
export const FILE_TEXT_SURE = 100;

/** Marks why a note wasn't read (one more attempt), unless a later request replaced it. */
export async function markWantedFileText(
  db: Queryable,
  want: Pick<WantedFileText, "organizationId" | "fileId" | "requestedAt">,
  problem: FileTextProblem,
  options: { readonly sure?: boolean } = {},
): Promise<void> {
  await db.execute(sql`
    UPDATE public.file_text_wanted w
    SET problem = ${problem}, tried_at = clock_timestamp(),
        attempts = least(greatest(w.attempts + 1, ${options.sure === true ? FILE_TEXT_SURE : 0}::integer), 1000),
        claimed_until = NULL
    WHERE w.organization_id = ${want.organizationId}::uuid AND w.file_id = ${want.fileId}::uuid
      AND to_char(w.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = ${want.requestedAt}`);
}

/** Who asked for a file again after the memory shortage (S-1003). */
export const ASKED_AGAIN = "system:ocr-again";
/** What the built-in engine names itself on a page with no words, since S-1003. */
export const NO_WORDS_FOUND = ", no words found";

/** Page images whose note says `unreadable`, by the built-in engine before S-994. */
const WRONGLY_UNREADABLE = sql`w.problem = 'unreadable' AND w.attempts < ${FILE_TEXT_SURE}
  AND f.media_type LIKE 'image/%'`;
/** Page images the built-in engine read before S-1003 and found no word in. */
const WRONGLY_EMPTY = sql`f.media_type LIKE 'image/%'
  AND EXISTS (SELECT 1 FROM public.file_texts t
    WHERE t.organization_id = f.organization_id AND t.file_id = f.id AND t.text = ''
      AND t.source = 'machine' AND t.engine ~ '^tesseract[.]js-core [0-9.]+$')
  AND NOT EXISTS (SELECT 1 FROM public.file_texts t
    WHERE t.organization_id = f.organization_id AND t.file_id = f.id
      AND (t.text <> '' OR t.source = 'person'))
  AND NOT EXISTS (SELECT 1 FROM public.file_text_wanted w
    WHERE w.organization_id = f.organization_id AND w.file_id = f.id)`;

/**
 * Whether any page image was refused, or read with no words, by the built-in
 * engine while a shared host's memory limit could make it say so (S-1003).
 */
export async function anyTextsWronglyRead(db: Queryable): Promise<boolean> {
  const [row] = await db.rows<{ found: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.file_text_wanted w
        JOIN public.stored_files f ON f.organization_id = w.organization_id AND f.id = w.file_id
        WHERE ${WRONGLY_UNREADABLE})
      OR EXISTS (SELECT 1 FROM public.stored_files f WHERE ${WRONGLY_EMPTY}) AS found`);
  return row?.found === true;
}

/**
 * Asks for the text of those page images once more, after every other note
 * (S-1003). A person who asked for one stays the one who asked, and is told.
 * Each file is asked for only once: a new `unreadable` counts for sure
 * (`FILE_TEXT_SURE`), and a page read with no words now says so in its
 * engine's name (`NO_WORDS_FOUND`). How many files.
 */
export async function askWronglyReadTextsAgain(db: Queryable): Promise<number> {
  const again = await db.rows(sql`
    UPDATE public.file_text_wanted w
    SET problem = NULL, attempts = 0, tried_at = NULL, claimed_until = NULL, backlog = true,
        pages_read = 0
    FROM public.stored_files f
    WHERE f.organization_id = w.organization_id AND f.id = w.file_id AND ${WRONGLY_UNREADABLE}
    RETURNING 1`);
  const empty = await db.rows(sql`
    INSERT INTO public.file_text_wanted (organization_id, file_id, requested_by, backlog)
    SELECT f.organization_id, f.id, ${ASKED_AGAIN}, true
    FROM public.stored_files f
    LEFT JOIN public.file_scans fs
      ON fs.organization_id = f.organization_id AND fs.sha256 = f.sha256
    WHERE ${WRONGLY_EMPTY} AND ${CLEAN}
    ORDER BY f.created_at, f.id
    ON CONFLICT DO NOTHING
    RETURNING 1`);
  return again.length + empty.length;
}

/** Lets other servers read notes this pass claimed but didn't get to (S-415). */
export async function releaseWantedFileTexts(
  db: Queryable,
  wants: readonly Pick<WantedFileText, "organizationId" | "fileId" | "requestedAt">[],
): Promise<void> {
  for (const want of wants) {
    await db.execute(sql`
      UPDATE public.file_text_wanted w SET claimed_until = NULL
      WHERE w.organization_id = ${want.organizationId}::uuid AND w.file_id = ${want.fileId}::uuid
        AND to_char(w.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = ${want.requestedAt}`);
  }
}

/** Whether any page of a file has text (of any source). */
export async function fileHasText(
  db: Queryable,
  organizationId: OrganizationId,
  fileId: string,
): Promise<boolean> {
  if (!isRecordId(fileId)) return false;
  const [row] = await db.rows<{ found: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.file_texts t
      WHERE t.organization_id = ${organizationId}::uuid AND t.file_id = ${fileId}::uuid) AS found`);
  return row?.found === true;
}

// ---------------------------------------------------------------------------
// Every file not read yet (S-619, D-721)

/** The types the OCR pass reads (`OCR_TYPES`, ocr-pass.ts): only these are counted or noted. */
export const READABLE_TEXT_TYPES: readonly string[] = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/tiff",
  "application/pdf",
]);

/** The most files one press notes. */
export const MAX_TEXT_BACKLOG = 20_000;
/** The most stopped files listed by name. */
export const MAX_STOPPED_TEXTS = 50;

/** How the text of an organization's files, or one site's, stands. */
export interface FileTextBacklog {
  /** Files with text on some page. */
  readonly read: number;
  /** Noted, and still to be read or tried again. */
  readonly waiting: number;
  /** No text and no note: what a press notes. */
  readonly unread: number;
  /** Stopped with a problem, by problem: noted again only when asked for. */
  readonly stopped: Readonly<Partial<Record<FileTextProblem, number>>>;
  /** No text, and a virus scan hasn't found them clean: never noted. */
  readonly notClean: number;
}

export interface StoppedFileText {
  readonly recordId: RecordId;
  readonly siteId: string | null;
  readonly fileName: string;
  readonly problem: FileTextProblem;
}

/** A note that waits for a person: past its tries, or never tried again by itself. */
const STOPPED = sql`(w.problem IS NOT NULL
  AND (w.problem NOT IN ('failed', 'timeout') OR w.attempts >= ${FILE_TEXT_ATTEMPTS}))`;
/** Found clean, or stored with no scanner, as the pass asks (`wantedFileTexts`). */
const CLEAN = sql`(fs.sha256 IS NULL OR (fs.state = 'clean' AND fs.released_at IS NULL))`;

const filesOf = (organizationId: OrganizationId, siteId: string | null) => sql`public.stored_files f
    JOIN public.records r ON r.organization_id = f.organization_id AND r.id = f.record_id
    LEFT JOIN public.file_scans fs ON fs.organization_id = f.organization_id AND fs.sha256 = f.sha256
    LEFT JOIN public.file_text_wanted w ON w.organization_id = f.organization_id AND w.file_id = f.id
    WHERE f.organization_id = ${organizationId}::uuid
      AND f.media_type = ANY (${[...READABLE_TEXT_TYPES]}::text[])
      AND (${siteId}::uuid IS NULL OR r.site_id = ${siteId}::uuid)`;

/** Counts the files whose text can be read: all of the organization's, or one site's. */
export async function readFileTextBacklog(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string | null,
): Promise<FileTextBacklog> {
  const rows = await db.rows<{ state: string; files: number }>(sql`
    SELECT state, count(*)::integer AS files FROM (
      SELECT CASE
        WHEN ${STOPPED} THEN 'stopped:' || w.problem
        WHEN w.file_id IS NOT NULL AND ${CLEAN} THEN 'waiting'
        WHEN EXISTS (SELECT 1 FROM public.file_texts t
                     WHERE t.organization_id = f.organization_id AND t.file_id = f.id) THEN 'read'
        WHEN NOT ${CLEAN} THEN 'not_clean'
        ELSE 'unread' END AS state
      FROM ${filesOf(organizationId, siteId)}
    ) AS states GROUP BY state`);
  const of = (state: string): number => rows.find((r) => r.state === state)?.files ?? 0;
  const problems: readonly FileTextProblem[] = [
    "too_large",
    "unreadable",
    "no_language",
    "failed",
    "timeout",
  ];
  return Object.freeze({
    read: of("read"),
    waiting: of("waiting"),
    unread: of("unread"),
    notClean: of("not_clean"),
    stopped: Object.freeze(
      Object.fromEntries(
        problems.map((p) => [p, of(`stopped:${p}`)] as const).filter(([, n]) => n > 0),
      ),
    ),
  });
}

/** The first files whose reading stopped, by the problem, then the oldest. */
export async function listStoppedFileTexts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string | null,
): Promise<readonly StoppedFileText[]> {
  const rows = await db.rows<{
    record_id: RecordId;
    site_id: string | null;
    name: string;
    problem: FileTextProblem;
  }>(sql`
    SELECT r.id::text AS record_id, r.site_id::text AS site_id, f.original_name AS name, w.problem
    FROM ${filesOf(organizationId, siteId)} AND ${STOPPED}
    ORDER BY w.problem, f.created_at, f.id
    LIMIT ${MAX_STOPPED_TEXTS}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.record_id,
        siteId: r.site_id,
        fileName: r.name,
        problem: r.problem,
      }),
    ),
  );
}

/**
 * Notes every file with no text and no note, oldest first, at most
 * `MAX_TEXT_BACKLOG`, as a backlog in its site's languages; with `stopped`,
 * also the files whose reading stopped, tried afresh, but never one with a
 * page a person wrote or checked. Logged when it noted any. How many it noted.
 */
export async function wantUnreadFileTexts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string | null,
  options: { readonly stopped: boolean; readonly userId: string },
): Promise<number> {
  const rows = await db.rows<{ files: number }>(sql`
    WITH picked AS (
      SELECT f.id, f.created_at
      FROM ${filesOf(organizationId, siteId)}
        AND ${CLEAN}
        AND CASE WHEN w.file_id IS NULL
          THEN NOT EXISTS (SELECT 1 FROM public.file_texts t
                           WHERE t.organization_id = f.organization_id AND t.file_id = f.id)
          ELSE ${options.stopped}::boolean AND ${STOPPED}
            AND NOT EXISTS (SELECT 1 FROM public.file_texts t
                            WHERE t.organization_id = f.organization_id AND t.file_id = f.id
                              AND t.source = 'person') END
      ORDER BY f.created_at, f.id
      LIMIT ${MAX_TEXT_BACKLOG}::integer
    ), noted AS (
      INSERT INTO public.file_text_wanted AS w
        (organization_id, file_id, requested_by, requested_at, backlog)
      -- A microsecond apart, so they are read in this order.
      SELECT ${organizationId}::uuid, p.id, ${`user:${options.userId}`},
             now() + row_number() OVER (ORDER BY p.created_at, p.id) * interval '1 microsecond',
             true
      FROM picked p
      ON CONFLICT (organization_id, file_id) DO UPDATE
        SET languages = NULL, requested_by = EXCLUDED.requested_by,
            requested_at = EXCLUDED.requested_at, attempts = 0, tried_at = NULL, problem = NULL,
            claimed_until = NULL, backlog = true, pages_read = 0
        -- One noted by someone else meanwhile is left as it is.
        WHERE ${options.stopped}::boolean AND ${STOPPED}
      RETURNING 1
    )
    SELECT count(*)::integer AS files FROM noted`);
  const files = rows[0]?.files ?? 0;
  if (files > 0) {
    await db.execute(sql`
      INSERT INTO public.file_text_requests (organization_id, site_id, files, stopped, requested_by)
      VALUES (${organizationId}::uuid, ${siteId}::uuid, ${files}::integer,
              ${options.stopped}::boolean, ${options.userId}::uuid)`);
  }
  return files;
}

// ---------------------------------------------------------------------------
// A site's OCR languages (T-117b, D-401; 0435's site_ocr_languages)

/** The languages a site reads its pages in when it has set none. */
export const DEFAULT_OCR_LANGUAGES = "eng";

/** A site's OCR languages ("eng" when it has set none); undefined for a site not found. */
export async function readSiteOcrLanguages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<string | undefined> {
  if (!isSiteId(siteId)) return undefined;
  const [row] = await db.rows<{ languages: string | null }>(sql`
    SELECT o.languages FROM public.sites s
    LEFT JOIN public.site_ocr_languages o
      ON o.organization_id = s.organization_id AND o.site_id = s.id
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid`);
  return row === undefined ? undefined : (row.languages ?? DEFAULT_OCR_LANGUAGES);
}

/** Sets a site's OCR languages (the caller checks who and what). */
export async function saveSiteOcrLanguages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  languages: string,
  userId: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.site_ocr_languages AS o (organization_id, site_id, languages, set_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${languages}, ${userId}::uuid)
    ON CONFLICT (organization_id, site_id) DO UPDATE
      SET languages = EXCLUDED.languages, set_by = EXCLUDED.set_by, set_at = clock_timestamp()`);
}
