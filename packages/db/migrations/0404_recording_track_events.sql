-- A recording's track changes, kept for the change log (S-361, D-363
-- amended; tracks are 0401's). Numbered 0404 (built as 0402): main reached 0403 first.
--
-- STAFF ONLY: the public reader (D-080) has no privilege here.
--
-- One row per track added, replaced or removed, written by the trigger
-- below on every change of `recording_tracks` (nobody inserts here by
-- hand): which track, its file and that file's record, its kind,
-- language, label and cue count after the change (before it, for a
-- removal), who (the row's `saved_by`; for a removal the service's
-- `oculus.actor`, else `system:database`),
-- and when (the database's time). A track taken off with its file (the
-- cascade of a file's removal) is `removed_with_file`. No foreign keys:
-- the log outlives the track, its file and its record, as
-- stored_file_events does. Insert only.

CREATE TABLE public.recording_track_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id bigint GENERATED ALWAYS AS IDENTITY,
  kind text NOT NULL CHECK (kind IN ('added', 'replaced', 'removed', 'removed_with_file')),
  track_id uuid NOT NULL,
  file_id uuid NOT NULL,
  record_id uuid,
  -- As 0401 checks a track: a line the trigger didn't write can say no more.
  track_kind text NOT NULL CHECK (track_kind IN ('captions', 'subtitles', 'descriptions', 'chapters')),
  language text NOT NULL CHECK (
    language = '' OR (length(language) <= 35
      AND language ~ '^[A-Za-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|[0-9]{3}))?(-([A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*$')),
  label text NOT NULL
    CHECK (char_length(label) BETWEEN 1 AND 100 AND btrim(label) = label AND label !~ '[\x01-\x1f\x7f]'),
  cue_count integer NOT NULL CHECK (cue_count BETWEEN 1 AND 10000),
  actor text NOT NULL CHECK (
    actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX recording_track_events_time
  ON public.recording_track_events (organization_id, occurred_at DESC, id DESC);
CREATE INDEX recording_track_events_record
  ON public.recording_track_events (organization_id, record_id, occurred_at);

-- Every change of a track, logged. SECURITY DEFINER so the log is written
-- whatever the role (the writer has no privilege on the log of its own),
-- with a fixed search path and every name qualified. Not revoked from
-- PUBLIC: trigger functions never are (D-064: a `--no-privileges` restore
-- refuses a dump with revoked functions); a trigger function can't be
-- called by itself, and the table's checks bound what a line can say.
CREATE FUNCTION public.recording_track_events_log() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  given text := current_setting('oculus.actor', true);
  who text;
  row_ public.recording_tracks;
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
    step := CASE WHEN TG_OP = 'INSERT' THEN 'added' ELSE 'replaced' END;
  END IF;
  -- Who: the person the row names as saving it; for a removal, the
  -- service's actor; else the database itself.
  who := CASE
    WHEN TG_OP <> 'DELETE' THEN 'user:' || NEW.saved_by::text
    WHEN given ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'
      THEN given
    ELSE 'system:database' END;
  -- The file's record: from the file while it is there, else from the
  -- files' own log, which outlives it.
  -- (The second is read only when the first finds nothing.)
  record := COALESCE(
    (SELECT f.record_id FROM public.stored_files f
     WHERE f.organization_id = row_.organization_id AND f.id = row_.file_id),
    (SELECT e.record_id FROM public.stored_file_events e
     WHERE e.organization_id = row_.organization_id AND e.file_id = row_.file_id
       AND e.kind = 'attached'
     ORDER BY e.occurred_at LIMIT 1));
  INSERT INTO public.recording_track_events
    (organization_id, kind, track_id, file_id, record_id, track_kind, language, label,
     cue_count, actor)
  VALUES (row_.organization_id, step, row_.id, row_.file_id, record, row_.kind, row_.language,
          row_.label, row_.cue_count, who);
  RETURN NULL;
END
$$;

-- Insert only: no line is changed or removed, whoever asks.
CREATE FUNCTION public.recording_track_events_frozen() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The log of track changes is only ever added to.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'recording_track_events_insert_only';
END
$$;

CREATE TRIGGER recording_track_events_frozen BEFORE UPDATE OR DELETE ON public.recording_track_events
  FOR EACH ROW EXECUTE FUNCTION public.recording_track_events_frozen();
ALTER TABLE public.recording_track_events ENABLE ALWAYS TRIGGER recording_track_events_frozen;
CREATE TRIGGER recording_track_events_frozen_truncate BEFORE TRUNCATE ON public.recording_track_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.recording_track_events_frozen();
ALTER TABLE public.recording_track_events ENABLE ALWAYS TRIGGER recording_track_events_frozen_truncate;

CREATE TRIGGER recording_track_events_log
  AFTER INSERT OR UPDATE OR DELETE ON public.recording_tracks
  FOR EACH ROW EXECUTE FUNCTION public.recording_track_events_log();
ALTER TABLE public.recording_tracks ENABLE ALWAYS TRIGGER recording_track_events_log;
