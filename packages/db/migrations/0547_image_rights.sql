-- Image rights (T-158b, D-432): a largest public side and a watermark,
-- both optional, set for a site or for a record (a collection is a record:
-- an archival unit). With nothing set the public sees full size and no
-- watermark (Q-12's default).
--
-- The one that applies to a digital asset's pictures is the nearest:
-- the asset's own, else the record it represents, else that record's
-- parents up the arrangement (its collection and the collections above),
-- else the site's, else none (`image_rights_for`). public_record_files
-- carries it with each file, as it carries the recipe (0546), so the public
-- reader decides nothing new.
--
-- The watermark's shape is core's `parseImageWatermark`'s to check; the
-- database keeps it an object of bounded size. Every change is logged
-- (image_rights_events, append-only), with what it set (both null for
-- "nothing set"). Who may change them is the service's decision.

CREATE TABLE public.image_rights (
  organization_id uuid NOT NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('site', 'record')),
  target_id uuid NOT NULL,
  largest_side integer
    CONSTRAINT image_rights_largest_side CHECK (largest_side BETWEEN 200 AND 30000),
  watermark jsonb
    CONSTRAINT image_rights_watermark_object
    CHECK (watermark IS NULL
           OR (jsonb_typeof(watermark) = 'object' AND octet_length(watermark::text) <= 500)),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, target_kind, target_id),
  -- A row sets something; "nothing set" is no row.
  CONSTRAINT image_rights_something CHECK (largest_side IS NOT NULL OR watermark IS NOT NULL)
);

CREATE FUNCTION public.image_rights_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id
      OR NEW.target_kind IS DISTINCT FROM OLD.target_kind
      OR NEW.target_id IS DISTINCT FROM OLD.target_id) THEN
    RAISE EXCEPTION 'Image rights stay with what they were set for.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'image_rights_identity';
  END IF;
  IF NEW.set_at < now() OR NEW.set_at > clock_timestamp() THEN
    RAISE EXCEPTION 'Image rights are set when they are set.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'image_rights_now';
  END IF;
  IF NEW.target_kind = 'site' AND NOT EXISTS (
       SELECT 1 FROM public.sites s
       WHERE s.organization_id = NEW.organization_id AND s.id = NEW.target_id) THEN
    RAISE EXCEPTION 'Image rights are set for a site of the organization.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'image_rights_target';
  END IF;
  IF NEW.target_kind = 'record' AND NOT EXISTS (
       SELECT 1 FROM public.records r
       WHERE r.organization_id = NEW.organization_id AND r.id = NEW.target_id
         AND r.kind IN ('digital_asset', 'object', 'archival_unit')) THEN
    RAISE EXCEPTION 'Image rights are set for an item, a collection or a digital asset.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'image_rights_target';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER image_rights_check
  BEFORE INSERT OR UPDATE ON public.image_rights
  FOR EACH ROW EXECUTE FUNCTION public.image_rights_check();

CREATE TABLE public.image_rights_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  target_kind text NOT NULL CHECK (target_kind IN ('site', 'record')),
  target_id uuid NOT NULL,
  -- What was set; both null for "nothing set".
  largest_side integer CHECK (largest_side BETWEEN 200 AND 30000),
  watermark jsonb
    CHECK (watermark IS NULL
           OR (jsonb_typeof(watermark) = 'object' AND octet_length(watermark::text) <= 500)),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX image_rights_events_target
  ON public.image_rights_events (organization_id, target_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.image_rights_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it happens.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'image_rights_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER image_rights_events_check_new
  BEFORE INSERT ON public.image_rights_events
  FOR EACH ROW EXECUTE FUNCTION public.image_rights_events_check_new();

CREATE FUNCTION public.image_rights_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'image_rights_events_append_only';
END
$$;

CREATE TRIGGER image_rights_events_append_only
  BEFORE UPDATE OR DELETE ON public.image_rights_events
  FOR EACH ROW EXECUTE FUNCTION public.image_rights_events_append_only();

CREATE TRIGGER image_rights_events_no_truncate
  BEFORE TRUNCATE ON public.image_rights_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.image_rights_events_append_only();

ALTER TABLE public.image_rights ENABLE ALWAYS TRIGGER image_rights_check;
ALTER TABLE public.image_rights_events ENABLE ALWAYS TRIGGER image_rights_events_check_new;
ALTER TABLE public.image_rights_events ENABLE ALWAYS TRIGGER image_rights_events_append_only;
ALTER TABLE public.image_rights_events ENABLE ALWAYS TRIGGER image_rights_events_no_truncate;

-- The image rights that apply to a record's pictures on a site: the nearest
-- of the record, the record it represents, that record's parents up the
-- arrangement (at most 64 steps: the arrangement guard keeps it a tree),
-- and the site; '{}' for none. Not exposed to the public reader on its own:
-- public_record_files calls it.
CREATE FUNCTION public.image_rights_for(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  WITH RECURSIVE chain(id, depth) AS (
    SELECT p_record, 0
    UNION ALL
    SELECT coalesce(CASE WHEN c.depth = 0 THEN r.represents_id END, r.parent_id), c.depth + 1
    FROM chain c
    JOIN public.records r ON r.organization_id = p_org AND r.id = c.id
    WHERE c.depth < 64
      AND coalesce(CASE WHEN c.depth = 0 THEN r.represents_id END, r.parent_id) IS NOT NULL
  )
  SELECT coalesce(
    (SELECT jsonb_strip_nulls(jsonb_build_object(
              'largestSide', ir.largest_side, 'watermark', ir.watermark))
     FROM (SELECT ir.largest_side, ir.watermark, c.depth AS rank
           FROM chain c
           JOIN public.image_rights ir ON ir.organization_id = p_org
             AND ir.target_kind = 'record' AND ir.target_id = c.id
           UNION ALL
           SELECT ir.largest_side, ir.watermark, 1000
           FROM public.image_rights ir
           WHERE ir.organization_id = p_org AND ir.target_kind = 'site'
             AND ir.target_id = p_site) ir
     ORDER BY ir.rank
     LIMIT 1),
    '{}'::jsonb)
$$;

-- No REVOKE from PUBLIC (train-M3-6): the function is SECURITY INVOKER, so a
-- caller reads only the tables it may read anyway, and a revocation would be
-- one the backup's --no-privileges restore must refuse (backup.ts, D-225).

-- 0546's public_record_files, and the image rights that apply ('rights',
-- '{}' for none): the image service caps the public's pictures, and the
-- original is not served publicly under a cap.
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
           'adjust', a.recipe,
           'rights', rights.value)
         ORDER BY f.created_at, f.id), '[]'::jsonb)
  FROM public.records r
  CROSS JOIN LATERAL (SELECT public.image_rights_for(p_org, p_site, r.id) AS value) rights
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
