/**
 * Where a page's words are on its image (T-157a; `0584_file_text_words.sql`, built as 0452):
 * saved by the OCR pass beside the page's text, and the words a visitor
 * searched for on a record's public pages, with their boxes (T-157b, IIIF
 * Content Search). Loaded on demand (`@oculus/db/on-demand`, S-188's
 * start-up budget).
 *
 * The boxes hold for the text they were read with: the table names it, and
 * the public read uses them only while the page's text is unchanged.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { MAX_PUBLIC_READ_TIME_LIMIT_MS, PUBLIC_READ_TIME_LIMIT_MS } from "./workflow.js";
import { sql } from "./sql.js";

/** A page's word boxes as the OCR pass saves them. */
export interface PageWordsToSave {
  readonly organizationId: OrganizationId;
  readonly fileId: string;
  readonly page: number;
  /** The page image's size as the engine read it. */
  readonly width: number;
  readonly height: number;
  /** One word per line: `<left> <top> <width> <height> <word>`. */
  readonly boxes: string;
}

/**
 * Saves (or replaces) a page's word boxes, for the page's text as it is
 * now. The page must have text (the foreign key); a malformed value is
 * refused before the database is asked.
 */
export async function saveFileTextWords(db: Queryable, words: PageWordsToSave): Promise<void> {
  if (
    !isOrganizationId(words.organizationId) ||
    !isRecordId(words.fileId) ||
    !Number.isSafeInteger(words.page) ||
    words.page < 1 ||
    words.page > 10000 ||
    !Number.isSafeInteger(words.width) ||
    !Number.isSafeInteger(words.height) ||
    words.width < 1 ||
    words.height < 1 ||
    words.width > 100_000 ||
    words.height > 100_000 ||
    typeof words.boxes !== "string" ||
    words.boxes.length < 1 ||
    words.boxes.length > 1_000_000
  ) {
    throw new RangeError("Not a page's word boxes.");
  }
  await db.execute(sql`
    INSERT INTO public.file_text_words AS wd
      (organization_id, file_id, page, width, height, words, text_md5)
    VALUES (${words.organizationId}::uuid, ${words.fileId}::uuid, ${words.page},
            ${words.width}, ${words.height}, ${words.boxes}, ${"0".repeat(32)})
    ON CONFLICT (organization_id, file_id, page) DO UPDATE
      SET width = EXCLUDED.width, height = EXCLUDED.height, words = EXCLUDED.words`);
}

/** One word a visitor searched for, where it is on its page (T-157b). */
export interface PublicWordHit {
  readonly fileId: string;
  readonly page: number;
  /** The page image's size the box is in. */
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** The word as read. */
  readonly word: string;
}

/** The most terms one search looks for. */
export const MAX_WORD_SEARCH_TERMS = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The words of `query` on the pictures `files` of record `recordId` public
 * on `siteId`, with their boxes (0815's `public_picture_word_hits`): each
 * file's first page only, the query folded as the search folds
 * (`search_fold`) and split at spaces and punctuation, its first ten terms;
 * at most `maxHits` hits, shared out so every picture's first comes before
 * any picture's second (S-618), given in file and reading order. A file that
 * isn't the record's own public one is never answered.
 * Through the public reader, one read-only statement under `timeLimitMs`.
 * The caller has read the record's public output first. An empty query
 * finds nothing.
 */
export async function readPublicWordHits(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  query: string,
  options: {
    /** The pictures the caller shows: only their words are looked for. */
    readonly files: readonly string[];
    readonly maxHits: number;
    readonly timeLimitMs?: number;
  },
): Promise<readonly PublicWordHit[]> {
  if (
    !isOrganizationId(organizationId) ||
    !isSiteId(siteId) ||
    !isRecordId(recordId) ||
    typeof query !== "string"
  ) {
    return Object.freeze([]);
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS ||
    !Number.isInteger(options.maxHits) ||
    options.maxHits < 1 ||
    options.maxHits > 1000
  ) {
    throw new RangeError("Not a limit.");
  }
  const asked = query.normalize("NFC").slice(0, 500);
  const files = options.files.filter((id) => UUID.test(id)).slice(0, 1000);
  if (asked.trim() === "" || files.length === 0) return Object.freeze([]);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{
      file_id: string;
      page: number;
      width: number;
      height: number;
      x: number;
      y: number;
      w: number;
      h: number;
      word: string;
    }>(
      sql`WITH asked AS (
            SELECT array_agg(t ORDER BY k) AS terms
            FROM (SELECT t, min(k) AS k
                  FROM pg_catalog.regexp_split_to_table(public.search_fold(${asked}::text),
                         '[[:space:][:punct:]]+') WITH ORDINALITY AS s(t, k)
                  WHERE char_length(t) BETWEEN 1 AND 100
                  GROUP BY t) AS d
          )
          SELECT p.file_id::text AS file_id, p.page, p.width, p.height, p.x, p.y, p.w, p.h, p.word
          FROM asked, public.public_picture_word_hits(${organizationId}::uuid, ${siteId}::uuid,
            ${recordId}::uuid, asked.terms[1:${MAX_WORD_SEARCH_TERMS}], ${files}::uuid[],
            ${options.maxHits}::integer) AS p
          WHERE asked.terms IS NOT NULL`,
    );
    return Object.freeze(
      rows
        .filter(
          (r) =>
            UUID.test(r.file_id) &&
            typeof r.word === "string" &&
            r.x + r.w <= r.width &&
            r.y + r.h <= r.height &&
            r.w > 0 &&
            r.h > 0,
        )
        .map((r) =>
          Object.freeze({
            fileId: r.file_id,
            page: r.page,
            width: r.width,
            height: r.height,
            x: r.x,
            y: r.y,
            w: r.w,
            h: r.h,
            word: r.word,
          }),
        ),
    );
  });
}

/**
 * Which of `recordIds` (at most 100) have the words of `query` on their
 * pictures' pages public on `siteId` (S-454): the public search's results found by
 * their pages' text, whose links then ask the item page to mark the words
 * (T-157c). One read-only statement through the public reader, the query
 * folded and split as `readPublicWordHits` does, a hit's existence only.
 */
export async function recordsWithPublicWordHits(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordIds: readonly string[],
  query: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<ReadonlySet<string>> {
  const wanted = recordIds.filter((id) => UUID.test(id)).slice(0, 100);
  if (
    !isOrganizationId(organizationId) ||
    !isSiteId(siteId) ||
    typeof query !== "string" ||
    wanted.length === 0
  ) {
    return new Set();
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError("Not a limit.");
  }
  const asked = query.normalize("NFC").slice(0, 500);
  if (asked.trim() === "") return new Set();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ id: string }>(
      sql`WITH asked AS (
            SELECT array_agg(t ORDER BY k) AS terms
            FROM (SELECT t, min(k) AS k
                  FROM pg_catalog.regexp_split_to_table(public.search_fold(${asked}::text),
                         '[[:space:][:punct:]]+') WITH ORDINALITY AS s(t, k)
                  WHERE char_length(t) BETWEEN 1 AND 100
                  GROUP BY t) AS d
          )
          SELECT r.id::text AS id
          FROM asked, unnest(${wanted}::uuid[]) AS r(id)
          WHERE asked.terms IS NOT NULL
            AND EXISTS (SELECT 1 FROM public.public_picture_word_hits(${organizationId}::uuid,
              ${siteId}::uuid, r.id, asked.terms[1:${MAX_WORD_SEARCH_TERMS}], NULL, 1))`,
    );
    return new Set(rows.map((r) => r.id).filter((id) => UUID.test(id)));
  });
}
