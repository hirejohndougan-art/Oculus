-- Volunteer transcription (T-140a, D-504), as Omeka's Scripto and
-- FromThePage: the public types up the pages of records a site opens for
-- it, and staff review every page before its text is kept.
--
-- transcription_openings: the records open for transcription, each on its
-- home site. A record leaves the list when it is deleted.
--
-- transcriptions: what volunteers send, one page of one file each: the
-- text, the volunteer's name and email address (STAFF ONLY, never in any
-- public read), whether they may be credited, and the review: pending,
-- approved or rejected, by whom, when, with an optional note. Only the
-- review changes, and only once, from pending. The public reader has no
-- privilege here (D-080); the public host sends through the service.
--
-- transcription_pages: where a page stands (needs review, or done), for
-- the progress bar; a page with no row is open.

CREATE TABLE public.transcription_openings (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  site_id uuid NOT NULL,
  opened_by uuid NOT NULL REFERENCES public.users (id),
  opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX transcription_openings_site
  ON public.transcription_openings (organization_id, site_id, opened_at DESC);

CREATE TABLE public.transcriptions (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  record_id uuid NOT NULL,
  file_id uuid NOT NULL,
  page integer NOT NULL CHECK (page BETWEEN 1 AND 10000),
  -- As a page's text is kept (0427): no control characters but tab and line feed.
  text text NOT NULL
    CHECK (char_length(text) BETWEEN 1 AND 100000 AND text !~ '[\x01-\x08\x0b-\x1f\x7f]'),
  volunteer_name text NOT NULL
    CHECK (char_length(volunteer_name) BETWEEN 1 AND 100 AND volunteer_name !~ '[\x01-\x1f\x7f]'),
  volunteer_email text NOT NULL
    CHECK (char_length(volunteer_email) BETWEEN 3 AND 254 AND volunteer_email ~ '^[^@\s]+@[^@\s]+$'),
  credit boolean NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES public.users (id),
  reviewed_at timestamptz,
  review_note text CHECK (char_length(review_note) <= 1000),
  CONSTRAINT transcriptions_reviewed
    CHECK ((state = 'pending') = (reviewed_by IS NULL AND reviewed_at IS NULL)),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, file_id)
    REFERENCES public.stored_files (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX transcriptions_queue
  ON public.transcriptions (organization_id, site_id, state, received_at DESC, id);
CREATE INDEX transcriptions_page
  ON public.transcriptions (organization_id, file_id, page, received_at DESC);

CREATE TABLE public.transcription_pages (
  organization_id uuid NOT NULL,
  file_id uuid NOT NULL,
  page integer NOT NULL CHECK (page BETWEEN 1 AND 10000),
  record_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('needs_review', 'done')),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, file_id, page),
  FOREIGN KEY (organization_id, file_id)
    REFERENCES public.stored_files (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX transcription_pages_record
  ON public.transcription_pages (organization_id, record_id, state);

-- What was sent never changes; the review is made once, from pending, now.
CREATE FUNCTION public.transcriptions_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'pending' THEN
      RAISE EXCEPTION 'A transcription arrives waiting for review.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_pending';
    END IF;
    IF NEW.received_at < now() OR NEW.received_at > clock_timestamp() THEN
      RAISE EXCEPTION 'A transcription is received when it is received.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_now';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.record_id, NEW.file_id, NEW.page, NEW.text,
      NEW.volunteer_name, NEW.volunteer_email, NEW.credit, NEW.received_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.site_id, OLD.record_id, OLD.file_id, OLD.page, OLD.text,
      OLD.volunteer_name, OLD.volunteer_email, OLD.credit, OLD.received_at) THEN
    RAISE EXCEPTION 'What a volunteer sent never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_as_sent';
  END IF;
  IF OLD.state <> 'pending' THEN
    RAISE EXCEPTION 'A transcription is reviewed once.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_reviewed_once';
  END IF;
  IF NEW.reviewed_at < now() OR NEW.reviewed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A transcription is reviewed when it is reviewed.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_review_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER transcriptions_check
  BEFORE INSERT OR UPDATE ON public.transcriptions
  FOR EACH ROW EXECUTE FUNCTION public.transcriptions_check();

CREATE FUNCTION public.transcriptions_no_delete() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Transcriptions are kept with their record and file.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_kept';
END
$$;

CREATE TRIGGER transcriptions_no_truncate
  BEFORE TRUNCATE ON public.transcriptions
  FOR EACH STATEMENT EXECUTE FUNCTION public.transcriptions_no_delete();

ALTER TABLE public.transcriptions ENABLE ALWAYS TRIGGER transcriptions_check;
ALTER TABLE public.transcriptions ENABLE ALWAYS TRIGGER transcriptions_no_truncate;
