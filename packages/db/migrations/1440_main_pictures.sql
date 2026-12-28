-- The main picture of a person, family, organization, place or event
-- (S-2880, D-1440): which of the pictures that show it stands on its card,
-- and which part of that picture shows.
--
-- main_pictures: one row for a record whose picture staff chose. `x`, `y`,
-- `w` and `h` are the part shown, in fractions of the picture as it was shown
-- then (turned and cropped as `recipe`, 0546's, says; null for as uploaded);
-- all four null for the middle of it. A picture turned since no longer has
-- that part, so it is left out until someone chooses again.
--
-- No foreign key to the record or the file, on purpose: a row of one deleted
-- says nothing (every read joins the picture as it is now), and a record or
-- file restored has its main picture back. It holds IDs only.
--
-- public_main_picture: the picture a public card shows, as 0550's functions
-- read (SECURITY DEFINER, search_path pinned, EXECUTE left to PUBLIC, D-064;
-- listed in roles.ts). Only for a record public on the site, only a picture
-- the public may see there: on an asset public on the site, not hidden, the
-- file not held or infected, never one known only by a staff-only tag. The
-- one staff chose while it still shows the record; else the first of its own
-- pictures, else the first it is tagged in (`tag`: the box, in fractions of
-- the original); else null.

CREATE TABLE public.main_pictures (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  record_id uuid NOT NULL,
  file_id uuid NOT NULL,
  x double precision,
  y double precision,
  w double precision,
  h double precision,
  recipe jsonb
    CHECK (recipe IS NULL OR (jsonb_typeof(recipe) = 'object' AND octet_length(recipe::text) <= 2000)),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT main_pictures_part CHECK (
    (x IS NULL AND y IS NULL AND w IS NULL AND h IS NULL)
    OR (x IS NOT NULL AND y IS NOT NULL AND w IS NOT NULL AND h IS NOT NULL
        AND x >= 0 AND y >= 0 AND w > 0 AND h > 0
        AND x + w <= 1.0000001 AND y + h <= 1.0000001)),
  PRIMARY KEY (organization_id, record_id)
);

-- A picture for a person, family, organization, place or event, and a picture.
CREATE FUNCTION public.main_pictures_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = NEW.record_id
      AND r.kind IN ('agent', 'place', 'event')
  ) OR NOT EXISTS (
    SELECT 1 FROM public.stored_files f
    WHERE f.organization_id = NEW.organization_id AND f.id = NEW.file_id
      AND f.media_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp')
  ) THEN
    RAISE EXCEPTION 'A main picture is an image, for a person, family, organization, place or event.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'main_pictures_of';
  END IF;
  IF NEW.set_at < now() OR NEW.set_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A main picture is chosen when it is chosen.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'main_pictures_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER main_pictures_check BEFORE INSERT OR UPDATE ON public.main_pictures
  FOR EACH ROW EXECUTE FUNCTION public.main_pictures_check();
-- Every guard trigger fires in replica mode too (D-067).
ALTER TABLE public.main_pictures ENABLE ALWAYS TRIGGER main_pictures_check;

CREATE FUNCTION public.public_main_picture(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH me AS (
    SELECT r.id, r.kind FROM public.records r
    WHERE r.organization_id = p_org AND r.id = p_record
      AND r.kind IN ('agent', 'place', 'event')
      AND public.record_public_on_site(r, p_site)
  ),
  chosen AS (
    SELECT m.* FROM public.main_pictures m JOIN me ON me.id = m.record_id
    WHERE m.organization_id = p_org
  ),
  shows AS (
    -- Its own pictures.
    SELECT f.id AS file_id, 0 AS rank, NULL::jsonb AS tag
    FROM me
    JOIN public.records a ON a.organization_id = p_org AND a.represents_id = me.id
    JOIN public.stored_files f ON f.organization_id = p_org AND f.record_id = a.id
    UNION ALL
    -- Those it is tagged in.
    SELECT t.file_id, 1, jsonb_build_object('x', t.x, 'y', t.y, 'w', t.w, 'h', t.h)
    FROM me
    JOIN public.photo_tags t ON t.organization_id = p_org AND t.person_id = me.id
    WHERE NOT t.staff_only
    UNION ALL
    -- For a place or an event, one of a record that names it: only when chosen.
    SELECT f.id, 2, NULL
    FROM me
    JOIN chosen c ON true
    JOIN public.stored_files f ON f.organization_id = p_org AND f.id = c.file_id
    JOIN public.records a ON a.organization_id = p_org AND a.id = f.record_id
    JOIN public.records i ON i.organization_id = p_org AND i.id = a.represents_id
    WHERE me.kind IN ('place', 'event')
      AND jsonb_path_exists(i.fields, 'lax $.*[*] ? (@.recordId == $id)'::jsonpath,
                            jsonb_build_object('id', me.id::text))
  )
  SELECT jsonb_strip_nulls(jsonb_build_object(
           'assetId', a.id::text,
           'title', coalesce(i.title, a.title),
           'itemId', i.id::text,
           'fileId', f.id::text,
           'chosen', CASE WHEN c.file_id IS NOT NULL THEN true END,
           'part', CASE WHEN c.x IS NOT NULL AND c.recipe IS NOT DISTINCT FROM ia.recipe
                        THEN jsonb_build_object('x', c.x, 'y', c.y, 'w', c.w, 'h', c.h) END,
           'tag', s.tag))
  FROM shows s
  JOIN public.stored_files f ON f.organization_id = p_org AND f.id = s.file_id
  JOIN public.records a ON a.organization_id = p_org AND a.id = f.record_id
  LEFT JOIN chosen c ON c.file_id = f.id
  LEFT JOIN public.image_adjustments ia ON ia.organization_id = p_org AND ia.file_id = f.id
  LEFT JOIN public.scan_order o ON o.organization_id = p_org AND o.scan_id = a.id
                               AND o.item_id = a.represents_id
  LEFT JOIN public.records i ON i.organization_id = p_org AND i.id = a.represents_id
                            AND i.id <> p_record AND public.record_public_on_site(i, p_site)
  WHERE a.kind = 'digital_asset'
    AND f.media_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp')
    AND public.record_public_on_site(a, p_site)
    AND NOT EXISTS (SELECT 1 FROM public.hidden_assets h
                    WHERE h.organization_id = p_org AND h.record_id = a.id)
    AND NOT EXISTS (SELECT 1 FROM public.stored_file_holds h
                    WHERE h.organization_id = p_org AND h.file_id = f.id
                      AND h.change = 'attach' AND h.state <> 'approved')
    AND NOT EXISTS (SELECT 1 FROM public.file_scans v
                    WHERE v.organization_id = p_org AND v.sha256 = f.sha256
                      AND v.state = 'infected')
  ORDER BY c.file_id IS NOT NULL DESC, s.rank, o.position NULLS LAST, a.title COLLATE "C",
           a.created_at, a.id, f.created_at, f.id
  LIMIT 1
$$;
