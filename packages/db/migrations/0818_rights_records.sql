-- Rights records (S-629, D-710; core: `@oculus/core/rights-records`; service:
-- rights-records.ts): rights others hold in a site's objects, permissions
-- the site received and licenses it granted, beyond a record's one rights
-- statement (D-011).
--
-- STAFF ONLY: names, fees and terms. The public reader (D-080) has no
-- privilege here and nothing public reads it.
--
-- rights_records: one row per saved version, core's RightsRecord as
-- `definition`, the newest the current one and the older ones its change
-- log; it stays with its site. `party_id` is the record of the holder or
-- licensee, when they have one. rights_record_objects: the records each
-- version names; a record one ever named is kept (the service says so
-- first). Insert only: a right is ended, never deleted. Reminders sent are
-- kept in care_reminders (0680), whose item_ids also take these.

CREATE TABLE public.rights_records (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  version integer NOT NULL CHECK (version >= 1),
  site_id uuid NOT NULL,
  party_id uuid,
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id, version),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  FOREIGN KEY (organization_id, party_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX rights_records_site ON public.rights_records (organization_id, site_id);
CREATE INDEX rights_records_party ON public.rights_records (organization_id, party_id)
  WHERE party_id IS NOT NULL;

-- A version is the one before plus one, of the same site.
CREATE FUNCTION public.rights_records_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  before public.rights_records;
BEGIN
  SELECT r.* INTO before FROM public.rights_records r
  WHERE r.organization_id = NEW.organization_id AND r.id = NEW.id
  ORDER BY r.version DESC LIMIT 1;
  IF NEW.version <> coalesce(before.version, 0) + 1
     OR (before.id IS NOT NULL AND before.site_id <> NEW.site_id) THEN
    RAISE EXCEPTION 'A rights record''s next version follows its last one, at the same site.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'rights_records_version_step';
  END IF;
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER rights_records_guard BEFORE INSERT ON public.rights_records
  FOR EACH ROW EXECUTE FUNCTION public.rights_records_guard();
ALTER TABLE public.rights_records ENABLE ALWAYS TRIGGER rights_records_guard;
CREATE TRIGGER rights_records_append_only BEFORE UPDATE OR DELETE ON public.rights_records
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.rights_records ENABLE ALWAYS TRIGGER rights_records_append_only;
CREATE TRIGGER rights_records_no_truncate BEFORE TRUNCATE ON public.rights_records
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.rights_records ENABLE ALWAYS TRIGGER rights_records_no_truncate;

CREATE TABLE public.rights_record_objects (
  organization_id uuid NOT NULL,
  rights_id uuid NOT NULL,
  version integer NOT NULL,
  record_id uuid NOT NULL,
  PRIMARY KEY (organization_id, rights_id, version, record_id),
  FOREIGN KEY (organization_id, rights_id, version)
    REFERENCES public.rights_records (organization_id, id, version),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX rights_record_objects_record
  ON public.rights_record_objects (organization_id, record_id);
CREATE TRIGGER rights_record_objects_append_only
  BEFORE UPDATE OR DELETE ON public.rights_record_objects
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.rights_record_objects ENABLE ALWAYS TRIGGER rights_record_objects_append_only;
CREATE TRIGGER rights_record_objects_no_truncate BEFORE TRUNCATE ON public.rights_record_objects
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.rights_record_objects ENABLE ALWAYS TRIGGER rights_record_objects_no_truncate;
