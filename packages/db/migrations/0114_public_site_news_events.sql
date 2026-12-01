-- A site's news posts and events on its public host (T-088j2, D-176).
-- Numbered 0114, reserved in docs/SPRINT.md.
--
-- The public reader can read no table (D-080), so, like 0101's
-- public_site_page, SECURITY DEFINER functions owned by the migrating
-- owner, search_path pinned, every name qualified, EXECUTE left to PUBLIC
-- (D-064), listed in roles.ts's PUBLIC_READER_FUNCTIONS. They return
-- **published** posts and events only (never a draft), their documents as
-- stored (the caller checks each with core again before drawing it), and
-- never who changed what or when, nor where an imported event came from.
--
-- public_site_news(org, site, offset, limit): one page of the site's
--   published posts, newest date first: `{ posts: [document …], more }`;
--   at most 50 a page.
-- public_site_news_post(org, site, slug): the published post at that
--   address, or NULL.
-- public_site_events(org, site, now, offset, limit): one page of the site's
--   published events not yet over at `now`, soonest first:
--   `{ events: [{ id, document } …], more, timeZone }`, the organization's
--   time zone (0029) to show their times in; at most 50 a page.
-- public_site_event(org, site, id): the published event, `{ id, document,
--   timeZone }`, or NULL (an event over since is still found by its link).

CREATE FUNCTION public.public_site_news(p_org uuid, p_site uuid, p_offset integer,
  p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH page AS (
    SELECT n.document, row_number() OVER () AS n
    FROM (SELECT p.document FROM public.site_news_posts p
          WHERE p.organization_id = p_org AND p.site_id = p_site AND p.state = 'published'
          ORDER BY p.dated DESC, p.created_at DESC, p.id
          OFFSET greatest(p_offset, 0)
          LIMIT least(greatest(p_limit, 1), 50) + 1) AS n
  )
  SELECT jsonb_build_object(
    'posts', coalesce((SELECT jsonb_agg(document ORDER BY n) FROM page
                       WHERE n <= least(greatest(p_limit, 1), 50)), '[]'::jsonb),
    'more', (SELECT count(*) FROM page) > least(greatest(p_limit, 1), 50))
$$;

CREATE FUNCTION public.public_site_news_post(p_org uuid, p_site uuid, p_slug text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.document FROM public.site_news_posts p
  WHERE p.organization_id = p_org AND p.site_id = p_site AND p.slug = p_slug
    AND p.state = 'published'
$$;

CREATE FUNCTION public.public_site_events(p_org uuid, p_site uuid, p_now timestamptz,
  p_offset integer, p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH page AS (
    SELECT e.id, e.document, row_number() OVER () AS n
    FROM (SELECT ev.id, ev.document FROM public.site_events ev
          WHERE ev.organization_id = p_org AND ev.site_id = p_site
            AND ev.state = 'published' AND ev.ends_at > p_now
          ORDER BY ev.starts_at, ev.id
          OFFSET greatest(p_offset, 0)
          LIMIT least(greatest(p_limit, 1), 50) + 1) AS e
  )
  SELECT jsonb_build_object(
    'events', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id::text, 'document', document)
                                         ORDER BY n)
                        FROM page WHERE n <= least(greatest(p_limit, 1), 50)), '[]'::jsonb),
    'more', (SELECT count(*) FROM page) > least(greatest(p_limit, 1), 50),
    'timeZone', (SELECT o.time_zone FROM public.organizations o WHERE o.id = p_org))
$$;

CREATE FUNCTION public.public_site_event(p_org uuid, p_site uuid, p_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object('id', e.id::text, 'document', e.document,
    'timeZone', (SELECT o.time_zone FROM public.organizations o WHERE o.id = p_org))
  FROM public.site_events e
  WHERE e.organization_id = p_org AND e.site_id = p_site AND e.id = p_id
    AND e.state = 'published'
$$;
