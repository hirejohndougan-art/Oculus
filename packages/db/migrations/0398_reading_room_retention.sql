-- How long names stay in the reading room's history, and its statistics
-- without names (T-198d, D-364; db: researchers.ts; service:
-- researchers.ts).
--
-- reading_room_retention: an organization's period, in whole years (1 to
-- 50), set by a system manager. No row means the default, 3 years.
--
-- reading_room_tallies: what is left of forgotten history, by site and
-- month: how many visits, and how many times each record went out to a
-- researcher. No names and no researcher IDs. `record_id` has no foreign
-- key: a count outlives a record deleted later (it then reads as "a record
-- deleted since").
--
-- The hourly cleanup (api cleanup-runner.ts) turns visits and finished
-- checkouts (returned or cancelled) older than the period into counts and
-- deletes them, in batches. For that the writer may now delete a checkout,
-- but the guard below lets it delete only a finished one past its
-- organization's period: call slips are still kept for their period
-- (D-352), and a researcher's deletion on request still takes theirs by
-- the foreign key's cascade at any time.
--
-- STAFF ONLY: the public reader has no privilege here.

CREATE TABLE public.reading_room_retention (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id),
  name_years integer NOT NULL CHECK (name_years BETWEEN 1 AND 50),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.reading_room_tallies (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  site_id uuid NOT NULL,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  kind text NOT NULL CHECK (kind IN ('visit', 'item')),
  -- The record that went out, for `item`; none for `visit`.
  record_id uuid,
  -- A key for the record, the nil UUID for none (a primary key column can't be null).
  record_key uuid NOT NULL GENERATED ALWAYS AS (
    coalesce(record_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  count integer NOT NULL CHECK (count > 0),
  PRIMARY KEY (organization_id, site_id, month, kind, record_key),
  CONSTRAINT reading_room_tallies_record CHECK ((kind = 'item') = (record_id IS NOT NULL)),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- Only a finished checkout past its organization's period is deleted by
-- itself; one whose researcher is gone (deleted on request: the foreign
-- key's cascade, which runs after the researcher's row is deleted) always
-- is. Never decided by the trigger depth, which a session's own pg_temp
-- trigger could raise (independent review; as the second factors' move).
CREATE FUNCTION public.reading_room_checkouts_forgotten() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  years integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.researchers r
                 WHERE r.organization_id = OLD.organization_id AND r.id = OLD.researcher_id) THEN
    RETURN OLD;
  END IF;
  SELECT r.name_years INTO years FROM public.reading_room_retention r
  WHERE r.organization_id = OLD.organization_id;
  IF OLD.status NOT IN ('returned', 'cancelled')
     OR coalesce(OLD.returned_at, OLD.cancelled_at)
        >= clock_timestamp() - make_interval(years => coalesce(years, 3)) THEN
    RAISE EXCEPTION 'A checkout is kept until its organization''s period has passed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'reading_room_checkouts_retained';
  END IF;
  RETURN OLD;
END
$$;

CREATE TRIGGER reading_room_checkouts_forgotten BEFORE DELETE ON public.reading_room_checkouts
  FOR EACH ROW EXECUTE FUNCTION public.reading_room_checkouts_forgotten();
ALTER TABLE public.reading_room_checkouts ENABLE ALWAYS TRIGGER reading_room_checkouts_forgotten;
