-- S-523: a published recording's captions, subtitles, descriptions and
-- chapters behind the approval step (D-140, D-181; tracks are 0401's, D-363).
--
-- STAFF ONLY: the public reader (D-080) has no privilege here.
--
-- Until now a track saved, replaced or removed on a published recording was
-- public at once, while the same record's fields (0121) and files (0144)
-- waited for a reviewer. From here, while the step is on and the recording
-- is public, the change waits here and `recording_tracks` stays as it was,
-- so every public read (which reads that table only) keeps showing the
-- approved tracks. An approval makes the change; a rejection or a
-- withdrawal leaves nothing behind.
--
-- One row per held change, decided once and never deleted, as held file
-- changes are (0144). The proposed text (as core wrote it out) is kept only
-- while it waits: once decided it is the track's, or nobody's. No foreign
-- key to the record, file or track: the log outlives them.
CREATE TABLE public.recording_track_holds (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT recording_track_holds_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  record_id uuid NOT NULL,
  file_id uuid NOT NULL,
  -- The track replaced or removed; for a new one, the ID it will have.
  track_id uuid NOT NULL,
  change text NOT NULL CONSTRAINT recording_track_holds_change
    CHECK (change IN ('add', 'replace', 'remove')),
  -- As 0401 checks a track; for a removal, the track as it was when asked.
  kind text NOT NULL CONSTRAINT recording_track_holds_kind
    CHECK (kind IN ('captions', 'subtitles', 'descriptions', 'chapters')),
  language text NOT NULL CONSTRAINT recording_track_holds_language CHECK (
    language = '' OR (length(language) <= 35
      AND language ~ '^[A-Za-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|[0-9]{3}))?(-([A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*$')),
  label text NOT NULL CONSTRAINT recording_track_holds_label
    CHECK (char_length(label) BETWEEN 1 AND 100 AND btrim(label) = label AND label !~ '[\x01-\x1f\x7f]'),
  cue_count integer NOT NULL CONSTRAINT recording_track_holds_cues
    CHECK (cue_count BETWEEN 1 AND 10000),
  vtt text CONSTRAINT recording_track_holds_vtt
    CHECK (octet_length(vtt) <= 4194304 AND vtt LIKE 'WEBVTT' || chr(10) || '%'),
  proposed_by uuid NOT NULL REFERENCES public.users (id),
  proposed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'pending' CONSTRAINT recording_track_holds_state
    CHECK (state IN ('pending', 'approved', 'rejected', 'withdrawn', 'closed')),
  decided_by uuid REFERENCES public.users (id),
  decided_at timestamptz,
  PRIMARY KEY (organization_id, id),
  CONSTRAINT recording_track_holds_text CHECK (
    (vtt IS NOT NULL) = (state = 'pending' AND change <> 'remove')),
  -- `closed`: ended by the database, not by a person: the file is gone.
  CONSTRAINT recording_track_holds_decided CHECK (
    CASE state
      WHEN 'pending' THEN decided_by IS NULL AND decided_at IS NULL
      WHEN 'closed' THEN decided_by IS NULL AND decided_at IS NOT NULL
      ELSE decided_by IS NOT NULL AND decided_at IS NOT NULL
    END)
);

-- At most one change of a track waits, and one new track of a kind and language.
CREATE UNIQUE INDEX recording_track_holds_one_waiting
  ON public.recording_track_holds (organization_id, track_id) WHERE state = 'pending';
CREATE UNIQUE INDEX recording_track_holds_one_new
  ON public.recording_track_holds (organization_id, file_id, kind, language)
  WHERE state = 'pending' AND change = 'add';
CREATE INDEX recording_track_holds_queue
  ON public.recording_track_holds (organization_id, proposed_at, id) WHERE state = 'pending';
CREATE INDEX recording_track_holds_track
  ON public.recording_track_holds (organization_id, track_id);

-- A hold starts waiting, is decided once, and nothing but its decision ever
-- changes; the database stamps both times and lets the proposed text go.
CREATE FUNCTION public.recording_track_holds_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'pending' THEN
      RAISE EXCEPTION 'A held change of a track starts waiting.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'recording_track_holds_guard';
    END IF;
    NEW.proposed_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF OLD.state <> 'pending' OR NEW.state = 'pending'
     OR (NEW.organization_id, NEW.id, NEW.record_id, NEW.file_id, NEW.track_id, NEW.change,
         NEW.kind, NEW.language, NEW.label, NEW.cue_count, NEW.proposed_by, NEW.proposed_at)
       IS DISTINCT FROM
        (OLD.organization_id, OLD.id, OLD.record_id, OLD.file_id, OLD.track_id, OLD.change,
         OLD.kind, OLD.language, OLD.label, OLD.cue_count, OLD.proposed_by, OLD.proposed_at) THEN
    RAISE EXCEPTION 'A held change of a track is decided once, and nothing else of it changes.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'recording_track_holds_guard';
  END IF;
  NEW.vtt := NULL;
  NEW.decided_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER recording_track_holds_guard BEFORE INSERT OR UPDATE ON public.recording_track_holds
  FOR EACH ROW EXECUTE FUNCTION public.recording_track_holds_guard();
CREATE TRIGGER recording_track_holds_no_delete BEFORE DELETE ON public.recording_track_holds
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER recording_track_holds_no_truncate BEFORE TRUNCATE ON public.recording_track_holds
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.recording_track_holds ENABLE ALWAYS TRIGGER recording_track_holds_guard;
ALTER TABLE public.recording_track_holds ENABLE ALWAYS TRIGGER recording_track_holds_no_delete;
ALTER TABLE public.recording_track_holds ENABLE ALWAYS TRIGGER recording_track_holds_no_truncate;

-- The rule, held by the database too: while the step is on, a track of a
-- recording the public can see is written only by a change approved in the
-- same transaction, so no path that saves a track can make it public
-- unreviewed. Taking one away isn't refused here, as for files (0144): it
-- shows nothing new, and a file's removal takes its tracks. A file whose
-- own attach waits isn't public, so its tracks are reviewed with it. Both
-- rows are locked FOR SHARE, as 0144's trigger does. A restore doesn't fire
-- it (D-064).
CREATE FUNCTION public.recording_tracks_need_approval() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  step_on boolean;
  record uuid;
  record_state text;
BEGIN
  SELECT o.approval_required INTO step_on FROM public.organizations o
  WHERE o.id = NEW.organization_id FOR SHARE;
  IF step_on IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  SELECT f.record_id INTO record FROM public.stored_files f
  WHERE f.organization_id = NEW.organization_id AND f.id = NEW.file_id;
  SELECT r.workflow_state INTO record_state FROM public.records r
  WHERE r.organization_id = NEW.organization_id AND r.id = record FOR SHARE;
  IF record_state IS DISTINCT FROM 'published' OR EXISTS (
    SELECT 1 FROM public.stored_file_holds h
    WHERE h.organization_id = NEW.organization_id AND h.file_id = NEW.file_id
      AND h.change = 'attach' AND h.state <> 'approved') THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.recording_track_holds h
    WHERE h.organization_id = NEW.organization_id AND h.track_id = NEW.id
      AND h.file_id = NEW.file_id AND h.change <> 'remove' AND h.state = 'approved'
      AND (h.kind, h.language, h.label, h.cue_count)
        = (NEW.kind, NEW.language, NEW.label, NEW.cue_count)
      AND h.decided_at >= transaction_timestamp()) THEN
    RAISE EXCEPTION 'A public recording''s tracks change only once approved.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'recording_tracks_need_approval';
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER recording_tracks_need_approval AFTER INSERT OR UPDATE ON public.recording_tracks
  FOR EACH ROW EXECUTE FUNCTION public.recording_tracks_need_approval();
ALTER TABLE public.recording_tracks ENABLE ALWAYS TRIGGER recording_tracks_need_approval;

-- A recording taken off its record (or gone with it) takes its waiting
-- changes too. SECURITY DEFINER, as 0251's: it writes that one table, by
-- the file being deleted, whatever the role.
CREATE FUNCTION public.stored_files_close_track_holds() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.recording_track_holds SET state = 'closed'
  WHERE organization_id = OLD.organization_id AND file_id = OLD.id AND state = 'pending';
  RETURN NULL;
END
$$;

CREATE TRIGGER stored_files_close_track_holds AFTER DELETE ON public.stored_files
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_close_track_holds();
ALTER TABLE public.stored_files ENABLE ALWAYS TRIGGER stored_files_close_track_holds;

-- What was asked and decided, in the tracks' own log (0404), which the
-- change log reads. The check is wider: every line the narrower one let in
-- passes.
ALTER TABLE public.recording_track_events DROP CONSTRAINT recording_track_events_kind_check;
ALTER TABLE public.recording_track_events ADD CONSTRAINT recording_track_events_kind_check
  CHECK (kind IN ('added', 'replaced', 'removed', 'removed_with_file', 'asked_add',
                  'asked_replace', 'asked_remove', 'approved', 'rejected', 'withdrawn', 'closed'));

CREATE FUNCTION public.recording_track_holds_log() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.recording_track_events
    (organization_id, kind, track_id, file_id, record_id, track_kind, language, label,
     cue_count, actor)
  VALUES (NEW.organization_id,
          CASE WHEN TG_OP = 'INSERT' THEN 'asked_' || NEW.change ELSE NEW.state END,
          NEW.track_id, NEW.file_id, NEW.record_id, NEW.kind, NEW.language, NEW.label,
          NEW.cue_count,
          CASE WHEN TG_OP = 'INSERT' THEN 'user:' || NEW.proposed_by::text
               ELSE coalesce('user:' || NEW.decided_by::text, 'system:database') END);
  RETURN NULL;
END
$$;

CREATE TRIGGER recording_track_holds_log AFTER INSERT OR UPDATE ON public.recording_track_holds
  FOR EACH ROW EXECUTE FUNCTION public.recording_track_holds_log();
ALTER TABLE public.recording_track_holds ENABLE ALWAYS TRIGGER recording_track_holds_log;
