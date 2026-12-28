/**
 * Partner collections in the database (T-216, D-1470; 1470): the partners a
 * site keeps, how far collecting from each has got, what was collected, and
 * what visitors may read of it. Who may change a partner is the service's to
 * say; asking a partner's address is the caller's (partner-collector.ts in
 * packages/api, through the guarded fetch). Loaded on first use.
 */
import { createHash, randomUUID } from "node:crypto";
import type { OrganizationId, SiteId, UserId } from "@oculus/core";
import {
  MAX_PARTNER_RECORDS,
  type PartnerInput,
  type PartnerPermission,
  type PartnerRecord,
  type PartnerRecordDetails,
} from "@oculus/core/partner-collections";
import type { Database, Queryable } from "./client.js";
import { publicRead } from "./public-look.js";
import { sql, type Sql } from "./sql.js";

/** A partner is asked for what is new once in this many days. */
export const PARTNER_DAYS = 7;
/** And for everything again once in this many, whatever it says of what it removed. */
export const PARTNER_WHOLE_DAYS = 90;
/** How long a run has a partner to itself before another may take it. */
export const PARTNER_CLAIM_MINUTES = 10;
/** Pages of one pass, whatever they hold: past it the source never ends. */
export const MAX_PARTNER_PAGES = 5_000;

export type PartnerProblem =
  "no_answer" | "not_found" | "server_error" | "not_oai" | "refused" | "busy" | "too_large";

export interface StoredPartner extends PartnerInput {
  readonly id: string;
  readonly version: number;
  readonly enabled: boolean;
  readonly records: number;
  /** A pass has started and not ended. */
  readonly collecting: boolean;
  /** When the last pass ended. */
  readonly collectedAt: string | null;
  readonly nextAt: string | null;
  readonly problem: PartnerProblem | null;
}

export interface PartnerEvent {
  readonly kind: "added" | "changed" | "turned_on" | "turned_off" | "removed";
  readonly name: string;
  readonly by: string;
  readonly at: string;
}

interface PartnerRow extends Record<string, unknown> {
  id: string;
  name: string;
  home_url: string;
  base_url: string;
  set_spec: string | null;
  about: string | null;
  credit: string;
  permission_by: string | null;
  permission_on: string | null;
  permission_document: string | null;
  permission_record: string | null;
  enabled: boolean;
  version: number;
  records: number;
  collecting: boolean;
  finished_at: string | null;
  next_at: string | null;
  problem: PartnerProblem | null;
}

const partnerOf = (row: PartnerRow): StoredPartner => ({
  id: row.id,
  version: row.version,
  name: row.name,
  homeUrl: row.home_url,
  baseUrl: row.base_url,
  ...(row.set_spec === null ? {} : { set: row.set_spec }),
  ...(row.about === null ? {} : { about: row.about }),
  credit: row.credit,
  ...(row.permission_by === null || row.permission_on === null || row.permission_document === null
    ? {}
    : {
        permission: {
          by: row.permission_by,
          on: row.permission_on,
          document: row.permission_document,
          ...(row.permission_record === null ? {} : { recordId: row.permission_record }),
        },
      }),
  enabled: row.enabled,
  records: row.records,
  collecting: row.collecting,
  collectedAt: row.finished_at,
  nextAt: row.next_at,
  problem: row.problem,
});

/** A time as text a browser reads. */
const instant = (at: Sql): Sql =>
  sql`to_char(${at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const COLUMNS = sql`p.id, p.name, p.home_url, p.base_url, p.set_spec, p.about, p.credit,
  p.permission_by, p.permission_on::text AS permission_on, p.permission_document,
  p.permission_record, p.enabled, p.version, (p.run_id IS NOT NULL) AS collecting,
  ${instant(sql`p.finished_at`)} AS finished_at, ${instant(sql`p.next_at`)} AS next_at, p.problem,
  (SELECT count(*)::integer FROM public.partner_records r
   WHERE r.organization_id = p.organization_id AND r.partner_id = p.id) AS records`;

/** A site's partners, by name. */
export async function listPartners(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly StoredPartner[]> {
  const rows = await db.rows<PartnerRow>(sql`
    SELECT ${COLUMNS} FROM public.partners p
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
    ORDER BY lower(p.name), p.id`);
  return rows.map(partnerOf);
}

/** One of a site's partners, held until the caller's transaction ends. */
export async function lockPartner(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
): Promise<StoredPartner | undefined> {
  const rows = await tx.rows<PartnerRow>(sql`
    SELECT ${COLUMNS} FROM public.partners p
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.id = ${id}::uuid
    FOR UPDATE OF p`);
  return rows[0] === undefined ? undefined : partnerOf(rows[0]);
}

const permissionJson = (permission: PartnerPermission | undefined): string | null =>
  permission === undefined ? null : JSON.stringify(permission);

async function logPartner(
  tx: Queryable,
  at: { organizationId: OrganizationId; siteId: SiteId; actor: UserId },
  kind: PartnerEvent["kind"],
  partner: PartnerInput & { readonly id: string },
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.partner_events
      (organization_id, id, site_id, partner_id, partner_name, kind, permission, actor_id)
    VALUES (${at.organizationId}::uuid, ${randomUUID()}::uuid, ${at.siteId}::uuid,
            ${partner.id}::uuid, ${partner.name}, ${kind},
            ${permissionJson(partner.permission)}::jsonb, ${at.actor}::uuid)`);
}

export interface PartnerActor {
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  readonly actor: UserId;
}

/** Adds a partner, off. */
export async function insertPartner(
  tx: Queryable,
  at: PartnerActor,
  partner: PartnerInput,
): Promise<string> {
  const id = randomUUID();
  const { permission } = partner;
  await tx.execute(sql`
    INSERT INTO public.partners
      (organization_id, site_id, id, name, home_url, base_url, set_spec, about, credit,
       permission_by, permission_on, permission_document, permission_record)
    VALUES (${at.organizationId}::uuid, ${at.siteId}::uuid, ${id}::uuid, ${partner.name},
            ${partner.homeUrl}, ${partner.baseUrl}, ${partner.set ?? null},
            ${partner.about ?? null}, ${partner.credit}, ${permission?.by ?? null},
            ${permission?.on ?? null}::date, ${permission?.document ?? null},
            ${permission?.recordId ?? null}::uuid)`);
  await logPartner(tx, at, "added", { ...partner, id });
  return id;
}

/** Forgets where collecting has got, and everything collected. */
async function startOver(tx: Queryable, at: PartnerActor, id: string): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.partner_records
    WHERE organization_id = ${at.organizationId}::uuid AND partner_id = ${id}::uuid`);
  await tx.execute(sql`
    UPDATE public.partners
    SET claim = NULL, run_id = NULL, run_full = false, run_started = NULL, run_pages = 0,
        token = NULL, collected_until = NULL, whole_at = NULL, finished_at = NULL,
        failures = 0, problem = NULL
    WHERE organization_id = ${at.organizationId}::uuid AND id = ${id}::uuid`);
}

/**
 * Changes a partner (locked by the caller). One whose permission is taken
 * away, or whose records now come from somewhere else, is turned off: the
 * permission on file was for what was there before. What was collected from
 * the old place goes with it.
 */
export async function updatePartner(
  tx: Queryable,
  at: PartnerActor,
  before: StoredPartner,
  partner: PartnerInput,
): Promise<void> {
  const { permission } = partner;
  const moved = partner.baseUrl !== before.baseUrl || partner.set !== before.set;
  const off = before.enabled && (moved || permission === undefined);
  await tx.execute(sql`
    UPDATE public.partners
    SET name = ${partner.name}, home_url = ${partner.homeUrl}, base_url = ${partner.baseUrl},
        set_spec = ${partner.set ?? null}, about = ${partner.about ?? null},
        credit = ${partner.credit}, permission_by = ${permission?.by ?? null},
        permission_on = ${permission?.on ?? null}::date,
        permission_document = ${permission?.document ?? null},
        permission_record = ${permission?.recordId ?? null}::uuid,
        enabled = enabled AND NOT ${off}, next_at = CASE WHEN ${off} THEN NULL ELSE next_at END,
        version = version + 1
    WHERE organization_id = ${at.organizationId}::uuid AND id = ${before.id}::uuid`);
  if (moved) await startOver(tx, at, before.id);
  await logPartner(tx, at, "changed", { ...partner, id: before.id });
  if (off) await logPartner(tx, at, "turned_off", { ...partner, id: before.id });
}

/** Turns a partner (locked by the caller) on, due at once, or off, out of sight at once. */
export async function turnPartner(
  tx: Queryable,
  at: PartnerActor,
  partner: StoredPartner,
  on: boolean,
): Promise<void> {
  if (partner.enabled === on) return;
  // Off, whoever is collecting has lost its turn; on, the whole collection is asked for again.
  await tx.execute(sql`
    UPDATE public.partners
    SET enabled = ${on}, next_at = CASE WHEN ${on} THEN clock_timestamp() ELSE NULL END,
        claim = NULL, run_id = NULL, run_full = false, run_started = NULL, run_pages = 0,
        token = NULL, collected_until = NULL, failures = 0, problem = NULL, version = version + 1
    WHERE organization_id = ${at.organizationId}::uuid AND id = ${partner.id}::uuid`);
  await logPartner(tx, at, on ? "turned_on" : "turned_off", partner);
}

/** Asks for a partner that is on to be collected from at the next background run. */
export async function collectPartnerSoon(
  tx: Queryable,
  at: PartnerActor,
  id: string,
): Promise<void> {
  await tx.execute(sql`
    UPDATE public.partners
    SET next_at = least(next_at, clock_timestamp()), failures = 0
    WHERE organization_id = ${at.organizationId}::uuid AND id = ${id}::uuid AND enabled
      AND (claim IS NULL OR run_id IS NULL)`);
}

/** Removes a partner (locked by the caller) and everything collected from it. */
export async function deletePartner(
  tx: Queryable,
  at: PartnerActor,
  partner: StoredPartner,
): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.partners
    WHERE organization_id = ${at.organizationId}::uuid AND id = ${partner.id}::uuid`);
  await logPartner(tx, at, "removed", partner);
}

/** The last changes to a site's partners, newest first. */
export async function listPartnerEvents(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  limit = 20,
): Promise<readonly PartnerEvent[]> {
  const rows = await db.rows<{
    kind: PartnerEvent["kind"];
    partner_name: string;
    name: string;
    at: string;
  }>(sql`
    SELECT e.kind, e.partner_name, u.display_name AS name, ${instant(sql`e.at`)} AS at
    FROM public.partner_events e JOIN public.users u ON u.id = e.actor_id
    WHERE e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid
    ORDER BY e.at DESC, e.id LIMIT ${limit}`);
  return rows.map((row) => ({
    kind: row.kind,
    name: row.partner_name,
    by: row.name,
    at: row.at,
  }));
}

// ------------------------------------------------------------- collecting

/** A partner whose turn it is, as a run has it. */
export interface DuePartner {
  readonly organizationId: string;
  readonly id: string;
  readonly claim: string;
  readonly baseUrl: string;
  readonly homeUrl: string;
  readonly set: string | null;
  /** The pass going on: none yet, or where it goes on from. */
  readonly run: {
    readonly id: string;
    readonly full: boolean;
    readonly token: string | null;
  } | null;
  readonly collectedUntil: string | null;
  /** Everything is to be asked for again. */
  readonly wholeDue: boolean;
}

/** Takes the partner that has waited longest, for this run alone. */
export async function claimDuePartner(db: Queryable): Promise<DuePartner | undefined> {
  const [row] = await db.rows<{
    organization_id: string;
    id: string;
    claim: string;
    base_url: string;
    home_url: string;
    set_spec: string | null;
    run_id: string | null;
    run_full: boolean;
    token: string | null;
    collected_until: string | null;
    whole_due: boolean;
  }>(sql`
    UPDATE public.partners
    SET claim = ${randomUUID()}::uuid,
        next_at = clock_timestamp() + make_interval(mins => ${PARTNER_CLAIM_MINUTES})
    WHERE (organization_id, id) = (
      SELECT organization_id, id FROM public.partners
      WHERE enabled AND next_at <= clock_timestamp()
      ORDER BY next_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING organization_id, id, claim, base_url, home_url, set_spec, run_id, run_full, token,
      collected_until,
      (whole_at IS NULL OR whole_at < clock_timestamp() - make_interval(days => ${PARTNER_WHOLE_DAYS}))
        AS whole_due`);
  return row === undefined
    ? undefined
    : {
        organizationId: row.organization_id,
        id: row.id,
        claim: row.claim,
        baseUrl: row.base_url,
        homeUrl: row.home_url,
        set: row.set_spec,
        run: row.run_id === null ? null : { id: row.run_id, full: row.run_full, token: row.token },
        collectedUntil: row.collected_until,
        wholeDue: row.whole_due,
      };
}

/** Holds the partner while this run writes, if it is still on and still this run's turn. */
async function mine(tx: Queryable, due: DuePartner): Promise<boolean> {
  const rows = await tx.rows(sql`
    SELECT 1 FROM public.partners
    WHERE organization_id = ${due.organizationId}::uuid AND id = ${due.id}::uuid
      AND enabled AND claim = ${due.claim}::uuid
    FOR UPDATE`);
  return rows.length === 1;
}

/** Starts a pass; false when the partner was turned off or changed meanwhile. */
export async function startPartnerRun(
  db: Database,
  due: DuePartner,
  full: boolean,
): Promise<string | undefined> {
  const id = randomUUID();
  return db.transaction(async (tx) => {
    if (!(await mine(tx, due))) return undefined;
    await tx.execute(sql`
      UPDATE public.partners
      SET run_id = ${id}::uuid, run_full = ${full}, run_started = NULL, run_pages = 0, token = NULL
      WHERE organization_id = ${due.organizationId}::uuid AND id = ${due.id}::uuid`);
    return id;
  });
}

export const sourceHash = (sourceId: string): string =>
  createHash("sha256").update(sourceId, "utf8").digest("hex");

/** One page of a partner's reply. */
export interface PartnerPage {
  readonly records: readonly PartnerRecord[];
  readonly deleted: readonly string[];
  readonly token?: string;
  readonly at?: string;
}

/**
 * Keeps one page: what it holds is added or replaced, what it says is gone is
 * deleted, and the last page of a whole pass deletes everything that pass
 * never met. Says whether there is more, or that nothing was kept because the
 * partner was turned off or changed meanwhile.
 */
export async function keepPartnerPage(
  db: Database,
  due: DuePartner,
  run: { readonly id: string; readonly full: boolean },
  page: PartnerPage,
): Promise<"more" | "done" | "too_large" | "stopped"> {
  const { organizationId: org, id } = due;
  return db.transaction(async (tx) => {
    if (!(await mine(tx, due))) return "stopped";
    // Each record once, its last word: a source may send one twice.
    const kept = new Map(page.records.map((r) => [sourceHash(r.sourceId), r]));
    if (kept.size > 0) {
      await tx.execute(sql`
        INSERT INTO public.partner_records
          (organization_id, partner_id, source_hash, source_id, title, url, details, words, seen_run)
        SELECT ${org}::uuid, ${id}::uuid, r.hash, r.source, r.title, r.url, r.details,
               to_tsvector('pg_catalog.simple', r.words), ${run.id}::uuid
        FROM jsonb_to_recordset(${JSON.stringify(
          [...kept].map(([hash, r]) => ({
            hash,
            source: r.sourceId,
            title: r.title,
            url: r.url ?? null,
            details: r.details,
            words: r.words,
          })),
        )}::jsonb) AS r(hash text, source text, title text, url text, details jsonb, words text)
        ON CONFLICT (organization_id, partner_id, source_hash) DO UPDATE
        SET title = excluded.title, url = excluded.url, details = excluded.details,
            words = excluded.words, seen_run = excluded.seen_run,
            collected_at = clock_timestamp()`);
    }
    if (page.deleted.length > 0) {
      await tx.execute(sql`
        DELETE FROM public.partner_records
        WHERE organization_id = ${org}::uuid AND partner_id = ${id}::uuid
          AND source_hash IN (SELECT jsonb_array_elements_text(${JSON.stringify(
            page.deleted.map(sourceHash),
          )}::jsonb))`);
    }
    const [now] = await tx.rows<{ held: number; pages: number }>(sql`
      UPDATE public.partners
      SET run_pages = run_pages + 1, run_started = coalesce(run_started, ${page.at ?? null}),
          token = ${page.token ?? null}, problem = NULL
      WHERE organization_id = ${org}::uuid AND id = ${id}::uuid
      RETURNING run_pages AS pages,
        (SELECT count(*)::integer FROM public.partner_records
         WHERE organization_id = ${org}::uuid AND partner_id = ${id}::uuid) AS held`);
    if (now === undefined) return "stopped";
    if (
      now.held > MAX_PARTNER_RECORDS ||
      (page.token !== undefined && now.pages >= MAX_PARTNER_PAGES)
    ) {
      await stopTooLarge(tx, due);
      return "too_large";
    }
    if (page.token !== undefined) return "more";
    if (run.full) {
      await tx.execute(sql`
        DELETE FROM public.partner_records
        WHERE organization_id = ${org}::uuid AND partner_id = ${id}::uuid
          AND seen_run <> ${run.id}::uuid`);
    }
    await tx.execute(sql`
      UPDATE public.partners
      SET run_id = NULL, claim = NULL, token = NULL, failures = 0, finished_at = clock_timestamp(),
          whole_at = CASE WHEN ${run.full} THEN clock_timestamp() ELSE whole_at END,
          collected_until = coalesce(run_started, collected_until), run_started = NULL,
          next_at = clock_timestamp() + make_interval(days => ${PARTNER_DAYS})
      WHERE organization_id = ${org}::uuid AND id = ${id}::uuid`);
    return "done";
  });
}

/** Too many records for this computer: nothing of it is kept, and it isn't asked again for a week. */
async function stopTooLarge(tx: Queryable, due: DuePartner): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.partner_records
    WHERE organization_id = ${due.organizationId}::uuid AND partner_id = ${due.id}::uuid`);
  await tx.execute(sql`
    UPDATE public.partners
    SET run_id = NULL, claim = NULL, token = NULL, run_started = NULL, collected_until = NULL,
        whole_at = NULL, problem = 'too_large',
        next_at = clock_timestamp() + make_interval(days => ${PARTNER_DAYS})
    WHERE organization_id = ${due.organizationId}::uuid AND id = ${due.id}::uuid`);
}

/** The partner itself says it has too many, before anything of it was kept. */
export async function partnerTooLarge(db: Database, due: DuePartner): Promise<void> {
  await db.transaction(async (tx) => {
    if (await mine(tx, due)) await stopTooLarge(tx, due);
  });
}

/** Gives the partner back with its pass where it is: the next run goes on from there. */
export async function leavePartner(db: Queryable, due: DuePartner): Promise<void> {
  await db.execute(sql`
    UPDATE public.partners SET claim = NULL, next_at = clock_timestamp()
    WHERE organization_id = ${due.organizationId}::uuid AND id = ${due.id}::uuid
      AND enabled AND claim = ${due.claim}::uuid`);
}

/**
 * A partner that didn't answer as it should: asked again after an hour, then
 * twice as long each time, up to a week, or when it said to. What was
 * collected stays. `again` forgets the pass, so the next starts from its
 * beginning.
 */
export async function partnerFailed(
  db: Queryable,
  due: DuePartner,
  problem: PartnerProblem,
  options: { readonly waitSeconds?: number; readonly again?: boolean } = {},
): Promise<void> {
  const again = options.again === true;
  await db.execute(sql`
    UPDATE public.partners
    SET claim = NULL, problem = ${problem}, failures = failures + 1,
        run_id = CASE WHEN ${again} THEN NULL ELSE run_id END,
        run_started = CASE WHEN ${again} THEN NULL ELSE run_started END,
        token = CASE WHEN ${again} THEN NULL ELSE token END,
        next_at = clock_timestamp() + make_interval(secs => coalesce(
          ${options.waitSeconds ?? null}::double precision,
          least(3600 * 2 ^ least(failures, 10), ${PARTNER_DAYS * 86_400})))
    WHERE organization_id = ${due.organizationId}::uuid AND id = ${due.id}::uuid
      AND enabled AND claim = ${due.claim}::uuid`);
}

// ---------------------------------------------------------- what visitors read

export interface PublicPartner {
  readonly id: string;
  readonly name: string;
  readonly home: string;
  readonly about?: string;
  readonly credit: string;
  readonly records: number;
}

export interface PublicPartnerRecord {
  readonly partner: string;
  readonly title: string;
  readonly url?: string;
  readonly details: PartnerRecordDetails;
}

/** A site's partners that are on, by name. */
export async function readPublicPartners(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly timeLimitMs?: number } = {},
): Promise<readonly PublicPartner[]> {
  return publicRead(db, options, async (tx) => {
    const rows = await tx.rows<{ found: PublicPartner[] }>(
      sql`SELECT public.public_partners(${organizationId}::uuid, ${siteId}::uuid) AS found`,
    );
    return rows[0]?.found ?? [];
  });
}

/** One page of their records, by title; `query` is core's `wordsQuery`. */
export async function readPublicPartnerRecords(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  asked: {
    readonly partner?: string;
    readonly query?: string;
    readonly limit: number;
    readonly offset: number;
  },
  options: { readonly timeLimitMs?: number } = {},
): Promise<{ readonly total: number; readonly records: readonly PublicPartnerRecord[] }> {
  return publicRead(db, options, async (tx) => {
    const rows = await tx.rows<{ found: { total: number; records: PublicPartnerRecord[] } }>(sql`
      SELECT public.public_partner_records(${organizationId}::uuid, ${siteId}::uuid,
        ${asked.partner ?? null}::uuid, ${asked.query ?? null}, ${asked.limit},
        ${asked.offset}) AS found`);
    return rows[0]?.found ?? { total: 0, records: [] };
  });
}
