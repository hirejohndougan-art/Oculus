-- Every place public on a site, with where it is (T-211 to T-213, D-1201):
-- for the map by year and what is near a place.
--
-- Like public_place_points (0238, 1172): SECURITY DEFINER, owned by the
-- migrating owner, search_path pinned, every name qualified, EXECUTE left to
-- PUBLIC (D-064), listed in PUBLIC_READER_FUNCTIONS (roles.ts).
--
-- At most 1,000 places, by title then ID; no position is said for one without
-- both coordinates. `approximate` unless `location_certainty` is exact
-- (D-1200); `area` for a town, street or neighborhood, which is near nothing.
-- IDs and positions only: the caller reads each one's public output.
CREATE FUNCTION public.public_site_places(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(
           jsonb_build_object('id', p.id::text)
           || CASE WHEN p.latitude IS NULL OR p.longitude IS NULL THEN '{}'::jsonb
                   ELSE jsonb_build_object('lat', p.latitude, 'lng', p.longitude)
                        || CASE WHEN p.certainty = 'exact' THEN '{}'::jsonb
                                ELSE '{"approximate": true}'::jsonb END
              END
           || CASE WHEN p.certainty = 'area' THEN '{"area": true}'::jsonb ELSE '{}'::jsonb END
           ORDER BY p.title, p.id), '[]'::jsonb)
  FROM (
    SELECT r.id, r.title, r.latitude, r.longitude,
           coalesce(r.fields ->> 'location_certainty', '') AS certainty
    FROM public.records r
    WHERE r.organization_id = p_org
      AND r.kind = 'place'
      AND public.record_public_on_site(r, p_site)
    ORDER BY r.title, r.id
    LIMIT 1000) p
$$;
