-- A recording's track changes, kept for the change log (S-361, D-363
-- amended; tracks are 0401's).
--
-- STAFF ONLY: the public reader (D-080) has no privilege here.
--
-- One row per track added, replaced or removed, written by the trigger
-- below on every change of `recording_tracks` (nobody inserts here by
-- hand): which track, its file and that file's record, its kind,
-- language, label and cue count after the change (before it, for a
-- removal), who (the service's `oculus.actor`, else the database role),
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
  track_kind text NOT NULL,
  language text NOT NULL,
  label text NOT NULL,
  cue_count integer NOT NULL,
  actor text NOT NULL CHECK (char_length(actor) BETWEEN 1 AND 200),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX recording_track_events_time
  ON public.recording_track_events (organization_id, occurred_at DESC, id DESC);
CREATE INDEX recording_track_events_record
  ON public.recording_track_events (organization_id, record_id, occurred_at);

-- Every change of a track, logged. SECURITY DEFINER so the log is written
-- whatever the role (the writer has no privilege on the log of its own:
-- nobody can write a line the trigger didn't), with a fixed search path.
CREATE FUNCTION public.recording_track_events_log() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  given text := current_setting('oculus.actor', true);
  who text := CASE WHEN given IS NOT NULL AND given <> '' THEN left(given, 200)
                   ELSE 'role:' || left(session_user::text, 190) END;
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
  -- The file's record: from the file while it is there, else from the
  -- files' own log, which outlives it.
  SELECT x.record_id INTO record FROM (
    SELECT f.record_id, 0 AS o FROM public.stored_files f
    WHERE f.organization_id = row_.organization_id AND f.id = row_.file_id
    UNION ALL
    SELECT e.record_id, 1 FROM public.stored_file_events e
    WHERE e.organization_id = row_.organization_id AND e.file_id = row_.file_id
  ) AS x ORDER BY x.o LIMIT 1;
  INSERT INTO public.recording_track_events
    (organization_id, kind, track_id, file_id, record_id, track_kind, language, label,
     cue_count, actor)
  VALUES (row_.organization_id, step, row_.id, row_.file_id, record, row_.kind, row_.language,
          row_.label, row_.cue_count, who);
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION public.recording_track_events_log() FROM PUBLIC;

CREATE TRIGGER recording_track_events_log
  AFTER INSERT OR UPDATE OR DELETE ON public.recording_tracks
  FOR EACH ROW EXECUTE FUNCTION public.recording_track_events_log();
ALTER TABLE public.recording_tracks ENABLE ALWAYS TRIGGER recording_track_events_log;
