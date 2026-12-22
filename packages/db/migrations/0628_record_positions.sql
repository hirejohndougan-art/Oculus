-- A record's own position on a map (S-493 part a, D-637; the rules a public
-- map follows are D-484's, core `@oculus/core/map-points`). Numbered above
-- every number on main and on the held branches (T-171d2's 0627).
--
-- record_positions: one point per record of any kind (a place keeps its
-- own coordinates in `records`, 0002, which this doesn't change), with its
-- precision: `exact`; `blurred`, shown on public maps only at the middle of
-- its 0.01 degree cell, about a kilometre (a grave, a find site, a private
-- house); or `hidden`, never on a public map. Who set it and when. Staff
-- set it with the record's edit permission (the service checks); it goes
-- with its record.
--
-- public_record_points: the points of a site's records public there now,
-- blurred ones already moved to their cell's middle and hidden ones left
-- out, so a blurred point's true position never reaches the public reader.
-- At most 5,000 (D-484's cap), in record ID order. SECURITY DEFINER like
-- the other public reader functions (S-019, D-080): the public reader has
-- no privilege on record_positions.

CREATE TABLE public.record_positions (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  latitude double precision NOT NULL CONSTRAINT record_positions_latitude
    CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CONSTRAINT record_positions_longitude
    CHECK (longitude BETWEEN -180 AND 180),
  precision text NOT NULL DEFAULT 'exact' CONSTRAINT record_positions_precision
    CHECK (precision IN ('exact', 'blurred', 'hidden')),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id),
  CONSTRAINT record_positions_record FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE FUNCTION public.public_record_points(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'kind', p.kind, 'lat', p.lat, 'lng', p.lng,
           'precision', p.precision) ORDER BY p.id), '[]'::jsonb)
  FROM (
    SELECT r.id::text AS id, r.kind, x.precision,
           CASE WHEN x.precision = 'blurred'
                THEN round(((floor(x.latitude / 0.01) + 0.5) * 0.01)::numeric, 6)::float8
                ELSE x.latitude END AS lat,
           CASE WHEN x.precision = 'blurred'
                THEN round(((floor(x.longitude / 0.01) + 0.5) * 0.01)::numeric, 6)::float8
                ELSE x.longitude END AS lng
    FROM public.record_positions x
    JOIN public.records r ON r.organization_id = x.organization_id AND r.id = x.record_id
    WHERE x.organization_id = p_org
      AND x.precision <> 'hidden'
      AND public.record_public_on_site(r, p_site)
    ORDER BY r.id
    LIMIT 5000) p
$$;
