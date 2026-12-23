-- Reproductions (S-630, D-711; core: `@oculus/core/reproductions`; service:
-- reproductions.ts): requests for pictures or copies of a site's things, and
-- what each copy Oculus holds says about itself.
--
-- STAFF ONLY: who asked, for what and what they paid. The public reader
-- (D-080) has no privilege here and nothing public reads it.
--
-- reproduction_requests: one row per saved version, core's
-- ReproductionRequest as `definition`, the newest the current one; it stays
-- with its site. reproduction_request_records: the records each version
-- names, as what was asked for, who asked or a copy delivered; a record one
-- ever named is kept (the service says so first). Insert only.
--
-- reproduction_details: a digital asset's own maker, day, method, reference
-- and rights as a copy, one row per saved version; a deleted record's go
-- with it (the foreign key's own delete is the only one let through).

CREATE TABLE public.reproduction_requests (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  version integer NOT NULL CHECK (version >= 1),
  site_id uuid NOT NULL,
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id, version),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX reproduction_requests_site ON public.reproduction_requests (organization_id, site_id);

-- A version is the one before plus one, of the same site.
CREATE FUNCTION public.reproduction_requests_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  before public.reproduction_requests;
BEGIN
  SELECT r.* INTO before FROM public.reproduction_requests r
  WHERE r.organization_id = NEW.organization_id AND r.id = NEW.id
  ORDER BY r.version DESC LIMIT 1;
  IF NEW.version <> coalesce(before.version, 0) + 1
     OR (before.id IS NOT NULL AND before.site_id <> NEW.site_id) THEN
    RAISE EXCEPTION 'A request''s next version follows its last one, at the same site.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'reproduction_requests_version_step';
  END IF;
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER reproduction_requests_guard BEFORE INSERT ON public.reproduction_requests
  FOR EACH ROW EXECUTE FUNCTION public.reproduction_requests_guard();
ALTER TABLE public.reproduction_requests ENABLE ALWAYS TRIGGER reproduction_requests_guard;
CREATE TRIGGER reproduction_requests_append_only
  BEFORE UPDATE OR DELETE ON public.reproduction_requests
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.reproduction_requests ENABLE ALWAYS TRIGGER reproduction_requests_append_only;
CREATE TRIGGER reproduction_requests_no_truncate BEFORE TRUNCATE ON public.reproduction_requests
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.reproduction_requests ENABLE ALWAYS TRIGGER reproduction_requests_no_truncate;

CREATE TABLE public.reproduction_request_records (
  organization_id uuid NOT NULL,
  request_id uuid NOT NULL,
  version integer NOT NULL,
  record_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('item', 'copy', 'requester')),
  PRIMARY KEY (organization_id, request_id, version, role, record_id),
  FOREIGN KEY (organization_id, request_id, version)
    REFERENCES public.reproduction_requests (organization_id, id, version),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX reproduction_request_records_record
  ON public.reproduction_request_records (organization_id, record_id);
CREATE TRIGGER reproduction_request_records_append_only
  BEFORE UPDATE OR DELETE ON public.reproduction_request_records
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.reproduction_request_records
  ENABLE ALWAYS TRIGGER reproduction_request_records_append_only;
CREATE TRIGGER reproduction_request_records_no_truncate
  BEFORE TRUNCATE ON public.reproduction_request_records
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.reproduction_request_records
  ENABLE ALWAYS TRIGGER reproduction_request_records_no_truncate;

CREATE TABLE public.reproduction_details (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id, version),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE FUNCTION public.reproduction_details_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.records r
      WHERE r.organization_id = NEW.organization_id AND r.id = NEW.record_id
        AND r.kind = 'digital_asset') THEN
      RAISE EXCEPTION 'Only a digital asset is a copy.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'reproduction_details_kind';
    END IF;
    NEW.saved_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM public.records r
    WHERE r.organization_id = OLD.organization_id AND r.id = OLD.record_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'A copy''s own details are saved as a new version, never changed or deleted.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'reproduction_details_kept';
END
$$;

CREATE TRIGGER reproduction_details_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.reproduction_details
  FOR EACH ROW EXECUTE FUNCTION public.reproduction_details_guard();
ALTER TABLE public.reproduction_details ENABLE ALWAYS TRIGGER reproduction_details_guard;
CREATE TRIGGER reproduction_details_no_truncate BEFORE TRUNCATE ON public.reproduction_details
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.reproduction_details ENABLE ALWAYS TRIGGER reproduction_details_no_truncate;
