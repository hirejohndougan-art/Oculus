-- Reading-room researchers and their visits (T-198a, D-344; core:
-- researchers.ts; db: researchers.ts; service: researchers.ts).
-- Numbered 0343: above main's highest and every number reserved in
-- SPRINT.md when it was claimed (0342 is E1's).
--
-- STAFF ONLY: private data about real people. The public reader (D-080)
-- has no privilege here and nothing public reads these tables. Who may
-- read or change a researcher is the service's check (researchers.view
-- and researchers.edit for the whole catalog of the researcher's site,
-- 0341); the database holds what is always true.
--
-- researchers: one row per researcher, the core Researcher as
-- `definition`, checked by core before it is written. Its site is
-- generated from it, with a foreign key. Made, changed and deleted (on
-- request: D-344); never more than three digits in the ID-check note (core
-- refuses the rest of what looks like an ID number). Who made and last changed it, when,
-- and its version are stamped here.
--
-- researcher_visits: one row per visit, deleted with its researcher.
-- Added and removed, never changed.
--
-- researcher_events: the change log, written in the same transaction as
-- each change. It names no one: the researcher by ID only (no foreign
-- key, so it outlives a deleted researcher, whose name is then gone), the
-- site, what happened and the staff member who did it. Insert only.

CREATE TABLE public.researchers (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  site_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'siteId')::uuid) STORED,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT researchers_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT researchers_name CHECK (
    jsonb_typeof(definition -> 'name') = 'string'
    AND length(definition ->> 'name') BETWEEN 1 AND 200),
  CONSTRAINT researchers_no_id_number CHECK (
    length(regexp_replace(coalesce(definition ->> 'idCheckNote', ''), '[^0-9]', '', 'g')) <= 3),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX researchers_site ON public.researchers (organization_id, site_id);

-- Stamped here: made by and when stay; the version counts every change.
CREATE FUNCTION public.researchers_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    NEW.created_at := clock_timestamp();
    NEW.updated_by := NEW.created_by;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id THEN
      RAISE EXCEPTION 'A researcher keeps its organization and ID.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'researchers_identity_kept';
    END IF;
    NEW.version := OLD.version + 1;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER researchers_guard BEFORE INSERT OR UPDATE ON public.researchers
  FOR EACH ROW EXECUTE FUNCTION public.researchers_guard();
ALTER TABLE public.researchers ENABLE ALWAYS TRIGGER researchers_guard;

CREATE TABLE public.researcher_visits (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  researcher_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'researcherId')::uuid) STORED,
  site_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'siteId')::uuid) STORED,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT researcher_visits_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT researcher_visits_day CHECK (
    definition ->> 'on' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  FOREIGN KEY (organization_id, researcher_id)
    REFERENCES public.researchers (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX researcher_visits_researcher
  ON public.researcher_visits (organization_id, researcher_id);
CREATE INDEX researcher_visits_site ON public.researcher_visits (organization_id, site_id);

CREATE FUNCTION public.researcher_visits_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A visit is added or removed, never changed.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'researcher_visits_unchanged';
  END IF;
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER researcher_visits_guard BEFORE INSERT OR UPDATE ON public.researcher_visits
  FOR EACH ROW EXECUTE FUNCTION public.researcher_visits_guard();
ALTER TABLE public.researcher_visits ENABLE ALWAYS TRIGGER researcher_visits_guard;

CREATE TABLE public.researcher_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  researcher_id uuid NOT NULL,
  site_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('created', 'changed', 'deleted', 'visit_added',
                                     'visit_removed')),
  actor uuid NOT NULL REFERENCES public.users (id),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX researcher_events_researcher
  ON public.researcher_events (organization_id, researcher_id, at);

CREATE FUNCTION public.researcher_events_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER researcher_events_stamp BEFORE INSERT ON public.researcher_events
  FOR EACH ROW EXECUTE FUNCTION public.researcher_events_stamp();
ALTER TABLE public.researcher_events ENABLE ALWAYS TRIGGER researcher_events_stamp;
CREATE TRIGGER researcher_events_append_only BEFORE UPDATE OR DELETE ON public.researcher_events
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.researcher_events ENABLE ALWAYS TRIGGER researcher_events_append_only;
CREATE TRIGGER researcher_events_no_truncate BEFORE TRUNCATE ON public.researcher_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.researcher_events ENABLE ALWAYS TRIGGER researcher_events_no_truncate;
