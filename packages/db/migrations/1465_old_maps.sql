-- Old maps laid over today's (Time Machine, T-215, D-1465; core: old-maps.ts).
--
-- old_maps: for one picture of a digital asset, where points of the scanned
-- map are on the ground, read from the Georeference Annotation staff pasted or
-- uploaded. Only what core read from it is kept (sizes, points, outlines),
-- never an address. `shown` false (as it starts) keeps it from every public
-- read. It goes with its file (ON DELETE CASCADE); a deletion keeps it for a
-- restore, as it does a picture's adjustments (0950). `version` counts saves.
--
-- old_map_events: the change log, insert only.
--
-- public_old_maps: SECURITY DEFINER, owned by the migrating owner, search_path
-- pinned, EXECUTE left to PUBLIC (D-064) and listed in PUBLIC_READER_FUNCTIONS
-- (roles.ts). Only maps shown, on files public_record_files would give out.
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.old_maps (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  file_id uuid NOT NULL,
  georeference jsonb NOT NULL
    CONSTRAINT old_maps_georeference
    CHECK (jsonb_typeof(georeference) = 'object' AND octet_length(georeference::text) <= 1000000),
  shown boolean NOT NULL DEFAULT false,
  version integer NOT NULL CONSTRAINT old_maps_version_range CHECK (version >= 1),
  saved_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, file_id),
  FOREIGN KEY (organization_id, file_id)
    REFERENCES public.stored_files (organization_id, id) ON DELETE CASCADE
);

CREATE FUNCTION public.old_maps_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.organization_id, NEW.file_id) IS DISTINCT FROM (OLD.organization_id, OLD.file_id) THEN
      RAISE EXCEPTION 'An old map stays with its file.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'old_maps_identity';
    END IF;
    -- A user's removal clears saved_by alone (ON DELETE SET NULL).
    IF NEW.version <> OLD.version + 1
       AND (to_jsonb(NEW) - 'saved_by') IS DISTINCT FROM (to_jsonb(OLD) - 'saved_by') THEN
      RAISE EXCEPTION 'Each save of an old map is its next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'old_maps_version';
    END IF;
    IF NEW.version <> OLD.version THEN
      NEW.saved_at := clock_timestamp();
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.stored_files f
    JOIN public.records r ON r.organization_id = f.organization_id AND r.id = f.record_id
    WHERE f.organization_id = NEW.organization_id AND f.id = NEW.file_id
      AND r.kind = 'digital_asset'
      AND f.media_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp')
  ) THEN
    RAISE EXCEPTION 'Only a picture of a digital asset is an old map.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'old_maps_picture';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER old_maps_check BEFORE INSERT OR UPDATE ON public.old_maps
  FOR EACH ROW EXECUTE FUNCTION public.old_maps_check();
ALTER TABLE public.old_maps ENABLE ALWAYS TRIGGER old_maps_check;

CREATE TABLE public.old_map_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  record_id uuid NOT NULL,
  file_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('lined_up', 'shown', 'hidden', 'removed')),
  actor_id uuid REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX old_map_events_record
  ON public.old_map_events (organization_id, record_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.old_map_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'old_map_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER old_map_events_check_new
  BEFORE INSERT ON public.old_map_events
  FOR EACH ROW EXECUTE FUNCTION public.old_map_events_check_new();
ALTER TABLE public.old_map_events ENABLE ALWAYS TRIGGER old_map_events_check_new;

CREATE FUNCTION public.old_map_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'old_map_events_append_only';
END
$$;

CREATE TRIGGER old_map_events_append_only
  BEFORE UPDATE OR DELETE ON public.old_map_events
  FOR EACH ROW EXECUTE FUNCTION public.old_map_events_append_only();
ALTER TABLE public.old_map_events ENABLE ALWAYS TRIGGER old_map_events_append_only;

CREATE TRIGGER old_map_events_no_truncate
  BEFORE TRUNCATE ON public.old_map_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.old_map_events_append_only();
ALTER TABLE public.old_map_events ENABLE ALWAYS TRIGGER old_map_events_no_truncate;

-- A site's shown old maps (at most 200, by title), or those of one record:
-- its own picture's, or the pictures' of the scans that show it. `itemId` is
-- the item a scan shows, when that is public here too. The georeference only
-- when one record is asked for: a list needs none.
CREATE FUNCTION public.public_old_maps(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'fileId', x.file_id::text,
           'assetId', x.asset_id::text,
           'itemId', x.item_id::text,
           'georeference', x.georeference)) ORDER BY x.n), '[]'::jsonb)
  FROM (
    SELECT m.file_id, a.id AS asset_id,
           CASE WHEN i.id IS NOT NULL AND public.record_public_on_site(i, p_site) THEN i.id END
             AS item_id,
           CASE WHEN p_record IS NOT NULL THEN m.georeference END AS georeference,
           row_number() OVER (ORDER BY coalesce(i.title, a.title) COLLATE "C", a.created_at, a.id,
                                       f.created_at, f.id) AS n
    FROM public.old_maps m
    JOIN public.stored_files f ON f.organization_id = m.organization_id AND f.id = m.file_id
    JOIN public.records a ON a.organization_id = f.organization_id AND a.id = f.record_id
    LEFT JOIN public.records i ON i.organization_id = a.organization_id AND i.id = a.represents_id
    WHERE m.organization_id = p_org AND m.shown
      AND a.kind = 'digital_asset'
      AND (p_record IS NULL OR a.id = p_record OR a.represents_id = p_record)
      AND public.record_public_on_site(a, p_site)
      AND NOT EXISTS (SELECT 1 FROM public.hidden_assets h
                      WHERE h.organization_id = a.organization_id AND h.record_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM public.stored_file_holds h
                      WHERE h.organization_id = f.organization_id AND h.file_id = f.id
                        AND h.change = 'attach' AND h.state <> 'approved')
    ORDER BY n
    LIMIT 200
  ) x
$$;

-- A deletion keeps a file's old map for a restore (0950, as widened by 1000).
ALTER TABLE public.deletion_file_parts DROP CONSTRAINT deletion_file_parts_kind_check;
ALTER TABLE public.deletion_file_parts ADD CONSTRAINT deletion_file_parts_kind_check
  CHECK (kind IN ('text', 'words', 'track', 'adjustment', 'tag', 'transcription', 'progress',
                  'old_map'));
