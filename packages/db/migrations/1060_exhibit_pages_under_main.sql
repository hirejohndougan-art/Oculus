-- An exhibit's pages are the children of its main page (T-207a, D-1050):
-- each has an address under the main page's (/exhibits/railroads/depot).
-- The service puts them there as they are saved. Here, the exhibits that are
-- live and have nothing in the draft: their pages move under their main
-- pages, live, and each old address sends visitors on to the new one. An
-- exhibit with anything in the draft, a page that would clash with another
-- or be too long, and a standard page (Contact, Privacy ...) stay as they
-- are until someone next saves them.
--
-- Nothing else of a page changes, and it can run again: a page already
-- under its main page is left alone.

DO $$
DECLARE
  page record;
BEGIN
  FOR page IN
    WITH settled AS (
      SELECT p.*, x.exhibit_id, x.position
      FROM public.site_page_parts p
      JOIN public.site_exhibit_pages x
        ON x.organization_id = p.organization_id AND x.site_id = p.site_id AND x.live
       AND x.page_id = p.id
      JOIN public.site_exhibit_pages n
        ON n.organization_id = p.organization_id AND n.site_id = p.site_id AND NOT n.live
       AND n.page_id = p.id AND n.exhibit_id = x.exhibit_id AND n.position = x.position
      JOIN public.site_page_parts e
        ON e.organization_id = p.organization_id AND e.site_id = p.site_id AND e.id = x.exhibit_id
      WHERE p.kind = 'page' AND p.live IS NOT NULL AND p.draft IS NULL AND NOT p.draft_removed
        AND e.live IS NOT NULL AND e.draft IS NULL AND NOT e.draft_removed
    ), wanted AS (
      SELECT c.organization_id, c.site_id, c.id, c.live_address AS was, c.live_changed_by,
             m.live_address || '/' || substring(c.live_address from '[^/]*$') AS now
      FROM settled c
      JOIN settled m
        ON m.organization_id = c.organization_id AND m.site_id = c.site_id
       AND m.exhibit_id = c.exhibit_id AND m.position = 0
      WHERE c.position > 0 AND m.live_address <> '/'
        AND NOT starts_with(c.live_address, m.live_address || '/')
        AND c.live_address NOT IN ('/', '/our-collections', '/about', '/contact',
                                   '/how-to-read-our-records', '/privacy', '/terms-of-use',
                                   '/accessibility')
    )
    SELECT w.* FROM wanted w
    WHERE char_length(w.now) <= 100 AND cardinality(string_to_array(w.now, '/')) <= 5
      AND (SELECT count(*) FROM wanted o
           WHERE o.organization_id = w.organization_id AND o.site_id = w.site_id
             AND o.now = w.now) = 1
      AND NOT EXISTS (SELECT 1 FROM public.site_page_parts p
                      WHERE p.organization_id = w.organization_id AND p.site_id = w.site_id
                        AND (p.live_address = w.now OR p.next_address = w.now))
    ORDER BY w.organization_id, w.site_id, w.id
  LOOP
    UPDATE public.site_page_parts
    SET live = jsonb_set(live, '{address}', to_jsonb(page.now)),
        version = version + 1, live_version = live_version + 1
    WHERE organization_id = page.organization_id AND site_id = page.site_id AND id = page.id;
    DELETE FROM public.site_redirects
    WHERE organization_id = page.organization_id AND site_id = page.site_id
      AND from_path = page.now;
    UPDATE public.site_redirects SET to_path = page.now
    WHERE organization_id = page.organization_id AND site_id = page.site_id
      AND to_path = page.was;
    INSERT INTO public.site_redirects (organization_id, site_id, from_path, to_path, changed_by)
    VALUES (page.organization_id, page.site_id, page.was, page.now, page.live_changed_by)
    ON CONFLICT (organization_id, site_id, from_path) DO UPDATE SET to_path = EXCLUDED.to_path;
  END LOOP;
END
$$;

-- An old link is never sent on to a page visitors can't see (T-207a): the
-- address of an unpublished exhibit's page would tell that it is there.
CREATE OR REPLACE FUNCTION public.public_site_redirect(p_org uuid, p_site uuid, p_path text)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT r.to_path
  FROM public.site_redirects r
  WHERE r.organization_id = p_org AND r.site_id = p_site AND r.from_path = p_path
    AND NOT EXISTS (
      SELECT 1 FROM public.site_page_parts p
      WHERE p.organization_id = p_org AND p.site_id = p_site
        AND p.next_address = rtrim(split_part(split_part(r.to_path, '?', 1), '#', 1), '/')
        AND p.live_address IS DISTINCT FROM p.next_address
        AND NOT EXISTS (
          SELECT 1 FROM public.site_page_parts l
          WHERE l.organization_id = p_org AND l.site_id = p_site
            AND l.live_address = p.next_address))
$$;
