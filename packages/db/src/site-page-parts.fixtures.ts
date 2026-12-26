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

/**
 * Fills a site with `pages` live pages at /p/<n> and `exhibits` exhibits of
 * ten of them each (or `each`) (the first its cover), as publishing them would, straight
 * into the database. Page n links to page n + 1, and every hundredth shows
 * the site's one global block. Returns how page, exhibit and block n are named.
 */
export async function fillSite(
  db: Queryable,
  where: { readonly organizationId: string; readonly siteId: string; readonly by: string },
  count: { readonly pages: number; readonly exhibits: number; readonly each?: number },
): Promise<{
  readonly page: (n: number) => string;
  readonly exhibit: (n: number) => string;
  readonly block: string;
}> {
  const { organizationId, siteId, by } = where;
  const each = count.each ?? 10;
  const id = (kind: string, n: number) =>
    `${n.toString(16).padStart(8, "0")}-${kind}-4000-8000-${siteId.slice(24)}`;
  const named = (kind: string) =>
    sql`(lpad(to_hex(n), 8, '0') || ${`-${kind}-4000-8000-${siteId.slice(24)}`})::text`;
  const block = id("b10c", 1);
  await db.execute(sql`
    INSERT INTO public.site_page_parts
      (organization_id, site_id, id, kind, live, live_position, next_position, version,
       live_version, changed_by, live_changed_by, live_changed_at)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, (p.doc ->> 'id')::uuid, p.kind, p.doc, p.n, p.n,
           1, 1, ${by}::uuid, ${by}::uuid, now()
    FROM (
      SELECT 'page' AS kind, n, jsonb_build_object(
               'id', ${named("9a9e")}, 'title', 'Invented page ' || n, 'address', '/p/' || n,
               'blocks', jsonb_build_array(
                 jsonb_build_object('type', 'text',
                   'paragraphs', jsonb_build_array(rtrim(repeat('Invented words. ', 20)))),
                 jsonb_build_object('type', 'links', 'items', jsonb_build_array(jsonb_build_object(
                   'label', 'Next', 'link', jsonb_build_object('type', 'page', 'pageId',
                     lpad(to_hex(n % ${count.pages} + 1), 8, '0')
                       || ${`-9a9e-4000-8000-${siteId.slice(24)}`})))))
                 || CASE WHEN n % 100 = 0
                         THEN jsonb_build_array(jsonb_build_object('type', 'global',
                                                                   'globalId', ${block}::text))
                         ELSE '[]'::jsonb END) AS doc
      FROM generate_series(1, ${count.pages}) AS n
      UNION ALL
      SELECT 'exhibit', n, jsonb_build_object('id', ${named("e8b1")}, 'title', 'Invented exhibit ' || n)
      FROM generate_series(1, ${count.exhibits}) AS n
      UNION ALL
      SELECT 'global', 1, jsonb_build_object('id', ${block}::text, 'name', 'Note', 'blocks',
        jsonb_build_array(jsonb_build_object('type', 'text',
                                             'paragraphs', jsonb_build_array('Closed on holidays.'))))
    ) p`);
  // As the server's own housekeeping would soon after: planned for what is there now.
  await db.execute(sql`ANALYZE public.site_page_parts`);
  await db.execute(sql`
    INSERT INTO public.site_exhibit_pages
      (organization_id, site_id, live, page_id, exhibit_id, position)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, l.live, ${named("9a9e")}::uuid,
           (lpad(to_hex((n - 1) / ${each}::int + 1), 8, '0') || ${`-e8b1-4000-8000-${siteId.slice(24)}`})::uuid,
           (n - 1) % ${each}::int
    FROM generate_series(1, ${count.exhibits * each}) AS n CROSS JOIN (VALUES (true), (false)) AS l(live)`);
  await db.execute(sql`
    INSERT INTO public.site_pages (organization_id, site_id, pages, version, changed_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, '{}'::jsonb, 1, ${by}::uuid)
    ON CONFLICT DO NOTHING`);
  await db.execute(sql`ANALYZE public.site_page_parts, public.site_exhibit_pages`);
  return { page: (n) => id("9a9e", n), exhibit: (n) => id("e8b1", n), block };
}
