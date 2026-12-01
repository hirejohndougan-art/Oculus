-- A page's map (T-086b1, D-179). Numbered 0168, reserved in docs/SPRINT.md.
--
-- The public reader can read no table (D-080), so, like 0159, two SECURITY
-- DEFINER functions owned by the migrating owner, search_path pinned, every
-- name qualified, EXECUTE left to PUBLIC (D-064); PUBLIC_READER_FUNCTIONS
-- in roles.ts lists them.
--
-- public_map_tiles() is the install's map tile provider from the System
--   settings: {"set": false} when the settings don't name one (the caller
--   uses the default), else {"set": true, "tiles": <stored value or null>}.
--   Only that one key leaves the settings; the caller checks it with core.
-- public_place_points(org, site, ids) is, of the given records, each place
--   that is public on the site (record_public_on_site, as every public
--   read) and has both coordinates: {id, lat, lng}. A record that isn't a
--   place, isn't public there, or has no position is left out, never named.
--   At most 50 IDs are looked at (a map block's limit).
-- A place's position becomes public only here, and only for places a site's
-- manager put on one of the site's maps (D-179).

CREATE FUNCTION public.public_map_tiles()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(
    (SELECT CASE WHEN s.settings ? 'mapTiles'
                 THEN jsonb_build_object('set', true, 'tiles', s.settings -> 'mapTiles')
                 ELSE jsonb_build_object('set', false) END
     FROM public.system_settings s
     LIMIT 1),
    jsonb_build_object('set', false))
$$;

CREATE FUNCTION public.public_place_points(p_org uuid, p_site uuid, p_ids uuid[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id::text, 'lat', r.latitude, 'lng', r.longitude) ORDER BY r.id), '[]'::jsonb)
  FROM public.records r
  WHERE r.organization_id = p_org
    AND r.id = ANY (p_ids[1:50])
    AND r.kind = 'place'
    AND r.latitude IS NOT NULL
    AND r.longitude IS NOT NULL
    AND public.record_public_on_site(r, p_site)
$$;
