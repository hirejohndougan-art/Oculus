-- Conservation treatments (T-170a, D-466; core: treatments.ts).
--
-- STAFF ONLY: a treatment says what is damaged and what was spent on it.
-- The public reader (D-080) has no privilege here, and nothing public
-- reads it.
--
-- Every saved version is a row: a treatment's current state is its newest
-- version, and the older ones are its history (the change log). Insert
-- only: a version is never changed or deleted. Core checks each
-- definition before it is written; the service decides who may save what.
-- The database holds, for every writer: a treatment starts at version 1,
-- proposed, by the user who saves it; each later version is the one
-- before plus one; what was treated, who proposed it and the day never
-- change; the steps are proposed → approved or cancelled, approved →
-- completed or cancelled, and a completed or cancelled treatment never
-- changes; an approval is recorded by the user saving it and stays as
-- given. Who saved it and when are stamped here, at the database's time.
-- The treated record isn't deleted while a treatment names it (foreign key).

CREATE TABLE public.conservation_treatments (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  record_id uuid GENERATED ALWAYS AS ((definition ->> 'recordId')::uuid) STORED,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id, version),
  CONSTRAINT conservation_treatments_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT conservation_treatments_status_known CHECK (
    definition ->> 'status' IN ('proposed', 'approved', 'completed', 'cancelled')),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX conservation_treatments_record ON public.conservation_treatments
  (organization_id, record_id);

CREATE FUNCTION public.conservation_treatments_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  before public.conservation_treatments;
  before_status text;
  after_status text := NEW.definition ->> 'status';
  approval jsonb := NEW.definition -> 'approval';
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'a treatment''s saved versions are never changed or deleted'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_insert_only';
  END IF;
  -- Two saves from the same version both pass here; the primary key keeps
  -- the second out (the service answers it as a conflict).
  SELECT t.* INTO before FROM public.conservation_treatments t
  WHERE t.organization_id = NEW.organization_id AND t.id = NEW.id
  ORDER BY t.version DESC LIMIT 1;
  NEW.saved_at := clock_timestamp();
  IF before.id IS NULL THEN
    IF NEW.version <> 1 OR after_status IS DISTINCT FROM 'proposed'
       OR (NEW.definition ->> 'proposedBy') IS DISTINCT FROM NEW.saved_by::text
       OR approval IS NOT NULL THEN
      RAISE EXCEPTION 'a new treatment is version 1, proposed by the one who saves it'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'conservation_treatments_proposed';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.version <> before.version + 1 THEN
    RAISE EXCEPTION 'a treatment''s version goes up by one on every save'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_version_step';
  END IF;
  before_status := before.definition ->> 'status';
  -- From the definition: a generated column isn't computed yet in a BEFORE trigger.
  IF NEW.definition ->> 'recordId' IS DISTINCT FROM before.definition ->> 'recordId'
     OR NEW.definition ->> 'proposedBy' IS DISTINCT FROM before.definition ->> 'proposedBy'
     OR NEW.definition ->> 'proposedOn' IS DISTINCT FROM before.definition ->> 'proposedOn' THEN
    RAISE EXCEPTION 'what was treated, who proposed it and when never change'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_identity_fixed';
  END IF;
  IF NOT ((before_status = 'proposed' AND after_status IN ('proposed', 'approved', 'cancelled'))
          OR (before_status = 'approved'
              AND after_status IN ('approved', 'completed', 'cancelled'))) THEN
    RAISE EXCEPTION 'a % treatment can''t become %', before_status, after_status
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_steps';
  END IF;
  IF before.definition -> 'approval' IS NOT NULL
     AND approval IS DISTINCT FROM before.definition -> 'approval' THEN
    RAISE EXCEPTION 'an approval, once given, stays as given'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_approval_fixed';
  END IF;
  IF before.definition -> 'approval' IS NULL AND approval IS NOT NULL
     AND (jsonb_typeof(approval) IS DISTINCT FROM 'object'
          OR (approval ->> 'by') IS DISTINCT FROM NEW.saved_by::text) THEN
    RAISE EXCEPTION 'an approval is recorded by the one who saves it'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_approval_by';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER conservation_treatments_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.conservation_treatments
  FOR EACH ROW EXECUTE FUNCTION public.conservation_treatments_guard();
ALTER TABLE public.conservation_treatments ENABLE ALWAYS TRIGGER conservation_treatments_guard;
