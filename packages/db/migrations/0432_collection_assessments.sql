-- Collection assessments (T-134, D-405; core: assessments.ts).
--
-- STAFF ONLY: assessments say what is fragile, mouldy or valuable, and hold
-- a valuation. The public reader (D-080) has no privilege here, and nothing
-- public reads it.
--
-- One row per assessment, the core Assessment as `definition`, checked by
-- core before it is written. It is of one collection or record
-- (`record_id`) or one container (`location_id`, a T-133 storage location),
-- never both, generated from the definition with foreign keys (an assessed
-- record isn't deleted). Insert only: an assessment is never changed or
-- deleted; a newer one is the target's current assessment and the older
-- ones its history. Who wrote it down and when are stamped here, at the
-- database's time.

CREATE TABLE public.collection_assessments (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  record_id uuid GENERATED ALWAYS AS ((definition ->> 'recordId')::uuid) STORED,
  location_id uuid GENERATED ALWAYS AS ((definition ->> 'containerId')::uuid) STORED,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT collection_assessments_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT collection_assessments_one_target CHECK ((record_id IS NULL) <> (location_id IS NULL)),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id),
  FOREIGN KEY (organization_id, location_id)
    REFERENCES public.storage_locations (organization_id, id)
);

CREATE INDEX collection_assessments_record ON public.collection_assessments
  (organization_id, record_id) WHERE record_id IS NOT NULL;
CREATE INDEX collection_assessments_location ON public.collection_assessments
  (organization_id, location_id) WHERE location_id IS NOT NULL;

-- Written down now, at the database's time, whatever the insert says.
CREATE FUNCTION public.collection_assessments_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER collection_assessments_guard BEFORE INSERT ON public.collection_assessments
  FOR EACH ROW EXECUTE FUNCTION public.collection_assessments_guard();
ALTER TABLE public.collection_assessments ENABLE ALWAYS TRIGGER collection_assessments_guard;
