-- The websites a site lets show its embed pages in a frame (T-167, D-493),
-- for the site's public host. Built as 0496 (N10's range, SPRINT.md
-- round 3); renumbered 0577 by train-M3-11.
--
-- They are kept in the site's search and sharing settings
-- (`site_search_settings.document -> 'embedOrigins'`, checked by core's
-- validateSiteSearchSettings when saved). This function hands the public
-- reader that list alone (D-080): `[]` before any settings were saved or
-- when the site lists none, so embedding is off. It is a function of its
-- own, not another key of `public_site_search`, so later changes to that
-- function can't drop it and only the embed pages read it. The public
-- host checks every entry again before naming it in `frame-ancestors`.
CREATE FUNCTION public.public_site_embed_origins(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT CASE WHEN jsonb_typeof(s.document -> 'embedOrigins') = 'array'
                 THEN s.document -> 'embedOrigins'
                 ELSE '[]'::jsonb END
       FROM public.site_search_settings s
      WHERE s.organization_id = p_org AND s.site_id = p_site),
    '[]'::jsonb)
$$;
