/**
 * What OAI-PMH needs from the staff connection (T-050c, D-105): which
 * records are published on a site, in datestamp order, and their datestamps.
 *
 * These run on the server's **staff** connection, never the public reader's
 * (as T-034d's counts do, D-095): a listing function for the public reader
 * would hand it the IDs of published records that public output holds back.
 * Nothing here leaves the server as it is: the OAI-PMH routes read every
 * listed record again through `readPublicRecord` on the public reader, and
 * show only the ones that come back.
 *
 * The lists read the stored datestamps (S-041, D-108: `oai_datestamps`,
 * written by `writeOaiStamps` from the background pass's fingerprints of
 * each record's oai_dc). Nothing here computes a datestamp from record
 * versions any more (S-046): that told a harvester when staff saved anything.
 *
 * Every statement here runs under a server-side time limit (S-043a): the
 * lists' at most 30 seconds (they wait on purpose for a datestamp write in
 * progress), and the one-record reads' and Identify's `timeLimitMs` (5
 * seconds by default), so a slow or locked staff database can't hold an
 * OAI-PMH slot for long. A statement that runs out of time throws an
 * `isDatabaseTimeout` error, which the routes answer `503 busy`. The wait
 * for a free connection and a server that stops answering are bounded by
 * the routes' own pool (`oaiPoolOptions`, S-051).
 */
import { isOrganizationId, isRecordId, isSiteId } from "@oculus/core";
import { oneBelow } from "./catalog.js";
import type { Database, Queryable } from "./client.js";
import { protocolHiddenAmong } from "./public-search.js";
import { sql, type Sql } from "./sql.js";

/** The most candidates one call returns. */
export const MAX_OAI_CANDIDATES = 500;

/** A one-record read's or Identify's statement time limit when none is given (S-043a). */
export const OAI_READ_TIME_LIMIT_MS = 5_000;
/** The longest time limit those reads take. */
const MAX_OAI_READ_TIME_LIMIT_MS = 60_000;

export interface OaiReadOptions {
  /** The read's statement time limit, in whole milliseconds from 1 to 60000. */
  readonly timeLimitMs?: number;
}

/**
 * Runs `work` in a transaction whose statements, lock waits included, are
 * cancelled after the time limit (SQLSTATE 57014, an `isDatabaseTimeout`).
 * Only `statement_timeout`, not `lock_timeout`: a lock wait running out must
 * read as a time limit too, never as a failure. Throws `RangeError` on a
 * limit it couldn't use.
 */
async function bounded<T>(
  db: Database,
  { timeLimitMs = OAI_READ_TIME_LIMIT_MS }: OaiReadOptions,
  work: (tx: Queryable) => Promise<T>,
): Promise<T> {
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_OAI_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError(
      `timeLimitMs must be a whole number from 1 to ${String(MAX_OAI_READ_TIME_LIMIT_MS)}`,
    );
  }
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    return work(tx);
  });
}

/** A datestamp as the database writes it: UTC, whole milliseconds. */
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export interface OaiCandidate {
  readonly id: string;
  /** `YYYY-MM-DDTHH:MM:SS.mmmZ`. */
  readonly stamp: string;
  /**
   * The record has stopped being shown on the site (S-041), or, in a set's
   * list, has left that set (S-299): a deleted header.
   */
  readonly deleted?: boolean;
  /**
   * In the whole list, the set a shown record was in when the pass last ran
   * (S-299, D-345): the collection's record ID. The routes name it in the
   * header only once the collection is checked to be a set now.
   */
  readonly collection?: string;
  /**
   * In the whole list, the record type a shown record had when the pass last
   * ran (S-298, D-478): its key. A record in a set of its own, `type:<key>`.
   */
  readonly recordType?: string;
}

export interface OaiListOptions {
  /** Only records after this one, in (stamp, id) order: a resumption point. */
  readonly after?: OaiCandidate;
  /** Datestamps at or after this instant (an ISO string with `Z`). */
  readonly from?: string;
  /** Datestamps before this instant (exclusive; the caller widens `until`). */
  readonly before?: string;
  /**
   * Only the records of this collection's set (S-281, D-336, as amended by
   * D-345): the rows the background pass last placed in it (the top-level
   * archival unit itself and every record below it, parts through
   * `parent_id` and scans through `represents_id`, each reached through
   * records the site showed, at most `MAX_OAI_SET_DEPTH` steps down), and,
   * marked `deleted`, those that stopped being shown while in it or were
   * moved out of it since (S-299). The routes check that the ID is a set's
   * top on the site before asking. Since S-323 (D-479) a record that was
   * moved out of the set while still shown gets no deleted header there;
   * only one that stopped being shown does.
   */
  readonly collection?: string;
  /**
   * Only the records of this record type's set (S-298, D-478): the rows the
   * pass last saw with that type, shown ones live and ones that stopped
   * being shown as deleted headers. Not with `collection`. The routes
   * check the type is a set on the site before asking.
   */
  readonly recordType?: string;
  readonly limit: number;
  /**
   * The statement time limit, lock waits included (default 30 000 ms, at
   * most 60 000): the routes pass what is left of the page's time (S-051).
   */
  readonly timeLimitMs?: number;
}

function isStamp(value: unknown): value is string {
  return typeof value === "string" && STAMP.test(value) && !Number.isNaN(Date.parse(value));
}

/** A record type's key, as `record_types.key` allows (S-298). */
export function isTypeKey(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9_-]{0,63}$/.test(value);
}

function bad(): never {
  throw new TypeError("invalid OAI-PMH listing arguments");
}

/**
 * Up to `limit` of the site's stored datestamps (S-041, D-108), oldest
 * first (ties by ID), after `after` and within `from`/`before`: records
 * shown on the site, and records that have stopped being shown (`deleted`).
 * Empty until the background pass has stamped the site. Throws `TypeError`
 * on malformed arguments (the routes check theirs first).
 */
export async function listPublishedForOai(
  db: Database,
  organizationId: string,
  siteId: string,
  options: OaiListOptions,
): Promise<OaiCandidate[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const { after, from, before, limit } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_OAI_CANDIDATES) bad();
  if (after !== undefined && (!isRecordId(after.id) || !isStamp(after.stamp))) bad();
  if (from !== undefined && !isStamp(from)) bad();
  if (before !== undefined && !isStamp(before)) bad();
  if (options.collection !== undefined && !isRecordId(options.collection)) bad();
  if (
    options.recordType !== undefined &&
    (!isTypeKey(options.recordType) || options.collection !== undefined)
  ) {
    bad();
  }
  const limitMs = options.timeLimitMs ?? 30_000;
  if (!Number.isInteger(limitMs) || limitMs < 1 || limitMs > MAX_OAI_READ_TIME_LIMIT_MS) bad();
  return db.transaction(async (tx) => {
    // Wait for a datestamp write in progress to commit (SHARE conflicts with
    // its ROW EXCLUSIVE): its rows carry a time from before they could be
    // seen, so a list that ran meanwhile, with a later responseDate, would
    // miss them for good (review of S-041). Bounded by `statement_timeout`
    // alone, which covers lock waits too and reads as a timeout (busy), as
    // `lock_timeout`'s 55P03 would not (S-051).
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`,
    );
    await tx.execute(sql`LOCK TABLE public.oai_datestamps IN SHARE MODE`);
    return listIn(tx, organizationId, siteId, options);
  });
}

async function listIn(
  tx: Queryable,
  organizationId: string,
  siteId: string,
  { after, from, before, collection, recordType, limit }: OaiListOptions,
): Promise<OaiCandidate[]> {
  const rows = await tx.rows<{
    id: string;
    stamp: string;
    deleted: boolean;
    collection: string | null;
    record_type: string | null;
  }>(sql`
    -- S-323 (D-479): in a set's list a deleted header only for a record that
    -- stopped being shown; one moved out of it while still shown is simply no
    -- longer listed (it is live elsewhere in the repository).
    SELECT d.record_id::text AS id,
           d.deleted AS deleted,
           CASE WHEN d.deleted THEN NULL ELSE d.collection_id::text END AS collection,
           CASE WHEN d.deleted THEN NULL ELSE d.record_type_key END AS record_type,
           to_char(d.stamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS stamp
    FROM public.oai_datestamps d
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      ${from === undefined ? sql`` : sql`AND d.stamp >= ${from}::timestamptz`}
      ${before === undefined ? sql`` : sql`AND d.stamp < ${before}::timestamptz`}
      ${
        after === undefined
          ? sql``
          : sql`AND (d.stamp, d.record_id) > (${after.stamp}::timestamptz, ${after.id}::uuid)`
      }
      ${
        collection === undefined
          ? sql``
          : sql`AND (d.collection_id = ${collection}::uuid
                     OR (d.deleted AND d.former_collection_id = ${collection}::uuid))`
      }
      ${recordType === undefined ? sql`` : sql`AND d.record_type_key = ${recordType}`}
    ORDER BY d.stamp, d.record_id
    LIMIT ${limit}`);
  return rows.map((row) =>
    Object.freeze({
      id: row.id,
      stamp: row.stamp,
      ...(row.deleted ? { deleted: true } : {}),
      ...(collection === undefined &&
      recordType === undefined &&
      !row.deleted &&
      row.collection !== null
        ? { collection: row.collection }
        : {}),
      ...(collection === undefined &&
      recordType === undefined &&
      !row.deleted &&
      row.record_type !== null
        ? { recordType: row.record_type }
        : {}),
    }),
  );
}

/** The most steps below a collection a set reaches (S-281): the arrangement's own depth limit. */
export const MAX_OAI_SET_DEPTH = 64;

/**
 * `r` (an archival unit) is a set's top on the site: it has no parent, or
 * its parent isn't a record the site shows (review of S-281). A unit under a
 * hidden or another site's unit looks top-level on the site's pages, so it
 * is a set of its own, or the sets would tell a harvester that it sits
 * under something hidden.
 */
function parentNotShown(siteId: string) {
  return sql`(r.parent_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.oai_datestamps ps
      WHERE ps.organization_id = r.organization_id AND ps.site_id = ${siteId}::uuid
        AND ps.record_id = r.parent_id AND NOT ps.deleted))`;
}

/**
 * Up to `limit` (1 to 100) of the archival units the site shows whose parent it doesn't show
 * (S-281, D-336: OAI-PMH's sets), by ID, after `after`. Candidates only: the
 * routes read each one through the public reader before naming it, as the
 * lists do.
 */
export async function listOaiCollections(
  db: Database,
  organizationId: string,
  siteId: string,
  options: { readonly after?: string; readonly limit: number } & OaiReadOptions,
): Promise<string[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const { after, limit } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  if (after !== undefined && !isRecordId(after)) bad();
  const rows = await bounded(db, options, (tx) =>
    tx.rows<{ id: string }>(sql`
    SELECT d.record_id::text AS id
    FROM public.oai_datestamps d
    JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted AND r.kind = 'archival_unit' AND ${parentNotShown(siteId)}
      ${after === undefined ? sql`` : sql`AND d.record_id > ${after}::uuid`}
    ORDER BY d.record_id
    LIMIT ${limit}`),
  );
  return rows.map((row) => row.id);
}

/** Whether the site shows `recordId` as an archival unit whose parent it doesn't show: a set (S-281). */
export async function isOaiCollection(
  db: Database,
  organizationId: string,
  siteId: string,
  recordId: string,
  options: OaiReadOptions = {},
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return false;
  }
  const rows = await bounded(db, options, (tx) =>
    tx.rows<{ one: number }>(sql`
    SELECT 1 AS one
    FROM public.oai_datestamps d
    JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND d.record_id = ${recordId}::uuid
      AND NOT d.deleted AND r.kind = 'archival_unit' AND ${parentNotShown(siteId)}`),
  );
  return rows.length > 0;
}

/**
 * Stores what the background pass saw of a site (S-041, D-108): every
 * record shown, with a fingerprint of its oai_dc record. A new record, or one
 * whose fingerprint changed or that comes back, gets the time now; a stored
 * record not in `shown` is marked deleted, with the time now. One statement,
 * so the time is the write's own. Returns how many rows moved.
 *
 * `restamp` (S-105): shown records that get the time now whatever their
 * fingerprint. The OAI-PMH lists stepped past them while they were too slow
 * to read, and they read again since, so a harvester asking with `from`
 * must meet them. One not in `shown` is left to the rules above.
 */
export async function writeOaiStamps(
  db: Database,
  organizationId: string,
  siteId: string,
  shown: ReadonlyMap<string, string>,
  restamp: readonly string[] = [],
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  if (restamp.length > MAX_OAI_RESTAMPS) bad();
  const again: string[] = [];
  for (const id of restamp) {
    if (!isRecordId(id)) bad();
    again.push(id);
  }
  const ids: string[] = [];
  const prints: string[] = [];
  for (const [id, print] of shown) {
    if (!isRecordId(id) || !/^[0-9a-f]{64}$/.test(print)) bad();
    ids.push(id);
    prints.push(print);
  }
  return db.transaction(async (tx) => {
    // Bounded (a migration's lock can't hang the pass), and one writer per
    // site at a time across server processes, so two can't deadlock.
    await tx.execute(
      sql`SELECT pg_catalog.set_config('lock_timeout', '30000', true),
                 pg_catalog.set_config('statement_timeout', '60000', true)`,
    );
    await tx.execute(
      sql`SELECT pg_catalog.pg_advisory_xact_lock(hashtextextended(${`oai:${siteId}`}, 0))`,
    );
    // A record a protocol hid since the pass's snapshot stays out (T-172b,
    // D-506): marked deleted, as 0556's trigger left it.
    const hidden = await protocolHiddenAmong(tx, organizationId, ids);
    const keep = ids.map((id) => !hidden.has(id));
    const moved = await writeIn(
      tx,
      organizationId,
      siteId,
      ids.filter((_, i) => keep[i]),
      prints.filter((_, i) => keep[i]),
      again.filter((id) => !hidden.has(id)),
    );
    await placeKinds(tx, organizationId, siteId);
    return (
      moved +
      (await placeInSets(tx, organizationId, siteId)) +
      (await placeTypes(tx, organizationId, siteId))
    );
  });
}

/**
 * Stores the kind of each shown record that has none yet (S-501): the rows
 * this pass just made, and any another version of the server made without
 * one. A record's kind never changes, so this is once a row; no datestamp
 * moves for it, since nothing the public sees did.
 */
async function placeKinds(tx: Queryable, organizationId: string, siteId: string): Promise<void> {
  await tx.execute(sql`
    UPDATE public.oai_datestamps d
    SET kind = r.kind
    FROM public.records r
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted AND d.kind IS NULL
      AND r.organization_id = d.organization_id AND r.id = d.record_id`);
}

/**
 * Works out each shown record's set again (S-299, D-345) after the stamps
 * are written, as `setMembers` once did on every list read (D-336): from
 * each set's top (an archival unit the site shows whose parent it doesn't
 * show) down through parts and scans the site shows, at most
 * `MAX_OAI_SET_DEPTH` steps; a record reached twice is placed by its
 * nearest top (ties by ID). A shown record whose set changed gets the time
 * now (never earlier than the site's latest datestamp), and the set it left
 * is kept as `former_collection_id`, so that set's list gives it a deleted
 * header. Rows marked deleted keep the set they were last shown in.
 * Returns how many rows moved.
 */
async function placeInSets(tx: Queryable, organizationId: string, siteId: string): Promise<number> {
  const [row] = await tx.rows<{ moved: string }>(sql`
    WITH RECURSIVE now_ms(at) AS (
      SELECT greatest(
        date_trunc('milliseconds', clock_timestamp()),
        (SELECT max(d.stamp) + interval '1 millisecond' FROM public.oai_datestamps d
          WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid))
    ),
    members(id, top, depth) AS (
      SELECT d.record_id, d.record_id, 0
      FROM public.oai_datestamps d
      JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted AND r.kind = 'archival_unit' AND ${parentNotShown(siteId)}
      UNION ALL
      SELECT r.id, m.top, m.depth + 1
      FROM members m
      CROSS JOIN ${oneBelow(organizationId, sql`m.id`)} r
      JOIN public.oai_datestamps s ON s.organization_id = ${organizationId}::uuid
        AND s.site_id = ${siteId}::uuid AND s.record_id = r.id AND NOT s.deleted
      WHERE m.depth < ${MAX_OAI_SET_DEPTH}
    ),
    placed AS (
      SELECT DISTINCT ON (id) id, top FROM members ORDER BY id, depth, top
    ),
    wanted AS (
      SELECT d.record_id, p.top
      FROM public.oai_datestamps d
      LEFT JOIN placed p ON p.id = d.record_id
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted
    ),
    changed AS (
      UPDATE public.oai_datestamps d
      SET former_collection_id = coalesce(d.collection_id, d.former_collection_id),
          collection_id = w.top,
          stamp = (SELECT at FROM now_ms)
      FROM wanted w
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND d.record_id = w.record_id AND d.collection_id IS DISTINCT FROM w.top
      RETURNING 1
    )
    SELECT count(*)::text AS moved FROM changed`);
  return Number(row?.moved ?? 0);
}

/**
 * Stores each shown record's record type (S-298, D-478) after the stamps are
 * written: `records.record_type_key` as it is now. A shown record whose type
 * changed (or that is stored for the first time) gets the time now, never
 * earlier than the site's latest datestamp, so an incremental harvest of the
 * type's set sees it arrive. Rows marked deleted keep the type they were last
 * shown with. Returns how many rows moved.
 */
async function placeTypes(tx: Queryable, organizationId: string, siteId: string): Promise<number> {
  const [row] = await tx.rows<{ moved: string }>(sql`
    WITH now_ms(at) AS (
      SELECT greatest(
        date_trunc('milliseconds', clock_timestamp()),
        (SELECT max(d.stamp) + interval '1 millisecond' FROM public.oai_datestamps d
          WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid))
    ),
    changed AS (
      UPDATE public.oai_datestamps d
      SET record_type_key = r.record_type_key, stamp = (SELECT at FROM now_ms)
      FROM public.records r
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted
        AND r.organization_id = d.organization_id AND r.id = d.record_id
        AND d.record_type_key IS DISTINCT FROM r.record_type_key
      RETURNING 1
    )
    SELECT count(*)::text AS moved FROM changed`);
  return Number(row?.moved ?? 0);
}

/** The most records one `writeOaiStamps` call restamps (S-105). */
export const MAX_OAI_RESTAMPS = 1_000;

async function writeIn(
  tx: Queryable,
  organizationId: string,
  siteId: string,
  ids: readonly string[],
  prints: readonly string[],
  restamp: readonly string[],
): Promise<number> {
  const [row] = await tx.rows<{ moved: string }>(sql`
    -- Never earlier than the site's latest datestamp, so a clock stepping
    -- back can't give a change a datestamp harvesters have already passed.
    WITH now_ms(at) AS (
      SELECT greatest(
        date_trunc('milliseconds', clock_timestamp()),
        (SELECT max(d.stamp) + interval '1 millisecond' FROM public.oai_datestamps d
          WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid))
    ),
    incoming(record_id, fingerprint) AS (
      SELECT * FROM unnest(${ids}::uuid[], ${prints}::text[])
    ),
    up AS (
      INSERT INTO public.oai_datestamps AS d
        (organization_id, site_id, record_id, stamp, fingerprint)
      SELECT ${organizationId}::uuid, ${siteId}::uuid, i.record_id, n.at, i.fingerprint
      FROM incoming i CROSS JOIN now_ms n
      ON CONFLICT (organization_id, site_id, record_id) DO UPDATE
        SET stamp = EXCLUDED.stamp, fingerprint = EXCLUDED.fingerprint, deleted = false
        WHERE d.fingerprint <> EXCLUDED.fingerprint OR d.deleted
           OR d.record_id = ANY(${restamp}::uuid[])
      RETURNING 1
    ),
    gone AS (
      UPDATE public.oai_datestamps d SET deleted = true, stamp = (SELECT at FROM now_ms)
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted
        AND NOT EXISTS (SELECT 1 FROM incoming i WHERE i.record_id = d.record_id)
      RETURNING 1
    )
    SELECT ((SELECT count(*) FROM up) + (SELECT count(*) FROM gone))::text AS moved`);
  return Number(row?.moved ?? 0);
}

/**
 * A record's stored datestamp on the site, whether it has stopped being
 * shown, and (shown only) the set the pass last placed it in (S-299).
 */
export async function oaiStoredStamp(
  db: Database,
  organizationId: string,
  siteId: string,
  recordId: string,
  options: OaiReadOptions = {},
): Promise<
  { stamp: string; deleted: boolean; collection?: string; recordType?: string } | undefined
> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return undefined;
  }
  const [row] = await bounded(db, options, (tx) =>
    tx.rows<{
      stamp: string;
      deleted: boolean;
      collection: string | null;
      record_type: string | null;
    }>(sql`
    SELECT d.deleted,
           CASE WHEN d.deleted THEN NULL ELSE d.collection_id::text END AS collection,
           CASE WHEN d.deleted THEN NULL ELSE d.record_type_key END AS record_type,
           to_char(d.stamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS stamp
    FROM public.oai_datestamps d
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND d.record_id = ${recordId}::uuid`),
  );
  if (row === undefined) return undefined;
  return {
    stamp: row.stamp,
    deleted: row.deleted,
    ...(row.collection === null ? {} : { collection: row.collection }),
    ...(row.record_type === null ? {} : { recordType: row.record_type }),
  };
}

/**
 * Up to `limit` (1 to 100) of the record types the site shows records of
 * (S-298, D-478: OAI-PMH's `type:<key>` sets), by key, after `after`, each
 * with its current label (the latest version's, the key when it has none).
 * Candidates only: the routes read a record of each through the public
 * reader before naming it.
 */
export async function listOaiTypes(
  db: Database,
  organizationId: string,
  siteId: string,
  options: { readonly after?: string; readonly limit: number } & OaiReadOptions,
): Promise<{ key: string; label: string }[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const { after, limit } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  if (after !== undefined && !isTypeKey(after)) bad();
  const rows = await bounded(db, options, (tx) =>
    tx.rows<{ key: string; label: string | null }>(sql`
    SELECT k.key, v.definition ->> 'label' AS label
    FROM (
      SELECT DISTINCT d.record_type_key AS key
      FROM public.oai_datestamps d
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted AND d.record_type_key IS NOT NULL
        ${after === undefined ? sql`` : sql`AND d.record_type_key > ${after}`}
      ORDER BY 1
      LIMIT ${limit}
    ) k
    LEFT JOIN LATERAL (
      SELECT definition FROM public.record_type_versions v
      WHERE v.organization_id = ${organizationId}::uuid AND v.key = k.key
      ORDER BY v.version DESC LIMIT 1
    ) v ON true
    ORDER BY k.key`),
  );
  return rows.map((row) => ({ key: row.key, label: row.label ?? row.key }));
}

/** The first record the site shows of a record type (candidates, by ID): the routes read it before naming the set (S-298). */
export async function oaiTypeMembers(
  db: Database,
  organizationId: string,
  siteId: string,
  recordType: string,
  options: { readonly limit: number } & OaiReadOptions,
): Promise<string[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isTypeKey(recordType)) bad();
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 100) bad();
  const rows = await bounded(db, options, (tx) =>
    tx.rows<{ id: string }>(sql`
    SELECT d.record_id::text AS id FROM public.oai_datestamps d
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted AND d.record_type_key = ${recordType}
    ORDER BY d.stamp, d.record_id LIMIT ${options.limit}`),
  );
  return rows.map((row) => row.id);
}

/**
 * What Identify says of the site: its name, and a lower bound for every
 * datestamp (the day before the site was made: a version written in a
 * transaction that started before the site existed can carry an earlier
 * `now()`). Not the earliest
 * record's stamp: that record may be one public output holds back (D-105).
 * Every record on the site was put there by a version written after then.
 */
export async function oaiRepository(
  db: Database,
  organizationId: string,
  siteId: string,
  options: OaiReadOptions = {},
): Promise<{ name: string; earliest: string } | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  const [row] = await bounded(db, options, (tx) =>
    tx.rows<{ name: string; earliest: string }>(sql`
    SELECT s.name,
           to_char(date_trunc('day', s.created_at AT TIME ZONE 'UTC') - interval '1 day',
                   'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS earliest
    FROM public.sites s
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid`),
  );
  return row === undefined ? undefined : { name: row.name, earliest: row.earliest };
}

/** A record a site shows, for its browse page (T-080d1): its ID and when its public output last changed. */
export interface ShownRecord {
  readonly id: string;
  /** `YYYY-MM-DDTHH:MM:SS.mmmZ`. */
  readonly stamp: string;
}

/**
 * Up to `limit` (1 to 100) records the site shows now, as the background
 * pass last stamped them (S-041), newest change first (ties by ID
 * descending), after `before` in that order. Only rows not marked deleted:
 * every ID listed is one whose public output the site showed, so a paging
 * point built from them names nothing that was never public. The caller
 * still reads each one through the public reader before showing it.
 */
export async function listShownOnSite(
  db: Queryable,
  organizationId: string,
  siteId: string,
  options: {
    readonly before?: ShownRecord;
    readonly limit: number;
    /**
     * How many to skip first, 0 to `MAX_SHOWN_OFFSET` (S-193: the browse
     * page's numbered pages). Not with `before`.
     */
    readonly offset?: number;
    /**
     * Leave out a scan whose item is published on the site (S-182): it is
     * shown on its item's page, not as an entry of its own (browse, home).
     */
    readonly skipScans?: boolean;
    /**
     * Only records of these kinds (T-138g: the people and places pages,
     * `agent` or `place`). Candidates still, as ever.
     */
    readonly kinds?: readonly ("agent" | "place")[];
    /** Browse (S-2930): items only (`NOT_AN_ITEM`), those with a picture first. */
    readonly items?: boolean;
  },
): Promise<ShownRecord[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const { before, limit } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  if (before !== undefined && (!isRecordId(before.id) || !isStamp(before.stamp))) bad();
  const offset = options.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_SHOWN_OFFSET) bad();
  if (offset > 0 && before !== undefined) bad();
  if (options.items === true && (before !== undefined || options.kinds !== undefined)) bad();
  const kinds = kindsFilter(options.kinds);
  const rows = await db.rows<{ id: string; stamp: string }>(sql`
    SELECT d.record_id::text AS id,
           to_char(d.stamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS stamp
    FROM public.oai_datestamps d
    ${
      options.items === true
        ? sql`LEFT JOIN public.public_search_documents i
          ON i.organization_id = d.organization_id AND i.site_id = d.site_id
         AND i.record_id = d.record_id`
        : sql``
    }
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted
      ${options.items === true ? itemsOnly() : sql``}
      ${options.skipScans === true ? sql`AND NOT ${scanOfShownItem()}` : sql``}
      ${kinds}
      ${
        before === undefined
          ? sql``
          : sql`AND (d.stamp, d.record_id) < (${before.stamp}::timestamptz, ${before.id}::uuid)`
      }
    ORDER BY ${options.items === true ? sql`coalesce(i.has_image, false) DESC,` : sql``}
             d.stamp DESC, d.record_id DESC
    LIMIT ${limit} OFFSET ${offset}`);
  return rows.map((row) => Object.freeze({ id: row.id, stamp: row.stamp }));
}

/** The most record addresses one sitemap lists (sitemaps.org: 50,000 a file). */
export const MAX_SITEMAP_RECORDS = 50_000;

/**
 * How many records a site's sitemap may list, by the first three characters
 * of their IDs (S-440c): what a sitemap past one file's limit is cut into
 * parts by, so each part is a range of IDs and none is missed or listed
 * twice. Only the datestamps are counted, not whether each record is public
 * this minute (its part checks that), so a count may be a little high. One
 * statement under `timeLimitMs`, in a read-only transaction.
 */
export async function countSitemapRecords(
  db: Database,
  organizationId: string,
  siteId: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<ReadonlyMap<string, number>> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const timeLimitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(timeLimitMs) || timeLimitMs < 1 || timeLimitMs > 60_000) bad();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ prefix: string; n: string }>(sql`
      SELECT left(d.record_id::text, 3) AS prefix, count(*)::text AS n
      FROM public.oai_datestamps d
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted
      GROUP BY 1`);
    return new Map(rows.map((row) => [row.prefix, Number(row.n)]));
  });
}

/** A part of a sitemap: the records whose IDs start with `from` to `to`, three characters each. */
export interface SitemapRange {
  readonly from: string;
  readonly to: string;
}

/**
 * The records a site's sitemap lists (S-440, D-169): those the background
 * pass stamped as shown on the site (`oai_datestamps`, not deleted: what
 * Browse lists, kept in the database, so one-request mode has it too) that
 * are still public on it now (`record_public_on_site`), so a withdrawn or
 * moved record leaves at once, before the next pass. IDs only, by ID, at
 * most `limit` (to `MAX_SITEMAP_RECORDS`). One statement under
 * `timeLimitMs`, in a read-only transaction.
 */
export async function listSitemapRecords(
  db: Database,
  organizationId: string,
  siteId: string,
  options: { readonly limit?: number; readonly timeLimitMs?: number } = {},
): Promise<string[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const limit = options.limit ?? MAX_SITEMAP_RECORDS;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SITEMAP_RECORDS) bad();
  const timeLimitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(timeLimitMs) || timeLimitMs < 1 || timeLimitMs > 60_000) bad();
  // Browse's own rule, loaded when a sitemap is asked for (S-1420): asking
  // `record_public_on_site` of each record cost half a second a thousand.
  const now = (await import("./browse-filters.js")).publicNow(organizationId);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ id: string }>(sql`
      WITH RECURSIVE ${now.from}
      SELECT d.record_id::text AS id
      FROM public.oai_datestamps d
      JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted
        AND ${now.rule}
      ORDER BY d.record_id
      LIMIT ${limit}`);
    return rows.map((row) => row.id).filter((id) => isRecordId(id));
  });
}

/** The first three characters of an ID, as `countSitemapRecords` groups them. */
function isIdStart(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{3}$/.test(value);
}

/** A sitemap day as the database writes it: `YYYY-MM-DD`. */
function isDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * Stores the day each of a site's sitemap addresses last changed (S-440d,
 * D-564), from what the background pass saw: `shown` maps each record shown
 * on the site to a SHA-256 of its public view (`pagePrints`); its public
 * files and the site's live pages are read here. A new item, or one whose
 * fingerprint changed, gets a day in the organization's time zone: a record
 * seen for the first time the day of its OAI datestamp (when it was first
 * shown, or its public record last changed), a changed one today; a page the
 * day its live version was published. A day never moves back. A record no
 * longer shown and a page no longer live lose their rows. One statement, on
 * the staff role, under `timeLimitMs` (60 s by default). Returns how many
 * rows moved.
 */
export async function writeSitemapDays(
  db: Database,
  organizationId: string,
  siteId: string,
  shown: ReadonlyMap<string, string>,
  options: { readonly timeLimitMs?: number } = {},
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const timeLimitMs = options.timeLimitMs ?? 60_000;
  if (!Number.isInteger(timeLimitMs) || timeLimitMs < 1 || timeLimitMs > 600_000) bad();
  const ids: string[] = [];
  const prints: string[] = [];
  for (const [id, print] of shown) {
    if (!isRecordId(id) || !/^[0-9a-f]{64}$/.test(print)) bad();
    ids.push(id);
    prints.push(print);
  }
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    await tx.execute(sql`SELECT pg_catalog.set_config('lock_timeout', '5000', true)`);
    // One pass at a time for a site, as the datestamps.
    await tx.execute(
      sql`SELECT pg_catalog.pg_advisory_xact_lock(hashtextextended(${`sitemap:${siteId}`}, 0))`,
    );
    const [row] = await tx.rows<{ moved: string }>(sql`
      WITH zone AS (
        SELECT o.time_zone AS name FROM public.organizations o WHERE o.id = ${organizationId}::uuid
      ),
      today AS (
        SELECT (clock_timestamp() AT TIME ZONE (SELECT name FROM zone))::date AS day
      ),
      shown AS (
        SELECT x.id, x.print
        FROM unnest(${ids}::uuid[], ${prints}::text[]) AS x(id, print)
      ),
      own AS (
        -- A record: its public view's fingerprint with its public files'
        -- (only what decides what its page shows: never a scan's queue).
        SELECT s.id,
               encode(sha256(convert_to(s.print || '|' || coalesce((
                 -- Only a digital asset has files of its own (the function's
                 -- rule): no call for any other record.
                 SELECT jsonb_agg(jsonb_build_object(
                          'id', f.e -> 'id', 'sha256', f.e -> 'sha256',
                          'mediaType', f.e -> 'mediaType', 'scanState', f.e -> 'scanState',
                          'released', f.e -> 'released', 'adjust', f.e -> 'adjust',
                          'rights', f.e -> 'rights') ORDER BY f.n)::text
                 FROM jsonb_array_elements(public.public_record_files(
                        ${organizationId}::uuid, ${siteId}::uuid, s.id)) WITH ORDINALITY AS f(e, n)
                 WHERE EXISTS (SELECT 1 FROM public.records a
                               WHERE a.organization_id = ${organizationId}::uuid AND a.id = s.id
                                 AND a.kind = 'digital_asset')
               ), '[]'), 'UTF8')), 'hex') AS print,
               least(coalesce(
                 (SELECT (d.stamp AT TIME ZONE (SELECT name FROM zone))::date
                  FROM public.oai_datestamps d
                  WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
                    AND d.record_id = s.id AND NOT d.deleted),
                 (SELECT day FROM today)), (SELECT day FROM today)) AS day
        FROM shown s
      ),
      scans AS (
        -- The scans a record's page shows (S-601): its digital assets shown
        -- on this site, each with its own fingerprint, so a scan added,
        -- changed or withdrawn moves its record's day. One grouping for the
        -- whole pass, not a query per record.
        SELECT a.represents_id AS id,
               string_agg(o.id::text || ':' || o.print, ',' ORDER BY o.id) AS prints
        FROM own o
        JOIN public.records a ON a.organization_id = ${organizationId}::uuid AND a.id = o.id
        WHERE a.kind = 'digital_asset' AND a.represents_id IS NOT NULL
        GROUP BY a.represents_id
      ),
      items AS (
        -- A record without scans keeps the fingerprint it had before S-601.
        SELECT 'record'::text AS kind, o.id,
               CASE WHEN sc.prints IS NULL THEN o.print
                    ELSE encode(sha256(convert_to(o.print || '|scans|' || sc.prints, 'UTF8')), 'hex')
               END AS print,
               o.day
        FROM own o
        LEFT JOIN scans sc ON sc.id = o.id
        UNION ALL
        -- A live page: its own content with the global blocks it places and
        -- its exhibit (T-208a: a changed global block moves the day of the
        -- pages that show it, no other's); the day the site's pages were
        -- last published.
        SELECT 'page'::text, p.id, p.print,
               least((sp.changed_at AT TIME ZONE (SELECT name FROM zone))::date,
                     (SELECT day FROM today))
        FROM public.site_pages sp
        CROSS JOIN LATERAL public.site_page_prints(sp.organization_id, sp.site_id) AS p
        WHERE sp.organization_id = ${organizationId}::uuid AND sp.site_id = ${siteId}::uuid
      ),
      gone AS (
        DELETE FROM public.sitemap_days g
        WHERE g.organization_id = ${organizationId}::uuid AND g.site_id = ${siteId}::uuid
          AND NOT EXISTS (SELECT 1 FROM items i WHERE i.kind = g.item_kind AND i.id = g.item_id)
        RETURNING 1
      ),
      put AS (
        INSERT INTO public.sitemap_days AS m
          (organization_id, site_id, item_kind, item_id, fingerprint, day)
        SELECT ${organizationId}::uuid, ${siteId}::uuid, i.kind, i.id, i.print, i.day FROM items i
        ON CONFLICT (organization_id, site_id, item_kind, item_id) DO UPDATE
          SET fingerprint = EXCLUDED.fingerprint,
              -- A changed record: today; a changed page: its live version's
              -- day. Never earlier than the day it had.
              day = greatest(m.day, CASE WHEN m.item_kind = 'record'
                                         THEN (clock_timestamp() AT TIME ZONE (
                                                 SELECT o.time_zone FROM public.organizations o
                                                 WHERE o.id = ${organizationId}::uuid))::date
                                         ELSE EXCLUDED.day END)
          WHERE m.fingerprint <> EXCLUDED.fingerprint
        RETURNING 1
      )
      SELECT ((SELECT count(*) FROM gone) + (SELECT count(*) FROM put))::text AS moved`);
    return Number(row?.moved ?? "0");
  });
}

/** One record a site's sitemap lists, with the day its public page last changed. */
export interface SitemapRecord {
  readonly id: string;
  /** `YYYY-MM-DD` in the organization's time zone; `null` before the pass has stored one. */
  readonly day: string | null;
}

/**
 * What a site's XML sitemap lists (S-440d, D-564): `listSitemapRecords`'s
 * records, each with its stored day, and each live page's stored day by its
 * ID; with `range`, one part's records only (S-440c). One read-only
 * transaction under `timeLimitMs`.
 */
export async function listSitemapDays(
  db: Database,
  organizationId: string,
  siteId: string,
  options: {
    readonly limit?: number;
    readonly timeLimitMs?: number;
    /** Only the records in this range of IDs (S-440c). */
    readonly range?: SitemapRange;
  } = {},
): Promise<{
  readonly records: readonly SitemapRecord[];
  readonly pageDays: Readonly<Record<string, string>>;
}> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const limit = options.limit ?? MAX_SITEMAP_RECORDS;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SITEMAP_RECORDS) bad();
  const timeLimitMs = options.timeLimitMs ?? 10_000;
  if (!Number.isInteger(timeLimitMs) || timeLimitMs < 1 || timeLimitMs > 60_000) bad();
  const { range } = options;
  if (range !== undefined && !(isIdStart(range.from) && isIdStart(range.to))) bad();
  // Browse's own rule, loaded when a sitemap is asked for (S-1420): asking
  // `record_public_on_site` of each record cost half a second a thousand.
  const now = (await import("./browse-filters.js")).publicNow(organizationId);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ id: string; day: string | null }>(sql`
      WITH RECURSIVE ${now.from}
      SELECT d.record_id::text AS id, to_char(m.day, 'YYYY-MM-DD') AS day
      FROM public.oai_datestamps d
      JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
      LEFT JOIN public.sitemap_days m
        ON m.organization_id = d.organization_id AND m.site_id = d.site_id
       AND m.item_kind = 'record' AND m.item_id = d.record_id
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted
        ${
          range === undefined
            ? sql``
            : sql`AND d.record_id BETWEEN ${`${range.from}00000-0000-0000-0000-000000000000`}::uuid
                AND ${`${range.to}fffff-ffff-ffff-ffff-ffffffffffff`}::uuid`
        }
        AND ${now.rule}
      ORDER BY d.record_id
      LIMIT ${limit}`);
    const pages = await tx.rows<{ id: string; day: string }>(sql`
      SELECT m.item_id::text AS id, to_char(m.day, 'YYYY-MM-DD') AS day
      FROM public.sitemap_days m
      WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ${siteId}::uuid
        AND m.item_kind = 'page'`);
    const pageDays: Record<string, string> = {};
    for (const page of pages) if (isDay(page.day)) pageDays[page.id] = page.day;
    return Object.freeze({
      records: Object.freeze(
        rows
          .filter((row) => isRecordId(row.id))
          .map((row) => Object.freeze({ id: row.id, day: isDay(row.day) ? row.day : null })),
      ),
      pageDays: Object.freeze(pageDays),
    });
  });
}

/**
 * What Browse leaves out (S-2930; John, 2026-12-27: "browse should be items"):
 * the record `r` is a person, group or place, or a collection or series that
 * holds others. They have pages of their own.
 */
export const NOT_AN_ITEM = sql`(r.kind IN ('agent', 'place')
  OR (r.kind = 'archival_unit' AND r.level IN ('fonds', 'collection', 'series')))`;

/**
 * Whether the record `p` is published on the site `site`: kept there, or
 * shown there from another site of the organization (T-122). What a protocol
 * hides isn't asked: the caller lists only what the site showed.
 */
export function publishedOn(site: Sql): Sql {
  return sql`(p.workflow_state = 'published' AND (p.site_id = ${site}
    OR EXISTS (SELECT 1 FROM public.record_site_showings w
               WHERE w.organization_id = p.organization_id AND w.record_id = p.id
                 AND w.site_id = ${site} AND w.home_site_id = p.site_id)))`;
}

/**
 * The scan `r` is of an item published on the site of its row `d`, so it is on
 * that item's page and never a card of its own (S-182), also where the item
 * is shown from another site and its scans with it (S-1561).
 */
export const SCAN_OF_SHOWN_ITEM = sql`(r.kind = 'digital_asset' AND EXISTS (
  SELECT 1 FROM public.records p
  WHERE p.organization_id = r.organization_id AND p.id = r.represents_id
    AND ${publishedOn(sql`d.site_id`)}))`;

const scanOfShownItem = () => sql`EXISTS (
  SELECT 1 FROM public.records r
  WHERE r.organization_id = d.organization_id AND r.id = d.record_id AND ${SCAN_OF_SHOWN_ITEM})`;

const itemsOnly = () => sql`AND NOT EXISTS (
  SELECT 1 FROM public.records r
  WHERE r.organization_id = d.organization_id AND r.id = d.record_id AND ${NOT_AN_ITEM})`;

/**
 * The kinds filter of `listShownOnSite` and `countShownOnSite` (T-138g): the
 * kind stored with each datestamp (S-501), so `oai_datestamps_by_kind`
 * answers it. One kind is asked as `=`, which that index also keeps in order.
 */
function kindsFilter(kinds: readonly string[] | undefined) {
  if (kinds === undefined) return sql``;
  if (kinds.length === 0 || kinds.some((k) => k !== "agent" && k !== "place")) bad();
  const [only, ...others] = kinds;
  return others.length === 0 && only !== undefined
    ? sql`AND d.kind = ${only}`
    : sql`AND d.kind = ANY(${[...kinds]}::text[])`;
}

/** The template a site's public "Books" page lists (T-149e2, D-472). */
export const BOOK_TEMPLATE_KEY = "library-book";
/** The call number fields a "Books" search looks in (T-149e2): starts-with, ignoring case. */
const BOOK_CALL_NUMBER_KEYS = ["local_call_number", "lc_call_number", "dewey_number"] as const;
/** The most characters a "Books" search takes. */
export const MAX_BOOK_SEARCH = 100;

/** `%` and `_` typed into a search, matched as themselves. */
function likeText(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * The library books (T-149e2) the site shows now, as the background pass
 * last stamped them, by title (then ID), `offset` in, at most `limit` (1 to
 * 100). With `q`: only those whose title holds it or whose call number
 * (local, LC or Dewey) starts with it, ignoring case. Candidates only, as
 * `listShownOnSite`'s: a call number matched here may be staff-only, so the
 * caller reads each through the public reader and keeps only those whose
 * public title or call number matches.
 */
export async function listShownBooks(
  db: Queryable,
  organizationId: string,
  siteId: string,
  options: { readonly offset?: number; readonly limit: number; readonly q?: string },
): Promise<{ readonly id: string }[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const { limit } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  const offset = options.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_SHOWN_OFFSET) bad();
  const q = options.q;
  if (q !== undefined && (q === "" || q.length > MAX_BOOK_SEARCH)) bad();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id
    FROM public.oai_datestamps d
    JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted AND r.template_key = ${BOOK_TEMPLATE_KEY}
      ${
        q === undefined
          ? sql``
          : sql`AND (r.title ILIKE ${`%${likeText(q)}%`}
              OR EXISTS (SELECT 1 FROM unnest(${[...BOOK_CALL_NUMBER_KEYS]}::text[]) AS k(key)
                WHERE jsonb_typeof(r.fields -> k.key) = 'string'
                  AND (r.fields ->> k.key) ILIKE ${`${likeText(q)}%`}))`
      }
    ORDER BY lower(r.title), r.id
    OFFSET ${offset} LIMIT ${limit}`);
  return rows.map((row) => ({ id: row.id }));
}

/** How many library books the site shows now (T-149e2), up to `MAX_SHOWN_OFFSET` and one more. */
export async function countShownBooks(
  db: Queryable,
  organizationId: string,
  siteId: string,
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const rows = await db.rows<{ n: string }>(sql`
    SELECT count(*)::text AS n FROM (
      SELECT 1 FROM public.oai_datestamps d
      JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted AND r.template_key = ${BOOK_TEMPLATE_KEY}
      LIMIT ${MAX_SHOWN_OFFSET + 1}) t`);
  return Number(rows[0]?.n ?? "0");
}

/** The template a site's public dictionary lists (T-175a, D-556; core's `DICTIONARY_TEMPLATE_KEY`). */
export const WORD_TEMPLATE_KEY = "dictionary-entry";

/** A dictionary entry's first letter, as the public dictionary's A to Z sorts it. */
const WORD_LETTER = sql`upper(left(btrim(r.title), 1))`;

/** A letter asked of the dictionary: one character, not a space or control. */
function wordLetter(letter: string | undefined): void {
  if (letter === undefined) return;
  // eslint-disable-next-line no-control-regex
  if (Array.from(letter).length !== 1 || /[\s\u0000-\u001f\u007f]/u.test(letter)) bad();
}

/**
 * The dictionary entries (T-175b) the site shows now, as the background
 * pass last stamped them, by title (then ID), `offset` in, at most `limit`
 * (1 to 100); with `letter`, only those whose title starts with it (upper
 * case). Candidates only, as `listShownOnSite`'s: the caller reads each
 * through the public reader.
 */
export async function listShownWords(
  db: Queryable,
  organizationId: string,
  siteId: string,
  options: { readonly offset?: number; readonly limit: number; readonly letter?: string },
): Promise<{ readonly id: string }[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const { limit, letter } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  const offset = options.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_SHOWN_OFFSET) bad();
  wordLetter(letter);
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id
    FROM public.oai_datestamps d
    JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted AND r.template_key = ${WORD_TEMPLATE_KEY}
      ${letter === undefined ? sql`` : sql`AND ${WORD_LETTER} = upper(${letter}::text)`}
    ORDER BY lower(r.title), r.id
    OFFSET ${offset} LIMIT ${limit}`);
  return rows.map((row) => ({ id: row.id }));
}

/** How many dictionary entries the site shows now (with `letter`, starting with it), up to `MAX_SHOWN_OFFSET` and one more. */
export async function countShownWords(
  db: Queryable,
  organizationId: string,
  siteId: string,
  letter?: string,
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  wordLetter(letter);
  const rows = await db.rows<{ n: string }>(sql`
    SELECT count(*)::text AS n FROM (
      SELECT 1 FROM public.oai_datestamps d
      JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted AND r.template_key = ${WORD_TEMPLATE_KEY}
        ${letter === undefined ? sql`` : sql`AND ${WORD_LETTER} = upper(${letter}::text)`}
      LIMIT ${MAX_SHOWN_OFFSET + 1}) t`);
  return Number(rows[0]?.n ?? "0");
}

/** The first letters of the dictionary entries the site shows now (T-175b), in order: the A to Z's links. */
export async function shownWordLetters(
  db: Queryable,
  organizationId: string,
  siteId: string,
): Promise<string[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const rows = await db.rows<{ letter: string }>(sql`
    SELECT DISTINCT ${WORD_LETTER} AS letter
    FROM public.oai_datestamps d
    JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted AND r.template_key = ${WORD_TEMPLATE_KEY} AND btrim(r.title) <> ''
    ORDER BY 1
    LIMIT 200`);
  return rows.map((row) => row.letter);
}

/**
 * The word lists of the dictionary (T-175b): the units the site shows now
 * that hold at least one dictionary entry it shows, by title, at most
 * `limit` (1 to 100). Candidates only: the caller reads each through the
 * public reader.
 */
export async function listShownWordLists(
  db: Queryable,
  organizationId: string,
  siteId: string,
  limit: number,
): Promise<{ readonly id: string }[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT p.id::text AS id
    FROM public.oai_datestamps pd
    JOIN public.records p ON p.organization_id = pd.organization_id AND p.id = pd.record_id
    WHERE pd.organization_id = ${organizationId}::uuid AND pd.site_id = ${siteId}::uuid
      AND NOT pd.deleted AND p.template_key <> ${WORD_TEMPLATE_KEY}
      AND EXISTS (
        SELECT 1 FROM public.oai_datestamps d
        JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
        WHERE d.organization_id = pd.organization_id AND d.site_id = pd.site_id
          AND NOT d.deleted AND r.template_key = ${WORD_TEMPLATE_KEY} AND r.parent_id = p.id)
    ORDER BY lower(p.title), p.id
    LIMIT ${limit}`);
  return rows.map((row) => ({ id: row.id }));
}

/** The furthest `listShownOnSite` skips (S-193): 10,000 records in. */
export const MAX_SHOWN_OFFSET = 10_000;

/**
 * How many records the site shows now, as `listShownOnSite` lists them
 * (S-193: the browse page's page count), counting no further than
 * `MAX_SHOWN_OFFSET` + 1. A candidate count: a record that stopped being
 * public since the last pass still counts until the next pass.
 */
export async function countShownOnSite(
  db: Queryable,
  organizationId: string,
  siteId: string,
  options: {
    readonly skipScans?: boolean;
    readonly kinds?: readonly ("agent" | "place")[];
    /** Browse's items only (S-2930). */
    readonly items?: boolean;
  } = {},
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const kinds = kindsFilter(options.kinds);
  const rows = await db.rows<{ n: string }>(sql`
    SELECT count(*)::text AS n FROM (
      SELECT 1 FROM public.oai_datestamps d
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted
        ${options.items === true ? itemsOnly() : sql``}
        ${options.skipScans === true ? sql`AND NOT ${scanOfShownItem()}` : sql``}
        ${kinds}
      LIMIT ${MAX_SHOWN_OFFSET + 1}) t`);
  return Number(rows[0]?.n ?? "0");
}

/** The most records picked at random at once (S-1004: a saved page carries 40). */
const MAX_RANDOM_SHOWN = 60;

/**
 * A few records the site shows, picked at random (S-189: the home page's
 * "From the collection"), leaving out scans whose item is published on the
 * site. Candidates only, as `listShownOnSite`: each is read again through
 * the public reader before anything of it is shown.
 */
export async function listRandomShownOnSite(
  db: Queryable,
  organizationId: string,
  siteId: string,
  limit: number,
  /** Only records of this kind (S-189b's "Random items" block); left out, any. */
  kind?: "object" | "archival_unit" | "agent" | "place" | "event",
): Promise<string[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RANDOM_SHOWN) bad();
  if (
    kind !== undefined &&
    !["object", "archival_unit", "agent", "place", "event"].includes(kind)
  ) {
    bad();
  }
  const rows = await db.rows<{ id: string }>(sql`
    SELECT d.record_id::text AS id
    FROM public.oai_datestamps d
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted
      AND NOT ${scanOfShownItem()}
      ${
        kind === undefined
          ? sql``
          : sql`AND EXISTS (
              SELECT 1 FROM public.records k
              WHERE k.organization_id = d.organization_id AND k.id = d.record_id
                AND k.kind = ${kind})`
      }
    ORDER BY random()
    LIMIT ${limit}`);
  return rows.map((row) => row.id);
}

/**
 * The records beside one in the archival unit it is in, and that unit
 * (S-1020: an item page's "More from this collection"): those after it in
 * the order they were added, then from the start, scans left out. Only when
 * the record and its unit are published on the site. Candidates only, as
 * `listShownOnSite`: the unit and each record are read again through the
 * public reader before anything of them is shown.
 */
export async function listBesideOnSite(
  db: Queryable,
  organizationId: string,
  siteId: string,
  recordId: string,
  limit: number,
): Promise<{ readonly parentId: string; readonly ids: readonly string[] } | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) bad();
  if (!Number.isInteger(limit) || limit < 1 || limit > 24) bad();
  const rows = await db.rows<{ id: string; parent: string }>(sql`
    SELECT s.id::text AS id, p.id::text AS parent
    FROM public.records me
    JOIN public.records p ON p.organization_id = me.organization_id AND p.id = me.parent_id
    JOIN public.records s ON s.organization_id = p.organization_id AND s.parent_id = p.id
    JOIN public.oai_datestamps d
      ON d.organization_id = s.organization_id AND d.site_id = ${siteId}::uuid
        AND d.record_id = s.id AND NOT d.deleted
    WHERE me.organization_id = ${organizationId}::uuid AND me.id = ${recordId}::uuid
      AND me.site_id = ${siteId}::uuid AND me.workflow_state = 'published'
      AND p.kind = 'archival_unit' AND p.site_id = ${siteId}::uuid
      AND p.workflow_state = 'published'
      AND s.id <> me.id AND s.kind <> 'digital_asset' AND s.workflow_state = 'published'
    ORDER BY (s.created_at, s.id) < (me.created_at, me.id), s.created_at, s.id
    LIMIT ${limit}`);
  const parentId = rows[0]?.parent;
  return parentId === undefined ? undefined : { parentId, ids: rows.map((row) => row.id) };
}
