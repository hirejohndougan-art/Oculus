-- Draft records made from public submissions (T-165, D-505), as Omeka's
-- Collecting module: a site's manager makes a draft record from what a
-- visitor sent (a donation offer, a message), in one step. A row ties the
-- submission to the record it became, so the record's source is known; the
-- submitter's contact details stay in the submission (staff-only, 0239) and
-- reach the record only through a field staff chose that is never public.
--
-- Rows are added, never changed; a row goes when its record is deleted.

CREATE TABLE public.submission_records (
  organization_id uuid NOT NULL,
  submission_id uuid NOT NULL REFERENCES public.public_submissions (id),
  record_id uuid NOT NULL,
  made_by uuid NOT NULL REFERENCES public.users (id),
  made_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, submission_id, record_id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX submission_records_record
  ON public.submission_records (organization_id, record_id);

CREATE FUNCTION public.submission_records_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A submission''s record is never changed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'submission_records_unchanged';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.public_submissions s
                 WHERE s.id = NEW.submission_id AND s.organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'A record is made from a submission of its own organization.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'submission_records_organization';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER submission_records_check
  BEFORE INSERT OR UPDATE ON public.submission_records
  FOR EACH ROW EXECUTE FUNCTION public.submission_records_check();

ALTER TABLE public.submission_records ENABLE ALWAYS TRIGGER submission_records_check;
