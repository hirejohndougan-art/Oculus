-- A news post dated ahead goes live by itself on its day (S-2850).
--
-- public_site_news and public_site_news_post (0242) gave every published
-- post, whatever its date. Now one waits until its date has begun on the
-- organization's own clocks (0029); until then it is as missing as a draft.
-- Who may call them, and everything else they give, stays as it was.

CREATE OR REPLACE FUNCTION public.public_site_news(p_org uuid, p_site uuid, p_offset integer,
  p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH page AS (
    SELECT n.document, row_number() OVER () AS n
    FROM (SELECT p.document FROM public.site_news_posts p
          WHERE p.organization_id = p_org AND p.site_id = p_site AND p.state = 'published'
            AND p.dated <= (SELECT (now() AT TIME ZONE o.time_zone)::date
                            FROM public.organizations o WHERE o.id = p_org)
          ORDER BY p.dated DESC, p.created_at DESC, p.id
          OFFSET greatest(p_offset, 0)
          LIMIT least(greatest(p_limit, 1), 50) + 1) AS n
  )
  SELECT jsonb_build_object(
    'posts', coalesce((SELECT jsonb_agg(document ORDER BY n) FROM page
                       WHERE n <= least(greatest(p_limit, 1), 50)), '[]'::jsonb),
    'more', (SELECT count(*) FROM page) > least(greatest(p_limit, 1), 50))
$$;

CREATE OR REPLACE FUNCTION public.public_site_news_post(p_org uuid, p_site uuid, p_slug text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.document FROM public.site_news_posts p
  WHERE p.organization_id = p_org AND p.site_id = p_site AND p.slug = p_slug
    AND p.state = 'published'
    AND p.dated <= (SELECT (now() AT TIME ZONE o.time_zone)::date
                    FROM public.organizations o WHERE o.id = p_org)
$$;
