-- Damage and loss (S-628, D-673; core: `@oculus/core/incidents`; service:
-- incidents.ts): what happened to which objects, who was told, and the
-- condition reports made of them.
--
-- STAFF ONLY: it says what is broken, missing or stolen and how. The public
-- reader (D-080) has no privilege here and nothing public reads it.
--
-- incidents: one row per saved version, core's Incident as `definition`, the
-- newest the current one and the older ones its change log; an incident stays
-- with its site. incident_objects: the records each version names; a record
-- an incident ever named is kept (the service says so first).
-- incident_reports: a condition check (0119) made for an object of an
-- incident, with its pictures (digital asset records). All insert only: an
-- incident is closed, never deleted.

CREATE TABLE public.incidents (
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

CREATE INDEX incidents_site ON public.incidents (organization_id, site_id);

-- A version is the one before plus one, of the same site.
CREATE FUNCTION public.incidents_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  before public.incidents;
BEGIN
  SELECT i.* INTO before FROM public.incidents i
  WHERE i.organization_id = NEW.organization_id AND i.id = NEW.id
  ORDER BY i.version DESC LIMIT 1;
  IF NEW.version <> coalesce(before.version, 0) + 1
     OR (before.id IS NOT NULL AND before.site_id <> NEW.site_id) THEN
    RAISE EXCEPTION 'An incident''s next version follows its last one, at the same site.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'incidents_version_step';
  END IF;
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER incidents_guard BEFORE INSERT ON public.incidents
  FOR EACH ROW EXECUTE FUNCTION public.incidents_guard();
ALTER TABLE public.incidents ENABLE ALWAYS TRIGGER incidents_guard;
CREATE TRIGGER incidents_append_only BEFORE UPDATE OR DELETE ON public.incidents
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.incidents ENABLE ALWAYS TRIGGER incidents_append_only;
CREATE TRIGGER incidents_no_truncate BEFORE TRUNCATE ON public.incidents
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.incidents ENABLE ALWAYS TRIGGER incidents_no_truncate;

CREATE TABLE public.incident_objects (
  organization_id uuid NOT NULL,
  incident_id uuid NOT NULL,
  version integer NOT NULL,
  record_id uuid NOT NULL,
  PRIMARY KEY (organization_id, incident_id, version, record_id),
  FOREIGN KEY (organization_id, incident_id, version)
    REFERENCES public.incidents (organization_id, id, version),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX incident_objects_record ON public.incident_objects (organization_id, record_id);
CREATE TRIGGER incident_objects_append_only BEFORE UPDATE OR DELETE ON public.incident_objects
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.incident_objects ENABLE ALWAYS TRIGGER incident_objects_append_only;
CREATE TRIGGER incident_objects_no_truncate BEFORE TRUNCATE ON public.incident_objects
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.incident_objects ENABLE ALWAYS TRIGGER incident_objects_no_truncate;

CREATE TABLE public.incident_reports (
  organization_id uuid NOT NULL,
  incident_id uuid NOT NULL,
  condition_check_id uuid NOT NULL,
  record_id uuid NOT NULL,
  photos uuid[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(photos) <= 20 AND array_position(photos, NULL) IS NULL),
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, condition_check_id),
  FOREIGN KEY (organization_id, condition_check_id)
    REFERENCES public.condition_checks (organization_id, id),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX incident_reports_incident ON public.incident_reports (organization_id, incident_id);
CREATE TRIGGER incident_reports_stamp BEFORE INSERT ON public.incident_reports
  FOR EACH ROW EXECUTE FUNCTION public.care_log_stamp();
ALTER TABLE public.incident_reports ENABLE ALWAYS TRIGGER incident_reports_stamp;
CREATE TRIGGER incident_reports_append_only BEFORE UPDATE OR DELETE ON public.incident_reports
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.incident_reports ENABLE ALWAYS TRIGGER incident_reports_append_only;
CREATE TRIGGER incident_reports_no_truncate BEFORE TRUNCATE ON public.incident_reports
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.incident_reports ENABLE ALWAYS TRIGGER incident_reports_no_truncate;
