-- The Exhibits page (T-207e, D-1060) lists every published exhibit, so the
-- public reader may read them a page at a time: what each is called, its
-- summary and days, and where its main page is. Nothing stored changes.
--
-- public_site_exhibits(org, site, now, past, offset, limit): the live ones
-- whose main page is live too, never one that is only drafted or was taken
-- down. `past`: true for those whose last day is before today in the
-- organization's own time zone, the latest to close first; false for the
-- rest, in the site's order; NULL for all of them. `total` counts what was
-- asked for. SECURITY DEFINER as the other public reads (D-064, D-080),
-- listed in roles.ts. Safe to run again.
CREATE OR REPLACE FUNCTION public.public_site_exhibits(p_org uuid, p_site uuid, p_now timestamptz,
  p_past boolean, p_offset integer, p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH today AS (
    SELECT to_char(p_now AT TIME ZONE coalesce(
      (SELECT o.time_zone FROM public.organizations o WHERE o.id = p_org), 'UTC'), 'YYYY-MM-DD') AS day
  ),
  shown AS (
    SELECT e.id, e.live, e.live_position, c.live_address AS address,
           -- Days are stored as YYYY-MM-DD, so text compares as days do; none, and it never closes.
           coalesce(e.live ->> 'closesOn' < (SELECT today.day FROM today), false) AS past
    FROM public.site_page_parts e
    JOIN public.site_exhibit_pages x
      ON x.organization_id = p_org AND x.site_id = p_site AND x.live AND x.exhibit_id = e.id
     AND x.position = 0
    JOIN public.site_page_parts c
      ON c.organization_id = p_org AND c.site_id = p_site AND c.id = x.page_id
    WHERE e.organization_id = p_org AND e.site_id = p_site AND e.kind = 'exhibit'
      AND e.live IS NOT NULL AND c.live_address IS NOT NULL
  ),
  wanted AS (
    SELECT * FROM shown WHERE p_past IS NULL OR shown.past = p_past
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM wanted),
    'exhibits', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'title', l.live ->> 'title',
          'summary', l.live ->> 'summary',
          'opensOn', l.live ->> 'opensOn',
          'closesOn', l.live ->> 'closesOn',
          'address', l.address) ORDER BY l.n), '[]'::jsonb)
      FROM (
        SELECT w.live, w.address, row_number() OVER (
                 ORDER BY CASE WHEN p_past THEN w.live ->> 'closesOn' END DESC,
                          w.live_position, w.id) AS n
        FROM wanted w
        ORDER BY n
        OFFSET greatest(p_offset, 0)
        LIMIT least(greatest(p_limit, 1), 100)
      ) l))
$$;
