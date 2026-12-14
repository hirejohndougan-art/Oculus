-- Image adjustments (S-437b, D-430): rotate, flip, crop and tone fixes for
-- one image file, kept as a recipe beside the file and never written into
-- it. The stored original, its checksum and fixity stay as uploaded;
-- thumbnails, IIIF sizes and tiles and info.json are made from it with the
-- recipe applied (the service and the decoder do that). A row means the
-- file has a recipe; no row, none ("Reset" deletes the row).
--
-- The recipe's shape and ranges are core's `parseImageAdjustment`'s to
-- check; the database keeps it an object of bounded size, for an image
-- file of a digital asset. Every change is logged
-- (image_adjustment_events, append-only), with the recipe it set (null
-- for a reset). Who may change one is the service's decision.

CREATE TABLE public.image_adjustments (
  organization_id uuid NOT NULL,
  file_id uuid NOT NULL,
  record_id uuid NOT NULL,
  recipe jsonb NOT NULL
    CONSTRAINT image_adjustments_recipe_object
    CHECK (jsonb_typeof(recipe) = 'object' AND octet_length(recipe::text) <= 2000),
  adjusted_by uuid NOT NULL REFERENCES public.users (id),
  adjusted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, file_id),
  FOREIGN KEY (organization_id, file_id)
    REFERENCES public.stored_files (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX image_adjustments_record ON public.image_adjustments (organization_id, record_id);

CREATE FUNCTION public.image_adjustments_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  found_record uuid;
  found_type text;
  found_kind text;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id
      OR NEW.file_id IS DISTINCT FROM OLD.file_id
      OR NEW.record_id IS DISTINCT FROM OLD.record_id) THEN
    RAISE EXCEPTION 'An adjustment stays with its file.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'image_adjustments_identity';
  END IF;
  IF NEW.adjusted_at < now() OR NEW.adjusted_at > clock_timestamp() THEN
    RAISE EXCEPTION 'An image is adjusted when it is adjusted.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'image_adjustments_now';
  END IF;
  SELECT f.record_id, f.media_type INTO found_record, found_type FROM public.stored_files f
    WHERE f.organization_id = NEW.organization_id AND f.id = NEW.file_id FOR SHARE;
  SELECT r.kind INTO found_kind FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = found_record;
  IF found_record IS DISTINCT FROM NEW.record_id OR found_kind IS DISTINCT FROM 'digital_asset'
     OR found_type NOT IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp') THEN
    RAISE EXCEPTION 'Only an image file of a digital asset is adjusted.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'image_adjustments_image_file';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER image_adjustments_check
  BEFORE INSERT OR UPDATE ON public.image_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.image_adjustments_check();

CREATE TABLE public.image_adjustment_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  record_id uuid NOT NULL,
  file_id uuid NOT NULL,
  -- The recipe set, or null for a reset to the original.
  recipe jsonb
    CONSTRAINT image_adjustment_events_recipe_object
    CHECK (recipe IS NULL OR (jsonb_typeof(recipe) = 'object' AND octet_length(recipe::text) <= 2000)),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX image_adjustment_events_record
  ON public.image_adjustment_events (organization_id, record_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.image_adjustment_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'image_adjustment_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER image_adjustment_events_check_new
  BEFORE INSERT ON public.image_adjustment_events
  FOR EACH ROW EXECUTE FUNCTION public.image_adjustment_events_check_new();

CREATE FUNCTION public.image_adjustment_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'image_adjustment_events_append_only';
END
$$;

CREATE TRIGGER image_adjustment_events_append_only
  BEFORE UPDATE OR DELETE ON public.image_adjustment_events
  FOR EACH ROW EXECUTE FUNCTION public.image_adjustment_events_append_only();

CREATE TRIGGER image_adjustment_events_no_truncate
  BEFORE TRUNCATE ON public.image_adjustment_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.image_adjustment_events_append_only();

ALTER TABLE public.image_adjustments ENABLE ALWAYS TRIGGER image_adjustments_check;
ALTER TABLE public.image_adjustment_events ENABLE ALWAYS TRIGGER image_adjustment_events_check_new;
ALTER TABLE public.image_adjustment_events ENABLE ALWAYS TRIGGER image_adjustment_events_append_only;
ALTER TABLE public.image_adjustment_events ENABLE ALWAYS TRIGGER image_adjustment_events_no_truncate;

-- 0425's public_record_files, and each file's recipe ('adjust', null for
-- none): the public image service and thumbnails show the file adjusted.
CREATE OR REPLACE FUNCTION public.public_record_files(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id::text,
           'sha256', f.sha256,
           'size', f.byte_size,
           'mediaType', f.media_type,
           'scanState', s.state,
           'scanFailure', s.failure,
           'scanQueued', s.next_attempt_at IS NOT NULL,
           'rescanRequested', s.rescan_requested_at IS NOT NULL,
           'released', s.released_at IS NOT NULL,
           'adjust', a.recipe)
         ORDER BY f.created_at, f.id), '[]'::jsonb)
  FROM public.records r
  JOIN public.stored_files f ON f.organization_id = r.organization_id AND f.record_id = r.id
  LEFT JOIN public.file_scans s ON s.organization_id = f.organization_id AND s.sha256 = f.sha256
  LEFT JOIN public.image_adjustments a ON a.organization_id = f.organization_id AND a.file_id = f.id
  WHERE r.organization_id = p_org AND r.id = p_record AND r.kind = 'digital_asset'
    AND public.record_public_on_site(r, p_site)
    AND NOT EXISTS (SELECT 1 FROM public.hidden_assets h
                    WHERE h.organization_id = r.organization_id AND h.record_id = r.id)
    AND NOT EXISTS (SELECT 1 FROM public.stored_file_holds h
                    WHERE h.organization_id = f.organization_id AND h.file_id = f.id
                      AND h.change = 'attach' AND h.state <> 'approved')
$$;
