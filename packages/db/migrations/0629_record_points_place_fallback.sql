-- A linked place's position as a record's fallback on public maps (S-493b
-- part 1, D-638). Numbered above every number on main and on the held
-- branches (0628 on main; no held branch takes a migration).
--
-- public_record_points (0628) now also gives, for a record public on the
-- site that has no position of its own (no row in record_positions at all,
-- so a position marked `hidden` still hides the record), the position of
-- the first place it links to (a `place` value's `recordId`, in stored
-- order: jsonb's key order) when that place is this organization's, public
-- on the same site and has both coordinates. Such a point is exact (the place's own public
-- coordinates) and names the place in `placeId`, so the caller can check
-- that the record's public output links to that place: a place value can
-- sit in a staff-only field, and then the record is left off the map, as
-- public_records_naming's caller does (0153). Own points keep 0628's shape.
-- Still at most 5,000 in record ID order, own and fallback together.

CREATE OR REPLACE FUNCTION public.public_record_points(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(
           CASE WHEN p.place_id IS NULL
                THEN jsonb_build_object('id', p.id, 'kind', p.kind, 'lat', p.lat,
                                        'lng', p.lng, 'precision', p.precision)
                ELSE jsonb_build_object('id', p.id, 'kind', p.kind, 'lat', p.lat,
                                        'lng', p.lng, 'precision', p.precision,
                                        'placeId', p.place_id)
           END ORDER BY p.id), '[]'::jsonb)
  FROM (
    SELECT u.id, u.kind, u.precision, u.lat, u.lng, u.place_id
    FROM (
      SELECT r.id::text AS id, r.kind, x.precision,
             CASE WHEN x.precision = 'blurred'
                  THEN round(((floor(x.latitude / 0.01) + 0.5) * 0.01)::numeric, 6)::float8
                  ELSE x.latitude END AS lat,
             CASE WHEN x.precision = 'blurred'
                  THEN round(((floor(x.longitude / 0.01) + 0.5) * 0.01)::numeric, 6)::float8
                  ELSE x.longitude END AS lng,
             NULL::text AS place_id
      FROM public.record_positions x
      JOIN public.records r ON r.organization_id = x.organization_id AND r.id = x.record_id
      WHERE x.organization_id = p_org
        AND x.precision <> 'hidden'
        AND public.record_public_on_site(r, p_site)
      UNION ALL
      SELECT r.id::text, r.kind, 'exact', f.latitude, f.longitude, f.id::text
      FROM public.records r
      CROSS JOIN LATERAL (
        SELECT pl.id, pl.latitude, pl.longitude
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
          AND public.record_public_on_site(pl, p_site)
        ORDER BY v.n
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
