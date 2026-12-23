-- "Read the text of every file not read yet" (S-619, D-721): the files
-- stored before 0435's trigger, or whose reading stopped, noted together.
--
-- 1. A note made this way is a `backlog` note: the pass reads the others
--    first, so a page added today, or one a person asks for, never waits
--    behind thousands of old files.
-- 2. file_text_requests: each time it was asked, for the change log: which
--    site (NULL: all), how many files, who and when. Insert only.
--
-- STAFF ONLY: the public reader has no privilege on either.

ALTER TABLE public.file_text_wanted ADD COLUMN backlog boolean NOT NULL DEFAULT false;

DROP INDEX public.file_text_wanted_readable;
CREATE INDEX file_text_wanted_readable ON public.file_text_wanted
  (backlog, requested_at, organization_id, file_id)
  WHERE problem IS NULL OR problem IN ('failed', 'timeout');

CREATE TABLE public.file_text_requests (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id bigint GENERATED ALWAYS AS IDENTITY,
  -- No foreign key: the log outlives the site.
  site_id uuid,
  files integer NOT NULL CHECK (files >= 1),
  -- Whether files whose reading had stopped were asked for again.
  stopped boolean NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.users (id),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX file_text_requests_time
  ON public.file_text_requests (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.file_text_requests_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'file_text_requests_append_only';
END
$$;

CREATE TRIGGER file_text_requests_append_only
  BEFORE UPDATE OR DELETE ON public.file_text_requests
  FOR EACH ROW EXECUTE FUNCTION public.file_text_requests_append_only();
ALTER TABLE public.file_text_requests ENABLE ALWAYS TRIGGER file_text_requests_append_only;
CREATE TRIGGER file_text_requests_no_truncate
  BEFORE TRUNCATE ON public.file_text_requests
  FOR EACH STATEMENT EXECUTE FUNCTION public.file_text_requests_append_only();
ALTER TABLE public.file_text_requests ENABLE ALWAYS TRIGGER file_text_requests_no_truncate;
