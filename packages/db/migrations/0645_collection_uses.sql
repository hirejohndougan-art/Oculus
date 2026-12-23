-- Use of collections (S-616, D-649; core: `@oculus/core/collection-use`,
-- T-169a, D-485). Numbered from the S-616 chat's own range (0645 to 0649).
--
-- collection_uses: how a site's collection was used: a research visit, a
-- class or group visit, photography or filming, handling for an event, or an
-- outside reproduction request. Each names the day, its status (requested,
-- booked, done, cancelled), a short summary, the people or groups (agent
-- records, T-138: their contact details stay on those records) and the
-- objects (records) by ID, how many people took part, whether the
-- reading-room rules were accepted, and the research request form (T-088h,
-- a public submission) it began as, if any. No foreign key to the records:
-- a use stays counted when a record goes. A request becomes at most one use.
--
-- Changed (each change adds 1 to `version`), never deleted: a use that
-- didn't happen is cancelled, so the yearly counts for grant reports
-- (T-143) never lose one.
--
-- STAFF ONLY: nothing public reads this table. Reading needs `records.view`
-- and changing `records.edit` for the site's whole catalog (the service
-- checks).

CREATE TABLE public.collection_uses (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN (
    'research-visit', 'group-visit', 'photography-filming',
    'event-handling', 'reproduction-request')),
  status text NOT NULL CHECK (status IN ('requested', 'booked', 'done', 'cancelled')),
  used_on date NOT NULL,
  summary text NOT NULL
    CHECK (char_length(btrim(summary)) BETWEEN 1 AND 2000),
  people uuid[] NOT NULL
    CHECK (cardinality(people) BETWEEN 1 AND 50
           AND array_position(people, NULL) IS NULL
           AND array_ndims(people) = 1),
  objects uuid[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(objects) <= 200
           AND array_position(objects, NULL) IS NULL
           AND (cardinality(objects) = 0 OR array_ndims(objects) = 1)),
  visitors integer NOT NULL CHECK (visitors BETWEEN 1 AND 100000),
  rules_accepted boolean NOT NULL DEFAULT false,
  from_submission_id uuid REFERENCES public.public_submissions (id),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  -- A research visit is done only once the reading-room rules were accepted (core's rule).
  CONSTRAINT collection_uses_rules
    CHECK (kind <> 'research-visit' OR status <> 'done' OR rules_accepted)
);

-- A site's uses by day (the calendar, the list and the yearly counts).
CREATE INDEX collection_uses_site_day
  ON public.collection_uses (organization_id, site_id, used_on, id);

-- A request becomes one use at most.
CREATE UNIQUE INDEX collection_uses_from_submission
  ON public.collection_uses (organization_id, from_submission_id)
  WHERE from_submission_id IS NOT NULL;

CREATE FUNCTION public.collection_uses_kept() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A use of the collection is never deleted: cancel it instead.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'collection_uses_kept';
END
$$;

CREATE TRIGGER collection_uses_no_delete
  BEFORE DELETE ON public.collection_uses
  FOR EACH ROW EXECUTE FUNCTION public.collection_uses_kept();

CREATE TRIGGER collection_uses_no_truncate
  BEFORE TRUNCATE ON public.collection_uses
  FOR EACH STATEMENT EXECUTE FUNCTION public.collection_uses_kept();

-- Its site, the request it began as, and who first recorded it and when
-- never change; every change adds 1 to the version and names who.
CREATE FUNCTION public.collection_uses_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.from_submission_id,
      NEW.recorded_by, NEW.recorded_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.site_id, OLD.from_submission_id,
      OLD.recorded_by, OLD.recorded_at) THEN
    RAISE EXCEPTION 'A use stays with its site, its request and who recorded it.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'collection_uses_kept';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Each change of a use adds 1 to its version.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'collection_uses_kept';
  END IF;
  NEW.changed_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER collection_uses_guard
  BEFORE UPDATE ON public.collection_uses
  FOR EACH ROW EXECUTE FUNCTION public.collection_uses_guard();

ALTER TABLE public.collection_uses ENABLE ALWAYS TRIGGER collection_uses_no_delete;
ALTER TABLE public.collection_uses ENABLE ALWAYS TRIGGER collection_uses_no_truncate;
ALTER TABLE public.collection_uses ENABLE ALWAYS TRIGGER collection_uses_guard;
