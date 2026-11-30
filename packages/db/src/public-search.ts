/**
 * The public search index (T-080d2, D-153): the words of what each public
 * site shows, and nothing a staff-only field holds.
 *
 * - **Written** by the server's background pass, from the same snapshot it
 *   counts subjects and stamps OAI-PMH datestamps from
 *   (`publicTermCountsForStaff`'s `searchTexts`: each shown record's public
 *   Dublin Core values). `writePublicSearchDocuments` replaces the site's
 *   whole set: a record no longer shown loses its row.
 * - **Read** on the staff connection by the public search page
 *   (`searchShownOnSite`), which gets record IDs only, then reads each one
 *   again through the public reader before showing it, as the browse page
 *   does: a record that stopped being public since the last pass is left
 *   out.
 *
 * Words are PostgreSQL's `simple` configuration (lower-cased, no stemming
 * and no stop words): the same in every language a site's records are in.
 * The query is `websearch_to_tsquery`, which never fails on what a visitor
 * types (quotes for a phrase, `or`, `-` to leave a word out).
 */
import { isOrganizationId, isRecordId, isSiteId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The longest search a visitor may send, in characters. */
export const MAX_PUBLIC_SEARCH_QUERY = 200;
/** The furthest into a site's hits a search may page. */
export const MAX_PUBLIC_SEARCH_OFFSET = 1_000;
/** Rows written per statement while a site's set is replaced. */
const WRITE_CHUNK = 200;

function bad(): never {
  throw new TypeError("invalid public search arguments");
}

/**
 * Replaces the site's search documents with `texts` (record ID to its public
 * text): a changed text is written again, one no longer there is deleted.
 * One transaction, one writer per site at a time. Returns how many rows
 * moved.
 */
export async function writePublicSearchDocuments(
  db: Database,
  organizationId: string,
  siteId: string,
  texts: ReadonlyMap<string, string>,
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const ids: string[] = [];
  const words: string[] = [];
  for (const [id, text] of texts) {
    if (!isRecordId(id) || typeof text !== "string") bad();
    ids.push(id);
    words.push(text);
  }
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('lock_timeout', '30000', true),
                 pg_catalog.set_config('statement_timeout', '120000', true)`,
    );
    await tx.execute(
      sql`SELECT pg_catalog.pg_advisory_xact_lock(hashtextextended(${`search:${siteId}`}, 0))`,
    );
    let moved = 0;
    for (let i = 0; i < ids.length; i += WRITE_CHUNK) {
      moved += await upsert(
        tx,
        organizationId,
        siteId,
        ids.slice(i, i + WRITE_CHUNK),
        words.slice(i, i + WRITE_CHUNK),
      );
    }
    moved += await tx.execute(sql`
      DELETE FROM public.public_search_documents d
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT (d.record_id = ANY (${ids}::uuid[]))`);
    return moved;
  });
}

async function upsert(
  tx: Queryable,
  organizationId: string,
  siteId: string,
  ids: readonly string[],
  words: readonly string[],
): Promise<number> {
  return tx.execute(sql`
    INSERT INTO public.public_search_documents AS d
      (organization_id, site_id, record_id, document)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, i.record_id,
           pg_catalog.to_tsvector('pg_catalog.simple'::regconfig, i.words)
    FROM unnest(${ids}::uuid[], ${words}::text[]) AS i(record_id, words)
    ON CONFLICT (organization_id, site_id, record_id) DO UPDATE
      SET document = EXCLUDED.document
      WHERE d.document IS DISTINCT FROM EXCLUDED.document`);
}

/**
 * Up to `limit` (1 to 100) IDs of records the site showed at the last pass
 * whose public words match `query`, best match first (ties by ID), skipping
 * `offset` (0 to `MAX_PUBLIC_SEARCH_OFFSET`). A query with no words in it
 * matches nothing. Throws `TypeError` on malformed arguments (the page checks
 * its own first); the read is bounded by `timeLimitMs` (default 10 000).
 */
export async function searchShownOnSite(
  db: Database,
  organizationId: string,
  siteId: string,
  query: string,
  options: { readonly limit: number; readonly offset: number; readonly timeLimitMs?: number },
): Promise<string[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  if (typeof query !== "string" || query.length > MAX_PUBLIC_SEARCH_QUERY) bad();
  const { limit, offset } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_PUBLIC_SEARCH_OFFSET) bad();
  const limitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > 60_000) bad();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    const rows = await tx.rows<{ id: string }>(sql`
      SELECT d.record_id::text AS id
      FROM public.public_search_documents d,
           pg_catalog.websearch_to_tsquery('pg_catalog.simple'::regconfig, ${query}) AS q(words)
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND d.document @@ q.words
      ORDER BY pg_catalog.ts_rank(d.document, q.words) DESC, d.record_id
      LIMIT ${limit} OFFSET ${offset}`);
    return rows.map((row) => row.id);
  });
}
