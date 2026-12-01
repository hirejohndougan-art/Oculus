/**
 * A site's redirects from old links (T-088a, D-167; migration 0104). The
 * service checks every path with core (`validateSiteRedirect`) before
 * writing; reads return what is stored. `readPublicSiteRedirect` is the
 * public reader's (D-080): the target for one old path, nothing else.
 * Nothing here decides who may do what.
 */
import {
  isOrganizationId,
  isSiteId,
  issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";
import { MAX_PUBLIC_READ_TIME_LIMIT_MS, PUBLIC_READ_TIME_LIMIT_MS } from "./workflow.js";

/** The writer's grants on 0104's table (D-067 allow-list, roles.ts). */
export const SITE_REDIRECT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    site_redirects: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  });

/** At most this many redirects in one page of the list. */
export const MAX_REDIRECT_PAGE = 200;

export interface StoredSiteRedirect {
  readonly from: string;
  readonly to: string;
  readonly changedBy: string;
  readonly changedAt: string;
}

interface RedirectRow {
  readonly from_path: string;
  readonly to_path: string;
  readonly changed_by: string;
  readonly changed_at: Date | string;
}

function stored(row: RedirectRow): StoredSiteRedirect {
  return Object.freeze({
    from: row.from_path,
    to: row.to_path,
    changedBy: row.changed_by,
    changedAt: row.changed_at instanceof Date ? row.changed_at.toISOString() : row.changed_at,
  });
}

/**
 * One page of the site's redirects by old path (in the database's byte
 * order, `COLLATE "C"`), after `after` when given; `limit` at most 200.
 */
export async function listSiteRedirects(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly after?: string; readonly limit?: number } = {},
): Promise<readonly StoredSiteRedirect[]> {
  const limit = Math.min(
    Math.max(Math.trunc(options.limit ?? MAX_REDIRECT_PAGE), 1),
    // One more than a page, so a caller can tell whether another follows.
    MAX_REDIRECT_PAGE + 1,
  );
  const rows =
    options.after === undefined
      ? await db.rows<RedirectRow & Record<string, unknown>>(sql`
          SELECT from_path, to_path, changed_by::text AS changed_by, changed_at
          FROM public.site_redirects
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
          ORDER BY from_path COLLATE "C"
          LIMIT ${limit}`)
      : await db.rows<RedirectRow & Record<string, unknown>>(sql`
          SELECT from_path, to_path, changed_by::text AS changed_by, changed_at
          FROM public.site_redirects
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND from_path COLLATE "C" > ${options.after} COLLATE "C"
          ORDER BY from_path COLLATE "C"
          LIMIT ${limit}`);
  return Object.freeze(rows.map(stored));
}

/** How many redirects the site has. */
export async function countSiteRedirects(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.site_redirects
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return row?.n ?? 0;
}

/** The redirect from `from`, if the site has one. */
export async function readSiteRedirect(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  from: string,
): Promise<StoredSiteRedirect | undefined> {
  const [row] = await db.rows<RedirectRow & Record<string, unknown>>(sql`
    SELECT from_path, to_path, changed_by::text AS changed_by, changed_at
    FROM public.site_redirects
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND from_path = ${from}`);
  return row === undefined ? undefined : stored(row);
}

/**
 * Stores a redirect (already checked by core). `create`: only if the site
 * has none from that path yet (`redirect_exists` otherwise); `replace`:
 * only if it has one (`unknown_redirect` otherwise).
 */
export async function writeSiteRedirect(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  redirect: { readonly from: string; readonly to: string },
  mode: "create" | "replace",
  changedBy: UserId,
): Promise<Validated<StoredSiteRedirect>> {
  const [row] =
    mode === "create"
      ? await db.rows<RedirectRow & Record<string, unknown>>(sql`
          INSERT INTO public.site_redirects (organization_id, site_id, from_path, to_path, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${redirect.from}, ${redirect.to},
                  ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id, from_path) DO NOTHING
          RETURNING from_path, to_path, changed_by::text AS changed_by, changed_at`)
      : await db.rows<RedirectRow & Record<string, unknown>>(sql`
          UPDATE public.site_redirects
          SET to_path = ${redirect.to}, changed_by = ${changedBy}::uuid,
              changed_at = clock_timestamp()
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND from_path = ${redirect.from}
          RETURNING from_path, to_path, changed_by::text AS changed_by, changed_at`);
  if (row === undefined) {
    return {
      ok: false,
      issues: [
        mode === "create"
          ? issue(["from"], "redirect_exists", "This site already redirects that old link.")
          : issue(["from"], "unknown_redirect", "This site has no redirect from that old link."),
      ],
    };
  }
  return { ok: true, value: stored(row) };
}

/** Removes the redirect from `from`; false if there was none. */
export async function deleteSiteRedirect(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  from: string,
): Promise<boolean> {
  const n = await db.execute(sql`
    DELETE FROM public.site_redirects
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND from_path = ${from}`);
  return n > 0;
}

/**
 * The target of the site's redirect from `path` (already read by core's
 * `redirectFromPath`), through the public reader only; `undefined` when
 * there is none. Read only, under the public reads' time limit.
 */
export async function readPublicSiteRedirect(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  path: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<string | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  if (path.length > 500) return undefined;
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError("Not a time limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ target: string | null }>(sql`
      SELECT public.public_site_redirect(${organizationId}::uuid, ${siteId}::uuid, ${path}) AS target`);
    const target = rows[0]?.target;
    return typeof target === "string" ? target : undefined;
  });
}
