-- A deed of gift's status changes in the change log (T-066c, D-134).
-- Numbered 0136 (built as 0078; reserved in docs/SPRINT.md), after T-066a's 0133.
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

-- Written from each saved accession whose deed status or signing date is
-- new or changed (as the owner: the writer has no privilege on the log).
CREATE FUNCTION public.accession_deed_events_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  before_status text;
  before_signed text;
BEGIN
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
      (NEW.definition ->> 'deedSignedOn')::date, NEW.updated_by, NEW.updated_at);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER accession_deed_events_write AFTER INSERT OR UPDATE ON public.accessions
  FOR EACH ROW EXECUTE FUNCTION public.accession_deed_events_write();
ALTER TABLE public.accessions ENABLE ALWAYS TRIGGER accession_deed_events_write;

-- The deeds already recorded: one row each, as of their current version
-- (who saved that version; the earlier history is in accession_versions).
INSERT INTO public.accession_deed_events (organization_id, accession_id, accession_version,
  from_status, to_status, signed_on, recorded_by, recorded_at)
SELECT a.organization_id, a.id, a.version, NULL, a.deed_status,
  (a.definition ->> 'deedSignedOn')::date, a.updated_by, a.updated_at
FROM public.accessions a;
