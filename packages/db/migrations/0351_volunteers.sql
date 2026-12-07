-- Volunteers and their hours (T-142e, D-338; core: volunteers.ts). Numbered
-- 0351: above main's highest and every number reserved in SPRINT.md at the claim.
--
-- STAFF ONLY: volunteers are real people. The public reader (D-080) has no
-- privilege on any table here, and nothing public reads them.
--
-- volunteers: an agent's volunteer profile, the core Volunteer as
-- `definition`, keyed by the agent (a foreign key to its record: an agent who
-- volunteers can't be deleted). Never deleted (one who stopped is inactive);
-- `version` goes up by one on every change.
--
-- volunteer_hours: one day's work, the core VolunteerHours as `definition`,
-- with foreign keys to the volunteer's record and to the event record it was
-- for. Never deleted (one in error is voided); every version kept in
-- volunteer_hours_versions by the trigger below.
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.volunteers (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  agent_id uuid NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, agent_id),
  CONSTRAINT volunteers_identity CHECK (
    definition ->> 'agentId' = agent_id::text
    AND definition ->> 'organizationId' = organization_id::text),
  FOREIGN KEY (organization_id, agent_id) REFERENCES public.records (organization_id, id)
);

CREATE FUNCTION public.volunteers_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new volunteer starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.agent_id <> OLD.agent_id THEN
    RAISE EXCEPTION 'a volunteer''s agent never changes' USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a volunteer''s version goes up by one on every change' USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER volunteers_guard BEFORE INSERT OR UPDATE ON public.volunteers
  FOR EACH ROW EXECUTE FUNCTION public.volunteers_guard();
ALTER TABLE public.volunteers ENABLE ALWAYS TRIGGER volunteers_guard;

CREATE TABLE public.volunteer_hours (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  agent_id uuid NOT NULL,
  event_id uuid,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT volunteer_hours_identity CHECK (
    definition ->> 'id' = id::text
    AND definition ->> 'organizationId' = organization_id::text
    AND definition ->> 'agentId' = agent_id::text
    AND (definition ->> 'eventId') IS NOT DISTINCT FROM event_id::text),
  FOREIGN KEY (organization_id, agent_id) REFERENCES public.records (organization_id, id),
  FOREIGN KEY (organization_id, event_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX volunteer_hours_agent ON public.volunteer_hours (organization_id, agent_id);
CREATE INDEX volunteer_hours_event ON public.volunteer_hours (organization_id, event_id)
  WHERE event_id IS NOT NULL;

CREATE TABLE public.volunteer_hours_versions (
  organization_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, entry_id, version),
  FOREIGN KEY (organization_id, entry_id) REFERENCES public.volunteer_hours (organization_id, id)
);

-- An hours entry: identity, volunteer and creation never change; the version goes up by
-- exactly one; the change is stamped now.
CREATE FUNCTION public.volunteer_hours_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new hours entry starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.updated_by := NEW.created_by;
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.agent_id <> OLD.agent_id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'an hours entry''s identity, volunteer and creation never change' USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'an hours entry''s version goes up by one on every change' USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER volunteer_hours_guard BEFORE INSERT OR UPDATE ON public.volunteer_hours
  FOR EACH ROW EXECUTE FUNCTION public.volunteer_hours_guard();
ALTER TABLE public.volunteer_hours ENABLE ALWAYS TRIGGER volunteer_hours_guard;

-- The history, from the saved row (as the owner: the writer can't write it).
CREATE FUNCTION public.volunteer_hours_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.volunteer_hours_versions (organization_id, entry_id, version, definition, saved_by, saved_at)
  VALUES (NEW.organization_id, NEW.id, NEW.version, NEW.definition, NEW.updated_by, NEW.updated_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER volunteer_hours_after AFTER INSERT OR UPDATE ON public.volunteer_hours
  FOR EACH ROW EXECUTE FUNCTION public.volunteer_hours_after();
ALTER TABLE public.volunteer_hours ENABLE ALWAYS TRIGGER volunteer_hours_after;
