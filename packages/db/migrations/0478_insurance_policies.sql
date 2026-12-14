-- Insurance policies and indemnities (T-170c1, D-468; core: treatments.ts).
--
-- STAFF ONLY, and behind the Finances permission (D-338): who insures the
-- collection, for how much, and which objects. The public reader (D-080)
-- has no privilege here, and nothing public reads it.
--
-- Every saved version is a row: a policy's current state is its newest
-- version and the older ones its history. Insert only: never changed or
-- deleted (a lapsed policy stays, its days say so). The database holds, for
-- every writer: a new policy is version 1, each later version the one
-- before plus one (two saves from the same version: the primary key keeps
-- the second out); who saved it and when are stamped here. Core checks
-- each definition; the service decides who may read and save it.

CREATE TABLE public.insurance_policies (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id, version),
  CONSTRAINT insurance_policies_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT insurance_policies_records CHECK (
    jsonb_typeof(definition -> 'recordIds') = 'array'
    AND jsonb_array_length(definition -> 'recordIds') BETWEEN 1 AND 500)
);

-- The policies naming a record (any version), for its screen and for deleting it.
CREATE INDEX insurance_policies_records_named ON public.insurance_policies
  USING gin ((definition -> 'recordIds'));

CREATE FUNCTION public.insurance_policies_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  newest integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'a policy''s saved versions are never changed or deleted'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'insurance_policies_insert_only';
  END IF;
  SELECT max(p.version) INTO newest FROM public.insurance_policies p
  WHERE p.organization_id = NEW.organization_id AND p.id = NEW.id;
  IF NEW.version <> coalesce(newest, 0) + 1 THEN
    RAISE EXCEPTION 'a policy''s version goes up by one on every save'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'insurance_policies_version_step';
  END IF;
  NEW.saved_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER insurance_policies_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.insurance_policies
  FOR EACH ROW EXECUTE FUNCTION public.insurance_policies_guard();
ALTER TABLE public.insurance_policies ENABLE ALWAYS TRIGGER insurance_policies_guard;
