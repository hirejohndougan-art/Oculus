-- Items from the organization's other sites in an exhibit (T-207j, D-1070).
-- Nothing stored changes: an exhibit's page names a record by its ID, as
-- before, and until now one that isn't public on the exhibit's own site was
-- always left out.
--
-- public_site_borrowed_records(org, site, ids): of these records, those a
-- live exhibit of the site names that aren't public on the site itself but
-- are public now on their own home site, another of the same organization:
-- each with that site's ID. By `record_public_on_site`, asked of the home
-- site, so a record withdrawn, held, marked or never published there is as
-- if it weren't named. One no live exhibit of the site names is left out
-- too, so nobody can ask what the other sites have. SECURITY DEFINER as the
-- other public reads (D-064, D-080), listed in roles.ts; whether the home
-- site is open to visitors is the caller's check, as for every page there.
CREATE FUNCTION public.public_site_borrowed_records(p_org uuid, p_site uuid, p_ids uuid[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH places AS (
    -- The live parts of the site that name any of them: a page of a live
    -- exhibit, an exhibit itself, or a global block a page of one places.
    SELECT p.live_refs
    FROM public.site_page_parts p
    WHERE p.organization_id = p_org AND p.site_id = p_site AND p.live IS NOT NULL
      AND p.live_refs && p_ids
      AND (p.kind = 'exhibit'
           OR EXISTS (
             SELECT 1
             FROM public.site_exhibit_pages x
             JOIN public.site_page_parts e
               ON e.organization_id = p_org AND e.site_id = p_site AND e.id = x.exhibit_id
              AND e.live IS NOT NULL
             JOIN public.site_page_parts g
               ON g.organization_id = p_org AND g.site_id = p_site AND g.id = x.page_id
              AND g.live IS NOT NULL
             WHERE x.organization_id = p_org AND x.site_id = p_site AND x.live
               AND (g.id = p.id OR (p.kind = 'global' AND g.live_refs @> ARRAY[p.id]))))
  )
  SELECT coalesce(jsonb_object_agg(r.id, r.site_id), '{}'::jsonb)
  FROM public.records r
  WHERE r.organization_id = p_org AND r.id = ANY (p_ids)
    AND r.site_id IS NOT NULL AND r.site_id <> p_site
    AND EXISTS (SELECT 1 FROM places WHERE places.live_refs @> ARRAY[r.id])
    AND NOT public.record_public_on_site(r, p_site)
    AND public.record_public_on_site(r, r.site_id)
$$;
