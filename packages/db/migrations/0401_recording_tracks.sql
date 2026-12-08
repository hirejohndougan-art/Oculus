-- Captions, subtitles, descriptions and chapters for a recording (T-141c,
-- D-363; core: webvtt.ts). Numbered 0401 (built as 0399): main reached 0400 first.
--
-- STAFF ONLY for now: the public reader (D-080) has no privilege here; the
-- public item page's player (T-141e) decides what of this is public.
--
-- One row per track of one stored file (a recording on a digital asset):
-- its kind, language and label, and its WebVTT as core wrote it out
-- (`writeWebVtt`: only times, known settings and WebVTT's own markup), never
-- as a person gave it. At most one track of each kind and language per
-- file. A track goes with its file (ON DELETE CASCADE): taking a file off
-- its asset takes its tracks too. Who saved it last and when are stamped
-- here, at the database's time.

CREATE TABLE public.recording_tracks (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  file_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('captions', 'subtitles', 'descriptions', 'chapters')),
  -- A BCP 47 tag in its simple shape (core isTrackLanguage), or '' for
  -- chapters in no particular language.
  language text NOT NULL CHECK (
    language = '' OR (length(language) <= 35
      AND language ~ '^[A-Za-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|[0-9]{3}))?(-([A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*$')),
  CONSTRAINT recording_tracks_language_needed CHECK (language <> '' OR kind = 'chapters'),
  label text NOT NULL
    CHECK (char_length(label) BETWEEN 1 AND 100 AND btrim(label) = label AND label !~ '[\x01-\x1f\x7f]'),
  vtt text NOT NULL CHECK (octet_length(vtt) <= 4194304 AND vtt LIKE 'WEBVTT' || chr(10) || '%'),
  cue_count integer NOT NULL CHECK (cue_count BETWEEN 1 AND 10000),
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT recording_tracks_once UNIQUE (organization_id, file_id, kind, language),
  CONSTRAINT recording_tracks_file FOREIGN KEY (organization_id, file_id)
    REFERENCES public.stored_files (organization_id, id) ON DELETE CASCADE
);

-- Saved now, at the database's time, whatever the statement says.
CREATE FUNCTION public.recording_tracks_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organization_id <> OLD.organization_id
      OR NEW.id <> OLD.id OR NEW.file_id <> OLD.file_id) THEN
    RAISE EXCEPTION 'A track stays with its file.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'recording_tracks_same_file';
  END IF;
  NEW.saved_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER recording_tracks_guard BEFORE INSERT OR UPDATE ON public.recording_tracks
  FOR EACH ROW EXECUTE FUNCTION public.recording_tracks_guard();
ALTER TABLE public.recording_tracks ENABLE ALWAYS TRIGGER recording_tracks_guard;
