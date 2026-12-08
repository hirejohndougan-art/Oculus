-- Object exit (T-168b1, D-354; core: exits.ts): anything leaving the
-- organization's care other than on a loan.
--
-- STAFF ONLY: recipients and notes are donor data. The public reader
-- (D-080) has no privilege here, and nothing public reads it.
--
-- exits: one row per exit, the core ObjectExit as `definition`, checked by
-- core before every save. `number_key` is core's fold of the number,
-- unique per organization; `site_id` the site it leaves (a column, so who
-- may see it is a plain filter); `intake_id` the intake it returns, set by
-- the guard from the definition, with a foreign key. `version` goes up by
-- one on every update. Never deleted: one that doesn't happen is cancelled.
--
-- exit_records: the agent records named as recipient or as who authorised
-- it, and the catalogued objects, kept by a trigger from the definition
-- (the writer has no privilege on it), with foreign keys to records, so none
-- can be deleted while an exit names it.
--
-- exit_versions: every definition saved, with who and when (insert only).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.exits (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  intake_id uuid,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  number_key text NOT NULL CHECK (length(number_key) BETWEEN 1 AND 1000),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  FOREIGN KEY (organization_id, intake_id) REFERENCES public.intakes (organization_id, id),
  CONSTRAINT exits_number_unique UNIQUE (organization_id, number_key),
  CONSTRAINT exits_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text
    AND definition ->> 'siteId' = site_id::text),
  CONSTRAINT exits_objects_list CHECK (jsonb_typeof(definition -> 'objects') = 'array')
);

CREATE INDEX exits_site ON public.exits (organization_id, site_id);
CREATE INDEX exits_intake ON public.exits (organization_id, intake_id) WHERE intake_id IS NOT NULL;

CREATE TABLE public.exit_records (
  organization_id uuid NOT NULL,
  exit_id uuid NOT NULL,
  record_id uuid NOT NULL,
  -- `object` for a catalogued object, `recipient` or `authoriser` for an agent.
  role text NOT NULL CHECK (role IN ('object', 'recipient', 'authoriser')),
  PRIMARY KEY (organization_id, exit_id, record_id, role),
  FOREIGN KEY (organization_id, exit_id) REFERENCES public.exits (organization_id, id),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX exit_records_record ON public.exit_records (organization_id, record_id);

CREATE TABLE public.exit_versions (
  organization_id uuid NOT NULL,
  exit_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, exit_id, version),
  FOREIGN KEY (organization_id, exit_id) REFERENCES public.exits (organization_id, id)
);

CREATE FUNCTION public.exits_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new exit starts at version 1'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'exits_version_step';
    END IF;
    NEW.intake_id := (NEW.definition ->> 'intakeId')::uuid;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.updated_by := NEW.created_by;
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'an exit''s identity and creation never change'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'exits_identity_fixed';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'an exit''s version goes up by one on every change'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'exits_version_step';
  END IF;
  NEW.intake_id := (NEW.definition ->> 'intakeId')::uuid;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER exits_guard BEFORE INSERT OR UPDATE ON public.exits
  FOR EACH ROW EXECUTE FUNCTION public.exits_guard();
ALTER TABLE public.exits ENABLE ALWAYS TRIGGER exits_guard;

CREATE FUNCTION public.exits_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  DELETE FROM public.exit_records
  WHERE organization_id = NEW.organization_id AND exit_id = NEW.id;
  INSERT INTO public.exit_records (organization_id, exit_id, record_id, role)
  SELECT DISTINCT NEW.organization_id, NEW.id, (o.value ->> 'recordId')::uuid, 'object'
  FROM jsonb_array_elements(NEW.definition -> 'objects') AS o(value)
  WHERE o.value ? 'recordId';
  INSERT INTO public.exit_records (organization_id, exit_id, record_id, role)
  SELECT NEW.organization_id, NEW.id, (NEW.definition #>> '{recipient,recordId}')::uuid,
         'recipient'
  WHERE NEW.definition #>> '{recipient,recordId}' IS NOT NULL;
  INSERT INTO public.exit_records (organization_id, exit_id, record_id, role)
  SELECT NEW.organization_id, NEW.id, (NEW.definition #>> '{authorisedBy,recordId}')::uuid,
         'authoriser'
  WHERE NEW.definition #>> '{authorisedBy,recordId}' IS NOT NULL;
  INSERT INTO public.exit_versions
    (organization_id, exit_id, version, definition, saved_by, saved_at)
  VALUES (NEW.organization_id, NEW.id, NEW.version, NEW.definition, NEW.updated_by,
          NEW.updated_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER exits_after AFTER INSERT OR UPDATE ON public.exits
  FOR EACH ROW EXECUTE FUNCTION public.exits_after();
ALTER TABLE public.exits ENABLE ALWAYS TRIGGER exits_after;
