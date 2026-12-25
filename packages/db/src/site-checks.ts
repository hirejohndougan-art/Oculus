/**
 * Marks that a site's live pages, header and footer passed the full check
 * (S-551, D-761; migration 0851), written after a publish and by the
 * background job for what was published before, or checked by older rules.
 * Loaded on demand (`@oculus/db/on-demand`, S-188's start-up budget); the
 * public host's reading side is public-look.ts.
 */
import { SITE_CHECK_VERSION, type OrganizationId, type SiteId, type UserId } from "@oculus/core";
import { markable, markableParts } from "@oculus/core/site-checks";
import type { Database, Queryable } from "./client.js";
import { sitePartMark } from "./public-look.js";
import { readSiteHeaderFooter } from "./site-header-footers.js";
import {
  lockSitePages,
  ownDocument,
  readSiteParts,
  uncheckedParts,
  writePartMarks,
} from "./site-page-parts.js";
import { sql } from "./sql.js";

/** Which of a site's documents; its pages, global blocks and exhibits keep their marks on their own rows (T-208a). */
export type CheckedDocument = "header_footer";

/** How many pages are read, checked and marked at once. */
const PARTS_AT_ONCE = 100;

/**
 * Checks the site's live pages, global blocks and exhibits of these IDs as
 * stored, and keeps the mark of each that passes. In the transaction that
 * publishes them, or under the same lock.
 */
export async function markSiteParts(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
): Promise<void> {
  for (let i = 0; i < ids.length; i += PARTS_AT_ONCE) {
    const parts = await readSiteParts(
      tx,
      organizationId,
      siteId,
      ids.slice(i, i + PARTS_AT_ONCE),
      true,
    );
    await writePartMarks(
      tx,
      organizationId,
      siteId,
      parts.map(({ id, kind, document }) => {
        // As the public host is given it: an exhibit's own words, its pages apart.
        const own = ownDocument({ kind, value: document as object });
        return { id, mark: markable(kind, own) ? sitePartMark(kind, own) : null };
      }),
    );
  }
}

/**
 * Checks a document as stored and keeps the marks of the parts that pass,
 * replacing the document's earlier ones. Returns how many parts passed.
 */
export async function markSiteDocument(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  part: CheckedDocument,
  document: unknown,
): Promise<number> {
  const marks = [
    ...new Set(markableParts(part, document).map((p) => sitePartMark(p.kind, p.value))),
  ];
  await db.execute(sql`
    INSERT INTO public.site_checks (organization_id, site_id, part, check_version, marks)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${part}, ${SITE_CHECK_VERSION},
            ${JSON.stringify(marks)}::jsonb)
    ON CONFLICT (organization_id, site_id, part) DO UPDATE
    SET check_version = EXCLUDED.check_version, marks = EXCLUDED.marks,
        checked_at = clock_timestamp()`);
  return marks.length;
}

/**
 * Marks what no row covers with today's checks (a database just updated, an
 * upgrade that changed the checks), at most `limit` headers and footers and
 * ten times as many pages, of every organization: the background job's. Each
 * site's in its own transaction, under the lock a publish holds too, so the
 * marks kept are always those of what is live. Returns how many it looked at.
 */
export async function markUncheckedSites(db: Database, limit = 100): Promise<number> {
  const parts = await uncheckedParts(db, limit * 10);
  const sites = new Map<
    string,
    { organizationId: OrganizationId; siteId: SiteId; ids: string[] }
  >();
  for (const { organizationId, siteId, id } of parts) {
    const site = sites.get(siteId) ?? { organizationId, siteId, ids: [] };
    site.ids.push(id);
    sites.set(siteId, site);
  }
  for (const { organizationId, siteId, ids } of sites.values()) {
    for (let i = 0; i < ids.length; i += PARTS_AT_ONCE) {
      await db.transaction(async (tx) => {
        await lockSitePages(tx, organizationId, siteId);
        await markSiteParts(tx, organizationId, siteId, ids.slice(i, i + PARTS_AT_ONCE));
      });
    }
  }
  const rows = await db.rows<{ organization_id: OrganizationId; site_id: SiteId }>(sql`
    SELECT d.organization_id, d.site_id
    FROM public.site_header_footers d
    LEFT JOIN public.site_checks c
      ON c.organization_id = d.organization_id AND c.site_id = d.site_id
     AND c.part = 'header_footer'
    WHERE c.check_version IS DISTINCT FROM ${SITE_CHECK_VERSION}
    ORDER BY d.organization_id, d.site_id
    LIMIT ${limit}`);
  for (const { organization_id: organizationId, site_id: siteId } of rows) {
    await db.transaction(async (tx) => {
      const { document } = await readSiteHeaderFooter(tx, organizationId, siteId, { lock: true });
      await markSiteDocument(tx, organizationId, siteId, "header_footer", document);
    });
  }
  return parts.length + rows.length;
}

/** A site whose live pages, header or footer aren't in the page builder's format (S-999). */
export interface SiteNotInBlueprint {
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  /** Who last published each part (the other's publisher where one has none). */
  readonly pagesBy: UserId;
  readonly headerFooterBy: UserId;
}

/** Those sites, oldest change first, at most `limit`: the background job's. */
export async function sitesNotInBlueprint(
  db: Queryable,
  limit = 100,
): Promise<readonly SiteNotInBlueprint[]> {
  const rows = await db.rows<{
    organization_id: OrganizationId;
    site_id: SiteId;
    pages_by: UserId;
    header_footer_by: UserId;
  }>(sql`
    SELECT s.organization_id, s.id AS site_id,
           coalesce(p.changed_by, h.changed_by) AS pages_by,
           coalesce(h.changed_by, p.changed_by) AS header_footer_by
    FROM public.sites s
    LEFT JOIN public.site_pages p ON p.organization_id = s.organization_id AND p.site_id = s.id
    LEFT JOIN public.site_header_footers h
      ON h.organization_id = s.organization_id AND h.site_id = s.id
    WHERE EXISTS (SELECT 1 FROM public.site_page_parts o
                  WHERE o.organization_id = s.organization_id AND o.site_id = s.id
                    AND o.live_older)
       OR jsonb_path_exists(h.document, '$.header.layout')
       OR jsonb_path_exists(h.document, '$.footer.layout')
    ORDER BY least(p.changed_at, h.changed_at), s.id
    LIMIT ${limit}`);
  return rows.map((r) =>
    Object.freeze({
      organizationId: r.organization_id,
      siteId: r.site_id,
      pagesBy: r.pages_by,
      headerFooterBy: r.header_footer_by,
    }),
  );
}
