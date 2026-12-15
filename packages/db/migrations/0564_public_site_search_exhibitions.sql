-- What the public host reads of a site's search and sharing settings
-- (0234's `public_site_search`), now with the site's choice to show
-- exhibition history on its item pages (S-274, D-520), and its browse
-- categories' icons (T-124i), which the public pages read but 0234's
-- function never passed on (found by S-274's test: categories always fell
-- back to the name-based guess). Still only these keys of the document, so
-- nothing else a later setting adds reaches the public reader unless a
-- migration names it. The public pages check the whole object with core's
-- validateSiteSearchSettings before using it.
-- Also the site's own icon (S-161, D-499: the ID of one of the site's
-- media, named in every public page's head), which S-161 saved but no
-- migration passed on, so public pages always showed the Oculus icon
-- (found by train-M3-8 when this file met S-161).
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
  FROM public.site_search_settings s
  WHERE s.organization_id = p_org AND s.site_id = p_site
$$;
