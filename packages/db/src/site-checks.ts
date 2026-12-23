/**
 * Marks that a site's live pages, header and footer passed the full check
 * (S-551, D-761; migration 0851), written after a publish and by the
 * background job for what was published before, or checked by older rules.
 * Loaded on demand (`@oculus/db/on-demand`, S-188's start-up budget); the
 * public host's reading side is public-look.ts.
 */
import { SITE_CHECK_VERSION, type OrganizationId, type SiteId } from "@oculus/core";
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
