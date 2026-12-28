-- The picture people see when they share a page of a site (S-2860): the ID of
-- one of the site's media, named in the head of its public pages. As 0564,
-- the public reader is given only the keys a migration names; the rest of the
-- function is as it was.
CREATE OR REPLACE FUNCTION public.public_site_search(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
           'indexing', s.document -> 'indexing',
           'description', s.document -> 'description')
         || CASE WHEN s.document -> 'exhibitionHistory' = 'true'::jsonb
                 THEN jsonb_build_object('exhibitionHistory', true)
                 ELSE '{}'::jsonb END
         || CASE WHEN jsonb_typeof(s.document -> 'categoryIcons') = 'object'
                 THEN jsonb_build_object('categoryIcons', s.document -> 'categoryIcons')
                 ELSE '{}'::jsonb END
         || CASE WHEN jsonb_typeof(s.document -> 'favicon') = 'string'
                 THEN jsonb_build_object('favicon', s.document -> 'favicon')
                 ELSE '{}'::jsonb END
         || CASE WHEN jsonb_typeof(s.document -> 'shareImage') = 'string'
                 THEN jsonb_build_object('shareImage', s.document -> 'shareImage')
                 ELSE '{}'::jsonb END
  FROM public.site_search_settings s
  WHERE s.organization_id = p_org AND s.site_id = p_site
$$;
