-- A digital asset hidden from the public (T-132a, D-391): the asset itself
-- may be published (its title and description show), but its files are
-- never served publicly, exactly as an unpublished asset's files: no
-- download, IIIF image, card or thumbnail, sitemap image, OAI-PMH or public
-- API file. Every public read of files goes through
-- `public_record_files` (0076 and after), which now leaves out a hidden
-- asset's files. A row means hidden; no row, shown as before.
--
-- Hiding and showing are logged (hidden_asset_events, append-only). Who
-- may hide or show is the service's decision (`records.publish` where the
-- asset is, as for publishing); the database keeps a row only for a
-- digital asset.

CREATE TABLE public.hidden_assets (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  hidden_by uuid NOT NULL REFERENCES public.users (id),
  hidden_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE FUNCTION public.hidden_assets_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  found_kind text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A hidden asset''s row never changes; show it and hide it again.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'hidden_assets_identity';
  END IF;
  IF NEW.hidden_at < now() OR NEW.hidden_at > clock_timestamp() THEN
    RAISE EXCEPTION 'An asset is hidden when it is hidden.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'hidden_assets_now';
  END IF;
  SELECT r.kind INTO found_kind FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = NEW.record_id FOR SHARE;
  IF found_kind IS DISTINCT FROM 'digital_asset' THEN
    RAISE EXCEPTION 'Only a digital asset is hidden from the public.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'hidden_assets_digital_asset';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER hidden_assets_check
  BEFORE INSERT OR UPDATE ON public.hidden_assets
  FOR EACH ROW EXECUTE FUNCTION public.hidden_assets_check();

CREATE TABLE public.hidden_asset_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  record_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('hidden', 'shown')),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX hidden_asset_events_record
  ON public.hidden_asset_events (organization_id, record_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.hidden_asset_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'hidden_asset_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER hidden_asset_events_check_new
  BEFORE INSERT ON public.hidden_asset_events
  FOR EACH ROW EXECUTE FUNCTION public.hidden_asset_events_check_new();

CREATE FUNCTION public.hidden_asset_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'hidden_asset_events_append_only';
END
$$;

CREATE TRIGGER hidden_asset_events_append_only
  BEFORE UPDATE OR DELETE ON public.hidden_asset_events
  FOR EACH ROW EXECUTE FUNCTION public.hidden_asset_events_append_only();

CREATE TRIGGER hidden_asset_events_no_truncate
  BEFORE TRUNCATE ON public.hidden_asset_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.hidden_asset_events_append_only();

ALTER TABLE public.hidden_assets ENABLE ALWAYS TRIGGER hidden_assets_check;
ALTER TABLE public.hidden_asset_events ENABLE ALWAYS TRIGGER hidden_asset_events_check_new;
ALTER TABLE public.hidden_asset_events ENABLE ALWAYS TRIGGER hidden_asset_events_append_only;
ALTER TABLE public.hidden_asset_events ENABLE ALWAYS TRIGGER hidden_asset_events_no_truncate;

-- 0144's public_record_files, and a hidden asset's files left out.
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
           'released', s.released_at IS NOT NULL)
         ORDER BY f.created_at, f.id), '[]'::jsonb)
  FROM public.records r
  JOIN public.stored_files f ON f.organization_id = r.organization_id AND f.record_id = r.id
  LEFT JOIN public.file_scans s ON s.organization_id = f.organization_id AND s.sha256 = f.sha256
  WHERE r.organization_id = p_org AND r.id = p_record AND r.kind = 'digital_asset'
    AND public.record_public_on_site(r, p_site)
    AND NOT EXISTS (SELECT 1 FROM public.hidden_assets h
                    WHERE h.organization_id = r.organization_id AND h.record_id = r.id)
    AND NOT EXISTS (SELECT 1 FROM public.stored_file_holds h
                    WHERE h.organization_id = f.organization_id AND h.file_id = f.id
                      AND h.change = 'attach' AND h.state <> 'approved')
$$;
