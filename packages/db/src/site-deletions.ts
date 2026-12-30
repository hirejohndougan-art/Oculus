/**
 * Asking for a site to be deleted, and its trash (S-3350, D-1506; migration
 * 1506), and who made a site (S-3340, 1505). Nothing here decides who may do
 * what: the service does, and 1506's trigger holds every writer to it.
 * **Nothing here erases anything.** Loaded with `@oculus/db/on-demand`,
 * never at start-up.
 */
import {
  isOrganizationId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type PublicAccess,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** How long a site stays in the trash at the least. */
export const SITE_TRASH_DAYS = 30;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export type SiteDeletionState = "asked" | "trash" | "refused" | "cancelled" | "restored";

export interface SiteDeletion {
  readonly id: string;
  readonly state: SiteDeletionState;
  readonly reason: string;
  /** Names as they are now. */
  readonly askedBy: string;
  readonly askedAt: string;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly trashedAt: string | null;
  /** Until when it is certainly kept: 30 days after it went to the trash. */
  readonly keptUntil: string | null;
}

/** A site as the Sites screen shows it. */
export interface ManagedSite {
  readonly siteId: SiteId;
  readonly name: string;
  readonly publicPath: string | null;
  /** Who its public pages are open to. */
  readonly access: PublicAccess;
  readonly records: number;
  /** Its site managers' names, those of every site included. */
  readonly managers: readonly string[];
  /** Whether the person asked about is one of them. */
  readonly manages: boolean;
  /** What was last asked about deleting it, when that still says something. */
  readonly deletion: SiteDeletion | null;
}

function ids(organizationId: OrganizationId, ...sites: readonly SiteId[]): void {
  if (!isOrganizationId(organizationId) || !sites.every(isSiteId)) throw new TypeError("not an ID");
}

/** Whether the person is an active site manager of the site (any site when none is named). */
export async function isSiteManager(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  siteId: SiteId | null,
): Promise<boolean> {
  ids(organizationId);
  if (!isUserId(userId) || (siteId !== null && !isSiteId(siteId))) return false;
  const [row] = await db.rows<{ ok: boolean }>(sql`
    SELECT public.is_site_manager(${organizationId}::uuid, ${userId}::uuid, ${siteId}::uuid) AS ok`);
  return row?.ok === true;
}

/** Whether the account is on, and a system manager's. */
export async function isActiveManagerOfAll(db: Queryable, userId: UserId): Promise<boolean> {
  if (!isUserId(userId)) return false;
  const [row] = await db.rows<{ ok: boolean }>(
    sql`SELECT public.is_active_system_admin(${userId}::uuid) AS ok`,
  );
  return row?.ok === true;
}

/** The organization's sites with what the Sites screen shows, those in the trash included. */
export async function listManagedSites(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<readonly ManagedSite[]> {
  ids(organizationId);
  if (!isUserId(userId)) return [];
  const rows = await db.rows<{
    site_id: SiteId;
    name: string;
    public_path: string | null;
    access: PublicAccess;
    records: string;
    managers: string[] | null;
    manages: boolean;
    id: string | null;
    state: SiteDeletionState | null;
    reason: string | null;
    asked_by: string | null;
    asked_at: string | null;
    decided_by: string | null;
    decided_at: string | null;
    trashed_at: string | null;
    kept_until: string | null;
  }>(sql`
    SELECT s.id::text AS site_id, s.name,
      (SELECT p.name FROM public.site_public_paths p
        WHERE p.organization_id = s.organization_id AND p.site_id = s.id AND p."current") AS public_path,
      CASE WHEN w.access IS NULL OR w.access = 'open' THEN 'open'
        WHEN w.access = 'password' AND EXISTS (SELECT 1 FROM public.site_passwords p
          WHERE p.organization_id = s.organization_id AND p.site_id = s.id
            AND p.password_hash IS NOT NULL) THEN 'password'
        ELSE 'restricted' END AS access,
      (SELECT count(*) FROM public.records r
        WHERE r.organization_id = s.organization_id AND r.site_id = s.id) AS records,
      (SELECT array_agg(DISTINCT u.display_name ORDER BY u.display_name)
        FROM public.role_assignments g JOIN public.users u ON u.id = g.user_id
        WHERE g.organization_id = s.organization_id AND g.role = 'site_manager'
          AND g.scope_record_id IS NULL AND (g.site_id = s.id OR g.site_id IS NULL)
          AND u.disabled_at IS NULL) AS managers,
      public.is_site_manager(s.organization_id, ${userId}::uuid, s.id) AS manages,
      d.id::text AS id, d.state, d.reason, a.display_name AS asked_by,
      to_char(d.asked_at AT TIME ZONE 'UTC', ${ISO}) AS asked_at,
      b.display_name AS decided_by, to_char(d.decided_at AT TIME ZONE 'UTC', ${ISO}) AS decided_at,
      to_char(d.trashed_at AT TIME ZONE 'UTC', ${ISO}) AS trashed_at,
      to_char((d.trashed_at + make_interval(days => ${SITE_TRASH_DAYS})) AT TIME ZONE 'UTC', ${ISO})
        AS kept_until
    FROM public.sites s
    LEFT JOIN public.site_public_access w ON w.organization_id = s.organization_id AND w.site_id = s.id
    LEFT JOIN LATERAL (
      SELECT * FROM public.site_deletions x
      WHERE x.organization_id = s.organization_id AND x.site_id = s.id
      ORDER BY x.asked_at DESC, x.id LIMIT 1) d ON d.state IN ('asked', 'trash', 'refused')
    LEFT JOIN public.users a ON a.id = d.asked_by
    LEFT JOIN public.users b ON b.id = d.decided_by
    WHERE s.organization_id = ${organizationId}::uuid
    ORDER BY lower(s.name), s.id
    LIMIT 1000`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        siteId: r.site_id,
        name: r.name,
        publicPath: r.public_path,
        access: r.access,
        records: Number(r.records),
        managers: Object.freeze([...(r.managers ?? [])]),
        manages: r.manages,
        deletion:
          r.id === null || r.state === null
            ? null
            : Object.freeze({
                id: r.id,
                state: r.state,
                reason: r.reason ?? "",
                askedBy: r.asked_by ?? "",
                askedAt: r.asked_at ?? "",
                decidedBy: r.decided_by,
                decidedAt: r.decided_at,
                trashedAt: r.trashed_at,
                keptUntil: r.kept_until,
              }),
      }),
    ),
  );
}

/** Serializes everything about deleting one site; its row is locked too. */
export async function lockSiteForDeletion(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<boolean> {
  ids(organizationId, siteId);
  const rows = await tx.rows(sql`
    SELECT 1 FROM public.sites
    WHERE organization_id = ${organizationId}::uuid AND id = ${siteId}::uuid FOR UPDATE`);
  return rows.length === 1;
}

/** The site's open deletion: asked for, or in the trash. */
export async function openSiteDeletion(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<
  | {
      readonly id: string;
      readonly state: "asked" | "trash";
      readonly accessBefore: PublicAccess | null;
    }
  | undefined
> {
  ids(organizationId, siteId);
  const [row] = await db.rows<{
    id: string;
    state: "asked" | "trash";
    access_before: PublicAccess | null;
  }>(sql`
    SELECT id::text AS id, state, access_before FROM public.site_deletions
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND state IN ('asked', 'trash')`);
  return row === undefined
    ? undefined
    : Object.freeze({ id: row.id, state: row.state, accessBefore: row.access_before });
}

export async function askForSiteDeletion(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  by: UserId,
  reason: string,
): Promise<string> {
  ids(organizationId, siteId);
  const [row] = await tx.rows<{ id: string }>(sql`
    INSERT INTO public.site_deletions (organization_id, site_id, state, reason, asked_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, 'asked', ${reason}, ${by}::uuid)
    RETURNING id::text AS id`);
  if (row === undefined) throw new Error("The request was not kept.");
  return row.id;
}

/** Answers, takes back or ends one; the caller holds the site's lock and has checked who. */
export async function moveSiteDeletion(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
  by: UserId,
  to:
    | { readonly state: "refused" | "cancelled" | "restored" }
    | { readonly state: "trash"; readonly accessBefore: PublicAccess },
): Promise<void> {
  ids(organizationId);
  if (!isUserId(by)) throw new TypeError("not an ID");
  const set =
    to.state === "restored"
      ? sql`restored_by = ${by}::uuid, restored_at = clock_timestamp()`
      : to.state === "trash"
        ? sql`decided_by = ${by}::uuid, decided_at = clock_timestamp(),
            trashed_at = clock_timestamp(), access_before = ${to.accessBefore}`
        : sql`decided_by = ${by}::uuid, decided_at = clock_timestamp()`;
  await tx.execute(sql`
    UPDATE public.site_deletions SET state = ${to.state}, ${set}
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
}

/** What keeps a site from being deleted now: how many of each. */
export interface SiteDeletionBlocks {
  /** Loans not closed, in or out, with something of the site on them. */
  readonly loans: number;
  /** Its things offered to or shown on another site. */
  readonly shared: number;
  /** Its records another site's records name (a person, a place, a collection they are in). */
  readonly named: number;
  /** Gifts whose donor is one of its records, with another site's things in them. */
  readonly gifts: number;
  /** It is the portal of this install. */
  readonly portal: boolean;
  /** No other site of the organization is open. */
  readonly last: boolean;
}

export async function siteDeletionBlocks(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<SiteDeletionBlocks> {
  ids(organizationId, siteId);
  const [row] = await db.rows<{
    loans: string;
    shared: string;
    named: string;
    gifts: string;
    portal: boolean;
    last: boolean;
  }>(sql`
    WITH mine AS MATERIALIZED (
      SELECT id FROM public.records
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid)
    SELECT
      (SELECT count(*) FROM public.loans l
        WHERE l.organization_id = ${organizationId}::uuid
          AND l.definition ->> 'status' NOT IN ('declined', 'cancelled', 'closed')
          AND (l.agent_id IN (SELECT id FROM mine) OR EXISTS (
            SELECT 1 FROM public.loan_records lr
            WHERE lr.organization_id = l.organization_id AND lr.loan_id = l.id
              AND lr.record_id IN (SELECT id FROM mine)))) AS loans,
      (SELECT count(*) FROM (
        SELECT sh.record_id FROM public.record_shares sh
        WHERE sh.organization_id = ${organizationId}::uuid AND sh.state IN ('offered', 'accepted')
          AND sh.target_site_id <> ${siteId}::uuid AND sh.record_id IN (SELECT id FROM mine)
        UNION
        SELECT w.record_id FROM public.record_site_showings w
        WHERE w.organization_id = ${organizationId}::uuid
          AND w.site_id <> ${siteId}::uuid AND w.record_id IN (SELECT id FROM mine)) x) AS shared,
      (SELECT count(*) FROM (
        SELECT m.id FROM public.records r
        JOIN mine m ON m.id = r.parent_id OR m.id = r.represents_id
        WHERE r.organization_id = ${organizationId}::uuid
          AND r.site_id IS DISTINCT FROM ${siteId}::uuid
        UNION
        SELECT m.id FROM public.records r
        CROSS JOIN LATERAL jsonb_path_query(r.fields,
          'strict $.** ? (@.recordId.type() == "string").recordId') AS l(id)
        JOIN mine m ON m.id::text = l.id #>> '{}'
        WHERE r.organization_id = ${organizationId}::uuid
          AND r.site_id IS DISTINCT FROM ${siteId}::uuid) x) AS named,
      (SELECT count(*) FROM public.accessions a
        WHERE a.organization_id = ${organizationId}::uuid
          AND a.source_agent_id IN (SELECT id FROM mine)
          AND EXISTS (
            SELECT 1 FROM public.accession_records ar
            JOIN public.records r ON r.organization_id = ar.organization_id AND r.id = ar.record_id
            WHERE ar.organization_id = a.organization_id AND ar.accession_id = a.id
              AND r.site_id IS DISTINCT FROM ${siteId}::uuid)) AS gifts,
      EXISTS (SELECT 1 FROM public.portal_sites p
        WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid) AS portal,
      NOT EXISTS (
        SELECT 1 FROM public.sites s
        WHERE s.organization_id = ${organizationId}::uuid AND s.id <> ${siteId}::uuid
          AND NOT EXISTS (
            SELECT 1 FROM public.site_deletions d
            WHERE d.organization_id = s.organization_id AND d.site_id = s.id
              AND d.state = 'trash')) AS last`);
  return Object.freeze({
    loans: Number(row?.loans ?? 0),
    shared: Number(row?.shared ?? 0),
    named: Number(row?.named ?? 0),
    gifts: Number(row?.gifts ?? 0),
    portal: row?.portal === true,
    last: row?.last === true,
  });
}

/** Sites a system manager is asked to delete, and when the newest was asked for. */
export async function siteDeletionsAsked(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<{ readonly count: number; readonly newest: string } | undefined> {
  ids(organizationId);
  const [row] = await db.rows<{ n: string; newest: string | null }>(sql`
    SELECT count(*) AS n, to_char(max(asked_at) AT TIME ZONE 'UTC', ${ISO}) AS newest
    FROM public.site_deletions
    WHERE organization_id = ${organizationId}::uuid AND state = 'asked'`);
  return row?.newest == null ? undefined : { count: Number(row.n), newest: row.newest };
}

/** Writes who made a site, and makes them its site manager, in the transaction that made it. */
export async function keepSiteCreation(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  by: UserId,
): Promise<void> {
  ids(organizationId, siteId);
  await tx.execute(sql`
    INSERT INTO public.site_creations (organization_id, site_id, created_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${by}::uuid)`);
}
