-- A deed of gift's status changes in the change log (T-066c, D-134).
-- Numbered 0146 (built as 0078; reserved in docs/SPRINT.md), after T-066a's 0133.
--
-- Every save of an accession is already kept whole in accession_versions
-- (0046), with who saved it. This log says, in one row per change, when
-- the deed's status or signing date changed, from what to what, and who
-- recorded it: so "marked signed on 2026-03-20 by Pat Invented, recorded
-- 2026-03-21" can be shown without comparing versions. The database
-- writes it, in the save's own transaction, from the saved row: the person
-- is the row's `updated_by` (the service sets it to the signed-in person,
-- never to a value from the request), the time the database's clock.
-- Nothing can change or remove a row.
CREATE TABLE public.accession_deed_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  accession_id uuid NOT NULL,
  accession_version integer NOT NULL CHECK (accession_version >= 1),
  from_status text CONSTRAINT accession_deed_events_from_known
    CHECK (from_status IS NULL OR from_status IN ('missing', 'sent', 'signed', 'not_needed')),
  to_status text NOT NULL CONSTRAINT accession_deed_events_to_known
    CHECK (to_status IN ('missing', 'sent', 'signed', 'not_needed')),
  -- The signing day the accession gives (core `deedSignedOn`), if any.
  signed_on date,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, accession_id) REFERENCES public.accessions (organization_id, id)
);

CREATE INDEX accession_deed_events_accession
  ON public.accession_deed_events (organization_id, accession_id, recorded_at);

CREATE TRIGGER accession_deed_events_append_only
  BEFORE UPDATE OR DELETE ON public.accession_deed_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER accession_deed_events_no_truncate BEFORE TRUNCATE ON public.accession_deed_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.accession_deed_events ENABLE ALWAYS TRIGGER accession_deed_events_append_only;
ALTER TABLE public.accession_deed_events ENABLE ALWAYS TRIGGER accession_deed_events_no_truncate;

-- The signing day as a date, or NULL when the stored text isn't a real day.
-- The service only saves real days (core checks them); a row written some
-- other way must not stop an accession's save, nor this migration.
CREATE FUNCTION public.accession_deed_day(value text) RETURNS date
LANGUAGE plpgsql IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF value IS NULL OR value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RETURN NULL;
  END IF;
  RETURN value::date;
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$$;

-- Written from each saved accession whose deed status or signing date is
-- new or changed (as the owner: the writer has no privilege on the log).
-- An accession with no deed status (0046 allows it; the service never saves
-- one) has nothing to log.
CREATE FUNCTION public.accession_deed_events_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  before_status text;
  before_signed text;
BEGIN
  IF NEW.deed_status IS NULL THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    before_status := OLD.deed_status;
    before_signed := OLD.definition ->> 'deedSignedOn';
  END IF;
  IF TG_OP = 'INSERT'
     OR NEW.deed_status IS DISTINCT FROM before_status
     OR (NEW.definition ->> 'deedSignedOn') IS DISTINCT FROM before_signed THEN
    INSERT INTO public.accession_deed_events (organization_id, accession_id, accession_version,
      from_status, to_status, signed_on, recorded_by, recorded_at)
    VALUES (NEW.organization_id, NEW.id, NEW.version, before_status, NEW.deed_status,
      public.accession_deed_day(NEW.definition ->> 'deedSignedOn'), NEW.updated_by,
      NEW.updated_at);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER accession_deed_events_write AFTER INSERT OR UPDATE ON public.accessions
  FOR EACH ROW EXECUTE FUNCTION public.accession_deed_events_write();
ALTER TABLE public.accessions ENABLE ALWAYS TRIGGER accession_deed_events_write;

-- The deeds already recorded, from the history 0046 has kept
-- (accession_versions): one row for each version whose deed status or
-- signing day differs from the version before it, with who saved that
-- version and when. So an accession marked signed at version 2 and edited
-- since still says who marked it signed (Stage 2 review: one row from the
-- current version credited the last person to save anything).
INSERT INTO public.accession_deed_events (organization_id, accession_id, accession_version,
  from_status, to_status, signed_on, recorded_by, recorded_at)
SELECT h.organization_id, h.accession_id, h.version, h.before_status, h.status,
  public.accession_deed_day(h.signed), h.saved_by, h.saved_at
FROM (
  SELECT v.organization_id, v.accession_id, v.version, v.saved_by, v.saved_at,
    v.definition ->> 'deedStatus' AS status,
    v.definition ->> 'deedSignedOn' AS signed,
    lag(v.definition ->> 'deedStatus') OVER w AS before_status,
    lag(v.definition ->> 'deedSignedOn') OVER w AS before_signed,
    lag(v.version) OVER w AS before_version
  FROM public.accession_versions v
  WINDOW w AS (PARTITION BY v.organization_id, v.accession_id ORDER BY v.version)
) h
WHERE h.status IN ('missing', 'sent', 'signed', 'not_needed')
  AND (h.before_version IS NULL
       OR h.status IS DISTINCT FROM h.before_status
       OR h.signed IS DISTINCT FROM h.before_signed)
ORDER BY h.organization_id, h.accession_id, h.version;
