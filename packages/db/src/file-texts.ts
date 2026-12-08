/**
 * The text on a file's pages (T-117a, D-384): the rows of
 * `0420_file_texts.sql`. Who may do what, and what a text may hold, are the
 * service's (packages/service `file-texts.ts`). Every read and write names
 * one organization and one file of one record. Loaded on demand
 * (`@oculus/db/on-demand`, S-188's start-up budget); the writer's
 * privileges are in roles.ts.
 *
 * STAFF ONLY: nothing here may reach a public reply (T-117e decides what of
 * the text marked public does, and only for a published file).
 */
import { isRecordId, type OrganizationId, type RecordId } from "@oculus/core";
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
