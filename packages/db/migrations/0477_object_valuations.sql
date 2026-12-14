-- Object valuations (T-170b, D-467; core: treatments.ts).
--
-- STAFF ONLY, and behind the Finances permission (D-338, Q-16): what an
-- object is worth. The public reader (D-080) has no privilege here, and
-- nothing public reads it.
--
-- One row per valuation, the core ObjectValuation as `definition`, checked
-- by core before it is written. Insert only: a valuation is never changed
-- or deleted; the newest by its day is the object's current one and the
-- older ones its history. Who wrote it down and when are stamped here, at
-- the database's time. The valued record isn't deleted while a valuation
-- names it (foreign key).

CREATE TABLE public.object_valuations (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  record_id uuid GENERATED ALWAYS AS ((definition ->> 'recordId')::uuid) STORED,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT object_valuations_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT object_valuations_amount CHECK (
    definition ->> 'amount' ~ '^(0|[1-9][0-9]{0,12})(\.[0-9]{1,2})?$'
    AND definition ->> 'currency' ~ '^[A-Z]{3}$'),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX object_valuations_record ON public.object_valuations (organization_id, record_id);

CREATE FUNCTION public.object_valuations_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'a valuation is never changed or deleted'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'object_valuations_insert_only';
  END IF;
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER object_valuations_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.object_valuations
  FOR EACH ROW EXECUTE FUNCTION public.object_valuations_guard();
ALTER TABLE public.object_valuations ENABLE ALWAYS TRIGGER object_valuations_guard;
