/**
 * Marks that a site's live pages, header and footer passed the full check
 * (S-551, D-761; migration 0851), written after a publish and by the
 * background job for what was published before, or checked by older rules.
 * Loaded on demand (`@oculus/db/on-demand`, S-188's start-up budget); the
 * public host's reading side is public-look.ts.
 */
import { SITE_CHECK_VERSION, type OrganizationId, type SiteId, type UserId } from "@oculus/core";
import { markableParts } from "@oculus/core/site-checks";
import type { Database, Queryable } from "./client.js";
import { sitePartMark } from "./public-look.js";
import { readSiteHeaderFooter } from "./site-header-footers.js";
import { readSitePages } from "./site-pages.js";
import { sql } from "./sql.js";

/** Which of a site's documents. */
export type CheckedDocument = "pages" | "header_footer";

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
 * upgrade that changed the checks), at most `limit` documents, of every
 * organization: the background job's. Each in its own transaction under the
 * document's row lock, which a publish holds too, so the marks kept are
 * always those of the newest document. Returns how many it looked at.
 */
export async function markUncheckedSites(db: Database, limit = 100): Promise<number> {
  const rows = await db.rows<{
    organization_id: OrganizationId;
    site_id: SiteId;
    part: CheckedDocument;
  }>(sql`
    SELECT d.organization_id, d.site_id, d.part
    FROM (
      SELECT organization_id, site_id, 'pages' AS part FROM public.site_pages
      UNION ALL
      SELECT organization_id, site_id, 'header_footer' FROM public.site_header_footers
    ) d
    LEFT JOIN public.site_checks c
      ON c.organization_id = d.organization_id AND c.site_id = d.site_id AND c.part = d.part
    WHERE c.check_version IS DISTINCT FROM ${SITE_CHECK_VERSION}
    ORDER BY d.organization_id, d.site_id, d.part
    LIMIT ${limit}`);
  for (const row of rows) {
    const { organization_id: organizationId, site_id: siteId, part } = row;
    await db.transaction(async (tx) => {
      const document =
        part === "pages"
          ? (await readSitePages(tx, organizationId, siteId, { lock: true })).pages
          : (await readSiteHeaderFooter(tx, organizationId, siteId, { lock: true })).document;
      await markSiteDocument(tx, organizationId, siteId, part, document);
    });
  }
  return rows.length;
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
    WHERE jsonb_path_exists(p.pages, '$.pages[*] ? (!exists(@.blueprint))')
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
