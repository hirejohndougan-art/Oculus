-- A page's text changes, kept for the change log (S-394, D-440; page text is
-- 0427's file_texts). Shaped as S-361's track log (0404).
--
-- STAFF ONLY: the public reader (D-080) has no privilege here.
--
-- One row per page text added, changed, published or taken off the public
-- side, removed, or removed with its file, written by the trigger below on
-- every change of `file_texts` (nobody inserts here by hand): which page of
-- which file and that file's record, whether a machine read it or a person
-- wrote or checked it, whether it is public, its version and its length
-- after the change (before it, for a removal), who (the row's `saved_by`;
-- for a removal the service's `oculus.actor`, else `system:database`) and
-- when (the database's time). Never the text itself: the log says what
-- happened, the page holds what it says. No foreign keys: the log outlives
-- the page, its file and its record, as stored_file_events does. Insert only.

CREATE TABLE public.file_text_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id bigint GENERATED ALWAYS AS IDENTITY,
  -- `published` and `unpublished`: the words kept, made public or taken off.
  kind text NOT NULL CHECK (kind IN
    ('added', 'replaced', 'published', 'unpublished', 'removed', 'removed_with_file')),
  file_id uuid NOT NULL,
  record_id uuid,
  -- As 0427 checks a page: a line the trigger didn't write can say no more.
  page integer NOT NULL CHECK (page BETWEEN 1 AND 10000),
  source text NOT NULL CHECK (source IN ('machine', 'person')),
  public boolean NOT NULL,
  version integer NOT NULL CHECK (version BETWEEN 1 AND 1000000),
  length integer NOT NULL CHECK (length BETWEEN 0 AND 100000),
  actor text NOT NULL CHECK (
    actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX file_text_events_time
  ON public.file_text_events (organization_id, occurred_at DESC, id DESC);
CREATE INDEX file_text_events_record
  ON public.file_text_events (organization_id, record_id, occurred_at);

-- Every change of a page's text, logged. SECURITY DEFINER so the log is
-- written whatever the role (the writer has no privilege on the log of its
-- own), with a fixed search path and every name qualified. Not revoked from
-- PUBLIC: trigger functions never are (D-064); a trigger function can't be
-- called by itself, and the table's checks bound what a line can say.
CREATE FUNCTION public.file_text_events_log() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  given text := current_setting('oculus.actor', true);
  who text;
  row_ public.file_texts;
  step text;
  record uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    row_ := OLD;
    -- Its file already gone: the cascade of the file's removal.
    step := CASE WHEN EXISTS (SELECT 1 FROM public.stored_files f
                              WHERE f.organization_id = OLD.organization_id AND f.id = OLD.file_id)
                 THEN 'removed' ELSE 'removed_with_file' END;
  ELSE
    row_ := NEW;
    step := CASE
      WHEN TG_OP = 'INSERT' THEN 'added'
      -- The same words, now public or no longer (a person checking a
      -- machine's reading as they publish it: the line's source says so).
      WHEN NEW.text IS NOT DISTINCT FROM OLD.text AND NEW.public AND NOT OLD.public
        THEN 'published'
      WHEN NEW.text IS NOT DISTINCT FROM OLD.text AND OLD.public AND NOT NEW.public
        THEN 'unpublished'
      ELSE 'replaced' END;
  END IF;
  -- Who: the one the row names as saving it; for a removal, the service's
  -- actor; else the database itself.
  who := CASE
    WHEN TG_OP <> 'DELETE' THEN NEW.saved_by
    WHEN given ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'
      THEN given
    ELSE 'system:database' END;
  -- The file's record: from the file while it is there, else from the
  -- files' own log, which outlives it (read only when the first finds none).
  record := COALESCE(
    (SELECT f.record_id FROM public.stored_files f
     WHERE f.organization_id = row_.organization_id AND f.id = row_.file_id),
    (SELECT e.record_id FROM public.stored_file_events e
     WHERE e.organization_id = row_.organization_id AND e.file_id = row_.file_id
       AND e.kind = 'attached'
     ORDER BY e.occurred_at LIMIT 1));
  INSERT INTO public.file_text_events
    (organization_id, kind, file_id, record_id, page, source, public, version, length, actor)
  VALUES (row_.organization_id, step, row_.file_id, record, row_.page, row_.source, row_.public,
          row_.version, char_length(row_.text), who);
  RETURN NULL;
END
$$;

-- Insert only: no line is changed or removed, whoever asks.
CREATE FUNCTION public.file_text_events_frozen() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The log of page text changes is only ever added to.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'file_text_events_insert_only';
END
$$;

CREATE TRIGGER file_text_events_frozen BEFORE UPDATE OR DELETE ON public.file_text_events
  FOR EACH ROW EXECUTE FUNCTION public.file_text_events_frozen();
ALTER TABLE public.file_text_events ENABLE ALWAYS TRIGGER file_text_events_frozen;
CREATE TRIGGER file_text_events_frozen_truncate BEFORE TRUNCATE ON public.file_text_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.file_text_events_frozen();
ALTER TABLE public.file_text_events ENABLE ALWAYS TRIGGER file_text_events_frozen_truncate;

-- AFTER, so the line has the version and time the guard (0427) stamped.
CREATE TRIGGER file_text_events_log
  AFTER INSERT OR UPDATE OR DELETE ON public.file_texts
  FOR EACH ROW EXECUTE FUNCTION public.file_text_events_log();
ALTER TABLE public.file_texts ENABLE ALWAYS TRIGGER file_text_events_log;
