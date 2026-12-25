/** For tests only: a site's pages changed in the database, past every check the service makes. */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** Changes one live page, global block or exhibit where `path` says; its mark is left as it was. */
export async function tamperPart(
  db: Queryable,
  siteId: string,
  partId: string,
  path: string,
  value: unknown,
): Promise<void> {
  const [was] = await db.rows<{ version: string | null; mark: string | null }>(sql`
    SELECT check_version AS version, check_mark AS mark FROM public.site_page_parts
    WHERE site_id = ${siteId}::uuid AND id = ${partId}::uuid`);
  await db.execute(sql`
    UPDATE public.site_page_parts
    SET live = jsonb_set(live, ${path}::text[], ${JSON.stringify(value)}::jsonb),
        version = version + 1, live_version = live_version + 1
    WHERE site_id = ${siteId}::uuid AND id = ${partId}::uuid`);
  // The database takes the mark away with the change: put back, as if it had not.
  await db.execute(sql`
    UPDATE public.site_page_parts
    SET check_version = ${was?.version ?? null}, check_mark = ${was?.mark ?? null}
    WHERE site_id = ${siteId}::uuid AND id = ${partId}::uuid`);
}

/** Takes every page, global block and exhibit off a site, live and in draft. */
export async function clearSitePages(db: Queryable, siteId: string): Promise<void> {
  await db.execute(sql`DELETE FROM public.site_exhibit_pages WHERE site_id = ${siteId}::uuid`);
  await db.execute(sql`DELETE FROM public.site_page_parts WHERE site_id = ${siteId}::uuid`);
  await db.execute(sql`
    DELETE FROM public.site_design_drafts WHERE site_id = ${siteId}::uuid AND part = 'pages'`);
}
