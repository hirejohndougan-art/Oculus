/**
 * BagIt export (T-144b5, D-547; migration 0579, built as 0538): the organization's
 * full-bags setting, the bags asked for, their work lists and the entries
 * written, read and written for the bag builder (packages/api) and the
 * Bags routes. STAFF ONLY: the public reader has no privilege on these
 * tables. Loaded on demand (`@oculus/db/on-demand`), never at start-up.
 */
import { isOrganizationId, isRecordId, type OrganizationId, type RecordId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";

export type BagContents = "public" | "full";
export type BagScope = "record" | "collection" | "site";
export type BagState = "waiting" | "building" | "done" | "failed" | "removed";

/** The most records one bag holds; a larger one fails as `too_many_records`. */
export const MAX_BAG_RECORDS = 100_000;
/** How many steps down a collection is followed. */
export const MAX_BAG_DEPTH = 64;
/** How long a run holds a bag before another may take it up, in seconds. */
export const BAG_LEASE_SECONDS = 600;
/** Finished bags are let go of after this many days. */
export const BAG_KEEP_DAYS = 14;

export interface BagSettings {
  readonly fullBags: boolean;
  /** 0 when never saved. */
  readonly version: number;
  readonly changedAt: string | null;
}

export interface Bag {
  readonly organizationId: OrganizationId;
  readonly id: string;
  readonly scope: BagScope;
  readonly recordId: RecordId | null;
  readonly siteId: string | null;
  readonly contents: BagContents;
  readonly state: BagState;
  readonly name: string;
  readonly askedBy: string;
  readonly askedAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly records: number;
  readonly payloadFiles: number;
  readonly payloadBytes: number;
  readonly writtenBytes: number;
  readonly bytes: number | null;
  readonly failure: string | null;
  /** The token of the run holding it (set by `claimBag`); every write of that run names it. */
  readonly leaseToken: string | null;
  /** Runs in a row that took it up without committing a record. */
  readonly attempts: number;
}

export interface BagEntryRow {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly sha512: string;
}

interface BagRow {
  organization_id: string;
  id: string;
  scope: BagScope;
  record_id: string | null;
  site_id: string | null;
  contents: BagContents;
  state: BagState;
  name: string;
  asked_by: string;
  asked_at: string;
  started_at: string | null;
  finished_at: string | null;
  records: number;
  payload_files: number;
  payload_bytes: string;
  written_bytes: string;
  bytes: string | null;
  failure: string | null;
  lease_token: string | null;
  attempts: number;
}

const BAG_COLUMNS = sql`organization_id::text, id::text, scope, record_id::text, site_id::text,
  contents, state, name, asked_by,
  to_char(asked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS asked_at,
  to_char(started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
  to_char(finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at,
  records, payload_files, payload_bytes::text, written_bytes::text, bytes::text, failure,
  lease_token::text, attempts`;

function bagOf(row: BagRow): Bag {
  return Object.freeze({
    organizationId: row.organization_id as OrganizationId,
    id: row.id,
    scope: row.scope,
    recordId: row.record_id as RecordId | null,
    siteId: row.site_id,
    contents: row.contents,
    state: row.state,
    name: row.name,
    askedBy: row.asked_by,
    askedAt: row.asked_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    records: row.records,
    payloadFiles: row.payload_files,
    payloadBytes: Number(row.payload_bytes),
    writtenBytes: Number(row.written_bytes),
    bytes: row.bytes === null ? null : Number(row.bytes),
    failure: row.failure,
    leaseToken: row.lease_token,
    attempts: row.attempts,
  });
}

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** The organization's setting: full bags off until saved on. */
export async function readBagSettings(
  q: Queryable,
  organizationId: OrganizationId,
): Promise<BagSettings> {
  org(organizationId);
  const rows = await q.rows<{ full_bags: boolean; version: number; changed_at: string }>(sql`
    SELECT full_bags, version,
      to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS changed_at
    FROM public.bag_settings WHERE organization_id = ${organizationId}::uuid`);
  const row = rows[0];
  return Object.freeze(
    row === undefined
      ? { fullBags: false, version: 0, changedAt: null }
      : { fullBags: row.full_bags, version: row.version, changedAt: row.changed_at },
  );
}

/**
 * Saves the setting when `version` is the one saved now (0: never saved);
 * `"conflict"` otherwise. Writes `full_bags_on` or `full_bags_off` to the
 * log when it changes.
 */
export async function writeBagSettings(
  q: Queryable,
  organizationId: OrganizationId,
  fullBags: boolean,
  version: number,
  actor: string,
): Promise<BagSettings | "conflict"> {
  org(organizationId);
  const now = await readBagSettings(q, organizationId);
  if (now.version !== version) return "conflict";
  let changed: number;
  if (version === 0) {
    changed = await q.execute(sql`
      INSERT INTO public.bag_settings (organization_id, full_bags, version, changed_by)
      VALUES (${organizationId}::uuid, ${fullBags}, 1, ${actor})
      ON CONFLICT (organization_id) DO NOTHING`);
  } else {
    changed = await q.execute(sql`
      UPDATE public.bag_settings
      SET full_bags = ${fullBags}, version = version + 1, changed_by = ${actor},
          changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND version = ${version}`);
  }
  if (changed !== 1) return "conflict";
  if (now.fullBags !== fullBags) {
    await insertBagEvent(
      q,
      organizationId,
      null,
      fullBags ? "full_bags_on" : "full_bags_off",
      actor,
    );
  }
  return readBagSettings(q, organizationId);
}

/** Whether this person's download of the bag was already logged (once each). */
export async function bagDownloadLogged(q: Queryable, bag: Bag, actor: string): Promise<boolean> {
  const rows = await q.rows<{ logged: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.bag_export_events
      WHERE organization_id = ${bag.organizationId}::uuid AND bag_id = ${bag.id}::uuid
        AND kind = 'downloaded' AND actor = ${actor}) AS logged`);
  return rows[0]?.logged === true;
}

export async function insertBagEvent(
  q: Queryable,
  organizationId: OrganizationId,
  bagId: string | null,
  kind: "asked" | "downloaded" | "removed" | "full_bags_on" | "full_bags_off",
  actor: string,
): Promise<void> {
  await q.execute(sql`
    INSERT INTO public.bag_export_events (organization_id, id, bag_id, kind, actor)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${bagId}::uuid, ${kind}, ${actor})`);
}

export interface BagRequest {
  readonly organizationId: OrganizationId;
  readonly id: string;
  readonly scope: BagScope;
  readonly recordId: RecordId | null;
  readonly siteId: string | null;
  readonly contents: BagContents;
  readonly name: string;
  readonly askedBy: string;
}

/**
 * Asks for a bag; `"busy"` while the organization has one unfinished (one
 * at a time). The caller checks the record or site and the setting.
 */
export async function askForBag(q: Queryable, request: BagRequest): Promise<Bag | "busy"> {
  org(request.organizationId);
  const rows = await q.rows<BagRow>(sql`
    INSERT INTO public.bag_exports
      (organization_id, id, scope, record_id, site_id, contents, name, asked_by)
    VALUES (${request.organizationId}::uuid, ${request.id}::uuid, ${request.scope},
      ${request.recordId}::uuid, ${request.siteId}::uuid, ${request.contents}, ${request.name},
      ${request.askedBy})
    ON CONFLICT (organization_id) WHERE state IN ('waiting', 'building') DO NOTHING
    RETURNING ${BAG_COLUMNS}`);
  const row = rows[0];
  if (row === undefined) return "busy";
  await insertBagEvent(q, request.organizationId, request.id, "asked", request.askedBy);
  return bagOf(row);
}

/** The organization's bags, newest first. */
export async function listBags(
  q: Queryable,
  organizationId: OrganizationId,
  limit = 50,
): Promise<readonly Bag[]> {
  org(organizationId);
  const rows = await q.rows<BagRow>(sql`
    SELECT ${BAG_COLUMNS} FROM public.bag_exports
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY asked_at DESC, id LIMIT ${Math.max(1, Math.min(200, limit))}`);
  return Object.freeze(rows.map(bagOf));
}

export async function readBag(
  q: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<Bag | undefined> {
  org(organizationId);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    return undefined;
  }
  const rows = await q.rows<BagRow>(sql`
    SELECT ${BAG_COLUMNS} FROM public.bag_exports
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
  const row = rows[0];
  return row === undefined ? undefined : bagOf(row);
}

/** Bags whose file is let go of: finished more than `BAG_KEEP_DAYS` ago, or full bags once full bags are off. */
const TO_REMOVE = sql`b.state = 'done'
  AND (b.finished_at < clock_timestamp() - make_interval(days => ${BAG_KEEP_DAYS})
       OR (b.contents = 'full' AND NOT coalesce((SELECT s.full_bags FROM public.bag_settings s
                                                 WHERE s.organization_id = b.organization_id), false)))`;

/** Whether the job has anything to do (most runs: no), without touching any file. */
export async function bagWorkWaiting(db: Queryable): Promise<boolean> {
  const rows = await db.rows<{ waiting: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM public.bag_exports b
      WHERE (b.state IN ('waiting', 'building')
             AND (b.lease_until IS NULL OR b.lease_until < clock_timestamp()))
         OR (${TO_REMOVE})
    ) AS waiting`);
  return rows[0]?.waiting === true;
}

/**
 * Takes up the unfinished bag no other run holds that was taken up longest
 * ago (so several organizations' bags take turns), for
 * `BAG_LEASE_SECONDS`, with a new token: marks it building, counts the
 * attempt and returns it; `undefined` when there is none.
 */
export async function claimBag(db: Database): Promise<Bag | undefined> {
  return db.transaction(async (tx) => {
    const rows = await tx.rows<BagRow>(sql`
      UPDATE public.bag_exports b
      SET state = 'building', started_at = coalesce(b.started_at, clock_timestamp()),
          lease_until = clock_timestamp() + make_interval(secs => ${BAG_LEASE_SECONDS}),
          lease_token = gen_random_uuid(), claimed_at = clock_timestamp(),
          attempts = b.attempts + 1
      FROM (
        SELECT organization_id AS next_organization, id AS next_id FROM public.bag_exports
        WHERE state IN ('waiting', 'building')
          AND (lease_until IS NULL OR lease_until < clock_timestamp())
        ORDER BY claimed_at NULLS FIRST, asked_at, id
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      ) AS next
      WHERE b.organization_id = next.next_organization AND b.id = next.next_id
      RETURNING ${BAG_COLUMNS}`);
    const row = rows[0];
    return row === undefined ? undefined : bagOf(row);
  });
}

/** Holds the bag for another lease; false when this run no longer holds it. */
export async function renewBagLease(q: Queryable, bag: Bag): Promise<boolean> {
  const n = await q.execute(sql`
    UPDATE public.bag_exports
    SET lease_until = clock_timestamp() + make_interval(secs => ${BAG_LEASE_SECONDS})
    WHERE organization_id = ${bag.organizationId}::uuid AND id = ${bag.id}::uuid
      AND state = 'building' AND lease_token = ${bag.leaseToken}::uuid`);
  return n === 1;
}

/** Lets another run take the bag up at once (this run's time is over). */
export async function releaseBag(q: Queryable, bag: Bag): Promise<void> {
  await q.execute(sql`
    UPDATE public.bag_exports SET lease_until = NULL, lease_token = NULL
    WHERE organization_id = ${bag.organizationId}::uuid AND id = ${bag.id}::uuid
      AND state = 'building' AND lease_token = ${bag.leaseToken}::uuid`);
}

/** Whether the organization allows full bags now. */
export async function fullBagsOn(q: Queryable, organizationId: OrganizationId): Promise<boolean> {
  return (await readBagSettings(q, organizationId)).fullBags;
}

/** Whether the bag's work list was made (it is made once, when it is first taken up). */
export async function bagListed(q: Queryable, bag: Bag): Promise<boolean> {
  const rows = await q.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.bag_export_items
    WHERE organization_id = ${bag.organizationId}::uuid AND bag_id = ${bag.id}::uuid
    LIMIT 1`);
  return (rows[0]?.n ?? 0) > 0;
}

/** The records a site shows whose home is another site (S-539): its organization's own, or shared. */
const shownFromElsewhere = (bag: Bag) => sql`
  SELECT r.organization_id, r.id, r.site_id, r.created_at
  FROM public.record_site_showings w
  JOIN public.records r ON r.organization_id = w.organization_id AND r.id = w.record_id
  WHERE w.organization_id = ${bag.organizationId}::uuid AND w.site_id = ${bag.siteId}::uuid
  UNION
  SELECT r.organization_id, r.id, r.site_id, r.created_at
  FROM public.record_shares sh
  JOIN public.records r ON r.organization_id = sh.organization_id AND r.id = sh.record_id
  WHERE sh.target_organization_id = ${bag.organizationId}::uuid
    AND sh.target_site_id = ${bag.siteId}::uuid AND sh.state = 'accepted'`;

/**
 * Makes the bag's work list: the records it may hold, in order (a
 * collection's top first, each record before what is filed under it, a
 * record's digital assets after it). Candidates only: the builder reads
 * each one again (a public bag through the public reader, which leaves out
 * anything not public on the site). A public site's list also names what
 * the site shows of others (S-539): records of the organization's other
 * sites shown there, records shared into it from any site and accepted
 * there, and the digital assets of both. Returns how many, or `"too_many"`
 * (more than `MAX_BAG_RECORDS`; nothing is listed) or `"none"`.
 */
export async function listBagRecords(
  q: Queryable,
  bag: Bag,
): Promise<number | "too_many" | "none"> {
  const o = bag.organizationId;
  let candidates;
  if (bag.scope === "site") {
    candidates =
      bag.contents === "public"
        ? sql`SELECT r.id, 0 AS depth, r.created_at FROM public.records r
              WHERE r.organization_id = ${o}::uuid AND r.site_id = ${bag.siteId}::uuid
              UNION ALL
              SELECT i.id, 1, i.created_at FROM (${shownFromElsewhere(bag)}) AS i
              UNION ALL
              SELECT a.id, 2, a.created_at FROM (${shownFromElsewhere(bag)}) AS i
              JOIN public.records a
                ON a.organization_id = i.organization_id AND a.represents_id = i.id
              WHERE a.kind = 'digital_asset' AND a.site_id = i.site_id`
        : sql`SELECT r.id, 0 AS depth, r.created_at FROM public.records r
              WHERE r.organization_id = ${o}::uuid`;
  } else {
    if (bag.recordId === null || !isRecordId(bag.recordId)) return "none";
    const below =
      bag.scope === "collection"
        ? sql`UNION ALL
              SELECT r.id, t.depth + 1, r.created_at FROM public.records r
              JOIN tree t ON r.parent_id = t.id
              WHERE r.organization_id = ${o}::uuid AND t.depth < ${MAX_BAG_DEPTH}`
        : sql``;
    candidates = sql`
      WITH RECURSIVE tree(id, depth, created_at) AS (
        SELECT r.id, 0, r.created_at FROM public.records r
        WHERE r.organization_id = ${o}::uuid AND r.id = ${bag.recordId}::uuid
        ${below}
      )
      SELECT id, depth, created_at FROM tree
      UNION ALL
      SELECT a.id, t.depth + 1, a.created_at FROM public.records a
      JOIN tree t ON a.represents_id = t.id
      WHERE a.organization_id = ${o}::uuid`;
  }
  const counted = await q.rows<{ n: number }>(sql`
    SELECT count(DISTINCT c.id)::integer AS n FROM (${candidates}) AS c`);
  const n = counted[0]?.n ?? 0;
  if (n === 0) return "none";
  if (n > MAX_BAG_RECORDS) return "too_many";
  await q.execute(sql`
    INSERT INTO public.bag_export_items (organization_id, bag_id, position, record_id)
    SELECT ${o}::uuid, ${bag.id}::uuid, row_number() OVER (ORDER BY depth, created_at, id), id
    FROM (SELECT DISTINCT ON (c.id) c.id, c.depth, c.created_at
          FROM (${candidates}) AS c ORDER BY c.id, c.depth) AS one`);
  return n;
}

/** The next records of the work list not yet written, in order. */
export async function waitingBagRecords(
  q: Queryable,
  bag: Bag,
  limit: number,
): Promise<readonly RecordId[]> {
  const rows = await q.rows<{ record_id: string }>(sql`
    SELECT record_id::text FROM public.bag_export_items
    WHERE organization_id = ${bag.organizationId}::uuid AND bag_id = ${bag.id}::uuid AND NOT done
    ORDER BY position LIMIT ${Math.max(1, Math.min(500, limit))}`);
  return Object.freeze(rows.map((r) => r.record_id as RecordId));
}

/**
 * Commits one record's step: its entries (none for a record left out), the
 * record marked done, the counts and how much of the file is now written.
 * Refused (false) when the bag is no longer this run's to build.
 */
export async function commitBagRecord(
  q: Queryable,
  bag: Bag,
  recordId: RecordId,
  entries: readonly BagEntryRow[],
  writtenBytes: number,
  payload: { readonly files: number; readonly bytes: number },
  counted: boolean,
): Promise<boolean> {
  const held = await q.rows<{ id: string }>(sql`
    SELECT id::text FROM public.bag_exports
    WHERE organization_id = ${bag.organizationId}::uuid AND id = ${bag.id}::uuid
      AND state = 'building' AND lease_token = ${bag.leaseToken}::uuid FOR UPDATE`);
  if (held.length === 0) return false;
  for (const e of entries) {
    await q.execute(sql`
      INSERT INTO public.bag_export_entries
        (organization_id, bag_id, path, byte_size, sha256, sha512)
      VALUES (${bag.organizationId}::uuid, ${bag.id}::uuid, ${e.path}, ${e.bytes}, ${e.sha256},
        ${e.sha512})`);
  }
  await q.execute(sql`
    UPDATE public.bag_export_items SET done = true
    WHERE organization_id = ${bag.organizationId}::uuid AND bag_id = ${bag.id}::uuid
      AND record_id = ${recordId}::uuid`);
  await q.execute(sql`
    UPDATE public.bag_exports
    SET written_bytes = ${writtenBytes}, records = records + ${counted ? 1 : 0},
        payload_files = payload_files + ${payload.files},
        payload_bytes = payload_bytes + ${payload.bytes}, attempts = 0,
        lease_until = clock_timestamp() + make_interval(secs => ${BAG_LEASE_SECONDS})
    WHERE organization_id = ${bag.organizationId}::uuid AND id = ${bag.id}::uuid`);
  return true;
}

/** The bag as stored now (its counts and how much is written). */
export async function rereadBag(q: Queryable, bag: Bag): Promise<Bag | undefined> {
  return readBag(q, bag.organizationId, bag.id);
}

/** The most entries one page of `bagEntryPage` gives. */
export const BAG_ENTRY_PAGE = 5000;

/**
 * Payload entries written, in path order (bytewise, as manifests are
 * sorted), after `afterPath`: a page at a time, so a bag of half a million
 * files is never all in memory.
 */
export async function bagEntryPage(
  q: Queryable,
  bag: Bag,
  afterPath: string,
  limit = BAG_ENTRY_PAGE,
): Promise<readonly BagEntryRow[]> {
  const rows = await q.rows<{
    path: string;
    byte_size: string;
    sha256: string;
    sha512: string;
  }>(sql`
    SELECT path, byte_size::text, sha256, sha512 FROM public.bag_export_entries
    WHERE organization_id = ${bag.organizationId}::uuid AND bag_id = ${bag.id}::uuid
      AND path COLLATE "C" > ${afterPath} COLLATE "C"
    ORDER BY path COLLATE "C" LIMIT ${Math.max(1, Math.min(BAG_ENTRY_PAGE, limit))}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        path: r.path,
        bytes: Number(r.byte_size),
        sha256: r.sha256,
        sha512: r.sha512,
      }),
    ),
  );
}

/**
 * The size in bytes of a payload manifest of every entry (`checksum`, two
 * spaces, the path and a line feed each; paths are ASCII, as the table
 * checks), so its tar entry can be written as the entries are read.
 */
export async function bagManifestBytes(
  q: Queryable,
  bag: Bag,
  algorithm: "sha256" | "sha512",
): Promise<number> {
  const hex = algorithm === "sha256" ? 64 : 128;
  const rows = await q.rows<{ n: string }>(sql`
    SELECT coalesce(sum(octet_length(path) + 3 + ${hex}), 0)::text AS n
    FROM public.bag_export_entries
    WHERE organization_id = ${bag.organizationId}::uuid AND bag_id = ${bag.id}::uuid`);
  return Number(rows[0]?.n ?? "0");
}

/** Whether every record of the work list is written. */
export async function bagRecordsDone(q: Queryable, bag: Bag): Promise<boolean> {
  const rows = await q.rows<{ left: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.bag_export_items
      WHERE organization_id = ${bag.organizationId}::uuid AND bag_id = ${bag.id}::uuid
        AND NOT done) AS left`);
  return rows[0]?.left === false;
}

/** Marks the bag done with its file's size, and lets go of its work list and entries. */
export async function finishBag(q: Queryable, bag: Bag, bytes: number): Promise<boolean> {
  const n = await q.execute(sql`
    UPDATE public.bag_exports
    SET state = 'done', bytes = ${bytes}, written_bytes = ${bytes},
        finished_at = clock_timestamp(), lease_until = NULL, lease_token = NULL
    WHERE organization_id = ${bag.organizationId}::uuid AND id = ${bag.id}::uuid
      AND state = 'building' AND lease_token = ${bag.leaseToken}::uuid`);
  if (n !== 1) return false;
  await dropBagWork(q, bag);
  return true;
}

async function dropBagWork(q: Queryable, bag: Bag): Promise<void> {
  await q.execute(sql`
    DELETE FROM public.bag_export_entries
    WHERE organization_id = ${bag.organizationId}::uuid AND bag_id = ${bag.id}::uuid`);
  await q.execute(sql`
    DELETE FROM public.bag_export_items
    WHERE organization_id = ${bag.organizationId}::uuid AND bag_id = ${bag.id}::uuid`);
}

/**
 * Marks the bag failed, with a fixed code, and lets go of its work, while
 * this run holds it; false (nothing changed) otherwise.
 */
export async function failBag(q: Queryable, bag: Bag, code: string): Promise<boolean> {
  if (!/^[a-z][a-z_]{0,63}$/.test(code)) throw new TypeError("Not a failure code.");
  const n = await q.execute(sql`
    UPDATE public.bag_exports
    SET state = 'failed', failure = ${code}, finished_at = clock_timestamp(), lease_until = NULL,
        lease_token = NULL
    WHERE organization_id = ${bag.organizationId}::uuid AND id = ${bag.id}::uuid
      AND state = 'building' AND lease_token = ${bag.leaseToken}::uuid`);
  if (n !== 1) return false;
  await dropBagWork(q, bag);
  return true;
}

/** Finished bags whose files are let go of (`TO_REMOVE`). */
export async function bagsToRemove(db: Queryable, limit = 20): Promise<readonly Bag[]> {
  const rows = await db.rows<BagRow>(sql`
    SELECT ${BAG_COLUMNS} FROM public.bag_exports b
    WHERE ${TO_REMOVE}
    ORDER BY b.finished_at LIMIT ${limit}`);
  return Object.freeze(rows.map(bagOf));
}

/** Marks a finished bag's file let go of. */
export async function markBagRemoved(q: Queryable, bag: Bag): Promise<void> {
  const n = await q.execute(sql`
    UPDATE public.bag_exports SET state = 'removed', removed_at = clock_timestamp()
    WHERE organization_id = ${bag.organizationId}::uuid AND id = ${bag.id}::uuid
      AND state = 'done'`);
  if (n === 1) await insertBagEvent(q, bag.organizationId, bag.id, "removed", "system:bags");
}

/** Every bag name still kept or being built, so a clean-up never deletes one. */
export async function keptBagNames(db: Queryable): Promise<ReadonlySet<string>> {
  const rows = await db.rows<{ name: string }>(sql`
    SELECT name FROM public.bag_exports WHERE state IN ('waiting', 'building', 'done')`);
  return new Set(rows.map((r) => r.name));
}
