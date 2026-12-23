-- Use of collections log (S-616 on T-169a, D-649 on D-485; core:
-- `@oculus/core/collection-use`; db: collection-uses.ts; service:
-- collection-uses.ts).
--
-- STAFF ONLY: who looked at what is private. The public reader (D-080) has no
-- privilege here and nothing public reads these tables. Who may read or
-- change a use is the service's check (researchers.view and researchers.edit
-- for the whole catalog of the use's site, 0354); the database holds what is
-- always true.
--
-- collection_uses: one row per use: a research visit, a class or group visit,
-- photography or filming, handling for an event, or an outside reproduction
-- request. A visit made from a public research request (0239) names it, once.
--
-- collection_use_people: who took part: a person, family or organization
-- authority record, or someone in the reading room's register (0355), whose
-- link goes when they are deleted on request.
--
-- collection_use_objects: the records used or asked for, in order. A record a
-- use names is kept (the service says so first, record-delete.ts).
--
-- collection_use_events: the change log, written in the same transaction as
-- each change. It names no one but the staff member, by ID, and outlives a
-- deleted use. Insert only.

CREATE TABLE public.collection_uses (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN (
    'research-visit', 'group-visit', 'photography-filming', 'event-handling',
    'reproduction-request')),
  status text NOT NULL CHECK (status IN ('requested', 'booked', 'done', 'cancelled')),
  used_on date NOT NULL,
  starts_at text CHECK (starts_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  ends_at text CHECK (ends_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  place text NOT NULL DEFAULT '' CHECK (char_length(place) <= 200),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 2000),
  outcome text NOT NULL DEFAULT '' CHECK (char_length(outcome) <= 2000),
  visitors integer NOT NULL CHECK (visitors BETWEEN 1 AND 100000),
  rules_accepted boolean NOT NULL DEFAULT false,
  submission_id uuid REFERENCES public.public_submissions (id),
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT collection_uses_times CHECK (
    ends_at IS NULL OR (starts_at IS NOT NULL AND ends_at > starts_at)),
  CONSTRAINT collection_uses_rules CHECK (
    kind <> 'research-visit' OR status <> 'done' OR rules_accepted),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX collection_uses_day
  ON public.collection_uses (organization_id, site_id, used_on DESC, id DESC);
-- One visit from one request.
CREATE UNIQUE INDEX collection_uses_submission
  ON public.collection_uses (submission_id) WHERE submission_id IS NOT NULL;

-- Stamped here: made by and when stay; the version counts every change; a use
-- stays with its organization and site.
CREATE FUNCTION public.collection_uses_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    NEW.created_at := clock_timestamp();
    NEW.updated_by := NEW.created_by;
  ELSE
    IF (NEW.organization_id, NEW.id, NEW.site_id)
       IS DISTINCT FROM (OLD.organization_id, OLD.id, OLD.site_id) THEN
      RAISE EXCEPTION 'A use keeps its organization, site and ID.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'collection_uses_kept';
    END IF;
    NEW.version := OLD.version + 1;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER collection_uses_guard BEFORE INSERT OR UPDATE ON public.collection_uses
  FOR EACH ROW EXECUTE FUNCTION public.collection_uses_guard();
ALTER TABLE public.collection_uses ENABLE ALWAYS TRIGGER collection_uses_guard;

CREATE TABLE public.collection_use_people (
  organization_id uuid NOT NULL,
  use_id uuid NOT NULL,
  record_id uuid,
  researcher_id uuid,
  person_id uuid NOT NULL GENERATED ALWAYS AS (coalesce(record_id, researcher_id)) STORED,
  PRIMARY KEY (organization_id, use_id, person_id),
  CONSTRAINT collection_use_people_one CHECK (num_nonnulls(record_id, researcher_id) = 1),
  FOREIGN KEY (organization_id, use_id)
    REFERENCES public.collection_uses (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id),
  FOREIGN KEY (organization_id, researcher_id)
    REFERENCES public.researchers (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX collection_use_people_record
  ON public.collection_use_people (organization_id, record_id) WHERE record_id IS NOT NULL;
CREATE INDEX collection_use_people_researcher
  ON public.collection_use_people (organization_id, researcher_id)
  WHERE researcher_id IS NOT NULL;

CREATE TABLE public.collection_use_objects (
  organization_id uuid NOT NULL,
  use_id uuid NOT NULL,
  record_id uuid NOT NULL,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 200),
  PRIMARY KEY (organization_id, use_id, record_id),
  FOREIGN KEY (organization_id, use_id)
    REFERENCES public.collection_uses (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX collection_use_objects_record
  ON public.collection_use_objects (organization_id, record_id);

CREATE TABLE public.collection_use_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  use_id uuid NOT NULL,
  site_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('created', 'changed', 'deleted')),
  -- The status it had after the change (before it, when deleted).
  status text NOT NULL CHECK (status IN ('requested', 'booked', 'done', 'cancelled')),
  actor uuid NOT NULL REFERENCES public.users (id),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX collection_use_events_use
  ON public.collection_use_events (organization_id, use_id, at);

CREATE FUNCTION public.collection_use_events_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER collection_use_events_stamp BEFORE INSERT ON public.collection_use_events
  FOR EACH ROW EXECUTE FUNCTION public.collection_use_events_stamp();
ALTER TABLE public.collection_use_events ENABLE ALWAYS TRIGGER collection_use_events_stamp;
CREATE TRIGGER collection_use_events_append_only
  BEFORE UPDATE OR DELETE ON public.collection_use_events
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.collection_use_events ENABLE ALWAYS TRIGGER collection_use_events_append_only;
CREATE TRIGGER collection_use_events_no_truncate BEFORE TRUNCATE ON public.collection_use_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.collection_use_events ENABLE ALWAYS TRIGGER collection_use_events_no_truncate;
