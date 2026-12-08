-- Intake, or object entry (T-168a, D-351; core: intakes.ts). Built as 0361; numbered 0383 at the merge (main moved past it first).
--
-- STAFF ONLY: owners, depositors and notes are donor data. The public
-- reader (D-080) has no privilege here, and nothing public reads it.
--
-- intakes: one row per intake, the core Intake as `definition`, checked by
-- core before every save. `number_key` is core's fold of the number,
-- unique per organization; `site_id` the site that received it (a column,
-- so who may see it is a plain filter). `version` goes up by one on every
-- update; who made and last changed it, and when, are stamped here. Never
-- deleted: one that ends is returned, accessioned, kept or closed.
--
-- intake_records: the agent records named as owner or depositor and the
-- catalogued objects, kept by a trigger from the definition (the writer has
-- no privilege on it), with foreign keys to records, so none can be deleted
-- while an intake names it.
--
-- intake_versions: every definition saved, with who and when (insert only).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.intakes (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  number_key text NOT NULL CHECK (length(number_key) BETWEEN 1 AND 1000),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT intakes_number_unique UNIQUE (organization_id, number_key),
  CONSTRAINT intakes_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text
    AND definition ->> 'siteId' = site_id::text),
  CONSTRAINT intakes_objects_list CHECK (jsonb_typeof(definition -> 'objects') = 'array')
);

CREATE INDEX intakes_site ON public.intakes (organization_id, site_id);

CREATE TABLE public.intake_records (
  organization_id uuid NOT NULL,
  intake_id uuid NOT NULL,
  record_id uuid NOT NULL,
  -- `object` for a catalogued object, `owner` or `depositor` for an agent.
  role text NOT NULL CHECK (role IN ('object', 'owner', 'depositor')),
  PRIMARY KEY (organization_id, intake_id, record_id, role),
  FOREIGN KEY (organization_id, intake_id) REFERENCES public.intakes (organization_id, id),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX intake_records_record ON public.intake_records (organization_id, record_id);

CREATE TABLE public.intake_versions (
  organization_id uuid NOT NULL,
  intake_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, intake_id, version),
  FOREIGN KEY (organization_id, intake_id) REFERENCES public.intakes (organization_id, id)
);

CREATE FUNCTION public.intakes_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new intake starts at version 1'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'intakes_version_step';
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.updated_by := NEW.created_by;
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'an intake''s identity and creation never change'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'intakes_identity_fixed';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'an intake''s version goes up by one on every change'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'intakes_version_step';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER intakes_guard BEFORE INSERT OR UPDATE ON public.intakes
  FOR EACH ROW EXECUTE FUNCTION public.intakes_guard();
ALTER TABLE public.intakes ENABLE ALWAYS TRIGGER intakes_guard;

CREATE FUNCTION public.intakes_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  DELETE FROM public.intake_records
  WHERE organization_id = NEW.organization_id AND intake_id = NEW.id;
  INSERT INTO public.intake_records (organization_id, intake_id, record_id, role)
  SELECT DISTINCT NEW.organization_id, NEW.id, (o.value ->> 'recordId')::uuid, 'object'
  FROM jsonb_array_elements(NEW.definition -> 'objects') AS o(value)
  WHERE o.value ? 'recordId';
  INSERT INTO public.intake_records (organization_id, intake_id, record_id, role)
  SELECT NEW.organization_id, NEW.id, (NEW.definition #>> '{owner,recordId}')::uuid, 'owner'
  WHERE NEW.definition #>> '{owner,recordId}' IS NOT NULL;
  INSERT INTO public.intake_records (organization_id, intake_id, record_id, role)
  SELECT NEW.organization_id, NEW.id, (NEW.definition #>> '{depositor,recordId}')::uuid,
         'depositor'
  WHERE NEW.definition #>> '{depositor,recordId}' IS NOT NULL;
  INSERT INTO public.intake_versions
    (organization_id, intake_id, version, definition, saved_by, saved_at)
  VALUES (NEW.organization_id, NEW.id, NEW.version, NEW.definition, NEW.updated_by,
          NEW.updated_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER intakes_after AFTER INSERT OR UPDATE ON public.intakes
  FOR EACH ROW EXECUTE FUNCTION public.intakes_after();
ALTER TABLE public.intakes ENABLE ALWAYS TRIGGER intakes_after;
