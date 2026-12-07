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
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";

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
  /** The record has stopped being shown on the site (S-041): a deleted header. */
  readonly deleted?: boolean;
}

export interface OaiListOptions {
  /** Only records after this one, in (stamp, id) order: a resumption point. */
  readonly after?: OaiCandidate;
  /** Datestamps at or after this instant (an ISO string with `Z`). */
  readonly from?: string;
  /** Datestamps before this instant (exclusive; the caller widens `until`). */
  readonly before?: string;
  /**
   * Only the records of this collection's set (S-281, D-336): the top-level
   * archival unit itself and every record below it (parts through
   * `parent_id`, scans through `represents_id`), each reached through
   * records the site shows, at most `MAX_OAI_SET_DEPTH`
   * steps down. Records that stopped being shown aren't listed in a set.
   * Nothing when the ID isn't a set's top on the site.
   */
  readonly collection?: string;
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
  { after, from, before, collection, limit }: OaiListOptions,
): Promise<OaiCandidate[]> {
  const rows = await tx.rows<{ id: string; stamp: string; deleted: boolean }>(sql`
    ${collection === undefined ? sql`` : setMembers(organizationId, siteId, collection)}
    SELECT d.record_id::text AS id, d.deleted,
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
      ${collection === undefined ? sql`` : sql`AND d.record_id IN (SELECT id FROM members)`}
    ORDER BY d.stamp, d.record_id
    LIMIT ${limit}`);
  return rows.map((row) =>
    Object.freeze({ id: row.id, stamp: row.stamp, ...(row.deleted ? { deleted: true } : {}) }),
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
 * `WITH RECURSIVE members(id)`: a collection's set on the site (S-281,
 * D-336). It starts from the collection only while the site shows it as a
 * set's top (`parentNotShown`), and goes down only through records the site
 * shows now (rows not deleted), so a part under a unit the site doesn't show
 * isn't in the set (it is a set's top itself), and a withdrawn record, which
 * staff may since have filed anywhere, never names a set (review of S-281):
 * the set says no more of where a record sits than the site's own pages do.
 */
function setMembers(organizationId: string, siteId: string, collection: string) {
  return sql`WITH RECURSIVE members(id, deleted, depth) AS (
      SELECT c.record_id, false, 0
      FROM public.oai_datestamps c
      JOIN public.records r ON r.organization_id = c.organization_id AND r.id = c.record_id
      WHERE c.organization_id = ${organizationId}::uuid AND c.site_id = ${siteId}::uuid
        AND c.record_id = ${collection}::uuid AND NOT c.deleted
        AND r.kind = 'archival_unit' AND ${parentNotShown(siteId)}
      UNION ALL
      SELECT r.id, s.deleted, m.depth + 1
      FROM members m
      JOIN public.records r ON r.organization_id = ${organizationId}::uuid
        AND (r.parent_id = m.id OR r.represents_id = m.id)
      JOIN public.oai_datestamps s ON s.organization_id = r.organization_id
        AND s.site_id = ${siteId}::uuid AND s.record_id = r.id AND NOT s.deleted
      WHERE m.depth < ${MAX_OAI_SET_DEPTH}
    )`;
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
    return writeIn(tx, organizationId, siteId, ids, prints, again);
  });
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

/** A record's stored datestamp on the site, and whether it has stopped being shown. */
export async function oaiStoredStamp(
  db: Database,
  organizationId: string,
  siteId: string,
  recordId: string,
  options: OaiReadOptions = {},
): Promise<{ stamp: string; deleted: boolean } | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return undefined;
  }
  const [row] = await bounded(db, options, (tx) =>
    tx.rows<{ stamp: string; deleted: boolean }>(sql`
    SELECT d.deleted,
           to_char(d.stamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS stamp
    FROM public.oai_datestamps d
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND d.record_id = ${recordId}::uuid`),
  );
  return row === undefined ? undefined : { stamp: row.stamp, deleted: row.deleted };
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
  },
): Promise<ShownRecord[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const { before, limit } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) bad();
  if (before !== undefined && (!isRecordId(before.id) || !isStamp(before.stamp))) bad();
  const offset = options.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_SHOWN_OFFSET) bad();
  if (offset > 0 && before !== undefined) bad();
  const rows = await db.rows<{ id: string; stamp: string }>(sql`
    SELECT d.record_id::text AS id,
           to_char(d.stamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS stamp
    FROM public.oai_datestamps d
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted
      ${
        options.skipScans === true
          ? sql`AND NOT EXISTS (
              SELECT 1 FROM public.records a
              JOIN public.records p ON p.organization_id = a.organization_id AND p.id = a.represents_id
              WHERE a.organization_id = d.organization_id AND a.id = d.record_id
                AND a.kind = 'digital_asset'
                AND p.workflow_state = 'published' AND p.site_id = d.site_id)`
          : sql``
      }
      ${
        before === undefined
          ? sql``
          : sql`AND (d.stamp, d.record_id) < (${before.stamp}::timestamptz, ${before.id}::uuid)`
      }
    ORDER BY d.stamp DESC, d.record_id DESC
    LIMIT ${limit} OFFSET ${offset}`);
  return rows.map((row) => Object.freeze({ id: row.id, stamp: row.stamp }));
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
  options: { readonly skipScans?: boolean } = {},
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const rows = await db.rows<{ n: string }>(sql`
    SELECT count(*)::text AS n FROM (
      SELECT 1 FROM public.oai_datestamps d
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND NOT d.deleted
        ${
          options.skipScans === true
            ? sql`AND NOT EXISTS (
                SELECT 1 FROM public.records a
                JOIN public.records p ON p.organization_id = a.organization_id AND p.id = a.represents_id
                WHERE a.organization_id = d.organization_id AND a.id = d.record_id
                  AND a.kind = 'digital_asset'
                  AND p.workflow_state = 'published' AND p.site_id = d.site_id)`
            : sql``
        }
      LIMIT ${MAX_SHOWN_OFFSET + 1}) t`);
  return Number(rows[0]?.n ?? "0");
}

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
): Promise<string[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  if (!Number.isInteger(limit) || limit < 1 || limit > 24) bad();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT d.record_id::text AS id
    FROM public.oai_datestamps d
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
      AND NOT d.deleted
      AND NOT EXISTS (
        SELECT 1 FROM public.records a
        JOIN public.records p ON p.organization_id = a.organization_id AND p.id = a.represents_id
        WHERE a.organization_id = d.organization_id AND a.id = d.record_id
          AND a.kind = 'digital_asset'
          AND p.workflow_state = 'published' AND p.site_id = d.site_id)
    ORDER BY random()
    LIMIT ${limit}`);
  return rows.map((row) => row.id);
}
