-- "Seen in" on a record's public page (T-207k): the published exhibits that
-- use it. Nothing stored changes.
--
-- public_site_record_exhibits(org, site, record): when the record is public
-- on the site, the live exhibits of every site of the organization with a
-- live page (or a global block on one) that names it, or names a scan of it
-- that is public too: each with its site's ID, its title, and its main
-- page's address. On another site, only where that page shows it: public
-- there, or on its own home site (1080). One that isn't published is never
-- named, nor counted. NULL title or address: left out. SECURITY DEFINER as
-- the other public reads (D-064, D-080), listed in roles.ts; whether another
-- site is open to visitors is the caller's check.
CREATE FUNCTION public.public_site_record_exhibits(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH shown AS (
    SELECT r.id FROM public.records r
    WHERE r.organization_id = p_org AND r.id = p_record
      AND public.record_public_on_site(r, p_site)
  ),
  -- The record and its scans: an exhibit shows an item mostly by a scan's picture.
  named AS (
    SELECT shown.id FROM shown
    UNION ALL
    SELECT a.id FROM shown
    JOIN public.records a
      ON a.organization_id = p_org AND a.represents_id = shown.id AND a.kind = 'digital_asset'
     AND a.workflow_state = 'published'
  ),
  ids AS (SELECT array(SELECT named.id FROM named) AS list),
  parts AS (
    SELECT p.site_id, p.id, p.kind, p.live_refs
    FROM public.site_page_parts p, ids
    WHERE p.organization_id = p_org AND p.kind IN ('page', 'global') AND p.live IS NOT NULL
      AND cardinality(ids.list) > 0 AND p.live_refs && ids.list
      -- What is named there shows there.
      AND EXISTS (
        SELECT 1 FROM public.records r
        WHERE r.organization_id = p_org AND r.id = ANY (ids.list) AND p.live_refs @> ARRAY[r.id]
          AND (public.record_public_on_site(r, p.site_id)
               OR (r.site_id IS NOT NULL AND public.record_public_on_site(r, r.site_id))))
  ),
  pages AS (
    SELECT parts.site_id, parts.id FROM parts WHERE parts.kind = 'page'
    UNION
    SELECT g.site_id, q.id
    FROM parts g
    JOIN public.site_page_parts q
      ON q.organization_id = p_org AND q.site_id = g.site_id AND q.kind = 'page'
     AND q.live IS NOT NULL AND q.live_refs @> ARRAY[g.id]
    WHERE g.kind = 'global'
  ),
  exhibits AS (
    SELECT DISTINCT x.site_id, x.exhibit_id
    FROM pages
    JOIN public.site_exhibit_pages x
      ON x.organization_id = p_org AND x.site_id = pages.site_id AND x.live
     AND x.page_id = pages.id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('siteId', f.site_id, 'title', f.title,
                                               'address', f.address)
                            ORDER BY f.site_id <> p_site, f.title, f.address), '[]'::jsonb)
  FROM (
    SELECT e.site_id, e.live_name AS title, c.live_address AS address
    FROM exhibits
    JOIN public.site_page_parts e
      ON e.organization_id = p_org AND e.site_id = exhibits.site_id AND e.id = exhibits.exhibit_id
     AND e.kind = 'exhibit' AND e.live IS NOT NULL AND e.live_name IS NOT NULL
    JOIN public.site_exhibit_pages x
      ON x.organization_id = p_org AND x.site_id = e.site_id AND x.live AND x.exhibit_id = e.id
     AND x.position = 0
    JOIN public.site_page_parts c
      ON c.organization_id = p_org AND c.site_id = e.site_id AND c.id = x.page_id
     AND c.live_address IS NOT NULL
    ORDER BY e.site_id <> p_site, e.live_name, e.id
    LIMIT 50) f
$$;
