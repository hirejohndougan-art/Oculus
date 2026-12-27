-- How sure a place's map position is (T-210b, T-210c, D-1200). Numbered above
-- every number on main (1132), below the review runs' 1160 to 1189.
--
-- A place says it in its own field `location_certainty` (core's
-- PLACE_CERTAINTY_KEY): `exact`, `approximate` or `area`. No column: the
-- field is kept, versioned and imported with the record's others. Anything
-- but `exact`, or no value, is approximate, so an estimate is never shown as
-- exact.
--
-- public_record_points (0629) now chooses the linked place that stands in for
-- a record with no position of its own like this:
-- - a place marked `area` never does, nor one that another place public on
--   the site names as its larger place (a town with buildings in it, a
--   street with shops on it), so a photo of a shop linked to its town alone
--   is left off the map rather than put in the middle of town;
-- - of the others an exact one comes first, then stored order as before.
-- The point carries `approximate: true` unless its place is `exact`.
-- public_place_points (0238) says the same of each place on a page's map.

CREATE OR REPLACE FUNCTION public.public_record_points(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH larger AS MATERIALIZED (
    SELECT DISTINCT j.rid #>> '{}' AS id
    FROM public.records c
    CROSS JOIN LATERAL jsonb_path_query(c.fields,
           'strict $.** ? (@.recordId.type() == "string").recordId') AS j(rid)
    WHERE c.organization_id = p_org
      AND c.kind = 'place'
      AND j.rid #>> '{}' <> c.id::text
      AND public.record_public_on_site(c, p_site)
  )
  SELECT coalesce(jsonb_agg(
           jsonb_build_object('id', p.id, 'kind', p.kind, 'lat', p.lat,
                              'lng', p.lng, 'precision', p.precision)
           || CASE WHEN p.place_id IS NULL THEN '{}'::jsonb
                   ELSE jsonb_build_object('placeId', p.place_id) END
           || CASE WHEN p.approximate THEN '{"approximate": true}'::jsonb ELSE '{}'::jsonb END
           ORDER BY p.id), '[]'::jsonb)
  FROM (
    SELECT u.id, u.kind, u.precision, u.lat, u.lng, u.place_id, u.approximate
    FROM (
      SELECT r.id::text AS id, r.kind, x.precision,
             CASE WHEN x.precision = 'blurred'
                  THEN round(((floor(x.latitude / 0.01) + 0.5) * 0.01)::numeric, 6)::float8
                  ELSE x.latitude END AS lat,
             CASE WHEN x.precision = 'blurred'
                  THEN round(((floor(x.longitude / 0.01) + 0.5) * 0.01)::numeric, 6)::float8
                  ELSE x.longitude END AS lng,
             NULL::text AS place_id,
             false AS approximate
      FROM public.record_positions x
      JOIN public.records r ON r.organization_id = x.organization_id AND r.id = x.record_id
      WHERE x.organization_id = p_org
        AND x.precision <> 'hidden'
        AND public.record_public_on_site(r, p_site)
      UNION ALL
      SELECT r.id::text, r.kind, 'exact', f.latitude, f.longitude, f.id::text, NOT f.exact
      FROM public.records r
      CROSS JOIN LATERAL (
        SELECT pl.id, pl.latitude, pl.longitude,
               coalesce(pl.fields ->> 'location_certainty', '') = 'exact' AS exact
        FROM (
          SELECT CASE WHEN (j.rid #>> '{}')
                             ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                      THEN (j.rid #>> '{}')::uuid END AS rid,
                 j.n
          FROM jsonb_path_query(r.fields,
                 'strict $.** ? (@.recordId.type() == "string").recordId')
               WITH ORDINALITY AS j(rid, n)) v
        JOIN public.records pl
          ON pl.organization_id = r.organization_id AND pl.id = v.rid
        WHERE pl.kind = 'place'
          AND pl.id <> r.id
          AND pl.latitude IS NOT NULL
          AND pl.longitude IS NOT NULL
          AND coalesce(pl.fields ->> 'location_certainty', '') <> 'area'
          AND NOT EXISTS (SELECT 1 FROM larger l WHERE l.id = pl.id::text)
          AND public.record_public_on_site(pl, p_site)
        ORDER BY coalesce(pl.fields ->> 'location_certainty', '') = 'exact' DESC, v.n
        LIMIT 1) f
      WHERE r.organization_id = p_org
        AND r.kind <> 'place'
        AND NOT EXISTS (
          SELECT 1 FROM public.record_positions x
          WHERE x.organization_id = r.organization_id AND x.record_id = r.id)
        AND public.record_public_on_site(r, p_site)
    ) u
    ORDER BY u.id
    LIMIT 5000) p
$$;

CREATE OR REPLACE FUNCTION public.public_place_points(p_org uuid, p_site uuid, p_ids uuid[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(
           jsonb_build_object('id', r.id::text, 'lat', r.latitude, 'lng', r.longitude)
           || CASE WHEN coalesce(r.fields ->> 'location_certainty', '') = 'exact'
                   THEN '{}'::jsonb ELSE '{"approximate": true}'::jsonb END
           ORDER BY r.id), '[]'::jsonb)
  FROM public.records r
  WHERE r.organization_id = p_org
    AND r.id = ANY (p_ids[1:50])
    AND r.kind = 'place'
    AND r.latitude IS NOT NULL
    AND r.longitude IS NOT NULL
    AND public.record_public_on_site(r, p_site)
$$;
